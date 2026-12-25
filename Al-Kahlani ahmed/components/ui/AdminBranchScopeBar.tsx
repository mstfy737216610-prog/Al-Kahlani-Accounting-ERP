import React from 'react';
import { BarChart3, Building2 } from 'lucide-react';
import type { Branch } from '../../types/accounting';

interface AdminBranchScopeBarProps {
  isAdmin: boolean;
  branches: Branch[];
  value: string; // 'all' or branchId
  onChange: (branchId: string) => void;
  sectionLabel?: string;
  onOpenReports?: () => void;
  reportsLabel?: string;
  className?: string;
}

/**
 * Reusable top-of-section scope switcher for the General Manager (admin).
 * Lets admin seamlessly toggle between «جميع الفروع — عرض مجمّع» and any single branch
 * inside any module, with an optional direct button to that module's reports.
 */
export function AdminBranchScopeBar({
  isAdmin,
  branches,
  value,
  onChange,
  sectionLabel,
  onOpenReports,
  reportsLabel = 'التقارير والكشوفات',
  className = '',
}: AdminBranchScopeBarProps) {
  if (!isAdmin && !onOpenReports) return null;

  return (
    <div
      className={`flex items-center justify-between gap-1.5 flex-nowrap px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 text-[11px] ${className}`}
      data-testid="admin-branch-scope-bar"
    >
      <div className="flex items-center gap-1.5 flex-1 min-w-0">
        {isAdmin ? (
          <>
            <span className="inline-flex items-center gap-1 font-bold text-slate-700 dark:text-slate-200 shrink-0">
              <Building2 className="w-3.5 h-3.5 text-brand-600 dark:text-emerald-400" />
              <span className="hidden sm:inline">{sectionLabel ? `نطاق ${sectionLabel}:` : 'الفرع:'}</span>
            </span>
            <select
              aria-label="اختيار الفرع أو العرض المجمّع"
              value={value}
              onChange={(e) => onChange(e.target.value)}
              className="h-7 px-1.5 sm:px-2 flex-1 sm:flex-none min-w-0 max-w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold text-[11px] cursor-pointer truncate"
            >
              <option value="all">جميع الفروع — عرض مجمّع</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </>
        ) : (
          <span className="inline-flex items-center gap-1 font-semibold text-slate-600 dark:text-slate-300 truncate">
            <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="truncate">{branches.find((b) => b.id === value)?.name || 'فرعك الحالي'}</span>
          </span>
        )}
      </div>

      {onOpenReports && (
        <button
          type="button"
          onClick={onOpenReports}
          className="h-7 px-2 sm:px-2.5 rounded border border-brand-200 dark:border-emerald-800 bg-brand-50 dark:bg-emerald-950/40 text-brand-700 dark:text-emerald-300 font-bold inline-flex items-center gap-1 hover:bg-brand-100 dark:hover:bg-emerald-900/50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <BarChart3 className="w-3.5 h-3.5 shrink-0" />
          <span className="sm:hidden">التقارير</span>
          <span className="hidden sm:inline">{reportsLabel}</span>
        </button>
      )}
    </div>
  );
}
