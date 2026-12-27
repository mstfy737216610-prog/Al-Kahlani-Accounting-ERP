import React from 'react';

interface MobileEntryShellProps {
  title: string;
  subtitle?: string;
  headerActions?: React.ReactNode;
  stickyFooter?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

/**
 * غلاف إدخال مخصّص للهاتف المحمول (Touch-friendly)
 * يُستخدم لتوفير رأس مدمج ومساحة عمل بدون تمرير أفقي وشريط حفظ سفلي ثابت.
 */
export function MobileEntryShell({
  title,
  subtitle,
  headerActions,
  stickyFooter,
  children,
  className = '',
}: MobileEntryShellProps) {
  return (
    <div
      className={`flex flex-col min-h-0 w-full max-w-full overflow-x-clip ${className}`}
      data-testid="mobile-entry-shell"
    >
      <header className="sticky top-0 z-20 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs border-b border-slate-200 dark:border-slate-800 px-3 py-2.5 flex items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-display font-bold text-slate-900 dark:text-slate-100 truncate">
            {title}
          </h2>
          {subtitle && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {subtitle}
            </p>
          )}
        </div>
        {headerActions && <div className="flex items-center gap-1.5 shrink-0">{headerActions}</div>}
      </header>

      <div className={`flex-1 min-w-0 px-3 py-3 space-y-3 ${stickyFooter ? 'pb-24' : 'pb-4'}`}>
        {children}
      </div>

      {stickyFooter && (
        <div className="md:hidden fixed inset-x-0 bottom-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs border-t border-slate-200 dark:border-slate-800 px-3 py-2.5 shadow-lg">
          {stickyFooter}
        </div>
      )}
    </div>
  );
}
