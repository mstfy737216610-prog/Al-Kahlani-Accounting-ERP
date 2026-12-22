import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARCHIVABLE_SYNC_TABLES,
  PROTECTED_MASTER_TABLES,
  computeArchiveRowsChecksum,
  decodeEncryptedCloudArchiveFile,
  encodeEncryptedCloudArchiveFile,
  fetchCloudStorageStats,
  isArchivableSyncTable,
  isEncryptedCloudArchiveFile,
  pruneVerifiedCloudArchive,
  pullCloudArchiveBatch,
  type CloudArchiveRow,
} from './cloudArchiveOffload';
import { sanitizeStateForExport } from './backupEncryption';
import { hashUserPassword } from './backupSyncEngine';
import { runCloudSyncAll } from './cloudSyncService';
import { createSeedState } from './testFixtures';

const SAMPLE_ROWS: CloudArchiveRow[] = [
  {
    id: 'inv-old-1',
    global_id: '11111111-1111-4111-8111-111111111111',
    tenant_id: 't-1',
    user_id: 'u-1',
    branch_id: 'br-1',
    sync_flag: 1,
    updated_at: '2025-01-10T10:00:00.000Z',
    payload_json: { id: 'inv-old-1', total: 15000 },
  },
  {
    id: 'inv-old-2',
    global_id: '22222222-2222-4222-8222-222222222222',
    tenant_id: 't-1',
    user_id: 'u-1',
    branch_id: 'br-1',
    sync_flag: 1,
    updated_at: '2025-02-15T12:30:00.000Z',
    payload_json: { id: 'inv-old-2', total: 22500 },
  },
];

test('master tables are strictly protected from cloud archiving and pruning', () => {
  for (const tbl of PROTECTED_MASTER_TABLES) {
    assert.equal(isArchivableSyncTable(tbl), false, `${tbl} must NOT be archivable`);
  }
  for (const tbl of ARCHIVABLE_SYNC_TABLES) {
    assert.equal(isArchivableSyncTable(tbl), true, `${tbl} must be archivable`);
  }
  assert.equal(isArchivableSyncTable('subscriptions'), false);
  assert.equal(isArchivableSyncTable('platform_admins'), false);
  assert.equal(isArchivableSyncTable('owner_broadcasts'), false);
});

test('encodeEncryptedCloudArchiveFile and decodeEncryptedCloudArchiveFile round-trip with AES-256-GCM & detect tampering', async () => {
  const encoded = await encodeEncryptedCloudArchiveFile({
    tableName: 'invoices',
    tenantId: 'tenant-abc',
    beforeIso: '2026-01-01T00:00:00.000Z',
    rows: SAMPLE_ROWS,
    passphrase: 'DevArchive#2026',
  });

  assert.equal(isEncryptedCloudArchiveFile(encoded.bytes), true);
  assert.equal(encoded.recordCount, 2);
  assert.deepEqual(encoded.recordIds, ['inv-old-1', 'inv-old-2']);
  assert.equal(encoded.checksumSha256, computeArchiveRowsChecksum('invoices', '2026-01-01T00:00:00.000Z', SAMPLE_ROWS));
  assert.ok(encoded.fileName.endsWith('.alkarchive'));

  // Valid decryption
  const ok = await decodeEncryptedCloudArchiveFile(encoded.bytes, 'DevArchive#2026');
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.envelope.recordCount, 2);
    assert.equal(ok.envelope.tableName, 'invoices');
    assert.equal(ok.envelope.rows[0].id, 'inv-old-1');
  }

  // Wrong passphrase rejected
  const wrongPass = await decodeEncryptedCloudArchiveFile(encoded.bytes, 'WrongPass999');
  assert.equal(wrongPass.ok, false);

  // Tampered ciphertext rejected
  const tampered = new Uint8Array(encoded.bytes);
  tampered[tampered.length - 1] ^= 0xff;
  const tamperedRes = await decodeEncryptedCloudArchiveFile(tampered, 'DevArchive#2026');
  assert.equal(tamperedRes.ok, false);
});

test('encodeEncryptedCloudArchiveFile rejects protected master tables and short passphrases', async () => {
  await assert.rejects(
    () =>
      encodeEncryptedCloudArchiveFile({
        tableName: 'users',
        beforeIso: '2026-01-01T00:00:00.000Z',
        rows: SAMPLE_ROWS,
        passphrase: 'DevArchive#2026',
      }),
    /أساسي ومحمي/
  );
  await assert.rejects(
    () =>
      encodeEncryptedCloudArchiveFile({
        tableName: 'invoices',
        beforeIso: '2026-01-01T00:00:00.000Z',
        rows: SAMPLE_ROWS,
        passphrase: '123',
      }),
    /6 أحرف/
  );
});

test('pullCloudArchiveBatch paginates properly and pruneVerifiedCloudArchive sends SHA-256 & chunks', async () => {
  const seenOffsets: number[] = [];
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) : {};

    if (url.endsWith('/rpc/admin_cloud_storage_stats')) {
      return new Response(
        JSON.stringify({
          ok: true,
          total_rows: 1500,
          total_bytes: 204800,
          tables: [
            { table_name: 'invoices', row_count: 1200, size_bytes: 163840, oldest_updated_at: '2024-01-01T00:00:00Z', archivable: true },
            { table_name: 'users', row_count: 300, size_bytes: 40960, oldest_updated_at: '2024-01-01T00:00:00Z', archivable: false },
          ],
          generated_at: '2026-12-19T00:00:00Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.endsWith('/rpc/admin_export_archive_batch')) {
      const offset = Number(body.p_offset || 0);
      seenOffsets.push(offset);
      const batchSize = offset === 0 ? 500 : 120;
      const rows = Array.from({ length: batchSize }, (_, i) => ({
        id: `inv-${offset + i}`,
        global_id: `g-${offset + i}`,
        updated_at: '2025-01-01T00:00:00.000Z',
      }));
      return new Response(
        JSON.stringify({ ok: true, table_name: 'invoices', total_matching: 620, rows }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.endsWith('/rpc/admin_prune_archived_records')) {
      const ids = Array.isArray(body.p_record_ids) ? body.p_record_ids : [];
      assert.ok(String(body.p_expected_sha256 || '').length >= 32);
      return new Response(
        JSON.stringify({ ok: true, log_id: 'arc-1', table_name: 'invoices', deleted_count: ids.length }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response('not found', { status: 404 });
  };

  const statsRes = await fetchCloudStorageStats({ accessToken: 'dev-jwt', fetchImpl: fakeFetch });
  assert.equal(statsRes.ok, true);
  if (statsRes.ok) {
    assert.equal(statsRes.report.totalRows, 1500);
    assert.equal(statsRes.report.tables[0].tableName, 'invoices');
  }

  const pullRes = await pullCloudArchiveBatch({
    accessToken: 'dev-jwt',
    tableName: 'invoices',
    beforeIso: '2026-01-01T00:00:00.000Z',
    fetchImpl: fakeFetch,
  });
  assert.equal(pullRes.ok, true);
  assert.deepEqual(seenOffsets, [0, 500]);
  if (pullRes.ok) {
    assert.equal(pullRes.rows.length, 620);
    const ids = pullRes.rows.map((r) => r.id);
    const checksum = computeArchiveRowsChecksum('invoices', '2026-01-01T00:00:00.000Z', pullRes.rows);
    const pruneRes = await pruneVerifiedCloudArchive({
      accessToken: 'dev-jwt',
      tableName: 'invoices',
      beforeIso: '2026-01-01T00:00:00.000Z',
      recordIds: ids,
      checksumSha256: checksum,
      fetchImpl: fakeFetch,
    });
    assert.equal(pruneRes.ok, true);
    if (pruneRes.ok) {
      assert.equal(pruneRes.deletedCount, 620);
      assert.equal(pruneRes.logIds.length, 3); // 250 + 250 + 120
    }
  }
});

test('sanitizeStateForExport normalizes Arabic-Indic password digits identically to hashUserPassword', () => {
  const base = createSeedState();
  const stateWithArabicPass = {
    ...base,
    users: [
      {
        id: 'u-arab',
        fullName: 'مختبر',
        username: 'tester',
        phone: '777000111',
        role: 'admin' as const,
        branchId: base.branches[0]?.id || 'br-1',
        password: '١٢٣٤٥٦',
        isActive: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        permissions: base.users[0].permissions,
      },
    ],
  };
  const clean = sanitizeStateForExport(stateWithArabicPass);
  assert.equal(clean.users[0].password, '');
  assert.equal(clean.users[0].passwordHash, hashUserPassword('123456'));
});

test('runCloudSyncAll pull phase paginates past 1,000-row PostgREST cap using limit/offset', async () => {
  const base = createSeedState();
  const state = {
    ...base,
    invoices: [],
    syncOutbox: [],
    settings: {
      ...base.settings,
      syncConfig: {
        orgId: 'org-1',
        orgSyncEmail: 'sync@test.local',
        deviceRole: 'hq_admin' as const,
        lateEditMergePolicy: 'update_and_alert' as const,
        tenantId: '11111111-1111-4111-8111-111111111111',
        cloudUserId: '11111111-1111-4111-8111-111111111111',
        supabaseAccessToken: 'mock-jwt',
      },
    },
  };

  const invoiceOffsets: string[] = [];
  const fakeFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes('/rest/v1/invoices?')) {
      const m = url.match(/offset=(\d+)/);
      const offset = Number(m ? m[1] : 0);
      invoiceOffsets.push(String(offset));
      const count = offset === 0 ? 1000 : 125;
      const rows = Array.from({ length: count }, (_, i) => {
        const idx = offset + i;
        return {
          global_id: `inv-g-${idx}`,
          sync_flag: 1,
          updated_at: '2026-12-01T10:00:00.000Z',
          payload_json: {
            id: `inv-${idx}`,
            number: idx + 1,
            type: 'sale',
            branchId: base.branches[0]?.id || 'br-1',
            date: '2026-12-01',
            items: [],
            total: 100,
            netTotal: 100,
            paidAmount: 0,
            paymentMethod: 'credit',
          },
        };
      });
      return new Response(JSON.stringify(rows), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify([]), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const res = await runCloudSyncAll({
    state,
    syncDirection: 'pull_only',
    fullRepull: true,
    isOnline: true,
    fetchImpl: fakeFetch,
  });

  assert.equal(res.ok, true);
  assert.deepEqual(invoiceOffsets, ['0', '1000']);
  assert.equal(res.nextState.invoices.length, 1125);
});
