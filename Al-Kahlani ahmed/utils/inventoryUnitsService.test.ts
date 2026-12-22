import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSingleItemTraceReport,
  formatInventoryStockUnit,
  formatQty4,
  roundQty4,
} from './inventoryUnitsService';
import { createSeedState } from './testFixtures';

test('roundQty4 and formatQty4 preserve 4-decimal precision without floating drift', () => {
  assert.equal(roundQty4(1.23456), 1.2346);
  assert.equal(roundQty4(0.1 + 0.2), 0.3);
  assert.equal(roundQty4(Number.NaN), 0);
  assert.equal(formatQty4(12.5), '12.5');
  assert.equal(formatQty4(3.12344), '3.1234');
});

test('formatInventoryStockUnit renders smallest, largest, and hierarchy modes accurately', () => {
  const item = {
    unit: 'حبة',
    extraUnits: [
      { id: 'u1', unitName: 'باكت', packFactor: 6, sellPrice: 6000 },
      { id: 'u2', unitName: 'كرتون', packFactor: 24, sellPrice: 23000 },
    ],
  };

  assert.equal(formatInventoryStockUnit(item, 56.25, 'smallest'), '56.25 حبة');
  assert.equal(formatInventoryStockUnit(item, 48, 'largest'), '2 كرتون');
  assert.equal(formatInventoryStockUnit(item, 56.25, 'hierarchy'), '2 كرتون + 1 باكت + 2.25 حبة');
  assert.equal(formatInventoryStockUnit(item, -25, 'hierarchy'), '-1 كرتون + 1 حبة');
});

test('buildSingleItemTraceReport computes opening balance, in-period movements, and closing balance', () => {
  const state = createSeedState();
  const item = state.items.find((i) => i.id === 'itm-s3')!;

  const trace = buildSingleItemTraceReport({
    item,
    invoices: state.invoices,
    warehouseEntries: state.warehouseEntries,
    stockTransfers: state.stockTransfers,
    branches: state.branches,
    fromDate: '2026-11-01',
    toDate: '2026-12-31',
    branchId: 'br-sanaa',
  });

  // Before 2026-11-01, inv-7 (2026-07-15) sold 5 units -> opening = -5
  assert.equal(trace.openingBalance, -5);
  assert.ok(trace.rows.length >= 4);
  const expectedClosing = roundQty4(trace.openingBalance + trace.totalIn - trace.totalOut);
  assert.equal(trace.closingBalance, expectedClosing);
});
