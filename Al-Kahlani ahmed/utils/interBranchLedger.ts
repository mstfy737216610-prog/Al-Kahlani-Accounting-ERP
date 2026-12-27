import type {
  Branch,
  CashTransfer,
  CustomerTransfer,
  StockTransfer,
  TransferStatus,
} from '../types/accounting';
import { roundMoney } from './rules';

export type InterBranchKind = 'stock' | 'cash' | 'customer';

export interface InterBranchLedgerEntry {
  id: string;
  kind: InterBranchKind;
  referenceNumber: string;
  date: string;
  createdAt: string;
  /** Branch supplying goods, sending cash, or transferring out a receivable */
  fromBranchId: string;
  /** Branch receiving goods, cash, or absorbing a customer receivable */
  toBranchId: string;
  /** Positive magnitude of the inter-branch value */
  amount: number;
  /** Strict single currency code/symbol (never mixed in totals) */
  currency: string;
  status: TransferStatus;
  /** Exact pricing basis for inventory transfers */
  unitPrice?: number;
  quantity?: number;
  unit?: string;
  itemName?: string;
  customerName?: string;
  details: string;
  notes?: string;
  /** True if entry came from a negative customer balance (credit/advance) */
  directionFlipped?: boolean;
}

export interface BilateralStatementRow extends InterBranchLedgerEntry {
  /** Amount Branch B owes Branch A (مدين على فرع ب لصالح فرع أ) */
  debit: number;
  /** Amount Branch A owes Branch B (دائن لفرع ب على فرع أ) */
  credit: number;
  /** Running net balance = sum(debit) - sum(credit) over settled ('received') rows only */
  runningBalance: number;
  /** Whether this row counts toward the settled balance */
  affectsBalance: boolean;
}

export interface BilateralStatementSummary {
  branchAId: string;
  branchBId: string;
  currency: string;
  availableCurrencies: string[];
  rows: BilateralStatementRow[];
  totalDebit: number;
  totalCredit: number;
  /** Positive => branchB owes branchA; Negative => branchA owes branchB */
  netBalance: number;
  /** ID of the branch that owes money, or null when settled */
  debtorBranchId: string | null;
  /** ID of the branch owed money, or null when settled */
  creditorBranchId: string | null;
  absNetBalance: number;
  pendingCount: number;
  cancelledCount: number;
  receivedCount: number;
}

export interface BranchPairDebtSummary {
  pairKey: string;
  branchAId: string;
  branchBId: string;
  currency: string;
  totalAtoB: number;
  totalBtoA: number;
  /** Positive => branchB owes branchA; Negative => branchA owes branchB */
  netBalance: number;
  debtorBranchId: string | null;
  creditorBranchId: string | null;
  absNetBalance: number;
  transactionCount: number;
  pendingCount: number;
}

export function normalizeCurrency(raw: string | undefined, fallbackCurrency: string): string {
  const c = (raw || '').trim();
  return c || (fallbackCurrency || 'ر.ي').trim() || 'ر.ي';
}

export function resolveStockTransferValue(tr: StockTransfer): {
  unitPrice: number;
  totalValue: number;
} {
  const qty = Math.max(0, Number(tr.quantity) || 0);
  const rawPrice =
    typeof tr.transferPrice === 'number' && Number.isFinite(tr.transferPrice) && tr.transferPrice >= 0
      ? tr.transferPrice
      : Math.max(0, Number(tr.costPrice) || 0);
  const totalValue =
    typeof tr.totalValue === 'number' && Number.isFinite(tr.totalValue) && tr.totalValue >= 0
      ? roundMoney(tr.totalValue)
      : roundMoney(qty * rawPrice);
  return {
    unitPrice: roundMoney(rawPrice),
    totalValue,
  };
}

/**
 * Converts all stock, cash, and customer transfers into normalized,
 * deterministic inter-branch ledger entries (safe for offline recomputation).
 * Does NOT read or affect external sales, expenses, profit, or consolidated balance sheet.
 */
export function buildInterBranchEntries(params: {
  stockTransfers: StockTransfer[];
  cashTransfers: CashTransfer[];
  customerTransfers: CustomerTransfer[];
  defaultCurrency: string;
}): InterBranchLedgerEntry[] {
  const fallback = (params.defaultCurrency || 'ر.ي').trim() || 'ر.ي';
  const out: InterBranchLedgerEntry[] = [];

  for (const st of params.stockTransfers || []) {
    if (!st.fromBranchId || !st.toBranchId || st.fromBranchId === st.toBranchId) continue;
    const { unitPrice, totalValue } = resolveStockTransferValue(st);
    const currency = normalizeCurrency(st.currency, fallback);
    out.push({
      id: `st:${st.id}`,
      kind: 'stock',
      referenceNumber: st.transferNumber,
      date: st.date,
      createdAt: st.createdAt || st.date,
      fromBranchId: st.fromBranchId,
      toBranchId: st.toBranchId,
      amount: totalValue,
      currency,
      status: st.status || 'pending',
      unitPrice,
      quantity: st.quantity,
      unit: st.unit,
      itemName: st.itemName,
      details: `${st.itemName} (${st.quantity} ${st.unit} × ${unitPrice})`,
      notes: st.notes,
    });
  }

  for (const ct of params.cashTransfers || []) {
    if (!ct.fromBranchId || !ct.toBranchId || ct.fromBranchId === ct.toBranchId) continue;
    const amount = roundMoney(Math.max(0, Number(ct.amount) || 0));
    const currency = normalizeCurrency(ct.currency, fallback);
    out.push({
      id: `ct:${ct.id}`,
      kind: 'cash',
      referenceNumber: ct.transferNumber,
      date: ct.date,
      createdAt: ct.createdAt || ct.date,
      fromBranchId: ct.fromBranchId,
      toBranchId: ct.toBranchId,
      amount,
      currency,
      status: ct.status || 'pending',
      details: `تحويل نقدي بين الصناديق (${currency})`,
      notes: ct.notes,
    });
  }

  for (const cu of params.customerTransfers || []) {
    if (!cu.fromBranchId || !cu.toBranchId || cu.fromBranchId === cu.toBranchId) continue;
    const rawBal = roundMoney(Number(cu.transferredBalance) || 0);
    const absBal = Math.abs(rawBal);
    const currency = normalizeCurrency(cu.currency, fallback);
    // Legacy customer transfers saved before approval workflow have status === undefined => treat as received
    const status: TransferStatus = cu.status ?? 'received';
    // Positive customer balance (receivable asset) transferred A -> B means B owes A.
    // Negative customer balance (advance/liability) transferred A -> B means A owes B (direction flipped).
    const flipped = rawBal < 0;
    out.push({
      id: `cu:${cu.id}`,
      kind: 'customer',
      referenceNumber: cu.transferNumber,
      date: cu.date,
      createdAt: cu.createdAt || cu.date,
      fromBranchId: flipped ? cu.toBranchId : cu.fromBranchId,
      toBranchId: flipped ? cu.fromBranchId : cu.toBranchId,
      amount: absBal,
      currency,
      status,
      customerName: cu.customerName,
      directionFlipped: flipped,
      details: flipped
        ? `نقل عميل (${cu.customerName}) — رصيد دائن للعميل`
        : `نقل عميل (${cu.customerName}) — ذمة مدينة منقولة`,
      notes: cu.notes,
    });
  }

  out.sort((a, b) => {
    const dc = a.date.localeCompare(b.date);
    if (dc !== 0) return dc;
    return a.createdAt.localeCompare(b.createdAt);
  });

  return out;
}

export function listInterBranchCurrencies(
  entries: InterBranchLedgerEntry[],
  defaultCurrency: string
): string[] {
  const set = new Set<string>();
  for (const e of entries) {
    set.add(e.currency);
  }
  const fallback = (defaultCurrency || 'ر.ي').trim() || 'ر.ي';
  if (set.size === 0) set.add(fallback);
  return Array.from(set);
}

/**
 * Bilateral current account statement between Branch A and Branch B for a single currency.
 * - `debit` (مدين / عليه): Branch B owes Branch A.
 * - `credit` (دائن / له): Branch A owes Branch B.
 * - `netBalance > 0` => Branch B owes Branch A.
 * - `netBalance < 0` => Branch A owes Branch B.
 * Pending and cancelled transfers never affect the settled running balance.
 */
export function computeBilateralBranchStatement(params: {
  entries: InterBranchLedgerEntry[];
  branchAId: string;
  branchBId: string;
  currency: string;
  kindFilter?: 'all' | InterBranchKind;
  fromDate?: string;
  toDate?: string;
  includePendingCancelled?: boolean;
}): BilateralStatementSummary {
  const {
    entries,
    branchAId,
    branchBId,
    currency,
    kindFilter = 'all',
    fromDate = '',
    toDate = '',
    includePendingCancelled = true,
  } = params;

  const pairEntries = entries.filter(
    (e) =>
      (e.fromBranchId === branchAId && e.toBranchId === branchBId) ||
      (e.fromBranchId === branchBId && e.toBranchId === branchAId)
  );

  const availableCurrencies = listInterBranchCurrencies(pairEntries, currency);

  const filtered = pairEntries.filter((e) => {
    if (e.currency !== currency) return false;
    if (kindFilter !== 'all' && e.kind !== kindFilter) return false;
    if (fromDate && e.date < fromDate) return false;
    if (toDate && e.date > toDate) return false;
    if (!includePendingCancelled && e.status !== 'received') return false;
    return true;
  });

  let runningBalance = 0;
  let totalDebit = 0;
  let totalCredit = 0;
  let pendingCount = 0;
  let cancelledCount = 0;
  let receivedCount = 0;

  const rows: BilateralStatementRow[] = filtered.map((e) => {
    if (e.status === 'pending') pendingCount += 1;
    else if (e.status === 'cancelled') cancelledCount += 1;
    else receivedCount += 1;

    const isBReceivingFromA = e.fromBranchId === branchAId && e.toBranchId === branchBId;
    const debit = isBReceivingFromA ? e.amount : 0;
    const credit = isBReceivingFromA ? 0 : e.amount;
    const affectsBalance = e.status === 'received';

    if (affectsBalance) {
      totalDebit = roundMoney(totalDebit + debit);
      totalCredit = roundMoney(totalCredit + credit);
      runningBalance = roundMoney(runningBalance + debit - credit);
    }

    return {
      ...e,
      debit,
      credit,
      runningBalance,
      affectsBalance,
    };
  });

  const netBalance = roundMoney(totalDebit - totalCredit);
  return {
    branchAId,
    branchBId,
    currency,
    availableCurrencies,
    rows,
    totalDebit,
    totalCredit,
    netBalance,
    debtorBranchId: netBalance > 0 ? branchBId : netBalance < 0 ? branchAId : null,
    creditorBranchId: netBalance > 0 ? branchAId : netBalance < 0 ? branchBId : null,
    absNetBalance: roundMoney(Math.abs(netBalance)),
    pendingCount,
    cancelledCount,
    receivedCount,
  };
}

/**
 * Computes pairwise net debt matrix across all branches strictly per currency.
 * - Admin sees all active pairs.
 * - Branch user sees only pairs involving their branch that have actual activity.
 */
export function computeBranchDebtMatrix(params: {
  entries: InterBranchLedgerEntry[];
  branches: Pick<Branch, 'id' | 'name'>[];
  currency: string;
  kindFilter?: 'all' | InterBranchKind;
  fromDate?: string;
  toDate?: string;
  viewerRole: string;
  viewerBranchId: string;
}): BranchPairDebtSummary[] {
  const {
    entries,
    currency,
    kindFilter = 'all',
    fromDate = '',
    toDate = '',
    viewerRole,
    viewerBranchId,
  } = params;

  const isAdmin = viewerRole === 'admin';
  const map = new Map<string, BranchPairDebtSummary>();

  for (const e of entries) {
    if (e.currency !== currency) continue;
    if (kindFilter !== 'all' && e.kind !== kindFilter) continue;
    if (fromDate && e.date < fromDate) continue;
    if (toDate && e.date > toDate) continue;

    if (!isAdmin && e.fromBranchId !== viewerBranchId && e.toBranchId !== viewerBranchId) {
      continue;
    }

    const [a, b] = [e.fromBranchId, e.toBranchId].sort();
    const pairKey = `${a}__${b}__${currency}`;
    let row = map.get(pairKey);
    if (!row) {
      row = {
        pairKey,
        branchAId: a,
        branchBId: b,
        currency,
        totalAtoB: 0,
        totalBtoA: 0,
        netBalance: 0,
        debtorBranchId: null,
        creditorBranchId: null,
        absNetBalance: 0,
        transactionCount: 0,
        pendingCount: 0,
      };
      map.set(pairKey, row);
    }

    row.transactionCount += 1;
    if (e.status === 'pending') {
      row.pendingCount += 1;
      continue;
    }
    if (e.status !== 'received') continue;

    if (e.fromBranchId === a && e.toBranchId === b) {
      row.totalAtoB = roundMoney(row.totalAtoB + e.amount);
    } else {
      row.totalBtoA = roundMoney(row.totalBtoA + e.amount);
    }
  }

  const out: BranchPairDebtSummary[] = [];
  for (const row of map.values()) {
    row.netBalance = roundMoney(row.totalAtoB - row.totalBtoA);
    row.debtorBranchId = row.netBalance > 0 ? row.branchBId : row.netBalance < 0 ? row.branchAId : null;
    row.creditorBranchId = row.netBalance > 0 ? row.branchAId : row.netBalance < 0 ? row.branchBId : null;
    row.absNetBalance = roundMoney(Math.abs(row.netBalance));
    out.push(row);
  }

  out.sort((x, y) => y.absNetBalance - x.absNetBalance);
  return out;
}
