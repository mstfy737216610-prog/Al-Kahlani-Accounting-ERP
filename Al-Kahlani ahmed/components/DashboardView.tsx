import React, { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  BellRing,
  BookOpen,
  Building2,
  ClipboardList,
  FileMinus,
  FilePlus,
  FileSpreadsheet,
  FileText,
  GitMerge,
  Map,
  MapPin,
  Package,
  Receipt,
  RotateCcw,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  Trophy,
  Users,
  Wallet,
  Warehouse,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import type { NavSection } from '../types/accounting';
import { formatMoney, getInvoiceTypeLabel, scopeByBranch } from '../utils/rules';
import { hasPermission } from '../utils/erpHelpers';
import {
  buildFullAlertsCenter,
  computeAlertsTabCounts,
} from '../utils/alertsCenterEngine';
import {
  buildOversightAlertsCenter,
  computeBranchCollectionRanking,
} from '../utils/alertsOversightEngine';
import { ExcelImportModal, type ExcelImportKind } from './ExcelImportModal';

export function DashboardView() {
  const {
    state,
    currentUser,
    activeBranchId,
    workingBranchId,
    setActiveBranchId,
    setActiveNav,
    jumpToRecord,
    alerts,
    setAlertsModalOpen,
    updateSettings,
    todayIso,
  } = useStore();

  const [excelKind, setExcelKind] = useState<ExcelImportKind | null>(null);
  const [customizeOpen, setCustomizeOpen] = useState(false);

  const scoped = useMemo(() => {
    if (!currentUser) {
      return { invoices: [], vouchers: [], customers: [], suppliers: [], items: [], quotes: [] };
    }
    return {
      invoices: scopeByBranch(state.invoices, activeBranchId, currentUser.role, currentUser.branchId),
      vouchers: scopeByBranch(state.vouchers, activeBranchId, currentUser.role, currentUser.branchId),
      customers: scopeByBranch(state.customers, activeBranchId, currentUser.role, currentUser.branchId),
      suppliers: scopeByBranch(state.suppliers, activeBranchId, currentUser.role, currentUser.branchId),
      items: scopeByBranch(state.items, activeBranchId, currentUser.role, currentUser.branchId),
      quotes: scopeByBranch(state.quotes, activeBranchId, currentUser.role, currentUser.branchId),
    };
  }, [state, activeBranchId, currentUser]);

  const isAdminOrManager =
    currentUser?.role === 'admin' || currentUser?.role === 'branch_manager';
  const isAdminOrAllBranches =
    currentUser?.role === 'admin' ||
    Boolean(currentUser?.permissions?.canViewAllBranches);
  const canViewBranchRanking =
    isAdminOrAllBranches &&
    (currentUser?.role === 'admin' ||
      hasPermission(currentUser, 'canViewBranchCollectionRanking'));

  const fullAlerts = useMemo(() => {
    if (!currentUser) return [];
    return buildFullAlertsCenter({
      state,
      currentUser,
      branchId: currentUser.role === 'admin' ? activeBranchId : currentUser.branchId,
      todayIso,
      symbol: state.settings.currencySymbol,
    });
  }, [state, currentUser, activeBranchId, todayIso]);

  const alertTabCounts = useMemo(() => computeAlertsTabCounts(fullAlerts), [fullAlerts]);
  const brokenPromisesCount = useMemo(
    () => fullAlerts.filter((a) => a.isBrokenPromise).length,
    [fullAlerts]
  );

  const oversightAlerts = useMemo(() => {
    if (!currentUser) return [];
    return buildOversightAlertsCenter({
      state,
      branchId: currentUser.role === 'admin' ? activeBranchId : currentUser.branchId,
      todayIso,
      symbol: state.settings.currencySymbol,
      isAdminOrManager,
    });
  }, [state, currentUser, activeBranchId, todayIso, isAdminOrManager]);

  const branchRanking = useMemo(() => {
    if (!currentUser || !canViewBranchRanking || state.branches.length === 0) return [];
    const allowedBranches = isAdminOrAllBranches
      ? state.branches
      : state.branches.filter((b) => b.id === currentUser.branchId);
    return computeBranchCollectionRanking({
      branches: allowedBranches,
      customers: state.customers,
      invoices: state.invoices,
      vouchers: state.vouchers,
      todayIso,
      graceDays: state.settings.defaultGraceAlertDays || 30,
    });
  }, [state.branches, state.customers, state.invoices, state.vouchers, todayIso, state.settings.defaultGraceAlertDays, currentUser, canViewBranchRanking, isAdminOrAllBranches]);

  if (!currentUser) return null;

  const symbol = state.settings.currencySymbol;
  const branchWarehouses = state.warehouses.filter((w) => w.branchId === workingBranchId);
  const mainWarehouse =
    branchWarehouses.find((w) => w.isPrimary) ??
    branchWarehouses[0] ??
    state.warehouses.find((w) => w.isPrimary) ??
    state.warehouses[0];
  const inTransitCount = state.warehouseEntries.filter(
    (e) =>
      e.status === 'in_transit' &&
      (currentUser.role === 'admin'
        ? activeBranchId === 'all' || e.targetBranchId === activeBranchId || e.sourceBranchId === activeBranchId
        : e.targetBranchId === currentUser.branchId || e.sourceBranchId === currentUser.branchId)
  ).length;
  const pinnedCustomersCount = scoped.customers.filter((c) => Boolean(c.location)).length;

  const sarRate = state.currencies.find((c) => c.code === 'SAR')?.rateToBase;
  const usdRate = state.currencies.find((c) => c.code === 'USD')?.rateToBase;

  const activeBranchLabel =
    currentUser.role === 'admin' && activeBranchId === 'all'
      ? `جميع الفروع (${state.branches.length})`
      : state.branches.find(
          (b) => b.id === (currentUser.role === 'admin' ? activeBranchId : currentUser.branchId)
        )?.name ?? 'الفرع الحالي';

  const allQuickActions: {
    id: NavSection;
    label: string;
    sub: string;
    icon: React.ComponentType<{ className?: string }>;
    tone: string;
    count?: number;
    adminOnly?: boolean;
  }[] = [
    {
      id: 'sales',
      label: 'فاتورة مبيعات',
      sub: 'إصدار فاتورة بيع جديدة',
      icon: Receipt,
      tone: 'text-emerald-700 dark:text-emerald-400',
      count: scoped.invoices.filter((i) => i.type === 'sale').length,
    },
    {
      id: 'purchases',
      label: 'فاتورة مشتريات',
      sub: 'توريد وشراء بضاعة',
      icon: FilePlus,
      tone: 'text-[#1b59a3] dark:text-sky-400',
      count: scoped.invoices.filter((i) => i.type === 'purchase').length,
    },
    {
      id: 'vouchers',
      label: 'سندات القبض والصرف',
      sub: 'تحصيل عملاء ومصروفات',
      icon: Wallet,
      tone: 'text-teal-700 dark:text-teal-400',
      count: scoped.vouchers.length,
    },
    {
      id: 'warehouses',
      label: 'المخازن والجرد',
      sub: inTransitCount > 0 ? `${inTransitCount} إرسالية في الطريق` : 'المخازن والتوريد والجرد والتحويل',
      icon: Warehouse,
      tone: 'text-cyan-700 dark:text-cyan-400',
      count: state.warehouses.filter((w) => w.branchId === workingBranchId).length,
    },
    {
      id: 'inventory',
      label: 'الأصناف والباركود',
      sub: 'الأسعار والوحدات والباركود',
      icon: Package,
      tone: 'text-amber-700 dark:text-amber-400',
      count: scoped.items.length,
    },
    {
      id: 'parties',
      label: 'العملاء والموردون',
      sub: 'الحسابات والأرصدة الافتتاحية',
      icon: Users,
      tone: 'text-indigo-700 dark:text-indigo-400',
      count: scoped.customers.length + scoped.suppliers.length,
    },
    {
      id: 'quotes',
      label: 'عروض الأسعار',
      sub: 'إصدار عروض الأسعار وإنزالها لفواتير',
      icon: FileText,
      tone: 'text-cyan-700 dark:text-cyan-400',
      count: scoped.quotes.length,
    },
    {
      id: 'operations_hub',
      label: 'الموظفون والدوام والرواتب',
      sub: 'الحضور والإجازات والموظفون والرواتب',
      icon: ClipboardList,
      tone: 'text-emerald-700 dark:text-emerald-400',
      count: state.employees.filter((e) =>
        currentUser.role === 'admin'
          ? activeBranchId === 'all' || e.branchId === activeBranchId
          : e.branchId === currentUser.branchId
      ).length,
    },
    {
      id: 'transfers',
      label: 'التحويل بين الفروع',
      sub: 'تحويل بضاعة بين المخازن',
      icon: ArrowLeftRight,
      tone: 'text-purple-700 dark:text-purple-400',
    },
    {
      id: 'sales_return',
      label: 'مردود المبيعات',
      sub: 'إرجاع أصناف من عميل',
      icon: RotateCcw,
      tone: 'text-orange-700 dark:text-orange-400',
    },
    {
      id: 'purchases_return',
      label: 'مردود المشتريات',
      sub: 'إرجاع بضاعة لمورد',
      icon: FileMinus,
      tone: 'text-rose-700 dark:text-rose-400',
    },
    {
      id: 'customer_map',
      label: 'خريطة العملاء',
      sub: `${pinnedCustomersCount} موقع مثبّت (بدون مفتاح)`,
      icon: MapPin,
      tone: 'text-red-700 dark:text-red-400',
    },
    {
      id: 'regions',
      label: 'المناطق والكشوفات',
      sub: 'توزيع العملاء حسب المنطقة',
      icon: Map,
      tone: 'text-sky-700 dark:text-sky-400',
    },
    {
      id: 'accounting',
      label: 'المالية وشجرة الحسابات',
      sub: 'الدليل المحاسبي والصناديق',
      icon: BookOpen,
      tone: 'text-[#154682] dark:text-sky-300',
    },
    {
      id: 'reports',
      label: 'التقارير والكشوفات',
      sub: 'تقارير إجمالية وتفصيلية وPDF',
      icon: BarChart3,
      tone: 'text-emerald-800 dark:text-emerald-300',
    },
    {
      id: 'sync_merge',
      label: 'المزامنة السحابية والنسخ',
      sub: 'مزامنة سحابية تلقائية و Google Drive',
      icon: GitMerge,
      tone: 'text-blue-700 dark:text-blue-400',
    },
    {
      id: 'admin',
      label: 'الفروع والمستخدمون',
      sub: 'الصلاحيات وكلمات المرور',
      icon: Building2,
      tone: 'text-slate-700 dark:text-slate-300',
      adminOnly: true,
    },
    {
      id: 'settings',
      label: 'الإعدادات والنسخ',
      sub: 'الشعار والنسخ الاحتياطي (.alkbackup)',
      icon: Settings,
      tone: 'text-slate-600 dark:text-slate-400',
    },
  ];
  const availableQuickActions = allQuickActions.filter((a) => !a.adminOnly || currentUser.role === 'admin');
  const selectedShortcutIds = state.settings.dashboardShortcutIds;
  const quickActions =
    selectedShortcutIds && selectedShortcutIds.length > 0
      ? availableQuickActions.filter((a) => selectedShortcutIds.includes(a.id))
      : availableQuickActions;

  const toggleShortcut = (id: NavSection) => {
    const current =
      selectedShortcutIds && selectedShortcutIds.length > 0
        ? selectedShortcutIds
        : availableQuickActions.map((a) => a.id);
    const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
    updateSettings({ dashboardShortcutIds: next.length > 0 ? next : [id] });
  };

  const recentInvoices = scoped.invoices.slice(0, 6);

  return (
    <div className="space-y-2.5">
      {/* Compact Executive Header — No financial totals exposed on home screen for privacy */}
      <section className="bg-brand-800 dark:bg-slate-900 text-white rounded-[3px] px-3.5 py-2.5 border border-brand-700/80 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="space-y-1">
          <div className="text-[11px] text-blue-100/90 flex flex-wrap items-center gap-2">
            <span>{activeBranchLabel}</span>
            <span aria-hidden="true">·</span>
            <span>{mainWarehouse?.name || 'مخزن الفرع'}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{todayIso}</span>
          </div>
          <h2 className="text-lg lg:text-xl font-display font-bold tracking-tight text-white">
            مرحباً، {currentUser.fullName}
          </h2>
          <p className="text-[11px] text-blue-100/80">
            العملة الأساسية: {state.settings.currency} ({symbol})
            {sarRate ? ` · 1 ر.س = ${sarRate.toLocaleString('en-US')} ${symbol}` : ''}
            {usdRate ? ` · 1 $ = ${usdRate.toLocaleString('en-US')} ${symbol}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveNav('sales')}
            className="erp-btn-save h-9 px-3.5 inline-flex items-center gap-1.5 text-xs font-bold cursor-pointer whitespace-nowrap"
          >
            <Receipt className="w-4 h-4" />
            <span>+ فاتورة مبيعات</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveNav('vouchers')}
            className="h-9 px-3.5 bg-white text-[#0c2747] hover:bg-blue-50 text-xs font-bold rounded-[2px] border border-[#8fb0d4] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Wallet className="w-4 h-4 text-[#1b59a3]" />
            <span>+ سند قبض / صرف</span>
          </button>
          {(() => {
            const isUserAdmin = currentUser.role === 'admin';
            const pendingLateCount = (state.lateModAlerts || []).filter(
              (a) =>
                a.status === 'pending_review' &&
                (isUserAdmin
                  ? activeBranchId === 'all' || a.branchId === activeBranchId
                  : a.branchId === currentUser.branchId)
            ).length;
            const pendingSyncCount = (state.syncOutbox || []).filter(
              (o) =>
                (o.status === 'pending' || o.status === 'failed') &&
                (isUserAdmin
                  ? activeBranchId === 'all' || o.branchId === activeBranchId
                  : o.branchId === currentUser.branchId)
            ).length;
            const totalBadgeCount =
              alerts.overdueCustomers.length +
              alerts.lowStockItems.length +
              pendingLateCount +
              pendingSyncCount;
            if (totalBadgeCount === 0) return null;
            return (
              <button
                type="button"
                onClick={() => setAlertsModalOpen(true)}
                className="h-9 px-3 bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 border border-amber-300/40 text-xs font-bold rounded-[2px] cursor-pointer whitespace-nowrap"
              >
                التنبيهات ({totalBadgeCount})
              </button>
            );
          })()}
        </div>
      </section>

      {/* Excel Opening Balance Quick Import Bar */}
      {hasPermission(currentUser, 'canImportExcel') && (
        <section className="erp-toolbar px-3 py-2 rounded-[3px] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 font-bold text-[#0c2747] dark:text-slate-100">
            <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>استيراد سريع من Excel (أرصدة افتتاحية):</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setExcelKind('customers')}
              className="erp-btn h-7 px-2.5 text-[11px] font-bold cursor-pointer"
            >
              استيراد عملاء
            </button>
            <button
              type="button"
              onClick={() => setExcelKind('suppliers')}
              className="erp-btn h-7 px-2.5 text-[11px] font-bold cursor-pointer"
            >
              استيراد موردين
            </button>
            <button
              type="button"
              onClick={() => setExcelKind('items')}
              className="erp-btn h-7 px-2.5 text-[11px] font-bold cursor-pointer"
            >
              استيراد أصناف (بضاعة أول المدة)
            </button>
          </div>
        </section>
      )}

      {/* Main Quick-Access ERP Launchpad Grid (Clean, Fast, Zero Exposed Totals) */}
      <section aria-label="الانتقال السريع لأقسام النظام" className="bg-white dark:bg-slate-900 border border-[#84a5cc] dark:border-slate-700 rounded-[3px] overflow-hidden">
        <div className="erp-toolbar px-3 py-1.5 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-display font-bold text-[#0c2747] dark:text-slate-100">
            شاشة الانتقال السريع — جميع الأقسام ({quickActions.length})
          </span>
          <div className="flex items-center gap-3">
            <span className="hidden md:inline text-[11px] text-[#2d5380] dark:text-slate-400">
              الإجماليات المالية متوفرة داخل «التقارير» لخصوصية الشاشة الرئيسية
            </span>
            <button
              type="button"
              onClick={() => setCustomizeOpen((v) => !v)}
              className="erp-btn h-6 px-2 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <SlidersHorizontal className="w-3 h-3 text-[#1b59a3] dark:text-sky-400" />
              <span>تخصيص الاختصارات</span>
            </button>
          </div>
        </div>
        {customizeOpen && (
          <div className="px-3 py-2.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-xs space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-slate-700 dark:text-slate-300">
                اختر الأزرار التي تفضّل ظهورها في لوحة التحكم:
              </span>
              <button
                type="button"
                onClick={() => updateSettings({ dashboardShortcutIds: [] })}
                className="text-[11px] text-[#1b59a3] dark:text-sky-400 hover:underline font-semibold cursor-pointer"
              >
                إظهار الكل (افتراضي)
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {availableQuickActions.map((act) => {
                const checked =
                  !selectedShortcutIds ||
                  selectedShortcutIds.length === 0 ||
                  selectedShortcutIds.includes(act.id);
                return (
                  <label
                    key={act.id}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-[11px] cursor-pointer ${
                      checked
                        ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-400 text-emerald-900 dark:text-emerald-200 font-semibold'
                        : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-500'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleShortcut(act.id)}
                      className="accent-emerald-600"
                    />
                    <span>{act.label}</span>
                  </label>
                );
              })}
            </div>
          </div>
        )}
        <div className="p-2.5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6 gap-1.5">
          {quickActions.map((act) => {
            const Icon = act.icon;
            return (
              <button
                key={act.id}
                type="button"
                onClick={() => setActiveNav(act.id)}
                className="erp-btn p-2 text-right flex flex-col justify-between gap-1.5 min-h-[60px] cursor-pointer group"
              >
                <div className="flex items-center justify-between gap-1.5 w-full">
                  <Icon className={`w-4 h-4 shrink-0 ${act.tone}`} />
                  {typeof act.count === 'number' && (
                    <span className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-[#edf4fc] dark:bg-slate-800 text-[#154682] dark:text-sky-300 border border-[#b5cce6] dark:border-slate-600 rounded-[2px]">
                      {act.count}
                    </span>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-[11.5px] font-display font-bold text-[#0c2747] dark:text-slate-100 truncate">
                    {act.label}
                  </div>
                  <div className="text-[10px] text-slate-600 dark:text-slate-400 truncate">
                    {act.sub}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Live Oversight Alerts Center + Branch Collection Ranking */}
      {(alertTabCounts.all > 0 || alertTabCounts.promised > 0 || oversightAlerts.length > 0 || (canViewBranchRanking && branchRanking.length > 0)) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
          {(alertTabCounts.all > 0 || alertTabCounts.promised > 0 || oversightAlerts.length > 0) && (
            <section
              data-testid="oversight-alerts-center"
              className="bg-white dark:bg-slate-900 border border-[#84a5cc] dark:border-slate-700 rounded-[3px] overflow-hidden"
            >
              <div className="erp-toolbar px-3 py-1.5 flex items-center justify-between gap-2">
                <span className="text-xs font-display font-bold text-[#0c2747] dark:text-slate-100 inline-flex items-center gap-1.5">
                  <BellRing className="w-3.5 h-3.5 text-red-600" />
                  <span>مركز التنبيهات والتحصيل ({alertTabCounts.all})</span>
                  {brokenPromisesCount > 0 && (
                    <span className="px-1.5 py-0 rounded-[2px] bg-red-600 text-white text-[10px] font-bold">
                      {brokenPromisesCount} وعد مُخلَف
                    </span>
                  )}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="open-alerts-center-btn"
                    onClick={() => setActiveNav('alerts_center')}
                    className="px-2 py-0.5 rounded-[2px] bg-[#1b59a3] hover:bg-[#144785] text-white text-[11px] font-bold cursor-pointer"
                  >
                    فتح المركز الكامل
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveNav('audit_log')}
                    className="text-[11px] font-bold text-[#1b59a3] dark:text-sky-400 hover:underline cursor-pointer"
                  >
                    سجل الرقابة
                  </button>
                </div>
              </div>
              <div className="p-2.5 grid grid-cols-2 sm:grid-cols-4 gap-2 text-center border-b border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setActiveNav('alerts_center')}
                  className="p-1.5 rounded-[3px] border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 cursor-pointer hover:bg-red-100/70"
                >
                  <div className="text-sm font-mono font-bold text-red-700 dark:text-red-300">
                    {alertTabCounts.urgent_today}
                  </div>
                  <div className="text-[10.5px] font-bold text-red-800 dark:text-red-400">العاجل اليوم</div>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveNav('alerts_center')}
                  className="p-1.5 rounded-[3px] border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 cursor-pointer hover:bg-amber-100/70"
                >
                  <div className="text-sm font-mono font-bold text-amber-800 dark:text-amber-300">
                    {alertTabCounts.overdue_customers}
                  </div>
                  <div className="text-[10.5px] font-bold text-amber-900 dark:text-amber-400">متأخرو السداد</div>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveNav('alerts_center')}
                  className="p-1.5 rounded-[3px] border border-sky-200 dark:border-sky-900/60 bg-sky-50/70 dark:bg-sky-950/30 cursor-pointer hover:bg-sky-100/70"
                >
                  <div className="text-sm font-mono font-bold text-sky-800 dark:text-sky-300">
                    {alertTabCounts.cashbox_variance}
                  </div>
                  <div className="text-[10.5px] font-bold text-sky-900 dark:text-sky-400">فروقات الصناديق</div>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveNav('alerts_center')}
                  className="p-1.5 rounded-[3px] border border-orange-200 dark:border-orange-900/60 bg-orange-50/70 dark:bg-orange-950/30 cursor-pointer hover:bg-orange-100/70"
                >
                  <div className="text-sm font-mono font-bold text-orange-800 dark:text-orange-300">
                    {alertTabCounts.inventory_expiry}
                  </div>
                  <div className="text-[10.5px] font-bold text-orange-900 dark:text-orange-400">المخزون والصلاحية</div>
                </button>
              </div>
              <div className="px-3 py-1.5 flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
                <span>
                  مواعيد دفع قادمة: <strong className="font-mono">{alertTabCounts.promised}</strong> · مؤجّلة: <strong className="font-mono">{alertTabCounts.snoozed}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setActiveNav('alerts_center')}
                  className="font-bold text-[#1b59a3] dark:text-sky-400 hover:underline cursor-pointer"
                >
                  عرض ومعالجة كل التنبيهات ←
                </button>
              </div>
            </section>
          )}

          {canViewBranchRanking && branchRanking.length > 0 && (
            <section
              data-testid="branch-collection-ranking-card"
              className={`bg-white dark:bg-slate-900 border border-[#84a5cc] dark:border-slate-700 rounded-[3px] overflow-hidden ${
                oversightAlerts.length === 0 ? 'lg:col-span-2' : ''
              }`}
            >
              <div className="erp-toolbar px-3 py-1.5 flex items-center justify-between">
                <span className="text-xs font-display font-bold text-[#0c2747] dark:text-slate-100 inline-flex items-center gap-1.5">
                  <Trophy className="w-3.5 h-3.5 text-amber-600" />
                  <span>ترتيب الفروع في التحصيل النقدي والانضباط</span>
                </span>
                <button
                  type="button"
                  onClick={() => jumpToRecord({ nav: 'reports' })}
                  className="text-[11px] font-bold text-[#1b59a3] dark:text-sky-400 hover:underline cursor-pointer"
                >
                  التقرير الكامل
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-[11px]">
                  <thead>
                    <tr>
                      <th className="py-1 px-2 text-center w-10">#</th>
                      <th className="py-1 px-2 text-right">الفرع</th>
                      <th className="py-1 px-2 text-center">نسبة التحصيل</th>
                      <th className="py-1 px-2 text-center">الالتزام</th>
                      <th className="py-1 px-2 text-left">صافي التدفق</th>
                      <th className="py-1 px-2 text-center">المؤشر</th>
                    </tr>
                  </thead>
                  <tbody>
                    {branchRanking.slice(0, 5).map((row) => (
                      <tr key={row.branchId}>
                        <td className="py-1 px-2 text-center font-mono font-bold">
                          {row.rank}
                        </td>
                        <td className="py-1 px-2 font-bold">{row.branchName}</td>
                        <td className="py-1 px-2 text-center font-mono">{row.collectionRatio}%</td>
                        <td className="py-1 px-2 text-center font-mono">{row.onTimeRate}%</td>
                        <td className="py-1 px-2 text-left font-mono">
                          {formatMoney(row.netCashInflow, symbol)}
                        </td>
                        <td className="py-1 px-2 text-center">
                          <span className="px-1.5 py-0.5 rounded-[2px] bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 font-mono font-bold">
                            {row.score}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}

      {/* Bottom Compact Grid: Branches Directory (without monetary totals) + Latest Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {currentUser.role === 'admin' && (
          <section className="bg-white dark:bg-slate-900 border border-[#84a5cc] dark:border-slate-700 rounded-[3px] overflow-hidden">
            <div className="erp-toolbar px-3 py-1.5 flex items-center justify-between">
              <span className="text-xs font-display font-bold text-[#0c2747] dark:text-slate-100">
                دليل الفروع النشطة ({state.branches.length})
              </span>
              <button
                type="button"
                onClick={() => setActiveNav('admin')}
                className="text-[11px] font-bold text-[#1b59a3] dark:text-sky-400 hover:underline cursor-pointer"
              >
                إدارة الفروع
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr>
                    <th className="py-1.5 px-2.5 text-right">الفرع</th>
                    <th className="py-1.5 px-2.5 text-center">المدينة</th>
                    <th className="py-1.5 px-2.5 text-center">العملاء</th>
                    <th className="py-1.5 px-2.5 text-center">فتح</th>
                  </tr>
                </thead>
                <tbody>
                  {state.branches.map((br) => {
                    const brCusCount = state.customers.filter((c) => c.branchId === br.id).length;
                    const isSelected = activeBranchId === br.id;
                    return (
                      <tr key={br.id} className={isSelected ? 'erp-row-selected' : ''}>
                        <td className="py-1.5 px-2.5 font-bold">{br.name}</td>
                        <td className="py-1.5 px-2.5 text-center">{br.city || '—'}</td>
                        <td className="py-1.5 px-2.5 text-center font-mono">{brCusCount}</td>
                        <td className="py-1.5 px-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => setActiveBranchId(isSelected ? 'all' : br.id)}
                            className="erp-btn px-2 py-0.5 text-[10px] font-bold cursor-pointer"
                          >
                            {isSelected ? 'عرض الكل' : 'دخول للفرع'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        <section
          className={`bg-white dark:bg-slate-900 border border-[#84a5cc] dark:border-slate-700 rounded-[3px] overflow-hidden ${
            currentUser.role !== 'admin' ? 'lg:col-span-2' : ''
          }`}
        >
          <div className="erp-toolbar px-3 py-1.5 flex items-center justify-between">
            <span className="text-xs font-display font-bold text-[#0c2747] dark:text-slate-100">
              آخر الحركات المسجلة
            </span>
            <button
              type="button"
              onClick={() => setActiveNav('reports')}
              className="text-[11px] font-bold text-[#1b59a3] dark:text-sky-400 hover:underline cursor-pointer"
            >
              فتح التقارير
            </button>
          </div>
          {recentInvoices.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              لا توجد فواتير مسجلة بعد — ابدأ من زر «+ فاتورة مبيعات» أو استورد الأرصدة الافتتاحية من Excel.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr>
                    <th className="py-1.5 px-2.5 text-center">الرقم</th>
                    <th className="py-1.5 px-2.5 text-center">النوع</th>
                    <th className="py-1.5 px-2.5 text-right">العميل / المورد</th>
                    <th className="py-1.5 px-2.5 text-center">التاريخ</th>
                  </tr>
                </thead>
                <tbody>
                  {recentInvoices.map((inv) => {
                    const targetNav: NavSection =
                      inv.type === 'sale'
                        ? 'sales'
                        : inv.type === 'purchase'
                          ? 'purchases'
                          : inv.type === 'sale_return'
                            ? 'sales_return'
                            : 'purchases_return';
                    return (
                      <tr key={inv.id}>
                        <td className="py-1.5 px-2.5 text-center font-mono font-bold">
                          <button
                            type="button"
                            onClick={() =>
                              jumpToRecord({
                                nav: targetNav,
                                tab: 'datasheet',
                                branchId: inv.branchId,
                                recordId: inv.id,
                              })
                            }
                            className="text-[#1b59a3] dark:text-sky-400 hover:underline font-mono font-bold cursor-pointer"
                          >
                            {inv.invoiceNumber}
                          </button>
                        </td>
                        <td className="py-1.5 px-2.5 text-center">{getInvoiceTypeLabel(inv.type)}</td>
                        <td className="py-1.5 px-2.5 font-semibold">{inv.partyName}</td>
                        <td className="py-1.5 px-2.5 text-center font-mono">{inv.date}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <ExcelImportModal
        open={excelKind !== null}
        kind={excelKind ?? 'customers'}
        onClose={() => setExcelKind(null)}
      />
    </div>
  );
}
