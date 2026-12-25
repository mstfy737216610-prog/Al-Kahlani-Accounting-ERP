import type {
  AppState,
  AuditAction,
  AuditLogEntry,
  Branch,
  Cashbox,
  Customer,
  CustomerGroup,
  FieldChangeDiff,
  InventoryItem,
  Invoice,
  JournalEntry,
  NavSection,
  Region,
  StockRequest,
  UserRole,
  Voucher,
} from '../types/accounting';
import { sha256Hex } from './licenseEngine';
import { formatMoney, roundMoney } from './rules';
import { computeCashboxAlerts } from './erpHelpers';
import {
  computeCustomerAgingAndOverdue,
  isPostedInvoiceDoc,
  isPostedVoucherDoc,
} from './customerAgingEngine';

// ============================================================================
// 1. SHA-256 Tamper-Evident Audit Hash Chain
// ============================================================================

export const GENESIS_AUDIT_HASH = 'ALK-AUDIT-GENESIS-V1';

export function computeAuditRowHash(entry: Omit<AuditLogEntry, 'rowHash'>): string {
  const canonical = JSON.stringify({
    id: entry.id,
    timestamp: entry.timestamp,
    branchId: entry.branchId ?? null,
    userId: entry.userId,
    userName: entry.userName,
    userRole: entry.userRole,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    entityLabel: entry.entityLabel,
    oldValue: entry.oldValue ?? null,
    newValue: entry.newValue ?? null,
    notes: entry.notes ?? '',
    prevHash: entry.prevHash || GENESIS_AUDIT_HASH,
  });
  return sha256Hex(canonical);
}

export function buildChainedAuditEntry(params: {
  id: string;
  timestamp: string;
  branchId: string | null;
  userId: string;
  userName: string;
  userRole: UserRole;
  action: AuditAction;
  entityType: string;
  entityId: string;
  entityLabel: string;
  oldValue: string | null;
  newValue: string | null;
  notes?: string;
  isAdminOverride?: boolean;
  fieldChanges?: FieldChangeDiff[];
  targetNav?: NavSection;
  targetTab?: string;
  targetRecordId?: string;
  severity?: 'info' | 'warning' | 'critical';
  previousLog?: AuditLogEntry | null;
}): AuditLogEntry {
  const prevHash = params.previousLog?.rowHash || GENESIS_AUDIT_HASH;
  const base: Omit<AuditLogEntry, 'rowHash'> = {
    id: params.id,
    timestamp: params.timestamp,
    branchId: params.branchId,
    userId: params.userId,
    userName: params.userName,
    userRole: params.userRole,
    action: params.action,
    entityType: params.entityType,
    entityId: params.entityId,
    entityLabel: params.entityLabel,
    oldValue: params.oldValue,
    newValue: params.newValue,
    notes: params.notes,
    isAdminOverride: params.isAdminOverride,
    fieldChanges: params.fieldChanges,
    targetNav: params.targetNav,
    targetTab: params.targetTab,
    targetRecordId: params.targetRecordId,
    severity: params.severity,
    prevHash,
  };
  return {
    ...base,
    rowHash: computeAuditRowHash(base),
  };
}

export interface AuditChainVerificationResult {
  totalChecked: number;
  hashedCount: number;
  intact: boolean;
  brokenEntryIds: string[];
  summary: string;
}

/**
 * يتحقق من سلسلة التجزئة المشفرة (prevHash -> rowHash) لسجل التدقيق
 * بحيث يكتشف أي تعديل أو حذف خفي في السجلات التاريخية.
 * السجلات الأقدم في القائمة (index أكبر لأن auditLogs مرتبة من الأحدث للأقدم) تسبق السجلات الأحدث.
 */
export function verifyAuditHashChain(logs: AuditLogEntry[]): AuditChainVerificationResult {
  const hashed = logs.filter((l) => Boolean(l.rowHash));
  if (hashed.length === 0) {
    return {
      totalChecked: logs.length,
      hashedCount: 0,
      intact: true,
      brokenEntryIds: [],
      summary: 'السجل جاهز — ستُختم كل حركة جديدة بسلسلة التجزئة SHA-256.',
    };
  }

  // Chronological order (oldest -> newest)
  const chronological = [...hashed].reverse();
  const broken: string[] = [];

  for (let i = 0; i < chronological.length; i++) {
    const entry = chronological[i];
    const expectedPrev = i === 0 ? entry.prevHash || GENESIS_AUDIT_HASH : chronological[i - 1].rowHash;
    if (i > 0 && entry.prevHash && expectedPrev && entry.prevHash !== expectedPrev) {
      broken.push(entry.id);
      continue;
    }
    const { rowHash, ...rest } = entry;
    const recomputed = computeAuditRowHash(rest);
    if (recomputed !== rowHash) {
      broken.push(entry.id);
    }
  }

  return {
    totalChecked: logs.length,
    hashedCount: hashed.length,
    intact: broken.length === 0,
    brokenEntryIds: broken,
    summary:
      broken.length === 0
        ? `سلسلة التحقق سليمة 100% (${hashed.length} سجل مختوم بالبصمة).`
        : `تحذير: اكتُشف اختلاف في بصمة (${broken.length}) سجل رقابي!`,
  };
}

// ============================================================================
// 2. Period Locking Validation
// ============================================================================

export function checkPeriodLock(params: {
  dateIso: string;
  branchId?: string | null;
  lockedUntilDate?: string;
  branchLockedDates?: Record<string, string>;
}): { locked: boolean; lockedUntil?: string; error?: string } {
  const cleanDate = (params.dateIso || '').slice(0, 10);
  if (!cleanDate) return { locked: false };
  const globalLock = (params.lockedUntilDate || '').slice(0, 10);
  const branchLock =
    params.branchId && params.branchLockedDates
      ? (params.branchLockedDates[params.branchId] || '').slice(0, 10)
      : '';
  const effectiveLock = [globalLock, branchLock].filter(Boolean).sort().pop() || '';
  if (effectiveLock && cleanDate <= effectiveLock) {
    return {
      locked: true,
      lockedUntil: effectiveLock,
      error: `الفترة المحاسبية مقفلة حتى تاريخ (${effectiveLock}). لا يمكن الإضافة أو التعديل أو الحذف في هذا التاريخ — أنشئ قيد تسوية/عكس بتاريخ مفتوح.`,
    };
  }
  return { locked: false };
}

// ============================================================================
// 3. Branch Collection Performance Ranking
// Formula: 0.40 * collectionRatio + 0.30 * onTimeRate + 0.20 * netCashInflowNorm + 0.10 * invoiceVelocityNorm
// ============================================================================

export interface BranchCollectionPerformanceRow {
  rank: number;
  branchId: string;
  branchName: string;
  creditSalesTotal: number;
  cashCollectedTotal: number;
  outstandingReceivables: number;
  collectionRatio: number; // 0..100
  onTimeRate: number; // 0..100
  netCashInflow: number;
  invoiceCount: number;
  overdueCustomerCount: number;
  score: number; // 0..100
}

export function computeBranchCollectionRanking(params: {
  branches: Branch[];
  customers: Customer[];
  invoices: Invoice[];
  vouchers: Voucher[];
  todayIso: string;
  graceDays?: number;
  fromDate?: string;
  toDate?: string;
}): BranchCollectionPerformanceRow[] {
  const {
    branches,
    customers,
    invoices,
    vouchers,
    todayIso,
    graceDays = 30,
    fromDate,
    toDate,
  } = params;

  const inRange = (d: string) =>
    (!fromDate || d >= fromDate) && (!toDate || d <= toDate);

  const rawRows = branches.map((b) => {
    const brInvs = invoices.filter(
      (i) => i.branchId === b.id && i.type === 'sale' && isPostedInvoiceDoc(i) && inRange(i.date)
    );
    const creditSalesTotal = roundMoney(
      brInvs
        .filter((i) => i.paymentMethod === 'credit')
        .reduce((s, i) => s + (i.netTotal || 0), 0)
    );
    const cashSalesTotal = roundMoney(
      brInvs
        .filter((i) => i.paymentMethod === 'cash')
        .reduce((s, i) => s + (i.netTotal || 0), 0)
    );

    const brVouchers = vouchers.filter(
      (v) => v.branchId === b.id && isPostedVoucherDoc(v) && inRange(v.date)
    );
    const receiptTotal = roundMoney(
      brVouchers
        .filter((v) => v.type === 'receipt_customer')
        .reduce((s, v) => s + (v.amount || 0), 0)
    );
    const outTotal = roundMoney(
      brVouchers
        .filter((v) => v.direction === 'out')
        .reduce((s, v) => s + (v.amount || 0), 0)
    );
    const cashCollectedTotal = roundMoney(cashSalesTotal + receiptTotal);
    const netCashInflow = roundMoney(cashCollectedTotal - outTotal);

    const brCustomers = customers.filter((c) => c.branchId === b.id);
    const brAging = computeCustomerAgingAndOverdue({
      customers: brCustomers,
      invoices,
      vouchers,
      branches,
      asOfDate: todayIso,
      defaultGraceDays: graceDays,
      branchId: b.id,
    });
    const outstandingReceivables = brAging.totals.totalReceivables;
    const debtorCustomers = brAging.rows;
    const overdueCustomerCount = brAging.overdueRows.length;

    const totalCollectable = roundMoney(receiptTotal + outstandingReceivables);
    const collectionRatio =
      totalCollectable > 0
        ? Math.min(1, receiptTotal / totalCollectable)
        : creditSalesTotal > 0
          ? 0
          : 1;

    const onTimeRate =
      debtorCustomers.length > 0
        ? (debtorCustomers.length - overdueCustomerCount) / debtorCustomers.length
        : 1;

    return {
      branchId: b.id,
      branchName: b.name,
      creditSalesTotal,
      cashCollectedTotal,
      outstandingReceivables,
      collectionRatio,
      onTimeRate,
      netCashInflow,
      invoiceCount: brInvs.length,
      overdueCustomerCount,
    };
  });

  const maxNetInflow = Math.max(1, ...rawRows.map((r) => Math.max(0, r.netCashInflow)));
  const maxInvoices = Math.max(1, ...rawRows.map((r) => r.invoiceCount));

  const scored = rawRows.map((r) => {
    const netCashNorm = Math.max(0, r.netCashInflow) / maxNetInflow;
    const velocityNorm = r.invoiceCount / maxInvoices;
    const score = roundMoney(
      (0.4 * r.collectionRatio +
        0.3 * r.onTimeRate +
        0.2 * netCashNorm +
        0.1 * velocityNorm) *
        100
    );
    return {
      rank: 0,
      branchId: r.branchId,
      branchName: r.branchName,
      creditSalesTotal: r.creditSalesTotal,
      cashCollectedTotal: r.cashCollectedTotal,
      outstandingReceivables: r.outstandingReceivables,
      collectionRatio: roundMoney(r.collectionRatio * 100),
      onTimeRate: roundMoney(r.onTimeRate * 100),
      netCashInflow: r.netCashInflow,
      invoiceCount: r.invoiceCount,
      overdueCustomerCount: r.overdueCustomerCount,
      score,
    };
  });

  scored.sort((a, b) => b.score - a.score || b.cashCollectedTotal - a.cashCollectedTotal);
  return scored.map((r, idx) => ({ ...r, rank: idx + 1 }));
}

// ============================================================================
// 4. Overdue Customers Range Report
// ============================================================================

export interface OverdueCustomerRangeRow {
  customerId: string;
  accountCode: string;
  code: string;
  name: string;
  phone: string;
  branchId: string;
  branchName: string;
  regionId: string;
  regionName: string;
  groupId: string;
  groupName: string;
  balance: number;
  ledgerBalance: number;
  cachedBalance: number;
  balanceDiff: number;
  overdueAmount: number;
  currentNotYetDue: number;
  oldestOpenInvoiceDate: string;
  oldestOpenInvoiceNumber: string;
  oldestOpenInvoiceDueDate: string;
  lastPaymentDate: string | null;
  lastPaymentAmount: number;
  daysSinceLastPayment: number | null;
  creditLimit: number | null;
  creditUtilizationPct: number | null;
  paymentTermsDays: number;
  daysOverdue: number;
  riskTier: 'urgent' | 'high' | 'medium';
}

export function buildOverdueCustomersRangeReport(params: {
  customers: Customer[];
  branches: Branch[];
  invoices?: Invoice[];
  vouchers?: Voucher[];
  journalEntries?: JournalEntry[];
  regions?: Region[];
  customerGroups?: CustomerGroup[];
  todayIso: string;
  minDaysOverdue: number;
  maxDaysOverdue?: number | null;
  minAmount?: number;
  branchId?: string | 'all';
  regionId?: string | 'all';
  groupId?: string | 'all';
  responsibleUserId?: string | 'all';
  defaultGraceDays?: number;
  sortBy?: 'days_overdue' | 'overdue_amount' | 'credit_utilization';
}): OverdueCustomerRangeRow[] {
  const {
    customers,
    branches,
    invoices = [],
    vouchers = [],
    journalEntries = [],
    regions = [],
    customerGroups = [],
    todayIso,
    minDaysOverdue,
    maxDaysOverdue,
    minAmount = 0,
    branchId = 'all',
    regionId = 'all',
    groupId = 'all',
    responsibleUserId = 'all',
    defaultGraceDays = 30,
    sortBy = 'days_overdue',
  } = params;

  const aging = computeCustomerAgingAndOverdue({
    customers,
    invoices,
    vouchers,
    journalEntries,
    branches,
    regions,
    customerGroups,
    asOfDate: todayIso,
    defaultGraceDays,
    branchId,
    regionId,
    groupId,
    responsibleUserId,
  });

  const rows: OverdueCustomerRangeRow[] = [];

  for (const r of aging.rows) {
    if (r.daysOverdue < minDaysOverdue) continue;
    if (typeof maxDaysOverdue === 'number' && maxDaysOverdue > 0 && r.daysOverdue > maxDaysOverdue) {
      continue;
    }
    if (minAmount > 0 && r.overdueAmount < minAmount && r.ledgerBalance < minAmount) continue;

    rows.push({
      customerId: r.customerId,
      accountCode: r.accountCode,
      code: r.code,
      name: r.name,
      phone: r.phone,
      branchId: r.branchId,
      branchName: r.branchName,
      regionId: r.regionId,
      regionName: r.regionName,
      groupId: r.groupId,
      groupName: r.groupName,
      balance: r.ledgerBalance,
      ledgerBalance: r.ledgerBalance,
      cachedBalance: r.cachedBalance,
      balanceDiff: r.balanceDiff,
      overdueAmount: r.overdueAmount,
      currentNotYetDue: r.currentNotYetDue,
      oldestOpenInvoiceDate: r.oldestOpenInvoiceDate,
      oldestOpenInvoiceNumber: r.oldestOpenInvoiceNumber,
      oldestOpenInvoiceDueDate: r.oldestOpenInvoiceDueDate,
      lastPaymentDate: r.lastPaymentDate,
      lastPaymentAmount: r.lastPaymentAmount,
      daysSinceLastPayment: r.daysSinceLastPayment,
      creditLimit: r.creditLimit,
      creditUtilizationPct: r.creditUtilizationPct,
      paymentTermsDays: r.paymentTermsDays,
      daysOverdue: r.daysOverdue,
      riskTier: r.riskTier === 'urgent' ? 'urgent' : r.riskTier === 'high' ? 'high' : 'medium',
    });
  }

  return rows.sort((a, b) => {
    if (sortBy === 'overdue_amount') {
      return b.overdueAmount - a.overdueAmount || b.daysOverdue - a.daysOverdue;
    }
    if (sortBy === 'credit_utilization') {
      return (b.creditUtilizationPct ?? -1) - (a.creditUtilizationPct ?? -1) || b.overdueAmount - a.overdueAmount;
    }
    return b.daysOverdue - a.daysOverdue || b.overdueAmount - a.overdueAmount || b.balance - a.balance;
  });
}

// ============================================================================
// 5. Financial & Operational Anomaly Detection
// ============================================================================

export function detectInvoiceAnomalyWarnings(params: {
  candidate: {
    branchId: string;
    type: Invoice['type'];
    partyId: string;
    netTotal: number;
    subtotal: number;
    discount: number;
    lines: Invoice['lines'];
  };
  existingInvoices: Invoice[];
  nowMs?: number;
  allowBelowCost?: boolean;
}): { warnings: string[]; requiresAdminApproval: boolean } {
  const { candidate, existingInvoices, nowMs = Date.now(), allowBelowCost = false } = params;
  const warnings: string[] = [];
  let requiresAdminApproval = false;

  // 1. Duplicate invoice within 5 minutes
  const dupRecent = existingInvoices.find((inv) => {
    if (
      inv.branchId !== candidate.branchId ||
      inv.type !== candidate.type ||
      inv.partyId !== candidate.partyId
    ) {
      return false;
    }
    if (Math.abs(roundMoney(inv.netTotal) - roundMoney(candidate.netTotal)) > 0.01) return false;
    const invMs = Date.parse(inv.createdAt || '');
    return Number.isFinite(invMs) && Math.abs(nowMs - invMs) <= 5 * 60 * 1000;
  });
  if (dupRecent) {
    warnings.push(
      `تحذير: توجد فاتورة مطابقة بنفس القيمة خلال آخر 5 دقائق (${dupRecent.invoiceNumber}).`
    );
  }

  // 2. Sale below cost check (without exposing actual cost figure to junior users)
  if (candidate.type === 'sale') {
    const hasBelowCost = candidate.lines.some((l) => {
      const qtyBase = l.quantityInBaseUnit && l.quantityInBaseUnit > 0 ? l.quantityInBaseUnit : l.quantity;
      const effectiveUnitRevenue = qtyBase > 0 ? l.lineTotal / qtyBase : l.unitPrice;
      return l.costPrice > 0 && effectiveUnitRevenue + 0.001 < l.costPrice;
    });
    if (hasBelowCost) {
      if (!allowBelowCost) {
        requiresAdminApproval = true;
      }
      warnings.push('سعر البيع أقل من الحد التشغيلي المعتمد — يتطلب اعتماد المدير.');
    }
  }

  // 3. Unusual high discount >= 30%
  if (candidate.subtotal > 0 && candidate.discount / candidate.subtotal >= 0.3) {
    const pct = roundMoney((candidate.discount / candidate.subtotal) * 100);
    warnings.push(`تنبيه خصم مرتفع (${pct}% من إجمالي الفاتورة).`);
  }

  return { warnings, requiresAdminApproval };
}

// ============================================================================
// 6. Unified Compact Live Oversight Alerts Center
// ============================================================================

export interface OversightAlertItem {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  category:
    | 'cashbox'
    | 'overdue_customer'
    | 'stock_shortage'
    | 'low_stock'
    | 'sync_health'
    | 'audit_tamper';
  title: string;
  detail: string;
  targetNav: NavSection;
  targetTab?: string;
  targetBranchId?: string;
  targetWarehouseId?: string;
  targetItemId?: string;
}

export function buildOversightAlertsCenter(params: {
  state: AppState;
  branchId: string | 'all';
  todayIso: string;
  symbol: string;
  isAdminOrManager: boolean;
}): OversightAlertItem[] {
  const { state, branchId, todayIso, symbol, isAdminOrManager } = params;
  const alerts: OversightAlertItem[] = [];

  const inScope = (bid?: string | null) =>
    branchId === 'all' || !bid || bid === branchId;

  // 1. Cashbox alerts (deficits & unclosed shifts) — no truncation
  const cbAlerts = computeCashboxAlerts({
    cashboxes: (state.cashboxes || []).filter((c) => inScope(c.branchId)),
    branches: state.branches || [],
    todayIso,
    schedule: state.settings.alertSchedule,
  });
  for (const a of cbAlerts) {
    alerts.push({
      id: a.id,
      severity: a.severity === 'critical' ? 'critical' : 'warning',
      category: 'cashbox',
      title: a.kind === 'deficit' ? 'عجز نقدي في الصندوق' : 'صندوق غير مقفل',
      detail: a.message,
      targetNav: 'accounting',
      targetTab: 'cashboxes',
    });
  }

  // 2. Pending transfer shortages — one row per shortage
  const pendingShortages = (state.stockRequests || []).filter(
    (sr: StockRequest) =>
      sr.status === 'partial_shortage_pending' &&
      (branchId === 'all' || sr.fromBranchId === branchId || sr.toBranchId === branchId)
  );
  for (const sr of pendingShortages) {
    alerts.push({
      id: `ov-shortage-${sr.id}`,
      severity: 'critical',
      category: 'stock_shortage',
      title: `نقص تحويل مخزني (${sr.requestNumber})`,
      detail: `الصنف: ${sr.itemName} · العجز: ${sr.shortageQty ?? 0}`,
      targetNav: 'transfers',
    });
  }

  // 3. Overdue customers (unified invoice-level FIFO engine) — one row per customer
  const grace = state.settings.defaultGraceAlertDays || 30;
  const overdueRows = buildOverdueCustomersRangeReport({
    customers: state.customers || [],
    branches: state.branches || [],
    invoices: state.invoices || [],
    vouchers: state.vouchers || [],
    journalEntries: state.journalEntries || [],
    regions: state.regions || [],
    customerGroups: state.customerGroups || [],
    todayIso,
    minDaysOverdue: 1,
    defaultGraceDays: grace,
    branchId,
  });
  for (const row of overdueRows) {
    alerts.push({
      id: `ov-overdue-${row.customerId}`,
      severity: row.riskTier === 'urgent' ? 'critical' : 'warning',
      category: 'overdue_customer',
      title: `عميل متأخر: ${row.name}`,
      detail: `متأخر ${row.daysOverdue} يوم · المستحق: ${formatMoney(row.overdueAmount, symbol)}`,
      targetNav: 'parties',
      targetTab: 'customers',
    });
  }

  // 4. Low stock items — strict real-shortage only (skip archived, zero reorderLevel, or items with NO warehouse record in branch)
  const branchMap = new Map((state.branches || []).map((b) => [b.id, b.name]));
  const whList = state.warehouses || [];
  const lowItems = (state.items || []).filter((it: InventoryItem) => {
    if (it.isArchived) return false;
    if (!inScope(it.branchId)) return false;
    if (!(Number(it.reorderLevel) > 0)) return false;
    const branchWhIds = new Set(
      whList
        .filter((w) => branchId === 'all' || w.branchId === branchId)
        .map((w) => w.id)
    );
    const matchingEntries = Object.entries(it.stockByWarehouse || {}).filter(([whId]) =>
      branchWhIds.size === 0 ? true : branchWhIds.has(whId)
    );
    // Do NOT emit false alerts for items that have never been stocked/entered in this branch
    if (matchingEntries.length === 0) return false;
    const total = matchingEntries.reduce((s, [, q]) => s + (Number(q) || 0), 0);
    // Skip zero-only rows that have zero total AND no warehouse actually populated >0? If explicitly tracked at 0 in a branch warehouse with reorderLevel > 0, keep alert.
    return total <= it.reorderLevel;
  });
  for (const item of lowItems) {
    const branchWhIds = new Set(
      whList
        .filter((w) => branchId === 'all' || w.branchId === branchId)
        .map((w) => w.id)
    );
    const matchingEntries = Object.entries(item.stockByWarehouse || {}).filter(([whId]) =>
      branchWhIds.size === 0 ? true : branchWhIds.has(whId)
    );
    const total = matchingEntries.reduce((s, [, q]) => s + (Number(q) || 0), 0);
    const firstWhId = matchingEntries[0]?.[0];
    const whObj = firstWhId ? whList.find((w) => w.id === firstWhId) : undefined;
    const resolvedBranchId = whObj?.branchId || item.branchId;
    const resolvedBranchName = branchMap.get(resolvedBranchId) || 'الفرع';
    alerts.push({
      id: `ov-low-stock-${item.id}-${resolvedBranchId}`,
      severity: total <= 0 ? 'critical' : 'warning',
      category: 'low_stock',
      title: total <= 0 ? `نفاد مخزون: ${item.name} (${resolvedBranchName})` : `قريب النفاد: ${item.name} (${resolvedBranchName})`,
      detail: `الفرع: ${resolvedBranchName}${whObj ? ` · المخزن: ${whObj.name}` : ''} · المتوفر: ${total} ${item.unit} · حد الطلب: ${item.reorderLevel} ${item.unit}`,
      targetNav: 'warehouses',
      targetBranchId: resolvedBranchId,
      targetWarehouseId: firstWhId,
      targetItemId: item.id,
    });
  }

  // 5. Failed sync outbox items — one row per failed record
  const failedSync = (state.syncOutbox || []).filter(
    (e) => e.status === 'failed' && inScope(e.branchId)
  );
  if (state.settings.subscriptionMode !== 'drive_only') {
    for (const entry of failedSync) {
      alerts.push({
        id: `ov-sync-failed-${entry.id}`,
        severity: 'warning',
        category: 'sync_health',
        title: `فشل مزامنة (${entry.tableName})`,
        detail: entry.lastError || 'يرجى فحص الاتصال والمزامنة السحابية.',
        targetNav: 'sync_merge',
      });
    }
  }

  // 6. Audit hash chain integrity check (for admin/branch manager)
  if (isAdminOrManager) {
    const chain = verifyAuditHashChain(state.auditLogs || []);
    if (!chain.intact) {
      alerts.unshift({
        id: 'ov-audit-tamper',
        severity: 'critical',
        category: 'audit_tamper',
        title: 'تنبيه سلامة سجل التدقيق',
        detail: chain.summary,
        targetNav: 'audit_log',
      });
    }
  }

  return alerts;
}
