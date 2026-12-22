import type {
  Branch,
  Customer,
  CustomerGroup,
  Invoice,
  JournalEntry,
  Region,
  Voucher,
} from '../types/accounting';

export type RiskTier = 'urgent' | 'high' | 'medium' | 'low';

function roundMoney2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * يحوّل تاريخ YYYY-MM-DD إلى رقم يوم تقويمي محلي دقيق (بدون أي إزاحة UTC أو تغير DST).
 */
export function localDayNumber(isoDate: string | null | undefined): number | null {
  if (!isoDate) return null;
  const match = String(isoDate).trim().slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null;
  // Calendar day integer computed from local Y-M-D components (zero timezone shift)
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

/**
 * فرق الأيام التقويمية المحلية بين تاريخين (toIso - fromIso).
 * يُرجع صفراً أو أكثر (لا يقبل قيماً سالبة للتأخير).
 */
export function daysPastDueLocal(dueDateIso: string, asOfDateIso: string): number {
  const due = localDayNumber(dueDateIso);
  const asOf = localDayNumber(asOfDateIso);
  if (due === null || asOf === null) return 0;
  return Math.max(0, asOf - due);
}

/**
 * إضافة أيام إلى تاريخ محلي YYYY-MM-DD بدون إزاحة UTC.
 */
export function addLocalDaysIso(isoDate: string, days: number): string {
  const base = localDayNumber(isoDate);
  if (base === null) return (isoDate || '').slice(0, 10);
  const dt = new Date((base + Math.round(days)) * 86_400_000);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isPostedInvoiceDoc(inv: Invoice): boolean {
  if (inv.isDeletedAfterSync) return false;
  if (inv.status && inv.status !== 'posted') return false;
  return true;
}

export function isPostedVoucherDoc(v: Voucher): boolean {
  if (v.isDeletedAfterSync) return false;
  if (v.status && v.status !== 'posted') return false;
  return true;
}

export function resolveCustomerPaymentTermsDays(
  customer: Pick<Customer, 'paymentTermsDays'>,
  defaultGraceDays?: number
): number {
  if (typeof customer.paymentTermsDays === 'number' && customer.paymentTermsDays > 0) {
    return Math.round(customer.paymentTermsDays);
  }
  if (typeof defaultGraceDays === 'number' && defaultGraceDays > 0) {
    return Math.round(defaultGraceDays);
  }
  return 30;
}

export interface CustomerLedgerReconciliation {
  customerId: string;
  ledgerBalance: number;
  cachedBalance: number;
  balanceDiff: number;
  hasDiscrepancy: boolean;
}

export interface CustomerOpenDebitItem {
  id: string;
  kind: 'opening' | 'invoice' | 'journal_debit' | 'refund_voucher';
  docNumber: string;
  date: string;
  createdAt: string;
  dueDate: string;
  originalAmount: number;
  remainingAmount: number;
  daysPastDue: number;
  isOverdue: boolean;
}

export interface UnifiedCustomerAgingRow {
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
  responsibleUserId?: string;
  paymentTermsDays: number;
  /** الرصيد الفعلي من الدفتر (مصدر الحقيقة الوحيد) */
  ledgerBalance: number;
  /** الرصيد المخزن بالكاش (للمطابقة واكتشاف الفروقات فقط) */
  cachedBalance: number;
  balanceDiff: number;
  hasBalanceDiscrepancy: boolean;
  /** توافق مع الشاشات السابقة */
  customerName: string;
  totalBalance: number;
  balance: number;
  /** الشرائح المحاسبية: الحالي غير المستحق منفصل تماماً عن المتأخر */
  currentNotYetDue: number;
  bucket0to30: number; // متوافق مع الشاشات السابقة (= currentNotYetDue + bucket1to30 فقط عند الحاجة) — لكن يُستخدم bucket1to30 منفصلاً!
  bucket1to30: number;
  bucket31to60: number;
  bucket61to90: number;
  bucket90Plus: number;
  /** إجمالي المبلغ المستحق فعلياً (المتأخر عن تاريخ الاستحقاق) */
  overdueAmount: number;
  /** بيانات أقدم فاتورة/بند مفتوح غير مسدد */
  oldestOpenInvoiceDate: string;
  oldestDueInvoiceDate: string;
  oldestOpenInvoiceNumber: string;
  oldestOpenInvoiceDueDate: string;
  /** أيام التأخير الفعلية المحسوبة من تاريخ استحقاق أقدم فاتورة مفتوحة (لا تتصفّر بسداد رمزي!) */
  daysOverdue: number;
  maxAgeDays: number;
  /** مؤشرات ثانوية */
  lastPaymentDate: string | null;
  lastPaymentAmount: number;
  daysSinceLastPayment: number | null;
  creditLimit: number | null;
  creditUtilizationPct: number | null;
  isCreditBalance: boolean;
  isOverdue: boolean;
  statusLabel: 'متأخر' | 'منتظم' | 'رصيد دائن';
  statusReason: 'clear' | 'credit_balance' | 'opening_balance_only' | 'within_grace' | 'overdue';
  riskTier: 'urgent' | 'high' | 'medium' | 'low';
  openItems: CustomerOpenDebitItem[];
}

export interface UnifiedCustomerAgingResult {
  /** جميع العملاء المدينين (> 0) */
  rows: UnifiedCustomerAgingRow[];
  /** العملاء المتأخرون فقط (overdueAmount > 0 && daysOverdue > 0) */
  overdueRows: UnifiedCustomerAgingRow[];
  /** العملاء ذوو الرصيد الدائن أو الصفري (<= 0) — لا يُحذفون من التقرير */
  creditBalanceRows: UnifiedCustomerAgingRow[];
  /** جميع العملاء مع فروقات بين الكاش والدفتر */
  discrepancies: CustomerLedgerReconciliation[];
  totals: {
    totalReceivables: number;
    totalCurrentNotYetDue: number;
    totalOverdueAmount: number;
    totalBucket1to30: number;
    totalBucket31to60: number;
    totalBucket61to90: number;
    totalBucket90Plus: number;
    totalCreditBalances: number;
  };
}

/**
 * المحرك الموحد الوحيد لاكتشاف العملاء المتأخرين، أعمار الديون (FIFO + تخصيص يدوي)،
 * وإعادة احتساب رصيد العميل من دفتر الأستاذ كمصدر حقيقة واحد.
 */
export function computeCustomerAgingAndOverdue(params: {
  customers: Customer[];
  invoices: Invoice[];
  vouchers?: Voucher[];
  journalEntries?: JournalEntry[];
  branches?: Branch[];
  regions?: Region[];
  customerGroups?: CustomerGroup[];
  asOfDate: string;
  defaultGraceDays?: number;
  branchId?: string | 'all';
  regionId?: string | 'all';
  groupId?: string | 'all';
  responsibleUserId?: string | 'all';
  arAccountCode?: string;
}): UnifiedCustomerAgingResult {
  const {
    customers,
    invoices,
    vouchers = [],
    journalEntries = [],
    branches = [],
    regions = [],
    customerGroups = [],
    asOfDate,
    defaultGraceDays = 30,
    branchId = 'all',
    regionId = 'all',
    groupId = 'all',
    responsibleUserId = 'all',
    arAccountCode = '1103',
  } = params;

  const cleanAsOf = (asOfDate || '').slice(0, 10);
  const asOfDay = localDayNumber(cleanAsOf);
  const branchNameMap = new Map(branches.map((b) => [b.id, b.name]));
  const regionNameMap = new Map(regions.map((r) => [r.id, r.name]));
  const groupNameMap = new Map(customerGroups.map((g) => [g.id, g.name]));

  // Pre-filter posted docs up to asOfDate (strictly exclude cancelled/void/draft & deleted-after-sync)
  const validInvoices = invoices.filter(
    (inv) =>
      isPostedInvoiceDoc(inv) &&
      (asOfDay === null || (localDayNumber(inv.date) ?? -Infinity) <= asOfDay)
  );
  const validVouchers = vouchers.filter(
    (v) =>
      isPostedVoucherDoc(v) &&
      (asOfDay === null || (localDayNumber(v.date) ?? -Infinity) <= asOfDay)
  );
  const validManualJournals = journalEntries.filter(
    (je) =>
      !je.isReversed &&
      je.referenceType === 'manual' &&
      (asOfDay === null || (localDayNumber(je.date) ?? -Infinity) <= asOfDay)
  );

  // Build quick lookup of documents by partyId
  const invByParty = new Map<string, Invoice[]>();
  for (const inv of validInvoices) {
    if (!inv.partyId || inv.partyId === 'cash_customer') continue;
    const arr = invByParty.get(inv.partyId) || [];
    arr.push(inv);
    invByParty.set(inv.partyId, arr);
  }
  const vchByParty = new Map<string, Voucher[]>();
  for (const v of validVouchers) {
    if (!v.partyId) continue;
    const arr = vchByParty.get(v.partyId) || [];
    arr.push(v);
    vchByParty.set(v.partyId, arr);
  }
  const jeLinesByParty = new Map<
    string,
    Array<{ entry: JournalEntry; debit: number; credit: number; memo?: string; id: string }>
  >();
  for (const je of validManualJournals) {
    for (const line of je.lines) {
      if (!line.partyId) continue;
      const arr = jeLinesByParty.get(line.partyId) || [];
      arr.push({ entry: je, debit: Number(line.debit) || 0, credit: Number(line.credit) || 0, memo: line.memo, id: line.id });
      jeLinesByParty.set(line.partyId, arr);
    }
  }

  const rows: UnifiedCustomerAgingRow[] = [];
  const overdueRows: UnifiedCustomerAgingRow[] = [];
  const creditBalanceRows: UnifiedCustomerAgingRow[] = [];
  const discrepancies: CustomerLedgerReconciliation[] = [];

  const totals = {
    totalReceivables: 0,
    totalCurrentNotYetDue: 0,
    totalOverdueAmount: 0,
    totalBucket1to30: 0,
    totalBucket31to60: 0,
    totalBucket61to90: 0,
    totalBucket90Plus: 0,
    totalCreditBalances: 0,
  };

  for (const cust of customers) {
    if (branchId && branchId !== 'all' && cust.branchId !== branchId) continue;
    if (regionId && regionId !== 'all' && cust.regionId !== regionId) continue;
    if (groupId && groupId !== 'all' && cust.groupId !== groupId) continue;
    if (responsibleUserId && responsibleUserId !== 'all' && cust.responsibleUserId !== responsibleUserId) continue;

    const termsDays = resolveCustomerPaymentTermsDays(cust, defaultGraceDays);
    const custInvs = (invByParty.get(cust.id) || []).filter(
      (inv) => branchId === 'all' || inv.branchId === branchId
    );
    const custVchs = (vchByParty.get(cust.id) || []).filter(
      (v) => branchId === 'all' || v.branchId === branchId
    );
    const custJEs = (jeLinesByParty.get(cust.id) || []).filter(
      (j) => branchId === 'all' || j.entry.branchId === branchId
    );

    // 1. Collect all debit items (chronological FIFO with tie-breaking: date -> createdAt -> docNumber)
    const debitItems: CustomerOpenDebitItem[] = [];
    const openingRaw = roundMoney2(cust.openingBalance || 0);
    const openingDate = (
      cust.ledgerTransferDate ||
      cust.createdAt?.slice(0, 10) ||
      cleanAsOf
    ).slice(0, 10);

    const hasAnyCreditInvoice = custInvs.some(
      (i) => i.type === 'sale' && i.paymentMethod === 'credit'
    );

    if (openingRaw > 0 && (branchId === 'all' || cust.branchId === branchId)) {
      const openingDue = cust.nextPaymentDueDate?.trim()
        ? cust.nextPaymentDueDate.trim().slice(0, 10)
        : addLocalDaysIso(openingDate, termsDays);
      debitItems.push({
        id: `opening-${cust.id}`,
        kind: 'opening',
        docNumber: cust.ledgerBookRef || 'رصيد افتتاحي',
        date: openingDate,
        createdAt: cust.createdAt || openingDate,
        dueDate: openingDue,
        originalAmount: openingRaw,
        remainingAmount: openingRaw,
        daysPastDue: 0,
        isOverdue: false,
      });
    }

    let creditPool = openingRaw < 0 ? Math.abs(openingRaw) : 0;

    // Track linked returns (Credit Notes linked to specific invoices)
    const linkedReturnsByInvId = new Map<string, number>();

    for (const inv of custInvs) {
      if (inv.paymentMethod !== 'credit') continue;
      const amt = roundMoney2(Math.max(0, Number(inv.netTotal) || 0));
      if (amt <= 0) continue;

      if (inv.type === 'sale') {
        const invDue = inv.dueDate?.trim()
          ? inv.dueDate.trim().slice(0, 10)
          : addLocalDaysIso(inv.date, termsDays);
        debitItems.push({
          id: inv.id,
          kind: 'invoice',
          docNumber: inv.invoiceNumber,
          date: inv.date,
          createdAt: inv.createdAt || inv.date,
          dueDate: invDue,
          originalAmount: amt,
          remainingAmount: amt,
          daysPastDue: 0,
          isOverdue: false,
        });
      } else if (inv.type === 'sale_return') {
        if (inv.linkedInvoiceId) {
          linkedReturnsByInvId.set(
            inv.linkedInvoiceId,
            roundMoney2((linkedReturnsByInvId.get(inv.linkedInvoiceId) || 0) + amt)
          );
        } else {
          creditPool = roundMoney2(creditPool + amt);
        }
      }
    }

    // Track receipts, manual allocations, customer refunds (payment_customer), and last payment
    let lastPaymentDate: string | null = null;
    let lastPaymentAmount = 0;

    const sortedReceipts = custVchs
      .filter((v) => v.type === 'receipt_customer')
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) ||
          (a.createdAt || '').localeCompare(b.createdAt || '') ||
          (a.voucherNumber || '').localeCompare(b.voucherNumber || '')
      );

    for (const v of sortedReceipts) {
      const amt = roundMoney2(Math.max(0, Number(v.amount) || 0));
      if (amt <= 0) continue;
      lastPaymentDate = v.date;
      lastPaymentAmount = amt;

      if (v.settlementAllocations && v.settlementAllocations.length > 0) {
        let remainingVch = amt;
        for (const alloc of v.settlementAllocations) {
          const target = debitItems.find((d) => d.kind === 'invoice' && d.id === alloc.invoiceId);
          if (!target) continue;
          const apply = Math.min(remainingVch, target.remainingAmount, roundMoney2(Math.max(0, alloc.amount)));
          if (apply > 0) {
            target.remainingAmount = roundMoney2(target.remainingAmount - apply);
            remainingVch = roundMoney2(remainingVch - apply);
          }
        }
        if (remainingVch > 0) {
          creditPool = roundMoney2(creditPool + remainingVch);
        }
      } else {
        creditPool = roundMoney2(creditPool + amt);
      }
    }

    // Refunds / payments TO customer increase receivable balance
    for (const v of custVchs) {
      if (v.type !== 'payment_customer') continue;
      const amt = roundMoney2(Math.max(0, Number(v.amount) || 0));
      if (amt <= 0) continue;
      debitItems.push({
        id: `vch-pay-${v.id}`,
        kind: 'refund_voucher',
        docNumber: v.voucherNumber,
        date: v.date,
        createdAt: v.createdAt || v.date,
        dueDate: addLocalDaysIso(v.date, termsDays),
        originalAmount: amt,
        remainingAmount: amt,
        daysPastDue: 0,
        isOverdue: false,
      });
    }

    // Manual posted journal entries hitting customer
    for (const jl of custJEs) {
      const dr = roundMoney2(Math.max(0, jl.debit));
      const cr = roundMoney2(Math.max(0, jl.credit));
      if (dr > 0) {
        debitItems.push({
          id: `je-${jl.entry.id}-${jl.id}`,
          kind: 'journal_debit',
          docNumber: jl.entry.entryNumber,
          date: jl.entry.date,
          createdAt: jl.entry.createdAt || jl.entry.date,
          dueDate: addLocalDaysIso(jl.entry.date, termsDays),
          originalAmount: dr,
          remainingAmount: dr,
          daysPastDue: 0,
          isOverdue: false,
        });
      }
      if (cr > 0) {
        creditPool = roundMoney2(creditPool + cr);
      }
    }

    // Apply linked sale returns directly to their referenced invoices
    for (const item of debitItems) {
      if (item.kind !== 'invoice') continue;
      const retAmt = linkedReturnsByInvId.get(item.id) || 0;
      if (retAmt > 0) {
        const applied = Math.min(item.remainingAmount, retAmt);
        item.remainingAmount = roundMoney2(item.remainingAmount - applied);
        const leftover = roundMoney2(retAmt - applied);
        if (leftover > 0) creditPool = roundMoney2(creditPool + leftover);
        linkedReturnsByInvId.delete(item.id);
      }
    }
    // Any unlinked/orphaned return amount enters the FIFO credit pool
    for (const leftover of linkedReturnsByInvId.values()) {
      creditPool = roundMoney2(creditPool + leftover);
    }

    // Sort open debit items OLDEST FIRST (FIFO tie-break: date -> createdAt -> docNumber)
    debitItems.sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.createdAt.localeCompare(b.createdAt) ||
        a.docNumber.localeCompare(b.docNumber)
    );

    // Apply credit pool strictly FIFO against oldest open debit items!
    let unappliedCredit = creditPool;
    for (const item of debitItems) {
      if (unappliedCredit <= 0) break;
      const applied = Math.min(item.remainingAmount, unappliedCredit);
      item.remainingAmount = roundMoney2(item.remainingAmount - applied);
      unappliedCredit = roundMoney2(unappliedCredit - applied);
    }

    // Compute exact ledger balance (single source of truth)
    const remainingTotalDebit = roundMoney2(
      debitItems.reduce((s, d) => s + d.remainingAmount, 0)
    );
    const ledgerBalance = roundMoney2(remainingTotalDebit - unappliedCredit);
    const cachedBalance = roundMoney2(cust.balance || 0);
    const balanceDiff = roundMoney2(ledgerBalance - cachedBalance);
    const hasBalanceDiscrepancy =
      branchId === 'all' && Math.abs(balanceDiff) > 0.05;

    if (hasBalanceDiscrepancy) {
      discrepancies.push({
        customerId: cust.id,
        ledgerBalance,
        cachedBalance,
        balanceDiff,
        hasDiscrepancy: true,
      });
    }

    // Fallback last payment date/amount only as secondary indicator
    const effectiveLastPayDate = lastPaymentDate || cust.lastPaymentDate || null;
    const daysSinceLastPayment = effectiveLastPayDate
      ? daysPastDueLocal(effectiveLastPayDate, cleanAsOf)
      : null;

    const creditLimit =
      typeof cust.creditLimit === 'number' && cust.creditLimit > 0 ? cust.creditLimit : null;
    const creditUtilizationPct =
      creditLimit && ledgerBalance > 0
        ? roundMoney2((ledgerBalance / creditLimit) * 100)
        : null;

    // Handle credit/zero balance customers (NEVER drop them!)
    if (ledgerBalance <= 0) {
      const creditRow: UnifiedCustomerAgingRow = {
        customerId: cust.id,
        accountCode: cust.code || arAccountCode,
        code: cust.code,
        name: cust.name,
        customerName: cust.name,
        phone: cust.phone,
        branchId: cust.branchId,
        branchName: branchNameMap.get(cust.branchId) || 'فرع',
        regionId: cust.regionId,
        regionName: regionNameMap.get(cust.regionId) || '—',
        groupId: cust.groupId,
        groupName: groupNameMap.get(cust.groupId) || '—',
        responsibleUserId: cust.responsibleUserId,
        paymentTermsDays: termsDays,
        ledgerBalance,
        cachedBalance,
        balanceDiff,
        hasBalanceDiscrepancy,
        totalBalance: ledgerBalance,
        balance: ledgerBalance,
        currentNotYetDue: 0,
        bucket0to30: 0,
        bucket1to30: 0,
        bucket31to60: 0,
        bucket61to90: 0,
        bucket90Plus: 0,
        overdueAmount: 0,
        oldestOpenInvoiceDate: '',
        oldestDueInvoiceDate: '',
        oldestOpenInvoiceNumber: '',
        oldestOpenInvoiceDueDate: '',
        daysOverdue: 0,
        maxAgeDays: 0,
        lastPaymentDate: effectiveLastPayDate,
        lastPaymentAmount,
        daysSinceLastPayment,
        creditLimit,
        creditUtilizationPct,
        isCreditBalance: ledgerBalance < 0,
        isOverdue: false,
        statusLabel: ledgerBalance < 0 ? 'رصيد دائن' : 'منتظم',
        statusReason: ledgerBalance < 0 ? 'credit_balance' : 'clear',
        riskTier: 'low',
        openItems: [],
      };
      creditBalanceRows.push(creditRow);
      if (ledgerBalance < 0) {
        totals.totalCreditBalances = roundMoney2(totals.totalCreditBalances + Math.abs(ledgerBalance));
      }
      continue;
    }

    // Calculate aging buckets strictly from open remaining items and their dueDate
    const openItems = debitItems.filter((d) => d.remainingAmount > 0.005);
    const hasExplicitDueDate = Boolean(cust.nextPaymentDueDate?.trim());
    const isOpeningOnlyNoDue =
      !hasAnyCreditInvoice && !hasExplicitDueDate && openItems.every((d) => d.kind === 'opening');

    let currentNotYetDue = 0;
    let bucket1to30 = 0;
    let bucket31to60 = 0;
    let bucket61to90 = 0;
    let bucket90Plus = 0;
    let maxDaysPastDue = 0;
    let oldestOpen: CustomerOpenDebitItem | null = null;
    let oldestOverdue: CustomerOpenDebitItem | null = null;

    for (const item of openItems) {
      const days = isOpeningOnlyNoDue ? 0 : daysPastDueLocal(item.dueDate, cleanAsOf);
      item.daysPastDue = days;
      item.isOverdue = days > 0;

      if (!oldestOpen) oldestOpen = item;
      if (days > 0 && !oldestOverdue) oldestOverdue = item;
      if (days > maxDaysPastDue) maxDaysPastDue = days;

      if (days <= 0) {
        currentNotYetDue = roundMoney2(currentNotYetDue + item.remainingAmount);
      } else if (days <= 30) {
        bucket1to30 = roundMoney2(bucket1to30 + item.remainingAmount);
      } else if (days <= 60) {
        bucket31to60 = roundMoney2(bucket31to60 + item.remainingAmount);
      } else if (days <= 90) {
        bucket61to90 = roundMoney2(bucket61to90 + item.remainingAmount);
      } else {
        bucket90Plus = roundMoney2(bucket90Plus + item.remainingAmount);
      }
    }

    const overdueAmount = roundMoney2(bucket1to30 + bucket31to60 + bucket61to90 + bucket90Plus);
    const isOverdue = overdueAmount > 0 && maxDaysPastDue > 0;

    // Smart risk tier based on overdue/terms ratio + credit limit utilization + secondary payment recency
    const overdueRatio = termsDays > 0 ? maxDaysPastDue / termsDays : 0;
    let riskTier: UnifiedCustomerAgingRow['riskTier'] = 'low';
    if (
      overdueRatio >= 2 ||
      (creditUtilizationPct !== null && creditUtilizationPct >= 100 && isOverdue) ||
      maxDaysPastDue >= 90
    ) {
      riskTier = 'urgent';
    } else if (
      overdueRatio >= 1 ||
      (creditUtilizationPct !== null && creditUtilizationPct > 85) ||
      maxDaysPastDue >= 31
    ) {
      riskTier = 'high';
    } else if (isOverdue || (creditUtilizationPct !== null && creditUtilizationPct >= 70)) {
      riskTier = 'medium';
    }

    const anchorItem = oldestOverdue || oldestOpen;
    const row: UnifiedCustomerAgingRow = {
      customerId: cust.id,
      accountCode: cust.code || arAccountCode,
      code: cust.code,
      name: cust.name,
      customerName: cust.name,
      phone: cust.phone,
      branchId: cust.branchId,
      branchName: branchNameMap.get(cust.branchId) || 'فرع',
      regionId: cust.regionId,
      regionName: regionNameMap.get(cust.regionId) || '—',
      groupId: cust.groupId,
      groupName: groupNameMap.get(cust.groupId) || '—',
      responsibleUserId: cust.responsibleUserId,
      paymentTermsDays: termsDays,
      ledgerBalance,
      cachedBalance,
      balanceDiff,
      hasBalanceDiscrepancy,
      totalBalance: ledgerBalance,
      balance: ledgerBalance,
      currentNotYetDue,
      bucket0to30: roundMoney2(currentNotYetDue + bucket1to30),
      bucket1to30,
      bucket31to60,
      bucket61to90,
      bucket90Plus,
      overdueAmount,
      oldestOpenInvoiceDate: anchorItem?.date || '',
      oldestDueInvoiceDate: anchorItem?.date || '',
      oldestOpenInvoiceNumber: anchorItem?.docNumber || '',
      oldestOpenInvoiceDueDate: anchorItem?.dueDate || '',
      daysOverdue: maxDaysPastDue,
      maxAgeDays: maxDaysPastDue,
      lastPaymentDate: effectiveLastPayDate,
      lastPaymentAmount,
      daysSinceLastPayment,
      creditLimit,
      creditUtilizationPct,
      isCreditBalance: false,
      isOverdue,
      statusLabel: isOverdue ? 'متأخر' : 'منتظم',
      statusReason: isOverdue
        ? 'overdue'
        : isOpeningOnlyNoDue
          ? 'opening_balance_only'
          : 'within_grace',
      riskTier,
      openItems,
    };

    rows.push(row);
    if (isOverdue) overdueRows.push(row);

    totals.totalReceivables = roundMoney2(totals.totalReceivables + ledgerBalance);
    totals.totalCurrentNotYetDue = roundMoney2(totals.totalCurrentNotYetDue + currentNotYetDue);
    totals.totalOverdueAmount = roundMoney2(totals.totalOverdueAmount + overdueAmount);
    totals.totalBucket1to30 = roundMoney2(totals.totalBucket1to30 + bucket1to30);
    totals.totalBucket31to60 = roundMoney2(totals.totalBucket31to60 + bucket31to60);
    totals.totalBucket61to90 = roundMoney2(totals.totalBucket61to90 + bucket61to90);
    totals.totalBucket90Plus = roundMoney2(totals.totalBucket90Plus + bucket90Plus);
  }

  rows.sort((a, b) => b.daysOverdue - a.daysOverdue || b.overdueAmount - a.overdueAmount || b.ledgerBalance - a.ledgerBalance);
  overdueRows.sort((a, b) => b.daysOverdue - a.daysOverdue || b.overdueAmount - a.overdueAmount);
  creditBalanceRows.sort((a, b) => a.ledgerBalance - b.ledgerBalance);

  return {
    rows,
    overdueRows,
    creditBalanceRows,
    discrepancies,
    totals,
  };
}
