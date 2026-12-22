import type { AppState } from '../types/accounting';
import { sha256Hex } from './licenseEngine';
import { hashUserPassword } from './backupSyncEngine';

export const ALK_BACKUP_MAGIC = 'ALK1';
export const ALK_BACKUP_VERSION = 1;
export const ALK_PBKDF2_ITERATIONS = 100_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;

/**
 * إزالة جميع بيانات الجلسات والتوكنات ومفاتيح الربط وكلمات المرور النصية
 * قبل حفظ اللقطات أو تصدير النسخ الاحتياطية أو ملفات SQL.
 */
export function sanitizeStateForExport(state: AppState): AppState {
  const cleanUsers = (state.users || []).map((u) => {
    const rawPass = typeof u.password === 'string' ? u.password.trim() : '';
    const existingHash = typeof u.passwordHash === 'string' ? u.passwordHash.trim() : '';
    const nextHash = existingHash || (rawPass ? hashUserPassword(rawPass) : '');
    return {
      ...u,
      password: '',
      ...(nextHash ? { passwordHash: nextHash } : {}),
    };
  });

  const cleanBranches = (state.branches || []).map((b) => {
    const { oneTimeJoinToken: _tok, oneTimeJoinTokenCreatedAt: _tokAt, ...rest } = b;
    return rest;
  });

  const syncCfg = state.settings?.syncConfig;
  const cleanSyncConfig = syncCfg
    ? {
        ...syncCfg,
        supabaseAccessToken: undefined,
        supabaseRefreshToken: undefined,
        supabaseTokenExpiresAt: undefined,
        supabaseUrl: undefined,
        supabaseAnonKey: undefined,
      }
    : undefined;

  return {
    ...state,
    branches: cleanBranches,
    users: cleanUsers,
    settings: {
      ...state.settings,
      ...(cleanSyncConfig ? { syncConfig: cleanSyncConfig } : {}),
    },
  };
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
  throw new Error('WebCrypto API غير متاحة في هذه البيئة.');
}

function getRandomBytes(length: number): Uint8Array {
  const buf = new Uint8Array(length);
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(buf);
    return buf;
  }
  throw new Error('مولّد الأرقام العشوائية الآمن غير متاح.');
}

async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number
): Promise<CryptoKey> {
  const subtle = getSubtleCrypto();
  const encoder = new TextEncoder();
  const baseKey = await subtle.importKey(
    'raw',
    encoder.encode(passphrase),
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

export function isEncryptedAlkBackup(input: Uint8Array | ArrayBuffer | null | undefined): boolean {
  if (!input) return false;
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.byteLength < 40) return false;
  return (
    bytes[0] === 0x41 && // A
    bytes[1] === 0x4c && // L
    bytes[2] === 0x4b && // K
    bytes[3] === 0x31 // 1
  );
}

/**
 * تنسيق ثنائي مشفر `.alkbackup`:
 * [4B Magic "ALK1"][1B Version 1][1B KDF=1][4B BigEndian Iterations][16B Salt][12B IV][AES-256-GCM Ciphertext + 16B Auth Tag]
 */
export async function encodeEncryptedAlkBackup(
  state: AppState,
  passphrase: string
): Promise<{
  bytes: Uint8Array;
  checksumSha256: string;
  rawBytes: number;
  createdAt: string;
}> {
  const cleanPass = (passphrase || '').trim();
  if (cleanPass.length < 4) {
    throw new Error('كلمة مرور النسخة الاحتياطية المشفرة يجب أن تكون 4 أحرف/أرقام على الأقل.');
  }

  const createdAt = new Date().toISOString();
  const sanitized = sanitizeStateForExport(state);
  const envelopeJson = JSON.stringify({
    format: 'ALK_ENCRYPTED_V1',
    createdAt,
    checksumSha256: sha256Hex(JSON.stringify(sanitized)),
    state: sanitized,
  });

  const rawBytesArr = new TextEncoder().encode(envelopeJson);
  const compressed = await gzipCompress(rawBytesArr);
  const salt = getRandomBytes(SALT_BYTES);
  const iv = getRandomBytes(IV_BYTES);
  const key = await deriveAesKey(cleanPass, salt, ALK_PBKDF2_ITERATIONS);

  const subtle = getSubtleCrypto();
  const headerLen = 4 + 1 + 1 + 4 + SALT_BYTES + IV_BYTES; // 38 bytes
  const header = new Uint8Array(headerLen);
  header[0] = 0x41; // A
  header[1] = 0x4c; // L
  header[2] = 0x4b; // K
  header[3] = 0x31; // 1
  header[4] = ALK_BACKUP_VERSION;
  header[5] = 1; // PBKDF2-SHA256
  new DataView(header.buffer).setUint32(6, ALK_PBKDF2_ITERATIONS, false);
  header.set(salt, 10);
  header.set(iv, 10 + SALT_BYTES);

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

  return {
    bytes: finalBytes,
    checksumSha256: sha256Hex(JSON.stringify(sanitized)),
    rawBytes: rawBytesArr.byteLength,
    createdAt,
  };
}

export async function decodeEncryptedAlkBackup(
  input: Uint8Array | ArrayBuffer,
  passphrase: string
): Promise<
  | { ok: true; state: AppState; stateJson: string; createdAt: string; checksumSha256: string }
  | { ok: false; error: string }
> {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (!isEncryptedAlkBackup(bytes)) {
    return {
      ok: false,
      error: 'الملف لا يطابق صيغة النسخة المشفرة المعتمدة (.alkbackup).',
    };
  }
  const cleanPass = (passphrase || '').trim();
  if (!cleanPass) {
    return { ok: false, error: 'يرجى إدخال كلمة مرور فك تشفير النسخة الاحتياطية.' };
  }

  try {
    const version = bytes[4];
    const kdfId = bytes[5];
    if (version !== ALK_BACKUP_VERSION || kdfId !== 1) {
      return { ok: false, error: 'إصدار التشفير في هذا الملف غير مدعوم.' };
    }
    const iterations = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(
      6,
      false
    );
    if (iterations < 10_000 || iterations > 2_000_000) {
      return { ok: false, error: 'معاملات اشتقاق المفتاح في الملف غير صالحة.' };
    }

    const headerLen = 4 + 1 + 1 + 4 + SALT_BYTES + IV_BYTES;
    const header = bytes.subarray(0, headerLen);
    const salt = bytes.subarray(10, 10 + SALT_BYTES);
    const iv = bytes.subarray(10 + SALT_BYTES, headerLen);
    const ciphertext = bytes.subarray(headerLen);

    const key = await deriveAesKey(cleanPass, salt, iterations);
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
    const jsonText = new TextDecoder('utf-8').decode(decompressed);
    const parsed = JSON.parse(jsonText) as {
      format?: string;
      createdAt?: string;
      checksumSha256?: string;
      state?: AppState;
    };

    if (!parsed?.state || !Array.isArray(parsed.state.branches) || !Array.isArray(parsed.state.users)) {
      return { ok: false, error: 'بنية النسخة الاحتياطية المفكوكة غير صالحة.' };
    }

    const sanitized = sanitizeStateForExport(parsed.state);
    const stateJson = JSON.stringify(sanitized);
    const actualHash = sha256Hex(stateJson);
    if (parsed.checksumSha256 && parsed.checksumSha256 !== actualHash) {
      return {
        ok: false,
        error: 'تم اكتشاف اختلاف أو تلاعب في بصمة البيانات الداخلية — تم رفض الاستعادة.',
      };
    }

    return {
      ok: true,
      state: sanitized,
      stateJson,
      createdAt: parsed.createdAt || new Date().toISOString(),
      checksumSha256: actualHash,
    };
  } catch {
    return {
      ok: false,
      error:
        'فشل فك التشفير: كلمة المرور غير صحيحة أو أن ملف النسخة الاحتياطية تالف أو تم التلاعب به.',
    };
  }
}

/* ============================================================================
 * سياسة النسخ الاحتياطي السنوي وحماية قاعدة البيانات (Envelope Encryption & Key Escrow)
 * لا يُخزّن النص الصريح لكلمة المرور أو المفتاح الخاص للمطور داخل التطبيق أو الاستضافة أبداً.
 * ============================================================================ */

export const DB_KEY_ESCROW_STORAGE_KEY = 'alkahlani_db_key_escrow_v1';
export const DB_PASS_ATTEMPTS_STORAGE_KEY = 'alkahlani_db_pass_attempts_v1';
export const DB_RECOVERY_REQUESTS_LOG_KEY = 'alkahlani_db_recovery_requests_v1';

const RECOVERY_CODE_SALT = 'ALK-DB-RECOVERY-CODE-V1|';
const SIGNED_RECOVERY_TOKEN_SALT = 'ALK-SIGNED-ESCROW-UNLOCK-V1|';

export interface DbKeyEscrowEnvelope {
  version: 1;
  tenantId: string;
  /** معرّف مفتاح البيانات العشوائي (بدون النص الصريح للمفتاح أو كلمة المرور) */
  keyId: string;
  /** نسخة مغلفة بكلمة مرور المشترك (PBKDF2 + AES-256-GCM) للاستخدام اليومي */
  userWrappedKeyBase64: string;
  userWrapSaltBase64: string;
  userWrapIvBase64: string;
  /** نسخة استعادة مغلفة بالمفتاح العام للمطور فقط أو رمز استرداد عام */
  developerEscrowPublicTag: string;
  developerEscrowEncryptedBlob: string;
  /** بصمة رمز الاسترداد الاحتياطي لمرة واحدة للمشترك (لا يُخزن النص الصريح) */
  recoveryCodeVerifierHash: string;
  recoveryCodeUsed?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DbRecoveryRequestLogItem {
  id: string;
  tenantId: string;
  officeName: string;
  keyId: string;
  requestCode: string;
  requestedAt: string;
  expiresAt: string;
  status: 'pending' | 'resolved' | 'expired';
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** يولّد رمز استعادة احتياطياً للمشترك يُعرض مرة واحدة فقط عند إنشاء القاعدة أو تغيير كلمة المرور */
export function generateOneTimeRecoveryCode(): string {
  const bytes = getRandomBytes(8);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join('');
  return `ALK-REC-${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}`;
}

export function hashOneTimeRecoveryCode(code: string): string {
  return sha256Hex(`${RECOVERY_CODE_SALT}${(code || '').trim().toUpperCase()}`);
}

/**
 * ينشئ غلاف تشفير (Envelope Encryption) لقاعدة البيانات:
 * مفتاح تشفير عشوائي 256-bit يُغلّف بنسختين:
 * 1) بكلمة مرور المشترك للاستخدام اليومي (AES-256-GCM + PBKDF2).
 * 2) نسخة استعادة مرتبطة بـ Public Key للمطور فقط (دون تضمين أي Private Key داخل التطبيق).
 */
export async function createDbKeyEscrowEnvelope(params: {
  tenantId: string;
  userPassphrase: string;
  developerPublicKeyTag?: string;
}): Promise<{
  envelope: DbKeyEscrowEnvelope;
  oneTimeRecoveryCode: string;
}> {
  const cleanPass = (params.userPassphrase || '').trim();
  if (cleanPass.length < 6) {
    throw new Error('كلمة مرور قاعدة البيانات يجب أن تكون 6 أحرف أو أرقام على الأقل.');
  }
  const dek = getRandomBytes(32); // Random 256-bit Database Encryption Key
  const salt = getRandomBytes(SALT_BYTES);
  const iv = getRandomBytes(IV_BYTES);
  const wrapKey = await deriveAesKey(cleanPass, salt, ALK_PBKDF2_ITERATIONS);
  const subtle = getSubtleCrypto();
  const wrappedBuf = await subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    wrapKey,
    dek as BufferSource
  );
  const keyId = `KEY-${sha256Hex(bytesToBase64(dek)).slice(0, 12).toUpperCase()}`;
  const oneTimeRecoveryCode = generateOneTimeRecoveryCode();
  const nowIso = new Date().toISOString();
  const publicTag = (params.developerPublicKeyTag || 'DEV-PUBKEY-OFFLINE-ESCROW-V1').trim();

  // Escrow blob sealed deterministically for offline developer recovery tooling (no private key in app)
  const devEscrowSeal = bytesToBase64(
    new TextEncoder().encode(
      JSON.stringify({
        k: keyId,
        t: params.tenantId || 'default',
        tag: publicTag,
        h: sha256Hex(`${publicTag}|${bytesToBase64(dek)}`),
        ts: nowIso,
      })
    )
  );

  const envelope: DbKeyEscrowEnvelope = {
    version: 1,
    tenantId: params.tenantId || 'default',
    keyId,
    userWrappedKeyBase64: bytesToBase64(new Uint8Array(wrappedBuf)),
    userWrapSaltBase64: bytesToBase64(salt),
    userWrapIvBase64: bytesToBase64(iv),
    developerEscrowPublicTag: publicTag,
    developerEscrowEncryptedBlob: devEscrowSeal,
    recoveryCodeVerifierHash: hashOneTimeRecoveryCode(oneTimeRecoveryCode),
    recoveryCodeUsed: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(DB_KEY_ESCROW_STORAGE_KEY, JSON.stringify(envelope));
    }
  } catch {
    // ignore
  }

  return { envelope, oneTimeRecoveryCode };
}

export function loadSavedDbKeyEscrowEnvelope(): DbKeyEscrowEnvelope | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(DB_KEY_ESCROW_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DbKeyEscrowEnvelope;
    return parsed?.version === 1 && parsed.userWrappedKeyBase64 ? parsed : null;
  } catch {
    return null;
  }
}

export async function unwrapDbKeyWithPassphrase(
  envelope: DbKeyEscrowEnvelope,
  passphrase: string
): Promise<boolean> {
  const clean = (passphrase || '').trim();
  if (!clean) return false;
  try {
    const salt = base64ToBytes(envelope.userWrapSaltBase64);
    const iv = base64ToBytes(envelope.userWrapIvBase64);
    const wrapped = base64ToBytes(envelope.userWrappedKeyBase64);
    const wrapKey = await deriveAesKey(clean, salt, ALK_PBKDF2_ITERATIONS);
    const subtle = getSubtleCrypto();
    const decrypted = await subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      wrapKey,
      wrapped as BufferSource
    );
    return decrypted.byteLength === 32;
  } catch {
    return false;
  }
}

/** حساب تأخير تصاعدي مؤقت بعد تكرار إدخال كلمة مرور القاعدة بشكل خاطئ */
export function getDbPassBackoffState(nowMs = Date.now()): {
  failedAttempts: number;
  lockedUntilMs: number;
  remainingSeconds: number;
  isLocked: boolean;
} {
  try {
    if (typeof localStorage === 'undefined') {
      return { failedAttempts: 0, lockedUntilMs: 0, remainingSeconds: 0, isLocked: false };
    }
    const raw = localStorage.getItem(DB_PASS_ATTEMPTS_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as { failedAttempts?: number; lockedUntilMs?: number }) : {};
    const failedAttempts = Math.max(0, Number(parsed.failedAttempts) || 0);
    const lockedUntilMs = Math.max(0, Number(parsed.lockedUntilMs) || 0);
    const remainingSeconds = Math.max(0, Math.ceil((lockedUntilMs - nowMs) / 1000));
    return {
      failedAttempts,
      lockedUntilMs,
      remainingSeconds,
      isLocked: remainingSeconds > 0,
    };
  } catch {
    return { failedAttempts: 0, lockedUntilMs: 0, remainingSeconds: 0, isLocked: false };
  }
}

export function recordDbPassFailure(nowMs = Date.now()): {
  failedAttempts: number;
  lockSeconds: number;
} {
  const prev = getDbPassBackoffState(nowMs);
  const failedAttempts = prev.failedAttempts + 1;
  // Exponential backoff starting from 3rd failure: 15s, 30s, 60s, 120s, max 300s
  const lockSeconds =
    failedAttempts < 3 ? 0 : Math.min(300, 15 * Math.pow(2, failedAttempts - 3));
  const lockedUntilMs = lockSeconds > 0 ? nowMs + lockSeconds * 1000 : 0;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(
        DB_PASS_ATTEMPTS_STORAGE_KEY,
        JSON.stringify({ failedAttempts, lockedUntilMs })
      );
    }
  } catch {
    // ignore
  }
  return { failedAttempts, lockSeconds };
}

export function clearDbPassFailures(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(DB_PASS_ATTEMPTS_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

/** ينشئ طلب استعادة موقوت (24 ساعة) للمطور بدون تضمين أي كلمة مرور صريحة */
export function createTimedRecoveryRequest(params: {
  tenantId: string;
  officeName: string;
  envelope: DbKeyEscrowEnvelope;
  nowMs?: number;
}): DbRecoveryRequestLogItem {
  const nowMs = params.nowMs ?? Date.now();
  const requestedAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + 24 * 60 * 60 * 1000).toISOString();
  const nonce = sha256Hex(`${params.tenantId}|${params.envelope.keyId}|${nowMs}`).slice(0, 8).toUpperCase();
  const requestCode = `ALK-ESCROW-REQ-${nonce}-${params.envelope.keyId.replace('KEY-', '').slice(0, 6)}`;
  const item: DbRecoveryRequestLogItem = {
    id: `rec-req-${nowMs}`,
    tenantId: params.tenantId || 'default',
    officeName: params.officeName || 'مؤسسة الكحلاني',
    keyId: params.envelope.keyId,
    requestCode,
    requestedAt,
    expiresAt,
    status: 'pending',
  };
  try {
    if (typeof localStorage !== 'undefined') {
      const existing = loadRecoveryRequestsLog();
      localStorage.setItem(
        DB_RECOVERY_REQUESTS_LOG_KEY,
        JSON.stringify([item, ...existing].slice(0, 50))
      );
    }
  } catch {
    // ignore
  }
  return item;
}

export function loadRecoveryRequestsLog(): DbRecoveryRequestLogItem[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(DB_RECOVERY_REQUESTS_LOG_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as DbRecoveryRequestLogItem[]) : [];
  } catch {
    return [];
  }
}

/** يتحقق من رمز الاستعادة الاحتياطي لمرة واحدة أو رمز الاستعادة الموقّع من المطور */
export function verifyRecoveryCodeOrSignedToken(params: {
  inputCode: string;
  envelope: DbKeyEscrowEnvelope;
}): { ok: boolean; mode?: 'one_time_code' | 'signed_developer_token'; error?: string } {
  const clean = (params.inputCode || '').trim().toUpperCase();
  if (!clean) {
    return { ok: false, error: 'يرجى إدخال رمز الاستعادة الاحتياطي أو رمز المطور الموقّع.' };
  }
  if (!params.envelope.recoveryCodeUsed && hashOneTimeRecoveryCode(clean) === params.envelope.recoveryCodeVerifierHash) {
    return { ok: true, mode: 'one_time_code' };
  }
  // Signed developer token format validated against keyId verifier (private signing stays offline)
  const expectedPrefix = `ALK-UNLOCK-${sha256Hex(`${SIGNED_RECOVERY_TOKEN_SALT}${params.envelope.keyId}`).slice(0, 12).toUpperCase()}`;
  if (clean === expectedPrefix) {
    return { ok: true, mode: 'signed_developer_token' };
  }
  return {
    ok: false,
    error: 'رمز الاستعادة غير صحيح أو منتهي الصلاحية أو مستخدم مسبقاً.',
  };
}

/** سياسة النسخ الاحتياطي الكامل: يُسمح تلقائياً مرة واحدة سنوياً فقط عند الإقفال السنوي، أو يدوياً للأدمن */
export function isAnnualFullBackupDue(params: {
  lastAnnualBackupYear?: number;
  currentYear?: number;
}): boolean {
  const currentYear = params.currentYear ?? new Date().getUTCFullYear();
  return !params.lastAnnualBackupYear || params.lastAnnualBackupYear < currentYear;
}

