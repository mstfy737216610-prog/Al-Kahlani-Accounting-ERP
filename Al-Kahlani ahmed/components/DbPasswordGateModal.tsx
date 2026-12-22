import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  Lock,
  Printer,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  clearDbPassFailures,
  createDbKeyEscrowEnvelope,
  createTimedRecoveryRequest,
  getDbPassBackoffState,
  loadSavedDbKeyEscrowEnvelope,
  recordDbPassFailure,
  unwrapDbKeyWithPassphrase,
  verifyRecoveryCodeOrSignedToken,
  type DbKeyEscrowEnvelope,
} from '../utils/backupEncryption';

export interface DbPasswordGateModalProps {
  open: boolean;
  mode: 'unlock' | 'setup';
  tenantId: string;
  officeName: string;
  onClose: () => void;
  onSuccess: (info: { keyId: string; changedPassword: boolean }) => void;
}

export function DbPasswordGateModal({
  open,
  mode,
  tenantId,
  officeName,
  onClose,
  onSuccess,
}: DbPasswordGateModalProps) {
  const [view, setView] = useState<'pass' | 'forgot' | 'force_reset' | 'show_recovery_code'>(
    mode === 'setup' ? 'force_reset' : 'pass'
  );
  const [passphrase, setPassphrase] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [recoveryInput, setRecoveryInput] = useState('');
  const [generatedReqCode, setGeneratedReqCode] = useState('');
  const [oneTimeCode, setOneTimeCode] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [lockSeconds, setLockSeconds] = useState(0);
  const [envelope, setEnvelope] = useState<DbKeyEscrowEnvelope | null>(null);

  useEffect(() => {
    if (!open) return;
    setEnvelope(loadSavedDbKeyEscrowEnvelope());
    setView(mode === 'setup' ? 'force_reset' : 'pass');
    setPassphrase('');
    setConfirmPass('');
    setRecoveryInput('');
    setError('');
    setOneTimeCode('');
    setCopiedCode(false);
    setLockSeconds(getDbPassBackoffState().remainingSeconds);
  }, [open, mode]);

  useEffect(() => {
    if (!open || lockSeconds <= 0) return;
    const t = window.setInterval(() => {
      setLockSeconds(getDbPassBackoffState().remainingSeconds);
    }, 1000);
    return () => window.clearInterval(t);
  }, [open, lockSeconds]);

  if (!open) return null;

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const backoff = getDbPassBackoffState();
    if (backoff.isLocked) {
      setLockSeconds(backoff.remainingSeconds);
      setError(`تم إيقاف المحاولات مؤقتاً — يرجى الانتظار ${backoff.remainingSeconds} ثانية.`);
      return;
    }
    const saved = envelope || loadSavedDbKeyEscrowEnvelope();
    if (!saved) {
      setView('force_reset');
      return;
    }
    setBusy(true);
    try {
      const ok = await unwrapDbKeyWithPassphrase(saved, passphrase);
      if (!ok) {
        const fail = recordDbPassFailure();
        setLockSeconds(fail.lockSeconds);
        setError(
          fail.lockSeconds > 0
            ? `كلمة مرور القاعدة غير صحيحة. تم تفعيل تأخير مؤقت لمدة ${fail.lockSeconds} ثانية.`
            : 'كلمة مرور قاعدة البيانات غير صحيحة.'
        );
        return;
      }
      clearDbPassFailures();
      onSuccess({ keyId: saved.keyId, changedPassword: false });
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateRequest = () => {
    const saved = envelope || loadSavedDbKeyEscrowEnvelope();
    if (!saved) {
      setError('لا يوجد غلاف تشفير مسجل لإنشاء طلب استعادة.');
      return;
    }
    const req = createTimedRecoveryRequest({
      tenantId,
      officeName,
      envelope: saved,
    });
    setGeneratedReqCode(req.requestCode);
    setError('');
  };

  const handleVerifyRecovery = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const saved = envelope || loadSavedDbKeyEscrowEnvelope();
    if (!saved) {
      setError('لا توجد قاعدة بيانات مقفلة للاستعادة.');
      return;
    }
    const res = verifyRecoveryCodeOrSignedToken({
      inputCode: recoveryInput,
      envelope: saved,
    });
    if (!res.ok) {
      recordDbPassFailure();
      setError(res.error || 'رمز الاستعادة غير صالح.');
      return;
    }
    clearDbPassFailures();
    setPassphrase('');
    setConfirmPass('');
    setView('force_reset');
  };

  const handleSetupNewPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (passphrase.trim().length < 6) {
      setError('كلمة مرور قاعدة البيانات يجب أن تكون 6 أحرف أو أرقام على الأقل.');
      return;
    }
    if (passphrase.trim() !== confirmPass.trim()) {
      setError('كلمة المرور وتأكيدها غير متطابقتين.');
      return;
    }
    setBusy(true);
    try {
      const { envelope: nextEnv, oneTimeRecoveryCode } = await createDbKeyEscrowEnvelope({
        tenantId,
        userPassphrase: passphrase.trim(),
      });
      setEnvelope(nextEnv);
      setOneTimeCode(oneTimeRecoveryCode);
      setPassphrase('');
      setConfirmPass('');
      clearDbPassFailures();
      setView('show_recovery_code');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر حفظ كلمة مرور القاعدة.');
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = (val: string) => {
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1800);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="حماية قاعدة البيانات المشفّرة"
      data-testid="db-password-gate-modal"
      className="fixed inset-0 z-[70] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden text-xs">
        <div className="px-4 py-3 bg-[#154682] text-white flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-display font-bold text-sm">
            <Lock className="w-4 h-4 text-amber-300" />
            <span>حماية قاعدة البيانات (SQLCipher)</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="p-1 rounded-lg hover:bg-white/15 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {view === 'pass' && (
            <form onSubmit={(e) => void handleUnlock(e)} className="space-y-3">
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                أدخل <strong>كلمة المرور الخاصة بقاعدة البيانات</strong> لفتحها أو استعادتها بأمان. لا يُحفظ النص الصريح لكلمة المرور داخل التطبيق أو الاستضافة.
              </p>
              <input
                type="password"
                data-testid="db-gate-pass-input"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                placeholder="كلمة مرور قاعدة البيانات"
                autoComplete="off"
                disabled={lockSeconds > 0}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm"
              />
              {error && (
                <div role="alert" className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 font-semibold">
                  {error}
                </div>
              )}
              <button
                type="submit"
                disabled={busy || lockSeconds > 0}
                className="w-full h-10 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold cursor-pointer"
              >
                {lockSeconds > 0 ? `انتظر ${lockSeconds} ثانية...` : 'فتح قاعدة البيانات'}
              </button>
              <button
                type="button"
                data-testid="db-gate-forgot-btn"
                onClick={() => {
                  setError('');
                  setView('forgot');
                }}
                className="w-full h-9 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 font-bold cursor-pointer"
              >
                نسيت كلمة المرور — طلب استعادة من المطور
              </button>
            </form>
          )}

          {view === 'forgot' && (
            <div className="space-y-3">
              <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-200 space-y-1.5">
                <div className="font-bold flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>استعادة القاعدة عبر رمز الاسترداد أو المطور</span>
                </div>
                <p className="text-[11px] leading-relaxed">
                  يُنشأ طلب استعادة موقوت (24 ساعة) بدون إرسال أي كلمة مرور صريحة، أو يمكنك استخدام رمز الاستعادة الاحتياطي الذي ظهر مرة واحدة عند إنشاء القاعدة.
                </p>
              </div>

              <button
                type="button"
                onClick={handleGenerateRequest}
                className="w-full h-9 rounded-lg bg-[#154682] hover:bg-[#103665] text-white font-bold cursor-pointer"
              >
                إنشاء رمز طلب استعادة موقوت للمطور
              </button>

              {generatedReqCode && (
                <div className="p-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 flex items-center justify-between gap-2">
                  <code dir="ltr" className="font-mono font-bold text-slate-900 dark:text-white break-all">
                    {generatedReqCode}
                  </code>
                  <button
                    type="button"
                    onClick={() => handleCopy(generatedReqCode)}
                    className="p-1.5 rounded-md bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 cursor-pointer shrink-0"
                    aria-label="نسخ رمز الطلب"
                  >
                    {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              )}

              <form onSubmit={handleVerifyRecovery} className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                <label className="block font-bold text-slate-700 dark:text-slate-200">
                  رمز الاستعادة الموقّع أو رمز الاسترداد الاحتياطي:
                </label>
                <input
                  type="text"
                  dir="ltr"
                  data-testid="db-gate-recovery-input"
                  value={recoveryInput}
                  onChange={(e) => setRecoveryInput(e.target.value)}
                  placeholder="ALK-REC-XXXX-XXXX-XXXX-XXXX"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-center"
                />
                {error && (
                  <div role="alert" className="p-2 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-300 text-red-700 dark:text-red-300 font-semibold">
                    {error}
                  </div>
                )}
                <div className="flex gap-2">
                  <button
                    type="submit"
                    className="flex-1 h-9 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                  >
                    التحقق وفتح القاعدة
                  </button>
                  <button
                    type="button"
                    onClick={() => setView('pass')}
                    className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer"
                  >
                    رجوع
                  </button>
                </div>
              </form>
            </div>
          )}

          {view === 'force_reset' && (
            <form onSubmit={(e) => void handleSetupNewPassword(e)} className="space-y-3">
              <div className="p-2.5 rounded-lg bg-sky-50 dark:bg-sky-950/35 border border-sky-200 dark:border-sky-800 text-sky-900 dark:text-sky-200 font-semibold flex items-center gap-1.5">
                <KeyRound className="w-4 h-4 shrink-0" />
                <span>تعيين كلمة مرور جديدة لقاعدة البيانات (التشفير المغلّف)</span>
              </div>
              <input
                type="password"
                data-testid="db-gate-new-pass"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                placeholder="كلمة مرور جديدة (6 أحرف فأكثر)"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm"
              />
              <input
                type="password"
                data-testid="db-gate-confirm-pass"
                value={confirmPass}
                onChange={(e) => setConfirmPass(e.target.value)}
                placeholder="تأكيد كلمة المرور الجديدة"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm"
              />
              {error && (
                <div role="alert" className="p-2 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-300 text-red-700 dark:text-red-300 font-semibold">
                  {error}
                </div>
              )}
              <button
                type="submit"
                disabled={busy}
                className="w-full h-10 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
              >
                حفظ كلمة المرور وتوليد رمز الاستعادة الاحتياطي
              </button>
            </form>
          )}

          {view === 'show_recovery_code' && (
            <div className="space-y-3">
              <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-300 dark:border-emerald-700 text-emerald-950 dark:text-emerald-200 space-y-1">
                <div className="font-bold flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>تم حفظ كلمة المرور — احفظ رمز الاستعادة الاحتياطي الآن!</span>
                </div>
                <p className="text-[11px]">
                  يظهر هذا الرمز <strong>مرة واحدة فقط</strong> ولن يُعرض مجدداً. احتفظ به مطبوعاً أو في مكان آمن لاستعادة القاعدة عند نسيان كلمة المرور.
                </p>
              </div>
              <div
                dir="ltr"
                data-testid="db-gate-onetime-code"
                className="p-3 rounded-lg bg-slate-900 text-amber-300 font-mono font-extrabold text-sm text-center tracking-wider select-all"
              >
                {oneTimeCode}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => handleCopy(oneTimeCode)}
                  className="flex-1 h-9 rounded-lg border border-slate-300 dark:border-slate-700 font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {copiedCode ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedCode ? 'تم النسخ' : 'نسخ الرمز'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="flex-1 h-9 rounded-lg border border-slate-300 dark:border-slate-700 font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>طباعة</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (envelope) onSuccess({ keyId: envelope.keyId, changedPassword: true });
                  onClose();
                }}
                className="w-full h-10 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
              >
                تم الحفظ — متابعة
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
