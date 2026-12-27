import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInterBranchEntries,
  computeBilateralBranchStatement,
  computeBranchDebtMatrix,
  listInterBranchCurrencies,
} from './interBranchLedger';
import type { CashTransfer, CustomerTransfer, StockTransfer } from '../types/accounting';

const makeStock = (overrides: Partial<StockTransfer> = {}): StockTransfer => ({
  id: 'st-1',
  transferNumber: 'TR-001',
  date: '2026-12-20',
  fromBranchId: 'br-a',
  fromWarehouseId: 'wh-a',
  toBranchId: 'br-b',
  toWarehouseId: 'wh-b',
  itemId: 'it-1',
  itemCode: 'ITM-1',
  itemName: 'سماد يوريا',
  unit: 'كيس',
  itemType: 'normal',
  costPrice: 500,
  sellPrice: 700,
  quantity: 10,
  status: 'received',
  createdByUserId: 'u-1',
  createdByName: 'Admin',
  createdAt: '2026-12-20T10:00:00Z',
  ...overrides,
});

const makeCash = (overrides: Partial<CashTransfer> = {}): CashTransfer => ({
  id: 'ct-1',
  transferNumber: 'CT-001',
  date: '2026-12-21',
  fromBranchId: 'br-b',
  toBranchId: 'br-a',
  fromCashboxId: 'cb-b',
  toCashboxId: 'cb-a',
  amount: 10000,
  status: 'received',
  createdByUserId: 'u-1',
  createdByName: 'Admin',
  createdAt: '2026-12-21T09:00:00Z',
  ...overrides,
});

const makeCustomerTr = (overrides: Partial<CustomerTransfer> = {}): CustomerTransfer => ({
  id: 'cu-1',
  transferNumber: 'CUST-001',
  date: '2026-12-22',
  customerId: 'c-1',
  customerName: 'أحمد صالح',
  fromBranchId: 'br-a',
  toBranchId: 'br-b',
  transferredBalance: 3500,
  status: 'received',
  createdByUserId: 'u-1',
  createdByName: 'Admin',
  createdAt: '2026-12-22T09:00:00Z',
  ...overrides,
});

describe('interBranchLedger', () => {
  it('prices inventory transfer using transferPrice when provided, else costPrice', () => {
    const entries = buildInterBranchEntries({
      stockTransfers: [
        makeStock({ id: 'st-cost', quantity: 4, costPrice: 500, transferPrice: undefined }),
        makeStock({ id: 'st-custom', quantity: 4, costPrice: 500, transferPrice: 600 }),
      ],
      cashTransfers: [],
      customerTransfers: [],
      defaultCurrency: 'ر.ي',
    });

    assert.equal(entries[0].amount, 2000);
    assert.equal(entries[1].amount, 2400);

    const stmt = computeBilateralBranchStatement({
      entries,
      branchAId: 'br-a',
      branchBId: 'br-b',
      currency: 'ر.ي',
    });
    assert.equal(stmt.totalDebit, 4400);
    assert.equal(stmt.debtorBranchId, 'br-b');
    assert.equal(stmt.creditorBranchId, 'br-a');
    assert.equal(stmt.absNetBalance, 4400);
  });

  it('cash transfer 10,000 B->A then return 10,000 A->B zeroes out completely', () => {
    const entries = buildInterBranchEntries({
      stockTransfers: [],
      cashTransfers: [
        makeCash({ id: 'ct-1', fromBranchId: 'br-b', toBranchId: 'br-a', amount: 10000 }),
        makeCash({
          id: 'ct-2',
          date: '2026-12-22',
          fromBranchId: 'br-a',
          toBranchId: 'br-b',
          amount: 10000,
          createdAt: '2026-12-22T12:00:00Z',
        }),
      ],
      customerTransfers: [],
      defaultCurrency: 'ر.ي',
    });

    const mid = computeBilateralBranchStatement({
      entries: [entries[0]],
      branchAId: 'br-a',
      branchBId: 'br-b',
      currency: 'ر.ي',
    });
    assert.equal(mid.debtorBranchId, 'br-a');
    assert.equal(mid.creditorBranchId, 'br-b');
    assert.equal(mid.absNetBalance, 10000);

    const settled = computeBilateralBranchStatement({
      entries,
      branchAId: 'br-a',
      branchBId: 'br-b',
      currency: 'ر.ي',
    });
    assert.equal(settled.netBalance, 0);
    assert.equal(settled.debtorBranchId, null);
    assert.equal(settled.creditorBranchId, null);
    assert.equal(settled.rows[0].runningBalance, -10000);
    assert.equal(settled.rows[1].runningBalance, 0);
  });

  it('excludes pending and cancelled transfers from settled balance', () => {
    const entries = buildInterBranchEntries({
      stockTransfers: [
        makeStock({ id: 'st-recv', quantity: 2, costPrice: 1000, status: 'received' }),
        makeStock({ id: 'st-pend', quantity: 5, costPrice: 1000, status: 'pending' }),
        makeStock({ id: 'st-canc', quantity: 3, costPrice: 1000, status: 'cancelled' }),
      ],
      cashTransfers: [],
      customerTransfers: [],
      defaultCurrency: 'ر.ي',
    });

    const stmt = computeBilateralBranchStatement({
      entries,
      branchAId: 'br-a',
      branchBId: 'br-b',
      currency: 'ر.ي',
    });
    assert.equal(stmt.receivedCount, 1);
    assert.equal(stmt.pendingCount, 1);
    assert.equal(stmt.cancelledCount, 1);
    assert.equal(stmt.totalDebit, 2000);
    assert.equal(stmt.netBalance, 2000);
  });

  it('handles customer receivable transfer and legacy undefined status', () => {
    const entries = buildInterBranchEntries({
      stockTransfers: [],
      cashTransfers: [],
      customerTransfers: [
        makeCustomerTr({ id: 'cu-pos', transferredBalance: 3500, status: undefined }),
        makeCustomerTr({ id: 'cu-neg', transferredBalance: -500, status: 'received' }),
      ],
      defaultCurrency: 'ر.ي',
    });

    const stmt = computeBilateralBranchStatement({
      entries,
      branchAId: 'br-a',
      branchBId: 'br-b',
      currency: 'ر.ي',
    });
    assert.equal(stmt.totalDebit, 3500);
    assert.equal(stmt.totalCredit, 500);
    assert.equal(stmt.netBalance, 3000);
    assert.equal(stmt.debtorBranchId, 'br-b');
  });

  it('never mixes different currencies and enforces role filtering in debt matrix', () => {
    const entries = buildInterBranchEntries({
      stockTransfers: [
        makeStock({ id: 's-yer', fromBranchId: 'main', toBranchId: 'br-1', quantity: 10, costPrice: 100, currency: 'ر.ي' }),
        makeStock({ id: 's-usd', fromBranchId: 'main', toBranchId: 'br-1', quantity: 10, costPrice: 20, currency: 'USD' }),
        makeStock({ id: 's-other', fromBranchId: 'br-2', toBranchId: 'br-3', quantity: 5, costPrice: 100, currency: 'ر.ي' }),
      ],
      cashTransfers: [],
      customerTransfers: [],
      defaultCurrency: 'ر.ي',
    });

    assert.deepEqual(listInterBranchCurrencies(entries, 'ر.ي').sort(), ['USD', 'ر.ي']);

    const yerAdmin = computeBranchDebtMatrix({
      entries,
      branches: [
        { id: 'main', name: 'الفرع الرئيسي' },
        { id: 'br-1', name: 'فرع إب' },
        { id: 'br-2', name: 'فرع تعز' },
        { id: 'br-3', name: 'فرع عدن' },
      ],
      currency: 'ر.ي',
      viewerRole: 'admin',
      viewerBranchId: 'main',
    });
    assert.equal(yerAdmin.length, 2);
    const mainPair = yerAdmin.find((p) => p.branchAId === 'br-1' || p.branchBId === 'br-1');
    assert.equal(mainPair?.absNetBalance, 1000);

    const yerBranch1 = computeBranchDebtMatrix({
      entries,
      branches: [
        { id: 'main', name: 'الفرع الرئيسي' },
        { id: 'br-1', name: 'فرع إب' },
        { id: 'br-2', name: 'فرع تعز' },
        { id: 'br-3', name: 'فرع عدن' },
      ],
      currency: 'ر.ي',
      viewerRole: 'manager',
      viewerBranchId: 'br-1',
    });
    assert.equal(yerBranch1.length, 1);

    const usdAdmin = computeBranchDebtMatrix({
      entries,
      branches: [
        { id: 'main', name: 'الفرع الرئيسي' },
        { id: 'br-1', name: 'فرع إب' },
      ],
      currency: 'USD',
      viewerRole: 'admin',
      viewerBranchId: 'main',
    });
    assert.equal(usdAdmin.length, 1);
    assert.equal(usdAdmin[0].absNetBalance, 200);
  });

  it('filters bilateral statement by transfer kind and date range', () => {
    const entries = buildInterBranchEntries({
      stockTransfers: [makeStock({ id: 'st-1', date: '2026-12-01', quantity: 2, costPrice: 500 })],
      cashTransfers: [makeCash({ id: 'ct-1', date: '2026-12-10', fromBranchId: 'br-b', toBranchId: 'br-a', amount: 400 })],
      customerTransfers: [makeCustomerTr({ id: 'cu-1', date: '2026-12-20', transferredBalance: 100 })],
      defaultCurrency: 'ر.ي',
    });

    const cashOnly = computeBilateralBranchStatement({
      entries,
      branchAId: 'br-a',
      branchBId: 'br-b',
      currency: 'ر.ي',
      kindFilter: 'cash',
    });
    assert.equal(cashOnly.rows.length, 1);
    assert.equal(cashOnly.totalCredit, 400);

    const rangeOnly = computeBilateralBranchStatement({
      entries,
      branchAId: 'br-a',
      branchBId: 'br-b',
      currency: 'ر.ي',
      fromDate: '2026-12-05',
      toDate: '2026-12-15',
    });
    assert.equal(rangeOnly.rows.length, 1);
    assert.equal(rangeOnly.rows[0].kind, 'cash');
  });
});
