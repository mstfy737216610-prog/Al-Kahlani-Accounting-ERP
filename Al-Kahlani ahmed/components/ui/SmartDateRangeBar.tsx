import React from 'react';
import { Calendar } from 'lucide-react';
import {
  DATE_RANGE_PRESETS,
  resolveDateRangePreset,
  type DateRangePreset,
} from '../../utils/dateFilterHelpers';

interface SmartDateRangeBarProps {
  preset: DateRangePreset;
  fromDate: string;
  toDate: string;
  todayIso: string;
  onChange: (next: { preset: DateRangePreset; fromDate: string; toDate: string }) => void;
  compact?: boolean;
  className?: string;
}

export function SmartDateRangeBar({
  preset,
  fromDate,
  toDate,
  todayIso,
  onChange,
  compact = false,
  className = '',
}: SmartDateRangeBarProps) {
  return (
    <div
      className={`flex flex-wrap items-center gap-1.5 ${className}`}
      data-testid="smart-date-range-bar"
    >
      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 shrink-0">
        <Calendar className="w-3.5 h-3.5 text-brand-600 dark:text-emerald-400" />
        {!compact && <span>الفترة:</span>}
      </span>
      <div className="flex flex-wrap items-center gap-1">
        {DATE_RANGE_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => {
              const resolved = resolveDateRangePreset(p.id, todayIso, fromDate, toDate);
              onChange(resolved);
            }}
            className={`px-2 py-1 rounded text-[10.5px] font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
              preset === p.id
                ? 'bg-brand-600 text-white border-brand-700'
                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>
      {preset === 'custom' && (
        <div className="flex items-center gap-1 text-[11px]">
          <input
            type="date"
            aria-label="من تاريخ"
            value={fromDate}
            onChange={(e) =>
              onChange({ preset: 'custom', fromDate: e.target.value, toDate })
            }
            className="h-7 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-[11px]"
          />
          <span className="text-slate-400">—</span>
          <input
            type="date"
            aria-label="إلى تاريخ"
            value={toDate}
            onChange={(e) =>
              onChange({ preset: 'custom', fromDate, toDate: e.target.value })
            }
            className="h-7 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-[11px]"
          />
        </div>
      )}
    </div>
  );
}
