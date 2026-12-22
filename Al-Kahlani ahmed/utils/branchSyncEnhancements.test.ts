import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createCleanInitialState } from '../data/seedData';
import { evaluateOfflineSyncHealth } from './monotonicClock';
import {
  buildBranchScopedSequenceNumber,
  buildPendingSyncBreakdown,
  reconcileInventoryQuantitiesFromLedger,
} from './branchSyncEnhancements';
import {
  dedupeSyncOutbox,
  enqueueOutboxEntry,
  extractMissingColumnFromPostgrestError,
} from './cloudSyncService';

describe('branchSyncEnhancements — Inventory Ledger Reconciliation, Outbox Drilldown & Offline Health', () => {
  it('reconciles item warehouse quantities from productLedger and clamps negative stocks', () => {
    const state = createCleanInitialState();
    const branchId = state.branches[0]?.id || 'br-main';
    const whId = state.warehouses.find((w) => w.branchId === branchId)?.id || state.warehouses[0]?.id || 'wh-main';

    const targetItem = {
      id: 'itm-sync-1',
      code: 'ITM-001',
      branchId,
      name: 'سماد ورقي متوازن',
      unit: 'لتر' as const,
      itemType: 'سماد ورقي' as const,
      costPrice: 1200,
      sellPrice: 1600,
      reorderLevel: 5,
      specialGroupId: null,
      stockByWarehouse: { [whId]: 999 },
      syncFlag: 1 as const,
      createdAt: '2026-04-01T08:00:00Z',
    };
    const otherItem = {
      id: 'itm-sync-2',
      code: 'ITM-002',
      branchId,
      name: 'مبيد فطري وقائي',
      unit: 'كيلوغرام' as const,
      itemType: 'فطري' as const,
      costPrice: 2000,
      sellPrice: 2600,
      reorderLevel: 5,
      specialGroupId: null,
      stockByWarehouse: { [whId]: -12 },
      syncFlag: 1 as const,
      createdAt: '2026-04-01T08:00:00Z',
    };
    const items = [targetItem, otherItem];

    const ledger = [
      {
        id: 'led-1',
        branchId,
        warehouseId: whId,
        itemId: targetItem.id,
        itemName: targetItem.name,
        date: '2026-04-10',
        movementType: 'purchase' as const,
        referenceNumber: 'PUR-001',
        qtyIn: 50,
        qtyOut: 0,
        balanceAfter: 50,
        createdAt: '2026-04-10T10:00:00Z',
      },
      {
        id: 'led-2',
        branchId,
        warehouseId: whId,
        itemId: targetItem.id,
        itemName: targetItem.name,
        date: '2026-04-10',
        movementType: 'sale' as const,
        referenceNumber: 'INV-001',
        qtyIn: 0,
        qtyOut: 14,
        balanceAfter: 36,
        createdAt: '2026-04-10T11:00:00Z',
      },
    ];

    const res = reconcileInventoryQuantitiesFromLedger({
      items,
      warehouses: state.warehouses,
      productLedger: ledger,
      nowIso: '2026-04-12T12:00:00Z',
      ownerUserId: 'usr-owner-1',
    });

    const fixedTarget = res.nextItems.find((i) => i.id === targetItem.id)!;
    assert.equal(fixedTarget.stockByWarehouse[whId], 36);
    assert.equal(fixedTarget.syncFlag, 0);
    assert.equal(fixedTarget.updatedAt, '2026-04-12T12:00:00Z');
    assert.equal(res.updatedItemsCount, 2);
    assert.ok(res.touchedItems.some((i) => i.id === targetItem.id));

    const fixedNegative = res.nextItems.find((i) => i.id === otherItem.id)!;
    assert.equal(fixedNegative.stockByWarehouse[whId], 0);
    assert.equal(res.negativeClampedCount, 1);
  });

  it('builds grouped pending sync breakdown with clickable cross-screen deep-link targets', () => {
    const state = createCleanInitialState();
    const branchId = state.branches[0].id;
    let outbox = enqueueOutboxEntry([], {
      tableName: 'invoices',
      operation: 'INSERT',
      recordId: 'inv-pending-1',
      globalId: 'gid-inv-1',
      payload: { id: 'inv-pending-1', type: 'sale', invoiceNumber: 'INV-B1-0099', partyName: 'مزرعة الخير', netTotal: 4500, branchId },
      userId: 'u1',
      branchId,
    });
    outbox = enqueueOutboxEntry(outbox, {
      tableName: 'expenses',
      operation: 'INSERT',
      recordId: 'vch-pending-1',
      globalId: 'gid-vch-1',
      payload: { id: 'vch-pending-1', voucherNumber: 'RC-B1-0021', partyName: 'سداد عميل', amount: 1200, branchId },
      userId: 'u1',
      branchId,
    });
    outbox = enqueueOutboxEntry(outbox, {
      tableName: 'cashboxes',
      operation: 'UPDATE',
      recordId: state.cashboxes[0].id,
      globalId: 'gid-cb-1',
      payload: { id: state.cashboxes[0].id, name: state.cashboxes[0].name, branchId },
      userId: 'u1',
      branchId,
    });
    // Mark one as failed
    outbox[1] = { ...outbox[1], status: 'failed', lastError: 'network timeout' };

    const breakdown = buildPendingSyncBreakdown({ ...state, syncOutbox: outbox });
    assert.equal(breakdown.totalPending, 3);
    assert.equal(breakdown.totalFailed, 1);
    assert.equal(breakdown.sections.length, 3);

    const salesSection = breakdown.sections.find((s) => s.nav === 'sales')!;
    assert.equal(salesSection.count, 1);
    assert.equal(salesSection.items[0].docNumber, 'INV-B1-0099');
    assert.deepEqual(salesSection.items[0].target, {
      nav: 'sales',
      tab: 'datasheet',
      branchId,
      recordId: 'inv-pending-1',
    });

    const voucherSection = breakdown.sections.find((s) => s.nav === 'vouchers')!;
    assert.equal(voucherSection.failedCount, 1);
    assert.equal(voucherSection.items[0].target.recordId, 'vch-pending-1');
  });

  it('detects >15 days offline gap and system clock rollback accurately', () => {
    const baseNow = Date.UTC(2026, 4, 20, 12, 0, 0);
    const sixteenDaysAgo = baseNow - 16 * 86400_000;
    const recentSync = baseNow - 2 * 86400_000;

    const expiredHealth = evaluateOfflineSyncHealth({
      lastOnlineSyncMs: sixteenDaysAgo,
      nowSystemMs: baseNow,
      clockSnapshot: null,
      trustedNowMs: baseNow,
    });
    assert.equal(expiredHealth.isMoreThan15Days, true);
    assert.equal(expiredHealth.daysSinceLastSync, 16);
    assert.equal(expiredHealth.level, 'warning');
    assert.ok(expiredHealth.message?.includes('15'));

    const freshHealth = evaluateOfflineSyncHealth({
      lastOnlineSyncMs: recentSync,
      nowSystemMs: baseNow,
      clockSnapshot: null,
      trustedNowMs: baseNow,
    });
    assert.equal(freshHealth.isMoreThan15Days, false);
    assert.equal(freshHealth.level, 'ok');

    const tamperedHealth = evaluateOfflineSyncHealth({
      lastOnlineSyncMs: recentSync,
      nowSystemMs: baseNow - 3 * 3600_000, // User rolled clock back by 3 hours
      clockSnapshot: {
        anchorEpochMs: baseNow - 600_000,
        anchorElapsedMs: 1000,
        lastTrustedEpochMs: baseNow,
        source: 'web_performance_now',
      },
      trustedNowMs: baseNow,
    });
    assert.equal(tamperedHealth.clockRolledBack, true);
    assert.equal(tamperedHealth.level, 'critical');
  });

  it('generates branch-isolated sequence numbers across multiple offline branches without collision', () => {
    const branches = createCleanInitialState().branches;
    const b1 = branches[0];
    const b2 = branches[1] || { ...branches[0], id: 'br-2', code: 'BR-02', branchPrefix: 'B2' };

    const b1Num1 = buildBranchScopedSequenceNumber({
      prefix: 'REC',
      branch: b1,
      branchIndex: 1,
      existingNumbers: [],
    });
    const b2Num1 = buildBranchScopedSequenceNumber({
      prefix: 'REC',
      branch: b2,
      branchIndex: 2,
      existingNumbers: [b1Num1],
    });
    const b1Num2 = buildBranchScopedSequenceNumber({
      prefix: 'REC',
      branch: b1,
      branchIndex: 1,
      existingNumbers: [b1Num1, b2Num1],
    });

    assert.notEqual(b1Num1, b2Num1);
    assert.notEqual(b1Num1, b1Num2);
    assert.ok(b2Num1.endsWith('-0001'));
    assert.ok(b1Num2.endsWith('-0002'));
  });

  it('dedupes outbox entries, extracts missing PostgREST/Postgres columns, maps journal_entries, and scopes pending sync by branch', () => {
    const state = createCleanInitialState();
    const b1 = 'br-1';
    const b2 = 'br-2';
    const raw = [
      {
        id: 'ob-1',
        globalId: 'g-1',
        tableName: 'journal_entries',
        operation: 'INSERT' as const,
        recordId: 'je-mxv8b-1',
        payloadJson: JSON.stringify({ id: 'je-mxv8b-1', entryNumber: 'JE-001', description: 'قيد بيع آجل', date: '2026-12-01', totalDebit: 5000, branchId: b1 }),
        userId: 'u1',
        branchId: b1,
        createdAt: '2026-12-01T10:00:00Z',
        updatedAt: '2026-12-01T10:00:00Z',
        retryCount: 1,
        lastError: 'old err',
        status: 'failed' as const,
      },
      {
        id: 'ob-2',
        globalId: 'g-1',
        tableName: 'journal_entries',
        operation: 'UPDATE' as const,
        recordId: 'je-mxv8b-1',
        payloadJson: JSON.stringify({ id: 'je-mxv8b-1', entryNumber: 'JE-001', description: 'قيد بيع آجل محدث', date: '2026-12-01', totalDebit: 5500, branchId: b1 }),
        userId: 'u1',
        branchId: b1,
        createdAt: '2026-12-01T10:05:00Z',
        updatedAt: '2026-12-01T10:05:00Z',
        retryCount: 0,
        lastError: undefined,
        status: 'pending' as const,
      },
      {
        id: 'ob-3',
        globalId: 'g-2',
        tableName: 'journal_entries',
        operation: 'INSERT' as const,
        recordId: 'je-mxv8b-2',
        payloadJson: JSON.stringify({ id: 'je-mxv8b-2', entryNumber: 'JE-002', description: 'قيد فرع آخر', date: '2026-12-01', totalDebit: 1000, branchId: b2 }),
        userId: 'u2',
        branchId: b2,
        createdAt: '2026-12-01T10:06:00Z',
        updatedAt: '2026-12-01T10:06:00Z',
        retryCount: 0,
        lastError: undefined,
        status: 'pending' as const,
      },
    ];

    const deduped = dedupeSyncOutbox(raw);
    assert.equal(deduped.length, 2);
    const mergedJe1 = deduped.find((e) => e.recordId === 'je-mxv8b-1')!;
    assert.equal(mergedJe1.operation, 'INSERT');
    assert.equal(mergedJe1.retryCount, 1);

    assert.equal(
      extractMissingColumnFromPostgrestError(
        `{"code":"PGRST204","message":"Could not find the 'description' column of 'journal_entries' in the schema cache"}`
      ),
      'description'
    );
    assert.equal(
      extractMissingColumnFromPostgrestError(
        `{"code":"42703","message":"column journal_entries.total_debit does not exist"}`
      ),
      'total_debit'
    );
    assert.equal(extractMissingColumnFromPostgrestError('{"code":"42501","message":"permission denied"}'), null);

    const b1Breakdown = buildPendingSyncBreakdown({ ...state, syncOutbox: deduped }, b1);
    assert.equal(b1Breakdown.totalPending, 1);
    assert.equal(b1Breakdown.sections[0].groupKey, 'journal_entries');
    assert.equal(b1Breakdown.sections[0].sectionLabel, 'القيود اليومية المحاسبية');
    assert.equal(b1Breakdown.sections[0].items[0].docNumber, 'JE-001');
    assert.ok(b1Breakdown.sections[0].items[0].outboxId);
  });
});
