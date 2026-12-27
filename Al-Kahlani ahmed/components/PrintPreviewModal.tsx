import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, FileText, Printer, Receipt, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { AppSettings } from '../types/accounting';
import type { ResolvedPrintHeader } from '../utils/erpHelpers';
import { triggerFileDownload } from '../utils/erpHelpers';
import { formatEnglishDateTime } from '../utils/dateFilterHelpers';

export type PrintPaperSize = 'a4' | 'a4_half_top' | 'a4_duplicate' | 'a5' | 'thermal80' | 'thermal58';

interface PrintPreviewModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  filename?: string;
  header: ResolvedPrintHeader;
  headerFields?: AppSettings['printHeaderFields'];
  showLogo?: boolean;
  defaultPaper?: PrintPaperSize;
  defaultOrientation?: 'portrait' | 'landscape';
  defaultFontScale?: 'sm' | 'md' | 'lg';
  children: React.ReactNode;
}

const PAPER_PAGE_CSS: Record<
  PrintPaperSize,
  { sizePortrait: string; sizeLandscape: string; margin: string; sheetClass: string }
> = {
  a4: {
    sizePortrait: 'A4 portrait',
    sizeLandscape: 'A4 landscape',
    margin: '10mm 8mm',
    sheetClass: 'w-full max-w-[820px] p-5',
  },
  a4_half_top: {
    sizePortrait: 'A4 portrait',
    sizeLandscape: 'A4 portrait',
    margin: '6mm 8mm',
    sheetClass: 'w-full max-w-[820px] p-4 border-b-2 border-dashed border-slate-400',
  },
  a4_duplicate: {
    sizePortrait: 'A4 portrait',
    sizeLandscape: 'A4 portrait',
    margin: '6mm 8mm',
    sheetClass: 'w-full max-w-[820px] p-3',
  },
  a5: {
    sizePortrait: 'A5 portrait',
    sizeLandscape: 'A5 landscape',
    margin: '7mm 6mm',
    sheetClass: 'w-full max-w-[560px] p-4',
  },
  thermal80: {
    sizePortrait: '80mm auto',
    sizeLandscape: '80mm auto',
    margin: '3mm 2mm',
    sheetClass: 'w-[302px] p-3',
  },
  thermal58: {
    sizePortrait: '58mm auto',
    sizeLandscape: '58mm auto',
    margin: '2mm 1.5mm',
    sheetClass: 'w-[220px] p-2',
  },
};

export function PrintPreviewModal({
  open,
  onClose,
  title,
  filename = 'document-print.html',
  header,
  headerFields,
  showLogo = true,
  defaultPaper = 'a4',
  defaultOrientation = 'portrait',
  defaultFontScale = 'md',
  children,
}: PrintPreviewModalProps) {
  const [paper, setPaper] = useState<PrintPaperSize>(defaultPaper);
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>(defaultOrientation);
  const [fontScale, setFontScale] = useState<'sm' | 'md' | 'lg'>(defaultFontScale);
  const [zoom, setZoom] = useState<number>(100);
  const sheetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setPaper(defaultPaper);
  }, [defaultPaper, open]);

  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    document.body.classList.add('printing-modal-preview');
    return () => {
      document.body.classList.remove('printing-modal-preview');
    };
  }, [open]);

  if (!open) return null;

  const isThermal = paper === 'thermal80' || paper === 'thermal58';
  const isFixedPortrait = isThermal || paper === 'a4_half_top' || paper === 'a4_duplicate';
  const isHalfCompact = paper === 'a4_half_top' || paper === 'a4_duplicate';
  const cfg = PAPER_PAGE_CSS[paper];
  const fontPx = fontScale === 'sm' ? '9.5px' : fontScale === 'lg' ? '12.5px' : isHalfCompact ? '10px' : '11px';
  const pageSizeRule = orientation === 'landscape' && !isFixedPortrait ? cfg.sizeLandscape : cfg.sizePortrait;

  const vis = {
    companyName: headerFields?.showCompanyName !== false,
    companyNameEn: headerFields?.showCompanyNameEn !== false,
    branchName: headerFields?.showBranchName !== false,
    subtitle: headerFields?.showSubtitle !== false,
    phones: headerFields?.showPhones !== false,
    address: headerFields?.showAddress !== false,
    email: headerFields?.showEmail !== false,
    taxNumber: headerFields?.showTaxNumber !== false,
    footerNote: headerFields?.showFooterNote !== false,
  };

  const phoneText = [header.phone, header.phoneSecondary].filter(Boolean).join(' / ');
  const companyLabel = header.companyName || header.branchName;
  const branchDiffers = Boolean(header.branchName && header.branchName !== header.companyName);

  const renderOfficialHeader = (copyLabel?: string) => (
    <div
      className={`${
        isHalfCompact ? 'pb-1.5 mb-1.5' : 'pb-2.5 mb-2.5'
      } border-b border-slate-400 flex flex-col items-center text-center gap-0.5`}
    >
      <div className="w-full flex items-center justify-between gap-2">
        {/* Right column (Company & Branch Arabic) */}
        <div className="flex-1 text-right min-w-0">
          {vis.companyName && companyLabel && (
            <div
              className={`${
                paper === 'thermal58' ? 'text-[11px]' : isThermal ? 'text-xs' : isHalfCompact ? 'text-sm' : 'text-base'
              } font-display font-extrabold text-slate-900 leading-tight`}
            >
              {companyLabel}
            </div>
          )}
          {vis.subtitle && header.subtitle && (
            <div className="text-[9.5px] font-semibold text-slate-600 leading-tight">{header.subtitle}</div>
          )}
          {vis.branchName && branchDiffers && (
            <div className="text-[9.5px] font-bold text-slate-800 mt-0.5">
              الفرع: {header.branchName}
            </div>
          )}
        </div>

        {/* Center Logo */}
        {showLogo && header.logoUrl && (
          <img
            src={header.logoUrl}
            alt={companyLabel}
            className={`${
              paper === 'thermal58'
                ? 'w-8 h-8'
                : isThermal || isHalfCompact
                  ? 'w-10 h-10'
                  : 'w-13 h-13'
            } rounded-lg object-contain border border-slate-200 bg-white shrink-0`}
          />
        )}

        {/* Left column (English Name / Contact / Tax) */}
        {!isThermal && (
          <div className="flex-1 text-left min-w-0 text-[9px] text-slate-600 leading-snug" dir="ltr">
            {vis.companyNameEn && header.companyNameEn && (
              <div className="font-bold text-slate-800 text-[10px] truncate">{header.companyNameEn}</div>
            )}
            {vis.phones && phoneText && (
              <div className="font-mono">{phoneText}</div>
            )}
            {vis.email && header.email && (
              <div className="truncate">{header.email}</div>
            )}
            {vis.taxNumber && header.taxNumber && (
              <div className="font-mono font-bold text-slate-700">VAT: {header.taxNumber}</div>
            )}
          </div>
        )}
      </div>

      {/* Thermal compact contact line */}
      {isThermal && (
        <div className="text-[9px] text-slate-600 leading-tight">
          {vis.companyNameEn && header.companyNameEn && <div>{header.companyNameEn}</div>}
          {vis.phones && phoneText && <div dir="ltr" className="font-mono">{phoneText}</div>}
          {vis.taxNumber && header.taxNumber && <div dir="ltr" className="font-mono">VAT: {header.taxNumber}</div>}
        </div>
      )}

      {/* Address bar */}
      {vis.address && header.address && (
        <div className="text-[9px] text-slate-500 leading-tight">{header.address}</div>
      )}

      {/* Document title + optional copy badge */}
      <div className="flex items-center justify-center gap-2 mt-0.5">
        <span className={`${isHalfCompact ? 'text-[10.5px]' : 'text-[11px]'} font-bold text-slate-800`}>{title}</span>
        {copyLabel && (
          <span className="px-1.5 py-0.5 text-[9px] font-bold border border-slate-400 rounded text-slate-700">
            {copyLabel}
          </span>
        )}
      </div>
    </div>
  );

  const renderOfficialFooter = () => (
    <div
      className={`${
        isHalfCompact ? 'mt-1.5 pt-1' : 'mt-3 pt-2'
      } border-t border-slate-300 flex flex-wrap items-center justify-between gap-2 text-[9px] text-slate-500`}
    >
      <div className="min-w-0 truncate">
        <span className="font-semibold text-slate-700">{companyLabel}</span>
        {vis.branchName && branchDiffers ? ` — ${header.branchName}` : ''}
        {vis.footerNote && header.footerNote ? ` · ${header.footerNote}` : ''}
      </div>
      <span dir="ltr" className="font-mono shrink-0">
        {formatEnglishDateTime()}
      </span>
    </div>
  );

  const handleDownloadHtml = () => {
    const inner = sheetRef.current?.innerHTML || '';
    const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><title>${title}</title>
<style>
  @page { size: ${pageSizeRule}; margin: ${cfg.margin}; }
  * { box-sizing: border-box; }
  body { font-family: system-ui, -apple-system, sans-serif; margin: 0; padding: ${isThermal ? '2mm' : '8px'}; background: #fff; color: #0f172a; font-size: ${fontPx}; }
  table { width: 100%; border-collapse: collapse; margin-top: 5px; font-size: ${isThermal ? '9px' : '10px'}; table-layout: auto; }
  thead { display: table-header-group; }
  thead th { background: #e2e8f0 !important; color: #0f172a !important; font-weight: 700; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  th, td { border: 1px solid #94a3b8; padding: ${isThermal ? '2px 3px' : '3px 5px'}; text-align: right; line-height: 1.25; word-break: break-word; }
  tbody tr:nth-child(even) td { background: #f8fafc; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  tfoot td, tfoot th { background: #f1f5f9 !important; font-weight: 700; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  tr { break-inside: avoid; page-break-inside: avoid; }
  img { max-height: 52px; object-fit: contain; }
  .print-duplicate-cutline { border-top: 1.5px dashed #64748b; margin: 4mm 0; text-align: center; font-size: 9px; color: #64748b; }
  @media print { body { padding: 0; } }
</style></head><body>${inner}</body></html>`;
    triggerFileDownload(filename, html, 'text/html;charset=utf-8');
  };

  const handlePrint = () => {
    const androidBridge = (
      window as unknown as {
        AlKahlaniAndroid?: {
          printPage?: (jobName?: string) => void;
          printPageWithOptions?: (jobName: string, paperSize: string, orientation: string) => void;
        };
      }
    ).AlKahlaniAndroid;
    const safeTitle = (title || 'Al-Kahlani-Document').slice(0, 60);
    if (androidBridge && typeof androidBridge.printPageWithOptions === 'function') {
      androidBridge.printPageWithOptions(safeTitle, paper, isFixedPortrait ? 'portrait' : orientation);
      return;
    }
    if (androidBridge && typeof androidBridge.printPage === 'function') {
      androidBridge.printPage(safeTitle);
      return;
    }
    window.print();
  };

  const modalContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`معاينة قبل الطباعة — ${title}`}
      data-paper={paper}
      className="print-modal-root fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex flex-col p-2 md:p-6 overflow-hidden"
    >
      {/* Dynamic print CSS tailored to chosen paper size & orientation */}
      <style>{`@media print { @page { size: ${pageSizeRule}; margin: ${cfg.margin}; } }`}</style>

      {/* Toolbar */}
      <div className="no-print max-w-5xl w-full mx-auto bg-slate-900 text-white rounded-t-2xl px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 border border-slate-700">
        <div className="flex items-center gap-2 text-xs md:text-sm font-display font-bold truncate">
          <Printer className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="truncate">معاينة الطباعة — {title}</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          {/* Paper sizes: A4 / Half A4 Top / Duplicate A4 / A5 / 80mm / 58mm */}
          <div className="inline-flex flex-wrap rounded-lg bg-slate-800 p-0.5 border border-slate-700">
            {(
              [
                { id: 'a4', label: 'A4', icon: FileText },
                { id: 'a4_half_top', label: 'نصف A4 علوي', icon: FileText },
                { id: 'a4_duplicate', label: 'نسختان A4', icon: FileText },
                { id: 'a5', label: 'A5', icon: FileText },
                { id: 'thermal80', label: '80mm', icon: Receipt },
                { id: 'thermal58', label: '58mm', icon: Receipt },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPaper(opt.id)}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md cursor-pointer ${
                    paper === opt.id ? 'bg-white text-slate-900 font-bold' : 'text-slate-300'
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>

          {!isFixedPortrait && (
            <select
              aria-label="اتجاه الورقة"
              value={orientation}
              onChange={(e) => setOrientation(e.target.value as 'portrait' | 'landscape')}
              className="h-7 px-2 rounded-lg bg-slate-800 text-white border border-slate-700 text-[11px]"
            >
              <option value="portrait">عمودي</option>
              <option value="landscape">أفقي</option>
            </select>
          )}

          <select
            aria-label="حجم خط الطباعة"
            value={fontScale}
            onChange={(e) => setFontScale(e.target.value as 'sm' | 'md' | 'lg')}
            className="h-7 px-2 rounded-lg bg-slate-800 text-white border border-slate-700 text-[11px]"
          >
            <option value="sm">خط صغير</option>
            <option value="md">خط متوسط</option>
            <option value="lg">خط كبير</option>
          </select>

          {/* Zoom */}
          <div className="hidden sm:inline-flex items-center gap-1 bg-slate-800 px-2 py-1 rounded-lg border border-slate-700">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(60, z - 15))}
              className="p-0.5 hover:text-emerald-300 cursor-pointer"
              aria-label="تصغير"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="num w-9 text-center font-mono">{zoom}%</span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(130, z + 15))}
              className="p-0.5 hover:text-emerald-300 cursor-pointer"
              aria-label="تكبير"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleDownloadHtml}
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-white font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">تحميل</span>
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1 h-7 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>طباعة</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Preview Canvas */}
      <div className="print-modal-canvas max-w-5xl w-full mx-auto flex-1 bg-slate-200 dark:bg-slate-800 overflow-auto p-3 md:p-6 rounded-b-2xl border-x border-b border-slate-700 flex justify-center items-start">
        <div
          ref={sheetRef}
          data-paper={paper}
          style={{
            transform: `scale(${zoom / 100})`,
            transformOrigin: 'top center',
            fontSize: fontPx,
          }}
          className={`print-compact-sheet bg-white text-slate-900 shadow-xl rounded border border-slate-300 transition-all ${
            orientation === 'landscape' && !isFixedPortrait ? 'w-full max-w-[1060px] p-4' : cfg.sheetClass
          }`}
        >
          {paper === 'a4_duplicate' ? (
            <>
              <div className="print-duplicate-copy p-2 border border-slate-200 rounded">
                {renderOfficialHeader('نسخة أصلية')}
                {children}
                {renderOfficialFooter()}
              </div>
              <div className="print-duplicate-cutline border-t-2 border-dashed border-slate-400 my-4 text-center text-[9px] text-slate-500 pt-1">
                خط القص — نسخة ثانية في النصف السفلي
              </div>
              <div className="print-duplicate-copy p-2 border border-slate-200 rounded">
                {renderOfficialHeader('صورة مطابقة')}
                {children}
                {renderOfficialFooter()}
              </div>
            </>
          ) : (
            <>
              {renderOfficialHeader(paper === 'a4_half_top' ? 'نصف صفحة علوي' : undefined)}
              {children}
              {renderOfficialFooter()}
            </>
          )}
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
}
