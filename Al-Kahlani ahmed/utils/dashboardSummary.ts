import type {
  AppState,
  Invoice,
  UserRole,
  Voucher,
} from '../types/accounting';
import { getItemTotalStock, scopeByBranch } from './rules';

export interface DashboardKpiStrip {
  inventoryValue: number;
  totalSales: number;
  totalPurchases: number;
  salesRatioPercent: number;
  salesCount: number;
  purchasesCount: number;
}

export interface DashboardDonutSummary {
  receiptsTotal: number;
  paymentsTotal: number;
  receiptsCount: number;
  paymentsCount: number;
  receiptsPercent: number;
  paymentsPercent: number;
  netCashFlow: number;
}

export interface DashboardOperationRow {
  id: string;
  label: string;
  count: number;
  total: number;
  sharePercent: number;
  tone: 'emerald' | 'blue' | 'amber' | 'rose' | 'teal' | 'indigo' | 'slate';
  nav:
    | 'sales'
    | 'sales_return'
    | 'purchases'
    | 'purchases_return'
    | 'vouchers'
    | 'quotes'
    | 'transfers'
    | 'warehouses';
  tab?: string;
}

export interface DashboardDomainSummary {
  customersCount: number;
  customersDebtTotal: number;
  customersCreditTotal: number;
  suppliersCount: number;
  suppliersPayableTotal: number;
  cashboxesCount: number;
  cashboxesBalanceTotal: number;
  itemsCount: number;
  lowStockCount: number;
  warehousesCount: number;
  accountsCount: number;
  employeesCount: number;
  payrollMonthlyTotal: number;
}

function isPostedInvoice(inv: Invoice): boolean {
  return inv.status !== 'cancelled' && inv.status !== 'void' && inv.status !== 'draft';
}

function isPostedVoucher(v: Voucher): boolean {
  return v.status !== 'cancelled' && v.status !== 'void' && v.status !== 'draft';
}

export function computeDashboardKpis(params: {
  state: AppState;
  activeBranchId: string;
  role: UserRole;
  userBranchId: string;
}): DashboardKpiStrip {
  const { state, activeBranchId, role, userBranchId } = params;
  const scopedInvoices = scopeByBranch(state.invoices, activeBranchId, role, userBranchId).filter(
    isPostedInvoice
  );
  const scopedItems = scopeByBranch(state.items, activeBranchId, role, userBranchId).filter(
    (it) => !it.isArchived
  );

  const branchWarehouseIds = new Set(
    scopeByBranch(state.warehouses, activeBranchId, role, userBranchId).map((w) => w.id)
  );

  const inventoryValue = scopedItems.reduce((sum, item) => {
    const qty =
      branchWarehouseIds.size > 0
        ? Object.entries(item.stockByWarehouse || {}).reduce(
            (s, [whId, v]) => (branchWarehouseIds.has(whId) ? s + Number(v || 0) : s),
            0
          )
        : getItemTotalStock(item);
    return sum + Math.max(0, qty) * Math.max(0, Number(item.costPrice || 0));
  }, 0);

  let salesGross = 0;
  let salesReturns = 0;
  let salesCount = 0;
  let purchasesGross = 0;
  let purchasesReturns = 0;
  let purchasesCount = 0;

  for (const inv of scopedInvoices) {
    const total = Number(inv.netTotal || 0);
    if (inv.type === 'sale') {
      salesGross += total;
      salesCount += 1;
    } else if (inv.type === 'sale_return') {
      salesReturns += total;
    } else if (inv.type === 'purchase') {
      purchasesGross += total;
      purchasesCount += 1;
    } else if (inv.type === 'purchase_return') {
      purchasesReturns += total;
    }
  }

  const totalSales = Math.max(0, salesGross - salesReturns);
  const totalPurchases = Math.max(0, purchasesGross - purchasesReturns);
  const baseDenom = totalSales + totalPurchases;
  const salesRatioPercent =
    baseDenom > 0 ? Math.round((totalSales / baseDenom) * 1000) / 10 : 0;

  return {
    inventoryValue,
    totalSales,
    totalPurchases,
    salesRatioPercent,
    salesCount,
    purchasesCount,
  };
}

export function computeDashboardDonut(params: {
  state: AppState;
  activeBranchId: string;
  role: UserRole;
  userBranchId: string;
}): DashboardDonutSummary {
  const { state, activeBranchId, role, userBranchId } = params;
  const scopedInvoices = scopeByBranch(state.invoices, activeBranchId, role, userBranchId).filter(
    isPostedInvoice
  );
  const scopedVouchers = scopeByBranch(state.vouchers, activeBranchId, role, userBranchId).filter(
    isPostedVoucher
  );

  let receiptsTotal = 0;
  let paymentsTotal = 0;
  let receiptsCount = 0;
  let paymentsCount = 0;

  for (const v of scopedVouchers) {
    const amt = Math.max(0, Number(v.amount || 0));
    if (v.direction === 'in') {
      receiptsTotal += amt;
      receiptsCount += 1;
    } else {
      paymentsTotal += amt;
      paymentsCount += 1;
    }
  }

  // Include cash invoices in cashflow donut so sales/purchases match live liquidity
  for (const inv of scopedInvoices) {
    if (inv.paymentMethod !== 'cash') continue;
    const amt = Math.max(0, Number(inv.netTotal || 0));
    if (inv.type === 'sale' || inv.type === 'purchase_return') {
      receiptsTotal += amt;
      receiptsCount += 1;
    } else if (inv.type === 'purchase' || inv.type === 'sale_return') {
      paymentsTotal += amt;
      paymentsCount += 1;
    }
  }

  const combined = receiptsTotal + paymentsTotal;
  const receiptsPercent = combined > 0 ? Math.round((receiptsTotal / combined) * 100) : 50;
  const paymentsPercent = combined > 0 ? 100 - receiptsPercent : 50;

  return {
    receiptsTotal,
    paymentsTotal,
    receiptsCount,
    paymentsCount,
    receiptsPercent,
    paymentsPercent,
    netCashFlow: receiptsTotal - paymentsTotal,
  };
}

export function computeDashboardOperations(params: {
  state: AppState;
  activeBranchId: string;
  role: UserRole;
  userBranchId: string;
}): DashboardOperationRow[] {
  const { state, activeBranchId, role, userBranchId } = params;
  const scopedInvoices = scopeByBranch(state.invoices, activeBranchId, role, userBranchId).filter(
    isPostedInvoice
  );
  const scopedVouchers = scopeByBranch(state.vouchers, activeBranchId, role, userBranchId).filter(
    isPostedVoucher
  );
  const scopedQuotes = scopeByBranch(state.quotes, activeBranchId, role, userBranchId);
  const scopedTransfers = state.stockTransfers.filter((t) =>
    role === 'admin'
      ? activeBranchId === 'all' ||
        t.fromBranchId === activeBranchId ||
        t.toBranchId === activeBranchId
      : t.fromBranchId === userBranchId || t.toBranchId === userBranchId
  );

  const sumBy = (arr: Invoice[], type: Invoice['type']) => {
    const filtered = arr.filter((i) => i.type === type);
    return {
      count: filtered.length,
      total: filtered.reduce((s, i) => s + Number(i.netTotal || 0), 0),
    };
  };

  const sale = sumBy(scopedInvoices, 'sale');
  const saleReturn = sumBy(scopedInvoices, 'sale_return');
  const purchase = sumBy(scopedInvoices, 'purchase');
  const purchaseReturn = sumBy(scopedInvoices, 'purchase_return');

  const receiptVouchers = scopedVouchers.filter((v) => v.direction === 'in');
  const paymentVouchers = scopedVouchers.filter((v) => v.direction === 'out');
  const receiptSum = receiptVouchers.reduce((s, v) => s + Number(v.amount || 0), 0);
  const paymentSum = paymentVouchers.reduce((s, v) => s + Number(v.amount || 0), 0);
  const quotesSum = scopedQuotes.reduce((s, q) => s + Number(q.netTotal || 0), 0);
  const transfersSum = scopedTransfers.reduce(
    (s, t) => s + Number(t.quantity || 0) * Number(t.costPrice || 0),
    0
  );

  const maxTotal = Math.max(
    1,
    sale.total,
    saleReturn.total,
    purchase.total,
    purchaseReturn.total,
    receiptSum,
    paymentSum,
    quotesSum,
    transfersSum
  );

  const rows: Omit<DashboardOperationRow, 'sharePercent'>[] = [
    { id: 'sale', label: 'فواتير المبيعات', count: sale.count, total: sale.total, tone: 'emerald', nav: 'sales' },
    { id: 'receipt', label: 'سندات القبض', count: receiptVouchers.length, total: receiptSum, tone: 'teal', nav: 'vouchers' },
    { id: 'purchase', label: 'فواتير المشتريات', count: purchase.count, total: purchase.total, tone: 'blue', nav: 'purchases' },
    { id: 'payment', label: 'سندات الصرف', count: paymentVouchers.length, total: paymentSum, tone: 'rose', nav: 'vouchers' },
    { id: 'sale_return', label: 'مردود المبيعات', count: saleReturn.count, total: saleReturn.total, tone: 'amber', nav: 'sales_return' },
    { id: 'purchase_return', label: 'مردود المشتريات', count: purchaseReturn.count, total: purchaseReturn.total, tone: 'indigo', nav: 'purchases_return' },
    { id: 'quotes', label: 'عروض الأسعار', count: scopedQuotes.length, total: quotesSum, tone: 'slate', nav: 'quotes' },
    { id: 'transfers', label: 'التحويلات المخزنية', count: scopedTransfers.length, total: transfersSum, tone: 'blue', nav: 'transfers' },
  ];

  return rows.map((r) => ({
    ...r,
    sharePercent: r.total > 0 ? Math.max(4, Math.round((r.total / maxTotal) * 100)) : 0,
  }));
}

export function computeDashboardDomains(params: {
  state: AppState;
  activeBranchId: string;
  role: UserRole;
  userBranchId: string;
}): DashboardDomainSummary {
  const { state, activeBranchId, role, userBranchId } = params;
  const customers = scopeByBranch(state.customers, activeBranchId, role, userBranchId);
  const suppliers = scopeByBranch(state.suppliers, activeBranchId, role, userBranchId);
  const cashboxes = scopeByBranch(state.cashboxes, activeBranchId, role, userBranchId);
  const items = scopeByBranch(state.items, activeBranchId, role, userBranchId).filter(
    (it) => !it.isArchived
  );
  const warehouses = scopeByBranch(state.warehouses, activeBranchId, role, userBranchId);
  const accounts = state.accounts.filter(
    (a) =>
      role === 'admin'
        ? activeBranchId === 'all' || !a.branchId || a.branchId === activeBranchId
        : !a.branchId || a.branchId === userBranchId
  );
  const employees = scopeByBranch(state.employees, activeBranchId, role, userBranchId).filter(
    (e) => e.isActive !== false
  );

  const lowStockCount = items.filter((it) => {
    const reorder = Number(it.reorderLevel || 0);
    if (reorder <= 0) return false;
    return getItemTotalStock(it) <= reorder;
  }).length;

  return {
    customersCount: customers.length,
    customersDebtTotal: customers.reduce((s, c) => s + Math.max(0, Number(c.balance || 0)), 0),
    customersCreditTotal: customers.reduce((s, c) => s + Math.max(0, -Number(c.balance || 0)), 0),
    suppliersCount: suppliers.length,
    suppliersPayableTotal: suppliers.reduce((s, sp) => s + Math.max(0, Number(sp.balance || 0)), 0),
    cashboxesCount: cashboxes.length,
    cashboxesBalanceTotal: cashboxes.reduce((s, cb) => s + Number(cb.balance || 0), 0),
    itemsCount: items.length,
    lowStockCount,
    warehousesCount: warehouses.length,
    accountsCount: accounts.length,
    employeesCount: employees.length,
    payrollMonthlyTotal: employees.reduce(
      (s, e) => s + Math.max(0, Number(e.baseSalary || 0) + Number(e.allowances || 0) - Number(e.deductions || 0)),
      0
    ),
  };
}
