import test, { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildJournalEntryFromInvoice,
  computeBalanceSheet,
  computeGeneralLedger,
  computeIncomeStatement,
  computeInvoiceLevelArAging,
  computeTrialBalance,
  createBalancedJournalEntry,
} from './journalEngine';
import {
  checkDailyExpenseLimit,
  computeMonthlyAttendanceSummary,
  DEFAULT_WORK_SCHEDULE,
} from './attendanceExpenseStocktake';
import { isAutoBackupDueNow } from './autoFolderBackup';
import {
  hashOwnerPortalPassword,
  verifyOwnerPortalCredentials,
  verifyUnifiedOwnerCredentials,
} from './erpHelpers';
import { hashMasterKey } from './licenseEngine';
import { createSeedState } from './testFixtures';
import type { AttendanceRecord, EmployeeRecord, Voucher } from '../types/accounting';

describe('Enterprise Double-Entry Journal & Financial Statements', () => {
  it('rejects unbalanced or single-sided manual journal entries', () => {
    const seed = createSeedState();
    const actor = { id: 'usr-admin', fullName: 'مدير النظام' };

    const unbalanced = createBalancedJournalEntry({
      branchId: 'br-sanaa',
      date: '2026-12-06',
      existingEntries: [],
      referenceType: 'manual',
      description: 'قيد غير متوازن',
      actor,
      lines: [
        { accountId: 'acc-101', accountCode: '1101', accountName: 'الصندوق', debit: 1000, credit: 0 },
        { accountId: 'acc-401', accountCode: '4101', accountName: 'المبيعات', debit: 0, credit: 900 },
      ],
    });
    assert.equal(unbalanced.ok, false);

    const singleSided = createBalancedJournalEntry({
      branchId: 'br-sanaa',
      date: '2026-12-06',
      existingEntries: [],
      referenceType: 'manual',
      description: 'سطر واحد',
      actor,
      lines: [
        { accountId: 'acc-101', accountCode: '1101', accountName: 'الصندوق', debit: 500, credit: 0 },
      ],
    });
    assert.equal(singleSided.ok, false);

    const valid = createBalancedJournalEntry({
      branchId: 'br-sanaa',
      date: '2026-12-06',
      existingEntries: seed.journalEntries || [],
      referenceType: 'manual',
      description: 'إثبات رأس مال إضافي',
      actor,
      lines: [
        { accountId: 'acc-101', accountCode: '1101', accountName: 'الصندوق', debit: 50000, credit: 0 },
        { accountId: 'acc-301', accountCode: '3101', accountName: 'رأس المال', debit: 0, credit: 50000 },
      ],
    });
    assert.equal(valid.ok, true);
    if (valid.ok) {
      assert.equal(valid.entry.isBalanced, true);
      assert.equal(valid.entry.totalDebit, 50000);
      assert.equal(valid.entry.totalCredit, 50000);
    }
  });

  it('builds balanced journal entries from cash and credit sales with COGS and reconciles GL, TB, IS, Balance Sheet & AR Aging', () => {
    const seed = createSeedState();
    const actor = { id: 'usr-admin', fullName: 'مدير النظام' };
    const saleInv = seed.invoices.find((i) => i.type === 'sale')!;
    const generated = buildJournalEntryFromInvoice({
      invoice: {
        ...saleInv,
        id: 'inv-test-credit-1',
        invoiceNumber: 'INV-TEST-001',
        paymentMethod: 'credit',
        netTotal: 12000,
        totalCost: 8000,
        date: '2026-12-05',
      },
      accounts: seed.accounts,
      existingEntries: [],
      actor,
    });
    assert.ok(generated);
    assert.equal(generated!.isBalanced, true);
    assert.equal(generated!.totalDebit, 20000);
    assert.equal(generated!.totalCredit, 20000);

    const tb = computeTrialBalance({
      accounts: seed.accounts,
      entries: [generated!],
      branchId: 'all',
    });
    assert.equal(tb.isBalanced, true);
    assert.equal(tb.totalPeriodDebit, 20000);
    assert.equal(tb.totalPeriodCredit, 20000);

    const arAcc = seed.accounts.find((a) => a.id === 'acc-102') || {
      id: 'acc-102',
      branchId: 'all',
      code: '1103',
      name: 'ذمم العملاء',
      category: 'asset' as const,
      balance: 0,
      parentId: 'acc-100',
    };
    const gl = computeGeneralLedger({
      entries: [generated!],
      account: arAcc,
      branchId: 'all',
    });
    assert.equal(gl.rows.length, 1);
    assert.equal(gl.closingBalance, 12000);

    const inc = computeIncomeStatement({
      entries: seed.journalEntries || [],
      accounts: seed.accounts,
      invoices: seed.invoices,
      vouchers: seed.vouchers,
      branchId: 'all',
    });
    assert.equal(inc.grossProfit, Number((inc.netSalesRevenue - inc.costOfGoodsSold).toFixed(2)));

    const bs = computeBalanceSheet({
      state: seed,
      branchId: 'all',
    });
    assert.equal(
      bs.balanceDifference,
      Number((bs.assets.totalAssets - bs.totalLiabilitiesAndEquity).toFixed(2))
    );
    assert.equal(bs.isBalanced, Math.abs(bs.balanceDifference) <= 0.05);

    const aging = computeInvoiceLevelArAging({
      customers: seed.customers,
      invoices: seed.invoices,
      vouchers: seed.vouchers,
      asOfDate: '2026-12-06',
    });
    assert.ok(aging.length > 0);
    for (const row of aging) {
      const bucketSum = Number(
        (
          row.currentNotYetDue +
          row.bucket1to30 +
          row.bucket31to60 +
          row.bucket61to90 +
          row.bucket90Plus
        ).toFixed(2)
      );
      assert.equal(bucketSum, row.totalBalance);
    }
  });
});

describe('Branch Governance & Daily Expense Limit Enforcement', () => {
  it('blocks branch non-admin over-limit expenses while permitting within-limit and admin override', () => {
    const seed = createSeedState();
    const branch = { ...seed.branches[0], dailyExpenseLimit: 5000 };
    const vouchers: Voucher[] = [
      {
        id: 'v-exp-1',
        voucherNumber: 'VCH-01',
        type: 'general_expense',
        date: '2026-12-06',
        branchId: branch.id,
        cashboxId: 'cb-sanaa',
        accountId: 'acc-501',
        direction: 'out',
        amount: 3500,
        notes: 'مواصلات',
        createdByUserId: 'usr-2',
        createdByName: 'محاسب',
        createdAt: '2026-12-06T09:00:00Z',
      },
    ];

    const within = checkDailyExpenseLimit({
      branch,
      vouchers,
      dateIso: '2026-12-06',
      newAmount: 1500,
      isAdmin: false,
    });
    assert.equal(within.exceedsLimit, false);
    assert.equal(within.blocked, false);

    const overNonAdmin = checkDailyExpenseLimit({
      branch,
      vouchers,
      dateIso: '2026-12-06',
      newAmount: 2000,
      isAdmin: false,
    });
    assert.equal(overNonAdmin.exceedsLimit, true);
    assert.equal(overNonAdmin.blocked, true);

    const overAdmin = checkDailyExpenseLimit({
      branch,
      vouchers,
      dateIso: '2026-12-06',
      newAmount: 2000,
      isAdmin: true,
    });
    assert.equal(overAdmin.exceedsLimit, true);
    assert.equal(overAdmin.blocked, false);
  });
});

describe('Dual Employee Payroll & Attendance Calculations', () => {
  it('adds daily allowance only for present days, deducts delay penalties at 500/hr and excess withdrawals, and flags cap overflow', () => {
    const emp: EmployeeRecord = {
      id: 'emp-dual-1',
      branchId: 'br-sanaa',
      code: 'E-90',
      fullName: 'يوسف الحرازي',
      jobTitle: 'محاسب فرع',
      phone: '777000111',
      baseSalary: 100000,
      dailyExpenseAllowance: 3000,
      allowances: 0,
      deductions: 0,
      isActive: true,
    };

    const records: AttendanceRecord[] = [
      {
        id: 'att-1',
        branchId: 'br-sanaa',
        employeeId: emp.id,
        date: '2026-12-01',
        status: 'present',
        checkInTime: '09:00',
        checkOutTime: '21:00',
        permissions: [],
        requiredMinutes: 13 * 60,
        actualWorkedMinutes: 12 * 60,
        lateMinutes: 60, // 1 hour late = 500 YER deduction
        permissionMinutes: 0,
        earlyLeaveMinutes: 0,
        overtimeMinutes: 0,
        recordedByUserId: 'usr-admin',
        recordedByName: 'مدير الفرع',
        updatedAt: '2026-12-01T21:00:00Z',
      },
      {
        id: 'att-2',
        branchId: 'br-sanaa',
        employeeId: emp.id,
        date: '2026-12-02',
        status: 'present',
        checkInTime: '08:00',
        checkOutTime: '21:00',
        permissions: [],
        requiredMinutes: 13 * 60,
        actualWorkedMinutes: 13 * 60,
        lateMinutes: 0,
        permissionMinutes: 0,
        earlyLeaveMinutes: 0,
        overtimeMinutes: 0,
        recordedByUserId: 'usr-admin',
        recordedByName: 'مدير الفرع',
        updatedAt: '2026-12-02T21:00:00Z',
      },
    ];

    // 2 present days * 3000 = 6000 earned daily allowance; employee withdrew 8000 => 2000 excess deducted
    const vouchers: Voucher[] = [
      {
        id: 'v-emp-exp-1',
        voucherNumber: 'VCH-E-1',
        type: 'general_expense',
        date: '2026-12-02',
        branchId: 'br-sanaa',
        cashboxId: 'cb-sanaa',
        accountId: 'acc-501',
        direction: 'out',
        partyName: emp.fullName,
        amount: 8000,
        notes: 'مصروف يومي مسحوب',
        createdByUserId: 'usr-admin',
        createdByName: 'مدير النظام',
        createdAt: '2026-12-02T15:00:00Z',
      },
    ];

    const summary = computeMonthlyAttendanceSummary({
      employee: emp,
      monthIso: '2026-12',
      records,
      holidays: [],
      schedule: DEFAULT_WORK_SCHEDULE,
      todayIso: '2026-12-02',
      hourlyDelayPenalty: 500,
      employeeVouchers: vouchers,
    });

    assert.equal(summary.presentDays, 2);
    assert.equal(summary.earnedDailyAllowance, 6000);
    assert.equal(summary.delayPenaltyAmount, 500);
    assert.equal(summary.excessDailyExpenseDeduction, 2000);
    // Total entitlement = 100000 + 6000 - 500 = 105500; minus 8000 already paid from cashbox = 97500 remaining (no double-pay)
    assert.equal(summary.netPayableBalance, 100000 + 6000 - 500 - 8000);
    assert.equal(summary.exceedsPayableCap, false);

    // Over-withdrawal exceeding baseSalary + earnedDailyAllowance triggers exceedsPayableCap
    const hugeAdvance: Voucher = {
      ...vouchers[0],
      id: 'v-emp-adv-2',
      type: 'salary_payment',
      amount: 120000,
    };
    const overCap = computeMonthlyAttendanceSummary({
      employee: emp,
      monthIso: '2026-12',
      records,
      holidays: [],
      schedule: DEFAULT_WORK_SCHEDULE,
      todayIso: '2026-12-02',
      hourlyDelayPenalty: 500,
      employeeVouchers: [vouchers[0], hugeAdvance],
    });
    assert.equal(overCap.exceedsPayableCap, true);
  });
});

describe('Daily 10:00 PM Auto Folder Backup Scheduler', () => {
  it('triggers only at or after scheduled HH:MM and skips once already backed up today', () => {
    const before10 = new Date(2026, 11, 6, 21, 59, 0);
    assert.equal(
      isAutoBackupDueNow({
        now: before10,
        scheduledTimeHHMM: '22:00',
        todayIso: '2026-12-06',
        lastBackupDate: '2026-12-05',
      }),
      false
    );

    const at10 = new Date(2026, 11, 6, 22, 0, 0);
    assert.equal(
      isAutoBackupDueNow({
        now: at10,
        scheduledTimeHHMM: '22:00',
        todayIso: '2026-12-06',
        lastBackupDate: '2026-12-05',
      }),
      true
    );

    const alreadyDone = new Date(2026, 11, 6, 22, 30, 0);
    assert.equal(
      isAutoBackupDueNow({
        now: alreadyDone,
        scheduledTimeHHMM: '22:00',
        todayIso: '2026-12-06',
        lastBackupDate: '2026-12-06',
      }),
      false
    );

    const customAt2315 = new Date(2026, 11, 6, 23, 15, 0);
    assert.equal(
      isAutoBackupDueNow({
        now: customAt2315,
        scheduledTimeHHMM: '23:15',
        todayIso: '2026-12-06',
      }),
      true
    );
  });
});

test('Unified Developer Portal Verification uses SHA-256 hashes without plaintext secrets', () => {
  const testPass = 'demo-secure-pass-987';
  const testKey = 'ALK-MASTER-TEST-KEY';
  const passHash = hashOwnerPortalPassword(testPass);
  const keyHash = hashMasterKey(testKey);

  const okEmail = verifyOwnerPortalCredentials({
    username: 'mstfyahmed737@gmail.com',
    password: testPass,
    activationKey: testKey,
    expectedUsername: 'مصطفى احمد سيف عبده',
    expectedPhone: '737216610',
    expectedEmail: 'mstfyahmed737@gmail.com',
    expectedPasswordHash: passHash,
    expectedActivationKeyHash: keyHash,
  });
  assert.equal(okEmail.ok, true);

  const okPhone = verifyUnifiedOwnerCredentials({
    identifier: '737216610',
    password: testPass,
    activationKey: testKey,
    expectedUsername: 'مصطفى احمد سيف عبده',
    expectedPhone: '737216610',
    expectedEmail: 'mstfyahmed737@gmail.com',
    expectedPasswordHash: passHash,
    expectedActivationKeyHash: keyHash,
  });
  assert.equal(okPhone.ok, true);

  const badPass = verifyUnifiedOwnerCredentials({
    identifier: 'mstfyahmed737@gmail.com',
    password: 'wrong-password',
    expectedPasswordHash: passHash,
    expectedActivationKeyHash: keyHash,
  });
  assert.equal(badPass.ok, false);
});
