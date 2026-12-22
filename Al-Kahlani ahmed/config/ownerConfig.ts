/**
 * إعدادات مالك النظام الأساسي (صاحب شركة الكحلاني للحسابات) — Al-Kahlani Accounting ERP
 * منفصلة تماماً عن إعدادات المشتركين. لا تخزّن أي كلمات مرور أو مفاتيح سرية كنص صريح؛
 * يتم التحقق عبر بصمات SHA-256 المملّحة + Supabase Auth (super_admin).
 */
export const DEFAULT_OWNER_PORTAL_EMAIL = 'mstfyahmed737@gmail.com';
export const DEFAULT_OWNER_PASSWORD_HASH =
  '9eea0c6154e302e4aedb3ea42094046bae0422cea05d248c81678335268d22b8';
export const DEFAULT_OWNER_MASTER_KEY_HASH =
  'cd69d6b5d42f820324d4cd434fa3de43a89b236fc216c24d93bbdfee1b12145f';

export interface OwnerConfig {
  brandNameAr: string;
  brandNameEn: string;
  ownerName: string;
  ownerPhone: string;
  ownerWhatsApp: string;
  paymentAccountName: string;
  paymentAccountNumber: string;
  paymentBankOrWallet: string;
  paymentAccountOldLabel?: string;
  paymentAccountOldNumber?: string;
  defaultAnnualPrice: number;
  defaultSemiAnnualPrice: number;
  defaultMonthlyPrice: number;
  renewalReminderDays: number;
  supportEmail: string;
  ownerPortalUsername?: string;
  ownerPortalEmail?: string;
  ownerPortalPasswordHash?: string;
  ownerPortalActivationKeyHash?: string;
  /** رابط دليل الاستخدام والتشغيل المصوّر (PDF عالي الدقة يُفتح خارجياً دون تضخيم APK) */
  guideUrl?: string;
  /** المفتاح العام فقط للمطور لتغليف نسخة الاستعادة (المفتاح الخاص يبقى أوفلاين خارج المشروع نهائياً) */
  ownerRecoveryPublicKeyPem?: string;
}

export const GUIDE_URL_STORAGE_KEY = 'alkahlani_guide_pdf_url_v1';

export function getConfiguredGuideUrl(fallback = ''): string {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = (localStorage.getItem(GUIDE_URL_STORAGE_KEY) || '').trim();
      if (saved && /^https?:\/\//i.test(saved)) return saved;
    }
  } catch {
    // ignore storage errors
  }
  return fallback && /^https?:\/\//i.test(fallback) ? fallback : '';
}

export function saveConfiguredGuideUrl(url: string): { ok: boolean; url: string; error?: string } {
  const clean = (url || '').trim();
  if (!clean) {
    try {
      if (typeof localStorage !== 'undefined') localStorage.removeItem(GUIDE_URL_STORAGE_KEY);
    } catch {
      // ignore
    }
    return { ok: true, url: '' };
  }
  if (!/^https?:\/\//i.test(clean)) {
    return { ok: false, url: '', error: 'يجب أن يبدأ رابط دليل الاستخدام (PDF) بـ https:// أو http://' };
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(GUIDE_URL_STORAGE_KEY, clean);
    }
  } catch {
    // ignore
  }
  return { ok: true, url: clean };
}

export const DEFAULT_OWNER_CONFIG: OwnerConfig = {
  brandNameAr: 'شركة الكحلاني للحسابات',
  brandNameEn: 'Al-Kahlani Accounting ERP',
  ownerName: 'مصطفى احمد سيف عبده',
  ownerPhone: '737216610',
  ownerWhatsApp: '967737216610',
  paymentAccountName: 'مصطفى احمد سيف عبده',
  paymentBankOrWallet: 'بنك الكريمي — حساب قعيطي',
  paymentAccountNumber: '3121989572',
  paymentAccountOldLabel: 'بنك الكريمي — حساب قديم',
  paymentAccountOldNumber: '3122058653',
  defaultAnnualPrice: 25000,
  defaultSemiAnnualPrice: 14000,
  defaultMonthlyPrice: 3000,
  renewalReminderDays: 7,
  supportEmail: DEFAULT_OWNER_PORTAL_EMAIL,
  ownerPortalUsername: 'مصطفى احمد سيف عبده',
  ownerPortalEmail: DEFAULT_OWNER_PORTAL_EMAIL,
  ownerPortalPasswordHash: DEFAULT_OWNER_PASSWORD_HASH,
  ownerPortalActivationKeyHash: DEFAULT_OWNER_MASTER_KEY_HASH,
  guideUrl: '',
  ownerRecoveryPublicKeyPem: '',
};

/** أسعار الباقات الثابتة الرسمية بالريال (السنوي 25,000 ثابت) */
export const FIXED_PLAN_PRICES = {
  monthly: 3000,
  quarterly: 8000,
  semi_annual: 14000,
  annual: 25000,
  two_years: 45000,
  three_years: 65000,
  four_years: 80000,
  five_years: 95000,
  lifetime: 150000,
} as const;

export function getFixedLicensePrice(years: number, annualBase = FIXED_PLAN_PRICES.annual): number {
  const y = Math.max(1, Math.floor(years));
  if (annualBase === FIXED_PLAN_PRICES.annual) {
    if (y === 1) return FIXED_PLAN_PRICES.annual;
    if (y === 2) return FIXED_PLAN_PRICES.two_years;
    if (y === 3) return FIXED_PLAN_PRICES.three_years;
    if (y === 4) return FIXED_PLAN_PRICES.four_years;
    if (y === 5) return FIXED_PLAN_PRICES.five_years;
  }
  const discountRate = y >= 5 ? 0.76 : y === 4 ? 0.8 : y === 3 ? 0.87 : y === 2 ? 0.9 : 1;
  return Math.round(y * annualBase * discountRate);
}
