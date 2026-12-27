import React, { useMemo, useState } from 'react';
import {
  Bell,
  Building2,
  LogOut,
  Moon,
  Plus,
  Search,
  Sun,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { ERP_NAV_GROUPS, ERP_NAV_TITLES } from '../config/navigation';
import { getUserAccessibleBranchIds } from '../utils/rbacNumbering';
import { hasPermission } from '../utils/erpHelpers';
import { DEFAULT_BRAND_LOGO } from '../assets/brandLogo';
import type { NavSection } from '../types/accounting';

export interface DesktopLayoutProps {
  children: React.ReactNode;
}

export function DesktopLayout({ children }: DesktopLayoutProps) {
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

  const [navSearch, setNavSearch] = useState('');

  const isAdmin = currentUser?.role === 'admin';

  const accessibleBranches = useMemo(() => {
    if (!currentUser) return [];
    if (isAdmin) return state.branches;
    const ids = new Set(getUserAccessibleBranchIds(currentUser, state.branches));
    return state.branches.filter((b) => ids.has(b.id));
  }, [currentUser, isAdmin, state.branches]);

  const filteredGroups = useMemo(() => {
    const q = navSearch.trim().toLowerCase();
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
  }, [navSearch, isAdmin, currentUser]);

  const activeTitle = ERP_NAV_TITLES[activeNav] || state.settings.companyName || 'نظام الكحلاني';
  const unreadAlertsCount = useMemo(
    () => (state.appNotifications || []).filter((n) => !n.isRead).length,
    [state.appNotifications]
  );
  const logoSrc = state.settings.companyLogoDataUrl || DEFAULT_BRAND_LOGO;

  const quickNav = (target: NavSection) => setActiveNav(target);

  return (
    <div
      dir="rtl"
      className="erp-desktop-shell min-h-screen w-full flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
    >
      {/* Fixed Right Sidebar (256px) */}
      <aside className="no-print w-64 shrink-0 bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 flex flex-col h-screen sticky top-0">
        {/* Brand Header */}
        <div className="px-4 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center gap-3">
          <img
            src={logoSrc}
            alt={state.settings.companyName || 'الكحلاني'}
            className="w-9 h-9 rounded-lg object-contain border border-slate-200 dark:border-slate-700 bg-white shrink-0"
          />
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
              {state.settings.companyName || 'الكحلاني للمحاسبة'}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              نسخة الكمبيوتر
            </p>
          </div>
        </div>

        {/* Quick Menu Filter */}
        <div className="px-3 pt-3 pb-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={navSearch}
              onChange={(e) => setNavSearch(e.target.value)}
              placeholder="ابحث في الأقسام..."
              className="w-full pr-8 pl-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/25"
            />
          </div>
        </div>

        {/* 10 Canonical Departments */}
        <nav className="flex-1 overflow-y-auto px-3 pb-3 space-y-2.5">
          {filteredGroups.map((group) => (
            <div key={group.id} className="space-y-0.5">
              <p className="px-2.5 pb-0.5 text-[10.5px] font-semibold text-slate-400 dark:text-slate-500">
                {group.title}
              </p>
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeNav === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-nav={item.id}
                    onClick={() => quickNav(item.id)}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-semibold'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 font-medium'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        active ? 'text-blue-700 dark:text-blue-400' : 'text-slate-400 dark:text-slate-500'
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        {/* User Footer */}
        <div className="p-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
              {currentUser?.fullName || 'مستخدم'}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {isAdmin ? 'مدير عام' : currentUser?.role === 'trusted' ? 'موظف موثوق' : 'موظف'}
            </p>
          </div>
          <button
            type="button"
            onClick={logout}
            title="تسجيل الخروج"
            className="p-2 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Single-Row Top Header */}
        <header className="no-print h-16 px-6 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="min-w-0">
            <h1 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
              {activeTitle}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Branch Selector */}
            <div className="inline-flex items-center gap-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 h-9 max-w-[210px]">
              <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <select
                value={activeBranchId}
                onChange={(e) => setActiveBranchId(e.target.value)}
                aria-label="اختيار الفرع"
                className="bg-transparent text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none cursor-pointer pl-1 truncate"
              >
                {isAdmin && <option value="all">جميع الفروع</option>}
                {accessibleBranches.map((br) => (
                  <option key={br.id} value={br.id}>
                    {br.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Quick Sale Button */}
            <button
              type="button"
              onClick={() => quickNav('sales')}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>فاتورة بيع</span>
            </button>

            {/* Alerts */}
            <button
              type="button"
              onClick={() => quickNav('alerts_center')}
              title="مركز التنبيهات"
              className="relative inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Bell className="w-4 h-4" />
              {unreadAlertsCount > 0 && (
                <span className="absolute -top-1 -left-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {unreadAlertsCount > 99 ? '99+' : unreadAlertsCount}
                </span>
              )}
            </button>

            {/* Theme Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              title={isDark ? 'الوضع النهاري' : 'الوضع الليلي'}
              className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Main Workspace Canvas */}
        <main className="flex-1 p-5 lg:p-6 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Toast Stack */}
      {toasts.length > 0 && (
        <div className="no-print fixed bottom-5 left-5 z-50 flex flex-col gap-2 max-w-sm w-full">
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
                className={`border rounded-xl px-3.5 py-2.5 text-xs font-medium flex items-start justify-between gap-2 shadow-sm ${tone}`}
              >
                <span>{t.text}</span>
                <button
                  type="button"
                  onClick={() => dismissToast(t.id)}
                  className="opacity-70 hover:opacity-100 cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
