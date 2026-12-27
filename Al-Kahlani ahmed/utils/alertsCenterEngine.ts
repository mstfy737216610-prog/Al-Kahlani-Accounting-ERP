import type {
  AlertActionCategory,
  AlertActionRecord,
  AlertActionStatus,
  AppState,
  Cashbox,
  Customer,
  DailyShiftClosing,
  InventoryItem,
  NavSection,
  StockRequest,
  UserAccount,
} from '../types/accounting';
import { computeCustomerAgingAndOverdue, daysPastDueLocal } from './customerAgingEngine';
import { verifyAuditHashChain } from './alertsOversightEngine';
import { hasPermission } from './erpHelpers';
import { isCustomerInUserScope } from './rbacNumbering';
import { computeBalanceSheet } from './journalEngine';
import { formatMoney, roundMoney } from './rules';

export type AlertsCenterTab =
  | 'all'
  | 'urgent_today'
  | 'overdue_customers'
  | 'promised'
  | 'cashbox_variance'
  | 'inventory_expiry'
  | 'sync_audit'
  | 'snoozed'
  | 'closed';

export type AlertsSortMode =
  | 'severity'
  | 'amount_desc'
  | 'days_overdue_desc'
  | 'promise_date_asc';

export interface UnifiedAlertItem {
  alertKey: string;
  category: AlertActionCategory;
  severity: 'critical' | 'warning' | 'info';
  effectiveStatus: AlertActionStatus;
  /** وعد دفع حلّ موعده دون سداد كافٍ */
  isBrokenPromise: boolean;
  isDueToday: boolean;
  branchId: string;
  branchName: string;
  entityId: string;
  entityName: string;
  title: string;
  detail: string;
  amount: number;
  daysOverdue: number;
  date: string;
  promiseToPayDate?: string;
  promisedAmount?: number;
  snoozeUntil?: string;
  assignedToUserId?: string;
  assignedToName?: string;
  phone?: string;
  regionId?: string;
  regionName?: string;
  groupId?: string;
  groupName?: string;
  resolutionNote?: string;
  dismissReason?: string;
  handledBy?: string;
  handledAt?: string;
  /** تفاصيل إضافية لفروقات الصناديق */
  cashboxMeta?: {
    cashboxId: string;
    cashboxName: string;
    bookBalance: number;
    actualBalance: number;
    varianceAmount: number;
    closingDate: string;
    responsibleUser: string;
    closingId?: string;
  };
  /** تفاصيل إضافية للعميل المتأخر */
  customerMeta?: {
    customerId: string;
    customerName: string;
    ledgerBalance: number;
    overdueAmount: number;
    currentNotYetDue: number;
    oldestInvoiceNumber: string;
    oldestInvoiceDate: string;
    dueDate: string;
    creditLimit?: number | null;
    creditUtilizationPct?: number | null;
    lastPaymentDate?: string | null;
    lastPaymentAmount?: number;
  };
  /** تفاصيل إضافية للمخزون/الصلاحية/النواقص */
  inventoryMeta?: {
    itemId: string;
    itemName: string;
    itemCode?: string;
    totalStock?: number;
    reorderLevel?: number;
    expiryDate?: string;
    daysToExpiry?: number;
    requestId?: string;
    requestNumber?: string;
  };
  /** تفاصيل المزامنة */
  syncMeta?: {
    outboxId?: string;
    tableName?: string;
    lastError?: string;
    retryCount?: number;
  };
  targetNav: NavSection;
  targetTab?: string;
  targetRecordId?: string;
}

const SEVERITY_RANK: Record<UnifiedAlertItem['severity'], number> = {
  critical: 3,
  warning: 2,
  info: 1,
};

function normalizeDateIso(val?: string | null): string {
  return (val || '').trim().slice(0, 10);
}

/**
 * تقييم الحالة الفعلية للتنبيه مع تطبيق قواعد دورة الحياة:
 * - promiseToPayDate <= today دون سداد كامل -> يعود للحالة open بوسم isBrokenPromise = true وخطورة critical.
 * - snoozeUntil <= today -> يعود للحالة open تلقائياً.
 * - إغلاق أو استبعاد محفوظ يبقى مؤرشفاً في تبويب المغلقة مع إمكانية إعادة الفتح.
 */
function resolveAlertLifecycle(params: {
  action?: AlertActionRecord;
  todayIso: string;
  baseSeverity: UnifiedAlertItem['severity'];
  stillOverdueAmount: number;
}): {
  effectiveStatus: AlertActionStatus;
  severity: UnifiedAlertItem['severity'];
  isBrokenPromise: boolean;
  isDueToday: boolean;
} {
  const { action, todayIso, baseSeverity, stillOverdueAmount } = params;
  if (!action) {
    return {
      effectiveStatus: 'open',
      severity: baseSeverity,
      isBrokenPromise: false,
      isDueToday: baseSeverity === 'critical',
    };
  }

  if (action.status === 'dismissed' || action.status === 'resolved') {
    return {
      effectiveStatus: action.status,
      severity: baseSeverity,
      isBrokenPromise: false,
      isDueToday: false,
    };
  }

  if (action.status === 'snoozed') {
    const snoozeDate = normalizeDateIso(action.snoozeUntil);
    if (snoozeDate && snoozeDate > todayIso) {
      return {
        effectiveStatus: 'snoozed',
        severity: baseSeverity,
        isBrokenPromise: false,
        isDueToday: false,
      };
    }
    return {
      effectiveStatus: 'open',
      severity: baseSeverity,
      isBrokenPromise: false,
      isDueToday: true,
    };
  }

  if (action.status === 'promised') {
    const promiseDate = normalizeDateIso(action.promiseToPayDate);
    if (!promiseDate || promiseDate > todayIso) {
      return {
        effectiveStatus: 'promised',
        severity: 'warning',
        isBrokenPromise: false,
        isDueToday: promiseDate === todayIso,
      };
    }
    // Promise date arrived or passed: check if debt is actually cleared!
    if (stillOverdueAmount <= 0.01) {
      return {
        effectiveStatus: 'resolved',
        severity: 'info',
        isBrokenPromise: false,
        isDueToday: false,
      };
    }
    // Promise broken! Auto-promote to CRITICAL at top of list
    return {
      effectiveStatus: 'open',
      severity: 'critical',
      isBrokenPromise: true,
      isDueToday: true,
    };
  }

  return {
    effectiveStatus: 'open',
    severity: baseSeverity,
    isBrokenPromise: false,
    isDueToday: baseSeverity === 'critical',
  };
}

/**
 * المحرك الموحد الكامل لمركز التنبيهات والمتابعة والتحصيل (بدون أي اقتطاع slice وبدون تجميع العملاء).
 */
export function buildFullAlertsCenter(params: {
  state: AppState;
  currentUser: UserAccount | null | undefined;
  branchId: string | 'all';
  todayIso: string;
  symbol: string;
}): UnifiedAlertItem[] {
  const { state, currentUser, branchId, todayIso, symbol } = params;
  if (!currentUser) return [];

  const isAdmin = currentUser.role === 'admin';
  const isManager = currentUser.role === 'branch_manager';
  const effectiveBranch = isAdmin ? branchId : currentUser.branchId;

  const canSeeCashboxes =
    isAdmin ||
    isManager ||
    hasPermission(currentUser, 'canManageCashboxes');
  const canSeeInventory =
    isAdmin ||
    isManager ||
    hasPermission(currentUser, 'canManageWarehouses') ||
    hasPermission(currentUser, 'canManageItems') ||
    hasPermission(currentUser, 'canViewInventory');
  const canSeeSync =
    isAdmin ||
    hasPermission(currentUser, 'canManageBackups') ||
    hasPermission(currentUser, 'canManageSettings');
  const canSeeAudit =
    isAdmin ||
    hasPermission(currentUser, 'canViewAuditLogs') ||
    hasPermission(currentUser, 'canViewBranchAuditLog');

  const branchMap = new Map((state.branches || []).map((b) => [b.id, b.name]));
  const userMap = new Map((state.users || []).map((u) => [u.id, u.fullName]));
  const regionMap = new Map((state.regions || []).map((r) => [r.id, r.name]));
  const groupMap = new Map((state.customerGroups || []).map((g) => [g.id, g.name]));
  const actionMap = new Map<string, AlertActionRecord>();
  for (const act of state.alertActions || []) {
    if (act && act.alertKey) actionMap.set(act.alertKey, act);
  }

  const inBranchScope = (bid?: string | null) =>
    effectiveBranch === 'all' || (Boolean(bid) && bid === effectiveBranch);

  const items: UnifiedAlertItem[] = [];
  const emittedKeys = new Set<string>();

  const pushItem = (item: UnifiedAlertItem) => {
    emittedKeys.add(item.alertKey);
    items.push(item);
  };

  // =========================================================================
  // 1. Overdue customers & credit limit breaches (1 row per customer!)
  // =========================================================================
  const scopedCustomers = (state.customers || []).filter(
    (c: Customer) => inBranchScope(c.branchId) && isCustomerInUserScope(c, currentUser)
  );
  const aging = computeCustomerAgingAndOverdue({
    customers: scopedCustomers,
    invoices: state.invoices || [],
    vouchers: state.vouchers || [],
    journalEntries: state.journalEntries || [],
    branches: state.branches || [],
    regions: state.regions || [],
    customerGroups: state.customerGroups || [],
    asOfDate: todayIso,
    defaultGraceDays: state.settings.defaultGraceAlertDays || 30,
    branchId: effectiveBranch,
  });

  const custById = new Map(scopedCustomers.map((c) => [c.id, c]));

  for (const row of aging.overdueRows) {
    const cust = custById.get(row.customerId);
    if (!cust) continue;
    const alertKey = `overdue_customer:${row.customerId}`;
    const action = actionMap.get(alertKey);
    const baseSeverity: UnifiedAlertItem['severity'] =
      row.riskTier === 'urgent' || row.daysOverdue >= 60 ? 'critical' : 'warning';
    const lc = resolveAlertLifecycle({
      action,
      todayIso,
      baseSeverity,
      stillOverdueAmount: row.overdueAmount,
    });

    const assigneeId = action?.assignedToUserId || cust.responsibleUserId;
    const brokenTag = lc.isBrokenPromise ? ' · وعد دفع مُخلَف' : '';

    pushItem({
      alertKey,
      category: 'overdue_customer',
      severity: lc.severity,
      effectiveStatus: lc.effectiveStatus,
      isBrokenPromise: lc.isBrokenPromise,
      isDueToday: lc.isDueToday || lc.isBrokenPromise,
      branchId: row.branchId,
      branchName: row.branchName,
      entityId: row.customerId,
      entityName: row.name,
      title: `${row.name}${brokenTag}`,
      detail: `متأخر ${row.daysOverdue} يوم · مستحق: ${formatMoney(row.overdueAmount, symbol)}${row.oldestOpenInvoiceNumber ? ` · فاتورة: ${row.oldestOpenInvoiceNumber}` : ''}`,
      amount: row.overdueAmount,
      daysOverdue: row.daysOverdue,
      date: row.oldestOpenInvoiceDueDate || row.oldestOpenInvoiceDate || todayIso,
      promiseToPayDate: action?.promiseToPayDate,
      promisedAmount: action?.promisedAmount,
      snoozeUntil: action?.snoozeUntil,
      assignedToUserId: assigneeId,
      assignedToName: assigneeId ? userMap.get(assigneeId) : undefined,
      phone: row.phone,
      regionId: row.regionId,
      regionName: row.regionName || regionMap.get(row.regionId) || '—',
      groupId: row.groupId,
      groupName: row.groupName || groupMap.get(row.groupId) || '—',
      resolutionNote: action?.resolutionNote,
      dismissReason: action?.dismissReason,
      handledBy: action?.handledBy,
      handledAt: action?.handledAt,
      customerMeta: {
        customerId: row.customerId,
        customerName: row.name,
        ledgerBalance: row.ledgerBalance,
        overdueAmount: row.overdueAmount,
        currentNotYetDue: row.currentNotYetDue,
        oldestInvoiceNumber: row.oldestOpenInvoiceNumber || '—',
        oldestInvoiceDate: row.oldestOpenInvoiceDate || '',
        dueDate: row.oldestOpenInvoiceDueDate || '',
        creditLimit: row.creditLimit,
        creditUtilizationPct: row.creditUtilizationPct,
        lastPaymentDate: row.lastPaymentDate,
        lastPaymentAmount: row.lastPaymentAmount,
      },
      targetNav: 'parties',
      targetTab: 'customers',
      targetRecordId: row.customerId,
    });
  }

  // Also include customers who have an active promise or overdue credit-limit breach even if not in overdueRows
  for (const row of aging.rows) {
    if (row.creditUtilizationPct !== null && row.creditUtilizationPct >= 100 && row.overdueAmount <= 0) {
      const alertKey = `credit_limit:${row.customerId}`;
      const action = actionMap.get(alertKey);
      const lc = resolveAlertLifecycle({
        action,
        todayIso,
        baseSeverity: 'warning',
        stillOverdueAmount: row.ledgerBalance,
      });
      pushItem({
        alertKey,
        category: 'credit_limit',
        severity: lc.severity,
        effectiveStatus: lc.effectiveStatus,
        isBrokenPromise: lc.isBrokenPromise,
        isDueToday: lc.isDueToday,
        branchId: row.branchId,
        branchName: row.branchName,
        entityId: row.customerId,
        entityName: row.name,
        title: `تجاوز سقف الائتمان: ${row.name}`,
        detail: `الرصيد ${formatMoney(row.ledgerBalance, symbol)} من أصل ${formatMoney(row.creditLimit || 0, symbol)} (${row.creditUtilizationPct}%)`,
        amount: row.ledgerBalance,
        daysOverdue: 0,
        date: todayIso,
        promiseToPayDate: action?.promiseToPayDate,
        promisedAmount: action?.promisedAmount,
        snoozeUntil: action?.snoozeUntil,
        assignedToUserId: action?.assignedToUserId || row.responsibleUserId,
        assignedToName: (action?.assignedToUserId || row.responsibleUserId)
          ? userMap.get(action?.assignedToUserId || row.responsibleUserId || '')
          : undefined,
        phone: row.phone,
        regionId: row.regionId,
        regionName: row.regionName,
        groupId: row.groupId,
        groupName: row.groupName,
        resolutionNote: action?.resolutionNote,
        dismissReason: action?.dismissReason,
        handledBy: action?.handledBy,
        handledAt: action?.handledAt,
        customerMeta: {
          customerId: row.customerId,
          customerName: row.name,
          ledgerBalance: row.ledgerBalance,
          overdueAmount: row.overdueAmount,
          currentNotYetDue: row.currentNotYetDue,
          oldestInvoiceNumber: row.oldestOpenInvoiceNumber || '—',
          oldestInvoiceDate: row.oldestOpenInvoiceDate || '',
          dueDate: row.oldestOpenInvoiceDueDate || '',
          creditLimit: row.creditLimit,
          creditUtilizationPct: row.creditUtilizationPct,
          lastPaymentDate: row.lastPaymentDate,
          lastPaymentAmount: row.lastPaymentAmount,
        },
        targetNav: 'parties',
        targetTab: 'customers',
        targetRecordId: row.customerId,
      });
    }
  }

  // =========================================================================
  // 2. Cashbox Variances & Unclosed Shifts / Deficits (RBAC gated!)
  // =========================================================================
  if (canSeeCashboxes) {
    const cashboxById = new Map((state.cashboxes || []).map((cb) => [cb.id, cb]));

    // 2a. Shift closing variances (shortage OR overage)
    for (const sc of (state.dailyShiftClosings || []) as DailyShiftClosing[]) {
      if (!inBranchScope(sc.branchId)) continue;
      const variance = roundMoney(Number(sc.variance) || 0);
      if (Math.abs(variance) <= 0.01) continue;
      const cb = cashboxById.get(sc.cashboxId);
      const alertKey = `cashbox_variance:shift:${sc.id}`;
      const action = actionMap.get(alertKey);
      const lc = resolveAlertLifecycle({
        action,
        todayIso,
        baseSeverity: variance < 0 ? 'critical' : 'warning',
        stillOverdueAmount: Math.abs(variance),
      });
      const kindLabel = variance < 0 ? 'عجز جرد صندوق' : 'زيادة جرد صندوق';
      pushItem({
        alertKey,
        category: 'cashbox_variance',
        severity: lc.severity,
        effectiveStatus: lc.effectiveStatus,
        isBrokenPromise: false,
        isDueToday: lc.isDueToday,
        branchId: sc.branchId,
        branchName: branchMap.get(sc.branchId) || 'فرع',
        entityId: sc.cashboxId,
        entityName: cb?.name || 'صندوق',
        title: `${kindLabel}: ${cb?.name || 'صندوق'}`,
        detail: `دفتري: ${formatMoney(sc.expectedCash, symbol)} · فعلي: ${formatMoney(sc.actualCash, symbol)} · الفارق: ${formatMoney(variance, symbol)} · تاريخ: ${sc.date}`,
        amount: Math.abs(variance),
        daysOverdue: daysPastDueLocal(sc.date, todayIso),
        date: sc.date,
        snoozeUntil: action?.snoozeUntil,
        assignedToUserId: action?.assignedToUserId,
        assignedToName: sc.closedByName || (action?.assignedToUserId ? userMap.get(action.assignedToUserId) : undefined),
        resolutionNote: action?.resolutionNote,
        dismissReason: action?.dismissReason,
        handledBy: action?.handledBy,
        handledAt: action?.handledAt,
        cashboxMeta: {
          cashboxId: sc.cashboxId,
          cashboxName: cb?.name || 'صندوق',
          bookBalance: roundMoney(sc.expectedCash),
          actualBalance: roundMoney(sc.actualCash),
          varianceAmount: variance,
          closingDate: sc.date,
          responsibleUser: sc.closedByName || '—',
          closingId: sc.id,
        },
        targetNav: 'accounting',
        targetTab: 'cashboxes',
        targetRecordId: sc.cashboxId,
      });
    }

    // 2b. Negative cashbox balance or ledger-vs-cashbox movement mismatch
    for (const cb of (state.cashboxes || []) as Cashbox[]) {
      if (!inBranchScope(cb.branchId)) continue;
      if (cb.balance < -0.01) {
        const alertKey = `cashbox_variance:deficit:${cb.id}`;
        const action = actionMap.get(alertKey);
        const lc = resolveAlertLifecycle({
          action,
          todayIso,
          baseSeverity: 'critical',
          stillOverdueAmount: Math.abs(cb.balance),
        });
        pushItem({
          alertKey,
          category: 'cashbox_variance',
          severity: lc.severity,
          effectiveStatus: lc.effectiveStatus,
          isBrokenPromise: false,
          isDueToday: lc.isDueToday,
          branchId: cb.branchId,
          branchName: branchMap.get(cb.branchId) || 'فرع',
          entityId: cb.id,
          entityName: cb.name,
          title: `عجز رصيد صندوق: ${cb.name}`,
          detail: `الرصيد الحالي سالب (${formatMoney(cb.balance, symbol)}) — راجع سندات الصرف والقبض.`,
          amount: Math.abs(cb.balance),
          daysOverdue: 0,
          date: todayIso,
          snoozeUntil: action?.snoozeUntil,
          assignedToUserId: action?.assignedToUserId,
          assignedToName: action?.assignedToUserId ? userMap.get(action.assignedToUserId) : undefined,
          resolutionNote: action?.resolutionNote,
          dismissReason: action?.dismissReason,
          handledBy: action?.handledBy,
          handledAt: action?.handledAt,
          cashboxMeta: {
            cashboxId: cb.id,
            cashboxName: cb.name,
            bookBalance: 0,
            actualBalance: roundMoney(cb.balance),
            varianceAmount: roundMoney(cb.balance),
            closingDate: todayIso,
            responsibleUser: '—',
          },
          targetNav: 'accounting',
          targetTab: 'cashboxes',
          targetRecordId: cb.id,
        });
      }

      // Check expected cash balance from posted vouchers + cash invoices vs stored cashbox balance
      const cbVchDelta = (state.vouchers || [])
        .filter((v) => !v.isDeletedAfterSync && (!v.status || v.status === 'posted') && v.cashboxId === cb.id)
        .reduce((s, v) => s + (v.direction === 'in' ? Number(v.amount) || 0 : -(Number(v.amount) || 0)), 0);
      const cbInvDelta = (state.invoices || [])
        .filter(
          (i) =>
            !i.isDeletedAfterSync &&
            (!i.status || i.status === 'posted') &&
            i.paymentMethod === 'cash' &&
            i.cashboxId === cb.id
        )
        .reduce((s, i) => {
          const isIn = i.type === 'sale' || i.type === 'purchase_return';
          return s + (isIn ? Number(i.netTotal) || 0 : -(Number(i.netTotal) || 0));
        }, 0);
      const expectedFromDocs = roundMoney((Number(cb.openingBalance) || 0) + cbVchDelta + cbInvDelta);
      const hasCashDocs = Math.abs(cbVchDelta) > 0.01 || Math.abs(cbInvDelta) > 0.01;
      const diff = roundMoney((Number(cb.balance) || 0) - expectedFromDocs);
      // Raise if mismatch exceeds 1 unit when cashbox has posted cash documents
      if (hasCashDocs && Math.abs(diff) > 1) {
        const alertKey = `cashbox_variance:mismatch:${cb.id}`;
        const action = actionMap.get(alertKey);
        const lc = resolveAlertLifecycle({
          action,
          todayIso,
          baseSeverity: 'warning',
          stillOverdueAmount: Math.abs(diff),
        });
        pushItem({
          alertKey,
          category: 'cashbox_variance',
          severity: lc.severity,
          effectiveStatus: lc.effectiveStatus,
          isBrokenPromise: false,
          isDueToday: lc.isDueToday,
          branchId: cb.branchId,
          branchName: branchMap.get(cb.branchId) || 'فرع',
          entityId: cb.id,
          entityName: cb.name,
          title: `فرق حركة صندوق عن الرصيد: ${cb.name}`,
          detail: `مجموع السندات والمبيعات النقدية: ${formatMoney(expectedFromDocs, symbol)} · الرصيد المسجل: ${formatMoney(cb.balance, symbol)} · الفارق: ${formatMoney(diff, symbol)}`,
          amount: Math.abs(diff),
          daysOverdue: 0,
          date: todayIso,
          snoozeUntil: action?.snoozeUntil,
          resolutionNote: action?.resolutionNote,
          dismissReason: action?.dismissReason,
          handledBy: action?.handledBy,
          handledAt: action?.handledAt,
          cashboxMeta: {
            cashboxId: cb.id,
            cashboxName: cb.name,
            bookBalance: expectedFromDocs,
            actualBalance: roundMoney(cb.balance),
            varianceAmount: diff,
            closingDate: todayIso,
            responsibleUser: '—',
          },
          targetNav: 'accounting',
          targetTab: 'cashboxes',
          targetRecordId: cb.id,
        });
      }
    }
  }

  // =========================================================================
  // 3. Inventory: Low Stock, Expiring/Expired Items & Transfer Shortages
  // =========================================================================
  if (canSeeInventory) {
    const whList = state.warehouses || [];
    for (const it of (state.items || []) as InventoryItem[]) {
      if (it.isArchived) continue;
      if (!inBranchScope(it.branchId)) continue;
      const scopedWhIds = new Set(
        whList
          .filter((w) => branchId === 'all' || w.branchId === branchId)
          .map((w) => w.id)
      );
      const matchingEntries = Object.entries(it.stockByWarehouse || {}).filter(([whId]) =>
        scopedWhIds.size === 0 ? true : scopedWhIds.has(whId)
      );
      const totalStock = (matchingEntries.length > 0 ? matchingEntries : Object.entries(it.stockByWarehouse || {})).reduce(
        (s, [, q]) => s + (Number(q) || 0),
        0
      );
      const firstWh = matchingEntries[0]?.[0] ? whList.find((w) => w.id === matchingEntries[0][0]) : undefined;
      const resolvedBranchId = firstWh?.branchId || it.branchId;
      const resolvedBranchName = branchMap.get(resolvedBranchId) || 'الفرع';

      if (matchingEntries.length > 0 && Number(it.reorderLevel) > 0 && totalStock <= it.reorderLevel) {
        const alertKey = `low_stock:${it.id}:${resolvedBranchId}`;
        const action = actionMap.get(alertKey);
        const lc = resolveAlertLifecycle({
          action,
          todayIso,
          baseSeverity: totalStock <= 0 ? 'critical' : 'warning',
          stillOverdueAmount: Math.max(1, it.reorderLevel - totalStock + 1),
        });
        pushItem({
          alertKey,
          category: 'low_stock',
          severity: lc.severity,
          effectiveStatus: lc.effectiveStatus,
          isBrokenPromise: false,
          isDueToday: lc.isDueToday,
          branchId: resolvedBranchId,
          branchName: resolvedBranchName,
          entityId: it.id,
          entityName: it.name,
          title:
            totalStock <= 0
              ? `نفاد مخزون: ${it.name} (${resolvedBranchName})`
              : `قريب النفاد: ${it.name} (${resolvedBranchName})`,
          detail: `الفرع: ${resolvedBranchName}${firstWh ? ` · المخزن: ${firstWh.name}` : ''} · المتوفر: ${totalStock} ${it.unit} · حد الطلب: ${it.reorderLevel} ${it.unit}`,
          amount: roundMoney(Math.max(0, (it.reorderLevel - totalStock) * (it.costPrice || 0))),
          daysOverdue: 0,
          date: todayIso,
          snoozeUntil: action?.snoozeUntil,
          resolutionNote: action?.resolutionNote,
          dismissReason: action?.dismissReason,
          handledBy: action?.handledBy,
          handledAt: action?.handledAt,
          inventoryMeta: {
            itemId: it.id,
            itemName: it.name,
            itemCode: it.code,
            totalStock,
            reorderLevel: it.reorderLevel,
          },
          targetNav: 'warehouses',
          targetRecordId: it.id,
        });
      }

      if (it.expiryDate && totalStock > 0) {
        const isExpired = it.expiryDate < todayIso;
        const expDaysLeft = isExpired ? 0 : daysPastDueLocal(todayIso, it.expiryDate);
        const daysPast = isExpired ? daysPastDueLocal(it.expiryDate, todayIso) : 0;
        if (isExpired || expDaysLeft <= 60) {
          const alertKey = `expiry:${it.id}`;
          const action = actionMap.get(alertKey);
          const lc = resolveAlertLifecycle({
            action,
            todayIso,
            baseSeverity: isExpired ? 'critical' : 'warning',
            stillOverdueAmount: totalStock,
          });
          pushItem({
            alertKey,
            category: 'expiry',
            severity: lc.severity,
            effectiveStatus: lc.effectiveStatus,
            isBrokenPromise: false,
            isDueToday: isExpired || lc.isDueToday,
            branchId: it.branchId,
            branchName: branchMap.get(it.branchId) || 'فرع',
            entityId: it.id,
            entityName: it.name,
            title: isExpired ? `منتهي الصلاحية: ${it.name}` : `قرب انتهاء الصلاحية: ${it.name}`,
            detail: isExpired
              ? `انتهت الصلاحية بتاريخ ${it.expiryDate} (منذ ${daysPast} يوم) · الكمية: ${totalStock} ${it.unit}`
              : `تنتهي بتاريخ ${it.expiryDate} (خلال ${expDaysLeft} يوم) · الكمية: ${totalStock} ${it.unit}`,
            amount: roundMoney(totalStock * (it.costPrice || 0)),
            daysOverdue: daysPast,
            date: it.expiryDate,
            snoozeUntil: action?.snoozeUntil,
            resolutionNote: action?.resolutionNote,
            dismissReason: action?.dismissReason,
            handledBy: action?.handledBy,
            handledAt: action?.handledAt,
            inventoryMeta: {
              itemId: it.id,
              itemName: it.name,
              itemCode: it.code,
              totalStock,
              expiryDate: it.expiryDate,
              daysToExpiry: isExpired ? -daysPast : expDaysLeft,
            },
            targetNav: 'inventory',
            targetRecordId: it.id,
          });
        }
      }
    }

    for (const sr of (state.stockRequests || []) as StockRequest[]) {
      if (sr.status !== 'partial_shortage_pending') continue;
      if (
        effectiveBranch !== 'all' &&
        sr.fromBranchId !== effectiveBranch &&
        sr.toBranchId !== effectiveBranch
      ) {
        continue;
      }
      const alertKey = `stock_shortage:${sr.id}`;
      const action = actionMap.get(alertKey);
      const lc = resolveAlertLifecycle({
        action,
        todayIso,
        baseSeverity: 'critical',
        stillOverdueAmount: Math.max(1, sr.shortageQty || 1),
      });
      pushItem({
        alertKey,
        category: 'stock_shortage',
        severity: lc.severity,
        effectiveStatus: lc.effectiveStatus,
        isBrokenPromise: false,
        isDueToday: lc.isDueToday,
        branchId: sr.toBranchId || sr.fromBranchId,
        branchName: branchMap.get(sr.toBranchId || sr.fromBranchId) || 'فرع',
        entityId: sr.id,
        entityName: sr.itemName,
        title: `نقص تحويل مخزني: ${sr.requestNumber}`,
        detail: `الصنف: ${sr.itemName} · العجز: ${sr.shortageQty ?? 0} · من ${branchMap.get(sr.fromBranchId) || 'فرع'} إلى ${branchMap.get(sr.toBranchId) || 'فرع'}`,
        amount: roundMoney(sr.shortageQty || 0),
        daysOverdue: daysPastDueLocal(sr.date || todayIso, todayIso),
        date: sr.date || todayIso,
        snoozeUntil: action?.snoozeUntil,
        resolutionNote: action?.resolutionNote,
        dismissReason: action?.dismissReason,
        handledBy: action?.handledBy,
        handledAt: action?.handledAt,
        inventoryMeta: {
          itemId: sr.itemId,
          itemName: sr.itemName,
          requestId: sr.id,
          requestNumber: sr.requestNumber,
        },
        targetNav: 'transfers',
        targetRecordId: sr.id,
      });
    }
  }

  // =========================================================================
  // 4. Cloud Sync Failures (RBAC gated!)
  // =========================================================================
  if (canSeeSync && state.settings.subscriptionMode !== 'drive_only') {
    for (const entry of state.syncOutbox || []) {
      if (entry.status !== 'failed') continue;
      if (!inBranchScope(entry.branchId)) continue;
      const alertKey = `sync_health:${entry.id}`;
      const action = actionMap.get(alertKey);
      const lc = resolveAlertLifecycle({
        action,
        todayIso,
        baseSeverity: 'warning',
        stillOverdueAmount: 1,
      });
      pushItem({
        alertKey,
        category: 'sync_health',
        severity: lc.severity,
        effectiveStatus: lc.effectiveStatus,
        isBrokenPromise: false,
        isDueToday: lc.isDueToday,
        branchId: entry.branchId || 'all',
        branchName: entry.branchId ? branchMap.get(entry.branchId) || 'فرع' : 'عام',
        entityId: entry.id,
        entityName: entry.tableName,
        title: `فشل مزامنة سجل (${entry.tableName})`,
        detail: entry.lastError || 'تعذر رفع السجل إلى السحابة — يمكنك إعادة المحاولة.',
        amount: 0,
        daysOverdue: 0,
        date: (entry.updatedAt || todayIso).slice(0, 10),
        snoozeUntil: action?.snoozeUntil,
        resolutionNote: action?.resolutionNote,
        dismissReason: action?.dismissReason,
        handledBy: action?.handledBy,
        handledAt: action?.handledAt,
        syncMeta: {
          outboxId: entry.id,
          tableName: entry.tableName,
          lastError: entry.lastError,
          retryCount: entry.retryCount,
        },
        targetNav: 'sync_merge',
        targetTab: 'cloud_sync',
        targetRecordId: entry.id,
      });
    }
  }

  // =========================================================================
  // 5. Audit Tamper Check (RBAC gated!)
  // =========================================================================
  if (canSeeAudit) {
    const chain = verifyAuditHashChain(state.auditLogs || []);
    if (!chain.intact) {
      const alertKey = 'audit_tamper:hash_chain';
      const action = actionMap.get(alertKey);
      const lc = resolveAlertLifecycle({
        action,
        todayIso,
        baseSeverity: 'critical',
        stillOverdueAmount: 1,
      });
      pushItem({
        alertKey,
        category: 'audit_tamper',
        severity: lc.severity,
        effectiveStatus: lc.effectiveStatus,
        isBrokenPromise: false,
        isDueToday: true,
        branchId: effectiveBranch === 'all' ? state.branches[0]?.id || 'all' : effectiveBranch,
        branchName: effectiveBranch === 'all' ? 'كافة الفروع' : branchMap.get(effectiveBranch) || 'فرع',
        entityId: 'hash_chain',
        entityName: 'سجل التدقيق',
        title: 'تنبيه سلامة سجل التدقيق',
        detail: chain.summary,
        amount: 0,
        daysOverdue: 0,
        date: todayIso,
        snoozeUntil: action?.snoozeUntil,
        resolutionNote: action?.resolutionNote,
        dismissReason: action?.dismissReason,
        handledBy: action?.handledBy,
        handledAt: action?.handledAt,
        targetNav: 'audit_log',
      });
    }
  }

  // =========================================================================
  // 5b. Smart Owner Alerts: Below-Cost Sales & Balance Sheet Imbalance
  // =========================================================================
  if (isAdmin || isManager) {
    const itemCostMap = new Map((state.items || []).map((it) => [it.id, it]));
    for (const inv of state.invoices || []) {
      if (inv.type !== 'sale') continue;
      if (inv.status === 'cancelled' || inv.status === 'void' || inv.status === 'draft') continue;
      if (inv.syncFlag === 2) continue;
      if (!inBranchScope(inv.branchId)) continue;
      let totalLoss = 0;
      const lossItems: string[] = [];
      for (const ln of inv.lines || []) {
        const it = itemCostMap.get(ln.itemId);
        const factor = Math.max(1, Number(ln.packFactor ?? 1) || 1);
        const unitCost =
          Number(ln.costPrice ?? 0) > 0
            ? Number(ln.costPrice)
            : Number(it?.costPrice ?? 0) * factor;
        const unitPrice = Number(ln.unitPrice ?? 0);
        const qty = Number(ln.quantity ?? 0);
        if (unitCost > 0 && qty > 0 && unitPrice < unitCost - 0.01) {
          totalLoss += (unitCost - unitPrice) * qty;
          if (ln.itemName || it?.name) lossItems.push(ln.itemName || it!.name);
        }
      }
      totalLoss = roundMoney(totalLoss);
      if (totalLoss <= 0.01) continue;
      const alertKey = `below_cost_sale:${inv.id}`;
      const action = actionMap.get(alertKey);
      const lc = resolveAlertLifecycle({
        action,
        todayIso,
        baseSeverity: totalLoss >= 1000 ? 'critical' : 'warning',
        stillOverdueAmount: totalLoss,
      });
      pushItem({
        alertKey,
        category: 'below_cost_sale',
        severity: lc.severity,
        effectiveStatus: lc.effectiveStatus,
        isBrokenPromise: false,
        isDueToday: lc.isDueToday,
        branchId: inv.branchId,
        branchName: branchMap.get(inv.branchId) || 'فرع',
        entityId: inv.id,
        entityName: inv.invoiceNumber,
        title: `بيع بأقل من التكلفة: ${inv.invoiceNumber}`,
        detail: `العميل: ${inv.partyName || '—'} · الأصناف: ${lossItems.slice(0, 3).join('، ')} · خسارة مقدّرة: ${formatMoney(totalLoss, symbol)}`,
        amount: totalLoss,
        daysOverdue: 0,
        date: (inv.date || todayIso).slice(0, 10),
        snoozeUntil: action?.snoozeUntil,
        resolutionNote: action?.resolutionNote,
        dismissReason: action?.dismissReason,
        handledBy: action?.handledBy,
        handledAt: action?.handledAt,
        targetNav: 'sales',
        targetRecordId: inv.id,
      });
    }

    const bs = computeBalanceSheet({
      state,
      branchId: effectiveBranch,
      asOfDate: todayIso,
    });
    if (!bs.isBalanced) {
      const alertKey = `balance_sheet_imbalance:${effectiveBranch}`;
      const action = actionMap.get(alertKey);
      const lc = resolveAlertLifecycle({
        action,
        todayIso,
        baseSeverity: 'critical',
        stillOverdueAmount: Math.abs(bs.balanceDifference),
      });
      const firstDiag = bs.diagnostics[0];
      pushItem({
        alertKey,
        category: 'balance_sheet_imbalance',
        severity: lc.severity,
        effectiveStatus: lc.effectiveStatus,
        isBrokenPromise: false,
        isDueToday: true,
        branchId: effectiveBranch === 'all' ? state.branches[0]?.id || 'all' : effectiveBranch,
        branchName: effectiveBranch === 'all' ? 'كافة الفروع' : branchMap.get(effectiveBranch) || 'فرع',
        entityId: alertKey,
        entityName: 'الميزانية العمومية',
        title: `فارق في الميزانية العمومية (${formatMoney(Math.abs(bs.balanceDifference), symbol)})`,
        detail: firstDiag
          ? `${firstDiag.label}: ${firstDiag.detail}`
          : 'راجع تقارير الميزانية العمومية والقيود غير المرحّلة.',
        amount: Math.abs(bs.balanceDifference),
        daysOverdue: 0,
        date: todayIso,
        snoozeUntil: action?.snoozeUntil,
        resolutionNote: action?.resolutionNote,
        dismissReason: action?.dismissReason,
        handledBy: action?.handledBy,
        handledAt: action?.handledAt,
        targetNav: 'reports',
        targetTab: 'balance_sheet',
      });
    }
  }

  // =========================================================================
  // 6. Auto-archive resolved/dismissed actions whose entity cleared up
  // =========================================================================
  for (const act of state.alertActions || []) {
    if (!act || emittedKeys.has(act.alertKey)) continue;
    if (act.status !== 'resolved' && act.status !== 'dismissed') continue;
    if (!inBranchScope(act.branchId)) continue;
    if (act.category === 'overdue_customer' && act.entityId) {
      const cust = (state.customers || []).find((c) => c.id === act.entityId);
      if (cust && !isCustomerInUserScope(cust, currentUser)) continue;
    }
    if (act.category === 'cashbox_variance' && !canSeeCashboxes) continue;
    if ((act.category === 'low_stock' || act.category === 'expiry' || act.category === 'stock_shortage') && !canSeeInventory) continue;
    if (act.category === 'sync_health' && !canSeeSync) continue;
    if (act.category === 'audit_tamper' && !canSeeAudit) continue;

    pushItem({
      alertKey: act.alertKey,
      category: act.category,
      severity: 'info',
      effectiveStatus: act.status,
      isBrokenPromise: false,
      isDueToday: false,
      branchId: act.branchId || 'all',
      branchName: act.branchId ? branchMap.get(act.branchId) || 'فرع' : 'عام',
      entityId: act.entityId || act.alertKey,
      entityName: act.entityName || 'سجل مؤرشف',
      title: act.entityName || 'تنبيه معالج',
      detail: act.resolutionNote || act.dismissReason || 'تمت معالجة هذا التنبيه.',
      amount: act.promisedAmount || 0,
      daysOverdue: 0,
      date: (act.handledAt || todayIso).slice(0, 10),
      promiseToPayDate: act.promiseToPayDate,
      promisedAmount: act.promisedAmount,
      assignedToUserId: act.assignedToUserId,
      assignedToName: act.assignedToUserId ? userMap.get(act.assignedToUserId) : undefined,
      resolutionNote: act.resolutionNote,
      dismissReason: act.dismissReason,
      handledBy: act.handledBy,
      handledAt: act.handledAt,
      targetNav:
        act.category === 'overdue_customer' || act.category === 'credit_limit'
          ? 'parties'
          : act.category === 'cashbox_variance'
            ? 'accounting'
            : act.category === 'sync_health'
              ? 'sync_merge'
              : act.category === 'audit_tamper'
                ? 'audit_log'
                : 'inventory',
      targetRecordId: act.entityId,
    });
  }

  return sortAlerts(items, 'severity');
}

export function sortAlerts(items: UnifiedAlertItem[], mode: AlertsSortMode): UnifiedAlertItem[] {
  return [...items].sort((a, b) => {
    // Broken promises ALWAYS float to the very top!
    if (a.isBrokenPromise !== b.isBrokenPromise) return a.isBrokenPromise ? -1 : 1;
    if (mode === 'amount_desc') {
      return b.amount - a.amount || SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
    }
    if (mode === 'days_overdue_desc') {
      return b.daysOverdue - a.daysOverdue || b.amount - a.amount;
    }
    if (mode === 'promise_date_asc') {
      const da = a.promiseToPayDate || '9999-12-31';
      const db = b.promiseToPayDate || '9999-12-31';
      return da.localeCompare(db) || b.amount - a.amount;
    }
    return (
      SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] ||
      b.daysOverdue - a.daysOverdue ||
      b.amount - a.amount
    );
  });
}

export function matchesAlertTab(item: UnifiedAlertItem, tab: AlertsCenterTab): boolean {
  const isClosed = item.effectiveStatus === 'resolved' || item.effectiveStatus === 'dismissed';
  switch (tab) {
    case 'all':
      return !isClosed && item.effectiveStatus !== 'snoozed';
    case 'urgent_today':
      return (
        !isClosed &&
        item.effectiveStatus !== 'snoozed' &&
        item.effectiveStatus !== 'promised' &&
        (item.isBrokenPromise || item.isDueToday || item.severity === 'critical')
      );
    case 'overdue_customers':
      return (
        !isClosed &&
        (item.category === 'overdue_customer' || item.category === 'credit_limit') &&
        item.effectiveStatus !== 'snoozed'
      );
    case 'promised':
      return item.effectiveStatus === 'promised' || item.isBrokenPromise;
    case 'cashbox_variance':
      return !isClosed && item.category === 'cashbox_variance';
    case 'inventory_expiry':
      return (
        !isClosed &&
        (item.category === 'low_stock' ||
          item.category === 'expiry' ||
          item.category === 'stock_shortage')
      );
    case 'sync_audit':
      return (
        !isClosed &&
        (item.category === 'sync_health' ||
          item.category === 'audit_tamper' ||
          item.category === 'below_cost_sale' ||
          item.category === 'balance_sheet_imbalance')
      );
    case 'snoozed':
      return item.effectiveStatus === 'snoozed';
    case 'closed':
      return isClosed;
  }
}

export function computeAlertsTabCounts(items: UnifiedAlertItem[]): Record<AlertsCenterTab, number> {
  return {
    all: items.filter((i) => matchesAlertTab(i, 'all')).length,
    urgent_today: items.filter((i) => matchesAlertTab(i, 'urgent_today')).length,
    overdue_customers: items.filter((i) => matchesAlertTab(i, 'overdue_customers')).length,
    promised: items.filter((i) => matchesAlertTab(i, 'promised')).length,
    cashbox_variance: items.filter((i) => matchesAlertTab(i, 'cashbox_variance')).length,
    inventory_expiry: items.filter((i) => matchesAlertTab(i, 'inventory_expiry')).length,
    sync_audit: items.filter((i) => matchesAlertTab(i, 'sync_audit')).length,
    snoozed: items.filter((i) => matchesAlertTab(i, 'snoozed')).length,
    closed: items.filter((i) => matchesAlertTab(i, 'closed')).length,
  };
}
