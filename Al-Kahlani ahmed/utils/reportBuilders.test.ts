import test from 'node:test';
import assert from 'node:assert/strict';
import {
  REPORT_CATEGORY_GROUPS,
  UNIFIED_REPORT_CATALOG,
  buildCustomerGroupTotalsReport,
  buildDetailedInvoiceStatementNote,
  buildItemGroupTotalsReport,
  buildScopedCustomerStatement,
  buildSupplierGroupTotalsReport,
} from './reportBuilders';
import { createSeedState } from './testFixtures';

test('UNIFIED_REPORT_CATALOG exposes 24 reports across 5 category groups', () => {
  assert.equal(REPORT_CATEGORY_GROUPS.length, 5);
  assert.equal(UNIFIED_REPORT_CATALOG.length, 24);
  const categoryIds = new Set(REPORT_CATEGORY_GROUPS.map((g) => g.id));
  assert.ok(UNIFIED_REPORT_CATALOG.every((r) => categoryIds.has(r.category)));
});

test('buildDetailedInvoiceStatementNote lists invoice number, items, quantities, and unit prices', () => {
  const state = createSeedState();
  const inv = state.invoices[0];
  const note = buildDetailedInvoiceStatementNote(inv, 'ر.ي');

  assert.ok(note.includes(inv.invoiceNumber));
  assert.ok(note.includes('سوبر أكس'));
  assert.ok(note.includes('25,000'));
  assert.ok(note.includes('ريدوميل جولد'));
});

test('buildScopedCustomerStatement isolates shared customer transactions by branch vs global view', () => {
  const state = createSeedState();
  const customer = state.customers.find((c) => c.id === 'cus-s1')!; // home branch = br-sanaa
  const crossBranchInv = {
    ...state.invoices[0],
    id: 'inv-cross-ibb',
    invoiceNumber: 'IBB-SL-999',
    branchId: 'br-ibb',
    partyId: customer.id,
    partyName: customer.name,
    netTotal: 45000,
    date: '2026-12-01',
    createdAt: '2026-12-01T10:00:00Z',
  };
  const crossVoucher = {
    ...state.vouchers[0],
    id: 'vch-cross-ibb',
    voucherNumber: 'IBB-RC-999',
    branchId: 'br-ibb',
    partyId: customer.id,
    partyName: customer.name,
    amount: 15000,
    date: '2026-12-02',
    createdAt: '2026-12-02T10:00:00Z',
  };

  const invoices = [...state.invoices, crossBranchInv];
  const vouchers = [...state.vouchers, crossVoucher];

  const ibbScoped = buildScopedCustomerStatement({
    customer,
    invoices,
    vouchers,
    branches: state.branches,
    scopeBranchId: 'br-ibb',
    symbol: 'ر.ي',
  });
  // Not home branch -> opening balance is 0, only Ibb docs appear
  assert.equal(ibbScoped.openingBalance, 0);
  assert.equal(ibbScoped.totalDebit, 45000);
  assert.equal(ibbScoped.totalCredit, 15000);
  assert.equal(ibbScoped.closingBalance, 30000);
  assert.ok(ibbScoped.rows.every((r) => r.branchId === 'br-ibb'));

  const globalStmt = buildScopedCustomerStatement({
    customer,
    invoices,
    vouchers,
    branches: state.branches,
    scopeBranchId: 'all',
    symbol: 'ر.ي',
  });
  assert.equal(globalStmt.openingBalance, customer.openingBalance);
  assert.ok(globalStmt.rows.some((r) => r.branchId === 'br-sanaa'));
  assert.ok(globalStmt.rows.some((r) => r.branchId === 'br-ibb'));
});

test('group total builders separate customer, item, and supplier groups with accurate share% and grand totals', () => {
  const state = createSeedState();
  const c1 = { ...state.customers[0], id: 'cg-1', branchId: 'br-sanaa', groupId: 'grp-a', openingBalance: 1000, balance: 3000 };
  const c2 = { ...state.customers[0], id: 'cg-2', branchId: 'br-sanaa', groupId: 'grp-a', openingBalance: 2000, balance: 1000 };
  const c3 = { ...state.customers[0], id: 'cg-3', branchId: 'br-sanaa', groupId: 'grp-b', openingBalance: 500, balance: 4000 };
  const custReport = buildCustomerGroupTotalsReport({
    customers: [c1, c2, c3],
    customerGroups: [
      { id: 'grp-a', branchId: 'br-sanaa', code: '1', name: 'مجموعة أ' },
      { id: 'grp-b', branchId: 'br-sanaa', code: '2', name: 'مجموعة ب' },
    ],
    invoices: [],
    vouchers: [],
  });
  assert.equal(custReport.grandTotals.groupCount, 2);
  assert.equal(custReport.grandTotals.customerCount, 3);
  assert.equal(custReport.grandTotals.openingBalance, 3500);
  assert.equal(custReport.grandTotals.closingBalance, 8000);
  assert.equal(custReport.rows[0].closingBalance, 4000);
  assert.equal(custReport.rows[0].sharePercent, 50);
  assert.equal(custReport.rows[1].sharePercent, 50);
  assert.equal(custReport.rows.find((r) => r.groupName === 'مجموعة أ')?.customers.length, 2);

  const itemReport = buildItemGroupTotalsReport([
    { ...state.items[0], id: 'ig-1', itemType: 'مبيدات', costPrice: 100, sellPrice: 150, stockByWarehouse: { wh1: 10 } },
    { ...state.items[0], id: 'ig-2', itemType: 'أسمدة', costPrice: 200, sellPrice: 260, stockByWarehouse: { wh1: 15 } },
  ]);
  assert.equal(itemReport.grandTotals.groupCount, 2);
  assert.equal(itemReport.grandTotals.totalCostValue, 4000);
  assert.equal(itemReport.grandTotals.totalSellValue, 5400);
  assert.equal(itemReport.grandTotals.expectedProfit, 1400);
  assert.equal(itemReport.rows[0].groupName, 'أسمدة');
  assert.equal(itemReport.rows[0].sharePercent, 75);

  const supReport = buildSupplierGroupTotalsReport({
    suppliers: [
      { ...state.suppliers[0], id: 'sg-1', city: 'صنعاء', openingBalance: 1000, balance: 2500 },
      { ...state.suppliers[0], id: 'sg-2', city: 'عدن', openingBalance: 500, balance: 7500 },
    ],
    invoices: [],
    vouchers: [],
  });
  assert.equal(supReport.grandTotals.groupCount, 2);
  assert.equal(supReport.grandTotals.closingBalance, 10000);
  assert.equal(supReport.rows[0].groupName, 'عدن');
  assert.equal(supReport.rows[0].sharePercent, 75);
});
