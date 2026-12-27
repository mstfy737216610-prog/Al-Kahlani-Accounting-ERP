import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Banknote,
  BarChart3,
  BellRing,
  BookOpen,
  Building2,
  ClipboardList,
  CreditCard,
  FileBarChart2,
  FileMinus,
  FileText,
  GitMerge,
  Link2,
  Map,
  MapPin,
  MessageSquare,
  Package,
  Pin,
  Plus,
  ReceiptText,
  RotateCcw,
  Settings,
  ShieldAlert,
  TrendingUp,
  Users,
  Wallet,
  Warehouse,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import type { NavSection } from '../types/accounting';
import { formatMoney, getInvoiceTypeLabel, scopeByBranch } from '../utils/rules';
import { filterCashboxesForUser } from '../utils/rbacNumbering';
import {
  canUserAccessNavSection,
  moveItemInOrder,
  resolveUserDashboardLayout,
  toggleSectionInOrder,
} from '../utils/dashboardLayout';

const MOBILE_SECTION_ICONS: Partial<
  Record<NavSection, React.ComponentType<{ className?: string }>>
> = {
  sales: TrendingUp,
  purchases: ClipboardList,
  quotes: FileText,
  sales_return: RotateCcw,
  purchases_return: FileMinus,
  vouchers: ReceiptText,
  parties: Users,
  regions: Map,
  inventory: Package,
  warehouses: Warehouse,
  warehouse_entries: ClipboardList,
  transfers: ArrowLeftRight,
  definitions: Link2,
  accounting: BookOpen,
  finance_hub: Banknote,
  customer_map: MapPin,
  reports: FileBarChart2,
  alerts_center: BellRing,
  workspace_hub: MessageSquare,
  operations_hub: BarChart3,
  sync_merge: GitMerge,
  audit_log: ShieldAlert,
  subscriptions: CreditCard,
  admin: Building2,
  settings: Settings,
};

const MOBILE_SECTION_LABELS: Partial<Record<NavSection, string>> = {
  sales: 'فاتورة جديدة',
  purchases: 'مشتريات',
  quotes: 'عروض الأسعار',
  sales_return: 'مردود مبيعات',
  purchases_return: 'مردود مشتريات',
  vouchers: 'سند قبض / صرف',
  parties: 'العملاء والموردون',
  regions: 'المناطق',
  inventory: 'الأصناف والباركود',
  warehouses: 'المخازن والجرد',
  warehouse_entries: 'السندات المخزنية',
  transfers: 'التحويلات',
  definitions: 'التعريفات والربط',
  accounting: 'شجرة الحسابات',
  finance_hub: 'العملات والحوالات',
  customer_map: 'خريطة القمر الصناعي',
  reports: 'التقارير',
  alerts_center: 'التنبيهات والتحصيل',
  workspace_hub: 'المتابعة والمراسلة',
  operations_hub: 'الموظفون والرواتب',
  sync_merge: 'المزامنة والنسخ',
  audit_log: 'الرقابة والتدقيق',
  subscriptions: 'الاشتراك',
  admin: 'الفروع والمستخدمون',
  settings: 'الإعدادات',
};

const ALL_MOBILE_SECTION_IDS = Object.keys(MOBILE_SECTION_LABELS) as NavSection[];

export function MobileDashboardView() {
  const {
    state,
    currentUser,
    activeBranchId,
    todayIso,
    setActiveNav,
    jumpToRecord,
    alerts,
    updateSettings,
  } = useStore();
  const [pinPanelOpen, setPinPanelOpen] = useState(false);
  const [newBtnLabel, setNewBtnLabel] = useState('');
  const [newBtnNav, setNewBtnNav] = useState<NavSection>('sales');
  const symbol = state.settings.currencySymbol;

  const availableSectionIds = useMemo(
    () =>
      ALL_MOBILE_SECTION_IDS.filter((id) => canUserAccessNavSection(currentUser, id)),
    [currentUser]
  );

  const resolvedLayout = useMemo(
    () => resolveUserDashboardLayout(state.settings, currentUser, 'mobile'),
    [state.settings, currentUser]
  );

  const pinnedSections = useMemo(
    () =>
      resolvedLayout.pinnedSections.map((id) => ({
        id,
        label: MOBILE_SECTION_LABELS[id] || id,
        icon: MOBILE_SECTION_ICONS[id] || Pin,
      })),
    [resolvedLayout.pinnedSections]
  );

  const customButtons = resolvedLayout.customButtons;

  const saveUserLayout = (
    nextPinned: NavSection[],
    nextCustom = customButtons
  ) => {
    if (!currentUser) return;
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

  const toggleMobilePin = (id: NavSection) => {
    const next = toggleSectionInOrder(resolvedLayout.pinnedSections, id);
    if (next.length === 0) return;
    saveUserLayout(next, customButtons);
  };

  const moveMobilePin = (id: NavSection, direction: 'up' | 'down') => {
    const idx = resolvedLayout.pinnedSections.indexOf(id);
    if (idx < 0) return;
    saveUserLayout(
      moveItemInOrder(resolvedLayout.pinnedSections, idx, direction),
      customButtons
    );
  };

  const scopedInvoices = useMemo(
    () =>
      currentUser
        ? scopeByBranch(state.invoices, activeBranchId, currentUser.role, currentUser.branchId).filter(
            (i) => i.syncFlag !== 2
          )
        : [],
    [state.invoices, activeBranchId, currentUser]
  );

  const scopedCashboxes = useMemo(() => {
    if (!currentUser) return [];
    return filterCashboxesForUser(
      scopeByBranch(state.cashboxes, activeBranchId, currentUser.role, currentUser.branchId),
      currentUser
    );
  }, [state.cashboxes, activeBranchId, currentUser]);

  const scopedCustomers = useMemo(
    () =>
      currentUser
        ? scopeByBranch(state.customers, activeBranchId, currentUser.role, currentUser.branchId)
        : [],
    [state.customers, activeBranchId, currentUser]
  );

  const todaySales = useMemo(
    () =>
      scopedInvoices
        .filter((i) => i.type === 'sale' && i.date === todayIso)
        .reduce((s, i) => s + (i.netTotal || 0), 0),
    [scopedInvoices, todayIso]
  );

  const totalCash = useMemo(
    () => scopedCashboxes.reduce((s, c) => s + (c.balance || 0), 0),
    [scopedCashboxes]
  );

  const totalReceivables = useMemo(
    () => scopedCustomers.reduce((s, c) => s + Math.max(0, c.balance || 0), 0),
    [scopedCustomers]
  );

  const totalAlertCount =
    (alerts?.overdueCustomers?.length || 0) +
    (alerts?.lowStockItems?.length || 0) +
    (alerts?.pendingTransfersCount || 0);

  const recentInvoices = useMemo(
    () =>
      [...scopedInvoices]
        .sort((a, b) => (b.createdAt || b.date).localeCompare(a.createdAt || a.date))
        .slice(0, 5),
    [scopedInvoices]
  );

  return (
    <div className="space-y-3">
      {/* 2x2 KPI Grid */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => setActiveNav('sales')}
          className="text-right bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 min-h-[86px] cursor-pointer"
        >
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">مبيعات اليوم</p>
          <p className="mt-1.5 text-base font-bold text-slate-900 dark:text-slate-50 tabular-nums leading-tight">
            {formatMoney(todaySales, symbol)}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveNav('definitions')}
          className="text-right bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 min-h-[86px] cursor-pointer"
        >
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">إجمالي الصناديق</p>
          <p className="mt-1.5 text-base font-bold text-emerald-700 dark:text-emerald-400 tabular-nums leading-tight">
            {formatMoney(totalCash, symbol)}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveNav('parties')}
          className="text-right bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 min-h-[86px] cursor-pointer"
        >
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">ذمم العملاء</p>
          <p className="mt-1.5 text-base font-bold text-slate-900 dark:text-slate-50 tabular-nums leading-tight">
            {formatMoney(totalReceivables, symbol)}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveNav('alerts_center')}
          className="text-right bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 min-h-[86px] cursor-pointer"
        >
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
            التنبيهات
          </p>
          <p className="mt-1.5 text-xl font-bold text-slate-900 dark:text-slate-50 tabular-nums">
            {totalAlertCount}
          </p>
        </button>
      </div>

      {/* Pinned Quick-Access Sections (Permission-Filtered & Ordered) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-3.5 py-2 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
            <Pin className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
            الأقسام المثبّتة ({pinnedSections.length + customButtons.length})
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => jumpToRecord({ nav: 'settings', tab: 'dashboard_layout' })}
              className="text-[10.5px] font-semibold px-2 py-1 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              ترتيب متقدم
            </button>
            <button
              type="button"
              data-testid="mobile-pin-sections-btn"
              onClick={() => setPinPanelOpen((v) => !v)}
              className="text-[11px] font-bold px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-blue-700 dark:text-blue-300 cursor-pointer"
            >
              {pinPanelOpen ? 'إغلاق' : 'تثبيت أقسام'}
            </button>
          </div>
        </div>

        {pinPanelOpen && (
          <div className="p-3 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
            {/* Reorder currently pinned */}
            {pinnedSections.length > 0 && (
              <div className="space-y-1">
                <div className="text-[10.5px] font-bold text-slate-600 dark:text-slate-400">
                  ترتيب الأقسام المثبّتة:
                </div>
                <div className="space-y-1 max-h-40 overflow-y-auto">
                  {pinnedSections.map((sec, idx) => (
                    <div
                      key={sec.id}
                      className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                    >
                      <span className="text-[11px] font-semibold truncate">
                        <span className="font-mono text-blue-700 dark:text-blue-400 ml-1">
                          {idx + 1}.
                        </span>
                        {sec.label}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveMobilePin(sec.id, 'up')}
                          aria-label={`تحريك ${sec.label} للأعلى`}
                          className="w-6 h-6 rounded border border-slate-200 dark:border-slate-700 flex items-center justify-center disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === pinnedSections.length - 1}
                          onClick={() => moveMobilePin(sec.id, 'down')}
                          aria-label={`تحريك ${sec.label} للأسفل`}
                          className="w-6 h-6 rounded border border-slate-200 dark:border-slate-700 flex items-center justify-center disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleMobilePin(sec.id)}
                          aria-label={`إزالة ${sec.label}`}
                          className="px-1.5 h-6 rounded bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-[10.5px] font-bold cursor-pointer"
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-200 dark:border-slate-800">
              {availableSectionIds.map((id) => {
                const isPinned = resolvedLayout.pinnedSections.includes(id);
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => toggleMobilePin(id)}
                    className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                      isPinned
                        ? 'bg-blue-700 text-white border-blue-700'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    {isPinned ? '✓ ' : '+ '}
                    {MOBILE_SECTION_LABELS[id]}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
              <input
                type="text"
                value={newBtnLabel}
                onChange={(e) => setNewBtnLabel(e.target.value)}
                placeholder="اسم زر مخصص..."
                className="flex-1 min-w-0 h-9 px-2.5 text-[11px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <select
                value={newBtnNav}
                onChange={(e) => setNewBtnNav(e.target.value as NavSection)}
                className="h-9 px-2 text-[11px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg max-w-[125px]"
              >
                {availableSectionIds.map((id) => (
                  <option key={id} value={id}>
                    {MOBILE_SECTION_LABELS[id]}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  const label = newBtnLabel.trim();
                  if (!label) return;
                  saveUserLayout(resolvedLayout.pinnedSections, [
                    ...customButtons,
                    { id: `cb-${Date.now().toString(36)}`, label, nav: newBtnNav, color: 'blue' },
                  ]);
                  setNewBtnLabel('');
                }}
                className="h-9 px-2.5 rounded-lg bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                إضافة
              </button>
            </div>
          </div>
        )}

        <div className="p-2.5 grid grid-cols-2 gap-2">
          {pinnedSections.map((sec, idx) => {
            const Icon = sec.icon;
            const isPrimary = idx === 0 && sec.id === 'sales';
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => setActiveNav(sec.id)}
                className={`flex items-center justify-center gap-1.5 h-11 px-2 rounded-xl text-xs font-bold cursor-pointer truncate ${
                  isPrimary
                    ? 'bg-blue-700 text-white'
                    : 'bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isPrimary ? 'text-white' : 'text-blue-700 dark:text-blue-400'
                  }`}
                />
                <span className="truncate">{sec.label}</span>
              </button>
            );
          })}
          {customButtons.map((cb) => (
            <div key={cb.id} className="relative">
              <button
                type="button"
                onClick={() =>
                  cb.tab
                    ? jumpToRecord({ nav: cb.nav, tab: cb.tab })
                    : setActiveNav(cb.nav)
                }
                className="w-full h-11 px-2 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs font-bold truncate cursor-pointer"
              >
                {cb.label}
              </button>
              {pinPanelOpen && (
                <button
                  type="button"
                  aria-label={`حذف ${cb.label}`}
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
          ))}
        </div>
      </div>

      {/* Cashboxes Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <span className="text-xs font-bold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
            <Wallet className="w-3.5 h-3.5 text-emerald-600" />
            الصناديق المتاحة
          </span>
          <button
            type="button"
            onClick={() => setActiveNav('definitions')}
            className="text-[11px] font-semibold text-blue-700 dark:text-blue-400 cursor-pointer"
          >
            إدارة
          </button>
        </div>
        {scopedCashboxes.length === 0 ? (
          <p className="p-4 text-center text-xs text-slate-500">لا توجد صناديق مرتبطة بك.</p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {scopedCashboxes.slice(0, 5).map((cb) => (
              <div key={cb.id} className="px-4 py-2.5 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                  {cb.name}
                </span>
                <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap">
                  {formatMoney(cb.balance, cb.currency || symbol)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Recent Invoices Stacked Cards */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <span className="text-xs font-bold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-slate-500" />
            أحدث الفواتير
          </span>
          <button
            type="button"
            onClick={() => setActiveNav('sales')}
            className="text-[11px] font-semibold text-blue-700 dark:text-blue-400 cursor-pointer"
          >
            الكل
          </button>
        </div>
        {recentInvoices.length === 0 ? (
          <p className="p-4 text-center text-xs text-slate-500">لا توجد فواتير مسجلة.</p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {recentInvoices.map((inv) => (
              <div key={inv.id} className="px-4 py-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                    {inv.partyName}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                    {inv.invoiceNumber} · {getInvoiceTypeLabel(inv.type)} · {inv.date}
                  </p>
                </div>
                <span className="text-xs font-bold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
                  {formatMoney(inv.netTotal, symbol)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
