import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Check,
  Clock,
  Copy,
  ImagePlus,
  KeyRound,
  Lock,
  MessageSquare,
  Palette,
  Plus,
  RotateCcw,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { DEFAULT_BRAND_LOGO } from '../assets/brandLogo';
import { NumberingStudioPanel } from './NumberingStudioPanel';
import { DashboardLayoutSettingsPanel } from './DashboardLayoutSettingsPanel';
import { saveSafetySnapshot } from '../utils/databaseEngine';
import {
  loadSavedDbKeyEscrowEnvelope,
  unwrapDbKeyWithPassphrase,
} from '../utils/backupEncryption';
import { hashUserPassword } from '../utils/backupSyncEngine';
import {
  MESSAGE_BLOCK_LABELS,
  buildOwnerWhatsAppReport,
  buildVisualBlockMessage,
  buildWhatsAppUrl,
  formatTemplateMessage,
  getResolvedAlertSchedule,
  getResolvedMessaging,
  resolveMessagingBlocks,
} from '../utils/erpHelpers';
import {
  MAX_IMAGE_ASSET_BYTES,
  compressImageDataUrlToMaxBytes,
} from '../utils/cloudSyncService';
import { THEME_COLOR_PRESETS } from '../utils/themePresets';
import { getDeviceFingerprint, isCloudSyncAllowedForSubscriber, loadLastSeenEpochDay } from '../utils/licenseEngine';
import type { MessageBlockKey, ThemeColorPreset } from '../types/accounting';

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
    resetDemoData,
    activateCloudSyncGrant,
    jumpToRecord,
    pushToast,
  } = useStore();
  const [syncGrantInput, setSyncGrantInput] = useState('');
  const [copiedDeviceId, setCopiedDeviceId] = useState(false);
  const [tab, setTab] = useState<
    'invoices' | 'numbering' | 'messaging' | 'alerts_schedule' | 'items' | 'dashboard_layout' | 'display'
  >(() => {
    if (deepLink?.nav === 'settings' && deepLink.tab) {
      const allowed = [
        'invoices',
        'numbering',
        'messaging',
        'alerts_schedule',
        'items',
        'dashboard_layout',
        'display',
      ];
      if (allowed.includes(deepLink.tab)) return deepLink.tab as 'invoices';
    }
    return 'invoices';
  });

  useEffect(() => {
    if (deepLink?.nav === 'settings' && deepLink.tab) {
      const allowed = [
        'invoices',
        'numbering',
        'messaging',
        'alerts_schedule',
        'items',
        'dashboard_layout',
        'display',
      ];
      if (allowed.includes(deepLink.tab)) {
        setTab(deepLink.tab as typeof tab);
      }
      clearDeepLink();
    }
  }, [deepLink, clearDeepLink]);
  const [newCheckTime, setNewCheckTime] = useState('16:00');
  const [activeTemplateKey, setActiveTemplateKey] = useState<'receiptTemplate' | 'invoiceTemplate' | 'paymentTemplate' | 'overdueTemplate'>('receiptTemplate');
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetPassword, setResetPassword] = useState('');
  const [resetError, setResetError] = useState('');
  const [resetBusy, setResetBusy] = useState(false);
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
          { id: 'dashboard_layout', label: 'تثبيت وترتيب الرئيسية' },
          { id: 'display', label: 'الخطوط والواجهة' },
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
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={s.currencySymbol}
                  onChange={(e) => updateSettings({ currencySymbol: e.target.value })}
                  className="flex-1 h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
                <button
                  type="button"
                  data-testid="settings-open-currencies-btn"
                  onClick={() => jumpToRecord({ nav: 'definitions' })}
                  className="h-9 px-2.5 rounded-lg border border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200 text-xs font-bold whitespace-nowrap cursor-pointer"
                >
                  تعريف العملات
                </button>
              </div>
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
            <ToggleRow
              label="الطباعة الفورية والتلقائية بعد الحفظ"
              hint="عند تعطيلها لن تفتح نافذة المعاينة أو الطباعة تلقائياً بعد حفظ الفاتورة أو السند."
              checked={Boolean(s.autoPrintAfterSave)}
              onChange={(v) => updateSettings({ autoPrintAfterSave: v })}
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
              label="تفعيل الإرسال عند حفظ فاتورة آجلة"
              hint="يُرسل إشعاراً بالرصيد المستحق عند إصدار فاتورة بيع آجل (ولا يُعاد الإرسال تلقائياً عند التعديل)."
              checked={messaging.sendOnCreditInvoice !== false}
              onChange={(v) => updateMessaging({ sendOnCreditInvoice: v })}
            />
            <ToggleRow
              label="تفعيل الإرسال عند تسجيل سند قبض / دفعة"
              hint="يُشعر العميل بالمبلغ المستلم والرصيد المتبقي مباشرة."
              checked={messaging.sendOnReceiptVoucher}
              onChange={(v) => updateMessaging({ sendOnReceiptVoucher: v })}
            />
            <ToggleRow
              label="تفعيل الإرسال عند تسجيل سند صرف"
              hint="يُشعر المورد أو المستفيد بمبلغ سند الصرف وتفاصيل العملية."
              checked={Boolean(messaging.sendOnPaymentVoucher)}
              onChange={(v) => updateMessaging({ sendOnPaymentVoucher: v })}
            />
          </div>

          <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-slate-800 dark:text-slate-100">
                صيغة الرسائل النصية (SMS / واتساب)
              </div>
              <div className="inline-flex gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => updateMessaging({ useCustomTemplates: true })}
                  className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                    messaging.useCustomTemplates
                      ? 'bg-brand-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  نص حر مخصص
                </button>
                <button
                  type="button"
                  onClick={() => updateMessaging({ useCustomTemplates: false })}
                  className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                    !messaging.useCustomTemplates
                      ? 'bg-brand-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  منشئ العناصر المرئي
                </button>
              </div>
            </div>

            {messaging.useCustomTemplates ? (
              (() => {
                const templateMeta: Array<{
                  key: 'receiptTemplate' | 'invoiceTemplate' | 'paymentTemplate' | 'overdueTemplate';
                  label: string;
                  defaultText: string;
                }> = [
                  {
                    key: 'receiptTemplate',
                    label: 'سند قبض / دفعة',
                    defaultText: 'تم استلام مبلغ {amount} بتاريخ {date}\nالرصيد السابق: {previousBalance}\nالرصيد الحالي: {balance}\nالمرجع: {docNo}\n{company}{phonePart}',
                  },
                  {
                    key: 'invoiceTemplate',
                    label: 'فاتورة مبيعات / آجلة',
                    defaultText: 'فاتورة رقم {docNo} بتاريخ {date}\nالإجمالي: {amount}\nالرصيد الحالي: {balance}\n{company}{phonePart}',
                  },
                  {
                    key: 'paymentTemplate',
                    label: 'سند صرف',
                    defaultText: 'تم صرف مبلغ {amount} بتاريخ {date}\nالبيان: {notes}\nالمرجع: {docNo}\n{company}{phonePart}',
                  },
                  {
                    key: 'overdueTemplate',
                    label: 'تذكير متأخرات',
                    defaultText: 'تحية طيبة، نذكّركم بالرصيد المستحق: {balance}\nتاريخ الإشعار: {date}\n{company}{phonePart}',
                  },
                ];
                const activeMeta = templateMeta.find((t) => t.key === activeTemplateKey) || templateMeta[0];
                const currentValue = (messaging[activeMeta.key] as string | undefined) ?? activeMeta.defaultText;
                const vars = [
                  ['{customer}', 'اسم العميل'],
                  ['{amount}', 'المبلغ'],
                  ['{previousBalance}', 'الرصيد السابق'],
                  ['{balance}', 'الرصيد الحالي'],
                  ['{docNo}', 'رقم المستند'],
                  ['{date}', 'التاريخ'],
                  ['{notes}', 'البيان'],
                  ['{company}', 'اسم المتجر'],
                  ['{phone}', 'رقم التواصل'],
                ];
                const previewCustom = formatTemplateMessage(currentValue, {
                  customer: 'عميل تجريبي',
                  amount: `50,000 ${state.settings.currencySymbol}`,
                  previousBalance: `150,000 ${state.settings.currencySymbol} (عليكم)`,
                  balance: `100,000 ${state.settings.currencySymbol} (عليكم)`,
                  docNo: 'RV-01-2026-00012',
                  date: todayIso,
                  notes: 'دفعة من الحساب',
                  company: state.settings.companyName,
                  phone: state.settings.phone || '770000000',
                  phonePart: state.settings.phone ? ` · للتواصل: ${state.settings.phone}` : '',
                });
                return (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap gap-1.5">
                      {templateMeta.map((tm) => (
                        <button
                          key={tm.key}
                          type="button"
                          onClick={() => setActiveTemplateKey(tm.key)}
                          className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold cursor-pointer ${
                            activeTemplateKey === tm.key
                              ? 'bg-brand-600 text-white border-brand-600'
                              : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {tm.label}
                        </button>
                      ))}
                    </div>
                    <textarea
                      rows={4}
                      value={currentValue}
                      onChange={(e) => updateMessaging({ [activeMeta.key]: e.target.value })}
                      className="w-full p-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs leading-relaxed"
                      placeholder="اكتب صيغة الرسالة كما تريد أن تصل للعميل..."
                    />
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="text-[10.5px] text-slate-500 ml-1">إدراج متغير:</span>
                      {vars.map(([token, label]) => (
                        <button
                          key={token}
                          type="button"
                          onClick={() => updateMessaging({ [activeMeta.key]: `${currentValue}${currentValue && !currentValue.endsWith(' ') && !currentValue.endsWith('\n') ? ' ' : ''}${token}` })}
                          className="erp-btn h-6 px-2 text-[10.5px] font-semibold cursor-pointer"
                        >
                          {label}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => updateMessaging({ [activeMeta.key]: activeMeta.defaultText })}
                        className="text-[10.5px] text-slate-500 hover:text-red-600 mr-auto cursor-pointer underline"
                      >
                        استعادة الافتراضي
                      </button>
                    </div>
                    <div className="p-3 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 whitespace-pre-line leading-relaxed text-[11px]">
                      <div className="font-bold text-emerald-800 dark:text-emerald-300 mb-1">معاينة حية للرسالة:</div>
                      {previewCustom || 'اكتب نصاً لإظهار المعاينة.'}
                    </div>
                  </div>
                );
              })()
            ) : (
              (() => {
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
              })()
            )}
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
          <ToggleRow
            label="عرض أسماء جميع الأصناف في كافة الفروع (مع إخفاء كميات الفروع الأخرى)"
            hint="يظهر الدليل الموحد للأسماء والوحدات في كل فرع دون تسريب أرصدة أو كميات مخازن الفروع الأخرى."
            checked={s.showGlobalItemCatalogInBranches !== false}
            onChange={(v) => updateSettings({ showGlobalItemCatalogInBranches: v })}
          />
          <ToggleRow
            label="إعادة ترقيم الفواتير والسندات تلقائياً عند الحذف (للسجلات المحلية غير المتزامنة فقط)"
            hint="يعيد ترتيب الأرقام تسلسلياً بعد الحذف مع حماية كاملة للسجلات المتزامنة سحابياً أو الواقعة في فترة محاسبية مقفلة."
            checked={s.autoRenumberOnDelete !== false}
            onChange={(v) => updateSettings({ autoRenumberOnDelete: v })}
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

          {/* Theme Color Picker — Stronger vivid palettes selectable by subscriber */}
          <div
            data-testid="settings-theme-color-picker"
            className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2"
          >
            <label className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
              <Palette className="w-4 h-4 text-brand-600" />
              <span>ألوان النظام (اختر اللون الذي يناسب هويتك)</span>
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {THEME_COLOR_PRESETS.map((preset) => {
                const active = (s.themeColor || 'navy') === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`theme-color-${preset.id}`}
                    onClick={() => updateSettings({ themeColor: preset.id as ThemeColorPreset })}
                    className={`p-2.5 rounded-xl border text-right flex items-center gap-2.5 cursor-pointer transition-all ${
                      active
                        ? 'border-2 border-brand-600 bg-brand-50 dark:bg-slate-800 shadow-xs'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 hover:border-slate-400'
                    }`}
                  >
                    <span
                      className="w-7 h-7 rounded-lg shrink-0 flex items-center justify-center shadow-xs"
                      style={{ backgroundColor: preset.swatch }}
                    >
                      {active && <Check className="w-4 h-4 text-white" />}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[11px] font-bold text-slate-900 dark:text-slate-100 truncate">
                        {preset.label}
                      </span>
                      <span className="block text-[9.5px] text-slate-500 dark:text-slate-400 truncate">
                        {preset.description}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Device ID & Timed Cloud Sync Grant Activation */}
          {currentUser.role === 'admin' && (() => {
            const devFp = getDeviceFingerprint();
            const syncStatus = isCloudSyncAllowedForSubscriber({
              subscriptionMode: s.subscriptionMode,
              serverSubscriptionConfirmed: Boolean(s.serverSubscriptionConfirmedAt),
              cloudSyncGrant: s.cloudSyncGrant,
              currentDeviceFingerprint: devFp,
              todayIso,
              lastSeenEpochDay: loadLastSeenEpochDay(),
            });
            return (
              <div
                data-testid="settings-cloud-sync-grant-box"
                className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5">
                    <KeyRound className="w-4 h-4 text-brand-600" />
                    <span>تفعيل المزامنة السحابية برمز المطور</span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded font-bold text-[10.5px] ${
                      syncStatus.allowed
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                    }`}
                  >
                    {syncStatus.allowed ? `مفعّلة حتى ${syncStatus.expiresAt}` : 'متوقفة افتراضياً'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {syncStatus.reason}
                </p>
                <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold text-slate-500">معرّف جهازك</div>
                    <code dir="ltr" className="font-mono font-bold text-[11px] text-brand-700 dark:text-brand-200 break-all">
                      {devFp}
                    </code>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(devFp).catch(() => {});
                      setCopiedDeviceId(true);
                      window.setTimeout(() => setCopiedDeviceId(false), 1800);
                    }}
                    className="h-8 px-2.5 rounded-md bg-brand-600 hover:bg-brand-700 text-white font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    {copiedDeviceId ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedDeviceId ? 'تم النسخ' : 'نسخ'}</span>
                  </button>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    dir="ltr"
                    data-testid="settings-sync-grant-input"
                    value={syncGrantInput}
                    onChange={(e) => setSyncGrantInput(e.target.value)}
                    placeholder="SYN-XXXXX-XXXXX-XXXXX-XXXXX"
                    className="flex-1 min-w-0 h-9 px-3 font-mono text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                  <button
                    type="button"
                    data-testid="settings-sync-grant-activate-btn"
                    onClick={() => {
                      const res = activateCloudSyncGrant(syncGrantInput);
                      if (res.ok) setSyncGrantInput('');
                    }}
                    className="h-9 px-3 rounded-lg bg-brand-600 hover:bg-brand-700 text-white font-bold whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    تفعيل المزامنة
                  </button>
                </div>
              </div>
            );
          })()}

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
            <ToggleRow
              label="إظهار شعار الشركة في شاشات العمل اليومية"
              hint="مُغلق افتراضياً للحفاظ على نظافة الشاشات — يظهر الشعار تلقائياً في وسط أعلى الفواتير والتقارير المطبوعة وPDF."
              checked={Boolean(s.showLogoOnScreen)}
              onChange={(v) => updateSettings({ showLogoOnScreen: v })}
            />
          </div>

          {/* Security Lock Timeout & Print Defaults */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <div>
              <label className="flex items-center gap-1 font-medium mb-1.5 whitespace-nowrap">
                <Lock className="w-3.5 h-3.5 text-brand-600 dark:text-emerald-400 shrink-0" />
                <span>مهلة القفل التلقائي</span>
              </label>
              <select
                aria-label="مهلة القفل التلقائي"
                value={typeof s.autoLockTimeoutMinutes === 'number' ? s.autoLockTimeoutMinutes : 5}
                onChange={(e) =>
                  updateSettings({
                    autoLockTimeoutMinutes: Number(e.target.value) as 0 | 1 | 5 | 15 | 30,
                  })
                }
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold"
              >
                <option value={0}>فوري عند الخروج للخلفية</option>
                <option value={1}>دقيقة واحدة</option>
                <option value={5}>5 دقائق (موصى به)</option>
                <option value={15}>15 دقيقة</option>
                <option value={30}>30 دقيقة</option>
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1.5">مقاس الطباعة الافتراضي</label>
              <select
                aria-label="مقاس الطباعة الافتراضي"
                data-testid="default-print-paper-select"
                value={s.defaultPrintPaper || 'a4'}
                onChange={(e) =>
                  updateSettings({
                    defaultPrintPaper: e.target.value as
                      | 'a4'
                      | 'a4_half_top'
                      | 'a4_duplicate'
                      | 'a5'
                      | 'thermal80'
                      | 'thermal58',
                  })
                }
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold"
              >
                <option value="a4">A4 كامل</option>
                <option value="a4_half_top">نصف صفحة A4 (الجزء العلوي)</option>
                <option value="a4_duplicate">نسختان في صفحة A4 (أصل + صورة)</option>
                <option value="a5">A5 نصفي</option>
                <option value="thermal80">حراري 80mm</option>
                <option value="thermal58">حراري 58mm</option>
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1.5">حجم خط الطباعة</label>
              <select
                aria-label="حجم خط الطباعة"
                value={s.printFontScale || 'md'}
                onChange={(e) =>
                  updateSettings({ printFontScale: e.target.value as 'sm' | 'md' | 'lg' })
                }
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold"
              >
                <option value="sm">صغير (كثيف)</option>
                <option value="md">متوسط (متوازن)</option>
                <option value="lg">كبير (واضح)</option>
              </select>
            </div>
          </div>

          {/* Print Header Visibility Controls */}
          <div
            data-testid="settings-print-header-fields"
            className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5 text-xs"
          >
            <div>
              <div className="font-bold text-slate-800 dark:text-slate-100">
                تخصيص بيانات ترويسة الطباعة (الشركة والفرع)
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                اختر الحقول التي تظهر تلقائياً في أعلى الفواتير والسندات ومحاضر الجرد المطبوعة.
              </p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {(
                [
                  { key: 'showCompanyName', label: 'اسم الشركة (عربي)' },
                  { key: 'showCompanyNameEn', label: 'اسم الشركة (إنجليزي)' },
                  { key: 'showBranchName', label: 'اسم الفرع' },
                  { key: 'showSubtitle', label: 'الوصف / النشاط' },
                  { key: 'showPhones', label: 'أرقام الهواتف' },
                  { key: 'showAddress', label: 'العنوان' },
                  { key: 'showEmail', label: 'البريد الإلكتروني' },
                  { key: 'showTaxNumber', label: 'الرقم الضريبي' },
                  { key: 'showFooterNote', label: 'ملاحظة التذييل' },
                ] as const
              ).map((field) => {
                const current = s.printHeaderFields || {};
                const checked = current[field.key] !== false;
                return (
                  <label
                    key={field.key}
                    className="flex items-center gap-2 p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        updateSettings({
                          printHeaderFields: {
                            ...current,
                            [field.key]: e.target.checked,
                          },
                        })
                      }
                      className="w-4 h-4 accent-brand-600"
                    />
                    <span className="font-semibold text-[11px]">{field.label}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Numbering Gap Reuse & Memory Mode */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3 text-xs">
            <ToggleRow
              label="إعادة استخدام أرقام الفواتير المحذوفة (ملء الفجوات)"
              hint="تحذير محاسبي: افتراضياً معطّل لمنع إعادة استخدام رقم فاتورة طُبعت أو سُلّمت سابقاً. فعّله فقط إن كنت ترغب بإعادة التسلسل من أول رقم محذوف."
              checked={Boolean(s.reuseDeletedDocNumbers)}
              onChange={(v) => updateSettings({ reuseDeletedDocNumbers: v })}
            />

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div>
                <div className="font-semibold">وضع استهلاك الذاكرة</div>
                <div className="text-[11px] text-slate-500 mt-0.5 num">
                  الحالي — السجل التدقيقي: {state.auditLogs.length} · الفواتير: {state.invoices.length} · السندات: {state.vouchers.length}
                </div>
              </div>
              <select
                aria-label="وضع استهلاك الذاكرة"
                data-testid="memory-mode-select"
                value={s.memoryMode || 'subscriber_light'}
                onChange={(e) =>
                  updateSettings({
                    memoryMode: e.target.value as 'subscriber_light' | 'developer_full',
                  })
                }
                className="h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg font-semibold"
              >
                <option value="subscriber_light">خفيف لهاتف المشترك (حد 1500 سجل تدقيق)</option>
                <option value="developer_full">كامل لجهاز المطور / الكمبيوتر (حد 5000 سجل)</option>
              </select>
            </div>
          </div>

          {/* Protected Database Reset Zone — Admin/Owner ONLY */}
          {currentUser.role === 'admin' && (
            <div className="pt-4 border-t border-red-200 dark:border-red-900/60">
              <div className="p-3.5 rounded-xl bg-red-50/70 dark:bg-red-950/30 border border-red-300 dark:border-red-900 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="font-bold text-red-800 dark:text-red-300 inline-flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4" />
                    <span>منطقة حسّاسة — تصفير قاعدة البيانات (للمدير العام فقط)</span>
                  </div>
                  <p className="text-[11px] text-red-700/90 dark:text-red-300/80">
                    محصورة في الإعدادات فقط ولا تُنفّذ أبداً بضغطة واحدة؛ تتطلب إدخال كلمة مرور قاعدة البيانات وحفظ لقطة أمان مسبقة.
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="settings-reset-db-btn"
                  onClick={() => {
                    setResetPassword('');
                    setResetError('');
                    setResetModalOpen(true);
                  }}
                  className="h-9 px-3.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>تصفير قاعدة البيانات</span>
                </button>
              </div>
            </div>
          )}

          {resetModalOpen && (
            <div
              role="dialog"
              aria-modal="true"
              aria-label="تأكيد تصفير قاعدة البيانات"
              className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3"
            >
              <div className="bg-white dark:bg-slate-900 border-2 border-red-500 rounded-xl shadow-2xl w-full max-w-md p-5 space-y-4 text-xs">
                <div className="flex items-start gap-2.5 text-red-700 dark:text-red-300">
                  <ShieldAlert className="w-6 h-6 shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-sm font-extrabold">تحذير خطير: سيتم مسح جميع البيانات!</h3>
                    <p className="mt-1 leading-relaxed text-[11.5px]">
                      سيؤدي التصفير إلى مسح كافة الفواتير والسندات والأصناف والعملاء والحركات المحلية بعد أخذ لقطة أمان تلقائية.
                      للمتابعة أدخل كلمة مرور قاعدة البيانات الصحيحة:
                    </p>
                  </div>
                </div>
                <div>
                  <label className="block font-bold mb-1 text-slate-700 dark:text-slate-200">
                    كلمة مرور قاعدة البيانات
                  </label>
                  <input
                    type="password"
                    value={resetPassword}
                    onChange={(e) => {
                      setResetPassword(e.target.value);
                      setResetError('');
                    }}
                    placeholder="أدخل كلمة مرور قاعدة البيانات..."
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  {resetError && (
                    <div className="mt-1.5 text-red-600 dark:text-red-400 font-semibold">
                      {resetError}
                    </div>
                  )}
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setResetModalOpen(false)}
                    className="h-9 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    disabled={resetBusy}
                    onClick={async () => {
                      if (!resetPassword.trim()) {
                        setResetError('يرجى إدخال كلمة مرور قاعدة البيانات.');
                        return;
                      }
                      setResetBusy(true);
                      try {
                        const env = loadSavedDbKeyEscrowEnvelope();
                        if (env) {
                          const ok = await unwrapDbKeyWithPassphrase(env, resetPassword.trim());
                          if (!ok) {
                            setResetError('كلمة مرور قاعدة البيانات غير صحيحة.');
                            return;
                          }
                        } else {
                          const entered = resetPassword.trim();
                          const enteredHash = hashUserPassword(entered);
                          const matchesHash =
                            Boolean(currentUser.passwordHash) &&
                            enteredHash === currentUser.passwordHash;
                          const matchesPlain =
                            Boolean(currentUser.password) && entered === currentUser.password;
                          if (!matchesHash && !matchesPlain) {
                            setResetError('كلمة المرور غير مطابقة لكلمة مرور المدير أو قاعدة البيانات.');
                            return;
                          }
                        }
                        await saveSafetySnapshot(state, 'لقطة أمان تلقائية قبل التصفير من الإعدادات');
                        resetDemoData();
                        setResetModalOpen(false);
                        pushToast('success', 'تم أخذ لقطة أمان وتصفير قاعدة البيانات المحلية بنجاح.');
                      } catch {
                        setResetError('تعذّر التحقق من كلمة مرور قاعدة البيانات.');
                      } finally {
                        setResetBusy(false);
                      }
                    }}
                    className="h-9 px-4 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold cursor-pointer disabled:opacity-50"
                  >
                    {resetBusy ? 'جارٍ التحقق...' : 'تأكيد التصفير النهائي'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Smart Numbering Studio */}
      {tab === 'numbering' && <NumberingStudioPanel />}

      {/* Home Screen Pinning & Ordering (Per User / Role Permissions) */}
      {tab === 'dashboard_layout' && <DashboardLayoutSettingsPanel />}

    </div>
  );
}
