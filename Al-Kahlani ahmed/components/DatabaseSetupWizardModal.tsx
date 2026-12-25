import React, { useState } from 'react';
import { Check, Copy, Database, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { createDbKeyEscrowEnvelope } from '../utils/backupEncryption';
import { sanitizeDatabaseName } from '../utils/searchUtils';
import { getDeviceFingerprint } from '../utils/licenseEngine';

export interface DatabaseSetupWizardModalProps {
  open: boolean;
  tenantId: string;
  initialCompanyName: string;
  onComplete: (payload: { databaseName: string; companyName: string; configuredAt: string }) => void;
}

/**
 * Compact onboarding wizard shown immediately after creating a new account,
 * before the subscriber performs any accounting operation.
 * Prompts for the store/database name and an encryption passphrase (stored only as a wrapped key envelope — never plaintext).
 */
export function DatabaseSetupWizardModal({
  open,
  tenantId,
  initialCompanyName,
  onComplete,
}: DatabaseSetupWizardModalProps) {
  const [step, setStep] = useState<'setup' | 'recovery'>('setup');
  const [storeDbName, setStoreDbName] = useState(initialCompanyName || '');
  const [passphrase, setPassphrase] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [savedMeta, setSavedMeta] = useState<{
    databaseName: string;
    companyName: string;
    configuredAt: string;
  } | null>(null);
  const [copiedRecovery, setCopiedRecovery] = useState(false);
  const [copiedDevice, setCopiedDevice] = useState(false);

  if (!open) return null;

  const deviceId = getDeviceFingerprint();
  const slugPreview = sanitizeDatabaseName(storeDbName || initialCompanyName || 'my_store', 'my_store');

  const handleCopy = (val: string, kind: 'recovery' | 'device') => {
    navigator.clipboard?.writeText(val).catch(() => {});
    if (kind === 'recovery') {
      setCopiedRecovery(true);
      window.setTimeout(() => setCopiedRecovery(false), 1800);
    } else {
      setCopiedDevice(true);
      window.setTimeout(() => setCopiedDevice(false), 1800);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const cleanTitle = storeDbName.trim();
    if (cleanTitle.length < 2) {
      setError('يرجى إدخال اسم المحل / قاعدة البيانات.');
      return;
    }
    if (passphrase.trim().length < 6) {
      setError('رمز التشفير يجب أن يكون 6 أحرف أو أرقام على الأقل.');
      return;
    }
    if (passphrase.trim() !== confirmPass.trim()) {
      setError('رمز التشفير وتأكيده غير متطابقتين.');
      return;
    }
    setBusy(true);
    try {
      const dbSlug = sanitizeDatabaseName(cleanTitle, 'my_store');
      const { oneTimeRecoveryCode } = await createDbKeyEscrowEnvelope({
        tenantId,
        userPassphrase: passphrase.trim(),
      });
      const configuredAt = new Date().toISOString();
      setSavedMeta({
        databaseName: dbSlug,
        companyName: cleanTitle,
        configuredAt,
      });
      setRecoveryCode(oneTimeRecoveryCode);
      setPassphrase('');
      setConfirmPass('');
      setStep('recovery');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر إنشاء قاعدة البيانات المشفّرة.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="قم بإنشاء قاعدة البيانات"
      data-testid="database-setup-wizard-modal"
      className="fixed inset-0 z-[80] bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border-2 border-brand-600/70 dark:border-brand-500/60 rounded-2xl shadow-2xl overflow-hidden text-xs">
        <div className="px-4 py-3 bg-gradient-to-l from-brand-800 via-brand-700 to-brand-600 text-white flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
            <Database className="w-5 h-5 text-white" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display font-bold text-sm truncate">
              قم بإنشاء قاعدة البيانات
            </h2>
            <p className="text-[10.5px] text-white/85 truncate">
              الخطوة الأولى قبل أي عملية محاسبية — سمِّ القاعدة باسم محلك وشفّرها
            </p>
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-3.5">
          {step === 'setup' && (
            <form onSubmit={(e) => void handleCreate(e)} className="space-y-3">
              <div>
                <label
                  htmlFor="wizard-db-name"
                  className="block font-bold text-slate-800 dark:text-slate-100 mb-1"
                >
                  اسم قاعدة البيانات (اسم محلك / مؤسستك)
                </label>
                <input
                  id="wizard-db-name"
                  data-testid="wizard-db-name-input"
                  type="text"
                  required
                  value={storeDbName}
                  onChange={(e) => setStoreDbName(e.target.value)}
                  placeholder="مثال: متجر النور للتجارة"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-semibold text-sm focus:border-brand-600 focus:outline-none"
                />
                <div className="mt-1 flex items-center justify-between gap-2 text-[10.5px] text-slate-500 dark:text-slate-400">
                  <span>اسم القاعدة المسجّل:</span>
                  <span className="font-mono font-bold text-brand-700 dark:text-brand-200 truncate">
                    <bdi>{slugPreview}</bdi>
                    <span dir="ltr" className="opacity-75"> (.db)</span>
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="wizard-db-pass"
                    className="block font-bold text-slate-800 dark:text-slate-100 mb-1"
                  >
                    رمز التشفير (6 أحرف فأكثر)
                  </label>
                  <div className="relative">
                    <Lock className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="wizard-db-pass"
                      data-testid="wizard-db-pass-input"
                      type="password"
                      required
                      autoComplete="new-password"
                      value={passphrase}
                      onChange={(e) => setPassphrase(e.target.value)}
                      placeholder="••••••"
                      className="w-full h-10 pr-8 pl-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm focus:border-brand-600 focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label
                    htmlFor="wizard-db-confirm"
                    className="block font-bold text-slate-800 dark:text-slate-100 mb-1"
                  >
                    تأكيد رمز التشفير
                  </label>
                  <div className="relative">
                    <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="wizard-db-confirm"
                      data-testid="wizard-db-confirm-input"
                      type="password"
                      required
                      autoComplete="new-password"
                      value={confirmPass}
                      onChange={(e) => setConfirmPass(e.target.value)}
                      placeholder="••••••"
                      className="w-full h-10 pr-8 pl-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm focus:border-brand-600 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="p-2.5 rounded-lg bg-brand-50 dark:bg-slate-800/80 border border-brand-200 dark:border-slate-700 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[10px] font-bold text-brand-800 dark:text-brand-200">
                    معرّف جهازك (للتفعيل أو تجربة المزامنة)
                  </div>
                  <code dir="ltr" className="font-mono font-bold text-[11px] text-slate-900 dark:text-white break-all">
                    {deviceId}
                  </code>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(deviceId, 'device')}
                  className="h-8 px-2.5 rounded-md bg-brand-600 hover:bg-brand-700 text-white font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  {copiedDevice ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedDevice ? 'تم النسخ' : 'نسخ'}</span>
                </button>
              </div>

              <p className="text-[10.5px] text-slate-500 dark:text-slate-400 leading-relaxed">
                الفترة التجريبية مفعّلة محلياً داخل النظام. المزامنة السحابية متوقفة افتراضياً للمشتركين الجدد حتى تتواصل مع المطور لتحديد المدة.
              </p>

              {error && (
                <div
                  role="alert"
                  className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 font-semibold"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                data-testid="wizard-db-submit-btn"
                className="w-full h-10 rounded-lg bg-brand-600 hover:bg-brand-700 disabled:opacity-60 text-white font-bold text-xs cursor-pointer transition-colors"
              >
                {busy ? 'جارٍ إنشاء وتشفير القاعدة...' : 'إنشاء قاعدة البيانات والبدء'}
              </button>
            </form>
          )}

          {step === 'recovery' && savedMeta && (
            <div className="space-y-3">
              <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-300 dark:border-emerald-700 text-emerald-950 dark:text-emerald-200 space-y-1">
                <div className="font-bold flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>تم إنشاء قاعدة «{savedMeta.companyName}» وتشفيرها بنجاح!</span>
                </div>
                <p className="text-[11px]">
                  احفظ رمز الاستعادة الاحتياطي التالي الآن — يظهر مرة واحدة فقط لاسترداد القاعدة عند نسيان رمز التشفير.
                </p>
              </div>

              <div
                dir="ltr"
                data-testid="wizard-recovery-code"
                className="p-3 rounded-lg bg-slate-900 text-amber-300 font-mono font-extrabold text-sm text-center tracking-wider select-all"
              >
                {recoveryCode}
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => handleCopy(recoveryCode, 'recovery')}
                  className="flex-1 h-9 rounded-lg border border-slate-300 dark:border-slate-700 font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {copiedRecovery ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedRecovery ? 'تم النسخ' : 'نسخ رمز الاستعادة'}</span>
                </button>
                <button
                  type="button"
                  data-testid="wizard-continue-btn"
                  onClick={() => onComplete(savedMeta)}
                  className="flex-1 h-9 rounded-lg bg-brand-600 hover:bg-brand-700 text-white font-bold cursor-pointer"
                >
                  متابعة إلى النظام
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
