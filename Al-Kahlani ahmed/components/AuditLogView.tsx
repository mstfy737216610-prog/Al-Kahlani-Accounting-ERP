import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpLeft,
  CheckCircle2,
  Download,
  Filter,
  History,
  Lock,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import type { AuditAction, AuditLogEntry } from '../types/accounting';
import { verifyAuditHashChain } from '../utils/alertsOversightEngine';
import { getRoleLabel } from '../utils/rules';
import { hasBranchPermission } from '../utils/rbacNumbering';

import { SmartDateRangeBar } from './ui/SmartDateRangeBar';
import {
  isDateInRange,
  resolveDateRangePreset,
  type DateRangePreset,
} from '../utils/dateFilterHelpers';
import { formatMoney } from '../utils/rules';

type AuditFilterTab =
  | 'all'
  | 'updates'
  | 'deletes'
  | 'overrides'
  | 'login_failed'
  | 'admin_fingerprints'
  | 'customer_oversight';

const ACTION_LABELS: Record<AuditAction, string> = {
  create: 'إضافة',
  update: 'تعديل',
  delete: 'حذف',
  override: 'تجاوز صلاحية',
  transfer: 'تحويل',
  receive: 'استلام',
  login: 'دخول',
  logout: 'خروج',
  login_failed: 'دخول فاشل',
  restore: 'استعادة',
  subscription: 'اشتراك',
};

const ACTION_BADGE_CLASSES: Record<AuditAction, string> = {
  create: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800',
  update: 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800',
  delete: 'bg-red-50 text-red-800 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800',
  override: 'bg-amber-50 text-amber-900 border-amber-300 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800',
  transfer: 'bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800',
  receive: 'bg-teal-50 text-teal-800 border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800',
  login: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  logout: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700',
  login_failed: 'bg-rose-100 text-rose-900 border-rose-300 dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-800',
  restore: 'bg-purple-50 text-purple-800 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800',
  subscription: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800',
};

export function AuditLogView() {
  const {
    state,
    currentUser,
    activeBranchId,
    todayIso,
    jumpToRecord,
    acknowledgeAdminOverride,
  } = useStore();

  const [tab, setTab] = useState<AuditFilterTab>('all');
  const [search, setSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState<string>(
    activeBranchId !== 'all' ? activeBranchId : 'all'
  );
  const [dateRange, setDateRange] = useState(() =>
    resolveDateRangePreset('all', todayIso || new Date().toISOString().slice(0, 10))
  );
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);
  const [pageSize, setPageSize] = useState<number>(30);

  const isAdmin = currentUser?.role === 'admin';
  const canViewAudit = currentUser
    ? isAdmin ||
      Boolean(currentUser.permissions?.canViewAuditLogs) ||
      hasBranchPermission(currentUser, currentUser.branchId, 'canViewBranchAuditLog')
    : false;

  const accessibleLogs = useMemo(() => {
    if (!currentUser) return [];
    const baseLogs = state.auditLogs || [];
    if (isAdmin) return baseLogs;
    return baseLogs.filter((entry) => entry.branchId === currentUser.branchId);
  }, [state.auditLogs, isAdmin, currentUser]);

  const chainResult = useMemo(
    () => verifyAuditHashChain(accessibleLogs),
    [accessibleLogs]
  );

  const effectiveBranchFilter = isAdmin ? branchFilter : currentUser?.branchId || '';

  // Independent Customer Oversight list (NEVER filtered by single day date — shows all suspended/over-limit/high-debt customers)
  const customerOversightRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (state.customers || []).filter((c) => {
      if (effectiveBranchFilter !== 'all' && c.branchId !== effectiveBranchFilter) return false;
      const isSuspended = Boolean(c.isSuspended);
      const isOverLimit = Number(c.creditLimit) > 0 && Number(c.balance) > Number(c.creditLimit);
      const hasAlertFlag = isSuspended || isOverLimit || Number(c.balance) > 0;
      if (!hasAlertFlag) return false;
      if (q) {
        const hay = `${c.name} ${c.code || ''} ${c.phone || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).sort((a, b) => {
      const aSusp = a.isSuspended ? 1 : 0;
      const bSusp = b.isSuspended ? 1 : 0;
      if (aSusp !== bSusp) return bSusp - aSusp;
      return (Number(b.balance) || 0) - (Number(a.balance) || 0);
    });
  }, [state.customers, effectiveBranchFilter, search]);

  const scopedLogs = useMemo(() => {
    if (tab === 'customer_oversight') return [];
    return accessibleLogs.filter((entry) => {
      if (effectiveBranchFilter !== 'all' && entry.branchId !== effectiveBranchFilter) {
        return false;
      }
      if (!isDateInRange(entry.timestamp, dateRange.fromDate, dateRange.toDate)) {
        return false;
      }
      if (tab === 'updates' && entry.action !== 'update') return false;
      if (tab === 'deletes' && entry.action !== 'delete') return false;
      if (tab === 'overrides' && entry.action !== 'override' && entry.severity !== 'warning' && entry.severity !== 'critical') {
        return false;
      }
      if (tab === 'login_failed' && entry.action !== 'login_failed') return false;
      if (tab === 'admin_fingerprints' && !entry.isAdminOverride) return false;

      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const hay = `${entry.userName} ${entry.entityLabel} ${entry.entityType} ${entry.notes || ''} ${entry.oldValue || ''} ${entry.newValue || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [accessibleLogs, effectiveBranchFilter, tab, search, dateRange.fromDate, dateRange.toDate]);

  const counts = useMemo(() => {
    return {
      all: accessibleLogs.length,
      updates: accessibleLogs.filter((e) => e.action === 'update').length,
      deletes: accessibleLogs.filter((e) => e.action === 'delete').length,
      overrides: accessibleLogs.filter(
        (e) => e.action === 'override' || e.severity === 'warning' || e.severity === 'critical'
      ).length,
      login_failed: accessibleLogs.filter((e) => e.action === 'login_failed').length,
      admin_fingerprints: accessibleLogs.filter((e) => Boolean(e.isAdminOverride)).length,
    };
  }, [accessibleLogs]);

  const visibleRows = scopedLogs.slice(0, pageSize);
  const selectedEntry: AuditLogEntry | null =
    scopedLogs.find((e) => e.id === selectedEntryId) ?? visibleRows[0] ?? null;

  const getBranchName = (bId: string | null) => {
    if (!bId) return 'عام / النظام';
    return state.branches.find((b) => b.id === bId)?.name || bId;
  };

  const exportCsv = () => {
    const header = ['التاريخ والوقت', 'المستخدم', 'الدور', 'الفرع', 'الإجراء', 'الكيان', 'البيان', 'ملاحظات', 'بصمة التجزئة'];
    const lines = scopedLogs.map((l) =>
      [
        l.timestamp.replace('T', ' ').slice(0, 19),
        l.userName,
        getRoleLabel(l.userRole),
        getBranchName(l.branchId),
        ACTION_LABELS[l.action] || l.action,
        l.entityType,
        l.entityLabel,
        l.notes || '',
        l.rowHash ? l.rowHash.slice(0, 16) : 'legacy',
      ]
        .map((c) => `"${String(c).replace(/"/g, '""')}"`)
        .join(',')
    );
    const csv = '\uFEFF' + [header.join(','), ...lines].join('\n');
    const filename = `audit-log-${new Date().toISOString().slice(0, 10)}.csv`;
    const androidBridge =
      typeof window !== 'undefined'
        ? (window as unknown as {
            AlKahlaniAndroid?: { saveTextFile?: (name: string, data: string, mime: string) => boolean };
          }).AlKahlaniAndroid
        : undefined;
    if (androidBridge?.saveTextFile) {
      try {
        if (androidBridge.saveTextFile(filename, csv, 'text/csv;charset=utf-8')) return;
      } catch {
        // fall through
      }
    }
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const tabs: Array<{ id: AuditFilterTab; label: string; count: number }> = [
    { id: 'all', label: 'الكل', count: counts.all },
    { id: 'updates', label: 'التعديلات', count: counts.updates },
    { id: 'deletes', label: 'الحذف', count: counts.deletes },
    { id: 'overrides', label: 'تجاوز الحدود', count: counts.overrides },
    { id: 'login_failed', label: 'الدخول الفاشل', count: counts.login_failed },
    { id: 'admin_fingerprints', label: 'بصمات الأدمن', count: counts.admin_fingerprints },
    { id: 'customer_oversight', label: 'رقابة العملاء (مستقلة)', count: customerOversightRows.length },
  ];

  if (!currentUser) return null;

  if (!canViewAudit) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-8 text-center space-y-2 text-xs">
        <Lock className="w-8 h-8 text-red-600 mx-auto" />
        <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
          وصول محصور — سجل الرقابة والتحقق
        </h2>
        <p className="text-slate-500">
          لا تملك صلاحية استعراض سجل الرقابة والتدقيق. راجع مدير النظام لتفعيل صلاحية «عرض سجل التدقيق».
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2.5 text-xs" data-testid="audit-log-view">
      {/* Compact SHA-256 Chain Integrity Banner (admin sees full chain; branches see their own branch scope) */}
      <div
        data-testid="audit-chain-status"
        className={`px-3 py-2 rounded-[3px] border flex flex-wrap items-center justify-between gap-2 ${
          !isAdmin || chainResult.intact
            ? 'bg-emerald-50/90 dark:bg-emerald-950/35 border-emerald-300 dark:border-emerald-800 text-emerald-950 dark:text-emerald-200'
            : 'bg-red-50 dark:bg-red-950/50 border-red-400 dark:border-red-800 text-red-950 dark:text-red-200'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          {!isAdmin || chainResult.intact ? (
            <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
          ) : (
            <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 animate-pulse" />
          )}
          <div>
            <div className="font-bold">
              {isAdmin
                ? 'التحقق التشفيري لسلسلة التدقيق (SHA-256 Hash Chain)'
                : `سجل الرقابة الخاص بـ ${getBranchName(currentUser.branchId)}`}
            </div>
            <div className="text-[11px] opacity-90">
              {isAdmin
                ? chainResult.summary
                : 'معزول أمنياً — يعرض عمليات وتعديلات فرعك فقط دون إظهار الفروع الأخرى أو سجل الإدارة.'}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="px-2 py-0.5 rounded-[2px] bg-white/80 dark:bg-slate-900/70 border border-current/20 font-mono text-[10.5px] font-bold">
            {chainResult.hashedCount} / {chainResult.totalChecked} مختوم
          </span>
          <button
            type="button"
            onClick={exportCsv}
            className="erp-btn h-7 px-2.5 inline-flex items-center gap-1 font-bold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[#1b59a3]" />
            <span>تصدير CSV</span>
          </button>
        </div>
      </div>

      {/* Filter Tabs + Search Toolbar */}
      <div className="bg-white dark:bg-slate-900 border border-[#84a5cc] dark:border-slate-700 rounded-[3px] overflow-hidden">
        <div className="erp-toolbar px-2.5 py-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-2.5 py-1 rounded-[2px] text-[11px] font-bold border transition-colors cursor-pointer inline-flex items-center gap-1 ${
                  tab === t.id
                    ? 'bg-[#1b59a3] text-white border-[#154682]'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-[#9db8d6] dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <span>{t.label}</span>
                <span
                  className={`px-1 rounded-[2px] text-[10px] font-mono ${
                    tab === t.id
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {t.count}
                </span>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {isAdmin && (
              <div className="inline-flex items-center gap-1">
                <Filter className="w-3.5 h-3.5 text-[#1b59a3]" />
                <select
                  aria-label="تصفية حسب الفرع"
                  value={branchFilter}
                  onChange={(e) => setBranchFilter(e.target.value)}
                  className="erp-input h-7 px-2 text-[11px] font-semibold"
                >
                  <option value="all">كل الفروع</option>
                  {state.branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث بالمستخدم أو المستند أو الملاحظة..."
                className="erp-input h-7 pr-7 pl-2 text-[11px] w-56"
              />
            </div>
          </div>
        </div>

        {/* Date Filter Bar (hidden in Customer Oversight tab since customer status/debt is timeless) */}
        {tab !== 'customer_oversight' && (
          <div className="px-2.5 py-1.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60">
            <SmartDateRangeBar
              preset={dateRange.preset as DateRangePreset}
              fromDate={dateRange.fromDate}
              toDate={dateRange.toDate}
              todayIso={todayIso || new Date().toISOString().slice(0, 10)}
              onChange={(next) => setDateRange(next)}
              compact
            />
          </div>
        )}

        {/* Dedicated Customer Oversight Table (Completely separated from daily user logs) */}
        {tab === 'customer_oversight' ? (
          <div className="overflow-x-auto max-h-[540px] overflow-y-auto" data-testid="customer-oversight-panel">
            <div className="px-3 py-2 bg-amber-50/70 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-900 text-[11px] font-semibold text-amber-900 dark:text-amber-200">
              قائمة رقابة العملاء المستقلة — تشمل الموقوفين وتجاوز سقف الائتمان والذمم المفتوحة بغض النظر عن تاريخ اليوم.
            </div>
            {customerOversightRows.length === 0 ? (
              <div className="p-8 text-center text-slate-500">
                لا توجد حالات عملاء تتطلب رقابة حالياً ضمن هذا النطاق.
              </div>
            ) : (
              <table className="w-full text-[11.5px]">
                <thead className="sticky top-0 z-10">
                  <tr>
                    <th className="py-1.5 px-2 text-right">العميل</th>
                    <th className="py-1.5 px-2 text-right">الفرع</th>
                    <th className="py-1.5 px-2 text-center">الحالة</th>
                    <th className="py-1.5 px-2 text-left">الرصيد</th>
                    <th className="py-1.5 px-2 text-left">سقف الائتمان</th>
                    <th className="py-1.5 px-2 text-center">إجراء</th>
                  </tr>
                </thead>
                <tbody>
                  {customerOversightRows.map((c) => {
                    const overLimit = Number(c.creditLimit) > 0 && Number(c.balance) > Number(c.creditLimit);
                    return (
                      <tr key={c.id}>
                        <td className="py-1.5 px-2">
                          <div className="font-bold">{c.name}</div>
                          <div className="text-[10px] text-slate-500 font-mono">{c.phone || c.code || '—'}</div>
                        </td>
                        <td className="py-1.5 px-2 text-[11px]">{getBranchName(c.branchId)}</td>
                        <td className="py-1.5 px-2 text-center whitespace-nowrap">
                          {c.isSuspended ? (
                            <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-800 border border-red-300 text-[10px] font-bold">
                              موقوف
                            </span>
                          ) : overLimit ? (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-bold">
                              تجاوز سقف
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded bg-sky-50 text-sky-800 border border-sky-200 text-[10px] font-bold">
                              ذمة مفتوحة
                            </span>
                          )}
                        </td>
                        <td className="py-1.5 px-2 text-left font-mono font-bold text-red-700 dark:text-red-400">
                          {formatMoney(c.balance || 0, state.settings.currencySymbol)}
                        </td>
                        <td className="py-1.5 px-2 text-left font-mono">
                          {c.creditLimit ? formatMoney(c.creditLimit, state.settings.currencySymbol) : '—'}
                        </td>
                        <td className="py-1.5 px-2 text-center">
                          <button
                            type="button"
                            onClick={() =>
                              jumpToRecord({
                                nav: 'parties',
                                tab: 'customers',
                                recordId: c.id,
                                branchId: c.branchId,
                              })
                            }
                            className="erp-btn px-2 py-0.5 text-[10.5px] font-bold cursor-pointer"
                          >
                            فتح الحساب
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        ) : (
        /* Main Split: Compact Dense Table + Before/After Diff Inspector */
        <div className="grid grid-cols-1 xl:grid-cols-12">
          <div className="xl:col-span-8 border-l border-[#c6d8ec] dark:border-slate-800 overflow-x-auto max-h-[540px] overflow-y-auto">
            {visibleRows.length === 0 ? (
              <div className="p-8 text-center text-slate-500">
                <History className="w-7 h-7 mx-auto mb-1.5 opacity-40" />
                لا توجد سجلات رقابية مطابقة للتصفية الحالية.
              </div>
            ) : (
              <table className="w-full text-[11.5px]">
                <thead className="sticky top-0 z-10">
                  <tr>
                    <th className="py-1.5 px-2 text-right">الوقت</th>
                    <th className="py-1.5 px-2 text-right">المستخدم</th>
                    <th className="py-1.5 px-2 text-center">الإجراء</th>
                    <th className="py-1.5 px-2 text-right">العملية / السجل</th>
                    <th className="py-1.5 px-2 text-right">الفرع</th>
                    <th className="py-1.5 px-2 text-center">البصمة</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((entry) => {
                    const isSelected = selectedEntry?.id === entry.id;
                    const isBroken = chainResult.brokenEntryIds.includes(entry.id);
                    return (
                      <tr
                        key={entry.id}
                        onClick={() => setSelectedEntryId(entry.id)}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'erp-row-selected'
                            : isBroken
                              ? 'bg-red-50/70 dark:bg-red-950/30'
                              : ''
                        }`}
                      >
                        <td className="py-1.5 px-2 font-mono text-[10.5px] whitespace-nowrap">
                          {entry.timestamp.replace('T', ' ').slice(0, 16)}
                        </td>
                        <td className="py-1.5 px-2">
                          <div className="font-bold text-slate-900 dark:text-slate-100 truncate max-w-[130px]">
                            {entry.userName}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {getRoleLabel(entry.userRole)}
                            {entry.isAdminOverride && (
                              <span className="mr-1 text-amber-700 dark:text-amber-400 font-bold">
                                · بصمة إدارة
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-1.5 px-2 text-center whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] border text-[10px] font-bold ${
                              ACTION_BADGE_CLASSES[entry.action]
                            }`}
                          >
                            {entry.action === 'delete' && <Trash2 className="w-2.5 h-2.5" />}
                            {entry.action === 'override' && <AlertTriangle className="w-2.5 h-2.5" />}
                            <span>{ACTION_LABELS[entry.action] || entry.action}</span>
                          </span>
                        </td>
                        <td className="py-1.5 px-2">
                          <div className="font-semibold text-slate-800 dark:text-slate-200 truncate max-w-[230px]">
                            {entry.entityLabel}
                          </div>
                          {entry.notes && (
                            <div className="text-[10px] text-slate-500 truncate max-w-[230px]">
                              {entry.notes}
                            </div>
                          )}
                        </td>
                        <td className="py-1.5 px-2 text-[10.5px] whitespace-nowrap">
                          {getBranchName(entry.branchId)}
                        </td>
                        <td className="py-1.5 px-2 text-center font-mono text-[10px]">
                          {isBroken ? (
                            <span className="text-red-700 font-bold">تلاعب!</span>
                          ) : entry.rowHash ? (
                            <span
                              title={entry.rowHash}
                              className="text-emerald-700 dark:text-emerald-400"
                            >
                              #{entry.rowHash.slice(0, 6)}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            {scopedLogs.length > pageSize && (
              <div className="p-2 border-t border-slate-200 dark:border-slate-800 text-center bg-slate-50 dark:bg-slate-950">
                <button
                  type="button"
                  onClick={() => setPageSize((s) => s + 40)}
                  className="erp-btn px-3 py-1 text-[11px] font-bold cursor-pointer"
                >
                  عرض المزيد ({scopedLogs.length - pageSize} سجل متبقٍ)
                </button>
              </div>
            )}
          </div>

          {/* Right Pane: Before / After Diff Inspector */}
          <div className="xl:col-span-4 p-3 bg-slate-50/70 dark:bg-slate-950/60 space-y-2.5">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-1.5">
              <span className="font-bold text-[#0c2747] dark:text-slate-100">
                تفاصيل التغيير (قبل / بعد)
              </span>
              {selectedEntry?.targetNav && (
                <button
                  type="button"
                  onClick={() =>
                    jumpToRecord({
                      nav: selectedEntry.targetNav!,
                      tab: selectedEntry.targetTab,
                      recordId: selectedEntry.targetRecordId,
                      branchId: selectedEntry.branchId || undefined,
                    })
                  }
                  className="erp-btn px-2 py-0.5 text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>فتح السجل</span>
                  <ArrowUpLeft className="w-3 h-3" />
                </button>
              )}
            </div>

            {!selectedEntry ? (
              <div className="text-slate-500 py-8 text-center">
                اختر أي سطر من الجدول لعرض تفاصيل التعديل والبصمة التشفيرية.
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2px] space-y-1">
                  <div className="font-bold text-slate-900 dark:text-slate-100">
                    {selectedEntry.entityLabel}
                  </div>
                  <div className="text-[10.5px] text-slate-500">
                    المنفّذ: <strong className="text-slate-700 dark:text-slate-300">{selectedEntry.userName}</strong> ·{' '}
                    {getBranchName(selectedEntry.branchId)}
                  </div>
                  {selectedEntry.notes && (
                    <div className="text-[11px] text-slate-700 dark:text-slate-300 pt-1 border-t border-slate-100 dark:border-slate-800">
                      {selectedEntry.notes}
                    </div>
                  )}
                </div>

                {selectedEntry.fieldChanges && selectedEntry.fieldChanges.length > 0 ? (
                  <div className="border border-slate-200 dark:border-slate-800 rounded-[2px] overflow-hidden bg-white dark:bg-slate-900">
                    <table className="w-full text-[11px]">
                      <thead>
                        <tr>
                          <th className="py-1 px-2 text-right">الحقل</th>
                          <th className="py-1 px-2 text-right">قبل</th>
                          <th className="py-1 px-2 text-right">بعد</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selectedEntry.fieldChanges.map((fc, idx) => (
                          <tr key={idx}>
                            <td className="py-1 px-2 font-semibold">{fc.field}</td>
                            <td className="py-1 px-2 text-red-700 dark:text-red-400 line-through break-all">
                              {fc.before || '—'}
                            </td>
                            <td className="py-1 px-2 text-emerald-700 dark:text-emerald-400 font-semibold break-all">
                              {fc.after || '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (selectedEntry.oldValue || selectedEntry.newValue) ? (
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div className="p-2 bg-red-50/60 dark:bg-red-950/30 border border-red-200 dark:border-red-900 rounded-[2px]">
                      <div className="font-bold text-red-800 dark:text-red-300 mb-0.5">القيمة السابقة</div>
                      <div className="break-words">{selectedEntry.oldValue || '—'}</div>
                    </div>
                    <div className="p-2 bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 rounded-[2px]">
                      <div className="font-bold text-emerald-800 dark:text-emerald-300 mb-0.5">القيمة الجديدة</div>
                      <div className="break-words">{selectedEntry.newValue || '—'}</div>
                    </div>
                  </div>
                ) : null}

                {selectedEntry.rowHash && (
                  <div className="p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2px] font-mono text-[9.5px] space-y-1 break-all text-slate-500">
                    <div>
                      <span className="font-bold text-slate-700 dark:text-slate-300">ROW HASH: </span>
                      {selectedEntry.rowHash}
                    </div>
                    <div>
                      <span className="font-bold text-slate-700 dark:text-slate-300">PREV HASH: </span>
                      {selectedEntry.prevHash || '—'}
                    </div>
                  </div>
                )}

                {selectedEntry.isAdminOverride &&
                  !(selectedEntry.acknowledgedByUserIds || []).includes(currentUser.id) && (
                    <button
                      type="button"
                      onClick={() => acknowledgeAdminOverride(selectedEntry.id)}
                      className="w-full erp-btn-save h-8 inline-flex items-center justify-center gap-1.5 font-bold cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>تأكيد الاطلاع على بصمة الإدارة</span>
                    </button>
                  )}
              </div>
            )}
          </div>
        </div>
        )}
      </div>
    </div>
  );
}
