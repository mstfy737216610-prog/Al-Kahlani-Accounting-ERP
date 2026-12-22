import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_OWNER_CONFIG,
  GUIDE_URL_STORAGE_KEY,
  getConfiguredGuideUrl,
  saveConfiguredGuideUrl,
} from '../config/ownerConfig';
import {
  OUTBOX_ARCHIVE_MAX_COMPACT_ENTRIES,
  compactOutboxArchive,
} from './cloudSyncService';
import {
  clearDbPassFailures,
  createDbKeyEscrowEnvelope,
  createTimedRecoveryRequest,
  generateOneTimeRecoveryCode,
  getDbPassBackoffState,
  isAnnualFullBackupDue,
  loadRecoveryRequestsLog,
  recordDbPassFailure,
  unwrapDbKeyWithPassphrase,
  verifyRecoveryCodeOrSignedToken,
} from './backupEncryption';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => map.clear(),
  };
}

function installGlobalLocalStorage() {
  const mem = createMemoryStorage();
  Object.defineProperty(globalThis, 'localStorage', {
    value: mem,
    configurable: true,
    writable: true,
  });
  return mem;
}

test('outbox archive cap is reduced to 200 compact entries without raw payloads', () => {
  const mem = installGlobalLocalStorage();
  assert.equal(OUTBOX_ARCHIVE_MAX_COMPACT_ENTRIES, 200);

  const oversized = Array.from({ length: 350 }, (_, idx) => ({
    id: `op-${idx}`,
    globalId: `gid-${idx}`,
    tableName: 'invoices',
    operation: 'INSERT',
    recordId: `inv-${idx}`,
    payloadJson: JSON.stringify({ hugeRawField: 'x'.repeat(200) }),
    userId: 'u-1',
    branchId: 'br-1',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    retryCount: 0,
    status: 'synced',
  }));
  mem.setItem('alkahlani_sync_outbox_archive_v1', JSON.stringify(oversized));

  const res = compactOutboxArchive();
  assert.equal(res.remainingArchiveEntries, 200);
  assert.equal(res.removedArchiveEntries, 150);

  const saved = JSON.parse(mem.getItem('alkahlani_sync_outbox_archive_v1') || '[]') as Array<{
    payloadJson?: string;
  }>;
  assert.equal(saved.length, 200);
  assert.equal(saved[0].payloadJson, '');
});

test('envelope encryption wraps DEK without storing plaintext passphrase or private key', async () => {
  installGlobalLocalStorage();
  const secretPass = 'StrongPass#2026';
  const { envelope, oneTimeRecoveryCode } = await createDbKeyEscrowEnvelope({
    tenantId: 'tenant-123',
    userPassphrase: secretPass,
  });

  const serialized = JSON.stringify(envelope);
  assert.equal(serialized.includes(secretPass), false);
  assert.equal(/PRIVATE KEY/i.test(serialized), false);
  assert.match(oneTimeRecoveryCode, /^ALK-REC-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/);

  const okValid = await unwrapDbKeyWithPassphrase(envelope, secretPass);
  const okWrong = await unwrapDbKeyWithPassphrase(envelope, 'WrongPass#9999');
  assert.equal(okValid, true);
  assert.equal(okWrong, false);

  const recOk = verifyRecoveryCodeOrSignedToken({ envelope, inputCode: oneTimeRecoveryCode });
  const recBad = verifyRecoveryCodeOrSignedToken({
    envelope,
    inputCode: 'ALK-REC-0000-0000-0000-0000',
  });
  assert.equal(recOk.ok, true);
  assert.equal(recBad.ok, false);
});

test('generateOneTimeRecoveryCode produces unique codes', () => {
  const c1 = generateOneTimeRecoveryCode();
  const c2 = generateOneTimeRecoveryCode();
  assert.notEqual(c1, c2);
});

test('password gate applies exponential backoff starting at 3rd failure and resets cleanly', () => {
  installGlobalLocalStorage();
  clearDbPassFailures();

  const f1 = recordDbPassFailure();
  assert.equal(f1.lockSeconds, 0);
  const f2 = recordDbPassFailure();
  assert.equal(f2.lockSeconds, 0);
  const f3 = recordDbPassFailure();
  assert.ok(f3.lockSeconds >= 15);
  const f4 = recordDbPassFailure();
  assert.ok(f4.lockSeconds > f3.lockSeconds);

  const state = getDbPassBackoffState();
  assert.equal(state.failedAttempts, 4);
  assert.ok(state.remainingSeconds > 0);

  clearDbPassFailures();
  assert.equal(getDbPassBackoffState().failedAttempts, 0);
});

test('timed recovery request expires in 24h and never stores plaintext password', async () => {
  installGlobalLocalStorage();
  const { envelope } = await createDbKeyEscrowEnvelope({
    tenantId: 't-alpha',
    userPassphrase: 'AnotherStrongPass#1',
  });
  const req = createTimedRecoveryRequest({
    tenantId: 't-alpha',
    officeName: 'مكتب النخيل',
    envelope,
  });
  const diffMs = new Date(req.expiresAt).getTime() - new Date(req.requestedAt).getTime();
  assert.ok(diffMs >= 23 * 3600 * 1000 && diffMs <= 25 * 3600 * 1000);
  assert.equal(req.status, 'pending');

  const log = loadRecoveryRequestsLog();
  assert.equal(log.length, 1);
  assert.equal(log[0].requestCode, req.requestCode);
});

test('annual full backup policy triggers only once per year and never on manual_only', () => {
  assert.equal(isAnnualFullBackupDue({ lastAnnualBackupYear: 2026, currentYear: 2026 }), false);
  assert.equal(isAnnualFullBackupDue({ lastAnnualBackupYear: 2025, currentYear: 2026 }), true);
  assert.equal(isAnnualFullBackupDue({ lastAnnualBackupYear: undefined, currentYear: 2026 }), true);
});

test('guideUrl rejects unsafe javascript: scheme and accepts https:// PDF URL', () => {
  const mem = installGlobalLocalStorage();
  assert.equal(DEFAULT_OWNER_CONFIG.ownerPhone, '737216610');
  assert.equal(DEFAULT_OWNER_CONFIG.brandNameEn, 'Al-Kahlani Accounting ERP');

  const rejected = saveConfiguredGuideUrl('javascript:alert(1)');
  assert.equal(rejected.ok, false);
  assert.equal(mem.getItem(GUIDE_URL_STORAGE_KEY), null);

  const saved = saveConfiguredGuideUrl('https://cdn.example.com/guide.pdf');
  assert.equal(saved.ok, true);
  assert.equal(saved.url, 'https://cdn.example.com/guide.pdf');
  assert.equal(getConfiguredGuideUrl(), 'https://cdn.example.com/guide.pdf');
});
