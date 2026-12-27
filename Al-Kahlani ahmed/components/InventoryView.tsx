import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Check,
  FileSpreadsheet,
  FileText,
  Layers,
  Pencil,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { DEFAULT_BRAND_LOGO } from '../assets/brandLogo';
import type { InventoryItem, ItemExtraUnit, ItemType, ItemUnit, SpecialItemGroup, UnitDisplayMode } from '../types/accounting';
import { getBranchPrintHeader, normalizeArabicText } from '../utils/erpHelpers';
import { filterWarehousesForUser, hasBranchPermission } from '../utils/rbacNumbering';
import { formatInventoryStockUnit, formatMixedUnitBreakdown } from '../utils/inventoryUnitsService';
import { formatMoney, getItemTotalStock, scopeByBranch } from '../utils/rules';
import {
  buildGlobalCatalogItemsForBranch,
  canMutateMasterCatalog,
  filterItemStocksForBranch,
} from '../utils/masterCatalogService';
import { ExcelImportModal } from './ExcelImportModal';
import { AdminBranchScopeBar } from './ui/AdminBranchScopeBar';

function BarcodeBars({ code }: { code: string }) {
  const bars: Array<{ x: number; w: number }> = [];
  let cursor = 2;
  const seed = `${code}*ALK`;
  for (let i = 0; i < seed.length; i++) {
    const ch = seed.charCodeAt(i);
    for (let b = 0; b < 4; b++) {
      const bit = (ch >> b) & 1;
      const w = bit ? 2.4 : 1.1;
      if ((i + b) % 2 === 0) {
        bars.push({ x: cursor, w });
      }
      cursor += w + 1.2;
    }
  }
  return (
    <svg
      viewBox={`0 0 ${Math.max(120, cursor + 2)} 38`}
      className="w-full h-10 text-slate-900 dark:text-slate-100"
      aria-label={`باركود ${code}`}
    >
      {bars.map((bar, idx) => (
        <rect key={idx} x={bar.x} y={2} width={bar.w} height={34} fill="currentColor" />
      ))}
    </svg>
  );
}

export function InventoryView() {
  const {
    state,
    currentUser,
    activeBranchId,
    setActiveBranchId,
    setActiveNav,
    workingBranchId,
    saveItem,
    deleteItem,
    reconcileAndSyncInventoryQuantities,
    saveSpecialGroup,
    deleteSpecialGroup,
    updateSettings,
    deleteCustomUnit,
    renameCustomUnit,
    deleteCustomItemGroup,
    renameCustomItemGroup,
    deepLink,
    clearDeepLink,
    jumpToRecord,
    pushToast,
  } = useStore();

  const [tab, setTab] = useState<'items' | 'units_groups' | 'special' | 'barcodes' | 'reports'>('items');
  const [reportMode, setReportMode] = useState<'summary' | 'detailed'>('summary');
  const [barcodeSearch, setBarcodeSearch] = useState('');

  const [highlightedItemId, setHighlightedItemId] = useState<string | null>(null);

  useEffect(() => {
    if (!deepLink || deepLink.nav !== 'inventory') return;
    if (deepLink.tab === 'stocktake') {
      jumpToRecord({ nav: 'warehouses', tab: 'stocktake', recordId: deepLink.recordId });
      return;
    }
    if (deepLink.recordId) {
      setTab('items');
      setSearch('');
      setFilterSpecial('all');
      setHighlightedItemId(deepLink.recordId);
    } else if (deepLink.lowStockOnly) {
      setTab('items');
      setFilterSpecial('low');
    } else if (
      deepLink.tab === 'items' ||
      deepLink.tab === 'units_groups' ||
      deepLink.tab === 'special' ||
      deepLink.tab === 'barcodes' ||
      deepLink.tab === 'reports'
    ) {
      setTab(deepLink.tab);
    }
    clearDeepLink();
  }, [deepLink, clearDeepLink, jumpToRecord]);
  const [excelModalOpen, setExcelModalOpen] = useState(false);
  const [newUnitName, setNewUnitName] = useState('');
  const [newGroupName, setNewGroupName] = useState('');
  const [editingUnit, setEditingUnit] = useState<string | null>(null);
  const [editingUnitVal, setEditingUnitVal] = useState('');
  const [editingGroup, setEditingGroup] = useState<string | null>(null);
  const [editingGroupVal, setEditingGroupVal] = useState('');
  const [search, setSearch] = useState('');
  const [filterSpecial, setFilterSpecial] = useState<'all' | 'special' | 'low'>('all');
  const [sortBy, setSortBy] = useState<'name_asc' | 'price_desc' | 'price_asc' | 'stock_asc' | 'stock_desc' | 'code_asc'>('name_asc');
  const unitDisplayMode: UnitDisplayMode = state.settings.unitDisplayMode || 'smallest';

  const availableUnits = useMemo(
    () => Array.from(new Set(state.settings.customUnits ?? [])),
    [state.settings.customUnits]
  );
  const availableItemTypes = useMemo(
    () => Array.from(new Set(state.settings.customItemGroups ?? [])),
    [state.settings.customItemGroups]
  );

  // Item modal state
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [itemModalTab, setItemModalTab] = useState<'basic' | 'pricing' | 'units'>('basic');
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [itemCode, setItemCode] = useState('');
  const [itemBarcode, setItemBarcode] = useState('');
  const [itemName, setItemName] = useState('');
  const [activeIngredient, setActiveIngredient] = useState('');
  const [unit, setUnit] = useState<ItemUnit>('');
  const [itemType, setItemType] = useState<ItemType>('');
  const [costPrice, setCostPrice] = useState('');
  const [sellPrice, setSellPrice] = useState('');
  const [minSellPrice, setMinSellPrice] = useState('');
  const [maxSellPrice, setMaxSellPrice] = useState('');
  const [extraUnits, setExtraUnits] = useState<ItemExtraUnit[]>([]);
  const [euUnit, setEuUnit] = useState('');
  const [euBarcode, setEuBarcode] = useState('');
  const [euPack, setEuPack] = useState('12');
  const [euPrice, setEuPrice] = useState('');
  const [euMinPrice, setEuMinPrice] = useState('');
  const [euMaxPrice, setEuMaxPrice] = useState('');
  const [reorderLevel, setReorderLevel] = useState('10');
  const [expiryDate, setExpiryDate] = useState('');
  const [specialGroupId, setSpecialGroupId] = useState<string>('');
  const [openingQty, setOpeningQty] = useState('0');
  const [openingWhId, setOpeningWhId] = useState('');

  // Special group form state
  const [sgEditingId, setSgEditingId] = useState<string | null>(null);
  const [sgName, setSgName] = useState('');
  const [sgDesc, setSgDesc] = useState('');
  const [sgUseGrace, setSgUseGrace] = useState(true);
  const [sgGraceDays, setSgGraceDays] = useState('60');
  const [sgUseDebt, setSgUseDebt] = useState(true);
  const [sgMaxDebt, setSgMaxDebt] = useState('1500');
  const [sgError, setSgError] = useState('');

  // Warehouse form state
  const [whName, setWhName] = useState('');
  const [whLocation, setWhLocation] = useState('');

  const symbol = state.settings.currencySymbol;
  const workingWarehouses = useMemo(
    () =>
      filterWarehousesForUser(
        state.warehouses.filter((w) => w.branchId === workingBranchId),
        currentUser
      ),
    [state.warehouses, workingBranchId, currentUser]
  );
  const workingSpecialGroups = useMemo(
    () => state.specialGroups.filter((g) => g.branchId === workingBranchId),
    [state.specialGroups, workingBranchId]
  );

  const branchWarehouseIds = useMemo(
    () => new Set(state.warehouses.filter((w) => w.branchId === workingBranchId).map((w) => w.id)),
    [state.warehouses, workingBranchId]
  );

  const scopedItems = useMemo(() => {
    if (!currentUser) return [];
    const baseItems =
      state.settings.showGlobalItemCatalogInBranches !== false && activeBranchId !== 'all'
        ? buildGlobalCatalogItemsForBranch({
            items: state.items,
            masterItems: state.masterItems,
            branchId: workingBranchId,
            branchWarehouseIds,
            role: currentUser.role,
          })
        : scopeByBranch(state.items, activeBranchId, currentUser.role, currentUser.branchId)
            .filter((i) => !i.isArchived)
            .map((i) => filterItemStocksForBranch(i, branchWarehouseIds, currentUser.role));

    const list = baseItems
      .filter((i) => {
        if (filterSpecial === 'special') return Boolean(i.specialGroupId);
        if (filterSpecial === 'low') return getItemTotalStock(i) <= i.reorderLevel;
        return true;
      })
      .filter((i) => {
        const q = search.trim().toLowerCase();
        if (!q) return true;
        return (
          i.name.toLowerCase().includes(q) ||
          i.code.toLowerCase().includes(q) ||
          (i.activeIngredient ?? '').toLowerCase().includes(q) ||
          i.itemType.includes(q)
        );
      });
    return [...list].sort((a, b) => {
      switch (sortBy) {
        case 'price_desc':
          return (b.sellPrice || 0) - (a.sellPrice || 0);
        case 'price_asc':
          return (a.sellPrice || 0) - (b.sellPrice || 0);
        case 'stock_asc':
          return getItemTotalStock(a) - getItemTotalStock(b);
        case 'stock_desc':
          return getItemTotalStock(b) - getItemTotalStock(a);
        case 'code_asc':
          return (a.code || '').localeCompare(b.code || '', 'ar');
        case 'name_asc':
        default:
          return (a.name || '').localeCompare(b.name || '', 'ar');
      }
    });
  }, [
    state.items,
    state.masterItems,
    state.settings.showGlobalItemCatalogInBranches,
    activeBranchId,
    workingBranchId,
    currentUser,
    filterSpecial,
    search,
    sortBy,
    branchWarehouseIds,
  ]);

  const workingBranch = state.branches.find((b) => b.id === workingBranchId) ?? null;
  const branchHeader = getBranchPrintHeader(workingBranch, state.settings, DEFAULT_BRAND_LOGO);

  const scopedSpecialGroups = useMemo(() => {
    if (!currentUser) return [];
    return scopeByBranch(state.specialGroups, activeBranchId, currentUser.role, currentUser.branchId);
  }, [state.specialGroups, activeBranchId, currentUser]);

  const allScopedItems = useMemo(() => {
    if (!currentUser) return [];
    if (state.settings.showGlobalItemCatalogInBranches !== false && activeBranchId !== 'all') {
      return buildGlobalCatalogItemsForBranch({
        items: state.items,
        masterItems: state.masterItems,
        branchId: workingBranchId,
        branchWarehouseIds,
        role: currentUser.role,
      });
    }
    return scopeByBranch(state.items, activeBranchId, currentUser.role, currentUser.branchId)
      .filter((i) => !i.isArchived)
      .map((i) => filterItemStocksForBranch(i, branchWarehouseIds, currentUser.role));
  }, [
    state.items,
    state.masterItems,
    state.settings.showGlobalItemCatalogInBranches,
    activeBranchId,
    workingBranchId,
    currentUser,
    branchWarehouseIds,
  ]);

  const barcodeItems = useMemo(() => {
    const q = barcodeSearch.trim().toLowerCase();
    if (!q) return allScopedItems;
    return allScopedItems.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        i.code.toLowerCase().includes(q) ||
        (i.barcode ?? '').toLowerCase().includes(q)
    );
  }, [allScopedItems, barcodeSearch]);

  const openNewItem = () => {
    setEditingItem(null);
    const branchItemsCount = state.items.filter((i) => i.branchId === workingBranchId).length;
    setItemCode(String(branchItemsCount + 1));
    setItemBarcode('');
    setItemName('');
    setActiveIngredient('');
    setUnit(availableUnits[0] || '');
    setItemType(availableItemTypes[0] || '');
    setCostPrice('');
    setSellPrice('');
    setMinSellPrice('');
    setMaxSellPrice('');
    setExtraUnits([]);
    setEuUnit(availableUnits[1] || availableUnits[0] || '');
    setEuBarcode('');
    setEuPack('12');
    setEuPrice('');
    setEuMinPrice('');
    setEuMaxPrice('');
    setReorderLevel('10');
    setExpiryDate('2028-06-30');
    setSpecialGroupId('');
    setOpeningQty('0');
    setOpeningWhId(workingWarehouses[0]?.id ?? '');
    setItemModalTab('basic');
    setItemModalOpen(true);
  };

  const openEditItem = (itm: InventoryItem) => {
    setEditingItem(itm);
    setItemCode(itm.code);
    setItemBarcode(itm.barcode ?? '');
    setItemName(itm.name);
    setActiveIngredient(itm.activeIngredient ?? '');
    setUnit(itm.unit);
    setItemType(itm.itemType);
    setCostPrice(String(itm.costPrice));
    setSellPrice(String(itm.sellPrice));
    setMinSellPrice(itm.minSellPrice !== undefined ? String(itm.minSellPrice) : '');
    setMaxSellPrice(itm.maxSellPrice !== undefined ? String(itm.maxSellPrice) : '');
    setExtraUnits(itm.extraUnits ?? []);
    setEuUnit(availableUnits[1] || availableUnits[0] || '');
    setEuBarcode('');
    setEuPack('12');
    setEuPrice('');
    setEuMinPrice('');
    setEuMaxPrice('');
    setReorderLevel(String(itm.reorderLevel));
    setExpiryDate(itm.expiryDate ?? '');
    setSpecialGroupId(itm.specialGroupId ?? '');
    setItemModalTab('basic');
    setItemModalOpen(true);
  };

  const handleAddExtraUnit = () => {
    const cleanName = euUnit.trim();
    if (!cleanName) {
      pushToast('error', 'يرجى إدخال اسم الوحدة الإضافية.');
      return;
    }
    const normNew = normalizeArabicText(cleanName);
    if (normNew === normalizeArabicText(unit || '')) {
      pushToast('error', 'لا يمكن تكرار نفس اسم الوحدة الأساسية كوحدة إضافية.');
      return;
    }
    if (extraUnits.some((u) => normalizeArabicText(u.unitName) === normNew)) {
      pushToast('error', `الوحدة «${cleanName}» مضافة مسبقاً لهذا الصنف.`);
      return;
    }
    const pack = Number(euPack);
    if (!Number.isFinite(pack) || pack <= 0 || Math.abs(pack - 1) < 0.0001) {
      pushToast('error', 'معامل التحويل للوحدة الإضافية يجب أن يكون رقماً صحيحاً أكبر من 0 ولا يساوي 1.');
      return;
    }
    const price = Number(euPrice || 0);
    if (!Number.isFinite(price) || price < 0) {
      pushToast('error', 'سعر بيع الوحدة الإضافية غير صالح.');
      return;
    }
    setExtraUnits((prev) => [
      ...prev,
      {
        id: `eu-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        unitName: cleanName,
        barcode: euBarcode.trim() || undefined,
        packFactor: pack,
        sellPrice: price,
        minPrice: euMinPrice.trim() ? Number(euMinPrice) : undefined,
        maxPrice: euMaxPrice.trim() ? Number(euMaxPrice) : undefined,
      },
    ]);
    setEuBarcode('');
    setEuPrice('');
    setEuMinPrice('');
    setEuMaxPrice('');
  };

  const handleSaveItem = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUnit = unit.trim();
    if (!cleanUnit) {
      pushToast('error', 'يرجى تحديد أو كتابة وحدة الصنف الأساسية أولاً.');
      return;
    }
    const cleanType = itemType.trim() || 'عام';
    const nextUnits = availableUnits.includes(cleanUnit) ? availableUnits : [...availableUnits, cleanUnit];
    const nextGroups = itemType.trim() && !availableItemTypes.includes(cleanType)
      ? [...availableItemTypes, cleanType]
      : availableItemTypes;
    if (nextUnits.length !== availableUnits.length || nextGroups.length !== availableItemTypes.length) {
      updateSettings({ customUnits: nextUnits, customItemGroups: nextGroups });
    }

    const stockMap = editingItem
      ? editingItem.stockByWarehouse
      : openingWhId
      ? { [openingWhId]: Number(openingQty || 0) }
      : {};

    const res = saveItem({
      id: editingItem?.id,
      branchId: editingItem?.branchId ?? workingBranchId,
      code: itemCode,
      barcode: itemBarcode.trim() || undefined,
      name: itemName,
      activeIngredient: activeIngredient.trim() || undefined,
      unit: cleanUnit,
      itemType: cleanType,
      costPrice: Number(costPrice || 0),
      sellPrice: Number(sellPrice || 0),
      minSellPrice: minSellPrice.trim() ? Number(minSellPrice) : undefined,
      maxSellPrice: maxSellPrice.trim() ? Number(maxSellPrice) : undefined,
      extraUnits: extraUnits.length > 0 ? extraUnits : undefined,
      reorderLevel: Number(reorderLevel || 0),
      expiryDate: expiryDate || undefined,
      specialGroupId: specialGroupId || null,
      stockByWarehouse: stockMap,
    });
    if (!res.ok && res.error) {
      pushToast('error', res.error);
      return;
    }
    setItemModalOpen(false);
  };

  const handleSaveSpecialGroup = (e: React.FormEvent) => {
    e.preventDefault();
    setSgError('');
    const res = saveSpecialGroup({
      id: sgEditingId ?? undefined,
      name: sgName,
      description: sgDesc.trim() || undefined,
      gracePeriodDays: sgUseGrace ? Number(sgGraceDays || 0) : null,
      maxDebtLimit: sgUseDebt ? Number(sgMaxDebt || 0) : null,
    });
    if (!res.ok) {
      setSgError(res.error || 'تعذّر الحفظ.');
      return;
    }
    setSgEditingId(null);
    setSgName('');
    setSgDesc('');
    setSgUseGrace(true);
    setSgGraceDays('60');
    setSgUseDebt(true);
    setSgMaxDebt('1500');
  };

  const startEditSg = (g: SpecialItemGroup) => {
    setSgEditingId(g.id);
    setSgName(g.name);
    setSgDesc(g.description ?? '');
    setSgUseGrace(g.gracePeriodDays !== null);
    setSgGraceDays(String(g.gracePeriodDays ?? 60));
    setSgUseDebt(g.maxDebtLimit !== null);
    setSgMaxDebt(String(g.maxDebtLimit ?? 1500));
  };

  const handleAddWarehouse = () => {};
  void handleAddWarehouse;

  if (!currentUser) return null;

  const isCatalogAdmin = canMutateMasterCatalog(currentUser.role);
  const canManageItems = isCatalogAdmin;
  const canManageUnitsAndGroups = isCatalogAdmin;
  const canImportExcel =
    currentUser.role === 'admin' ||
    hasBranchPermission(currentUser, workingBranchId, 'canImportExcel');
  const canEditItem = isCatalogAdmin;
  const canDeleteItem = isCatalogAdmin;
  const canViewCost = currentUser.role === 'admin' || Boolean(currentUser.canViewCostPrice);

  return (
    <div className="space-y-4">
      <AdminBranchScopeBar
        isAdmin={currentUser.role === 'admin'}
        branches={state.branches}
        value={currentUser.role === 'admin' ? activeBranchId : currentUser.branchId}
        onChange={(bid) => setActiveBranchId(bid)}
        sectionLabel="الأصناف والأسعار"
        onOpenReports={() =>
          jumpToRecord({
            nav: 'reports',
            tab: 'inventory_valuation',
            branchId: currentUser.role === 'admin' ? activeBranchId : currentUser.branchId,
          })
        }
        reportsLabel="كشف جرد المخزون"
        className="no-print"
      />
      {/* Master Item Catalog Notice + Unified Pricing Toggle (Item 18) */}
      <div
        data-testid="master-catalog-banner"
        className={`no-print px-3.5 py-2.5 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-2 ${
          isCatalogAdmin
            ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
            : 'bg-sky-50/80 dark:bg-sky-950/30 border-sky-200 dark:border-sky-800 text-sky-900 dark:text-sky-200'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span className="leading-snug">
            {isCatalogAdmin
              ? 'الدليل المركزي الموحّد للأصناف والوحدات: أي صنف تضيفه أو تعدّل وحداته يعمَّم تلقائياً على جميع فروع الشركة دون المساس بكمياتها أو أسعارها المحلية.'
              : 'عرض الدليل المركزي الموحّد: جميع أسماء الأصناف والوحدات متاحة مباشرة للفواتير والجرد دون إظهار كميات الفروع الأخرى (إضافة وتعديل الأسماء والوحدات محصور في الأدمن فقط).'}
          </span>
        </div>
        {isCatalogAdmin && (
          <label className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 cursor-pointer shrink-0 font-bold text-[11px]">
            <input
              type="checkbox"
              data-testid="unified-pricing-toggle"
              checked={Boolean(state.settings.unifiedItemPricingEnabled)}
              onChange={(e) => updateSettings({ unifiedItemPricingEnabled: e.target.checked })}
              className="accent-emerald-600"
            />
            <span>توحيد سعر البيع لجميع الفروع</span>
          </label>
        )}
      </div>

      {/* Domain Tabs strictly for Items */}
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg overflow-x-auto max-w-full">
          <button
            type="button"
            onClick={() => setTab('items')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
              tab === 'items'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            الأصناف والأسعار ({scopedItems.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('units_groups')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
              tab === 'units_groups'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            الوحدات والمجموعات ({availableUnits.length + availableItemTypes.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('special')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
              tab === 'special'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            المجموعات المميزة ({scopedSpecialGroups.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('barcodes')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
              tab === 'barcodes'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>ملصقات الباركود ({allScopedItems.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('reports')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
              tab === 'reports'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>تقارير الأصناف</span>
          </button>
        </div>

        {tab === 'items' && (canManageItems || canImportExcel) && (
          <div className="flex flex-wrap items-center gap-2">
            {canManageItems && (
              <button
                type="button"
                data-testid="reconcile-inventory-btn"
                onClick={() => reconcileAndSyncInventoryQuantities(activeBranchId)}
                className="erp-btn inline-flex items-center gap-1.5 h-9 px-3 text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className="w-4 h-4 text-[#1b59a3] dark:text-sky-400" />
                <span>فحص ومزامنة الكميات</span>
              </button>
            )}
            {canImportExcel && (
              <button
                type="button"
                onClick={() => setExcelModalOpen(true)}
                className="erp-btn inline-flex items-center gap-1.5 h-9 px-3 text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                <span>استيراد أصناف Excel</span>
              </button>
            )}
            {canManageItems && (
              <button
                type="button"
                onClick={openNewItem}
                className="erp-btn-save inline-flex items-center gap-1.5 h-9 px-4 text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>إضافة صنف جديد</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Units & Item Groups Management Tab */}
      {tab === 'units_groups' && (
        <div className="space-y-3">
          {!canManageUnitsAndGroups && (
            <div className="px-3 py-2 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded text-[11px] font-semibold text-amber-800 dark:text-amber-300">
              عرض فقط — إضافة أو تعديل أو حذف الوحدات والمجموعات يتطلب صلاحية «إدارة الوحدات والمجموعات».
            </div>
          )}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Custom Units Card */}
          <div className="bg-white dark:bg-slate-900 border border-[#84a5cc] dark:border-slate-700 rounded-[3px] overflow-hidden">
            <div className="erp-toolbar px-3 py-2 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-display font-bold text-[#0c2747] dark:text-slate-100">
                <Layers className="w-4 h-4 text-[#1b59a3]" />
                <span>تعريف وحدات الصنف ({availableUnits.length})</span>
              </div>
            </div>
            <div className="p-3 space-y-3 text-xs">
              {canManageUnitsAndGroups && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const clean = newUnitName.trim();
                    if (!clean) return;
                    if (availableUnits.includes(clean)) {
                      pushToast('error', 'هذه الوحدة موجودة مسبقاً.');
                      return;
                    }
                    updateSettings({
                      customUnits: [...(state.settings.customUnits ?? []), clean],
                    });
                    setNewUnitName('');
                    pushToast('success', `تمت إضافة الوحدة «${clean}» بنجاح.`);
                  }}
                  className="flex gap-2"
                >
                  <input
                    type="text"
                    value={newUnitName}
                    onChange={(e) => setNewUnitName(e.target.value)}
                    placeholder="مثال: باكت، شدة، برميل، طن، جرام..."
                    className="erp-input flex-1 h-8 px-2.5 text-xs"
                  />
                  <button type="submit" className="erp-btn-save h-8 px-3 font-bold cursor-pointer whitespace-nowrap">
                    + إضافة وحدة
                  </button>
                </form>
              )}
              <div className="flex flex-wrap gap-1.5">
                {availableUnits.length === 0 ? (
                  <p className="text-[11px] text-slate-500 py-1">
                    لا توجد وحدات مضافة بعد (صفر وحدات افتراضية) — أضف وحداتك الخاصة أعلاه.
                  </p>
                ) : (
                  availableUnits.map((u) => {
                    const isEditingThis = canManageUnitsAndGroups && editingUnit === u;
                    return isEditingThis ? (
                      <form
                        key={u}
                        onSubmit={(e) => {
                          e.preventDefault();
                          const res = renameCustomUnit(u, editingUnitVal);
                          if (!res.ok && res.error) pushToast('error', res.error);
                          else setEditingUnit(null);
                        }}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-white dark:bg-slate-900 border border-brand-500 rounded-[2px]"
                      >
                        <input
                          type="text"
                          value={editingUnitVal}
                          onChange={(e) => setEditingUnitVal(e.target.value)}
                          className="w-24 h-6 px-1.5 text-xs bg-transparent focus:outline-none"
                          autoFocus
                        />
                        <button type="submit" aria-label="حفظ تعديل الوحدة" className="text-emerald-600 cursor-pointer">
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" onClick={() => setEditingUnit(null)} className="text-slate-400 cursor-pointer">
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </form>
                    ) : (
                      <span
                        key={u}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#edf4fc] dark:bg-slate-800 border border-[#8fb0d4] dark:border-slate-600 rounded-[2px] text-xs font-semibold"
                      >
                        <span>{u}</span>
                        {canManageUnitsAndGroups && (
                          <>
                            <button
                              type="button"
                              aria-label={`تعديل وحدة ${u}`}
                              onClick={() => {
                                setEditingUnit(u);
                                setEditingUnitVal(u);
                              }}
                              className="text-brand-700 hover:text-brand-900 dark:text-sky-400 cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              aria-label={`حذف وحدة ${u}`}
                              onClick={() => {
                                const res = deleteCustomUnit(u);
                                if (!res.ok && res.error) pushToast('error', res.error);
                              }}
                              className="text-red-600 hover:text-red-800 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </>
                        )}
                      </span>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* Custom Item Groups Card */}
          <div className="bg-white dark:bg-slate-900 border border-[#84a5cc] dark:border-slate-700 rounded-[3px] overflow-hidden">
            <div className="erp-toolbar px-3 py-2 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-display font-bold text-[#0c2747] dark:text-slate-100">
                <Layers className="w-4 h-4 text-emerald-700" />
                <span>تعريف مجموعات / أقسام الأصناف ({availableItemTypes.length})</span>
              </div>
            </div>
            <div className="p-3 space-y-3 text-xs">
              {canManageUnitsAndGroups && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const clean = newGroupName.trim();
                    if (!clean) return;
                    if (availableItemTypes.includes(clean)) {
                      pushToast('error', 'هذه المجموعة موجودة مسبقاً.');
                      return;
                    }
                    updateSettings({
                      customItemGroups: [...(state.settings.customItemGroups ?? []), clean],
                    });
                    setNewGroupName('');
                    pushToast('success', `تمت إضافة المجموعة «${clean}» بنجاح.`);
                  }}
                  className="flex gap-2"
                >
                  <input
                    type="text"
                    value={newGroupName}
                    onChange={(e) => setNewGroupName(e.target.value)}
                    placeholder="مثال: مبيدات عضوية، منظمات نمو، محسنات تربة..."
                    className="erp-input flex-1 h-8 px-2.5 text-xs"
                  />
                  <button type="submit" className="erp-btn-save h-8 px-3 font-bold cursor-pointer whitespace-nowrap">
                    + إضافة مجموعة
                  </button>
                </form>
              )}
              <div className="flex flex-wrap gap-1.5">
                {availableItemTypes.length === 0 ? (
                  <p className="text-[11px] text-slate-500 py-1">
                    لا توجد مجموعات مضافة بعد — أضف مجموعات الأصناف أعلاه حسب نشاطك.
                  </p>
                ) : (
                  availableItemTypes.map((g) => {
                    const isEditingThis = canManageUnitsAndGroups && editingGroup === g;
                    return isEditingThis ? (
                      <form
                        key={g}
                        onSubmit={(e) => {
                          e.preventDefault();
                          const res = renameCustomItemGroup(g, editingGroupVal);
                          if (!res.ok && res.error) pushToast('error', res.error);
                          else setEditingGroup(null);
                        }}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-white dark:bg-slate-900 border border-emerald-500 rounded-[2px]"
                      >
                        <input
                          type="text"
                          value={editingGroupVal}
                          onChange={(e) => setEditingGroupVal(e.target.value)}
                          className="w-28 h-6 px-1.5 text-xs bg-transparent focus:outline-none"
                          autoFocus
                        />
                        <button type="submit" aria-label="حفظ تعديل المجموعة" className="text-emerald-600 cursor-pointer">
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" onClick={() => setEditingGroup(null)} className="text-slate-400 cursor-pointer">
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </form>
                    ) : (
                      <span
                        key={g}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#f0f9f4] dark:bg-slate-800 border border-emerald-400/70 dark:border-slate-600 rounded-[2px] text-xs font-semibold"
                      >
                        <span>{g}</span>
                        {canManageUnitsAndGroups && (
                          <>
                            <button
                              type="button"
                              aria-label={`تعديل مجموعة ${g}`}
                              onClick={() => {
                                setEditingGroup(g);
                                setEditingGroupVal(g);
                              }}
                              className="text-brand-700 hover:text-brand-900 dark:text-sky-400 cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              aria-label={`حذف مجموعة ${g}`}
                              onClick={() => {
                                const res = deleteCustomItemGroup(g);
                                if (!res.ok && res.error) pushToast('error', res.error);
                              }}
                              className="text-red-600 hover:text-red-800 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </>
                        )}
                      </span>
                    );
                  })
                )}
              </div>
            </div>
          </div>
          </div>
        </div>
      )}

      {/* Items Tab — Mobile-first compact cards (< md) + Dense Desktop Table (>= md) */}
      {tab === 'items' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-3 sm:px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs overflow-x-auto max-w-full">
              {[
                { id: 'all', label: 'الكل' },
                { id: 'special', label: 'الأصناف المميزة' },
                { id: 'low', label: 'قارب على النفاد' },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilterSpecial(f.id as 'all' | 'special' | 'low')}
                  className={`px-3 py-1 rounded font-medium cursor-pointer whitespace-nowrap ${
                    filterSpecial === f.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <select
                aria-label="نمط عرض الوحدات"
                data-testid="inventory-unit-mode-select"
                value={unitDisplayMode}
                onChange={(e) => updateSettings({ unitDisplayMode: e.target.value as UnitDisplayMode })}
                className="h-9 px-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg font-medium"
              >
                <option value="smallest">عرض: أصغر وحدة</option>
                <option value="largest">عرض: أكبر وحدة</option>
                <option value="hierarchy">عرض: الهرمي (الكل)</option>
              </select>
              <select
                aria-label="ترتيب الأصناف"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                className="h-9 px-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="name_asc">ترتيب: الاسم (أ–ي)</option>
                <option value="price_desc">السعر: الأعلى أولاً</option>
                <option value="price_asc">السعر: الأقل أولاً</option>
                <option value="stock_asc">الكمية: الأقل أولاً</option>
                <option value="stock_desc">الكمية: الأعلى أولاً</option>
                <option value="code_asc">ترتيب: الكود</option>
              </select>
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث باسم الصنف أو الكود أو المادة الفعالة..."
                className="h-9 px-3 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg flex-1 sm:w-64"
              />
            </div>
          </div>

          {/* Mobile Responsive Card List */}
          <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800" data-testid="inventory-mobile-cards">
            {scopedItems.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">لا توجد أصناف مطابقة.</div>
            ) : (
              scopedItems.map((itm) => {
                const total = getItemTotalStock(itm);
                const low = total <= itm.reorderLevel;
                const sg = itm.specialGroupId
                  ? state.specialGroups.find((g) => g.id === itm.specialGroupId)
                  : null;
                return (
                  <div
                    key={itm.id}
                    className={`p-3 space-y-2 text-xs ${
                      highlightedItemId === itm.id
                        ? 'bg-brand-50/80 dark:bg-brand-950/30 ring-2 ring-inset ring-brand-500'
                        : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 dark:text-slate-100 truncate">
                          {itm.name}
                        </div>
                        <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5 mt-0.5">
                          <span className="font-mono">{itm.code}</span>
                          <span>·</span>
                          <span>{itm.itemType} ({itm.unit})</span>
                          {sg && (
                            <span className="text-amber-700 dark:text-amber-400 font-semibold">
                              · {sg.name}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          title="كشف وسجل حركة الصنف"
                          aria-label={`كشف حركة ${itm.name}`}
                          onClick={() =>
                            jumpToRecord({
                              nav: 'reports',
                              tab: 'single_item_trace',
                              branchId: itm.branchId,
                              recordId: itm.id,
                            })
                          }
                          className="px-1.5 py-1 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded inline-flex items-center gap-1 text-[10px] font-bold cursor-pointer"
                        >
                          <FileText className="w-3 h-3" />
                          <span>كشف</span>
                        </button>
                        {canEditItem && (
                          <button
                            type="button"
                            aria-label={`تعديل ${itm.name}`}
                            onClick={() => openEditItem(itm)}
                            className="p-1.5 text-slate-500 hover:text-brand-600 border border-slate-200 dark:border-slate-700 rounded cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canDeleteItem && (
                          <button
                            type="button"
                            aria-label={`حذف ${itm.name}`}
                            onClick={() => {
                              const res = deleteItem(itm.id);
                              if (!res.ok && res.error) pushToast('error', res.error);
                            }}
                            className="p-1.5 text-slate-500 hover:text-red-600 border border-slate-200 dark:border-slate-700 rounded cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2 pt-1.5 border-t border-slate-100 dark:border-slate-800/80 text-[11px] num">
                      <div>
                        <span className="text-slate-400 block">الرصيد</span>
                        <span className={`font-bold ${low ? 'text-red-700 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                          {formatInventoryStockUnit(itm, total, unitDisplayMode)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 block">سعر البيع</span>
                        <span className="font-bold text-slate-900 dark:text-slate-100">
                          {formatMoney(itm.sellPrice, symbol)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 block">التكلفة</span>
                        <span className="text-slate-600 dark:text-slate-300">
                          {canViewCost ? formatMoney(itm.costPrice, symbol) : '—'}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="text-right py-2.5 px-4 font-medium">الكود</th>
                  <th className="text-right py-2.5 px-4 font-medium">الصنف</th>
                  <th className="text-right py-2.5 px-4 font-medium">النوع · الوحدة</th>
                  <th className="text-right py-2.5 px-4 font-medium">التصنيف الذكي</th>
                  {state.settings.useExpiryTracking && (
                    <th className="text-right py-2.5 px-4 font-medium">الانتهاء</th>
                  )}
                  {canViewCost && <th className="text-left py-2.5 px-4 font-medium">التكلفة</th>}
                  <th className="text-left py-2.5 px-4 font-medium">سعر البيع</th>
                  <th className="text-left py-2.5 px-4 font-medium">الرصيد الكلي</th>
                  <th className="text-center py-2.5 px-4 font-medium">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {scopedItems.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-slate-400">
                      لا توجد أصناف مطابقة.
                    </td>
                  </tr>
                ) : (
                  scopedItems.map((itm) => {
                    const total = getItemTotalStock(itm);
                    const low = total <= itm.reorderLevel;
                    const sg = itm.specialGroupId
                      ? state.specialGroups.find((g) => g.id === itm.specialGroupId)
                      : null;
                    return (
                      <tr
                        key={itm.id}
                        className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                          highlightedItemId === itm.id
                            ? 'bg-brand-50/80 dark:bg-brand-950/30 ring-1 ring-inset ring-brand-500'
                            : ''
                        }`}
                      >
                        <td className="py-1.5 px-3 font-mono text-slate-500">{itm.code}</td>
                        <td className="py-1.5 px-3">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {itm.name}
                          </div>
                          {itm.activeIngredient && (
                            <div className="text-[11px] text-slate-500">{itm.activeIngredient}</div>
                          )}
                        </td>
                        <td className="py-1.5 px-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {itm.itemType} · {itm.unit}
                        </td>
                        <td className="py-1.5 px-3 whitespace-nowrap">
                          {sg ? (
                            <span className="text-amber-700 dark:text-amber-400 font-medium">
                              مميز · {sg.name}
                            </span>
                          ) : (
                            <span className="text-slate-400">عادي</span>
                          )}
                        </td>
                        {state.settings.useExpiryTracking && (
                          <td className="py-1.5 px-3 num text-slate-500">{itm.expiryDate || '—'}</td>
                        )}
                        {canViewCost && (
                          <td className="py-1.5 px-3 text-left num text-slate-500">
                            {formatMoney(itm.costPrice, symbol)}
                          </td>
                        )}
                        <td className="py-1.5 px-3 text-left num font-semibold">
                          {formatMoney(itm.sellPrice, symbol)}
                        </td>
                        <td className="py-1.5 px-3 text-left num font-semibold">
                          <span className={low ? 'text-red-700 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}>
                            {formatInventoryStockUnit(itm, total, unitDisplayMode)}
                          </span>
                          {low && (
                            <span className="text-[10px] text-red-600 dark:text-red-400 font-normal mr-1">
                              (حد: {itm.reorderLevel})
                            </span>
                          )}
                        </td>
                        <td className="py-1.5 px-3">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              title="كشف وسجل حركة الصنف"
                              aria-label={`كشف حركة ${itm.name}`}
                              onClick={() =>
                                jumpToRecord({
                                  nav: 'reports',
                                  tab: 'single_item_trace',
                                  branchId: itm.branchId,
                                  recordId: itm.id,
                                })
                              }
                              className="px-1.5 py-1 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded inline-flex items-center gap-1 text-[10px] font-bold cursor-pointer"
                            >
                              <FileText className="w-3 h-3" />
                              <span>كشف</span>
                            </button>
                            {canEditItem && (
                              <button
                                type="button"
                                aria-label={`تعديل ${itm.name}`}
                                onClick={() => openEditItem(itm)}
                                className="p-1.5 text-slate-500 hover:text-brand-600 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {canDeleteItem && (
                              <button
                                type="button"
                                aria-label={`حذف ${itm.name}`}
                                onClick={() => {
                                  const res = deleteItem(itm.id);
                                  if (!res.ok && res.error) pushToast('error', res.error);
                                }}
                                className="p-1.5 text-slate-500 hover:text-red-600 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Special Item Groups Tab (Section 6) */}
      {tab === 'special' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleSaveSpecialGroup}
            className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
          >
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-brand-600 dark:text-emerald-400" />
              <h2 className="text-sm font-display font-bold">
                {sgEditingId ? 'تعديل مجموعة أصناف مميزة' : 'تعريف مجموعة أصناف مميزة'}
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              أي صنف يُربط بهذه المجموعة يصبح «مميزاً» ويرث شروطها تلقائياً عند إنشاء فاتورة البيع.
              يمكن تفعيل شرط واحد أو كلا الشرطين معاً.
            </p>

            <div>
              <label className="block text-xs font-medium mb-1">اسم المجموعة *</label>
              <input
                type="text"
                value={sgName}
                onChange={(e) => setSgName(e.target.value)}
                placeholder="مثال: مبيدات النخبة"
                className="w-full h-10 px-3 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">الوصف</label>
              <input
                type="text"
                value={sgDesc}
                onChange={(e) => setSgDesc(e.target.value)}
                placeholder="وصف مختصر لشروط المجموعة..."
                className="w-full h-10 px-3 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <label className="flex items-center justify-between gap-3 text-xs cursor-pointer">
                <span className="flex items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    checked={sgUseGrace}
                    onChange={(e) => setSgUseGrace(e.target.checked)}
                    className="rounded accent-emerald-600"
                  />
                  تفعيل شرط فترة السماح (بالأيام)
                </span>
                <input
                  type="number"
                  min="1"
                  disabled={!sgUseGrace}
                  value={sgGraceDays}
                  onChange={(e) => setSgGraceDays(e.target.value)}
                  className="w-24 h-8 px-2 text-left num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded disabled:opacity-40"
                />
              </label>

              <label className="flex items-center justify-between gap-3 text-xs cursor-pointer">
                <span className="flex items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    checked={sgUseDebt}
                    onChange={(e) => setSgUseDebt(e.target.checked)}
                    className="rounded accent-emerald-600"
                  />
                  تفعيل الحد الأقصى للدين ({symbol})
                </span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  disabled={!sgUseDebt}
                  value={sgMaxDebt}
                  onChange={(e) => setSgMaxDebt(e.target.value)}
                  className="w-24 h-8 px-2 text-left num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded disabled:opacity-40"
                />
              </label>
            </div>

            {sgError && (
              <div role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {sgError}
              </div>
            )}

            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="flex-1 h-10 bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                {sgEditingId ? 'حفظ التعديل' : 'إنشاء المجموعة'}
              </button>
              {sgEditingId && (
                <button
                  type="button"
                  onClick={() => {
                    setSgEditingId(null);
                    setSgName('');
                    setSgDesc('');
                  }}
                  className="h-10 px-3 text-xs border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
                >
                  إلغاء
                </button>
              )}
            </div>
          </form>

          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-display font-bold">المجموعات المميزة المعرّفة</h3>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {scopedSpecialGroups.map((g) => {
                const linkedItems = state.items.filter((i) => i.specialGroupId === g.id);
                const brName = state.branches.find((b) => b.id === g.branchId)?.name;
                return (
                  <div key={g.id} className="p-4 flex items-start justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {g.name}{' '}
                        <span className="text-xs font-normal text-slate-500">· {brName}</span>
                      </div>
                      {g.description && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                          {g.description}
                        </p>
                      )}
                      <div className="text-xs text-slate-700 dark:text-slate-300 mt-2 num">
                        فترة السماح:{' '}
                        <strong>
                          {g.gracePeriodDays !== null ? `${g.gracePeriodDays} يوماً` : 'غير مشروطة'}
                        </strong>
                        <span className="mx-2 text-slate-300 dark:text-slate-700">·</span>
                        حد الدين الأقصى:{' '}
                        <strong>
                          {g.maxDebtLimit !== null ? formatMoney(g.maxDebtLimit, symbol) : 'غير مشروط'}
                        </strong>
                        <span className="mx-2 text-slate-300 dark:text-slate-700">·</span>
                        الأصناف المرتبطة: <strong>{linkedItems.length}</strong>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label={`تعديل ${g.name}`}
                        onClick={() => startEditSg(g)}
                        className="p-1.5 text-slate-500 hover:text-brand-600 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      {currentUser.role !== 'junior' && (
                        <button
                          type="button"
                          aria-label={`حذف ${g.name}`}
                          onClick={() => deleteSpecialGroup(g.id)}
                          className="p-1.5 text-slate-500 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Barcode Labels Tab (moved here from HR/Operations Hub) */}
      {tab === 'barcodes' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 no-print">
            <input
              type="search"
              value={barcodeSearch}
              onChange={(e) => setBarcodeSearch(e.target.value)}
              placeholder="بحث باسم الصنف أو الكود لطباعة الملصق..."
              className="h-9 px-3 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg w-full sm:w-72"
            />
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 h-9 px-4 bg-brand-600 text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>طباعة جميع الملصقات</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {barcodeItems.map((item) => (
              <div
                key={item.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 text-center space-y-1.5"
              >
                <div className="text-[10px] text-slate-400 truncate">{branchHeader.branchName || branchHeader.companyName}</div>
                <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                  {item.name}
                </div>
                <BarcodeBars code={item.barcode || item.code} />
                <div className="font-mono text-[11px] tracking-widest text-slate-600 dark:text-slate-300">
                  {item.barcode || item.code}
                </div>
                <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-100 dark:border-slate-800 num">
                  <span className="text-slate-500">{item.unit}</span>
                  <span className="font-bold text-brand-700 dark:text-emerald-400">
                    {formatMoney(item.sellPrice, symbol)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Items Summary & Detailed Reports Tab */}
      {tab === 'reports' && (
        <div className="space-y-4 text-xs">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 no-print">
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
                تقرير إجمالي للأصناف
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
                كشف تفصيلي حسب المجموعة والسعر
              </button>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 h-9 px-4 bg-brand-600 hover:bg-brand-700 text-white font-bold rounded-lg cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>طباعة تقرير الأصناف</span>
            </button>
          </div>

          {reportMode === 'summary' ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 font-display font-bold text-sm">
                الملخص الإجمالي للأصناف حسب المجموعة
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="text-right py-2.5 px-4 font-medium">المجموعة / القسم</th>
                      <th className="text-center py-2.5 px-3 font-medium">عدد الأصناف</th>
                      <th className="text-center py-2.5 px-3 font-medium">أصناف منخفضة</th>
                      <th className="text-center py-2.5 px-3 font-medium">تفصيل الرصيد بالوحدات</th>
                      {canViewCost && <th className="text-left py-2.5 px-4 font-medium">قيمة التكلفة</th>}
                      <th className="text-left py-2.5 px-4 font-medium">قيمة البيع المقدرة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {Array.from(new Set(allScopedItems.map((i) => i.itemType))).map((grp) => {
                      const rows = allScopedItems.filter((i) => i.itemType === grp);
                      const unitBreakdown = formatMixedUnitBreakdown(rows, (r) => getItemTotalStock(r));
                      const low = rows.filter((r) => getItemTotalStock(r) <= r.reorderLevel).length;
                      const costVal = rows.reduce((s, r) => s + getItemTotalStock(r) * r.costPrice, 0);
                      const sellVal = rows.reduce((s, r) => s + getItemTotalStock(r) * r.sellPrice, 0);
                      return (
                        <tr key={grp}>
                          <td className="py-2.5 px-4 font-bold">{grp}</td>
                          <td className="py-2.5 px-3 text-center num">{rows.length}</td>
                          <td className="py-2.5 px-3 text-center num text-red-700 dark:text-red-400 font-semibold">
                            {low}
                          </td>
                          <td className="py-2.5 px-3 text-center text-[11px] font-bold">{unitBreakdown}</td>
                          {canViewCost && (
                            <td className="py-2.5 px-4 text-left num">{formatMoney(costVal, symbol)}</td>
                          )}
                          <td className="py-2.5 px-4 text-left num font-bold text-brand-700 dark:text-emerald-400">
                            {formatMoney(sellVal, symbol)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 font-display font-bold text-sm">
                الكشف التفصيلي للأصناف والتقييم ({allScopedItems.length} صنف)
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="text-right py-2.5 px-3 font-medium">الكود</th>
                      <th className="text-right py-2.5 px-3 font-medium">الصنف</th>
                      <th className="text-right py-2.5 px-3 font-medium">المجموعة</th>
                      <th className="text-center py-2.5 px-3 font-medium">الرصيد</th>
                      {canViewCost && <th className="text-left py-2.5 px-3 font-medium">التكلفة</th>}
                      <th className="text-left py-2.5 px-3 font-medium">سعر البيع</th>
                      <th className="text-left py-2.5 px-3 font-medium">القيمة بالبيع</th>
                      <th className="text-center py-2.5 px-2 font-medium no-print">الكشف</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {allScopedItems.map((itm) => {
                      const qty = getItemTotalStock(itm);
                      return (
                        <tr key={itm.id}>
                          <td className="py-2 px-3 font-mono text-slate-500">{itm.code}</td>
                          <td className="py-2 px-3 font-semibold">{itm.name}</td>
                          <td className="py-2 px-3 text-slate-500">{itm.itemType}</td>
                          <td className="py-1.5 px-3 text-center num font-bold">
                            {formatInventoryStockUnit(itm, qty, unitDisplayMode)}
                          </td>
                          {canViewCost && (
                            <td className="py-2 px-3 text-left num">{formatMoney(itm.costPrice, symbol)}</td>
                          )}
                          <td className="py-2 px-3 text-left num">{formatMoney(itm.sellPrice, symbol)}</td>
                          <td className="py-2 px-3 text-left num font-bold">
                            {formatMoney(qty * itm.sellPrice, symbol)}
                          </td>
                          <td className="py-2 px-2 text-center no-print">
                            <button
                              type="button"
                              title="كشف وسجل حركة الصنف"
                              onClick={() =>
                                jumpToRecord({
                                  nav: 'reports',
                                  tab: 'single_item_trace',
                                  branchId: itm.branchId,
                                  recordId: itm.id,
                                })
                              }
                              className="px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer"
                            >
                              كشف
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Add/Edit Item Modal (Compact Tabbed) */}
      {itemModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-950/55"
        >
          <form
            onSubmit={handleSaveItem}
            data-testid="item-editor-modal"
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl w-full max-w-2xl shadow-2xl flex flex-col max-h-[86vh] overflow-hidden"
          >
            {/* Compact Header */}
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/60 shrink-0">
              <h3 className="text-sm font-display font-bold text-[#0c2747] dark:text-slate-100 truncate">
                {editingItem ? `تعديل صنف: ${editingItem.name}` : 'إضافة صنف جديد'}
              </h3>
              <button
                type="button"
                aria-label="إغلاق"
                onClick={() => setItemModalOpen(false)}
                className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Compact 3-Tab Switcher */}
            <div className="flex items-center gap-1 px-4 pt-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0 overflow-x-auto">
              {(
                [
                  { id: 'basic', label: 'البيانات الأساسية' },
                  { id: 'pricing', label: 'التسعير والحدود' },
                  {
                    id: 'units',
                    label:
                      extraUnits.length > 0
                        ? `الوحدات الإضافية (${extraUnits.length})`
                        : 'الوحدات الإضافية',
                  },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  data-testid={`item-modal-tab-${t.id}`}
                  onClick={() => setItemModalTab(t.id)}
                  className={`px-3 py-1.5 text-[11.5px] font-bold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                    itemModalTab === t.id
                      ? 'border-[#1b59a3] text-[#0f3b6f] dark:border-sky-400 dark:text-sky-300'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* Scrollable Body (Tight Grid) */}
            <div className="p-4 overflow-y-auto flex-1 text-xs">
              <div className={itemModalTab === 'basic' ? 'grid grid-cols-2 sm:grid-cols-3 gap-2.5' : 'hidden'}>
                <div className="col-span-2 sm:col-span-2">
                  <label htmlFor="item-name" className="block text-[11px] font-bold mb-1 text-slate-700 dark:text-slate-200">
                    اسم الصنف <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="item-name"
                    type="text"
                    value={itemName}
                    onChange={(e) => setItemName(e.target.value)}
                    required
                    className="w-full h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                  />
                </div>
                <div>
                  <label htmlFor="item-unit" className="block text-[11px] font-bold mb-1 text-slate-700 dark:text-slate-200">
                    الوحدة الأساسية <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="item-unit"
                    list="inventory-units-datalist"
                    value={unit}
                    onChange={(e) => setUnit(e.target.value as ItemUnit)}
                    placeholder="عبوة، لتر..."
                    required
                    className="w-full h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                  />
                  <datalist id="inventory-units-datalist">
                    {availableUnits.map((u) => (
                      <option key={u} value={u} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label htmlFor="item-cost" className="block text-[11px] font-bold mb-1 text-slate-700 dark:text-slate-200">
                    سعر التكلفة ({symbol})
                  </label>
                  <input
                    id="item-cost"
                    type="number"
                    min="0"
                    step="any"
                    value={costPrice}
                    onChange={(e) => setCostPrice(e.target.value)}
                    required
                    className="w-full h-9 px-2.5 num font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                  />
                </div>
                <div>
                  <label htmlFor="item-sell" className="block text-[11px] font-bold mb-1 text-slate-700 dark:text-slate-200">
                    سعر البيع ({symbol})
                  </label>
                  <input
                    id="item-sell"
                    type="number"
                    min="0"
                    step="any"
                    value={sellPrice}
                    onChange={(e) => setSellPrice(e.target.value)}
                    required
                    className="w-full h-9 px-2.5 num font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                  />
                </div>
                <div>
                  <label htmlFor="item-code" className="block text-[11px] font-bold mb-1 text-slate-600 dark:text-slate-300">
                    كود الصنف
                  </label>
                  <input
                    id="item-code"
                    type="text"
                    value={itemCode}
                    onChange={(e) => setItemCode(e.target.value)}
                    className="w-full h-9 px-2.5 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                  />
                </div>
                <div>
                  <label htmlFor="item-type" className="block text-[11px] font-bold mb-1 text-slate-600 dark:text-slate-300">
                    المجموعة / القسم
                  </label>
                  <input
                    id="item-type"
                    list="inventory-groups-datalist"
                    value={itemType}
                    onChange={(e) => setItemType(e.target.value as ItemType)}
                    placeholder="اختر أو اكتب"
                    className="w-full h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                  />
                  <datalist id="inventory-groups-datalist">
                    {availableItemTypes.map((t) => (
                      <option key={t} value={t} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label htmlFor="item-barcode" className="block text-[11px] font-bold mb-1 text-slate-600 dark:text-slate-300">
                    الباركود
                  </label>
                  <input
                    id="item-barcode"
                    type="text"
                    dir="ltr"
                    value={itemBarcode}
                    onChange={(e) => setItemBarcode(e.target.value)}
                    placeholder="628100001001"
                    className="w-full h-9 px-2.5 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                  />
                </div>
                <div>
                  <label htmlFor="item-active-ingredient" className="block text-[11px] font-bold mb-1 text-slate-600 dark:text-slate-300">
                    المادة الفعالة
                  </label>
                  <input
                    id="item-active-ingredient"
                    type="text"
                    value={activeIngredient}
                    onChange={(e) => setActiveIngredient(e.target.value)}
                    className="w-full h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                  />
                </div>
                {!editingItem && (
                  <>
                    <div className="col-span-2 sm:col-span-2">
                      <label htmlFor="item-opening-wh" className="block text-[11px] font-bold mb-1 text-slate-600 dark:text-slate-300">
                        مخزن الرصيد الافتتاحي
                      </label>
                      <select
                        id="item-opening-wh"
                        value={openingWhId}
                        onChange={(e) => setOpeningWhId(e.target.value)}
                        className="w-full h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                      >
                        {workingWarehouses.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="item-opening-qty" className="block text-[11px] font-bold mb-1 text-slate-600 dark:text-slate-300">
                        الكمية الافتتاحية
                      </label>
                      <input
                        id="item-opening-qty"
                        type="number"
                        min="0"
                        step="any"
                        value={openingQty}
                        onChange={(e) => setOpeningQty(e.target.value)}
                        className="w-full h-9 px-2.5 num font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                      />
                    </div>
                  </>
                )}
              </div>

              <div className={itemModalTab === 'pricing' ? 'grid grid-cols-2 sm:grid-cols-3 gap-2.5' : 'hidden'}>
                <div>
                  <label htmlFor="item-min-sell" className="block text-[11px] font-bold mb-1 text-amber-800 dark:text-amber-300">
                    أدنى سعر بيع
                  </label>
                  <input
                    id="item-min-sell"
                    type="number"
                    min="0"
                    step="any"
                    value={minSellPrice}
                    onChange={(e) => setMinSellPrice(e.target.value)}
                    placeholder="اختياري"
                    className="w-full h-9 px-2.5 num font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                  />
                </div>
                <div>
                  <label htmlFor="item-max-sell" className="block text-[11px] font-bold mb-1 text-orange-800 dark:text-orange-300">
                    أعلى سعر بيع
                  </label>
                  <input
                    id="item-max-sell"
                    type="number"
                    min="0"
                    step="any"
                    value={maxSellPrice}
                    onChange={(e) => setMaxSellPrice(e.target.value)}
                    placeholder="اختياري"
                    className="w-full h-9 px-2.5 num font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                  />
                </div>
                <div>
                  <label htmlFor="item-reorder" className="block text-[11px] font-bold mb-1 text-slate-700 dark:text-slate-200">
                    حد إعادة الطلب
                  </label>
                  <input
                    id="item-reorder"
                    type="number"
                    min="0"
                    value={reorderLevel}
                    onChange={(e) => setReorderLevel(e.target.value)}
                    className="w-full h-9 px-2.5 num font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                  />
                </div>
                <div>
                  <label htmlFor="item-expiry" className="block text-[11px] font-bold mb-1 text-slate-700 dark:text-slate-200">
                    تاريخ الانتهاء
                  </label>
                  <input
                    id="item-expiry"
                    type="date"
                    value={expiryDate}
                    onChange={(e) => setExpiryDate(e.target.value)}
                    className="w-full h-9 px-2.5 num font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                  />
                </div>
                <div className="col-span-2">
                  <label htmlFor="item-special-group" className="block text-[11px] font-bold mb-1 text-slate-700 dark:text-slate-200">
                    مجموعة أصناف مميزة (اختياري)
                  </label>
                  <select
                    id="item-special-group"
                    value={specialGroupId}
                    onChange={(e) => setSpecialGroupId(e.target.value)}
                    className="w-full h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                  >
                    <option value="">صنف عادي (متاح لجميع العملاء)</option>
                    {workingSpecialGroups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name} (سماح: {g.gracePeriodDays ?? '—'} يوم · حد دين:{' '}
                        {g.maxDebtLimit ?? '—'})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className={itemModalTab === 'units' ? 'space-y-2.5' : 'hidden'}>
                <div className="border border-slate-200 dark:border-slate-700 rounded-md p-2.5 bg-slate-50/80 dark:bg-slate-950/60 space-y-2">
                  <div className="font-bold text-[11.5px] text-[#0c2747] dark:text-slate-100">
                    وحدات الصنف الأخرى (كرتون / باكت / شدة...)
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-1.5 items-end">
                    <div>
                      <label htmlFor="eu-unit" className="block text-[11px] mb-0.5">الوحدة</label>
                      <input
                        id="eu-unit"
                        list="inventory-units-datalist"
                        value={euUnit}
                        onChange={(e) => setEuUnit(e.target.value)}
                        placeholder="وحدة"
                        className="erp-input w-full h-8.5 px-2 text-xs"
                      />
                    </div>
                    <div>
                      <label htmlFor="eu-pack" className="block text-[11px] mb-0.5">العبوة</label>
                      <input
                        id="eu-pack"
                        type="number"
                        min="0.01"
                        step="any"
                        value={euPack}
                        onChange={(e) => setEuPack(e.target.value)}
                        className="erp-input w-full h-8.5 px-2 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label htmlFor="eu-price" className="block text-[11px] mb-0.5">سعر البيع</label>
                      <input
                        id="eu-price"
                        type="number"
                        min="0"
                        step="any"
                        value={euPrice}
                        onChange={(e) => setEuPrice(e.target.value)}
                        placeholder="0"
                        className="erp-input w-full h-8.5 px-2 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label htmlFor="eu-barcode" className="block text-[11px] mb-0.5">الباركود</label>
                      <input
                        id="eu-barcode"
                        type="text"
                        dir="ltr"
                        value={euBarcode}
                        onChange={(e) => setEuBarcode(e.target.value)}
                        placeholder="اختياري"
                        className="erp-input w-full h-8.5 px-2 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] mb-0.5">أدنى / أعلى</label>
                      <div className="flex gap-1">
                        <input
                          type="number"
                          min="0"
                          value={euMinPrice}
                          onChange={(e) => setEuMinPrice(e.target.value)}
                          placeholder="أدنى"
                          className="erp-input w-1/2 h-8.5 px-1 text-[11px] font-mono"
                        />
                        <input
                          type="number"
                          min="0"
                          value={euMaxPrice}
                          onChange={(e) => setEuMaxPrice(e.target.value)}
                          placeholder="أعلى"
                          className="erp-input w-1/2 h-8.5 px-1 text-[11px] font-mono"
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleAddExtraUnit}
                      className="erp-btn h-8.5 px-2 font-bold text-[#1b59a3] cursor-pointer"
                    >
                      + إضافة
                    </button>
                  </div>
                </div>
                {extraUnits.length > 0 ? (
                  <div className="overflow-x-auto border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-900">
                    <table className="w-full text-[11.5px]">
                      <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                        <tr>
                          <th className="py-1.5 px-2 text-right font-bold">اسم الوحدة</th>
                          <th className="py-1.5 px-2 text-center font-bold">الباركود</th>
                          <th className="py-1.5 px-2 text-center font-bold">التحويل للوحدة الأساسية</th>
                          <th className="py-1.5 px-2 text-left font-bold">التكلفة المقدّرة</th>
                          <th className="py-1.5 px-2 text-left font-bold">سعر البيع</th>
                          <th className="py-1.5 px-2 text-center w-10 font-bold">حذف</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {extraUnits.map((eu) => {
                          const baseCost = Number(costPrice) || 0;
                          const unitCostEst = Math.round(baseCost * (Number(eu.packFactor) || 1) * 100) / 100;
                          return (
                            <tr key={eu.id}>
                              <td className="py-1.5 px-2 font-semibold">{eu.unitName}</td>
                              <td className="py-1.5 px-2 text-center font-mono">{eu.barcode || '—'}</td>
                              <td className="py-1.5 px-2 text-center font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                                1 {eu.unitName} = {eu.packFactor} {unit || 'أساسية'}
                              </td>
                              <td className="py-1.5 px-2 text-left font-mono tabular-nums text-slate-600 dark:text-slate-300">
                                {baseCost > 0 ? formatMoney(unitCostEst, symbol) : '—'}
                              </td>
                              <td className="py-1.5 px-2 text-left font-mono tabular-nums font-bold">
                                {formatMoney(eu.sellPrice, symbol)}
                              </td>
                              <td className="py-1.5 px-2 text-center">
                                <button
                                  type="button"
                                  onClick={() => setExtraUnits((prev) => prev.filter((x) => x.id !== eu.id))}
                                  className="text-red-600 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5 mx-auto" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="text-center text-[11.5px] text-slate-500 py-4 border border-dashed border-slate-200 dark:border-slate-700 rounded-md">
                    لا توجد وحدات إضافية مضافة بعد.
                  </div>
                )}
              </div>
            </div>

            {/* Sticky Footer */}
            <div className="flex items-center justify-end gap-2 px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/50 shrink-0">
              <button
                type="button"
                onClick={() => setItemModalOpen(false)}
                className="erp-btn h-9 px-4 text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="erp-btn-save h-9 px-5 text-xs font-bold cursor-pointer"
              >
                حفظ الصنف
              </button>
            </div>
          </form>
        </div>
      )}

      <ExcelImportModal
        open={excelModalOpen}
        kind="items"
        onClose={() => setExcelModalOpen(false)}
      />
    </div>
  );
}
