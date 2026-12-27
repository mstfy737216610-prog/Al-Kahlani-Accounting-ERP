import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Bell,
  Building2,
  Home,
  LogOut,
  Menu,
  Moon,
  ReceiptText,
  Search,
  Sun,
  TrendingUp,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { ERP_NAV_GROUPS, ERP_NAV_TITLES } from '../config/navigation';
import { getUserAccessibleBranchIds } from '../utils/rbacNumbering';
import { hasPermission } from '../utils/erpHelpers';
import { GlobalSearchModal } from '../components/GlobalSearchModal';
import { QuickMenuModal } from '../components/ui/QuickMenuModal';
import type { NavSection } from '../types/accounting';

export interface MobileLayoutProps {
  children: React.ReactNode;
}

export function MobileLayout({ children }: MobileLayoutProps) {
  const {
    state,
    currentUser,
    activeNav,
    setActiveNav,
    activeBranchId,
    setActiveBranchId,
    updateSettings,
    logout,
    toasts,
    dismissToast,
  } = useStore();
  const isDark = state.settings.theme === 'dark';
  const toggleTheme = () => updateSettings({ theme: isDark ? 'light' : 'dark' });

  const [menuOpen, setMenuOpen] = useState(false);
  const [branchSheetOpen, setBranchSheetOpen] = useState(false);
  const [menuSearch, setMenuSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [quickMenuOpen, setQuickMenuOpen] = useState(false);
  const navHistoryRef = useRef<NavSection[]>([]);
  const prevNavRef = useRef<NavSection>(activeNav);

  useEffect(() => {
    if (prevNavRef.current !== activeNav) {
      navHistoryRef.current = [...navHistoryRef.current.slice(-15), prevNavRef.current];
      prevNavRef.current = activeNav;
    }
  }, [activeNav]);

  useEffect(() => {
    if (!menuOpen && !branchSheetOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setBranchSheetOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [menuOpen, branchSheetOpen]);

  const handleGoBack = () => {
    const prev = navHistoryRef.current.pop();
    if (prev && prev !== activeNav) {
      prevNavRef.current = prev;
      setActiveNav(prev);
    } else {
      prevNavRef.current = 'dashboard';
      setActiveNav('dashboard');
    }
  };

  const isAdmin = currentUser?.role === 'admin';

  const accessibleBranches = useMemo(() => {
    if (!currentUser) return [];
    if (isAdmin) return state.branches;
    const ids = new Set(getUserAccessibleBranchIds(currentUser, state.branches));
    return state.branches.filter((b) => ids.has(b.id));
  }, [currentUser, isAdmin, state.branches]);

  const activeBranchName =
    activeBranchId === 'all'
      ? 'كل الفروع'
      : state.branches.find((b) => b.id === activeBranchId)?.name || 'الفرع';

  const filteredGroups = useMemo(() => {
    const q = menuSearch.trim().toLowerCase();
    return ERP_NAV_GROUPS.map((grp) => ({
      ...grp,
      items: grp.items.filter((item) => {
        if (item.adminOnly && !isAdmin && !hasPermission(currentUser, 'canManageSettings')) {
          return false;
        }
        if (!q) return true;
        return item.label.toLowerCase().includes(q) || grp.title.toLowerCase().includes(q);
      }),
    })).filter((grp) => grp.items.length > 0);
  }, [menuSearch, isAdmin, currentUser]);

  const unreadAlertsCount = useMemo(
    () => (state.appNotifications || []).filter((n) => !n.isRead).length,
    [state.appNotifications]
  );

  const navigate = (target: NavSection) => {
    setActiveNav(target);
    setMenuOpen(false);
  };

  const tabs: Array<{
    id: NavSection | 'menu';
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'dashboard', label: 'الرئيسية', icon: Home },
    { id: 'sales', label: 'مبيعات', icon: TrendingUp },
    { id: 'vouchers', label: 'سندات', icon: ReceiptText },
    { id: 'parties', label: 'عملاء', icon: Users },
    { id: 'menu', label: 'القائمة', icon: Menu },
  ];

  return (
    <div
      dir="rtl"
      className="min-h-screen w-full overflow-x-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col"
    >
      {/* Compact 52px Sticky Top Bar */}
      <header className="no-print h-[52px] sticky top-0 z-30 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-2 flex items-center justify-between gap-1">
        <div className="min-w-0 flex-1 flex items-center gap-1">
          {activeNav !== 'dashboard' && (
            <button
              type="button"
              onClick={handleGoBack}
              aria-label="رجوع"
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
            >
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
          <h1 className="text-[13px] font-bold text-slate-900 dark:text-slate-100 truncate">
            {ERP_NAV_TITLES[activeNav] || 'الكحلاني'}
          </h1>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            data-testid="mobile-quick-menu-btn"
            onClick={() => setQuickMenuOpen(true)}
            aria-label="القائمة السريعة"
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer"
          >
            <Zap className="w-4 h-4" />
          </button>

          <button
            type="button"
            data-testid="mobile-quick-search-btn"
            onClick={() => setSearchOpen(true)}
            aria-label="بحث سريع"
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Search className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setBranchSheetOpen(true)}
            className="inline-flex items-center gap-1 px-2 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-[10.5px] font-semibold text-slate-700 dark:text-slate-200 max-w-[84px] cursor-pointer"
          >
            <Building2 className="w-3 h-3 shrink-0 text-slate-500" />
            <span className="truncate">{activeBranchName}</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('alerts_center')}
            aria-label="التنبيهات"
            className="relative inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Bell className="w-4 h-4" />
            {unreadAlertsCount > 0 && (
              <span className="absolute top-0.5 left-0.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-rose-600 text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                {unreadAlertsCount > 9 ? '9+' : unreadAlertsCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label="تبديل المظهر"
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Main Scrollable Area */}
      <main className="flex-1 w-full px-3 pt-3 pb-20 overflow-x-hidden">
        {children}
      </main>

      {/* Bottom 5-Tab Bar (60px) */}
      <nav className="no-print fixed bottom-0 inset-x-0 z-30 h-[60px] bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 grid grid-cols-5">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isMenu = tab.id === 'menu';
          const isActive = isMenu ? menuOpen : activeNav === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              data-mobile-tab={tab.id}
              onClick={() => (isMenu ? setMenuOpen(true) : navigate(tab.id as NavSection))}
              className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] cursor-pointer transition-colors ${
                isActive
                  ? 'text-blue-700 dark:text-blue-400 font-bold'
                  : 'text-slate-500 dark:text-slate-400 font-medium'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] leading-tight whitespace-nowrap">{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Slide-Up Full Menu Bottom Sheet */}
      {menuOpen && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-950/50 flex items-end"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMenuOpen(false);
          }}
        >
          <div className="w-full max-h-[85vh] bg-white dark:bg-slate-900 rounded-t-2xl border-t border-slate-200 dark:border-slate-800 flex flex-col">
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
              <div>
                <p className="text-sm font-bold text-slate-900 dark:text-slate-100">جميع الأقسام</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {currentUser?.fullName} · نسخة الهاتف
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                className="w-10 h-10 rounded-lg inline-flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={menuSearch}
                  onChange={(e) => setMenuSearch(e.target.value)}
                  placeholder="ابحث عن شاشة أو قسم..."
                  className="w-full pr-9 pl-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg min-h-[42px]"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4">
              {filteredGroups.map((grp) => (
                <div key={grp.id} className="space-y-1.5">
                  <p className="text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                    {grp.title}
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {grp.items.map((item) => {
                      const Icon = item.icon;
                      const active = activeNav === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => navigate(item.id)}
                          className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border text-right min-h-[48px] cursor-pointer ${
                            active
                              ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-300 dark:border-blue-700 text-blue-800 dark:text-blue-200 font-bold'
                              : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 font-medium'
                          }`}
                        >
                          <Icon className="w-4 h-4 shrink-0" />
                          <span className="text-xs leading-tight line-clamp-2">
                            {item.shortLabel || item.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <div className="p-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  logout();
                }}
                className="w-full inline-flex items-center justify-center gap-2 h-11 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-xs font-bold cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                تسجيل الخروج
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Branch Switcher Sheet */}
      {branchSheetOpen && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-950/50 flex items-end"
          onClick={(e) => {
            if (e.target === e.currentTarget) setBranchSheetOpen(false);
          }}
        >
          <div className="w-full bg-white dark:bg-slate-900 rounded-t-2xl border-t border-slate-200 dark:border-slate-800 p-4 space-y-2 max-h-[65vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100">اختيار الفرع</p>
              <button
                type="button"
                onClick={() => setBranchSheetOpen(false)}
                className="w-9 h-9 rounded-lg inline-flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  setActiveBranchId('all');
                  setBranchSheetOpen(false);
                }}
                className={`w-full text-right px-3.5 py-3 rounded-xl text-sm font-semibold min-h-[46px] cursor-pointer ${
                  activeBranchId === 'all'
                    ? 'bg-blue-700 text-white'
                    : 'bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200'
                }`}
              >
                جميع الفروع
              </button>
            )}
            {accessibleBranches.map((br) => (
              <button
                key={br.id}
                type="button"
                onClick={() => {
                  setActiveBranchId(br.id);
                  setBranchSheetOpen(false);
                }}
                className={`w-full text-right px-3.5 py-3 rounded-xl text-sm font-semibold min-h-[46px] cursor-pointer ${
                  activeBranchId === br.id
                    ? 'bg-blue-700 text-white'
                    : 'bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200'
                }`}
              >
                {br.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Compact Mobile Toast Stack */}
      {toasts.length > 0 && (
        <div className="no-print fixed bottom-[68px] inset-x-3 z-50 flex flex-col gap-1.5">
          {toasts.map((t) => {
            const tone =
              t.kind === 'error'
                ? 'bg-rose-50 dark:bg-rose-950 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                : t.kind === 'warning'
                  ? 'bg-amber-50 dark:bg-amber-950 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
                  : t.kind === 'success'
                    ? 'bg-emerald-50 dark:bg-emerald-950 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100';
            return (
              <div
                key={t.id}
                className={`border rounded-xl px-3 py-2 text-xs font-medium flex items-center justify-between gap-2 shadow-sm ${tone}`}
              >
                <span>{t.text}</span>
                <button
                  type="button"
                  onClick={() => dismissToast(t.id)}
                  className="shrink-0 p-1 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
      <GlobalSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
      <QuickMenuModal open={quickMenuOpen} onClose={() => setQuickMenuOpen(false)} />
    </div>
  );
}
