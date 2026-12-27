import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_WORK_SCHEDULE,
  computeMonthlyAttendanceSummary,
} from './attendanceExpenseStocktake';
import {
  DEFAULT_SUPABASE_PUBLISHABLE_KEY,
  DEFAULT_SUPABASE_URL,
  SYNCABLE_TABLE_NAMES,
  registerOwnerAccountInState,
} from './cloudSyncService';
import {
  buildSmartNumberingFromPreset,
  generateNextSmartCode,
  getDefaultSmartNumbering,
} from './rbacNumbering';
import { formatStockDisplay } from './rules';
import { createSeedState } from './testFixtures';
import { createCleanInitialState } from '../data/seedData';
import { matchUserCredentials } from './backupSyncEngine';
import { getDefaultPermissionsForRole } from './erpHelpers';
import type { AttendanceRecord, EmployeeRecord, InventoryItem, Voucher } from '../types/accounting';

test('Pre-registration clean state & new owner registration defaults to simple_sequential', () => {
  const base = createSeedState();
  const cleanState = {
    ...base,
    customers: [],
    suppliers: [],
    invoices: [],
    vouchers: [],
    items: [],
    users: [],
    settings: {
      ...base.settings,
      hasRegisteredAccount: false,
    },
  };

  assert.equal(Boolean(cleanState.settings.hasRegisteredAccount), false);

  const res = registerOwnerAccountInState({
    state: cleanState,
    fullName: 'صالح الكحلاني',
    countryCode: '+967',
    phone: '777123456',
    email: 'owner@alkahlani-test.com',
    password: 'StrongPassword123',
    storeName: 'شركة الكحلاني الزراعية',
    nowIso: '2026-04-10T08:00:00.000Z',
  });

  assert.equal(res.ok, true);
  if (!res.ok || !res.nextState) return;

  assert.equal(res.nextState.settings.hasRegisteredAccount, true);
  assert.equal(res.nextState.settings.companyName, 'شركة الكحلاني الزراعية');
  assert.equal(res.nextState.settings.numbering?.presetId, 'erp_standard');
  assert.equal(res.nextState.settings.numbering?.globalSequenceAcrossBranches, true);
  assert.equal(res.nextState.customers.length, 0);
  assert.equal(res.nextState.invoices.length, 0);
});

test('39-table SYNCABLE_TABLE_NAMES matches supabase_schema_rls.sql + check_sync_schema_health', () => {
  assert.equal(SYNCABLE_TABLE_NAMES.length, 39);
  assert.equal(DEFAULT_SUPABASE_URL, 'https://ysgiftuthmsztoedqeyy.supabase.co');
  assert.ok(DEFAULT_SUPABASE_PUBLISHABLE_KEY.startsWith('sb_publishable_'));

  const directPath = path.resolve(process.cwd(), 'database/supabase_schema_rls.sql');
  const subdirPath = path.resolve(process.cwd(), 'Al-Kahlani ahmed/database/supabase_schema_rls.sql');
  const sqlPath = fs.existsSync(directPath) ? directPath : subdirPath;
  const sqlContent = fs.readFileSync(sqlPath, 'utf8');

  for (const table of SYNCABLE_TABLE_NAMES) {
    const tablePattern = new RegExp(`CREATE\\s+TABLE\\s+IF\\s+NOT\\s+EXISTS\\s+public\\.${table}\\b`, 'i');
    assert.match(sqlContent, tablePattern, `Missing CREATE TABLE for ${table} in supabase_schema_rls.sql`);
  }

  assert.match(
    sqlContent,
    /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.check_sync_schema_health/i,
    'Missing check_sync_schema_health function in supabase_schema_rls.sql'
  );
});

test('simple_sequential numbering generates clean 1, 2, 3 per branch while getDefaultSmartNumbering stays erp_standard', () => {
  const erpDefault = getDefaultSmartNumbering();
  assert.equal(erpDefault.presetId, 'erp_standard');

  const simpleCfg = buildSmartNumberingFromPreset('simple_sequential');
  assert.equal(simpleCfg.presetId, 'simple_sequential');

  const first = generateNextSmartCode({
    docKey: 'sale',
    config: simpleCfg,
    existingCodes: [],
    dateIso: '2026-04-10',
  });
  const second = generateNextSmartCode({
    docKey: 'sale',
    config: simpleCfg,
    existingCodes: [first],
    dateIso: '2026-04-10',
  });
  const third = generateNextSmartCode({
    docKey: 'sale',
    config: simpleCfg,
    existingCodes: [first, second],
    dateIso: '2026-04-10',
  });

  assert.equal(first, '1');
  assert.equal(second, '2');
  assert.equal(third, '3');

  const c1 = generateNextSmartCode({ docKey: 'customer', config: simpleCfg, existingCodes: [] });
  const c2 = generateNextSmartCode({ docKey: 'customer', config: simpleCfg, existingCodes: [c1] });
  const s1 = generateNextSmartCode({ docKey: 'supplier', config: simpleCfg, existingCodes: [] });
  assert.equal(c1, '1');
  assert.equal(c2, '2');
  assert.equal(s1, '1');
});

test('Clean initial state starts with erp_standard unified numbering and zero default units/groups', () => {
  const init = createCleanInitialState();
  assert.equal(init.settings.numbering?.presetId, 'erp_standard');
  assert.equal(init.settings.numbering?.globalSequenceAcrossBranches, true);
  assert.deepEqual(init.settings.customUnits, []);
  assert.deepEqual(init.settings.customItemGroups, []);
});

test('matchUserCredentials supports login via email, phone, username, and branch name', () => {
  const base = createSeedState();
  const res = registerOwnerAccountInState({
    state: { ...base, users: [], customers: [], invoices: [], vouchers: [], items: [] },
    fullName: 'محمد الكحلاني',
    countryCode: '+967',
    phone: '777555111',
    email: 'branch@alkahlani.com',
    password: 'pass123',
    storeName: 'فرع إب',
  });
  assert.equal(res.ok, true);
  if (!res.ok || !res.nextState) return;

  const byBranchName = matchUserCredentials({
    users: res.nextState.users,
    branches: res.nextState.branches,
    username: 'فرع إب — الفرع الرئيسي',
    password: 'pass123',
  });
  assert.equal(byBranchName.ok, true);

  const byEmail = matchUserCredentials({
    users: res.nextState.users,
    branches: res.nextState.branches,
    username: 'branch@alkahlani.com',
    password: 'pass123',
  });
  assert.equal(byEmail.ok, true);

  const byPhone = matchUserCredentials({
    users: res.nextState.users,
    branches: res.nextState.branches,
    username: '777555111',
    password: 'pass123',
  });
  assert.equal(byPhone.ok, true);

  // Secondary branch login using branch.email or branch.phone via branchAssignments
  const secondaryBranch = {
    ...res.nextState.branches[0],
    id: 'br-sec-test',
    code: '2',
    name: 'فرع عدن',
    email: 'aden-branch@alkahlani.com',
    phone: '733445566',
  };
  const assignedUser = {
    ...res.nextState.users[0],
    role: 'branch_manager' as const,
    branchAssignments: {
      'br-sec-test': {
        branchId: 'br-sec-test',
        role: 'branch_manager' as const,
        permissions: getDefaultPermissionsForRole('branch_manager'),
        isActive: true,
      },
    },
  };
  const bySecondaryBranchEmail = matchUserCredentials({
    users: [assignedUser],
    branches: [...res.nextState.branches, secondaryBranch],
    username: 'aden-branch@alkahlani.com',
    password: 'pass123',
  });
  assert.equal(bySecondaryBranchEmail.ok, true);
  assert.equal(bySecondaryBranchEmail.targetBranchId, 'br-sec-test');

  const bySecondaryBranchPhone = matchUserCredentials({
    users: [assignedUser],
    branches: [...res.nextState.branches, secondaryBranch],
    username: '733445566',
    password: 'pass123',
  });
  assert.equal(bySecondaryBranchPhone.ok, true);
  assert.equal(bySecondaryBranchPhone.targetBranchId, 'br-sec-test');
});

test('Employee daily allowance is earned ONLY on present days, zero on absent days, with 500 YER/hr delay penalty and exceeds-cap flag', () => {
  const employee: EmployeeRecord = {
    id: 'emp-1',
    code: 'EMP-01',
    fullName: 'محمد الموظف',
    jobTitle: 'محاسب مبيعات',
    phone: '777000111',
    branchId: 'br-1',
    baseSalary: 60000,
    allowances: 5000,
    deductions: 0,
    dailyExpenseAllowance: 1500,
    isActive: true,
  };

  const records: AttendanceRecord[] = [
    {
      id: 'att-1',
      employeeId: 'emp-1',
      branchId: 'br-1',
      date: '2026-04-01',
      status: 'present',
      checkInTime: '09:00',
      checkOutTime: '21:00',
      lateMinutes: 60,
      earlyLeaveMinutes: 0,
      permissionMinutes: 0,
      actualWorkedMinutes: 720,
      requiredMinutes: 780,
      overtimeMinutes: 0,
      permissions: [],
      recordedByUserId: 'u-1',
      recordedByName: 'المدير',
      updatedAt: '2026-04-01T21:00:00.000Z',
    },
    {
      id: 'att-2',
      employeeId: 'emp-1',
      branchId: 'br-1',
      date: '2026-04-02',
      status: 'absent',
      lateMinutes: 0,
      earlyLeaveMinutes: 0,
      permissionMinutes: 0,
      actualWorkedMinutes: 0,
      requiredMinutes: 780,
      overtimeMinutes: 0,
      permissions: [],
      recordedByUserId: 'u-1',
      recordedByName: 'المدير',
      updatedAt: '2026-04-02T21:00:00.000Z',
    },
    {
      id: 'att-3',
      employeeId: 'emp-1',
      branchId: 'br-1',
      date: '2026-04-04',
      status: 'present',
      checkInTime: '08:00',
      checkOutTime: '21:00',
      lateMinutes: 0,
      earlyLeaveMinutes: 0,
      permissionMinutes: 0,
      actualWorkedMinutes: 780,
      requiredMinutes: 780,
      overtimeMinutes: 0,
      permissions: [],
      recordedByUserId: 'u-1',
      recordedByName: 'المدير',
      updatedAt: '2026-04-04T21:00:00.000Z',
    },
  ];

  const excessiveVoucher: Voucher = {
    id: 'v-emp-1',
    voucherNumber: '1',
    type: 'salary_payment',
    branchId: 'br-1',
    date: '2026-04-05',
    amount: 75000,
    direction: 'out',
    partyName: 'محمد الموظف',
    recipientName: 'محمد الموظف',
    cashboxId: 'cb-1',
    accountId: 'acc-sal',
    notes: 'سلفة تتجاوز المستحق',
    createdByUserId: 'u-1',
    createdByName: 'المدير',
    createdAt: '2026-04-05T10:00:00.000Z',
  };

  const summary = computeMonthlyAttendanceSummary({
    employee,
    monthIso: '2026-04',
    records,
    holidays: [],
    schedule: DEFAULT_WORK_SCHEDULE,
    todayIso: '2026-04-05',
    hourlyDelayPenalty: 500,
    employeeVouchers: [excessiveVoucher],
  });

  // 2 present days * 1500 YER = 3000 YER (absent day yields 0!)
  assert.equal(summary.presentDays, 2);
  assert.equal(summary.earnedDailyAllowance, 3000);
  // 60 late minutes -> 1 hr * 500 = 500 YER
  assert.equal(summary.delayPenaltyAmount, 500);
  // Withdrawn 75,000 > (60,000 + 5,000 = 65,000; daily expense is separate from salary) -> exceedsPayableCap = true
  assert.equal(summary.exceedsPayableCap, true);

  const customPenaltySummary = computeMonthlyAttendanceSummary({
    employee,
    monthIso: '2026-04',
    records,
    holidays: [],
    schedule: DEFAULT_WORK_SCHEDULE,
    todayIso: '2026-04-05',
    hourlyDelayPenalty: 1000,
    employeeVouchers: [],
  });
  assert.equal(customPenaltySummary.delayPenaltyAmount, 1000);
  assert.equal(customPenaltySummary.exceedsPayableCap, false);
});

test('formatStockDisplay renders smallest, largest, and hierarchy modes accurately', () => {
  const sampleItem: Pick<InventoryItem, 'unit' | 'extraUnits'> = {
    unit: 'حبة',
    extraUnits: [
      { id: 'u-pack', unitName: 'باكت', packFactor: 6, sellPrice: 600 },
      { id: 'u-carton', unitName: 'كرتون', packFactor: 24, sellPrice: 2200 },
    ],
  };

  // 32 حبة = 1 كرتون (24) + 1 باكت (6) + 2 حبة
  assert.equal(formatStockDisplay(32, sampleItem, 'smallest'), '32 حبة');
  assert.equal(formatStockDisplay(32, sampleItem, 'largest'), '1 كرتون + 8 حبة');
  assert.equal(formatStockDisplay(32, sampleItem, 'hierarchy'), '1 كرتون · 1 باكت · 2 حبة');

  // Exact pack multiple (24 حبة = 1 كرتون)
  assert.equal(formatStockDisplay(24, sampleItem, 'largest'), '1 كرتون');
  assert.equal(formatStockDisplay(24, sampleItem, 'hierarchy'), '1 كرتون');

  // Zero and negative values
  assert.equal(formatStockDisplay(0, sampleItem, 'hierarchy'), '0 حبة');
  assert.equal(formatStockDisplay(-8, sampleItem, 'hierarchy'), '-1 باكت · 2 حبة');
});
