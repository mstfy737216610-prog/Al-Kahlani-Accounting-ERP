import React from 'react';

export interface PartyNameProps {
  name: string;
  subtitle?: string | null;
  badge?: string | null;
  badgeTone?: 'amber' | 'red' | 'emerald' | 'slate';
  className?: string;
}

const BADGE_CLASSES: Record<NonNullable<PartyNameProps['badgeTone']>, string> = {
  amber: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  red: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300',
  emerald: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
  slate: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

/**
 * Clean Display component: renders human-readable names & optional badges/subtitles
 * while keeping internal database/party/employee codes out of everyday operational clutter.
 */
export function PartyName({
  name,
  subtitle,
  badge,
  badgeTone = 'slate',
  className = '',
}: PartyNameProps) {
  return (
    <span className={`inline-flex flex-wrap items-center gap-1.5 ${className}`}>
      <span className="font-semibold text-slate-900 dark:text-slate-100">{name}</span>
      {badge ? (
        <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${BADGE_CLASSES[badgeTone]}`}>
          {badge}
        </span>
      ) : null}
      {subtitle ? (
        <span className="text-xs text-slate-500 dark:text-slate-400">({subtitle})</span>
      ) : null}
    </span>
  );
}
