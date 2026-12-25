/**
 * Smart date filtering, day-grouping, and strict English-numeral formatting helpers.
 * Guarantees consistent 0-9 numerals across every screen, input, and printed report.
 */

export type DateRangePreset =
  | 'today'
  | 'yesterday'
  | 'this_week'
  | 'this_month'
  | 'custom'
  | 'all';

export interface DateRangeResult {
  preset: DateRangePreset;
  fromDate: string; // YYYY-MM-DD or '' for all
  toDate: string;   // YYYY-MM-DD or '' for all
}

export function normalizeDigitsToEnglish(input: string | number | null | undefined): string {
  if (input === null || input === undefined) return '';
  return String(input)
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

export function formatEnglishDateTime(dateInput?: Date | string | number): string {
  const d = dateInput ? new Date(dateInput) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  const h = d.getHours();
  const h12 = h % 12 || 12;
  const ampm = h >= 12 ? 'PM' : 'AM';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(h12)}:${pad(d.getMinutes())} ${ampm}`;
}

export function formatEnglishDate(iso?: string): string {
  const clean = normalizeDigitsToEnglish(iso || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(clean) ? clean : '';
}

function addDays(baseIso: string, delta: number): string {
  const d = new Date(`${baseIso.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return baseIso.slice(0, 10);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

export function resolveDateRangePreset(
  preset: DateRangePreset,
  todayIso: string,
  customFrom = '',
  customTo = ''
): DateRangeResult {
  const today = formatEnglishDate(todayIso) || new Date().toISOString().slice(0, 10);
  switch (preset) {
    case 'today':
      return { preset, fromDate: today, toDate: today };
    case 'yesterday': {
      const y = addDays(today, -1);
      return { preset, fromDate: y, toDate: y };
    }
    case 'this_week': {
      const d = new Date(`${today}T12:00:00Z`);
      // Week starts Saturday in Yemen / Gulf accounting workflows
      const dayOfWeek = d.getUTCDay(); // 0=Sun..6=Sat
      const diffFromSat = (dayOfWeek + 1) % 7;
      return { preset, fromDate: addDays(today, -diffFromSat), toDate: today };
    }
    case 'this_month':
      return { preset, fromDate: `${today.slice(0, 7)}-01`, toDate: today };
    case 'custom':
      return {
        preset,
        fromDate: formatEnglishDate(customFrom),
        toDate: formatEnglishDate(customTo),
      };
    case 'all':
    default:
      return { preset: 'all', fromDate: '', toDate: '' };
  }
}

export function isDateInRange(dateIso: string, fromDate?: string, toDate?: string): boolean {
  const d = formatEnglishDate(dateIso);
  if (!d) return !fromDate && !toDate;
  if (fromDate && d < fromDate) return false;
  if (toDate && d > toDate) return false;
  return true;
}

export interface DayGroupBucket<T> {
  date: string;
  items: T[];
  count: number;
}

/** Groups records by YYYY-MM-DD descending (newest day first) for clean daily dividers. */
export function groupRecordsByDay<T>(
  records: T[],
  getDate: (item: T) => string
): DayGroupBucket<T>[] {
  const map = new Map<string, T[]>();
  for (const r of records) {
    const key = formatEnglishDate(getDate(r)) || 'غير مؤرخ';
    const arr = map.get(key) || [];
    arr.push(r);
    map.set(key, arr);
  }
  return Array.from(map.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([date, items]) => ({ date, items, count: items.length }));
}

export const DATE_RANGE_PRESETS: Array<{ id: DateRangePreset; label: string }> = [
  { id: 'today', label: 'اليوم' },
  { id: 'yesterday', label: 'أمس' },
  { id: 'this_week', label: 'هذا الأسبوع' },
  { id: 'this_month', label: 'هذا الشهر' },
  { id: 'custom', label: 'فترة مخصصة' },
  { id: 'all', label: 'الكل' },
];
