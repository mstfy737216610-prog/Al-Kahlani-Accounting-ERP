import type {
  Branch,
  Cashbox,
  CashTransfer,
  Invoice,
  NavSection,
  Voucher,
} from '../types/accounting';
import { isPostedInvoiceDoc, isPostedVoucherDoc } from './customerAgingEngine';
import { roundMoney } from './rules';

export interface DailyMovementRow {
  id: string;
  date: string;
  docNumber: string;
  category:
    | 'sale_cash'
    | 'receipt_voucher'
    | 'cash_transfer_in'
    | 'purchase_return_cash'
    | 'purchase_cash'
    | 'payment_voucher'
    | 'expense'
    | 'worker_expense'
    | 'sale_return_cash'
    | 'cash_transfer_out'
    | 'sale_credit'
    | 'purchase_credit'
    | 'sale_return_credit'
    | 'purchase_return_credit';
  label: string;
  partyOrDetail: string;
  branchId: string;
  branchName: string;
  cashboxId?: string;
  cashboxName?: string;
  currency: string;
  amount: number;
  isCash: boolean;
  direction: 'in' | 'out' | 'credit_receivable' | 'credit_payable';
  targetNav: NavSection;
  targetRecordId: string;
  userName?: string;
}

export interface CashboxDailySummary {
  cashboxId: string;
  cashboxName: string;
  branchId: string;
  branchName: string;
  currency: string;
  openingBalance: number;
  totalIn: number;
  totalOut: number;
  netMovement: number;
  closingBalance: number;
}

export interface CurrencyDailyTotals {
  currency: string;
  openingBalance: number;
  totalCashIn: number;
  totalCashOut: number;
  netCashMovement: number;
  closingBalance: number;
  totalCreditSales: number;
  totalCreditPurchases: number;
}

export interface DailyMovementReport {
  fromDate: string;
  toDate: string;
  branchScope: string;
  cashboxSummaries: CashboxDailySummary[];
  cashInflows: DailyMovementRow[];
  cashOutflows: DailyMovementRow[];
  creditMovements: DailyMovementRow[];
  totalsByCurrency: CurrencyDailyTotals[];
  totals: {
    openingBalance: number;
    totalCashIn: number;
    totalCashOut: number;
    netCashMovement: number;
    closingBalance: number;
    totalCreditSales: number;
    totalCreditPurchases: number;
    totalCreditSaleReturns: number;
    totalCreditPurchaseReturns: number;
  };
}

function getDocCurrency(doc: { currency?: string } | undefined, fallback = 'YER'): string {
  return (doc?.currency || fallback).trim() || fallback;
}

function isInvoiceInDate(date: string, fromDate: string, toDate: string): boolean {
  const d = (date || '').slice(0, 10);
  if (fromDate && d < fromDate) return false;
  if (toDate && d > toDate) return false;
  return true;
}

/**
 * Reconciled Daily Movement Report matching 100% with cashboxes, invoices,
 * returns, vouchers, expenses, worker allowances, and cash transfers.
 * Cash movements and credit (receivables/payables) are STRICTLY separated.
 */
export function buildDailyMovementReport(params: {
  branches: Branch[];
  cashboxes: Cashbox[];
  invoices: Invoice[];
  vouchers: Voucher[];
  cashTransfers: CashTransfer[];
  fromDate: string;
  toDate: string;
  branchId: string | 'all';
  defaultCurrency?: string;
}): DailyMovementReport {
  const {
    branches,
    cashboxes,
    invoices,
    vouchers,
    cashTransfers,
    fromDate,
    toDate,
    branchId,
    defaultCurrency = 'YER',
  } = params;

  const branchName = (bid: string) => branches.find((b) => b.id === bid)?.name || '—';
  const cashboxName = (cid?: string) =>
    cid ? cashboxes.find((c) => c.id === cid)?.name || '—' : '—';

  const branchAllowed = (bid: string) => branchId === 'all' || bid === branchId;

  const scopedCashboxes = cashboxes.filter((c) => branchAllowed(c.branchId));

  // Per-cashbox opening balance computed strictly from documents BEFORE fromDate
  const cbOpening = new Map<string, number>();
  const cbIn = new Map<string, number>();
  const cbOut = new Map<string, number>();
  for (const cb of scopedCashboxes) {
    cbOpening.set(cb.id, roundMoney(cb.openingBalance || 0));
    cbIn.set(cb.id, 0);
    cbOut.set(cb.id, 0);
  }

  const cashInflows: DailyMovementRow[] = [];
  const cashOutflows: DailyMovementRow[] = [];
  const creditMovements: DailyMovementRow[] = [];

  const applyCashImpact = (
    cashboxId: string | undefined,
    amount: number,
    dir: 'in' | 'out',
    docDate: string
  ) => {
    if (!cashboxId || !cbOpening.has(cashboxId) || amount <= 0) return;
    const d = (docDate || '').slice(0, 10);
    if (fromDate && d < fromDate) {
      const prev = cbOpening.get(cashboxId) || 0;
      cbOpening.set(cashboxId, roundMoney(dir === 'in' ? prev + amount : prev - amount));
    } else if (isInvoiceInDate(d, fromDate, toDate)) {
      if (dir === 'in') cbIn.set(cashboxId, roundMoney((cbIn.get(cashboxId) || 0) + amount));
      else cbOut.set(cashboxId, roundMoney((cbOut.get(cashboxId) || 0) + amount));
    }
  };

  // 1. Invoices (Cash vs Credit strictly separated)
  for (const inv of invoices) {
    if (!isPostedInvoiceDoc(inv) || !branchAllowed(inv.branchId)) continue;
    const d = (inv.date || '').slice(0, 10);
    const total = roundMoney(inv.netTotal || 0);
    const isCashMethod = inv.paymentMethod === 'cash';
    const curr = getDocCurrency(inv as unknown as { currency?: string }, defaultCurrency);

    if (isCashMethod && inv.cashboxId) {
      const dir: 'in' | 'out' =
        inv.type === 'sale' || inv.type === 'purchase_return' ? 'in' : 'out';
      applyCashImpact(inv.cashboxId, total, dir, d);
    }

    if (!isInvoiceInDate(d, fromDate, toDate)) continue;

    if (isCashMethod) {
      if (inv.type === 'sale') {
        cashInflows.push({
          id: `dm-inv-${inv.id}`,
          date: d,
          docNumber: inv.invoiceNumber,
          category: 'sale_cash',
          label: 'مبيعات نقدية',
          partyOrDetail: inv.partyName || 'عميل نقدي',
          branchId: inv.branchId,
          branchName: branchName(inv.branchId),
          cashboxId: inv.cashboxId,
          cashboxName: cashboxName(inv.cashboxId),
          currency: curr,
          amount: total,
          isCash: true,
          direction: 'in',
          targetNav: 'sales',
          targetRecordId: inv.id,
          userName: inv.createdByName,
        });
      } else if (inv.type === 'purchase_return') {
        cashInflows.push({
          id: `dm-inv-${inv.id}`,
          date: d,
          docNumber: inv.invoiceNumber,
          category: 'purchase_return_cash',
          label: 'مرتجع مشتريات نقدي',
          partyOrDetail: inv.partyName || 'مورد',
          branchId: inv.branchId,
          branchName: branchName(inv.branchId),
          cashboxId: inv.cashboxId,
          cashboxName: cashboxName(inv.cashboxId),
          currency: curr,
          amount: total,
          isCash: true,
          direction: 'in',
          targetNav: 'purchases_return',
          targetRecordId: inv.id,
          userName: inv.createdByName,
        });
      } else if (inv.type === 'purchase') {
        cashOutflows.push({
          id: `dm-inv-${inv.id}`,
          date: d,
          docNumber: inv.invoiceNumber,
          category: 'purchase_cash',
          label: 'مشتريات نقدية',
          partyOrDetail: inv.partyName || 'مورد نقدي',
          branchId: inv.branchId,
          branchName: branchName(inv.branchId),
          cashboxId: inv.cashboxId,
          cashboxName: cashboxName(inv.cashboxId),
          currency: curr,
          amount: total,
          isCash: true,
          direction: 'out',
          targetNav: 'purchases',
          targetRecordId: inv.id,
          userName: inv.createdByName,
        });
      } else if (inv.type === 'sale_return') {
        cashOutflows.push({
          id: `dm-inv-${inv.id}`,
          date: d,
          docNumber: inv.invoiceNumber,
          category: 'sale_return_cash',
          label: 'مرتجع مبيعات نقدي',
          partyOrDetail: inv.partyName || 'عميل',
          branchId: inv.branchId,
          branchName: branchName(inv.branchId),
          cashboxId: inv.cashboxId,
          cashboxName: cashboxName(inv.cashboxId),
          currency: curr,
          amount: total,
          isCash: true,
          direction: 'out',
          targetNav: 'sales_return',
          targetRecordId: inv.id,
          userName: inv.createdByName,
        });
      }
    } else {
      // Credit movement — separate from cashbox!
      const isSaleSide = inv.type === 'sale' || inv.type === 'sale_return';
      creditMovements.push({
        id: `dm-cr-${inv.id}`,
        date: d,
        docNumber: inv.invoiceNumber,
        category:
          inv.type === 'sale'
            ? 'sale_credit'
            : inv.type === 'purchase'
              ? 'purchase_credit'
              : inv.type === 'sale_return'
                ? 'sale_return_credit'
                : 'purchase_return_credit',
        label:
          inv.type === 'sale'
            ? 'مبيعات آجلة (ذمم)'
            : inv.type === 'purchase'
              ? 'مشتريات آجلة (ذمم)'
              : inv.type === 'sale_return'
                ? 'مرتجع مبيعات آجل'
                : 'مرتجع مشتريات آجل',
        partyOrDetail: inv.partyName || 'طرف آجل',
        branchId: inv.branchId,
        branchName: branchName(inv.branchId),
        currency: curr,
        amount: total,
        isCash: false,
        direction: isSaleSide ? 'credit_receivable' : 'credit_payable',
        targetNav:
          inv.type === 'sale'
            ? 'sales'
            : inv.type === 'purchase'
              ? 'purchases'
              : inv.type === 'sale_return'
                ? 'sales_return'
                : 'purchases_return',
        targetRecordId: inv.id,
        userName: inv.createdByName,
      });
    }
  }

  // 2. Vouchers (Receipts, Payments, General Expenses, Worker Expenses)
  for (const v of vouchers) {
    if (!isPostedVoucherDoc(v) || !branchAllowed(v.branchId)) continue;
    const d = (v.date || '').slice(0, 10);
    const amt = roundMoney(v.amount || 0);
    const curr = getDocCurrency(v as unknown as { currency?: string }, defaultCurrency);
    const dir: 'in' | 'out' = v.direction === 'in' ? 'in' : 'out';

    applyCashImpact(v.cashboxId, amt, dir, d);
    if (!isInvoiceInDate(d, fromDate, toDate)) continue;

    if (dir === 'in') {
      cashInflows.push({
        id: `dm-vou-${v.id}`,
        date: d,
        docNumber: v.voucherNumber,
        category: 'receipt_voucher',
        label: 'سند قبض',
        partyOrDetail: [v.partyName, v.notes].filter(Boolean).join(' — ') || 'مقبوضات',
        branchId: v.branchId,
        branchName: branchName(v.branchId),
        cashboxId: v.cashboxId,
        cashboxName: cashboxName(v.cashboxId),
        currency: curr,
        amount: amt,
        isCash: true,
        direction: 'in',
        targetNav: 'vouchers',
        targetRecordId: v.id,
        userName: v.createdByName,
      });
    } else {
      const isWorkerExp =
        v.type === 'salary_payment' ||
        (v.expenseCategoryId || '').toLowerCase().includes('worker') ||
        (v.notes || '').includes('خرجية');
      const isExp = v.type === 'general_expense';
      cashOutflows.push({
        id: `dm-vou-${v.id}`,
        date: d,
        docNumber: v.voucherNumber,
        category: isWorkerExp ? 'worker_expense' : isExp ? 'expense' : 'payment_voucher',
        label: isWorkerExp ? 'خرجية / راتب عامل' : isExp ? 'مصروف عمومي' : 'سند صرف',
        partyOrDetail: [v.partyName, v.notes].filter(Boolean).join(' — ') || 'مدفوعات',
        branchId: v.branchId,
        branchName: branchName(v.branchId),
        cashboxId: v.cashboxId,
        cashboxName: cashboxName(v.cashboxId),
        currency: curr,
        amount: amt,
        isCash: true,
        direction: 'out',
        targetNav: 'vouchers',
        targetRecordId: v.id,
        userName: v.createdByName,
      });
    }
  }

  // 3. Cash Transfers (Outgoing from source, Incoming to target when received/posted)
  for (const ct of cashTransfers) {
    if (ct.status === 'cancelled') continue;
    const d = (ct.date || '').slice(0, 10);
    const amt = roundMoney(ct.amount || 0);
    const curr = getDocCurrency(ct as unknown as { currency?: string }, defaultCurrency);

    if (branchAllowed(ct.fromBranchId)) {
      applyCashImpact(ct.fromCashboxId, amt, 'out', d);
      if (isInvoiceInDate(d, fromDate, toDate)) {
        cashOutflows.push({
          id: `dm-cto-${ct.id}`,
          date: d,
          docNumber: ct.transferNumber,
          category: 'cash_transfer_out',
          label: 'تحويل نقدي صادر',
          partyOrDetail: `إلى ${branchName(ct.toBranchId)} (${cashboxName(ct.toCashboxId)})`,
          branchId: ct.fromBranchId,
          branchName: branchName(ct.fromBranchId),
          cashboxId: ct.fromCashboxId,
          cashboxName: cashboxName(ct.fromCashboxId),
          currency: curr,
          amount: amt,
          isCash: true,
          direction: 'out',
          targetNav: 'transfers',
          targetRecordId: ct.id,
          userName: ct.createdByName,
        });
      }
    }

    if (ct.status === 'received' && branchAllowed(ct.toBranchId)) {
      applyCashImpact(ct.toCashboxId, amt, 'in', d);
      if (isInvoiceInDate(d, fromDate, toDate)) {
        cashInflows.push({
          id: `dm-cti-${ct.id}`,
          date: d,
          docNumber: ct.transferNumber,
          category: 'cash_transfer_in',
          label: 'تحويل نقدي وارد',
          partyOrDetail: `من ${branchName(ct.fromBranchId)} (${cashboxName(ct.fromCashboxId)})`,
          branchId: ct.toBranchId,
          branchName: branchName(ct.toBranchId),
          cashboxId: ct.toCashboxId,
          cashboxName: cashboxName(ct.toCashboxId),
          currency: curr,
          amount: amt,
          isCash: true,
          direction: 'in',
          targetNav: 'transfers',
          targetRecordId: ct.id,
          userName: ct.receivedByName || ct.createdByName,
        });
      }
    }
  }

  const cashboxSummaries: CashboxDailySummary[] = scopedCashboxes.map((cb) => {
    const openingBalance = roundMoney(cbOpening.get(cb.id) || 0);
    const totalIn = roundMoney(cbIn.get(cb.id) || 0);
    const totalOut = roundMoney(cbOut.get(cb.id) || 0);
    const netMovement = roundMoney(totalIn - totalOut);
    return {
      cashboxId: cb.id,
      cashboxName: cb.name,
      branchId: cb.branchId,
      branchName: branchName(cb.branchId),
      currency: getDocCurrency(cb as unknown as { currency?: string }, defaultCurrency),
      openingBalance,
      totalIn,
      totalOut,
      netMovement,
      closingBalance: roundMoney(openingBalance + netMovement),
    };
  });

  cashInflows.sort((a, b) => b.date.localeCompare(a.date));
  cashOutflows.sort((a, b) => b.date.localeCompare(a.date));
  creditMovements.sort((a, b) => b.date.localeCompare(a.date));

  // Strictly separate totals per currency so YER / USD / SAR are never mixed
  const currencySet = new Set<string>();
  cashboxSummaries.forEach((c) => currencySet.add(c.currency));
  cashInflows.forEach((r) => currencySet.add(r.currency));
  cashOutflows.forEach((r) => currencySet.add(r.currency));
  creditMovements.forEach((r) => currencySet.add(r.currency));

  const totalsByCurrency: CurrencyDailyTotals[] = Array.from(currencySet)
    .sort((a, b) => (a === defaultCurrency ? -1 : b === defaultCurrency ? 1 : a.localeCompare(b)))
    .map((currency) => {
      const opening = roundMoney(
        cashboxSummaries.filter((c) => c.currency === currency).reduce((s, c) => s + c.openingBalance, 0)
      );
      const tIn = roundMoney(
        cashInflows.filter((r) => r.currency === currency).reduce((s, r) => s + r.amount, 0)
      );
      const tOut = roundMoney(
        cashOutflows.filter((r) => r.currency === currency).reduce((s, r) => s + r.amount, 0)
      );
      const net = roundMoney(tIn - tOut);
      return {
        currency,
        openingBalance: opening,
        totalCashIn: tIn,
        totalCashOut: tOut,
        netCashMovement: net,
        closingBalance: roundMoney(opening + net),
        totalCreditSales: roundMoney(
          creditMovements
            .filter((r) => r.currency === currency && r.category === 'sale_credit')
            .reduce((s, r) => s + r.amount, 0)
        ),
        totalCreditPurchases: roundMoney(
          creditMovements
            .filter((r) => r.currency === currency && r.category === 'purchase_credit')
            .reduce((s, r) => s + r.amount, 0)
        ),
      };
    });

  const primaryCurrencyTotals =
    totalsByCurrency.length === 1
      ? totalsByCurrency[0]
      : totalsByCurrency.find((t) => t.currency === defaultCurrency) || totalsByCurrency[0];

  const openingBalance = primaryCurrencyTotals
    ? primaryCurrencyTotals.openingBalance
    : roundMoney(cashboxSummaries.reduce((s, c) => s + c.openingBalance, 0));
  const totalCashIn = primaryCurrencyTotals
    ? primaryCurrencyTotals.totalCashIn
    : roundMoney(cashInflows.reduce((s, r) => s + r.amount, 0));
  const totalCashOut = primaryCurrencyTotals
    ? primaryCurrencyTotals.totalCashOut
    : roundMoney(cashOutflows.reduce((s, r) => s + r.amount, 0));
  const netCashMovement = roundMoney(totalCashIn - totalCashOut);

  return {
    fromDate,
    toDate,
    branchScope: branchId,
    cashboxSummaries,
    cashInflows,
    cashOutflows,
    creditMovements,
    totalsByCurrency,
    totals: {
      openingBalance,
      totalCashIn,
      totalCashOut,
      netCashMovement,
      closingBalance: roundMoney(openingBalance + netCashMovement),
      totalCreditSales: roundMoney(
        creditMovements.filter((r) => r.category === 'sale_credit').reduce((s, r) => s + r.amount, 0)
      ),
      totalCreditPurchases: roundMoney(
        creditMovements.filter((r) => r.category === 'purchase_credit').reduce((s, r) => s + r.amount, 0)
      ),
      totalCreditSaleReturns: roundMoney(
        creditMovements
          .filter((r) => r.category === 'sale_return_credit')
          .reduce((s, r) => s + r.amount, 0)
      ),
      totalCreditPurchaseReturns: roundMoney(
        creditMovements
          .filter((r) => r.category === 'purchase_return_credit')
          .reduce((s, r) => s + r.amount, 0)
      ),
    },
  };
}
