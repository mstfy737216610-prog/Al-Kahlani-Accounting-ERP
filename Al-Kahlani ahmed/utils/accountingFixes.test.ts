import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeedState } from './testFixtures';
import { computeCustomerAgingAndOverdue } from './customerAgingEngine';
import { buildScopedCustomerStatement } from './reportBuilders';
import { isSummaryOrTotalImportRow } from './excelImportEngine';
import {
  buildJournalEntryFromVoucher,
  computeBalanceSheet,
  createBalancedJournalEntry,
} from './journalEngine';
import {
  computeAccountSubtreeBalance,
  buildPaymentReceiptMessage,
  hashPasswordPbkdf2,
  verifyPasswordPbkdf2,
} from './erpHelpers';
import { validateAccountSaveGuard } from './coaGuardService';
import { buildSingleItemTraceReport } from './inventoryUnitsService';
import {
  filterCustomersForUser,
  filterInvoicesForUser,
  filterVouchersForUser,
} from './rbacNumbering';
import { sanitizeStateForStorage } from './backupSyncEngine';
import { validateUpsertRowAgainstSchema } from './cloudSyncService';
import type { Account, Customer, Invoice, Voucher, WarehouseEntry } from '../types/accounting';

const TODAY = '2026-12-19';

function makeCustomer(overrides: Partial<Customer> = {}): Customer {
  return {
    id: 'cus-test',
    code: '101',
    branchId: 'br-sanaa',
    name: 'عميل اختبار',
    phone: '777000111',
    regionId: 'reg-1',
    groupId: 'grp-1',
    openingBalance: 0,
    balance: 0,
    paymentTermsDays: 30,
    lastPaymentDate: null,
    createdAt: '2026-01-01T08:00:00Z',
    ...overrides,
  };
}

function makeInvoice(overrides: Partial<Invoice> = {}): Invoice {
  return {
    id: 'inv-test',
    invoiceNumber: 'SL-001',
    type: 'sale',
    branchId: 'br-sanaa',
    warehouseId: 'wh-sanaa',
    date: TODAY,
    partyId: 'cus-test',
    partyName: 'عميل اختبار',
    paymentMethod: 'credit',
    lines: [],
    subtotal: 10000,
    discount: 0,
    netTotal: 10000,
    totalCost: 6000,
    status: 'posted',
    createdByUserId: 'usr-admin',
    createdByName: 'المدير',
    createdByRole: 'admin',
    createdAt: `${TODAY}T09:00:00Z`,
    ...overrides,
  };
}

function makeVoucher(overrides: Partial<Voucher> = {}): Voucher {
  return {
    id: 'vch-test',
    voucherNumber: 'RV-001',
    type: 'receipt_customer',
    direction: 'in',
    branchId: 'br-sanaa',
    date: TODAY,
    cashboxId: 'cb-sanaa',
    accountId: 'acc-102',
    partyId: 'cus-test',
    partyName: 'عميل اختبار',
    amount: 500,
    notes: 'دفعة',
    status: 'posted',
    createdByUserId: 'usr-admin',
    createdByName: 'المدير',
    createdAt: `${TODAY}T10:00:00Z`,
    ...overrides,
  };
}

test('(a) customer bought today on credit is current (not overdue)', () => {
  const c = makeCustomer({ balance: 15000 });
  const inv = makeInvoice({ netTotal: 15000, subtotal: 15000, date: TODAY });
  const res = computeCustomerAgingAndOverdue({
    customers: [c],
    invoices: [inv],
    vouchers: [],
    asOfDate: TODAY,
    defaultGraceDays: 30,
  });
  const row = res.rows[0];
  assert.ok(row);
  assert.equal(row.ledgerBalance, 15000);
  assert.equal(row.currentNotYetDue, 15000);
  assert.equal(row.overdueAmount, 0);
  assert.equal(row.daysOverdue, 0);
  assert.equal(row.isOverdue, false);
});

test('(b) overdue customer paying token amount does NOT reset overdue days', () => {
  const c = makeCustomer({ balance: 19500, lastPaymentDate: TODAY });
  // 60 days old invoice with 30-day credit terms => 30 days past due
  const inv = makeInvoice({
    id: 'inv-old',
    invoiceNumber: 'SL-OLD',
    date: '2026-10-20',
    dueDate: '2026-11-19',
    netTotal: 20000,
    subtotal: 20000,
  });
  const tinyPayment = makeVoucher({ amount: 500, date: TODAY });
  const res = computeCustomerAgingAndOverdue({
    customers: [c],
    invoices: [inv],
    vouchers: [tinyPayment],
    asOfDate: TODAY,
    defaultGraceDays: 30,
  });
  const row = res.rows[0];
  assert.ok(row);
  assert.equal(row.ledgerBalance, 19500);
  assert.equal(row.isOverdue, true);
  assert.equal(row.daysOverdue, 30);
  assert.equal(row.overdueAmount, 19500);
  assert.equal(row.oldestOpenInvoiceNumber, 'SL-OLD');
});

test('(c) customer with opening balance and no movements appears opening-first in statement', () => {
  const c = makeCustomer({ openingBalance: 45000, balance: 45000 });
  const stmt = buildScopedCustomerStatement({
    customer: c,
    invoices: [],
    vouchers: [],
    journalEntries: [],
    branches: [],
    scopeBranchId: 'all',
    symbol: 'ر.ي',
  });
  assert.equal(stmt.openingBalance, 45000);
  assert.equal(stmt.closingBalance, 45000);
  assert.ok(stmt.rows.length >= 1);
  assert.equal(stmt.rows[0].balanceAfter, 45000);
  assert.match(stmt.rows[0].notes, /افتتاحي/);
});

test('(d) cancelled or draft credit invoice is excluded from aging and statement', () => {
  const c = makeCustomer({ balance: 0 });
  const cancelledInv = makeInvoice({
    id: 'inv-cancel',
    date: '2026-09-01',
    dueDate: '2026-10-01',
    netTotal: 50000,
    status: 'cancelled',
  });
  const draftInv = makeInvoice({
    id: 'inv-draft',
    date: '2026-09-01',
    dueDate: '2026-10-01',
    netTotal: 25000,
    status: 'draft',
  });
  const aging = computeCustomerAgingAndOverdue({
    customers: [c],
    invoices: [cancelledInv, draftInv],
    vouchers: [],
    asOfDate: TODAY,
  });
  assert.equal(aging.rows.length, 0);
  const stmt = buildScopedCustomerStatement({
    customer: c,
    invoices: [cancelledInv, draftInv],
    vouchers: [],
    journalEntries: [],
    branches: [],
    scopeBranchId: 'all',
    symbol: 'ر.ي',
  });
  assert.equal(stmt.closingBalance, 0);
});

test('(e) sales return reduces open credit invoice debt accurately', () => {
  const c = makeCustomer({ balance: 7000 });
  const inv = makeInvoice({
    id: 'inv-orig',
    date: '2026-10-01',
    dueDate: '2026-10-31',
    netTotal: 10000,
    subtotal: 10000,
  });
  const ret = makeInvoice({
    id: 'inv-ret',
    invoiceNumber: 'SR-001',
    type: 'sale_return',
    date: '2026-10-15',
    linkedInvoiceId: 'inv-orig',
    netTotal: 3000,
    subtotal: 3000,
  });
  const aging = computeCustomerAgingAndOverdue({
    customers: [c],
    invoices: [inv, ret],
    vouchers: [],
    asOfDate: TODAY,
  });
  assert.equal(aging.rows[0].ledgerBalance, 7000);
  assert.equal(aging.rows[0].overdueAmount, 7000);
});

test('(f) quick receipt voucher posts Dr Cashbox / Cr AR (not Cash->Cash) and rejects group accounts', () => {
  const state = createSeedState();
  const receipt = makeVoucher({
    id: 'vch-qr',
    type: 'receipt_customer',
    amount: 5000,
    cashboxId: state.cashboxes[0].id,
    accountId: 'acc-102',
  });
  const je = buildJournalEntryFromVoucher({
    voucher: receipt,
    accounts: state.accounts,
    existingEntries: [],
    actor: { id: 'usr-1', fullName: 'المحاسب' },
    cashboxes: state.cashboxes,
  });
  assert.ok(je);
  const debitLine = je.lines.find((l) => l.debit > 0);
  const creditLine = je.lines.find((l) => l.credit > 0);
  assert.ok(debitLine && creditLine);
  assert.notEqual(debitLine.accountId, creditLine.accountId);
  assert.equal(creditLine.accountId, 'acc-102');

  const groupAcc: Account = {
    id: 'acc-grp',
    code: '1100',
    name: 'أصول متداولة',
    category: 'asset',
    balance: 0,
    parentId: null,
    branchId: null,
    isGroup: true,
  };
  const rejected = createBalancedJournalEntry({
    branchId: 'br-sanaa',
    date: TODAY,
    existingEntries: [],
    accounts: [...state.accounts, groupAcc],
    referenceType: 'manual',
    referenceId: 'm-1',
    referenceNumber: 'JE-1',
    description: 'قيد مرفوض على حساب رئيسي',
    lines: [
      { accountId: 'acc-grp', accountCode: '1100', accountName: 'أصول متداولة', debit: 100, credit: 0 },
      { accountId: 'acc-102', accountCode: '1103', accountName: 'العملاء', debit: 0, credit: 100 },
    ],
    actor: { id: 'usr-1', fullName: 'المحاسب' },
  });
  assert.equal(rejected.ok, false);
});

test('(g) user scoped to a customer group only sees matching customers, invoices, and vouchers', () => {
  const state = createSeedState();
  const c1 = makeCustomer({ id: 'c1', groupId: 'grp-A', branchId: 'br-sanaa' });
  const c2 = makeCustomer({ id: 'c2', groupId: 'grp-B', branchId: 'br-sanaa' });
  const inv1 = makeInvoice({ id: 'i1', partyId: 'c1', branchId: 'br-sanaa' });
  const inv2 = makeInvoice({ id: 'i2', partyId: 'c2', branchId: 'br-sanaa' });
  const v1 = makeVoucher({ id: 'v1', partyId: 'c1', branchId: 'br-sanaa' });
  const v2 = makeVoucher({ id: 'v2', partyId: 'c2', branchId: 'br-sanaa' });

  const scopedUser = {
    ...state.users[0],
    role: 'trusted' as const,
    branchId: 'br-sanaa',
    allowedCustomerGroupIds: ['grp-A'],
  };

  assert.deepEqual(
    filterCustomersForUser([c1, c2], scopedUser).map((c) => c.id),
    ['c1']
  );
  assert.deepEqual(
    filterInvoicesForUser([inv1, inv2], [c1, c2], scopedUser).map((i) => i.id),
    ['i1']
  );
  assert.deepEqual(
    filterVouchersForUser([v1, v2], [c1, c2], scopedUser).map((v) => v.id),
    ['v1']
  );
});

test('Excel summary rows, COA cycles, honest Balance Sheet, unit trace, PBKDF2, JWT stripping, and sync schema guard', async () => {
  // 1. Excel summary row filter
  assert.equal(isSummaryOrTotalImportRow({ name: 'الإجمالي العام', explicitCode: '' }), true);
  assert.equal(isSummaryOrTotalImportRow({ name: 'مجموع الفواتير', explicitCode: 'TOTAL' }), true);
  assert.equal(isSummaryOrTotalImportRow({ name: 'مؤسسة النور الزراعية', explicitCode: '101' }), false);

  // 2. COA circular reference & subtree cycle guard
  const cyclic: Account[] = [
    { id: 'a1', code: '100', name: 'A', category: 'asset', balance: 10, parentId: 'a2', branchId: null },
    { id: 'a2', code: '101', name: 'B', category: 'asset', balance: 20, parentId: 'a1', branchId: null },
  ];
  assert.equal(computeAccountSubtreeBalance('a1', cyclic), 30);
  const guard = validateAccountSaveGuard({
    accounts: cyclic,
    code: '101',
    name: 'Dup',
    category: 'asset',
    parentId: 'a2',
    branchId: null,
  });
  assert.equal(guard.ok, false);

  // 3. Honest Balance Sheet reports actual gap instead of fake plug
  const seed = createSeedState();
  const bs = computeBalanceSheet({ state: seed, branchId: 'all' });
  assert.equal(bs.balanceDifference, Number((bs.assets.totalAssets - bs.totalLiabilitiesAndEquity).toFixed(2)));

  // 4. Item trace converts units to baseQty, includes outbound warehouseEntries, excludes cancelled invoices
  const item = {
    ...seed.items[0],
    id: 'itm-trace',
    unit: 'حبة',
    extraUnits: [{ id: 'eu-1', unitName: 'كرتون', packFactor: 12, sellPrice: 12000 }],
  };
  const invSale = makeInvoice({
    id: 'inv-t1',
    type: 'sale',
    status: 'posted',
    lines: [
      {
        id: 'l1',
        itemId: 'itm-trace',
        itemName: item.name,
        unit: 'كرتون',
        unitName: 'كرتون',
        packFactor: 12,
        quantity: 2,
        unitPrice: 12000,
        costPrice: 8000,
        lineTotal: 24000,
        isSpecial: false,
        specialGroupId: null,
      },
    ],
  });
  const invCancelled = makeInvoice({
    ...invSale,
    id: 'inv-t2',
    status: 'cancelled',
  });
  const dmgEntry: WarehouseEntry = {
    id: 'we-dmg',
    entryNumber: 'DMG-1',
    kind: 'damage_disposal',
    status: 'posted',
    date: TODAY,
    sourceName: 'المخزن الرئيسي',
    targetBranchId: 'br-sanaa',
    targetWarehouseId: 'wh-sanaa',
    lines: [
      {
        id: 'wl1',
        itemId: 'itm-trace',
        itemCode: item.code,
        itemName: item.name,
        unit: 'حبة',
        itemType: item.itemType,
        quantity: 5,
        unitCost: 600,
        sellPrice: 1000,
        lineTotal: 3000,
      },
    ],
    totalQuantity: 5,
    totalValue: 3000,
    createdByUserId: 'usr-1',
    createdByName: 'الأمين',
    createdAt: `${TODAY}T11:00:00Z`,
  };
  const trace = buildSingleItemTraceReport({
    item,
    invoices: [invSale, invCancelled],
    warehouseEntries: [dmgEntry],
    stockTransfers: [],
    branches: seed.branches,
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  assert.equal(trace.totalOut, 29); // 2*12 + 5 = 29 base units; cancelled invoice excluded
  assert.equal(trace.rows.length, 2);

  // 5. Visual message hides customer name by default
  const receiptMsg = buildPaymentReceiptMessage({
    customerName: 'سري للغاية',
    amount: 1000,
    remainingBalance: 500,
    docNo: 'RV-1',
    date: TODAY,
    companyName: 'الشركة',
    branchName: 'الفرع',
    branchPhone: '777',
    symbol: 'ر.ي',
  });
  assert.equal(receiptMsg.includes('سري للغاية'), false);

  // 6. PBKDF2 salted password hashing & verification
  const hash = await hashPasswordPbkdf2('MyStrongPass#2026');
  assert.ok(hash.includes('pbkdf2'));
  assert.equal(await verifyPasswordPbkdf2('MyStrongPass#2026', hash), true);
  assert.equal(await verifyPasswordPbkdf2('WrongPass', hash), false);

  // 7. sanitizeStateForStorage strips JWT access/refresh tokens
  const dirty = {
    ...seed,
    settings: {
      ...seed.settings,
      syncConfig: {
        ...(seed.settings.syncConfig || {}),
        supabaseAccessToken: 'secret-jwt',
        supabaseRefreshToken: 'secret-refresh',
      },
    },
  };
  const sanitized = sanitizeStateForStorage(dirty as typeof seed);
  assert.equal(sanitized.settings.syncConfig?.supabaseAccessToken, undefined);
  assert.equal(sanitized.settings.syncConfig?.supabaseRefreshToken, undefined);

  // 8. Cloud sync schema validator filters unknown columns and fills non-null defaults for accounts
  const cleanedAcc = validateUpsertRowAgainstSchema('accounts', {
    id: 'acc-x',
    global_id: '',
    tenant_id: 't1',
    user_id: 'u1',
    branch_id: 'br-1',
    code: '',
    name: '',
    category: null,
    balance: 'NaN',
    unknown_extra_col: 'drop-me',
  });
  assert.equal('unknown_extra_col' in cleanedAcc, false);
  assert.match(String(cleanedAcc.global_id), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.notEqual(cleanedAcc.global_id, 'acc-x');
  assert.equal(cleanedAcc.balance, 0);
  assert.equal(cleanedAcc.category, 'asset');
});
