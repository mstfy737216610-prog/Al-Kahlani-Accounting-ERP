import type {
  AppSettings,
  AttendancePermissionEntry,
  AttendanceRecord,
  Branch,
  EmployeeRecord,
  ExpenseCategoryItem,
  HolidayRecord,
  StocktakeLine,
  StocktakeLineStatus,
  StocktakeReport,
  Voucher,
  WorkScheduleConfig,
} from '../types/accounting';
import { formatMoney, roundMoney } from './rules';

// ============================================================
// Defaults
// ============================================================

export const DEFAULT_WORK_SCHEDULE: WorkScheduleConfig = {
  startTime: '08:00',
  endTime: '17:00',
  halfDayCutoffTime: '12:00',
  countFirstLateHourAsGrace: false,
  requiredDailyHours: 9,
  graceMinutes: 10,
  weeklyOffDays: [5], // الجمعة
};

export const ARABIC_WEEKDAYS: Array<{ day: number; label: string }> = [
  { day: 6, label: 'السبت' },
  { day: 0, label: 'الأحد' },
  { day: 1, label: 'الاثنين' },
  { day: 2, label: 'الثلاثاء' },
  { day: 3, label: 'الأربعاء' },
  { day: 4, label: 'الخميس' },
  { day: 5, label: 'الجمعة' },
];

export const WORKER_EXPENSE_CATEGORY_ID = 'exp-worker-expenses';
export const WORKER_EXPENSE_CATEGORY_NAME = 'خرجيات عمال';

export const DEFAULT_EXPENSE_CATEGORIES: ExpenseCategoryItem[] = [
  { id: WORKER_EXPENSE_CATEGORY_ID, name: WORKER_EXPENSE_CATEGORY_NAME, isDefault: true, isActive: true },
  { id: 'exp-rent', name: 'إيجار', isDefault: true, isActive: true },
  { id: 'exp-utilities', name: 'كهرباء ومياه', isDefault: true, isActive: true },
  { id: 'exp-shipping', name: 'نقل وشحن بضاعة', isDefault: true, isActive: true },
  { id: 'exp-salaries', name: 'سُلف ورواتب', isDefault: true, isActive: true },
  { id: 'exp-hospitality', name: 'ضيافة ونثرية', isDefault: true, isActive: true },
  { id: 'exp-maintenance', name: 'صيانة', isDefault: true, isActive: true },
  { id: 'exp-telecom', name: 'اتصالات وإنترنت', isDefault: true, isActive: true },
  { id: 'exp-other', name: 'أخرى', isDefault: true, isActive: true },
];

export function getResolvedExpenseCategories(settings?: AppSettings): ExpenseCategoryItem[] {
  const list = settings?.expenseCategories;
  if (list && list.length > 0) return list;
  return DEFAULT_EXPENSE_CATEGORIES;
}

export function getResolvedWorkSchedule(
  settings?: AppSettings,
  branch?: Branch | null,
  employee?: EmployeeRecord | null
): WorkScheduleConfig {
  const base: WorkScheduleConfig = {
    ...DEFAULT_WORK_SCHEDULE,
    ...(settings?.defaultWorkSchedule ?? {}),
  };
  const withBranch: WorkScheduleConfig = {
    ...base,
    ...(branch?.workSchedule ?? {}),
  };
  const empPatch = employee?.workSchedule ?? {};
  const merged: WorkScheduleConfig = {
    startTime: empPatch.startTime || withBranch.startTime,
    endTime: empPatch.endTime || withBranch.endTime,
    halfDayCutoffTime: empPatch.halfDayCutoffTime || withBranch.halfDayCutoffTime || '12:00',
    countFirstLateHourAsGrace:
      typeof empPatch.countFirstLateHourAsGrace === 'boolean'
        ? empPatch.countFirstLateHourAsGrace
        : Boolean(withBranch.countFirstLateHourAsGrace),
    requiredDailyHours:
      typeof empPatch.requiredDailyHours === 'number' && empPatch.requiredDailyHours > 0
        ? empPatch.requiredDailyHours
        : withBranch.requiredDailyHours,
    graceMinutes:
      typeof empPatch.graceMinutes === 'number' && empPatch.graceMinutes >= 0
        ? empPatch.graceMinutes
        : withBranch.graceMinutes,
    weeklyOffDays: Array.isArray(empPatch.weeklyOffDays)
      ? empPatch.weeklyOffDays
      : withBranch.weeklyOffDays,
  };
  return merged;
}

/** Returns the eligible daily expense cap for a given attendance status. */
export function computeDailyExpenseCapForStatus(
  baseDailyAllowance: number | undefined,
  status: AttendanceRecord['status']
): number {
  const base = Math.max(0, roundMoney(Number(baseDailyAllowance) || 0));
  if (base <= 0) return 0;
  if (status === 'absent') return 0;
  if (status === 'half_day') return roundMoney(base / 2);
  return base;
}

/** Computes the overdraw amount when paid worker daily expense exceeds the eligible daily cap. */
export function computeWorkerDailyExpenseOverdraw(params: {
  dailyCap: number;
  projectedPaidTotal: number;
}): { overdrawAmount: number; exceedsCap: boolean } {
  const cap = Math.max(0, roundMoney(params.dailyCap));
  const paid = Math.max(0, roundMoney(params.projectedPaidTotal));
  if (cap <= 0 || paid <= cap) {
    return { overdrawAmount: 0, exceedsCap: false };
  }
  return { overdrawAmount: roundMoney(paid - cap), exceedsCap: true };
}

export function getAttendanceStatusLabelAr(status: AttendanceRecord['status'], lateMinutes = 0): string {
  if (status === 'absent') return 'غياب';
  if (status === 'half_day') return 'نصف يوم';
  if (status === 'holiday') return 'عطلة';
  if (status === 'holiday_overtime') return 'دوام عطلة';
  return lateMinutes > 0 ? 'تأخير' : 'حاضر';
}

export function getOverdrawStatusLabelAr(status?: AttendanceRecord['dailyExpenseOverdrawStatus']): string {
  if (status === 'approved_company') return 'معتمد على الشركة';
  if (status === 'rejected_deduct_salary') return 'مرفوض - يُخصم من الراتب';
  if (status === 'pending') return 'بانتظار موافقة الأدمن';
  return 'ضمن السقف';
}

// ============================================================
// 1. Attendance, Permissions & Holidays Engine
// ============================================================

export function parseTimeToMinutes(hhmm?: string | null): number | null {
  if (!hhmm || typeof hhmm !== 'string') return null;
  const m = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

export function getCurrentTimeHHMM(now: Date = new Date()): string {
  const h = String(now.getHours()).padStart(2, '0');
  const m = String(now.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

export function formatMinutesArabic(totalMinutes: number): string {
  const abs = Math.round(Math.abs(totalMinutes));
  if (abs === 0) return '0 دقيقة';
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  const hLabel = h === 0 ? '' : h === 1 ? 'ساعة' : h === 2 ? 'ساعتان' : h <= 10 ? `${h} ساعات` : `${h} ساعة`;
  const mLabel = m === 0 ? '' : m === 1 ? 'دقيقة' : m === 2 ? 'دقيقتان' : m <= 10 ? `${m} دقائق` : `${m} دقيقة`;
  if (hLabel && mLabel) return `${hLabel} و${mLabel}`;
  return hLabel || mLabel;
}

export function formatTime12Ar(hhmm?: string | null): string {
  const mins = parseTimeToMinutes(hhmm);
  if (mins === null) return '—';
  const h24 = Math.floor(mins / 60);
  const m = mins % 60;
  const period = h24 >= 12 ? 'م' : 'ص';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`;
}

export function getScheduledSpanMinutes(schedule: WorkScheduleConfig): number {
  const start = parseTimeToMinutes(schedule.startTime);
  const end = parseTimeToMinutes(schedule.endTime);
  if (start === null || end === null) {
    return Math.max(60, Math.round((schedule.requiredDailyHours || 8) * 60));
  }
  const diff = end >= start ? end - start : 24 * 60 - start + end;
  return diff > 0 ? diff : Math.max(60, Math.round((schedule.requiredDailyHours || 8) * 60));
}

export function computePermissionDurationMinutes(
  outTime: string,
  returnTime?: string,
  fallbackEndTime?: string
): number {
  const outM = parseTimeToMinutes(outTime);
  if (outM === null) return 0;
  const endM = parseTimeToMinutes(returnTime) ?? parseTimeToMinutes(fallbackEndTime);
  if (endM === null) return 0;
  const diff = endM >= outM ? endM - outM : 0;
  return Math.max(0, diff);
}

export function getDayOfWeekFromIso(dateIso: string): number {
  const [y, m, d] = dateIso.split('-').map(Number);
  if (!y || !m || !d) return 0;
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function checkIsHoliday(
  dateIso: string,
  branchId: string,
  employeeId: string,
  schedule: WorkScheduleConfig,
  holidays: HolidayRecord[]
): { isHoliday: boolean; label: string | null } {
  const custom = holidays.find((h) => {
    if (h.date !== dateIso) return false;
    if (h.employeeId) return h.employeeId === employeeId;
    return h.branchId === 'all' || h.branchId === branchId;
  });
  if (custom) {
    return { isHoliday: true, label: custom.name };
  }
  const dow = getDayOfWeekFromIso(dateIso);
  if (schedule.weeklyOffDays.includes(dow)) {
    const dayName = ARABIC_WEEKDAYS.find((w) => w.day === dow)?.label ?? 'عطلة أسبوعية';
    return { isHoliday: true, label: `عطلة أسبوعية (${dayName})` };
  }
  return { isHoliday: false, label: null };
}

export function recalculateAttendanceMetrics(params: {
  checkInTime?: string;
  checkOutTime?: string;
  permissions: AttendancePermissionEntry[];
  schedule: WorkScheduleConfig;
  isHoliday: boolean;
  explicitAbsent?: boolean;
  explicitHalfDay?: boolean;
}): Pick<
  AttendanceRecord,
  | 'status'
  | 'lateMinutes'
  | 'earlyLeaveMinutes'
  | 'permissionMinutes'
  | 'actualWorkedMinutes'
  | 'requiredMinutes'
  | 'overtimeMinutes'
> {
  const { checkInTime, checkOutTime, permissions, schedule, isHoliday, explicitAbsent, explicitHalfDay } = params;
  const startM = parseTimeToMinutes(schedule.startTime) ?? 8 * 60;
  const endM = parseTimeToMinutes(schedule.endTime) ?? 17 * 60;
  const halfDayCutoffM = parseTimeToMinutes(schedule.halfDayCutoffTime) ?? 12 * 60;
  const requiredMinutes = isHoliday
    ? 0
    : Math.max(60, Math.round((schedule.requiredDailyHours || getScheduledSpanMinutes(schedule) / 60) * 60));

  const permissionMinutes = permissions.reduce((sum, p) => {
    const dur =
      p.durationMinutes > 0
        ? p.durationMinutes
        : computePermissionDurationMinutes(p.outTime, p.returnTime, checkOutTime || schedule.endTime);
    return sum + Math.max(0, dur);
  }, 0);

  const inM = parseTimeToMinutes(checkInTime);
  const outM = parseTimeToMinutes(checkOutTime);

  if (isHoliday) {
    if (inM === null) {
      return {
        status: 'holiday',
        lateMinutes: 0,
        earlyLeaveMinutes: 0,
        permissionMinutes: 0,
        actualWorkedMinutes: 0,
        requiredMinutes: 0,
        overtimeMinutes: 0,
      };
    }
    const rawWorked =
      outM !== null ? (outM >= inM ? outM - inM : 24 * 60 - inM + outM) : 0;
    const actualWorkedMinutes = Math.max(0, rawWorked - permissionMinutes);
    return {
      status: 'holiday_overtime',
      lateMinutes: 0,
      earlyLeaveMinutes: 0,
      permissionMinutes,
      actualWorkedMinutes,
      requiredMinutes: 0,
      overtimeMinutes: actualWorkedMinutes,
    };
  }

  if (explicitAbsent || inM === null) {
    return {
      status: 'absent',
      lateMinutes: 0,
      earlyLeaveMinutes: 0,
      permissionMinutes,
      actualWorkedMinutes: 0,
      requiredMinutes,
      overtimeMinutes: 0,
    };
  }

  const isHalfDay = Boolean(explicitHalfDay) || inM >= halfDayCutoffM;
  const earlyLeaveMinutes = outM !== null && outM < endM ? endM - outM : 0;

  let actualWorkedMinutes = 0;
  if (outM !== null) {
    const span = outM >= inM ? outM - inM : 24 * 60 - inM + outM;
    actualWorkedMinutes = Math.max(0, span - permissionMinutes);
  }

  if (isHalfDay) {
    // Half day deducts half a day's salary (NOT hourly delay)
    return {
      status: 'half_day',
      lateMinutes: 0,
      earlyLeaveMinutes,
      permissionMinutes,
      actualWorkedMinutes,
      requiredMinutes,
      overtimeMinutes: 0,
    };
  }

  const rawLate = Math.max(0, inM - startM);
  let lateMinutes = rawLate > schedule.graceMinutes ? rawLate : 0;
  if (schedule.countFirstLateHourAsGrace && lateMinutes > 0) {
    lateMinutes = Math.max(0, rawLate - 60);
  }

  const overtimeMinutes =
    outM !== null && actualWorkedMinutes > requiredMinutes
      ? actualWorkedMinutes - requiredMinutes
      : 0;

  return {
    status: 'present',
    lateMinutes,
    earlyLeaveMinutes,
    permissionMinutes,
    actualWorkedMinutes,
    requiredMinutes,
    overtimeMinutes,
  };
}

export interface MonthlyEmployeeAttendanceSummary {
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  jobTitle: string;
  branchId: string;
  monthIso: string;
  presentDays: number;
  halfDays: number;
  absentDays: number;
  holidayDays: number;
  holidayOvertimeDays: number;
  requiredMinutes: number;
  actualMinutes: number;
  /** موجب = فائض / إضافي، سالب = نقص */
  varianceMinutes: number;
  lateMinutes: number;
  permissionMinutes: number;
  earlyLeaveMinutes: number;
  absentMinutes: number;
  overtimeMinutes: number;
  hourlyRate: number;
  /** موجب = إضافي مستحق، سالب = خصم مقترح */
  suggestedSalaryAdjustment: number;
  /** تفصيل استحقاق المصروف اليومي والخصومات المزدوجة */
  dailyExpenseAllowance: number;
  earnedDailyAllowance: number;
  delayPenaltyAmount: number;
  halfDayDeductionAmount: number;
  absenceDeductionAmount: number;
  excessDailyExpenseDeduction: number;
  paidWorkerExpenseFromCashbox: number;
  approvedCompanyOverdrawTotal: number;
  rejectedSalaryOverdrawTotal: number;
  pendingOverdrawTotal: number;
  withdrawnThisMonth: number;
  netPayableBalance: number;
  exceedsPayableCap: boolean;
  permissionDetails: Array<{
    date: string;
    outTime: string;
    returnTime?: string;
    durationMinutes: number;
    reason: string;
  }>;
  records: AttendanceRecord[];
}

export function getMonthDatesIso(monthIso: string, upToDateIso?: string): string[] {
  const [y, m] = monthIso.split('-').map(Number);
  if (!y || !m || m < 1 || m > 12) return [];
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const out: string[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (upToDateIso && iso > upToDateIso) break;
    out.push(iso);
  }
  return out;
}

export function computeMonthlyAttendanceSummary(params: {
  employee: EmployeeRecord;
  monthIso: string;
  records: AttendanceRecord[];
  holidays: HolidayRecord[];
  schedule: WorkScheduleConfig;
  /** اختياري: حساب أيام الغياب حتى هذا التاريخ فقط إذا كان الشهر هو الشهر الحالي */
  todayIso?: string;
  /** قيمة خصم التأخير بالساعة (الافتراضي 500 ر.ي) */
  hourlyDelayPenalty?: number;
  /** السندات الخاصة بالموظف خلال الشهر لحساب المسحوبات وتجاوز المصروف اليومي */
  employeeVouchers?: Voucher[];
}): MonthlyEmployeeAttendanceSummary {
  const {
    employee,
    monthIso,
    records,
    holidays,
    schedule,
    todayIso,
    hourlyDelayPenalty = 500,
    employeeVouchers = [],
  } = params;
  const fullMonthDates = getMonthDatesIso(monthIso);
  const currentMonthCutoff =
    todayIso && todayIso.startsWith(monthIso) ? todayIso : undefined;

  const empMonthRecords = records
    .filter((r) => r.employeeId === employee.id && r.date.startsWith(monthIso))
    .sort((a, b) => a.date.localeCompare(b.date));

  const recByDate = new Map<string, AttendanceRecord>();
  for (const r of empMonthRecords) recByDate.set(r.date, r);

  const dailyReqMins = Math.max(60, Math.round(schedule.requiredDailyHours * 60));

  let presentDays = 0;
  let halfDays = 0;
  let absentDays = 0;
  let holidayDays = 0;
  let holidayOvertimeDays = 0;
  let requiredMinutes = 0;
  let actualMinutes = 0;
  let lateMinutes = 0;
  let permissionMinutes = 0;
  let earlyLeaveMinutes = 0;
  let absentMinutes = 0;
  let overtimeMinutes = 0;
  let approvedCompanyOverdrawTotal = 0;
  let rejectedSalaryOverdrawTotal = 0;
  let pendingOverdrawTotal = 0;
  let paidWorkerExpenseFromRecords = 0;
  const permissionDetails: MonthlyEmployeeAttendanceSummary['permissionDetails'] = [];

  // Count full-month official working minutes for fair hourly rate calculation
  let fullMonthWorkingMinutes = 0;
  let workingDaysInMonth = 0;
  for (const iso of fullMonthDates) {
    const hol = checkIsHoliday(iso, employee.branchId, employee.id, schedule, holidays);
    if (!hol.isHoliday) {
      fullMonthWorkingMinutes += dailyReqMins;
      workingDaysInMonth += 1;
    }
  }

  for (const iso of fullMonthDates) {
    const isFuture = Boolean(currentMonthCutoff && iso > currentMonthCutoff);
    const hol = checkIsHoliday(iso, employee.branchId, employee.id, schedule, holidays);
    const rec = recByDate.get(iso);

    if (hol.isHoliday) {
      holidayDays += 1;
      if (rec && rec.checkInTime) {
        holidayOvertimeDays += 1;
        actualMinutes += rec.actualWorkedMinutes;
        overtimeMinutes += rec.overtimeMinutes || rec.actualWorkedMinutes;
        paidWorkerExpenseFromRecords = roundMoney(paidWorkerExpenseFromRecords + (rec.dailyExpensePaidAmount || 0));
      }
      continue;
    }

    if (isFuture && !rec) continue;

    if (rec) {
      requiredMinutes += rec.requiredMinutes || dailyReqMins;
      paidWorkerExpenseFromRecords = roundMoney(paidWorkerExpenseFromRecords + (rec.dailyExpensePaidAmount || 0));
      const overAmt = Math.max(0, roundMoney(rec.dailyExpenseOverdrawAmount || 0));
      if (overAmt > 0) {
        if (rec.dailyExpenseOverdrawStatus === 'approved_company') {
          approvedCompanyOverdrawTotal = roundMoney(approvedCompanyOverdrawTotal + overAmt);
        } else if (rec.dailyExpenseOverdrawStatus === 'rejected_deduct_salary') {
          rejectedSalaryOverdrawTotal = roundMoney(rejectedSalaryOverdrawTotal + overAmt);
        } else {
          pendingOverdrawTotal = roundMoney(pendingOverdrawTotal + overAmt);
        }
      }
      if (rec.status === 'absent') {
        absentDays += 1;
        absentMinutes += rec.requiredMinutes || dailyReqMins;
      } else if (rec.status === 'half_day') {
        halfDays += 1;
        permissionMinutes += rec.permissionMinutes;
        earlyLeaveMinutes += rec.earlyLeaveMinutes;
        const dayActual = rec.checkOutTime
          ? rec.actualWorkedMinutes
          : Math.max(0, Math.round((rec.requiredMinutes || dailyReqMins) / 2) - rec.permissionMinutes);
        actualMinutes += dayActual;
      } else if (rec.status === 'present') {
        presentDays += 1;
        lateMinutes += rec.lateMinutes;
        permissionMinutes += rec.permissionMinutes;
        earlyLeaveMinutes += rec.earlyLeaveMinutes;
        overtimeMinutes += rec.overtimeMinutes;
        const dayActual = rec.checkOutTime
          ? rec.actualWorkedMinutes
          : Math.max(0, (rec.requiredMinutes || dailyReqMins) - rec.lateMinutes - rec.permissionMinutes);
        actualMinutes += dayActual;
      }
      for (const p of rec.permissions || []) {
        permissionDetails.push({
          date: iso,
          outTime: p.outTime,
          returnTime: p.returnTime,
          durationMinutes: p.durationMinutes,
          reason: p.reason,
        });
      }
    } else if (
      empMonthRecords.length > 0 &&
      ((currentMonthCutoff && iso < currentMonthCutoff) ||
        (todayIso && !currentMonthCutoff && monthIso < todayIso.slice(0, 7)))
    ) {
      const firstLogged = empMonthRecords[0].date;
      if (iso > firstLogged) {
        requiredMinutes += dailyReqMins;
        absentDays += 1;
        absentMinutes += dailyReqMins;
      }
    }
  }

  const varianceMinutes = actualMinutes - requiredMinutes;
  const denomHours = Math.max(1, fullMonthWorkingMinutes / 60);
  const hourlyRate = roundMoney((employee.baseSalary || 0) / denomHours);
  const suggestedSalaryAdjustment = roundMoney((varianceMinutes / 60) * hourlyRate);

  const dailyExpenseAllowance = Math.max(0, roundMoney(Number(employee.dailyExpenseAllowance) || 0));
  const earnedDailyAllowance = roundMoney((presentDays + halfDays * 0.5) * dailyExpenseAllowance);
  const effectiveHourlyDelayPenalty = Math.max(0, roundMoney(hourlyDelayPenalty));
  const delayPenaltyAmount = roundMoney((lateMinutes / 60) * effectiveHourlyDelayPenalty);
  const dailyBaseRate = roundMoney((employee.baseSalary || 0) / Math.max(1, workingDaysInMonth));
  const halfDayDeductionAmount = roundMoney(halfDays * (dailyBaseRate / 2));
  const absenceDeductionAmount = roundMoney(absentDays * dailyBaseRate);

  // Filter month vouchers matching this employee by ID, name, or recipientName within the same branch
  const normalizedEmpName = employee.fullName.trim().toLowerCase();
  const empMonthVouchers = employeeVouchers.filter(
    (v) =>
      !v.isDeletedAfterSync &&
      v.date.startsWith(monthIso) &&
      (!v.branchId || v.branchId === employee.branchId) &&
      (v.partyId === employee.id ||
        (v.partyName || '').trim().toLowerCase() === normalizedEmpName ||
        (v.recipientName || '').trim().toLowerCase() === normalizedEmpName)
  );
  // Dedicated 'خرجيات عمال' vouchers stay separate from base salary unless overdraw is rejected/pending
  const workerExpenseVouchersTotal = roundMoney(
    empMonthVouchers
      .filter(
        (v) =>
          v.type === 'general_expense' &&
          (v.expenseCategoryId === WORKER_EXPENSE_CATEGORY_ID ||
            v.expenseCategoryName === WORKER_EXPENSE_CATEGORY_NAME)
      )
      .reduce((s, v) => s + v.amount, 0)
  );
  const paidWorkerExpenseFromCashbox = roundMoney(
    Math.max(paidWorkerExpenseFromRecords, workerExpenseVouchersTotal)
  );
  const legacyDailyExpenseWithdrawn = roundMoney(
    empMonthVouchers
      .filter(
        (v) =>
          v.type === 'general_expense' &&
          v.expenseCategoryId !== WORKER_EXPENSE_CATEGORY_ID &&
          v.expenseCategoryName !== WORKER_EXPENSE_CATEGORY_NAME
      )
      .reduce((s, v) => s + v.amount, 0)
  );
  const salaryAndAdvanceWithdrawn = roundMoney(
    empMonthVouchers
      .filter((v) => v.type === 'salary_payment')
      .reduce((s, v) => s + v.amount, 0)
  );
  const salaryChargedOverdraw = roundMoney(rejectedSalaryOverdrawTotal + pendingOverdrawTotal);
  const legacyExcess =
    dailyExpenseAllowance > 0
      ? roundMoney(Math.max(0, legacyDailyExpenseWithdrawn - earnedDailyAllowance))
      : 0;
  const excessDailyExpenseDeduction = roundMoney(legacyExcess + salaryChargedOverdraw);
  // Daily expense (`خرج`) is completely separate from salary:
  // - Unused daily expense allowance is NEVER added to salary (even if 0 withdrawn).
  // - Within-cap daily expense withdrawals do NOT alter salary.
  // - ONLY the excess above the allowed daily cap (rejected/pending overdraw or legacy excess) is charged to salary.
  const withdrawnThisMonth = salaryAndAdvanceWithdrawn;
  const netPayableBalance = roundMoney(
    (employee.baseSalary || 0) +
      (employee.allowances || 0) -
      (employee.deductions || 0) -
      absenceDeductionAmount -
      halfDayDeductionAmount -
      delayPenaltyAmount -
      excessDailyExpenseDeduction -
      withdrawnThisMonth
  );
  const exceedsPayableCap =
    withdrawnThisMonth + excessDailyExpenseDeduction >
    roundMoney((employee.baseSalary || 0) + (employee.allowances || 0));

  return {
    employeeId: employee.id,
    employeeName: employee.fullName,
    employeeCode: employee.code,
    jobTitle: employee.jobTitle,
    branchId: employee.branchId,
    monthIso,
    presentDays,
    halfDays,
    absentDays,
    holidayDays,
    holidayOvertimeDays,
    requiredMinutes,
    actualMinutes,
    varianceMinutes,
    lateMinutes,
    permissionMinutes,
    earlyLeaveMinutes,
    absentMinutes,
    overtimeMinutes,
    hourlyRate,
    suggestedSalaryAdjustment,
    dailyExpenseAllowance,
    earnedDailyAllowance,
    delayPenaltyAmount,
    halfDayDeductionAmount,
    absenceDeductionAmount,
    excessDailyExpenseDeduction,
    paidWorkerExpenseFromCashbox,
    approvedCompanyOverdrawTotal,
    rejectedSalaryOverdrawTotal,
    pendingOverdrawTotal,
    withdrawnThisMonth,
    netPayableBalance,
    exceedsPayableCap,
    permissionDetails,
    records: empMonthRecords,
  };
}

// ============================================================
// 2. Expense Control Engine
// ============================================================

export function checkDailyExpenseLimit(params: {
  branch: Branch | null | undefined;
  vouchers: Voucher[];
  dateIso: string;
  newAmount: number;
  isAdmin: boolean;
  adminApprovedOverride?: boolean;
}): {
  limit: number | null;
  spentToday: number;
  remainingBefore: number | null;
  projectedTotal: number;
  exceedsLimit: boolean;
  blocked: boolean;
} {
  const { branch, vouchers, dateIso, newAmount, isAdmin, adminApprovedOverride } = params;
  const rawLimit = branch?.dailyExpenseLimit;
  const limit = typeof rawLimit === 'number' && rawLimit > 0 ? roundMoney(rawLimit) : null;

  const spentToday = roundMoney(
    vouchers
      .filter(
        (v) =>
          v.branchId === branch?.id &&
          v.date === dateIso &&
          v.type === 'general_expense' &&
          !v.isDeletedAfterSync
      )
      .reduce((s, v) => s + v.amount, 0)
  );

  const projectedTotal = roundMoney(spentToday + Math.max(0, newAmount));
  if (limit === null) {
    return {
      limit: null,
      spentToday,
      remainingBefore: null,
      projectedTotal,
      exceedsLimit: false,
      blocked: false,
    };
  }
  const exceedsLimit = projectedTotal > limit;
  const blocked = exceedsLimit && !isAdmin && !adminApprovedOverride;
  return {
    limit,
    spentToday,
    remainingBefore: roundMoney(Math.max(0, limit - spentToday)),
    projectedTotal,
    exceedsLimit,
    blocked,
  };
}

export interface ExpenseCategoryBreakdownRow {
  categoryKey: string;
  categoryName: string;
  count: number;
  totalAmount: number;
  percentage: number;
}

export function buildExpenseReport(params: {
  vouchers: Voucher[];
  fromDate?: string;
  toDate?: string;
  branchId?: string | 'all';
  categoryName?: string | 'all';
  createdByUserId?: string | 'all';
  includeSalaries?: boolean;
}): {
  rows: Voucher[];
  totalAmount: number;
  breakdown: ExpenseCategoryBreakdownRow[];
} {
  const {
    vouchers,
    fromDate,
    toDate,
    branchId = 'all',
    categoryName = 'all',
    createdByUserId = 'all',
    includeSalaries = false,
  } = params;

  const rows = vouchers
    .filter((v) => !v.isDeletedAfterSync)
    .filter((v) =>
      includeSalaries
        ? v.type === 'general_expense' || v.type === 'salary_payment'
        : v.type === 'general_expense'
    )
    .filter((v) => (branchId === 'all' ? true : v.branchId === branchId))
    .filter((v) => (fromDate ? v.date >= fromDate : true))
    .filter((v) => (toDate ? v.date <= toDate : true))
    .filter((v) => (createdByUserId === 'all' ? true : v.createdByUserId === createdByUserId))
    .filter((v) => {
      if (categoryName === 'all') return true;
      const resolved =
        v.expenseCategoryName || (v.type === 'salary_payment' ? 'سُلف ورواتب' : 'أخرى');
      return resolved === categoryName;
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  const totalAmount = roundMoney(rows.reduce((s, v) => s + v.amount, 0));
  const map = new Map<string, { name: string; count: number; total: number }>();

  for (const v of rows) {
    const name = v.expenseCategoryName || (v.type === 'salary_payment' ? 'سُلف ورواتب' : 'أخرى');
    const prev = map.get(name) ?? { name, count: 0, total: 0 };
    prev.count += 1;
    prev.total = roundMoney(prev.total + v.amount);
    map.set(name, prev);
  }

  const breakdown: ExpenseCategoryBreakdownRow[] = Array.from(map.entries())
    .map(([key, val]) => ({
      categoryKey: key,
      categoryName: val.name,
      count: val.count,
      totalAmount: val.total,
      percentage: totalAmount > 0 ? roundMoney((val.total / totalAmount) * 100) : 0,
    }))
    .sort((a, b) => b.totalAmount - a.totalAmount);

  return { rows, totalAmount, breakdown };
}

// ============================================================
// 3. Warehouse Stocktake Reconciliation Engine
// ============================================================

export function computeStocktakeLine(params: {
  id: string;
  itemId: string;
  itemCode: string;
  itemName: string;
  unit: string;
  costPrice: number;
  sellPrice: number;
  bookQty: number;
  status: StocktakeLineStatus;
  /** كمية النقص/الزيادة المدخلة أو العدد الفعلي */
  actualQty?: number;
  diffQty?: number;
  reason?: string;
}): StocktakeLine {
  const bookQty = roundMoney(params.bookQty);
  let actualQty = bookQty;
  let shortageQty = 0;
  let surplusQty = 0;
  let status: StocktakeLineStatus = params.status;

  if (status === 'matched') {
    actualQty = bookQty;
  } else if (typeof params.actualQty === 'number' && !Number.isNaN(params.actualQty)) {
    actualQty = Math.max(0, roundMoney(params.actualQty));
    if (actualQty < bookQty) {
      status = 'shortage';
      shortageQty = roundMoney(bookQty - actualQty);
    } else if (actualQty > bookQty) {
      status = 'surplus';
      surplusQty = roundMoney(actualQty - bookQty);
    } else {
      status = 'matched';
    }
  } else if (typeof params.diffQty === 'number' && params.diffQty > 0) {
    const d = roundMoney(params.diffQty);
    if (status === 'shortage') {
      shortageQty = d;
      actualQty = Math.max(0, roundMoney(bookQty - d));
    } else {
      surplusQty = d;
      actualQty = roundMoney(bookQty + d);
    }
  } else {
    status = 'matched';
    actualQty = bookQty;
  }

  const varianceValue = roundMoney((surplusQty - shortageQty) * params.costPrice);

  return {
    id: params.id,
    itemId: params.itemId,
    itemCode: params.itemCode,
    itemName: params.itemName,
    unit: params.unit,
    costPrice: params.costPrice,
    sellPrice: params.sellPrice,
    bookQty,
    actualQty,
    status,
    shortageQty,
    surplusQty,
    varianceValue,
    reason: params.reason?.trim() || undefined,
  };
}

export function summarizeStocktakeLines(lines: StocktakeLine[]) {
  let matchedCount = 0;
  let shortageCount = 0;
  let surplusCount = 0;
  let totalShortageUnits = 0;
  let totalSurplusUnits = 0;
  let totalShortageValue = 0;
  let totalSurplusValue = 0;

  for (const l of lines) {
    if (l.status === 'matched') {
      matchedCount += 1;
    } else if (l.status === 'shortage') {
      shortageCount += 1;
      totalShortageUnits = roundMoney(totalShortageUnits + l.shortageQty);
      totalShortageValue = roundMoney(totalShortageValue + l.shortageQty * l.costPrice);
    } else if (l.status === 'surplus') {
      surplusCount += 1;
      totalSurplusUnits = roundMoney(totalSurplusUnits + l.surplusQty);
      totalSurplusValue = roundMoney(totalSurplusValue + l.surplusQty * l.costPrice);
    }
  }

  const affectedCount = shortageCount + surplusCount;
  const netVarianceValue = roundMoney(totalSurplusValue - totalShortageValue);
  return {
    matchedCount,
    shortageCount,
    surplusCount,
    affectedCount,
    totalShortageUnits,
    totalSurplusUnits,
    totalShortageValue,
    totalSurplusValue,
    netVarianceValue,
    hasDiscrepancy: affectedCount > 0,
  };
}

export function generateNextStocktakeNumber(existing: StocktakeReport[], dateIso: string): string {
  const year = (dateIso || '2026').slice(0, 4);
  const prefix = `STK-${year}-`;
  let maxSeq = 0;
  for (const r of existing) {
    if (r.reportNumber.startsWith(prefix)) {
      const n = Number(r.reportNumber.slice(prefix.length));
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

export function getPendingStocktakeAlerts(reports: StocktakeReport[]): StocktakeReport[] {
  return reports
    .filter(
      (r) =>
        r.hasDiscrepancy &&
        (r.status === 'saved' || r.status === 'sent_to_admin') &&
        !r.adminDismissedAlert
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function buildStocktakeWhatsAppMessage(
  report: StocktakeReport,
  companyName: string,
  currencySymbol: string
): string {
  const header = [
    `🚨 *تنبيه جرد ومطابقة مخزن — ${companyName}*`,
    `رقم المحضر: *${report.reportNumber}*`,
    `التاريخ: ${report.date}`,
    `الفرع: ${report.branchName} | المخزن: ${report.warehouseName}`,
    `المحاسب الجارد: ${report.createdByName}`,
    `-------------------------`,
    `✅ مطابق: ${report.matchedCount} صنف`,
    `🔴 نواقص: ${report.shortageCount} صنف (${report.totalShortageUnits} وحدة — بقيمة ${formatMoney(report.totalShortageValue, currencySymbol)})`,
    `🔵 زوائد: ${report.surplusCount} صنف (${report.totalSurplusUnits} وحدة — بقيمة ${formatMoney(report.totalSurplusValue, currencySymbol)})`,
    `💰 صافي الفارق المالي: ${report.netVarianceValue >= 0 ? '+' : ''}${formatMoney(report.netVarianceValue, currencySymbol)}`,
  ];

  const diffLines = report.lines.filter((l) => l.status !== 'matched');
  if (diffLines.length > 0) {
    header.push(`-------------------------`, `*تفاصيل الأصناف المتأثرة:*`);
    for (const l of diffLines.slice(0, 20)) {
      const tag = l.status === 'shortage' ? `🔴 ناقص ${l.shortageQty}` : `🔵 زائد ${l.surplusQty}`;
      const note = l.reason ? ` (${l.reason})` : '';
      header.push(`• ${l.itemName}: دفتري ${l.bookQty} | فعلي ${l.actualQty} ${l.unit} — ${tag}${note}`);
    }
    if (diffLines.length > 20) {
      header.push(`... وعدد ${diffLines.length - 20} أصناف أخرى داخل المحضر.`);
    }
  }
  header.push(`-------------------------`, `ملاحظة: لم تُعدّل الكميات الدفترية بانتظار اعتماد مدير النظام.`);
  return header.join('\n');
}
