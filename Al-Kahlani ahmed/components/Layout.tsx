import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpLeft,
  Banknote,
  BarChart3,
  Bell,
  BellRing,
  BookOpen,
  Building2,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  CloudUpload,
  Copy,
  Crown,
  Database,
  ExternalLink,
  FileMinus,
  FilePlus,
  FileText,
  GitMerge,
  History,
  Home,
  LayoutDashboard,
  LogOut,
  Map,
  MapPin,
  Megaphone,
  Menu,
  MessageCircle,
  Moon,
  NotebookPen,
  Package,
  PackagePlus,
  Receipt,
  RotateCcw,
  Search,
  Settings,
  ShieldAlert,
  Sparkles,
  Sun,
  Tag,
  Users,
  Wallet,
  Warehouse,
  X,
  Zap,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import type { NavSection, TickerAnnouncement } from '../types/accounting';
import { DEFAULT_BRAND_LOGO } from '../assets/brandLogo';
import { daysRemaining, formatMoney, getRoleLabel } from '../utils/rules';
import {
  buildOwnerWhatsAppReport,
  buildWhatsAppUrl,
  getResolvedAlertSchedule,
  hasPermission,
} from '../utils/erpHelpers';
import { getConfiguredGuideUrl } from '../config/ownerConfig';
import { filterActiveOwnerAds } from '../utils/cloudSyncService';
import { getAndroidBridge, getLastExternalBackupIso, runDatabaseHealthCheck } from '../utils/databaseEngine';
import { getUserAccessibleBranchIds, hasBranchPermission } from '../utils/rbacNumbering';
import { GlobalSearchModal } from './GlobalSearchModal';
import { VisualUserManualModal } from './VisualUserManualModal';
import { QuickMenuModal } from './ui/QuickMenuModal';

interface NavGroup {
  title: string;
  items: Array<{
    id: NavSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    adminOnly?: boolean;
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    title: 'الرئيسية',
    items: [{ id: 'dashboard', label: 'الرئيسية', icon: LayoutDashboard }],
  },
  {
    title: 'المبيعات والفواتير',
    items: [
      { id: 'sales', label: 'فواتير المبيعات', icon: Receipt },
      { id: 'quotes', label: 'عروض الأسعار', icon: FileText },
      { id: 'sales_return', label: 'مردود المبيعات', icon: RotateCcw },
    ],
  },
  {
    title: 'المشتريات والموردون',
    items: [
      { id: 'purchases', label: 'فواتير المشتريات', icon: FilePlus },
      { id: 'purchases_return', label: 'مردود المشتريات', icon: FileMinus },
    ],
  },
  {
    title: 'العملاء والمناطق',
    items: [
      { id: 'parties', label: 'العملاء والموردون', icon: Users },
      { id: 'regions', label: 'المناطق والخطوط', icon: Map },
      { id: 'customer_map', label: 'خريطة العملاء', icon: MapPin },
    ],
  },
  {
    title: 'المخازن والأصناف',
    items: [
      { id: 'warehouses', label: 'المخازن والجرد', icon: Warehouse },
      { id: 'inventory', label: 'الأصناف والوحدات', icon: Package },
    ],
  },
  {
    title: 'الصناديق والسندات والمصاريف',
    items: [
      { id: 'vouchers', label: 'السندات والمصاريف', icon: Wallet },
      { id: 'accounting', label: 'الصناديق والمالية', icon: BookOpen },
      { id: 'finance_hub', label: 'الحوالات والعملات والضريبة', icon: Banknote },
    ],
  },
  {
    title: 'التحويلات والفروع',
    items: [
      { id: 'transfers', label: 'التحويل بين الفروع', icon: ArrowLeftRight },
      { id: 'admin', label: 'الفروع والمستخدمون', icon: Building2, adminOnly: true },
    ],
  },
  {
    title: 'الموظفون والحضور',
    items: [
      { id: 'operations_hub', label: 'الموظفون والدوام والرواتب', icon: ClipboardList },
    ],
  },
  {
    title: 'الرقابة والتقارير',
    items: [
      { id: 'alerts_center', label: 'التنبيهات والتحصيل', icon: BellRing },
      { id: 'audit_log', label: 'الرقابة والتدقيق', icon: ShieldAlert },
      { id: 'reports', label: 'التقارير والكشوفات', icon: BarChart3 },
    ],
  },
  {
    title: 'الإعدادات والنظام',
    items: [
      { id: 'settings', label: 'الإعدادات', icon: Settings },
      { id: 'sync_merge', label: 'المزامنة والنسخ', icon: GitMerge },
      { id: 'subscriptions', label: 'الاشتراك والباقة', icon: Crown, adminOnly: true },
      { id: 'workspace_hub', label: 'التذكيرات والشبكة', icon: NotebookPen },
    ],
  },
];

const NAV_TITLES: Record<NavSection, string> = {
  dashboard: 'لوحة التحكم',
  sales: 'فواتير المبيعات',
  purchases: 'فواتير المشتريات',
  quotes: 'عروض الأسعار وطلبات الحجز',
  sales_return: 'مردود المبيعات',
  purchases_return: 'مردود المشتريات',
  vouchers: 'السندات المالية (القبض والصرف)',
  warehouses: 'المخازن والتوريد والجرد والتحويل',
  transfers: 'التحويل بين الفروع',
  warehouse_entries: 'مدخلات وتوريدات المخازن',
  inventory: 'الأصناف والوحدات والباركود',
  parties: 'العملاء والموردون',
  regions: 'إدارة المناطق وتقارير العملاء والخرائط',
  customer_map: 'خريطة العملاء والمزارع والفروع',
  accounting: 'المالية وشجرة الحسابات والأرصدة الافتتاحية',
  finance_hub: 'الحوالات المالية والعملات والشيكات والضريبة',
  operations_hub: 'الموظفون والدوام والرواتب',
  workspace_hub: 'الملاحظات والتذكيرات والشبكة التجارية',
  reports: 'التقارير والسجلات اليومية والتدقيق',
  alerts_center: 'مركز التنبيهات والمتابعة والتحصيل',
  audit_log: 'سجل الرقابة والتحقق والتدقيق المشفّر',
  admin: 'إدارة الفروع والمستخدمين والصلاحيات',
  sync_merge: 'المزامنة السحابية والنسخ الاحتياطي',
  subscriptions: 'الباقات والاشتراكات والتفعيل',
  settings: 'الإعدادات والرسائل',
};

export function Layout({ children }: { children: React.ReactNode }) {
  const {
    state,
    currentUser,
    activeBranchId,
    setActiveBranchId,
    activeNav,
    setActiveNav,
    jumpToRecord,
    alerts,
    cashboxAlerts,
    duplicateAlerts,
    unseenAdminOverrides,
    acknowledgeAdminOverride,
    pendingLateModAlerts,
    pendingStocktakeAlerts,
    offlineSyncHealth,
    alertsModalOpen,
    setAlertsModalOpen,
    markNotificationRead,
    markAllNotificationsRead,
    todayIso,
    updateSettings,
    logout,
    toasts,
    pushToast,
    dismissToast,
  } = useStore();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [drawerSearch, setDrawerSearch] = useState('');
  const [quickMenuOpen, setQuickMenuOpen] = useState(false);
  const quickMenuAutoShownRef = React.useRef(false);
  const headerRef = React.useRef<HTMLElement | null>(null);
  const [tickerIdx, setTickerIdx] = useState(0);
  const [dismissedTickerIds, setDismissedTickerIds] = useState<string[]>([]);
  const [copiedPromoCode, setCopiedPromoCode] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [openTabs, setOpenTabs] = useState<NavSection[]>(['dashboard']);
  const [navHistory, setNavHistory] = useState<NavSection[]>(['dashboard']);
  const [activeRibbonGroup, setActiveRibbonGroup] = useState<string>('العمليات اليومية');
  const [clockText, setClockText] = useState<string>(() =>
    new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true })
  );
  const [alertsAckSig, setAlertsAckSig] = useState<string>(() => {
    try {
      return localStorage.getItem(`alkahlani_alerts_ack_${currentUser?.id || 'anon'}`) || '';
    } catch {
      return '';
    }
  });

  // Respect user setting: optionally open Quick Menu once on launch
  useEffect(() => {
    if (
      currentUser &&
      state.settings.showQuickMenuOnHome &&
      !quickMenuAutoShownRef.current
    ) {
      quickMenuAutoShownRef.current = true;
      setQuickMenuOpen(true);
    }
  }, [currentUser, state.settings.showQuickMenuOnHome]);

  // Keep --erp-header-h synced with the sticky header height so child sticky bars align flush beneath it
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    let lastH = -1;
    const syncHeight = () => {
      const h = Math.round(el.getBoundingClientRect().height);
      if (h !== lastH) {
        lastH = h;
        document.documentElement.style.setProperty('--erp-header-h', `${h}px`);
      }
    };
    syncHeight();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(syncHeight);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', syncHeight);
    return () => window.removeEventListener('resize', syncHeight);
  }, []);

  // Global keyboard shortcut: Ctrl+K or F7 opens instant smart search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((v) => !v);
      } else if (e.key === 'F7') {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Keep open MDI document tabs, navigation history stack & active ribbon category in sync
  useEffect(() => {
    setOpenTabs((prev) => (prev.includes(activeNav) ? prev : [...prev.slice(-7), activeNav]));
    setNavHistory((prev) => {
      if (prev[prev.length - 1] === activeNav) return prev;
      return [...prev.slice(-19), activeNav];
    });
    const ownerGroup = NAV_GROUPS.find((g) => g.items.some((it) => it.id === activeNav));
    if (ownerGroup) {
      setActiveRibbonGroup(ownerGroup.title);
    }
  }, [activeNav]);

  const handleGoBack = (): boolean => {
    if (quickMenuOpen) {
      setQuickMenuOpen(false);
      return true;
    }
    if (manualOpen) {
      setManualOpen(false);
      return true;
    }
    if (searchOpen) {
      setSearchOpen(false);
      return true;
    }
    if (mobileMenuOpen) {
      setMobileMenuOpen(false);
      return true;
    }
    if (alertsModalOpen) {
      setAlertsModalOpen(false);
      return true;
    }
    // Check if any dialog modal is open with a close button (Esc key works universally)
    const openDialog = document.querySelector('[role="dialog"]');
    if (openDialog) {
      const closeBtn = openDialog.querySelector('button[aria-label*="إغلاق"], button[aria-label*="close"]') as HTMLButtonElement | null;
      if (closeBtn) {
        closeBtn.click();
        return true;
      }
    }
    if (navHistory.length > 1) {
      const prevNav = navHistory[navHistory.length - 2];
      setNavHistory((prev) => prev.slice(0, -1));
      setActiveNav(prevNav);
      return true;
    }
    if (activeNav !== 'dashboard') {
      setActiveNav('dashboard');
      return true;
    }
    return false;
  };

  // Expose back handler for Android hardware back button (MainActivity.java)
  useEffect(() => {
    const win = window as unknown as { __alkahlaniGoBack?: () => boolean };
    win.__alkahlaniGoBack = handleGoBack;
    return () => {
      delete win.__alkahlaniGoBack;
    };
  });

  const getDrawerCount = (id: NavSection): number | null => {
    switch (id) {
      case 'sales':
        return state.invoices.filter((i) => i.type === 'sale').length;
      case 'purchases':
        return state.invoices.filter((i) => i.type === 'purchase').length;
      case 'sales_return':
        return state.invoices.filter((i) => i.type === 'sale_return').length;
      case 'purchases_return':
        return state.invoices.filter((i) => i.type === 'purchase_return').length;
      case 'vouchers':
        return state.vouchers.length;
      case 'warehouses':
        return state.warehouses.length;
      case 'inventory':
        return state.items.length;
      case 'parties':
        return state.customers.length + state.suppliers.length;
      case 'regions':
        return state.regions.length;
      case 'warehouse_entries':
        return state.warehouseEntries.length;
      case 'transfers':
        return state.stockTransfers.length;
      case 'accounting':
        return state.accounts.length;
      case 'alerts_center': {
        const activeCount =
          cashboxAlerts.length +
          alerts.overdueCustomers.length +
          alerts.lowStockItems.length;
        return activeCount > 0 ? activeCount : null;
      }
      default:
        return null;
    }
  };

  useEffect(() => {
    const t = setInterval(() => {
      setClockText(
        new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true })
      );
    }, 30000);
    return () => clearInterval(t);
  }, []);

  const closeTab = (id: NavSection) => {
    setOpenTabs((prev) => {
      if (prev.length <= 1) return prev;
      const next = prev.filter((t) => t !== id);
      if (activeNav === id) {
        setActiveNav(next[next.length - 1]);
      }
      return next;
    });
  };

  const ownerActiveAdTickers: TickerAnnouncement[] = filterActiveOwnerAds(
    state.ownerBroadcasts || [],
    todayIso
  ).map((ad) => ({
    id: `tkr-ad-${ad.id}`,
    title: ad.title,
    text: ad.body,
    level: ad.level,
    branchId: 'all',
    isActive: true,
    isOwnerAd: true,
    promoCode: ad.promoCode,
    discountPercent: ad.discountPercent,
    ctaLabel: ad.ctaLabel,
    ctaUrl: ad.ctaUrl,
    expiresAt: ad.expiresAt,
    createdByName: state.ownerConfig.ownerName,
    createdAt: ad.createdAt,
  }));

  const ownerAdIdSet = new Set(ownerActiveAdTickers.map((t) => t.id));
  const branchTickers = (state.tickerAnnouncements || []).filter(
    (t) =>
      !ownerAdIdSet.has(t.id) &&
      t.isActive &&
      (!t.expiresAt || t.expiresAt >= todayIso) &&
      (t.branchId === 'all' ||
        currentUser?.role === 'admin' ||
        t.branchId === currentUser?.branchId)
  );

  const activeTickers = [...ownerActiveAdTickers, ...branchTickers].filter(
    (t) => !dismissedTickerIds.includes(t.id)
  );

  useEffect(() => {
    if (activeTickers.length <= 1) return;
    const timer = setInterval(() => {
      setTickerIdx((i) => (i + 1) % activeTickers.length);
    }, 6500);
    return () => clearInterval(timer);
  }, [activeTickers.length]);

  if (!currentUser) return null;

  const canSeeAllBranches = hasPermission(currentUser, 'canViewAllBranches');
  const canViewBranchAuditLog = hasBranchPermission(
    currentUser,
    currentUser.role === 'admin' && activeBranchId !== 'all'
      ? activeBranchId
      : currentUser.branchId,
    'canViewBranchAuditLog'
  );
  const visibleAppNotifications = (state.appNotifications || []).filter(
    (n) =>
      (!n.branchId ||
        n.branchId === 'all' ||
        canSeeAllBranches ||
        n.branchId === currentUser.branchId) &&
      (!n.targetUserId || n.targetUserId === currentUser.id)
  );
  const unreadAppNotifications = visibleAppNotifications.filter((n) => !n.isRead);
  const urgentAppNotifications = unreadAppNotifications.filter(
    (n) => n.severity === 'urgent' || n.severity === 'high'
  );
  const isUserAdmin = currentUser.role === 'admin';
  const dbHealthSnapshot = runDatabaseHealthCheck(
    state,
    getLastExternalBackupIso(),
    isUserAdmin ? 'all' : currentUser.branchId
  );
  const dbHealthErrors = dbHealthSnapshot.issues.filter((i) => i.severity === 'error');
  const staleBackupIssue = dbHealthSnapshot.issues.find((i) => i.code === 'stale_backup') ?? null;
  const recentFailedLogins = state.auditLogs
    .filter(
      (l) =>
        l.action === 'login_failed' &&
        (isUserAdmin || l.branchId === currentUser.branchId)
    )
    .slice(0, 5);
  const criticalAuditCount = state.auditLogs.filter(
    (l) =>
      (isUserAdmin || l.branchId === currentUser.branchId) &&
      (l.severity === 'critical' || l.isAdminOverride) &&
      !(l.acknowledgedByUserIds || []).includes(currentUser.id)
  ).length;
  const isDriveOnlyMode = state.settings.subscriptionMode === 'drive_only';
  const pendingSyncOutboxCount = isDriveOnlyMode
    ? 0
    : (state.syncOutbox || []).filter(
        (o) =>
          (o.status === 'pending' || o.status === 'failed') &&
          (isUserAdmin || o.branchId === currentUser.branchId)
      ).length;
  const pendingBranchApprovalsCount = (state.branchApprovals || []).filter(
    (a) =>
      a.status === 'pending' &&
      (isUserAdmin || a.branchId === currentUser.branchId)
  ).length;
  const canSeeSubAlert =
    currentUser.role === 'admin' || currentUser.role === 'branch_manager';
  const tenantCompanyNameNorm = (state.settings.companyName || '').trim().toLowerCase();
  const matchedSub = canSeeSubAlert
    ? (state.subscriptions || []).find((sub) => {
        if (sub.status === 'suspended') return false;
        const subOffice = (sub.officeName || '').trim().toLowerCase();
        return Boolean(tenantCompanyNameNorm && subOffice && subOffice === tenantCompanyNameNorm);
      })
    : undefined;
  const subDaysLeft = matchedSub ? daysRemaining(matchedSub.endDate, todayIso) : null;
  const expiringSubInfo =
    canSeeSubAlert && matchedSub && subDaysLeft !== null && subDaysLeft <= 7
      ? { sub: matchedSub, daysLeft: subDaysLeft }
      : null;

  const hasCriticalAlerts =
    cashboxAlerts.some((c) => c.kind === 'deficit') ||
    urgentAppNotifications.length > 0 ||
    (currentUser.role === 'admin' && (pendingLateModAlerts.length > 0 || pendingStocktakeAlerts.length > 0)) ||
    dbHealthErrors.length > 0 ||
    recentFailedLogins.length > 0 ||
    offlineSyncHealth.level === 'critical' ||
    (expiringSubInfo !== null && expiringSubInfo.daysLeft < 0);

  const totalAlerts =
    unreadAppNotifications.length +
    cashboxAlerts.length +
    duplicateAlerts.length +
    alerts.overdueCustomers.length +
    alerts.lowStockItems.length +
    alerts.pendingTransfersCount +
    pendingBranchApprovalsCount +
    dbHealthErrors.length +
    (staleBackupIssue ? 1 : 0) +
    (pendingSyncOutboxCount > 0 ? 1 : 0) +
    (offlineSyncHealth.level !== 'ok' ? 1 : 0) +
    (expiringSubInfo ? 1 : 0) +
    (currentUser.role === 'admin'
      ? pendingLateModAlerts.length + pendingStocktakeAlerts.length + recentFailedLogins.length
      : 0);

  const alertsSignature = `${totalAlerts}:${unreadAppNotifications.length}:${cashboxAlerts.length}:${alerts.overdueCustomers.length}:${alerts.lowStockItems.length}:${alerts.pendingTransfersCount}:${pendingBranchApprovalsCount}`;
  const acknowledgeAlertsBadge = () => {
    setAlertsAckSig(alertsSignature);
    try {
      localStorage.setItem(`alkahlani_alerts_ack_${currentUser.id}`, alertsSignature);
    } catch {
      // ignore storage quota errors
    }
  };
  useEffect(() => {
    const onRead = () => acknowledgeAlertsBadge();
    window.addEventListener('alkahlani:alerts-read', onRead);
    return () => window.removeEventListener('alkahlani:alerts-read', onRead);
  });
  const badgeAlertsCount = alertsAckSig === alertsSignature ? 0 : totalAlerts;
  const inTransitEntriesCount = state.warehouseEntries.filter(
    (e) =>
      e.status === 'in_transit' &&
      (canSeeAllBranches
        ? activeBranchId === 'all' || e.targetBranchId === activeBranchId
        : e.targetBranchId === currentUser.branchId)
  ).length;
  const userBranch = state.branches.find((b) => b.id === currentUser.branchId);
  const effectiveLogoBranchId =
    canSeeAllBranches && activeBranchId !== 'all'
      ? activeBranchId
      : canSeeAllBranches
        ? null
        : currentUser.branchId;
  const activeLogoBranch = effectiveLogoBranchId
    ? state.branches.find((b) => b.id === effectiveLogoBranchId)
    : null;
  const symbol = state.settings.currencySymbol;
  const logoSrc = activeLogoBranch?.logoDataUrl || state.settings.companyLogoDataUrl || DEFAULT_BRAND_LOGO;
  const alertSchedule = getResolvedAlertSchedule(
    state.settings,
    state.ownerConfig.ownerWhatsApp || state.settings.phone
  );

  const toggleTheme = () => {
    updateSettings({ theme: state.settings.theme === 'dark' ? 'light' : 'dark' });
  };

  const sendOwnerWhatsAppSummary = () => {
    const totalCashBalance = state.cashboxes.reduce((s, c) => s + c.balance, 0);
    const totalReceivables = state.customers.reduce((s, c) => s + Math.max(0, c.balance), 0);
    const reportText = buildOwnerWhatsAppReport({
      companyName: state.settings.companyName,
      todayIso,
      symbol,
      cashboxAlerts,
      overdueCustomers: alerts.overdueCustomers,
      lowStockCount: alerts.lowStockItems.length,
      totalCashBalance,
      totalReceivables,
    });
    const url = buildWhatsAppUrl(
      alertSchedule.ownerWhatsApp || state.ownerConfig.ownerWhatsApp || state.settings.phone,
      reportText
    );
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.click();
  };

  const currentTicker = activeTickers[tickerIdx % Math.max(1, activeTickers.length)];

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800">
      {/* Brand Header (Navy clean mobile drawer header + inline menu search) */}
      <div className="bg-[#0f3b6f] dark:bg-[#0c2747] text-white shrink-0">
        <div className="h-14 px-3.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            {state.settings.showLogoOnScreen ? (
              <img
                src={logoSrc}
                alt="شعار المنشأة"
                className="w-8 h-8 rounded-lg object-contain bg-white border border-white/25 p-0.5 shrink-0"
              />
            ) : (
              <div className="w-8 h-8 rounded-lg bg-white/15 border border-white/25 text-white font-display font-extrabold text-sm flex items-center justify-center shrink-0">
                {(state.settings.companyName || 'ك').trim().slice(0, 1)}
              </div>
            )}
            <div className="min-w-0 leading-tight">
              <span className="block font-display font-bold text-sm text-white truncate whitespace-nowrap">
                {state.settings.companyName || 'الكحلاني للمحاسبة'}
              </span>
              <span
                dir="ltr"
                className="block text-[10px] font-mono text-blue-100/75 truncate text-right"
              >
                {currentUser.fullName} · {userBranch?.city || userBranch?.name}
              </span>
            </div>
          </div>
          <button
            type="button"
            aria-label="إغلاق القائمة"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1.5 text-white/85 hover:text-white hover:bg-white/15 rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Live Drawer Search Input */}
        <div className="px-3 pb-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              data-testid="drawer-menu-search-input"
              value={drawerSearch}
              onChange={(e) => setDrawerSearch(e.target.value)}
              placeholder="بحث في عناصر القائمة..."
              className="w-full h-8 pr-8 pl-7 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 text-xs font-medium border border-white/30 focus:outline-none focus:ring-2 focus:ring-amber-300/70"
            />
            {drawerSearch && (
              <button
                type="button"
                aria-label="مسح البحث"
                onClick={() => setDrawerSearch('')}
                className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Navigation */}
      <nav aria-label="القائمة الرئيسية" className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4">
        {NAV_GROUPS.map((group) => {
          const dq = drawerSearch.trim().toLowerCase();
          const visibleItems = group.items.filter((item) => {
            if (item.adminOnly && currentUser.role !== 'admin') return false;
            if (!dq) return true;
            return (
              item.label.toLowerCase().includes(dq) ||
              group.title.toLowerCase().includes(dq)
            );
          });
          if (visibleItems.length === 0) return null;
          return (
            <div key={group.title}>
              <div className="px-2.5 mb-1 text-[10.5px] font-bold text-[#1b59a3] dark:text-sky-400">
                {group.title}
              </div>
              <ul className="space-y-0.5">
                {visibleItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeNav === item.id;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveNav(item.id);
                          setMobileMenuOpen(false);
                        }}
                        className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-sm transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-brand-50 dark:bg-emerald-950/60 text-brand-700 dark:text-emerald-300 font-semibold'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon className="w-4 h-4 shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </span>
                        <span className="flex items-center gap-1.5 shrink-0">
                          {item.id === 'transfers' && alerts.pendingTransfersCount > 0 && (
                            <span className="text-[10px] num font-bold text-amber-700 dark:text-amber-400">
                              {alerts.pendingTransfersCount} معلق
                            </span>
                          )}
                          {item.id === 'warehouse_entries' && inTransitEntriesCount > 0 && (
                            <span className="text-[10px] num font-bold text-brand-700 dark:text-emerald-400">
                              {inTransitEntriesCount} وارد
                            </span>
                          )}
                          {item.id === 'accounting' && cashboxAlerts.some((c) => c.kind === 'deficit') && (
                            <span className="text-[10px] font-bold text-red-600 dark:text-red-400">
                              عجز
                            </span>
                          )}
                          {item.id === 'sync_merge' && pendingLateModAlerts.length > 0 && (
                            <span className="px-1.5 py-0.5 rounded-[2px] text-[10px] font-bold bg-red-600 text-white num">
                              {pendingLateModAlerts.length}
                            </span>
                          )}
                          {item.id === 'audit_log' && criticalAuditCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded-[2px] text-[10px] font-bold bg-amber-600 text-white num">
                              {criticalAuditCount}
                            </span>
                          )}
                          {(() => {
                            const cnt = getDrawerCount(item.id);
                            return cnt !== null ? (
                              <span className="text-[11px] font-mono font-bold text-[#1b59a3] dark:text-sky-400 min-w-[20px] text-left">
                                {cnt}
                              </span>
                            ) : null;
                          })()}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      {/* Current User Footer */}
      <div className="p-4 border-t border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
              {currentUser.fullName}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {getRoleLabel(currentUser.role)} · {userBranch?.city || userBranch?.name}
            </div>
          </div>
          <button
            type="button"
            onClick={logout}
            aria-label="تسجيل الخروج"
            title="تسجيل الخروج"
            className="p-2 text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  const getIconColor = (id: NavSection) => {
    switch (id) {
      case 'sales':
        return 'text-emerald-700 dark:text-emerald-400';
      case 'purchases':
        return 'text-blue-700 dark:text-blue-400';
      case 'quotes':
        return 'text-cyan-700 dark:text-cyan-400';
      case 'sales_return':
        return 'text-amber-700 dark:text-amber-400';
      case 'purchases_return':
        return 'text-purple-700 dark:text-purple-400';
      case 'vouchers':
        return 'text-teal-700 dark:text-teal-400';
      case 'warehouses':
      case 'warehouse_entries':
        return 'text-sky-700 dark:text-sky-400';
      case 'transfers':
        return 'text-indigo-700 dark:text-indigo-400';
      case 'inventory':
        return 'text-orange-700 dark:text-orange-400';
      case 'parties':
        return 'text-cyan-700 dark:text-cyan-400';
      case 'customer_map':
      case 'regions':
        return 'text-rose-700 dark:text-rose-400';
      case 'sync_merge':
        return 'text-violet-700 dark:text-violet-400';
      case 'alerts_center':
        return 'text-red-600 dark:text-red-400';
      default:
        return 'text-[#1b59a3] dark:text-sky-400';
    }
  };

  const currentRibbonGroup =
    NAV_GROUPS.find((g) => g.title === activeRibbonGroup) ?? NAV_GROUPS[0];
  const allNavItems = NAV_GROUPS.flatMap((g) => g.items);
  const homeShortcutIds: NavSection[] = [
    'dashboard',
    'sales',
    'purchases',
    'vouchers',
    'parties',
    'warehouses',
    'inventory',
    'reports',
  ];
  const ribbonItems =
    currentRibbonGroup.title === 'الرئيسية'
      ? homeShortcutIds
          .map((id) => allNavItems.find((it) => it.id === id))
          .filter((it): it is NonNullable<typeof it> => Boolean(it))
      : currentRibbonGroup.items.filter((it) => !it.adminOnly || currentUser.role === 'admin');

  return (
    <div
      data-testid="erp-desktop-shell"
      className="erp-desktop-shell min-h-screen w-full max-w-full overflow-x-clip flex flex-col"
    >
      {/* Mobile Sidebar Drawer (for phones / Android APK) */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div className="w-72 max-w-[85vw] h-full shadow-2xl">{sidebarContent}</div>
          <button
            type="button"
            aria-label="إغلاق الخلفية"
            className="flex-1 bg-slate-950/45"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* DESKTOP OFFICE RIBBON HEADER + COMPACT NAVY MOBILE HEADER */}
      <header ref={headerRef} className="sticky top-0 z-30 no-print select-none">
        {/* Mobile Navy Top Bar (< lg) */}
        <div className="lg:hidden bg-[#0f3b6f] dark:bg-[#0c2747] text-white h-12 px-2 flex items-center justify-between gap-1.5 shadow-sm">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            {activeNav !== 'dashboard' ? (
              <button
                type="button"
                aria-label="رجوع"
                onClick={() => handleGoBack()}
                className="w-9 h-9 rounded-lg hover:bg-white/15 inline-flex items-center justify-center shrink-0 cursor-pointer"
              >
                <ArrowRight className="w-5 h-5" />
              </button>
            ) : (
              <button
                type="button"
                aria-label="فتح القائمة"
                onClick={() => setMobileMenuOpen(true)}
                className="w-9 h-9 rounded-lg hover:bg-white/15 inline-flex items-center justify-center shrink-0 cursor-pointer"
              >
                <Menu className="w-5 h-5" />
              </button>
            )}
            <span className="text-[13.5px] font-display font-bold truncate">
              {activeNav === 'dashboard'
                ? state.settings.companyName || 'الكحلاني للمحاسبة'
                : NAV_TITLES[activeNav]}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              data-testid="mobile-quick-menu-btn"
              onClick={() => setQuickMenuOpen(true)}
              aria-label="القائمة السريعة"
              className="h-8 px-2 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 border border-amber-300/40 text-amber-100 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5 text-amber-300" />
              <span>سريعة</span>
            </button>
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="بحث"
              className="w-8 h-8 rounded-lg hover:bg-white/15 inline-flex items-center justify-center cursor-pointer"
            >
              <Search className="w-4 h-4" />
            </button>
            <button
              type="button"
              data-testid="mobile-alerts-bell-btn"
              onClick={() => {
                acknowledgeAlertsBadge();
                setAlertsModalOpen(true);
              }}
              aria-label={`التنبيهات (${badgeAlertsCount})`}
              className="relative w-8 h-8 rounded-lg hover:bg-white/15 inline-flex items-center justify-center cursor-pointer"
            >
              <Bell className={`w-4 h-4 ${hasCriticalAlerts && badgeAlertsCount > 0 ? 'text-amber-300 animate-pulse' : ''}`} />
              {badgeAlertsCount > 0 && (
                <span
                  data-testid="mobile-alerts-badge"
                  className="absolute -top-0.5 -left-0.5 min-w-[16px] h-4 px-1 rounded-full bg-red-600 text-white font-mono text-[9.5px] font-extrabold flex items-center justify-center leading-none"
                >
                  {badgeAlertsCount > 99 ? '99+' : badgeAlertsCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Mobile Branch Context Bar (only when user can switch branches) */}
        {(canSeeAllBranches || getUserAccessibleBranchIds(currentUser, state.branches).length > 1) && (
          <div className="lg:hidden bg-[#e9eff6] dark:bg-slate-900 border-b border-[#c5d6ea] dark:border-slate-800 px-2.5 py-1 flex items-center justify-between gap-2">
            <span className="text-[10.5px] font-bold text-[#1b4b82] dark:text-sky-300 shrink-0">الفرع:</span>
            <select
              aria-label="اختيار الفرع المعروض"
              value={
                canSeeAllBranches
                  ? activeBranchId
                  : activeBranchId === 'all'
                    ? currentUser.branchId
                    : activeBranchId
              }
              onChange={(e) => setActiveBranchId(e.target.value)}
              className="erp-input h-7 flex-1 max-w-[260px] px-2 text-[11px] font-bold cursor-pointer bg-white dark:bg-slate-800"
            >
              {canSeeAllBranches && (
                <option value="all">جميع الفروع — عرض مجمّع ({state.branches.length})</option>
              )}
              {state.branches
                .filter(
                  (b) =>
                    canSeeAllBranches ||
                    getUserAccessibleBranchIds(currentUser, state.branches).includes(b.id)
                )
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
            </select>
          </div>
        )}

        {/* Row 1: Classic Window Title Bar (Desktop) */}
        <div className="hidden lg:flex erp-titlebar h-9 px-3.5 items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            {activeNav !== 'dashboard' && (
              <>
                <button
                  type="button"
                  onClick={() => handleGoBack()}
                  aria-label="رجوع للشاشة السابقة"
                  title="رجوع للشاشة السابقة"
                  className="erp-btn h-7 px-2 cursor-pointer inline-flex items-center gap-1 text-[11px] font-bold shrink-0"
                >
                  <ArrowRight className="w-3.5 h-3.5 text-[#1b59a3] dark:text-sky-400" />
                  <span>رجوع</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveNav('dashboard')}
                  aria-label="الرئيسية"
                  title="العودة للرئيسية"
                  className="inline-flex erp-btn h-7 px-1.5 cursor-pointer items-center justify-center shrink-0"
                >
                  <Home className="w-3.5 h-3.5 text-[#1b59a3] dark:text-sky-400" />
                </button>
              </>
            )}
            {state.settings.showLogoOnScreen ? (
              <img
                src={logoSrc}
                alt="شعار الكحلاني"
                className="w-5 h-5 rounded-[2px] object-contain bg-white border border-[#7d9ec4] shrink-0"
              />
            ) : (
              <span className="w-5 h-5 rounded-[3px] bg-[#0f3b6f] text-white text-[10px] font-display font-extrabold inline-flex items-center justify-center shrink-0">
                {(state.settings.companyName || 'ك').trim().slice(0, 1)}
              </span>
            )}
            <span className="text-xs font-display font-extrabold text-[#0c2747] dark:text-slate-100 truncate">
              {activeNav === 'dashboard'
                ? state.settings.companyName || 'نظام الكحلاني الزراعي للمحاسبة'
                : NAV_TITLES[activeNav]}
            </span>
            {activeNav !== 'dashboard' && (
              <span className="text-[11px] text-[#2c527f] dark:text-slate-400 truncate">
                — {state.settings.companyName || 'الكحلاني للمحاسبة'}
              </span>
            )}
          </div>

          {/* Branch Context Selector */}
          <div className="hidden sm:flex items-center gap-1.5 shrink-0">
            {canSeeAllBranches ? (
              <select
                aria-label="اختيار الفرع المعروض"
                value={activeBranchId}
                onChange={(e) => setActiveBranchId(e.target.value)}
                className="erp-input h-6 px-2 text-[11px] font-semibold cursor-pointer"
              >
                <option value="all">قاعدة موحّدة — جميع الفروع ({state.branches.length})</option>
                {state.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            ) : (() => {
              const allowedIds = getUserAccessibleBranchIds(currentUser, state.branches);
              if (allowedIds.length > 1) {
                return (
                  <select
                    aria-label="التبديل بين فروعك المصرح بها"
                    value={activeBranchId === 'all' ? currentUser.branchId : activeBranchId}
                    onChange={(e) => setActiveBranchId(e.target.value)}
                    className="erp-input h-6 px-2 text-[11px] font-semibold cursor-pointer"
                  >
                    {state.branches
                      .filter((b) => allowedIds.includes(b.id))
                      .map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                  </select>
                );
              }
              return (
                <span className="text-[11px] font-bold text-[#0f2d52] dark:text-slate-200 px-2 py-0.5 bg-white/60 dark:bg-slate-800/70 border border-[#89abd2] dark:border-slate-700 rounded-[2px]">
                  {userBranch?.name} (معزول)
                </span>
              );
            })()}
          </div>

          {/* Right/Left Window Utility Controls */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              data-testid="desktop-quick-menu-btn"
              onClick={() => setQuickMenuOpen(true)}
              aria-label="القائمة السريعة"
              title="القائمة السريعة للعمليات والدليل المحاسبي"
              className="erp-btn h-6 px-2 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer border-amber-500/70 bg-amber-50/70 dark:bg-amber-950/40"
            >
              <Zap className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              <span>القائمة السريعة</span>
            </button>

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="بحث شامل (F7)"
              title="بحث شامل في العملاء والأصناف والفواتير والشاشات (F7 أو Ctrl+K)"
              className="erp-btn h-6 px-2 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
            >
              <Search className="w-3.5 h-3.5 text-[#1b59a3] dark:text-sky-400" />
              <span className="hidden md:inline">بحث</span>
              <span className="hidden xl:inline text-[9px] font-mono opacity-65">F7</span>
            </button>

            <button
              type="button"
              onClick={() => jumpToRecord({ nav: 'sync_merge', tab: 'google_drive' })}
              aria-label="النسخ الاحتياطي وGoogle Drive"
              title="رفع أو تحميل قاعدة البيانات عبر Google Drive والتصدير والاستيراد"
              className="erp-btn h-6 px-2 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer border-emerald-500/70"
            >
              <CloudUpload className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
              <span className="hidden lg:inline">درايف</span>
            </button>

            {canViewBranchAuditLog && (
              <button
                type="button"
                onClick={() => setActiveNav('audit_log')}
                aria-label="سجل الرقابة والتحقق"
                title="سجل الرقابة والتحقق وسلسلة التجزئة المشفرة"
                className="erp-btn h-6 px-2 hidden sm:inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
              >
                <History className="w-3.5 h-3.5 text-indigo-700 dark:text-indigo-400" />
                <span className="hidden xl:inline">الرقابة</span>
                {criticalAuditCount > 0 && (
                  <span className="px-1 rounded-[2px] bg-amber-600 text-white font-mono text-[9.5px] font-bold">
                    {criticalAuditCount}
                  </span>
                )}
              </button>
            )}

            <button
              type="button"
              data-testid="desktop-alerts-bell-btn"
              onClick={() => {
                acknowledgeAlertsBadge();
                setAlertsModalOpen(true);
              }}
              aria-label={`التنبيهات (${badgeAlertsCount})`}
              className={`erp-btn h-6 px-2 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer ${
                hasCriticalAlerts && badgeAlertsCount > 0 ? 'border-red-500 bg-red-50 dark:bg-red-950/50' : ''
              }`}
            >
              <Bell
                className={`w-3.5 h-3.5 ${
                  hasCriticalAlerts && badgeAlertsCount > 0
                    ? 'text-red-600 animate-pulse'
                    : 'text-[#1b59a3] dark:text-sky-400'
                }`}
              />
              <span className="hidden sm:inline">التنبيهات</span>
              {badgeAlertsCount > 0 && (
                <span
                  data-testid="desktop-alerts-badge"
                  className="px-1 rounded-[2px] bg-red-600 text-white font-mono text-[10px] font-extrabold leading-tight"
                >
                  {badgeAlertsCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setManualOpen(true)}
              data-testid="open-visual-manual-btn"
              aria-label="الدليل الإرشادي المرئي"
              title="الدليل الإرشادي المرئي بالرسوم التوضيحية"
              className="erp-btn h-6 px-2 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5 text-[#1b59a3] dark:text-sky-400" />
              <span className="hidden xl:inline">الدليل</span>
            </button>

            {(() => {
              const guidePdfUrl = getConfiguredGuideUrl(
                state.settings.guideUrl || state.ownerConfig.guideUrl
              );
              if (!guidePdfUrl) return null;
              return (
                <button
                  type="button"
                  data-testid="topbar-guide-pdf-btn"
                  aria-label="دليل الاستخدام والتشغيل (PDF)"
                  title="فتح دليل الاستخدام والتشغيل (PDF) خارجياً"
                  onClick={() => {
                    const b = getAndroidBridge();
                    if (b?.openExternalUrl) {
                      b.openExternalUrl(guidePdfUrl);
                      return;
                    }
                    const a = document.createElement('a');
                    a.href = guidePdfUrl;
                    a.target = '_blank';
                    a.rel = 'noopener noreferrer';
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                  }}
                  className="erp-btn h-6 px-2 inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 dark:text-emerald-300 cursor-pointer"
                >
                  <ExternalLink className="w-3 h-3 shrink-0" />
                  <span className="hidden 2xl:inline">دليل PDF</span>
                </button>
              );
            })()}

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={state.settings.theme === 'dark' ? 'التبديل للوضع الفاتح' : 'التبديل للوضع الداكن'}
              title={state.settings.theme === 'dark' ? 'الوضع الفاتح' : 'الوضع الداكن'}
              className="erp-btn h-6 w-7 inline-flex items-center justify-center cursor-pointer"
            >
              {state.settings.theme === 'dark' ? (
                <Sun className="w-3.5 h-3.5 text-amber-400" />
              ) : (
                <Moon className="w-3.5 h-3.5 text-[#1b4b82]" />
              )}
            </button>

            <button
              type="button"
              onClick={logout}
              aria-label="تسجيل الخروج"
              title="تسجيل الخروج"
              className="erp-btn-danger h-6 px-2 inline-flex items-center gap-1 text-[11px] cursor-pointer"
            >
              <LogOut className="w-3 h-3" />
              <span className="hidden sm:inline">خروج</span>
            </button>
          </div>
        </div>

        {/* Row 2: Ribbon Category Menu Tabs (Desktop) */}
        <nav
          aria-label="أقسام الشريط العلوي"
          className="erp-ribbon-tabs hidden lg:flex items-end gap-0.5 px-3 pt-1"
        >
          {NAV_GROUPS.map((group) => {
            const hasVisible = group.items.some(
              (it) => !it.adminOnly || currentUser.role === 'admin'
            );
            if (!hasVisible) return null;
            const isTabActive = activeRibbonGroup === group.title;
            return (
              <button
                key={group.title}
                type="button"
                onClick={() => setActiveRibbonGroup(group.title)}
                className={`px-3.5 py-1 text-xs font-bold rounded-t-[3px] border border-b-0 transition-colors cursor-pointer whitespace-nowrap ${
                  isTabActive
                    ? 'bg-[#f3f8fd] dark:bg-[#172b44] border-[#7f9ec4] dark:border-[#2b4464] text-[#0c2747] dark:text-white -mb-[1px] pb-[5px] z-10'
                    : 'bg-transparent border-transparent text-[#1f426b] dark:text-slate-300 hover:bg-white/45 dark:hover:bg-slate-800/50'
                }`}
              >
                {group.title}
              </button>
            );
          })}
        </nav>

        {/* Row 3: Large-Icon Horizontal Office Ribbon Bar (Desktop) */}
        <div
          data-testid="erp-ribbon-bar"
          className="erp-ribbon-strip hidden lg:flex items-center justify-between gap-3 px-3 py-1.5 overflow-x-auto"
        >
          <div className="flex items-center gap-1 min-w-0">
            {ribbonItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeNav === item.id;
              const badgeCount =
                item.id === 'transfers' && alerts.pendingTransfersCount > 0
                  ? alerts.pendingTransfersCount
                  : item.id === 'warehouse_entries' && inTransitEntriesCount > 0
                    ? inTransitEntriesCount
                    : item.id === 'sync_merge' && pendingLateModAlerts.length > 0
                      ? pendingLateModAlerts.length
                      : item.id === 'audit_log' && criticalAuditCount > 0
                        ? criticalAuditCount
                        : 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveNav(item.id)}
                  className={`relative flex flex-col items-center justify-center gap-0.5 min-w-[74px] h-[46px] px-2 text-center cursor-pointer shrink-0 ${
                    isActive ? 'erp-ribbon-item-active' : 'erp-ribbon-item'
                  }`}
                >
                  <Icon className={`w-4 h-4 ${getIconColor(item.id)}`} />
                  <span className="text-[10.5px] font-bold text-[#0d2747] dark:text-slate-100 leading-tight whitespace-nowrap">
                    {item.label}
                  </span>
                  {badgeCount > 0 && (
                    <span className="absolute top-0.5 left-1 px-1 rounded-[2px] bg-red-600 text-white text-[9px] font-mono font-bold leading-tight">
                      {badgeCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Classic Corner Brand Plaque (Logo hidden during daily work unless showLogoOnScreen enabled) */}
          <div className="hidden xl:flex items-center gap-2 pr-3 border-r border-[#9bb7d8] dark:border-slate-700 shrink-0">
            {state.settings.showLogoOnScreen ? (
              <img
                src={logoSrc}
                alt="الكحلاني"
                className="w-9 h-9 rounded-[3px] object-contain bg-white border border-[#8aaad1] p-0.5"
              />
            ) : (
              <div className="w-8 h-8 rounded-[4px] bg-[#0f3b6f] text-white font-display font-extrabold text-sm flex items-center justify-center shrink-0">
                {(state.settings.companyName || 'ك').trim().slice(0, 1)}
              </div>
            )}
            <div className="leading-tight text-left">
              <div className="text-xs font-display font-extrabold text-[#11396b] dark:text-sky-300">
                الكحلاني ERP
              </div>
              <div dir="ltr" className="text-[10px] font-mono text-[#3a6291] dark:text-slate-400">
                Al-Kahlani System
              </div>
            </div>
          </div>
        </div>

        {/* Row 4: Open MDI Document Tabs Strip */}
        <div className="hidden sm:flex items-end gap-1 px-2.5 pt-1 bg-[#b8cfe9] dark:bg-[#0d1929] border-b border-[#7a9cc4] dark:border-[#29415f] overflow-x-auto">
          {openTabs.map((tabId) => {
            const isTabActive = activeNav === tabId;
            return (
              <div
                key={tabId}
                className={`inline-flex items-center gap-2 px-3 py-1 text-[11px] font-bold rounded-t-[3px] border border-b-0 whitespace-nowrap transition-colors ${
                  isTabActive
                    ? 'bg-[#e8f1fb] dark:bg-[#16283f] border-[#6f93bd] dark:border-[#35547a] text-[#0c2645] dark:text-white -mb-[1px] pb-[5px]'
                    : 'bg-[#cde0f5]/80 dark:bg-[#102033] border-[#8aaad1] dark:border-[#243b57] text-[#284b75] dark:text-slate-400 hover:bg-[#dceaf8] dark:hover:bg-[#152840]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setActiveNav(tabId)}
                  className="cursor-pointer"
                >
                  {NAV_TITLES[tabId].split('(')[0].trim()}
                </button>
                {openTabs.length > 1 && (
                  <button
                    type="button"
                    aria-label={`إغلاق تبويب ${NAV_TITLES[tabId]}`}
                    onClick={() => closeTab(tabId)}
                    className="p-0.5 rounded hover:bg-red-500/20 hover:text-red-700 dark:hover:text-red-300 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </header>

      {/* Main Content Column */}
      <div className="flex-1 min-w-0 flex flex-col">

        {/* Admin News Ticker / Interactive Owner Promo Bar */}
        {state.settings.showTickerBar !== false && currentTicker && (() => {
          const isAd = Boolean(currentTicker.isOwnerAd || currentTicker.level === 'promo');
          const adUrl =
            currentTicker.ctaUrl ||
            buildWhatsAppUrl(
              state.ownerConfig.ownerWhatsApp || state.ownerConfig.ownerPhone,
              `مرحباً ${state.ownerConfig.ownerName}، أرغب بالاستفادة من عرض: ${currentTicker.title || currentTicker.text}${currentTicker.promoCode ? ` (كود: ${currentTicker.promoCode})` : ''}`
            );
          const barClass = isAd
            ? currentTicker.level === 'urgent'
              ? 'bg-gradient-to-l from-rose-700 via-red-800 to-slate-900 border-rose-500/40 text-white'
              : currentTicker.level === 'warning'
                ? 'bg-gradient-to-l from-amber-700 via-orange-700 to-slate-900 border-amber-400/40 text-white'
                : currentTicker.level === 'info'
                  ? 'bg-gradient-to-l from-sky-700 via-brand-700 to-slate-900 border-sky-400/40 text-white'
                  : 'bg-gradient-to-l from-amber-600 via-emerald-700 to-slate-900 border-amber-400/50 text-white'
            : currentTicker.level === 'urgent'
              ? 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-900 text-red-900 dark:text-red-200'
              : currentTicker.level === 'warning'
                ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900 text-amber-950 dark:text-amber-200'
                : 'bg-emerald-50/80 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-950 dark:text-emerald-200';

          return (
            <div
              data-testid="news-ticker-bar"
              className={`px-4 lg:px-6 py-2 text-xs border-b flex flex-wrap items-center justify-between gap-2 no-print ${barClass}`}
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                {currentTicker.level === 'promo' ? (
                  <Sparkles className="w-4 h-4 text-amber-200 shrink-0" />
                ) : (
                  <Megaphone className="w-3.5 h-3.5 shrink-0" />
                )}
                {currentTicker.discountPercent && currentTicker.discountPercent > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-white/20 text-[10px] font-extrabold num shrink-0">
                    خصم {currentTicker.discountPercent}%
                  </span>
                )}
                <span className="font-bold shrink-0">
                  {currentTicker.title
                    ? `${currentTicker.title}:`
                    : currentTicker.level === 'urgent'
                      ? 'عاجل:'
                      : currentTicker.level === 'warning'
                        ? 'تنبيه الإدارة:'
                        : isAd
                          ? 'عرض المنصة:'
                          : 'تعميم:'}
                </span>
                <span className="truncate">{currentTicker.text}</span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {currentTicker.promoCode && (
                  <button
                    type="button"
                    data-testid="ticker-copy-promo-btn"
                    onClick={() => {
                      navigator.clipboard?.writeText(currentTicker.promoCode!).catch(() => {});
                      setCopiedPromoCode(currentTicker.promoCode!);
                      pushToast('success', `تم نسخ كود الخصم: ${currentTicker.promoCode}`);
                      setTimeout(() => setCopiedPromoCode(null), 1500);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-950/45 hover:bg-slate-950/65 border border-white/25 font-mono font-bold text-[11px] cursor-pointer"
                    title="انقر لنسخ كود الخصم"
                  >
                    <Tag className="w-3 h-3 text-amber-300" />
                    <span>{currentTicker.promoCode}</span>
                    {copiedPromoCode === currentTicker.promoCode ? (
                      <Check className="w-3 h-3 text-emerald-300" />
                    ) : (
                      <Copy className="w-3 h-3 opacity-80" />
                    )}
                  </button>
                )}

                {isAd && (
                  <a
                    href={adUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-white text-slate-950 hover:bg-amber-100 font-bold text-[11px]"
                  >
                    <span>{currentTicker.ctaLabel || 'استفد الآن'}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}

                {activeTickers.length > 1 && (
                  <div className="inline-flex items-center gap-0.5">
                    <button
                      type="button"
                      aria-label="الإعلان السابق"
                      onClick={() =>
                        setTickerIdx((i) => (i - 1 + activeTickers.length) % activeTickers.length)
                      }
                      className="p-1 rounded hover:bg-white/15 cursor-pointer"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-[10.5px] num opacity-85">
                      {(tickerIdx % activeTickers.length) + 1}/{activeTickers.length}
                    </span>
                    <button
                      type="button"
                      aria-label="الإعلان التالي"
                      onClick={() => setTickerIdx((i) => (i + 1) % activeTickers.length)}
                      className="p-1 rounded hover:bg-white/15 cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {!isAd && currentUser.role === 'admin' && (
                  <button
                    type="button"
                    onClick={() => jumpToRecord({ nav: 'admin', tab: 'ticker' })}
                    className="text-[11px] font-semibold underline cursor-pointer"
                  >
                    إدارة الشريط
                  </button>
                )}

                <button
                  type="button"
                  aria-label="إخفاء هذا الإعلان مؤقتاً"
                  onClick={() => setDismissedTickerIds((prev) => [...prev, currentTicker.id])}
                  className="p-1 rounded hover:bg-black/15 cursor-pointer opacity-75 hover:opacity-100"
                  title="إخفاء مؤقتاً"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })()}

        {/* Prominent RED Security Alert Banner for HQ Admin: Post-Sync Late Modifications / Deletions */}
        {currentUser.role === 'admin' && pendingLateModAlerts.length > 0 && (
          <div
            role="alert"
            data-testid="late-mod-security-banner"
            className="mx-4 lg:mx-6 mt-4 p-4 rounded-xl bg-red-600 text-white border-2 border-red-800 shadow-lg text-xs space-y-2 no-print"
          >
            {pendingLateModAlerts.slice(0, 2).map((alert) => (
              <div
                key={alert.id}
                className="flex flex-wrap items-center justify-between gap-3 bg-red-700/60 border border-red-400/40 rounded-lg px-3.5 py-2.5"
              >
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <ShieldAlert className="w-5 h-5 text-amber-200 shrink-0 mt-0.5" />
                  <div className="leading-relaxed font-semibold">
                    ⚠️ تنبيه أمني هام: قام فرع ({alert.branchName}){' '}
                    {alert.action === 'deleted_after_sync'
                      ? 'بحذف'
                      : 'بتعديل/تغيير تفاصيل'}{' '}
                    {alert.entityType === 'invoice' ? 'الفاتورة رقم' : 'السند رقم'}{' '}
                    <span className="font-mono bg-red-900/70 px-1.5 py-0.5 rounded text-amber-200">
                      [{alert.docNumber}]
                    </span>{' '}
                    بعد اعتمادها ورفعها سابقاً. الموظف المسؤول:{' '}
                    <span className="underline decoration-amber-300">
                      [{alert.modifiedByUserName}]
                    </span>
                    .
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    jumpToRecord({ nav: 'sync_merge', tab: 'late_alerts', recordId: alert.id })
                  }
                  className="px-3.5 py-1.5 rounded-lg bg-white text-red-700 hover:bg-amber-50 font-bold inline-flex items-center gap-1 cursor-pointer shrink-0 shadow-sm"
                >
                  <span>اضغط هنا للمراجعة</span>
                  <ArrowUpLeft className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
            {pendingLateModAlerts.length > 2 && (
              <div className="text-[11px] text-red-100 flex items-center justify-between px-1">
                <span>
                  يوجد {pendingLateModAlerts.length - 2} تنبيهات إضافية بانتظار المراجعة والاعتماد أو الاسترجاع.
                </span>
                <button
                  type="button"
                  onClick={() => jumpToRecord({ nav: 'sync_merge', tab: 'late_alerts' })}
                  className="underline font-bold cursor-pointer"
                >
                  عرض الكل ({pendingLateModAlerts.length})
                </button>
              </div>
            )}
          </div>
        )}

        {/* Prominent RED Alert Banner for System Admin: Warehouse Stocktake Discrepancies */}
        {currentUser.role === 'admin' && pendingStocktakeAlerts.length > 0 && (
          <div
            role="alert"
            data-testid="stocktake-discrepancy-banner"
            className="mx-4 lg:mx-6 mt-3 p-3.5 rounded-xl bg-red-600 text-white border-2 border-red-800 shadow-lg text-xs space-y-2 no-print"
          >
            {pendingStocktakeAlerts.slice(0, 2).map((stk) => (
              <div
                key={stk.id}
                className="flex flex-wrap items-center justify-between gap-3 bg-red-700/60 border border-red-400/40 rounded-lg px-3.5 py-2"
              >
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <AlertTriangle className="w-5 h-5 text-amber-200 shrink-0 mt-0.5" />
                  <div className="leading-relaxed font-semibold">
                    🚨 تنبيه جرد مخزن عاجل: سجّل{' '}
                    <span className="underline decoration-amber-300">{stk.branchName}</span>{' '}
                    ({stk.warehouseName}) نواقص/زوائد في جرد رقم{' '}
                    <span className="font-mono bg-red-900/70 px-1.5 py-0.5 rounded text-amber-200">
                      {stk.reportNumber}
                    </span>{' '}
                    — عدد الأصناف المتأثرة: <strong className="num">{stk.affectedCount}</strong> (نقص:{' '}
                    {stk.shortageCount} | زيادة: {stk.surplusCount}) · إجمالي القيمة:{' '}
                    <strong className="num">
                      {stk.netVarianceValue >= 0 ? '+' : ''}
                      {formatMoney(stk.netVarianceValue, symbol)}
                    </strong>
                    .
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    jumpToRecord({ nav: 'warehouses', tab: 'stocktake', recordId: stk.id })
                  }
                  className="px-3.5 py-1.5 rounded-lg bg-white text-red-700 hover:bg-amber-50 font-bold inline-flex items-center gap-1 cursor-pointer shrink-0 shadow-sm"
                >
                  <span>فتح الكشف والتصفية</span>
                  <ArrowUpLeft className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
            {pendingStocktakeAlerts.length > 2 && (
              <div className="text-[11px] text-red-100 flex items-center justify-between px-1">
                <span>يوجد {pendingStocktakeAlerts.length - 2} محاضر جرد أخرى بانتظار المراجعة والاعتماد.</span>
                <button
                  type="button"
                  onClick={() => jumpToRecord({ nav: 'warehouses', tab: 'stocktake' })}
                  className="underline font-bold cursor-pointer"
                >
                  عرض الكل ({pendingStocktakeAlerts.length})
                </button>
              </div>
            )}
          </div>
        )}

        {/* Branch User Transparency Banner: Shows exact Before → After edits done by System Admin */}
        {unseenAdminOverrides.length > 0 && (
          <div
            data-testid="admin-override-banner"
            className="mx-4 lg:mx-6 mt-4 p-4 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-xs space-y-2.5 no-print"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-indigo-950 dark:text-indigo-200">
                <ShieldAlert className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>
                  إشعار شفافية: قام مدير النظام بإجراء {unseenAdminOverrides.length}{' '}
                  {unseenAdminOverrides.length === 1 ? 'تعديل' : 'تعديلات'} في فرعك
                </span>
              </div>
              {canViewBranchAuditLog && (
                <button
                  type="button"
                  onClick={() => jumpToRecord({ nav: 'reports', tab: 'audit' })}
                  className="text-indigo-700 dark:text-indigo-300 underline font-semibold cursor-pointer"
                >
                  عرض كامل السجل
                </button>
              )}
            </div>
            <div className="space-y-2">
              {unseenAdminOverrides.slice(0, 2).map((entry) => (
                <div
                  key={entry.id}
                  className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-indigo-200/80 dark:border-indigo-900 flex flex-wrap items-start justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {entry.userName} (مدير النظام) عدّل {entry.entityType}:{' '}
                      <span className="text-indigo-700 dark:text-indigo-300">{entry.entityLabel}</span>
                    </div>
                    {entry.fieldChanges && entry.fieldChanges.length > 0 ? (
                      <div className="flex flex-wrap gap-2 pt-0.5">
                        {entry.fieldChanges.map((fc, idx) => (
                          <span
                            key={idx}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px]"
                          >
                            <span className="text-slate-500">{fc.field}:</span>
                            <span className="line-through text-red-600 dark:text-red-400">{fc.before}</span>
                            <span>←</span>
                            <span className="font-bold text-emerald-700 dark:text-emerald-400">{fc.after}</span>
                          </span>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[11px] text-slate-600 dark:text-slate-300">
                        {entry.oldValue && (
                          <span className="text-red-600 dark:text-red-400">قبل: {entry.oldValue} · </span>
                        )}
                        <span className="text-emerald-700 dark:text-emerald-400">بعد: {entry.newValue}</span>
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {entry.targetNav && (
                      <button
                        type="button"
                        onClick={() =>
                          jumpToRecord({
                            nav: entry.targetNav!,
                            tab: entry.targetTab,
                            recordId: entry.targetRecordId || entry.entityId,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-md font-semibold cursor-pointer"
                      >
                        <span>فتح السجل</span>
                        <ArrowUpLeft className="w-3 h-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => acknowledgeAdminOverride(entry.id)}
                      className="px-2.5 py-1 border border-slate-300 dark:border-slate-700 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      فهمت
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Full-Width Dense Desktop ERP Viewport */}
        <main className="flex-1 p-2 lg:p-3 pb-16 lg:pb-3 w-full max-w-full overflow-x-clip">{children}</main>

        {/* Mobile Quick-Jump Bottom Navigation Bar (Phones / Android APK) */}
        <nav
          aria-label="التنقل السريع للجوال"
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-13 bg-white dark:bg-slate-900 border-t-2 border-[#1b59a3] dark:border-slate-700 grid grid-cols-5 no-print shadow-lg"
        >
          {[
            { id: 'dashboard' as NavSection, label: 'الرئيسية', icon: Home },
            { id: 'sales' as NavSection, label: 'مبيعات', icon: Receipt },
            { id: 'vouchers' as NavSection, label: 'سندات', icon: Wallet },
            { id: 'inventory' as NavSection, label: 'الأصناف', icon: Package },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeNav === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveNav(tab.id)}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#e3effc] dark:bg-slate-800 text-[#1b59a3] dark:text-sky-400'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
          >
            <Menu className="w-4 h-4" />
            <span>القائمة</span>
          </button>
        </nav>

        {/* Classic Dark-Navy Bottom Status Bar (Desktop) */}
        <footer className="hidden lg:flex erp-statusbar h-7 px-3 items-center justify-between gap-3 text-[11px] no-print shrink-0">
          <div className="flex items-center gap-2 min-w-0 truncate">
            <span className="font-bold truncate">مرحباً: {currentUser.fullName}</span>
            <span className="opacity-50">|</span>
            <span className="opacity-90 hidden sm:inline">{getRoleLabel(currentUser.role)}</span>
            <span className="opacity-50 hidden sm:inline">|</span>
            <span className="opacity-90 truncate">{userBranch?.name}</span>
          </div>
          <div className="hidden md:flex items-center gap-2 text-[10px] opacity-85 font-mono">
            <span>F2 جديد</span>
            <span>·</span>
            <span>F5 حفظ</span>
            <span>·</span>
            <span>F7 بحث / سجل</span>
          </div>
          <div className="flex items-center gap-2 font-mono text-[11px] shrink-0" dir="ltr">
            <span>{clockText}</span>
            <span className="opacity-50">|</span>
            <span>{todayIso}</span>
          </div>
        </footer>
      </div>

      {/* System Alerts Modal (Cashbox Deficit, Unclosed Day/Month, Overdue Customers, Low Stock + Owner WhatsApp) */}
      {alertsModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="alerts-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 no-print"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                <div>
                  <h2
                    id="alerts-dialog-title"
                    className="text-base font-display font-bold text-slate-900 dark:text-slate-100"
                  >
                    مركز التنبيهات وكشوفات المالك
                  </h2>
                  <p className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                    <Clock className="w-3 h-3" />
                    <span>
                      مواعيد التنبيه المبرمجة: صباحي {alertSchedule.morningReportTime} · إقفال يومي{' '}
                      {alertSchedule.dailyClosingTime} · شهري يوم {alertSchedule.monthlyClosingDay}
                    </span>
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-testid="alerts-modal-mark-all-read-btn"
                  onClick={() => {
                    markAllNotificationsRead();
                    acknowledgeAlertsBadge();
                  }}
                  className="inline-flex items-center gap-1 h-8 px-2.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-lg cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <CheckCheck className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="hidden sm:inline">تحديد الكل كمقروء</span>
                </button>
                <button
                  type="button"
                  onClick={sendOwnerWhatsAppSummary}
                  className="inline-flex items-center gap-1.5 h-8 px-3 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>إرسال واتساب للمالك</span>
                </button>
                <button
                  type="button"
                  aria-label="إغلاق نافذة التنبيهات"
                  onClick={() => setAlertsModalOpen(false)}
                  className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-6 overflow-y-auto space-y-5">
              {/* Executive Severity Summary Bar */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="p-2.5 rounded-[3px] border border-red-300 bg-red-50 dark:bg-red-950/30 dark:border-red-900">
                  <div className="text-[10px] text-red-700 dark:text-red-300 font-semibold">تنبيهات حرجة</div>
                  <div className="text-base font-extrabold num text-red-800 dark:text-red-200">
                    {cashboxAlerts.filter((c) => c.kind === 'deficit').length +
                      urgentAppNotifications.length +
                      dbHealthErrors.length +
                      (offlineSyncHealth.level === 'critical' ? 1 : 0) +
                      (currentUser.role === 'admin'
                        ? pendingLateModAlerts.length + pendingStocktakeAlerts.length + recentFailedLogins.length
                        : 0)}
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="alerts-card-overdue-customers"
                  onClick={() => {
                    setAlertsModalOpen(false);
                    jumpToRecord({ nav: 'parties', overdueOnly: true });
                  }}
                  className="p-2.5 rounded-[3px] border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-900 text-right hover:border-amber-500 cursor-pointer transition-colors"
                >
                  <div className="text-[10px] text-amber-800 dark:text-amber-300 font-semibold flex items-center justify-between">
                    <span>عملاء متأخرون</span>
                    <ArrowUpLeft className="w-3 h-3 opacity-70" />
                  </div>
                  <div className="text-base font-extrabold num text-amber-900 dark:text-amber-200">
                    {alerts.overdueCustomers.length}
                  </div>
                </button>
                <button
                  type="button"
                  data-testid="alerts-card-low-stock"
                  onClick={() => {
                    setAlertsModalOpen(false);
                    jumpToRecord({ nav: 'inventory', lowStockOnly: true });
                  }}
                  className="p-2.5 rounded-[3px] border border-sky-300 bg-sky-50 dark:bg-sky-950/30 dark:border-sky-900 text-right hover:border-sky-500 cursor-pointer transition-colors"
                >
                  <div className="text-[10px] text-sky-800 dark:text-sky-300 font-semibold flex items-center justify-between">
                    <span>نقص مخزون</span>
                    <ArrowUpLeft className="w-3 h-3 opacity-70" />
                  </div>
                  <div className="text-base font-extrabold num text-sky-900 dark:text-sky-200">
                    {alerts.lowStockItems.length}
                  </div>
                </button>
                <div className="p-2.5 rounded-[3px] border border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 dark:border-emerald-900">
                  <div className="text-[10px] text-emerald-800 dark:text-emerald-300 font-semibold">سلامة القاعدة</div>
                  <div className="text-base font-extrabold num text-emerald-900 dark:text-emerald-200">
                    {dbHealthSnapshot.score}%
                  </div>
                </div>
              </div>

              {/* Instant Operational Notifications (New Customer, Expense Over-Limit, Salary Cap, Admin Branch Edits, Stock Requests) */}
              {visibleAppNotifications.length > 0 && (
                <section className="space-y-2" data-testid="app-notifications-section">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                      <Bell className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                      <span>
                        الإشعارات الفورية الحساسة ({unreadAppNotifications.length} غير مقروءة)
                      </span>
                    </h3>
                    {unreadAppNotifications.length > 0 && (
                      <button
                        type="button"
                        onClick={markAllNotificationsRead}
                        className="erp-btn px-2.5 py-1 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                      >
                        <CheckCheck className="w-3.5 h-3.5 text-emerald-700" />
                        <span>تحديد الكل كمقروء</span>
                      </button>
                    )}
                  </div>
                  <div className="space-y-2 max-h-60 overflow-y-auto pr-0.5">
                    {visibleAppNotifications.slice(0, 20).map((n) => {
                      const boxCls =
                        n.severity === 'urgent'
                          ? 'border-red-400 bg-red-50/90 dark:bg-red-950/40 dark:border-red-800'
                          : n.severity === 'high'
                            ? 'border-orange-300 bg-orange-50/80 dark:bg-orange-950/30 dark:border-orange-900'
                            : n.severity === 'warning'
                              ? 'border-amber-300 bg-amber-50/75 dark:bg-amber-950/30 dark:border-amber-900'
                              : 'border-sky-300 bg-sky-50/75 dark:bg-sky-950/30 dark:border-sky-900';
                      return (
                        <div
                          key={n.id}
                          className={`p-3 rounded-[3px] border flex flex-wrap items-center justify-between gap-2 text-xs ${boxCls} ${
                            n.isRead ? 'opacity-65' : ''
                          }`}
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-slate-100">
                              {!n.isRead && (
                                <span className="w-2 h-2 rounded-full bg-red-600 shrink-0" />
                              )}
                              <span>{n.title}</span>
                              <span className="text-[10px] font-mono text-slate-500 font-normal">
                                {n.createdAt.slice(0, 16).replace('T', ' ')}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-700 dark:text-slate-300">
                              {n.message}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {!n.isRead && (
                              <button
                                type="button"
                                onClick={() => markNotificationRead(n.id)}
                                className="erp-btn px-2 py-1 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                              >
                                <Check className="w-3 h-3 text-emerald-700" />
                                <span>تمت القراءة</span>
                              </button>
                            )}
                            {n.referenceNav && (
                              <button
                                type="button"
                                onClick={() => {
                                  markNotificationRead(n.id);
                                  setAlertsModalOpen(false);
                                  jumpToRecord({
                                    nav: n.referenceNav!,
                                    tab:
                                      n.category === 'stock_request' || n.category === 'stock_shortage'
                                        ? 'requests'
                                        : undefined,
                                    branchId:
                                      n.branchId && n.branchId !== 'all' ? n.branchId : undefined,
                                    recordId: n.referenceId,
                                  });
                                }}
                                className="erp-btn px-2.5 py-1 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                              >
                                <span>فتح</span>
                                <ArrowUpLeft className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Security, Backup, Subscription & Branch Integrity Alerts */}
              {(expiringSubInfo || alerts.pendingTransfersCount > 0 || pendingBranchApprovalsCount > 0 || dbHealthErrors.length > 0 || pendingSyncOutboxCount > 0 || offlineSyncHealth.level !== 'ok' || staleBackupIssue || (currentUser.role === 'admin' && (recentFailedLogins.length > 0 || pendingLateModAlerts.length > 0 || pendingStocktakeAlerts.length > 0))) && (
                <section className="space-y-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <Database className="w-4 h-4 text-[#1b59a3]" />
                    <span>تنبيهات الأمان والمزامنة والفروع</span>
                  </h3>
                  {expiringSubInfo && (
                    <div
                      className={`p-3 rounded-[3px] border flex items-center justify-between gap-3 text-xs ${
                        expiringSubInfo.daysLeft < 0
                          ? 'border-red-300 bg-red-50 dark:bg-red-950/30 dark:border-red-900'
                          : 'border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-900'
                      }`}
                    >
                      <div>
                        <div className="font-bold text-red-900 dark:text-red-200">
                          {expiringSubInfo.daysLeft < 0
                            ? `⛔ انتهى اشتراك المتجر (${expiringSubInfo.sub.officeName})`
                            : `⏳ تنبيه قرب انتهاء الاشتراك: متبقٍ ${expiringSubInfo.daysLeft} يوم`}
                        </div>
                        <div className="text-[11px] text-slate-700 dark:text-slate-300 mt-0.5">
                          تاريخ الانتهاء: <span className="font-mono">{expiringSubInfo.sub.endDate}</span> — يرجى التواصل مع مزود الخدمة لتجديد الاشتراك.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setAlertsModalOpen(false);
                          jumpToRecord({ nav: 'subscriptions' });
                        }}
                        className="erp-btn px-2.5 py-1.5 font-bold shrink-0 cursor-pointer"
                      >
                        الاشتراك
                      </button>
                    </div>
                  )}
                  {(alerts.pendingTransfersCount > 0 || pendingBranchApprovalsCount > 0) && (
                    <div className="p-3 rounded-[3px] border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-900 flex items-center justify-between gap-3 text-xs">
                      <div>
                        <div className="font-bold text-amber-900 dark:text-amber-200">
                          📦 تحويلات وموافقات فروع معلّقة ({alerts.pendingTransfersCount + pendingBranchApprovalsCount})
                        </div>
                        <div className="text-[11px] text-slate-700 dark:text-slate-300 mt-0.5">
                          {alerts.pendingTransfersCount > 0 ? `${alerts.pendingTransfersCount} تحويل مخزني بانتظار الاستلام` : ''}
                          {alerts.pendingTransfersCount > 0 && pendingBranchApprovalsCount > 0 ? ' · ' : ''}
                          {pendingBranchApprovalsCount > 0 ? `${pendingBranchApprovalsCount} طلب موافقة فرع` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setAlertsModalOpen(false);
                          jumpToRecord({ nav: 'transfers' });
                        }}
                        className="erp-btn px-2.5 py-1.5 font-bold shrink-0 cursor-pointer"
                      >
                        مراجعة التحويلات
                      </button>
                    </div>
                  )}
                  {offlineSyncHealth.level !== 'ok' && (
                    <div
                      className={`p-3 rounded-[3px] border flex items-center justify-between gap-3 text-xs ${
                        offlineSyncHealth.level === 'critical'
                          ? 'border-red-300 bg-red-50 dark:bg-red-950/30 dark:border-red-900'
                          : 'border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-900'
                      }`}
                    >
                      <div>
                        <div
                          className={`font-bold ${
                            offlineSyncHealth.level === 'critical'
                              ? 'text-red-900 dark:text-red-200'
                              : 'text-amber-900 dark:text-amber-200'
                          }`}
                        >
                          {offlineSyncHealth.title}
                        </div>
                        <div className="text-[11px] text-slate-700 dark:text-slate-300 mt-0.5">
                          {offlineSyncHealth.message}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setAlertsModalOpen(false);
                          jumpToRecord({ nav: 'sync_merge', tab: 'cloud_sync' });
                        }}
                        className="erp-btn px-2.5 py-1.5 font-bold shrink-0 cursor-pointer"
                      >
                        فتح المزامنة
                      </button>
                    </div>
                  )}
                  {pendingSyncOutboxCount > 0 && (
                    <div className="p-3 rounded-[3px] border border-blue-300 bg-blue-50 dark:bg-blue-950/30 dark:border-blue-900 flex items-center justify-between gap-3 text-xs">
                      <div>
                        <div className="font-bold text-blue-900 dark:text-blue-200">
                          🔄 طابور المزامنة السحابية ({pendingSyncOutboxCount} عملية بانتظار الرفع)
                        </div>
                        <div className="text-[11px] text-blue-700 dark:text-blue-300 mt-0.5">
                          توجد سجلات محفوظة محلياً سيتم رفعها تلقائياً للسحابة عند الاتصال بالإنترنت.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setAlertsModalOpen(false);
                          jumpToRecord({ nav: 'sync_merge' });
                        }}
                        className="erp-btn px-2.5 py-1.5 font-bold shrink-0 cursor-pointer"
                      >
                        فتح المزامنة
                      </button>
                    </div>
                  )}
                  {currentUser.role === 'admin' && pendingStocktakeAlerts.map((stk) => (
                    <div
                      key={stk.id}
                      className="p-3 rounded-[3px] border border-red-400 bg-red-50 dark:bg-red-950/30 dark:border-red-900 flex items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <div className="font-bold text-red-800 dark:text-red-200">
                          🚨 {stk.branchName} سجّل نواقص/زوائد في جرد رقم {stk.reportNumber}
                        </div>
                        <div className="text-[11px] text-red-700 dark:text-red-300 mt-0.5 num">
                          الأصناف المتأثرة: {stk.affectedCount} (نقص {stk.shortageCount} / زيادة {stk.surplusCount}) · صافي الفارق: {stk.netVarianceValue >= 0 ? '+' : ''}{formatMoney(stk.netVarianceValue, symbol)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setAlertsModalOpen(false);
                          jumpToRecord({ nav: 'warehouses', tab: 'stocktake', recordId: stk.id });
                        }}
                        className="erp-btn px-2.5 py-1.5 font-bold shrink-0 cursor-pointer"
                      >
                        فتح الكشف
                      </button>
                    </div>
                  ))}
                  {currentUser.role === 'admin' && pendingLateModAlerts.length > 0 && (
                    <div className="p-3 rounded-[3px] border border-red-300 bg-red-50 dark:bg-red-950/30 dark:border-red-900 flex items-center justify-between gap-3 text-xs">
                      <div>
                        <div className="font-bold text-red-800 dark:text-red-200">
                          🚨 تعديلات أو حذف متأخر بعد المزامنة ({pendingLateModAlerts.length})
                        </div>
                        <div className="text-[11px] text-red-700 dark:text-red-300 mt-0.5">
                          فواتير أو سندات فروع عُدّلت أو حُذفت بعد دمجها وتحتاج مراجعة المدير.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setAlertsModalOpen(false);
                          jumpToRecord({ nav: 'sync_merge', tab: 'late_alerts' });
                        }}
                        className="erp-btn px-2.5 py-1.5 font-bold shrink-0 cursor-pointer"
                      >
                        مراجعة الآن
                      </button>
                    </div>
                  )}
                  {currentUser.role === 'admin' && recentFailedLogins.length > 0 && (
                    <div className="p-3 rounded-[3px] border border-red-300 bg-red-50/80 dark:bg-red-950/30 dark:border-red-900 flex items-center justify-between gap-3 text-xs">
                      <div>
                        <div className="font-bold text-red-800 dark:text-red-200">
                          🔐 محاولات تسجيل دخول فاشلة ({recentFailedLogins.length})
                        </div>
                        <div className="text-[11px] text-slate-700 dark:text-slate-300 mt-0.5">
                          آخر محاولة: {recentFailedLogins[0].entityLabel} — {recentFailedLogins[0].timestamp.slice(0, 16).replace('T', ' ')}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setAlertsModalOpen(false);
                          jumpToRecord({ nav: 'reports', tab: 'audit' });
                        }}
                        className="erp-btn px-2.5 py-1.5 font-bold shrink-0 cursor-pointer"
                      >
                        سجل الدخول
                      </button>
                    </div>
                  )}
                  {dbHealthErrors.map((err) => (
                    <div
                      key={err.id}
                      className="p-3 rounded-[3px] border border-red-300 bg-red-50/80 dark:bg-red-950/30 dark:border-red-900 flex items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <div className="font-bold text-red-800 dark:text-red-200">⚠️ {err.title}</div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">{err.detail}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setAlertsModalOpen(false);
                          jumpToRecord({ nav: 'sync_merge', tab: 'google_drive' });
                        }}
                        className="erp-btn px-2.5 py-1.5 font-bold shrink-0 cursor-pointer"
                      >
                        إصلاح تلقائي
                      </button>
                    </div>
                  ))}
                  {staleBackupIssue && (
                    <div className="p-3 rounded-[3px] border border-amber-300 bg-amber-50/80 dark:bg-amber-950/30 dark:border-amber-900 flex items-center justify-between gap-3 text-xs">
                      <div>
                        <div className="font-bold text-amber-900 dark:text-amber-200">💾 {staleBackupIssue.title}</div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">{staleBackupIssue.detail}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setAlertsModalOpen(false);
                          jumpToRecord({ nav: 'sync_merge', tab: 'google_drive' });
                        }}
                        className="erp-btn px-2.5 py-1.5 font-bold shrink-0 cursor-pointer"
                      >
                        نسخ الآن
                      </button>
                    </div>
                  )}
                </section>
              )}

              {/* Cashbox Deficit & Unclosed Alerts (Clickable Corner Jump directly to branch Cashbox Ledger) */}
              <section>
                <div className="flex items-center justify-between mb-2.5">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    تنبيهات الصناديق — العجز وعدم التصفير ({cashboxAlerts.length})
                  </h3>
                  <span className="text-[11px] text-slate-500">
                    اضغط في الركن للانتقال مباشرة لسجل صندوق الفرع
                  </span>
                </div>
                {cashboxAlerts.length === 0 ? (
                  <p className="text-xs text-emerald-700 dark:text-emerald-400 py-3 border border-emerald-200 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/20 rounded-lg text-center">
                    جميع الصناديق مطابقة ومقفلة بشكل سليم.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {cashboxAlerts.map((ca) => (
                      <div
                        key={ca.id}
                        className={`p-3 rounded-lg border flex items-center justify-between gap-3 text-xs ${
                          ca.kind === 'deficit'
                            ? 'bg-red-50/80 dark:bg-red-950/30 border-red-200 dark:border-red-900'
                            : 'bg-amber-50/70 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900'
                        }`}
                      >
                        <div>
                          <div className="font-bold text-slate-900 dark:text-slate-100">
                            {ca.kind === 'deficit' ? '🚨 عجز صندوق: ' : '⚠️ غير مصفّر: '}
                            {ca.cashbox.name}
                          </div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                            {ca.message} · الدفتري:{' '}
                            <strong className="num">{formatMoney(ca.expectedBalance, symbol)}</strong>
                            {ca.kind === 'deficit' && (
                              <>
                                {' '}
                                | الفعلي:{' '}
                                <strong className="num">{formatMoney(ca.countedBalance, symbol)}</strong>
                              </>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setAlertsModalOpen(false);
                            jumpToRecord({
                              nav: 'accounting',
                              branchId: ca.cashbox.branchId,
                              tab: 'cashboxes',
                              recordId: ca.cashbox.id,
                            });
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-brand-600 text-slate-800 dark:text-slate-100 rounded-lg font-semibold shrink-0 cursor-pointer"
                        >
                          <span>سجل الصندوق</span>
                          <ArrowUpLeft className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Smart Duplicate Alerts */}
              <section>
                <div className="flex items-center justify-between mb-2.5">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    تنبيهات التكرار الذكية — فواتير / حسابات / عملاء ({duplicateAlerts.length})
                  </h3>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    فحص تلقائي لمنع الازدواجية
                  </span>
                </div>
                {duplicateAlerts.length === 0 ? (
                  <p className="text-xs text-emerald-700 dark:text-emerald-400 py-2.5 border border-emerald-200 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/20 rounded-lg text-center">
                    لا توجد فواتير أو حسابات أو عملاء مكررون.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {duplicateAlerts.map((dup) => (
                      <div
                        key={dup.id}
                        className={`p-3 rounded-lg border flex items-center justify-between gap-3 text-xs ${
                          dup.severity === 'critical'
                            ? 'bg-red-50/70 dark:bg-red-950/30 border-red-200 dark:border-red-900'
                            : 'bg-purple-50/70 dark:bg-purple-950/30 border-purple-200 dark:border-purple-900'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 dark:text-slate-100">
                            {dup.title}
                          </div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                            {dup.detail} · {dup.branchName}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setAlertsModalOpen(false);
                            jumpToRecord({
                              nav: dup.targetNav,
                              tab: dup.targetTab,
                              recordId: dup.targetRecordId,
                              branchId: dup.branchId || undefined,
                            });
                          }}
                          className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-[11px] font-semibold text-slate-800 dark:text-slate-100 hover:border-brand-600 cursor-pointer"
                        >
                          <span>فتح</span>
                          <ArrowUpLeft className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Overdue Customers */}
              <section>
                <div className="flex items-center justify-between mb-2.5">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    عملاء تجاوزوا فترة السماح ({alerts.overdueCustomers.length})
                  </h3>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    فترة التنبيه: {state.settings.defaultGraceAlertDays} يوماً
                  </span>
                </div>
                {alerts.overdueCustomers.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-3 border border-slate-200 dark:border-slate-800 rounded-lg text-center">
                    جميع العملاء ملتزمون بفترة السماح حالياً.
                  </p>
                ) : (
                  <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="text-right py-2 px-3 font-medium">العميل</th>
                          <th className="text-right py-2 px-3 font-medium">الاستحقاق والتأخير</th>
                          <th className="text-left py-2 px-3 font-medium">الرصيد المستحق</th>
                          <th className="text-center py-2 px-3 font-medium w-20">فتح</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {alerts.overdueCustomers.map(({ customer, daysSincePayment, overdueDays, dueDate }) => (
                          <tr key={customer.id}>
                            <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-slate-100">
                              {customer.name}
                            </td>
                            <td className="py-2.5 px-3 text-red-700 dark:text-red-400 num">
                              <div className="font-bold">
                                {overdueDays > 0
                                  ? `متأخر ${overdueDays} يوم`
                                  : daysSincePayment === null
                                    ? 'لا يوجد سداد'
                                    : `قبل ${daysSincePayment} يوماً`}
                              </div>
                              <div className="text-[10.5px] text-slate-500">
                                {dueDate ? `استحقاق: ${dueDate}` : customer.lastPaymentDate ? `آخر سداد: ${customer.lastPaymentDate}` : '—'}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-left font-semibold num text-slate-900 dark:text-slate-100">
                              {formatMoney(customer.balance, symbol)}
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              <button
                                type="button"
                                onClick={() => {
                                  setAlertsModalOpen(false);
                                  jumpToRecord({
                                    nav: 'parties',
                                    branchId: customer.branchId,
                                    recordId: customer.id,
                                  });
                                }}
                                className="inline-flex items-center gap-0.5 text-brand-700 dark:text-emerald-400 hover:underline font-semibold cursor-pointer"
                              >
                                <span>عرض</span>
                                <ArrowUpLeft className="w-3 h-3" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* Low Stock Items */}
              <section>
                <div className="flex items-center justify-between mb-2.5">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    أصناف شارفت على النفاد ({alerts.lowStockItems.length})
                  </h3>
                  {alerts.lowStockItems.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setAlertsModalOpen(false);
                        jumpToRecord({ nav: 'inventory', lowStockOnly: true });
                      }}
                      className="text-xs font-semibold text-brand-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>عرض الكل في الأصناف</span>
                      <ArrowUpLeft className="w-3 h-3" />
                    </button>
                  )}
                </div>
                {alerts.lowStockItems.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-3 border border-slate-200 dark:border-slate-800 rounded-lg text-center">
                    مستويات المخزون سليمة لجميع الأصناف.
                  </p>
                ) : (
                  <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="text-right py-2 px-3 font-medium">الصنف</th>
                          <th className="text-left py-2 px-3 font-medium">حد الطلب</th>
                          <th className="text-left py-2 px-3 font-medium">المتوفر حالياً</th>
                          <th className="text-center py-2 px-3 font-medium w-20">فتح</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {alerts.lowStockItems.map(({ item, totalStock }) => (
                          <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                            <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-slate-100">
                              {item.name}{' '}
                              <span className="text-slate-400 font-normal">· {item.unit}</span>
                            </td>
                            <td className="py-2.5 px-3 text-left num text-slate-600 dark:text-slate-400">
                              {item.reorderLevel}
                            </td>
                            <td className="py-2.5 px-3 text-left font-semibold num text-amber-700 dark:text-amber-400">
                              {totalStock}
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              <button
                                type="button"
                                onClick={() => {
                                  setAlertsModalOpen(false);
                                  jumpToRecord({
                                    nav: 'inventory',
                                    branchId: item.branchId,
                                    lowStockOnly: true,
                                    recordId: item.id,
                                  });
                                }}
                                className="inline-flex items-center gap-0.5 text-brand-700 dark:text-emerald-400 hover:underline font-semibold cursor-pointer"
                              >
                                <span>عرض</span>
                                <ArrowUpLeft className="w-3 h-3" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>

            <div className="px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setAlertsModalOpen(false);
                    setActiveNav('settings');
                  }}
                  className="text-brand-600 dark:text-emerald-400 hover:underline font-medium cursor-pointer"
                >
                  تعديل أوقات التنبيه والواتساب
                </button>
                <span className="text-slate-300 dark:text-slate-700">·</span>
                <button
                  type="button"
                  onClick={() => {
                    setAlertsModalOpen(false);
                    setActiveNav('vouchers');
                  }}
                  className="text-brand-600 dark:text-emerald-400 hover:underline font-medium cursor-pointer"
                >
                  تسجيل سند قبض
                </button>
              </div>
              <button
                type="button"
                onClick={() => setAlertsModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold bg-brand-600 hover:bg-brand-700 text-white rounded-lg cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notifications */}
      {toasts.length > 0 && (
        <div className="fixed bottom-16 lg:bottom-9 left-4 right-4 sm:right-auto z-50 space-y-2 sm:max-w-sm sm:w-full no-print">
          {toasts.map((t) => {
            const color =
              t.kind === 'success'
                ? 'bg-emerald-900 text-white border-emerald-700'
                : t.kind === 'error'
                ? 'bg-red-900 text-white border-red-700'
                : t.kind === 'warning'
                ? 'bg-amber-900 text-white border-amber-700'
                : 'bg-slate-900 text-white border-slate-700';
            return (
              <div
                key={t.id}
                role="status"
                className={`px-4 py-3 rounded-lg border text-xs flex items-center justify-between gap-3 shadow-lg ${color}`}
              >
                <span>{t.text}</span>
                <button
                  type="button"
                  aria-label="إغلاق الإشعار"
                  onClick={() => dismissToast(t.id)}
                  className="opacity-75 hover:opacity-100 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      <GlobalSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
      <VisualUserManualModal open={manualOpen} onClose={() => setManualOpen(false)} />
      <QuickMenuModal open={quickMenuOpen} onClose={() => setQuickMenuOpen(false)} />
    </div>
  );
}
