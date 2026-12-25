import React, { useRef, useState } from 'react';
import { Download, FileText, Printer, Receipt, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { ResolvedPrintHeader } from '../utils/erpHelpers';
import { triggerFileDownload } from '../utils/erpHelpers';
import { formatEnglishDateTime } from '../utils/dateFilterHelpers';

export type PrintPaperSize = 'a4' | 'a5' | 'thermal80' | 'thermal58';

interface PrintPreviewModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  filename?: string;
  header: ResolvedPrintHeader;
  showLogo?: boolean;
  defaultPaper?: PrintPaperSize;
  defaultOrientation?: 'portrait' | 'landscape';
  defaultFontScale?: 'sm' | 'md' | 'lg';
  children: React.ReactNode;
}

const PAPER_PAGE_CSS: Record<PrintPaperSize, { sizePortrait: string; sizeLandscape: string; margin: string; sheetClass: string }> = {
  a4: {
    sizePortrait: 'A4 portrait',
    sizeLandscape: 'A4 landscape',
    margin: '10mm 8mm',
    sheetClass: 'w-full max-w-[820px] p-5',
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

  if (!open) return null;

  const isThermal = paper === 'thermal80' || paper === 'thermal58';
  const cfg = PAPER_PAGE_CSS[paper];
  const fontPx = fontScale === 'sm' ? '9.5px' : fontScale === 'lg' ? '12.5px' : '11px';
  const pageSizeRule = orientation === 'landscape' && !isThermal ? cfg.sizeLandscape : cfg.sizePortrait;

  const handleDownloadHtml = () => {
    const inner = sheetRef.current?.innerHTML || '';
    const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><title>${title}</title>
<style>
  @page { size: ${pageSizeRule}; margin: ${cfg.margin}; }
  * { box-sizing: border-box; }
  body { font-family: system-ui, -apple-system, sans-serif; margin: 0; padding: ${isThermal ? '2mm' : '10px'}; background: #fff; color: #0f172a; font-size: ${fontPx}; }
  table { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: ${isThermal ? '9px' : '10.5px'}; table-layout: auto; }
  thead { display: table-header-group; }
  thead th { background: #e2e8f0 !important; color: #0f172a !important; font-weight: 700; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  th, td { border: 1px solid #94a3b8; padding: ${isThermal ? '2px 3px' : '3px 6px'}; text-align: right; line-height: 1.25; word-break: break-word; }
  tbody tr:nth-child(even) td { background: #f8fafc; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  tfoot td, tfoot th { background: #f1f5f9 !important; font-weight: 700; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  tr { break-inside: avoid; page-break-inside: avoid; }
  img { max-height: 58px; object-fit: contain; }
  @media print { body { padding: 0; } }
</style></head><body>${inner}</body></html>`;
    triggerFileDownload(filename, html, 'text/html;charset=utf-8');
  };

  const handlePrint = () => {
    const androidBridge = (
      window as unknown as { AlKahlaniAndroid?: { printPage?: () => void } }
    ).AlKahlaniAndroid;
    if (androidBridge && typeof androidBridge.printPage === 'function') {
      androidBridge.printPage();
      return;
    }
    window.print();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`معاينة قبل الطباعة — ${title}`}
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex flex-col p-2 md:p-6 overflow-hidden"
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
          {/* Paper sizes: A4 / A5 / 80mm / 58mm */}
          <div className="inline-flex rounded-lg bg-slate-800 p-0.5 border border-slate-700">
            {(
              [
                { id: 'a4', label: 'A4', icon: FileText },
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

          {!isThermal && (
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
      <div className="max-w-5xl w-full mx-auto flex-1 bg-slate-200 dark:bg-slate-800 overflow-auto p-3 md:p-6 rounded-b-2xl border-x border-b border-slate-700 flex justify-center items-start">
        <div
          ref={sheetRef}
          style={{
            transform: `scale(${zoom / 100})`,
            transformOrigin: 'top center',
            fontSize: fontPx,
          }}
          className={`print-compact-sheet bg-white text-slate-900 shadow-xl rounded border border-slate-300 transition-all ${
            orientation === 'landscape' && !isThermal ? 'w-full max-w-[1060px] p-4' : cfg.sheetClass
          }`}
        >
          {/* Official Centered-Logo Print Header (logo shown strictly on printed docs/PDF) */}
          <div className="pb-2.5 mb-2.5 border-b border-slate-400 flex flex-col items-center text-center gap-1">
            {showLogo && header.logoUrl && (
              <img
                src={header.logoUrl}
                alt={header.branchName || header.companyName}
                className={`${
                  paper === 'thermal58' ? 'w-9 h-9' : isThermal ? 'w-11 h-11' : 'w-14 h-14'
                } rounded-lg object-contain border border-slate-200 bg-white`}
              />
            )}
            <div
              className={`${
                paper === 'thermal58' ? 'text-xs' : isThermal ? 'text-sm' : 'text-base'
              } font-display font-extrabold text-slate-900 leading-tight`}
            >
              {header.branchName || header.companyName}
            </div>
            <div className="text-[11px] font-bold text-slate-700">{title}</div>
            {(header.phone || header.address) && (
              <div className="text-[9.5px] text-slate-500 num font-mono">
                {header.address || ''}
                {header.address && header.phone ? ' · ' : ''}
                {header.phone ? <span dir="ltr">{header.phone}</span> : null}
              </div>
            )}
          </div>

          {/* Document Body */}
          {children}

          {/* Official Compact Print Footer (English 0-9 numerals only) */}
          <div className="mt-3 pt-2 border-t border-slate-300 flex flex-wrap items-center justify-between gap-2 text-[9px] text-slate-500 font-mono">
            <span>{header.branchName || header.companyName}</span>
            <span dir="ltr">{formatEnglishDateTime()}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
