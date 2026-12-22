/**
 * مخزن جلسة آمن للـ JWT:
 * - على أندرويد (Android APK): يُفوّض إلى جسر Android Keystore / EncryptedSharedPreferences إن توفر.
 * - على الويب (Browser): يُحفظ في الذاكرة (RAM) فقط ولا يُكتب أبداً في localStorage.
 */

export interface CloudSessionTokens {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
}

interface AndroidSecureTokenBridge {
  saveSecureToken?: (key: string, value: string) => boolean;
  readSecureToken?: (key: string) => string | null;
  deleteSecureToken?: (key: string) => boolean;
}

const KEY_ACCESS = 'alk_cloud_access_jwt';
const KEY_REFRESH = 'alk_cloud_refresh_jwt';
const KEY_EXPIRES = 'alk_cloud_expires_at';

let memoryTokens: CloudSessionTokens | null = null;

function getAndroidBridge(): AndroidSecureTokenBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as unknown as { AlKahlaniAndroid?: AndroidSecureTokenBridge }).AlKahlaniAndroid;
  if (bridge && typeof bridge.saveSecureToken === 'function' && typeof bridge.readSecureToken === 'function') {
    return bridge;
  }
  return null;
}

export function setSecureCloudSession(tokens: CloudSessionTokens | null): void {
  if (!tokens || !tokens.accessToken?.trim()) {
    memoryTokens = null;
    const bridge = getAndroidBridge();
    if (bridge?.deleteSecureToken) {
      try {
        bridge.deleteSecureToken(KEY_ACCESS);
        bridge.deleteSecureToken(KEY_REFRESH);
        bridge.deleteSecureToken(KEY_EXPIRES);
      } catch {
        // ignore bridge error
      }
    }
    return;
  }

  memoryTokens = {
    accessToken: tokens.accessToken.trim(),
    refreshToken: tokens.refreshToken?.trim() || undefined,
    expiresAt: typeof tokens.expiresAt === 'number' ? tokens.expiresAt : undefined,
  };

  const bridge = getAndroidBridge();
  if (bridge) {
    try {
      bridge.saveSecureToken?.(KEY_ACCESS, memoryTokens.accessToken);
      if (memoryTokens.refreshToken) {
        bridge.saveSecureToken?.(KEY_REFRESH, memoryTokens.refreshToken);
      }
      if (memoryTokens.expiresAt) {
        bridge.saveSecureToken?.(KEY_EXPIRES, String(memoryTokens.expiresAt));
      }
    } catch {
      // fallback remains in RAM only
    }
  }
}

export function getSecureCloudSession(): CloudSessionTokens | null {
  if (memoryTokens?.accessToken) {
    return { ...memoryTokens };
  }
  const bridge = getAndroidBridge();
  if (bridge) {
    try {
      const accessToken = (bridge.readSecureToken?.(KEY_ACCESS) || '').trim();
      if (!accessToken) return null;
      const refreshToken = (bridge.readSecureToken?.(KEY_REFRESH) || '').trim() || undefined;
      const expRaw = bridge.readSecureToken?.(KEY_EXPIRES) || '';
      const expiresAt = expRaw ? Number(expRaw) : undefined;
      memoryTokens = {
        accessToken,
        refreshToken,
        expiresAt: Number.isFinite(expiresAt) ? expiresAt : undefined,
      };
      return { ...memoryTokens };
    } catch {
      return null;
    }
  }
  return null;
}

export function clearSecureCloudSession(): void {
  setSecureCloudSession(null);
}
