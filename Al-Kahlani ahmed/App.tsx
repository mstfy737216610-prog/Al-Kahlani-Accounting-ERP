import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, CloudDownload, Copy, Eye, EyeOff, KeyRound, Loader2, Lock, ShieldCheck } from 'lucide-react';
import { StoreProvider, useStore } from './context/StoreContext';
import { LoginScreen } from './components/LoginScreen';
import { OwnerPortalView } from './components/OwnerPortalView';
import { DatabaseSetupWizardModal } from './components/DatabaseSetupWizardModal';
import { Layout } from './components/Layout';
import { DashboardView } from './components/DashboardView';
import { DefinitionsHubView } from './components/DefinitionsHubView';
import { InvoicesView } from './components/InvoicesView';
import { QuotesView } from './components/QuotesView';
import { VouchersView } from './components/VouchersView';
import { TransfersView } from './components/TransfersView';
import { WarehouseEntriesView } from './components/WarehouseEntriesView';
import { WarehousesHubView } from './components/WarehousesHubView';
import { InventoryView } from './components/InventoryView';
import { PartiesView } from './components/PartiesView';
import { RegionsView } from './components/RegionsView';
import { AccountingView } from './components/AccountingView';
import { ReportsView } from './components/ReportsView';
import { CustomerMapView } from './components/CustomerMapView';
import { FinanceHubView } from './components/FinanceHubView';
import { OperationsHubView } from './components/OperationsHubView';
import { WorkspaceHubView } from './components/WorkspaceHubView';
import { AdminView } from './components/AdminView';
import { SubscriptionsView } from './components/SubscriptionsView';
import { SettingsView } from './components/SettingsView';
import { SyncMergeView } from './components/SyncMergeView';
import { AuditLogView } from './components/AuditLogView';
import { AlertsCenterView } from './components/AlertsCenterView';
import { MobileAppShell } from './mobile/MobileAppShell';
import { useDeviceLayout } from './hooks/useDeviceLayout';
import { checkAndroidSecurityIntegrity, getAndroidBridge } from './utils/databaseEngine';
import { resolveTenantId } from './utils/cloudSyncService';
import {
  DEFAULT_TRIAL_DAYS,
  evaluateAppLockState,
  getDeviceFingerprint,
  isLicenseLockEnforced,
  loadLastSeenEpochDay,
  loadStoredActivation,
  saveStoredActivation,
  validateHardwareLicenseKey,
} from './utils/licenseEngine';
import { isLocallyActivatedByOrgImport } from './utils/backupSyncEngine';
import {
  inspectIncomingDatabasePayload,
  pickNativeBackupFromDrive,
  type InspectedIncomingPayload,
} from './utils/driveTransfer';

function MapsQuotaBanner() {
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  useEffect(() => {
    const handler = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handler);
    return () => window.removeEventListener('gmp-quota-exceeded', handler);
  }, []);

  if (!quotaExceeded) return null;

  return (
    <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm no-print">
      <span>
        تم الوصول إلى حد استخدام خدمة الخرائط مؤقتاً. يرجى المحاولة لاحقاً أو مراجعة إعدادات حساب الخرائط.
      </span>
    </div>
  );
}

function LicenseLockScreen({
  reasonMessage,
  onUnlocked,
}: {
  reasonMessage: string;
  onUnlocked: (isMaster: boolean) => void;
}) {
  const { state, todayIso, login, restoreBackup, importOrganizationFile, joinBranchWithKey } = useStore();
  const fp = useMemo(() => getDeviceFingerprint(), []);
  const fileRef = useRef<HTMLInputElement>(null);
  const [joinKeyInput, setJoinKeyInput] = useState('');
  const [joinBusy, setJoinBusy] = useState(false);
  const [keyInput, setKeyInput] = useState('');
  const [err, setErr] = useState(reasonMessage);
  const [importBusy, setImportBusy] = useState(false);
  const [pendingOrgPkg, setPendingOrgPkg] = useState<Extract<InspectedIncomingPayload, { ok: true; kind: 'org_setup' }> | null>(null);
  const [orgBranchId, setOrgBranchId] = useState('');
  const [orgUser, setOrgUser] = useState('');
  const [orgPass, setOrgPass] = useState('');
  const [devPanelOpen, setDevPanelOpen] = useState(false);
  const [devIdentifier, setDevIdentifier] = useState('');
  const [devPassword, setDevPassword] = useState('');
  const [showDevPassword, setShowDevPassword] = useState(false);
  const [devBusy, setDevBusy] = useState(false);
  const [copiedFp, setCopiedFp] = useState(false);
  const devTapRef = useRef<number[]>([]);

  const handleCopyDeviceId = () => {
    navigator.clipboard?.writeText(fp).catch(() => {});
    setCopiedFp(true);
    window.setTimeout(() => setCopiedFp(false), 1800);
  };

  // الوصول المخفي لبوابة المطور من شاشة القفل (Ctrl+Shift+D أو 5 نقرات سريعة على رأس البطاقة)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        setErr('');
        setDevPanelOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleSecretLockTap = () => {
    const now = Date.now();
    const recent = [...devTapRef.current.filter((t) => now - t <= 2500), now];
    devTapRef.current = recent;
    if (recent.length >= 5) {
      devTapRef.current = [];
      setErr('');
      setDevPanelOpen(true);
    }
  };

  const handleDevDirectUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (!devIdentifier.trim() || !devPassword.trim()) {
      setErr('يرجى إدخال بريد أو هاتف المطور وكلمة المرور.');
      return;
    }
    setDevBusy(true);
    try {
      const res = await login(devIdentifier.trim(), devPassword, 'all');
      if (!res.ok) {
        setErr(res.error || 'بيانات المطور غير صحيحة.');
        return;
      }
      if (!res.isPlatformOwner) {
        setErr('هذا الخيار مخصص لحساب مطوّر المنصة. استخدم مفتاح الفرع أعلاه أو استعادة النسخة.');
        return;
      }
      onUnlocked(true);
    } finally {
      setDevBusy(false);
    }
  };

  const handleJoinBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setJoinBusy(true);
    try {
      const res = await joinBranchWithKey(joinKeyInput);
      if (!res.ok) {
        setErr(res.error || 'تعذر ربط الفرع بالمفتاح.');
        return;
      }
      onUnlocked(false);
    } finally {
      setJoinBusy(false);
    }
  };

  const handleUnlock = (e: React.FormEvent) => {
    e.preventDefault();
    const res = validateHardwareLicenseKey({
      key: keyInput,
      currentDeviceFingerprint: fp,
      referenceDate: todayIso,
      lastSeenEpochDay: loadLastSeenEpochDay(),
      masterKeyHash: state.ownerConfig.ownerPortalActivationKeyHash,
    });
    if (!res.valid) {
      setErr(res.message);
      return;
    }
    saveStoredActivation({
      key: keyInput.trim(),
      activatedAt: todayIso,
      isMaster: res.isMaster,
      years: res.years,
      expiresAt: res.expiresAt,
    });
    window.dispatchEvent(new CustomEvent('alk-license-state-changed'));
    onUnlocked(res.isMaster);
  };

  const processOrgRawPayload = async (rawPayload: string | ArrayBuffer | Uint8Array) => {
    const inspected = await inspectIncomingDatabasePayload(rawPayload);
    if (!inspected.ok) {
      setErr(inspected.error);
      return;
    }
    if (inspected.kind === 'delta_package') {
      setErr('هذا الملف حزمة حركات فرع (.alk-delta.json) وليس قاعدة بيانات المؤسسة. استورد ملف .db أو .alk-org.json.');
      return;
    }
    if (inspected.kind === 'org_setup') {
      setPendingOrgPkg(inspected);
      setOrgBranchId(inspected.branches[0]?.id || '');
      return;
    }
    const res = restoreBackup(inspected.stateJson, { markLicenseActivated: true });
    if (!res.ok) {
      setErr(res.error || 'تعذّر استيراد قاعدة بيانات المؤسسة.');
      return;
    }
    window.dispatchEvent(new CustomEvent('alk-license-state-changed'));
    onUnlocked(false);
  };

  const handleImportOrgFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportBusy(true);
    setErr('');
    setPendingOrgPkg(null);
    try {
      const buf = await file.arrayBuffer();
      await processOrgRawPayload(buf);
    } catch {
      setErr('تعذّرت قراءة الملف المختار. تأكد أنه غير تالف.');
    } finally {
      setImportBusy(false);
    }
  };

  const handleTriggerOrgPick = async () => {
    setImportBusy(true);
    setErr('');
    setPendingOrgPkg(null);
    try {
      const picked = await pickNativeBackupFromDrive(true);
      if (picked.ok) {
        await processOrgRawPayload(picked.content);
        return;
      }
      if (picked.cancelled) return;
      if (picked.unavailable) {
        fileRef.current?.click();
        return;
      }
      setErr(picked.error);
    } finally {
      setImportBusy(false);
    }
  };

  const handleConfirmOrgSetup = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingOrgPkg) return;
    setErr('');
    const res = importOrganizationFile({
      jsonText: pendingOrgPkg.rawJson,
      selectedBranchId: orgBranchId || pendingOrgPkg.branches[0]?.id || '',
      username: orgUser,
      password: orgPass,
    });
    if (!res.ok) {
      setErr(res.error || 'بيانات الدخول غير صحيحة.');
      return;
    }
    window.dispatchEvent(new CustomEvent('alk-license-state-changed'));
    onUnlocked(false);
  };

  return (
    <div className="min-h-screen bg-slate-100 dark:bg-slate-950 flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-7 space-y-5 text-xs shadow-sm">
        <div className="flex items-center gap-3 select-none" onClick={handleSecretLockTap}>
          <div className="w-10 h-10 rounded-lg bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-400 flex items-center justify-center shrink-0">
            <Lock className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-base font-display font-bold text-slate-900 dark:text-slate-100">
              تفعيل الاشتراك وفتح النظام
            </h1>
            <p className="text-slate-500 mt-0.5 truncate">{state.settings.companyName}</p>
          </div>
        </div>

        {/* Device ID Box with one-click Copy */}
        <div
          data-testid="lock-device-id-box"
          className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
        >
          <div className="min-w-0">
            <div className="text-[10.5px] font-bold text-slate-600 dark:text-slate-300">
              معرّف الجهاز (أرسله للمطور للحصول على المفتاح أو المزامنة)
            </div>
            <code
              dir="ltr"
              data-testid="lock-device-id-value"
              className="block mt-0.5 font-mono font-extrabold text-[11.5px] tracking-wide text-brand-700 dark:text-brand-200 whitespace-nowrap select-all"
            >
              {fp}
            </code>
          </div>
          <button
            type="button"
            data-testid="lock-copy-device-id-btn"
            onClick={handleCopyDeviceId}
            className="h-9 px-3 rounded-lg bg-brand-600 hover:bg-brand-700 text-white font-bold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
          >
            {copiedFp ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedFp ? 'تم النسخ' : 'نسخ معرّف الجهاز'}</span>
          </button>
        </div>

        {/* Primary License / Subscription Activation Form */}
        <form onSubmit={handleUnlock} className="p-3.5 rounded-xl bg-brand-50/70 dark:bg-slate-950/60 border border-brand-200 dark:border-slate-700 space-y-2.5">
          <div>
            <label htmlFor="lock-key" className="block font-bold text-brand-900 dark:text-brand-200 mb-1">
              مفتاح الاشتراك / التفعيل المرتبط بجهازك
            </label>
            <textarea
              id="lock-key"
              data-testid="lock-license-key-input"
              dir="ltr"
              rows={2}
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              placeholder="ALK-XXXX-XXXX-XXXX-XXXX"
              className="w-full p-2.5 font-mono text-xs bg-white dark:bg-slate-950 border border-brand-300 dark:border-slate-700 rounded-lg"
            />
          </div>

          {err && (
            <div role="alert" data-testid="lock-error-banner" className="text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 rounded-lg px-3 py-2 font-semibold">
              {err}
            </div>
          )}

          <button
            type="submit"
            data-testid="lock-activate-submit-btn"
            className="w-full h-10 bg-brand-600 hover:bg-brand-700 text-white font-bold rounded-lg inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <KeyRound className="w-4 h-4" />
            <span>تفعيل الاشتراك وفتح النظام</span>
          </button>
          <p className="text-[10.5px] text-slate-600 dark:text-slate-400 leading-relaxed text-center">
            لتفعيل الاشتراك أو تجربة المزامنة السحابية بمدة محددة، انسخ معرّف الجهاز وأرسله للمطور.
          </p>
        </form>

        <form onSubmit={handleJoinBranch} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
          <label htmlFor="lock-join-key" className="block font-bold text-slate-700 dark:text-slate-200">
            ربط جهاز فرع إضافي بمفتاح الفرع (Multi-Device)
          </label>
          <div className="flex gap-2">
            <input
              id="lock-join-key"
              type="text"
              dir="ltr"
              value={joinKeyInput}
              onChange={(e) => setJoinKeyInput(e.target.value)}
              placeholder="BR-XXXX-XXXX"
              className="flex-1 min-w-0 h-9 px-3 font-mono text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <button
              type="submit"
              disabled={joinBusy || !joinKeyInput.trim()}
              className="h-9 px-3 bg-slate-800 hover:bg-slate-900 disabled:opacity-60 text-white font-bold rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              {joinBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <KeyRound className="w-3.5 h-3.5" />}
              <span>ربط الفرع</span>
            </button>
          </div>
        </form>

        {/* Direct Organization Import Bypass (Google Drive .db / .alk-org.json) */}
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800 space-y-2.5">
          <input
            ref={fileRef}
            type="file"
            accept=".db,.sqlite,.alkdb,.json,.alk-org.json,.sql,*/*"
            className="hidden"
            onChange={(e) => void handleImportOrgFile(e)}
          />
          <button
            type="button"
            disabled={importBusy}
            data-testid="lock-screen-import-org-btn"
            onClick={() => void handleTriggerOrgPick()}
            className="w-full h-10 px-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold rounded-lg inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            {importBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CloudDownload className="w-4 h-4" />}
            <span>استرداد من Google Drive مباشرة (.db)</span>
          </button>

          {pendingOrgPkg && (
            <form onSubmit={handleConfirmOrgSetup} className="pt-2 border-t border-emerald-300/70 dark:border-emerald-800 space-y-2">
              <div className="font-bold text-emerald-900 dark:text-emerald-200">
                تم التحقق من ملف: {pendingOrgPkg.companyName}
              </div>
              <select
                value={orgBranchId}
                onChange={(e) => setOrgBranchId(e.target.value)}
                className="w-full h-9 px-2.5 bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 rounded-lg"
              >
                {pendingOrgPkg.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}{b.city ? ` — ${b.city}` : ''}
                  </option>
                ))}
              </select>
              <input
                type="text"
                required
                value={orgUser}
                onChange={(e) => setOrgUser(e.target.value)}
                placeholder="اسم المستخدم"
                className="w-full h-9 px-2.5 bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 rounded-lg"
              />
              <input
                type="password"
                required
                value={orgPass}
                onChange={(e) => setOrgPass(e.target.value)}
                placeholder="الرمز السري / كلمة المرور"
                className="w-full h-9 px-2.5 bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 rounded-lg"
              />
              <button
                type="submit"
                className="w-full h-9 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-lg cursor-pointer"
              >
                تفعيل الفرع والدخول مباشرة
              </button>
            </form>
          )}
        </div>

        {/* Hidden Platform Developer Access (revealed only via Ctrl+Shift+D or 5 rapid taps on header) */}
        {devPanelOpen && (
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
            <form
              onSubmit={(e) => void handleDevDirectUnlock(e)}
              className="mt-2.5 p-3.5 rounded-xl bg-slate-950 text-slate-100 border border-amber-500/40 space-y-2.5"
            >
              <div>
                <label htmlFor="lock-dev-id" className="block text-[11px] font-semibold text-slate-300 mb-1">
                  البريد الإلكتروني أو رقم هاتف المطور
                </label>
                <input
                  id="lock-dev-id"
                  data-testid="lock-dev-id-input"
                  type="text"
                  dir="ltr"
                  value={devIdentifier}
                  onChange={(e) => setDevIdentifier(e.target.value)}
                  placeholder="البريد الإلكتروني أو رقم الهاتف"
                  className="w-full h-9 px-2.5 bg-slate-900 border border-slate-700 rounded-lg text-white text-xs"
                />
              </div>
              <div>
                <label htmlFor="lock-dev-pass" className="block text-[11px] font-semibold text-slate-300 mb-1">
                  كلمة مرور المطور
                </label>
                <div className="relative">
                  <input
                    id="lock-dev-pass"
                    data-testid="lock-dev-pass-input"
                    type={showDevPassword ? 'text' : 'password'}
                    value={devPassword}
                    onChange={(e) => setDevPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full h-9 pr-2.5 pl-9 bg-slate-900 border border-slate-700 rounded-lg text-white text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setShowDevPassword((v) => !v)}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                    aria-label="إظهار أو إخفاء كلمة مرور المطور"
                  >
                    {showDevPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
              <button
                type="submit"
                disabled={devBusy}
                data-testid="lock-dev-submit-btn"
                className="w-full h-9 bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-bold rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {devBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                <span>فتح لوحة المطور مباشرة</span>
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}

function AppShell() {
  const {
    state,
    currentUser,
    todayIso,
    isOwnerPortal,
    isOwnerPreviewingSubscriber,
    returnToOwnerPortal,
    subscriptionAccess,
    updateSettings,
  } = useStore();
  const deviceLayout = useDeviceLayout();
  const [licVersion, setLicVersion] = useState(0);
  const [androidSecurityWarning, setAndroidSecurityWarning] = useState<string>('');

  useEffect(() => {
    const report = checkAndroidSecurityIntegrity();
    if (report && report.warning) {
      setAndroidSecurityWarning(report.warning);
    }
  }, []);

  useEffect(() => {
    const tenantId = resolveTenantId(state);
    if (tenantId) {
      getAndroidBridge()?.setActiveTenantId?.(tenantId);
    }
  }, [state.settings.ownerUserId, state.settings.syncConfig?.orgId, state.settings.syncConfig?.tenantId, state.settings.companyName]);

  useEffect(() => {
    const onChange = () => setLicVersion((v) => v + 1);
    window.addEventListener('alk-license-state-changed', onChange);
    return () => window.removeEventListener('alk-license-state-changed', onChange);
  }, []);

  const lockCheck = useMemo(() => {
    void licVersion;
    return evaluateAppLockState({
      isOwnerPortal,
      isOrgImported: isLocallyActivatedByOrgImport(state.settings.syncConfig),
      manualLockEnforced: isLicenseLockEnforced(),
      hasRegisteredAccount: Boolean(state.settings.hasRegisteredAccount),
      storedActivation: loadStoredActivation(),
      currentDeviceFingerprint: getDeviceFingerprint(),
      todayIso,
      lastSeenEpochDay: loadLastSeenEpochDay(),
      masterKeyHash: state.ownerConfig.ownerPortalActivationKeyHash,
      trialStartIso: state.settings.trialStartIso,
      trialDays: DEFAULT_TRIAL_DAYS,
    });
  }, [
    licVersion,
    todayIso,
    isOwnerPortal,
    state.ownerConfig.ownerPortalActivationKeyHash,
    state.settings.syncConfig,
    state.settings.hasRegisteredAccount,
    state.settings.trialStartIso,
  ]);

  if (lockCheck.locked) {
    return (
      <LicenseLockScreen
        reasonMessage={lockCheck.message}
        onUnlocked={() => {
          setLicVersion((v) => v + 1);
        }}
      />
    );
  }

  if (isOwnerPortal && !isOwnerPreviewingSubscriber) {
    return <OwnerPortalView />;
  }

  if (!currentUser) {
    return <LoginScreen />;
  }

  const needsDbSetupWizard =
    !isOwnerPortal &&
    !isOwnerPreviewingSubscriber &&
    currentUser.role === 'admin' &&
    Boolean(state.settings.hasRegisteredAccount) &&
    !state.settings.databaseSetupCompleted &&
    !state.settings.dbPasswordConfiguredAt &&
    !state.settings.syncConfig?.lockedBranchId;

  return (
    <>
      <DatabaseSetupWizardModal
        open={needsDbSetupWizard}
        tenantId={resolveTenantId(state)}
        initialCompanyName={state.settings.companyName || ''}
        onComplete={({ databaseName, companyName, configuredAt }) => {
          updateSettings({
            databaseName,
            companyName,
            dbPasswordConfiguredAt: configuredAt,
            databaseSetupCompleted: true,
          });
        }}
      />
      {androidSecurityWarning && (
        <div
          dir="rtl"
          role="alert"
          data-testid="android-security-warning-banner"
          className="no-print bg-red-900 text-red-50 border-b border-red-700 px-4 py-2 text-xs flex items-center justify-between gap-2"
        >
          <span>{androidSecurityWarning}</span>
          <button
            type="button"
            onClick={() => setAndroidSecurityWarning('')}
            className="px-2 py-0.5 rounded bg-red-800 hover:bg-red-700 text-white text-[11px] font-bold cursor-pointer"
          >
            إخفاء
          </button>
        </div>
      )}
      {isOwnerPreviewingSubscriber && (
        <div
          dir="rtl"
          className="no-print bg-slate-950 text-amber-300 border-b border-amber-500/40 px-4 py-1.5 text-xs flex items-center justify-between gap-2"
        >
          <span>
            وضع معاينة واجهة المشترك (أنت مسجّل كمطوّر النظام: {state.ownerConfig.ownerName})
          </span>
          <button
            type="button"
            onClick={returnToOwnerPortal}
            className="px-3 py-1 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold cursor-pointer"
          >
            العودة إلى لوحة المطور
          </button>
        </div>
      )}
      {subscriptionAccess.isReadOnly && (
        <div
          dir="rtl"
          data-testid="subscription-readonly-banner"
          className="no-print bg-amber-950 text-amber-100 border-b border-amber-500/60 px-4 py-1.5 text-xs flex flex-wrap items-center justify-between gap-2"
        >
          <span>
            وضع القراءة فقط (Read-Only Grace): {subscriptionAccess.reason || 'انتهت صلاحية الاشتراك — يمكنك استعراض البيانات وطباعتها وأخذ نسخة احتياطية حتى التجديد.'}
          </span>
        </div>
      )}
      {deviceLayout === 'desktop' ? (
        <Layout>
          <DesktopRoutedViews />
        </Layout>
      ) : (
        <MobileAppShell />
      )}
    </>
  );
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'حدث خطأ غير متوقع في الواجهة.' };
  }

  componentDidCatch(error: Error) {
    console.error('AlKahlani ERP UI boundary:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6 text-xs"
        >
          <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 font-bold text-slate-900 dark:text-slate-100 text-sm">
              تنبيه استعادة الواجهة — نظام الكحلاني
            </div>
            <div className="p-5 space-y-3">
              <p className="text-slate-700 dark:text-slate-200 leading-relaxed">
                حدث خطأ مؤقت أثناء عرض الشاشة. بياناتك المحاسبية محفوظة بأمان في قاعدة البيانات المحلية.
              </p>
              <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 font-mono text-[11px] break-all">
                {this.state.message}
              </div>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => this.setState({ hasError: false, message: '' })}
                  className="erp-btn-save h-9 px-4 cursor-pointer"
                >
                  إعادة المحاولة
                </button>
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="erp-btn h-9 px-4 cursor-pointer"
                >
                  تحديث التطبيق
                </button>
              </div>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function DesktopRoutedViews() {
  const { activeNav } = useStore();
  return (
    <>
      {activeNav === 'dashboard' && <DashboardView />}
      {activeNav === 'definitions' && <DefinitionsHubView />}
      {activeNav === 'sales' && <InvoicesView invoiceType="sale" />}
      {activeNav === 'purchases' && <InvoicesView invoiceType="purchase" />}
      {activeNav === 'sales_return' && <InvoicesView invoiceType="sale_return" />}
      {activeNav === 'purchases_return' && <InvoicesView invoiceType="purchase_return" />}
      {activeNav === 'quotes' && <QuotesView />}
      {activeNav === 'vouchers' && <VouchersView />}
      {activeNav === 'warehouses' && <WarehousesHubView />}
      {activeNav === 'transfers' && <TransfersView />}
      {activeNav === 'warehouse_entries' && <WarehouseEntriesView />}
      {activeNav === 'inventory' && <InventoryView />}
      {activeNav === 'parties' && <PartiesView />}
      {activeNav === 'regions' && <RegionsView />}
      {activeNav === 'accounting' && <AccountingView />}
      {activeNav === 'customer_map' && <CustomerMapView />}
      {activeNav === 'finance_hub' && <FinanceHubView />}
      {activeNav === 'operations_hub' && <OperationsHubView />}
      {activeNav === 'workspace_hub' && <WorkspaceHubView />}
      {activeNav === 'reports' && <ReportsView />}
      {activeNav === 'admin' && <AdminView />}
      {activeNav === 'audit_log' && <AuditLogView />}
      {activeNav === 'alerts_center' && <AlertsCenterView />}
      {activeNav === 'subscriptions' && <SubscriptionsView />}
      {activeNav === 'sync_merge' && <SyncMergeView />}
      {activeNav === 'settings' && <SettingsView />}
    </>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <StoreProvider>
        <MapsQuotaBanner />
        <AppShell />
      </StoreProvider>
    </AppErrorBoundary>
  );
}
