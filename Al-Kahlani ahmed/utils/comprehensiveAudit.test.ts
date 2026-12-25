import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildDailyMovementReport } from './dailyMovementEngine';
import { computeUnitPriceFromBase, convertPriceBetweenUnits } from './inventoryUnitsService';
import {
  formatEnglishDate,
  groupRecordsByDay,
  normalizeDigitsToEnglish,
  resolveDateRangePreset,
} from './dateFilterHelpers';
import { buildOversightAlertsCenter } from './alertsOversightEngine';
import { createSeedState } from './testFixtures';

describe('Comprehensive Audit Upgrades (Daily Movement, Units, Dates, Low-Stock)', () => {
  it('reconciles daily movement report and keeps credit strictly separate from cashbox', () => {
    const report = buildDailyMovementReport({
      branches: [{ id: 'br-1', code: 'B1', name: 'الفرع الرئيسي', city: 'صنعاء', address: '', phone: '', isMain: true, isActive: true, createdAt: '2026-01-01' }],
      cashboxes: [{ id: 'cb-1', branchId: 'br-1', name: 'الصندوق الرئيسي', openingBalance: 1000, balance: 1000, isPrimary: true, createdAt: '2026-01-01' }],
      invoices: [
        {
          id: 'inv-1', invoiceNumber: 'S-1', type: 'sale', branchId: 'br-1', warehouseId: 'wh-1', cashboxId: 'cb-1',
          partyId: 'c1', partyName: 'عميل نقدي', paymentMethod: 'cash', date: '2026-12-20', status: 'posted',
          lines: [], subtotal: 5000, discount: 0, netTotal: 5000, totalCost: 0,
          createdByUserId: 'u1', createdByName: 'مدير', createdByRole: 'admin', createdAt: '2026-12-20T10:00:00Z',
        },
        {
          id: 'inv-2', invoiceNumber: 'S-2', type: 'sale', branchId: 'br-1', warehouseId: 'wh-1',
          partyId: 'c2', partyName: 'عميل آجل', paymentMethod: 'credit', date: '2026-12-20', status: 'posted',
          lines: [], subtotal: 8000, discount: 0, netTotal: 8000, totalCost: 0,
          createdByUserId: 'u1', createdByName: 'مدير', createdByRole: 'admin', createdAt: '2026-12-20T11:00:00Z',
        },
      ],
      vouchers: [
        {
          id: 'v-1', voucherNumber: 'PV-1', type: 'general_expense', direction: 'out', branchId: 'br-1', cashboxId: 'cb-1',
          accountId: 'acc-501', amount: 1200, date: '2026-12-20', status: 'posted', notes: 'كهرباء',
          createdByUserId: 'u1', createdByName: 'مدير', createdAt: '2026-12-20T12:00:00Z',
        },
      ],
      cashTransfers: [],
      fromDate: '2026-12-20',
      toDate: '2026-12-20',
      branchId: 'br-1',
    });

    assert.equal(report.totals.openingBalance, 1000);
    assert.equal(report.totals.totalCashIn, 5000);
    assert.equal(report.totals.totalCashOut, 1200);
    assert.equal(report.totals.netCashMovement, 3800);
    assert.equal(report.totals.closingBalance, 4800);
    assert.equal(report.totals.totalCreditSales, 8000);
    assert.equal(report.cashInflows.length, 1);
    assert.equal(report.creditMovements.length, 1);
  });

  it('derives carton price accurately from base packet price (500 x 20 = 10000) and reverses cleanly', () => {
    const item = {
      unit: 'باكت',
      sellPrice: 500,
      costPrice: 350,
      extraUnits: [{ id: 'eu-1', unitName: 'كرتون', packFactor: 20, sellPrice: 0 }],
    };
    assert.equal(computeUnitPriceFromBase(item, 'باكت', 'sell'), 500);
    assert.equal(computeUnitPriceFromBase(item, 'كرتون', 'sell'), 10000);
    assert.equal(computeUnitPriceFromBase(item, 'كرتون', 'cost'), 7000);
    assert.equal(convertPriceBetweenUnits(10000, 20, 1), 500);
  });

  it('normalizes Arabic-Indic digits to English 0-9 and groups records by day cleanly', () => {
    assert.equal(normalizeDigitsToEnglish('٢٠٢٦-١٢-٢١ / ٥٠٠'), '2026-12-21 / 500');
    assert.equal(formatEnglishDate('٢٠٢٦-١٢-٢١T10:00:00Z'), '2026-12-21');
    const r = resolveDateRangePreset('yesterday', '2026-12-21');
    assert.equal(r.fromDate, '2026-12-20');
    assert.equal(r.toDate, '2026-12-20');
    const buckets = groupRecordsByDay(
      [
        { id: '1', date: '2026-12-19' },
        { id: '2', date: '2026-12-21' },
        { id: '3', date: '2026-12-21' },
      ],
      (x) => x.date
    );
    assert.equal(buckets.length, 2);
    assert.equal(buckets[0].date, '2026-12-21');
    assert.equal(buckets[0].count, 2);
  });

  it('eliminates false low-stock alerts for archived, unset reorderLevel, or unstocked items', () => {
    const state = createSeedState();
    state.branches = [
      { id: 'br-a', code: 'A', name: 'فرع عدن', city: 'عدن', address: '', phone: '', isMain: true, isActive: true, createdAt: '2026-01-01' },
    ];
    state.warehouses = [
      { id: 'wh-a', branchId: 'br-a', name: 'مخزن عدن', location: '', isPrimary: true, createdAt: '2026-01-01' },
    ];
    state.items = [
      { id: 'i1', branchId: 'br-a', code: '1', name: 'مؤرشف', unit: 'حبة', costPrice: 10, sellPrice: 20, reorderLevel: 5, stockByWarehouse: { 'wh-a': 1 }, isArchived: true, createdAt: '2026-01-01' },
      { id: 'i2', branchId: 'br-a', code: '2', name: 'بلا حد طلب', unit: 'حبة', costPrice: 10, sellPrice: 20, reorderLevel: 0, stockByWarehouse: { 'wh-a': 0 }, createdAt: '2026-01-01' },
      { id: 'i3', branchId: 'br-a', code: '3', name: 'غير مدخل', unit: 'حبة', costPrice: 10, sellPrice: 20, reorderLevel: 5, stockByWarehouse: {}, createdAt: '2026-01-01' },
      { id: 'i4', branchId: 'br-a', code: '4', name: 'مبيد نشط', unit: 'عبوة', costPrice: 100, sellPrice: 150, reorderLevel: 10, stockByWarehouse: { 'wh-a': 3 }, createdAt: '2026-01-01' },
    ] as typeof state.items;

    const alerts = buildOversightAlertsCenter({
      state,
      branchId: 'br-a',
      todayIso: '2026-12-21',
      symbol: 'ر.ي',
      isAdminOrManager: true,
    });
    const lowStock = alerts.filter((a) => a.category === 'low_stock');
    assert.equal(lowStock.length, 1);
    assert.equal(lowStock[0].targetItemId, 'i4');
    assert.equal(lowStock[0].targetBranchId, 'br-a');
    assert.equal(lowStock[0].targetWarehouseId, 'wh-a');
    assert.ok(lowStock[0].detail.includes('فرع عدن'));
    assert.ok(lowStock[0].detail.includes('مخزن عدن'));
  });
});
