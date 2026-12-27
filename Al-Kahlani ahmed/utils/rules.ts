import type {
  AppState,
  Customer,
  EligibilityResult,
  InventoryItem,
  Invoice,
  InvoiceLine,
  SpecialItemGroup,
  UnitDisplayMode,
  UserRole,
  Voucher,
} from '../types/accounting';
import {
  addLocalDaysIso,
  computeCustomerAgingAndOverdue,
  daysPastDueLocal,
} from './customerAgingEngine';

export const JUNIOR_BLOCK_MESSAGE =
  'هذا الصنف مخصص للعملاء المؤهلين فقط، ولا يمكن بيعه لهذا العميل';

export function daysBetween(fromIso: string, toIso: string): number {
  return daysPastDueLocal(fromIso, toIso);
}

export const daysBetweenIso = daysBetween;

export function getItemTotalStock(item: InventoryItem): number {
  return Object.values(item.stockByWarehouse).reduce((sum, qty) => sum + Number(qty || 0), 0);
}

export function getItemWarehouseStock(item: InventoryItem, warehouseId: string): number {
  return Number(item.stockByWarehouse[warehouseId] || 0);
}

/**
 * Formats an item stock quantity (stored in item's smallest base unit)
 * according to the chosen UnitDisplayMode:
 * - 'smallest': base unit count (e.g. "26 حبة")
 * - 'largest': highest applicable pack unit + remainder (e.g. "1 كرتون + 2 حبة")
 * - 'hierarchy': full hierarchical breakdown from largest pack to smallest unit (e.g. "1 كرتون · 1 باكت · 2 حبة")
 */
export function formatStockDisplay(
  totalBaseQty: number,
  item: Pick<InventoryItem, 'unit' | 'extraUnits'>,
  mode: UnitDisplayMode = 'smallest'
): string {
  const safeQty = roundMoney(Number(totalBaseQty) || 0);
  const baseUnit = item.unit || 'وحدة';
  const sign = safeQty < 0 ? '-' : '';
  const absQty = Math.abs(safeQty);

  if (mode === 'smallest' || !item.extraUnits || item.extraUnits.length === 0) {
    return `${sign}${absQty.toLocaleString('en-US')} ${baseUnit}`;
  }

  const sortedPacks = [...item.extraUnits]
    .filter((u) => Number(u.packFactor) > 1 && u.unitName?.trim())
    .sort((a, b) => b.packFactor - a.packFactor);

  if (sortedPacks.length === 0 || absQty === 0) {
    return `${sign}${absQty.toLocaleString('en-US')} ${baseUnit}`;
  }

  if (mode === 'largest') {
    const fittingPack = sortedPacks.find((p) => absQty >= p.packFactor - 0.0001);
    if (!fittingPack) {
      return `${sign}${absQty.toLocaleString('en-US')} ${baseUnit}`;
    }
    const whole = Math.floor((absQty + 0.0001) / fittingPack.packFactor);
    const rem = roundMoney(absQty - whole * fittingPack.packFactor);
    if (rem <= 0.001) {
      return `${sign}${whole.toLocaleString('en-US')} ${fittingPack.unitName}`;
    }
    return `${sign}${whole.toLocaleString('en-US')} ${fittingPack.unitName} + ${rem.toLocaleString('en-US')} ${baseUnit}`;
  }

  // hierarchy mode: break down greedily from largest pack to base unit
  const parts: string[] = [];
  let remaining = absQty;
  for (const pack of sortedPacks) {
    if (remaining >= pack.packFactor - 0.0001) {
      const count = Math.floor((remaining + 0.0001) / pack.packFactor);
      if (count > 0) {
        parts.push(`${count.toLocaleString('en-US')} ${pack.unitName}`);
        remaining = roundMoney(remaining - count * pack.packFactor);
      }
    }
  }
  if (remaining > 0.001 || parts.length === 0) {
    parts.push(`${remaining.toLocaleString('en-US')} ${baseUnit}`);
  }
  return `${sign}${parts.join(' · ')}`;
}

/**
 * Core Section 6 Smart Rule Engine:
 * Evaluates whether a customer is eligible to purchase an item linked to a SpecialItemGroup,
 * and determines the enforcement decision based on the current user's role.
 */
export function evaluateSpecialItemEligibility(params: {
  item: InventoryItem;
  specialGroup: SpecialItemGroup | null;
  customer: Customer | null;
  userRole: UserRole;
  referenceDate: string; // YYYY-MM-DD
  currency?: string;
}): EligibilityResult {
  const { item, specialGroup, customer, userRole, referenceDate, currency = 'ريال' } = params;

  if (!item.specialGroupId || !specialGroup) {
    return {
      isSpecial: false,
      eligible: true,
      groupName: null,
      reasons: [],
      currentDebt: customer?.balance ?? 0,
      maxDebtLimit: null,
      debtExceeded: false,
      daysSinceLastPayment: null,
      gracePeriodDays: null,
      graceExceeded: false,
      decision: 'allow',
      message: 'صنف عادي متاح للبيع لجميع العملاء.',
    };
  }

  // Cash walk-in customer (no account) is ineligible for special credit-verified items unless admin/trusted
  if (!customer) {
    const reasons = ['يجب اختيار عميل مسجل للتحقق من شروط الأصناف المميزة.'];
    if (userRole === 'junior') {
      return {
        isSpecial: true,
        eligible: false,
        groupName: specialGroup.name,
        reasons,
        currentDebt: 0,
        maxDebtLimit: specialGroup.maxDebtLimit,
        debtExceeded: false,
        daysSinceLastPayment: null,
        gracePeriodDays: specialGroup.gracePeriodDays,
        graceExceeded: false,
        decision: 'block',
        message: JUNIOR_BLOCK_MESSAGE,
      };
    }
    if (userRole === 'trusted') {
      return {
        isSpecial: true,
        eligible: false,
        groupName: specialGroup.name,
        reasons,
        currentDebt: 0,
        maxDebtLimit: specialGroup.maxDebtLimit,
        debtExceeded: false,
        daysSinceLastPayment: null,
        gracePeriodDays: specialGroup.gracePeriodDays,
        graceExceeded: false,
        decision: 'warn_override',
        message: `تحذير: الصنف ضمن مجموعة "${specialGroup.name}" ولم يتم تحديد عميل مسجل.`,
      };
    }
    return {
      isSpecial: true,
      eligible: false,
      groupName: specialGroup.name,
      reasons,
      currentDebt: 0,
      maxDebtLimit: specialGroup.maxDebtLimit,
      debtExceeded: false,
      daysSinceLastPayment: null,
      gracePeriodDays: specialGroup.gracePeriodDays,
      graceExceeded: false,
      decision: 'allow_admin_notice',
      message: `ملاحظة للمدير: بيع صنف مميز (${specialGroup.name}) لعميل غير مسجل.`,
    };
  }

  const reasons: string[] = [];
  const currentDebt = Number(customer.balance || 0);
  const maxDebtLimit = specialGroup.maxDebtLimit;
  const gracePeriodDays = specialGroup.gracePeriodDays;

  const debtExceeded = maxDebtLimit !== null && currentDebt > maxDebtLimit;
  if (debtExceeded && maxDebtLimit !== null) {
    reasons.push(
      `دين العميل الحالي (${currentDebt.toLocaleString('en-US')} ${currency}) يتجاوز الحد الأقصى المسموح (${maxDebtLimit.toLocaleString('en-US')} ${currency})`
    );
  }

  let daysSinceLastPayment: number | null = null;
  let graceExceeded = false;

  if (gracePeriodDays !== null) {
    if (!customer.lastPaymentDate) {
      graceExceeded = true;
      reasons.push(`لم يقم العميل بأي عملية سداد مسجلة (فترة السماح ${gracePeriodDays} يوماً)`);
    } else {
      daysSinceLastPayment = daysBetween(customer.lastPaymentDate, referenceDate);
      if (daysSinceLastPayment > gracePeriodDays) {
        graceExceeded = true;
        reasons.push(
          `آخر سداد للعميل كان قبل ${daysSinceLastPayment} يوماً (يتجاوز فترة السماح ${gracePeriodDays} يوماً)`
        );
      }
    }
  } else if (customer.lastPaymentDate) {
    daysSinceLastPayment = daysBetween(customer.lastPaymentDate, referenceDate);
  }

  const eligible = !debtExceeded && !graceExceeded;

  if (eligible) {
    return {
      isSpecial: true,
      eligible: true,
      groupName: specialGroup.name,
      reasons: [],
      currentDebt,
      maxDebtLimit,
      debtExceeded: false,
      daysSinceLastPayment,
      gracePeriodDays,
      graceExceeded: false,
      decision: 'allow',
      message: `العميل مؤهل لشراء أصناف مجموعة "${specialGroup.name}".`,
    };
  }

  if (userRole === 'junior') {
    return {
      isSpecial: true,
      eligible: false,
      groupName: specialGroup.name,
      reasons,
      currentDebt,
      maxDebtLimit,
      debtExceeded,
      daysSinceLastPayment,
      gracePeriodDays,
      graceExceeded,
      decision: 'block',
      message: JUNIOR_BLOCK_MESSAGE,
    };
  }

  if (userRole === 'trusted') {
    return {
      isSpecial: true,
      eligible: false,
      groupName: specialGroup.name,
      reasons,
      currentDebt,
      maxDebtLimit,
      debtExceeded,
      daysSinceLastPayment,
      gracePeriodDays,
      graceExceeded,
      decision: 'warn_override',
      message: `تحذير: العميل "${customer.name}" غير مؤهل لمجموعة "${specialGroup.name}". يمكنك التجاوز بصلاحية الموظف الموثوق.`,
    };
  }

  return {
    isSpecial: true,
    eligible: false,
    groupName: specialGroup.name,
    reasons,
    currentDebt,
    maxDebtLimit,
    debtExceeded,
    daysSinceLastPayment,
    gracePeriodDays,
    graceExceeded,
    decision: 'allow_admin_notice',
    message: `سماح مباشر لمدير النظام: العميل غير مستوفٍ لشروط "${specialGroup.name}".`,
  };
}

export function calculateInvoiceTotals(
  lines: Pick<InvoiceLine, 'quantity' | 'unitPrice' | 'costPrice'>[],
  discount: number
): { subtotal: number; discount: number; netTotal: number; totalCost: number } {
  const subtotal = roundMoney(
    lines.reduce((sum, l) => sum + Number(l.quantity || 0) * Number(l.unitPrice || 0), 0)
  );
  const safeDiscount = roundMoney(Math.max(0, Math.min(Number(discount || 0), subtotal)));
  const netTotal = roundMoney(subtotal - safeDiscount);
  const totalCost = roundMoney(
    lines.reduce((sum, l) => sum + Number(l.quantity || 0) * Number(l.costPrice || 0), 0)
  );
  return { subtotal, discount: safeDiscount, netTotal, totalCost };
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatMoney(value: number, symbol = 'ر.ي'): string {
  const formatted = Number(value || 0).toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  return `${formatted} ${symbol}`;
}

export { scopeByBranch as filterByBranch };

export function scopeByBranch<T extends { branchId: string | null }>(
  records: T[],
  activeBranchId: string | 'all',
  userRole: UserRole,
  userBranchId: string,
  includeGlobal = false
): T[] {
  if (userRole !== 'admin') {
    return records.filter(
      (r) => r.branchId === userBranchId || (includeGlobal && r.branchId === null)
    );
  }
  if (activeBranchId === 'all') {
    return records;
  }
  return records.filter(
    (r) => r.branchId === activeBranchId || (includeGlobal && r.branchId === null)
  );
}

export interface CustomerOverdueStatus {
  hasDebt: boolean;
  hasNewWithdrawals: boolean;
  isOverdue: boolean;
  daysSinceActivity: number | null;
  overdueDays: number;
  overdueAmount: number;
  currentNotYetDue: number;
  ledgerBalance: number;
  cachedBalance: number;
  balanceDiff: number;
  dueDate: string | null;
  oldestOpenInvoiceNumber?: string;
  oldestOpenInvoiceDate?: string;
  statusLabel: 'متأخر' | 'منتظم' | 'رصيد دائن';
  graceDays: number;
  statusReason: 'clear' | 'credit_balance' | 'opening_balance_only' | 'within_grace' | 'overdue';
}

export function evaluateCustomerOverdueStatus(
  customer: Customer,
  invoices: Invoice[],
  graceDaysInput: number | undefined,
  referenceDate: string,
  vouchers?: Voucher[],
  journalEntries?: AppState['journalEntries']
): CustomerOverdueStatus {
  const graceDays =
    typeof customer.paymentTermsDays === 'number' && customer.paymentTermsDays > 0
      ? customer.paymentTermsDays
      : typeof graceDaysInput === 'number' && graceDaysInput > 0
        ? graceDaysInput
        : 30;

  const aging = computeCustomerAgingAndOverdue({
    customers: [customer],
    invoices,
    vouchers,
    journalEntries,
    asOfDate: referenceDate,
    defaultGraceDays: graceDays,
  });

  const row = aging.rows[0] || aging.creditBalanceRows[0];
  if (!row) {
    return {
      hasDebt: false,
      hasNewWithdrawals: false,
      isOverdue: false,
      daysSinceActivity: null,
      overdueDays: 0,
      overdueAmount: 0,
      currentNotYetDue: 0,
      ledgerBalance: 0,
      cachedBalance: roundMoney(customer.balance || 0),
      balanceDiff: roundMoney(-(customer.balance || 0)),
      dueDate: customer.nextPaymentDueDate?.trim() || null,
      statusLabel: 'منتظم',
      graceDays,
      statusReason: 'clear',
    };
  }

  return {
    hasDebt: row.ledgerBalance > 0,
    hasNewWithdrawals: row.openItems.some((d) => d.kind === 'invoice'),
    isOverdue: row.isOverdue,
    daysSinceActivity: row.daysSinceLastPayment,
    overdueDays: row.daysOverdue,
    overdueAmount: row.overdueAmount,
    currentNotYetDue: row.currentNotYetDue,
    ledgerBalance: row.ledgerBalance,
    cachedBalance: row.cachedBalance,
    balanceDiff: row.balanceDiff,
    dueDate: row.oldestOpenInvoiceDueDate || customer.nextPaymentDueDate?.trim() || null,
    oldestOpenInvoiceNumber: row.oldestOpenInvoiceNumber || undefined,
    oldestOpenInvoiceDate: row.oldestOpenInvoiceDate || undefined,
    statusLabel: row.statusLabel,
    graceDays: row.paymentTermsDays,
    statusReason: row.statusReason,
  };
}

export interface SystemAlerts {
  overdueCustomers: Array<{
    customer: Customer;
    daysSincePayment: number | null;
    overdueDays: number;
    overdueAmount: number;
    dueDate: string | null;
    graceDays: number;
  }>;
  lowStockItems: Array<{
    item: InventoryItem;
    totalStock: number;
  }>;
  pendingTransfersCount: number;
}

export function computeSystemAlerts(
  state: AppState,
  activeBranchId: string | 'all',
  userRole: UserRole,
  userBranchId: string,
  referenceDate: string
): SystemAlerts {
  const customers = scopeByBranch(state.customers, activeBranchId, userRole, userBranchId);
  const items = scopeByBranch(state.items, activeBranchId, userRole, userBranchId);
  const graceDays = state.settings.defaultGraceAlertDays || 30;
  const effectiveBranch = userRole !== 'admin' ? userBranchId : activeBranchId;

  const aging = computeCustomerAgingAndOverdue({
    customers,
    invoices: state.invoices,
    vouchers: state.vouchers,
    journalEntries: state.journalEntries,
    branches: state.branches,
    regions: state.regions,
    customerGroups: state.customerGroups,
    asOfDate: referenceDate,
    defaultGraceDays: graceDays,
    branchId: effectiveBranch,
  });

  const custById = new Map(customers.map((c) => [c.id, c]));
  const overdueCustomers = aging.overdueRows
    .map((row) => ({
      customer: custById.get(row.customerId)!,
      daysSincePayment: row.daysSinceLastPayment,
      overdueDays: row.daysOverdue,
      overdueAmount: row.overdueAmount,
      dueDate: row.oldestOpenInvoiceDueDate || null,
      graceDays: row.paymentTermsDays,
    }))
    .filter((entry) => Boolean(entry.customer))
    .sort((a, b) => b.overdueDays - a.overdueDays || b.overdueAmount - a.overdueAmount);

  const whList = state.warehouses || [];
  const scopedWhIds = new Set(
    whList
      .filter((w) => effectiveBranch === 'all' || w.branchId === effectiveBranch)
      .map((w) => w.id)
  );

  const lowStockItems = items
    .filter((item) => {
      const meta = item as unknown as { isArchived?: boolean; deleted?: boolean; isDeletedAfterSync?: boolean };
      if (meta.isArchived || meta.deleted || meta.isDeletedAfterSync) return false;
      return Number(item.reorderLevel) > 0;
    })
    .map((item) => {
      const matchingEntries = Object.entries(item.stockByWarehouse || {}).filter(([whId]) =>
        scopedWhIds.size === 0 ? true : scopedWhIds.has(whId)
      );
      const totalStock = matchingEntries.reduce((sum, [, qty]) => sum + (Number(qty) || 0), 0);
      return { item, totalStock, hasWarehouseEntry: matchingEntries.length > 0 };
    })
    .filter((entry) => entry.hasWarehouseEntry && entry.totalStock <= Number(entry.item.reorderLevel))
    .map(({ item, totalStock }) => ({ item, totalStock }))
    .sort((a, b) => a.totalStock - b.totalStock);

  const pendingTransfersCount = state.stockTransfers.filter((t) => {
    if (t.status !== 'pending') return false;
    if (userRole !== 'admin') {
      return t.toBranchId === userBranchId || t.fromBranchId === userBranchId;
    }
    if (activeBranchId === 'all') return true;
    return t.toBranchId === activeBranchId || t.fromBranchId === activeBranchId;
  }).length;

  return { overdueCustomers, lowStockItems, pendingTransfersCount };
}

export interface StatementRow {
  id: string;
  date: string;
  refNumber: string;
  description: string;
  debit: number; // مدين (increases customer debt)
  credit: number; // دائن (reduces customer debt)
  runningBalance: number;
}

export function buildCustomerStatement(params: {
  customer: Customer;
  invoices: Invoice[];
  vouchers: Voucher[];
  fromDate?: string;
  toDate?: string;
}): {
  openingPeriodBalance: number;
  rows: StatementRow[];
  totalDebit: number;
  totalCredit: number;
  closingBalance: number;
} {
  const { customer, invoices, vouchers, fromDate, toDate } = params;

  type RawTx = { id: string; date: string; createdAt: string; refNumber: string; description: string; debit: number; credit: number };
  const txs: RawTx[] = [];

  for (const inv of invoices) {
    if (inv.partyId !== customer.id) continue;
    if (inv.type === 'sale') {
      txs.push({
        id: `inv-${inv.id}`,
        date: inv.date,
        createdAt: inv.createdAt,
        refNumber: inv.invoiceNumber,
        description: `فاتورة مبيعات (${inv.paymentMethod === 'cash' ? 'نقدي' : 'آجل'})`,
        debit: inv.netTotal,
        credit: inv.paymentMethod === 'cash' ? inv.netTotal : 0,
      });
    } else if (inv.type === 'sale_return') {
      txs.push({
        id: `ret-${inv.id}`,
        date: inv.date,
        createdAt: inv.createdAt,
        refNumber: inv.invoiceNumber,
        description: `مردود مبيعات (${inv.paymentMethod === 'cash' ? 'صرف نقدي' : 'تخفيض ذمة'})`,
        debit: inv.paymentMethod === 'cash' ? inv.netTotal : 0,
        credit: inv.netTotal,
      });
    }
  }

  for (const v of vouchers) {
    if (v.partyId !== customer.id || v.type !== 'receipt_customer') continue;
    txs.push({
      id: `vch-${v.id}`,
      date: v.date,
      createdAt: v.createdAt,
      refNumber: v.voucherNumber,
      description: `سند قبض — ${v.notes || 'تسديد دفعة'}`,
      debit: 0,
      credit: v.amount,
    });
  }

  txs.sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));

  let openingPeriodBalance = customer.openingBalance;
  const rows: StatementRow[] = [];
  let totalDebit = 0;
  let totalCredit = 0;

  for (const tx of txs) {
    if (fromDate && tx.date < fromDate) {
      openingPeriodBalance = roundMoney(openingPeriodBalance + tx.debit - tx.credit);
      continue;
    }
    if (toDate && tx.date > toDate) continue;
    totalDebit = roundMoney(totalDebit + tx.debit);
    totalCredit = roundMoney(totalCredit + tx.credit);
    const prev = rows.length ? rows[rows.length - 1].runningBalance : openingPeriodBalance;
    rows.push({
      id: tx.id,
      date: tx.date,
      refNumber: tx.refNumber,
      description: tx.description,
      debit: tx.debit,
      credit: tx.credit,
      runningBalance: roundMoney(prev + tx.debit - tx.credit),
    });
  }

  const closingBalance = rows.length
    ? rows[rows.length - 1].runningBalance
    : openingPeriodBalance;

  return { openingPeriodBalance, rows, totalDebit, totalCredit, closingBalance };
}

export function getRoleLabel(role: UserRole): string {
  switch (role) {
    case 'admin':
      return 'مدير عام';
    case 'branch_manager':
      return 'مدير فرع';
    case 'trusted':
      return 'موظف موثوق';
    case 'junior':
      return 'موظف مبتدئ';
  }
}

export function addDaysToIso(isoDate: string, days: number): string {
  return addLocalDaysIso(isoDate, days);
}

export function getPlanDurationDays(plan: 'annual' | 'semi_annual' | 'monthly' | 'trial'): number {
  switch (plan) {
    case 'annual':
      return 365;
    case 'semi_annual':
      return 182;
    case 'monthly':
      return 30;
    case 'trial':
      return 14;
  }
}

export function getPlanLabel(plan: 'annual' | 'semi_annual' | 'monthly' | 'trial'): string {
  switch (plan) {
    case 'annual':
      return 'اشتراك سنوي (365 يوماً)';
    case 'semi_annual':
      return 'نصف سنوي (6 أشهر)';
    case 'monthly':
      return 'شهري (30 يوماً)';
    case 'trial':
      return 'تجريبي (14 يوماً)';
  }
}

export function generateLicenseKey(year = 2026): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const block = () =>
    Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  return `ALK-${year}-${block()}-${block()}`;
}

export function daysRemaining(endDateIso: string, referenceDateIso: string): number {
  const end = new Date(`${endDateIso.slice(0, 10)}T00:00:00Z`).getTime();
  const ref = new Date(`${referenceDateIso.slice(0, 10)}T00:00:00Z`).getTime();
  if (Number.isNaN(end) || Number.isNaN(ref)) return 0;
  return Math.ceil((end - ref) / (1000 * 60 * 60 * 24));
}

export function getInvoiceTypeLabel(type: Invoice['type']): string {
  switch (type) {
    case 'sale':
      return 'فاتورة مبيعات';
    case 'purchase':
      return 'فاتورة مشتريات';
    case 'sale_return':
      return 'مردود مبيعات';
    case 'purchase_return':
      return 'مردود مشتريات';
  }
}

export function getVoucherTypeLabel(type: Voucher['type']): string {
  switch (type) {
    case 'receipt_customer':
      return 'قبض من عميل';
    case 'payment_customer':
      return 'صرف / رد مبلغ لعميل';
    case 'payment_supplier':
      return 'صرف إلى مورد';
    case 'salary_payment':
      return 'صرف راتب موظف';
    case 'general_expense':
      return 'صرف مصروف عام';
    case 'bank_deposit':
      return 'إيداع بنكي';
    case 'bank_withdrawal':
      return 'سحب من البنك';
  }
}

export function getVoucherDirection(type: Voucher['type']): 'in' | 'out' {
  if (type === 'receipt_customer' || type === 'bank_withdrawal') return 'in';
  return 'out';
}

export function exportToCsv(filename: string, headers: string[], rows: Array<Array<string | number>>): void {
  const escapeCell = (cell: string | number) => {
    const str = String(cell ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csvContent =
    '\uFEFF' +
    [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
  const androidBridge =
    typeof window !== 'undefined'
      ? (window as unknown as {
          AlKahlaniAndroid?: { saveTextFile?: (name: string, data: string, mime: string) => boolean };
        }).AlKahlaniAndroid
      : undefined;
  if (androidBridge?.saveTextFile) {
    try {
      const saved = androidBridge.saveTextFile(filename, csvContent, 'text/csv;charset=utf-8');
      if (saved) return;
    } catch {
      // fall through to browser download
    }
  }
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
