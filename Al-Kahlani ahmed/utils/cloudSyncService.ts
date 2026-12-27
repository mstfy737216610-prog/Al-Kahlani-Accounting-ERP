import type {
  AppState,
  Branch,
  Cashbox,
  ClientSubscription,
  Customer,
  EmployeeRecord,
  InventoryItem,
  OwnerBroadcastAd,
  OwnerBroadcastLevel,
  PlatformOverviewStats,
  RoleDefinition,
  RolePermissionJsonMap,
  SyncConflictPolicy,
  SyncDirection,
  SyncFlag,
  SyncOutboxEntry,
  SyncOutboxOperation,
  UserAccount,
  UserRole,
  Warehouse,
} from '../types/accounting';
import { generateBranchJoinKey, normalizeBranchJoinKey, sha256Hex } from './licenseEngine';
import { hashUserPassword } from './backupSyncEngine';
import { generateUuid } from './syncEngine';

const CANONICAL_UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Ensures any global_id sent to PostgreSQL UUID columns is a valid deterministic UUID. */
export function toCanonicalUuid(raw?: string | null): string {
  const clean = String(raw || '').trim();
  if (!clean) return generateUuid();
  if (CANONICAL_UUID_REGEX.test(clean)) return clean.toLowerCase();
  const h = sha256Hex(`alkahlani-gid:${clean}`).toLowerCase();
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
import { getTrustedEpochMs, getTrustedIsoTimestamp } from './monotonicClock';
import { buildSmartNumberingFromPreset } from './rbacNumbering';

export const DEFAULT_SUPABASE_URL = 'https://ysgiftuthmsztoedqeyy.supabase.co';
export const DEFAULT_SUPABASE_PUBLISHABLE_KEY =
  'sb_publishable_0Wl9eSXuNxsZ_1MhTmpCpA_x2vrMX4e';
export const LEGACY_STALE_SUPABASE_HOST = 'runsgpyrpdskgzaledqy.supabase.co';

/** Normalizes any cloud URL and automatically replaces the retired legacy project host. */
export function sanitizeCloudUrl(raw?: string | null): string {
  const cleaned = (raw || '').trim().replace(/\/+$/, '');
  if (!cleaned || cleaned.toLowerCase().includes(LEGACY_STALE_SUPABASE_HOST)) {
    return DEFAULT_SUPABASE_URL;
  }
  return cleaned;
}

export const SYNCABLE_TABLE_NAMES = [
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
  'product_ledger',
  'warehouse_entries',
  'opening_balances',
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
  'stock_requests',
  'attendance_records',
  'holidays',
  'stocktake_reports',
  'reminders',
  'network_partners',
  'ticker_announcements',
  'message_logs',
] as const;

export type SyncableTableName = (typeof SYNCABLE_TABLE_NAMES)[number];

export const SYNC_TABLE_LABELS_AR: Record<SyncableTableName | 'all', string> = {
  all: 'جميع البيانات القابلة للمزامنة',
  users: 'المستخدمون',
  branches: 'الفروع',
  warehouses: 'المخازن',
  cashboxes: 'الصناديق',
  employees: 'الموظفون',
  roles: 'الأدوار والصلاحيات',
  regions: 'المناطق الجغرافية',
  customer_groups: 'مجموعات العملاء',
  special_groups: 'مجموعات الأصناف الخاصة',
  accounts: 'شجرة الحسابات',
  budgets: 'الموازنات التقديرية',
  currencies: 'العملات وأسعار الصرف',
  customers: 'العملاء',
  suppliers: 'الموردون',
  inventory_items: 'الأصناف والمخزون',
  product_ledger: 'حركة الأصناف',
  warehouse_entries: 'سندات الإدخال المخزني',
  opening_balances: 'الأرصدة الافتتاحية',
  invoices: 'المبيعات والمشتريات',
  returns: 'المرتجعات',
  quotes: 'عروض الأسعار',
  expenses: 'المصروفات والسندات',
  remittances: 'الحوالات المالية',
  checks: 'الشيكات البنكية',
  cash_transfers: 'التحويلات النقدية',
  stock_transfers: 'نقل المخزون',
  customer_transfers: 'ترحيل العملاء بين الفروع',
  daily_shift_closings: 'إقفال الورديات',
  transfer_reconciliations: 'تسويات التحويل',
  branch_approvals: 'اعتمادات الفروع',
  journal_entries: 'القيود اليومية',
  stock_requests: 'طلبات التموين المخزني',
  attendance_records: 'سجلات الدوام والحضور',
  holidays: 'العطل والإجازات',
  stocktake_reports: 'محاضر الجرد والمطابقة',
  reminders: 'التنبيهات والمهام',
  network_partners: 'شركاء الشبكة التجارية',
  ticker_announcements: 'إعلانات الشريط الإخباري',
  message_logs: 'سجل الرسائل',
};

// ============================================================
// Mutex Lock (equivalent to Flutter synchronized package)
// ============================================================

let syncMutexActive = false;
const syncMutexWaiters: Array<() => void> = [];

export function isSyncLockBusy(): boolean {
  return syncMutexActive;
}

export async function runWithSyncLock<T>(task: () => Promise<T>): Promise<T> {
  if (syncMutexActive) {
    await new Promise<void>((resolve) => {
      syncMutexWaiters.push(resolve);
    });
  }
  syncMutexActive = true;
  try {
    return await task();
  } finally {
    const next = syncMutexWaiters.shift();
    if (next) {
      next();
    } else {
      syncMutexActive = false;
    }
  }
}

// ============================================================
// Sync Columns & Default Roles JSON Schema
// ============================================================

export function getDefaultRolePermissionJson(role: UserRole): RolePermissionJsonMap {
  if (role === 'admin') {
    return {
      read: true,
      write: true,
      invoices: true,
      returns: true,
      inventory: true,
      reports: true,
      transfers: true,
      expenses: true,
      admin: true,
      sync: true,
    };
  }
  if (role === 'branch_manager') {
    return {
      read: true,
      write: true,
      invoices: true,
      returns: true,
      inventory: true,
      reports: true,
      transfers: true,
      expenses: true,
      admin: false,
      sync: true,
    };
  }
  if (role === 'trusted') {
    return {
      read: true,
      write: true,
      invoices: true,
      returns: true,
      inventory: true,
      reports: true,
      transfers: true,
      expenses: false,
      admin: false,
      sync: true,
    };
  }
  return {
    read: true,
    write: true,
    invoices: true,
    returns: false,
    inventory: false,
    reports: false,
    transfers: false,
    expenses: false,
    admin: false,
    sync: false,
  };
}

export function createDefaultRoleDefinitions(
  ownerUserId: string,
  nowIso: string = getTrustedIsoTimestamp()
): RoleDefinition[] {
  const safeSlug = ownerUserId.replace(/[^a-zA-Z0-9]/g, '').slice(-8) || 'default';
  const defs: Array<{ id: string; code: string; name: string; baseRole: UserRole; description: string }> = [
    {
      id: `role-${safeSlug}-admin`,
      code: 'ADMIN',
      name: 'مالك ومدير عام النظام',
      baseRole: 'admin',
      description: 'صلاحيات شاملة على جميع الفروع والمخازن والتقارير والاعتمادات والمزامنة.',
    },
    {
      id: `role-${safeSlug}-mgr`,
      code: 'MGR',
      name: 'مدير فرع',
      baseRole: 'branch_manager',
      description: 'إدارة عمليات فرعه كاملة مع المبيعات والمرتجعات والمخزون والتحويلات والمصروفات.',
    },
    {
      id: `role-${safeSlug}-cashier`,
      code: 'CASHIER',
      name: 'كاشير / موظف مبيعات',
      baseRole: 'junior',
      description: 'إصدار الفواتير والقبض في الفرع المحدد بدون صلاحية تعديل الإعدادات العامة.',
    },
  ];

  return defs.map((d) => {
    const permissions = getDefaultRolePermissionJson(d.baseRole);
    return {
      id: d.id,
      globalId: generateUuid(),
      userId: ownerUserId,
      code: d.code,
      name: d.name,
      description: d.description,
      baseRole: d.baseRole,
      permissions,
      permissionsJson: JSON.stringify(permissions, null, 2),
      syncFlag: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
      lastSyncTime: 0,
    };
  });
}

export function resolveOwnerUserId(state: AppState): string {
  const cfgId = state.settings.syncConfig?.cloudUserId?.trim();
  if (cfgId) return cfgId;
  const adminWithUid = state.users.find((u) => u.role === 'admin' && u.userId)?.userId;
  if (adminWithUid) return adminWithUid;
  const adminUser = state.users.find((u) => u.role === 'admin');
  return adminUser?.id || 'usr-admin';
}

export function resolveTenantId(state: AppState): string {
  const cfgTenant = state.settings.syncConfig?.tenantId?.trim();
  if (cfgTenant) return cfgTenant;
  return resolveOwnerUserId(state);
}

export function resolveSupabaseConfig(syncCfg?: AppState['settings']['syncConfig']): {
  supabaseUrl: string;
  supabaseAnonKey: string;
} {
  return {
    supabaseUrl: sanitizeCloudUrl(syncCfg?.supabaseUrl),
    supabaseAnonKey: (syncCfg?.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY).trim(),
  };
}

export function stampSyncMetadata<
  T extends {
    id: string;
    globalId?: string;
    syncFlag?: SyncFlag;
    createdAt?: string;
    updatedAt?: string;
    lastSyncTime?: number;
    userId?: string;
    branchId?: string | null;
  },
>(
  record: T,
  params: {
    userId: string;
    branchId?: string;
    syncFlag?: SyncFlag;
    nowIso?: string;
  }
): T {
  const nowIso = params.nowIso || getTrustedIsoTimestamp();
  return {
    ...record,
    globalId: record.globalId || generateUuid(),
    userId: record.userId || params.userId,
    branchId: record.branchId ?? params.branchId ?? '',
    syncFlag: params.syncFlag ?? 0,
    createdAt: record.createdAt || nowIso,
    updatedAt: nowIso,
    lastSyncTime: record.lastSyncTime ?? 0,
  };
}

export const OUTBOX_MAX_ENTRIES = 5000;
export const OUTBOX_WARN_THRESHOLD = 4000;
export const OUTBOX_ARCHIVE_STORAGE_KEY = 'alkahlani_sync_outbox_archive_v1';

export function getOutboxCapacityStatus(outbox: SyncOutboxEntry[] | undefined): {
  totalCount: number;
  pendingCount: number;
  isNearCap: boolean;
  isAtCap: boolean;
  usageRatio: number;
} {
  const arr = outbox || [];
  const totalCount = arr.length;
  const pendingCount = arr.filter((e) => e.status !== 'synced').length;
  return {
    totalCount,
    pendingCount,
    isNearCap: totalCount >= OUTBOX_WARN_THRESHOLD,
    isAtCap: totalCount >= OUTBOX_MAX_ENTRIES,
    usageRatio: Math.min(1, totalCount / OUTBOX_MAX_ENTRIES),
  };
}

/** الحد الأقصى لأرشيف الطابور المضغوط لمنع تضخّم الحجم داخل التخزين */
export const OUTBOX_ARCHIVE_MAX_COMPACT_ENTRIES = 200;
export const MAX_IMAGE_ASSET_BYTES = 100 * 1024; // 100KB

function stripRawPayloadForCompactArchive(entry: SyncOutboxEntry): SyncOutboxEntry {
  return {
    id: entry.id,
    globalId: entry.globalId,
    tableName: entry.tableName,
    recordId: entry.recordId,
    operation: entry.operation,
    payloadJson: '',
    userId: entry.userId,
    status: entry.status,
    branchId: entry.branchId,
    retryCount: entry.retryCount,
    lastError: entry.lastError ? String(entry.lastError).slice(0, 160) : undefined,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
  };
}

function archiveOverflowOutboxEntries(entries: SyncOutboxEntry[]): void {
  if (entries.length === 0 || typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(OUTBOX_ARCHIVE_STORAGE_KEY);
    const prev = raw ? (JSON.parse(raw) as SyncOutboxEntry[]) : [];
    const compacted = entries.map(stripRawPayloadForCompactArchive);
    const merged = [...compacted, ...(Array.isArray(prev) ? prev : [])].slice(
      0,
      OUTBOX_ARCHIVE_MAX_COMPACT_ENTRIES
    );
    localStorage.setItem(OUTBOX_ARCHIVE_STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // ignore storage quota errors in archive
  }
}

export function loadArchivedOutboxEntries(): SyncOutboxEntry[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(OUTBOX_ARCHIVE_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as SyncOutboxEntry[]) : [];
  } catch {
    return [];
  }
}

/**
 * تنظيف وتقليص أرشيف طابور المزامنة وإزالة التكرارات الخام.
 * يُعيد عدد السجلات المزالة والحجم المحرّر التقريبي بالبايت.
 */
export function compactOutboxArchive(): {
  removedArchiveEntries: number;
  remainingArchiveEntries: number;
  freedBytes: number;
} {
  if (typeof localStorage === 'undefined') {
    return { removedArchiveEntries: 0, remainingArchiveEntries: 0, freedBytes: 0 };
  }
  try {
    const raw = localStorage.getItem(OUTBOX_ARCHIVE_STORAGE_KEY) || '';
    const beforeBytes = raw.length;
    const prev = raw ? (JSON.parse(raw) as SyncOutboxEntry[]) : [];
    const arr = Array.isArray(prev) ? prev : [];
    const compacted = arr
      .slice(0, OUTBOX_ARCHIVE_MAX_COMPACT_ENTRIES)
      .map(stripRawPayloadForCompactArchive);
    const nextRaw = JSON.stringify(compacted);
    if (compacted.length === 0) {
      localStorage.removeItem(OUTBOX_ARCHIVE_STORAGE_KEY);
    } else {
      localStorage.setItem(OUTBOX_ARCHIVE_STORAGE_KEY, nextRaw);
    }
    return {
      removedArchiveEntries: Math.max(0, arr.length - compacted.length),
      remainingArchiveEntries: compacted.length,
      freedBytes: Math.max(0, beforeBytes - (compacted.length === 0 ? 0 : nextRaw.length)),
    };
  } catch {
    return { removedArchiveEntries: 0, remainingArchiveEntries: 0, freedBytes: 0 };
  }
}

/**
 * ضغط الشعارات والصور المرفوعة تلقائياً بحيث لا يتجاوز حجمها 100KB لتفادي تضخّم قاعدة البيانات.
 */
export async function compressImageDataUrlToMaxBytes(
  dataUrl: string,
  maxBytes = MAX_IMAGE_ASSET_BYTES
): Promise<string> {
  if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
    return dataUrl;
  }
  if (dataUrl.length <= maxBytes) return dataUrl;
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return dataUrl;
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        let width = img.naturalWidth || img.width || 512;
        let height = img.naturalHeight || img.height || 512;
        const maxDim = 512;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        for (const q of [0.82, 0.68, 0.54, 0.42]) {
          const out = canvas.toDataURL('image/jpeg', q);
          if (out.length <= maxBytes) {
            resolve(out);
            return;
          }
        }
        resolve(canvas.toDataURL('image/jpeg', 0.35));
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

/**
 * يُزيل التكرارات من طابور المزامنة (`syncOutbox`) حسب (tableName + recordId/globalId)
 * مع الاحتفاظ بأحدث نسخة غير مزامنة ودمج عداد المحاولات وآخر خطأ عند الحاجة.
 */
export function dedupeSyncOutbox(
  entries: SyncOutboxEntry[] | undefined
): SyncOutboxEntry[] {
  if (!Array.isArray(entries) || entries.length <= 1) {
    return Array.isArray(entries) ? [...entries] : [];
  }
  const byKey = new Map<string, SyncOutboxEntry>();
  for (const entry of entries) {
    if (!entry || entry.status === 'synced') continue;
    const key = `${entry.tableName}::${entry.recordId || entry.globalId || entry.id}`;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, entry);
      continue;
    }
    const entryTs = entry.updatedAt || entry.createdAt || '';
    const prevTs = prev.updatedAt || prev.createdAt || '';
    if (entryTs >= prevTs) {
      byKey.set(key, {
        ...entry,
        operation:
          prev.operation === 'INSERT' && entry.operation === 'UPDATE' ? 'INSERT' : entry.operation,
        retryCount: Math.max(entry.retryCount || 0, prev.retryCount || 0),
        lastError: entry.lastError || prev.lastError,
      });
    }
  }
  return Array.from(byKey.values());
}

export function enqueueOutboxEntry(
  existingOutbox: SyncOutboxEntry[] | undefined,
  params: {
    tableName: SyncableTableName;
    operation: SyncOutboxOperation;
    recordId: string;
    globalId: string;
    payload: unknown;
    userId: string;
    branchId: string;
    nowIso?: string;
  }
): SyncOutboxEntry[] {
  const list = dedupeSyncOutbox(existingOutbox);
  const nowIso = params.nowIso || getTrustedIsoTimestamp();
  const payloadJson = JSON.stringify(params.payload);

  const existingIdx = list.findIndex(
    (entry) =>
      entry.status !== 'synced' &&
      entry.tableName === params.tableName &&
      (entry.recordId === params.recordId || entry.globalId === params.globalId)
  );

  if (existingIdx >= 0) {
    const prev = list[existingIdx];
    const nextOp: SyncOutboxOperation =
      prev.operation === 'INSERT' && params.operation === 'UPDATE' ? 'INSERT' : params.operation;
    list[existingIdx] = {
      ...prev,
      operation: nextOp,
      payloadJson,
      updatedAt: nowIso,
      status: 'pending',
    };
    return list;
  }

  list.unshift({
    id: `outbox-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    globalId: params.globalId,
    idempotencyKey: `idem-${params.tableName}-${params.globalId}-${Date.now().toString(36)}`,
    deviceId: typeof navigator !== 'undefined' ? (navigator.userAgent || 'web').slice(0, 48) : 'node',
    hlcTimestamp: `${Date.parse(nowIso) || Date.now()}-0001`,
    tableName: params.tableName,
    operation: params.operation,
    recordId: params.recordId,
    payloadJson,
    userId: params.userId,
    branchId: params.branchId,
    createdAt: nowIso,
    updatedAt: nowIso,
    retryCount: 0,
    status: 'pending',
  });

  if (list.length <= OUTBOX_MAX_ENTRIES) {
    return list;
  }

  // Prune synced entries first, and archive any remaining overflow instead of dropping silently
  const unsynced = list.filter((e) => e.status !== 'synced');
  if (unsynced.length <= OUTBOX_MAX_ENTRIES) {
    return unsynced;
  }
  const kept = unsynced.slice(0, OUTBOX_MAX_ENTRIES);
  const overflow = unsynced.slice(OUTBOX_MAX_ENTRIES);
  archiveOverflowOutboxEntries(overflow);
  return kept;
}

// ============================================================
// Owner Registration (register_screen logic)
// ============================================================

export function normalizePhoneDigits(countryCode: string | undefined, phone: string): {
  fullE164: string;
  localDigits: string;
} {
  const cc = (countryCode || '+967').replace(/[^\d+]/g, '');
  const cleanCc = cc.startsWith('+') ? cc : `+${cc}`;
  const rawDigits = (phone || '').replace(/[^\d]/g, '').replace(/^0+/, '');
  const ccDigits = cleanCc.replace(/\+/g, '');
  const localDigits = rawDigits.startsWith(ccDigits) ? rawDigits.slice(ccDigits.length) : rawDigits;
  return {
    fullE164: localDigits ? `${cleanCc}${localDigits}` : '',
    localDigits,
  };
}

export function derivePhoneAuthEmail(
  countryCode: string | undefined,
  phone: string
): string {
  const { localDigits } = normalizePhoneDigits(countryCode, phone);
  if (!localDigits) return '';
  return `u${localDigits}@alkahlani.app`;
}

export interface RegisterOwnerResult {
  ok: boolean;
  error?: string;
  nextState?: AppState;
  ownerUser?: UserAccount;
  mainBranch?: Branch;
}

export function registerOwnerAccountInState(params: {
  state: AppState;
  fullName: string;
  countryCode: string;
  phone: string;
  email?: string;
  password: string;
  storeName?: string;
  nowIso?: string;
}): RegisterOwnerResult {
  const fullName = params.fullName.trim();
  const explicitEmail = (params.email || '').trim().toLowerCase();
  const password = params.password.trim();
  const { fullE164, localDigits } = normalizePhoneDigits(params.countryCode, params.phone);

  if (fullName.length < 2) {
    return { ok: false, error: 'يرجى إدخال الاسم الكامل للمالك.' };
  }
  if (localDigits.length < 6) {
    return { ok: false, error: 'يرجى إدخال رقم هاتف صحيح مع رمز الدولة.' };
  }
  if (explicitEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(explicitEmail)) {
    return { ok: false, error: 'يرجى إدخال بريد إلكتروني صحيح.' };
  }
  const email = explicitEmail || derivePhoneAuthEmail(params.countryCode, params.phone);
  if (password.length < 3) {
    return { ok: false, error: 'كلمة المرور يجب أن تكون 3 أحرف أو أرقام على الأقل.' };
  }

  // Enforce unique phone & email across existing registered owners/users (excluding default empty admin seed)
  const phoneTaken = params.state.users.some((u) => {
    const existingDigits = normalizePhoneDigits(u.countryCode, u.phone).localDigits;
    return existingDigits.length >= 6 && existingDigits === localDigits;
  });
  if (phoneTaken) {
    return { ok: false, error: `رقم الهاتف (${fullE164}) مسجّل بالفعل لحساب آخر.` };
  }

  const emailTaken = params.state.users.some(
    (u) => u.email && u.email.trim().toLowerCase() === email
  );
  if (emailTaken) {
    return { ok: false, error: `البريد الإلكتروني (${email}) مسجّل بالفعل.` };
  }

  const nowIso = params.nowIso || getTrustedIsoTimestamp();
  const ownerUserId = `uid-${generateUuid()}`;
  const tenantSlug = ownerUserId.replace(/[^a-zA-Z0-9]/g, '').slice(-8) || Date.now().toString(36);
  const mainBranchId = `br-${tenantSlug}-main`;
  const storeTitle = (params.storeName || `مؤسسة ${fullName} الزراعية`).trim();

  const mainBranch: Branch = {
    id: mainBranchId,
    globalId: generateUuid(),
    tenantId: ownerUserId,
    userId: ownerUserId,
    code: 'BR-01',
    numericCode: '01',
    shortPrefix: 'B1',
    branchPrefix: 'B1',
    branchJoinKey: generateBranchJoinKey('B1'),
    docNumberRangeStart: 1000,
    docNumberRangeEnd: 199999,
    name: `${storeTitle} — الفرع الرئيسي`,
    city: 'المركز الرئيسي',
    phone: fullE164,
    email,
    address: 'الفرع الرئيسي',
    isMain: true,
    isActive: true,
    syncFlag: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
    lastSyncTime: 0,
  };

  const roles = createDefaultRoleDefinitions(ownerUserId, nowIso);
  const adminRoleDef = roles.find((r) => r.baseRole === 'admin') || roles[0];

  const ownerUser: UserAccount = {
    id: `usr-${tenantSlug}-owner`,
    globalId: generateUuid(),
    tenantId: ownerUserId,
    userId: ownerUserId,
    username: fullName,
    password: '',
    passwordHash: hashUserPassword(password),
    fullName,
    employeeNumber: '1',
    countryCode: params.countryCode.startsWith('+') ? params.countryCode : `+${params.countryCode}`,
    phone: fullE164,
    email,
    role: 'admin',
    roleId: adminRoleDef.id,
    branchId: mainBranch.id,
    isActive: true,
    syncFlag: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
    lastSyncTime: 0,
  };

  const primaryWh: Warehouse = {
    id: `wh-${tenantSlug}-main`,
    globalId: generateUuid(),
    userId: ownerUserId,
    branchId: mainBranch.id,
    name: `مخزن ${storeTitle} الرئيسي`,
    location: mainBranch.city,
    isPrimary: true,
    syncFlag: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
    lastSyncTime: 0,
  };

  const primaryCb: Cashbox = {
    id: `cb-${tenantSlug}-main`,
    globalId: generateUuid(),
    userId: ownerUserId,
    branchId: mainBranch.id,
    name: `صندوق ${storeTitle} الرئيسي`,
    openingBalance: 0,
    balance: 0,
    isPrimary: true,
    syncFlag: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
    lastSyncTime: 0,
  };

  const defaultRegion = {
    id: `reg-${tenantSlug}-main`,
    branchId: mainBranch.id,
    code: 'REG-01',
    name: 'المنطقة الرئيسية',
  };

  const defaultGroup = {
    id: `cg-${tenantSlug}-main`,
    branchId: mainBranch.id,
    code: 'G-01',
    name: 'العملاء العامون',
  };

  let nextOutbox: SyncOutboxEntry[] = [];
  for (const r of roles) {
    nextOutbox = enqueueOutboxEntry(nextOutbox, {
      tableName: 'roles',
      operation: 'INSERT',
      recordId: r.id,
      globalId: r.globalId!,
      payload: { ...r, tenantId: ownerUserId },
      userId: ownerUserId,
      branchId: mainBranch.id,
      nowIso,
    });
  }
  nextOutbox = enqueueOutboxEntry(nextOutbox, {
    tableName: 'branches',
    operation: 'INSERT',
    recordId: mainBranch.id,
    globalId: mainBranch.globalId!,
    payload: mainBranch,
    userId: ownerUserId,
    branchId: mainBranch.id,
    nowIso,
  });
  nextOutbox = enqueueOutboxEntry(nextOutbox, {
    tableName: 'warehouses',
    operation: 'INSERT',
    recordId: primaryWh.id,
    globalId: primaryWh.globalId!,
    payload: { ...primaryWh, tenantId: ownerUserId },
    userId: ownerUserId,
    branchId: mainBranch.id,
    nowIso,
  });
  nextOutbox = enqueueOutboxEntry(nextOutbox, {
    tableName: 'cashboxes',
    operation: 'INSERT',
    recordId: primaryCb.id,
    globalId: primaryCb.globalId!,
    payload: { ...primaryCb, tenantId: ownerUserId },
    userId: ownerUserId,
    branchId: mainBranch.id,
    nowIso,
  });
  nextOutbox = enqueueOutboxEntry(nextOutbox, {
    tableName: 'users',
    operation: 'INSERT',
    recordId: ownerUser.id,
    globalId: ownerUser.globalId!,
    payload: ownerUser,
    userId: ownerUserId,
    branchId: mainBranch.id,
    nowIso,
  });

  // الشركة والمالك يُستثنى دائماً من سجل الموظفين والحضور والرواتب
  const nextState: AppState = {
    ...params.state,
    branches: [mainBranch],
    users: [ownerUser],
    employees: [],
    roles,
    warehouses: [primaryWh],
    cashboxes: [primaryCb],
    regions: [defaultRegion],
    customerGroups: [defaultGroup],
    customers: [],
    suppliers: [],
    items: [],
    invoices: [],
    vouchers: [],
    stockTransfers: [],
    cashTransfers: [],
    transferReconciliations: [],
    branchApprovals: [],
    dailyShiftClosings: [],
    productLedger: [],
    warehouseEntries: [],
    openingBalances: [],
    remittances: [],
    checks: [],
    quotes: [],
    attendanceRecords: [],
    holidays: [],
    stocktakeReports: [],
    reminders: [],
    networkPartners: [],
    tickerAnnouncements: [],
    messageLogs: [],
    auditLogs: [],
    pendingBranchEditsLog: [],
    lateModAlerts: [],
    syncOutbox: nextOutbox,
    settings: {
      ...params.state.settings,
      ownerUserId,
      hasRegisteredAccount: true,
      databaseSetupCompleted: false,
      trialStartIso: nowIso.slice(0, 10),
      subscriptionMode: 'drive_only',
      companyName: storeTitle,
      companyEmail: email,
      phone: fullE164,
      numbering: buildSmartNumberingFromPreset('erp_standard'),
      syncConfig: {
        ...(params.state.settings.syncConfig || {
          orgId: `ORG-${tenantSlug.toUpperCase()}`,
          orgSyncEmail: email,
          deviceRole: 'hq_admin',
          lateEditMergePolicy: 'freeze_for_review',
        }),
        tenantId: ownerUserId,
        orgSyncEmail: email,
        cloudUserId: ownerUserId,
        cloudAuthEmail: email,
        lockedBranchId: undefined,
        branchJoinKey: undefined,
        tableSyncWatermarks: {},
        lastOnlinePullAt: 0,
        supabaseUrl: params.state.settings.syncConfig?.supabaseUrl || DEFAULT_SUPABASE_URL,
        supabaseAnonKey:
          params.state.settings.syncConfig?.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY,
        autoSyncEnabled: false,
      },
    },
  };

  return { ok: true, nextState, ownerUser, mainBranch };
}

/**
 * يحدّث معرّف المالك (`userId` و `tenantId`) في كافة جداول الحالة وطابور المزامنة (`syncOutbox.payloadJson`)
 * بمجرد المصادقة مع Supabase Auth لضمان عدم إرسال معرّفات مؤقتة (`uid-...`) تسبب خطأ 403 RLS.
 */
export function rebindStateOwnerUid(appState: AppState, remoteUid: string): AppState {
  const cleanUid = (remoteUid || '').trim();
  if (!cleanUid) return appState;

  const rewriteRecord = <T extends { userId?: string; tenantId?: string }>(row: T): T => ({
    ...row,
    userId: cleanUid,
    tenantId: cleanUid,
  });

  const rewriteOptionalArray = <T extends { userId?: string; tenantId?: string }>(
    arr: T[] | undefined
  ): T[] | undefined => (arr ? arr.map(rewriteRecord) : arr);

  const nextOutbox = (appState.syncOutbox || []).map((entry) => {
    let nextPayloadJson = entry.payloadJson;
    try {
      const parsed = JSON.parse(entry.payloadJson) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
        parsed.userId = cleanUid;
        parsed.tenantId = cleanUid;
        nextPayloadJson = JSON.stringify(parsed);
      }
    } catch {
      // keep raw json if unparseable
    }
    return {
      ...entry,
      userId: cleanUid,
      payloadJson: nextPayloadJson,
    };
  });

  return {
    ...appState,
    users: (appState.users || []).map(rewriteRecord),
    branches: (appState.branches || []).map(rewriteRecord),
    warehouses: (appState.warehouses || []).map(rewriteRecord),
    cashboxes: (appState.cashboxes || []).map(rewriteRecord),
    roles: rewriteOptionalArray(appState.roles),
    regions: (appState.regions || []).map((r) => rewriteRecord(r as unknown as { userId?: string; tenantId?: string }) as unknown as typeof r),
    customerGroups: (appState.customerGroups || []).map((g) => rewriteRecord(g as unknown as { userId?: string; tenantId?: string }) as unknown as typeof g),
    specialGroups: (appState.specialGroups || []).map((sg) => rewriteRecord(sg as unknown as { userId?: string; tenantId?: string }) as unknown as typeof sg),
    accounts: (appState.accounts || []).map((a) => rewriteRecord(a as unknown as { userId?: string; tenantId?: string }) as unknown as typeof a),
    budgets: (appState.budgets || []).map((b) => rewriteRecord(b as unknown as { userId?: string; tenantId?: string }) as unknown as typeof b),
    currencies: (appState.currencies || []).map((c) => rewriteRecord(c as unknown as { userId?: string; tenantId?: string }) as unknown as typeof c),
    employees: (appState.employees || []).map(rewriteRecord),
    customers: (appState.customers || []).map(rewriteRecord),
    suppliers: (appState.suppliers || []).map(rewriteRecord),
    items: (appState.items || []).map(rewriteRecord),
    invoices: (appState.invoices || []).map(rewriteRecord),
    vouchers: (appState.vouchers || []).map(rewriteRecord),
    quotes: (appState.quotes || []).map((q) => rewriteRecord(q as unknown as { userId?: string; tenantId?: string }) as unknown as typeof q),
    remittances: (appState.remittances || []).map((rm) => rewriteRecord(rm as unknown as { userId?: string; tenantId?: string }) as unknown as typeof rm),
    checks: (appState.checks || []).map((ch) => rewriteRecord(ch as unknown as { userId?: string; tenantId?: string }) as unknown as typeof ch),
    stockTransfers: (appState.stockTransfers || []).map(rewriteRecord),
    customerTransfers: (appState.customerTransfers || []).map((ct) => rewriteRecord(ct as unknown as { userId?: string; tenantId?: string }) as unknown as typeof ct),
    cashTransfers: rewriteOptionalArray(appState.cashTransfers),
    transferReconciliations: rewriteOptionalArray(appState.transferReconciliations),
    branchApprovals: rewriteOptionalArray(appState.branchApprovals),
    dailyShiftClosings: rewriteOptionalArray(appState.dailyShiftClosings),
    productLedger: rewriteOptionalArray(appState.productLedger),
    warehouseEntries: (appState.warehouseEntries || []).map((we) => rewriteRecord(we as unknown as { userId?: string; tenantId?: string }) as unknown as typeof we),
    openingBalances: (appState.openingBalances || []).map((ob) => rewriteRecord(ob as unknown as { userId?: string; tenantId?: string }) as unknown as typeof ob),
    journalEntries: rewriteOptionalArray(appState.journalEntries),
    stockRequests: rewriteOptionalArray(appState.stockRequests),
    attendanceRecords: (appState.attendanceRecords || []).map((ar) => rewriteRecord(ar as unknown as { userId?: string; tenantId?: string }) as unknown as typeof ar),
    holidays: (appState.holidays || []).map((h) => rewriteRecord(h as unknown as { userId?: string; tenantId?: string }) as unknown as typeof h),
    stocktakeReports: (appState.stocktakeReports || []).map((sr) => rewriteRecord(sr as unknown as { userId?: string; tenantId?: string }) as unknown as typeof sr),
    reminders: (appState.reminders || []).map((rm) => rewriteRecord(rm as unknown as { userId?: string; tenantId?: string }) as unknown as typeof rm),
    networkPartners: (appState.networkPartners || []).map((np) => rewriteRecord(np as unknown as { userId?: string; tenantId?: string }) as unknown as typeof np),
    tickerAnnouncements: (appState.tickerAnnouncements || []).map((ta) => rewriteRecord(ta as unknown as { userId?: string; tenantId?: string }) as unknown as typeof ta),
    messageLogs: (appState.messageLogs || []).map((ml) => rewriteRecord(ml as unknown as { userId?: string; tenantId?: string }) as unknown as typeof ml),
    syncOutbox: nextOutbox,
    settings: {
      ...appState.settings,
      ownerUserId: cleanUid,
      syncConfig: {
        ...(appState.settings.syncConfig || {
          orgId: 'ORG-ALK-2026-MAIN',
          orgSyncEmail: appState.settings.companyEmail || '',
          deviceRole: 'hq_admin',
          lateEditMergePolicy: 'freeze_for_review',
        }),
        cloudUserId: cleanUid,
        tenantId: cleanUid,
      },
    },
  };
}

// ============================================================
// Global Cloud Sync Engine (Push / Pull / Delete against Supabase REST)
// ============================================================

export type SyncRepairMode = 'push' | 'pull';

export interface CloudAuthSessionInfo {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
  userId?: string;
  email?: string;
}

export interface CloudSyncPulledRecord {
  tableName: SyncableTableName;
  collectionKey: keyof AppState;
  globalId: string;
  isDeleted: boolean;
  updatedAt: string;
  payload: Record<string, unknown>;
}

export interface CloudSyncResult {
  ok: boolean;
  mode: 'synced' | 'offline_queued' | 'locked_busy' | 'error';
  pushedCount: number;
  deletedCount: number;
  pulledCount: number;
  remainingOutboxCount: number;
  syncedAtIso: string;
  message: string;
  nextState: AppState;
  refreshedAuth?: CloudAuthSessionInfo;
  confirmedGlobalIds?: string[];
  failedOutboxUpdates?: Record<string, { retryCount: number; lastError: string; updatedAt: string }>;
  pulledRecords?: CloudSyncPulledRecord[];
  updatedWatermarks?: Record<string, number>;
}

export type CloudSyncSummary = CloudSyncResult;

const unavailableOptionalRemoteTables = new Set<string>();
const remoteMissingColumnsByTable = new Map<string, Set<string>>();

export function resetUnavailableOptionalRemoteTables(): void {
  unavailableOptionalRemoteTables.clear();
  remoteMissingColumnsByTable.clear();
}

/**
 * يستخرج اسم العمود المفقود من استجابة خطأ PostgREST (PGRST204 أو PostgreSQL 42703)
 * لتخطّي الأعمدة الاختيارية المفقودة في المخطط السحابي القديم مع الحفاظ على البيانات كاملةً داخل payload_json.
 */
export function extractMissingColumnFromPostgrestError(errBody: string): string | null {
  if (!errBody) return null;
  const pgrstMatch = errBody.match(/Could not find the '([a-zA-Z0-9_]+)' column/i);
  if (pgrstMatch?.[1]) return pgrstMatch[1];
  const pgMatch = errBody.match(
    /column\s+(?:"?[a-zA-Z0-9_]+"?\.)*"?([a-zA-Z0-9_]+)"?(?:\s+of relation\s+"?[a-zA-Z0-9_.]+"?)?\s+does not exist/i
  );
  if (pgMatch?.[1]) return pgMatch[1];
  return null;
}

function isFatalTableMissingError(status: number, errBody: string): boolean {
  const lower = (errBody || '').toLowerCase();
  return (
    status === 404 ||
    lower.includes('pgrst205') ||
    lower.includes('could not find the table') ||
    (lower.includes('relation') && lower.includes('does not exist'))
  );
}

function buildSupabaseHeaders(
  supabaseAnonKey: string,
  accessToken?: string,
  extra?: Record<string, string>
): Record<string, string> {
  const token = (accessToken || '').trim();
  const bearer = token || (supabaseAnonKey.startsWith('eyJ') ? supabaseAnonKey : '');
  return {
    apikey: supabaseAnonKey,
    ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
    'Content-Type': 'application/json',
    ...extra,
  };
}

/**
 * يستخرج ويملأ جميع الأعمدة الإلزامية (NOT NULL) لكل جدول من payload_json
 * لمنع خطأ HTTP 400 NOT NULL Violation أثناء PUSH نحو Supabase PostgreSQL.
 */
export function buildSupabaseUpsertRow(params: {
  tableName: SyncableTableName;
  parsedPayload: Record<string, unknown>;
  recordId: string;
  globalId: string;
  ownerUserId: string;
  tenantId: string;
  branchId: string;
  nowIso: string;
  trustedMs: number;
}): Record<string, unknown> {
  const { tableName, parsedPayload: p, recordId, globalId, ownerUserId, tenantId, branchId, nowIso, trustedMs } = params;
  const resolvedBranchId = String(p.branchId ?? branchId ?? '');
  const resolvedTenantId = String(p.tenantId ?? tenantId ?? ownerUserId);
  const str = (v: unknown, fb = ''): string => (v === undefined || v === null ? fb : String(v));
  const num = (v: unknown, fb = 0): number => {
    const n = Number(v);
    return Number.isFinite(n) ? n : fb;
  };

  const nonEmpty = (v: unknown, fb: string): string => {
    const s = str(v).trim();
    return s || fb;
  };
  const safePayloadFor = (table: SyncableTableName): Record<string, unknown> => {
    if (table === 'users' || table === 'employees') {
      const { password: _p, pin: _pin, ...rest } = p;
      return rest;
    }
    return p;
  };

  const base: Record<string, unknown> = {
    id: nonEmpty(p.id, recordId),
    global_id: toCanonicalUuid(globalId || nonEmpty(p.id, recordId)),
    tenant_id: resolvedTenantId,
    user_id: ownerUserId,
    branch_id: resolvedBranchId,
    sync_flag: 1,
    created_at: nonEmpty(p.createdAt, nowIso),
    updated_at: nonEmpty(p.updatedAt, nowIso),
    last_sync_time: trustedMs,
    payload_json: safePayloadFor(tableName),
  };

  switch (tableName) {
    case 'users': {
      const cleanPhone = str(p.phone).trim();
      return {
        ...base,
        full_name: nonEmpty(p.fullName || p.username, 'مستخدم'),
        username: nonEmpty(p.username || p.fullName, 'user'),
        country_code: nonEmpty(p.countryCode, '+967'),
        phone: cleanPhone || null,
        email: str(p.email),
        employee_number: str(p.employeeNumber),
        role: nonEmpty(p.role, 'trusted'),
        role_id: str(p.roleId),
        is_active: p.isActive === false ? 0 : 1,
      };
    }
    case 'branches': {
      const joinKey = normalizeBranchJoinKey(str(p.branchJoinKey));
      return {
        ...base,
        branch_id: nonEmpty(p.id, resolvedBranchId || recordId),
        code: nonEmpty(p.code, 'BR-01'),
        branch_prefix: nonEmpty(p.branchPrefix || p.shortPrefix, 'B1'),
        branch_join_key: joinKey || null,
        one_time_join_token: nonEmpty(p.oneTimeJoinToken, '') || null,
        doc_number_range_start: Math.max(1, Math.floor(num(p.docNumberRangeStart, 1000))),
        doc_number_range_end: Math.max(1999, Math.floor(num(p.docNumberRangeEnd, 199999))),
        name: nonEmpty(p.name, 'فرع'),
        address: str(p.address),
        phone: str(p.phone),
        is_main: Boolean(p.isMain),
        is_active: p.isActive !== false,
      };
    }
    case 'warehouses':
      return {
        ...base,
        name: nonEmpty(p.name, 'مخزن'),
        location: str(p.location),
        is_primary: p.isPrimary !== false,
      };
    case 'cashboxes':
      return {
        ...base,
        name: nonEmpty(p.name, 'صندوق'),
        opening_balance: num(p.openingBalance, 0),
        balance: num(p.balance, 0),
        is_primary: p.isPrimary !== false,
      };
    case 'roles':
      return {
        ...base,
        code: nonEmpty(p.code, 'ROLE'),
        name: nonEmpty(p.name, 'دور'),
        base_role: nonEmpty(p.baseRole, 'trusted'),
        permissions: p.permissions && typeof p.permissions === 'object' ? p.permissions : {},
      };
    case 'employees':
      return {
        ...base,
        role_id: str(p.roleId),
        employee_number: nonEmpty(p.employeeNumber || p.code || recordId, '1'),
        full_name: nonEmpty(p.fullName, 'موظف'),
        phone: str(p.phone),
        password_hash: str(p.passwordHash || p.pinHash),
        is_active: p.isActive === false ? 0 : 1,
      };
    case 'customers':
      return {
        ...base,
        code: str(p.code),
        name: nonEmpty(p.name, 'عميل'),
        phone: str(p.phone),
        balance: num(p.balance, 0),
        next_payment_due_date: str(p.nextPaymentDueDate).trim() || null,
      };
    case 'suppliers':
      return {
        ...base,
        code: str(p.code),
        name: nonEmpty(p.name, 'مورد'),
        phone: str(p.phone),
        balance: num(p.balance, 0),
      };
    case 'inventory_items':
      return {
        ...base,
        code: str(p.code),
        name: nonEmpty(p.name, 'صنف'),
        unit: nonEmpty(p.unit, 'وحدة'),
        cost_price: num(p.costPrice, 0),
        sell_price: num(p.sellPrice, 0),
      };
    case 'product_ledger':
      return {
        ...base,
        warehouse_id: str(p.warehouseId),
        item_id: nonEmpty(p.itemId, 'unknown-item'),
        movement_type: nonEmpty(p.movementType, 'sale'),
        reference_number: str(p.referenceNumber),
        qty_in: num(p.qtyIn, 0),
        qty_out: num(p.qtyOut, 0),
        balance_after: num(p.balanceAfter, 0),
      };
    case 'invoices':
      return {
        ...base,
        invoice_number: nonEmpty(p.invoiceNumber, recordId),
        invoice_type: nonEmpty(p.type, 'sale'),
        party_id: str(p.partyId),
        party_name: str(p.partyName),
        net_total: num(p.netTotal, 0),
      };
    case 'returns':
      return {
        ...base,
        invoice_number: nonEmpty(p.invoiceNumber, recordId),
        return_type: nonEmpty(p.type, 'sale_return'),
        party_id: str(p.partyId),
        party_name: str(p.partyName),
        net_total: num(p.netTotal, 0),
      };
    case 'expenses':
      return {
        ...base,
        voucher_number: nonEmpty(p.voucherNumber, recordId),
        voucher_type: nonEmpty(p.type, 'general_expense'),
        amount: num(p.amount, 0),
      };
    case 'stock_transfers':
      return {
        ...base,
        transfer_number: nonEmpty(p.transferNumber, recordId),
        from_branch_id: str(p.fromBranchId || resolvedBranchId),
        to_branch_id: str(p.toBranchId || resolvedBranchId),
        item_id: str(p.itemId),
        quantity: num(p.quantity, 0),
        status: nonEmpty(p.status, 'pending'),
      };
    case 'cash_transfers':
      return {
        ...base,
        transfer_number: nonEmpty(p.transferNumber, recordId),
        from_branch_id: str(p.fromBranchId || resolvedBranchId),
        to_branch_id: str(p.toBranchId || resolvedBranchId),
        from_cashbox_id: str(p.fromCashboxId),
        to_cashbox_id: str(p.toCashboxId),
        amount: num(p.amount, 0),
        status: nonEmpty(p.status, 'pending'),
      };
    case 'transfer_reconciliations':
      return {
        ...base,
        reconciliation_number: nonEmpty(p.reconciliationNumber, recordId),
        transfer_kind: nonEmpty(p.transferKind, 'stock'),
        transfer_id: str(p.transferId),
        expected_value: num(p.expectedValue, 0),
        actual_value: num(p.actualValue, 0),
        discrepancy: num(p.discrepancy, 0),
        status: nonEmpty(p.status, 'reconciled'),
      };
    case 'branch_approvals':
      return {
        ...base,
        target_branch_id: str(p.targetBranchId),
        request_number: nonEmpty(p.requestNumber, recordId),
        request_type: nonEmpty(p.requestType, 'discount_override'),
        reference_id: str(p.referenceId),
        status: nonEmpty(p.status, 'pending'),
      };
    case 'daily_shift_closings':
      return {
        ...base,
        cashbox_id: str(p.cashboxId),
        shift_number: nonEmpty(p.shiftNumber, recordId),
        expected_cash: num(p.expectedCash, 0),
        actual_cash: num(p.actualCash, 0),
        variance: num(p.variance, 0),
        status: nonEmpty(p.status, 'closed'),
      };
    case 'journal_entries':
      return {
        ...base,
        entry_number: nonEmpty(p.entryNumber, recordId),
        entry_date: nonEmpty(p.date, nowIso.slice(0, 10)),
        reference_type: nonEmpty(p.referenceType, 'manual'),
        reference_id: str(p.referenceId),
        description: nonEmpty(p.description, 'قيد يومي'),
        total_debit: num(p.totalDebit, 0),
        total_credit: num(p.totalCredit, 0),
      };
    case 'stock_requests':
      return {
        ...base,
        request_number: nonEmpty(p.requestNumber, recordId),
        requesting_branch_id: nonEmpty(str(p.requestingBranchId) || str(p.toBranchId), resolvedBranchId),
        target_branch_id: nonEmpty(str(p.targetBranchId) || str(p.fromBranchId), resolvedBranchId),
        item_id: str(p.itemId),
        requested_qty: num(p.requestedQty, 0),
        status: nonEmpty(p.status, 'pending_target'),
      };
    case 'regions':
      return {
        ...base,
        code: str(p.code),
        name: nonEmpty(p.name, 'منطقة'),
      };
    case 'customer_groups':
      return {
        ...base,
        code: str(p.code),
        name: nonEmpty(p.name, 'مجموعة عملاء'),
      };
    case 'special_groups':
      return {
        ...base,
        name: nonEmpty(p.name, 'مجموعة خاصة'),
        grace_period_days: p.gracePeriodDays !== undefined && p.gracePeriodDays !== null ? num(p.gracePeriodDays, 0) : null,
        max_debt_limit: p.maxDebtLimit !== undefined && p.maxDebtLimit !== null ? num(p.maxDebtLimit, 0) : null,
      };
    case 'accounts':
      return {
        ...base,
        code: nonEmpty(p.code, '1000'),
        name: nonEmpty(p.name, 'حساب'),
        category: nonEmpty(p.category, 'asset'),
        balance: num(p.balance, 0),
      };
    case 'budgets':
      return {
        ...base,
        account_id: str(p.accountId),
        fiscal_year: Math.floor(num(p.fiscalYear, new Date().getFullYear())),
        planned_amount: num(p.plannedAmount, 0),
      };
    case 'currencies':
      return {
        ...base,
        code: nonEmpty(p.code, 'YER'),
        name: nonEmpty(p.name, 'ريال يمني'),
        rate_to_base: num(p.rateToBase, 1),
        is_base: Boolean(p.isBase),
      };
    case 'warehouse_entries':
      return {
        ...base,
        entry_number: nonEmpty(p.entryNumber, recordId),
        entry_kind: nonEmpty(p.kind, 'main_inbound'),
        status: nonEmpty(p.status, 'posted'),
        total_quantity: num(p.totalQuantity, 0),
        total_value: num(p.totalValue, 0),
      };
    case 'opening_balances':
      return {
        ...base,
        kind: nonEmpty(p.kind, 'customer'),
        entity_id: str(p.entityId),
        entity_name: str(p.entityName),
        amount: num(p.amount, 0),
      };
    case 'quotes':
      return {
        ...base,
        quote_number: nonEmpty(p.quoteNumber, recordId),
        customer_id: str(p.customerId),
        customer_name: str(p.customerName),
        net_total: num(p.netTotal, 0),
        status: nonEmpty(p.status, 'draft'),
      };
    case 'remittances':
      return {
        ...base,
        transfer_number: nonEmpty(p.transferNumber, recordId),
        direction: nonEmpty(p.direction, 'in'),
        company: str(p.company),
        amount: num(p.amount, 0),
        local_amount: num(p.localAmount, 0),
        status: nonEmpty(p.status, 'pending'),
      };
    case 'checks':
      return {
        ...base,
        check_number: nonEmpty(p.checkNumber, recordId),
        direction: nonEmpty(p.direction, 'in'),
        bank_name: str(p.bankName),
        party_name: str(p.partyName),
        amount: num(p.amount, 0),
        status: nonEmpty(p.status, 'pending'),
      };
    case 'customer_transfers':
      return {
        ...base,
        transfer_number: nonEmpty(p.transferNumber, recordId),
        customer_id: str(p.customerId),
        from_branch_id: str(p.fromBranchId),
        to_branch_id: str(p.toBranchId),
        transferred_balance: num(p.transferredBalance, 0),
      };
    case 'attendance_records':
      return {
        ...base,
        employee_id: str(p.employeeId),
        att_date: nonEmpty(p.date, nowIso.slice(0, 10)),
        status: nonEmpty(p.status, 'present'),
        late_minutes: num(p.lateMinutes, 0),
      };
    case 'holidays':
      return {
        ...base,
        holiday_date: nonEmpty(p.date, nowIso.slice(0, 10)),
        name: nonEmpty(p.name, 'عطلة رسمية'),
        kind: nonEmpty(p.kind, 'official'),
      };
    case 'stocktake_reports':
      return {
        ...base,
        report_number: nonEmpty(p.reportNumber, recordId),
        warehouse_id: str(p.warehouseId),
        net_variance_value: num(p.netVarianceValue, 0),
        status: nonEmpty(p.status, 'saved'),
      };
    case 'reminders':
      return {
        ...base,
        title: nonEmpty(p.title, 'تنبيه'),
        due_date: str(p.dueDate),
        priority: nonEmpty(p.priority, 'medium'),
        is_done: Boolean(p.isDone),
      };
    case 'network_partners':
      return {
        ...base,
        network_code: str(p.networkCode),
        partner_name: nonEmpty(p.partnerName, 'شريك'),
        status: nonEmpty(p.status, 'connected'),
      };
    case 'ticker_announcements':
      return {
        ...base,
        title: str(p.title),
        level: nonEmpty(p.level, 'info'),
        is_active: p.isActive !== false,
      };
    case 'message_logs':
      return {
        ...base,
        customer_id: str(p.customerId),
        phone: str(p.phone),
        channel: nonEmpty(p.channel, 'whatsapp'),
      };
    default:
      return base;
  }
}

const REQUIRED_BASE_COLUMNS = ['id', 'global_id', 'tenant_id', 'user_id', 'branch_id'];
const TABLE_ALLOWED_COLUMNS: Partial<Record<SyncableTableName, Set<string>>> = {
  regions: new Set([
    ...REQUIRED_BASE_COLUMNS,
    'sync_flag',
    'created_at',
    'updated_at',
    'last_sync_time',
    'payload_json',
    'code',
    'name',
  ]),
  customer_groups: new Set([
    ...REQUIRED_BASE_COLUMNS,
    'sync_flag',
    'created_at',
    'updated_at',
    'last_sync_time',
    'payload_json',
    'code',
    'name',
  ]),
  accounts: new Set([
    ...REQUIRED_BASE_COLUMNS,
    'sync_flag',
    'created_at',
    'updated_at',
    'last_sync_time',
    'payload_json',
    'code',
    'name',
    'category',
    'balance',
  ]),
};

/**
 * مدقق المخطط قبل الرفع (Pre-Upload Schema Validator):
 * يضمن عدم إرسال أعمدة غير موجودة في قاعدة البيانات السحابية (خاصة regions و customer_groups و accounts)
 * أو قيم null تسبب HTTP 400.
 */
export function validateUpsertRowAgainstSchema(
  tableName: SyncableTableName,
  row: Record<string, unknown>
): Record<string, unknown> {
  const cleaned: Record<string, unknown> = {};
  const allowed = TABLE_ALLOWED_COLUMNS[tableName];
  for (const [k, v] of Object.entries(row)) {
    if (allowed && !allowed.has(k)) continue;
    cleaned[k] = v === undefined ? null : v;
  }
  for (const req of REQUIRED_BASE_COLUMNS) {
    if (cleaned[req] === undefined || cleaned[req] === null) {
      cleaned[req] = '';
    }
  }
  cleaned.global_id = toCanonicalUuid(String(cleaned.global_id || cleaned.id || '').trim());
  if (tableName === 'accounts') {
    if (cleaned.code === undefined || cleaned.code === null || !String(cleaned.code).trim()) {
      cleaned.code = '1000';
    }
    if (cleaned.name === undefined || cleaned.name === null || !String(cleaned.name).trim()) {
      cleaned.name = 'حساب';
    }
    if (cleaned.category === undefined || cleaned.category === null || !String(cleaned.category).trim()) {
      cleaned.category = 'asset';
    }
    const bal = Number(cleaned.balance);
    cleaned.balance = Number.isFinite(bal) ? bal : 0;
  } else if (tableName === 'regions' || tableName === 'customer_groups') {
    if (cleaned.code === undefined || cleaned.code === null) {
      cleaned.code = '';
    }
    if (cleaned.name === undefined || cleaned.name === null || !String(cleaned.name).trim()) {
      cleaned.name = tableName === 'regions' ? 'منطقة' : 'مجموعة عملاء';
    }
  }
  return cleaned;
}

export function translateSupabaseHttpError(
  status: number,
  body?: string,
  tableName?: string
): string {
  const lower = (body || '').toLowerCase();
  const tableLabel =
    (tableName && SYNC_TABLE_LABELS_AR[tableName as SyncableTableName]) || 'السجل السحابي';
  if (lower.includes('email not confirmed')) {
    return 'الحساب السحابي بانتظار تأكيد البريد الإلكتروني في الخدمة السحابية.';
  }
  if (lower.includes('pgrst204') || lower.includes('could not find the')) {
    return `حقل مفقود في قسم (${tableLabel}) بالسحابة — يرجى تحديث هيكل القاعدة السحابية.`;
  }
  if (lower.includes('pgrst205') || lower.includes('does not exist') || status === 404) {
    return `قسم (${tableLabel}) غير مهيأ بعد في السحابة — شغّل إعداد القاعدة السحابية أولاً.`;
  }
  if (lower.includes('23502') || lower.includes('null value in column')) {
    return `حقل إلزامي فارغ أثناء الحفظ في (${tableLabel}) — راجع بيانات السجل.`;
  }
  if (lower.includes('23505') || status === 409) {
    return `تعارض تكرار في المعرّف الفريد داخل (${tableLabel}).`;
  }
  if (status === 401) {
    return 'انتهت جلسة الدخول السحابي أو التوكن غير صالح (401) — أعد ربط الجلسة.';
  }
  if (status === 403 || lower.includes('42501') || lower.includes('row-level security')) {
    return 'تم الرفض بواسطة سياسة العزل RLS (403) — تأكد من تطابق معرّف المالك والفرع مع الجلسة السحابية.';
  }
  if (status === 400 || status === 422) {
    return `رفض الخادم صيغة السجل في (${tableName || 'الجدول'}) (HTTP ${status}).`;
  }
  if (status >= 500) {
    return `عطل مؤقت في الخادم السحابي (HTTP ${status}) — سيتم إعادة المحاولة تلقائياً.`;
  }
  return `خطأ سحابي (HTTP ${status})${body ? `: ${body.slice(0, 70)}` : ''}`;
}

export async function signInWithSupabasePassword(params: {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  email: string;
  password: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; session: CloudAuthSessionInfo } | { ok: false; error: string; status?: number; requiresEmailConfirmation?: boolean }> {
  const cleanUrl = (params.supabaseUrl || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, '');
  const anonKey = (params.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY).trim();
  const fetchFn = params.fetchImpl || (typeof fetch !== 'undefined' ? fetch : undefined);
  if (!fetchFn) return { ok: false, error: 'Fetch غير مدعوم في هذه البيئة.' };

  try {
    const resp = await fetchFn(`${cleanUrl}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: params.email.trim().toLowerCase(),
        password: params.password,
      }),
    });
    const data = (await resp.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      user?: { id?: string; email?: string };
      error_description?: string;
      msg?: string;
    };
    if (!resp.ok || !data.access_token) {
      const rawErr = String(data.error_description || data.msg || '');
      const needsConfirm = rawErr.toLowerCase().includes('email not confirmed');
      return {
        ok: false,
        status: resp.status,
        requiresEmailConfirmation: needsConfirm,
        error: needsConfirm
          ? 'البريد الإلكتروني مسجّل ولكن لم يتم تأكيده بعد. افتح رابط التفعيل في بريدك أو راجع إدارة الحساب السحابي.'
          : rawErr || `فشل المصادقة السحابية (HTTP ${resp.status}).`,
      };
    }
    return {
      ok: true,
      session: {
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
        expiresAt: data.expires_in ? Date.now() + data.expires_in * 1000 : undefined,
        userId: data.user?.id,
        email: data.user?.email,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'تعذّر الاتصال بخادم المصادقة السحابي.',
    };
  }
}

export async function ensureSupabaseAuthSession(params: {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  email: string;
  password: string;
  metadata?: Record<string, unknown>;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; session: CloudAuthSessionInfo } | { ok: false; error: string; requiresEmailConfirmation?: boolean }> {
  const cleanUrl = sanitizeCloudUrl(params.supabaseUrl);
  const anonKey = (params.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY).trim();
  const fetchFn = params.fetchImpl || (typeof fetch !== 'undefined' ? fetch : undefined);
  const cleanEmail = params.email.trim().toLowerCase();
  if (!cleanEmail || !params.password) {
    return { ok: false, error: 'بيانات المصادقة غير مكتملة.' };
  }

  const signInRes = await signInWithSupabasePassword({
    supabaseUrl: cleanUrl,
    supabaseAnonKey: anonKey,
    email: cleanEmail,
    password: params.password,
    fetchImpl: fetchFn,
  });
  if (signInRes.ok) return signInRes;
  if (signInRes.requiresEmailConfirmation) {
    return {
      ok: false,
      error: signInRes.error,
      requiresEmailConfirmation: true,
    };
  }

  if (!fetchFn) return { ok: false, error: signInRes.error };

  try {
    const signupResp = await fetchFn(`${cleanUrl}/auth/v1/signup`, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: cleanEmail,
        password: params.password,
        data: params.metadata || {},
      }),
    });
    const signupData = (await signupResp.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      user?: { id?: string; email?: string; confirmed_at?: string | null };
      msg?: string;
      error_description?: string;
    };
    if (signupResp.ok && signupData.access_token) {
      return {
        ok: true,
        session: {
          accessToken: signupData.access_token,
          refreshToken: signupData.refresh_token,
          expiresAt: signupData.expires_in ? Date.now() + signupData.expires_in * 1000 : undefined,
          userId: signupData.user?.id,
          email: signupData.user?.email || cleanEmail,
        },
      };
    }
    if (signupResp.ok) {
      const retry = await signInWithSupabasePassword({
        supabaseUrl: cleanUrl,
        supabaseAnonKey: anonKey,
        email: cleanEmail,
        password: params.password,
        fetchImpl: fetchFn,
      });
      if (retry.ok) return retry;
      if (retry.requiresEmailConfirmation || (signupData.user && !signupData.user.confirmed_at)) {
        return {
          ok: false,
          requiresEmailConfirmation: true,
          error:
            'تم إنشاء الحساب السحابي لكنه يطلب تأكيد البريد الإلكتروني. فعّل الرابط المرسل لبريدك ثم أعد المحاولة.',
        };
      }
      return { ok: false, error: retry.error };
    }
    const signupErrMsg = signupData.error_description || signupData.msg;
    if (signupErrMsg) {
      return { ok: false, error: translateSupabaseHttpError(signupResp.status, signupErrMsg) };
    }
  } catch {
    // ignore signup fallback errors
  }
  return { ok: false, error: signInRes.error };
}

let inflightTokenRefreshPromise: Promise<{ ok: true; session: CloudAuthSessionInfo } | { ok: false; error: string }> | null = null;

/**
 * طابور تجديد التوكن أحادي الرحلة (Single-Flight Token Refresh Queue):
 * يضمن عدم تداخل أو سباق عدة طلبات 401 لتجديد نفس refresh_token بالتوازي.
 */
export async function refreshSupabaseSession(params: {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  refreshToken: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; session: CloudAuthSessionInfo } | { ok: false; error: string }> {
  if (inflightTokenRefreshPromise) {
    return inflightTokenRefreshPromise;
  }
  const task = (async (): Promise<{ ok: true; session: CloudAuthSessionInfo } | { ok: false; error: string }> => {
    const cleanUrl = (params.supabaseUrl || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, '');
    const anonKey = (params.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY).trim();
    const fetchFn = params.fetchImpl || (typeof fetch !== 'undefined' ? fetch : undefined);
    if (!fetchFn || !params.refreshToken.trim()) {
      return { ok: false, error: 'Refresh token مفقود.' };
    }
    try {
      const resp = await fetchFn(`${cleanUrl}/auth/v1/token?grant_type=refresh_token`, {
        method: 'POST',
        headers: {
          apikey: anonKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ refresh_token: params.refreshToken.trim() }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        user?: { id?: string; email?: string };
        error_description?: string;
      };
      if (!resp.ok || !data.access_token) {
        return {
          ok: false,
          error: data.error_description || `تعذر تجديد جلسة المزامنة (HTTP ${resp.status}).`,
        };
      }
      return {
        ok: true,
        session: {
          accessToken: data.access_token,
          refreshToken: data.refresh_token || params.refreshToken,
          expiresAt: data.expires_in ? Date.now() + data.expires_in * 1000 : undefined,
          userId: data.user?.id,
          email: data.user?.email,
        },
      };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'network_error' };
    }
  })();

  inflightTokenRefreshPromise = task;
  try {
    return await task;
  } finally {
    inflightTokenRefreshPromise = null;
  }
}

export function deriveBranchSyncCredentials(params: {
  branchId: string;
  branchJoinKey: string;
  tenantId?: string;
}): { email: string; password: string } {
  const slug =
    params.branchId
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '')
      .slice(0, 48) || 'branch';
  const cleanJoinKey = normalizeBranchJoinKey(params.branchJoinKey);
  const digest = sha256Hex(
    `ALK-BR-AUTH-V1|${(params.tenantId || '').trim()}|${params.branchId.trim()}|${cleanJoinKey}`
  );
  return {
    email: `branch-${slug}@alkahlani.app`,
    password: `${digest.slice(0, 28)}A1!`,
  };
}

export async function ensureBranchAuthAndLinkSession(params: {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  branchId: string;
  branchJoinKey: string;
  tenantId?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; session: CloudAuthSessionInfo } | { ok: false; error: string }> {
  const cleanUrl = (params.supabaseUrl || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, '');
  const anonKey = (params.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY).trim();
  const fetchFn = params.fetchImpl || (typeof fetch !== 'undefined' ? fetch : undefined);
  const cleanJoinKey = normalizeBranchJoinKey(params.branchJoinKey);
  if (!params.branchId.trim() || !cleanJoinKey) {
    return { ok: false, error: 'بيانات ربط الفرع للمصادقة التلقائية غير مكتملة.' };
  }

  const creds = deriveBranchSyncCredentials({
    branchId: params.branchId,
    branchJoinKey: cleanJoinKey,
    tenantId: params.tenantId,
  });

  const authRes = await ensureSupabaseAuthSession({
    supabaseUrl: cleanUrl,
    supabaseAnonKey: anonKey,
    email: creds.email,
    password: creds.password,
    metadata: {
      role: 'branch_sync',
      branch_id: params.branchId,
      tenant_id: params.tenantId || '',
    },
    fetchImpl: fetchFn,
  });

  if (!authRes.ok) {
    return authRes;
  }

  if (fetchFn && authRes.session.accessToken) {
    try {
      await fetchFn(`${cleanUrl}/rest/v1/rpc/register_branch_auth_account`, {
        method: 'POST',
        headers: buildSupabaseHeaders(anonKey, authRes.session.accessToken),
        body: JSON.stringify({
          p_branch_id: params.branchId,
          p_join_key: cleanJoinKey,
        }),
      });
    } catch {
      // ignore if RPC hasn't been deployed yet; session JWT is still valid
    }
  }

  return authRes;
}

export interface RemoteBranchJoinBundle {
  ok: true;
  tenantId: string;
  userId: string;
  usedOneTime?: boolean;
  company?: {
    companyName?: string;
    phone?: string;
  } | null;
  branch: Branch;
  branches: Branch[];
  warehouses: Warehouse[];
  cashboxes: Cashbox[];
  customers: Customer[];
  items: InventoryItem[];
  roles: RoleDefinition[];
  employees: EmployeeRecord[];
  users: UserAccount[];
  subscription?: Record<string, unknown> | null;
}

export async function verifyBranchJoinKeyRemote(params: {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  joinKey: string;
  fetchImpl?: typeof fetch;
}): Promise<RemoteBranchJoinBundle | { ok: false; error: string; networkError?: boolean }> {
  const cleanUrl = (params.supabaseUrl || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, '');
  const anonKey = (params.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY).trim();
  const cleanKey = normalizeBranchJoinKey(params.joinKey);
  const fetchFn = params.fetchImpl || (typeof fetch !== 'undefined' ? fetch : undefined);

  if (!cleanKey) return { ok: false, error: 'يرجى إدخال رمز الدخول المؤقت أو مفتاح ربط الفرع.' };
  if (!fetchFn) return { ok: false, error: 'الاتصال غير متاح.', networkError: true };

  try {
    const resp = await fetchFn(`${cleanUrl}/rest/v1/rpc/verify_and_join_branch`, {
      method: 'POST',
      headers: buildSupabaseHeaders(anonKey),
      body: JSON.stringify({ p_join_key: cleanKey }),
    });
    const data = (await resp.json().catch(() => null)) as
      | {
          ok?: boolean;
          used_one_time?: boolean;
          error?: string;
          tenant_id?: string;
          user_id?: string;
          company?: { companyName?: string; phone?: string } | null;
          branch?: Branch;
          branches?: Branch[];
          warehouses?: Warehouse[];
          cashboxes?: Cashbox[];
          customers?: Customer[];
          items?: InventoryItem[];
          roles?: RoleDefinition[];
          employees?: EmployeeRecord[];
          users?: UserAccount[];
          subscription?: Record<string, unknown> | null;
          message?: string;
        }
      | null;

    if (!resp.ok || !data) {
      return {
        ok: false,
        error: data?.message || data?.error || `تعذر التحقق من رمز الدخول من السحابة (HTTP ${resp.status}).`,
        networkError: resp.status >= 500,
      };
    }
    if (!data.ok || !data.branch) {
      return {
        ok: false,
        error: data.error || 'الرمز المؤقت أو مفتاح ربط الفرع غير صحيح أو منتهي الصلاحية.',
      };
    }
    return {
      ok: true,
      tenantId: String(data.tenant_id || data.user_id || data.branch.tenantId || ''),
      userId: String(data.user_id || data.branch.userId || ''),
      usedOneTime: Boolean(data.used_one_time),
      company: data.company ?? null,
      branch: data.branch,
      branches: Array.isArray(data.branches) && data.branches.length > 0 ? data.branches : [data.branch],
      warehouses: Array.isArray(data.warehouses) ? data.warehouses : [],
      cashboxes: Array.isArray(data.cashboxes) ? data.cashboxes : [],
      customers: Array.isArray(data.customers) ? data.customers : [],
      items: Array.isArray(data.items) ? data.items : [],
      roles: Array.isArray(data.roles) ? data.roles : [],
      employees: Array.isArray(data.employees) ? data.employees : [],
      users: Array.isArray(data.users) ? data.users : [],
      subscription: data.subscription ?? null,
    };
  } catch (err) {
    return {
      ok: false,
      networkError: true,
      error: err instanceof Error ? err.message : 'تعذر الاتصال بالسحابة للتحقق من رمز دخول الفرع.',
    };
  }
}

export async function fetchRemoteSubscriptions(params: {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  accessToken?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; subscriptions: ClientSubscription[] } | { ok: false; error: string }> {
  const cleanUrl = (params.supabaseUrl || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, '');
  const anonKey = (params.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY).trim();
  const fetchFn = params.fetchImpl || (typeof fetch !== 'undefined' ? fetch : undefined);
  if (!fetchFn) return { ok: false, error: 'fetch unavailable' };

  try {
    const resp = await fetchFn(`${cleanUrl}/rest/v1/subscriptions?order=created_at.desc`, {
      method: 'GET',
      headers: buildSupabaseHeaders(anonKey, params.accessToken),
    });
    if (!resp.ok) {
      return { ok: false, error: `HTTP ${resp.status}` };
    }
    const rows = (await resp.json()) as Array<{
      id: string;
      tenant_id?: string;
      user_id?: string;
      office_name?: string;
      owner_name?: string;
      phone?: string;
      plan?: ClientSubscription['plan'];
      max_branches?: number;
      amount?: number;
      start_date?: string;
      end_date?: string;
      status?: ClientSubscription['status'];
      subscription_mode?: string;
      notes?: string;
      created_at?: string;
      payload_json?: Partial<ClientSubscription>;
    }>;
    const mapped: ClientSubscription[] = rows.map((r) => ({
      id: r.id,
      tenantId: r.tenant_id || r.payload_json?.tenantId,
      licenseKey: r.payload_json?.licenseKey || r.id,
      officeName: r.office_name || r.payload_json?.officeName || '',
      ownerName: r.owner_name || r.payload_json?.ownerName || '',
      phone: r.phone || r.payload_json?.phone || '',
      city: r.payload_json?.city || '',
      plan: (r.plan || r.payload_json?.plan || 'annual') as ClientSubscription['plan'],
      startDate: r.start_date || r.payload_json?.startDate || '',
      endDate: r.end_date || r.payload_json?.endDate || '',
      amount: Number(r.amount ?? r.payload_json?.amount ?? 0),
      isPaid: r.payload_json?.isPaid !== undefined ? Boolean(r.payload_json.isPaid) : true,
      maxBranches: Number(r.max_branches ?? r.payload_json?.maxBranches ?? 3),
      status: (r.status || r.payload_json?.status || 'active') as ClientSubscription['status'],
      syncMode:
        r.subscription_mode === 'drive_only'
          ? 'drive_only'
          : r.subscription_mode === 'cloud_and_drive'
            ? 'cloud'
            : r.payload_json?.syncMode || 'cloud',
      notes: r.notes || r.payload_json?.notes,
      createdAt: r.created_at || r.payload_json?.createdAt || new Date().toISOString(),
    }));
    return { ok: true, subscriptions: mapped };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'network_error' };
  }
}

export async function upsertRemoteSubscription(params: {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  accessToken?: string;
  subscription: ClientSubscription;
  ownerUserId?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; error?: string }> {
  const cleanUrl = (params.supabaseUrl || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, '');
  const anonKey = (params.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY).trim();
  const fetchFn = params.fetchImpl || (typeof fetch !== 'undefined' ? fetch : undefined);
  if (!fetchFn) return { ok: false, error: 'fetch unavailable' };

  const s = params.subscription;
  const tenantId = (s.tenantId || s.id || '').trim();
  if (!tenantId) {
    return { ok: false, error: 'معرّف المشترك مفقود.' };
  }
  const subscriptionMode = s.syncMode === 'drive_only' ? 'drive_only' : 'cloud_and_drive';
  try {
    const rpcResp = await fetchFn(`${cleanUrl}/rest/v1/rpc/admin_upsert_subscription`, {
      method: 'POST',
      headers: buildSupabaseHeaders(anonKey, params.accessToken),
      body: JSON.stringify({
        p_tenant_id: tenantId,
        p_status: s.status || 'active',
        p_plan: s.plan || 'annual',
        p_subscription_mode: subscriptionMode,
        p_end_date: s.endDate || '',
        p_max_branches: Math.max(1, Number(s.maxBranches) || 1),
        p_amount: Number(s.amount) || 0,
        p_notes: s.notes || '',
      }),
    });
    if (!rpcResp.ok) {
      const errBody = await rpcResp.text().catch(() => '');
      return {
        ok: false,
        error: translateSupabaseHttpError(rpcResp.status, errBody, 'subscriptions'),
      };
    }
    const json = (await rpcResp.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (json && json.ok === false) {
      return { ok: false, error: json.error || 'تعذر حفظ الاشتراك على الخادم.' };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'network_error' };
  }
}

export async function deleteRemoteSubscription(params: {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  accessToken?: string;
  id: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; error?: string }> {
  const cleanUrl = (params.supabaseUrl || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, '');
  const anonKey = (params.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY).trim();
  const fetchFn = params.fetchImpl || (typeof fetch !== 'undefined' ? fetch : undefined);
  if (!fetchFn) return { ok: false, error: 'fetch unavailable' };

  try {
    const resp = await fetchFn(
      `${cleanUrl}/rest/v1/subscriptions?id=eq.${encodeURIComponent(params.id)}`,
      {
        method: 'DELETE',
        headers: buildSupabaseHeaders(anonKey, params.accessToken),
      }
    );
    if (!resp.ok) return { ok: false, error: `HTTP ${resp.status}` };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'network_error' };
  }
}

// ============================================================
// Owner Broadcasts / Ads & Platform Overview Stats (Supabase REST + RPC)
// ============================================================

export function filterActiveOwnerAds(
  ads: OwnerBroadcastAd[],
  todayIso: string
): OwnerBroadcastAd[] {
  return [...(ads || [])]
    .filter((ad) => ad.isActive && (!ad.expiresAt || !todayIso || ad.expiresAt >= todayIso))
    .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));
}

export async function fetchOwnerBroadcasts(params: {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  accessToken?: string;
  includeInactive?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; broadcasts: OwnerBroadcastAd[] } | { ok: false; error: string }> {
  const cleanUrl = (params.supabaseUrl || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, '');
  const anonKey = (params.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY).trim();
  const fetchFn = params.fetchImpl || (typeof fetch !== 'undefined' ? fetch : undefined);
  if (!fetchFn) return { ok: false, error: 'fetch unavailable' };

  const filterQ = params.includeInactive ? '' : '&is_active=eq.true';
  try {
    const resp = await fetchFn(
      `${cleanUrl}/rest/v1/owner_broadcasts?order=created_at.desc${filterQ}`,
      {
        method: 'GET',
        headers: buildSupabaseHeaders(anonKey, params.accessToken),
      }
    );
    if (!resp.ok) {
      return { ok: false, error: `HTTP ${resp.status}` };
    }
    const rows = (await resp.json()) as Array<{
      id: string;
      title?: string;
      body?: string;
      level?: string;
      promo_code?: string;
      discount_percent?: number;
      cta_label?: string;
      cta_url?: string;
      expires_at?: string;
      is_active?: boolean;
      created_at?: string;
      updated_at?: string;
    }>;
    const normalizeLevel = (lvl?: string): OwnerBroadcastLevel =>
      lvl === 'promo' || lvl === 'warning' || lvl === 'urgent' ? lvl : 'info';

    const mapped: OwnerBroadcastAd[] = (Array.isArray(rows) ? rows : []).map((r) => ({
      id: r.id,
      title: r.title || '',
      body: r.body || '',
      level: normalizeLevel(r.level),
      promoCode: (r.promo_code || '').trim() || undefined,
      discountPercent: Number(r.discount_percent || 0) > 0 ? Number(r.discount_percent) : undefined,
      ctaLabel: (r.cta_label || '').trim() || undefined,
      ctaUrl: (r.cta_url || '').trim() || undefined,
      expiresAt: (r.expires_at || '').trim() || undefined,
      isActive: r.is_active !== false,
      createdAt: r.created_at || new Date().toISOString(),
      updatedAt: r.updated_at || r.created_at || new Date().toISOString(),
    }));
    return { ok: true, broadcasts: mapped };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'network_error' };
  }
}

export async function upsertOwnerBroadcast(params: {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  accessToken?: string;
  broadcast: OwnerBroadcastAd;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; error?: string }> {
  const cleanUrl = (params.supabaseUrl || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, '');
  const anonKey = (params.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY).trim();
  const fetchFn = params.fetchImpl || (typeof fetch !== 'undefined' ? fetch : undefined);
  if (!fetchFn) return { ok: false, error: 'fetch unavailable' };

  const b = params.broadcast;
  const nowIso = new Date().toISOString();
  const row = {
    id: b.id,
    title: b.title || '',
    body: b.body || '',
    level: b.level || 'info',
    promo_code: b.promoCode || '',
    discount_percent: Math.max(0, Math.min(100, Number(b.discountPercent || 0))),
    cta_label: b.ctaLabel || '',
    cta_url: b.ctaUrl || '',
    expires_at: b.expiresAt || '',
    is_active: b.isActive !== false,
    created_at: b.createdAt || nowIso,
    updated_at: b.updatedAt || nowIso,
  };

  try {
    const resp = await fetchFn(`${cleanUrl}/rest/v1/owner_broadcasts?on_conflict=id`, {
      method: 'POST',
      headers: buildSupabaseHeaders(anonKey, params.accessToken, {
        Prefer: 'resolution=merge-duplicates,return=minimal',
      }),
      body: JSON.stringify([row]),
    });
    if (!resp.ok) {
      const text = await resp.text().catch(() => '');
      return { ok: false, error: `HTTP ${resp.status}${text ? `: ${text.slice(0, 80)}` : ''}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'network_error' };
  }
}

export async function deleteOwnerBroadcastRemote(params: {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  accessToken?: string;
  id: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; error?: string }> {
  const cleanUrl = (params.supabaseUrl || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, '');
  const anonKey = (params.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY).trim();
  const fetchFn = params.fetchImpl || (typeof fetch !== 'undefined' ? fetch : undefined);
  if (!fetchFn) return { ok: false, error: 'fetch unavailable' };

  try {
    const resp = await fetchFn(
      `${cleanUrl}/rest/v1/owner_broadcasts?id=eq.${encodeURIComponent(params.id)}`,
      {
        method: 'DELETE',
        headers: buildSupabaseHeaders(anonKey, params.accessToken),
      }
    );
    if (!resp.ok) return { ok: false, error: `HTTP ${resp.status}` };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'network_error' };
  }
}

export async function fetchPlatformOverviewStats(params: {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  accessToken?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; stats: PlatformOverviewStats } | { ok: false; error: string }> {
  const cleanUrl = (params.supabaseUrl || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, '');
  const anonKey = (params.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY).trim();
  const fetchFn = params.fetchImpl || (typeof fetch !== 'undefined' ? fetch : undefined);
  if (!fetchFn) return { ok: false, error: 'fetch unavailable' };
  if (!params.accessToken) return { ok: false, error: 'جلسة السحابة غير مفعلة بعد.' };

  try {
    const resp = await fetchFn(`${cleanUrl}/rest/v1/rpc/admin_overview_stats`, {
      method: 'POST',
      headers: buildSupabaseHeaders(anonKey, params.accessToken),
      body: JSON.stringify({}),
    });
    if (!resp.ok) {
      return { ok: false, error: `HTTP ${resp.status}` };
    }
    const data = (await resp.json().catch(() => null)) as {
      ok?: boolean;
      error?: string;
      total_subscriptions?: number;
      active_subscriptions?: number;
      trial_subscriptions?: number;
      total_branches?: number;
      total_users?: number;
      active_devices?: number;
      active_broadcasts?: number;
      total_revenue?: number;
      generated_at?: string;
    } | null;

    if (!data || !data.ok) {
      return { ok: false, error: data?.error || 'تعذر جلب إحصائيات المنصة من السحابة.' };
    }

    return {
      ok: true,
      stats: {
        totalSubscriptions: Number(data.total_subscriptions || 0),
        activeSubscriptions: Number(data.active_subscriptions || 0),
        trialSubscriptions: Number(data.trial_subscriptions || 0),
        totalBranches: Number(data.total_branches || 0),
        totalUsers: Number(data.total_users || 0),
        activeDevices: Number(data.active_devices || 0),
        activeBroadcasts: Number(data.active_broadcasts || 0),
        totalRevenue: Number(data.total_revenue || 0),
        generatedAt: data.generated_at || new Date().toISOString(),
      },
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'network_error' };
  }
}

function getCollectionKeyForTable(tableName: SyncableTableName): keyof AppState | null {
  switch (tableName) {
    case 'users':
      return 'users';
    case 'branches':
      return 'branches';
    case 'warehouses':
      return 'warehouses';
    case 'cashboxes':
      return 'cashboxes';
    case 'employees':
      return 'employees';
    case 'roles':
      return 'roles';
    case 'regions':
      return 'regions';
    case 'customer_groups':
      return 'customerGroups';
    case 'special_groups':
      return 'specialGroups';
    case 'accounts':
      return 'accounts';
    case 'budgets':
      return 'budgets';
    case 'currencies':
      return 'currencies';
    case 'invoices':
    case 'returns':
      return 'invoices';
    case 'quotes':
      return 'quotes';
    case 'customers':
      return 'customers';
    case 'suppliers':
      return 'suppliers';
    case 'inventory_items':
      return 'items';
    case 'product_ledger':
      return 'productLedger';
    case 'warehouse_entries':
      return 'warehouseEntries';
    case 'opening_balances':
      return 'openingBalances';
    case 'expenses':
      return 'vouchers';
    case 'remittances':
      return 'remittances';
    case 'checks':
      return 'checks';
    case 'cash_transfers':
      return 'cashTransfers';
    case 'stock_transfers':
      return 'stockTransfers';
    case 'customer_transfers':
      return 'customerTransfers';
    case 'daily_shift_closings':
      return 'dailyShiftClosings';
    case 'transfer_reconciliations':
      return 'transferReconciliations';
    case 'branch_approvals':
      return 'branchApprovals';
    case 'journal_entries':
      return 'journalEntries';
    case 'stock_requests':
      return 'stockRequests';
    case 'attendance_records':
      return 'attendanceRecords';
    case 'holidays':
      return 'holidays';
    case 'stocktake_reports':
      return 'stocktakeReports';
    case 'reminders':
      return 'reminders';
    case 'network_partners':
      return 'networkPartners';
    case 'ticker_announcements':
      return 'tickerAnnouncements';
    case 'message_logs':
      return 'messageLogs';
    default:
      return null;
  }
}

export interface SyncPreFlightCheckItem {
  id: 'connectivity' | 'config' | 'auth_session' | 'tenant_uuid' | 'remote_schema';
  label: string;
  ok: boolean;
  detail: string;
}

export interface SyncPreFlightReport {
  ok: boolean;
  checkedAtIso: string;
  checks: SyncPreFlightCheckItem[];
}

export async function runCloudSyncPreFlight(params: {
  state: AppState;
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  accessToken?: string;
  isOnline?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<SyncPreFlightReport> {
  const checkedAtIso = getTrustedIsoTimestamp();
  const syncCfg = params.state.settings.syncConfig;
  const supabaseUrl = sanitizeCloudUrl(params.supabaseUrl || syncCfg?.supabaseUrl);
  const supabaseAnonKey = (params.supabaseAnonKey || syncCfg?.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY).trim();
  const token = (params.accessToken || syncCfg?.supabaseAccessToken || '').trim();
  const ownerUserId = resolveOwnerUserId(params.state);
  const tenantId = resolveTenantId(params.state);
  const navOnline = params.isOnline ?? (typeof navigator !== 'undefined' ? navigator.onLine !== false : true);
  const fetchFn = params.fetchImpl || (typeof fetch !== 'undefined' ? fetch : undefined);

  const checks: SyncPreFlightCheckItem[] = [];

  // 1. Config format
  const validConfig = /^https?:\/\/.+/.test(supabaseUrl) && supabaseAnonKey.length >= 16;
  checks.push({
    id: 'config',
    label: 'إعدادات المشروع والمفتاح العام',
    ok: validConfig,
    detail: validConfig
      ? 'إعدادات المزامنة السحابية والمفتاح العام مكتملة وجاهزة.'
      : 'إعدادات المزامنة السحابية غير مكتملة.',
  });

  // 2. Connectivity probe
  let reachable = false;
  if (navOnline && validConfig && fetchFn) {
    try {
      const probeResp = await fetchFn(`${supabaseUrl}/auth/v1/settings`, {
        method: 'GET',
        headers: { apikey: supabaseAnonKey },
      });
      reachable = probeResp.status < 500;
    } catch {
      reachable = false;
    }
  }
  checks.push({
    id: 'connectivity',
    label: 'الاتصال الفعلي بخادم المزامنة السحابية',
    ok: navOnline && reachable,
    detail: !navOnline
      ? 'الجهاز في وضع عدم الاتصال (Offline).'
      : reachable
        ? 'خادم المزامنة السحابية يستجيب بنجاح.'
        : 'تعذر الوصول إلى خادم المزامنة السحابية (تأكد من الإنترنت أو الجدار الناري).',
  });

  // 3. Cloud Account Auth Session
  const expMs = syncCfg?.supabaseTokenExpiresAt;
  const isExpired = typeof expMs === 'number' && expMs > 0 && expMs < Date.now() - 10000;
  checks.push({
    id: 'auth_session',
    label: 'توثيق جلسة الحساب السحابي',
    ok: Boolean(token) && !isExpired,
    detail: !token
      ? 'بانتظار ربط البريد وكلمة المرور لمرة واحدة لتفعيل المزامنة الصامتة.'
      : isExpired
        ? 'سيتم تجديد الجلسة تلقائياً في الخلفية عند توفر الإنترنت.'
        : 'متصل وموثّق تلقائياً.',
  });

  // 4. Tenant / Owner alignment
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const hasRealUuid = uuidRegex.test(ownerUserId) && uuidRegex.test(tenantId);
  checks.push({
    id: 'tenant_uuid',
    label: 'تطابق حساب المالك والمؤسسة',
    ok: hasRealUuid,
    detail: hasRealUuid
      ? 'معرّفات المؤسسة والفرع متطابقة ومربوطة بنجاح.'
      : 'المعرّف المحلي مؤقت — اربط الحساب السحابي لمرة واحدة لتحديث الربط تلقائياً.',
  });

  // 5. Remote SQL Schema Health
  let schemaOk = false;
  let schemaDetail = 'تعذر فحص جداول SQL عن بُعد لعدم توفر اتصال.';
  if (navOnline && reachable && fetchFn) {
    try {
      const rpcResp = await fetchFn(`${supabaseUrl}/rest/v1/rpc/check_sync_schema_health`, {
        method: 'POST',
        headers: buildSupabaseHeaders(supabaseAnonKey, token),
        body: JSON.stringify({}),
      });
      if (rpcResp.ok) {
        schemaOk = true;
        schemaDetail = 'جميع الجداول والأعمدة الحديثة منشأة وجاهزة في السحابة.';
      } else {
        // Fallback probe of critical updated columns
        const colResp = await fetchFn(
          `${supabaseUrl}/rest/v1/journal_entries?select=description&limit=1`,
          { method: 'GET', headers: buildSupabaseHeaders(supabaseAnonKey, token) }
        );
        const srResp = await fetchFn(
          `${supabaseUrl}/rest/v1/stock_requests?select=requesting_branch_id&limit=1`,
          { method: 'GET', headers: buildSupabaseHeaders(supabaseAnonKey, token) }
        );
        if (colResp.status < 400 && srResp.status < 400) {
          schemaOk = true;
          schemaDetail = 'الجداول الأساسية متاحة وتدعم الأعمدة الحديثة.';
        } else {
          schemaDetail =
            'يلزم تحديث بنية قاعدة البيانات السحابية لإضافة الجداول والأعمدة المحدّثة.';
        }
      }
    } catch {
      schemaDetail = 'تعذر التحقق من بنية الجداول السحابية.';
    }
  }
  checks.push({
    id: 'remote_schema',
    label: 'جاهزية جداول SQL وسياسات RLS',
    ok: schemaOk,
    detail: schemaDetail,
  });

  return {
    ok: checks.every((c) => c.ok),
    checkedAtIso,
    checks,
  };
}

export async function runCloudSyncAll(params: {
  state: AppState;
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  accessToken?: string;
  onRefreshToken?: () => Promise<CloudAuthSessionInfo | null>;
  isOnline?: boolean;
  syncDirection?: SyncDirection;
  conflictPolicy?: SyncConflictPolicy;
  fullRepull?: boolean;
  fetchImpl?: typeof fetch;
  nowMs?: number;
}): Promise<CloudSyncResult> {
  if (isSyncLockBusy()) {
    return {
      ok: false,
      mode: 'locked_busy',
      pushedCount: 0,
      deletedCount: 0,
      pulledCount: 0,
      remainingOutboxCount: (params.state.syncOutbox || []).filter((e) => e.status !== 'synced').length,
      syncedAtIso: getTrustedIsoTimestamp(),
      message: 'هناك عملية مزامنة جارية حالياً — يتم انتظار انتهائها لمنع التداخل.',
      nextState: params.state,
    };
  }

  return runWithSyncLock(async () => {
    const trustedMs = params.nowMs ?? getTrustedEpochMs();
    const nowIso = new Date(trustedMs).toISOString();
    const syncCfg = params.state.settings.syncConfig;
    const supabaseUrl = sanitizeCloudUrl(params.supabaseUrl || syncCfg?.supabaseUrl);
    const supabaseAnonKey = (
      params.supabaseAnonKey ||
      syncCfg?.supabaseAnonKey ||
      DEFAULT_SUPABASE_PUBLISHABLE_KEY
    ).trim();
    const ownerUserId = resolveOwnerUserId(params.state);
    const tenantId = resolveTenantId(params.state);
    const outbox = [...(params.state.syncOutbox || [])];
    const pendingEntries = outbox.filter((e) => e.status === 'pending' || e.status === 'failed');

    const navigatorOnline =
      params.isOnline ?? (typeof navigator !== 'undefined' ? navigator.onLine !== false : true);
    const fetchFn = params.fetchImpl || (typeof fetch !== 'undefined' ? fetch : undefined);

    if (!navigatorOnline || !supabaseUrl || !supabaseAnonKey || !fetchFn) {
      const reason = !navigatorOnline
        ? 'الجهاز غير متصل بالإنترنت — تم الاحتفاظ بكافة العمليات محلياً في جدول المزامنة.'
        : 'وضع الأوفلاين المحلي نشط — أكمل إعدادات المزامنة السحابية لتفعيل الرفع السحابي.';
      return {
        ok: true,
        mode: 'offline_queued',
        pushedCount: 0,
        deletedCount: 0,
        pulledCount: 0,
        remainingOutboxCount: pendingEntries.length,
        syncedAtIso: nowIso,
        message: reason,
        nextState: params.state,
      };
    }

    let currentAccessToken = (params.accessToken || syncCfg?.supabaseAccessToken || '').trim();
    let refreshedAuth: CloudAuthSessionInfo | undefined;
    let refreshAttempted = false;

    const getHeaders = (extra?: Record<string, string>) =>
      buildSupabaseHeaders(supabaseAnonKey, currentAccessToken, extra);

    const fetchWithAutoRefresh = async (url: string, init: RequestInit): Promise<Response> => {
      const resp = await fetchFn(url, {
        ...init,
        headers: getHeaders(init.headers as Record<string, string> | undefined),
      });
      if (resp.status === 401 && !refreshAttempted && params.onRefreshToken) {
        refreshAttempted = true;
        const renewed = await params.onRefreshToken();
        if (renewed?.accessToken) {
          currentAccessToken = renewed.accessToken;
          refreshedAuth = renewed;
          return fetchFn(url, {
            ...init,
            headers: getHeaders(init.headers as Record<string, string> | undefined),
          });
        }
      }
      return resp;
    };

    let pushedCount = 0;
    let deletedCount = 0;
    let pulledCount = 0;
    const confirmedGlobalIds = new Set<string>();
    const failedOutboxUpdates: Record<string, { retryCount: number; lastError: string; updatedAt: string }> = {};
    const pulledRecords: CloudSyncPulledRecord[] = [];
    const errorNotes: string[] = [];

    const effectiveDirection: SyncDirection =
      params.syncDirection ?? syncCfg?.syncDirection ?? 'both';
    const effectiveConflictPolicy: SyncConflictPolicy =
      params.conflictPolicy ?? syncCfg?.conflictPolicy ?? 'latest_wins';

    if (params.fullRepull) {
      resetUnavailableOptionalRemoteTables();
    }

    // 1. PUSH PHASE (Outbox: INSERT / UPDATE / DELETE with auto-strip of missing optional columns & circuit breaker)
    if (effectiveDirection !== 'pull_only') {
      const brokenTableErrors = new Map<string, string>();
      const protectedCols = new Set([...REQUIRED_BASE_COLUMNS, 'payload_json']);

      for (const entry of pendingEntries) {
        const cachedFatal = brokenTableErrors.get(entry.tableName);
        if (cachedFatal) {
          entry.status = 'failed';
          entry.retryCount += 1;
          entry.lastError = cachedFatal;
          failedOutboxUpdates[entry.globalId] = {
            retryCount: entry.retryCount,
            lastError: cachedFatal,
            updatedAt: nowIso,
          };
          continue;
        }
        try {
          if (entry.operation === 'DELETE') {
            // Soft-delete (sync_flag = 2) with single id filter (never duplicate PostgREST `or=` params)
            // so other devices receive the tombstone instead of re-uploading the deleted row.
            const scopedFilter =
              tenantId && tenantId !== ownerUserId
                ? `&tenant_id=eq.${encodeURIComponent(tenantId)}`
                : `&user_id=eq.${encodeURIComponent(ownerUserId)}`;
            const resp = await fetchWithAutoRefresh(
              `${supabaseUrl}/rest/v1/${entry.tableName}?id=eq.${encodeURIComponent(entry.recordId)}${scopedFilter}`,
              {
                method: 'PATCH',
                headers: {
                  Prefer: 'return=minimal',
                },
                body: JSON.stringify({
                  sync_flag: 2,
                  updated_at: nowIso,
                  last_sync_time: trustedMs,
                }),
              }
            );
            if (resp.ok) {
              deletedCount++;
              confirmedGlobalIds.add(entry.globalId);
              entry.status = 'synced';
              entry.updatedAt = nowIso;
            } else {
              const errBody = await resp.text().catch(() => '');
              const arabicErr = translateSupabaseHttpError(resp.status, errBody, entry.tableName);
              if (isFatalTableMissingError(resp.status, errBody)) {
                brokenTableErrors.set(entry.tableName, arabicErr);
              }
              entry.status = 'failed';
              entry.retryCount += 1;
              entry.lastError = arabicErr;
              failedOutboxUpdates[entry.globalId] = {
                retryCount: entry.retryCount,
                lastError: arabicErr,
                updatedAt: nowIso,
              };
              errorNotes.push(`${entry.tableName}: ${arabicErr}`);
            }
          } else {
            const parsedPayload = JSON.parse(entry.payloadJson) as Record<string, unknown>;
            const rawRowPayload = buildSupabaseUpsertRow({
              tableName: entry.tableName as SyncableTableName,
              parsedPayload,
              recordId: entry.recordId,
              globalId: entry.globalId,
              ownerUserId,
              tenantId,
              branchId: entry.branchId || String(parsedPayload.branchId || ''),
              nowIso,
              trustedMs,
            });
            const rowPayload = {
              ...validateUpsertRowAgainstSchema(
                entry.tableName as SyncableTableName,
                rawRowPayload
              ),
            };
            const cachedMissing = remoteMissingColumnsByTable.get(entry.tableName);
            if (cachedMissing) {
              for (const col of cachedMissing) {
                if (!protectedCols.has(col)) delete rowPayload[col];
              }
            }

            let resp: Response | null = null;
            let lastErrBody = '';
            for (let attempt = 0; attempt < 8; attempt++) {
              resp = await fetchWithAutoRefresh(
                `${supabaseUrl}/rest/v1/${entry.tableName}?on_conflict=id`,
                {
                  method: 'POST',
                  headers: {
                    Prefer: 'resolution=merge-duplicates,return=minimal',
                    ...(entry.idempotencyKey ? { 'X-Idempotency-Key': entry.idempotencyKey } : {}),
                  },
                  body: JSON.stringify([rowPayload]),
                }
              );
              if (resp.ok) break;
              lastErrBody = await resp.text().catch(() => '');
              if (resp.status === 400 || resp.status === 404) {
                const missingCol = extractMissingColumnFromPostgrestError(lastErrBody);
                if (
                  missingCol &&
                  !protectedCols.has(missingCol) &&
                  Object.prototype.hasOwnProperty.call(rowPayload, missingCol)
                ) {
                  let colSet = remoteMissingColumnsByTable.get(entry.tableName);
                  if (!colSet) {
                    colSet = new Set<string>();
                    remoteMissingColumnsByTable.set(entry.tableName, colSet);
                  }
                  colSet.add(missingCol);
                  delete rowPayload[missingCol];
                  continue;
                }
              }
              break;
            }

            if (resp && resp.ok) {
              pushedCount++;
              confirmedGlobalIds.add(entry.globalId);
              entry.status = 'synced';
              entry.updatedAt = nowIso;
            } else {
              const status = resp ? resp.status : 0;
              const arabicErr = translateSupabaseHttpError(status, lastErrBody, entry.tableName);
              const missingCol = extractMissingColumnFromPostgrestError(lastErrBody);
              if (isFatalTableMissingError(status, lastErrBody) || (missingCol && protectedCols.has(missingCol))) {
                brokenTableErrors.set(entry.tableName, arabicErr);
              }
              entry.status = 'failed';
              entry.retryCount += 1;
              entry.lastError = arabicErr;
              failedOutboxUpdates[entry.globalId] = {
                retryCount: entry.retryCount,
                lastError: arabicErr,
                updatedAt: nowIso,
              };
              errorNotes.push(`${entry.tableName}: ${arabicErr}`);
            }
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'خطأ شبكة';
          entry.status = 'failed';
          entry.retryCount += 1;
          entry.lastError = msg;
          failedOutboxUpdates[entry.globalId] = {
            retryCount: entry.retryCount,
            lastError: msg,
            updatedAt: nowIso,
          };
          errorNotes.push(`${entry.tableName}: ${msg}`);
        }
      }
    }

    // 2. PULL PHASE (Differential fetch by tenant_id / user_id & updated_at > last_sync_time)
    const watermarks = params.fullRepull
      ? {}
      : { ...(syncCfg?.tableSyncWatermarks || {}) };
    let workingState: AppState = {
      ...params.state,
      syncOutbox: outbox.filter((e) => e.status !== 'synced'),
    };

    const pullTables: SyncableTableName[] = [...SYNCABLE_TABLE_NAMES];

    if (effectiveDirection !== 'push_only') {
      for (const table of pullTables) {
        const colKey = getCollectionKeyForTable(table);
        if (!colKey) continue;
        const prevWm = params.fullRepull ? 0 : watermarks[table] || syncCfg?.lastOnlinePullAt || 0;
        const sinceIso = new Date(Math.max(0, prevWm)).toISOString();
        const scopeFilter =
          tenantId && tenantId !== ownerUserId
            ? `or=(tenant_id.eq.${encodeURIComponent(tenantId)},user_id.eq.${encodeURIComponent(ownerUserId)})`
            : `user_id=eq.${encodeURIComponent(ownerUserId)}`;
        try {
          const PAGE_SIZE = params.fullRepull ? 1000 : 250;
          const MAX_PAGES = params.fullRepull ? 50 : 20;
          const rows: Array<{
            global_id?: string;
            sync_flag?: number;
            updated_at?: string;
            payload_json?: Record<string, unknown>;
          }> = [];
          let firstOk = false;
          let lastRespHeaders: Headers | undefined;
          let fetchFailed = false;

          for (let page = 0; page < MAX_PAGES; page++) {
            const offset = page * PAGE_SIZE;
            const resp = await fetchWithAutoRefresh(
              `${supabaseUrl}/rest/v1/${table}?${scopeFilter}&updated_at=gt.${encodeURIComponent(sinceIso)}&order=updated_at.asc,id.asc&limit=${PAGE_SIZE}&offset=${offset}`,
              { method: 'GET' }
            );
            if (!resp.ok) {
              if (resp.status !== 404) {
                const errBody = await resp.text().catch(() => '');
                errorNotes.push(`${table}: ${translateSupabaseHttpError(resp.status, errBody, table)}`);
              }
              fetchFailed = page === 0;
              break;
            }
            firstOk = true;
            lastRespHeaders = resp.headers;
            const pageRows = (await resp.json()) as Array<{
              global_id?: string;
              sync_flag?: number;
              updated_at?: string;
              payload_json?: Record<string, unknown>;
            }>;
            if (!Array.isArray(pageRows) || pageRows.length === 0) break;
            rows.push(...pageRows);
            if (pageRows.length < PAGE_SIZE) break;
          }

          if (fetchFailed || !firstOk) continue;

          if (rows.length === 0) {
            // Clock-skew guard: never advance watermark past server clock or current client clock minus 5s buffer
            const serverDateHdr = lastRespHeaders?.get?.('date');
            const serverClockMs = serverDateHdr ? Date.parse(serverDateHdr) : NaN;
            const referenceNow = Number.isFinite(serverClockMs)
              ? Math.min(trustedMs, serverClockMs)
              : trustedMs;
            const safeEmptyWm = Math.max(0, referenceNow - 5000);
            if (safeEmptyWm > prevWm) {
              watermarks[table] = safeEmptyWm;
            }
            continue;
          }

          const seenRowKeys = new Set<string>();
          const currentArr = [...((workingState[colKey] as unknown as Array<Record<string, unknown>>) || [])];
          let maxServerUpdatedMs = prevWm;
          for (const r of rows) {
            const payload = r.payload_json;
            if (!payload || typeof payload !== 'object') continue;
            const gid = String(r.global_id || payload.globalId || '');
            const dedupKey = gid || String(payload.id || '');
            if (dedupKey) {
              if (seenRowKeys.has(dedupKey)) continue;
              seenRowKeys.add(dedupKey);
            }
            const incomingUpdated = String(r.updated_at || payload.updatedAt || nowIso);
            const parsedRowMs = Date.parse(incomingUpdated);
            if (Number.isFinite(parsedRowMs) && parsedRowMs > maxServerUpdatedMs) {
              maxServerUpdatedMs = parsedRowMs;
            }
            pulledRecords.push({
              tableName: table,
              collectionKey: colKey,
              globalId: gid,
              isDeleted: r.sync_flag === 2,
              updatedAt: incomingUpdated,
              payload,
            });
            const idx = currentArr.findIndex(
              (item) => (gid && item.globalId === gid) || item.id === payload.id
            );
            if (r.sync_flag === 2) {
              if (idx >= 0) {
                const localUpdated = String(currentArr[idx].updatedAt || '');
                // Never let an older tombstone erase a newer local modification.
                if (!localUpdated || incomingUpdated >= localUpdated) {
                  currentArr.splice(idx, 1);
                  pulledCount++;
                }
              }
              continue;
            }
            if (idx >= 0) {
              const localUpdated = String(currentArr[idx].updatedAt || '');
              const shouldApplyIncoming =
                effectiveConflictPolicy === 'server_wins'
                  ? true
                  : effectiveConflictPolicy === 'client_wins'
                    ? false
                    : !localUpdated || incomingUpdated > localUpdated;
              if (shouldApplyIncoming) {
                const preservedPassword =
                  table === 'users'
                    ? {
                        ...(!payload.password && currentArr[idx].password
                          ? { password: currentArr[idx].password }
                          : {}),
                        ...(!payload.passwordHash && currentArr[idx].passwordHash
                          ? { passwordHash: currentArr[idx].passwordHash }
                          : {}),
                      }
                    : {};
                currentArr[idx] = {
                  ...currentArr[idx],
                  ...payload,
                  ...preservedPassword,
                  globalId: gid || currentArr[idx].globalId,
                  syncFlag: 1,
                  isSynced: true,
                  lastSyncTime: trustedMs,
                  updatedAt: incomingUpdated,
                };
                pulledCount++;
              }
            } else {
              currentArr.unshift({
                ...payload,
                globalId: gid || generateUuid(),
                syncFlag: 1,
                isSynced: true,
                lastSyncTime: trustedMs,
                updatedAt: incomingUpdated,
              });
              pulledCount++;
            }
          }
          workingState = {
            ...workingState,
            [colKey]: currentArr,
          };
          watermarks[table] = maxServerUpdatedMs;
        } catch {
          // non-fatal network glitch on single table pull
        }
      }
    }

    // Update sync_flag = 1 on pushed local entities
    if (confirmedGlobalIds.size > 0) {
      const markConfirmed = <T extends { globalId?: string; syncFlag?: SyncFlag; lastSyncTime?: number }>(
        arr: T[] | undefined
      ): T[] | undefined =>
        arr?.map((row) =>
          row.globalId && confirmedGlobalIds.has(row.globalId)
            ? { ...row, syncFlag: 1 as SyncFlag, lastSyncTime: trustedMs }
            : row
        );

      const markRawConfirmed = <T>(arr: T[] | undefined): T[] | undefined =>
        arr?.map((row) => {
          const rec = row as Record<string, unknown>;
          return rec.globalId && confirmedGlobalIds.has(String(rec.globalId))
            ? ({ ...rec, syncFlag: 1, lastSyncTime: trustedMs } as T)
            : row;
        });

      workingState = {
        ...workingState,
        branches: markConfirmed(workingState.branches) || workingState.branches,
        warehouses: markConfirmed(workingState.warehouses) || workingState.warehouses,
        cashboxes: markConfirmed(workingState.cashboxes) || workingState.cashboxes,
        users: markConfirmed(workingState.users) || workingState.users,
        employees: markConfirmed(workingState.employees) || workingState.employees,
        roles: markConfirmed(workingState.roles),
        regions: markRawConfirmed(workingState.regions) || workingState.regions,
        customerGroups: markRawConfirmed(workingState.customerGroups) || workingState.customerGroups,
        specialGroups: markRawConfirmed(workingState.specialGroups) || workingState.specialGroups,
        accounts: markRawConfirmed(workingState.accounts) || workingState.accounts,
        budgets: markRawConfirmed(workingState.budgets) || workingState.budgets,
        currencies: markRawConfirmed(workingState.currencies) || workingState.currencies,
        customers: markConfirmed(workingState.customers) || workingState.customers,
        suppliers: markConfirmed(workingState.suppliers) || workingState.suppliers,
        items: markConfirmed(workingState.items) || workingState.items,
        invoices: markConfirmed(workingState.invoices) || workingState.invoices,
        quotes: markRawConfirmed(workingState.quotes) || workingState.quotes,
        vouchers: markConfirmed(workingState.vouchers) || workingState.vouchers,
        remittances: markRawConfirmed(workingState.remittances) || workingState.remittances,
        checks: markRawConfirmed(workingState.checks) || workingState.checks,
        stockTransfers: markConfirmed(workingState.stockTransfers) || workingState.stockTransfers,
        customerTransfers: markRawConfirmed(workingState.customerTransfers) || workingState.customerTransfers,
        cashTransfers: markConfirmed(workingState.cashTransfers),
        transferReconciliations: markConfirmed(workingState.transferReconciliations),
        branchApprovals: markConfirmed(workingState.branchApprovals),
        dailyShiftClosings: markConfirmed(workingState.dailyShiftClosings),
        productLedger: markConfirmed(workingState.productLedger),
        warehouseEntries: markRawConfirmed(workingState.warehouseEntries) || workingState.warehouseEntries,
        openingBalances: markRawConfirmed(workingState.openingBalances) || workingState.openingBalances,
        journalEntries: markConfirmed(workingState.journalEntries),
        stockRequests: markConfirmed(workingState.stockRequests),
        attendanceRecords: markRawConfirmed(workingState.attendanceRecords),
        holidays: markRawConfirmed(workingState.holidays),
        stocktakeReports: markRawConfirmed(workingState.stocktakeReports),
        reminders: markRawConfirmed(workingState.reminders) || workingState.reminders,
        networkPartners: markRawConfirmed(workingState.networkPartners) || workingState.networkPartners,
        tickerAnnouncements: markRawConfirmed(workingState.tickerAnnouncements) || workingState.tickerAnnouncements,
        messageLogs: markRawConfirmed(workingState.messageLogs) || workingState.messageLogs,
      };
    }

    workingState = {
      ...workingState,
      settings: {
        ...workingState.settings,
        syncConfig: {
          ...(workingState.settings.syncConfig || {
            orgId: 'ORG-ALK-2026-MAIN',
            orgSyncEmail: '',
            deviceRole: 'hq_admin',
            lateEditMergePolicy: 'freeze_for_review',
          }),
          supabaseUrl,
          supabaseAnonKey,
          ...(refreshedAuth
            ? {
                supabaseAccessToken: refreshedAuth.accessToken,
                supabaseRefreshToken: refreshedAuth.refreshToken,
                supabaseTokenExpiresAt: refreshedAuth.expiresAt,
              }
            : {}),
          lastSyncAt: nowIso,
          lastOnlinePushAt: pushedCount + deletedCount > 0 ? trustedMs : syncCfg?.lastOnlinePushAt,
          lastOnlinePullAt: effectiveDirection !== 'push_only' ? trustedMs : syncCfg?.lastOnlinePullAt,
          tableSyncWatermarks: watermarks,
        },
      },
    };

    const remainingOutboxCount = (workingState.syncOutbox || []).filter(
      (e) => e.status !== 'synced'
    ).length;

    return {
      ok: errorNotes.length === 0,
      mode: errorNotes.length === 0 ? 'synced' : 'error',
      pushedCount,
      deletedCount,
      pulledCount,
      remainingOutboxCount,
      syncedAtIso: nowIso,
      message:
        errorNotes.length === 0
          ? `تمت المزامنة السحابية بنجاح: رُفع ${pushedCount}، حُذف ${deletedCount}، وسُحب ${pulledCount} سجل.`
          : `انتهت المزامنة مع تنبيهات: (${errorNotes.slice(0, 2).join(' | ')})`,
      nextState: workingState,
      refreshedAuth,
      confirmedGlobalIds: Array.from(confirmedGlobalIds),
      failedOutboxUpdates,
      pulledRecords,
      updatedWatermarks: watermarks,
    };
  });
}

/**
 * يدمج نتائج المزامنة السحابية على أحدث حالة محلية (`prev`) بأمان
 * بحيث لا تضيع أي سجلات أو فروع أُنشئت محلياً أثناء فترة انتظار الشبكة.
 */
export function mergeCloudSyncOutcomeIntoLatestState(
  latestState: AppState,
  outcome: CloudSyncResult
): AppState {
  if (outcome.mode === 'offline_queued' || outcome.mode === 'locked_busy') {
    return latestState;
  }

  const confirmedSet = new Set(outcome.confirmedGlobalIds || []);
  const failedUpdates = outcome.failedOutboxUpdates || {};
  const syncedMs = Date.parse(outcome.syncedAtIso) || getTrustedEpochMs();
  const outcomeTs = outcome.syncedAtIso;
  const conflictPolicy: SyncConflictPolicy =
    latestState.settings.syncConfig?.conflictPolicy || 'latest_wins';

  // 1. Prune only confirmed outbox entries matching their synced snapshot timestamp
  //    or update retry metadata on failed snapshot entries; preserve newer local entries intact.
  const nextOutbox = (latestState.syncOutbox || []).flatMap((entry) => {
    if (confirmedSet.has(entry.globalId) && entry.updatedAt <= outcomeTs) {
      return [];
    }
    const fail = failedUpdates[entry.globalId];
    if (fail && entry.updatedAt <= outcomeTs) {
      return [
        {
          ...entry,
          status: 'failed' as const,
          retryCount: fail.retryCount,
          lastError: fail.lastError,
          updatedAt: fail.updatedAt,
        },
      ];
    }
    return [entry];
  });

  // 2. Apply pulled records incrementally onto latestState collections without replacing newer local rows
  let mergedState: AppState = {
    ...latestState,
    syncOutbox: dedupeSyncOutbox(nextOutbox),
  };

  if (outcome.pulledRecords && outcome.pulledRecords.length > 0) {
    const byCollection = new Map<keyof AppState, CloudSyncPulledRecord[]>();
    for (const rec of outcome.pulledRecords) {
      const list = byCollection.get(rec.collectionKey) || [];
      list.push(rec);
      byCollection.set(rec.collectionKey, list);
    }

    for (const [colKey, recs] of byCollection.entries()) {
      const currentArr = [
        ...((mergedState[colKey] as unknown as Array<Record<string, unknown>>) || []),
      ];
      for (const r of recs) {
        const idx = currentArr.findIndex(
          (item) => (r.globalId && item.globalId === r.globalId) || item.id === r.payload.id
        );
        if (r.isDeleted) {
          if (idx >= 0) currentArr.splice(idx, 1);
          continue;
        }
        if (idx >= 0) {
          const localUpdated = String(currentArr[idx].updatedAt || '');
          const shouldApply =
            conflictPolicy === 'server_wins'
              ? true
              : conflictPolicy === 'client_wins'
                ? false
                : !localUpdated || r.updatedAt > localUpdated;
          if (shouldApply) {
            const preservedPassword =
              r.tableName === 'users'
                ? {
                    ...(!r.payload.password && currentArr[idx].password
                      ? { password: currentArr[idx].password }
                      : {}),
                    ...(!r.payload.passwordHash && currentArr[idx].passwordHash
                      ? { passwordHash: currentArr[idx].passwordHash }
                      : {}),
                  }
                : {};
            currentArr[idx] = {
              ...currentArr[idx],
              ...r.payload,
              ...preservedPassword,
              globalId: r.globalId || currentArr[idx].globalId,
              syncFlag: 1,
              isSynced: true,
              lastSyncTime: syncedMs,
              updatedAt: r.updatedAt,
            };
          }
        } else {
          currentArr.unshift({
            ...r.payload,
            globalId: r.globalId || generateUuid(),
            syncFlag: 1,
            isSynced: true,
            lastSyncTime: syncedMs,
            updatedAt: r.updatedAt,
          });
        }
      }
      mergedState = {
        ...mergedState,
        [colKey]: currentArr,
      };
    }
  }

  // 3. Mark confirmed records syncFlag = 1 in latestState
  if (confirmedSet.size > 0) {
    const markConfirmed = <T extends { globalId?: string; syncFlag?: SyncFlag; updatedAt?: string; lastSyncTime?: number }>(
      arr: T[] | undefined
    ): T[] | undefined =>
      arr?.map((row) =>
        row.globalId && confirmedSet.has(row.globalId) && (!row.updatedAt || row.updatedAt <= outcomeTs)
          ? { ...row, syncFlag: 1 as SyncFlag, lastSyncTime: syncedMs }
          : row
      );

    const markRawConfirmed = <T>(arr: T[] | undefined): T[] | undefined =>
      arr?.map((row) => {
        const rec = row as Record<string, unknown>;
        const upd = rec.updatedAt ? String(rec.updatedAt) : '';
        return rec.globalId && confirmedSet.has(String(rec.globalId)) && (!upd || upd <= outcomeTs)
          ? ({ ...rec, syncFlag: 1, lastSyncTime: syncedMs } as T)
          : row;
      });

    mergedState = {
      ...mergedState,
      branches: markConfirmed(mergedState.branches) || mergedState.branches,
      warehouses: markConfirmed(mergedState.warehouses) || mergedState.warehouses,
      cashboxes: markConfirmed(mergedState.cashboxes) || mergedState.cashboxes,
      users: markConfirmed(mergedState.users) || mergedState.users,
      employees: markConfirmed(mergedState.employees) || mergedState.employees,
      roles: markConfirmed(mergedState.roles),
      regions: markRawConfirmed(mergedState.regions) || mergedState.regions,
      customerGroups: markRawConfirmed(mergedState.customerGroups) || mergedState.customerGroups,
      specialGroups: markRawConfirmed(mergedState.specialGroups) || mergedState.specialGroups,
      accounts: markRawConfirmed(mergedState.accounts) || mergedState.accounts,
      budgets: markRawConfirmed(mergedState.budgets) || mergedState.budgets,
      currencies: markRawConfirmed(mergedState.currencies) || mergedState.currencies,
      customers: markConfirmed(mergedState.customers) || mergedState.customers,
      suppliers: markConfirmed(mergedState.suppliers) || mergedState.suppliers,
      items: markConfirmed(mergedState.items) || mergedState.items,
      invoices: markConfirmed(mergedState.invoices) || mergedState.invoices,
      quotes: markRawConfirmed(mergedState.quotes) || mergedState.quotes,
      vouchers: markConfirmed(mergedState.vouchers) || mergedState.vouchers,
      remittances: markRawConfirmed(mergedState.remittances) || mergedState.remittances,
      checks: markRawConfirmed(mergedState.checks) || mergedState.checks,
      stockTransfers: markConfirmed(mergedState.stockTransfers) || mergedState.stockTransfers,
      customerTransfers: markRawConfirmed(mergedState.customerTransfers) || mergedState.customerTransfers,
      cashTransfers: markConfirmed(mergedState.cashTransfers),
      transferReconciliations: markConfirmed(mergedState.transferReconciliations),
      branchApprovals: markConfirmed(mergedState.branchApprovals),
      dailyShiftClosings: markConfirmed(mergedState.dailyShiftClosings),
      productLedger: markConfirmed(mergedState.productLedger),
      warehouseEntries: markRawConfirmed(mergedState.warehouseEntries) || mergedState.warehouseEntries,
      openingBalances: markRawConfirmed(mergedState.openingBalances) || mergedState.openingBalances,
      journalEntries: markConfirmed(mergedState.journalEntries),
      stockRequests: markConfirmed(mergedState.stockRequests),
      attendanceRecords: markRawConfirmed(mergedState.attendanceRecords),
      holidays: markRawConfirmed(mergedState.holidays),
      stocktakeReports: markRawConfirmed(mergedState.stocktakeReports),
      reminders: markRawConfirmed(mergedState.reminders) || mergedState.reminders,
      networkPartners: markRawConfirmed(mergedState.networkPartners) || mergedState.networkPartners,
      tickerAnnouncements: markRawConfirmed(mergedState.tickerAnnouncements) || mergedState.tickerAnnouncements,
      messageLogs: markRawConfirmed(mergedState.messageLogs) || mergedState.messageLogs,
    };
  }

  const outcomeSyncCfg = outcome.nextState.settings.syncConfig;
  mergedState = {
    ...mergedState,
    settings: {
      ...mergedState.settings,
      syncConfig: {
        ...(mergedState.settings.syncConfig || {
          orgId: 'ORG-ALK-2026-MAIN',
          orgSyncEmail: '',
          deviceRole: 'hq_admin',
          lateEditMergePolicy: 'freeze_for_review',
        }),
        ...(outcome.refreshedAuth
          ? {
              supabaseAccessToken: outcome.refreshedAuth.accessToken,
              supabaseRefreshToken: outcome.refreshedAuth.refreshToken,
              supabaseTokenExpiresAt: outcome.refreshedAuth.expiresAt,
            }
          : {}),
        lastSyncAt: outcomeSyncCfg?.lastSyncAt || outcomeTs,
        lastOnlinePushAt:
          outcome.pushedCount + outcome.deletedCount > 0
            ? syncedMs
            : mergedState.settings.syncConfig?.lastOnlinePushAt,
        lastOnlinePullAt: outcomeSyncCfg?.lastOnlinePullAt || syncedMs,
        tableSyncWatermarks:
          outcome.updatedWatermarks ||
          outcomeSyncCfg?.tableSyncWatermarks ||
          mergedState.settings.syncConfig?.tableSyncWatermarks,
      },
    },
  };

  return mergedState;
}

// ============================================================
// Sync Repair Engine (SyncRepairScreen: Push Reset / Pull Rewind)
// ============================================================

export interface SyncRepairResult {
  ok: boolean;
  affectedCount: number;
  mode: 'push' | 'pull';
  tableName: SyncableTableName | 'all';
  message: string;
  nextState: AppState;
}

export function repairSyncRange(params: {
  state: AppState;
  tableName: SyncableTableName | 'all';
  fromDateIso: string; // YYYY-MM-DD
  toDateIso: string;   // YYYY-MM-DD
  mode: 'push' | 'pull';
}): SyncRepairResult {
  const { state, tableName, fromDateIso, toDateIso, mode } = params;
  const fromMs = new Date(`${fromDateIso}T00:00:00.000Z`).getTime();
  const toMs = new Date(`${toDateIso}T23:59:59.999Z`).getTime();
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || fromMs > toMs) {
    return {
      ok: false,
      affectedCount: 0,
      mode,
      tableName,
      message: 'نطاق التاريخ غير صالح (تاريخ البداية أكبر من النهاية).',
      nextState: state,
    };
  }

  const targetTables: SyncableTableName[] =
    tableName === 'all' ? [...SYNCABLE_TABLE_NAMES] : [tableName];
  const nowIso = getTrustedIsoTimestamp();
  const ownerUserId = resolveOwnerUserId(state);

  if (mode === 'pull') {
    const nextWatermarks = { ...(state.settings.syncConfig?.tableSyncWatermarks || {}) };
    const rewindMs = Math.max(0, fromMs - 1000);
    for (const tbl of targetTables) {
      nextWatermarks[tbl] = rewindMs;
    }
    const nextState: AppState = {
      ...state,
      settings: {
        ...state.settings,
        syncConfig: {
          ...(state.settings.syncConfig || {
            orgId: 'ORG-ALK-2026-MAIN',
            orgSyncEmail: '',
            deviceRole: 'hq_admin',
            lateEditMergePolicy: 'freeze_for_review',
          }),
          lastOnlinePullAt: rewindMs,
          tableSyncWatermarks: nextWatermarks,
        },
      },
    };
    return {
      ok: true,
      affectedCount: targetTables.length,
      mode: 'pull',
      tableName,
      message: `تم إرجاع مؤشر السحب (last_sync_time) لـ ${targetTables.length} جدول إلى ما قبل ${fromDateIso}. شغّل المزامنة الشاملة لسحب السجلات المفقودة.`,
      nextState,
    };
  }

  // mode === 'push': mark matching rows syncFlag = 0 and enqueue in syncOutbox
  let workingState: AppState = { ...state };
  let outbox = [...(workingState.syncOutbox || [])];
  let affectedCount = 0;

  const isInRange = (row: Record<string, unknown>): boolean => {
    const rawDate = String(row.updatedAt || row.date || row.createdAt || '');
    if (!rawDate) return true;
    const ms =
      rawDate.length === 10
        ? new Date(`${rawDate}T12:00:00.000Z`).getTime()
        : new Date(rawDate).getTime();
    if (!Number.isFinite(ms)) return true;
    return ms >= fromMs && ms <= toMs;
  };

  const processedKeys = new Set<keyof AppState>();

  for (const tbl of targetTables) {
    const colKey = getCollectionKeyForTable(tbl);
    if (!colKey || processedKeys.has(colKey)) continue;
    processedKeys.add(colKey);

    const rows = ([...((workingState[colKey] as unknown as Array<Record<string, unknown>>) || [])]);
    const updatedRows = rows.map((row) => {
      if (tableName === 'returns' && row.type !== 'sale_return' && row.type !== 'purchase_return') {
        return row;
      }
      if (
        tableName === 'expenses' &&
        row.type !== 'general_expense' &&
        row.type !== 'salary_payment'
      ) {
        return row;
      }
      if (!isInRange(row)) return row;
      const gid = String(row.globalId || row.uuid || generateUuid());
      const recId = String(row.id);
      const brId = String(row.branchId || workingState.branches[0]?.id || '');
      const stamped = {
        ...row,
        globalId: gid,
        userId: String(row.userId || ownerUserId),
        syncFlag: 0 as SyncFlag,
        updatedAt: nowIso,
      };
      outbox = enqueueOutboxEntry(outbox, {
        tableName: tbl,
        operation: 'UPDATE',
        recordId: recId,
        globalId: gid,
        payload: stamped,
        userId: ownerUserId,
        branchId: brId,
        nowIso,
      });
      affectedCount++;
      return stamped;
    });

    workingState = {
      ...workingState,
      [colKey]: updatedRows,
      syncOutbox: outbox,
    };
  }

  return {
    ok: true,
    affectedCount,
    mode: 'push',
    tableName,
    message: `تمت إعادة جدولة ${affectedCount} سجل (sync_flag = 0) في جدول sync_outbox للفترة من ${fromDateIso} إلى ${toDateIso}.`,
    nextState: workingState,
  };
}
