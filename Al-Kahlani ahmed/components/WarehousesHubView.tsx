import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  ClipboardCheck,
  FileText,
  PackagePlus,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Trash2,
  Users,
  Warehouse as WarehouseIcon,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { DEFAULT_BRAND_LOGO } from '../assets/brandLogo';
import { getBranchPrintHeader } from '../utils/erpHelpers';
import { filterWarehousesForUser, hasBranchPermission } from '../utils/rbacNumbering';
import { formatMoney, getItemTotalStock, scopeByBranch } from '../utils/rules';
import { formatMixedUnitBreakdown } from '../utils/inventoryUnitsService';
import { WarehouseEntriesView } from './WarehouseEntriesView';
import { TransfersView } from './TransfersView';
import { StocktakePanel } from './StocktakePanel';
import { AdminBranchScopeBar } from './ui/AdminBranchScopeBar';

type WarehousesTab = 'list' | 'entries' | 'transfers' | 'stocktake' | 'reports';

export function WarehousesHubView() {
  const {
    state,
    currentUser,
    activeBranchId,
    setActiveBranchId,
    setActiveNav,
    workingBranchId,
    saveWarehouse,
    deleteWarehouse,
    reconcileAndSyncInventoryQuantities,
    deepLink,
    clearDeepLink,
    pendingStocktakeAlerts,
    jumpToRecord,
    pushToast,
  } = useStore();

  const [tab, setTab] = useState<WarehousesTab>('list');
  const [focusStocktakeId, setFocusStocktakeId] = useState<string | undefined>(undefined);
  const [reportMode, setReportMode] = useState<'summary' | 'detailed'>('summary');
  const [selectedReportWhId, setSelectedReportWhId] = useState<string>('all');

  const [editingWhId, setEditingWhId] = useState<string | null>(null);
  const [whName, setWhName] = useState('');
  const [whLocation, setWhLocation] = useState('');
  const [whBranchId, setWhBranchId] = useState('');
  const [whIsPrimary, setWhIsPrimary] = useState(false);
  const [whAssignedUserIds, setWhAssignedUserIds] = useState<string[]>([]);

  const effectiveFormBranchId =
    currentUser?.role === 'admin'
      ? whBranchId || (workingBranchId !== 'all' ? workingBranchId : state.branches[0]?.id || '')
      : currentUser?.branchId || workingBranchId;

  useEffect(() => {
    if (!editingWhId && currentUser) {
      const nextDefault =
        currentUser.role === 'admin'
          ? workingBranchId !== 'all'
            ? workingBranchId
            : state.branches[0]?.id || ''
          : currentUser.branchId;
      setWhBranchId(nextDefault);
    }
  }, [workingBranchId, editingWhId, currentUser, state.branches]);

  useEffect(() => {
    if (!deepLink) return;
    if (deepLink.nav === 'warehouses' || (deepLink.nav === 'inventory' && deepLink.tab === 'stocktake')) {
      if (deepLink.tab === 'stocktake') {
        setTab('stocktake');
        if (deepLink.recordId) setFocusStocktakeId(deepLink.recordId);
      } else if (deepLink.tab === 'entries') {
        setTab('entries');
      } else if (deepLink.tab === 'transfers') {
        setTab('transfers');
      } else if (deepLink.tab === 'reports') {
        setTab('reports');
        if (deepLink.recordId) setSelectedReportWhId(deepLink.recordId);
      }
      clearDeepLink();
    }
  }, [deepLink, clearDeepLink]);

  const symbol = state.settings.currencySymbol;
  const workingBranch = state.branches.find((b) => b.id === workingBranchId) ?? null;

  const workingWarehouses = useMemo(
    () =>
      filterWarehousesForUser(
        state.warehouses.filter((w) => w.branchId === workingBranchId),
        currentUser
      ),
    [state.warehouses, workingBranchId, currentUser]
  );

  const scopedWarehouses = useMemo(() => {
    if (!currentUser) return [];
    return filterWarehousesForUser(
      scopeByBranch(state.warehouses, activeBranchId, currentUser.role, currentUser.branchId),
      currentUser
    );
  }, [state.warehouses, activeBranchId, currentUser]);

  const scopedItems = useMemo(() => {
    if (!currentUser) return [];
    return scopeByBranch(state.items, activeBranchId, currentUser.role, currentUser.branchId);
  }, [state.items, activeBranchId, currentUser]);

  const canManageWh = currentUser
    ? hasBranchPermission(currentUser, effectiveFormBranchId || workingBranchId, 'canManageWarehouses')
    : false;
  const canViewCost = currentUser
    ? currentUser.role === 'admin' || Boolean(currentUser.canViewCostPrice)
    : false;

  const branchUsersForForm = useMemo(
    () =>
      state.users.filter(
        (u) =>
          u.isActive !== false &&
          u.role !== 'admin' &&
          (u.branchId === effectiveFormBranchId ||
            Boolean(u.branchAssignments && u.branchAssignments[effectiveFormBranchId]))
      ),
    [state.users, effectiveFormBranchId]
  );

  const resetWarehouseForm = () => {
    setEditingWhId(null);
    setWhName('');
    setWhLocation('');
    setWhIsPrimary(false);
    setWhAssignedUserIds([]);
    if (currentUser?.role === 'admin') {
      setWhBranchId(workingBranchId !== 'all' ? workingBranchId : state.branches[0]?.id || '');
    }
  };

  const handleEditWarehouse = (w: (typeof state.warehouses)[number]) => {
    setEditingWhId(w.id);
    setWhName(w.name);
    setWhLocation(w.location || '');
    setWhBranchId(w.branchId);
    setWhIsPrimary(Boolean(w.isPrimary));
    setWhAssignedUserIds(w.assignedUserIds || []);
  };

  const handleSaveWarehouse = (e: React.FormEvent) => {
    e.preventDefault();
    if (!whName.trim()) return;
    const targetBranch = effectiveFormBranchId;
    if (!targetBranch) {
      pushToast('error', 'يرجى إنشاء فرع أولاً أو اختيار الفرع المرتبط بالمخزن.');
      return;
    }
    const existingInBranch = state.warehouses.filter((w) => w.branchId === targetBranch);
    const res = saveWarehouse({
      id: editingWhId || undefined,
      branchId: targetBranch,
      name: whName.trim(),
      location: whLocation.trim() || state.branches.find((b) => b.id === targetBranch)?.city || 'غير محدد',
      isPrimary: editingWhId ? whIsPrimary : whIsPrimary || existingInBranch.length === 0,
      assignedUserIds: whAssignedUserIds,
    });
    if (!res.ok && res.error) {
      pushToast('error', res.error);
      return;
    }
    resetWarehouseForm();
  };

  const toggleAssignedUser = (uid: string) => {
    setWhAssignedUserIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  // Warehouse report computations
  const reportWarehouses = useMemo(() => {
    if (selectedReportWhId === 'all') return scopedWarehouses;
    return scopedWarehouses.filter((w) => w.id === selectedReportWhId);
  }, [scopedWarehouses, selectedReportWhId]);

  const warehouseReportRows = useMemo(() => {
    return reportWarehouses.map((w) => {
      const br = state.branches.find((b) => b.id === w.branchId);
      const whItems = scopedItems.filter((i) => i.branchId === w.branchId);
      let totalUnits = 0;
      let costValue = 0;
      let sellValue = 0;
      let stockedSkus = 0;
      let lowCount = 0;
      for (const it of whItems) {
        const qty = Number(it.stockByWarehouse[w.id] || 0);
        if (qty > 0) stockedSkus += 1;
        if (getItemTotalStock(it) <= it.reorderLevel) lowCount += 1;
        totalUnits += qty;
        costValue += qty * it.costPrice;
        sellValue += qty * it.sellPrice;
      }
      const unitBreakdown = formatMixedUnitBreakdown(whItems, (it) => Number(it.stockByWarehouse[w.id] || 0));
      return {
        warehouse: w,
        branchName: br?.name || '—',
        totalUnits,
        unitBreakdown,
        costValue,
        sellValue,
        stockedSkus,
        lowCount,
      };
    });
  }, [reportWarehouses, scopedItems, state.branches]);

  const detailedStockRows = useMemo(() => {
    const rows: Array<{
      key: string;
      itemId: string;
      branchId: string;
      warehouseName: string;
      branchName: string;
      code: string;
      name: string;
      unit: string;
      qty: number;
      costValue: number;
      sellValue: number;
    }> = [];
    for (const w of reportWarehouses) {
      const brName = state.branches.find((b) => b.id === w.branchId)?.name || '—';
      for (const it of scopedItems) {
        if (it.branchId !== w.branchId) continue;
        const qty = Number(it.stockByWarehouse[w.id] || 0);
        rows.push({
          key: `${w.id}-${it.id}`,
          itemId: it.id,
          branchId: it.branchId,
          warehouseName: w.name,
          branchName: brName,
          code: it.code,
          name: it.name,
          unit: it.unit,
          qty,
          costValue: qty * it.costPrice,
          sellValue: qty * it.sellPrice,
        });
      }
    }
    return rows;
  }, [reportWarehouses, scopedItems, state.branches]);

  const activeHeader = getBranchPrintHeader(workingBranch, state.settings, DEFAULT_BRAND_LOGO);

  if (!currentUser) return null;

  return (
    <div className="space-y-4">
      <AdminBranchScopeBar
        isAdmin={currentUser.role === 'admin'}
        branches={state.branches}
        value={currentUser.role === 'admin' ? activeBranchId : currentUser.branchId}
        onChange={(bid) => setActiveBranchId(bid)}
        sectionLabel="المخازن والجرد"
        onOpenReports={() =>
          jumpToRecord({
            nav: 'reports',
            tab: 'inventory_valuation',
            branchId: currentUser.role === 'admin' ? activeBranchId : currentUser.branchId,
          })
        }
        reportsLabel="كشف المخازن والجرد"
        className="no-print"
      />
      {/* Dedicated Warehouses Domain Ribbon */}
      <div className="erp-card p-3.5 flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-2.5">
          {state.settings.showLogoOnScreen && (
            <img
              src={activeHeader.logoUrl}
              alt={activeHeader.branchName || activeHeader.companyName}
              className="w-8 h-8 rounded-[3px] object-contain bg-white border border-slate-200 dark:border-slate-700 p-0.5 shrink-0"
            />
          )}
          <div>
            <h1 className="text-sm font-display font-bold text-[#0c2747] dark:text-slate-100">
              قسم المخازن والجرد المستقل — {workingBranch?.name || 'جميع الفروع'}
            </h1>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              إدارة مخازن الفرع، أذونات الإدخال والتوريد، التحويل بين المخازن، محاضر الجرد، والتقارير الإجمالية والتفصيلية
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg overflow-x-auto max-w-full text-xs">
          <button
            type="button"
            onClick={() => setTab('list')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold cursor-pointer whitespace-nowrap ${
              tab === 'list'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <WarehouseIcon className="w-3.5 h-3.5" />
            <span>المخازن</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('entries')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold cursor-pointer whitespace-nowrap ${
              tab === 'entries'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <PackagePlus className="w-3.5 h-3.5" />
            <span>أذونات الإدخال والتوريد</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('transfers')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold cursor-pointer whitespace-nowrap ${
              tab === 'transfers'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            <span>التحويل بين المخازن</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('stocktake')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold cursor-pointer whitespace-nowrap ${
              tab === 'stocktake'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <ClipboardCheck className="w-3.5 h-3.5" />
            <span>جرد ومطابقة المخزن</span>
            {pendingStocktakeAlerts.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-[2px] bg-red-600 text-white text-[10px] font-bold num">
                {pendingStocktakeAlerts.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab('reports')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold cursor-pointer whitespace-nowrap ${
              tab === 'reports'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>تقارير المخازن</span>
          </button>
        </div>
      </div>

      {/* TAB 1: Warehouses List & Creation (No counts displayed on warehouse list screen) */}
      {tab === 'list' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {canManageWh ? (
            <form
              onSubmit={handleSaveWarehouse}
              className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-display font-bold text-sm text-slate-900 dark:text-slate-100">
                  <Plus className="w-4 h-4 text-brand-600" />
                  <span>{editingWhId ? 'تعديل بيانات المخزن' : 'إضافة مخزن جديد'}</span>
                </div>
                {editingWhId && (
                  <button
                    type="button"
                    onClick={resetWarehouseForm}
                    className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    إلغاء التعديل
                  </button>
                )}
              </div>

              <div>
                <label className="block font-medium mb-1">الفرع المرتبط بالمخزن *</label>
                <select
                  aria-label="الفرع المرتبط بالمخزن"
                  value={effectiveFormBranchId}
                  disabled={currentUser.role !== 'admin'}
                  onChange={(e) => {
                    setWhBranchId(e.target.value);
                    setWhAssignedUserIds([]);
                  }}
                  required
                  className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg font-semibold disabled:opacity-60"
                >
                  {state.branches.length === 0 ? (
                    <option value="">لا توجد فروع مسجلة بعد</option>
                  ) : (
                    state.branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div>
                <label className="block font-medium mb-1">اسم المخزن *</label>
                <input
                  type="text"
                  value={whName}
                  onChange={(e) => setWhName(e.target.value)}
                  placeholder="مثال: المخزن الرئيسي أو المخزن المبرد"
                  required
                  className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>

              <div>
                <label className="block font-medium mb-1">الموقع / العنوان</label>
                <input
                  type="text"
                  value={whLocation}
                  onChange={(e) => setWhLocation(e.target.value)}
                  placeholder="الشارع أو الحي"
                  className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>

              <label className="flex items-center gap-2 py-1 font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={whIsPrimary}
                  onChange={(e) => setWhIsPrimary(e.target.checked)}
                  className="rounded border-slate-300 text-brand-600"
                />
                <span>تعيين كمخزن أساسي لهذا الفرع</span>
              </label>

              <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
                  <Users className="w-3.5 h-3.5 text-brand-600" />
                  <span>ربط المستخدمين بالمخزن (اختياري)</span>
                </div>
                <p className="text-[10.5px] text-slate-500 leading-relaxed">
                  اترك التحديد فارغاً للسماح لجميع مستخدمي الفرع بالعمل على هذا المخزن، أو اختر مستخدمين محددين لحصر الوصول بهم (المدير العام يصل دائماً).
                </p>
                {branchUsersForForm.length === 0 ? (
                  <div className="text-[11px] text-slate-400 py-1">
                    لا يوجد مستخدمون مسجلون في هذا الفرع بعد.
                  </div>
                ) : (
                  <div className="max-h-36 overflow-y-auto space-y-1 p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60">
                    {branchUsersForForm.map((u) => (
                      <label
                        key={u.id}
                        className="flex items-center gap-2 py-0.5 text-[11px] cursor-pointer hover:text-brand-700"
                      >
                        <input
                          type="checkbox"
                          checked={whAssignedUserIds.includes(u.id)}
                          onChange={() => toggleAssignedUser(u.id)}
                          className="rounded border-slate-300 text-brand-600"
                        />
                        <span className="font-semibold">{u.fullName}</span>
                        <span className="text-slate-400">({u.username})</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={state.branches.length === 0}
                className="w-full h-9 bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white font-bold rounded-lg cursor-pointer"
              >
                {editingWhId ? 'حفظ التعديلات' : 'حفظ وإضافة المخزن'}
              </button>
            </form>
          ) : (
            <div className="lg:col-span-4 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 rounded-xl p-4 text-xs text-amber-900 dark:text-amber-200">
              صلاحية إضافة مخازن جديدة مقتصرة على من يملك صلاحية «إدارة المخازن».
            </div>
          )}

          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-display font-bold text-sm">المخازن المسجلة</span>
              {canManageWh && (
                <button
                  type="button"
                  data-testid="wh-reconcile-inventory-btn"
                  onClick={() => reconcileAndSyncInventoryQuantities(activeBranchId)}
                  className="erp-btn inline-flex items-center gap-1.5 h-8 px-3 text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-[#1b59a3] dark:text-sky-400" />
                  <span>فحص ومزامنة الكميات</span>
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-right py-2.5 px-4 font-medium sticky right-0 z-10 bg-slate-50 dark:bg-slate-800/90">اسم المخزن</th>
                    <th className="text-right py-2.5 px-4 font-medium">الفرع</th>
                    <th className="text-right py-2.5 px-4 font-medium">الموقع</th>
                    <th className="text-right py-2.5 px-4 font-medium">المستخدمون المرتبطون</th>
                    {canManageWh && (
                      <th className="text-center py-2.5 px-3 font-medium whitespace-nowrap">إجراءات</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {scopedWarehouses.length === 0 ? (
                    <tr>
                      <td
                        colSpan={canManageWh ? 5 : 4}
                        className="py-10 text-center text-slate-400"
                      >
                        لا توجد مخازن مسجلة بعد — أنشئ مخزناً من النموذج المجاور واربطه بالفرع والمستخدمين.
                      </td>
                    </tr>
                  ) : (
                    scopedWarehouses.map((w) => {
                      const linkedNames =
                        w.assignedUserIds && w.assignedUserIds.length > 0
                          ? w.assignedUserIds
                              .map((uid) => state.users.find((u) => u.id === uid)?.fullName)
                              .filter(Boolean)
                              .join('، ')
                          : 'جميع مستخدمي الفرع';
                      return (
                        <tr key={w.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-3 px-4 font-semibold sticky right-0 bg-white dark:bg-slate-900">
                            {w.name}
                            {w.isPrimary && (
                              <span className="text-emerald-700 dark:text-emerald-400 font-normal mr-1.5">
                                · أساسي
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                            {state.branches.find((b) => b.id === w.branchId)?.name || '—'}
                          </td>
                          <td className="py-3 px-4 text-slate-500 whitespace-nowrap">{w.location || '—'}</td>
                          <td className="py-3 px-4 text-[11px] text-slate-700 dark:text-slate-300">
                            {linkedNames || 'جميع مستخدمي الفرع'}
                          </td>
                          {canManageWh && (
                            <td className="py-3 px-3 text-center whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  aria-label={`تعديل مخزن ${w.name}`}
                                  onClick={() => handleEditWarehouse(w)}
                                  className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 hover:text-brand-600 cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`حذف مخزن ${w.name}`}
                                  onClick={() => {
                                    const res = deleteWarehouse(w.id);
                                    if (!res.ok && res.error) pushToast('error', res.error);
                                  }}
                                  className="p-1.5 rounded hover:bg-red-50 dark:hover:bg-red-950/40 text-slate-500 hover:text-red-600 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Warehouse Inbound / Dispatch Entries */}
      {tab === 'entries' && <WarehouseEntriesView />}

      {/* TAB 3: Stock Transfers between Warehouses */}
      {tab === 'transfers' && <TransfersView initialTab="stock" lockTab={true} />}

      {/* TAB 4: Stocktake Reconciliation */}
      {tab === 'stocktake' && <StocktakePanel focusReportId={focusStocktakeId} />}

      {/* TAB 5: Warehouses Summary / Detailed Report */}
      {tab === 'reports' && (
        <div className="space-y-4 text-xs">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 no-print">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => setReportMode('summary')}
                  className={`px-3 py-1 rounded-md font-bold cursor-pointer ${
                    reportMode === 'summary'
                      ? 'bg-white dark:bg-slate-900 text-brand-700 dark:text-emerald-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  تقرير إجمالي للمخازن
                </button>
                <button
                  type="button"
                  onClick={() => setReportMode('detailed')}
                  className={`px-3 py-1 rounded-md font-bold cursor-pointer ${
                    reportMode === 'detailed'
                      ? 'bg-white dark:bg-slate-900 text-brand-700 dark:text-emerald-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  كشف تفصيلي بالأصناف
                </button>
              </div>
              <select
                aria-label="تصفية التقرير حسب المخزن"
                value={selectedReportWhId}
                onChange={(e) => setSelectedReportWhId(e.target.value)}
                className="h-9 px-3 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg font-semibold"
              >
                <option value="all">جميع المخازن المعروضة ({scopedWarehouses.length})</option>
                {scopedWarehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canManageWh && (
                <button
                  type="button"
                  onClick={() => reconcileAndSyncInventoryQuantities(activeBranchId)}
                  className="erp-btn inline-flex items-center gap-1.5 h-9 px-3 text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-[#1b59a3] dark:text-sky-400" />
                  <span>فحص ومزامنة الكميات</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 h-9 px-4 bg-brand-600 hover:bg-brand-700 text-white font-bold rounded-lg cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>طباعة التقرير</span>
              </button>
            </div>
          </div>

          {reportMode === 'summary' ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 font-display font-bold text-sm">
                الملخص الإجمالي لأرصدة وتقييم المخازن
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="text-right py-2.5 px-4 font-medium sticky right-0 z-10 bg-slate-50 dark:bg-slate-800/90">المخزن</th>
                      <th className="text-right py-2.5 px-4 font-medium">الفرع</th>
                      <th className="text-center py-2.5 px-3 font-medium">أصناف متوفرة</th>
                      <th className="text-center py-2.5 px-3 font-medium whitespace-nowrap">تفصيل الرصيد بالوحدات</th>
                      {canViewCost && <th className="text-left py-2.5 px-4 font-medium">القيمة بالتكلفة</th>}
                      <th className="text-left py-2.5 px-4 font-medium">القيمة بسعر البيع</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {warehouseReportRows.map((row) => (
                      <tr key={row.warehouse.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-4 font-bold sticky right-0 bg-white dark:bg-slate-900 whitespace-nowrap">{row.warehouse.name}</td>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400 whitespace-nowrap">{row.branchName}</td>
                        <td className="py-2.5 px-3 text-center num font-semibold">{row.stockedSkus}</td>
                        <td className="py-2.5 px-3 text-center text-[11px] font-bold text-brand-700 dark:text-emerald-400 whitespace-nowrap">
                          {row.unitBreakdown}
                        </td>
                        {canViewCost && (
                          <td className="py-2.5 px-4 text-left num font-semibold">
                            {formatMoney(row.costValue, symbol)}
                          </td>
                        )}
                        <td className="py-2.5 px-4 text-left num font-bold">
                          {formatMoney(row.sellValue, symbol)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 font-display font-bold text-sm">
                الكشف التفصيلي للأصناف داخل المخازن ({detailedStockRows.length} سطر)
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="text-right py-2.5 px-3 font-medium">المخزن</th>
                      <th className="text-right py-2.5 px-3 font-medium">الكود</th>
                      <th className="text-right py-2.5 px-3 font-medium">الصنف</th>
                      <th className="text-center py-2.5 px-3 font-medium">الوحدة</th>
                      <th className="text-center py-2.5 px-3 font-medium">الرصيد المتاح</th>
                      {canViewCost && <th className="text-left py-2.5 px-3 font-medium">قيمة التكلفة</th>}
                      <th className="text-left py-2.5 px-3 font-medium">قيمة البيع</th>
                      <th className="text-center py-2.5 px-2 font-medium no-print">الكشف</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {detailedStockRows.map((r) => (
                      <tr key={r.key} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-2 px-3 text-slate-600 dark:text-slate-400">{r.warehouseName}</td>
                        <td className="py-2 px-3 font-mono text-slate-500">{r.code}</td>
                        <td className="py-2 px-3 font-semibold">{r.name}</td>
                        <td className="py-2 px-3 text-center">{r.unit}</td>
                        <td className="py-2 px-3 text-center num font-bold text-brand-700 dark:text-emerald-400">
                          {r.qty}
                        </td>
                        {canViewCost && (
                          <td className="py-2 px-3 text-left num">{formatMoney(r.costValue, symbol)}</td>
                        )}
                        <td className="py-2 px-3 text-left num font-semibold">
                          {formatMoney(r.sellValue, symbol)}
                        </td>
                        <td className="py-2 px-2 text-center no-print">
                          <button
                            type="button"
                            title="عرض كشف وسجل الصنف"
                            aria-label={`كشف حركة ${r.name}`}
                            onClick={() =>
                              jumpToRecord({
                                nav: 'reports',
                                tab: 'single_item_trace',
                                branchId: r.branchId,
                                recordId: r.itemId,
                              })
                            }
                            className="px-1.5 py-1 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded inline-flex items-center gap-1 text-[10px] font-bold cursor-pointer"
                          >
                            <FileText className="w-3 h-3" />
                            <span>سجل</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
