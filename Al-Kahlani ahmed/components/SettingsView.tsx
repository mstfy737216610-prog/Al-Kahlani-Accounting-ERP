import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  BookOpen,
  Clock,
  FileText,
  ImagePlus,
  MessageSquare,
  Plus,
  Trash2,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { DEFAULT_BRAND_LOGO } from '../assets/brandLogo';
import { NumberingStudioPanel } from './NumberingStudioPanel';
import { VisualUserManualModal } from './VisualUserManualModal';
import {
  MESSAGE_BLOCK_LABELS,
  buildOwnerWhatsAppReport,
  buildVisualBlockMessage,
  buildWhatsAppUrl,
  getResolvedAlertSchedule,
  getResolvedMessaging,
  resolveMessagingBlocks,
} from '../utils/erpHelpers';
import {
  MAX_IMAGE_ASSET_BYTES,
  compressImageDataUrlToMaxBytes,
} from '../utils/cloudSyncService';
import type { MessageBlockKey } from '../types/accounting';

export function SettingsView() {
  const {
    state,
    currentUser,
    todayIso,
    alerts,
    cashboxAlerts,
    deepLink,
    clearDeepLink,
    updateSettings,
    pickDailyBackupFolder,
    runDailyFolderBackupNow,
    pushToast,
  } = useStore();
  const [tab, setTab] = useState<'invoices' | 'numbering' | 'messaging' | 'alerts_schedule' | 'items' | 'display' | 'srs'>(() => {
    if (deepLink?.nav === 'settings' && deepLink.tab) {
      const allowed = ['invoices', 'numbering', 'messaging', 'alerts_schedule', 'items', 'display', 'srs'];
      if (allowed.includes(deepLink.tab)) return deepLink.tab as 'invoices';
    }
    return 'invoices';
  });

  useEffect(() => {
    if (deepLink?.nav === 'settings' && deepLink.tab) {
      const allowed = ['invoices', 'numbering', 'messaging', 'alerts_schedule', 'items', 'display', 'srs'];
      if (allowed.includes(deepLink.tab)) {
        setTab(deepLink.tab as typeof tab);
      }
      clearDeepLink();
    }
  }, [deepLink, clearDeepLink]);
  const [newCheckTime, setNewCheckTime] = useState('16:00');
  const [manualOpen, setManualOpen] = useState(false);
  const logoRef = useRef<HTMLInputElement>(null);

  if (!currentUser) return null;
  const s = state.settings;
  const logoSrc = s.companyLogoDataUrl || DEFAULT_BRAND_LOGO;
  const messaging = getResolvedMessaging(s);
  const schedule = getResolvedAlertSchedule(s, state.ownerConfig.ownerWhatsApp || s.phone);

  const updateMessaging = (patch: Partial<typeof messaging>) => {
    updateSettings({ messaging: { ...messaging, ...patch } });
  };

  const updateSchedule = (patch: Partial<typeof schedule>) => {
    updateSettings({ alertSchedule: { ...schedule, ...patch } });
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      pushToast('error', 'حجم الصورة كبير جداً — الحد الأقصى 3 ميجابايت قبل الضغط التلقائي.');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      const rawUrl = String(reader.result || '');
      const compressed = await compressImageDataUrlToMaxBytes(rawUrl, MAX_IMAGE_ASSET_BYTES);
      updateSettings({ companyLogoDataUrl: compressed });
      pushToast('success', 'تم ضغط وتحديث شعار المؤسسة (≤100KB) وسيظهر على جميع الفواتير والتقارير.');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSendTestOwnerWhatsApp = () => {
    const totalCashBalance = state.cashboxes.reduce((sum, c) => sum + c.balance, 0);
    const totalReceivables = state.customers.reduce((sum, c) => sum + Math.max(0, c.balance), 0);
    const text = buildOwnerWhatsAppReport({
      companyName: s.companyName,
      todayIso,
      symbol: s.currencySymbol,
      cashboxAlerts,
      overdueCustomers: alerts.overdueCustomers,
      lowStockCount: alerts.lowStockItems.length,
      totalCashBalance,
      totalReceivables,
    });
    const a = document.createElement('a');
    a.href = buildWhatsAppUrl(schedule.ownerWhatsApp || s.phone, text);
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.click();
    pushToast('info', 'تم فتح واتساب بكشف التنبيهات الحالي للمالك.');
  };

  const ToggleRow = ({
    label,
    hint,
    checked,
    onChange,
  }: {
    label: string;
    hint: string;
    checked: boolean;
    onChange: (v: boolean) => void;
  }) => (
    <label className="flex items-start justify-between gap-4 py-3.5 border-b border-slate-100 dark:border-slate-800 last:border-b-0 cursor-pointer">
      <div>
        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">{label}</div>
        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{hint}</div>
      </div>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="w-4 h-4 mt-0.5 accent-emerald-600 shrink-0"
      />
    </label>
  );

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg overflow-x-auto w-fit max-w-full">
        {[
          { id: 'invoices', label: 'الشعار والفواتير' },
          { id: 'numbering', label: 'الترقيم الذكي' },
          { id: 'messaging', label: 'الرسائل النصية (SMS / واتساب)' },
          { id: 'alerts_schedule', label: 'جدولة تنبيهات المالك' },
          { id: 'items', label: 'الأصناف والتحويلات' },
          { id: 'display', label: 'الخطوط والواجهة' },
          { id: 'srs', label: 'وثيقة المتطلبات' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as typeof tab)}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
              tab === t.id
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* 1. Invoice Branding, Custom Logo & Company Info */}
      {tab === 'invoices' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 max-w-3xl space-y-5">
          <h2 className="text-sm font-display font-bold">شعار المؤسسة وبيانات الفواتير المعتمدة</h2>

          {/* Logo Upload / Preview Box */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4 text-xs">
            <div className="flex items-center gap-4">
              <img
                src={logoSrc}
                alt="شعار المؤسسة"
                className="w-16 h-16 rounded-xl object-contain bg-white border border-slate-200 p-1"
              />
              <div>
                <div className="font-bold text-slate-900 dark:text-slate-100">شعار البرنامج والفاتورة</div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  يظهر في ترويسة الفواتير المطبوعة، تقارير خرائط المناطق PDF، والقائمة الجانبية.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <input
                ref={logoRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                onChange={handleLogoUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => logoRef.current?.click()}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 bg-brand-600 hover:bg-brand-700 text-white font-semibold rounded-lg cursor-pointer"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                <span>تغيير الشعار</span>
              </button>
              {s.companyLogoDataUrl && (
                <button
                  type="button"
                  onClick={() => updateSettings({ companyLogoDataUrl: '' })}
                  className="h-9 px-3 border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
                >
                  استعادة الشعار الافتراضي
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-medium mb-1">اسم المؤسسة (بالعربية)</label>
              <input
                type="text"
                value={s.companyName}
                onChange={(e) => updateSettings({ companyName: e.target.value })}
                className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">اسم المؤسسة (بالإنجليزية)</label>
              <input
                type="text"
                dir="ltr"
                value={s.companyNameEn || ''}
                onChange={(e) => updateSettings({ companyNameEn: e.target.value })}
                placeholder="Al-Kahlani Accounting ERP"
                className="w-full h-9 px-3 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">الهاتف الرئيسي</label>
              <input
                type="text"
                dir="ltr"
                value={s.phone}
                onChange={(e) => updateSettings({ phone: e.target.value })}
                className="w-full h-9 px-3 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">هاتف إضافي / خدمة العملاء</label>
              <input
                type="text"
                dir="ltr"
                value={s.phoneSecondary || ''}
                onChange={(e) => updateSettings({ phoneSecondary: e.target.value })}
                className="w-full h-9 px-3 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">الرقم الضريبي / السجل التجاري</label>
              <input
                type="text"
                dir="ltr"
                value={s.taxNumber}
                onChange={(e) => updateSettings({ taxNumber: e.target.value })}
                className="w-full h-9 px-3 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">رمز العملة المحلية</label>
              <input
                type="text"
                value={s.currencySymbol}
                onChange={(e) => updateSettings({ currencySymbol: e.target.value })}
                className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">البريد الإلكتروني</label>
              <input
                type="email"
                dir="ltr"
                value={s.companyEmail || ''}
                onChange={(e) => updateSettings({ companyEmail: e.target.value })}
                className="w-full h-9 px-3 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">الموقع الإلكتروني</label>
              <input
                type="text"
                dir="ltr"
                value={s.companyWebsite || ''}
                onChange={(e) => updateSettings({ companyWebsite: e.target.value })}
                className="w-full h-9 px-3 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-medium mb-1">العنوان الرسمي المطبوع على الفاتورة</label>
              <input
                type="text"
                value={s.companyAddress || ''}
                onChange={(e) => updateSettings({ companyAddress: e.target.value })}
                className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-medium mb-1">ملاحظة تذييل الفاتورة المطبوعة</label>
              <input
                type="text"
                value={s.invoiceFooterNote}
                onChange={(e) => updateSettings({ invoiceFooterNote: e.target.value })}
                className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
            <ToggleRow
              label="إظهار الشعار الرسمي في ترويسة الفواتير المطبوعة"
              hint="يطبع الشعار مع الاسم والهاتف والرقم الضريبي مثل الفواتير التجارية المعتمدة."
              checked={s.showLogoOnInvoice !== false}
              onChange={(v) => updateSettings({ showLogoOnInvoice: v })}
            />
            <ToggleRow
              label="إظهار التكلفة في قائمة فواتير المبيعات"
              hint="يعرض عمود إجمالي التكلفة بجانب صافي الفاتورة في وضع عرض البيانات."
              checked={s.showCostInSalesList}
              onChange={(v) => updateSettings({ showCostInSalesList: v })}
            />
            <ToggleRow
              label="إخفاء خانة العميل النقدي في فواتير البيع"
              hint="يُلزم المستخدم باختيار عميل مسجل لكل فاتورة بيع."
              checked={s.hideCashCustomerOption}
              onChange={(v) => updateSettings({ hideCashCustomerOption: v })}
            />
            <ToggleRow
              label="إظهار وقت وتاريخ الطباعة على الوثائق والمستندات"
              hint="يطبع طابعاً زمنياً أسفل الفواتير والسندات عند الطباعة."
              checked={s.showPrintTimestamp}
              onChange={(v) => updateSettings({ showPrintTimestamp: v })}
            />
          </div>
        </div>
      )}

      {/* 2. Customer SMS & WhatsApp Messaging Settings (Direct Auto vs Manual) */}
      {tab === 'messaging' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 max-w-3xl space-y-5 text-xs">
          <div className="flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-brand-600" />
            <h2 className="text-sm font-display font-bold">إعدادات إرسال الرسائل النصية للعملاء (SMS / واتساب)</h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-medium mb-1.5">طريقة الإرسال للعملاء</label>
              <div className="flex gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => updateMessaging({ mode: 'auto' })}
                  className={`flex-1 py-2 rounded font-semibold cursor-pointer ${
                    messaging.mode === 'auto'
                      ? 'bg-brand-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  مباشر / تلقائي عند الحفظ
                </button>
                <button
                  type="button"
                  onClick={() => updateMessaging({ mode: 'manual' })}
                  className={`flex-1 py-2 rounded font-semibold cursor-pointer ${
                    messaging.mode === 'manual'
                      ? 'bg-brand-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  يدوي (بزر إرسال)
                </button>
              </div>
            </div>

            <div>
              <label className="block font-medium mb-1.5">قناة الإرسال الافتراضية</label>
              <select
                value={messaging.defaultChannel}
                onChange={(e) =>
                  updateMessaging({ defaultChannel: e.target.value as 'whatsapp' | 'sms' | 'both' })
                }
                className="w-full h-10 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="whatsapp">واتساب (WhatsApp)</option>
                <option value="sms">رسالة نصية (SMS)</option>
                <option value="both">إتاحة القناتين معاً</option>
              </select>
            </div>
          </div>

          <div className="border-t border-slate-200 dark:border-slate-800 pt-2">
            <ToggleRow
              label="تفعيل الإرسال عند حفظ فاتورة مبيعات"
              hint="عند الوضع المباشر يجهّز ويفتح رسالة للعميل فور حفظ الفاتورة."
              checked={messaging.sendOnSaleInvoice}
              onChange={(v) => updateMessaging({ sendOnSaleInvoice: v })}
            />
            <ToggleRow
              label="تفعيل الإرسال عند تسجيل سند قبض"
              hint="يُشعر العميل بالمبلغ المستلم والرصيد المتبقي مباشرة."
              checked={messaging.sendOnReceiptVoucher}
              onChange={(v) => updateMessaging({ sendOnReceiptVoucher: v })}
            />
          </div>

          <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
            {(() => {
              const currentBlocks = resolveMessagingBlocks(messaging.receiptBlocks || messaging.blocks, 'receipt');
              const toggleBlock = (key: MessageBlockKey) => {
                const next = {
                  order: currentBlocks.order,
                  enabled: { ...currentBlocks.enabled, [key]: !currentBlocks.enabled[key] },
                };
                updateMessaging({ receiptBlocks: next, blocks: next });
              };
              const moveBlock = (idx: number, dir: -1 | 1) => {
                const nextOrder = [...currentBlocks.order];
                const swapIdx = idx + dir;
                if (swapIdx < 0 || swapIdx >= nextOrder.length) return;
                [nextOrder[idx], nextOrder[swapIdx]] = [nextOrder[swapIdx], nextOrder[idx]];
                const next = { order: nextOrder, enabled: currentBlocks.enabled };
                updateMessaging({ receiptBlocks: next, blocks: next });
              };
              const previewText = buildVisualBlockMessage({
                blocks: currentBlocks,
                kind: 'receipt',
                headerTitle: 'إشعار استلام دفعة',
                values: {
                  customerName: 'عميل تجريبي',
                  docNo: 'RV-01-2026-00012',
                  date: todayIso,
                  amount: `50,000 ${state.settings.currencySymbol}`,
                  previousBalance: `150,000 ${state.settings.currencySymbol} (عليكم)`,
                  newBalance: `100,000 ${state.settings.currencySymbol} (عليكم)`,
                  notes: 'دفعة من الحساب',
                  company: state.settings.companyName,
                  phone: state.settings.phone || '770000000',
                },
              });
              return (
                <>
                  <div className="font-bold text-slate-800 dark:text-slate-100">
                    منشئ الرسائل المرئي (بدون أكواد — اسم العميل مخفي افتراضياً)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {currentBlocks.order.map((key, idx) => (
                      <div
                        key={key}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                      >
                        <label className="flex items-center gap-2 cursor-pointer font-medium">
                          <input
                            type="checkbox"
                            checked={Boolean(currentBlocks.enabled[key])}
                            onChange={() => toggleBlock(key)}
                            className="rounded border-slate-300"
                          />
                          <span>{MESSAGE_BLOCK_LABELS[key]}</span>
                        </label>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => moveBlock(idx, -1)}
                            disabled={idx === 0}
                            className="px-1.5 py-0.5 border border-slate-300 dark:border-slate-700 rounded disabled:opacity-30 cursor-pointer"
                            title="تحريك للأعلى"
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            onClick={() => moveBlock(idx, 1)}
                            disabled={idx === currentBlocks.order.length - 1}
                            className="px-1.5 py-0.5 border border-slate-300 dark:border-slate-700 rounded disabled:opacity-30 cursor-pointer"
                            title="تحريك للأسفل"
                          >
                            ↓
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="p-3 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 whitespace-pre-line leading-relaxed text-[11px]">
                    <div className="font-bold text-emerald-800 dark:text-emerald-300 mb-1">معاينة حية للرسالة:</div>
                    {previewText || 'اختر عنصراً واحداً على الأقل لإظهار المعاينة.'}
                  </div>
                </>
              );
            })()}
          </div>

          {/* Sent Messages Log */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
            <div className="font-semibold mb-2">
              آخر الرسائل المرسلة للعملاء ({(state.messageLogs || []).length})
            </div>
            <div className="space-y-1.5 max-h-48 overflow-y-auto">
              {(state.messageLogs || []).slice(0, 10).map((m) => (
                <div
                  key={m.id}
                  className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-2 text-[11px]"
                >
                  <div>
                    <span className="font-bold">{m.customerName}</span>{' '}
                    <span className="font-mono text-slate-400">({m.phone})</span> ·{' '}
                    <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                      {m.channel === 'whatsapp' ? 'واتساب' : 'SMS'}
                    </span>
                    <div className="text-slate-600 dark:text-slate-400 mt-0.5">{m.body}</div>
                  </div>
                  <span className="text-slate-400 shrink-0 num">{m.createdAt.slice(0, 10)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 3. Owner WhatsApp Alerts & Manual Time Schedule */}
      {tab === 'alerts_schedule' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 max-w-3xl space-y-5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-brand-600" />
              <h2 className="text-sm font-display font-bold">
                جدولة تنبيهات وكشوفات المالك (واتساب + الشاشة)
              </h2>
            </div>
            <button
              type="button"
              onClick={handleSendTestOwnerWhatsApp}
              className="h-9 px-3.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-lg cursor-pointer"
            >
              إرسال كشف تجريبي الآن (واتساب)
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block font-medium mb-1">رقم واتساب المالك (مع رمز الدولة بدون +)</label>
              <input
                type="text"
                dir="ltr"
                value={schedule.ownerWhatsApp}
                onChange={(e) => updateSchedule({ ownerWhatsApp: e.target.value })}
                placeholder="966501112233"
                className="w-full h-9 px-3 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">وقت التقرير الصباحي</label>
              <input
                type="time"
                value={schedule.morningReportTime}
                onChange={(e) => updateSchedule({ morningReportTime: e.target.value })}
                className="w-full h-9 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">وقت التحقق من تصفير الصندوق اليومي</label>
              <input
                type="time"
                value={schedule.dailyClosingTime}
                onChange={(e) => updateSchedule({ dailyClosingTime: e.target.value })}
                className="w-full h-9 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">يوم التذكير بالإقفال الشهري (1 - 28)</label>
              <input
                type="number"
                min={1}
                max={28}
                value={schedule.monthlyClosingDay}
                onChange={(e) =>
                  updateSchedule({
                    monthlyClosingDay: Math.min(28, Math.max(1, Number(e.target.value) || 28)),
                  })
                }
                className="w-full h-9 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">إضافة وقت تنبيه يدوي إضافي</label>
              <div className="flex gap-2">
                <input
                  type="time"
                  value={newCheckTime}
                  onChange={(e) => setNewCheckTime(e.target.value)}
                  className="flex-1 h-9 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newCheckTime) return;
                    const next = [...new Set([...schedule.customCheckTimes, newCheckTime])].sort();
                    updateSchedule({ customCheckTimes: next });
                  }}
                  className="inline-flex items-center gap-1 h-9 px-3 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-lg font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إضافة</span>
                </button>
              </div>
            </div>
          </div>

          {schedule.customCheckTimes.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-slate-500 flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" /> أوقات إضافية مبرمجة يدوياً:
              </span>
              {schedule.customCheckTimes.map((t) => (
                <span
                  key={t}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 font-mono font-semibold"
                >
                  {t}
                  <button
                    type="button"
                    onClick={() =>
                      updateSchedule({
                        customCheckTimes: schedule.customCheckTimes.filter((x) => x !== t),
                      })
                    }
                    className="text-slate-400 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
            <ToggleRow
              label="فتح نافذة التنبيهات تلقائياً عند دخول النظام"
              hint="تعرض العجوزات والصناديق غير المصفّرة والعملاء المتأخرين فور فتح التطبيق."
              checked={schedule.openAlertsOnStartup}
              onChange={(v) => updateSchedule({ openAlertsOnStartup: v })}
            />
            <ToggleRow
              label="تنبيه فوري عند وجود عجز في أي صندوق"
              hint="يرصد أي فرق سالب بين الجرد الفعلي والرصيد الدفتري في جميع الفروع."
              checked={schedule.enableCashboxDeficitAlert}
              onChange={(v) => updateSchedule({ enableCashboxDeficitAlert: v })}
            />
            <ToggleRow
              label="تنبيه الصندوق غير المصفّر / غير المقفل يومياً"
              hint="يُنبّه إذا بقي رصيد في الصندوق دون اعتماد إقفال اليوم."
              checked={schedule.enableUnclosedDailyAlert}
              onChange={(v) => updateSchedule({ enableUnclosedDailyAlert: v })}
            />
            <ToggleRow
              label="تنبيه عدم إقفال الصندوق شهرياً"
              hint="يتابع الإقفال الشهري لكل فرع ويعرض رابطاً مباشراً لسجل الصندوق."
              checked={schedule.enableUnclosedMonthlyAlert}
              onChange={(v) => updateSchedule({ enableUnclosedMonthlyAlert: v })}
            />
            <ToggleRow
              label="تنبيهات الزبائن المتأخرين عن السداد"
              hint="يُدرج العملاء المتجاوزين لفترة السماح ضمن التنبيهات وكشف واتساب."
              checked={schedule.enableOverdueCustomerAlert}
              onChange={(v) => updateSchedule({ enableOverdueCustomerAlert: v })}
            />
          </div>
        </div>
      )}

      {/* 4. Items & Transfer Settings */}
      {tab === 'items' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 max-w-3xl space-y-4">
          <h2 className="text-sm font-display font-bold">إعدادات الأصناف والمخزون والتحويلات</h2>
          <ToggleRow
            label="استخدام تاريخ الانتهاء لمراقبة الأصناف"
            hint="يعرض عمود تاريخ الصلاحية للمبيدات في جدول الأصناف."
            checked={s.useExpiryTracking}
            onChange={(v) => updateSettings({ useExpiryTracking: v })}
          />
          <ToggleRow
            label="إظهار الأصناف بدون رصيد في البحث السريع"
            hint="عند التعطيل تظهر فقط الأصناف المتوفرة بكمية أكبر من صفر في فاتورة البيع."
            checked={s.showZeroStockItems}
            onChange={(v) => updateSettings({ showZeroStockItems: v })}
          />
          <ToggleRow
            label="اعتماد تلقائي للتحويلات المخزنية إلى الفروع الأخرى"
            hint="عند التفعيل تُضاف الكمية للفرع المستلم فوراً دون انتظار خطوة تأكيد الاستلام."
            checked={s.autoApproveTransfers}
            onChange={(v) => updateSettings({ autoApproveTransfers: v })}
          />
          <div className="pt-3 flex items-center justify-between gap-4 text-xs">
            <div>
              <div className="font-semibold">فترة السماح الافتراضية لتنبيهات التأخر (بالأيام)</div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                تُحتسب بعد تاريخ آخر سحب آجل جديد (فاتورة بيع آجلة) — الرصيد الافتتاحي المترحل عند تأسيس العميل لا يُطلق تنبيه تأخير تلقائياً.
              </div>
            </div>
            <input
              type="number"
              min="1"
              data-testid="default-grace-days-input"
              value={s.defaultGraceAlertDays}
              onChange={(e) =>
                updateSettings({ defaultGraceAlertDays: Math.max(1, Number(e.target.value || 30)) })
              }
              className="w-24 h-9 px-3 text-left num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>

          <div className="pt-3 flex items-center justify-between gap-4 text-xs border-t border-slate-200 dark:border-slate-800">
            <div>
              <div className="font-semibold">قيمة خصم التأخير بالساعة (ر.ي)</div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                المبلغ المخصوم من الراتب الأساسي عن كل ساعة تأخير في الحضور (الافتراضي 500 ر.ي).
              </div>
            </div>
            <input
              type="number"
              min="0"
              step="50"
              data-testid="hourly-delay-penalty-input"
              value={s.hourlyDelayPenalty ?? 500}
              onChange={(e) =>
                updateSettings({ hourlyDelayPenalty: Math.max(0, Number(e.target.value) || 0) })
              }
              className="w-24 h-9 px-3 text-left num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>

          <div className="pt-3 flex flex-wrap items-center justify-between gap-4 text-xs border-t border-slate-200 dark:border-slate-800">
            <div>
              <div className="font-semibold">نمط عرض وحدات المخزون (الكميات المتوفرة)</div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                التبديل بين عرض الرصيد بأصغر وحدة أساسية، أكبر وحدة كبرى، أو التفصيل الهرمي الكامل (كرتون · باكت · حبة).
              </div>
            </div>
            <select
              aria-label="نمط عرض وحدات المخزون"
              data-testid="unit-display-mode-select"
              value={s.unitDisplayMode || 'smallest'}
              onChange={(e) =>
                updateSettings({
                  unitDisplayMode: e.target.value as 'smallest' | 'largest' | 'hierarchy',
                })
              }
              className="h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg font-semibold"
            >
              <option value="smallest">أصغر وحدة أساسية (مثال: 26 حبة)</option>
              <option value="largest">أكبر وحدة كبرى (مثال: 1 كرتون + 2 حبة)</option>
              <option value="hierarchy">تفصيل هرمي كامل (كرتون · باكت · حبة)</option>
            </select>
          </div>

          {currentUser.role === 'admin' && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="font-semibold">إقفال الفترة المحاسبية العام (منع التعديل أو الإدخال قبل التاريخ)</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    يمنع إنشاء أو تعديل أو حذف أي قيود أو فواتير أو سندات بتاريخ يسبق أو يساوي تاريخ الإقفال المحدد.
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="date"
                    aria-label="تاريخ إقفال الفترة المحاسبية"
                    data-testid="locked-until-date-input"
                    value={s.lockedUntilDate || ''}
                    onChange={(e) =>
                      updateSettings({ lockedUntilDate: e.target.value || undefined })
                    }
                    className="h-9 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                  {s.lockedUntilDate && (
                    <button
                      type="button"
                      onClick={() => updateSettings({ lockedUntilDate: undefined })}
                      className="h-9 px-2.5 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold cursor-pointer"
                    >
                      فك الإقفال
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <div className="font-semibold">وضع المزامنة والباقة المشغّلة للنظام</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    اختر بين المزامنة السحابية الكاملة مع Google Drive أو الاقتصار على Google Drive والنسخ المشفّرة فقط.
                  </div>
                </div>
                <select
                  aria-label="وضع المزامنة والباقة"
                  data-testid="subscription-mode-select"
                  value={s.subscriptionMode || 'cloud_and_drive'}
                  onChange={(e) =>
                    updateSettings({
                      subscriptionMode: e.target.value as 'cloud_and_drive' | 'drive_only',
                    })
                  }
                  className="h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg font-semibold"
                >
                  <option value="cloud_and_drive">المزامنة السحابية + النسخ الاحتياطي السحابي (الباقة الشاملة)</option>
                  <option value="drive_only">النسخ الاحتياطية المشفّرة (.alkbackup) فقط</option>
                </select>
              </div>
            </div>
          )}

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
              أتمتة النسخ المحلي والمزامنة التفاضلية للفروع
            </h3>
            <ToggleRow
              label="تفعيل النسخة السنوية التلقائية المشفّرة (SQLCipher)"
              hint="تم إيقاف النسخ التلقائي المستمر لتقليل تضخّم الحجم؛ يُحفظ نسخ كامل سنوياً أو يدوياً بواسطة المدير فقط."
              checked={(s.backupPolicy || 'annual_only') === 'annual_only'}
              onChange={(v) =>
                updateSettings({
                  backupPolicy: v ? 'annual_only' : 'manual_only',
                  autoLocalBackupEnabled: v,
                })
              }
            />
            <ToggleRow
              label="مزامنة Google Drive التفاضلية (الجديد والمعدّل فقط)"
              hint="للإنقاذ والنسخ السنوي المشفّر فقط — وليس بديلاً عن المزامنة اليومية بين الفرع والإدارة."
              checked={s.autoDriveDeltaSync !== false}
              onChange={(v) => updateSettings({ autoDriveDeltaSync: v })}
            />

            <div
              data-testid="daily-folder-backup-settings"
              className="mt-3 p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-slate-900 dark:text-slate-100">
                    مجلد النسخ الاحتياطي السنوي واليدوي المشفّر (.alkbackup)
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    يُنشئ نسخة مشفّرة كاملة عند الإقفال السنوي أو عند الضغط اليدوي من المدير في المجلد المختار.
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-md bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-semibold">
                  {s.autoBackupFolderName ? `المجلد: ${s.autoBackupFolderName}` : 'لم يُحدد مجلد بعد'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div>
                  <label htmlFor="auto-backup-time" className="block font-semibold mb-1">
                    وقت النسخ اليومي
                  </label>
                  <input
                    id="auto-backup-time"
                    data-testid="auto-backup-time-input"
                    type="time"
                    value={s.autoBackupTime || '22:00'}
                    onChange={(e) => updateSettings({ autoBackupTime: e.target.value || '22:00' })}
                    className="w-full h-9 px-3 num bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <button
                  type="button"
                  data-testid="pick-auto-backup-folder-btn"
                  onClick={() => void pickDailyBackupFolder()}
                  className="h-9 px-3.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white font-semibold cursor-pointer"
                >
                  {s.autoBackupFolderName ? 'تغيير مجلد الحفظ' : 'اختيار مجلد النسخ الاحتياطي'}
                </button>
                <button
                  type="button"
                  data-testid="run-auto-folder-backup-btn"
                  onClick={() => void runDailyFolderBackupNow(false)}
                  className="h-9 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold cursor-pointer"
                >
                  نسخ إلى المجلد الآن
                </button>
              </div>
              {s.lastAutoDailyFolderBackupDate && (
                <div className="text-[11px] text-slate-500 num">
                  آخر نسخة تلقائية للمجلد بتاريخ: {s.lastAutoDailyFolderBackupDate}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 5. Display & Fonts */}
      {tab === 'display' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 max-w-3xl space-y-5">
          <h2 className="text-sm font-display font-bold">إعدادات الخطوط والواجهة الرئيسية</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-medium mb-1.5">المظهر العام</label>
              <div className="flex gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => updateSettings({ theme: 'light' })}
                  className={`flex-1 py-2 rounded font-semibold cursor-pointer ${
                    s.theme === 'light' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
                  }`}
                >
                  الوضع الفاتح
                </button>
                <button
                  type="button"
                  onClick={() => updateSettings({ theme: 'dark' })}
                  className={`flex-1 py-2 rounded font-semibold cursor-pointer ${
                    s.theme === 'dark' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-500'
                  }`}
                >
                  الوضع الداكن
                </button>
              </div>
            </div>

            <div>
              <label className="block font-medium mb-1.5">حجم الخط</label>
              <div className="flex gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                {[
                  { id: 'sm', label: 'صغير' },
                  { id: 'md', label: 'متوسط' },
                  { id: 'lg', label: 'كبير' },
                ].map((fz) => (
                  <button
                    key={fz.id}
                    type="button"
                    onClick={() => updateSettings({ fontSize: fz.id as 'sm' | 'md' | 'lg' })}
                    className={`flex-1 py-2 rounded font-semibold cursor-pointer ${
                      s.fontSize === fz.id
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-500'
                    }`}
                  >
                    {fz.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block font-medium mb-1.5">حجم المربعات وكثافة الجداول</label>
              <div className="flex gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                {[
                  { id: 'compact', label: 'مضغوط' },
                  { id: 'comfortable', label: 'متوازن' },
                  { id: 'spacious', label: 'واسع ومريح' },
                ].map((dn) => (
                  <button
                    key={dn.id}
                    type="button"
                    onClick={() =>
                      updateSettings({ uiDensity: dn.id as 'compact' | 'comfortable' | 'spacious' })
                    }
                    className={`flex-1 py-2 rounded font-semibold cursor-pointer ${
                      (s.uiDensity || 'comfortable') === dn.id
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-500'
                    }`}
                  >
                    {dn.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block font-medium mb-1.5">شكل زوايا البطاقات والمربعات</label>
              <div className="flex gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                {[
                  { id: 'sharp', label: 'حادة (كلاسيك)' },
                  { id: 'rounded', label: 'متوسطة' },
                  { id: 'soft', label: 'دائرية ناعمة' },
                ].map((rd) => (
                  <button
                    key={rd.id}
                    type="button"
                    onClick={() =>
                      updateSettings({ uiCardRadius: rd.id as 'sharp' | 'rounded' | 'soft' })
                    }
                    className={`flex-1 py-2 rounded font-semibold cursor-pointer ${
                      (s.uiCardRadius || 'rounded') === rd.id
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-500'
                    }`}
                  >
                    {rd.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
            <ToggleRow
              label="إظهار شريط الأخبار والتنبيهات العلوي"
              hint="يعرض التعاميم الإدارية التي يكتبها مدير النظام أعلى جميع الشاشات."
              checked={s.showTickerBar !== false}
              onChange={(v) => updateSettings({ showTickerBar: v })}
            />
            <ToggleRow
              label="إخفاء الرسم البياني للعملاء في الواجهة الرئيسية"
              hint="يُوسّع جدول أحدث الفواتير ليأخذ كامل العرض في لوحة التحكم."
              checked={s.hideCustomerChartOnHome}
              onChange={(v) => updateSettings({ hideCustomerChartOnHome: v })}
            />
            <ToggleRow
              label="إظهار القائمة السريعة في الواجهة الرئيسية"
              hint="يعرض اختصارات سريعة للفواتير والسندات والنقل والتقارير."
              checked={s.showQuickMenuOnHome}
              onChange={(v) => updateSettings({ showQuickMenuOnHome: v })}
            />
          </div>
        </div>
      )}

      {/* Smart Numbering Studio */}
      {tab === 'numbering' && <NumberingStudioPanel />}

      {/* 7. SRS Summary Reference */}
      {tab === 'srs' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 max-w-4xl space-y-4 text-xs leading-relaxed">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-brand-600 dark:text-emerald-400" />
              <h2 className="text-sm font-display font-bold">
                وثيقة المتطلبات الشاملة — نظام إدارة مكاتب المبيدات متعدد الفروع
              </h2>
            </div>
            <div className="flex items-center gap-2 no-print">
              <button
                type="button"
                data-testid="settings-open-visual-manual-btn"
                onClick={() => setManualOpen(true)}
                className="px-3 py-1.5 bg-brand-600 hover:bg-brand-700 text-white font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>فتح الدليل المرئي التفاعلي</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
              >
                طباعة الوثيقة
              </button>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[
              ['1. الفروع والعزل الكامل', 'عزل تلقائي لبيانات كل فرع مع قاعدة بيانات موحّدة لمدير النظام وإشعارات شفافية (قبل ← بعد) عند أي تعديل إداري.'],
              ['2. الصلاحيات التفصيلية', '19 صلاحية دقيقة لكل مستخدم (الإدارة والتعديل والحذف وتعديل الأسعار وحذف سطور الفاتورة والمخازن والأصناف والدوام والنسخ الاحتياطي والتقارير).'],
              ['3. شجرة الحسابات والأرصدة الافتتاحية', 'شجرة حسابات متكاملة (أصول، صناديق، خصوم، حقوق ملكية، إيرادات، مصروفات) مع أرصدة افتتاحية للعملاء والبضائع.'],
              ['4. المناطق وتقارير الخرائط PDF', 'تسجيل المناطق (مثل خداشة)، ربط العملاء بها، تقارير شاملة / موقفين / متأخرين، وتقرير PDF بالخارطة متعدد اللوحات.'],
              ['5. التنبيهات وجدولة واتساب المالك', 'تنبيه فوري لعجز الصندوق وعدم التصفير اليومي/الشهري مع انتقال مباشر لسجل صندوق الفرع وأوقات مبرمجة يدوياً.'],
              ['6. الرسائل النصية والفواتير المعتمدة', 'إرسال SMS وواتساب مباشر أو يدوي، وترويسة فاتورة رسمية بالشعار والاسم والهاتف والرقم الضريبي والختم.'],
            ].map(([title, desc]) => (
              <div key={title} className="p-3.5 border border-slate-200 dark:border-slate-800 rounded-lg">
                <div className="font-semibold text-slate-900 dark:text-slate-100 mb-1">{title}</div>
                <p className="text-slate-600 dark:text-slate-400">{desc}</p>
              </div>
            ))}
          </div>
        </div>
      )}
      <VisualUserManualModal open={manualOpen} onClose={() => setManualOpen(false)} />
    </div>
  );
}
