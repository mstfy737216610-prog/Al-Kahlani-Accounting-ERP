import React, { useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  Copy,
  Edit3,
  ExternalLink,
  Megaphone,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Sparkles,
  Tag,
  Trash2,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import type { OwnerBroadcastAd, OwnerBroadcastLevel } from '../types/accounting';
import { filterActiveOwnerAds } from '../utils/cloudSyncService';
import { buildWhatsAppUrl } from '../utils/erpHelpers';

const LEVEL_META: Record<
  OwnerBroadcastLevel,
  { label: string; badgeClass: string; previewClass: string }
> = {
  promo: {
    label: 'عرض وخصم ترويجي',
    badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-400/40',
    previewClass: 'bg-gradient-to-l from-amber-600 via-emerald-700 to-slate-900 text-white border-amber-400/50',
  },
  info: {
    label: 'إعلان / تحديث جديد',
    badgeClass: 'bg-sky-500/20 text-sky-300 border-sky-400/40',
    previewClass: 'bg-gradient-to-l from-sky-700 via-brand-700 to-slate-900 text-white border-sky-400/50',
  },
  warning: {
    label: 'تنبيه هام',
    badgeClass: 'bg-orange-500/20 text-orange-300 border-orange-400/40',
    previewClass: 'bg-gradient-to-l from-amber-700 via-orange-700 to-slate-900 text-white border-orange-400/50',
  },
  urgent: {
    label: 'تعميم عاجل',
    badgeClass: 'bg-red-500/20 text-red-300 border-red-400/40',
    previewClass: 'bg-gradient-to-l from-rose-700 via-red-800 to-slate-900 text-white border-rose-400/50',
  },
};

export function OwnerAdsStudioPanel() {
  const {
    state,
    todayIso,
    saveOwnerBroadcastAd,
    toggleOwnerBroadcastAd,
    deleteOwnerBroadcastAd,
    syncOwnerBroadcastsNow,
    pushToast,
  } = useStore();

  const oc = state.ownerConfig;
  const ads = state.ownerBroadcasts || [];
  const activeCount = useMemo(() => filterActiveOwnerAds(ads, todayIso).length, [ads, todayIso]);

  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [level, setLevel] = useState<OwnerBroadcastLevel>('promo');
  const [promoCode, setPromoCode] = useState('');
  const [discountPercent, setDiscountPercent] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [ctaLabel, setCtaLabel] = useState('استفد من العرض الآن');
  const [ctaUrl, setCtaUrl] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const resetForm = () => {
    setEditingId(undefined);
    setTitle('');
    setMessage('');
    setLevel('promo');
    setPromoCode('');
    setDiscountPercent('');
    setExpiresAt('');
    setCtaLabel('استفد من العرض الآن');
    setCtaUrl('');
    setIsActive(true);
  };

  const loadForEdit = (ad: OwnerBroadcastAd) => {
    setEditingId(ad.id);
    setTitle(ad.title);
    setMessage(ad.body);
    setLevel(ad.level);
    setPromoCode(ad.promoCode || '');
    setDiscountPercent(ad.discountPercent ? String(ad.discountPercent) : '');
    setExpiresAt(ad.expiresAt || '');
    setCtaLabel(ad.ctaLabel || 'استفد من العرض الآن');
    setCtaUrl(ad.ctaUrl || '');
    setIsActive(ad.isActive);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const parsedDiscount = Number(discountPercent);
      const res = await saveOwnerBroadcastAd({
        id: editingId,
        title,
        message,
        level,
        promoCode: promoCode.trim() || undefined,
        discountPercent: Number.isFinite(parsedDiscount) && parsedDiscount > 0 ? parsedDiscount : undefined,
        ctaLabel: ctaLabel.trim() || undefined,
        ctaUrl: ctaUrl.trim() || undefined,
        expiresAt: expiresAt.trim() || undefined,
        isActive,
      });
      if (!res.ok) {
        pushToast('error', res.error || 'تعذر حفظ الإعلان.');
        return;
      }
      resetForm();
    } finally {
      setSaving(false);
    }
  };

  const handleSyncAds = async () => {
    setSyncing(true);
    try {
      await syncOwnerBroadcastsNow(false, true);
    } finally {
      setSyncing(false);
    }
  };

  const copyCode = (id: string, code: string) => {
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const previewMeta = LEVEL_META[level];
  const previewDiscount = Number(discountPercent) > 0 ? Math.min(100, Math.round(Number(discountPercent))) : 0;
  const previewWaUrl =
    ctaUrl.trim() ||
    buildWhatsAppUrl(
      oc.ownerWhatsApp || oc.ownerPhone,
      `مرحباً ${oc.ownerName}، أرغب بالاستفادة من عرض: ${title.trim() || 'عرض خاص'}${promoCode.trim() ? ` (كود: ${promoCode.trim().toUpperCase()})` : ''}`
    );

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Studio Form */}
        <form
          data-testid="ads-studio-form"
          onSubmit={(e) => void handleSubmit(e)}
          className="xl:col-span-6 bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 text-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-amber-400" />
              <h3 className="text-sm font-display font-bold text-white">
                {editingId ? 'تعديل حملة إعلانية' : 'إنشاء إعلان أو عرض ترويجي جديد'}
              </h3>
            </div>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-[11px] text-amber-300 hover:underline cursor-pointer"
              >
                إلغاء التعديل
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="ad-title" className="block text-slate-300 font-semibold mb-1">
                عنوان الإعلان *
              </label>
              <input
                id="ad-title"
                data-testid="ad-studio-title-input"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="مثال: خصم 25% على الباقة السنوية"
                className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white"
              />
            </div>
            <div>
              <label htmlFor="ad-level" className="block text-slate-300 font-semibold mb-1">
                تصنيف الإعلان
              </label>
              <select
                id="ad-level"
                data-testid="ad-studio-level-select"
                value={level}
                onChange={(e) => setLevel(e.target.value as OwnerBroadcastLevel)}
                className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-amber-300 font-semibold"
              >
                <option value="promo">عرض وخصم ترويجي</option>
                <option value="info">إعلان / تحديث جديد</option>
                <option value="warning">تنبيه هام</option>
                <option value="urgent">تعميم عاجل</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="ad-body" className="block text-slate-300 font-semibold mb-1">
              نص الإعلان والتفاصيل *
            </label>
            <textarea
              id="ad-body"
              data-testid="ad-studio-body-input"
              rows={3}
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="اكتب تفاصيل العرض أو التحديث أو تعليمات التجديد للمشتركين..."
              className="w-full p-3 bg-slate-950 border border-slate-700 rounded-lg text-white leading-relaxed"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="ad-promo" className="block text-slate-300 font-semibold mb-1">
                كود الخصم (اختياري)
              </label>
              <input
                id="ad-promo"
                data-testid="ad-studio-promo-input"
                type="text"
                dir="ltr"
                value={promoCode}
                onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                placeholder="KAHL25"
                className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-amber-300 font-mono font-bold text-right"
              />
            </div>
            <div>
              <label htmlFor="ad-discount" className="block text-slate-300 font-semibold mb-1">
                نسبة الخصم % (اختياري)
              </label>
              <input
                id="ad-discount"
                type="number"
                min={0}
                max={100}
                value={discountPercent}
                onChange={(e) => setDiscountPercent(e.target.value)}
                placeholder="25"
                className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white num"
              />
            </div>
            <div>
              <label htmlFor="ad-expires" className="block text-slate-300 font-semibold mb-1">
                ينتهي بتاريخ (اختياري)
              </label>
              <input
                id="ad-expires"
                type="date"
                dir="ltr"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white num"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="ad-cta-label" className="block text-slate-300 font-semibold mb-1">
                نص زر الإجراء (اختياري)
              </label>
              <input
                id="ad-cta-label"
                type="text"
                value={ctaLabel}
                onChange={(e) => setCtaLabel(e.target.value)}
                placeholder="استفد من العرض الآن"
                className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white"
              />
            </div>
            <div>
              <label htmlFor="ad-cta-url" className="block text-slate-300 font-semibold mb-1">
                رابط مخصص (اتركه فارغاً للواتساب التلقائي)
              </label>
              <input
                id="ad-cta-url"
                type="url"
                dir="ltr"
                value={ctaUrl}
                onChange={(e) => setCtaUrl(e.target.value)}
                placeholder="https://..."
                className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white text-right"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800">
            <label className="inline-flex items-center gap-2 cursor-pointer text-slate-200 font-semibold">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="rounded border-slate-600"
              />
              <span>نشر وتفعيل العرض مباشرة في جميع شاشات المشتركين</span>
            </label>
            <button
              type="submit"
              disabled={saving}
              data-testid="ad-studio-submit-btn"
              className="h-10 px-5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-bold inline-flex items-center gap-2 cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span>{editingId ? 'حفظ التعديلات' : 'نشر ومزامنة الإعلان'}</span>
            </button>
          </div>
        </form>

        {/* Live Visual Preview */}
        <div className="xl:col-span-6 space-y-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-bold text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-400" />
                <span>معاينة حية لظهور الإعلان للمشتركين</span>
              </span>
              <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${previewMeta.badgeClass}`}>
                {previewMeta.label}
              </span>
            </div>

            {/* Preview 1: Top Interactive Bar */}
            <div className="space-y-1.5">
              <div className="text-[11px] text-slate-400">1) الشريط التفاعلي العلوي داخل النظام:</div>
              <div className={`rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 ${previewMeta.previewClass}`}>
                <div className="flex items-center gap-2 min-w-0">
                  <Megaphone className="w-4 h-4 shrink-0" />
                  <span className="font-bold">{title.trim() || 'عنوان العرض الترويجي يظهر هنا'}</span>
                  {previewDiscount > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-white/20 text-[10px] font-bold num">
                      خصم {previewDiscount}%
                    </span>
                  )}
                  <span className="text-white/90 truncate">
                    — {message.trim() || 'تفاصيل الإعلان تظهر بوضوح في الشريط المتحرك...'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {promoCode.trim() && (
                    <span className="px-2 py-0.5 rounded bg-slate-950/50 border border-white/25 font-mono font-bold text-[11px]">
                      {promoCode.trim().toUpperCase()}
                    </span>
                  )}
                  <span className="px-2.5 py-1 rounded-lg bg-white text-slate-950 font-bold text-[11px]">
                    {ctaLabel.trim() || 'استفد من العرض'}
                  </span>
                </div>
              </div>
            </div>

            {/* Preview 2: Subscription / Login Offer Card */}
            <div className="space-y-1.5 pt-2">
              <div className="text-[11px] text-slate-400">2) بطاقة العرض في شاشة الاشتراكات وشاشة الدخول:</div>
              <div className="rounded-2xl bg-slate-950 border border-amber-500/35 p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-white">
                      {title.trim() || 'عرض خاص على اشتراكات نظام الكحلاني'}
                    </div>
                    <p className="text-slate-300 mt-1 leading-relaxed">
                      {message.trim() || 'احصل على خصم فوري عند التجديد السنوي مع تفعيل جميع الفروع.'}
                    </p>
                  </div>
                  {previewDiscount > 0 && (
                    <span className="px-2.5 py-1 rounded-xl bg-amber-500 text-slate-950 font-extrabold text-xs num shrink-0">
                      -{previewDiscount}%
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800">
                  <div className="flex items-center gap-2">
                    {promoCode.trim() && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 border border-amber-400/40 text-amber-300 font-mono font-bold">
                        <Tag className="w-3 h-3" />
                        <span>{promoCode.trim().toUpperCase()}</span>
                      </span>
                    )}
                    {expiresAt && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 num">
                        <Calendar className="w-3 h-3" />
                        <span>حتى {expiresAt}</span>
                      </span>
                    )}
                  </div>
                  <a
                    href={previewWaUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-bold"
                  >
                    <span>{ctaLabel.trim() || 'استفد من العرض الآن'}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Campaigns Archive */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden text-xs">
        <div className="p-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-display font-bold text-white">
              سجل الإعلانات والعروض المنشورة ({ads.length})
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              الإعلانات النشطة حالياً: <strong className="text-emerald-400 num">{activeCount}</strong> — تظهر تلقائياً للمشتركين وزوار شاشة الدخول
            </p>
          </div>
          <button
            type="button"
            disabled={syncing}
            onClick={() => void handleSyncAds()}
            className="h-9 px-3.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-300 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>سحب ومزامنة الإعلانات السحابية</span>
          </button>
        </div>

        {ads.length === 0 ? (
          <div className="p-8 text-center text-slate-400">
            لا توجد حملات إعلانية منشورة حتى الآن. أنشئ أول عرض ترويجي أو تعميم من النموذج أعلاه ليظهر للمشتركين.
          </div>
        ) : (
          <div className="divide-y divide-slate-800">
            {ads.map((ad) => {
              const meta = LEVEL_META[ad.level] || LEVEL_META.info;
              const isExpired = Boolean(ad.expiresAt && ad.expiresAt < todayIso);
              return (
                <div
                  key={ad.id}
                  data-testid={`owner-ad-row-${ad.id}`}
                  className="p-4 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-800/35"
                >
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`px-2 py-0.5 rounded border text-[10px] font-bold ${meta.badgeClass}`}>
                        {meta.label}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          !ad.isActive
                            ? 'bg-slate-800 text-slate-400'
                            : isExpired
                              ? 'bg-red-500/20 text-red-300'
                              : 'bg-emerald-500/20 text-emerald-300'
                        }`}
                      >
                        {!ad.isActive ? 'متوقف مؤقتاً' : isExpired ? 'منتهي التاريخ' : 'نشط الآن'}
                      </span>
                      {ad.discountPercent && (
                        <span className="px-2 py-0.5 rounded bg-amber-500 text-slate-950 font-bold text-[10px] num">
                          خصم {ad.discountPercent}%
                        </span>
                      )}
                      {ad.promoCode && (
                        <button
                          type="button"
                          onClick={() => copyCode(ad.id, ad.promoCode!)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-950 border border-slate-700 text-amber-300 font-mono text-[10px] font-bold cursor-pointer"
                          title="نسخ كود الخصم"
                        >
                          <span>{ad.promoCode}</span>
                          {copiedId === ad.id ? (
                            <Check className="w-3 h-3 text-emerald-400" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      )}
                    </div>
                    <div className="font-bold text-white text-sm">{ad.title}</div>
                    <p className="text-slate-300 leading-relaxed">{ad.body}</p>
                    <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-3 num">
                      <span>تاريخ النشر: {ad.createdAt.slice(0, 10)}</span>
                      {ad.expiresAt && <span>ينتهي: {ad.expiresAt}</span>}
                      {ad.ctaLabel && <span>الزر: {ad.ctaLabel}</span>}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => toggleOwnerBroadcastAd(ad.id)}
                      className={`h-8 px-2.5 rounded-lg border font-semibold inline-flex items-center gap-1 cursor-pointer ${
                        ad.isActive
                          ? 'bg-slate-800 border-slate-700 text-amber-300 hover:bg-slate-700'
                          : 'bg-emerald-600/20 border-emerald-500/40 text-emerald-300 hover:bg-emerald-600/30'
                      }`}
                    >
                      {ad.isActive ? (
                        <>
                          <PauseCircle className="w-3.5 h-3.5" />
                          <span>إيقاف</span>
                        </>
                      ) : (
                        <>
                          <PlayCircle className="w-3.5 h-3.5" />
                          <span>تفعيل</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => loadForEdit(ad)}
                      className="h-8 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                      title="تعديل"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>تعديل</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteOwnerBroadcastAd(ad.id)}
                      className="h-8 px-2.5 rounded-lg bg-red-950/40 hover:bg-red-950/70 border border-red-900/50 text-red-300 inline-flex items-center gap-1 cursor-pointer"
                      title="حذف"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
