import type { AppState } from '../types/accounting';
import { getAndroidBridge, recordExternalBackupNow } from './databaseEngine';
import { encodeSqliteGzipDb } from './sqliteBinary';
import { sanitizeDatabaseName } from './searchUtils';
import { encodeEncryptedAlkBackup, sanitizeStateForExport } from './backupEncryption';

const HANDLE_DB_NAME = 'alkahlani_auto_backup_handles';
const HANDLE_STORE = 'dir_handles';
const HANDLE_KEY = 'default_dir';
const FOLDER_NAME_STORAGE_KEY = 'alkahlani_auto_backup_folder_name_v1';

interface StoredDirRecord {
  id: string;
  handle: FileSystemDirectoryHandle;
  name: string;
  savedAt: string;
}

interface DirectoryPickerWindow extends Window {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: 'read' | 'readwrite';
  }) => Promise<FileSystemDirectoryHandle>;
  __onAlkBackupFolderPicked?: (b64Payload: string) => void;
}

function uint8ToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function decodeBase64Utf8(b64: string): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(b64, 'base64').toString('utf8');
  }
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

function openHandleDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(HANDLE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(HANDLE_STORE)) {
        db.createObjectStore(HANDLE_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open error'));
  });
}

async function saveStoredDirHandle(handle: FileSystemDirectoryHandle, name: string): Promise<void> {
  const db = await openHandleDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(HANDLE_STORE, 'readwrite');
      const store = tx.objectStore(HANDLE_STORE);
      const rec: StoredDirRecord = {
        id: HANDLE_KEY,
        handle,
        name,
        savedAt: new Date().toISOString(),
      };
      store.put(rec);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to save folder handle'));
    });
  } finally {
    db.close();
  }
  try {
    localStorage.setItem(FOLDER_NAME_STORAGE_KEY, name);
  } catch {
    // ignore
  }
}

async function loadStoredDirHandle(): Promise<StoredDirRecord | null> {
  try {
    const db = await openHandleDb();
    try {
      return await new Promise<StoredDirRecord | null>((resolve) => {
        const tx = db.transaction(HANDLE_STORE, 'readonly');
        const req = tx.objectStore(HANDLE_STORE).get(HANDLE_KEY);
        req.onsuccess = () => resolve((req.result as StoredDirRecord | undefined) || null);
        req.onerror = () => resolve(null);
      });
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

/** Checks if daily 10:00 PM (or custom time) folder backup is supported on this host. */
export function isFolderBackupSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const bridge = getAndroidBridge();
  if (bridge?.pickBackupFolder && bridge?.saveAutoBackupToFolder) return true;
  const win = window as DirectoryPickerWindow;
  return typeof win.showDirectoryPicker === 'function';
}

/** Pure scheduler helper: determines whether daily folder backup should run now. */
export function isAutoBackupDueNow(params: {
  now: Date;
  scheduledTimeHHMM?: string;
  todayIso: string;
  lastBackupDate?: string;
}): boolean {
  const { now, scheduledTimeHHMM = '22:00', todayIso, lastBackupDate } = params;
  if (!todayIso || lastBackupDate === todayIso) return false;
  const match = /^(\d{1,2}):(\d{2})$/.exec((scheduledTimeHHMM || '22:00').trim());
  const targetHour = match ? Math.min(23, Math.max(0, Number(match[1]))) : 22;
  const targetMinute = match ? Math.min(59, Math.max(0, Number(match[2]))) : 0;
  const currentTotalMins = now.getHours() * 60 + now.getMinutes();
  const targetTotalMins = targetHour * 60 + targetMinute;
  return currentTotalMins >= targetTotalMins;
}

export async function getConfiguredAutoBackupFolderName(): Promise<string> {
  const bridge = getAndroidBridge();
  if (bridge?.getAutoBackupFolderName) {
    try {
      const nativeName = (bridge.getAutoBackupFolderName() || '').trim();
      if (nativeName) return nativeName;
    } catch {
      // ignore
    }
  }
  const stored = await loadStoredDirHandle();
  if (stored?.name) return stored.name;
  if (typeof window !== 'undefined') {
    try {
      return localStorage.getItem(FOLDER_NAME_STORAGE_KEY) || '';
    } catch {
      // ignore
    }
  }
  return '';
}

export async function pickAutoBackupFolder(): Promise<
  { ok: true; folderName: string } | { ok: false; cancelled?: boolean; error: string }
> {
  if (typeof window === 'undefined') {
    return { ok: false, error: 'متصفح أو بيئة غير متاحة لاختيار المجلد.' };
  }
  const bridge = getAndroidBridge();
  if (bridge?.pickBackupFolder) {
    return await new Promise((resolve) => {
      const win = window as DirectoryPickerWindow;
      const timer = window.setTimeout(() => {
        delete win.__onAlkBackupFolderPicked;
        resolve({ ok: false, error: 'انتهت مهلة اختيار المجلد من النظام.' });
      }, 120_000);

      win.__onAlkBackupFolderPicked = (b64) => {
        window.clearTimeout(timer);
        delete win.__onAlkBackupFolderPicked;
        try {
          const parsed = JSON.parse(decodeBase64Utf8(b64)) as {
            ok?: boolean;
            cancelled?: boolean;
            folderName?: string;
            error?: string;
          };
          if (parsed.ok && parsed.folderName) {
            try {
              localStorage.setItem(FOLDER_NAME_STORAGE_KEY, parsed.folderName);
            } catch {
              // ignore
            }
            resolve({ ok: true, folderName: parsed.folderName });
          } else {
            resolve({
              ok: false,
              cancelled: Boolean(parsed.cancelled),
              error: parsed.error || 'تم إلغاء اختيار المجلد.',
            });
          }
        } catch {
          resolve({ ok: false, error: 'تعذّر قراءة بيانات المجلد المختار.' });
        }
      };

      try {
        const started = bridge.pickBackupFolder?.();
        if (!started) {
          window.clearTimeout(timer);
          delete win.__onAlkBackupFolderPicked;
          resolve({ ok: false, error: 'تعذّر فتح منتقي مجلدات الأندرويد.' });
        }
      } catch {
        window.clearTimeout(timer);
        delete win.__onAlkBackupFolderPicked;
        resolve({ ok: false, error: 'تعذّر فتح منتقي مجلدات الأندرويد.' });
      }
    });
  }

  const win = window as DirectoryPickerWindow;
  if (typeof win.showDirectoryPicker !== 'function') {
    return {
      ok: false,
      error:
        'اختيار المجلد المباشر مدعوم على تطبيق الأندرويد ومتصفحات الحاسوب الحديثة (Chrome / Edge). يمكنك حفظ النسخ من «المزامنة والنسخ الاحتياطي».',
    };
  }

  try {
    const dirHandle = await win.showDirectoryPicker({
      id: 'alkahlani-daily-backup',
      mode: 'readwrite',
    });
    const folderName = dirHandle.name || 'AlKahlani_Backups';
    await saveStoredDirHandle(dirHandle, folderName);
    return { ok: true, folderName };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    const isCancel =
      (err instanceof DOMException && err.name === 'AbortError') ||
      msg.toLowerCase().includes('abort');
    return {
      ok: false,
      cancelled: isCancel,
      error: isCancel ? 'تم إلغاء اختيار المجلد.' : msg || 'تعذّر فتح منتقي المجلدات.',
    };
  }
}

export async function writeBackupToConfiguredFolder(
  state: AppState,
  options?: { todayIso?: string; encryptionPassphrase?: string }
): Promise<{ ok: true; fileName: string; folderName: string } | { ok: false; error: string }> {
  const safeBase = sanitizeDatabaseName(
    state.settings.databaseName || state.settings.companyName || 'alkahlani_erp'
  );
  const datePart = options?.todayIso || new Date().toISOString().slice(0, 10);
  const cleanState = sanitizeStateForExport(state);
  const pass = (options?.encryptionPassphrase || '').trim();

  let fileName = `${safeBase}_auto_${datePart}.db.gz`;
  let mime = 'application/gzip';
  let bytes: Uint8Array;

  if (pass.length >= 4) {
    const enc = await encodeEncryptedAlkBackup(cleanState, pass);
    bytes = enc.bytes;
    fileName = `${safeBase}_auto_${datePart}.alkbackup`;
    mime = 'application/octet-stream';
  } else {
    const gz = await encodeSqliteGzipDb(cleanState);
    bytes = gz.bytes;
  }

  const bridge = getAndroidBridge();

  if (bridge?.saveAutoBackupToFolder && bridge?.getAutoBackupFolderName) {
    const folderName = (bridge.getAutoBackupFolderName() || '').trim();
    if (!folderName) {
      return { ok: false, error: 'لم يتم تحديد مجلد حفظ للنسخ التلقائي بعد.' };
    }
    const b64 = uint8ToBase64(bytes);
    const saved = bridge.saveAutoBackupToFolder(fileName, b64, mime);
    if (!saved) {
      return { ok: false, error: 'تعذّر حفظ النسخة في المجلد المحدد على الجهاز. أعد تحديد المجلد.' };
    }
    recordExternalBackupNow();
    return { ok: true, fileName, folderName };
  }

  const rec = await loadStoredDirHandle();
  if (!rec?.handle) {
    return { ok: false, error: 'لم يتم تحديد مجلد حفظ للنسخ التلقائي بعد.' };
  }

  try {
    const handleWithPerm = rec.handle as FileSystemDirectoryHandle & {
      queryPermission?: (opts: { mode: 'readwrite' }) => Promise<PermissionState>;
      requestPermission?: (opts: { mode: 'readwrite' }) => Promise<PermissionState>;
    };
    if (typeof handleWithPerm.queryPermission === 'function') {
      const perm = await handleWithPerm.queryPermission({ mode: 'readwrite' });
      if (perm !== 'granted' && typeof handleWithPerm.requestPermission === 'function') {
        const reqPerm = await handleWithPerm.requestPermission({ mode: 'readwrite' });
        if (reqPerm !== 'granted') {
          return { ok: false, error: 'انتهى تصريح الكتابة في المجلد المختار — يرجى إعادة اختيار المجلد.' };
        }
      }
    }

    const fileHandle = await rec.handle.getFileHandle(fileName, { create: true });
    const writable = await fileHandle.createWritable();
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    await writable.write(copy);
    await writable.close();
    recordExternalBackupNow();
    return { ok: true, fileName, folderName: rec.name || rec.handle.name || 'مجلد النسخ' };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'تعذّر كتابة ملف النسخة الاحتياطية في المجلد المختار.',
    };
  }
}
