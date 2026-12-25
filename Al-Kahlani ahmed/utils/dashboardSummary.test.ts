import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDashboardDonut,
  computeDashboardDomains,
  computeDashboardKpis,
  computeDashboardOperations,
} from './dashboardSummary';
import { computeSystemAlerts } from './rules';
import { createSeedState } from './testFixtures';

test('computeDashboardKpis excludes cancelled/draft invoices and archived items', () => {
  const state = createSeedState();
  state.items = [
    ...state.items,
    {
      id: 'it-archived',
      code: 'ARC-1',
      barcode: '',
      branchId: 'br-main',
      name: 'Archived Item',
      unit: 'لتر',
      itemType: 'مبيد',
      costPrice: 1000,
      sellPrice: 1200,
      reorderLevel: 10,
      stockByWarehouse: { 'wh-main': 50 },
      isArchived: true,
      specialGroupId: null,
      createdAt: '2026-01-01',
    },
  ];

  const base = computeDashboardKpis({
    state,
    activeBranchId: 'all',
    role: 'admin',
    userBranchId: 'br-main',
  });

  state.invoices.push({
    id: 'inv-cancelled-test',
    invoiceNumber: 'INV-CANCEL-1',
    type: 'sale',
    branchId: 'br-main',
    warehouseId: 'wh-main',
    date: '2026-02-01',
    status: 'cancelled',
    partyId: 'cash_customer',
    partyName: 'نقدي',
    paymentMethod: 'cash',
    lines: [],
    subtotal: 999999,
    discount: 0,
    netTotal: 999999,
    totalCost: 0,
    createdByUserId: 'u-admin',
    createdByName: 'Admin',
    createdByRole: 'admin',
    createdAt: '2026-02-01T00:00:00Z',
  });

  const after = computeDashboardKpis({
    state,
    activeBranchId: 'all',
    role: 'admin',
    userBranchId: 'br-main',
  });

  assert.equal(after.totalSales, base.totalSales);
  assert.equal(after.salesCount, base.salesCount);
  assert.equal(after.inventoryValue, base.inventoryValue);
  assert.ok(after.salesRatioPercent >= 0 && after.salesRatioPercent <= 100);
});

test('computeDashboardDonut sums to 100% and computes net cashflow', () => {
  const state = createSeedState();
  const donut = computeDashboardDonut({
    state,
    activeBranchId: 'all',
    role: 'admin',
    userBranchId: 'br-main',
  });

  assert.equal(donut.receiptsPercent + donut.paymentsPercent, 100);
  assert.equal(donut.netCashFlow, donut.receiptsTotal - donut.paymentsTotal);
});

test('computeDashboardOperations returns all 8 core rows with valid shares', () => {
  const state = createSeedState();
  const ops = computeDashboardOperations({
    state,
    activeBranchId: 'all',
    role: 'admin',
    userBranchId: 'br-main',
  });

  assert.equal(ops.length, 8);
  for (const row of ops) {
    assert.ok(row.sharePercent >= 0 && row.sharePercent <= 100);
  }
});

test('computeDashboardDomains and computeOperationalAlerts ignore archived items and reorderLevel <= 0', () => {
  const state = createSeedState();
  const beforeDomains = computeDashboardDomains({
    state,
    activeBranchId: 'all',
    role: 'admin',
    userBranchId: 'br-main',
  });
  const beforeAlerts = computeSystemAlerts(state, 'all', 'admin', 'br-main', '2026-03-01');

  state.items.push(
    {
      id: 'it-zero-reorder',
      code: 'ZR-1',
      barcode: '',
      branchId: 'br-main',
      name: 'Zero Reorder Item',
      unit: 'حبة',
      itemType: 'عام',
      costPrice: 10,
      sellPrice: 20,
      reorderLevel: 0,
      stockByWarehouse: { 'wh-main': 0 },
      specialGroupId: null,
      createdAt: '2026-01-01',
    },
    {
      id: 'it-arch-low',
      code: 'ARCL-1',
      barcode: '',
      branchId: 'br-main',
      name: 'Archived Low Item',
      unit: 'حبة',
      itemType: 'عام',
      costPrice: 10,
      sellPrice: 20,
      reorderLevel: 10,
      stockByWarehouse: { 'wh-main': 0 },
      isArchived: true,
      specialGroupId: null,
      createdAt: '2026-01-01',
    }
  );

  const afterDomains = computeDashboardDomains({
    state,
    activeBranchId: 'all',
    role: 'admin',
    userBranchId: 'br-main',
  });
  const afterAlerts = computeSystemAlerts(state, 'all', 'admin', 'br-main', '2026-03-01');

  assert.equal(afterDomains.lowStockCount, beforeDomains.lowStockCount);
  assert.equal(afterAlerts.lowStockItems.length, beforeAlerts.lowStockItems.length);
});
