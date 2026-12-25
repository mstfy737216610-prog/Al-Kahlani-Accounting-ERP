import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Columns3,
  Eye,
  EyeOff,
  RotateCcw,
  X,
} from 'lucide-react';

export type ColumnWidthPreset = 'sm' | 'md' | 'lg';
export type PrintPaperPreset = 'a4' | 'a5' | 'thermal80' | 'thermal58';
export type PrintOrientation = 'portrait' | 'landscape';
export type PrintFontScale = 'sm' | 'md' | 'lg';

export interface ReportColumnSpec {
  id: string;
  label: string;
  visible: boolean;
  width: ColumnWidthPreset;
}

export interface ReportPrintPrefs {
  columns: ReportColumnSpec[];
  orientation: PrintOrientation;
  fontScale: PrintFontScale;
  paper: PrintPaperPreset;
}

const STORAGE_PREFIX = 'alkahlani_report_cols_v1:';

export function loadReportPrintPrefs(
  reportKey: string,
  defaults: ReportColumnSpec[]
): ReportPrintPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + reportKey);
    if (!raw) {
      return { columns: defaults, orientation: 'portrait', fontScale: 'md', paper: 'a4' };
    }
    const parsed = JSON.parse(raw) as Partial<ReportPrintPrefs>;
    const savedCols = Array.isArray(parsed.columns) ? parsed.columns : [];
    const byId = new Map(savedCols.map((c) => [c.id, c]));
    const ordered: ReportColumnSpec[] = [];
    for (const sc of savedCols) {
      const def = defaults.find((d) => d.id === sc.id);
      if (def) ordered.push({ ...def, visible: sc.visible !== false, width: sc.width || def.width });
    }
    for (const def of defaults) {
      if (!byId.has(def.id)) ordered.push(def);
    }
    return {
      columns: ordered,
      orientation: parsed.orientation === 'landscape' ? 'landscape' : 'portrait',
      fontScale: parsed.fontScale === 'sm' || parsed.fontScale === 'lg' ? parsed.fontScale : 'md',
      paper:
        parsed.paper === 'a5' || parsed.paper === 'thermal80' || parsed.paper === 'thermal58'
          ? parsed.paper
          : 'a4',
    };
  } catch {
    return { columns: defaults, orientation: 'portrait', fontScale: 'md', paper: 'a4' };
  }
}

export function saveReportPrintPrefs(reportKey: string, prefs: ReportPrintPrefs): void {
  try {
    localStorage.setItem(STORAGE_PREFIX + reportKey, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

interface ReportColumnCustomizerModalProps {
  open: boolean;
  onClose: () => void;
  reportTitle: string;
  reportKey: string;
  defaultColumns: ReportColumnSpec[];
  prefs: ReportPrintPrefs;
  onApply: (next: ReportPrintPrefs) => void;
}

export function ReportColumnCustomizerModal({
  open,
  onClose,
  reportTitle,
  reportKey,
  defaultColumns,
  prefs,
  onApply,
}: ReportColumnCustomizerModalProps) {
  const [draft, setDraft] = useState<ReportPrintPrefs>(prefs);

  if (!open) return null;

  const move = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= draft.columns.length) return;
    const next = [...draft.columns];
    [next[idx], next[target]] = [next[target], next[idx]];
    setDraft({ ...draft, columns: next });
  };

  const toggle = (id: string) => {
    const visibleCount = draft.columns.filter((c) => c.visible).length;
    setDraft({
      ...draft,
      columns: draft.columns.map((c) => {
        if (c.id !== id) return c;
        if (c.visible && visibleCount <= 1) return c;
        return { ...c, visible: !c.visible };
      }),
    });
  };

  const setWidth = (id: string, width: ColumnWidthPreset) => {
    setDraft({
      ...draft,
      columns: draft.columns.map((c) => (c.id === id ? { ...c, width } : c)),
    });
  };

  const handleSave = () => {
    saveReportPrintPrefs(reportKey, draft);
    onApply(draft);
    onClose();
  };

  const handleReset = () => {
    const resetPrefs: ReportPrintPrefs = {
      columns: defaultColumns,
      orientation: 'portrait',
      fontScale: 'md',
      paper: 'a4',
    };
    setDraft(resetPrefs);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="تخصيص الأعمدة والطباعة"
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3"
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl shadow-2xl w-full max-w-lg max-h-[88vh] flex flex-col overflow-hidden text-xs">
        <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold">
            <Columns3 className="w-4 h-4 text-emerald-400" />
            <span>تخصيص الأعمدة والطباعة — {reportTitle}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-slate-800 cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-4">
          {/* Paper / Orientation / Font Scale */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div>
              <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                مقاس الورق
              </label>
              <select
                value={draft.paper}
                onChange={(e) => setDraft({ ...draft, paper: e.target.value as PrintPaperPreset })}
                className="w-full h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold"
              >
                <option value="a4">A4</option>
                <option value="a5">A5</option>
                <option value="thermal80">حراري 80mm</option>
                <option value="thermal58">حراري 58mm</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                الاتجاه
              </label>
              <select
                value={draft.orientation}
                onChange={(e) =>
                  setDraft({ ...draft, orientation: e.target.value as PrintOrientation })
                }
                className="w-full h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold"
              >
                <option value="portrait">عمودي</option>
                <option value="landscape">أفقي</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                حجم الخط
              </label>
              <select
                value={draft.fontScale}
                onChange={(e) =>
                  setDraft({ ...draft, fontScale: e.target.value as PrintFontScale })
                }
                className="w-full h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold"
              >
                <option value="sm">صغير</option>
                <option value="md">متوسط</option>
                <option value="lg">كبير</option>
              </select>
            </div>
          </div>

          {/* Columns Reorder / Visibility / Width */}
          <div className="space-y-1.5">
            <div className="font-bold text-slate-700 dark:text-slate-200">
              الأعمدة (إظهار/إخفاء · العرض · الترتيب)
            </div>
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-200 dark:divide-slate-800">
              {draft.columns.map((col, idx) => (
                <div
                  key={col.id}
                  className="px-2.5 py-2 flex items-center justify-between gap-2 bg-white dark:bg-slate-950/60"
                >
                  <button
                    type="button"
                    onClick={() => toggle(col.id)}
                    className={`inline-flex items-center gap-2 font-semibold cursor-pointer ${
                      col.visible ? 'text-slate-900 dark:text-slate-100' : 'text-slate-400 line-through'
                    }`}
                  >
                    {col.visible ? (
                      <Eye className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <EyeOff className="w-4 h-4 text-slate-400" />
                    )}
                    <span>{col.label}</span>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <select
                      aria-label={`عرض عمود ${col.label}`}
                      value={col.width}
                      onChange={(e) => setWidth(col.id, e.target.value as ColumnWidthPreset)}
                      className="h-7 px-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-[10.5px]"
                    >
                      <option value="sm">صغير</option>
                      <option value="md">متوسط</option>
                      <option value="lg">كبير</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => move(idx, -1)}
                      disabled={idx === 0}
                      className="p-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-30 cursor-pointer"
                      aria-label="تحريك لأعلى"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => move(idx, 1)}
                      disabled={idx === draft.columns.length - 1}
                      className="p-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-30 cursor-pointer"
                      aria-label="تحريك لأسفل"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleReset}
            className="h-8 px-2.5 rounded border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 inline-flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>استعادة الافتراضي</span>
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-8 px-3 rounded border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="h-8 px-4 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
            >
              حفظ وتطبيق
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
