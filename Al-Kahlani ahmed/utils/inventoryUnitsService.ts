import type {
  Branch,
  InventoryItem,
  Invoice,
  StockTransfer,
  UnitDisplayMode,
  WarehouseEntry,
} from '../types/accounting';
import { isPostedInvoiceDoc } from './customerAgingEngine';

export function roundQty4(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 10000) / 10000;
}

export function formatQty4(value: number): string {
  const rounded = roundQty4(value);
  return rounded.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 4,
  });
}

/**
 * يحوّل الكمية بالوحدة الأساسية إلى عرض مرن بدقة 4 خانات عشرية
 * حسب وضع العرض: أصغر وحدة / أكبر وحدة / التدرج الهرمي (مثال: 2 كرتون + 3 عبوة).
 */
export function formatInventoryStockUnit(
  item: Pick<InventoryItem, 'unit' | 'extraUnits'>,
  baseQty: number,
  mode: UnitDisplayMode = 'hierarchy'
): string {
  const cleanQty = roundQty4(baseQty);
  const extras = [...(item.extraUnits || [])]
    .filter((u) => Number(u.packFactor) > 1 && u.unitName?.trim())
    .sort((a, b) => Number(b.packFactor) - Number(a.packFactor));

  if (mode === 'smallest' || extras.length === 0) {
    return `${formatQty4(cleanQty)} ${item.unit}`;
  }

  if (mode === 'largest') {
    const largest = extras[0];
    const ratio = roundQty4(cleanQty / Number(largest.packFactor));
    return `${formatQty4(ratio)} ${largest.unitName}`;
  }

  // hierarchy mode
  const sign = cleanQty < 0 ? '-' : '';
  let remainder = Math.abs(cleanQty);
  const parts: string[] = [];

  for (const unit of extras) {
    const factor = Number(unit.packFactor);
    if (factor <= 1) continue;
    const whole = Math.floor(remainder / factor);
    if (whole > 0) {
      parts.push(`${whole.toLocaleString('en-US')} ${unit.unitName}`);
      remainder = roundQty4(remainder - whole * factor);
    }
  }

  if (remainder > 0.0001 || parts.length === 0) {
    parts.push(`${formatQty4(remainder)} ${item.unit}`);
  }

  return `${sign}${parts.join(' + ')}`;
}

export interface SingleItemTraceRow {
  id: string;
  date: string;
  docNumber: string;
  movementLabel: string;
  branchName: string;
  partyOrRef: string;
  qtyIn: number;
  qtyOut: number;
  runningBalance: number;
  unitPrice: number;
}

/**
 * تقرير تتبع حركة صنف واحد بين فترتين (من رصيد افتتاحي حتى الرصيد الختامي)
 */
export function buildSingleItemTraceReport(params: {
  item: InventoryItem;
  invoices: Invoice[];
  warehouseEntries: WarehouseEntry[];
  stockTransfers: StockTransfer[];
  branches: Branch[];
  fromDate: string;
  toDate: string;
  branchId?: string | 'all';
}): {
  openingBalance: number;
  totalIn: number;
  totalOut: number;
  closingBalance: number;
  rows: SingleItemTraceRow[];
} {
  const {
    item,
    invoices,
    warehouseEntries,
    stockTransfers,
    branches,
    fromDate,
    toDate,
    branchId,
  } = params;
  const branchName = (bid: string) => branches.find((b) => b.id === bid)?.name || 'فرع';

  interface RawMove {
    id: string;
    date: string;
    createdAt: string;
    docNumber: string;
    movementLabel: string;
    branchName: string;
    partyOrRef: string;
    qtyIn: number;
    qtyOut: number;
    unitPrice: number;
  }

  const moves: RawMove[] = [];

  const resolvePackFactor = (unitName?: string, explicitFactor?: number): number => {
    if (explicitFactor && Number.isFinite(explicitFactor) && explicitFactor > 0) {
      return explicitFactor;
    }
    if (!unitName || !unitName.trim() || unitName.trim() === item.unit.trim()) return 1;
    const match = (item.extraUnits || []).find(
      (u) => u.unitName.trim().toLowerCase() === unitName.trim().toLowerCase()
    );
    return match && Number(match.packFactor) > 0 ? Number(match.packFactor) : 1;
  };

  for (const inv of invoices) {
    if (!isPostedInvoiceDoc(inv)) continue;
    if (branchId && branchId !== 'all' && inv.branchId !== branchId) continue;
    for (const line of inv.lines) {
      if (line.itemId !== item.id) continue;
      const lineFactor = resolvePackFactor(line.unitName, line.packFactor);
      const rawQty = Number(line.quantity) || 0;
      const baseQty =
        line.quantityInBaseUnit && line.quantityInBaseUnit > 0
          ? Number(line.quantityInBaseUnit)
          : rawQty * lineFactor;
      const normalizedUnitPrice =
        baseQty > 0
          ? ((Number(line.unitPrice) || 0) * rawQty) / baseQty
          : Number(line.unitPrice) || 0;
      const isInbound = inv.type === 'purchase' || inv.type === 'sale_return';
      moves.push({
        id: `inv-${inv.id}-${line.id}`,
        date: inv.date,
        createdAt: inv.createdAt || inv.date,
        docNumber: inv.invoiceNumber,
        movementLabel:
          inv.type === 'sale'
            ? 'فاتورة بيع'
            : inv.type === 'purchase'
              ? 'فاتورة شراء'
              : inv.type === 'sale_return'
                ? 'مرتجع مبيعات'
                : 'مرتجع مشتريات',
        branchName: branchName(inv.branchId),
        partyOrRef: inv.partyName || '—',
        qtyIn: isInbound ? roundQty4(baseQty) : 0,
        qtyOut: isInbound ? 0 : roundQty4(baseQty),
        unitPrice: roundQty4(normalizedUnitPrice),
      });
    }
  }

  for (const entry of warehouseEntries) {
    if (entry.status === 'cancelled') continue;
    const entryBranchId = entry.targetBranchId || entry.sourceBranchId || 'br-main';
    if (branchId && branchId !== 'all' && entryBranchId !== branchId) continue;
    const isOutboundEntry =
      entry.kind === 'adjustment_out' ||
      entry.kind === 'damage_disposal' ||
      entry.kind === 'branch_dispatch';
    for (const line of entry.lines) {
      if (line.itemId !== item.id) continue;
      const lineAny = line as unknown as {
        unitName?: string;
        packFactor?: number;
        quantityInBaseUnit?: number;
        unitCost?: number;
        quantity: number;
      };
      const factor = resolvePackFactor(lineAny.unitName, lineAny.packFactor);
      const rawQty = Number(lineAny.quantity) || 0;
      const baseQty =
        lineAny.quantityInBaseUnit && lineAny.quantityInBaseUnit > 0
          ? Number(lineAny.quantityInBaseUnit)
          : rawQty * factor;
      const normalizedCost =
        baseQty > 0
          ? ((Number(lineAny.unitCost) || 0) * rawQty) / baseQty
          : Number(lineAny.unitCost) || 0;
      const label =
        entry.kind === 'opening_balance'
          ? 'رصيد افتتاحي مخزني'
          : entry.kind === 'adjustment_in'
            ? 'تسوية جردية (+)'
            : entry.kind === 'adjustment_out'
              ? 'تسوية عجز مخزني (-)'
              : entry.kind === 'damage_disposal'
                ? 'إتلاف/تالف مخزون (-)'
                : entry.kind === 'branch_dispatch'
                  ? 'صرف تحويل لفرع (-)'
                  : (entry.kind as string) === 'branch_receive'
                    ? 'استلام تحويل من فرع (+)'
                    : 'توريد مخزني مباشر';
      moves.push({
        id: `we-${entry.id}-${line.id}`,
        date: entry.date,
        createdAt: entry.createdAt || entry.date,
        docNumber: entry.entryNumber,
        movementLabel: label,
        branchName: branchName(entryBranchId),
        partyOrRef: entry.sourceName || 'المخزن الرئيسي',
        qtyIn: isOutboundEntry ? 0 : roundQty4(baseQty),
        qtyOut: isOutboundEntry ? roundQty4(baseQty) : 0,
        unitPrice: roundQty4(normalizedCost),
      });
    }
  }

  for (const tr of stockTransfers) {
    if (tr.itemId !== item.id || tr.status === 'cancelled') continue;
    if (!branchId || branchId === 'all' || tr.fromBranchId === branchId) {
      moves.push({
        id: `tr-out-${tr.id}`,
        date: tr.date,
        createdAt: tr.createdAt || tr.date,
        docNumber: tr.transferNumber,
        movementLabel: 'تحويل صادر لفرع',
        branchName: branchName(tr.fromBranchId),
        partyOrRef: `إلى ${branchName(tr.toBranchId)}`,
        qtyIn: 0,
        qtyOut: roundQty4(tr.quantity),
        unitPrice: tr.costPrice,
      });
    }
    if (
      tr.status === 'received' &&
      (!branchId || branchId === 'all' || tr.toBranchId === branchId)
    ) {
      moves.push({
        id: `tr-in-${tr.id}`,
        date: tr.date,
        createdAt: tr.receivedAt || tr.createdAt || tr.date,
        docNumber: tr.transferNumber,
        movementLabel: 'تحويل مستلم من فرع',
        branchName: branchName(tr.toBranchId),
        partyOrRef: `من ${branchName(tr.fromBranchId)}`,
        qtyIn: roundQty4(tr.quantity),
        qtyOut: 0,
        unitPrice: tr.costPrice,
      });
    }
  }

  moves.sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));

  let openingBalance = 0;
  let running = 0;
  let totalIn = 0;
  let totalOut = 0;
  const rows: SingleItemTraceRow[] = [];

  for (const m of moves) {
    if (fromDate && m.date < fromDate) {
      openingBalance = roundQty4(openingBalance + m.qtyIn - m.qtyOut);
      running = openingBalance;
      continue;
    }
    if (toDate && m.date > toDate) continue;
    running = roundQty4(running + m.qtyIn - m.qtyOut);
    totalIn = roundQty4(totalIn + m.qtyIn);
    totalOut = roundQty4(totalOut + m.qtyOut);
    rows.push({
      id: m.id,
      date: m.date,
      docNumber: m.docNumber,
      movementLabel: m.movementLabel,
      branchName: m.branchName,
      partyOrRef: m.partyOrRef,
      qtyIn: m.qtyIn,
      qtyOut: m.qtyOut,
      runningBalance: running,
      unitPrice: m.unitPrice,
    });
  }

  return {
    openingBalance,
    totalIn,
    totalOut,
    closingBalance: running,
    rows,
  };
}

/** Formats stock totals grouped by unit name so mixed units (pieces + cartons + kg) are never summed blindly. */
export function formatMixedUnitBreakdown(
  items: InventoryItem[],
  getQty: (item: InventoryItem) => number
): string {
  const byUnit = new Map<string, number>();
  for (const it of items) {
    const qty = roundQty4(Number(getQty(it)) || 0);
    if (qty === 0) continue;
    const unitLabel = (it.unit || 'وحدة').trim() || 'وحدة';
    byUnit.set(unitLabel, roundQty4((byUnit.get(unitLabel) || 0) + qty));
  }
  if (byUnit.size === 0) return '0';
  if (byUnit.size === 1) {
    const [unit, total] = Array.from(byUnit.entries())[0];
    return `${formatQty4(total)} ${unit}`;
  }
  return Array.from(byUnit.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([unit, total]) => `${formatQty4(total)} ${unit}`)
    .join(' + ') + (byUnit.size > 3 ? ` (+${byUnit.size - 3})` : '');
}

/**
 * Resolves the packFactor of a unit relative to the item's base unit.
 * Returns 1 for the base unit or unknown units.
 */
export function resolveUnitPackFactor(
  item: Pick<InventoryItem, 'unit' | 'extraUnits'>,
  unitName?: string
): number {
  const clean = (unitName || '').trim().toLowerCase();
  if (!clean || clean === (item.unit || '').trim().toLowerCase()) return 1;
  const match = (item.extraUnits || []).find(
    (u) => (u.unitName || '').trim().toLowerCase() === clean
  );
  const f = Number(match?.packFactor);
  return Number.isFinite(f) && f > 0 ? f : 1;
}

/**
 * Canonical unit price derivation from base unit:
 * Example: base unit = باكت (500), carton (packFactor = 20) => carton price = 10,000.
 * If an explicit override price is configured on the extra unit (>0), it is honored
 * unless ignoreOverride is true.
 */
export function computeUnitPriceFromBase(
  item: Pick<InventoryItem, 'unit' | 'sellPrice' | 'costPrice' | 'extraUnits'>,
  unitName: string | undefined,
  kind: 'sell' | 'cost' = 'sell',
  ignoreOverride = false
): number {
  const basePrice = Number(kind === 'cost' ? item.costPrice : item.sellPrice) || 0;
  const clean = (unitName || '').trim().toLowerCase();
  if (!clean || clean === (item.unit || '').trim().toLowerCase()) {
    return roundQty4(basePrice);
  }
  const match = (item.extraUnits || []).find(
    (u) => (u.unitName || '').trim().toLowerCase() === clean
  );
  if (!match) return roundQty4(basePrice);
  const factor = Number(match.packFactor) > 0 ? Number(match.packFactor) : 1;
  if (!ignoreOverride && kind === 'sell' && Number(match.sellPrice) > 0) {
    return roundQty4(Number(match.sellPrice));
  }
  return roundQty4(basePrice * factor);
}

/**
 * Converts a unit price accurately between any two unit pack factors.
 * Example: carton (factor 20) at 10,000 => packet (factor 1) = 500.
 */
export function convertPriceBetweenUnits(
  price: number,
  fromFactor: number,
  toFactor: number
): number {
  const safeFrom = Number.isFinite(fromFactor) && fromFactor > 0 ? fromFactor : 1;
  const safeTo = Number.isFinite(toFactor) && toFactor > 0 ? toFactor : 1;
  const safePrice = Number(price) || 0;
  return roundQty4((safePrice / safeFrom) * safeTo);
}

