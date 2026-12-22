import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFullAlertsCenter,
  computeAlertsTabCounts,
  matchesAlertTab,
  sortAlerts,
} from './alertsCenterEngine';
import { buildOversightAlertsCenter } from './alertsOversightEngine';
import type { AppState, Customer, Invoice, UserAccount } from '../types/accounting';
import { createCleanInitialState } from '../data/seedData';

function makeBaseState(): AppState {
  const s = createCleanInitialState();
  s.branches = [
    {
      id: 'br-1',
      name: 'الفرع الرئيسي',
      code: 'BR1',
      city: 'صنعاء',
      phone: '770000000',
      address: 'صنعاء',
      isMain: true,
      isActive: true,
      createdAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 'br-2',
      name: 'فرع عدن',
      code: 'BR2',
      city: 'عدن',
      phone: '770000002',
      address: 'عدن',
      isMain: false,
      isActive: true,
      createdAt: '2026-01-01T00:00:00Z',
    },
  ];
  s.settings.defaultGraceAlertDays = 30;
  s.settings.currencySymbol = 'ر.ي';
  return s;
}

function makeAdmin(): UserAccount {
  return {
    id: 'u-admin',
    username: 'admin',
    password: 'x',
    passwordHash: 'x',
    fullName: 'المدير العام',
    phone: '770000000',
    role: 'admin',
    branchId: 'br-1',
    isActive: true,
    createdAt: '2026-01-01T00:00:00Z',
  };
}

function makeCollector(): UserAccount {
  return {
    id: 'u-col',
    username: 'col1',
    password: 'x',
    passwordHash: 'x',
    fullName: 'محصّل المجموعة أ',
    phone: '770000001',
    role: 'junior',
    branchId: 'br-1',
    isActive: true,
    allowedCustomerGroupIds: ['grp-a'],
    createdAt: '2026-01-01T00:00:00Z',
  };
}

function makeCustomer(id: string, name: string, branchId: string, groupId = 'grp-a', balance = 5000): Customer {
  return {
    id,
    code: id.toUpperCase(),
    branchId,
    name,
    phone: '770000001',
    regionId: 'reg-1',
    groupId,
    openingBalance: 0,
    balance,
    lastPaymentDate: null,
    createdAt: '2025-01-01T00:00:00Z',
  };
}

function makeOverdueInvoice(id: string, customerId: string, customerName: string, branchId: string, netTotal: number, date: string): Invoice {
  return {
    id,
    invoiceNumber: `INV-${id}`,
    branchId,
    warehouseId: 'wh-1',
    type: 'sale',
    partyId: customerId,
    partyName: customerName,
    paymentMethod: 'credit',
    date,
    lines: [],
    subtotal: netTotal,
    discount: 0,
    netTotal,
    totalCost: 0,
    notes: '',
    createdByUserId: 'u-admin',
    createdByName: 'Admin',
    createdByRole: 'admin',
    createdAt: `${date}T10:00:00Z`,
  };
}

test('alerts center lists every overdue customer independently with zero grouping or truncation', () => {
  const s = makeBaseState();
  const customers: Customer[] = [];
  const invoices: Invoice[] = [];
  for (let i = 1; i <= 8; i++) {
    const c = makeCustomer(`c${i}`, `عميل رقم ${i}`, 'br-1', 'grp-a', 1000 * i);
    customers.push(c);
    invoices.push(makeOverdueInvoice(`i${i}`, c.id, c.name, 'br-1', 1000 * i, '2026-01-01'));
  }
  s.customers = customers;
  s.invoices = invoices;

  const full = buildFullAlertsCenter({
    state: s,
    currentUser: makeAdmin(),
    branchId: 'all',
    todayIso: '2026-04-01',
    symbol: 'ر.ي',
  });
  const overdue = full.filter((a) => a.category === 'overdue_customer');
  assert.equal(overdue.length, 8);
  assert.equal(new Set(overdue.map((a) => a.entityId)).size, 8);

  const legacy = buildOversightAlertsCenter({
    state: s,
    branchId: 'all',
    todayIso: '2026-04-01',
    symbol: 'ر.ي',
    isAdminOrManager: true,
  });
  assert.equal(legacy.filter((a) => a.category === 'overdue_customer').length, 8);
});

test('promise-to-pay moves customer to promised tab; broken promise auto-promotes to critical at top', () => {
  const s = makeBaseState();
  const c1 = makeCustomer('c1', 'العميل الواعد', 'br-1', 'grp-a', 5000);
  const c2 = makeCustomer('c2', 'العميل المُخلِف', 'br-1', 'grp-a', 3000);
  s.customers = [c1, c2];
  s.invoices = [
    makeOverdueInvoice('i1', 'c1', c1.name, 'br-1', 5000, '2026-01-01'),
    makeOverdueInvoice('i2', 'c2', c2.name, 'br-1', 3000, '2026-01-01'),
  ];
  s.alertActions = [
    {
      alertKey: 'overdue_customer:c1',
      category: 'overdue_customer',
      branchId: 'br-1',
      entityId: 'c1',
      entityName: c1.name,
      status: 'promised',
      promiseToPayDate: '2026-04-10',
      promisedAmount: 5000,
    },
    {
      alertKey: 'overdue_customer:c2',
      category: 'overdue_customer',
      branchId: 'br-1',
      entityId: 'c2',
      entityName: c2.name,
      status: 'promised',
      promiseToPayDate: '2026-03-25',
      promisedAmount: 3000,
    },
  ];

  const items = buildFullAlertsCenter({
    state: s,
    currentUser: makeAdmin(),
    branchId: 'all',
    todayIso: '2026-04-01',
    symbol: 'ر.ي',
  });
  const sorted = sortAlerts(items, 'amount_desc');
  assert.equal(sorted[0].entityId, 'c2');
  assert.equal(sorted[0].isBrokenPromise, true);
  assert.equal(sorted[0].severity, 'critical');
  assert.equal(matchesAlertTab(sorted[0], 'urgent_today'), true);

  const promisedItem = items.find((a) => a.entityId === 'c1')!;
  assert.equal(promisedItem.effectiveStatus, 'promised');
  assert.equal(promisedItem.isBrokenPromise, false);
  assert.equal(matchesAlertTab(promisedItem, 'promised'), true);
  assert.equal(matchesAlertTab(promisedItem, 'urgent_today'), false);
});

test('snooze hides item before snoozeUntil and reappears on/after snoozeUntil', () => {
  const s = makeBaseState();
  const c1 = makeCustomer('c1', 'عميل مؤجّل', 'br-1', 'grp-a', 2000);
  s.customers = [c1];
  s.invoices = [makeOverdueInvoice('i1', 'c1', c1.name, 'br-1', 2000, '2026-01-01')];
  s.alertActions = [
    {
      alertKey: 'overdue_customer:c1',
      category: 'overdue_customer',
      branchId: 'br-1',
      entityId: 'c1',
      entityName: c1.name,
      status: 'snoozed',
      snoozeUntil: '2026-04-05',
      resolutionNote: 'بانتظار حوالة',
    },
  ];

  const before = buildFullAlertsCenter({
    state: s,
    currentUser: makeAdmin(),
    branchId: 'all',
    todayIso: '2026-04-01',
    symbol: 'ر.ي',
  });
  assert.equal(before[0].effectiveStatus, 'snoozed');
  assert.equal(computeAlertsTabCounts(before).snoozed, 1);
  assert.equal(computeAlertsTabCounts(before).all, 0);

  const after = buildFullAlertsCenter({
    state: s,
    currentUser: makeAdmin(),
    branchId: 'all',
    todayIso: '2026-04-05',
    symbol: 'ر.ي',
  });
  assert.equal(after[0].effectiveStatus, 'open');
  assert.equal(computeAlertsTabCounts(after).snoozed, 0);
  assert.equal(computeAlertsTabCounts(after).all, 1);
});

test('cashbox shift variance and RBAC isolation block collector from seeing other groups or cashboxes', () => {
  const s = makeBaseState();
  const cA = makeCustomer('ca', 'عميل أ', 'br-1', 'grp-a', 1500);
  const cB = makeCustomer('cb', 'عميل ب', 'br-1', 'grp-b', 2500);
  s.customers = [cA, cB];
  s.invoices = [
    makeOverdueInvoice('ia', 'ca', cA.name, 'br-1', 1500, '2026-01-01'),
    makeOverdueInvoice('ib', 'cb', cB.name, 'br-1', 2500, '2026-01-01'),
  ];
  s.cashboxes = [
    { id: 'cb-1', branchId: 'br-1', name: 'الصندوق الرئيسي', openingBalance: 0, balance: 1000, isPrimary: true },
  ];
  s.dailyShiftClosings = [
    {
      id: 'sc-1',
      branchId: 'br-1',
      cashboxId: 'cb-1',
      shiftNumber: 'SH-1',
      date: '2026-03-31',
      openedByUserId: 'u-admin',
      openedByName: 'Admin',
      closedByName: 'أمين الصندوق',
      openingCash: 1000,
      expectedCash: 1200,
      actualCash: 1000,
      variance: -200,
      status: 'closed',
      createdAt: '2026-03-31T20:00:00Z',
    },
  ];
  s.syncOutbox = [
    {
      id: 'out-1',
      globalId: 'g-1',
      tableName: 'invoices',
      operation: 'INSERT',
      recordId: 'ia',
      payloadJson: '{}',
      userId: 'u-admin',
      branchId: 'br-1',
      createdAt: '2026-03-31T10:00:00Z',
      updatedAt: '2026-03-31T10:00:00Z',
      retryCount: 2,
      lastError: 'انقطع الاتصال',
      status: 'failed',
    },
  ];

  const adminItems = buildFullAlertsCenter({
    state: s,
    currentUser: makeAdmin(),
    branchId: 'all',
    todayIso: '2026-04-01',
    symbol: 'ر.ي',
  });
  assert.equal(adminItems.filter((a) => a.category === 'cashbox_variance').length, 1);
  assert.equal(adminItems.filter((a) => a.category === 'sync_health').length, 1);
  assert.equal(adminItems.filter((a) => a.category === 'overdue_customer').length, 2);

  const collectorItems = buildFullAlertsCenter({
    state: s,
    currentUser: makeCollector(),
    branchId: 'br-1',
    todayIso: '2026-04-01',
    symbol: 'ر.ي',
  });
  assert.equal(collectorItems.filter((a) => a.category === 'cashbox_variance').length, 0);
  assert.equal(collectorItems.filter((a) => a.category === 'sync_health').length, 0);
  assert.deepEqual(
    collectorItems.filter((a) => a.category === 'overdue_customer').map((a) => a.entityId),
    ['ca']
  );
});

test('expiry alerts ignore items expiring in >60 days and report positive days left for <=60 days', () => {
  const s = makeBaseState();
  s.items = [
    {
      id: 'it-far',
      code: '101',
      branchId: 'br-1',
      name: 'مبيد بعيد الصلاحية',
      unit: 'لتر',
      itemType: 'مبيدات',
      costPrice: 1000,
      sellPrice: 1500,
      expiryDate: '2028-09-30',
      reorderLevel: 0,
      specialGroupId: null,
      stockByWarehouse: { 'wh-1': 20 },
      createdAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 'it-soon',
      code: '102',
      branchId: 'br-1',
      name: 'مبيد قريب الانتهاء',
      unit: 'لتر',
      itemType: 'مبيدات',
      costPrice: 1000,
      sellPrice: 1500,
      expiryDate: '2026-05-01',
      reorderLevel: 0,
      specialGroupId: null,
      stockByWarehouse: { 'wh-1': 15 },
      createdAt: '2026-01-01T00:00:00Z',
    },
  ];
  const items = buildFullAlertsCenter({
    state: s,
    currentUser: makeAdmin(),
    branchId: 'all',
    todayIso: '2026-04-01',
    symbol: 'ر.ي',
  }).filter((a) => a.category === 'expiry');

  assert.equal(items.length, 1);
  assert.equal(items[0].entityId, 'it-soon');
  assert.ok(items[0].detail.includes('خلال 30 يوم'));
});

test('branch-scoped alerts center never leaks null-branch global alerts or other branches', () => {
  const s = makeBaseState();
  s.syncOutbox = [
    {
      id: 'out-null',
      globalId: 'g-null',
      tableName: 'settings',
      operation: 'UPDATE',
      recordId: 'set-1',
      payloadJson: '{}',
      userId: 'u-admin',
      branchId: '',
      createdAt: '2026-03-31T10:00:00Z',
      updatedAt: '2026-03-31T10:00:00Z',
      retryCount: 2,
      lastError: 'خطأ عام',
      status: 'failed',
    },
    {
      id: 'out-b2',
      globalId: 'g-b2',
      tableName: 'invoices',
      operation: 'INSERT',
      recordId: 'inv-b2',
      payloadJson: '{}',
      userId: 'u-b2',
      branchId: 'br-2',
      createdAt: '2026-03-31T10:00:00Z',
      updatedAt: '2026-03-31T10:00:00Z',
      retryCount: 2,
      lastError: 'خطأ فرع 2',
      status: 'failed',
    },
  ];
  const branchMgr: UserAccount = {
    ...makeAdmin(),
    id: 'u-mgr1',
    role: 'branch_manager',
    branchId: 'br-1',
  };
  const scoped = buildFullAlertsCenter({
    state: s,
    currentUser: branchMgr,
    branchId: 'br-1',
    todayIso: '2026-04-01',
    symbol: 'ر.ي',
  });
  assert.equal(scoped.length, 0);

  const adminAll = buildFullAlertsCenter({
    state: s,
    currentUser: makeAdmin(),
    branchId: 'all',
    todayIso: '2026-04-01',
    symbol: 'ر.ي',
  });
  assert.equal(adminAll.filter((a) => a.category === 'sync_health').length, 2);
});

