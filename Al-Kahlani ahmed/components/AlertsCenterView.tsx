import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  CalendarClock,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Filter,
  MessageCircle,
  Package,
  Phone,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Wallet,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import {
  buildFullAlertsCenter,
  computeAlertsTabCounts,
  matchesAlertTab,
  sortAlerts,
  type AlertsCenterTab,
  type AlertsSortMode,
  type UnifiedAlertItem,
} from '../utils/alertsCenterEngine';
import { hasPermission } from '../utils/erpHelpers';
import { formatMoney, roundMoney } from '../utils/rules';
import {
  CustomerFollowUpModal,
  type FollowUpCustomerPayload,
} from './CustomerFollowUpModal';

const TABS: Array<{ id: AlertsCenterTab; label: string }> = [
  { id: 'all', label: 'الكل' },
  { id: 'urgent_today', label: 'العاجل اليوم' },
  { id: 'overdue_customers', label: 'متأخرو السداد' },
  { id: 'promised', label: 'مواعيد دفع قادمة' },
  { id: 'cashbox_variance', label: 'فروقات القبض والصناديق' },
  { id: 'inventory_expiry', label: 'المخزون والصلاحية' },
  { id: 'sync_audit', label: 'المزامنة والرقابة' },
  { id: 'snoozed', label: 'المؤجّلة' },
  { id: 'closed', label: 'المغلقة والمستبعدة' },
];

function addDaysIso(baseIso: string, days: number): string {
  const d = new Date(`${baseIso}T12:00:00`);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function AlertsCenterView() {
  const {
    state,
    currentUser,
    activeBranchId,
    todayIso,
    jumpToRecord,
    deepLink,
    clearDeepLink,
    upsertAlertAction,
    reopenAlertAction,
    createVoucher,
    createManualJournalEntry,
    retryOutboxEntry,
    refreshCloudTokenNow,
    pushToast,
  } = useStore();

  const isAdmin = currentUser?.role === 'admin';
  const canCreateReceipt = isAdmin || hasPermission(currentUser, 'canCreateVouchers');
  const canAdjustCashbox = isAdmin || hasPermission(currentUser, 'canManageCashboxes');

  const [activeTab, setActiveTab] = useState<AlertsCenterTab>('all');

  useEffect(() => {
    if (deepLink?.nav === 'alerts_center' && deepLink.tab) {
      const targetTab = deepLink.tab as AlertsCenterTab;
      if (TABS.some((t) => t.id === targetTab)) {
        setActiveTab(targetTab);
      }
      clearDeepLink();
    }
  }, [deepLink, clearDeepLink]);
  const [sortMode, setSortMode] = useState<AlertsSortMode>('severity');
  const [search, setSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState<string>(isAdmin ? activeBranchId : currentUser?.branchId || 'all');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('all');
  const [groupFilter, setGroupFilter] = useState<string>('all');
  const [regionFilter, setRegionFilter] = useState<string>('all');
  const [severityFilter, setSeverityFilter] = useState<string>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [showReadAlerts, setShowReadAlerts] = useState(false);
  const [readAlertKeys, setReadAlertKeys] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(`alkahlani_read_alert_keys_${currentUser?.id || 'anon'}`);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const readKeySet = useMemo(() => new Set(readAlertKeys), [readAlertKeys]);
  const markAlertRead = (key: string) => {
    setReadAlertKeys((prev) => {
      if (prev.includes(key)) return prev;
      const next = [...prev, key];
      try {
        localStorage.setItem(`alkahlani_read_alert_keys_${currentUser?.id || 'anon'}`, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
    window.dispatchEvent(new CustomEvent('alkahlani:alerts-read'));
  };
  const markAllVisibleAlertsRead = () => {
    const keys = allAlerts.map((a) => a.alertKey);
    const merged = Array.from(new Set([...readAlertKeys, ...keys]));
    setReadAlertKeys(merged);
    try {
      localStorage.setItem(`alkahlani_read_alert_keys_${currentUser?.id || 'anon'}`, JSON.stringify(merged));
    } catch {
      // ignore
    }
    window.dispatchEvent(new CustomEvent('alkahlani:alerts-read'));
    pushToast('success', 'تم تحديد جميع التنبيهات كمقروءة وإخفاء عداد الجرس.');
  };

  // Action modals
  const [followUp, setFollowUp] = useState<{
    customer: FollowUpCustomerPayload;
    mode: 'message' | 'promise';
  } | null>(null);
  const [snoozeItem, setSnoozeItem] = useState<UnifiedAlertItem | null>(null);
  const [snoozePreset, setSnoozePreset] = useState<'1' | '3' | '7' | 'custom'>('3');
  const [snoozeDate, setSnoozeDate] = useState(() => addDaysIso(todayIso, 3));
  const [snoozeReason, setSnoozeReason] = useState('');

  const [closeItem, setCloseItem] = useState<{
    item: UnifiedAlertItem;
    mode: 'resolved' | 'dismissed';
  } | null>(null);
  const [closeReason, setCloseReason] = useState('');

  const [receiptItem, setReceiptItem] = useState<UnifiedAlertItem | null>(null);
  const [receiptAmount, setReceiptAmount] = useState('');
  const [receiptCashboxId, setReceiptCashboxId] = useState('');
  const [receiptNotes, setReceiptNotes] = useState('');

  const [adjustItem, setAdjustItem] = useState<UnifiedAlertItem | null>(null);
  const [adjustNote, setAdjustNote] = useState('');

  const symbol = state.settings.currencySymbol;

  const allAlerts = useMemo(() => {
    if (!currentUser) return [];
    return buildFullAlertsCenter({
      state,
      currentUser,
      branchId: isAdmin ? branchFilter : currentUser.branchId,
      todayIso,
      symbol,
    });
  }, [state, currentUser, isAdmin, branchFilter, todayIso, symbol]);

  const tabCounts = useMemo(() => computeAlertsTabCounts(allAlerts), [allAlerts]);

  const hiddenReadCount = useMemo(() => {
    if (activeTab === 'closed') return 0;
    return allAlerts.filter((item) => matchesAlertTab(item, activeTab) && readKeySet.has(item.alertKey)).length;
  }, [allAlerts, activeTab, readKeySet]);

  const filteredAlerts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = allAlerts.filter((item) => {
      if (activeTab !== 'closed' && !showReadAlerts && readKeySet.has(item.alertKey)) return false;
      if (!matchesAlertTab(item, activeTab)) return false;
      if (severityFilter !== 'all' && item.severity !== severityFilter) return false;
      if (assigneeFilter !== 'all' && item.assignedToUserId !== assigneeFilter) return false;
      if (groupFilter !== 'all' && item.groupId !== groupFilter) return false;
      if (regionFilter !== 'all' && item.regionId !== regionFilter) return false;
      if (fromDate && item.date && item.date < fromDate) return false;
      if (toDate && item.date && item.date > toDate) return false;
      if (q) {
        const hay = `${item.title} ${item.detail} ${item.entityName} ${item.branchName} ${item.phone || ''} ${item.regionName || ''} ${item.groupName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return sortAlerts(list, sortMode);
  }, [
    allAlerts,
    readKeySet,
    showReadAlerts,
    activeTab,
    severityFilter,
    assigneeFilter,
    groupFilter,
    regionFilter,
    fromDate,
    toDate,
    search,
    sortMode,
  ]);

  if (!currentUser) return null;

  const brokenPromiseCount = allAlerts.filter((a) => a.isBrokenPromise).length;
  const totalOverdueAmount = allAlerts
    .filter(
      (a) =>
        a.category === 'overdue_customer' &&
        a.effectiveStatus !== 'resolved' &&
        a.effectiveStatus !== 'dismissed'
    )
    .reduce((s, a) => s + a.amount, 0);

  const openSnooze = (item: UnifiedAlertItem) => {
    setSnoozeItem(item);
    setSnoozePreset('3');
    setSnoozeDate(addDaysIso(todayIso, 3));
    setSnoozeReason('');
  };

  const handleConfirmSnooze = (e: React.FormEvent) => {
    e.preventDefault();
    if (!snoozeItem) return;
    const until =
      snoozePreset === 'custom' ? snoozeDate : addDaysIso(todayIso, Number(snoozePreset));
    const res = upsertAlertAction({
      alertKey: snoozeItem.alertKey,
      category: snoozeItem.category,
      status: 'snoozed',
      branchId: snoozeItem.branchId,
      entityId: snoozeItem.entityId,
      entityName: snoozeItem.entityName,
      snoozeUntil: until,
      resolutionNote: snoozeReason.trim(),
      dismissReason: snoozeReason.trim(),
    });
    if (!res.ok) {
      pushToast('error', res.error || 'تعذر تأجيل التنبيه.');
      return;
    }
    setSnoozeItem(null);
  };

  const handleConfirmClose = (e: React.FormEvent) => {
    e.preventDefault();
    if (!closeItem) return;
    const res = upsertAlertAction({
      alertKey: closeItem.item.alertKey,
      category: closeItem.item.category,
      status: closeItem.mode,
      branchId: closeItem.item.branchId,
      entityId: closeItem.item.entityId,
      entityName: closeItem.item.entityName,
      resolutionNote: closeItem.mode === 'resolved' ? closeReason.trim() : undefined,
      dismissReason: closeReason.trim(),
    });
    if (!res.ok) {
      pushToast('error', res.error || 'يجب إدخال سبب الإغلاق أو الاستبعاد.');
      return;
    }
    setCloseItem(null);
    setCloseReason('');
  };

  const openQuickReceipt = (item: UnifiedAlertItem) => {
    const branchCashboxes = state.cashboxes.filter((cb) => cb.branchId === item.branchId);
    const defaultCb = branchCashboxes.find((cb) => cb.isPrimary) || branchCashboxes[0] || state.cashboxes[0];
    setReceiptItem(item);
    setReceiptAmount(String(item.customerMeta?.overdueAmount || item.amount || ''));
    setReceiptCashboxId(defaultCb?.id || '');
    setReceiptNotes(`سداد من مركز التحصيل — ${item.entityName}`);
  };

  const handleSubmitReceipt = (e: React.FormEvent) => {
    e.preventDefault();
    if (!receiptItem) return;
    const amt = Number(receiptAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      pushToast('warning', 'أدخل مبلغ قبض صحيح أكبر من صفر.');
      return;
    }
    const custAcc =
      state.accounts.find((a) => a.category === 'asset' && a.code === '1201') ||
      state.accounts.find((a) => a.category === 'asset' && !a.isGroup);
    if (!custAcc) {
      pushToast('error', 'لم يُعثر على حساب الذمم المدينة في شجرة الحسابات.');
      return;
    }
    const res = createVoucher({
      type: 'receipt_customer',
      date: todayIso,
      cashboxId: receiptCashboxId,
      accountId: custAcc.id,
      partyId: receiptItem.entityId,
      partyName: receiptItem.entityName,
      amount: roundMoney(amt),
      reference: receiptItem.customerMeta?.oldestInvoiceNumber || 'تحصيل',
      notes: receiptNotes.trim() || `قبض سريع من مركز التنبيهات`,
    });
    if (!res.ok) {
      pushToast('error', res.error || 'تعذر تسجيل سند القبض.');
      return;
    }
    pushToast('success', `تم قبض ${formatMoney(amt, symbol)} من ${receiptItem.entityName}.`);
    setReceiptItem(null);
  };

  const handleConfirmCashboxAdjustment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustItem || !adjustItem.cashboxMeta) return;
    const meta = adjustItem.cashboxMeta;
    const absVar = roundMoney(Math.abs(meta.varianceAmount));
    if (absVar <= 0.01) {
      setAdjustItem(null);
      return;
    }
    const cb = state.cashboxes.find((c) => c.id === meta.cashboxId);
    const cashAcc =
      (cb?.accountId ? state.accounts.find((a) => a.id === cb.accountId) : undefined) ||
      state.accounts.find((a) => a.category === 'asset' && !a.isGroup);
    const isShortage = meta.varianceAmount < 0;
    const adjAcc = isShortage
      ? state.accounts.find((a) => a.category === 'expense' && !a.isGroup)
      : state.accounts.find((a) => a.category === 'revenue' && !a.isGroup);
    if (!cashAcc || !adjAcc) {
      pushToast('error', 'يرجى التأكد من وجود حساب صندوق وحساب عجز/زيادة فرعي في شجرة الحسابات.');
      return;
    }
    const desc =
      adjustNote.trim() ||
      (isShortage
        ? `تسوية عجز صندوق ${meta.cashboxName} (${meta.closingDate})`
        : `تسوية زيادة صندوق ${meta.cashboxName} (${meta.closingDate})`);
    const res = createManualJournalEntry({
      branchId: adjustItem.branchId,
      date: todayIso,
      description: desc,
      lines: isShortage
        ? [
            { accountId: adjAcc.id, accountCode: adjAcc.code, accountName: adjAcc.name, debit: absVar, credit: 0, memo: desc },
            { accountId: cashAcc.id, accountCode: cashAcc.code, accountName: cashAcc.name, debit: 0, credit: absVar, memo: desc },
          ]
        : [
            { accountId: cashAcc.id, accountCode: cashAcc.code, accountName: cashAcc.name, debit: absVar, credit: 0, memo: desc },
            { accountId: adjAcc.id, accountCode: adjAcc.code, accountName: adjAcc.name, debit: 0, credit: absVar, memo: desc },
          ],
    });
    if (!res.ok) {
      pushToast('error', res.error || 'تعذر إنشاء قيد التسوية.');
      return;
    }
    upsertAlertAction({
      alertKey: adjustItem.alertKey,
      category: adjustItem.category,
      status: 'resolved',
      branchId: adjustItem.branchId,
      entityId: adjustItem.entityId,
      entityName: adjustItem.entityName,
      resolutionNote: `تمت التسوية بقيد رقم ${res.entry?.entryNumber || ''}: ${desc}`,
    });
    setAdjustItem(null);
    setAdjustNote('');
  };

  const renderCategoryIcon = (cat: UnifiedAlertItem['category']) => {
    switch (cat) {
      case 'overdue_customer':
      case 'credit_limit':
        return <UsersIcon />;
      case 'cashbox_variance':
        return <Wallet className="w-4 h-4 text-amber-600 shrink-0" />;
      case 'low_stock':
      case 'expiry':
      case 'stock_shortage':
        return <Package className="w-4 h-4 text-orange-600 shrink-0" />;
      case 'sync_health':
        return <RefreshCw className="w-4 h-4 text-violet-600 shrink-0" />;
      case 'audit_tamper':
        return <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" />;
    }
  };

  const branchUsers = (state.users || []).filter(
    (u) => isAdmin || u.branchId === currentUser.branchId
  );

  return (
    <div dir="rtl" className="space-y-2.5" data-testid="alerts-center-view">
      {/* Compact Header & Live Summary Counters */}
      <div className="bg-white dark:bg-slate-900 border border-[#84a5cc] dark:border-slate-700 rounded-[3px] overflow-hidden">
        <div className="erp-toolbar px-3 py-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BellRing className="w-4 h-4 text-red-600" />
            <div>
              <h1 className="text-sm font-display font-bold text-[#0c2747] dark:text-slate-100 leading-tight">
                مركز التنبيهات والمتابعة والتحصيل
              </h1>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                كل عميل متأخر، كل فرق صندوق، وكل صنف قريب النفاد أو منتهي الصلاحية في صف مستقل قابل للمعالجة الفورية.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="px-2 py-0.5 rounded-[2px] border border-red-200 bg-red-50 dark:bg-red-950/40 dark:border-red-800 text-red-800 dark:text-red-300 font-bold">
              العاجل اليوم: <span className="font-mono">{tabCounts.urgent_today}</span>
            </span>
            {brokenPromiseCount > 0 && (
              <span className="px-2 py-0.5 rounded-[2px] border border-red-500 bg-red-600 text-white font-bold">
                وعود دفع مُخلَفة: <span className="font-mono">{brokenPromiseCount}</span>
              </span>
            )}
            <span className="px-2 py-0.5 rounded-[2px] border border-amber-200 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-800 text-amber-900 dark:text-amber-300 font-bold">
              مواعيد قادمة: <span className="font-mono">{tabCounts.promised}</span>
            </span>
            <span className="px-2 py-0.5 rounded-[2px] border border-slate-200 bg-slate-50 dark:bg-slate-800 dark:border-slate-700 text-slate-800 dark:text-slate-200 font-bold">
              إجمالي المتأخرات: <span className="font-mono">{formatMoney(totalOverdueAmount, symbol)}</span>
            </span>
            {(hiddenReadCount > 0 || showReadAlerts) && (
              <button
                type="button"
                data-testid="alerts-toggle-read-btn"
                onClick={() => setShowReadAlerts((prev) => !prev)}
                className="px-2 py-0.5 rounded-[2px] border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold cursor-pointer"
              >
                {showReadAlerts ? 'إخفاء المقروءة' : `إظهار المقروءة (${hiddenReadCount})`}
              </button>
            )}
            <button
              type="button"
              data-testid="alerts-mark-all-read-btn"
              onClick={markAllVisibleAlertsRead}
              className="px-2.5 py-0.5 rounded-[2px] bg-[#0f3b6f] hover:bg-[#1b59a3] text-white font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <CheckCircle2 className="w-3 h-3" />
              <span>تحديد الكل كمقروء</span>
            </button>
          </div>
        </div>

        {/* 9 Tabs Strip */}
        <div className="flex items-center gap-1 overflow-x-auto px-2 py-1.5 bg-[#f2f6fb] dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700">
          {TABS.map((t) => {
            const active = activeTab === t.id;
            const count = tabCounts[t.id];
            return (
              <button
                key={t.id}
                type="button"
                data-testid={`alerts-tab-${t.id}`}
                onClick={() => setActiveTab(t.id)}
                className={`shrink-0 px-2.5 py-1 rounded-[3px] text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer border transition-colors ${
                  active
                    ? 'bg-[#1b59a3] text-white border-[#1b59a3]'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-sky-50 dark:hover:bg-slate-800'
                }`}
              >
                <span>{t.label}</span>
                <span
                  className={`font-mono text-[10px] px-1.5 rounded-[2px] ${
                    active
                      ? 'bg-white/20 text-white'
                      : count > 0 && (t.id === 'urgent_today' || t.id === 'cashbox_variance')
                        ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Search, Sort & Filter Toolbar */}
        <div className="p-2 flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث باسم العميل، الصنف، الصندوق، الهاتف، أو الفرع..."
              className="erp-input w-full pr-7 pl-2 py-1 text-xs"
            />
          </div>

          <select
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as AlertsSortMode)}
            className="erp-input px-2 py-1 text-xs"
            aria-label="الترتيب"
          >
            <option value="severity">ترتيب: الأعلى خطورة</option>
            <option value="amount_desc">ترتيب: الأكبر مبلغاً</option>
            <option value="days_overdue_desc">ترتيب: الأكثر تأخراً (أيام)</option>
            <option value="promise_date_asc">ترتيب: الأقرب موعد دفع</option>
          </select>

          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            className={`erp-btn px-2.5 py-1 text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${
              showFilters ? 'bg-sky-50 dark:bg-slate-800' : ''
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
            <span>تصفية متقدمة</span>
          </button>
        </div>

        {showFilters && (
          <div className="p-2.5 bg-slate-50 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-700 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
            {isAdmin && (
              <select
                value={branchFilter}
                onChange={(e) => setBranchFilter(e.target.value)}
                className="erp-input px-2 py-1 text-xs"
              >
                <option value="all">الفرع: كافة الفروع</option>
                {state.branches.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
            )}
            <select
              value={assigneeFilter}
              onChange={(e) => setAssigneeFilter(e.target.value)}
              className="erp-input px-2 py-1 text-xs"
            >
              <option value="all">المحصّل / المسؤول: الكل</option>
              {branchUsers.map((u) => (
                <option key={u.id} value={u.id}>{u.fullName}</option>
              ))}
            </select>
            <select
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
              className="erp-input px-2 py-1 text-xs"
            >
              <option value="all">مجموعة العملاء: الكل</option>
              {state.customerGroups.map((g) => (
                <option key={g.id} value={g.id}>{g.name}</option>
              ))}
            </select>
            <select
              value={regionFilter}
              onChange={(e) => setRegionFilter(e.target.value)}
              className="erp-input px-2 py-1 text-xs"
            >
              <option value="all">المنطقة: الكل</option>
              {state.regions.map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </select>
            <select
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value)}
              className="erp-input px-2 py-1 text-xs"
            >
              <option value="all">الخطورة: الكل</option>
              <option value="critical">حرج</option>
              <option value="warning">متوسط / تحذير</option>
              <option value="info">معلومة / مغلق</option>
            </select>
            <div className="flex items-center gap-1">
              <span className="text-[11px] text-slate-600 dark:text-slate-400 shrink-0">من:</span>
              <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="erp-input flex-1 px-1.5 py-1 text-xs font-mono" />
            </div>
            <div className="flex items-center gap-1">
              <span className="text-[11px] text-slate-600 dark:text-slate-400 shrink-0">إلى:</span>
              <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="erp-input flex-1 px-1.5 py-1 text-xs font-mono" />
            </div>
            <button
              type="button"
              onClick={() => {
                setBranchFilter(isAdmin ? 'all' : currentUser.branchId);
                setAssigneeFilter('all');
                setGroupFilter('all');
                setRegionFilter('all');
                setSeverityFilter('all');
                setFromDate('');
                setToDate('');
                setSearch('');
              }}
              className="erp-btn px-2 py-1 text-xs font-bold cursor-pointer"
            >
              إعادة تعيين الفلاتر
            </button>
          </div>
        )}

        {/* Independent Alerts List */}
        {filteredAlerts.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
            <CheckCircle2 className="w-8 h-8 mx-auto mb-2 text-emerald-500 opacity-80" />
            لا توجد تنبيهات مطابقة في هذا التبويب حالياً.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {filteredAlerts.map((item) => {
              const isCustomer = item.category === 'overdue_customer' || item.category === 'credit_limit';
              const isCashbox = item.category === 'cashbox_variance';
              const isSync = item.category === 'sync_health';
              const isClosed = item.effectiveStatus === 'resolved' || item.effectiveStatus === 'dismissed';
              const cleanPhone = (item.phone || '').replace(/[^\d+]/g, '');

              return (
                <div
                  key={item.alertKey}
                  data-testid={`alert-row-${item.category}`}
                  className={`p-3 sm:px-3.5 transition-colors ${
                    readKeySet.has(item.alertKey)
                      ? 'opacity-65 bg-slate-50/40 dark:bg-slate-900/40'
                      : item.isBrokenPromise
                        ? 'bg-red-50/85 dark:bg-red-950/35 ring-1 ring-inset ring-red-200/80 dark:ring-red-900/60'
                        : item.severity === 'critical' && !isClosed
                          ? 'bg-red-50/40 dark:bg-red-950/20'
                          : item.effectiveStatus === 'promised'
                            ? 'bg-amber-50/50 dark:bg-amber-950/20'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0 flex-1">
                      <div className="mt-0.5">{renderCategoryIcon(item.category)}</div>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-bold text-[#0c2747] dark:text-slate-100">
                            {item.entityName}
                          </span>
                          <span className="text-[10.5px] px-1.5 py-0 rounded-[2px] border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                            {item.branchName}
                          </span>
                          {item.isBrokenPromise && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-[2px] bg-red-600 text-white inline-flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3" />
                              وعد دفع مُخلَف ({item.promiseToPayDate})
                            </span>
                          )}
                          {!item.isBrokenPromise && item.effectiveStatus === 'promised' && item.promiseToPayDate && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-[2px] bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200 inline-flex items-center gap-1">
                              <CalendarClock className="w-3 h-3" />
                              وعد دفع: {item.promiseToPayDate}
                              {item.promisedAmount ? ` (${formatMoney(item.promisedAmount, symbol)})` : ''}
                            </span>
                          )}
                          {item.effectiveStatus === 'snoozed' && item.snoozeUntil && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-[2px] bg-sky-100 text-sky-900 dark:bg-sky-950/60 dark:text-sky-200 inline-flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              مؤجّل حتى {item.snoozeUntil}
                            </span>
                          )}
                          {isClosed && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-[2px] bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200">
                              {item.effectiveStatus === 'resolved' ? 'مغلق (معالج)' : 'مستبعد'}
                            </span>
                          )}
                        </div>

                        <div className="text-[11px] text-slate-700 dark:text-slate-300">
                          {item.detail}
                        </div>

                        {/* Detailed metadata row for Cashbox Variance */}
                        {item.cashboxMeta && (
                          <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10.5px] text-slate-600 dark:text-slate-400">
                            <span>الدفتري: <strong className="font-mono">{formatMoney(item.cashboxMeta.bookBalance, symbol)}</strong></span>
                            <span>الفعلي: <strong className="font-mono">{formatMoney(item.cashboxMeta.actualBalance, symbol)}</strong></span>
                            <span className={item.cashboxMeta.varianceAmount < 0 ? 'text-red-700 dark:text-red-400 font-bold' : 'text-amber-700 dark:text-amber-300 font-bold'}>
                              الفرق: <span className="font-mono">{formatMoney(item.cashboxMeta.varianceAmount, symbol)}</span>
                            </span>
                            <span>تاريخ الجرد: <strong className="font-mono">{item.cashboxMeta.closingDate}</strong></span>
                            <span>المسؤول: <strong>{item.cashboxMeta.responsibleUser}</strong></span>
                          </div>
                        )}

                        {/* Note / reason display */}
                        {(item.resolutionNote || item.dismissReason || item.assignedToName) && (
                          <div className="text-[10.5px] text-slate-500 dark:text-slate-400 flex flex-wrap gap-x-3">
                            {item.assignedToName && <span>المسؤول: {item.assignedToName}</span>}
                            {(item.resolutionNote || item.dismissReason) && (
                              <span>ملاحظة: {item.resolutionNote || item.dismissReason}</span>
                            )}
                            {item.handledBy && <span>بواسطة: {item.handledBy}</span>}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Direct In-Row Action Buttons */}
                    <div className="flex flex-wrap items-center gap-1 shrink-0">
                      {isClosed ? (
                        <button
                          type="button"
                          onClick={() => reopenAlertAction(item.alertKey)}
                          className="erp-btn px-2 py-1 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>إعادة فتح</span>
                        </button>
                      ) : (
                        <>
                          {isCustomer && (
                            <>
                              {canCreateReceipt && (
                                <button
                                  type="button"
                                  onClick={() => openQuickReceipt(item)}
                                  className="px-2 py-1 rounded-[3px] bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                                >
                                  سند قبض سريع
                                </button>
                              )}
                              {cleanPhone ? (
                                <a
                                  href={`tel:${cleanPhone}`}
                                  className="erp-btn px-2 py-1 text-[11px] font-bold inline-flex items-center gap-1 text-blue-700 dark:text-sky-300"
                                >
                                  <Phone className="w-3 h-3" />
                                  <span>اتصال</span>
                                </a>
                              ) : null}
                              <button
                                type="button"
                                onClick={() =>
                                  setFollowUp({
                                    mode: 'message',
                                    customer: {
                                      id: item.entityId,
                                      name: item.entityName,
                                      phone: item.phone || '',
                                      branchId: item.branchId,
                                      balance: item.customerMeta?.ledgerBalance ?? item.amount,
                                      overdueAmount: item.customerMeta?.overdueAmount ?? item.amount,
                                      daysOverdue: item.daysOverdue,
                                      oldestInvoiceNumber: item.customerMeta?.oldestInvoiceNumber,
                                      responsibleUserId: item.assignedToUserId,
                                    },
                                  })
                                }
                                className="erp-btn px-2 py-1 text-[11px] font-bold inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 cursor-pointer"
                              >
                                <MessageCircle className="w-3 h-3" />
                                <span>واتساب/رسالة</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  jumpToRecord({
                                    nav: 'reports',
                                    tab: 'customer_statement',
                                    recordId: item.entityId,
                                  })
                                }
                                className="erp-btn px-2 py-1 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <FileText className="w-3 h-3" />
                                <span>كشف حساب</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setFollowUp({
                                    mode: 'promise',
                                    customer: {
                                      id: item.entityId,
                                      name: item.entityName,
                                      phone: item.phone || '',
                                      branchId: item.branchId,
                                      balance: item.customerMeta?.ledgerBalance ?? item.amount,
                                      overdueAmount: item.customerMeta?.overdueAmount ?? item.amount,
                                      daysOverdue: item.daysOverdue,
                                      oldestInvoiceNumber: item.customerMeta?.oldestInvoiceNumber,
                                      responsibleUserId: item.assignedToUserId,
                                    },
                                  })
                                }
                                className="erp-btn px-2 py-1 text-[11px] font-bold inline-flex items-center gap-1 text-amber-800 dark:text-amber-300 cursor-pointer"
                              >
                                <CalendarClock className="w-3 h-3" />
                                <span>موعد دفع</span>
                              </button>
                            </>
                          )}

                          {isCashbox && (
                            <>
                              {canAdjustCashbox && item.cashboxMeta && Math.abs(item.cashboxMeta.varianceAmount) > 0.01 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAdjustItem(item);
                                    setAdjustNote('');
                                  }}
                                  className="px-2 py-1 rounded-[3px] bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer"
                                >
                                  تسوية بقيد
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  jumpToRecord({
                                    nav: item.targetNav,
                                    tab: item.targetTab,
                                    recordId: item.targetRecordId,
                                  })
                                }
                                className="erp-btn px-2 py-1 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <ExternalLink className="w-3 h-3" />
                                <span>فتح الصندوق</span>
                              </button>
                            </>
                          )}

                          {!isCustomer && !isCashbox && !isSync && (
                            <button
                              type="button"
                              onClick={() =>
                                jumpToRecord({
                                  nav: item.targetNav,
                                  tab: item.targetTab,
                                  branchId: item.branchId,
                                  recordId: item.targetRecordId,
                                })
                              }
                              className="erp-btn px-2 py-1 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <ExternalLink className="w-3 h-3" />
                              <span>فتح السجل</span>
                            </button>
                          )}

                          {isSync && item.syncMeta?.outboxId && (
                            <>
                              <button
                                type="button"
                                onClick={() => void retryOutboxEntry(item.syncMeta!.outboxId!)}
                                className="px-2 py-1 rounded-[3px] bg-violet-600 hover:bg-violet-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <RefreshCw className="w-3 h-3" />
                                <span>إعادة المحاولة</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void refreshCloudTokenNow()}
                                className="erp-btn px-2 py-1 text-[11px] font-bold cursor-pointer"
                              >
                                تحديث الجلسة
                              </button>
                            </>
                          )}

                          {!readKeySet.has(item.alertKey) && (
                            <button
                              type="button"
                              onClick={() => markAlertRead(item.alertKey)}
                              data-testid="alert-mark-read-btn"
                              className="erp-btn px-2 py-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              <span>تم / مقروء</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openSnooze(item)}
                            className="erp-btn px-2 py-1 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Clock className="w-3 h-3" />
                            <span>تأجيل</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setCloseItem({ item, mode: isCashbox ? 'resolved' : 'dismissed' });
                              setCloseReason('');
                            }}
                            className="erp-btn px-2 py-1 text-[11px] font-bold text-slate-700 dark:text-slate-300 cursor-pointer"
                          >
                            {isCashbox ? 'تبرير وإغلاق' : 'إغلاق'}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Follow-up / Message / Promise Modal */}
      {followUp && (
        <CustomerFollowUpModal
          customer={followUp.customer}
          initialMode={followUp.mode}
          onClose={() => setFollowUp(null)}
        />
      )}

      {/* Snooze Modal */}
      {snoozeItem && (
        <div
          dir="rtl"
          className="fixed inset-0 z-[120] bg-slate-900/55 flex items-center justify-center p-3"
          onClick={() => setSnoozeItem(null)}
        >
          <form
            onSubmit={handleConfirmSnooze}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-[#84a5cc] dark:border-slate-700 rounded-[4px] overflow-hidden shadow-xl"
          >
            <div className="erp-toolbar px-3 py-2 flex items-center justify-between">
              <span className="text-xs font-bold">تأجيل التنبيه: {snoozeItem.entityName}</span>
              <button type="button" onClick={() => setSnoozeItem(null)} className="erp-btn p-1 cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="p-3 space-y-2.5 text-xs">
              <div className="grid grid-cols-4 gap-1.5">
                {(['1', '3', '7', 'custom'] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setSnoozePreset(p)}
                    className={`py-1.5 rounded-[3px] border font-bold cursor-pointer ${
                      snoozePreset === p
                        ? 'bg-[#1b59a3] text-white border-[#1b59a3]'
                        : 'bg-slate-50 dark:bg-slate-800 border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    {p === '1' ? 'يوم' : p === '3' ? '3 أيام' : p === '7' ? 'أسبوع' : 'مخصص'}
                  </button>
                ))}
              </div>
              {snoozePreset === 'custom' && (
                <input
                  type="date"
                  required
                  value={snoozeDate}
                  min={todayIso}
                  onChange={(e) => setSnoozeDate(e.target.value)}
                  className="erp-input w-full px-2 py-1.5 font-mono"
                />
              )}
              <div>
                <label className="font-bold block mb-1">سبب التأجيل *</label>
                <textarea
                  required
                  rows={2}
                  value={snoozeReason}
                  onChange={(e) => setSnoozeReason(e.target.value)}
                  placeholder="مثال: بانتظار وصول حوالة أو مراجعة كشف..."
                  className="erp-input w-full px-2 py-1.5"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setSnoozeItem(null)} className="erp-btn px-3 py-1 font-bold cursor-pointer">إلغاء</button>
                <button type="submit" className="px-3 py-1 rounded-[3px] bg-[#1b59a3] text-white font-bold cursor-pointer">تأكيد التأجيل</button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Close / Dismiss / Justify Modal */}
      {closeItem && (
        <div
          dir="rtl"
          className="fixed inset-0 z-[120] bg-slate-900/55 flex items-center justify-center p-3"
          onClick={() => setCloseItem(null)}
        >
          <form
            onSubmit={handleConfirmClose}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-[#84a5cc] dark:border-slate-700 rounded-[4px] overflow-hidden shadow-xl"
          >
            <div className="erp-toolbar px-3 py-2 flex items-center justify-between">
              <span className="text-xs font-bold">
                {closeItem.mode === 'resolved' ? 'تبرير وإغلاق التنبيه' : 'إغلاق / استبعاد التنبيه'}: {closeItem.item.entityName}
              </span>
              <button type="button" onClick={() => setCloseItem(null)} className="erp-btn p-1 cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="p-3 space-y-2.5 text-xs">
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                سيُسجّل هذا الإجراء في سجل الرقابة والتدقيق مع اسمك والسبب، ويمكنك إعادة فتحه لاحقاً من تبويب «المغلقة والمستبعدة».
              </p>
              <textarea
                required
                rows={3}
                value={closeReason}
                onChange={(e) => setCloseReason(e.target.value)}
                placeholder="اكتب السبب أو التبرير الإلزامي..."
                className="erp-input w-full px-2 py-1.5"
              />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setCloseItem(null)} className="erp-btn px-3 py-1 font-bold cursor-pointer">إلغاء</button>
                <button type="submit" className="px-3 py-1 rounded-[3px] bg-slate-800 hover:bg-slate-900 text-white font-bold cursor-pointer">حفظ وإغلاق</button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Quick Receipt Modal */}
      {receiptItem && (
        <div
          dir="rtl"
          className="fixed inset-0 z-[120] bg-slate-900/55 flex items-center justify-center p-3"
          onClick={() => setReceiptItem(null)}
        >
          <form
            onSubmit={handleSubmitReceipt}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-[#84a5cc] dark:border-slate-700 rounded-[4px] overflow-hidden shadow-xl"
          >
            <div className="erp-toolbar px-3 py-2 flex items-center justify-between">
              <span className="text-xs font-bold">سند قبض سريع: {receiptItem.entityName}</span>
              <button type="button" onClick={() => setReceiptItem(null)} className="erp-btn p-1 cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="p-3 space-y-2.5 text-xs">
              <div>
                <label className="font-bold block mb-1">المبلغ المقبوض ({symbol}) *</label>
                <input
                  type="number"
                  required
                  min="0.01"
                  step="any"
                  value={receiptAmount}
                  onChange={(e) => setReceiptAmount(e.target.value)}
                  className="erp-input w-full px-2 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="font-bold block mb-1">الصندوق المستلم *</label>
                <select
                  required
                  value={receiptCashboxId}
                  onChange={(e) => setReceiptCashboxId(e.target.value)}
                  className="erp-input w-full px-2 py-1.5"
                >
                  {state.cashboxes
                    .filter((cb) => isAdmin || cb.branchId === receiptItem.branchId)
                    .map((cb) => (
                      <option key={cb.id} value={cb.id}>{cb.name}</option>
                    ))}
                </select>
              </div>
              <div>
                <label className="font-bold block mb-1">البيان</label>
                <input
                  type="text"
                  value={receiptNotes}
                  onChange={(e) => setReceiptNotes(e.target.value)}
                  className="erp-input w-full px-2 py-1.5"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setReceiptItem(null)} className="erp-btn px-3 py-1 font-bold cursor-pointer">إلغاء</button>
                <button type="submit" className="px-3 py-1 rounded-[3px] bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer">ترحيل سند القبض</button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Cashbox Adjustment JE Modal */}
      {adjustItem && adjustItem.cashboxMeta && (
        <div
          dir="rtl"
          className="fixed inset-0 z-[120] bg-slate-900/55 flex items-center justify-center p-3"
          onClick={() => setAdjustItem(null)}
        >
          <form
            onSubmit={handleConfirmCashboxAdjustment}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-[#84a5cc] dark:border-slate-700 rounded-[4px] overflow-hidden shadow-xl"
          >
            <div className="erp-toolbar px-3 py-2 flex items-center justify-between">
              <span className="text-xs font-bold">تسوية فارق الصندوق بقيد: {adjustItem.cashboxMeta.cashboxName}</span>
              <button type="button" onClick={() => setAdjustItem(null)} className="erp-btn p-1 cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="p-3 space-y-2.5 text-xs">
              <div className="p-2 rounded-[3px] bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800">
                قيمة الفارق: <strong className="font-mono">{formatMoney(adjustItem.cashboxMeta.varianceAmount, symbol)}</strong>
                {' '}({adjustItem.cashboxMeta.varianceAmount < 0 ? 'قيد عجز صندوق' : 'قيد زيادة صندوق'})
              </div>
              <div>
                <label className="font-bold block mb-1">البيان / التبرير المحاسبي *</label>
                <textarea
                  required
                  rows={2}
                  value={adjustNote}
                  onChange={(e) => setAdjustNote(e.target.value)}
                  placeholder="سبب العجز أو الزيادة..."
                  className="erp-input w-full px-2 py-1.5"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setAdjustItem(null)} className="erp-btn px-3 py-1 font-bold cursor-pointer">إلغاء</button>
                <button type="submit" className="px-3 py-1 rounded-[3px] bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer">إنشاء القيد وإغلاق التنبيه</button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function UsersIcon() {
  return <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />;
}
