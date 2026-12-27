import type {
  Branch,
  BranchItemStock,
  InventoryItem,
  ItemExtraUnit,
  MasterCatalogItem,
  UserRole,
} from '../types/accounting';

/**
 * خدمة دليل الأصناف والوحدات المركزي الموحّد (Master Item Catalog) — الطبقتان:
 * 1) طبقة التعريف المركزية (مشتركة لكل فروع الشركة الواحدة):
 *    globalId, name, code, barcode, specialGroupId, unit, extraUnits (اسم الوحدة ومعامل التحويل فقط).
 * 2) طبقة التشغيل المخزنية والمالية (معزولة لكل فرع):
 *    branchId, stockByWarehouse, reorderLevel, costPrice, sellPrice, minSellPrice, maxSellPrice.
 *
 * الصلاحيات:
 * - إضافة / تعديل / أرشفة أسماء الأصناف والوحدات محصورة في الأدمن (admin) فقط.
 * - الفروع ترى جميع الأسماء والوحدات وتستخدمها مباشرة في الفواتير والجرد دون إعادة إدخال
 *   ودون رؤية كميات الفروع الأخرى.
 */

export function canMutateMasterCatalog(role?: UserRole | null): boolean {
  return role === 'admin';
}

export function extractMasterCatalogUnits(extraUnits?: ItemExtraUnit[]): Array<{
  id: string;
  unitName: string;
  barcode?: string;
  packFactor: number;
}> {
  if (!Array.isArray(extraUnits)) return [];
  return extraUnits
    .filter((u) => u && String(u.unitName || '').trim().length > 0)
    .map((u) => ({
      id: u.id,
      unitName: String(u.unitName).trim(),
      barcode: u.barcode ? String(u.barcode).trim() : undefined,
      packFactor: Number.isFinite(Number(u.packFactor)) && Number(u.packFactor) > 0 ? Number(u.packFactor) : 1,
    }));
}

export function buildMasterCatalogEntry(
  item: InventoryItem,
  options?: { userId?: string; nowIso?: string; unifiedSellPrice?: number | null; isArchived?: boolean }
): MasterCatalogItem {
  const nowIso = options?.nowIso || item.updatedAt || new Date().toISOString();
  const globalId = item.globalId || item.code || item.id;
  return {
    globalId,
    userId: options?.userId || item.userId || '',
    code: String(item.code || '').trim(),
    barcode: item.barcode ? String(item.barcode).trim() : undefined,
    name: String(item.name || '').trim(),
    activeIngredient: item.activeIngredient ? String(item.activeIngredient).trim() : undefined,
    specialGroupId: item.specialGroupId ?? null,
    unit: item.unit,
    itemType: item.itemType,
    extraUnits: extractMasterCatalogUnits(item.extraUnits),
    unifiedSellPrice:
      options?.unifiedSellPrice !== undefined
        ? options.unifiedSellPrice
        : null,
    isArchived: options?.isArchived === true,
    createdAt: item.createdAt || nowIso,
    updatedAt: nowIso,
    syncFlag: 0,
  };
}

export function buildBranchItemStockEntry(
  item: InventoryItem,
  nowIso?: string
): BranchItemStock {
  const globalId = item.globalId || item.code || item.id;
  return {
    id: `${globalId}__${item.branchId}`,
    globalId,
    branchId: item.branchId,
    userId: item.userId || '',
    stockByWarehouse: { ...(item.stockByWarehouse || {}) },
    reorderLevel: Number.isFinite(Number(item.reorderLevel)) ? Number(item.reorderLevel) : 0,
    costPrice: Number.isFinite(Number(item.costPrice)) ? Number(item.costPrice) : 0,
    sellPrice: Number.isFinite(Number(item.sellPrice)) ? Number(item.sellPrice) : 0,
    minSellPrice: item.minSellPrice,
    maxSellPrice: item.maxSellPrice,
    expiryDate: item.expiryDate,
    updatedAt: nowIso || item.updatedAt || new Date().toISOString(),
    syncFlag: 0,
  };
}

/**
 * تزامن وتجميع طبقة الدليل المركزي (masterItems) وطبقة أرصدة الفروع (branchItemStocks)
 * من مصفوفة الأصناف الحالية دون فقدان أو حذف أي سجل.
 */
export function deriveCatalogAndBranchStocks(items: InventoryItem[]): {
  masterItems: MasterCatalogItem[];
  branchItemStocks: BranchItemStock[];
} {
  const masterMap = new Map<string, MasterCatalogItem>();
  const stockMap = new Map<string, BranchItemStock>();

  for (const it of items || []) {
    if (!it) continue;
    const gid = it.globalId || it.code || it.id;
    const existing = masterMap.get(gid);
    const entry = buildMasterCatalogEntry(it);
    if (!existing || (entry.updatedAt && existing.updatedAt && entry.updatedAt >= existing.updatedAt)) {
      masterMap.set(gid, {
        ...entry,
        isArchived: entry.isArchived || Boolean((it as InventoryItem & { isArchived?: boolean }).isArchived),
      });
    }
    const stock = buildBranchItemStockEntry(it);
    stockMap.set(stock.id, stock);
  }

  return {
    masterItems: Array.from(masterMap.values()),
    branchItemStocks: Array.from(stockMap.values()),
  };
}

/**
 * دمج بطاقة تعريف مركزية واحدة (In-Place Upsert) إلى جميع فروع نفس الشركة:
 * - لا ينشئ نسخاً مكررة لنفس globalId داخل نفس الفرع.
 * - لا يمس إطلاقاً كميات (stockByWarehouse) أو أسعار أي فرع إلا إذا فعّل الأدمن خيار السعر الموحّد.
 */
export function upsertMasterItemAcrossBranches(params: {
  items: InventoryItem[];
  masterItems: MasterCatalogItem[];
  branches: Branch[];
  master: MasterCatalogItem;
  unifiedItemPricingEnabled?: boolean;
  defaultCostPrice?: number;
  defaultSellPrice?: number;
  defaultReorderLevel?: number;
  makeItemId?: (branchId: string, globalId: string) => string;
}): {
  items: InventoryItem[];
  masterItems: MasterCatalogItem[];
  updatedCount: number;
  insertedCount: number;
} {
  const {
    items,
    masterItems,
    branches,
    master,
    unifiedItemPricingEnabled = false,
    defaultCostPrice = 0,
    defaultSellPrice = 0,
    defaultReorderLevel = 0,
    makeItemId = (bid, gid) => `itm-${gid}-${bid}`,
  } = params;

  const gid = master.globalId;
  const nowIso = master.updatedAt || new Date().toISOString();

  // 1) In-Place Upsert into masterItems
  const existingMasterIdx = masterItems.findIndex((m) => m.globalId === gid);
  const nextMasterItems = [...masterItems];
  if (existingMasterIdx >= 0) {
    nextMasterItems[existingMasterIdx] = {
      ...nextMasterItems[existingMasterIdx],
      ...master,
      globalId: gid,
      updatedAt: nowIso,
    };
  } else {
    nextMasterItems.unshift({ ...master, globalId: gid, updatedAt: nowIso });
  }

  // 2) Propagate master metadata ONLY (never touch other branches' stock or local prices)
  let updatedCount = 0;
  let insertedCount = 0;
  const nextItems = items.map((it) => {
    const itGid = it.globalId || it.code || it.id;
    if (itGid !== gid) return it;
    updatedCount++;

    const mergedExtraUnits: ItemExtraUnit[] = master.extraUnits.map((mu) => {
      const localUnit = (it.extraUnits || []).find(
        (lu) => lu.id === mu.id || lu.unitName === mu.unitName
      );
      return {
        id: mu.id,
        unitName: mu.unitName,
        barcode: mu.barcode,
        packFactor: mu.packFactor,
        sellPrice:
          unifiedItemPricingEnabled && typeof master.unifiedSellPrice === 'number'
            ? Number((master.unifiedSellPrice * mu.packFactor).toFixed(2))
            : localUnit?.sellPrice ?? 0,
        minPrice: localUnit?.minPrice,
        maxPrice: localUnit?.maxPrice,
      };
    });

    return {
      ...it,
      globalId: gid,
      code: master.code,
      barcode: master.barcode,
      name: master.name,
      activeIngredient: master.activeIngredient,
      specialGroupId: master.specialGroupId,
      unit: master.unit,
      itemType: master.itemType,
      extraUnits: mergedExtraUnits,
      isArchived: master.isArchived,
      // Local stock and local cost/sell prices are strictly preserved!
      stockByWarehouse: { ...(it.stockByWarehouse || {}) },
      costPrice: it.costPrice,
      sellPrice:
        unifiedItemPricingEnabled && typeof master.unifiedSellPrice === 'number'
          ? master.unifiedSellPrice
          : it.sellPrice,
      updatedAt: nowIso,
    };
  });

  // 3) Ensure every active branch of the company has a linked local record with zero stock
  for (const br of branches || []) {
    if (!br?.id) continue;
    const existsInBranch = nextItems.some(
      (it) => it.branchId === br.id && (it.globalId || it.code || it.id) === gid
    );
    if (!existsInBranch) {
      insertedCount++;
      const initialSell =
        unifiedItemPricingEnabled && typeof master.unifiedSellPrice === 'number'
          ? master.unifiedSellPrice
          : defaultSellPrice;
      const newExtraUnits: ItemExtraUnit[] = master.extraUnits.map((mu) => ({
        id: mu.id,
        unitName: mu.unitName,
        barcode: mu.barcode,
        packFactor: mu.packFactor,
        sellPrice: initialSell > 0 ? Number((initialSell * mu.packFactor).toFixed(2)) : 0,
      }));
      nextItems.push({
        id: makeItemId(br.id, gid),
        globalId: gid,
        userId: master.userId,
        code: master.code,
        barcode: master.barcode,
        branchId: br.id,
        name: master.name,
        activeIngredient: master.activeIngredient,
        unit: master.unit,
        itemType: master.itemType,
        costPrice: defaultCostPrice,
        sellPrice: initialSell,
        reorderLevel: defaultReorderLevel,
        specialGroupId: master.specialGroupId,
        extraUnits: newExtraUnits,
        stockByWarehouse: {},
        isArchived: master.isArchived,
        syncFlag: 0,
        createdAt: master.createdAt || nowIso,
        updatedAt: nowIso,
      });
    }
  }

  return {
    items: nextItems,
    masterItems: nextMasterItems,
    updatedCount,
    insertedCount,
  };
}

/**
 * عزل عرض الكميات للفرع:
 * تُرجع جميع أسماء ووحدات الدليل المركزي للفرع، لكن تخفي كميات أي مخزن لا يخص هذا الفرع.
 */
export function filterItemStocksForBranch(
  item: InventoryItem,
  branchWarehouseIds: Set<string>,
  role?: UserRole | null
): InventoryItem {
  if (role === 'admin') return item;
  const scopedStock: Record<string, number> = {};
  for (const [wid, qty] of Object.entries(item.stockByWarehouse || {})) {
    if (branchWarehouseIds.has(wid)) {
      scopedStock[wid] = qty;
    }
  }
  return {
    ...item,
    stockByWarehouse: scopedStock,
  };
}

/**
 * بناء الدليل العام الموحد للأصناف للعرض داخل فرع محدد:
 * - تُظهر جميع أسماء الأصناف غير المؤرشفة المعرّفة في أي فرع أو في الدليل المركزي.
 * - تفضّل سجل الفرع الحالي إن وجد (للحفاظ على كميات وأسعار الفرع).
 * - بالنسبة للأصناف المعرّفة في فروع أخرى فقط: تُعرض بالاسم والوحدات مع كمية صفر (stockByWarehouse: {})
 *   فلا تتسرب كميات أو أرصدة الفروع الأخرى لأي مستخدم غير أدمن.
 */
export function buildGlobalCatalogItemsForBranch(params: {
  items: InventoryItem[];
  masterItems?: MasterCatalogItem[];
  branchId: string;
  branchWarehouseIds: Set<string>;
  role?: UserRole | null;
  includeArchived?: boolean;
}): InventoryItem[] {
  const {
    items,
    masterItems = [],
    branchId,
    branchWarehouseIds,
    role,
    includeArchived = false,
  } = params;

  const isArchivedItem = (it: InventoryItem) =>
    Boolean((it as InventoryItem & { isArchived?: boolean }).isArchived);

  const byKey = new Map<string, InventoryItem>();

  // 1) Start with current branch's own items (preserving exact local prices & stock)
  for (const it of items) {
    if (!it || it.branchId !== branchId) continue;
    if (!includeArchived && isArchivedItem(it)) continue;
    const key = (it.globalId || it.code || it.id).trim();
    if (!key) continue;
    byKey.set(key, filterItemStocksForBranch(it, branchWarehouseIds, role));
  }

  // 2) Add any unique items defined in other branches, strictly stripping other branches' stock
  for (const it of items) {
    if (!it || it.branchId === branchId) continue;
    if (!includeArchived && isArchivedItem(it)) continue;
    const key = (it.globalId || it.code || it.id).trim();
    if (!key || byKey.has(key)) continue;
    byKey.set(key, {
      ...it,
      stockByWarehouse: role === 'admin' ? { ...(it.stockByWarehouse || {}) } : {},
      // Note: branch users can view name/units/reference sell price, never other branches' warehouse stock
      isCatalogReferenceOnly: role !== 'admin',
    } as InventoryItem);
  }

  // 3) Include any master catalog entries not yet materialized in any branch
  for (const m of masterItems) {
    if (!m) continue;
    if (!includeArchived && m.isArchived) continue;
    const key = (m.globalId || m.code || '').trim();
    if (!key || byKey.has(key)) continue;
    byKey.set(key, {
      id: `cat-${m.globalId}`,
      globalId: m.globalId,
      userId: m.userId,
      code: m.code,
      barcode: m.barcode,
      branchId,
      name: m.name,
      activeIngredient: m.activeIngredient,
      unit: m.unit,
      itemType: m.itemType,
      costPrice: 0,
      sellPrice: typeof m.unifiedSellPrice === 'number' ? m.unifiedSellPrice : 0,
      reorderLevel: 0,
      specialGroupId: m.specialGroupId ?? null,
      extraUnits: (m.extraUnits || []).map((u) => ({
        id: u.id,
        unitName: u.unitName,
        barcode: u.barcode,
        packFactor: u.packFactor,
        sellPrice:
          typeof m.unifiedSellPrice === 'number'
            ? Number((m.unifiedSellPrice * u.packFactor).toFixed(2))
            : 0,
      })),
      stockByWarehouse: {},
      isArchived: m.isArchived,
      createdAt: m.createdAt,
      updatedAt: m.updatedAt,
    } as InventoryItem);
  }

  return Array.from(byKey.values());
}

