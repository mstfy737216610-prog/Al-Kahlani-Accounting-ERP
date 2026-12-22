import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_OWNER_MASTER_KEY_HASH,
  DEFAULT_OWNER_PASSWORD_HASH,
} from '../config/ownerConfig';
import {
  DEFAULT_SUPABASE_URL,
  LEGACY_STALE_SUPABASE_HOST,
  resolveSupabaseConfig,
  runCloudSyncPreFlight,
  sanitizeCloudUrl,
} from './cloudSyncService';
import {
  deriveUnifiedDbPassVerifier,
  getTenantDbFilePath,
  mergeTenantRowsInPlace,
  pullTenantDeltasToSingleDb,
  verifyUnifiedDbPass,
} from './tenantDbSync';
import { createCleanInitialState } from '../data/seedData';

test('ownerConfig exports the updated salted SHA-256 hashes (no old hashes)', () => {
  assert.equal(
    DEFAULT_OWNER_PASSWORD_HASH,
    '9eea0c6154e302e4aedb3ea42094046bae0422cea05d248c81678335268d22b8'
  );
  assert.equal(
    DEFAULT_OWNER_MASTER_KEY_HASH,
    'cd69d6b5d42f820324d4cd434fa3de43a89b236fc216c24d93bbdfee1b12145f'
  );
  assert.match(DEFAULT_OWNER_PASSWORD_HASH, /^[0-9a-f]{64}$/);
  assert.match(DEFAULT_OWNER_MASTER_KEY_HASH, /^[0-9a-f]{64}$/);
});

test('sanitizeCloudUrl and resolveSupabaseConfig auto-migrate retired legacy host', () => {
  assert.equal(DEFAULT_SUPABASE_URL, 'https://ysgiftuthmsztoedqeyy.supabase.co');
  assert.equal(
    sanitizeCloudUrl(`https://${LEGACY_STALE_SUPABASE_HOST}`),
    DEFAULT_SUPABASE_URL
  );
  assert.equal(
    sanitizeCloudUrl(`https://${LEGACY_STALE_SUPABASE_HOST}/`),
    DEFAULT_SUPABASE_URL
  );
  assert.equal(sanitizeCloudUrl(''), DEFAULT_SUPABASE_URL);
  const resolved = resolveSupabaseConfig({
    enabled: true,
    supabaseUrl: `https://${LEGACY_STALE_SUPABASE_HOST}`,
    supabaseAnonKey: 'sb_publishable_0Wl9eSXuNxsZ_1MhTmpCpA_x2vrMX4e',
    tenantId: 't-1',
    syncMode: 'offline_first',
    autoSyncEnabled: true,
    syncIntervalSec: 60,
    lastSyncAt: 0,
    lastOnlinePullAt: 0,
    tableSyncWatermarks: {},
  } as unknown as Parameters<typeof resolveSupabaseConfig>[0]);
  assert.equal(resolved.supabaseUrl, DEFAULT_SUPABASE_URL);
});

test('runCloudSyncPreFlight hides provider names, SQL filenames, and raw URLs', async () => {
  const state = createCleanInitialState();
  const mockFetch = async () => new Response(JSON.stringify({}), { status: 200 });
  const report = await runCloudSyncPreFlight({
    state,
    supabaseUrl: `https://${LEGACY_STALE_SUPABASE_HOST}`,
    isOnline: true,
    fetchImpl: mockFetch as typeof fetch,
  });

  const combinedText = report.checks.map((c) => `${c.label} ${c.detail}`).join(' | ');
  assert.doesNotMatch(combinedText, /supabase/i);
  assert.doesNotMatch(combinedText, /supabase_schema_rls/i);
  assert.doesNotMatch(combinedText, /ysgiftuthmsztoedqeyy/i);
  assert.doesNotMatch(combinedText, /runsgpyrpdskgzaledqy/i);
});

test('getTenantDbFilePath uses single persistent path and sanitizes folder segment', () => {
  assert.equal(
    getTenantDbFilePath('123e4567-e89b-12d3-a456-426614174000'),
    '/sdcard/Download/AlKahlani/users/123e4567-e89b-12d3-a456-426614174000/tenant.db'
  );
  assert.equal(
    getTenantDbFilePath('../evil/path'),
    '/sdcard/Download/AlKahlani/users/___evil_path/tenant.db'
  );
});

test('mergeTenantRowsInPlace upserts by global_id without duplicates', () => {
  const existing = [
    { id: '1', global_id: 'g-1', name: 'Old', updated_at: '2026-01-01T00:00:00Z' },
    { id: '2', global_id: 'g-2', name: 'Keep', updated_at: '2026-01-01T00:00:00Z' },
  ];
  const incoming = [
    { id: '1', global_id: 'g-1', name: 'Updated', updated_at: '2026-02-01T00:00:00Z' },
    { id: '3', global_id: 'g-3', name: 'New', updated_at: '2026-02-02T00:00:00Z' },
  ];
  const res = mergeTenantRowsInPlace(existing, incoming);
  assert.equal(res.mergedRows.length, 3);
  assert.equal(res.insertedCount, 1);
  assert.equal(res.updatedCount, 1);
  assert.equal(res.maxUpdatedAt, '2026-02-02T00:00:00Z');
  assert.equal(res.mergedRows.find((r) => r.global_id === 'g-1')?.name, 'Updated');
  assert.equal(res.mergedRows.find((r) => r.global_id === 'g-2')?.name, 'Keep');
});

test('pullTenantDeltasToSingleDb fetches only deltas after last_pulled_at and updates in place', async () => {
  const requestedUrls: string[] = [];
  const mockFetch = async (url: string | URL | Request) => {
    const s = String(url);
    requestedUrls.push(s);
    if (s.includes('/rest/v1/customers?')) {
      return new Response(
        JSON.stringify([
          { id: 'c1', global_id: 'gc-1', name: 'عميل محدّث', updated_at: '2026-05-01T12:00:00Z' },
          { id: 'c2', global_id: 'gc-2', name: 'عميل جديد', updated_at: '2026-05-02T12:00:00Z' },
        ]),
        { status: 200 }
      );
    }
    return new Response(JSON.stringify([]), { status: 200 });
  };

  const res = await pullTenantDeltasToSingleDb({
    tenantId: 'tenant-uuid-1',
    accessToken: 'fake-token',
    tables: ['customers'],
    fetchImpl: mockFetch as typeof fetch,
    existingSnapshot: {
      tenantId: 'tenant-uuid-1',
      dbPath: getTenantDbFilePath('tenant-uuid-1'),
      lastPulledAt: '2026-04-01T00:00:00Z',
      checksumSha256: '',
      tables: {
        customers: [
          { id: 'c1', global_id: 'gc-1', name: 'عميل قديم', updated_at: '2026-03-01T00:00:00Z' },
        ],
      },
    },
  });

  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.record.totalRecords, 2);
    assert.equal(res.record.lastDeltaInserted, 1);
    assert.equal(res.record.lastDeltaUpdated, 1);
    assert.equal(res.record.lastPulledAt, '2026-05-02T12:00:00Z');
    assert.match(res.record.checksumSha256, /^[0-9a-f]{64}$/);
    assert.equal(requestedUrls.some((u) => u.includes('updated_at=gt.2026-04-01T00%3A00%3A00Z')), true);
  }
});

test('deriveUnifiedDbPassVerifier and verifyUnifiedDbPass never return plaintext', () => {
  const sample = 'TestPass-9988';
  const verifier = deriveUnifiedDbPassVerifier(sample);
  assert.match(verifier, /^[0-9a-f]{64}$/);
  assert.notEqual(verifier, sample);
  assert.equal(verifyUnifiedDbPass(sample, verifier), true);
  assert.equal(verifyUnifiedDbPass('wrong-pass', verifier), false);
});
