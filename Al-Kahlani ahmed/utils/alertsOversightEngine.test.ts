import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GENESIS_AUDIT_HASH,
  buildChainedAuditEntry,
  buildOverdueCustomersRangeReport,
  buildOversightAlertsCenter,
  checkPeriodLock,
  computeBranchCollectionRanking,
  detectInvoiceAnomalyWarnings,
  verifyAuditHashChain,
} from './alertsOversightEngine';
import { createSeedState } from './testFixtures';

test('verifyAuditHashChain validates chained SHA-256 audit entries and detects tampering', () => {
  const e1 = buildChainedAuditEntry({
    id: 'aud-1',
    timestamp: '2026-12-01T09:00:00Z',
    branchId: 'br-sanaa',
    userId: 'usr-admin',
    userName: 'مدير النظام',
    userRole: 'admin',
    action: 'create',
    entityType: 'invoice',
    entityId: 'inv-1',
    entityLabel: 'SL-1001',
    oldValue: null,
    newValue: '50000',
    previousLog: null,
  });
  assert.equal(e1.prevHash, GENESIS_AUDIT_HASH);

  const e2 = buildChainedAuditEntry({
    id: 'aud-2',
    timestamp: '2026-12-01T10:00:00Z',
    branchId: 'br-sanaa',
    userId: 'usr-admin',
    userName: 'مدير النظام',
    userRole: 'admin',
    action: 'update',
    entityType: 'voucher',
    entityId: 'vch-1',
    entityLabel: 'RC-1001',
    oldValue: '1000',
    newValue: '2000',
    previousLog: e1,
  });
  assert.equal(e2.prevHash, e1.rowHash);

  // Logs in store are newest-first
  const okChain = verifyAuditHashChain([e2, e1]);
  assert.equal(okChain.intact, true);
  assert.equal(okChain.hashedCount, 2);

  // Tamper oldValue on e1
  const tamperedE1 = { ...e1, newValue: '999999' };
  const badChain = verifyAuditHashChain([e2, tamperedE1]);
  assert.equal(badChain.intact, false);
  assert.ok(badChain.brokenEntryIds.includes('aud-1'));
});

test('checkPeriodLock enforces global and per-branch locked dates', () => {
  const locked = checkPeriodLock({
    dateIso: '2026-11-30',
    branchId: 'br-sanaa',
    lockedUntilDate: '2026-11-30',
  });
  assert.equal(locked.locked, true);
  assert.equal(locked.lockedUntil, '2026-11-30');

  const branchLocked = checkPeriodLock({
    dateIso: '2026-12-05',
    branchId: 'br-ibb',
    lockedUntilDate: '2026-11-30',
    branchLockedDates: { 'br-ibb': '2026-12-05' },
  });
  assert.equal(branchLocked.locked, true);
  assert.equal(branchLocked.lockedUntil, '2026-12-05');

  const openPeriod = checkPeriodLock({
    dateIso: '2026-12-06',
    branchId: 'br-ibb',
    lockedUntilDate: '2026-11-30',
    branchLockedDates: { 'br-ibb': '2026-12-05' },
  });
  assert.equal(openPeriod.locked, false);
});

test('computeBranchCollectionRanking ranks branches by weighted collection performance', () => {
  const state = createSeedState();
  const rows = computeBranchCollectionRanking({
    branches: state.branches,
    customers: state.customers,
    invoices: state.invoices,
    vouchers: state.vouchers,
    todayIso: '2026-12-06',
    graceDays: 30,
  });

  assert.equal(rows.length, state.branches.length);
  assert.equal(rows[0].rank, 1);
  assert.ok(rows[0].score >= rows[1].score);
  assert.ok(rows.every((r) => r.score >= 0 && r.score <= 100));
});

test('buildOverdueCustomersRangeReport filters by min/max days and assigns risk tiers', () => {
  const state = createSeedState();
  const report = buildOverdueCustomersRangeReport({
    customers: state.customers,
    branches: state.branches,
    invoices: state.invoices,
    vouchers: state.vouchers,
    todayIso: '2026-12-06',
    minDaysOverdue: 30,
    branchId: 'all',
  });
  assert.ok(report.length > 0);
  assert.ok(report.every((r) => r.daysOverdue >= 30 && r.balance > 0));
  assert.equal(report[0].riskTier, 'urgent');
});

test('detectInvoiceAnomalyWarnings flags duplicates, below-cost sales, and >=30% discounts', () => {
  const state = createSeedState();
  const nowMs = Date.parse('2026-12-06T12:02:00Z');
  const existing = [
    {
      ...state.invoices[0],
      createdAt: '2026-12-06T12:00:00Z',
      netTotal: 50000,
    },
  ];

  const anomaly = detectInvoiceAnomalyWarnings({
    candidate: {
      branchId: 'br-sanaa',
      type: 'sale',
      partyId: 'cus-s1',
      netTotal: 50000,
      subtotal: 100000,
      discount: 50000,
      lines: [
        {
          id: 'ln-test',
          itemId: 'itm-s1',
          itemName: 'سوبر أكس',
          unit: 'عبوة',
          quantity: 2,
          unitPrice: 15000,
          costPrice: 18000,
          lineTotal: 30000,
          isSpecial: false,
          specialGroupId: null,
        },
      ],
    },
    existingInvoices: existing,
    nowMs,
    allowBelowCost: false,
  });

  assert.equal(anomaly.requiresAdminApproval, true);
  assert.equal(anomaly.warnings.length, 3);
});

test('buildOversightAlertsCenter aggregates cashbox, shortage, overdue, and low-stock alerts', () => {
  const state = createSeedState();
  const alerts = buildOversightAlertsCenter({
    state,
    branchId: 'all',
    todayIso: '2026-12-06',
    symbol: 'ر.ي',
    isAdminOrManager: true,
  });
  assert.ok(alerts.length > 0);
  assert.ok(alerts.some((a) => a.category === 'cashbox'));
  assert.ok(alerts.some((a) => a.category === 'overdue_customer'));
});
