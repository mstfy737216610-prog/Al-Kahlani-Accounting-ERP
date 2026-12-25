import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  Lock,
  MessageCircle,
  Printer,
  Save,
  Send,
  X,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import type { Invoice, InvoiceLine, PaymentMethod, Voucher } from '../../types/accounting';
import {
  formatMoney,
  getInvoiceTypeLabel,
  getVoucherTypeLabel,
  roundMoney,
} from '../../utils/rules';
import { hasBranchPermission } from '../../utils/rbacNumbering';
import {
  buildSmsUrl,
  buildWhatsAppUrl,
} from '../../utils/erpHelpers';

function openExternalUrlSafe(url: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export interface DrillDownTarget {
  docType: 'invoice' | 'voucher' | 'journal_entry';
  docId?: string;
  docNumber?: string;
}

interface DocumentDrillDownModalProps {
  target: DrillDownTarget | null;
  onClose: () => void;
  onSaved?: () => void;
}

export function DocumentDrillDownModal({
  target,
  onClose,
  onSaved,
}: DocumentDrillDownModalProps) {
  const {
    state,
    currentUser,
    updateInvoice,
    updateVoucher,
    pushToast,
  } = useStore();

  const symbol = state.settings.currencySymbol;

  const resolvedDoc = useMemo(() => {
    if (!target) return null;
    if (target.docType === 'invoice') {
      const found =
        (target.docId ? state.invoices.find((i) => i.id === target.docId) : undefined) ||
        (target.docNumber ? state.invoices.find((i) => i.invoiceNumber === target.docNumber) : undefined);
      return found ? { kind: 'invoice' as const, doc: found } : null;
    }
    if (target.docType === 'voucher') {
      const found =
        (target.docId ? state.vouchers.find((v) => v.id === target.docId) : undefined) ||
        (target.docNumber ? state.vouchers.find((v) => v.voucherNumber === target.docNumber) : undefined);
      return found ? { kind: 'voucher' as const, doc: found } : null;
    }
    const entries = state.journalEntries || [];
    const found =
      (target.docId ? entries.find((e) => e.id === target.docId) : undefined) ||
      (target.docNumber ? entries.find((e) => e.entryNumber === target.docNumber) : undefined);
    return found ? { kind: 'journal_entry' as const, doc: found } : null;
  }, [target, state.invoices, state.vouchers, state.journalEntries]);

  const canEdit = useMemo(() => {
    if (!currentUser || !resolvedDoc) return false;
    if (resolvedDoc.kind === 'journal_entry') return false;
    if (currentUser.role === 'admin') return true;
    return hasBranchPermission(currentUser, resolvedDoc.doc.branchId, 'canEdit');
  }, [currentUser, resolvedDoc]);

  // Editable invoice state
  const [invDate, setInvDate] = useState('');
  const [invWarehouseId, setInvWarehouseId] = useState('');
  const [invPaymentMethod, setInvPaymentMethod] = useState<PaymentMethod>('cash');
  const [invCashboxId, setInvCashboxId] = useState('');
  const [invDiscount, setInvDiscount] = useState('');
  const [invNotes, setInvNotes] = useState('');
  const [invLines, setInvLines] = useState<InvoiceLine[]>([]);
  const [editReason, setEditReason] = useState('');

  // Editable voucher state
  const [vchDate, setVchDate] = useState('');
  const [vchAmount, setVchAmount] = useState('');
  const [vchCashboxId, setVchCashboxId] = useState('');
  const [vchReference, setVchReference] = useState('');
  const [vchNotes, setVchNotes] = useState('');

  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setSavedNotice(null);
    setErrorMsg(null);
    setEditReason('');
    if (!resolvedDoc) return;
    if (resolvedDoc.kind === 'invoice') {
      const inv = resolvedDoc.doc;
      setInvDate(inv.date || '');
      setInvWarehouseId(inv.warehouseId || '');
      setInvPaymentMethod(inv.paymentMethod || 'cash');
      setInvCashboxId(inv.cashboxId || '');
      setInvDiscount(inv.discount > 0 ? String(inv.discount) : '');
      setInvNotes(inv.notes || '');
      setInvLines((inv.lines || []).map((l) => ({ ...l })));
    } else if (resolvedDoc.kind === 'voucher') {
      const v = resolvedDoc.doc;
      setVchDate(v.date || '');
      setVchAmount(v.amount > 0 ? String(v.amount) : '');
      setVchCashboxId(v.cashboxId || '');
      setVchReference(v.reference || '');
      setVchNotes(v.notes || '');
    }
  }, [resolvedDoc]);

  useEffect(() => {
    if (!target) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [target, onClose]);

  if (!target) return null;

  const branchName = (branchId?: string) =>
    state.branches.find((b) => b.id === branchId)?.name || '—';

  const branchWarehouses = resolvedDoc && resolvedDoc.kind === 'invoice'
    ? state.warehouses.filter((w) => w.branchId === resolvedDoc.doc.branchId)
    : [];

  const branchCashboxes = resolvedDoc && resolvedDoc.kind !== 'journal_entry'
    ? state.cashboxes.filter((c) => c.branchId === resolvedDoc.doc.branchId)
    : [];

  const computedInvSubtotal = roundMoney(
    invLines.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0), 0)
  );
  const parsedInvDiscount = Math.max(0, Number(invDiscount) || 0);
  const computedInvNet = roundMoney(Math.max(0, computedInvSubtotal - parsedInvDiscount));

  const partyPhone = (() => {
    if (!resolvedDoc || resolvedDoc.kind === 'journal_entry') return '';
    const pid = resolvedDoc.doc.partyId;
    if (!pid) return '';
    const cus = state.customers.find((c) => c.id === pid);
    if (cus?.phone) return cus.phone;
    const sup = state.suppliers.find((s) => s.id === pid);
    return sup?.phone || '';
  })();

  const partyBalance = (() => {
    if (!resolvedDoc || resolvedDoc.kind === 'journal_entry') return null;
    const pid = resolvedDoc.doc.partyId;
    if (!pid) return null;
    const cus = state.customers.find((c) => c.id === pid);
    if (cus) return cus.balance;
    const sup = state.suppliers.find((s) => s.id === pid);
    return sup ? sup.balance : null;
  })();

  const buildUpdateMessage = (doc: Invoice | Voucher, kind: 'invoice' | 'voucher') => {
    const company = state.settings.companyName || 'الشركة';
    if (kind === 'invoice') {
      const inv = doc as Invoice;
      const lines = [
        `${company} — تحديث ${getInvoiceTypeLabel(inv.type)}`,
        `رقم المستند: ${inv.invoiceNumber}`,
        `التاريخ: ${inv.date}`,
        `الإجمالي الصافي: ${formatMoney(inv.netTotal, symbol)}`,
        partyBalance !== null ? `الرصيد الحالي: ${formatMoney(partyBalance, symbol)}` : '',
      ].filter(Boolean);
      return lines.join('\n');
    }
    const v = doc as Voucher;
    return [
      `${company} — تحديث ${getVoucherTypeLabel(v.type)}`,
      `رقم المستند: ${v.voucherNumber}`,
      `التاريخ: ${v.date}`,
      `المبلغ: ${formatMoney(v.amount, symbol)}`,
      partyBalance !== null ? `الرصيد الحالي: ${formatMoney(partyBalance, symbol)}` : '',
      v.notes?.trim() ? `ملاحظة: ${v.notes.trim()}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  };

  const handleManualNotify = (channel: 'whatsapp' | 'sms') => {
    if (!resolvedDoc || resolvedDoc.kind === 'journal_entry') return;
    if (!partyPhone.trim()) {
      pushToast('error', 'لا يوجد رقم هاتف مسجل لهذا العميل/المورد.');
      return;
    }
    const text = buildUpdateMessage(resolvedDoc.doc, resolvedDoc.kind);
    const url =
      channel === 'whatsapp'
        ? buildWhatsAppUrl(partyPhone, text)
        : buildSmsUrl(partyPhone, text);
    openExternalUrlSafe(url);
    pushToast('info', `تم تجهيز إشعار التحديث عبر ${channel === 'whatsapp' ? 'واتساب' : 'SMS'}.`);
  };

  const handleLineChange = (lineId: string, field: 'quantity' | 'unitPrice', raw: string) => {
    const val = Math.max(0, Number(raw) || 0);
    setInvLines((prev) =>
      prev.map((l) => {
        if (l.id !== lineId) return l;
        const nextQty = field === 'quantity' ? val : l.quantity;
        const nextPrice = field === 'unitPrice' ? val : l.unitPrice;
        const factor = l.packFactor && l.packFactor > 0 ? l.packFactor : 1;
        return {
          ...l,
          quantity: nextQty,
          quantityInBaseUnit: nextQty * factor,
          unitPrice: nextPrice,
          lineTotal: roundMoney(nextQty * nextPrice),
        };
      })
    );
  };

  const handleSaveInvoice = () => {
    if (!resolvedDoc || resolvedDoc.kind !== 'invoice') return;
    setErrorMsg(null);
    setSavedNotice(null);
    if (invPaymentMethod === 'cash' && !invCashboxId) {
      setErrorMsg('يرجى اختيار الصندوق للفاتورة النقدية.');
      return;
    }
    const res = updateInvoice({
      id: resolvedDoc.doc.id,
      date: invDate,
      warehouseId: invWarehouseId || resolvedDoc.doc.warehouseId,
      paymentMethod: invPaymentMethod,
      cashboxId: invPaymentMethod === 'cash' ? invCashboxId : undefined,
      lines: invLines,
      discount: parsedInvDiscount,
      netTotal: computedInvNet,
      notes: invNotes.trim(),
      reason: editReason.trim() || 'تعديل من شاشة كشف الحساب',
    });
    if (!res.ok) {
      setErrorMsg(res.error || 'تعذر حفظ تعديلات الفاتورة.');
      return;
    }
    setSavedNotice('تم حفظ التعديل وتحديث الرصيد والقيد المحاسبي فوراً (لم يتم إرسال إشعار تلقائي لتفادي التكرار).');
    pushToast('success', `تم تعديل الفاتورة ${resolvedDoc.doc.invoiceNumber} وتحديث الكشف.`);
    onSaved?.();
  };

  const handleSaveVoucher = () => {
    if (!resolvedDoc || resolvedDoc.kind !== 'voucher') return;
    setErrorMsg(null);
    setSavedNotice(null);
    const parsedAmt = Number(vchAmount);
    if (!Number.isFinite(parsedAmt) || parsedAmt <= 0) {
      setErrorMsg('يرجى إدخال مبلغ صحيح أكبر من صفر.');
      return;
    }
    const res = updateVoucher({
      id: resolvedDoc.doc.id,
      date: vchDate,
      cashboxId: vchCashboxId || resolvedDoc.doc.cashboxId,
      amount: roundMoney(parsedAmt),
      reference: vchReference.trim(),
      notes: vchNotes.trim(),
      reason: editReason.trim() || 'تعديل من شاشة كشف الحساب',
    });
    if (!res.ok) {
      setErrorMsg(res.error || 'تعذر حفظ تعديلات السند.');
      return;
    }
    setSavedNotice('تم حفظ تعديل السند وتحديث الرصيد والصندوق فوراً (لم يتم إرسال إشعار تلقائي لتفادي التكرار).');
    pushToast('success', `تم تعديل السند ${resolvedDoc.doc.voucherNumber} وتحديث الكشف.`);
    onSaved?.();
  };

  return (
    <div
      className="fixed inset-0 z-[90] bg-slate-950/60 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      data-testid="document-drilldown-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white dark:bg-slate-900 w-full sm:max-w-2xl max-h-[92vh] sm:rounded-xl rounded-t-2xl shadow-2xl border border-slate-200 dark:border-slate-700 flex flex-col overflow-hidden">
        {/* Compact Navy Header */}
        <div className="bg-[#0f3b6f] text-white px-4 py-3 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Eye className="w-4 h-4 text-sky-300 shrink-0" />
              <h3 className="text-sm font-bold truncate">
                {!resolvedDoc
                  ? 'عرض المستند'
                  : resolvedDoc.kind === 'invoice'
                    ? `${getInvoiceTypeLabel(resolvedDoc.doc.type)} — ${resolvedDoc.doc.invoiceNumber}`
                    : resolvedDoc.kind === 'voucher'
                      ? `${getVoucherTypeLabel(resolvedDoc.doc.type)} — ${resolvedDoc.doc.voucherNumber}`
                      : `قيد يومي — ${resolvedDoc.doc.entryNumber}`}
              </h3>
            </div>
            {resolvedDoc && (
              <div className="text-[11px] text-sky-100/90 mt-0.5 flex flex-wrap items-center gap-2">
                <span>{branchName(resolvedDoc.doc.branchId)}</span>
                <span>·</span>
                <span className="num">{resolvedDoc.doc.date}</span>
                {!canEdit && resolvedDoc.kind !== 'journal_entry' && (
                  <span className="inline-flex items-center gap-1 bg-white/15 px-1.5 py-0.5 rounded text-[10px]">
                    <Lock className="w-2.5 h-2.5" />
                    للقراءة فقط
                  </span>
                )}
              </div>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {resolvedDoc && (
              <button
                type="button"
                onClick={() => window.print()}
                className="h-8 px-2.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                title="طباعة"
              >
                <Printer className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">طباعة</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              data-testid="drilldown-close-btn"
              className="w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
              aria-label="إغلاق"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-3 text-xs">
          {!resolvedDoc ? (
            <div
              className="py-10 text-center space-y-2 text-slate-500 dark:text-slate-400"
              data-testid="drilldown-missing-state"
            >
              <div className="text-sm font-bold text-slate-700 dark:text-slate-200">
                المستند غير متاح أو تم حذفه/أرشفته
              </div>
              <div className="text-[11px] num">
                {target.docNumber ? `المرجع المطلوب: ${target.docNumber}` : ''}
              </div>
            </div>
          ) : (
            <>
              {savedNotice && (
                <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="font-semibold">{savedNotice}</span>
                </div>
              )}
              {errorMsg && (
                <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200 font-semibold">
                  {errorMsg}
                </div>
              )}

              {/* INVOICE VIEW / EDIT */}
              {resolvedDoc.kind === 'invoice' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                      <div className="text-[10px] text-slate-500">الطرف</div>
                      <div className="font-bold truncate mt-0.5">
                        {resolvedDoc.doc.partyName || 'نقدي'}
                      </div>
                    </div>
                    <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                      <div className="text-[10px] text-slate-500">التاريخ</div>
                      {canEdit ? (
                        <input
                          type="date"
                          value={invDate}
                          onChange={(e) => setInvDate(e.target.value)}
                          className="w-full mt-0.5 text-[11px] num bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-1.5 py-0.5"
                        />
                      ) : (
                        <div className="font-bold num mt-0.5">{resolvedDoc.doc.date}</div>
                      )}
                    </div>
                    <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                      <div className="text-[10px] text-slate-500">الدفع</div>
                      {canEdit ? (
                        <select
                          value={invPaymentMethod}
                          onChange={(e) => setInvPaymentMethod(e.target.value as PaymentMethod)}
                          className="w-full mt-0.5 text-[11px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-1 py-0.5"
                        >
                          <option value="cash">نقدي</option>
                          <option value="credit">آجل</option>
                        </select>
                      ) : (
                        <div className="font-bold mt-0.5">
                          {resolvedDoc.doc.paymentMethod === 'cash' ? 'نقدي' : 'آجل'}
                        </div>
                      )}
                    </div>
                    <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                      <div className="text-[10px] text-slate-500">المخزن</div>
                      {canEdit ? (
                        <select
                          value={invWarehouseId}
                          onChange={(e) => setInvWarehouseId(e.target.value)}
                          className="w-full mt-0.5 text-[11px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-1 py-0.5"
                        >
                          {branchWarehouses.map((w) => (
                            <option key={w.id} value={w.id}>{w.name}</option>
                          ))}
                        </select>
                      ) : (
                        <div className="font-bold truncate mt-0.5">
                          {state.warehouses.find((w) => w.id === resolvedDoc.doc.warehouseId)?.name || '—'}
                        </div>
                      )}
                    </div>
                  </div>

                  {invPaymentMethod === 'cash' && canEdit && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <label className="block">
                        <span className="text-[10.5px] font-semibold text-slate-600 dark:text-slate-300">الصندوق</span>
                        <select
                          value={invCashboxId}
                          onChange={(e) => setInvCashboxId(e.target.value)}
                          className="w-full mt-1 h-8 px-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                        >
                          <option value="">— اختر الصندوق —</option>
                          {branchCashboxes.map((cb) => (
                            <option key={cb.id} value={cb.id}>{cb.name}</option>
                          ))}
                        </select>
                      </label>
                    </div>
                  )}

                  {/* Invoice lines table */}
                  <div className="border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden">
                    <div className="px-3 py-1.5 bg-[#1b59a3] text-white text-[11px] font-bold flex items-center justify-between">
                      <span>أصناف الفاتورة ({invLines.length})</span>
                      <span className="num">الإجمالي: {formatMoney(computedInvSubtotal, symbol)}</span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-[11px]">
                        <thead className="bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          <tr>
                            <th className="text-right py-1.5 px-2.5">الصنف</th>
                            <th className="text-center py-1.5 px-2">الوحدة</th>
                            <th className="text-center py-1.5 px-2 w-20">الكمية</th>
                            <th className="text-center py-1.5 px-2 w-24">السعر</th>
                            <th className="text-left py-1.5 px-2.5">الإجمالي</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {invLines.map((ln) => (
                            <tr key={ln.id}>
                              <td className="py-1.5 px-2.5 font-semibold">{ln.itemName}</td>
                              <td className="py-1.5 px-2 text-center text-slate-500">{ln.unitName || ln.unit}</td>
                              <td className="py-1.5 px-2 text-center">
                                {canEdit ? (
                                  <input
                                    type="number"
                                    min="0"
                                    step="any"
                                    value={ln.quantity}
                                    onChange={(e) => handleLineChange(ln.id, 'quantity', e.target.value)}
                                    data-testid={`drilldown-line-qty-${ln.id}`}
                                    className="w-16 h-7 text-center num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                                  />
                                ) : (
                                  <span className="num">{ln.quantity}</span>
                                )}
                              </td>
                              <td className="py-1.5 px-2 text-center">
                                {canEdit ? (
                                  <input
                                    type="number"
                                    min="0"
                                    step="any"
                                    value={ln.unitPrice}
                                    onChange={(e) => handleLineChange(ln.id, 'unitPrice', e.target.value)}
                                    className="w-20 h-7 text-center num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                                  />
                                ) : (
                                  <span className="num">{formatMoney(ln.unitPrice, symbol)}</span>
                                )}
                              </td>
                              <td className="py-1.5 px-2.5 text-left num font-bold">
                                {formatMoney((Number(ln.quantity) || 0) * (Number(ln.unitPrice) || 0), symbol)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Discount, Notes, Net */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <label className="block">
                      <span className="text-[10.5px] font-semibold text-slate-600 dark:text-slate-300">الخصم</span>
                      {canEdit ? (
                        <input
                          type="number"
                          min="0"
                          step="any"
                          placeholder="0.00"
                          value={invDiscount}
                          onChange={(e) => setInvDiscount(e.target.value)}
                          data-testid="drilldown-invoice-discount"
                          className="w-full mt-1 h-8 px-2 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                        />
                      ) : (
                        <div className="mt-1 h-8 px-2 flex items-center num font-bold rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                          {formatMoney(resolvedDoc.doc.discount, symbol)}
                        </div>
                      )}
                    </label>
                    <label className="block sm:col-span-2">
                      <span className="text-[10.5px] font-semibold text-slate-600 dark:text-slate-300">ملاحظات</span>
                      {canEdit ? (
                        <input
                          type="text"
                          value={invNotes}
                          onChange={(e) => setInvNotes(e.target.value)}
                          placeholder="ملاحظة على الفاتورة..."
                          data-testid="drilldown-invoice-notes"
                          className="w-full mt-1 h-8 px-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                        />
                      ) : (
                        <div className="mt-1 h-8 px-2 flex items-center rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 truncate">
                          {resolvedDoc.doc.notes || '—'}
                        </div>
                      )}
                    </label>
                  </div>

                  {canEdit && (
                    <label className="block">
                      <span className="text-[10.5px] font-semibold text-slate-600 dark:text-slate-300">سبب التعديل (لسجل التدقيق)</span>
                      <input
                        type="text"
                        value={editReason}
                        onChange={(e) => setEditReason(e.target.value)}
                        placeholder="اختياري — مثال: تصحيح كمية أو سعر أو خصم"
                        className="w-full mt-1 h-8 px-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                      />
                    </label>
                  )}

                  <div className="p-2.5 rounded-lg bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                    <span className="font-bold text-slate-700 dark:text-slate-200">الصافي النهائي</span>
                    <span className="text-base font-extrabold num text-[#0f3b6f] dark:text-sky-300">
                      {formatMoney(canEdit ? computedInvNet : resolvedDoc.doc.netTotal, symbol)}
                    </span>
                  </div>
                </div>
              )}

              {/* VOUCHER VIEW / EDIT */}
              {resolvedDoc.kind === 'voucher' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                      <div className="text-[10px] text-slate-500">الطرف / المستفيد</div>
                      <div className="font-bold truncate mt-0.5">
                        {resolvedDoc.doc.partyName || resolvedDoc.doc.recipientName || '—'}
                      </div>
                    </div>
                    <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                      <div className="text-[10px] text-slate-500">الاتجاه</div>
                      <div className={`font-bold mt-0.5 ${resolvedDoc.doc.direction === 'in' ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>
                        {resolvedDoc.doc.direction === 'in' ? 'قبض (داخل)' : 'صرف (خارج)'}
                      </div>
                    </div>
                    <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 col-span-2 sm:col-span-1">
                      <div className="text-[10px] text-slate-500">التاريخ</div>
                      {canEdit ? (
                        <input
                          type="date"
                          value={vchDate}
                          onChange={(e) => setVchDate(e.target.value)}
                          className="w-full mt-0.5 text-[11px] num bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-1.5 py-0.5"
                        />
                      ) : (
                        <div className="font-bold num mt-0.5">{resolvedDoc.doc.date}</div>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <label className="block">
                      <span className="text-[10.5px] font-semibold text-slate-600 dark:text-slate-300">المبلغ</span>
                      {canEdit ? (
                        <input
                          type="number"
                          min="0"
                          step="any"
                          placeholder="0.00"
                          value={vchAmount}
                          onChange={(e) => setVchAmount(e.target.value)}
                          data-testid="drilldown-voucher-amount"
                          className="w-full mt-1 h-9 px-2.5 text-sm font-bold num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                        />
                      ) : (
                        <div className="mt-1 h-9 px-2.5 flex items-center text-sm font-bold num rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                          {formatMoney(resolvedDoc.doc.amount, symbol)}
                        </div>
                      )}
                    </label>
                    <label className="block">
                      <span className="text-[10.5px] font-semibold text-slate-600 dark:text-slate-300">الصندوق</span>
                      {canEdit ? (
                        <select
                          value={vchCashboxId}
                          onChange={(e) => setVchCashboxId(e.target.value)}
                          className="w-full mt-1 h-9 px-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                        >
                          {branchCashboxes.map((cb) => (
                            <option key={cb.id} value={cb.id}>{cb.name}</option>
                          ))}
                        </select>
                      ) : (
                        <div className="mt-1 h-9 px-2 flex items-center rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                          {state.cashboxes.find((c) => c.id === resolvedDoc.doc.cashboxId)?.name || '—'}
                        </div>
                      )}
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <label className="block">
                      <span className="text-[10.5px] font-semibold text-slate-600 dark:text-slate-300">المرجع</span>
                      {canEdit ? (
                        <input
                          type="text"
                          value={vchReference}
                          onChange={(e) => setVchReference(e.target.value)}
                          placeholder="رقم مرجع أو حوالة..."
                          className="w-full mt-1 h-8 px-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                        />
                      ) : (
                        <div className="mt-1 h-8 px-2 flex items-center rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                          {resolvedDoc.doc.reference || '—'}
                        </div>
                      )}
                    </label>
                    <label className="block">
                      <span className="text-[10.5px] font-semibold text-slate-600 dark:text-slate-300">البيان / الملاحظات</span>
                      {canEdit ? (
                        <input
                          type="text"
                          value={vchNotes}
                          onChange={(e) => setVchNotes(e.target.value)}
                          data-testid="drilldown-voucher-notes"
                          placeholder="ملاحظة السند..."
                          className="w-full mt-1 h-8 px-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                        />
                      ) : (
                        <div className="mt-1 h-8 px-2 flex items-center rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                          {resolvedDoc.doc.notes || '—'}
                        </div>
                      )}
                    </label>
                  </div>

                  {canEdit && (
                    <label className="block">
                      <span className="text-[10.5px] font-semibold text-slate-600 dark:text-slate-300">سبب التعديل (لسجل التدقيق)</span>
                      <input
                        type="text"
                        value={editReason}
                        onChange={(e) => setEditReason(e.target.value)}
                        placeholder="اختياري — مثال: تصحيح مبلغ أو بيان"
                        className="w-full mt-1 h-8 px-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                      />
                    </label>
                  )}
                </div>
              )}

              {/* JOURNAL ENTRY (READ ONLY) */}
              {resolvedDoc.kind === 'journal_entry' && (
                <div className="space-y-3">
                  <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                    <div className="text-[10.5px] text-slate-500">البيان العام</div>
                    <div className="font-bold mt-0.5">{resolvedDoc.doc.description || '—'}</div>
                  </div>
                  <div className="border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden">
                    <table className="w-full text-[11px]">
                      <thead className="bg-[#1b59a3] text-white">
                        <tr>
                          <th className="text-right py-1.5 px-2.5">الحساب</th>
                          <th className="text-right py-1.5 px-2.5">البيان</th>
                          <th className="text-left py-1.5 px-2.5">مدين</th>
                          <th className="text-left py-1.5 px-2.5">دائن</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {resolvedDoc.doc.lines.map((ln) => {
                          const acc = state.accounts.find((a) => a.id === ln.accountId);
                          return (
                            <tr key={ln.id}>
                              <td className="py-1.5 px-2.5 font-semibold">{acc?.name || ln.accountName || ln.accountCode}</td>
                              <td className="py-1.5 px-2.5 text-slate-500">{ln.memo || '—'}</td>
                              <td className="py-1.5 px-2.5 text-left num text-rose-700 dark:text-rose-400">
                                {ln.debit > 0 ? formatMoney(ln.debit, symbol) : '—'}
                              </td>
                              <td className="py-1.5 px-2.5 text-left num text-emerald-700 dark:text-emerald-400">
                                {ln.credit > 0 ? formatMoney(ln.credit, symbol) : '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot className="bg-slate-50 dark:bg-slate-800 font-bold">
                        <tr>
                          <td colSpan={2} className="py-1.5 px-2.5">الإجمالي المتوازن</td>
                          <td className="py-1.5 px-2.5 text-left num">
                            {formatMoney(
                              resolvedDoc.doc.lines.reduce((s, l) => s + (Number(l.debit) || 0), 0),
                              symbol
                            )}
                          </td>
                          <td className="py-1.5 px-2.5 text-left num">
                            {formatMoney(
                              resolvedDoc.doc.lines.reduce((s, l) => s + (Number(l.credit) || 0), 0),
                              symbol
                            )}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Action Footer */}
        <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5">
            {resolvedDoc && resolvedDoc.kind !== 'journal_entry' && partyPhone && (
              <>
                <button
                  type="button"
                  onClick={() => handleManualNotify('whatsapp')}
                  data-testid="drilldown-notify-whatsapp-btn"
                  className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>إرسال تحديث واتساب</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleManualNotify('sms')}
                  className="h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Send className="w-3 h-3" />
                  <span>SMS</span>
                </button>
              </>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold cursor-pointer"
            >
              إغلاق (مع بقاء التقرير)
            </button>
            {canEdit && resolvedDoc?.kind === 'invoice' && (
              <button
                type="button"
                onClick={handleSaveInvoice}
                data-testid="drilldown-save-btn"
                className="h-8 px-3.5 rounded-lg bg-[#0f3b6f] hover:bg-[#1b59a3] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>حفظ التعديلات</span>
              </button>
            )}
            {canEdit && resolvedDoc?.kind === 'voucher' && (
              <button
                type="button"
                onClick={handleSaveVoucher}
                data-testid="drilldown-save-btn"
                className="h-8 px-3.5 rounded-lg bg-[#0f3b6f] hover:bg-[#1b59a3] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>حفظ التعديلات</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
