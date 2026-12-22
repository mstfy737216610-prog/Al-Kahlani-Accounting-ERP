import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_WORK_SCHEDULE,
  WORKER_EXPENSE_CATEGORY_ID,
  WORKER_EXPENSE_CATEGORY_NAME,
  computeDailyExpenseCapForStatus,
  computeMonthlyAttendanceSummary,
  computeWorkerDailyExpenseOverdraw,
  recalculateAttendanceMetrics,
} from './attendanceExpenseStocktake';
import {
  ensureEssentialChartOfAccounts,
  resolveWorkerExpensesAccount,
} from './journalEngine';
import type { AttendanceRecord, EmployeeRecord, Voucher } from '../types/accounting';

const SAMPLE_EMP: EmployeeRecord = {
  id: 'emp-w1',
  code: 'EMP-W1',
  fullName: 'مصطفى الكحلاني',
  jobTitle: 'موظف مبيعات',
  branchId: 'br-1',
  phone: '770000000',
  baseSalary: 60000,
  allowances: 0,
  deductions: 0,
  dailyExpenseAllowance: 1000,
  isActive: true,
};

describe('Worker Expenses & Attendance Rules (08:00-17:00, Half-Day 12:00, Overdraw)', () => {
  it('uses 08:00 to 17:00 with 12:00 half-day cutoff and 9h default schedule', () => {
    assert.equal(DEFAULT_WORK_SCHEDULE.startTime, '08:00');
    assert.equal(DEFAULT_WORK_SCHEDULE.endTime, '17:00');
    assert.equal(DEFAULT_WORK_SCHEDULE.halfDayCutoffTime, '12:00');
    assert.equal(DEFAULT_WORK_SCHEDULE.requiredDailyHours, 9);
    assert.equal(DEFAULT_WORK_SCHEDULE.countFirstLateHourAsGrace, false);
  });

  it('auto-classifies arrival at/after 12:00 as half_day with zero hourly late minutes', () => {
    const res = recalculateAttendanceMetrics({
      checkInTime: '12:00',
      checkOutTime: '17:00',
      permissions: [],
      schedule: DEFAULT_WORK_SCHEDULE,
      isHoliday: false,
    });
    assert.equal(res.status, 'half_day');
    assert.equal(res.lateMinutes, 0);
  });

  it('supports optional first late hour grace toggle when enabled', () => {
    const withGrace = recalculateAttendanceMetrics({
      checkInTime: '10:30',
      checkOutTime: '17:00',
      permissions: [],
      schedule: { ...DEFAULT_WORK_SCHEDULE, graceMinutes: 0, countFirstLateHourAsGrace: true },
      isHoliday: false,
    });
    assert.equal(withGrace.status, 'present');
    assert.equal(withGrace.lateMinutes, 90);

    const withoutGrace = recalculateAttendanceMetrics({
      checkInTime: '10:30',
      checkOutTime: '17:00',
      permissions: [],
      schedule: { ...DEFAULT_WORK_SCHEDULE, graceMinutes: 0, countFirstLateHourAsGrace: false },
      isHoliday: false,
    });
    assert.equal(withoutGrace.status, 'present');
    assert.equal(withoutGrace.lateMinutes, 150);
  });

  it('computes daily expense cap accurately per attendance status', () => {
    assert.equal(computeDailyExpenseCapForStatus(1000, 'present'), 1000);
    assert.equal(computeDailyExpenseCapForStatus(1000, 'half_day'), 500);
    assert.equal(computeDailyExpenseCapForStatus(1000, 'absent'), 0);
  });

  it('computes worker daily expense overdraw cleanly', () => {
    const res = computeWorkerDailyExpenseOverdraw({
      dailyCap: 500,
      projectedPaidTotal: 750,
    });
    assert.equal(res.exceedsCap, true);
    assert.equal(res.overdrawAmount, 250);

    const within = computeWorkerDailyExpenseOverdraw({
      dailyCap: 500,
      projectedPaidTotal: 450,
    });
    assert.equal(within.exceedsCap, false);
    assert.equal(within.overdrawAmount, 0);
  });

  it('keeps within-cap worker expenses separate from base salary, deducts half_day as 0.5 day, and distinguishes approved vs rejected/pending overdraw', () => {
    // 2026-05-03 (Sun), 2026-05-04 (Mon), 2026-05-05 (Tue), 2026-05-06 (Wed) — non-Friday workdays!
    const records: AttendanceRecord[] = [
      {
        id: 'att-1',
        employeeId: SAMPLE_EMP.id,
        branchId: 'br-1',
        date: '2026-05-03',
        status: 'present',
        checkInTime: '08:00',
        checkOutTime: '17:00',
        lateMinutes: 0,
        permissionMinutes: 0,
        earlyLeaveMinutes: 0,
        overtimeMinutes: 0,
        actualWorkedMinutes: 540,
        requiredMinutes: 540,
        permissions: [],
        dailyExpenseCapAmount: 1000,
        dailyExpenseOverdrawAmount: 0,
        recordedByUserId: 'u1',
        recordedByName: 'admin',
        updatedAt: '2026-05-03T08:00:00Z',
      },
      {
        id: 'att-2',
        employeeId: SAMPLE_EMP.id,
        branchId: 'br-1',
        date: '2026-05-04',
        status: 'half_day',
        checkInTime: '12:15',
        lateMinutes: 0,
        permissionMinutes: 0,
        earlyLeaveMinutes: 0,
        overtimeMinutes: 0,
        actualWorkedMinutes: 270,
        requiredMinutes: 540,
        permissions: [],
        dailyExpenseCapAmount: 500,
        dailyExpenseOverdrawAmount: 300,
        dailyExpenseOverdrawStatus: 'approved_company',
        dailyExpenseOverdrawApprovedByName: 'المدير العام',
        recordedByUserId: 'u1',
        recordedByName: 'admin',
        updatedAt: '2026-05-04T12:15:00Z',
      },
      {
        id: 'att-3',
        employeeId: SAMPLE_EMP.id,
        branchId: 'br-1',
        date: '2026-05-05',
        status: 'present',
        checkInTime: '08:00',
        checkOutTime: '17:00',
        lateMinutes: 0,
        permissionMinutes: 0,
        earlyLeaveMinutes: 0,
        overtimeMinutes: 0,
        actualWorkedMinutes: 540,
        requiredMinutes: 540,
        permissions: [],
        dailyExpenseCapAmount: 1000,
        dailyExpenseOverdrawAmount: 400,
        dailyExpenseOverdrawStatus: 'rejected_deduct_salary',
        recordedByUserId: 'u1',
        recordedByName: 'admin',
        updatedAt: '2026-05-05T08:00:00Z',
      },
      {
        id: 'att-4',
        employeeId: SAMPLE_EMP.id,
        branchId: 'br-1',
        date: '2026-05-06',
        status: 'present',
        checkInTime: '08:00',
        checkOutTime: '17:00',
        lateMinutes: 0,
        permissionMinutes: 0,
        earlyLeaveMinutes: 0,
        overtimeMinutes: 0,
        actualWorkedMinutes: 540,
        requiredMinutes: 540,
        permissions: [],
        dailyExpenseCapAmount: 1000,
        dailyExpenseOverdrawAmount: 250,
        dailyExpenseOverdrawStatus: 'pending',
        recordedByUserId: 'u1',
        recordedByName: 'admin',
        updatedAt: '2026-05-06T08:00:00Z',
      },
    ];

    const vouchers: Voucher[] = [
      { id: 'v1', voucherNumber: 'V-1', type: 'general_expense', branchId: 'br-1', cashboxId: 'cb-1', accountId: 'acc-509', direction: 'out', date: '2026-05-03', amount: 1000, partyId: SAMPLE_EMP.id, expenseCategoryId: WORKER_EXPENSE_CATEGORY_ID, expenseCategoryName: WORKER_EXPENSE_CATEGORY_NAME, notes: 'خرج', createdByUserId: 'u1', createdByName: 'admin', createdAt: '2026-05-03T10:00:00Z' },
      { id: 'v2', voucherNumber: 'V-2', type: 'general_expense', branchId: 'br-1', cashboxId: 'cb-1', accountId: 'acc-509', direction: 'out', date: '2026-05-04', amount: 800, partyId: SAMPLE_EMP.id, expenseCategoryId: WORKER_EXPENSE_CATEGORY_ID, expenseCategoryName: WORKER_EXPENSE_CATEGORY_NAME, notes: 'خرج', createdByUserId: 'u1', createdByName: 'admin', createdAt: '2026-05-04T10:00:00Z' },
      { id: 'v3', voucherNumber: 'V-3', type: 'general_expense', branchId: 'br-1', cashboxId: 'cb-1', accountId: 'acc-509', direction: 'out', date: '2026-05-05', amount: 1400, partyId: SAMPLE_EMP.id, expenseCategoryId: WORKER_EXPENSE_CATEGORY_ID, expenseCategoryName: WORKER_EXPENSE_CATEGORY_NAME, notes: 'خرج', createdByUserId: 'u1', createdByName: 'admin', createdAt: '2026-05-05T10:00:00Z' },
      { id: 'v4', voucherNumber: 'V-4', type: 'general_expense', branchId: 'br-1', cashboxId: 'cb-1', accountId: 'acc-509', direction: 'out', date: '2026-05-06', amount: 1250, partyId: SAMPLE_EMP.id, expenseCategoryId: WORKER_EXPENSE_CATEGORY_ID, expenseCategoryName: WORKER_EXPENSE_CATEGORY_NAME, notes: 'خرج', createdByUserId: 'u1', createdByName: 'admin', createdAt: '2026-05-06T10:00:00Z' },
    ];

    const summary = computeMonthlyAttendanceSummary({
      employee: SAMPLE_EMP,
      monthIso: '2026-05',
      records,
      holidays: [],
      schedule: DEFAULT_WORK_SCHEDULE,
      todayIso: '2026-05-06',
      hourlyDelayPenalty: 500,
      employeeVouchers: vouchers,
    });

    assert.equal(summary.presentDays, 3);
    assert.equal(summary.halfDays, 1);
    assert.equal(summary.halfDayDeductionAmount, 1153.85); // (60000 / 26 working days) * 0.5
    assert.equal(summary.paidWorkerExpenseFromCashbox, 4450);
    assert.equal(summary.approvedCompanyOverdrawTotal, 300);
    assert.equal(summary.rejectedSalaryOverdrawTotal, 400);
    assert.equal(summary.pendingOverdrawTotal, 250);
    assert.equal(summary.excessDailyExpenseDeduction, 650); // 400 rejected + 250 pending
    const expectedNet =
      Math.round(
        (SAMPLE_EMP.baseSalary +
          summary.earnedDailyAllowance -
          summary.halfDayDeductionAmount -
          summary.absenceDeductionAmount -
          summary.delayPenaltyAmount -
          summary.excessDailyExpenseDeduction) *
          100
      ) / 100;
    assert.equal(summary.netPayableBalance, expectedNet);
  });

  it('provisions and resolves خرجيات عمال (acc-509) account automatically', () => {
    const accounts = ensureEssentialChartOfAccounts([]);
    const acc = resolveWorkerExpensesAccount(accounts, 'br-1');
    assert.ok(acc, 'expected خرجيات عمال account to be provisioned');
    assert.equal(acc?.id, 'acc-509');
    assert.equal(acc?.name, 'خرجيات عمال');
    assert.equal(acc?.code, '5206');
  });
});
