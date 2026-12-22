import { sha256Hex } from './licenseEngine';
import {
  DEFAULT_SUPABASE_PUBLISHABLE_KEY,
  DEFAULT_SUPABASE_URL,
  type SyncableTableName,
} from './cloudSyncService';

/**
 * آلية سحب وأرشفة البيانات التاريخية من Supabase إلى جهاز المطور
 * بصيغة مشفّرة بالكامل (.alkarchive — ALA1 + PBKDF2-SHA256 + AES-256-GCM)
 * ثم تفريغ السجلات المؤرشفة فقط من السحابة بعد تأكيد التحقق لضمان بقاء المزامنة خفيفة وسريعة.
 */

export const ALK_ARCHIVE_MAGIC = 'ALA1';
export const ALK_ARCHIVE_VERSION = 1;
export const ALK_ARCHIVE_PBKDF2_ITERATIONS = 100_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const PRUNE_CHUNK_SIZE = 250;
const EXPORT_PAGE_SIZE = 500;
const MAX_EXPORT_PAGES = 200; // safety ceiling: 100,000 rows per archive run

export const ARCHIVABLE_SYNC_TABLES: readonly SyncableTableName[] = [
  'invoices',
  'returns',
  'quotes',
  'expenses',
  'remittances',
  'checks',
  'cash_transfers',
  'stock_transfers',
  'customer_transfers',
  'daily_shift_closings',
  'transfer_reconciliations',
  'branch_approvals',
  'journal_entries',
  'product_ledger',
  'warehouse_entries',
  'stock_requests',
  'attendance_records',
  'stocktake_reports',
  'message_logs',
  'reminders',
  'ticker_announcements',
] as const;

export const PROTECTED_MASTER_TABLES: readonly SyncableTableName[] = [
  'users',
  'branches',
  'warehouses',
  'cashboxes',
  'employees',
  'roles',
  'regions',
  'customer_groups',
  'special_groups',
  'accounts',
  'budgets',
  'currencies',
  'customers',
  'suppliers',
  'inventory_items',
  'opening_balances',
  'holidays',
  'network_partners',
] as const;

export function isArchivableSyncTable(tableName: string): boolean {
  return (ARCHIVABLE_SYNC_TABLES as readonly string[]).includes(tableName);
}

export interface CloudTableStorageStat {
  tableName: string;
  rowCount: number;
  sizeBytes: number;
  oldestUpdatedAt: string | null;
  archivable: boolean;
}

export interface CloudStorageStatsReport {
  totalRows: number;
  totalBytes: number;
  tables: CloudTableStorageStat[];
  generatedAt: string;
}

export interface CloudArchiveRow {
  id: string;
  global_id?: string;
  tenant_id?: string;
  user_id?: string;
  branch_id?: string;
  sync_flag?: number;
  updated_at?: string;
  payload_json?: Record<string, unknown>;
}

export interface CloudArchiveEnvelope {
  format: 'ALK_CLOUD_ARCHIVE_V1';
  tableName: string;
  tenantId: string;
  beforeIso: string;
  createdAt: string;
  recordCount: number;
  recordIds: string[];
  checksumSha256: string;
  rows: CloudArchiveRow[];
}

export interface AdminArchiveLogEntry {
  id: string;
  tableName: string;
  tenantId: string;
  cutoffBefore: string;
  archivedCount: number;
  deletedCount: number;
  checksumSha256: string;
  executedBy: string;
  executedAt: string;
  notes: string;
}

export function computeArchiveRowsChecksum(
  tableName: string,
  beforeIso: string,
  rows: CloudArchiveRow[]
): string {
  const canonical = rows
    .map((r) => `${r.id}|${r.global_id || ''}|${r.updated_at || ''}`)
    .sort()
    .join('\n');
  return sha256Hex(`ALK-ARCHIVE-V1|${tableName}|${beforeIso}|${rows.length}|${canonical}`);
}

export function formatBytesReadable(bytes: number): string {
  const b = Math.max(0, Number(bytes) || 0);
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
  return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

async function gzipCompress(bytes: Uint8Array): Promise<Uint8Array> {
  if (typeof process !== 'undefined' && process.versions?.node) {
    const zlib = await import('node:zlib');
    return new Uint8Array(zlib.gzipSync(bytes));
  }
  if (typeof CompressionStream !== 'undefined') {
    const cs = new CompressionStream('gzip');
    const outPromise = new Response(cs.readable).arrayBuffer();
    const writer = cs.writable.getWriter();
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    await writer.write(copy);
    await writer.close();
    return new Uint8Array(await outPromise);
  }
  return bytes;
}

async function gzipDecompress(bytes: Uint8Array): Promise<Uint8Array> {
  if (bytes.byteLength >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
    if (typeof process !== 'undefined' && process.versions?.node) {
      const zlib = await import('node:zlib');
      return new Uint8Array(zlib.gunzipSync(bytes));
    }
    if (typeof DecompressionStream !== 'undefined') {
      const ds = new DecompressionStream('gzip');
      const outPromise = new Response(ds.readable).arrayBuffer();
      const writer = ds.writable.getWriter();
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      await writer.write(copy);
      await writer.close();
      return new Uint8Array(await outPromise);
    }
  }
  return bytes;
}

function getSubtleCrypto(): SubtleCrypto {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle) {
    return globalThis.crypto.subtle;
  }
  throw new Error('واجهة WebCrypto غير متوفرة في هذا المتصفح.');
}

function getRandomBytes(length: number): Uint8Array {
  const buf = new Uint8Array(length);
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(buf);
    return buf;
  }
  throw new Error('مولّد العشوائية الآمن غير متوفر.');
}

async function deriveArchiveAesKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number
): Promise<CryptoKey> {
  const subtle = getSubtleCrypto();
  const baseKey = await subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export function isEncryptedCloudArchiveFile(
  input: Uint8Array | ArrayBuffer | null | undefined
): boolean {
  if (!input) return false;
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.byteLength < 40) return false;
  return (
    bytes[0] === 0x41 && // A
    bytes[1] === 0x4c && // L
    bytes[2] === 0x41 && // A
    bytes[3] === 0x31 // 1
  );
}

/**
 * تشفير حزمة أرشيف سحابي إلى ملف ثنائي `.alkarchive` (AES-256-GCM + PBKDF2-SHA256)
 */
export async function encodeEncryptedCloudArchiveFile(params: {
  tableName: string;
  tenantId?: string;
  beforeIso: string;
  rows: CloudArchiveRow[];
  passphrase: string;
}): Promise<{
  bytes: Uint8Array;
  fileName: string;
  checksumSha256: string;
  recordCount: number;
  recordIds: string[];
  createdAt: string;
}> {
  const cleanPass = (params.passphrase || '').trim();
  if (cleanPass.length < 6) {
    throw new Error('كلمة مرور تشفير الأرشيف السحابي يجب أن تكون 6 أحرف/أرقام على الأقل.');
  }
  if (!isArchivableSyncTable(params.tableName)) {
    throw new Error(`الجدول "${params.tableName}" أساسي ومحمي ولا يمكن أرشفته أو تفريغه.`);
  }
  const cleanTenant = (params.tenantId || '').trim();
  const validRows = params.rows.filter((r) => typeof r.id === 'string' && r.id.trim().length > 0);
  const recordIds = Array.from(new Set(validRows.map((r) => r.id)));
  const checksumSha256 = computeArchiveRowsChecksum(params.tableName, params.beforeIso, validRows);
  const createdAt = new Date().toISOString();

  const envelope: CloudArchiveEnvelope = {
    format: 'ALK_CLOUD_ARCHIVE_V1',
    tableName: params.tableName,
    tenantId: cleanTenant,
    beforeIso: params.beforeIso,
    createdAt,
    recordCount: validRows.length,
    recordIds,
    checksumSha256,
    rows: validRows,
  };

  const rawBytes = new TextEncoder().encode(JSON.stringify(envelope));
  const compressed = await gzipCompress(rawBytes);
  const salt = getRandomBytes(SALT_BYTES);
  const iv = getRandomBytes(IV_BYTES);
  const key = await deriveArchiveAesKey(cleanPass, salt, ALK_ARCHIVE_PBKDF2_ITERATIONS);

  const headerLen = 4 + 1 + 1 + 4 + SALT_BYTES + IV_BYTES; // 38 bytes
  const header = new Uint8Array(headerLen);
  header[0] = 0x41; // A
  header[1] = 0x4c; // L
  header[2] = 0x41; // A
  header[3] = 0x31; // 1
  header[4] = ALK_ARCHIVE_VERSION;
  header[5] = 1; // PBKDF2-SHA256
  new DataView(header.buffer).setUint32(6, ALK_ARCHIVE_PBKDF2_ITERATIONS, false);
  header.set(salt, 10);
  header.set(iv, 10 + SALT_BYTES);

  const subtle = getSubtleCrypto();
  const encryptedBuf = await subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: iv as BufferSource,
      additionalData: header as BufferSource,
    },
    key,
    compressed as BufferSource
  );
  const encryptedArr = new Uint8Array(encryptedBuf);
  const finalBytes = new Uint8Array(headerLen + encryptedArr.byteLength);
  finalBytes.set(header, 0);
  finalBytes.set(encryptedArr, headerLen);

  const dateTag = params.beforeIso.slice(0, 10).replace(/[^0-9-]/g, '');
  const tenantTag = cleanTenant ? `_${cleanTenant.slice(0, 8)}` : '_all';
  const fileName = `alk_archive_${params.tableName}${tenantTag}_before_${dateTag}.alkarchive`;

  return {
    bytes: finalBytes,
    fileName,
    checksumSha256,
    recordCount: validRows.length,
    recordIds,
    createdAt,
  };
}

/**
 * فك تشفير والتحقق من سلامة ملف أرشيف `.alkarchive` دون إنترنت
 */
export async function decodeEncryptedCloudArchiveFile(
  input: Uint8Array | ArrayBuffer,
  passphrase: string
): Promise<{ ok: true; envelope: CloudArchiveEnvelope } | { ok: false; error: string }> {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (!isEncryptedCloudArchiveFile(bytes)) {
    return {
      ok: false,
      error: 'هذا الملف لا يطابق صيغة الأرشيف السحابي المشفّر (.alkarchive).',
    };
  }
  const cleanPass = (passphrase || '').trim();
  if (!cleanPass) {
    return { ok: false, error: 'أدخل كلمة مرور فك تشفير ملف الأرشيف.' };
  }

  try {
    const version = bytes[4];
    const kdfId = bytes[5];
    if (version !== ALK_ARCHIVE_VERSION || kdfId !== 1) {
      return { ok: false, error: 'إصدار التشفير في ملف الأرشيف غير مدعوم.' };
    }
    const iterations = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(
      6,
      false
    );
    if (iterations < 10_000 || iterations > 2_000_000) {
      return { ok: false, error: 'معاملات اشتقاق المفتاح غير صالحة.' };
    }

    const headerLen = 4 + 1 + 1 + 4 + SALT_BYTES + IV_BYTES;
    const header = bytes.subarray(0, headerLen);
    const salt = bytes.subarray(10, 10 + SALT_BYTES);
    const iv = bytes.subarray(10 + SALT_BYTES, headerLen);
    const ciphertext = bytes.subarray(headerLen);

    const key = await deriveArchiveAesKey(cleanPass, salt, iterations);
    const subtle = getSubtleCrypto();
    const decryptedBuf = await subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: iv as BufferSource,
        additionalData: header as BufferSource,
      },
      key,
      ciphertext as BufferSource
    );

    const decompressed = await gzipDecompress(new Uint8Array(decryptedBuf));
    const parsed = JSON.parse(new TextDecoder('utf-8').decode(decompressed)) as CloudArchiveEnvelope;

    if (
      parsed?.format !== 'ALK_CLOUD_ARCHIVE_V1' ||
      !Array.isArray(parsed.rows) ||
      !parsed.tableName ||
      !parsed.beforeIso
    ) {
      return { ok: false, error: 'بنية ملف الأرشيف المفكوك غير صالحة.' };
    }

    const expected = computeArchiveRowsChecksum(parsed.tableName, parsed.beforeIso, parsed.rows);
    if (parsed.checksumSha256 !== expected) {
      return {
        ok: false,
        error: 'تم اكتشاف اختلاف أو تلاعب في بصمة SHA-256 للأرشيف — تم رفض الملف.',
      };
    }

    return { ok: true, envelope: parsed };
  } catch {
    return {
      ok: false,
      error: 'فشل فك التشفير: كلمة المرور غير صحيحة أو أن ملف الأرشيف تالف أو تم تعديله.',
    };
  }
}

function buildHeaders(anonKey: string, accessToken?: string): Record<string, string> {
  return {
    apikey: anonKey,
    Authorization: `Bearer ${accessToken || anonKey}`,
    'Content-Type': 'application/json',
  };
}

export async function fetchCloudStorageStats(params: {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  accessToken?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; report: CloudStorageStatsReport } | { ok: false; error: string }> {
  const cleanUrl = (params.supabaseUrl || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, '');
  const anonKey = (params.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY).trim();
  const fetchFn = params.fetchImpl || (typeof fetch !== 'undefined' ? fetch : undefined);
  if (!fetchFn) return { ok: false, error: 'تعذر الوصول إلى الشبكة.' };
  if (!params.accessToken) {
    return { ok: false, error: 'يجب ربط جلسة المطور السحابية أولاً لقراءة إحصائيات التخزين.' };
  }

  try {
    const resp = await fetchFn(`${cleanUrl}/rest/v1/rpc/admin_cloud_storage_stats`, {
      method: 'POST',
      headers: buildHeaders(anonKey, params.accessToken),
      body: JSON.stringify({}),
    });
    if (!resp.ok) {
      if (resp.status === 404) {
        return {
          ok: false,
          error:
            'دالة فحص التخزين غير متاحة حالياً — يرجى تحديث بنية قاعدة البيانات السحابية.',
        };
      }
      return { ok: false, error: `تعذر جلب إحصائيات الجداول السحابية (HTTP ${resp.status}).` };
    }
    const data = (await resp.json().catch(() => null)) as {
      ok?: boolean;
      error?: string;
      total_rows?: number;
      total_bytes?: number;
      generated_at?: string;
      tables?: Array<{
        table_name: string;
        row_count?: number;
        size_bytes?: number;
        oldest_updated_at?: string | null;
        archivable?: boolean;
      }>;
    } | null;

    if (!data?.ok) {
      return { ok: false, error: data?.error || 'فشل فحص سعة الجداول السحابية.' };
    }

    const tables: CloudTableStorageStat[] = (Array.isArray(data.tables) ? data.tables : [])
      .map((t) => ({
        tableName: t.table_name,
        rowCount: Number(t.row_count || 0),
        sizeBytes: Number(t.size_bytes || 0),
        oldestUpdatedAt: t.oldest_updated_at || null,
        archivable: Boolean(t.archivable),
      }))
      .sort((a, b) => b.sizeBytes - a.sizeBytes || b.rowCount - a.rowCount);

    return {
      ok: true,
      report: {
        totalRows: Number(data.total_rows || 0),
        totalBytes: Number(data.total_bytes || 0),
        tables,
        generatedAt: data.generated_at || new Date().toISOString(),
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'خطأ شبكة أثناء قراءة إحصائيات السحابة.',
    };
  }
}

export async function pullCloudArchiveBatch(params: {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  accessToken?: string;
  tableName: string;
  beforeIso: string;
  tenantId?: string;
  onProgress?: (loaded: number, total: number) => void;
  fetchImpl?: typeof fetch;
}): Promise<
  | { ok: true; tableName: string; beforeIso: string; tenantId: string; rows: CloudArchiveRow[]; totalMatching: number }
  | { ok: false; error: string }
> {
  const cleanUrl = (params.supabaseUrl || DEFAULT_SUPABASE_URL)
    .trim()
    .replace(/\/+$/, '')
    .replace(/https?:\/\/runsgpyrpdskgzaledqy\.supabase\.co/i, DEFAULT_SUPABASE_URL);
  const anonKey = (params.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY).trim();
  const fetchFn = params.fetchImpl || (typeof fetch !== 'undefined' ? fetch : undefined);
  if (!fetchFn) return { ok: false, error: 'تعذر الوصول إلى الشبكة.' };
  if (!params.accessToken) return { ok: false, error: 'جلسة المطور السحابية غير نشطة.' };
  if (!isArchivableSyncTable(params.tableName)) {
    return { ok: false, error: 'هذا الجدول أساسي ومحمي من الأرشفة والحذف.' };
  }

  const tenantId = (params.tenantId || '').trim();
  const allRows: CloudArchiveRow[] = [];
  const seenIds = new Set<string>();
  let totalMatching = 0;

  try {
    for (let page = 0; page < MAX_EXPORT_PAGES; page++) {
      const offset = page * EXPORT_PAGE_SIZE;
      const resp = await fetchFn(`${cleanUrl}/rest/v1/rpc/admin_export_archive_batch`, {
        method: 'POST',
        headers: buildHeaders(anonKey, params.accessToken),
        body: JSON.stringify({
          p_table: params.tableName,
          p_before_iso: params.beforeIso,
          p_tenant_id: tenantId,
          p_limit: EXPORT_PAGE_SIZE,
          p_offset: offset,
        }),
      });
      if (!resp.ok) {
        if (resp.status === 404) {
          return {
            ok: false,
            error:
              'دالة تصدير الأرشيف غير متاحة حالياً — يرجى تحديث بنية قاعدة البيانات السحابية.',
          };
        }
        return { ok: false, error: `تعذر سحب دفعة الأرشيف (HTTP ${resp.status}).` };
      }

      const data = (await resp.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        total_matching?: number;
        rows?: CloudArchiveRow[];
      } | null;

      if (!data?.ok) {
        return { ok: false, error: data?.error || 'رفض الخادم طلب تصدير الأرشيف.' };
      }

      totalMatching = Number(data.total_matching || 0);
      const batch = Array.isArray(data.rows) ? data.rows : [];
      for (const r of batch) {
        if (r && typeof r.id === 'string' && !seenIds.has(r.id)) {
          seenIds.add(r.id);
          allRows.push(r);
        }
      }
      params.onProgress?.(allRows.length, totalMatching);

      if (batch.length < EXPORT_PAGE_SIZE || allRows.length >= totalMatching) {
        break;
      }
    }

    return {
      ok: true,
      tableName: params.tableName,
      beforeIso: params.beforeIso,
      tenantId,
      rows: allRows,
      totalMatching,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'خطأ شبكة أثناء سحب الأرشيف السحابي.',
    };
  }
}

export async function pruneVerifiedCloudArchive(params: {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  accessToken?: string;
  tableName: string;
  beforeIso: string;
  tenantId?: string;
  recordIds: string[];
  checksumSha256: string;
  notes?: string;
  onProgress?: (deletedSoFar: number, totalIds: number) => void;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; deletedCount: number; logIds: string[] } | { ok: false; error: string }> {
  const cleanUrl = (params.supabaseUrl || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, '');
  const anonKey = (params.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY).trim();
  const fetchFn = params.fetchImpl || (typeof fetch !== 'undefined' ? fetch : undefined);
  if (!fetchFn) return { ok: false, error: 'تعذر الوصول إلى الشبكة.' };
  if (!params.accessToken) return { ok: false, error: 'جلسة المطور السحابية غير نشطة.' };
  if (!isArchivableSyncTable(params.tableName)) {
    return { ok: false, error: 'ممنوع حذف السجلات من الجداول الأساسية المحمية.' };
  }
  if (!params.checksumSha256 || params.checksumSha256.trim().length < 32) {
    return { ok: false, error: 'لا يمكن تفريغ السحابة بدون بصمة SHA-256 موثّقة للملف المحلي.' };
  }
  const uniqueIds = Array.from(new Set(params.recordIds.filter((id) => Boolean(id && id.trim()))));
  if (uniqueIds.length === 0) {
    return { ok: false, error: 'لا توجد معرّفات سجلات مؤرشفة للحذف.' };
  }

  let totalDeleted = 0;
  const logIds: string[] = [];
  const tenantId = (params.tenantId || '').trim();

  try {
    for (let i = 0; i < uniqueIds.length; i += PRUNE_CHUNK_SIZE) {
      const chunk = uniqueIds.slice(i, i + PRUNE_CHUNK_SIZE);
      const resp = await fetchFn(`${cleanUrl}/rest/v1/rpc/admin_prune_archived_records`, {
        method: 'POST',
        headers: buildHeaders(anonKey, params.accessToken),
        body: JSON.stringify({
          p_table: params.tableName,
          p_before_iso: params.beforeIso,
          p_record_ids: chunk,
          p_tenant_id: tenantId,
          p_expected_sha256: params.checksumSha256,
          p_notes: params.notes || 'Offloaded to developer device (.alkarchive)',
        }),
      });
      if (!resp.ok) {
        return {
          ok: false,
          error: `توقف التفريغ عند الدفعة ${Math.floor(i / PRUNE_CHUNK_SIZE) + 1} (HTTP ${resp.status}). تم تفريغ ${totalDeleted} سجل فقط.`,
        };
      }
      const data = (await resp.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        log_id?: string;
        deleted_count?: number;
      } | null;
      if (!data?.ok) {
        return { ok: false, error: data?.error || 'رفض الخادم تفريغ السجلات المؤرشفة.' };
      }
      totalDeleted += Number(data.deleted_count || 0);
      if (data.log_id) logIds.push(data.log_id);
      params.onProgress?.(totalDeleted, uniqueIds.length);
    }

    return { ok: true, deletedCount: totalDeleted, logIds };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'خطأ شبكة أثناء تفريغ السجلات المؤرشفة.',
    };
  }
}

export async function fetchAdminArchiveLogs(params: {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  accessToken?: string;
  limit?: number;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; logs: AdminArchiveLogEntry[] } | { ok: false; error: string }> {
  const cleanUrl = (params.supabaseUrl || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, '');
  const anonKey = (params.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY).trim();
  const fetchFn = params.fetchImpl || (typeof fetch !== 'undefined' ? fetch : undefined);
  if (!fetchFn || !params.accessToken) return { ok: false, error: 'غير متصل.' };

  try {
    const lim = Math.max(1, Math.min(100, params.limit || 25));
    const resp = await fetchFn(
      `${cleanUrl}/rest/v1/admin_archive_logs?order=executed_at.desc&limit=${lim}`,
      {
        method: 'GET',
        headers: buildHeaders(anonKey, params.accessToken),
      }
    );
    if (!resp.ok) return { ok: false, error: `HTTP ${resp.status}` };
    const rows = (await resp.json()) as Array<{
      id: string;
      table_name: string;
      tenant_id?: string;
      cutoff_before: string;
      archived_count?: number;
      deleted_count?: number;
      checksum_sha256: string;
      executed_by?: string;
      executed_at: string;
      notes?: string;
    }>;
    return {
      ok: true,
      logs: (Array.isArray(rows) ? rows : []).map((r) => ({
        id: r.id,
        tableName: r.table_name,
        tenantId: r.tenant_id || '',
        cutoffBefore: r.cutoff_before,
        archivedCount: Number(r.archived_count || 0),
        deletedCount: Number(r.deleted_count || 0),
        checksumSha256: r.checksum_sha256,
        executedBy: r.executed_by || '',
        executedAt: r.executed_at,
        notes: r.notes || '',
      })),
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'network_error' };
  }
}
