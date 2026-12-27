import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGlobalCatalogItemsForBranch,
} from './masterCatalogService';
import {
  generateNextSmartCode,
  getDefaultSmartNumbering,
  renumberInvoicesAfterDelete,
  renumberVouchersAfterDelete,
} from './rbacNumbering';
import {
  buildJournalEntryFromVoucher,
  buildJournalEntryNumber,
  buildYearEndClosingJournalEntry,
  computeYearEndClosingPreview,
  renumberJournalEntriesAfterDelete,
} from './journalEngine';
import { executeItemExcelImportBatch } from './excelImportEngine';
import { isCloudSyncAllowedForSubscriber } from './licenseEngine';
import { createCleanInitialState } from '../data/seedData';
import type { Branch, InventoryItem, Invoice, JournalEntry, Voucher } from '../types/accounting';

const BR1: Branch = {
  id: 'br-1',
  code: 'BR-01',
  name: 'الفرع الرئيسي',
  city: 'صنعاء',
  address: 'صنعاء - شارع تعز',
  phone: '777000111',
  isMain: true,
  isActive: true,
  createdAt: '2026-01-01T00:00:00Z',
};

const BR2: Branch = {
  id: 'br-2',
  code: 'BR-02',
  name: 'فرع عدن',
  city: 'عدن',
  address: 'عدن - المنصورة',
  phone: '777000222',
  isMain: false,
  isActive: true,
  createdAt: '2026-01-01T00:00:00Z',
};

test('buildGlobalCatalogItemsForBranch shows ALL item names across branches while strictly hiding other branches stock from non-admin users', () => {
  const items: InventoryItem[] = [
    {
      id: 'itm-1',
      globalId: 'g-1',
      code: '101',
      branchId: 'br-1',
      name: 'مبيد زراعي صنف أ',
      unit: 'لتر',
      itemType: 'مبيدات',
      costPrice: 1000,
      sellPrice: 1500,
      reorderLevel: 5,
      specialGroupId: null,
      stockByWarehouse: { 'wh-1': 42 },
      createdAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 'itm-2',
      globalId: 'g-2',
      code: '102',
      branchId: 'br-2',
      name: 'سماد ورقي صنف ب',
      unit: 'كيس',
      itemType: 'أسمدة',
      costPrice: 2000,
      sellPrice: 2800,
      reorderLevel: 3,
      specialGroupId: null,
      stockByWarehouse: { 'wh-2': 99 },
      createdAt: '2026-01-02T00:00:00Z',
    },
  ];

  // Branch 1 user sees BOTH names, keeps br-1 stock (42), and sees ZERO stock for br-2 item!
  const scopedForBr1 = buildGlobalCatalogItemsForBranch({
    items,
    branchId: 'br-1',
    branchWarehouseIds: new Set(['wh-1']),
    role: 'branch_manager',
  });
  assert.equal(scopedForBr1.length, 2);
  const localItem = scopedForBr1.find((i) => i.globalId === 'g-1');
  const otherItem = scopedForBr1.find((i) => i.globalId === 'g-2');
  assert.equal(localItem?.stockByWarehouse['wh-1'], 42);
  assert.deepEqual(otherItem?.stockByWarehouse, {});

  // Admin still sees full stock of both branches
  const scopedForAdmin = buildGlobalCatalogItemsForBranch({
    items,
    branchId: 'br-1',
    branchWarehouseIds: new Set(['wh-1']),
    role: 'admin',
  });
  assert.equal(scopedForAdmin.find((i) => i.globalId === 'g-2')?.stockByWarehouse['wh-2'], 99);
});

test('renumberInvoicesAfterDelete re-sequences unsynced unlocked invoices and protects synced/locked ones', () => {
  const cfg = getDefaultSmartNumbering();
  cfg.sale = { ...cfg.sale, includeBranchCode: true, yearFormat: 'YYYY', padLength: 4, startAt: 1 };

  const inv1: Invoice = {
    id: 'i1', invoiceNumber: 'INV-01-2026-0001', type: 'sale', branchId: 'br-1',
    date: '2026-01-10', partyId: 'c1', partyName: 'عميل 1', warehouseId: 'wh-1',
    paymentMethod: 'credit', lines: [], subtotal: 100, discount: 0, netTotal: 100,
    totalCost: 60, notes: '', createdByUserId: 'u1', createdByName: 'موظف', createdByRole: 'trusted',
    isSynced: true, createdAt: '2026-01-10T08:00:00Z',
  };
  const inv2: Invoice = { ...inv1, id: 'i2', invoiceNumber: 'INV-01-2026-0002', date: '2026-03-01', isSynced: false, createdAt: '2026-03-01T08:00:00Z' };
  const inv3: Invoice = { ...inv1, id: 'i3', invoiceNumber: 'INV-01-2026-0003', date: '2026-03-02', isSynced: false, createdAt: '2026-03-02T08:00:00Z' };
  const inv4: Invoice = { ...inv1, id: 'i4', invoiceNumber: 'INV-01-2026-0004', date: '2026-03-03', isSynced: false, createdAt: '2026-03-03T08:00:00Z' };

  const jes = [
    { referenceType: 'invoice', referenceId: 'i3', referenceNumber: 'INV-01-2026-0003', description: 'فاتورة INV-01-2026-0003' },
    { referenceType: 'invoice', referenceId: 'i4', referenceNumber: 'INV-01-2026-0004', description: 'فاتورة INV-01-2026-0004' },
  ];
  const leds = [
    { branchId: 'br-1', referenceNumber: 'INV-01-2026-0003' },
    { branchId: 'br-1', referenceNumber: 'INV-01-2026-0004' },
  ];

  const res = renumberInvoicesAfterDelete({
    invoices: [inv1, inv2, inv3, inv4],
    deletedInvoice: inv2,
    config: cfg,
    branch: BR1,
    branchIndex: 1,
    lockedUntilDate: '2026-01-31',
    journalEntries: jes,
    productLedger: leds,
  });

  assert.equal(res.invoices.length, 3);
  assert.equal(res.invoices.find((i) => i.id === 'i1')?.invoiceNumber, 'INV-01-2026-0001'); // synced/locked untouched!
  assert.equal(res.invoices.find((i) => i.id === 'i3')?.invoiceNumber, 'INV-01-2026-0002');
  assert.equal(res.invoices.find((i) => i.id === 'i4')?.invoiceNumber, 'INV-01-2026-0003');
  assert.equal(res.journalEntries[0].referenceNumber, 'INV-01-2026-0002');
  assert.equal(res.productLedger[1].referenceNumber, 'INV-01-2026-0003');
  assert.equal(res.renumberedCount, 2);
});

test('renumberVouchersAfterDelete re-sequences unsynced vouchers without touching synced ones', () => {
  const cfg = getDefaultSmartNumbering();
  cfg.receipt_customer = { ...cfg.receipt_customer, includeBranchCode: true, yearFormat: 'YYYY', padLength: 4, startAt: 1 };

  const v1: Voucher = {
    id: 'v1', voucherNumber: 'RV-01-2026-0001', type: 'receipt_customer', direction: 'in',
    branchId: 'br-1', date: '2026-02-01', amount: 500, cashboxId: 'cb-1', accountId: 'acc-102', partyId: 'c1',
    partyName: 'عميل', notes: '', createdByUserId: 'u1', createdByName: 'موظف',
    isSynced: false, createdAt: '2026-02-01T08:00:00Z',
  };
  const v2: Voucher = { ...v1, id: 'v2', voucherNumber: 'RV-01-2026-0002', date: '2026-02-02', createdAt: '2026-02-02T08:00:00Z' };
  const v3: Voucher = { ...v1, id: 'v3', voucherNumber: 'RV-01-2026-0003', date: '2026-02-03', createdAt: '2026-02-03T08:00:00Z' };

  const res = renumberVouchersAfterDelete({
    vouchers: [v1, v2, v3],
    deletedVoucher: v1,
    config: cfg,
    branch: BR1,
    branchIndex: 1,
    journalEntries: [{ referenceType: 'voucher', referenceId: 'v3', referenceNumber: 'RV-01-2026-0003', description: 'سند RV-01-2026-0003' }],
  });

  assert.equal(res.vouchers.find((v) => v.id === 'v2')?.voucherNumber, 'RV-01-2026-0001');
  assert.equal(res.vouchers.find((v) => v.id === 'v3')?.voucherNumber, 'RV-01-2026-0002');
  assert.equal(res.journalEntries[0].referenceNumber, 'RV-01-2026-0002');
});

test('buildJournalEntryFromVoucher uses customer linked sub-account before generic acc-102', () => {
  const base = createCleanInitialState();
  const customAr = {
    id: 'acc-102-c99',
    code: '110301',
    name: 'ذمة عميل خاص',
    category: 'asset' as const,
    parentId: 'acc-102',
    balance: 0,
    isGlobal: false,
    branchId: 'br-1',
    isActive: true,
    linkedCustomerId: 'c-99',
  };
  const voucher: Voucher = {
    id: 'v-99', voucherNumber: 'RV-99', type: 'receipt_customer', direction: 'in',
    branchId: 'br-1', date: '2026-05-01', amount: 1200, cashboxId: base.cashboxes[0].id,
    partyId: 'c-99', partyName: 'عميل خاص', accountId: 'acc-102', notes: 'سداد',
    createdByUserId: 'u1', createdByName: 'موظف', createdAt: '2026-05-01T10:00:00Z',
  };
  const je = buildJournalEntryFromVoucher({
    voucher,
    accounts: [...base.accounts, customAr],
    existingEntries: [],
    actor: { id: 'u1', fullName: 'موظف' },
    cashboxes: base.cashboxes,
    customers: [{
      id: 'c-99', code: 'C99', branchId: 'br-1', name: 'عميل خاص', phone: '',
      regionId: '', groupId: '', openingBalance: 0, balance: 1200, creditLimit: 0,
      accountId: 'acc-102-c99', lastPaymentDate: '', notes: '', createdAt: '2026-01-01T00:00:00Z',
    }],
  });
  assert.ok(je);
  const creditLine = je.lines.find((l) => l.credit > 0);
  assert.equal(creditLine?.accountId, 'acc-102-c99');
  assert.equal(creditLine?.credit, 1200);
});

test('buildYearEndClosingJournalEntry ONLY closes revenue & expense into acc-302 without touching customers/suppliers/cashboxes/assets/liabilities/capital', () => {
  const state = createCleanInitialState();
  const branchId = state.branches[0].id;
  state.journalEntries = [
    {
      id: 'je-rev', branchId, entryNumber: 'JE-1', date: '2026-06-01',
      referenceType: 'invoice', referenceId: 'inv-1', referenceNumber: 'INV-1',
      description: 'مبيعات',
      lines: [
        { id: 'l1', accountId: 'acc-102', accountCode: '1103', accountName: 'ذمم العملاء', debit: 10000, credit: 0 },
        { id: 'l2', accountId: 'acc-401', accountCode: '4101', accountName: 'إيرادات المبيعات', debit: 0, credit: 10000 },
      ],
      totalDebit: 10000, totalCredit: 10000, isBalanced: true,
      createdByUserId: 'u1', createdByName: 'موظف', createdAt: '2026-06-01T00:00:00Z',
    },
    {
      id: 'je-exp', branchId, entryNumber: 'JE-2', date: '2026-06-15',
      referenceType: 'voucher', referenceId: 'v-1', referenceNumber: 'EXP-1',
      description: 'رواتب',
      lines: [
        { id: 'l3', accountId: 'acc-501', accountCode: '5101', accountName: 'رواتب', debit: 3500, credit: 0 },
        { id: 'l4', accountId: 'acc-101-main', accountCode: '110101', accountName: 'الصندوق الرئيسي', debit: 0, credit: 3500 },
      ],
      totalDebit: 3500, totalCredit: 3500, isBalanced: true,
      createdByUserId: 'u1', createdByName: 'موظف', createdAt: '2026-06-15T00:00:00Z',
    },
  ];

  const preview = computeYearEndClosingPreview({ state, closingDate: '2026-12-31', branchId });
  assert.equal(preview.totalRevenue, 10000);
  assert.equal(preview.totalExpense, 3500);
  assert.equal(preview.netIncome, 6500);
  assert.equal(preview.untouchedGuarantee.assetsKept, true);

  const built = buildYearEndClosingJournalEntry({
    state, closingDate: '2026-12-31', branchId, actor: { id: 'admin', fullName: 'المدير العام' },
  });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  assert.equal(built.entry.isBalanced, true);
  assert.equal(built.entry.totalDebit, 10000);
  assert.equal(built.entry.totalCredit, 10000);

  // Verify NO customer/supplier/cashbox/asset/liability/capital account appears in closing entry lines!
  const closedIds = new Set(built.entry.lines.map((l) => l.accountId));
  assert.equal(closedIds.has('acc-102'), false);
  assert.equal(closedIds.has('acc-101-main'), false);
  assert.equal(closedIds.has('acc-201'), false);
  assert.equal(closedIds.has('acc-301'), false);
  assert.equal(closedIds.has('acc-302'), true); // Retained earnings receives net profit!
  const retainedLine = built.entry.lines.find((l) => l.accountId === 'acc-302');
  assert.equal(retainedLine?.credit, 6500);
});

test('executeItemExcelImportBatch creates productLedger, openingBalances, and balanced GL journal entry for openingQty > 0', () => {
  const base = createCleanInitialState();
  const batch = executeItemExcelImportBatch({
    rows: [
      {
        barcode: '628001',
        name: 'مبيد تجريبي افتتاحي',
        itemType: 'مبيدات',
        unit: 'لتر',
        costPrice: 1500,
        sellPrice: 2000,
        openingQty: 20,
        reorderLevel: 5,
        expiryDate: '',
      },
    ],
    branchId: 'br-1',
    targetWarehouseId: 'wh-1',
    targetWarehouseName: 'المخزن الرئيسي',
    existingItems: [],
    existingGroups: [],
    existingUnits: [],
    accounts: base.accounts,
    existingJournalEntries: [],
    todayIso: '2026-04-01',
    nowIso: '2026-04-01T10:00:00Z',
    ownerUserId: 'u-owner',
    sourceFileName: 'test.xlsx',
  });

  assert.equal(batch.createdItems.length, 1);
  assert.equal(batch.productLedgerEntries.length, 1);
  assert.equal(batch.productLedgerEntries[0].movementType, 'adjustment');
  assert.equal(batch.productLedgerEntries[0].qtyIn, 20);
  assert.equal(batch.openingBalances.length, 1);
  assert.equal(batch.openingBalances[0].amount, 30000);
  assert.equal(batch.journalEntries.length, 1);
  assert.equal(batch.journalEntries[0].isBalanced, true);
  assert.equal(batch.journalEntries[0].totalDebit, 30000);
  assert.equal(batch.journalEntries[0].totalCredit, 30000);
});

test('isCloudSyncAllowedForSubscriber enables branch sync immediately when cloud_and_drive subscription is server-confirmed', () => {
  const denied = isCloudSyncAllowedForSubscriber({
    subscriptionMode: 'drive_only',
    serverSubscriptionConfirmed: false,
    currentDeviceFingerprint: 'branch-device-xyz',
    todayIso: '2026-12-26',
  });
  assert.equal(denied.allowed, false);

  const allowed = isCloudSyncAllowedForSubscriber({
    subscriptionMode: 'cloud_and_drive',
    serverSubscriptionConfirmed: true,
    currentDeviceFingerprint: 'branch-device-xyz',
    todayIso: '2026-12-26',
  });
  assert.equal(allowed.allowed, true);
});

test('generateNextSmartCode maintains a unified enterprise sequence across branches with branch code stamped', () => {
  const cfg = getDefaultSmartNumbering();
  assert.equal(cfg.globalSequenceAcrossBranches, true);

  const first = generateNextSmartCode({
    docKey: 'sale',
    config: cfg,
    existingCodes: [],
    branch: BR1,
    branchIndex: 1,
    dateIso: '2026-12-26',
  });
  assert.equal(first, 'INV-01-2026-00001');

  const secondFromBranch2 = generateNextSmartCode({
    docKey: 'sale',
    config: cfg,
    existingCodes: [first],
    branch: BR2,
    branchIndex: 2,
    dateIso: '2026-12-26',
  });
  assert.equal(secondFromBranch2, 'INV-02-2026-00002');
});

test('Unified enterprise numbering and delete renumbering work across branches for invoices, vouchers, and journal entries', () => {
  const cfg = getDefaultSmartNumbering();
  cfg.sale = { ...cfg.sale, includeBranchCode: true, yearFormat: 'YYYY', padLength: 5, startAt: 1 };
  cfg.receipt_customer = { ...cfg.receipt_customer, includeBranchCode: true, yearFormat: 'YYYY', padLength: 5, startAt: 1 };

  // 1) Cross-branch invoices renumber while keeping each branch code stamp
  const inv1: Invoice = {
    id: 'ci1', invoiceNumber: 'INV-01-2026-00001', type: 'sale', branchId: BR1.id,
    date: '2026-04-01', partyId: 'c1', partyName: 'عميل 1', warehouseId: 'wh-1',
    paymentMethod: 'credit', lines: [], subtotal: 100, discount: 0, netTotal: 100,
    totalCost: 60, notes: '', createdByUserId: 'u1', createdByName: 'موظف', createdByRole: 'trusted',
    isSynced: false, createdAt: '2026-04-01T08:00:00Z',
  };
  const inv2: Invoice = {
    ...inv1, id: 'ci2', branchId: BR2.id, invoiceNumber: 'INV-02-2026-00002',
    date: '2026-04-02', createdAt: '2026-04-02T08:00:00Z',
  };
  const inv3: Invoice = {
    ...inv1, id: 'ci3', branchId: BR1.id, invoiceNumber: 'INV-01-2026-00003',
    date: '2026-04-03', createdAt: '2026-04-03T08:00:00Z',
  };
  const invRen = renumberInvoicesAfterDelete({
    invoices: [inv1, inv2, inv3],
    deletedInvoice: inv1,
    config: cfg,
    branch: BR1,
    branches: [BR1, BR2],
    branchIndex: 1,
    productLedger: [{ branchId: BR2.id, referenceNumber: 'INV-02-2026-00002' }],
  });
  assert.equal(invRen.invoices.find((i) => i.id === 'ci2')?.invoiceNumber, 'INV-02-2026-00001');
  assert.equal(invRen.invoices.find((i) => i.id === 'ci3')?.invoiceNumber, 'INV-01-2026-00002');
  assert.equal(invRen.productLedger[0].referenceNumber, 'INV-02-2026-00001');

  // 2) Cross-branch vouchers renumber while keeping each branch code stamp
  const v1: Voucher = {
    id: 'cv1', voucherNumber: 'RV-01-2026-00001', type: 'receipt_customer', direction: 'in',
    branchId: BR1.id, date: '2026-04-01', amount: 100, cashboxId: 'cb-1', accountId: 'acc-102',
    partyId: 'c1', partyName: 'عميل', notes: '', createdByUserId: 'u1', createdByName: 'موظف',
    isSynced: false, createdAt: '2026-04-01T08:00:00Z',
  };
  const v2: Voucher = {
    ...v1, id: 'cv2', branchId: BR2.id, voucherNumber: 'RV-02-2026-00002',
    date: '2026-04-02', createdAt: '2026-04-02T08:00:00Z',
  };
  const vRen = renumberVouchersAfterDelete({
    vouchers: [v1, v2],
    deletedVoucher: v1,
    config: cfg,
    branch: BR1,
    branches: [BR1, BR2],
    branchIndex: 1,
  });
  assert.equal(vRen.vouchers.find((v) => v.id === 'cv2')?.voucherNumber, 'RV-02-2026-00001');

  // 3) Cross-branch journal entry numbering & renumbering
  const jeNo1 = buildJournalEntryNumber([], '2026-04-01', 'B1');
  assert.equal(jeNo1, 'JE-B1-2026-00001');
  const jeBase: JournalEntry = {
    id: 'j1', branchId: BR1.id, entryNumber: jeNo1, date: '2026-04-01',
    referenceType: 'invoice', referenceId: 'ci1', referenceNumber: 'INV-01-2026-00001',
    description: 'قيد 1', lines: [], totalDebit: 0, totalCredit: 0, isBalanced: true,
    createdByUserId: 'u1', createdByName: 'موظف', syncFlag: 0, createdAt: '2026-04-01T08:00:00Z',
  };
  const jeNo2 = buildJournalEntryNumber([jeBase], '2026-04-02', 'B2');
  assert.equal(jeNo2, 'JE-B2-2026-00002');

  const je2: JournalEntry = {
    ...jeBase, id: 'j2', branchId: BR2.id, entryNumber: jeNo2, date: '2026-04-02',
    createdAt: '2026-04-02T08:00:00Z',
  };
  const jeRen = renumberJournalEntriesAfterDelete({
    entries: [je2],
    targetYear: '2026',
    branchPrefixById: { [BR1.id]: 'B1', [BR2.id]: 'B2' },
  });
  assert.equal(jeRen.entries[0].entryNumber, 'JE-B2-2026-00001');
});


