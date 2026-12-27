import React, { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Banknote,
  BarChart3,
  BellRing,
  BookOpen,
  Building2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  CreditCard,
  Eye,
  EyeOff,
  FileMinus,
  FilePlus,
  FileText,
  GitMerge,
  Link2,
  Map,
  MapPin,
  MessageSquare,
  Package,
  Pin,
  Plus,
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
import { filterWarehousesForUser } from '../utils/rbacNumbering';
import {
  buildFullAlertsCenter,
  computeAlertsTabCounts,
} from '../utils/alertsCenterEngine';
import {
  buildOversightAlertsCenter,
  computeBranchCollectionRanking,
} from '../utils/alertsOversightEngine';
import {
  computeDashboardDomains,
  computeDashboardDonut,
  computeDashboardKpis,
  computeDashboardOperations,
} from '../utils/dashboardSummary';
import {
  canUserAccessNavSection,
  moveItemInOrder,
  resolveUserDashboardLayout,
  toggleSectionInOrder,
} from '../utils/dashboardLayout';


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

  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [newBtnLabel, setNewBtnLabel] = useState('');
  const [newBtnNav, setNewBtnNav] = useState<NavSection>('sales');
  const [newBtnColor, setNewBtnColor] = useState<'navy' | 'emerald' | 'blue' | 'amber' | 'rose' | 'slate'>('navy');
  const [hideFigures, setHideFigures] = useState(false);
  const [opsExpanded, setOpsExpanded] = useState(true);
  const [openDomains, setOpenDomains] = useState<Record<string, boolean>>({
    customers: true,
    suppliers: false,
    cash: false,
    inventory: false,
    accounts: false,
    payroll: false,
  });
  const toggleDomain = (key: string) =>
    setOpenDomains((prev) => ({ ...prev, [key]: !prev[key] }));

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

  const kpis = useMemo(() => {
    if (!currentUser) return null;
    return computeDashboardKpis({
      state,
      activeBranchId,
      role: currentUser.role,
      userBranchId: currentUser.branchId,
    });
  }, [state, activeBranchId, currentUser]);

  const donut = useMemo(() => {
    if (!currentUser) return null;
    return computeDashboardDonut({
      state,
      activeBranchId,
      role: currentUser.role,
      userBranchId: currentUser.branchId,
    });
  }, [state, activeBranchId, currentUser]);

  const operationRows = useMemo(() => {
    if (!currentUser) return [];
    return computeDashboardOperations({
      state,
      activeBranchId,
      role: currentUser.role,
      userBranchId: currentUser.branchId,
    });
  }, [state, activeBranchId, currentUser]);

  const domains = useMemo(() => {
    if (!currentUser) return null;
    return computeDashboardDomains({
      state,
      activeBranchId,
      role: currentUser.role,
      userBranchId: currentUser.branchId,
    });
  }, [state, activeBranchId, currentUser]);

  if (!currentUser || !kpis || !donut || !domains) return null;

  const symbol = state.settings.currencySymbol;
  const branchWarehouses = filterWarehousesForUser(
    scopeByBranch(state.warehouses, activeBranchId, currentUser.role, currentUser.branchId),
    currentUser
  );
  const workingBranchWarehouses = branchWarehouses.filter((w) => w.branchId === workingBranchId);
  const mainWarehouse =
    workingBranchWarehouses.find((w) => w.isPrimary) ??
    workingBranchWarehouses[0] ??
    branchWarehouses.find((w) => w.isPrimary) ??
    branchWarehouses[0];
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
    shortLabel?: string;
    sub: string;
    icon: React.ComponentType<{ className?: string }>;
    tone: string;
    count?: number;
    adminOnly?: boolean;
  }[] = [
    {
      id: 'sales',
      label: 'فاتورة مبيعات',
      shortLabel: 'المبيعات',
      sub: 'إصدار فاتورة بيع جديدة',
      icon: Receipt,
      tone: 'text-emerald-700 dark:text-emerald-400',
      count: scoped.invoices.filter((i) => i.type === 'sale').length,
    },
    {
      id: 'purchases',
      label: 'فاتورة مشتريات',
      shortLabel: 'المشتريات',
      sub: 'توريد وشراء بضاعة',
      icon: FilePlus,
      tone: 'text-[#1b59a3] dark:text-sky-400',
      count: scoped.invoices.filter((i) => i.type === 'purchase').length,
    },
    {
      id: 'vouchers',
      label: 'سندات القبض والصرف',
      shortLabel: 'السندات',
      sub: 'تحصيل عملاء ومصروفات',
      icon: Wallet,
      tone: 'text-teal-700 dark:text-teal-400',
      count: scoped.vouchers.length,
    },
    {
      id: 'warehouses',
      label: 'المخازن والجرد',
      shortLabel: 'المخازن',
      sub: inTransitCount > 0 ? `${inTransitCount} إرسالية في الطريق` : 'المخازن والتوريد والجرد والتحويل',
      icon: Warehouse,
      tone: 'text-cyan-700 dark:text-cyan-400',
      count: branchWarehouses.length,
    },
    {
      id: 'inventory',
      label: 'الأصناف والباركود',
      shortLabel: 'الأصناف',
      sub: 'الأسعار والوحدات والباركود',
      icon: Package,
      tone: 'text-amber-700 dark:text-amber-400',
      count: scoped.items.length,
    },
    {
      id: 'parties',
      label: 'العملاء والموردون',
      shortLabel: 'العملاء',
      sub: 'الحسابات والأرصدة الافتتاحية',
      icon: Users,
      tone: 'text-indigo-700 dark:text-indigo-400',
      count: scoped.customers.length + scoped.suppliers.length,
    },
    {
      id: 'quotes',
      label: 'عروض الأسعار',
      shortLabel: 'عروض أسعار',
      sub: 'إصدار عروض الأسعار وإنزالها لفواتير',
      icon: FileText,
      tone: 'text-cyan-700 dark:text-cyan-400',
      count: scoped.quotes.length,
    },
    {
      id: 'operations_hub',
      label: 'الموظفون والدوام والرواتب',
      shortLabel: 'الموظفون',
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
      shortLabel: 'التحويلات',
      sub: 'تحويل بضاعة بين المخازن',
      icon: ArrowLeftRight,
      tone: 'text-purple-700 dark:text-purple-400',
    },
    {
      id: 'sales_return',
      label: 'مردود المبيعات',
      shortLabel: 'مردود بيع',
      sub: 'إرجاع أصناف من عميل',
      icon: RotateCcw,
      tone: 'text-orange-700 dark:text-orange-400',
    },
    {
      id: 'purchases_return',
      label: 'مردود المشتريات',
      shortLabel: 'مردود شراء',
      sub: 'إرجاع بضاعة لمورد',
      icon: FileMinus,
      tone: 'text-rose-700 dark:text-rose-400',
    },
    {
      id: 'customer_map',
      label: 'خريطة العملاء',
      shortLabel: 'الخريطة',
      sub: `${pinnedCustomersCount} موقع مثبّت (بدون مفتاح)`,
      icon: MapPin,
      tone: 'text-red-700 dark:text-red-400',
    },
    {
      id: 'regions',
      label: 'المناطق والكشوفات',
      shortLabel: 'المناطق',
      sub: 'توزيع العملاء حسب المنطقة',
      icon: Map,
      tone: 'text-sky-700 dark:text-sky-400',
    },
    {
      id: 'accounting',
      label: 'المالية وشجرة الحسابات',
      shortLabel: 'الحسابات',
      sub: 'الدليل المحاسبي والصناديق',
      icon: BookOpen,
      tone: 'text-[#154682] dark:text-sky-300',
    },
    {
      id: 'reports',
      label: 'التقارير والكشوفات',
      shortLabel: 'التقارير',
      sub: 'تقارير إجمالية وتفصيلية وPDF',
      icon: BarChart3,
      tone: 'text-emerald-800 dark:text-emerald-300',
    },
    {
      id: 'sync_merge',
      label: 'المزامنة السحابية والنسخ',
      shortLabel: 'المزامنة',
      sub: 'مزامنة سحابية تلقائية و Google Drive',
      icon: GitMerge,
      tone: 'text-blue-700 dark:text-blue-400',
    },
    {
      id: 'definitions',
      label: 'التعريفات والربط',
      shortLabel: 'التعريفات',
      sub: 'الصناديق والمخازن والعملات والربط',
      icon: Link2,
      tone: 'text-[#154682] dark:text-sky-300',
    },
    {
      id: 'warehouse_entries',
      label: 'السندات المخزنية',
      shortLabel: 'سندات مخزن',
      sub: 'إدخال وتوريد وصرف المخازن',
      icon: ClipboardList,
      tone: 'text-cyan-700 dark:text-cyan-400',
    },
    {
      id: 'finance_hub',
      label: 'العملات والحوالات والشيكات',
      shortLabel: 'المالية',
      sub: 'أسعار الصرف والحوالات والشيكات',
      icon: Banknote,
      tone: 'text-emerald-700 dark:text-emerald-400',
    },
    {
      id: 'workspace_hub',
      label: 'المتابعة والمراسلة',
      shortLabel: 'المراسلة',
      sub: 'التذكيرات والمراسلات والشبكة',
      icon: MessageSquare,
      tone: 'text-indigo-700 dark:text-indigo-400',
    },
    {
      id: 'alerts_center',
      label: 'التنبيهات والتحصيل',
      shortLabel: 'التنبيهات',
      sub: 'الديون المتأخرة والنواقص والرقابة',
      icon: BellRing,
      tone: 'text-amber-700 dark:text-amber-400',
    },
    {
      id: 'audit_log',
      label: 'سجل الرقابة والتعديلات',
      shortLabel: 'الرقابة',
      sub: 'تتبع كل تعديل وحذف في النظام',
      icon: ShieldAlert,
      tone: 'text-rose-700 dark:text-rose-400',
      adminOnly: true,
    },
    {
      id: 'subscriptions',
      label: 'الاشتراك والترخيص',
      shortLabel: 'الاشتراك',
      sub: 'خطة الاشتراك وحالة الترخيص',
      icon: CreditCard,
      tone: 'text-sky-700 dark:text-sky-400',
      adminOnly: true,
    },
    {
      id: 'admin',
      label: 'الفروع والمستخدمون',
      shortLabel: 'الفروع',
      sub: 'الصلاحيات وكلمات المرور',
      icon: Building2,
      tone: 'text-slate-700 dark:text-slate-300',
      adminOnly: true,
    },
    {
      id: 'settings',
      label: 'الإعدادات والنسخ',
      shortLabel: 'الإعدادات',
      sub: 'الشعار والنسخ الاحتياطي (.alkbackup)',
      icon: Settings,
      tone: 'text-slate-600 dark:text-slate-400',
    },
  ];
  const availableQuickActions = allQuickActions.filter((a) =>
    canUserAccessNavSection(currentUser, a.id)
  );
  const resolvedLayout = resolveUserDashboardLayout(state.settings, currentUser, 'desktop');
  const quickActionById = new globalThis.Map(availableQuickActions.map((a) => [a.id, a]));
  const quickActions = resolvedLayout.pinnedSections
    .map((id) => quickActionById.get(id))
    .filter((x): x is NonNullable<typeof x> => Boolean(x));
  const customButtons = resolvedLayout.customButtons;

  const saveUserLayout = (
    nextPinned: NavSection[],
    nextCustom = customButtons
  ) => {
    updateSettings({
      userDashboardLayouts: {
        ...(state.settings.userDashboardLayouts || {}),
        [currentUser.id]: {
          pinnedSections: nextPinned,
          customButtons: nextCustom,
          updatedAt: new Date().toISOString(),
        },
      },
    });
  };

  const toggleShortcut = (id: NavSection) => {
    const next = toggleSectionInOrder(resolvedLayout.pinnedSections, id);
    if (next.length === 0) return;
    saveUserLayout(next, customButtons);
  };

  const moveShortcut = (id: NavSection, direction: 'up' | 'down') => {
    const idx = resolvedLayout.pinnedSections.indexOf(id);
    if (idx < 0) return;
    saveUserLayout(moveItemInOrder(resolvedLayout.pinnedSections, idx, direction), customButtons);
  };

  const recentInvoices = scoped.invoices.slice(0, 6);
  const canViewCost = currentUser.role === 'admin' || currentUser.canViewCostPrice !== false;
  const maskText = (val: string) => (hideFigures ? '•••••' : val);
  const fmtMoney = (n: number) => maskText(formatMoney(n, symbol));

  // SVG Donut ring geometry (r = 38 => circumference = 238.76)
  const donutRadius = 38;
  const donutCircumference = 2 * Math.PI * donutRadius;
  const hasCashActivity = donut.receiptsTotal + donut.paymentsTotal > 0;
  const receiptArc = hasCashActivity
    ? (donut.receiptsPercent / 100) * donutCircumference
    : donutCircumference * 0.5;
  const paymentArc = donutCircumference - receiptArc;

  const progressToneClass: Record<string, string> = {
    emerald: 'bg-emerald-600',
    teal: 'bg-teal-600',
    blue: 'bg-[#1b59a3]',
    rose: 'bg-rose-600',
    amber: 'bg-amber-500',
    indigo: 'bg-indigo-600',
    slate: 'bg-slate-500',
  };

  return (
    <div className="space-y-2" data-testid="redesigned-dashboard">
      {/* Pinned Executive Bar — stays fixed at top of screen right below <header> */}
      <div
        data-testid="dashboard-executive-bar"
        className="sticky top-[var(--erp-header-h,48px)] z-20 -mx-2 -mt-2 lg:-mx-3 lg:-mt-3 bg-gradient-to-l from-brand-900 via-brand-700 to-brand-600 dark:from-[#0f1f36] dark:via-[#142845] dark:to-[#1a3457] text-white px-3 py-1.5 flex flex-col lg:flex-row lg:items-center justify-between gap-1.5 border-b border-brand-800/70 dark:border-slate-700/80 shadow-md"
      >
        <div className="min-w-0 space-y-0.5">
          <div className="text-[10.5px] text-blue-100/90 flex items-center gap-1.5 truncate">
            <span className="truncate font-semibold">{activeBranchLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="truncate">{mainWarehouse?.name || 'لا يوجد مخزن مخصص'}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono num shrink-0">{todayIso}</span>
          </div>
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <h2 className="text-sm font-display font-bold tracking-tight text-white">
              مرحباً، {currentUser.fullName}
            </h2>
            <p className="text-[11px] text-blue-100/80 truncate">
              {state.settings.currency} ({symbol})
              {sarRate ? ` · ر.س ${sarRate.toLocaleString('en-US')}` : ''}
              {usdRate ? ` · $ ${usdRate.toLocaleString('en-US')}` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto shrink-0 pb-0.5 lg:pb-0">
          <button
            type="button"
            onClick={() => setHideFigures((v) => !v)}
            title={hideFigures ? 'إظهار الأرقام' : 'إخفاء الأرقام للخصوصية'}
            aria-label={hideFigures ? 'إظهار الأرقام' : 'إخفاء الأرقام'}
            className="h-8 w-8 rounded-[5px] bg-white/15 hover:bg-white/25 border border-white/25 inline-flex items-center justify-center shrink-0 cursor-pointer"
          >
            {hideFigures ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => setActiveNav('sales')}
            className="erp-btn-save h-8 px-2.5 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer whitespace-nowrap shrink-0"
          >
            <Receipt className="w-3.5 h-3.5" />
            <span>+ مبيعات</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveNav('vouchers')}
            className="h-8 px-2.5 bg-white text-[#0c2747] hover:bg-blue-50 text-[11px] font-bold rounded-[5px] border border-white/80 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 shadow-xs transition-colors"
          >
            <Wallet className="w-3.5 h-3.5 text-[#1b59a3]" />
            <span>+ سند</span>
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
                className="h-8 px-2.5 bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 border border-amber-300/40 text-[11px] font-bold rounded-[5px] cursor-pointer whitespace-nowrap shrink-0"
              >
                تنبيهات ({totalBadgeCount})
              </button>
            );
          })()}
        </div>
      </div>

      {/* Main Quick-Access Android ERP Launcher Grid */}
      <section aria-label="الانتقال السريع لأقسام النظام" data-testid="dashboard-main-sections" className="erp-card overflow-hidden">
        <div className="erp-toolbar px-2.5 py-1.5 flex items-center justify-between gap-2">
          <span className="text-[11.5px] font-display font-bold text-brand-900 dark:text-slate-100 truncate">
            الأقسام الرئيسية ({quickActions.length})
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden md:inline text-[10.5px] text-slate-500 dark:text-slate-400">
              الإجماليات داخل «التقارير»
            </span>
            <button
              type="button"
              data-testid="dashboard-customize-btn"
              onClick={() => setCustomizeOpen((v) => !v)}
              className={`erp-btn h-6 px-2 text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                customizeOpen ? 'border-[#1b59a3] bg-[#dcebfa] dark:bg-slate-800' : ''
              }`}
            >
              <Pin className="w-3 h-3 text-brand-600 dark:text-sky-400" />
              <span>تثبيت / تخصيص</span>
            </button>
          </div>
        </div>
        {customizeOpen && (
          <div className="px-2.5 py-2 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-xs space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-[11px] text-slate-700 dark:text-slate-300">
                تثبيت أو إخفاء وترتيب الأقسام الرئيسية (خاص بحسابك):
              </span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    jumpToRecord({ nav: 'settings', tab: 'dashboard_layout' })
                  }
                  className="text-[10.5px] text-brand-700 dark:text-sky-400 hover:underline font-bold cursor-pointer"
                >
                  إدارة الترتيب الكاملة من الإعدادات ←
                </button>
                <button
                  type="button"
                  onClick={() =>
                    saveUserLayout(
                      availableQuickActions.map((a) => a.id),
                      customButtons
                    )
                  }
                  className="text-[10.5px] text-slate-600 dark:text-slate-400 hover:underline font-semibold cursor-pointer"
                >
                  إظهار الكل
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-1">
              {availableQuickActions.map((act) => {
                const checked = resolvedLayout.pinnedSections.includes(act.id);
                const pos = resolvedLayout.pinnedSections.indexOf(act.id);
                return (
                  <div
                    key={act.id}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10.5px] ${
                      checked
                        ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-400 text-emerald-900 dark:text-emerald-200 font-semibold'
                        : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-500'
                    }`}
                  >
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleShortcut(act.id)}
                        className="accent-emerald-600"
                      />
                      <span>{checked ? `${pos + 1}. ${act.label}` : act.label}</span>
                    </label>
                    {checked && (
                      <span className="inline-flex items-center gap-0.5 mr-0.5">
                        <button
                          type="button"
                          disabled={pos <= 0}
                          onClick={() => moveShortcut(act.id, 'up')}
                          title="تقديم"
                          className="w-4 h-4 rounded hover:bg-emerald-200/70 dark:hover:bg-emerald-900 disabled:opacity-30 cursor-pointer"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          disabled={pos >= resolvedLayout.pinnedSections.length - 1}
                          onClick={() => moveShortcut(act.id, 'down')}
                          title="تأخير"
                          className="w-4 h-4 rounded hover:bg-emerald-200/70 dark:hover:bg-emerald-900 disabled:opacity-30 cursor-pointer"
                        >
                          ↓
                        </button>
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Custom Quick-Action Buttons Creator */}
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
              <div className="font-bold text-[11px] text-slate-700 dark:text-slate-300">
                إضافة زر اختصار مخصص للرئيسية:
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  type="text"
                  data-testid="custom-dashboard-btn-label"
                  value={newBtnLabel}
                  onChange={(e) => setNewBtnLabel(e.target.value)}
                  placeholder="اسم الزر (مثال: مبيعات اليوم)"
                  className="h-8 px-2.5 text-[11px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg min-w-[160px] flex-1"
                />
                <select
                  aria-label="القسم المستهدف"
                  value={newBtnNav}
                  onChange={(e) => setNewBtnNav(e.target.value as NavSection)}
                  className="h-8 px-2 text-[11px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {availableQuickActions.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="لون الزر"
                  value={newBtnColor}
                  onChange={(e) =>
                    setNewBtnColor(e.target.value as 'navy' | 'emerald' | 'blue' | 'amber' | 'rose' | 'slate')
                  }
                  className="h-8 px-2 text-[11px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  <option value="navy">كحلي</option>
                  <option value="emerald">زمردي</option>
                  <option value="blue">أزرق</option>
                  <option value="amber">كهرماني</option>
                  <option value="rose">قرمزي</option>
                  <option value="slate">رمادي</option>
                </select>
                <button
                  type="button"
                  data-testid="custom-dashboard-btn-add"
                  onClick={() => {
                    const label = newBtnLabel.trim();
                    if (!label) return;
                    const next = [
                      ...customButtons,
                      {
                        id: `cb-${Date.now().toString(36)}`,
                        label,
                        nav: newBtnNav,
                        color: newBtnColor,
                      },
                    ];
                    saveUserLayout(resolvedLayout.pinnedSections, next);
                    setNewBtnLabel('');
                  }}
                  className="h-8 px-3 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-[11px] font-bold cursor-pointer"
                >
                  + إضافة زر
                </button>
              </div>
              {customButtons.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 pt-1">
                  {customButtons.map((cb) => (
                    <span
                      key={cb.id}
                      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[10.5px] font-semibold"
                    >
                      <span>{cb.label}</span>
                      <button
                        type="button"
                        aria-label={`حذف ${cb.label}`}
                        onClick={() =>
                          saveUserLayout(
                            resolvedLayout.pinnedSections,
                            customButtons.filter((x) => x.id !== cb.id)
                          )
                        }
                        className="text-rose-600 hover:text-rose-700 font-bold cursor-pointer"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
        <div className="p-2 grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-1.5">
          {quickActions.map((act) => {
            const Icon = act.icon;
            return (
              <button
                key={act.id}
                type="button"
                onClick={() => setActiveNav(act.id)}
                className="erp-tile relative p-2 min-h-[60px] sm:min-h-[58px] flex flex-col items-center justify-center sm:items-stretch sm:justify-between gap-1 cursor-pointer group"
              >
                <div className="flex items-center justify-center sm:justify-between gap-1.5 w-full">
                  <span className="w-7 h-7 sm:w-6 sm:h-6 rounded-md bg-brand-50 dark:bg-slate-800 border border-brand-200 dark:border-slate-700 flex items-center justify-center shrink-0 transition-colors group-hover:bg-brand-100 dark:group-hover:bg-slate-700/80">
                    <Icon className={`w-3.5 h-3.5 ${act.tone}`} />
                  </span>
                  {typeof act.count === 'number' && (
                    <span className="absolute top-1 left-1.5 sm:static text-[11px] sm:text-[10.5px] font-mono font-bold num text-brand-700 dark:text-sky-300">
                      {act.count}
                    </span>
                  )}
                </div>
                <div className="min-w-0 w-full text-center sm:text-right">
                  <div className="text-[10.5px] sm:text-[11px] font-display font-bold text-brand-900 dark:text-slate-100 leading-tight whitespace-nowrap truncate">
                    <span className="sm:hidden">{act.shortLabel ?? act.label}</span>
                    <span className="hidden sm:inline">{act.label}</span>
                  </div>
                  <div className="hidden sm:block text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {act.sub}
                  </div>
                </div>
              </button>
            );
          })}
          {customButtons.map((cb) => {
            const colorClass =
              cb.color === 'emerald'
                ? 'border-emerald-300 bg-emerald-50/70 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200'
                : cb.color === 'blue'
                  ? 'border-sky-300 bg-sky-50/70 text-sky-900 dark:border-sky-800 dark:bg-sky-950/30 dark:text-sky-200'
                  : cb.color === 'amber'
                    ? 'border-amber-300 bg-amber-50/70 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200'
                    : cb.color === 'rose'
                      ? 'border-rose-300 bg-rose-50/70 text-rose-900 dark:border-rose-800 dark:bg-rose-950/30 dark:text-rose-200'
                      : cb.color === 'slate'
                        ? 'border-slate-300 bg-slate-100/80 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
                        : 'border-brand-300 bg-brand-50/70 text-brand-900 dark:border-sky-800 dark:bg-slate-800 dark:text-sky-200';
            return (
              <div key={cb.id} className="relative">
                <button
                  type="button"
                  data-testid={`custom-quick-btn-${cb.id}`}
                  onClick={() =>
                    cb.tab
                      ? jumpToRecord({ nav: cb.nav, tab: cb.tab })
                      : setActiveNav(cb.nav)
                  }
                  className={`w-full relative p-2 min-h-[60px] sm:min-h-[58px] rounded-lg border flex flex-col items-center justify-center gap-1 font-display font-bold text-[11px] hover:opacity-90 transition-opacity cursor-pointer ${colorClass}`}
                >
                  <span className="truncate w-full text-center">{cb.label}</span>
                  <span className="text-[9.5px] opacity-75 truncate">
                    {availableQuickActions.find((a) => a.id === cb.nav)?.shortLabel || 'اختصار مخصص'}
                  </span>
                </button>
                {customizeOpen && (
                  <button
                    type="button"
                    aria-label={`إلغاء تثبيت ${cb.label}`}
                    onClick={() =>
                      saveUserLayout(
                        resolvedLayout.pinnedSections,
                        customButtons.filter((x) => x.id !== cb.id)
                      )
                    }
                    className="absolute -top-1.5 -left-1.5 w-5 h-5 rounded-full bg-rose-600 text-white text-[11px] font-bold flex items-center justify-center shadow cursor-pointer"
                  >
                    ×
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 4-KPI Strip */}
      <section className="rounded-lg overflow-hidden border border-brand-700/70 dark:border-slate-700/80 shadow-xs">
        {/* 4-Item Top KPI Strip */}
        <div
          data-testid="dashboard-kpi-strip"
          className="bg-white dark:bg-slate-900 grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-x-reverse divide-slate-200 dark:divide-slate-800"
        >
          <button
            type="button"
            onClick={() => setActiveNav('inventory')}
            className="p-2 text-right hover:bg-sky-50/70 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
          >
            <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 truncate">
              قيمة المخزون
            </div>
            <div className="text-[13px] sm:text-sm font-mono font-extrabold num text-[#0f3b6f] dark:text-sky-300 truncate mt-0.5">
              {canViewCost ? fmtMoney(kpis.inventoryValue) : `${domains.itemsCount} صنف`}
            </div>
          </button>
          <button
            type="button"
            onClick={() => setActiveNav('sales')}
            className="p-2 text-right hover:bg-emerald-50/70 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
          >
            <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 truncate">
              إجمالي المبيعات ({kpis.salesCount})
            </div>
            <div className="text-[13px] sm:text-sm font-mono font-extrabold num text-emerald-700 dark:text-emerald-400 truncate mt-0.5">
              {fmtMoney(kpis.totalSales)}
            </div>
          </button>
          <button
            type="button"
            onClick={() => setActiveNav('purchases')}
            className="p-2 text-right hover:bg-blue-50/70 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
          >
            <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 truncate">
              إجمالي المشتريات ({kpis.purchasesCount})
            </div>
            <div className="text-[13px] sm:text-sm font-mono font-extrabold num text-rose-700 dark:text-rose-400 truncate mt-0.5">
              {fmtMoney(kpis.totalPurchases)}
            </div>
          </button>
          <button
            type="button"
            onClick={() => setActiveNav('reports')}
            className="p-2 text-right hover:bg-amber-50/70 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
          >
            <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 truncate">
              نسبة المبيعات
            </div>
            <div className="flex items-center gap-2 mt-0.5">
              <span className="text-[13px] sm:text-sm font-mono font-extrabold num text-amber-700 dark:text-amber-400 shrink-0">
                {hideFigures ? '••%' : `${kpis.salesRatioPercent}%`}
              </span>
              <span className="flex-1 h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                <span
                  className="block h-full rounded-full bg-amber-500 transition-all"
                  style={{ width: `${Math.min(100, Math.max(0, kpis.salesRatioPercent))}%` }}
                />
              </span>
            </div>
          </button>
        </div>
      </section>

      {/* Collapsible Financial & Inventory Operations Card (SVG Donut + Progress Rows) */}
      <section
        data-testid="dashboard-operations-section"
        className="erp-card overflow-hidden"
      >
        <button
          type="button"
          onClick={() => setOpsExpanded((v) => !v)}
          className="w-full erp-toolbar px-2.5 py-1.5 flex items-center justify-between gap-2 cursor-pointer"
        >
          <span className="text-[11.5px] font-display font-bold text-[#0c2747] dark:text-slate-100 inline-flex items-center gap-1.5">
            <BarChart3 className="w-3.5 h-3.5 text-[#1b59a3] dark:text-sky-400" />
            <span>العمليات المالية والمخزنية</span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-[10.5px] font-bold text-[#1b59a3] dark:text-sky-400">
            <span>{opsExpanded ? 'طي' : 'عرض'}</span>
            {opsExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </span>
        </button>

        {opsExpanded && (
          <div className="p-2.5 grid grid-cols-1 lg:grid-cols-12 gap-3 items-center">
            {/* Cashflow Donut Chart */}
            <div className="lg:col-span-4 flex items-center gap-3 p-2 rounded-lg bg-[#f6f9fd] dark:bg-slate-800/50 border border-[#dbe6f3] dark:border-slate-700/80">
              <div className="relative w-24 h-24 shrink-0">
                <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90" aria-label="رسم قبض وصرف">
                  <circle
                    cx="50"
                    cy="50"
                    r={donutRadius}
                    fill="none"
                    stroke="currentColor"
                    className="text-slate-200 dark:text-slate-700"
                    strokeWidth="12"
                  />
                  {hasCashActivity && (
                    <>
                      <circle
                        cx="50"
                        cy="50"
                        r={donutRadius}
                        fill="none"
                        stroke="#059669"
                        strokeWidth="12"
                        strokeDasharray={`${receiptArc} ${donutCircumference}`}
                        strokeLinecap="butt"
                      />
                      <circle
                        cx="50"
                        cy="50"
                        r={donutRadius}
                        fill="none"
                        stroke="#dc2626"
                        strokeWidth="12"
                        strokeDasharray={`${paymentArc} ${donutCircumference}`}
                        strokeDashoffset={-receiptArc}
                        strokeLinecap="butt"
                      />
                    </>
                  )}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center leading-tight px-1">
                  <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">قبض / صرف</span>
                  <span className="text-[11px] font-mono font-extrabold num text-[#0c2747] dark:text-slate-100">
                    {hasCashActivity ? (hideFigures ? '••%' : `${donut.receiptsPercent}%`) : '0%'}
                  </span>
                </div>
              </div>

              <div className="min-w-0 flex-1 space-y-1.5 text-[11px]">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="inline-flex items-center gap-1 font-bold text-emerald-700 dark:text-emerald-400">
                    <span className="w-2 h-2 rounded-full bg-emerald-600 shrink-0" />
                    قبض ({donut.receiptsCount})
                  </span>
                  <span className="font-mono font-bold num text-emerald-800 dark:text-emerald-300 truncate">
                    {fmtMoney(donut.receiptsTotal)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                  <span className="inline-flex items-center gap-1 font-bold text-rose-700 dark:text-rose-400">
                    <span className="w-2 h-2 rounded-full bg-rose-600 shrink-0" />
                    صرف ({donut.paymentsCount})
                  </span>
                  <span className="font-mono font-bold num text-rose-800 dark:text-rose-300 truncate">
                    {fmtMoney(donut.paymentsTotal)}
                  </span>
                </div>
                <div className="pt-1 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between gap-1.5">
                  <span className="text-[11px] font-bold text-slate-500">الصافي</span>
                  <span
                    className={`font-mono font-extrabold num truncate ${
                      donut.netCashFlow >= 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-700 dark:text-rose-400'
                    }`}
                  >
                    {fmtMoney(donut.netCashFlow)}
                  </span>
                </div>
              </div>
            </div>

            {/* Compact Operations Progress Rows */}
            <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {operationRows.map((row) => (
                <button
                  key={row.id}
                  type="button"
                  onClick={() => (row.tab ? jumpToRecord({ nav: row.nav, tab: row.tab }) : setActiveNav(row.nav))}
                  className="p-1.5 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-[#f2f7fd] dark:hover:bg-slate-800/70 transition-colors text-right cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-1.5 text-[11px]">
                    <span className="font-bold text-[#0c2747] dark:text-slate-100 truncate">
                      {row.label}
                      <span className="text-[11px] font-mono text-slate-400 mr-1">({row.count})</span>
                    </span>
                    <span className="font-mono font-bold num text-slate-800 dark:text-slate-200 shrink-0">
                      {fmtMoney(row.total)}
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${progressToneClass[row.tone] || 'bg-[#1b59a3]'}`}
                      style={{ width: `${row.sharePercent}%` }}
                    />
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Collapsible Domain Accordions (Reference Mobile ERP Flow) */}
      <section data-testid="dashboard-domain-accordions" className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
        {[
          {
            key: 'customers',
            title: 'حركة العملاء',
            icon: Users,
            tone: 'text-[#1b59a3] dark:text-sky-400',
            badge: `${domains.customersCount} عميل`,
            statLabel: 'إجمالي المديونية',
            statValue: fmtMoney(domains.customersDebtTotal),
            statClass: 'text-rose-700 dark:text-rose-400',
            actions: [
              { label: '+ بيع', onClick: () => setActiveNav('sales') },
              { label: 'سند قبض', onClick: () => jumpToRecord({ nav: 'vouchers', tab: 'receipt' }) },
              { label: 'كشف حساب', onClick: () => jumpToRecord({ nav: 'reports', tab: 'customer_statement' }) },
              { label: 'الدليل', onClick: () => setActiveNav('parties') },
            ],
          },
          {
            key: 'suppliers',
            title: 'حركة الموردين',
            icon: FilePlus,
            tone: 'text-indigo-700 dark:text-indigo-400',
            badge: `${domains.suppliersCount} مورد`,
            statLabel: 'مستحق للموردين',
            statValue: fmtMoney(domains.suppliersPayableTotal),
            statClass: 'text-emerald-700 dark:text-emerald-400',
            actions: [
              { label: '+ شراء', onClick: () => setActiveNav('purchases') },
              { label: 'سند صرف', onClick: () => jumpToRecord({ nav: 'vouchers', tab: 'payment' }) },
              { label: 'كشف مورد', onClick: () => jumpToRecord({ nav: 'reports', tab: 'supplier_statement' }) },
              { label: 'الدليل', onClick: () => setActiveNav('parties') },
            ],
          },
          {
            key: 'cash',
            title: 'الحركة النقدية',
            icon: Wallet,
            tone: 'text-teal-700 dark:text-teal-400',
            badge: `${domains.cashboxesCount} صندوق`,
            statLabel: 'إجمالي النقدية',
            statValue: fmtMoney(domains.cashboxesBalanceTotal),
            statClass: 'text-teal-700 dark:text-teal-400',
            actions: [
              { label: 'السندات', onClick: () => setActiveNav('vouchers') },
              { label: 'الصناديق', onClick: () => jumpToRecord({ nav: 'accounting', tab: 'cashboxes' }) },
              { label: 'الحركة اليومية', onClick: () => jumpToRecord({ nav: 'reports', tab: 'daily_journal' }) },
            ],
          },
          {
            key: 'inventory',
            title: 'حركة المخزون',
            icon: Warehouse,
            tone: 'text-amber-700 dark:text-amber-400',
            badge: `${domains.itemsCount} صنف · ${domains.warehousesCount} مخزن`,
            statLabel: 'أصناف بلغت حد الطلب',
            statValue: `${domains.lowStockCount}`,
            statClass: domains.lowStockCount > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400',
            actions: [
              { label: 'الأصناف', onClick: () => setActiveNav('inventory') },
              { label: 'المخازن والجرد', onClick: () => setActiveNav('warehouses') },
              { label: 'تحويل', onClick: () => setActiveNav('transfers') },
            ],
          },
          {
            key: 'accounts',
            title: 'الحسابات الأخرى',
            icon: BookOpen,
            tone: 'text-[#0f3b6f] dark:text-sky-300',
            badge: `${domains.accountsCount} حساب`,
            statLabel: 'الدليل المحاسبي',
            statValue: 'القيد المزدوج',
            statClass: 'text-[#1b59a3] dark:text-sky-400',
            actions: [
              { label: 'شجرة الحسابات', onClick: () => jumpToRecord({ nav: 'accounting', tab: 'tree' }) },
              { label: 'قيود اليومية', onClick: () => jumpToRecord({ nav: 'accounting', tab: 'journal' }) },
              { label: 'ميزان المراجعة', onClick: () => jumpToRecord({ nav: 'reports', tab: 'trial_balance' }) },
            ],
          },
          {
            key: 'payroll',
            title: 'حركة المرتبات والأجور',
            icon: ClipboardList,
            tone: 'text-emerald-800 dark:text-emerald-300',
            badge: `${domains.employeesCount} موظف`,
            statLabel: 'الرواتب الشهرية',
            statValue: fmtMoney(domains.payrollMonthlyTotal),
            statClass: 'text-slate-800 dark:text-slate-200',
            actions: [
              { label: 'الموظفون والدوام', onClick: () => setActiveNav('operations_hub') },
              { label: 'سند صرف راتب', onClick: () => jumpToRecord({ nav: 'vouchers', tab: 'payment' }) },
            ],
          },
        ].map((dom) => {
          const Icon = dom.icon;
          const isOpen = Boolean(openDomains[dom.key]);
          return (
            <div key={dom.key} className="erp-card overflow-hidden">
              <button
                type="button"
                onClick={() => toggleDomain(dom.key)}
                className="w-full px-2.5 py-2 flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <span className="w-6 h-6 rounded-md bg-[#eef4fb] dark:bg-slate-800 border border-[#d7e3f1] dark:border-slate-700 flex items-center justify-center shrink-0">
                    <Icon className={`w-3.5 h-3.5 ${dom.tone}`} />
                  </span>
                  <span className="text-[11.5px] font-display font-bold text-[#0c2747] dark:text-slate-100 truncate">
                    {dom.title}
                  </span>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
                    ({dom.badge})
                  </span>
                </span>
                {isOpen ? (
                  <ChevronUp className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                )}
              </button>
              {isOpen && (
                <div className="px-2.5 pb-2 pt-1 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-[#fafcff] dark:bg-slate-900/60">
                  <div className="text-[10.5px] flex items-center gap-1.5">
                    <span className="text-slate-500">{dom.statLabel}:</span>
                    <span className={`font-mono font-extrabold num ${dom.statClass}`}>
                      {dom.statValue}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {dom.actions.map((act) => (
                      <button
                        key={act.label}
                        type="button"
                        onClick={act.onClick}
                        className="erp-btn h-6 px-2 text-[10.5px] font-bold cursor-pointer inline-flex items-center gap-0.5"
                      >
                        {act.label.startsWith('+') && <Plus className="w-3 h-3 text-emerald-700" />}
                        <span>{act.label.replace(/^\+\s*/, '')}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </section>

      {/* Admin Executive Oversight Strip (Compact Android Mini-Cards, Admin Only) */}
      {currentUser.role === 'admin' && (() => {
        const pendingExpenseApprovals = (state.branchApprovals || []).filter(
          (a) => a.status === 'pending' && (activeBranchId === 'all' || a.branchId === activeBranchId)
        ).length + (state.lateModAlerts || []).filter(
          (a) => a.status === 'pending_review' && (activeBranchId === 'all' || a.branchId === activeBranchId)
        ).length;
        const pendingSyncOutbox = (state.syncOutbox || []).filter(
          (o) => o.status === 'pending' || o.status === 'failed'
        );
        const laggingBranchCount = state.branches.filter((b) =>
          pendingSyncOutbox.some((o) => o.branchId === b.id)
        ).length;
        const openVariances = (state.transferReconciliations || []).filter(
          (r) => r.status === 'pending' && (activeBranchId === 'all' || r.fromBranchId === activeBranchId || r.toBranchId === activeBranchId)
        ).length;
        const overdueCustomersCount = alerts.overdueCustomers.length;
        return (
          <section
            data-testid="admin-executive-oversight-strip"
            className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-xs"
          >
            <button
              type="button"
              onClick={() => setActiveNav('audit_log')}
              className={`erp-tile text-right p-2 flex flex-col justify-between gap-0.5 cursor-pointer ${
                pendingExpenseApprovals > 0
                  ? '!bg-amber-50/90 dark:!bg-amber-950/35 !border-amber-300 dark:!border-amber-800'
                  : ''
              }`}
            >
              <div className="flex items-center justify-between gap-1 w-full">
                <span className="text-[10.5px] font-bold text-slate-600 dark:text-slate-300 truncate">
                  موافقات / خرج
                </span>
                <ShieldAlert className={`w-3.5 h-3.5 shrink-0 ${pendingExpenseApprovals > 0 ? 'text-amber-600' : 'text-slate-400'}`} />
              </div>
              <div className="flex items-baseline justify-between gap-1 w-full">
                <span className="text-base font-mono font-bold num leading-tight text-slate-900 dark:text-slate-100">
                  {pendingExpenseApprovals}
                </span>
                <span className="hidden sm:inline text-[11px] text-slate-500 truncate">بانتظار الأدمن</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveNav('sync_merge')}
              className={`erp-tile text-right p-2 flex flex-col justify-between gap-0.5 cursor-pointer ${
                laggingBranchCount > 0
                  ? '!bg-sky-50/90 dark:!bg-sky-950/35 !border-sky-300 dark:!border-sky-800'
                  : ''
              }`}
            >
              <div className="flex items-center justify-between gap-1 w-full">
                <span className="text-[10.5px] font-bold text-slate-600 dark:text-slate-300 truncate">
                  تأخر المزامنة
                </span>
                <GitMerge className={`w-3.5 h-3.5 shrink-0 ${laggingBranchCount > 0 ? 'text-sky-600' : 'text-emerald-600'}`} />
              </div>
              <div className="flex items-baseline justify-between gap-1 w-full">
                <span className="text-base font-mono font-bold num leading-tight text-slate-900 dark:text-slate-100">
                  {laggingBranchCount}
                </span>
                <span className="hidden sm:inline text-[11px] text-slate-500 truncate">
                  {laggingBranchCount > 0 ? `${pendingSyncOutbox.length} بانتظار الرفع` : 'الكل متزامن'}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveNav('transfers')}
              className={`erp-tile text-right p-2 flex flex-col justify-between gap-0.5 cursor-pointer ${
                openVariances > 0
                  ? '!bg-rose-50/90 dark:!bg-rose-950/35 !border-rose-300 dark:!border-rose-800'
                  : ''
              }`}
            >
              <div className="flex items-center justify-between gap-1 w-full">
                <span className="text-[10.5px] font-bold text-slate-600 dark:text-slate-300 truncate">
                  فروقات معلّقة
                </span>
                <ArrowLeftRight className={`w-3.5 h-3.5 shrink-0 ${openVariances > 0 ? 'text-rose-600' : 'text-slate-400'}`} />
              </div>
              <div className="flex items-baseline justify-between gap-1 w-full">
                <span className="text-base font-mono font-bold num leading-tight text-slate-900 dark:text-slate-100">
                  {openVariances}
                </span>
                <span className="hidden sm:inline text-[11px] text-slate-500 truncate">مراجعة وتحويلات</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => jumpToRecord({ nav: 'alerts_center', tab: 'overdue_customers' })}
              className={`erp-tile text-right p-2 flex flex-col justify-between gap-0.5 cursor-pointer ${
                overdueCustomersCount > 0
                  ? '!bg-red-50/90 dark:!bg-red-950/35 !border-red-300 dark:!border-red-800'
                  : ''
              }`}
            >
              <div className="flex items-center justify-between gap-1 w-full">
                <span className="text-[10.5px] font-bold text-slate-600 dark:text-slate-300 truncate">
                  عملاء متأخرون
                </span>
                <BellRing className={`w-3.5 h-3.5 shrink-0 ${overdueCustomersCount > 0 ? 'text-red-600' : 'text-emerald-600'}`} />
              </div>
              <div className="flex items-baseline justify-between gap-1 w-full">
                <span className="text-base font-mono font-bold num leading-tight text-slate-900 dark:text-slate-100">
                  {overdueCustomersCount}
                </span>
                <span className="hidden sm:inline text-[11px] text-slate-500 truncate">تحصيل وكشوفات</span>
              </div>
            </button>
          </section>
        );
      })()}

      {/* Live Oversight Alerts Center + Branch Collection Ranking */}
      {(alertTabCounts.all > 0 || alertTabCounts.promised > 0 || oversightAlerts.length > 0 || (canViewBranchRanking && branchRanking.length > 1)) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
          {(alertTabCounts.all > 0 || alertTabCounts.promised > 0 || oversightAlerts.length > 0) && (
            <section
              data-testid="oversight-alerts-center"
              className="erp-card overflow-hidden"
            >
              <div className="erp-toolbar px-2.5 py-1.5 flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-display font-bold text-[#0c2747] dark:text-slate-100 inline-flex items-center gap-1.5">
                  <BellRing className="w-3.5 h-3.5 text-red-600" />
                  <span>التنبيهات والتحصيل ({alertTabCounts.all})</span>
                  {brokenPromisesCount > 0 && (
                    <span className="px-1.5 py-0 rounded-[2px] bg-red-600 text-white text-[11px] font-bold">
                      {brokenPromisesCount} وعد مُخلَف
                    </span>
                  )}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    data-testid="open-alerts-center-btn"
                    onClick={() => setActiveNav('alerts_center')}
                    className="px-2 py-0.5 rounded-[4px] bg-[#1b59a3] hover:bg-[#144785] text-white text-[10.5px] font-bold cursor-pointer"
                  >
                    فتح المركز
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveNav('audit_log')}
                    className="text-[10.5px] font-bold text-[#1b59a3] dark:text-sky-400 hover:underline cursor-pointer"
                  >
                    الرقابة
                  </button>
                </div>
              </div>
              <div className="p-2 grid grid-cols-4 gap-1.5 text-center border-b border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => jumpToRecord({ nav: 'alerts_center', tab: 'urgent_today' })}
                  className="p-1.5 rounded-[5px] border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 cursor-pointer hover:bg-red-100/70"
                >
                  <div className="text-sm font-mono font-bold text-red-700 dark:text-red-300 leading-tight">
                    {alertTabCounts.urgent_today}
                  </div>
                  <div className="text-[11px] font-bold text-red-800 dark:text-red-400 truncate">العاجل</div>
                </button>
                <button
                  type="button"
                  onClick={() => jumpToRecord({ nav: 'alerts_center', tab: 'overdue_customers' })}
                  className="p-1.5 rounded-[5px] border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 cursor-pointer hover:bg-amber-100/70"
                >
                  <div className="text-sm font-mono font-bold text-amber-800 dark:text-amber-300 leading-tight">
                    {alertTabCounts.overdue_customers}
                  </div>
                  <div className="text-[11px] font-bold text-amber-900 dark:text-amber-400 truncate">متأخرون</div>
                </button>
                <button
                  type="button"
                  onClick={() => jumpToRecord({ nav: 'alerts_center', tab: 'cashbox_variance' })}
                  className="p-1.5 rounded-[5px] border border-sky-200 dark:border-sky-900/60 bg-sky-50/70 dark:bg-sky-950/30 cursor-pointer hover:bg-sky-100/70"
                >
                  <div className="text-sm font-mono font-bold text-sky-800 dark:text-sky-300 leading-tight">
                    {alertTabCounts.cashbox_variance}
                  </div>
                  <div className="text-[11px] font-bold text-sky-900 dark:text-sky-400 truncate">الصناديق</div>
                </button>
                <button
                  type="button"
                  onClick={() => jumpToRecord({ nav: 'alerts_center', tab: 'inventory_expiry' })}
                  className="p-1.5 rounded-[5px] border border-orange-200 dark:border-orange-900/60 bg-orange-50/70 dark:bg-orange-950/30 cursor-pointer hover:bg-orange-100/70"
                >
                  <div className="text-sm font-mono font-bold text-orange-800 dark:text-orange-300 leading-tight">
                    {alertTabCounts.inventory_expiry}
                  </div>
                  <div className="text-[11px] font-bold text-orange-900 dark:text-orange-400 truncate">المخزون</div>
                </button>
              </div>
              <div className="px-2.5 py-1.5 flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
                <span>
                  مواعيد: <strong className="font-mono">{alertTabCounts.promised}</strong> · مؤجّلة: <strong className="font-mono">{alertTabCounts.snoozed}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => jumpToRecord({ nav: 'alerts_center', tab: 'all' })}
                  className="font-bold text-[#1b59a3] dark:text-sky-400 hover:underline cursor-pointer"
                >
                  الكل ←
                </button>
              </div>
            </section>
          )}

          {canViewBranchRanking && branchRanking.length > 1 && (
            <section
              data-testid="branch-collection-ranking-card"
              className={`erp-card overflow-hidden ${
                oversightAlerts.length === 0 ? 'lg:col-span-2' : ''
              }`}
            >
              <div className="erp-toolbar px-2.5 py-1.5 flex items-center justify-between">
                <span className="text-[11.5px] font-display font-bold text-[#0c2747] dark:text-slate-100 inline-flex items-center gap-1.5">
                  <Trophy className="w-3.5 h-3.5 text-amber-600" />
                  <span>ترتيب الفروع في التحصيل</span>
                </span>
                <button
                  type="button"
                  onClick={() => jumpToRecord({ nav: 'reports' })}
                  className="text-[10.5px] font-bold text-[#1b59a3] dark:text-sky-400 hover:underline cursor-pointer"
                >
                  التقرير
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-[11px]">
                  <thead>
                    <tr>
                      <th className="py-1 px-2 text-center w-8">#</th>
                      <th className="py-1 px-2 text-right">الفرع</th>
                      <th className="py-1 px-2 text-center">التحصيل</th>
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

      {/* Bottom Compact Grid: Latest Activity */}
      <div className="grid grid-cols-1 gap-2">
        <section className="erp-card overflow-hidden">
          <div className="erp-toolbar px-2.5 py-1.5 flex items-center justify-between">
            <span className="text-[11.5px] font-display font-bold text-[#0c2747] dark:text-slate-100">
              آخر الحركات المسجلة
            </span>
            <button
              type="button"
              onClick={() => setActiveNav('reports')}
              className="text-[10.5px] font-bold text-[#1b59a3] dark:text-sky-400 hover:underline cursor-pointer"
            >
              التقارير
            </button>
          </div>
          {recentInvoices.length === 0 ? (
            <div className="p-4 text-center text-[11px] text-slate-500">
              لا توجد فواتير مسجلة بعد — ابدأ من زر «+ مبيعات» أو استورد الأرصدة الافتتاحية.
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

    </div>
  );
}
