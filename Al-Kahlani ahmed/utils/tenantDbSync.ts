import { sha256Hex } from './licenseEngine';
import { getAndroidBridge } from './databaseEngine';
import { DEFAULT_SUPABASE_PUBLISHABLE_KEY, sanitizeCloudUrl } from './cloudSyncService';

export const TENANT_DB_BASE_DIR = '/sdcard/Download/AlKahlani/users';
export const TENANT_PULL_WATERMARKS_KEY = 'alkahlani_tenant_pull_watermarks_v1';
export const DEVICE_BRANCH_BINDING_KEY = 'alkahlani_device_branch_binding_v1';
export const UNIFIED_DB_PASS_VERIFIER_KEY = 'alkahlani_unified_db_pass_verifier_v1';
const UNIFIED_PASS_SALT = 'ALK-UNIFIED-DB-KEY-V1|';

export interface DeviceBranchBinding {
  tenantId: string;
  branchId: string;
  branchName?: string;
  companyName?: string;
  deviceRole: 'branch_offline';
  lockedAt: string;
}

export interface TenantPullRecord {
  tenantId: string;
  dbPath: string;
  lastPulledAt: string;
  totalRecords: number;
  lastDeltaInserted: number;
  lastDeltaUpdated: number;
  checksumSha256: string;
}

export interface TenantDbSnapshot {
  tenantId: string;
  dbPath: string;
  lastPulledAt: string;
  checksumSha256: string;
  tables: Record<string, Array<Record<string, unknown>>>;
}

/** Sanitizes a tenant ID for use as a safe single folder segment. */
export function sanitizeTenantFolderId(tenantId: string): string {
  const cleaned = (tenantId || 'default').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  return cleaned.length > 0 ? cleaned.slice(0, 80) : 'default';
}

/** Returns the single persistent SQLCipher tenant database path on Android storage. */
export function getTenantDbFilePath(tenantId: string): string {
  return `${TENANT_DB_BASE_DIR}/${sanitizeTenantFolderId(tenantId)}/tenant.db`;
}

/** Derives a non-reversible verifier hash for the unified DB/backup passphrase (never stores plaintext). */
export function deriveUnifiedDbPassVerifier(passphrase: string): string {
  return sha256Hex(`${UNIFIED_PASS_SALT}${(passphrase || '').trim()}`);
}

export function saveUnifiedDbPassVerifier(passphrase: string): { ok: boolean; verifier?: string; error?: string } {
  const clean = (passphrase || '').trim();
  if (clean.length < 4) {
    return { ok: false, error: 'كلمة المرور الموحّدة يجب أن تكون 4 أحرف/أرقام على الأقل.' };
  }
  const verifier = deriveUnifiedDbPassVerifier(clean);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(UNIFIED_DB_PASS_VERIFIER_KEY, verifier);
    }
  } catch {
    // ignore storage errors
  }
  return { ok: true, verifier };
}

export function getSavedUnifiedDbPassVerifier(): string {
  try {
    if (typeof localStorage !== 'undefined') {
      return (localStorage.getItem(UNIFIED_DB_PASS_VERIFIER_KEY) || '').trim();
    }
  } catch {
    // ignore
  }
  return '';
}

export function verifyUnifiedDbPass(passphrase: string, savedVerifier?: string): boolean {
  const target = (savedVerifier ?? getSavedUnifiedDbPassVerifier()).trim();
  if (!target) return false;
  return deriveUnifiedDbPassVerifier(passphrase) === target;
}

/** Permanently persists one-time branch join device binding so logout never re-prompts for the join key. */
export function saveDeviceBranchBinding(binding: DeviceBranchBinding): void {
  if (!binding.tenantId || !binding.branchId) return;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(DEVICE_BRANCH_BINDING_KEY, JSON.stringify(binding));
    }
  } catch {
    // ignore
  }
}

export function loadDeviceBranchBinding(): DeviceBranchBinding | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(DEVICE_BRANCH_BINDING_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DeviceBranchBinding>;
    if (!parsed?.tenantId || !parsed?.branchId) return null;
    return {
      tenantId: String(parsed.tenantId).trim(),
      branchId: String(parsed.branchId).trim(),
      branchName: parsed.branchName ? String(parsed.branchName) : undefined,
      companyName: parsed.companyName ? String(parsed.companyName) : undefined,
      deviceRole: 'branch_offline',
      lockedAt: parsed.lockedAt || new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

function getRowMergeKey(row: Record<string, unknown>): string {
  const g = row.global_id ?? row.globalId;
  if (typeof g === 'string' && g.trim().length > 0) return `g:${g.trim()}`;
  const id = row.id;
  if (typeof id === 'string' && id.trim().length > 0) return `i:${id.trim()}`;
  return `h:${sha256Hex(JSON.stringify(row)).slice(0, 16)}`;
}

/**
 * Pure in-place upsert keyed on global_id (fallback id).
 * Never duplicates records on repeated delta pulls; preserves existing untouched rows.
 */
export function mergeTenantRowsInPlace(
  existingRows: Array<Record<string, unknown>>,
  incomingRows: Array<Record<string, unknown>>
): {
  mergedRows: Array<Record<string, unknown>>;
  insertedCount: number;
  updatedCount: number;
  maxUpdatedAt: string;
} {
  const byKey = new Map<string, Record<string, unknown>>();
  for (const row of existingRows || []) {
    byKey.set(getRowMergeKey(row), row);
  }
  let insertedCount = 0;
  let updatedCount = 0;
  let maxUpdatedAt = '';

  for (const incoming of incomingRows || []) {
    const key = getRowMergeKey(incoming);
    if (byKey.has(key)) {
      byKey.set(key, { ...byKey.get(key), ...incoming });
      updatedCount += 1;
    } else {
      byKey.set(key, incoming);
      insertedCount += 1;
    }
    const ts = String(incoming.updated_at ?? incoming.updatedAt ?? '');
    if (ts && ts > maxUpdatedAt) {
      maxUpdatedAt = ts;
    }
  }

  return {
    mergedRows: Array.from(byKey.values()),
    insertedCount,
    updatedCount,
    maxUpdatedAt,
  };
}

export function loadTenantPullWatermarks(): Record<string, TenantPullRecord> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(TENANT_PULL_WATERMARKS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, TenantPullRecord>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveTenantPullWatermark(record: TenantPullRecord): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const all = loadTenantPullWatermarks();
    all[record.tenantId] = record;
    localStorage.setItem(TENANT_PULL_WATERMARKS_KEY, JSON.stringify(all));
  } catch {
    // ignore
  }
}

const TENANT_SNAPSHOT_PREFIX = 'alkahlani_tenant_db_snapshot_v1:';

export function loadTenantDbSnapshot(tenantId: string): TenantDbSnapshot | null {
  const safeId = sanitizeTenantFolderId(tenantId);
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(`${TENANT_SNAPSHOT_PREFIX}${safeId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TenantDbSnapshot;
    if (!parsed || typeof parsed.tables !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveTenantDbSnapshot(snapshot: TenantDbSnapshot): void {
  const safeId = sanitizeTenantFolderId(snapshot.tenantId);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(`${TENANT_SNAPSHOT_PREFIX}${safeId}`, JSON.stringify(snapshot));
    }
  } catch {
    // ignore quota issues on web; Android bridge persists tenant.db directly
  }
}

const DEFAULT_PULL_TABLES = [
  'branches',
  'warehouses',
  'cashboxes',
  'users',
  'customers',
  'suppliers',
  'items',
  'invoices',
  'vouchers',
  'journal_entries',
  'product_ledger',
  'stock_transfers',
  'cash_transfers',
  'audit_logs',
];

function utf8ToBase64(text: string): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(text, 'utf8').toString('base64');
  }
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * Developer-only incremental delta pull for a specific subscriber tenant.
 * Fetches ONLY records modified after `last_pulled_at`, merges in-place by `global_id`
 * into the single persistent `tenant.db` file path without creating duplicate copies.
 */
export async function pullTenantDeltasToSingleDb(params: {
  tenantId: string;
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  accessToken?: string;
  tables?: string[];
  fetchImpl?: typeof fetch;
  existingSnapshot?: TenantDbSnapshot | null;
}): Promise<
  | {
      ok: true;
      record: TenantPullRecord;
      snapshot: TenantDbSnapshot;
      savedToAndroidBridge: boolean;
    }
  | { ok: false; error: string }
> {
  const tenantId = (params.tenantId || '').trim();
  if (!tenantId) {
    return { ok: false, error: 'معرّف المشترك (tenant_id) غير محدد.' };
  }
  const cleanUrl = sanitizeCloudUrl(params.supabaseUrl);
  const anonKey = (params.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY).trim();
  const token = (params.accessToken || '').trim();
  const fetchFn = params.fetchImpl || (typeof fetch !== 'undefined' ? fetch : undefined);
  if (!fetchFn) return { ok: false, error: 'تعذر الوصول إلى الشبكة.' };
  if (!token) return { ok: false, error: 'يرجى تنشيط جلسة المطور السحابية أولاً قبل سحب التحديثات.' };

  const prevSnapshot = params.existingSnapshot ?? loadTenantDbSnapshot(tenantId);
  const prevTables: Record<string, Array<Record<string, unknown>>> = prevSnapshot?.tables
    ? { ...prevSnapshot.tables }
    : {};
  const sinceIso = prevSnapshot?.lastPulledAt || '';
  const targetTables = params.tables || DEFAULT_PULL_TABLES;

  let totalInserted = 0;
  let totalUpdated = 0;
  let maxWatermark = sinceIso;

  const headers: Record<string, string> = {
    apikey: anonKey,
    Authorization: `Bearer ${token}`,
    Accept: 'application/json',
  };

  for (const table of targetTables) {
    const filterParams = new URLSearchParams();
    filterParams.set('select', '*');
    filterParams.set('tenant_id', `eq.${tenantId}`);
    if (sinceIso) {
      filterParams.set('updated_at', `gt.${sinceIso}`);
    }
    filterParams.set('order', 'updated_at.asc');
    filterParams.set('limit', '1000');

    try {
      const resp = await fetchFn(`${cleanUrl}/rest/v1/${table}?${filterParams.toString()}`, {
        method: 'GET',
        headers,
      });
      if (!resp.ok) {
        if (resp.status === 404 || resp.status === 400) {
          continue; // optional table or column not present yet
        }
        return { ok: false, error: `تعذر سحب تحديثات الجدول (${table}) — HTTP ${resp.status}.` };
      }
      const rows = (await resp.json().catch(() => [])) as Array<Record<string, unknown>>;
      if (Array.isArray(rows) && rows.length > 0) {
        const merged = mergeTenantRowsInPlace(prevTables[table] || [], rows);
        prevTables[table] = merged.mergedRows;
        totalInserted += merged.insertedCount;
        totalUpdated += merged.updatedCount;
        if (merged.maxUpdatedAt && merged.maxUpdatedAt > maxWatermark) {
          maxWatermark = merged.maxUpdatedAt;
        }
      } else if (!prevTables[table]) {
        prevTables[table] = [];
      }
    } catch {
      return { ok: false, error: `انقطع الاتصال أثناء سحب تحديثات (${table}).` };
    }
  }

  const totalRecords = Object.values(prevTables).reduce((acc, arr) => acc + arr.length, 0);
  const nextPulledAt = maxWatermark || sinceIso || new Date().toISOString();
  const payloadJson = JSON.stringify({
    tenantId,
    dbPath: getTenantDbFilePath(tenantId),
    lastPulledAt: nextPulledAt,
    tables: prevTables,
  });
  const checksumSha256 = sha256Hex(payloadJson);
  const dbPath = getTenantDbFilePath(tenantId);

  const snapshot: TenantDbSnapshot = {
    tenantId,
    dbPath,
    lastPulledAt: nextPulledAt,
    checksumSha256,
    tables: prevTables,
  };

  let savedToAndroidBridge = false;
  const bridge = getAndroidBridge();
  if (bridge) {
    try {
      bridge.setActiveTenantId?.(sanitizeTenantFolderId(tenantId));
      if (bridge.saveBase64File) {
        savedToAndroidBridge = Boolean(
          bridge.saveBase64File(
            `users/${sanitizeTenantFolderId(tenantId)}/tenant.db`,
            utf8ToBase64(payloadJson),
            'application/vnd.sqlite3'
          )
        );
      } else if (bridge.saveSqliteState) {
        savedToAndroidBridge = Boolean(bridge.saveSqliteState(payloadJson, checksumSha256));
      }
    } catch {
      savedToAndroidBridge = false;
    }
  }

  saveTenantDbSnapshot(snapshot);
  const record: TenantPullRecord = {
    tenantId,
    dbPath,
    lastPulledAt: nextPulledAt,
    totalRecords,
    lastDeltaInserted: totalInserted,
    lastDeltaUpdated: totalUpdated,
    checksumSha256,
  };
  saveTenantPullWatermark(record);

  return { ok: true, record, snapshot, savedToAndroidBridge };
}
