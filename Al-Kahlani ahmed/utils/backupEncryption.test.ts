import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALK_BACKUP_MAGIC,
  decodeEncryptedAlkBackup,
  encodeEncryptedAlkBackup,
  isEncryptedAlkBackup,
  sanitizeStateForExport,
} from './backupEncryption';
import { createSeedState } from './testFixtures';

test('sanitizeStateForExport strips session tokens, raw Supabase settings, join tokens, and plaintext passwords', () => {
  const base = createSeedState();
  const dirty = {
    ...base,
    branches: base.branches.map((b, i) =>
      i === 0 ? { ...b, oneTimeJoinToken: 'JOIN-SECRET-123', oneTimeJoinTokenCreatedAt: '2026-12-01' } : b
    ),
    settings: {
      ...base.settings,
      syncConfig: {
        ...(base.settings.syncConfig || {
          orgId: 'org-test',
          orgSyncEmail: 'sync@test.local',
          deviceRole: 'hq_admin' as const,
          lateEditMergePolicy: 'update_and_alert' as const,
          enabled: true,
          autoSync: true,
          direction: 'bidirectional' as const,
          conflictPolicy: 'latest_wins' as const,
          tenantId: 't-1',
        }),
        supabaseAccessToken: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.secret',
        supabaseRefreshToken: 'refresh-secret-xyz',
        supabaseTokenExpiresAt: 1999999999,
        supabaseUrl: 'https://example.supabase.co',
        supabaseAnonKey: 'anon-key-secret',
      },
    },
  };

  const clean = sanitizeStateForExport(dirty);
  assert.equal(clean.users[0].password, '');
  assert.ok(clean.users[0].passwordHash && clean.users[0].passwordHash.length === 64);
  assert.equal(clean.branches[0].oneTimeJoinToken, undefined);
  assert.equal(clean.settings.syncConfig?.supabaseAccessToken, undefined);
  assert.equal(clean.settings.syncConfig?.supabaseRefreshToken, undefined);
  assert.equal(clean.settings.syncConfig?.supabaseUrl, undefined);
  assert.equal(clean.settings.syncConfig?.supabaseAnonKey, undefined);

  const json = JSON.stringify(clean);
  assert.equal(json.includes('JOIN-SECRET-123'), false);
  assert.equal(json.includes('refresh-secret-xyz'), false);
  assert.equal(json.includes('anon-key-secret'), false);
});

test('encodeEncryptedAlkBackup produces AES-256-GCM .alkbackup with random salt/IV and round-trips safely', async () => {
  const state = createSeedState();
  const pass = 'AlKahlani#2026Secure';

  const enc1 = await encodeEncryptedAlkBackup(state, pass);
  const enc2 = await encodeEncryptedAlkBackup(state, pass);

  assert.equal(isEncryptedAlkBackup(enc1.bytes), true);
  assert.equal(Buffer.from(enc1.bytes.subarray(0, 4)).toString('ascii'), ALK_BACKUP_MAGIC);
  // Two encryptions of the same state must never match because Salt & IV are freshly randomized
  assert.notEqual(Buffer.from(enc1.bytes).toString('hex'), Buffer.from(enc2.bytes).toString('hex'));

  const dec = await decodeEncryptedAlkBackup(enc1.bytes, pass);
  assert.equal(dec.ok, true);
  if (!dec.ok) return;
  assert.equal(dec.checksumSha256, enc1.checksumSha256);
  assert.equal(dec.state.branches.length, state.branches.length);
  assert.equal(dec.state.invoices.length, state.invoices.length);
  assert.equal(dec.state.users[0].password, '');
});

test('decodeEncryptedAlkBackup rejects wrong passphrase and tampered bytes', async () => {
  const state = createSeedState();
  const enc = await encodeEncryptedAlkBackup(state, 'CorrectPass123');

  const wrongPass = await decodeEncryptedAlkBackup(enc.bytes, 'WrongPass999');
  assert.equal(wrongPass.ok, false);

  const tampered = new Uint8Array(enc.bytes);
  tampered[tampered.length - 5] ^= 0xff;
  const tamperedRes = await decodeEncryptedAlkBackup(tampered, 'CorrectPass123');
  assert.equal(tamperedRes.ok, false);

  await assert.rejects(() => encodeEncryptedAlkBackup(state, '12'), /4 أحرف/);
});
