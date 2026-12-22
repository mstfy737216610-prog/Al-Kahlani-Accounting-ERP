import React, { useMemo, useState } from 'react';
import { ArrowRight, FileText, Plus, Printer, Trash2 } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import type { QuoteLine } from '../types/accounting';
import { addDaysToIso, formatMoney, roundMoney, scopeByBranch } from '../utils/rules';
import { AutocompleteSelect } from './ui/AutocompleteSelect';

export function QuotesView() {
  const {
    state,
    currentUser,
    activeBranchId,
    workingBranchId,
    todayIso,
    saveQuote,
    deleteQuote,
    convertQuoteToInvoice,
    pushToast,
  } = useStore();

  const symbol = state.settings.currencySymbol || 'ر.ي';
  const [qtCustomerId, setQtCustomerId] = useState('');
  const [qtValidUntil, setQtValidUntil] = useState(addDaysToIso(todayIso, 14));
  const [qtItemId, setQtItemId] = useState('');
  const [qtUnitName, setQtUnitName] = useState('');
  const [qtQty, setQtQty] = useState('1');
  const [qtLines, setQtLines] = useState<QuoteLine[]>([]);
  const [qtDiscount, setQtDiscount] = useState('0');
  const [qtNotes, setQtNotes] = useState('');
  const [search, setSearch] = useState('');

  const scopedQuotes = useMemo(() => {
    if (!currentUser) return [];
    const base = scopeByBranch(state.quotes, activeBranchId, currentUser.role, currentUser.branchId);
    const q = search.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (item) =>
        item.quoteNumber.toLowerCase().includes(q) ||
        item.customerName.toLowerCase().includes(q) ||
        (item.notes || '').toLowerCase().includes(q)
    );
  }, [state.quotes, activeBranchId, currentUser, search]);

  const branchCustomers = useMemo(
    () => state.customers.filter((c) => c.branchId === workingBranchId),
    [state.customers, workingBranchId]
  );

  const branchItems = useMemo(
    () => state.items.filter((i) => i.branchId === workingBranchId),
    [state.items, workingBranchId]
  );

  const customerOptions = useMemo(
    () =>
      branchCustomers.map((c) => ({
        id: c.id,
        label: c.name,
        sublabel: c.phone || undefined,
      })),
    [branchCustomers]
  );

  const itemOptions = useMemo(
    () =>
      branchItems.map((i) => ({
        id: i.id,
        label: i.name,
        sublabel: `${i.unit} · ${formatMoney(i.sellPrice, symbol)}`,
        rightText: i.code,
      })),
    [branchItems, symbol]
  );

  if (!currentUser) return null;

  const subtotal = roundMoney(qtLines.reduce((s, l) => s + l.lineTotal, 0));
  const discountVal = Math.min(subtotal, Math.max(0, Number(qtDiscount) || 0));
  const netTotal = roundMoney(subtotal - discountVal);

  const selectedQuoteItem = branchItems.find((i) => i.id === qtItemId) || null;

  const handleAddQuoteLine = () => {
    const itm = selectedQuoteItem;
    const qty = Math.max(0.01, Number(qtQty) || 1);
    if (!itm) {
      pushToast('warning', 'اختر صنفاً أولاً لإضافته إلى عرض السعر.');
      return;
    }
    const effUnitName = (qtUnitName || itm.unit).trim() || itm.unit;
    const ex = (itm.extraUnits || []).find((u) => u.unitName === effUnitName);
    const packFactor = effUnitName === itm.unit ? 1 : ex && ex.packFactor > 0 ? ex.packFactor : 1;
    const unitPrice =
      effUnitName === itm.unit
        ? itm.sellPrice
        : ex && ex.sellPrice > 0
          ? ex.sellPrice
          : roundMoney(itm.sellPrice * packFactor);
    setQtLines((prev) => [
      ...prev,
      {
        id: `ql-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        itemId: itm.id,
        itemName: itm.name,
        unit: itm.unit,
        unitName: effUnitName,
        packFactor,
        quantityInBaseUnit: roundMoney(qty * packFactor),
        quantity: qty,
        unitPrice,
        costPrice: itm.costPrice,
        lineTotal: roundMoney(qty * unitPrice),
      },
    ]);
    setQtItemId('');
    setQtUnitName('');
    setQtQty('1');
  };

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-2">
          <FileText className="w-5 h-5 text-brand-600 dark:text-emerald-400" />
          <div>
            <h1 className="text-sm font-display font-bold text-slate-900 dark:text-slate-100">
              عروض الأسعار وطلبات الحجز المبدئية
            </h1>
            <p className="text-[11px] text-slate-500">
              أنشئ عروض أسعار رسمية للعملاء وحوّلها بضغطة زر إلى فاتورة مبيعات نقدية أو آجلة
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث برقم العرض أو اسم العميل..."
            className="h-9 px-3 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg flex-1 sm:w-64"
          />
          <button
            type="button"
            onClick={() => window.print()}
            className="erp-btn h-9 px-3 inline-flex items-center gap-1.5 text-xs font-bold cursor-pointer shrink-0"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>طباعة</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs no-print">
          <h2 className="text-sm font-display font-bold">إنشاء عرض سعر / طلب حجز جديد</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <AutocompleteSelect
                id="quote-customer-select"
                label="العميل"
                placeholder="ابحث باسم العميل..."
                options={customerOptions}
                value={qtCustomerId}
                onChange={setQtCustomerId}
              />
            </div>
            <div>
              <label htmlFor="quote-valid-until" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                صالح حتى
              </label>
              <input
                id="quote-valid-until"
                type="date"
                value={qtValidUntil}
                onChange={(e) => setQtValidUntil(e.target.value)}
                className="w-full h-9 px-2.5 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
          </div>

          <div className="space-y-2.5 bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 rounded-xl p-3">
            <AutocompleteSelect
              id="quote-item-select"
              label="إضافة صنف"
              placeholder="ابحث باسم الصنف أو الكود..."
              options={itemOptions}
              value={qtItemId}
              onChange={(id) => {
                setQtItemId(id);
                const picked = branchItems.find((i) => i.id === id);
                setQtUnitName(picked?.unit || '');
              }}
            />

            {(() => {
              const effUnitName = selectedQuoteItem
                ? (qtUnitName || selectedQuoteItem.unit).trim() || selectedQuoteItem.unit
                : '';
              const ex = selectedQuoteItem
                ? (selectedQuoteItem.extraUnits || []).find((u) => u.unitName === effUnitName)
                : undefined;
              const pf =
                selectedQuoteItem && effUnitName !== selectedQuoteItem.unit && ex && ex.packFactor > 0
                  ? ex.packFactor
                  : 1;
              const previewUnitPrice = selectedQuoteItem
                ? effUnitName === selectedQuoteItem.unit
                  ? selectedQuoteItem.sellPrice
                  : ex && ex.sellPrice > 0
                    ? ex.sellPrice
                    : roundMoney(selectedQuoteItem.sellPrice * pf)
                : 0;
              const previewQty = Math.max(0, Number(qtQty) || 0);
              const previewTotal = roundMoney(previewQty * previewUnitPrice);
              return (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 items-end">
                    <div>
                      <label htmlFor="quote-item-unit" className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                        الوحدة
                      </label>
                      <select
                        id="quote-item-unit"
                        data-testid="quote-unit-select"
                        disabled={!selectedQuoteItem}
                        value={effUnitName}
                        onChange={(e) => setQtUnitName(e.target.value)}
                        className="w-full h-9 px-2 text-xs font-bold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl disabled:opacity-60"
                      >
                        {!selectedQuoteItem ? (
                          <option value="">اختر صنفاً</option>
                        ) : (
                          <>
                            <option value={selectedQuoteItem.unit}>{selectedQuoteItem.unit}</option>
                            {(selectedQuoteItem.extraUnits || []).map((u) => (
                              <option key={u.id || u.unitName} value={u.unitName}>
                                {u.unitName} (×{u.packFactor})
                              </option>
                            ))}
                          </>
                        )}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="quote-item-qty" className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                        الكمية
                      </label>
                      <input
                        id="quote-item-qty"
                        type="number"
                        min="0.01"
                        step="any"
                        value={qtQty}
                        onChange={(e) => setQtQty(e.target.value)}
                        className="w-full h-9 px-2 num text-center font-bold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                      />
                    </div>
                    <div>
                      <span className="block text-[11px] font-bold text-slate-500 mb-1">السعر</span>
                      <div className="h-9 px-2 flex items-center justify-center num font-bold text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-700 dark:text-slate-200">
                        {formatMoney(previewUnitPrice, symbol)}
                      </div>
                    </div>
                    <div>
                      <span className="block text-[11px] font-bold text-slate-500 mb-1">الإجمالي</span>
                      <div className="h-9 px-2 flex items-center justify-center num font-extrabold text-xs bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700 rounded-xl text-amber-900 dark:text-amber-300">
                        {formatMoney(previewTotal, symbol)}
                      </div>
                    </div>
                  </div>
                  {selectedQuoteItem && pf > 1 && (
                    <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold">
                      يعادل {roundMoney(previewQty * pf)} {selectedQuoteItem.unit} (معامل التحويل ×{pf})
                    </div>
                  )}
                </>
              );
            })()}

            <button
              type="button"
              onClick={handleAddQuoteLine}
              className="w-full h-9 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl cursor-pointer inline-flex items-center justify-center gap-1.5"
              aria-label="إضافة صنف للعرض"
            >
              <Plus className="w-4 h-4" />
              <span>أضف الصنف إلى عرض السعر</span>
            </button>
          </div>

          {qtLines.length > 0 && (
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800">
              {qtLines.map((l) => (
                <div key={l.id} className="px-3 py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium truncate">{l.itemName}</div>
                    <div className="text-[11px] text-slate-500 num">
                      {l.quantity} {l.unitName || l.unit} × {formatMoney(l.unitPrice, symbol)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-semibold num">{formatMoney(l.lineTotal, symbol)}</span>
                    <button
                      type="button"
                      onClick={() => setQtLines((p) => p.filter((x) => x.id !== l.id))}
                      aria-label="حذف السطر"
                      className="text-slate-400 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="quote-discount" className="block text-[11px] text-slate-500 mb-1">
                الخصم ({symbol})
              </label>
              <input
                id="quote-discount"
                type="number"
                min="0"
                step="any"
                value={qtDiscount}
                onChange={(e) => setQtDiscount(e.target.value)}
                placeholder="الخصم"
                className="w-full h-9 px-3 num text-left bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <span className="block text-[11px] text-slate-500 mb-1">صافي العرض</span>
              <div className="h-9 px-3 bg-slate-50 dark:bg-slate-800 rounded-lg flex items-center justify-between font-bold num">
                <span className="text-slate-500 font-normal">الإجمالي:</span>
                <span>{formatMoney(netTotal, symbol)}</span>
              </div>
            </div>
          </div>

          <input
            type="text"
            value={qtNotes}
            onChange={(e) => setQtNotes(e.target.value)}
            placeholder="ملاحظات التسليم أو شروط العرض..."
            className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
          />

          <button
            type="button"
            onClick={() => {
              const cus = branchCustomers.find((c) => c.id === qtCustomerId);
              const res = saveQuote({
                date: todayIso,
                validUntil: qtValidUntil,
                customerId: qtCustomerId,
                customerName: cus?.name ?? '',
                lines: qtLines,
                subtotal,
                discount: discountVal,
                netTotal,
                status: 'sent',
                notes: qtNotes || undefined,
              });
              if (!res.ok && res.error) {
                pushToast('error', res.error);
                return;
              }
              setQtCustomerId('');
              setQtLines([]);
              setQtDiscount('0');
              setQtNotes('');
            }}
            className="w-full h-10 bg-brand-600 hover:bg-brand-700 text-white font-semibold rounded-lg cursor-pointer"
          >
            حفظ عرض السعر
          </button>
        </div>

        <div className="lg:col-span-7 space-y-3">
          {scopedQuotes.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-xs text-slate-400">
              لا توجد عروض أسعار حالياً.
            </div>
          ) : (
            scopedQuotes.map((q) => (
              <div
                key={q.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                  <div>
                    <span className="font-mono font-bold text-slate-900 dark:text-white">
                      {q.quoteNumber}
                    </span>{' '}
                    <span className="text-slate-400">·</span>{' '}
                    <span className="font-semibold">{q.customerName}</span>
                    <div className="text-[11px] text-slate-500 num mt-0.5">
                      التاريخ: {q.date} · صالح حتى: {q.validUntil} · {q.lines.length} أصناف
                    </div>
                  </div>
                  <div className="text-left num">
                    <div className="text-base font-bold text-brand-700 dark:text-emerald-400">
                      {formatMoney(q.netTotal, symbol)}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {q.status === 'converted'
                        ? `محوّل لفاتورة ${q.convertedInvoiceNumber ?? ''}`
                        : q.status === 'approved'
                          ? 'معتمد'
                          : 'قيد المراجعة'}
                    </div>
                  </div>
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-300 space-y-1">
                  {q.lines.map((l) => (
                    <div key={l.id} className="flex justify-between">
                      <span>
                        {l.itemName} ({l.quantity} {l.unit})
                      </span>
                      <span className="num">{formatMoney(l.lineTotal, symbol)}</span>
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 no-print">
                  <span className="text-[11px] text-slate-400">{q.notes || '—'}</span>
                  <div className="flex flex-wrap items-center gap-2">
                    {q.status !== 'converted' && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            const res = convertQuoteToInvoice(q.id, 'cash');
                            if (!res.ok && res.error) pushToast('error', res.error);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-brand-600 hover:bg-brand-700 text-white font-semibold rounded cursor-pointer whitespace-nowrap"
                        >
                          <ArrowRight className="w-3 h-3" />
                          <span>إنزال فاتورة نقدي</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const res = convertQuoteToInvoice(q.id, 'credit');
                            if (!res.ok && res.error) pushToast('error', res.error);
                          }}
                          className="px-2.5 py-1 border border-slate-300 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                        >
                          إنزال آجل
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => deleteQuote(q.id)}
                      aria-label="حذف عرض السعر"
                      className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
