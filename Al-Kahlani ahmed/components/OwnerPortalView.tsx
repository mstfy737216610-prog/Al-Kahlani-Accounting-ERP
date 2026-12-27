import React, { useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Building2,
  Check,
  Cloud,
  Copy,
  CreditCard,
  Crown,
  Download,
  Eye,
  EyeOff,
  FileText,
  HardDriveDownload,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Megaphone,
  MessageSquare,
  Minus,
  Plus,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
  Trash2,
  Users,
  WifiOff,
} from 'lucide-react';
import { DEFAULT_BRAND_LOGO } from '../assets/brandLogo';
import { getConfiguredGuideUrl, saveConfiguredGuideUrl } from '../config/ownerConfig';
import { useStore } from '../context/StoreContext';
import type { ClientSubscription, SubscriptionPlan } from '../types/accounting';
import {
  loadRecoveryRequestsLog,
  type DbRecoveryRequestLogItem,
} from '../utils/backupEncryption';
import { filterActiveOwnerAds, resolveSupabaseConfig } from '../utils/cloudSyncService';
import { addDaysToIso, daysRemaining, formatMoney, generateLicenseKey } from '../utils/rules';
import { buildWhatsAppUrl } from '../utils/erpHelpers';
import { verifyAuditHashChain } from '../utils/alertsOversightEngine';
import { getDeviceFingerprint } from '../utils/licenseEngine';
import {
  getTenantDbFilePath,
  loadTenantPullWatermarks,
  pullTenantDeltasToSingleDb,
  type TenantPullRecord,
} from '../utils/tenantDbSync';
import { LicenseGeneratorPanel } from './LicenseGeneratorPanel';
import { OwnerAdsStudioPanel } from './OwnerAdsStudioPanel';
import { OwnerCloudArchivePanel } from './OwnerCloudArchivePanel';

type OwnerTab =
  | 'overview'
  | 'analytics'
  | 'subscribers'
  | 'archive'
  | 'ads'
  | 'templates'
  | 'keygen'
  | 'diagnostics'
  | 'payments'
  | 'security';
type SubStatusFilter = 'all' | 'active' | 'trial' | 'expiring' | 'inactive';

export function OwnerPortalView() {
  const {
    state,
    todayIso,
    updateOwnerConfig,
    saveSubscription,
    provisionSubscriberAccount,
    renewSubscription,
    toggleSubscriptionStatus,
    deleteSubscription,
    syncRemoteSubscriptionsNow,
    syncOwnerBroadcastsNow,
    platformOverviewStats,
    ownerCloudStatus,
    refreshPlatformOverviewStats,
    reconnectOwnerCloudSession,
    sendOwnerBroadcast,
    logoutOwnerPortal,
    enterSubscriberPreview,
    updateSettings,
    pushToast,
  } = useStore();

  const oc = state.ownerConfig;
  const symbol = state.settings.currencySymbol;
  const [tab, setTab] = useState<OwnerTab>('overview');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [syncingSubs, setSyncingSubs] = useState(false);
  const [cloudReconnectPass, setCloudReconnectPass] = useState('');
  const [cloudReconnecting, setCloudReconnecting] = useState(false);
  const [subFilter, setSubFilter] = useState<SubStatusFilter>('all');

  // Add subscriber form
  const [subOffice, setSubOffice] = useState('');
  const [subOwner, setSubOwner] = useState('');
  const [subPhone, setSubPhone] = useState('');
  const [subEmail, setSubEmail] = useState('');
  const [subPassword, setSubPassword] = useState('');
  const [subSyncMode, setSubSyncMode] = useState<'cloud' | 'drive_only'>('cloud');
  const [subAdding, setSubAdding] = useState(false);
  const [subCity, setSubCity] = useState('');
  const [subPlan, setSubPlan] = useState<SubscriptionPlan>('annual');
  const [subPrice, setSubPrice] = useState(String(oc.defaultAnnualPrice || 25000));
  const [subBranches, setSubBranches] = useState('3');
  const [subSearch, setSubSearch] = useState('');

  // Developer-only incremental delta pull into single persistent tenant.db
  const [pullWatermarks, setPullWatermarks] = useState<Record<string, TenantPullRecord>>(() =>
    loadTenantPullWatermarks()
  );
  const [pullingTenantId, setPullingTenantId] = useState<string | null>(null);
  const [pullSummary, setPullSummary] = useState<{
    checkedAt: string;
    subscribersUpdated: number;
    mergedRecords: number;
    freedApproxKb: number;
    verifiedOk: boolean;
    note: string;
  } | null>(null);
  const [recoveryRequests, setRecoveryRequests] = useState<DbRecoveryRequestLogItem[]>(() =>
    loadRecoveryRequestsLog()
  );

  // Payment & Owner profile form
  const [brandNameAr, setBrandNameAr] = useState(oc.brandNameAr);
  const [brandNameEn, setBrandNameEn] = useState(oc.brandNameEn);
  const [ownerName, setOwnerName] = useState(oc.ownerName);
  const [ownerPhone, setOwnerPhone] = useState(oc.ownerPhone);
  const [ownerWhatsApp, setOwnerWhatsApp] = useState(oc.ownerWhatsApp);
  const [payName, setPayName] = useState(oc.paymentAccountName);
  const [payBankNew, setPayBankNew] = useState(oc.paymentBankOrWallet);
  const [payNumNew, setPayNumNew] = useState(oc.paymentAccountNumber);
  const [payBankOld, setPayBankOld] = useState(oc.paymentAccountOldLabel || 'بنك الكريمي — حساب قديم');
  const [payNumOld, setPayNumOld] = useState(oc.paymentAccountOldNumber || '3122058653');
  const [priceAnnual, setPriceAnnual] = useState(String(oc.defaultAnnualPrice));
  const [priceSemi, setPriceSemi] = useState(String(oc.defaultSemiAnnualPrice));
  const [priceMonth, setPriceMonth] = useState(String(oc.defaultMonthlyPrice));
  const [drivePriceAnnual, setDrivePriceAnnual] = useState(String(oc.driveOnlyAnnualPrice ?? 15000));
  const [drivePriceSemi, setDrivePriceSemi] = useState(String(oc.driveOnlySemiAnnualPrice ?? 8500));
  const [drivePriceMonth, setDrivePriceMonth] = useState(String(oc.driveOnlyMonthlyPrice ?? 2000));
  const [supportEmail, setSupportEmail] = useState(oc.supportEmail);
  const [guideUrlDraft, setGuideUrlDraft] = useState(() =>
    getConfiguredGuideUrl(state.settings.guideUrl || oc.guideUrl)
  );

  // Security credentials form (never pre-fill plaintext secrets!)
  const [portalUser, setPortalUser] = useState(oc.ownerPortalUsername || oc.ownerName);
  const [portalEmail, setPortalEmail] = useState(oc.ownerPortalEmail || oc.supportEmail || '');
  const [portalPass, setPortalPass] = useState('');
  const [portalKey, setPortalKey] = useState('');
  const [showSecrets, setShowSecrets] = useState(false);

  // Platform Owner broadcast announcement form
  const [bcTitle, setBcTitle] = useState('');
  const [bcMessage, setBcMessage] = useState('');
  const [bcSeverity, setBcSeverity] = useState<'info' | 'warning' | 'urgent'>('urgent');

  // Developer message templates (persisted locally on owner device)
  const TEMPLATE_STORAGE_KEY = 'alkahlani_owner_msg_templates_v1';
  const defaultTemplates = {
    welcome:
      'مرحباً أ. {ownerName}، تم تفعيل اشتراك مكتب {officeName} في نظام الكحلاني المحاسبي حتى تاريخ {endDate}. للدعم الفني: {ownerPhone}',
    renewal:
      'تذكير ودي من نظام الكحلاني — ينتهي اشتراك مكتب {officeName} بتاريخ {endDate}. رسوم التجديد: {amount}. التحويل إلى {bankName} رقم الحساب: {accountNum}. بعد التحويل أرسل الإيصال إلى {ownerPhone}',
    expired:
      'عزيزي أ. {ownerName}، نود إشعاركم بأن اشتراك مكتب {officeName} انتهى بتاريخ {endDate} (النظام يعمل الآن بوضع القراءة فقط لحماية بياناتكم). للتجديد الفوري: {amount} عبر {bankName} ({accountNum}) أو واتساب: {ownerPhone}',
  };
  const [devTemplates, setDevTemplates] = useState(() => {
    try {
      const raw = localStorage.getItem(TEMPLATE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return { ...defaultTemplates, ...parsed };
      }
    } catch {
      // ignore storage read error
    }
    return defaultTemplates;
  });
  const [selectedTplKey, setSelectedTplKey] = useState<'welcome' | 'renewal' | 'expired'>('renewal');
  const [previewSubId, setPreviewSubId] = useState<string>('');
  const [diagReport, setDiagReport] = useState<{
    checkedAt: string;
    audit: ReturnType<typeof verifyAuditHashChain>;
    storageBytes: number;
    storageKeys: number;
    deviceFingerprint: string;
  } | null>(null);

  const copyText = (id: string, val: string) => {
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const subs = state.subscriptions || [];
  const activeAdsCount = useMemo(
    () => filterActiveOwnerAds(state.ownerBroadcasts || [], todayIso).length,
    [state.ownerBroadcasts, todayIso]
  );

  const filteredSubs = useMemo(() => {
    const q = subSearch.trim().toLowerCase();
    return subs.filter((s) => {
      const rem = daysRemaining(s.endDate, todayIso);
      if (subFilter === 'active' && !((s.status === 'active' || s.status === 'trial') && rem >= 0)) return false;
      if (subFilter === 'trial' && !((s.status === 'trial' || s.plan === 'trial') && s.status !== 'suspended' && rem >= 0)) return false;
      if (subFilter === 'expiring' && !((s.status === 'active' || s.status === 'trial') && rem >= 0 && rem <= (oc.renewalReminderDays || 7))) {
        return false;
      }
      if (subFilter === 'inactive' && !(s.status === 'suspended' || s.status === 'pending' || rem < 0)) return false;
      if (!q) return true;
      return (
        s.officeName.toLowerCase().includes(q) ||
        s.ownerName.toLowerCase().includes(q) ||
        s.phone.includes(q) ||
        s.licenseKey.toLowerCase().includes(q)
      );
    });
  }, [subs, subSearch, subFilter, todayIso, oc.renewalReminderDays]);

  const metrics = useMemo(() => {
    const active = subs.filter((s) => (s.status === 'active' || s.status === 'trial') && daysRemaining(s.endDate, todayIso) >= 0).length;
    const trial = subs.filter((s) => (s.status === 'trial' || s.plan === 'trial') && s.status !== 'suspended' && daysRemaining(s.endDate, todayIso) >= 0).length;
    const expiring = subs.filter((s) => {
      const d = daysRemaining(s.endDate, todayIso);
      return (s.status === 'active' || s.status === 'trial') && d >= 0 && d <= (oc.renewalReminderDays || 7);
    }).length;
    const expiredOrSuspended = subs.filter((s) => s.status === 'suspended' || s.status === 'pending' || daysRemaining(s.endDate, todayIso) < 0).length;
    const revenue = subs.filter((s) => s.isPaid).reduce((sum, s) => sum + Number(s.amount || 0), 0);
    return { total: subs.length, active, trial, expiring, expiredOrSuspended, revenue };
  }, [subs, todayIso, oc.renewalReminderDays]);

  const handleSyncRemoteSubs = async () => {
    setSyncingSubs(true);
    try {
      await Promise.all([
        syncRemoteSubscriptionsNow(false),
        syncOwnerBroadcastsNow(true, true),
        refreshPlatformOverviewStats(),
      ]);
    } finally {
      setSyncingSubs(false);
    }
  };

  const handleReconnectCloud = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cloudReconnectPass.trim()) {
      pushToast('error', 'يرجى إدخال كلمة مرور المطور لربط جلسة السحابة.');
      return;
    }
    setCloudReconnecting(true);
    try {
      const res = await reconnectOwnerCloudSession(cloudReconnectPass);
      if (res.ok) setCloudReconnectPass('');
    } finally {
      setCloudReconnecting(false);
    }
  };

  const handleAdjustBranchQuota = (sub: ClientSubscription, delta: number) => {
    const nextMax = Math.max(1, Number(sub.maxBranches || 1) + delta);
    if (nextMax === sub.maxBranches) return;
    void saveSubscription({
      ...sub,
      maxBranches: nextMax,
    });
  };

  const getPlanDays = (plan: SubscriptionPlan) =>
    plan === 'annual' ? 365 : plan === 'semi_annual' ? 182 : plan === 'monthly' ? 30 : 14;

  const getPlanFee = (plan: SubscriptionPlan, fallbackAmount = 0) =>
    plan === 'annual'
      ? oc.defaultAnnualPrice
      : plan === 'semi_annual'
        ? oc.defaultSemiAnnualPrice
        : plan === 'monthly'
          ? oc.defaultMonthlyPrice
          : fallbackAmount;

  const handlePullTenantUpdates = async (tenantId: string, officeLabel: string) => {
    const cleanTenant = (tenantId || '').trim();
    if (!cleanTenant) return;
    setPullingTenantId(cleanTenant);
    try {
      const resolved = resolveSupabaseConfig(state.settings.syncConfig);
      const res = await pullTenantDeltasToSingleDb({
        tenantId: cleanTenant,
        supabaseUrl: resolved.supabaseUrl,
        supabaseAnonKey: resolved.supabaseAnonKey,
        accessToken: state.settings.syncConfig?.supabaseAccessToken,
      });
      if (!res.ok) {
        pushToast('error', res.error);
        return;
      }
      setPullWatermarks(loadTenantPullWatermarks());
      const merged = res.record.lastDeltaInserted + res.record.lastDeltaUpdated;
      setPullSummary({
        checkedAt: new Date().toISOString(),
        subscribersUpdated: 1,
        mergedRecords: merged,
        freedApproxKb: Math.max(0, Math.round(merged * 0.65)),
        verifiedOk: Boolean(res.record.checksumSha256),
        note: `تم تحديث «${officeLabel}» وتوثيق البصمة (${res.record.checksumSha256.slice(0, 12)}…) — لا يُحذف أي صف تاريخي من السحابة قبل التحقق المحلي.`,
      });
      pushToast(
        'success',
        `تم تحديث قاعدة «${officeLabel}» في مكانها (${res.record.lastDeltaInserted} جديد، ${res.record.lastDeltaUpdated} محدّث · إجمالي ${res.record.totalRecords} سجل).`
      );
    } finally {
      setPullingTenantId(null);
    }
  };

  const handlePullAllTenants = async () => {
    if (subs.length === 0) return;
    setPullingTenantId('__all__');
    let updatedCount = 0;
    let totalMerged = 0;
    let verifiedAll = true;
    try {
      const resolved = resolveSupabaseConfig(state.settings.syncConfig);
      for (const s of subs) {
        const cleanTenant = (s.tenantId || s.id || '').trim();
        if (!cleanTenant) continue;
        const res = await pullTenantDeltasToSingleDb({
          tenantId: cleanTenant,
          supabaseUrl: resolved.supabaseUrl,
          supabaseAnonKey: resolved.supabaseAnonKey,
          accessToken: state.settings.syncConfig?.supabaseAccessToken,
        });
        if (res.ok) {
          updatedCount += 1;
          totalMerged += res.record.lastDeltaInserted + res.record.lastDeltaUpdated;
          if (!res.record.checksumSha256) verifiedAll = false;
        } else {
          verifiedAll = false;
        }
      }
      setPullWatermarks(loadTenantPullWatermarks());
      setPullSummary({
        checkedAt: new Date().toISOString(),
        subscribersUpdated: updatedCount,
        mergedRecords: totalMerged,
        freedApproxKb: Math.max(0, Math.round(totalMerged * 0.65)),
        verifiedOk: verifiedAll,
        note: `تم سحب التحديثات التراكمية لعدد ${updatedCount} مشترك مع مطابقة الأعداد وبصمة SHA-256 قبل أي تقليم سحابي.`,
      });
      pushToast('success', `اكتمل سحب جميع التحديثات (${updatedCount} مشترك · ${totalMerged} سجل مدمج).`);
    } finally {
      setPullingTenantId(null);
    }
  };

  const handleAddSubscriber = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subOffice.trim()) return;
    setSubAdding(true);
    try {
      const res = await provisionSubscriberAccount({
        officeName: subOffice.trim(),
        ownerName: subOwner.trim() || 'مدير النظام',
        phone: subPhone.trim(),
        email: subEmail.trim() || undefined,
        password: subPassword || undefined,
        city: subCity.trim() || '—',
        plan: subPlan,
        amount: Math.max(0, Number(subPrice) || 0),
        maxBranches: Math.max(1, Number(subBranches) || 1),
        syncMode: subSyncMode,
      });
      if (!res.ok) {
        pushToast('error', res.error || 'تعذّر حفظ الاشتراك.');
        return;
      }
      setSubOffice('');
      setSubOwner('');
      setSubPhone('');
      setSubEmail('');
      setSubPassword('');
      setSubCity('');
    } finally {
      setSubAdding(false);
    }
  };

  const handleRenewSub = (sub: ClientSubscription, extraDays: number, fee: number) => {
    void renewSubscription(sub.id, extraDays, fee);
  };

  const handleToggleSub = (sub: ClientSubscription) => {
    void toggleSubscriptionStatus(sub.id);
  };

  const handleDeleteSub = (sub: ClientSubscription) => {
    deleteSubscription(sub.id);
  };

  const handleSavePayments = (e: React.FormEvent) => {
    e.preventDefault();
    updateOwnerConfig({
      brandNameAr: brandNameAr.trim() || oc.brandNameAr,
      brandNameEn: brandNameEn.trim() || oc.brandNameEn,
      ownerName: ownerName.trim() || oc.ownerName,
      ownerPhone: ownerPhone.trim(),
      ownerWhatsApp: ownerWhatsApp.trim(),
      paymentAccountName: payName.trim(),
      paymentBankOrWallet: payBankNew.trim(),
      paymentAccountNumber: payNumNew.trim(),
      paymentAccountOldLabel: payBankOld.trim(),
      paymentAccountOldNumber: payNumOld.trim(),
      defaultAnnualPrice: Math.max(0, Number(priceAnnual) || 0),
      defaultSemiAnnualPrice: Math.max(0, Number(priceSemi) || 0),
      defaultMonthlyPrice: Math.max(0, Number(priceMonth) || 0),
      driveOnlyAnnualPrice: Math.max(0, Number(drivePriceAnnual) || 0),
      driveOnlySemiAnnualPrice: Math.max(0, Number(drivePriceSemi) || 0),
      driveOnlyMonthlyPrice: Math.max(0, Number(drivePriceMonth) || 0),
      supportEmail: supportEmail.trim(),
      guideUrl: guideUrlDraft.trim(),
    });
    const savedGuide = saveConfiguredGuideUrl(guideUrlDraft);
    if (!savedGuide.ok) {
      pushToast('error', savedGuide.error || 'رابط دليل الاستخدام غير صالح.');
      return;
    }
    updateSettings({ guideUrl: savedGuide.url });
    pushToast('success', 'تم حفظ بيانات مالك النظام ورابط دليل PDF والحسابات البنكية بنجاح.');
  };

  const handleSaveCredentials = (e: React.FormEvent) => {
    e.preventDefault();
    if (!portalUser.trim()) {
      pushToast('error', 'اسم مستخدم المالك مطلوب.');
      return;
    }
    updateOwnerConfig({
      ownerPortalUsername: portalUser.trim(),
      ...(portalEmail.trim() ? { ownerPortalEmail: portalEmail.trim().toLowerCase() } : {}),
      ...(portalPass.trim() ? { newPortalPassword: portalPass.trim() } : {}),
      ...(portalKey.trim() ? { newPortalActivationKey: portalKey.trim() } : {}),
    });
    setPortalPass('');
    setPortalKey('');
    pushToast('success', 'تم تحديث بيانات الدخول وتشفيرها عبر SHA-256 بنجاح.');
  };

  const navItems: Array<{ id: OwnerTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'لوحة القيادة الرئيسية', icon: LayoutDashboard },
    { id: 'analytics', label: 'تحليلات المنصة والإيرادات', icon: BarChart3 },
    { id: 'subscribers', label: `إدارة المشتركين (${subs.length})`, icon: Users },
    { id: 'archive', label: 'أرشفة وتخفيف السحابة', icon: HardDriveDownload },
    { id: 'ads', label: `استوديو الإعلانات (${activeAdsCount})`, icon: Megaphone },
    { id: 'templates', label: 'قوالب رسائل المطور', icon: FileText },
    { id: 'keygen', label: 'مولّد مفاتيح التفعيل', icon: KeyRound },
    { id: 'diagnostics', label: 'فحص وصحة النظام', icon: Stethoscope },
    { id: 'payments', label: 'الحسابات البنكية والدفع', icon: CreditCard },
    { id: 'security', label: 'تغيير الدخول والمفتاح', icon: Lock },
  ];

  return (
    <div
      data-testid="owner-portal-root"
      className="min-h-screen bg-slate-950 text-slate-100 flex flex-col lg:flex-row"
    >
      {/* Distinctive Dark Royal Sidebar — completely different from subscriber ERP */}
      <aside className="lg:w-72 bg-slate-950 border-b lg:border-b-0 lg:border-l border-slate-800 flex flex-col justify-between shrink-0">
        <div>
          <div className="p-5 border-b border-slate-800/90 flex items-center gap-3 bg-slate-900/60">
            <img
              src={DEFAULT_BRAND_LOGO}
              alt={oc.brandNameAr}
              className="w-11 h-11 rounded-xl object-cover bg-white border border-amber-400/80 shrink-0"
            />
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-400 tracking-wide">
                <Crown className="w-3 h-3" />
                <span>بوابة مطوّر النظام</span>
              </div>
              <h1 className="text-sm font-display font-extrabold text-white truncate mt-0.5">
                {oc.brandNameAr}
              </h1>
              <p className="text-[11px] text-slate-400 truncate">{oc.ownerName}</p>
            </div>
          </div>

          <nav className="p-3 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`w-full h-10 flex items-center gap-2.5 px-3.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-amber-500 text-slate-950 font-bold border border-amber-400'
                      : 'text-slate-300 hover:bg-slate-900 hover:text-white border border-transparent'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-slate-800 space-y-2">
          <div className="px-3 py-2 rounded-lg bg-slate-950/70 border border-slate-800 text-[11px] space-y-0.5">
            <div className="text-slate-400">جوال المالك</div>
            <div dir="ltr" className="font-mono font-bold text-emerald-400 text-right">
              {oc.ownerPhone}
            </div>
          </div>
          <button
            type="button"
            onClick={enterSubscriberPreview}
            className="w-full h-9 px-3 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Building2 className="w-3.5 h-3.5" />
            <span>معاينة واجهة المشترك</span>
          </button>
          <button
            type="button"
            onClick={logoutOwnerPortal}
            className="w-full h-9 px-3 rounded-lg bg-slate-800 hover:bg-red-950/60 hover:text-red-300 border border-slate-700 text-slate-300 text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-6 lg:p-8 overflow-y-auto space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-800">
          <div>
            <div className="text-xs text-amber-400 font-semibold">
              لوحة التحكم المركزية — منفصلة كلياً عن حسابات المشتركين
            </div>
            <h2 className="text-xl lg:text-2xl font-display font-bold text-white mt-1">
              {navItems.find((n) => n.id === tab)?.label}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              data-testid="owner-cloud-status-badge"
              className={`h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 ${
                ownerCloudStatus.state === 'connected'
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : ownerCloudStatus.state === 'offline'
                    ? 'bg-slate-800 border-slate-700 text-slate-300'
                    : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
              }`}
            >
              {ownerCloudStatus.state === 'connected' ? (
                <Cloud className="w-3.5 h-3.5 text-emerald-400" />
              ) : ownerCloudStatus.state === 'offline' ? (
                <WifiOff className="w-3.5 h-3.5 text-slate-400" />
              ) : (
                <Activity className="w-3.5 h-3.5 text-amber-400" />
              )}
              <span>
                {ownerCloudStatus.state === 'connected'
                  ? 'متصل بالسحابة المركزية'
                  : ownerCloudStatus.state === 'offline'
                    ? 'وضع أوفلاين محلي'
                    : 'يلزم ربط جلسة السحابة'}
              </span>
            </span>

            <button
              type="button"
              onClick={() => void handleSyncRemoteSubs()}
              disabled={syncingSubs}
              className="h-9 px-3.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-emerald-300 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingSubs ? 'animate-spin' : ''}`} />
              <span>مزامنة من السحابة</span>
            </button>
            <div className="text-xs text-slate-400 num">التاريخ: {todayIso}</div>
          </div>
        </header>

        {/* OVERVIEW */}
        {tab === 'overview' && (
          <div className="space-y-6">
            {/* Cloud Session Reconnect Prompt (when deployed on fresh host & Supabase JWT not bound yet) */}
            {ownerCloudStatus.state === 'auth_needed' && (
              <form
                onSubmit={(e) => void handleReconnectCloud(e)}
                className="bg-amber-950/30 border border-amber-500/40 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="font-bold text-amber-300 flex items-center gap-1.5">
                    <Cloud className="w-4 h-4" />
                    <span>تنشيط جلسة السحابة المركزية</span>
                  </div>
                  <p className="text-slate-300">
                    تم فتح لوحة المطور محلياً بنجاح. للرفع الفوري للإعلانات وجلب إحصائيات السحابة، أكّد كلمة مرور حسابك ({oc.ownerPortalEmail || oc.supportEmail}).
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="password"
                    value={cloudReconnectPass}
                    onChange={(e) => setCloudReconnectPass(e.target.value)}
                    placeholder="كلمة مرور المطور..."
                    className="h-9 px-3 bg-slate-950 border border-amber-500/40 rounded-lg text-white w-48"
                  />
                  <button
                    type="submit"
                    disabled={cloudReconnecting}
                    className="h-9 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold cursor-pointer whitespace-nowrap"
                  >
                    {cloudReconnecting ? 'جاري الربط...' : 'ربط السحابة الآن'}
                  </button>
                </div>
              </form>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
                <div className="text-xs text-slate-400">إجمالي المشتركين</div>
                <div className="text-3xl font-bold num text-white mt-2">{metrics.total}</div>
              </div>
              <div className="bg-slate-900 border border-emerald-500/30 rounded-xl p-5">
                <div className="text-xs text-emerald-300">اشتراكات نشطة</div>
                <div className="text-3xl font-bold num text-emerald-400 mt-2">{metrics.active}</div>
              </div>
              <div className="bg-slate-900 border border-sky-500/30 rounded-xl p-5">
                <div className="text-xs text-sky-300">اشتراكات تجريبية</div>
                <div className="text-3xl font-bold num text-sky-400 mt-2">{metrics.trial}</div>
              </div>
              <div className="bg-slate-900 border border-red-500/30 rounded-xl p-5">
                <div className="text-xs text-red-300">منتهية / موقوفة</div>
                <div className="text-3xl font-bold num text-red-400 mt-2">{metrics.expiredOrSuspended}</div>
                <div className="text-[11px] text-amber-300 mt-1">قريب الانتهاء: {metrics.expiring}</div>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
                <div className="text-xs text-slate-400">إيرادات الاشتراكات المدفوعة</div>
                <div className="text-2xl font-bold num text-white mt-2">
                  {formatMoney(metrics.revenue, symbol)}
                </div>
              </div>
            </div>

            {/* Live Cloud Platform Telemetry */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Activity className="w-4 h-4 text-emerald-400" />
                  <h3 className="text-sm font-display font-bold text-white">
                    إحصائيات السحابة الفورية
                  </h3>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setTab('ads')}
                    className="h-8 px-3 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/30 text-amber-300 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Megaphone className="w-3.5 h-3.5" />
                    <span>استوديو الإعلانات ({activeAdsCount})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void refreshPlatformOverviewStats()}
                    className="h-8 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>تحديث المؤشرات</span>
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
                  <div className="text-slate-400">الشركات بالسحابة</div>
                  <div className="text-xl font-bold num text-white mt-1">
                    {platformOverviewStats ? platformOverviewStats.totalSubscriptions : '—'}
                  </div>
                </div>
                <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
                  <div className="text-slate-400">الاشتراكات النشطة</div>
                  <div className="text-xl font-bold num text-emerald-400 mt-1">
                    {platformOverviewStats ? platformOverviewStats.activeSubscriptions : '—'}
                  </div>
                </div>
                <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
                  <div className="text-slate-400">إجمالي الفروع</div>
                  <div className="text-xl font-bold num text-sky-400 mt-1">
                    {platformOverviewStats ? platformOverviewStats.totalBranches : '—'}
                  </div>
                </div>
                <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
                  <div className="text-slate-400">إجمالي المستخدمين</div>
                  <div className="text-xl font-bold num text-amber-300 mt-1">
                    {platformOverviewStats ? platformOverviewStats.totalUsers : '—'}
                  </div>
                </div>
                <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
                  <div className="text-slate-400">الأجهزة المتصلة</div>
                  <div className="text-xl font-bold num text-emerald-300 mt-1">
                    {platformOverviewStats ? platformOverviewStats.activeDevices : '—'}
                  </div>
                </div>
                <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
                  <div className="text-slate-400">الإعلانات النشطة</div>
                  <div className="text-xl font-bold num text-amber-400 mt-1">
                    {platformOverviewStats ? platformOverviewStats.activeBroadcasts : activeAdsCount}
                  </div>
                </div>
              </div>
            </div>

            {/* Official Owner Bank & Contact Card */}
            <div className="bg-gradient-to-l from-slate-900 to-emerald-950/40 border border-amber-500/30 rounded-2xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Crown className="w-5 h-5 text-amber-400" />
                  <h3 className="text-base font-display font-bold text-white">
                    بيانات صاحب النظام والتحصيل المعتمدة
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('payments')}
                  className="text-xs text-amber-300 hover:underline cursor-pointer"
                >
                  تعديل البيانات
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4">
                  <div className="text-slate-400">صاحب النظام</div>
                  <div className="font-bold text-white text-sm mt-1">{oc.ownerName}</div>
                </div>
                <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 flex items-start justify-between gap-2">
                  <div>
                    <div className="text-slate-400">{oc.paymentBankOrWallet}</div>
                    <div dir="ltr" className="font-mono font-bold text-amber-300 text-sm mt-1 text-right">
                      {oc.paymentAccountNumber}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText('acc-new', oc.paymentAccountNumber)}
                    className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                    title="نسخ"
                  >
                    {copiedId === 'acc-new' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 flex items-start justify-between gap-2">
                  <div>
                    <div className="text-slate-400">{oc.paymentAccountOldLabel || 'حساب الكريمي (قديم)'}</div>
                    <div dir="ltr" className="font-mono font-bold text-emerald-300 text-sm mt-1 text-right">
                      {oc.paymentAccountOldNumber || '3122058653'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText('acc-old', oc.paymentAccountOldNumber || '3122058653')}
                    className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                    title="نسخ"
                  >
                    {copiedId === 'acc-old' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 flex items-start justify-between gap-2">
                  <div>
                    <div className="text-slate-400">رقم الجوال</div>
                    <div dir="ltr" className="font-mono font-bold text-white text-sm mt-1 text-right">
                      {oc.ownerPhone}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText('phone', oc.ownerPhone)}
                    className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                    title="نسخ"
                  >
                    {copiedId === 'phone' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4 text-xs">
                <div>
                  <div className="font-bold text-white">معاينة بيئة المشترك الحالية ({state.settings.companyName})</div>
                  <p className="text-slate-400 mt-1">
                    الفروع النشطة: <strong className="text-emerald-300 num">{state.branches.length}</strong> ·
                    المستخدمون: <strong className="text-sky-300 num">{state.users.length}</strong> ·
                    سجلات انتظار المزامنة:{' '}
                    <strong className="text-amber-300 num">
                      {(state.syncOutbox || []).filter((o) => o.status !== 'synced').length}
                    </strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('keygen')}
                  className="h-9 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold inline-flex items-center gap-2 cursor-pointer"
                >
                  <KeyRound className="w-4 h-4" />
                  <span>توليد مفتاح لمشترك</span>
                </button>
              </div>

              <form
                data-testid="owner-broadcast-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  const res = sendOwnerBroadcast({
                    title: bcTitle,
                    message: bcMessage,
                    severity: bcSeverity,
                  });
                  if (!res.ok && res.error) {
                    pushToast('error', res.error);
                    return;
                  }
                  setBcTitle('');
                  setBcMessage('');
                }}
                className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-2.5 text-xs"
              >
                <div className="font-bold text-white flex items-center justify-between gap-2">
                  <span>بث إشعار أو تعميم إداري عاجل للمشتركين</span>
                  <select
                    value={bcSeverity}
                    onChange={(e) => setBcSeverity(e.target.value as 'info' | 'warning' | 'urgent')}
                    className="h-7 px-2 rounded bg-slate-950 border border-slate-700 text-amber-300 text-[11px]"
                  >
                    <option value="urgent">عاجل</option>
                    <option value="warning">تنبيه</option>
                    <option value="info">معلومة</option>
                  </select>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    required
                    value={bcTitle}
                    onChange={(e) => setBcTitle(e.target.value)}
                    placeholder="عنوان التعميم..."
                    className="sm:w-44 h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white"
                  />
                  <input
                    type="text"
                    required
                    value={bcMessage}
                    onChange={(e) => setBcMessage(e.target.value)}
                    placeholder="نص الإشعار أو تذكير التجديد..."
                    className="flex-1 h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white"
                  />
                  <button
                    type="submit"
                    data-testid="owner-broadcast-submit-btn"
                    className="h-9 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold cursor-pointer whitespace-nowrap"
                  >
                    إرسال التعميم
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* SUBSCRIBERS */}
        {tab === 'subscribers' && (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            <form
              onSubmit={handleAddSubscriber}
              className="xl:col-span-4 bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3 text-xs"
            >
              <h3 className="text-sm font-display font-bold text-white flex items-center gap-2">
                <Plus className="w-4 h-4 text-amber-400" />
                <span>إضافة مشترك جديد</span>
              </h3>
              <input
                type="text"
                required
                value={subOffice}
                onChange={(e) => setSubOffice(e.target.value)}
                placeholder="اسم المكتب / المؤسسة المشتركة *"
                className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white"
              />
              <input
                type="text"
                value={subOwner}
                onChange={(e) => setSubOwner(e.target.value)}
                placeholder="اسم صاحب المكتب"
                className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  dir="ltr"
                  value={subPhone}
                  onChange={(e) => setSubPhone(e.target.value)}
                  placeholder="رقم الجوال / واتساب"
                  className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white text-right"
                />
                <input
                  type="text"
                  value={subCity}
                  onChange={(e) => setSubCity(e.target.value)}
                  placeholder="المدينة"
                  className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={subPlan}
                  onChange={(e) => {
                    const p = e.target.value as SubscriptionPlan;
                    setSubPlan(p);
                    setSubPrice(
                      String(
                        p === 'annual'
                          ? oc.defaultAnnualPrice
                          : p === 'semi_annual'
                            ? oc.defaultSemiAnnualPrice
                            : p === 'monthly'
                              ? oc.defaultMonthlyPrice
                              : 0
                      )
                    );
                  }}
                  className="h-9 px-2 bg-slate-950 border border-slate-700 rounded-lg text-white"
                >
                  <option value="annual">سنوي</option>
                  <option value="semi_annual">نصف سنوي</option>
                  <option value="monthly">شهري</option>
                  <option value="trial">تجريبي</option>
                </select>
                <input
                  type="number"
                  value={subPrice}
                  onChange={(e) => setSubPrice(e.target.value)}
                  placeholder="المبلغ"
                  className="h-9 px-2 bg-slate-950 border border-slate-700 rounded-lg text-white num"
                />
                <input
                  type="number"
                  min={1}
                  value={subBranches}
                  onChange={(e) => setSubBranches(e.target.value)}
                  placeholder="الفروع"
                  className="h-9 px-2 bg-slate-950 border border-slate-700 rounded-lg text-white num"
                />
              </div>
              <input
                type="email"
                dir="ltr"
                value={subEmail}
                onChange={(e) => setSubEmail(e.target.value)}
                placeholder="البريد الإلكتروني (للتفعيل السحابي التلقائي)"
                className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white text-right"
              />
              <input
                type="password"
                value={subPassword}
                onChange={(e) => setSubPassword(e.target.value)}
                placeholder="كلمة مرور المشترك (6 أحرف+ للتفعيل المباشر)"
                className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white"
              />
              <div className="flex items-center justify-between gap-2 bg-slate-950/70 border border-slate-800 rounded-lg px-3 py-2">
                <span className="text-slate-300 font-semibold">وضع المزامنة:</span>
                <select
                  value={subSyncMode}
                  onChange={(e) => setSubSyncMode(e.target.value as 'cloud' | 'drive_only')}
                  className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-emerald-300 font-semibold"
                >
                  <option value="cloud">المزامنة السحابية التلقائية</option>
                  <option value="drive_only">Google Drive / محلي فقط</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={subAdding}
                className="w-full h-10 bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-bold rounded-lg cursor-pointer"
              >
                {subAdding ? 'جاري التفعيل والربط...' : 'حفظ وتفعيل المشترك ومفتاحه'}
              </button>
            </form>

            <div className="xl:col-span-8 bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
              <div className="p-4 border-b border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-bold text-white">سجل المشتركين ({filteredSubs.length})</span>
                  <input
                    type="text"
                    value={subSearch}
                    onChange={(e) => setSubSearch(e.target.value)}
                    placeholder="بحث باسم المكتب أو الهاتف أو المفتاح..."
                    className="h-8 px-3 bg-slate-950 border border-slate-700 rounded-lg text-xs text-white w-64"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  {(
                    [
                      { id: 'all', label: `الكل (${metrics.total})` },
                      { id: 'active', label: `نشط (${metrics.active})` },
                      { id: 'trial', label: `تجريبي (${metrics.trial})` },
                      { id: 'expiring', label: `قريب الانتهاء (${metrics.expiring})` },
                      { id: 'inactive', label: `موقوف / منتهي (${metrics.expiredOrSuspended})` },
                    ] as Array<{ id: SubStatusFilter; label: string }>
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setSubFilter(f.id)}
                      className={`px-2.5 py-1 rounded-lg border font-semibold cursor-pointer ${
                        subFilter === f.id
                          ? 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-950/60 text-slate-400">
                    <tr>
                      <th className="text-right py-2.5 px-3">المكتب / المالك / الفروع</th>
                      <th className="text-right py-2.5 px-3">المفتاح</th>
                      <th className="text-right py-2.5 px-3">الانتهاء</th>
                      <th className="text-right py-2.5 px-3">الحالة</th>
                      <th className="text-left py-2.5 px-3">تجديد سريع وإجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {filteredSubs.map((s) => {
                      const rem = daysRemaining(s.endDate, todayIso);
                      const waText = `مرحباً ${s.ownerName} (${s.officeName})، لتجديد اشتراككم في ${oc.brandNameAr} بمبلغ ${formatMoney(oc.defaultAnnualPrice, symbol)} يرجى التحويل إلى:\n• ${oc.paymentBankOrWallet}: ${oc.paymentAccountNumber}\n• ${oc.paymentAccountOldLabel || 'كريمي قديم'}: ${oc.paymentAccountOldNumber || '3122058653'}\nباسم: ${oc.ownerName} · جوال: ${oc.ownerPhone}`;
                      return (
                        <tr key={s.id} className="hover:bg-slate-800/40">
                          <td className="py-3 px-3">
                            <div className="font-bold text-white">{s.officeName}</div>
                            <div className="text-slate-400 flex flex-wrap items-center gap-2 mt-0.5">
                              <span>
                                {s.ownerName} · {s.phone || '—'}
                              </span>
                              <span className="inline-flex items-center gap-1 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-amber-300 font-semibold num">
                                <button
                                  type="button"
                                  onClick={() => handleAdjustBranchQuota(s, -1)}
                                  className="hover:text-white cursor-pointer"
                                  title="إنقاص حد الفروع"
                                >
                                  <Minus className="w-3 h-3" />
                                </button>
                                <span>حد الفروع: {s.maxBranches}</span>
                                <button
                                  type="button"
                                  onClick={() => handleAdjustBranchQuota(s, 1)}
                                  className="hover:text-white cursor-pointer"
                                  title="زيادة حد الفروع"
                                >
                                  <Plus className="w-3 h-3" />
                                </button>
                              </span>
                            </div>
                          </td>
                          <td className="py-3 px-3 font-mono text-[11px] text-amber-300" dir="ltr">
                            <div className="inline-flex items-center gap-1.5">
                              <span>{s.licenseKey}</span>
                              <button
                                type="button"
                                onClick={() => copyText(`lic-${s.id}`, s.licenseKey)}
                                className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                                title="نسخ مفتاح الترخيص"
                              >
                                {copiedId === `lic-${s.id}` ? (
                                  <Check className="w-3 h-3 text-emerald-400" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                              </button>
                            </div>
                          </td>
                          <td className="py-3 px-3 num">
                            <div>{s.endDate}</div>
                            <div className={rem < 0 ? 'text-red-400' : rem <= 7 ? 'text-amber-400' : 'text-emerald-400'}>
                              {rem < 0 ? `منتهي منذ ${Math.abs(rem)} يوم` : `متبقي ${rem} يوم`}
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded font-semibold ${
                                s.status === 'trial' && rem >= 0
                                  ? 'bg-sky-500/15 text-sky-300'
                                  : s.status === 'pending'
                                    ? 'bg-amber-500/15 text-amber-300'
                                    : s.status === 'active' && rem >= 0
                                      ? 'bg-emerald-500/15 text-emerald-300'
                                      : 'bg-red-500/15 text-red-300'
                              }`}
                            >
                              {s.status === 'suspended'
                                ? 'موقوف'
                                : s.status === 'pending'
                                  ? 'بانتظار التفعيل'
                                  : s.status === 'trial' && rem >= 0
                                    ? 'تجريبي'
                                    : rem < 0
                                      ? 'منتهي'
                                      : 'نشط'}
                            </span>
                            <div className="mt-1">
                              <span
                                className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                  s.syncMode !== 'drive_only'
                                    ? 'bg-sky-950/60 border-sky-700 text-sky-300'
                                    : 'bg-slate-800 border-slate-700 text-slate-300'
                                }`}
                              >
                                {s.syncMode !== 'drive_only' ? 'مزامنة سحابية' : 'محلي / Drive فقط'}
                              </span>
                            </div>
                          </td>
                          <td className="py-3 px-3 text-left">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => handleRenewSub(s, 30, oc.defaultMonthlyPrice)}
                                className="px-2 py-1 rounded bg-emerald-600/20 text-emerald-300 hover:bg-emerald-600/30 font-semibold cursor-pointer text-[11px]"
                                title="تجديد شهر واحد (+30 يوم)"
                              >
                                +1 شهر
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRenewSub(s, 182, oc.defaultSemiAnnualPrice)}
                                className="px-2 py-1 rounded bg-sky-600/20 text-sky-300 hover:bg-sky-600/30 font-semibold cursor-pointer text-[11px]"
                                title="تجديد 6 أشهر (+182 يوم)"
                              >
                                +6 أشهر
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRenewSub(s, 365, oc.defaultAnnualPrice)}
                                className="px-2 py-1 rounded bg-amber-500/20 text-amber-300 hover:bg-amber-500/30 font-semibold cursor-pointer text-[11px]"
                                title="تجديد سنة كاملة (+365 يوم)"
                              >
                                +1 سنة
                              </button>
                              {s.phone && (
                                <a
                                  href={buildWhatsAppUrl(s.phone, waText)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="px-2 py-1 rounded bg-green-600/20 text-green-300 hover:bg-green-600/30"
                                  title="إرسال تذكير واتساب"
                                >
                                  <MessageSquare className="w-3.5 h-3.5" />
                                </a>
                              )}
                              <button
                                type="button"
                                data-testid={`owner-pull-tenant-${s.id}`}
                                disabled={pullingTenantId !== null}
                                onClick={() => void handlePullTenantUpdates(s.tenantId || s.id, s.officeName)}
                                className="px-2 py-1 rounded bg-sky-600/25 text-sky-200 hover:bg-sky-600/40 font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                title={`سحب التحديثات الجديدة فقط ودمجها في: ${getTenantDbFilePath(s.tenantId || s.id)}`}
                              >
                                <Download className="w-3 h-3" />
                                <span>
                                  {pullingTenantId === (s.tenantId || s.id)
                                    ? 'جاري السحب...'
                                    : 'سحب جميع التحديثات'}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleSub(s)}
                                className="px-2 py-1 rounded bg-slate-800 text-slate-200 hover:bg-slate-700 cursor-pointer"
                              >
                                {s.status === 'active' || s.status === 'trial' ? 'إيقاف' : 'تفعيل'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteSub(s)}
                                className="p-1 rounded text-red-400 hover:bg-red-950/60 cursor-pointer"
                                title="حذف"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ANALYTICS & REVENUE DASHBOARD */}
        {tab === 'analytics' && (() => {
          const paidSubs = subs.filter((s) => s.isPaid);
          const unpaidSubs = subs.filter((s) => !s.isPaid);
          const planBuckets: Array<{ key: string; label: string; count: number; revenue: number; color: string }> = [
            { key: 'annual', label: 'سنوي (السحابة + Drive)', count: 0, revenue: 0, color: 'bg-emerald-500' },
            { key: 'semi_annual', label: 'نصف سنوي', count: 0, revenue: 0, color: 'bg-sky-500' },
            { key: 'monthly', label: 'شهري', count: 0, revenue: 0, color: 'bg-amber-500' },
            { key: 'trial', label: 'تجريبي', count: 0, revenue: 0, color: 'bg-violet-500' },
            { key: 'drive_only', label: 'Drive فقط / مخصص', count: 0, revenue: 0, color: 'bg-rose-500' },
          ];
          const cityMap = new Map<string, { city: string; count: number; branches: number; revenue: number }>();
          let mrrEstimate = 0;
          for (const s of subs) {
            const pKey =
              s.plan === 'annual' || s.plan === 'semi_annual' || s.plan === 'monthly' || s.plan === 'trial'
                ? s.plan
                : 'drive_only';
            const b = planBuckets.find((x) => x.key === pKey)!;
            b.count += 1;
            if (s.isPaid) b.revenue += Number(s.amount || 0);
            if (s.status === 'active' && daysRemaining(s.endDate, todayIso) >= 0 && s.isPaid) {
              const amt = Number(s.amount || 0);
              if (s.plan === 'annual') mrrEstimate += amt / 12;
              else if (s.plan === 'semi_annual') mrrEstimate += amt / 6;
              else if (s.plan === 'monthly') mrrEstimate += amt;
            }
            const city = (s.city || 'غير محدد').trim() || 'غير محدد';
            const cur = cityMap.get(city) || { city, count: 0, branches: 0, revenue: 0 };
            cur.count += 1;
            cur.branches += Number(s.maxBranches || 1);
            if (s.isPaid) cur.revenue += Number(s.amount || 0);
            cityMap.set(city, cur);
          }
          const arrEstimate = Math.round(mrrEstimate * 12);
          const convDenom = subs.length || 1;
          const conversionPct = Math.round((paidSubs.length / convDenom) * 100);
          const totalBranchesQuota = subs.reduce((acc, s) => acc + Number(s.maxBranches || 1), 0);
          const cityRows = Array.from(cityMap.values()).sort((a, b) => b.count - a.count);
          const maxBucketCount = Math.max(1, ...planBuckets.map((b) => b.count));

          return (
            <div className="space-y-5" data-testid="owner-analytics-panel">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
                  <div className="text-[11px] text-slate-400">الإيراد الشهري المتوقع (MRR)</div>
                  <div className="text-xl font-bold num text-emerald-400 mt-1">
                    {formatMoney(Math.round(mrrEstimate), symbol)}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">من الاشتراكات النشطة المدفوعة</div>
                </div>
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
                  <div className="text-[11px] text-slate-400">الإيراد السنوي المتوقع (ARR)</div>
                  <div className="text-xl font-bold num text-amber-300 mt-1">
                    {formatMoney(arrEstimate, symbol)}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">تقدير سنوي بناءً على MRR</div>
                </div>
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
                  <div className="text-[11px] text-slate-400">نسبة التحويل إلى مدفوع</div>
                  <div className="text-xl font-bold num text-sky-400 mt-1">{conversionPct}%</div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    {paidSubs.length} مدفوع · {unpaidSubs.length} غير مدفوع
                  </div>
                </div>
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
                  <div className="text-[11px] text-slate-400">إجمالي حصص الفروع المرخّصة</div>
                  <div className="text-xl font-bold num text-white mt-1">{totalBranchesQuota} فرع</div>
                  <div className="text-[11px] text-slate-500 mt-1">عبر {subs.length} مكتب / شركة</div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
                  <h3 className="text-sm font-display font-bold text-white">توزيع الباقات والإيرادات</h3>
                  <div className="space-y-3">
                    {planBuckets.map((b) => (
                      <div key={b.key} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-200">{b.label}</span>
                          <span className="num text-slate-400">
                            {b.count} مشترك · <strong className="text-emerald-400">{formatMoney(b.revenue, symbol)}</strong>
                          </span>
                        </div>
                        <div className="h-2.5 bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${b.color}`}
                            style={{ width: `${Math.round((b.count / maxBucketCount) * 100)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
                  <h3 className="text-sm font-display font-bold text-white">الانتشار الجغرافي حسب المدينة</h3>
                  {cityRows.length === 0 ? (
                    <div className="text-xs text-slate-500 py-8 text-center">لا توجد اشتراكات مسجلة بعد.</div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead className="text-slate-400 border-b border-slate-800">
                          <tr>
                            <th className="text-right py-2 font-medium">المدينة</th>
                            <th className="text-center py-2 font-medium">المكاتب</th>
                            <th className="text-center py-2 font-medium">الفروع المرخّصة</th>
                            <th className="text-left py-2 font-medium">المحصل</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70">
                          {cityRows.map((c) => (
                            <tr key={c.city}>
                              <td className="py-2 font-semibold text-slate-200">{c.city}</td>
                              <td className="py-2 text-center num">{c.count}</td>
                              <td className="py-2 text-center num">{c.branches}</td>
                              <td className="py-2 text-left num text-emerald-400 font-semibold">
                                {formatMoney(c.revenue, symbol)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

        {/* DEVELOPER CLOUD ARCHIVE & SYNC OFFLOAD */}
        {tab === 'archive' && (
          <div className="space-y-5">
            <div className="bg-slate-900 border border-sky-500/35 rounded-2xl p-5 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <h3 className="text-sm font-display font-bold text-sky-200 flex items-center gap-2">
                    <Download className="w-4 h-4 text-sky-400" />
                    <span>سحب جميع التحديثات إلى قاعدة المشترك الموحّدة (tenant.db)</span>
                  </h3>
                  <p className="text-slate-300">
                    حصري لبوابة المطور: يسحب السجلات الجديدة والمعدّلة فقط بعد آخر توقيت سحب (
                    <code className="font-mono text-amber-300">last_pulled_at</code>) ويدمجها في مكانها (
                    <code className="font-mono text-emerald-300">global_id</code>) داخل ملف واحد ثابت لكل مشترك مع قاعدة <strong>الأرشفة والتحقق قبل التقليم</strong> (لا تُمس قواعد أجهزة العملاء أو الفروع).
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <select
                    aria-label="جدول السحب الدوري"
                    data-testid="owner-pull-schedule-select"
                    value={state.settings.ownerPullSchedule || 'manual'}
                    onChange={(e) =>
                      updateSettings({
                        ownerPullSchedule: e.target.value as 'manual' | 'every_2_days' | 'weekly',
                      })
                    }
                    className="h-9 px-2.5 rounded-lg bg-slate-950 border border-slate-700 text-slate-100 text-xs font-semibold"
                  >
                    <option value="manual">الجدول: يدوي</option>
                    <option value="every_2_days">الجدول: كل يومين</option>
                    <option value="weekly">الجدول: أسبوعياً</option>
                  </select>
                  <button
                    type="button"
                    data-testid="owner-pull-all-btn"
                    disabled={pullingTenantId !== null || subs.length === 0}
                    onClick={() => void handlePullAllTenants()}
                    className="h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{pullingTenantId === '__all__' ? 'جاري السحب...' : 'سحب الكل'}</span>
                  </button>
                </div>
              </div>
              {pullSummary && (
                <div
                  data-testid="owner-pull-summary-card"
                  className="p-3.5 rounded-xl bg-slate-950/90 border border-emerald-500/40 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]"
                >
                  <div>
                    <div className="text-slate-400">المشتركون المحدّثون</div>
                    <div className="text-sm font-bold text-white num">{pullSummary.subscribersUpdated}</div>
                  </div>
                  <div>
                    <div className="text-slate-400">السجلات المدمجة</div>
                    <div className="text-sm font-bold text-sky-300 num">{pullSummary.mergedRecords}</div>
                  </div>
                  <div>
                    <div className="text-slate-400">مساحة استضافة قابلة للتوفير</div>
                    <div className="text-sm font-bold text-amber-300 num">~{pullSummary.freedApproxKb} KB</div>
                  </div>
                  <div>
                    <div className="text-slate-400">حالة التحقق (SHA-256)</div>
                    <div className={`text-sm font-bold ${pullSummary.verifiedOk ? 'text-emerald-400' : 'text-amber-400'}`}>
                      {pullSummary.verifiedOk ? 'تم التحقق بأمان' : 'يحتاج مراجعة'}
                    </div>
                  </div>
                  <div className="col-span-2 sm:col-span-4 text-slate-300 border-t border-slate-800 pt-2">
                    {pullSummary.note}
                  </div>
                </div>
              )}
              {subs.length === 0 ? (
                <div className="text-slate-400 py-3">أضف مشتركاً أولاً من تبويب «إدارة المشتركين» لتحديث قاعدته.</div>
              ) : (
                <div className="divide-y divide-slate-800 border border-slate-800 rounded-xl overflow-hidden">
                  {subs.map((s) => {
                    const tid = s.tenantId || s.id;
                    const rec = pullWatermarks[tid];
                    return (
                      <div key={s.id} className="p-3.5 bg-slate-950/60 flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0 space-y-0.5">
                          <div className="font-bold text-white">{s.officeName}</div>
                          <div dir="ltr" className="font-mono text-[10.5px] text-slate-400 truncate text-right">
                            {getTenantDbFilePath(tid)}
                          </div>
                          {rec ? (
                            <div className="text-[11px] text-emerald-300 num">
                              آخر سحب: {rec.lastPulledAt.slice(0, 19).replace('T', ' ')} · إجمالي: {rec.totalRecords} سجل · SHA-256: {rec.checksumSha256.slice(0, 12)}…
                            </div>
                          ) : (
                            <div className="text-[11px] text-amber-300">لم يتم السحب لهذا المشترك بعد.</div>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={pullingTenantId !== null}
                          onClick={() => void handlePullTenantUpdates(tid, s.officeName)}
                          className="h-9 px-3.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>
                            {pullingTenantId === tid ? 'جاري التحديث...' : 'سحب جميع التحديثات'}
                          </span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            <OwnerCloudArchivePanel />
          </div>
        )}

        {/* ADS & BROADCASTS STUDIO */}
        {tab === 'ads' && <OwnerAdsStudioPanel />}

        {/* DEVELOPER MESSAGE TEMPLATES */}
        {tab === 'templates' && (() => {
          const sampleSub =
            subs.find((s) => s.id === previewSubId) ||
            subs[0] || {
              id: 'sample',
              officeName: 'مكتب النموذج الزراعي',
              ownerName: 'مصطفى الكحلاني',
              phone: '777000000',
              endDate: addDaysToIso(todayIso, 5),
              amount: oc.defaultAnnualPrice || 25000,
            };
          const renderTpl = (raw: string) =>
            raw
              .replaceAll('{officeName}', sampleSub.officeName || '')
              .replaceAll('{ownerName}', sampleSub.ownerName || '')
              .replaceAll('{endDate}', sampleSub.endDate || todayIso)
              .replaceAll('{amount}', formatMoney(Number(sampleSub.amount || oc.defaultAnnualPrice || 0), symbol))
              .replaceAll('{bankName}', oc.paymentBankOrWallet || 'بنك الكريمي')
              .replaceAll('{accountNum}', oc.paymentAccountNumber || '—')
              .replaceAll('{ownerPhone}', oc.ownerPhone || '—');
          const rendered = renderTpl(devTemplates[selectedTplKey] || '');
          const saveTemplates = () => {
            try {
              localStorage.setItem(TEMPLATE_STORAGE_KEY, JSON.stringify(devTemplates));
              pushToast('success', 'تم حفظ قوالب رسائل المطور محلياً بنجاح.');
            } catch {
              pushToast('error', 'تعذّر حفظ القوالب في التخزين المحلي.');
            }
          };

          return (
            <div className="space-y-4 max-w-4xl" data-testid="owner-templates-panel">
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ['welcome', 'ترحيب وتفعيل'],
                        ['renewal', 'تذكير بالتجديد'],
                        ['expired', 'إشعار انتهاء الاشتراك'],
                      ] as const
                    ).map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setSelectedTplKey(k)}
                        className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer border ${
                          selectedTplKey === k
                            ? 'bg-amber-500 text-slate-950 border-amber-400'
                            : 'bg-slate-950 text-slate-300 border-slate-700 hover:bg-slate-800'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                  <select
                    value={previewSubId}
                    onChange={(e) => setPreviewSubId(e.target.value)}
                    className="h-8 px-2.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-200"
                  >
                    {subs.length === 0 && <option value="">معاينة على مكتب تجريبي</option>}
                    {subs.map((s) => (
                      <option key={s.id} value={s.id}>
                        معاينة: {s.officeName}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="text-[11px] text-slate-400 flex flex-wrap gap-1.5">
                  <span>المتغيرات المتاحة:</span>
                  {['{officeName}', '{ownerName}', '{endDate}', '{amount}', '{bankName}', '{accountNum}', '{ownerPhone}'].map(
                    (tok) => (
                      <button
                        key={tok}
                        type="button"
                        onClick={() =>
                          setDevTemplates((prev: typeof defaultTemplates) => ({
                            ...prev,
                            [selectedTplKey]: `${prev[selectedTplKey]} ${tok}`,
                          }))
                        }
                        className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-amber-300 font-mono cursor-pointer"
                      >
                        {tok}
                      </button>
                    )
                  )}
                </div>

                <textarea
                  rows={5}
                  value={devTemplates[selectedTplKey]}
                  onChange={(e) =>
                    setDevTemplates((prev: typeof defaultTemplates) => ({
                      ...prev,
                      [selectedTplKey]: e.target.value,
                    }))
                  }
                  className="w-full p-3 bg-slate-950 border border-slate-700 rounded-xl text-white leading-relaxed"
                />

                <div className="p-3.5 rounded-xl bg-emerald-950/30 border border-emerald-700/40 space-y-1.5">
                  <div className="text-[11px] font-bold text-emerald-300">معاينة النص النهائي:</div>
                  <p className="text-slate-100 leading-relaxed whitespace-pre-wrap">{rendered}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={saveTemplates}
                    className="h-9 px-4 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>حفظ القوالب</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => copyText(`tpl-${selectedTplKey}`, rendered)}
                    className="h-9 px-4 bg-slate-800 hover:bg-slate-700 text-white font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedId === `tpl-${selectedTplKey}` ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>نسخ المعاينة</span>
                  </button>
                  {sampleSub.phone && (
                    <a
                      href={buildWhatsAppUrl(sampleSub.phone, rendered)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-9 px-4 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-lg inline-flex items-center gap-1.5"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>فتح واتساب للمشترك المحدد</span>
                    </a>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

        {/* SYSTEM DIAGNOSTICS & HEALTH CHECKER */}
        {tab === 'diagnostics' && (() => {
          const runDiagnostics = () => {
            let bytes = 0;
            let keys = 0;
            try {
              keys = localStorage.length;
              for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i) || '';
                const v = localStorage.getItem(k) || '';
                bytes += (k.length + v.length) * 2;
              }
            } catch {
              // ignore
            }
            const audit = verifyAuditHashChain(state.auditLogs || []);
            const fp = getDeviceFingerprint();
            setDiagReport({
              checkedAt: new Date().toISOString(),
              audit,
              storageBytes: bytes,
              storageKeys: keys,
              deviceFingerprint: fp,
            });
            pushToast('success', audit.intact ? 'فحص السلامة مكتمل — سلسلة التدقيق سليمة.' : 'تم رصد خلل في سلسلة التدقيق!');
          };
          const downloadDiagJson = () => {
            const payload = {
              generatedAt: new Date().toISOString(),
              ownerCloudState: ownerCloudStatus.state,
              counts: {
                subscriptions: subs.length,
                branches: state.branches.length,
                users: state.users.length,
                customers: state.customers.length,
                suppliers: state.suppliers.length,
                items: state.items.length,
                invoices: state.invoices.length,
                vouchers: state.vouchers.length,
                journalEntries: state.journalEntries?.length ?? 0,
                auditLogs: state.auditLogs.length,
                pendingSync: (state.invoices || []).filter((i) => !i.isSynced).length + (state.vouchers || []).filter((v) => !v.isSynced).length,
              },
              diagnostics: diagReport,
            };
            const filename = `alkahlani-diagnostics-${todayIso}.json`;
            const jsonText = JSON.stringify(payload, null, 2);
            const androidBridge =
              typeof window !== 'undefined'
                ? (window as unknown as {
                    AlKahlaniAndroid?: { saveTextFile?: (name: string, data: string, mime: string) => boolean };
                  }).AlKahlaniAndroid
                : undefined;
            if (androidBridge?.saveTextFile) {
              try {
                if (androidBridge.saveTextFile(filename, jsonText, 'application/json')) return;
              } catch {
                // fall through
              }
            }
            const blob = new Blob([jsonText], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            a.click();
            URL.revokeObjectURL(url);
          };
          const pendingSyncItems =
            (state.invoices || []).filter((i) => !i.isSynced).length +
            (state.vouchers || []).filter((v) => !v.isSynced).length;
          const storageQuotaMB = 5;
          const storageMB = diagReport ? diagReport.storageBytes / (1024 * 1024) : 0;
          const storagePct = Math.min(100, Math.round((storageMB / storageQuotaMB) * 100));

          return (
            <div className="space-y-4" data-testid="owner-diagnostics-panel">
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-display font-bold text-white">أداة الفحص التشخيصي وسلامة البيانات</h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    تحقق من سلامة سلسلة التدقيق الرقمية (SHA-256)، استهلاك التخزين المحلي، وبصمة الجهاز، وحالة المزامنة.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={runDiagnostics}
                    className="h-9 px-4 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Stethoscope className="w-4 h-4" />
                    <span>تشغيل الفحص الآن</span>
                  </button>
                  <button
                    type="button"
                    onClick={downloadDiagJson}
                    className="h-9 px-4 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-semibold text-xs rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>تصدير تقرير JSON</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                {[
                  { label: 'الفواتير', val: state.invoices.length },
                  { label: 'السندات', val: state.vouchers.length },
                  { label: 'الأصناف', val: state.items.length },
                  { label: 'العملاء / الموردون', val: `${state.customers.length} / ${state.suppliers.length}` },
                  { label: 'القيود اليومية', val: state.journalEntries?.length ?? 0 },
                  { label: 'سجلات التدقيق', val: state.auditLogs.length },
                  { label: 'غير متزامن (معلق)', val: pendingSyncItems },
                  { label: 'حالة منصة السحابة', val: platformOverviewStats ? 'متصل' : ownerCloudStatus.state },
                ].map((stat) => (
                  <div key={stat.label} className="bg-slate-900 border border-slate-800 rounded-xl p-3.5">
                    <div className="text-[11px] text-slate-400">{stat.label}</div>
                    <div className="text-lg font-bold num text-white mt-0.5">{stat.val}</div>
                  </div>
                ))}
              </div>

              {diagReport && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                  <div
                    className={`rounded-2xl p-5 border space-y-2 ${
                      diagReport.audit.intact
                        ? 'bg-emerald-950/30 border-emerald-600/40'
                        : 'bg-red-950/40 border-red-600/50'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-bold text-sm">
                      {diagReport.audit.intact ? (
                        <ShieldCheck className="w-5 h-5 text-emerald-400" />
                      ) : (
                        <ShieldAlert className="w-5 h-5 text-red-400" />
                      )}
                      <span className="text-white">
                        سلسلة التدقيق الرقمية (SHA-256)
                      </span>
                    </div>
                    <p className="text-slate-200">{diagReport.audit.summary}</p>
                    <div className="text-[11px] text-slate-400 num">
                      إجمالي المفحوص: {diagReport.audit.totalChecked} · المختوم بالتجزئة: {diagReport.audit.hashedCount}
                      {diagReport.audit.brokenEntryIds.length > 0 && (
                        <span className="text-red-300 block mt-1">
                          سجلات متأثرة: {diagReport.audit.brokenEntryIds.join(', ')}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-white">استهلاك التخزين المحلي</span>
                      <span className="num text-amber-300 font-mono">
                        {storageMB.toFixed(2)} MB / {storageQuotaMB} MB ({storagePct}%)
                      </span>
                    </div>
                    <div className="h-2.5 bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${storagePct > 80 ? 'bg-red-500' : storagePct > 55 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                        style={{ width: `${storagePct}%` }}
                      />
                    </div>
                    <div className="text-[11px] text-slate-400 space-y-1">
                      <div>عدد مفاتيح localStorage: <strong className="num text-slate-200">{diagReport.storageKeys}</strong></div>
                      <div className="break-all">
                        بصمة الجهاز الحالية: <code className="text-sky-300 font-mono">{diagReport.deviceFingerprint}</code>
                      </div>
                      <div>وقت الفحص: <span dir="ltr" className="num font-mono">{new Date(diagReport.checkedAt).toLocaleString('en-GB')}</span></div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* KEYGEN */}
        {tab === 'keygen' && (
          <div className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-2xl p-4">
            <LicenseGeneratorPanel />
          </div>
        )}

        {/* PAYMENTS */}
        {tab === 'payments' && (
          <form
            onSubmit={handleSavePayments}
            className="max-w-3xl bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4 text-xs"
          >
            <h3 className="text-sm font-display font-bold text-white">
              بيانات صاحب النظام والحسابات البنكية (تظهر للمشتركين عند التجديد)
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-400 mb-1">اسم الشركة المانحة (عربي)</label>
                <input
                  type="text"
                  value={brandNameAr}
                  onChange={(e) => setBrandNameAr(e.target.value)}
                  className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">اسم الشركة (إنجليزي)</label>
                <input
                  type="text"
                  dir="ltr"
                  value={brandNameEn}
                  onChange={(e) => setBrandNameEn(e.target.value)}
                  className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white text-right"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">اسم صاحب النظام</label>
                <input
                  type="text"
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">اسم صاحب الحساب البنكي</label>
                <input
                  type="text"
                  value={payName}
                  onChange={(e) => setPayName(e.target.value)}
                  className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">رقم الجوال</label>
                <input
                  type="text"
                  dir="ltr"
                  value={ownerPhone}
                  onChange={(e) => setOwnerPhone(e.target.value)}
                  className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white text-right font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">واتساب (صيغة دولية)</label>
                <input
                  type="text"
                  dir="ltr"
                  value={ownerWhatsApp}
                  onChange={(e) => setOwnerWhatsApp(e.target.value)}
                  className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white text-right font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">الحساب الأساسي (وصف)</label>
                <input
                  type="text"
                  value={payBankNew}
                  onChange={(e) => setPayBankNew(e.target.value)}
                  className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">رقم الحساب الأساسي (قعيطي)</label>
                <input
                  type="text"
                  dir="ltr"
                  value={payNumNew}
                  onChange={(e) => setPayNumNew(e.target.value)}
                  className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-amber-300 text-right font-mono font-bold"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">الحساب الإضافي (وصف)</label>
                <input
                  type="text"
                  value={payBankOld}
                  onChange={(e) => setPayBankOld(e.target.value)}
                  className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">رقم الحساب الإضافي (قديم)</label>
                <input
                  type="text"
                  dir="ltr"
                  value={payNumOld}
                  onChange={(e) => setPayNumOld(e.target.value)}
                  className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-emerald-300 text-right font-mono font-bold"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-slate-800">
              <div>
                <label className="block text-slate-400 mb-1">سعر الاشتراك السنوي (السحابة + Drive)</label>
                <input
                  type="number"
                  value={priceAnnual}
                  onChange={(e) => setPriceAnnual(e.target.value)}
                  className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white num"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">سعر نصف السنوي (السحابة + Drive)</label>
                <input
                  type="number"
                  value={priceSemi}
                  onChange={(e) => setPriceSemi(e.target.value)}
                  className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white num"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">سعر الشهري (السحابة + Drive)</label>
                <input
                  type="number"
                  value={priceMonth}
                  onChange={(e) => setPriceMonth(e.target.value)}
                  className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white num"
                />
              </div>
              <div>
                <label className="block text-emerald-300 mb-1">سعر السنوي (باقة Drive فقط)</label>
                <input
                  type="number"
                  value={drivePriceAnnual}
                  onChange={(e) => setDrivePriceAnnual(e.target.value)}
                  className="w-full h-9 px-3 bg-slate-950 border border-emerald-700/60 rounded-lg text-white num"
                />
              </div>
              <div>
                <label className="block text-emerald-300 mb-1">سعر نصف السنوي (باقة Drive فقط)</label>
                <input
                  type="number"
                  value={drivePriceSemi}
                  onChange={(e) => setDrivePriceSemi(e.target.value)}
                  className="w-full h-9 px-3 bg-slate-950 border border-emerald-700/60 rounded-lg text-white num"
                />
              </div>
              <div>
                <label className="block text-emerald-300 mb-1">سعر الشهري (باقة Drive فقط)</label>
                <input
                  type="number"
                  value={drivePriceMonth}
                  onChange={(e) => setDrivePriceMonth(e.target.value)}
                  className="w-full h-9 px-3 bg-slate-950 border border-emerald-700/60 rounded-lg text-white num"
                />
              </div>
            </div>
            <div>
              <label className="block text-slate-400 mb-1">البريد الإلكتروني للدعم</label>
              <input
                type="email"
                dir="ltr"
                value={supportEmail}
                onChange={(e) => setSupportEmail(e.target.value)}
                className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white text-right"
              />
            </div>
            <div>
              <label className="block text-sky-300 mb-1 font-semibold">
                رابط دليل الاستخدام والتشغيل الخارجي (PDF) — يُحدّث دون إعادة بناء التطبيق
              </label>
              <input
                type="url"
                dir="ltr"
                data-testid="owner-guide-url-input"
                value={guideUrlDraft}
                onChange={(e) => setGuideUrlDraft(e.target.value)}
                placeholder="https://example.com/al-kahlani-user-guide.pdf"
                className="w-full h-9 px-3 bg-slate-950 border border-sky-700/60 rounded-lg text-white text-right font-mono"
              />
            </div>
            <button
              type="submit"
              className="h-10 px-6 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-lg inline-flex items-center gap-2 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>حفظ بيانات الدفع والمالك</span>
            </button>
          </form>
        )}

        {/* SECURITY / CHANGE 3-FACTOR CREDENTIALS + RECOVERY REQUESTS LOG */}
        {tab === 'security' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
          <form
            onSubmit={handleSaveCredentials}
            className="bg-slate-900 border border-amber-500/30 rounded-2xl p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-amber-400" />
                <h3 className="text-sm font-display font-bold text-white">
                  تغيير بيانات الدخول الثلاثية لواجهة المالك
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowSecrets((v) => !v)}
                className="inline-flex items-center gap-1 text-slate-400 hover:text-white cursor-pointer"
              >
                {showSecrets ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                <span>{showSecrets ? 'إخفاء' : 'إظهار'}</span>
              </button>
            </div>
            <p className="text-slate-400 leading-relaxed">
              لا يمكن لأي شخص فتح هذه الواجهة إلا بإدخال القيم الثلاث معاً بشكل مطابق: اسم المستخدم +
              كلمة المرور + رمز التفعيل السري.
            </p>
            <div>
              <label className="block text-slate-300 font-medium mb-1">اسم مستخدم المالك *</label>
              <input
                type="text"
                required
                value={portalUser}
                onChange={(e) => setPortalUser(e.target.value)}
                className="w-full h-10 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white"
              />
            </div>
            <div>
              <label className="block text-slate-300 font-medium mb-1">
                البريد الإلكتروني للدخول المباشر ومزامنة السحابة
              </label>
              <input
                type="email"
                dir="ltr"
                value={portalEmail}
                onChange={(e) => setPortalEmail(e.target.value)}
                className="w-full h-10 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white text-right font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-300 font-medium mb-1">
                كلمة مرور المالك الجديدة (اختياري)
              </label>
              <input
                type={showSecrets ? 'text' : 'password'}
                dir="ltr"
                value={portalPass}
                onChange={(e) => setPortalPass(e.target.value)}
                placeholder="اتركه فارغاً للإبقاء على كلمة المرور الحالية"
                className="w-full h-10 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white text-right font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-300 font-medium mb-1">
                مفتاح الماستر السري الجديد (اختياري)
              </label>
              <input
                type={showSecrets ? 'text' : 'password'}
                dir="ltr"
                value={portalKey}
                onChange={(e) => setPortalKey(e.target.value)}
                placeholder="اتركه فارغاً للإبقاء على مفتاح الماستر الحالي"
                className="w-full h-10 px-3 bg-slate-950 border border-slate-700 rounded-lg text-amber-300 text-right font-mono font-bold"
              />
            </div>
            <button
              type="submit"
              className="h-10 px-6 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold rounded-lg inline-flex items-center gap-2 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>حفظ وتطبيق بيانات الدخول المشفرة</span>
            </button>
          </form>

          <div
            data-testid="owner-recovery-requests-card"
            className="bg-slate-900 border border-sky-500/30 rounded-2xl p-6 space-y-3 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-display font-bold text-white flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-sky-400" />
                  <span>طلبات استعادة كلمة مرور القاعدة</span>
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  سجل آمن لا يعرض أو يخزّن أي كلمات مرور نصية للمشتركين (رموز طلب مؤقتة 24 ساعة فقط).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRecoveryRequests(loadRecoveryRequestsLog())}
                className="h-8 px-2.5 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-200 inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>تحديث</span>
              </button>
            </div>
            {recoveryRequests.length === 0 ? (
              <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-slate-400 text-center">
                لا توجد طلبات استعادة مفتوحة حالياً.
              </div>
            ) : (
              <div className="space-y-2 max-h-96 overflow-y-auto">
                {recoveryRequests.map((req) => (
                  <div
                    key={req.id}
                    className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-white">{req.officeName || req.tenantId}</span>
                      <span className="px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 font-bold text-[10px]">
                        {req.status === 'pending' ? 'بانتظار الاستجابة' : req.status === 'resolved' ? 'مكتمل' : 'منتهي'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-300 font-mono" dir="ltr">
                      Code: {req.requestCode} · KeyID: {req.keyId}
                    </div>
                    <div className="text-[10.5px] text-slate-400 num">
                      تاريخ الطلب: {req.requestedAt.slice(0, 16).replace('T', ' ')} · ينتهي: {req.expiresAt.slice(0, 16).replace('T', ' ')}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          </div>
        )}
      </main>
    </div>
  );
}
