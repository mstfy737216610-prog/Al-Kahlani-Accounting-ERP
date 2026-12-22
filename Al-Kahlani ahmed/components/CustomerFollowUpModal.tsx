import React, { useMemo, useState } from 'react';
import {
  CalendarClock,
  Check,
  Copy,
  MessageCircle,
  MessageSquare,
  Phone,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import type { MessageBlockKey } from '../types/accounting';
import {
  buildSmsUrl,
  buildVisualBlockMessage,
  buildWhatsAppUrl,
  getResolvedMessaging,
  resolveMessagingBlocks,
} from '../utils/erpHelpers';
import { formatMoney } from '../utils/rules';

const BLOCK_LABELS: Record<MessageBlockKey, string> = {
  customerName: 'اسم العميل',
  amount: 'المبلغ المستحق',
  previousBalance: 'الرصيد السابق',
  newBalance: 'إجمالي الرصيد الحالي',
  notes: 'التفاصيل / التأخير',
  docNo: 'أقدم فاتورة',
  date: 'التاريخ',
  company: 'اسم المنشأة',
  phone: 'رقم التواصل',
};

export interface FollowUpCustomerPayload {
  id: string;
  name: string;
  phone: string;
  branchId: string;
  balance: number;
  overdueAmount?: number;
  daysOverdue?: number;
  oldestInvoiceNumber?: string;
  responsibleUserId?: string;
}

export function CustomerFollowUpModal({
  customer,
  initialMode = 'message',
  onClose,
}: {
  customer: FollowUpCustomerPayload;
  initialMode?: 'message' | 'promise';
  onClose: () => void;
}) {
  const {
    state,
    todayIso,
    logCustomerMessage,
    upsertAlertAction,
    pushToast,
  } = useStore();
  const symbol = state.settings.currencySymbol;
  const [tab, setTab] = useState<'message' | 'promise'>(initialMode);
  const [phoneInput, setPhoneInput] = useState(customer.phone || '');
  const [copied, setCopied] = useState(false);

  const msgCfg = useMemo(() => getResolvedMessaging(state.settings), [state.settings]);
  const defaultBlocks = useMemo(
    () => resolveMessagingBlocks(msgCfg.overdueBlocks || msgCfg.blocks, 'overdue'),
    [msgCfg]
  );
  const [enabledBlocks, setEnabledBlocks] = useState<Record<MessageBlockKey, boolean>>(
    () => ({
      ...defaultBlocks.enabled,
      // Explicitly keep customer name OFF by default unless user toggles it ON
      customerName: Boolean(defaultBlocks.enabled.customerName),
    })
  );

  const buildText = (enabledMap: Record<MessageBlockKey, boolean>) => {
    const due = customer.overdueAmount && customer.overdueAmount > 0
      ? customer.overdueAmount
      : Math.max(0, customer.balance);
    const delayHint =
      customer.daysOverdue && customer.daysOverdue > 0
        ? `تجاوز موعد الاستحقاق بـ ${customer.daysOverdue} يوم — نرجو إفادتنا بموعد السداد المناسب.`
        : 'نرجو مراجعة رصيد حسابكم وإفادتنا بموعد السداد المناسب.';
    const composed = buildVisualBlockMessage({
      blocks: { order: defaultBlocks.order, enabled: enabledMap },
      kind: 'overdue',
      headerTitle: 'تذكير بحسابكم',
      values: {
        customerName: customer.name,
        amount: formatMoney(due, symbol),
        newBalance: formatMoney(customer.balance, symbol),
        docNo: customer.oldestInvoiceNumber || '',
        date: todayIso,
        notes: delayHint,
        company: state.settings.companyName || '',
        phone: state.settings.phone || '',
      },
    });
    return composed || `حسابكم لدينا هو ${formatMoney(customer.balance, symbol)}. نرجو إفادتنا بموعد السداد.`;
  };

  const [messageText, setMessageText] = useState(() => buildText(enabledBlocks));

  // Promise-to-Pay fields
  const existingAction = (state.alertActions || []).find(
    (a) => a.alertKey === `overdue_customer:${customer.id}`
  );
  const defaultPromiseDate = useMemo(() => {
    if (existingAction?.promiseToPayDate && existingAction.promiseToPayDate >= todayIso) {
      return existingAction.promiseToPayDate;
    }
    const d = new Date(`${todayIso}T12:00:00`);
    d.setDate(d.getDate() + 3);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }, [existingAction, todayIso]);

  const [promiseDate, setPromiseDate] = useState(defaultPromiseDate);
  const [promisedAmount, setPromisedAmount] = useState(
    String(
      existingAction?.promisedAmount ||
        (customer.overdueAmount && customer.overdueAmount > 0
          ? customer.overdueAmount
          : Math.max(0, customer.balance))
    )
  );
  const [promiseNote, setPromiseNote] = useState(existingAction?.resolutionNote || '');
  const [assigneeId, setAssigneeId] = useState(
    existingAction?.assignedToUserId || customer.responsibleUserId || ''
  );

  const toggleBlock = (key: MessageBlockKey) => {
    const next = { ...enabledBlocks, [key]: !enabledBlocks[key] };
    setEnabledBlocks(next);
    setMessageText(buildText(next));
  };

  const cleanPhone = phoneInput.replace(/[^\d+]/g, '');

  const handleOpenWhatsApp = () => {
    if (!cleanPhone) {
      pushToast('warning', 'أدخل رقم هاتف العميل أولاً.');
      return;
    }
    logCustomerMessage({
      customerId: customer.id,
      customerName: customer.name,
      phone: cleanPhone,
      channel: 'whatsapp',
      mode: 'manual',
      body: messageText,
    });
    const url = buildWhatsAppUrl(cleanPhone, messageText);
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    link.remove();
    pushToast('info', 'تم فتح واتساب وتسجيل الرسالة — يمكنك الآن تسجيل موعد السداد.');
    setTab('promise');
  };

  const handleOpenSms = () => {
    if (!cleanPhone) {
      pushToast('warning', 'أدخل رقم هاتف العميل أولاً.');
      return;
    }
    logCustomerMessage({
      customerId: customer.id,
      customerName: customer.name,
      phone: cleanPhone,
      channel: 'sms',
      mode: 'manual',
      body: messageText,
    });
    const url = buildSmsUrl(cleanPhone, messageText);
    const link = document.createElement('a');
    link.href = url;
    document.body.appendChild(link);
    link.click();
    link.remove();
    pushToast('info', 'تم فتح تطبيق الرسائل وتسجيل الرسالة.');
    setTab('promise');
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(messageText);
      setCopied(true);
      pushToast('success', 'تم نسخ نص الرسالة.');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      pushToast('warning', 'تعذر النسخ التلقائي — يمكنك نسخ النص يدوياً.');
    }
  };

  const handleSavePromise = (e: React.FormEvent) => {
    e.preventDefault();
    const res = upsertAlertAction({
      alertKey: `overdue_customer:${customer.id}`,
      category: 'overdue_customer',
      status: 'promised',
      branchId: customer.branchId,
      entityId: customer.id,
      entityName: customer.name,
      promiseToPayDate: promiseDate,
      promisedAmount: Number(promisedAmount) > 0 ? Number(promisedAmount) : undefined,
      baselineOverdueAtPromise:
        customer.overdueAmount && customer.overdueAmount > 0
          ? customer.overdueAmount
          : Math.max(0, customer.balance),
      assignedToUserId: assigneeId || undefined,
      resolutionNote: promiseNote.trim() || `تم الاتفاق على السداد بتاريخ ${promiseDate}`,
    });
    if (!res.ok) {
      pushToast('error', res.error || 'تعذر حفظ موعد السداد.');
      return;
    }
    onClose();
  };

  const branchUsers = (state.users || []).filter(
    (u) => u.isActive && (u.role === 'admin' || u.branchId === customer.branchId)
  );

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-[120] bg-slate-900/55 flex items-center justify-center p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-white dark:bg-slate-900 border border-[#84a5cc] dark:border-slate-700 rounded-[4px] shadow-xl overflow-hidden max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="erp-toolbar px-3 py-2 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-display font-bold text-[#0c2747] dark:text-slate-100 truncate">
              متابعة العميل: {customer.name}
            </div>
            <div className="text-[11px] text-slate-600 dark:text-slate-400">
              الرصيد: <strong className="font-mono text-red-700 dark:text-red-400">{formatMoney(customer.balance, symbol)}</strong>
              {customer.overdueAmount && customer.overdueAmount > 0 ? (
                <span> · المتأخر: <strong className="font-mono">{formatMoney(customer.overdueAmount, symbol)}</strong></span>
              ) : null}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="erp-btn p-1 cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode switch tabs */}
        <div className="flex border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 shrink-0">
          <button
            type="button"
            onClick={() => setTab('message')}
            className={`flex-1 py-2 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer border-b-2 transition-colors ${
              tab === 'message'
                ? 'border-[#1b59a3] text-[#0c2747] dark:text-sky-300 bg-white dark:bg-slate-900'
                : 'border-transparent text-slate-600 dark:text-slate-400'
            }`}
          >
            <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
            <span>اتصال ورسالة الحساب</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('promise')}
            className={`flex-1 py-2 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer border-b-2 transition-colors ${
              tab === 'promise'
                ? 'border-[#1b59a3] text-[#0c2747] dark:text-sky-300 bg-white dark:bg-slate-900'
                : 'border-transparent text-slate-600 dark:text-slate-400'
            }`}
          >
            <CalendarClock className="w-3.5 h-3.5 text-amber-600" />
            <span>تحديد موعد السداد</span>
          </button>
        </div>

        <div className="p-3 overflow-y-auto space-y-3">
          {tab === 'message' ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 shrink-0">
                  رقم الهاتف:
                </label>
                <input
                  type="tel"
                  dir="ltr"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="77XXXXXXX"
                  className="erp-input flex-1 min-w-[140px] px-2 py-1 text-xs font-mono"
                />
                {cleanPhone ? (
                  <a
                    href={`tel:${cleanPhone}`}
                    className="erp-btn px-2.5 py-1 text-xs font-bold inline-flex items-center gap-1 text-blue-700 dark:text-sky-300"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    <span>اتصال مباشر</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled
                    className="erp-btn px-2.5 py-1 text-xs font-bold inline-flex items-center gap-1 opacity-50"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    <span>اتصال</span>
                  </button>
                )}
              </div>

              <div>
                <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                  عناصر الرسالة (اضغط لإظهار أو إخفاء أي عنصر — اسم العميل مخفي افتراضياً):
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {defaultBlocks.order.map((key) => {
                    const active = Boolean(enabledBlocks[key]);
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => toggleBlock(key)}
                        className={`px-2 py-0.5 text-[11px] font-bold rounded-[3px] border cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#1b59a3] text-white border-[#1b59a3]'
                            : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-600'
                        }`}
                      >
                        {active ? '✓ ' : '+ '}
                        {BLOCK_LABELS[key] || key}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  نص الرسالة (قابل للتعديل بحرية):
                </label>
                <textarea
                  rows={6}
                  value={messageText}
                  onChange={(e) => setMessageText(e.target.value)}
                  className="erp-input w-full px-2.5 py-2 text-xs leading-relaxed"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleOpenWhatsApp}
                  className="py-2 px-3 rounded-[3px] bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>إرسال واتساب</span>
                </button>
                <button
                  type="button"
                  onClick={handleOpenSms}
                  className="py-2 px-3 rounded-[3px] bg-[#1b59a3] hover:bg-[#144785] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <MessageSquare className="w-4 h-4" />
                  <span>رسالة SMS</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="erp-btn py-2 px-3 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                  <span>{copied ? 'تم النسخ' : 'نسخ النص'}</span>
                </button>
              </div>
              <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                بعد تواصل العميل والرد عليك، انتقل لتبويب «تحديد موعد السداد» ليُحفظ الوعد تلقائياً في مركز التنبيهات والتحصيل.
              </div>
            </>
          ) : (
            <form onSubmit={handleSavePromise} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    تاريخ الوعد بالسداد *
                  </label>
                  <input
                    type="date"
                    required
                    value={promiseDate}
                    onChange={(e) => setPromiseDate(e.target.value)}
                    className="erp-input w-full px-2 py-1.5 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    المبلغ المتفق على سداده
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={promisedAmount}
                    onChange={(e) => setPromisedAmount(e.target.value)}
                    className="erp-input w-full px-2 py-1.5 text-xs font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  المحصّل / المسؤول عن المتابعة
                </label>
                <select
                  value={assigneeId}
                  onChange={(e) => setAssigneeId(e.target.value)}
                  className="erp-input w-full px-2 py-1.5 text-xs"
                >
                  <option value="">— غير محدد —</option>
                  {branchUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.fullName}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  ملاحظة المكالمة / تفاصيل الاتفاق
                </label>
                <textarea
                  rows={3}
                  value={promiseNote}
                  onChange={(e) => setPromiseNote(e.target.value)}
                  placeholder="مثال: وعد العميل بتحويل المبلغ يوم الخميس بعد الظهر..."
                  className="erp-input w-full px-2 py-1.5 text-xs"
                />
              </div>

              <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-[3px] px-2.5 py-1.5 text-[11px] text-amber-900 dark:text-amber-200">
                سيُنقل هذا التنبيه إلى تبويب «مواعيد دفع قادمة». وإذا حلّ الموعد دون سداد المبلغ المتأخر بالكامل سيرتفع تلقائياً لأعلى القائمة بوسم <strong>«وعد دفع مُخلَف»</strong>.
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="erp-btn px-3 py-1.5 text-xs font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-[3px] bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <CalendarClock className="w-3.5 h-3.5" />
                  <span>حفظ الموعد في مركز التنبيهات</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
