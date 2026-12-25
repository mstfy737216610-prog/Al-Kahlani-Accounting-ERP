import React, { useMemo, useState } from 'react';
import {
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  KeyRound,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Unlock,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { addDaysToIso } from '../utils/rules';
import {
  MAX_LICENSE_YEARS,
  MIN_LICENSE_YEARS,
  countMarkerDigits,
  generateCloudSyncGrantToken,
  generateHardwareLicenseKey,
  getDeviceFingerprint,
  getExpectedDigitCounts,
  hashMasterKey,
  isLicenseLockEnforced,
  loadStoredActivation,
  saveStoredActivation,
  setLicenseLockEnforced,
  validateHardwareLicenseKey,
  type GeneratedLicenseResult,
  type GeneratedSyncGrantResult,
  type LicenseValidationResult,
} from '../utils/licenseEngine';

export function LicenseGeneratorPanel() {
  const { todayIso, pushToast, saveSubscription } = useStore();
  const currentDeviceFp = useMemo(() => getDeviceFingerprint(), []);

  // Generator state
  const [officeName, setOfficeName] = useState('');
  const [ownerNameDraft, setOwnerNameDraft] = useState('');
  const [phoneDraft, setPhoneDraft] = useState('');
  const [clientFp, setClientFp] = useState(currentDeviceFp);
  const [years, setYears] = useState<number>(1);
  const [maxBranches, setMaxBranches] = useState<number>(3);
  const [issueDate, setIssueDate] = useState(todayIso);
  const [saveToSubscribers, setSaveToSubscribers] = useState(true);
  const [generated, setGenerated] = useState<GeneratedLicenseResult | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);

  // Validator simulator state
  const [testKey, setTestKey] = useState('');
  const [testFp, setTestFp] = useState(currentDeviceFp);
  const [testDate, setTestDate] = useState(todayIso);
  const [testResult, setTestResult] = useState<LicenseValidationResult | null>(null);

  // Master key hash builder (so owner can generate SHA-256 hash of their own secret)
  const [customMasterRaw, setCustomMasterRaw] = useState('');
  const [copiedHash, setCopiedHash] = useState(false);

  // Client lock-mode simulation toggle
  const [lockEnforced, setLockEnforcedState] = useState(() => isLicenseLockEnforced());
  const [storedActivation, setStoredActivation] = useState(() => loadStoredActivation());

  // Timed Cloud Sync Grant generator
  const [syncDeviceFp, setSyncDeviceFp] = useState(currentDeviceFp);
  const [syncDays, setSyncDays] = useState<number>(30);
  const [syncIssueDate, setSyncIssueDate] = useState(todayIso);
  const [generatedSync, setGeneratedSync] = useState<GeneratedSyncGrantResult | null>(null);
  const [copiedSyncToken, setCopiedSyncToken] = useState(false);

  const handleGenerateSyncGrant = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = generateCloudSyncGrantToken({
        deviceFingerprint: syncDeviceFp,
        days: syncDays,
        issueDate: syncIssueDate,
      });
      setGeneratedSync(res);
      setCopiedSyncToken(false);
      pushToast('success', `تم توليد رمز مزامنة سحابية لمدة ${res.days} يوماً (حتى ${res.expiresAt}).`);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'تعذّر توليد رمز المزامنة.');
    }
  };

  const previewCounts = useMemo(
    () => getExpectedDigitCounts(Math.max(MIN_LICENSE_YEARS, Math.min(MAX_LICENSE_YEARS, years || 1))),
    [years]
  );

  const handleGenerate = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const safeYears = Math.max(MIN_LICENSE_YEARS, Math.min(MAX_LICENSE_YEARS, years || 1));
      const safeBranches = Math.max(1, Math.min(50, maxBranches || 1));
      const res = generateHardwareLicenseKey({
        deviceFingerprint: clientFp,
        years: safeYears,
        issueDate,
      });
      setGenerated(res);
      setTestKey(res.key);
      setTestFp(clientFp);
      setTestDate(issueDate);
      setTestResult(null);
      setCopiedKey(false);

      if (saveToSubscribers && officeName.trim()) {
        saveSubscription({
          officeName: officeName.trim(),
          ownerName: ownerNameDraft.trim() || 'مدير الشركة',
          phone: phoneDraft.trim(),
          city: '—',
          licenseKey: res.key,
          plan: safeYears >= 2 ? 'annual' : 'annual',
          startDate: issueDate,
          endDate: addDaysToIso(issueDate, safeYears * 365),
          amount: safeYears * 25000,
          isPaid: true,
          status: 'active',
          maxBranches: safeBranches,
          notes: `مفتاح مولّد لمدة ${safeYears} سنة · حد الفروع: ${safeBranches}`,
        });
      }

      pushToast(
        'success',
        `تم توليد مفتاح اشتراك مرتبط بمعرّف الجهاز لمدة ${res.years} ${res.years === 1 ? 'سنة' : 'سنوات'} (حد الفروع: ${safeBranches}).`
      );
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'تعذر توليد المفتاح.');
    }
  };

  const handleValidate = (e: React.FormEvent) => {
    e.preventDefault();
    const res = validateHardwareLicenseKey({
      key: testKey,
      currentDeviceFingerprint: testFp,
      referenceDate: testDate,
    });
    setTestResult(res);
  };

  const handleCopy = (text: string, which: 'key' | 'fp' | 'hash') => {
    navigator.clipboard?.writeText(text).catch(() => {});
    if (which === 'key') {
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 1800);
    } else if (which === 'hash') {
      setCopiedHash(true);
      setTimeout(() => setCopiedHash(false), 1800);
    }
    pushToast('info', 'تم النسخ إلى الحافظة.');
  };

  const handleToggleLock = (next: boolean) => {
    setLicenseLockEnforced(next);
    setLockEnforcedState(next);
    window.dispatchEvent(new CustomEvent('alk-license-state-changed'));
    pushToast(
      next ? 'warning' : 'info',
      next
        ? 'تم تفعيل وضع القفل الإلزامي للعملاء (يتطلب مفتاحاً صالحاً أو مفتاح الماستر).'
        : 'تم تعطيل وضع القفل الإلزامي (الوضع التجريبي المفتوح).'
    );
  };

  const handleClearActivation = () => {
    saveStoredActivation(null);
    setStoredActivation(null);
    window.dispatchEvent(new CustomEvent('alk-license-state-changed'));
    pushToast('info', 'تم مسح التفعيل المحلي على هذا المتصفح.');
  };

  const liveCounts = useMemo(() => {
    const clean = generated ? generated.key.replace(/^ALK-/, '').replace(/-/g, '') : '';
    return clean ? countMarkerDigits(clean) : null;
  }, [generated]);

  return (
    <div className="space-y-5 text-xs">
      {/* Top Info Strip: Multi-Device Compatibility & Lock Enforcement Toggle */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-brand-50 dark:bg-emerald-950/60 text-brand-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <Cpu className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-[11px] text-slate-500">
              معرّف المعاينة المحلي (يعمل الاشتراك على مختلف أجهزة الفروع دون حظر)
            </div>
            <div className="flex items-center gap-2 mt-0.5">
              <code dir="ltr" className="font-mono font-bold text-sm text-slate-900 dark:text-slate-100">
                {currentDeviceFp}
              </code>
              <button
                type="button"
                onClick={() => handleCopy(currentDeviceFp, 'fp')}
                className="text-brand-700 dark:text-emerald-400 hover:underline cursor-pointer"
              >
                نسخ
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {storedActivation && (
            <button
              type="button"
              onClick={handleClearActivation}
              className="h-8 px-3 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              مسح التفعيل المحلي ({storedActivation.isMaster ? 'ماستر' : `${storedActivation.years} سنة`})
            </button>
          )}
          <button
            type="button"
            onClick={() => handleToggleLock(!lockEnforced)}
            className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg font-semibold border cursor-pointer ${
              lockEnforced
                ? 'bg-red-50 dark:bg-red-950/40 border-red-300 dark:border-red-800 text-red-700 dark:text-red-300'
                : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            {lockEnforced ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
            <span>{lockEnforced ? 'وضع القفل الإلزامي: مفعّل' : 'تفعيل وضع قفل العميل'}</span>
          </button>
        </div>
      </div>

      {/* Main 2-Column Split: Generator + Live Validator */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Column 1: Encrypted Key Generator (7 cols) */}
        <form
          onSubmit={handleGenerate}
          className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
        >
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-display font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-brand-600" />
              <span>مولّد مفاتيح الاشتراك المشفرة (متعددة الأجهزة والفروع)</span>
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              يولّد مفتاحاً بالمدة والحد الأقصى للفروع (max_branches) مع توقيع SHA-256 — يعمل على أي هاتف فرع دون حظر بصمة
            </p>
          </div>

          <div className="p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="gen-office" className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  اسم الشركة / المكتب (للحفظ)
                </label>
                <input
                  id="gen-office"
                  type="text"
                  value={officeName}
                  onChange={(e) => setOfficeName(e.target.value)}
                  placeholder="مثال: مكتب الكحلاني الزراعي"
                  className="w-full h-9 px-3 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="gen-owner" className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  اسم المالك / المدير
                </label>
                <input
                  id="gen-owner"
                  type="text"
                  value={ownerNameDraft}
                  onChange={(e) => setOwnerNameDraft(e.target.value)}
                  placeholder="الاسم الكامل"
                  className="w-full h-9 px-3 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="gen-phone" className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  رقم الجوال
                </label>
                <input
                  id="gen-phone"
                  type="text"
                  dir="ltr"
                  value={phoneDraft}
                  onChange={(e) => setPhoneDraft(e.target.value)}
                  placeholder="77XXXXXXX"
                  className="w-full h-9 px-3 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-right"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="gen-fp" className="font-medium text-slate-700 dark:text-slate-300">
                  معرّف جهاز المشترك (مربوط بالجهاز لمنع النقل)
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setClientFp(currentDeviceFp);
                    navigator.clipboard?.writeText(currentDeviceFp).catch(() => {});
                  }}
                  className="text-[11px] text-brand-700 dark:text-emerald-400 hover:underline cursor-pointer"
                >
                  استخدام ونسخ معرّف هذا الجهاز
                </button>
              </div>
              <input
                id="gen-fp"
                type="text"
                dir="ltr"
                required
                value={clientFp}
                onChange={(e) => setClientFp(e.target.value)}
                placeholder="ALK-XXXX-XXXX-XXXX-XXXX"
                className="w-full h-10 px-3 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-right"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label htmlFor="gen-years" className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  مدة الاشتراك (1 إلى 15 سنة)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="gen-years"
                    type="number"
                    min={MIN_LICENSE_YEARS}
                    max={MAX_LICENSE_YEARS}
                    value={years}
                    onChange={(e) => setYears(Math.max(1, Math.min(15, Number(e.target.value) || 1)))}
                    className="w-20 h-10 px-3 num font-bold bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                  <div className="flex items-center gap-1 flex-wrap">
                    {[1, 2, 3, 5].map((y) => (
                      <button
                        key={y}
                        type="button"
                        onClick={() => setYears(y)}
                        className={`px-2 h-8 rounded-md font-semibold num cursor-pointer ${
                          years === y
                            ? 'bg-brand-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                        }`}
                      >
                        {y}س
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <label htmlFor="gen-branches" className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  حد الفروع (max_branches)
                </label>
                <div className="flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-brand-600 shrink-0" />
                  <input
                    id="gen-branches"
                    data-testid="gen-max-branches"
                    type="number"
                    min={1}
                    max={50}
                    value={maxBranches}
                    onChange={(e) => setMaxBranches(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
                    className="w-full h-10 px-3 num font-bold bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="gen-date" className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  تاريخ بدء الصلاحية
                </label>
                <input
                  id="gen-date"
                  type="date"
                  value={issueDate}
                  onChange={(e) => setIssueDate(e.target.value)}
                  className="w-full h-10 px-3 num bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>

            {officeName.trim().length > 0 && (
              <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer font-semibold">
                <input
                  type="checkbox"
                  checked={saveToSubscribers}
                  onChange={(e) => setSaveToSubscribers(e.target.checked)}
                  className="accent-brand-600"
                />
                <span>حفظ الاشتراك تلقائياً في سجل المشتركين ({maxBranches} فروع · {years} سنة)</span>
              </label>
            )}

            {/* Live Scattered Digit-Count Matrix Preview */}
            <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5">
              <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-2">
                خريطة تكرار الأرقام المتفرقة لمدة ({years} {years === 1 ? 'سنة' : years === 2 ? 'سنتين' : 'سنوات'}):
              </div>
              <div className="grid grid-cols-4 gap-2 text-center">
                {(['5', '7', '8', '9'] as const).map((digit) => (
                  <div key={digit} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg py-2 px-1">
                    <div className="text-[11px] text-slate-500">الرقم {digit}</div>
                    <div className="text-lg font-bold font-mono text-brand-700 dark:text-emerald-400">
                      {previewCounts[digit]}×
                    </div>
                  </div>
                ))}
              </div>
              <div className="text-[10px] text-slate-500 mt-2">
                القاعدة: الرقم 5 = (السنوات + 1) · الرقم 7 = (السنوات × 2) · الرقم 8 = (السنوات + 2) · الرقم 9 = (السنوات إذا ≥ 2).
              </div>
            </div>

            <button
              type="submit"
              data-testid="generate-license-submit-btn"
              className="w-full h-10 bg-brand-600 hover:bg-brand-700 text-white font-semibold rounded-lg transition-colors cursor-pointer"
            >
              توليد مفتاح اشتراك مشفر ({years} سنة · {maxBranches} فروع)
            </button>

            {generated && (
              <div className="bg-brand-50/70 dark:bg-emerald-950/30 border border-brand-200 dark:border-emerald-800 rounded-xl p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-brand-900 dark:text-emerald-200">
                    المفتاح الجاهز للإرسال للعميل
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy(generated.key, 'key')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-brand-600 hover:bg-brand-700 text-white rounded-md font-medium cursor-pointer"
                  >
                    {copiedKey ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKey ? 'تم النسخ' : 'نسخ المفتاح'}</span>
                  </button>
                </div>
                <div
                  dir="ltr"
                  data-testid="generated-license-key"
                  className="font-mono text-sm font-bold tracking-wider break-all bg-white dark:bg-slate-950 border border-brand-200 dark:border-emerald-900 rounded-lg p-3 text-slate-900 dark:text-emerald-300 select-all"
                >
                  {generated.key}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                  <span>
                    المدة: <strong className="num">{generated.years}</strong> سنة · الفروع:{' '}
                    <strong className="num">{maxBranches}</strong> · ينتهي في:{' '}
                    <strong className="num">{generated.expiresAt}</strong>
                  </span>
                  {liveCounts && (
                    <span className="font-mono">
                      5:{liveCounts['5']} | 7:{liveCounts['7']} | 8:{liveCounts['8']} | 9:{liveCounts['9']}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        </form>

        {/* Column 2: Validator Simulator + Master Key Hash Tool (5 cols) */}
        <div className="lg:col-span-5 space-y-5">
          <form
            onSubmit={handleValidate}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-display font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-brand-600" />
                <span>فحص واختبار المفتاح (Validator)</span>
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                اختبر صلاحية المفتاح عبر الأجهزة المختلفة أو إضافة رقم زائد أو تقديم التاريخ
              </p>
            </div>
            <div className="p-5 space-y-3">
              <div>
                <label htmlFor="val-key" className="block text-slate-600 dark:text-slate-400 mb-1">
                  المفتاح المراد فحصه (أو مفتاح الماستر)
                </label>
                <textarea
                  id="val-key"
                  dir="ltr"
                  rows={2}
                  value={testKey}
                  onChange={(e) => setTestKey(e.target.value)}
                  placeholder="ALK-..."
                  className="w-full p-2.5 font-mono text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="val-fp" className="block text-slate-600 dark:text-slate-400 mb-1">
                    المرجع المختَبَر (للمحاكاة)
                  </label>
                  <input
                    id="val-fp"
                    type="text"
                    dir="ltr"
                    value={testFp}
                    onChange={(e) => setTestFp(e.target.value)}
                    className="w-full h-9 px-2 font-mono text-[11px] bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="val-date" className="block text-slate-600 dark:text-slate-400 mb-1">
                    تاريخ الفحص
                  </label>
                  <input
                    id="val-date"
                    type="date"
                    value={testDate}
                    onChange={(e) => setTestDate(e.target.value)}
                    className="w-full h-9 px-2 num text-[11px] bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="w-full h-9 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold rounded-lg hover:opacity-90 cursor-pointer"
              >
                تشغيل التحقق المحلي
              </button>

              {testResult && (
                <div
                  role="status"
                  className={`p-3 rounded-lg border text-xs space-y-1 ${
                    testResult.valid
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                      : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-800 dark:text-red-300'
                  }`}
                >
                  <div className="font-bold flex items-center gap-1.5">
                    {testResult.valid ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                    ) : (
                      <ShieldAlert className="w-4 h-4 shrink-0" />
                    )}
                    <span>{testResult.isMaster ? 'مفتاح ماستر (مدير النظام)' : testResult.valid ? 'مفتاح صالح ومطابق' : 'مفتاح مرفوض'}</span>
                  </div>
                  <p>{testResult.message}</p>
                  {testResult.digitCounts && (
                    <div className="font-mono text-[10px] opacity-80" dir="ltr">
                      Counts → 5:{testResult.digitCounts['5']} · 7:{testResult.digitCounts['7']} · 8:{testResult.digitCounts['8']} · 9:{testResult.digitCounts['9']}
                    </div>
                  )}
                </div>
              )}
            </div>
          </form>

          {/* Master Key Hash Builder */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-display font-bold text-slate-900 dark:text-slate-100">
              تجهيز بصمة مفتاح الماستر السري الخاص بك
            </h3>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              اكتب مفتاحك السري الخاص لتحصل على بصمة SHA-256 تضعها في متغير البيئة{' '}
              <code className="font-mono">VITE_MASTER_LICENSE_HASH</code> حتى لا يظهر المفتاح كنص صريح داخل الكود.
            </p>
            <input
              type="text"
              dir="ltr"
              value={customMasterRaw}
              onChange={(e) => setCustomMasterRaw(e.target.value)}
              placeholder="مثال: KAHLANI-MASTER-7788-PRIVATE"
              className="w-full h-9 px-3 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            {customMasterRaw.trim().length > 0 && (
              <div className="space-y-1.5">
                <div
                  dir="ltr"
                  className="font-mono text-[10px] break-all p-2.5 bg-slate-100 dark:bg-slate-950 rounded border border-slate-200 dark:border-slate-800"
                >
                  {hashMasterKey(customMasterRaw)}
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(hashMasterKey(customMasterRaw), 'hash')}
                  className="text-[11px] text-brand-700 dark:text-emerald-400 font-semibold hover:underline cursor-pointer"
                >
                  {copiedHash ? 'تم نسخ بصمة SHA-256' : 'نسخ البصمة SHA-256'}
                </button>
              </div>
            )}
          </div>
          {/* Timed Cloud Sync Grant Generator */}
          <form
            onSubmit={handleGenerateSyncGrant}
            data-testid="sync-grant-generator-panel"
            className="bg-white dark:bg-slate-900 border border-brand-200 dark:border-slate-700 rounded-xl p-5 space-y-3"
          >
            <h3 className="text-sm font-display font-bold text-brand-900 dark:text-brand-200 flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-brand-600" />
              <span>تفعيل مزامنة سحابية بمدة محددة (SYN)</span>
            </h3>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              المزامنة السحابية متوقفة افتراضياً للمشتركين الجدد. أدخل معرّف جهاز المشترك وحدد المدة بالأيام لتوليد رمز موقّت يتوقف تلقائياً عند انتهاء المدة.
            </p>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="sync-grant-fp" className="text-slate-600 dark:text-slate-300 font-medium">
                  معرّف جهاز المشترك
                </label>
                <button
                  type="button"
                  onClick={() => setSyncDeviceFp(currentDeviceFp)}
                  className="text-[10.5px] text-brand-700 dark:text-brand-200 hover:underline cursor-pointer"
                >
                  تعبئة معرّف هذا الجهاز
                </button>
              </div>
              <input
                id="sync-grant-fp"
                type="text"
                dir="ltr"
                required
                value={syncDeviceFp}
                onChange={(e) => setSyncDeviceFp(e.target.value)}
                placeholder="ALK-XXXX-XXXX-XXXX-XXXX"
                className="w-full h-9 px-3 font-mono text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="sync-grant-days" className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                  مدة التجربة / التفعيل (أيام)
                </label>
                <input
                  id="sync-grant-days"
                  type="number"
                  min={1}
                  max={3650}
                  value={syncDays}
                  onChange={(e) => setSyncDays(Math.max(1, Math.min(3650, Number(e.target.value) || 7)))}
                  className="w-full h-9 px-2.5 num font-bold bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="sync-grant-date" className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                  تاريخ البدء
                </label>
                <input
                  id="sync-grant-date"
                  type="date"
                  value={syncIssueDate}
                  onChange={(e) => setSyncIssueDate(e.target.value)}
                  className="w-full h-9 px-2 num bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>
            <div className="flex items-center gap-1 flex-wrap">
              {[7, 14, 30, 90, 365].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setSyncDays(d)}
                  className={`px-2 h-7 rounded text-[11px] font-semibold num cursor-pointer ${
                    syncDays === d
                      ? 'bg-brand-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {d} يوم
                </button>
              ))}
            </div>
            <button
              type="submit"
              data-testid="generate-sync-grant-btn"
              className="w-full h-9 bg-brand-600 hover:bg-brand-700 text-white font-bold rounded-lg cursor-pointer"
            >
              توليد رمز مزامنة مؤقت ({syncDays} يوماً)
            </button>
            {generatedSync && (
              <div className="p-3 rounded-lg bg-brand-50 dark:bg-slate-950 border border-brand-200 dark:border-slate-700 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-brand-900 dark:text-brand-200">
                    ينتهي في: <span className="num">{generatedSync.expiresAt}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(generatedSync.token).catch(() => {});
                      setCopiedSyncToken(true);
                      window.setTimeout(() => setCopiedSyncToken(false), 1800);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-brand-600 hover:bg-brand-700 text-white rounded-md font-semibold cursor-pointer"
                  >
                    {copiedSyncToken ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedSyncToken ? 'تم النسخ' : 'نسخ الرمز'}</span>
                  </button>
                </div>
                <div
                  dir="ltr"
                  data-testid="generated-sync-grant-token"
                  className="font-mono text-xs font-bold break-all bg-white dark:bg-slate-900 p-2 rounded border border-brand-200 dark:border-slate-700 select-all"
                >
                  {generatedSync.token}
                </div>
              </div>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}
