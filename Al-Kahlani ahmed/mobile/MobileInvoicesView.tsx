import React, { useEffect, useMemo, useState } from 'react';
import { Minus, Plus, Search, Trash2, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import type { InvoiceLine, InvoiceType, PaymentMethod } from '../types/accounting';
import {
  calculateInvoiceTotals,
  formatMoney,
  getInvoiceTypeLabel,
  getItemWarehouseStock,
  roundMoney,
} from '../utils/rules';
import {
  filterCashboxesForUser,
  filterWarehousesForUser,
  resolveDefaultCashboxId,
  resolveDefaultWarehouseId,
} from '../utils/rbacNumbering';
import {
  isDateInRange,
  resolveDateRangePreset,
  type DateRangePreset,
} from '../utils/dateFilterHelpers';
import { matchesSmartQuery } from '../utils/searchUtils';
import { AutocompleteSelect, type AutocompleteOption } from '../components/ui/AutocompleteSelect';
import { SmartDateRangeBar } from '../components/ui/SmartDateRangeBar';

export interface MobileInvoicesViewProps {
  invoiceType: InvoiceType;
}

export function MobileInvoicesView({ invoiceType }: MobileInvoicesViewProps) {
  const {
    state,
    currentUser,
    activeBranchId,
    workingBranchId,
    todayIso,
    createInvoice,
    pushToast,
  } = useStore();

  const [mode, setMode] = useState<'new' | 'list'>('new');
  const [date, setDate] = useState(todayIso);
  const [warehouseId, setWarehouseId] = useState('');
  const [cashboxId, setCashboxId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [partyId, setPartyId] = useState('cash_customer');
  const [discount, setDiscount] = useState('0');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<InvoiceLine[]>([]);
  const [itemSheetOpen, setItemSheetOpen] = useState(false);
  const [itemQuery, setItemQuery] = useState('');
  const [listQuery, setListQuery] = useState('');
  const [datePreset, setDatePreset] = useState<DateRangePreset>('today');
  const [fromDate, setFromDate] = useState(() => resolveDateRangePreset('today', todayIso).fromDate);
  const [toDate, setToDate] = useState(() => resolveDateRangePreset('today', todayIso).toDate);

  const symbol = state.settings.currencySymbol;
  const isPurchaseSide = invoiceType === 'purchase' || invoiceType === 'purchase_return';
  const workingBranch = state.branches.find((b) => b.id === workingBranchId) || null;

  const allowedWarehouses = useMemo(
    () =>
      filterWarehousesForUser(
        state.warehouses.filter((w) => w.branchId === workingBranchId),
        currentUser
      ),
    [state.warehouses, workingBranchId, currentUser]
  );

  const allowedCashboxes = useMemo(
    () =>
      filterCashboxesForUser(
        state.cashboxes.filter((c) => c.branchId === workingBranchId),
        currentUser
      ),
    [state.cashboxes, workingBranchId, currentUser]
  );

  useEffect(() => {
    setWarehouseId(resolveDefaultWarehouseId(state.warehouses, workingBranch, currentUser));
    setCashboxId(resolveDefaultCashboxId(state.cashboxes, workingBranch, currentUser));
    setPartyId(isPurchaseSide ? '' : 'cash_customer');
    setLines([]);
  }, [workingBranchId, invoiceType, currentUser?.id]);

  const parties = useMemo(
    () =>
      isPurchaseSide
        ? state.suppliers.filter((s) => s.branchId === workingBranchId)
        : state.customers.filter((c) => c.branchId === workingBranchId),
    [isPurchaseSide, state.suppliers, state.customers, workingBranchId]
  );

  const partyOptions: AutocompleteOption[] = useMemo(() => {
    const opts: AutocompleteOption[] = [];
    if (!isPurchaseSide) {
      opts.push({
        id: 'cash_customer',
        label: 'عميل نقدي مباشر',
        sublabel: 'بيع فوري',
        rightText: 'نقدي',
        keywords: 'نقدي مباشر cash',
      });
    }
    for (const p of parties) {
      opts.push({
        id: p.id,
        label: p.name,
        sublabel: [p.code, p.phone].filter(Boolean).join(' · ') || undefined,
        rightText: formatMoney(p.balance, symbol),
        rightTone: p.balance > 0 ? 'warning' : 'neutral',
        keywords: `${p.code || ''} ${p.phone || ''}`,
      });
    }
    return opts;
  }, [isPurchaseSide, parties, symbol]);

  const branchItems = useMemo(() => {
    const q = itemQuery.trim().toLowerCase();
    return state.items
      .filter((i) => i.branchId === workingBranchId)
      .filter((i) => {
        if (!q) return true;
        return (
          i.name.toLowerCase().includes(q) ||
          i.code.toLowerCase().includes(q)
        );
      })
      .slice(0, 60);
  }, [state.items, workingBranchId, itemQuery]);

  const totals = useMemo(
    () => calculateInvoiceTotals(lines, Number(discount) || 0),
    [lines, discount]
  );

  const addItemLine = (itemId: string) => {
    const item = state.items.find((i) => i.id === itemId);
    if (!item) return;
    const price = isPurchaseSide ? item.costPrice : item.sellPrice;
    setLines((prev) => {
      const idx = prev.findIndex((l) => l.itemId === item.id);
      if (idx >= 0) {
        return prev.map((l, i) => {
          if (i !== idx) return l;
          const nextQty = l.quantity + 1;
          return { ...l, quantity: nextQty, lineTotal: roundMoney(nextQty * l.unitPrice) };
        });
      }
      return [
        ...prev,
        {
          id: `ml-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          itemId: item.id,
          itemName: item.name,
          unit: item.unit,
          quantity: 1,
          unitPrice: price,
          costPrice: item.costPrice,
          lineTotal: roundMoney(price),
          isSpecial: Boolean(item.specialGroupId),
          specialGroupId: item.specialGroupId || null,
        },
      ];
    });
    setItemSheetOpen(false);
    setItemQuery('');
  };

  const updateLineQty = (id: string, delta: number) => {
    setLines((prev) =>
      prev
        .map((l) => {
          if (l.id !== id) return l;
          const next = Math.max(0, l.quantity + delta);
          return { ...l, quantity: next, lineTotal: roundMoney(next * l.unitPrice) };
        })
        .filter((l) => l.quantity > 0)
    );
  };

  const updateLinePrice = (id: string, raw: string) => {
    const val = Math.max(0, Number(raw) || 0);
    setLines((prev) =>
      prev.map((l) =>
        l.id === id ? { ...l, unitPrice: val, lineTotal: roundMoney(l.quantity * val) } : l
      )
    );
  };

  const handleSave = () => {
    const resolvedPartyName =
      partyId === 'cash_customer'
        ? 'عميل نقدي'
        : parties.find((p) => p.id === partyId)?.name || '';
    const res = createInvoice({
      type: invoiceType,
      date,
      warehouseId,
      partyId,
      partyName: resolvedPartyName,
      paymentMethod,
      cashboxId: paymentMethod === 'cash' ? cashboxId : undefined,
      lines,
      discount: Number(discount) || 0,
      notes,
    });
    if (!res.ok) {
      pushToast('error', res.error || 'تعذر حفظ الفاتورة.');
      return;
    }
    setLines([]);
    setDiscount('0');
    setNotes('');
    setMode('list');
  };

  const historyList = useMemo(() => {
    const q = listQuery.trim();
    return state.invoices
      .filter((inv) => {
        if (inv.syncFlag === 2 || inv.type !== invoiceType) return false;
        if (activeBranchId !== 'all' && inv.branchId !== activeBranchId) return false;
        if (!isDateInRange(inv.date, fromDate, toDate)) return false;
        if (!q) return true;
        return matchesSmartQuery([inv.invoiceNumber, inv.partyName, inv.notes], q);
      })
      .sort((a, b) => (b.createdAt || b.date).localeCompare(a.createdAt || a.date))
      .slice(0, 60);
  }, [state.invoices, invoiceType, activeBranchId, listQuery, fromDate, toDate]);

  return (
    <div className="space-y-3">
      {/* Mode Switcher */}
      <div className="grid grid-cols-2 gap-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-1">
        <button
          type="button"
          onClick={() => setMode('new')}
          className={`h-10 rounded-lg text-xs font-bold cursor-pointer ${
            mode === 'new'
              ? 'bg-blue-700 text-white'
              : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          {getInvoiceTypeLabel(invoiceType)} جديدة
        </button>
        <button
          type="button"
          onClick={() => setMode('list')}
          className={`h-10 rounded-lg text-xs font-bold cursor-pointer ${
            mode === 'list'
              ? 'bg-blue-700 text-white'
              : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          السجل ({historyList.length})
        </button>
      </div>

      {mode === 'new' ? (
        <div className="space-y-3">
          {/* Header Fields Card */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 space-y-3">
            <div className="grid grid-cols-2 gap-2.5">
              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">التاريخ</span>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full h-11 px-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg tabular-nums"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">طريقة الدفع</span>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                  className="w-full h-11 px-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                >
                  <option value="cash">نقدي</option>
                  <option value="credit">آجل</option>
                </select>
              </label>
            </div>

            <AutocompleteSelect
              id="mobile-invoice-party"
              label={isPurchaseSide ? 'المورد' : 'العميل'}
              placeholder={isPurchaseSide ? 'ابحث باسم أو هاتف المورد...' : 'ابحث باسم أو هاتف العميل...'}
              options={partyOptions}
              value={partyId}
              onChange={(id) => {
                setPartyId(id);
                if (id === 'cash_customer') setPaymentMethod('cash');
              }}
            />

            <div className="grid grid-cols-1 gap-2.5">
              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">المخزن</span>
                <select
                  value={warehouseId}
                  onChange={(e) => setWarehouseId(e.target.value)}
                  className="w-full h-11 px-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                >
                  <option value="">اختر المخزن</option>
                  {allowedWarehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
              </label>

              {paymentMethod === 'cash' && (
                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">الصندوق</span>
                  <select
                    value={cashboxId}
                    onChange={(e) => setCashboxId(e.target.value)}
                    className="w-full h-11 px-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                  >
                    <option value="">اختر الصندوق</option>
                    {allowedCashboxes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          </div>

          {/* Add Item Trigger */}
          <button
            type="button"
            onClick={() => setItemSheetOpen(true)}
            className="w-full h-12 rounded-xl border border-dashed border-blue-400 dark:border-blue-700 bg-blue-50/70 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300 text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            إضافة صنف إلى الفاتورة
          </button>

          {/* Lines Stack */}
          {lines.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
              {lines.map((line) => (
                <div key={line.id} className="p-3.5 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                        {line.itemName}
                      </p>
                      <p className="text-[11px] text-slate-500 tabular-nums">{line.unit}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setLines((prev) => prev.filter((l) => l.id !== line.id))}
                      className="p-1.5 text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-1 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg p-0.5">
                      <button
                        type="button"
                        onClick={() => updateLineQty(line.id, -1)}
                        className="w-9 h-9 rounded-md inline-flex items-center justify-center cursor-pointer"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="w-10 text-center text-xs font-bold tabular-nums">
                        {line.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateLineQty(line.id, 1)}
                        className="w-9 h-9 rounded-md inline-flex items-center justify-center cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <input
                      type="number"
                      step="any"
                      value={line.unitPrice}
                      onChange={(e) => updateLinePrice(line.id, e.target.value)}
                      className="w-24 h-10 px-2 text-xs text-center bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg tabular-nums"
                    />

                    <span className="text-xs font-bold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
                      {formatMoney(line.lineTotal, symbol)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Totals & Save */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 space-y-2.5">
            <div className="grid grid-cols-2 gap-2.5">
              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">الخصم</span>
                <input
                  type="number"
                  step="any"
                  value={discount}
                  onChange={(e) => setDiscount(e.target.value)}
                  className="w-full h-10 px-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg tabular-nums"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">ملاحظات</span>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="اختياري..."
                  className="w-full h-10 px-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </label>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">الصافي</span>
              <span className="text-lg font-bold text-slate-900 dark:text-slate-50 tabular-nums">
                {formatMoney(totals.netTotal, symbol)}
              </span>
            </div>

            <button
              type="button"
              onClick={handleSave}
              className="w-full h-12 rounded-xl bg-blue-700 text-white text-sm font-bold cursor-pointer"
            >
              حفظ الفاتورة
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-2.5">
            <SmartDateRangeBar
              preset={datePreset}
              fromDate={fromDate}
              toDate={toDate}
              todayIso={todayIso}
              onChange={(next) => {
                setDatePreset(next.preset);
                setFromDate(next.fromDate);
                setToDate(next.toDate);
              }}
            />
          </div>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={listQuery}
              onChange={(e) => setListQuery(e.target.value)}
              placeholder="بحث برقم الفاتورة أو العميل..."
              className="w-full pr-9 pl-3 h-11 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl"
            />
          </div>

          {historyList.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-center text-xs text-slate-500">
              لا توجد فواتير مسجلة.
            </div>
          ) : (
            <div className="space-y-2">
              {historyList.map((inv) => (
                <div
                  key={inv.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                      {inv.partyName}
                    </p>
                    <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                      {inv.invoiceNumber} · {inv.date} · {inv.paymentMethod === 'cash' ? 'نقدي' : 'آجل'}
                    </p>
                  </div>
                  <span className="text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
                    {formatMoney(inv.netTotal, symbol)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Bottom Sheet Item Picker */}
      {itemSheetOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-end">
          <div className="w-full max-h-[82vh] bg-white dark:bg-slate-900 rounded-t-2xl border-t border-slate-200 dark:border-slate-800 flex flex-col">
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <p className="text-sm font-bold">اختر صنفاً</p>
              <button
                type="button"
                onClick={() => setItemSheetOpen(false)}
                className="w-9 h-9 inline-flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-3 border-b border-slate-100 dark:border-slate-800">
              <input
                type="text"
                autoFocus
                value={itemQuery}
                onChange={(e) => setItemQuery(e.target.value)}
                placeholder="ابحث باسم الصنف أو الكود..."
                className="w-full h-11 px-3 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {branchItems.map((it) => {
                const stock = getItemWarehouseStock(it, warehouseId);
                return (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => addItemLine(it.id)}
                    className="w-full px-4 py-3 flex items-center justify-between gap-2 text-right hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                        {it.name}
                      </p>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        متوفر: {stock} {it.unit}
                      </p>
                    </div>
                    <span className="text-xs font-bold text-blue-700 dark:text-blue-400 tabular-nums whitespace-nowrap">
                      {formatMoney(isPurchaseSide ? it.costPrice : it.sellPrice, symbol)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
