import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanInitialState } from '../data/seedData';
import {
  annotateCustomerImportRows,
  annotateItemImportRows,
  annotateSupplierImportRows,
  decodeCsvBytes,
  detectExcelHeaderRowIndex,
  executeCustomerExcelImportBatch,
  executeItemExcelImportBatch,
  executeSupplierExcelImportBatch,
  isSummaryOrTotalImportRow,
  normalizePhoneForDedupe,
  parseExcelDateToIso,
  parseExcelNumber,
  pickExcelCol,
} from './excelImportEngine';
import { getResolvedNumbering } from './rbacNumbering';

test('normalizePhoneForDedupe handles country codes, Arabic digits, and placeholder dashes safely', () => {
  assert.equal(normalizePhoneForDedupe('+967 777-123-456'), '777123456');
  assert.equal(normalizePhoneForDedupe('00967777123456'), '777123456');
  assert.equal(normalizePhoneForDedupe('٠٧٧٧١٢٣٤٥٦'), '777123456');
  assert.equal(normalizePhoneForDedupe('—'), '');
  assert.equal(normalizePhoneForDedupe(''), '');
});

test('annotateCustomerImportRows & executeCustomerExcelImportBatch auto-create unregistered groups/regions and filter duplicates', () => {
  const state = createCleanInitialState();
  const branchId = state.branches[0].id;
  const branch = state.branches[0];
  const cfg = getResolvedNumbering(state.settings);

  const existingCustomer = {
    ...state.customers[0],
    id: 'cus-existing-1',
    branchId,
    code: '1',
    name: 'أحمد الصالحي',
    phone: '777111222',
  };

  const rows = [
    // Duplicate of existing customer by Arabic normalization (hamza-less) + formatted phone
    {
      name: 'احمد الصالحي',
      phone: '+967 777111222',
      regionName: 'صنعاء',
      groupName: 'مجموعة جديدة لن تضاف للمكرر',
      openingBalance: 1000,
      notes: 'مكرر نظام',
    },
    // New customer with brand new unregistered group & region
    {
      name: 'سعيد محمد الهمداني',
      phone: '770112233',
      regionName: 'تعز الحوبان',
      groupName: 'تجار الجملة الكبار',
      openingBalance: 45000,
      notes: 'عميل جملة',
    },
    // Duplicate of row 2 within same Excel file (by phone)
    {
      name: 'سعيد الهمداني المكرر',
      phone: '0770112233',
      regionName: 'تعز الحوبان',
      groupName: 'تجار الجملة الكبار',
      openingBalance: 1000,
      notes: 'مكرر ملف',
    },
    // Another new customer sharing the new group (with Arabic spelling variation -> resolves same new group!)
    {
      name: 'خالد علي العبسي',
      phone: '—',
      regionName: 'إب',
      groupName: 'تجار الجملة الكبار',
      openingBalance: 0,
      notes: 'بلا هاتف',
    },
    // New customer with a second unregistered group
    {
      name: 'مؤسسة الفلاح الزراعية',
      phone: '—',
      regionName: 'تعز الحوبان',
      groupName: 'مزارع نخبة جديدة',
      openingBalance: 12000,
      notes: 'مجموعة ثانية',
    },
  ];

  const preview = annotateCustomerImportRows({
    rows,
    existingCustomers: [existingCustomer],
    existingGroups: state.customerGroups,
    existingRegions: state.regions,
    branchId,
  });

  assert.equal(preview.uniqueCount, 4);
  assert.equal(preview.duplicateSystemCount, 1);
  assert.equal(preview.duplicateFileCount, 0);
  assert.equal(preview.rows[0].duplicateStatus, 'duplicate_in_system');
  // Row 2 shares phone with row 1 — NOT rejected, gets phoneWarning instead!
  assert.equal(preview.rows[2].duplicateStatus, 'unique');
  assert.equal(preview.rows[2].phoneWarning, true);
  assert.ok(preview.newGroupsToCreate.includes('تجار الجملة الكبار'));
  assert.ok(preview.newGroupsToCreate.includes('مزارع نخبة جديدة'));
  assert.ok(preview.newRegionsToCreate.includes('تعز الحوبان'));

  const batch = executeCustomerExcelImportBatch({
    rows,
    branch,
    branchId,
    branchIndex: 1,
    existingCustomers: [existingCustomer],
    existingGroups: state.customerGroups,
    existingRegions: state.regions,
    accounts: state.accounts,
    existingJournalEntries: state.journalEntries ?? [],
    numberingConfig: cfg,
    currencySymbol: state.settings.currencySymbol,
    todayIso: '2026-05-01',
    nowIso: '2026-05-01T10:00:00.000Z',
    ownerUserId: 'usr-admin',
    actor: { id: 'usr-admin', fullName: 'المدير العام' },
    sourceFileName: 'customers.xlsx',
    preventDuplicates: true,
  });

  assert.equal(batch.skippedDuplicates, 1);
  assert.equal(batch.createdCustomers.length, 4);
  // Two unique brand-new groups created & assigned sequential distinct codes
  assert.equal(batch.createdGroups.length, 2);
  assert.notEqual(batch.createdGroups[0].code, batch.createdGroups[1].code);
  assert.deepEqual(
    batch.createdGroups.map((g) => g.name),
    ['تجار الجملة الكبار', 'مزارع نخبة جديدة']
  );

  // Customers sharing group 'تجار الجملة الكبار' link to the same newly created groupId!
  const grp1 = batch.createdGroups.find((g) => g.name === 'تجار الجملة الكبار')!;
  const grp2 = batch.createdGroups.find((g) => g.name === 'مزارع نخبة جديدة')!;
  assert.equal(batch.createdCustomers[0].groupId, grp1.id);
  assert.equal(batch.createdCustomers[1].groupId, grp1.id);
  assert.equal(batch.createdCustomers[3].groupId, grp2.id);

  // Opening balance records & journal entries created only for non-zero imported rows
  assert.equal(batch.openingBalances.length, 3);
  assert.equal(batch.journalEntries.length, 3);

  // Branch isolation: importing the exact same customer into Branch 2 is NOT flagged as duplicate of Branch 1
  const branch2Preview = annotateCustomerImportRows({
    rows: [{ name: 'أحمد الصالحي', phone: '777111222', regionName: '', groupName: '', openingBalance: 0, notes: '' }],
    existingCustomers: [existingCustomer],
    existingGroups: state.customerGroups,
    existingRegions: state.regions,
    branchId: 'br-branch-2',
  });
  assert.equal(branch2Preview.uniqueCount, 1);
  assert.equal(branch2Preview.duplicateSystemCount, 0);
});

test('supplier & item Excel import engines filter system/file duplicates accurately', () => {
  const state = createCleanInitialState();
  const branchId = state.branches[0].id;
  const branch = state.branches[0];
  const cfg = getResolvedNumbering(state.settings);

  const existingSup = {
    ...state.suppliers[0],
    id: 'sup-1',
    branchId,
    code: '1',
    name: 'شركة النماء الزراعية',
    phone: '771999888',
  };

  const supRows = [
    { name: 'شركه النماء الزراعيه', phone: '—', city: 'صنعاء', openingBalance: 5000, notes: '' },
    { name: 'شركة الخير للمبيدات', phone: '773000111', city: 'إب', openingBalance: 20000, notes: '' },
    { name: 'مورد مكرر هاتف', phone: '+967773000111', city: 'إب', openingBalance: 0, notes: '' },
  ];

  const supPreview = annotateSupplierImportRows({
    rows: supRows,
    existingSuppliers: [existingSup],
    branchId,
  });
  assert.equal(supPreview.uniqueCount, 2);
  assert.equal(supPreview.duplicateSystemCount, 1);
  assert.equal(supPreview.duplicateFileCount, 0);
  assert.equal(supPreview.rows[2].phoneWarning, true);

  const supBatch = executeSupplierExcelImportBatch({
    rows: supRows,
    branch,
    branchId,
    branchIndex: 1,
    existingSuppliers: [existingSup],
    numberingConfig: cfg,
    currencySymbol: 'ر.ي',
    todayIso: '2026-05-01',
    nowIso: '2026-05-01T10:00:00.000Z',
    ownerUserId: 'usr-admin',
    actorName: 'المدير',
    preventDuplicates: true,
  });
  assert.equal(supBatch.createdSuppliers.length, 2);
  assert.equal(supBatch.skippedDuplicates, 1);

  const existingItem = {
    ...state.items[0],
    id: 'itm-1',
    branchId,
    code: '1',
    barcode: '628000111222',
    name: 'مبيد فتاك 1 لتر',
  };
  const itemRows = [
    {
      barcode: '628000111222',
      name: 'اسم مختلف بنفس الباركود',
      itemType: 'مبيدات',
      unit: 'لتر',
      costPrice: 1000,
      sellPrice: 1300,
      openingQty: 10,
      reorderLevel: 3,
      expiryDate: '',
    },
    {
      barcode: '628999000111',
      name: 'سماد يوريا فائق',
      itemType: 'أسمدة متخصصة',
      unit: 'كيس 50 كجم',
      costPrice: 8000,
      sellPrice: 9500,
      openingQty: 25,
      reorderLevel: 5,
      expiryDate: '',
    },
  ];
  const itemPreview = annotateItemImportRows({
    rows: itemRows,
    existingItems: [existingItem],
    existingItemGroups: ['مبيدات'],
    existingUnits: ['لتر'],
    branchId,
  });
  assert.equal(itemPreview.duplicateSystemCount, 1);
  assert.equal(itemPreview.uniqueCount, 1);
  assert.deepEqual(itemPreview.newGroupsToCreate, ['أسمدة متخصصة']);
  assert.deepEqual(itemPreview.newUnitsToCreate, ['كيس 50 كجم']);

  const itemBatch = executeItemExcelImportBatch({
    rows: itemRows,
    branchId,
    targetWarehouseId: state.warehouses[0].id,
    existingItems: [existingItem],
    existingGroups: ['مبيدات'],
    existingUnits: ['لتر'],
    nowIso: '2026-05-01T10:00:00.000Z',
    ownerUserId: 'usr-admin',
    preventDuplicates: true,
  });
  assert.equal(itemBatch.createdItems.length, 1);
  assert.equal(itemBatch.skippedDuplicates, 1);
  assert.deepEqual(itemBatch.addedGroups, ['أسمدة متخصصة']);
  assert.deepEqual(itemBatch.addedUnits, ['كيس 50 كجم']);
});

test('parseExcelNumber handles Arabic digits, Arabic separators, accounting negatives, trailing minus, and dotted currency', () => {
  assert.equal(parseExcelNumber('١٬٥٠٠٫٥٠'), 1500.5);
  assert.equal(parseExcelNumber('(1,500.25)'), -1500.25);
  assert.equal(parseExcelNumber('2,400-'), -2400);
  assert.equal(parseExcelNumber('1,250.5 ر.ي.'), 1250.5);
  assert.equal(parseExcelNumber('٣٠٠ دولار'), 300);
  assert.equal(parseExcelNumber(''), 0);
  assert.equal(parseExcelNumber(4200), 4200);
});

test('parseExcelDateToIso converts Excel serials, DD/MM/YYYY, MM/YYYY, and YYYY/M/D accurately', () => {
  assert.equal(parseExcelDateToIso(46934), '2028-06-30');
  assert.equal(parseExcelDateToIso('46934'), '2028-06-30');
  assert.equal(parseExcelDateToIso('30/06/2028'), '2028-06-30');
  assert.equal(parseExcelDateToIso('2028/6/5'), '2028-06-05');
  assert.equal(parseExcelDateToIso('02/2028'), '2028-02-29'); // leap year
  assert.equal(parseExcelDateToIso('—'), '');
});

test('pickExcelCol, detectExcelHeaderRowIndex, decodeCsvBytes, and isSummaryOrTotalImportRow handle real Arabic exports', () => {
  const row = {
    'أسم العميل': 'مزرعة السعيد',
    'مجموعه': 'تجار الجملة',
    'الرصيد الإفتتاحي': '١٢٬٠٠٠',
  };
  assert.equal(pickExcelCol(row, ['اسم العميل', 'name']), 'مزرعة السعيد');
  assert.equal(pickExcelCol(row, ['المجموعة', 'group']), 'تجار الجملة');
  assert.equal(pickExcelCol(row, ['الرصيد الافتتاحي', 'balance']), '١٢٬٠٠٠');

  const matrix = [
    ['مؤسسة الكحلاني الزراعية'],
    ['تقرير أرصدة العملاء - 2026'],
    ['الكود', 'اسم العميل', 'الهاتف', 'الرصيد الافتتاحي'],
    ['1', 'سالم علي', '777111222', 5000],
  ];
  assert.equal(detectExcelHeaderRowIndex(matrix, ['الكود', 'اسم العميل', 'الهاتف', 'الرصيد الافتتاحي']), 2);

  // UTF-8 BOM decoding
  const bomBytes = new Uint8Array([0xef, 0xbb, 0xbf, ...Buffer.from('الاسم,الهاتف\nمصطفى,777', 'utf8')]);
  assert.equal(decodeCsvBytes(bomBytes.buffer), 'الاسم,الهاتف\nمصطفى,777');

  // Repeated header & summary rejected, short alphanumeric item code accepted
  assert.equal(isSummaryOrTotalImportRow({ name: 'الإجمالي 10 عملاء' }), true);
  assert.equal(isSummaryOrTotalImportRow({ name: 'الإجمالي - مدين' }), true);
  assert.equal(isSummaryOrTotalImportRow({ name: 'الإجمالي-مدين' }), true);
  assert.equal(isSummaryOrTotalImportRow({ name: 'إجمالي - دائن' }), true);
  assert.equal(isSummaryOrTotalImportRow({ name: '\u200Fالإجمالي\u200E - مدين' }), true);
  assert.equal(
    isSummaryOrTotalImportRow({ explicitCode: 'الإجمالي', name: '31 عميل', phone: '29 رقم', requireIdentity: true }),
    true
  );
  assert.equal(isSummaryOrTotalImportRow({ name: 'اسم العميل' }), true);
  assert.equal(isSummaryOrTotalImportRow({ name: 'ناضر علي عبده قاسم', phone: '777123456' }), false);
  assert.equal(isSummaryOrTotalImportRow({ name: 'خليل عبده الحاج', phone: '771999000' }), false);
  assert.equal(isSummaryOrTotalImportRow({ name: 'A1' }), false);
});

test('supplier Excel import creates balanced journal entries and item import supports extraUnits, reorderLevel=0, and inverted min/max swap', () => {
  const state = createCleanInitialState();
  const branchId = state.branches[0].id;
  const branch = state.branches[0];
  const cfg = getResolvedNumbering(state.settings);

  const supBatch = executeSupplierExcelImportBatch({
    rows: [{ name: 'شركة النخبة الزراعية', phone: '775555111', city: 'صنعاء', openingBalance: 35000, notes: '' }],
    branch,
    branchId,
    branchIndex: 1,
    existingSuppliers: [],
    accounts: state.accounts,
    existingJournalEntries: [],
    numberingConfig: cfg,
    currencySymbol: 'ر.ي',
    todayIso: '2026-05-01',
    nowIso: '2026-05-01T10:00:00.000Z',
    ownerUserId: 'usr-admin',
    actorName: 'مصطفى الكحلاني',
    actor: { id: 'usr-admin', fullName: 'مصطفى الكحلاني' },
    preventDuplicates: true,
  });
  assert.equal(supBatch.openingBalances.length, 1);
  assert.equal(supBatch.journalEntries.length, 1);
  const je = supBatch.journalEntries[0];
  const totalDebit = je.lines.reduce((s, l) => s + l.debit, 0);
  const totalCredit = je.lines.reduce((s, l) => s + l.credit, 0);
  assert.equal(totalDebit, totalCredit);
  assert.equal(totalDebit, 35000);

  const itemBatch = executeItemExcelImportBatch({
    rows: [
      {
        barcode: '628111222333',
        name: 'مبيد زراعي ممتاز',
        itemType: 'مبيدات',
        unit: 'لتر',
        costPrice: 1000,
        sellPrice: 1500,
        minSellPrice: 1800, // intentionally inverted
        maxSellPrice: 1300,
        openingQty: 24,
        reorderLevel: 0, // explicit zero must NOT become 5
        expiryDate: '46934',
        secondaryUnitName: 'كرتون',
        secondaryPackFactor: 12,
        secondarySellPrice: 17000,
      },
    ],
    branchId,
    targetWarehouseId: state.warehouses[0].id,
    existingItems: [],
    existingGroups: ['مبيدات'],
    existingUnits: ['لتر'],
    nowIso: '2026-05-01T10:00:00.000Z',
    ownerUserId: 'usr-admin',
  });
  const created = itemBatch.createdItems[0];
  assert.equal(created.reorderLevel, 0);
  assert.equal(created.minSellPrice, 1300);
  assert.equal(created.maxSellPrice, 1800);
  assert.equal(created.expiryDate, '2028-06-30');
  assert.equal(created.extraUnits?.length, 1);
  assert.equal(created.extraUnits?.[0].unitName, 'كرتون');
  assert.equal(created.extraUnits?.[0].packFactor, 12);
  assert.equal(created.extraUnits?.[0].sellPrice, 17000);
  assert.ok(itemBatch.addedUnits.includes('كرتون'));
});

test('NFKC cleans Arabic presentation forms, colliding Excel codes auto-reassign, and cash transfer posts to 1119 (never bank 1102)', async () => {
  const { normalizeArabicText, cleanDisplayArabicText } = await import('./erpHelpers');
  const { buildJournalEntryFromCashTransfer } = await import('./journalEngine');

  assert.equal(cleanDisplayArabicText('ﺍﺑﺮﺍﻫﻴﻢ   ﺍﺣﻤﺪ'), 'ابراهيم احمد');
  assert.equal(normalizeArabicText('ﺍﺑﺮﺍﻫﻴﻢ أَحْمَد'), 'ابراهيم احمد');

  const state = createCleanInitialState();
  const branchId = state.branches[0].id;
  const branch = state.branches[0];
  const cfg = getResolvedNumbering(state.settings);
  const existingCustomer = {
    ...state.customers[0],
    id: 'cus-code-1',
    branchId,
    code: '1',
    name: 'علي محمد',
    phone: '777000111',
  };

  // Same explicit code '1' with completely different name -> MUST import with a new auto-generated code
  const preview = annotateCustomerImportRows({
    rows: [
      {
        explicitCode: '1',
        name: 'ﺍﺑﺮﺍﻫﻴﻢ سعيد',
        phone: '777000222',
        regionName: 'صنعاء',
        groupName: 'عام',
        openingBalance: 0,
        notes: '',
      },
    ],
    existingCustomers: [existingCustomer],
    existingGroups: state.customerGroups,
    existingRegions: state.regions,
    branchId,
  });
  assert.equal(preview.uniqueCount, 1);
  assert.equal(preview.rows[0].duplicateStatus, 'unique');
  assert.equal(preview.rows[0].codeWarning, true);
  assert.equal(preview.rows[0].name, 'ابراهيم سعيد');

  const batch = executeCustomerExcelImportBatch({
    rows: preview.rows,
    branch,
    branchId,
    branchIndex: 1,
    existingCustomers: [existingCustomer],
    existingGroups: state.customerGroups,
    existingRegions: state.regions,
    accounts: state.accounts,
    existingJournalEntries: [],
    numberingConfig: cfg,
    currencySymbol: 'ر.ي',
    todayIso: '2026-05-01',
    nowIso: '2026-05-01T10:00:00.000Z',
    ownerUserId: 'usr-admin',
    actor: { id: 'usr-admin', fullName: 'المدير' },
    preventDuplicates: true,
  });
  assert.equal(batch.createdCustomers.length, 1);
  assert.notEqual(batch.createdCustomers[0].code, '1');

  // Cash transfer between branches must debit inter-branch clearing 1119 (NOT bank 1102 / acc-103)
  const je = buildJournalEntryFromCashTransfer({
    transfer: {
      id: 'tr-test-1',
      transferNumber: 'TR-1',
      fromBranchId: branchId,
      toBranchId: 'br-hodeidah',
      fromCashboxId: 'cb-1',
      toCashboxId: 'cb-2',
      amount: 10000,
      date: '2026-05-01',
      status: 'in_transit',
      createdAt: '2026-05-01T10:00:00.000Z',
      updatedAt: '2026-05-01T10:00:00.000Z',
      createdByName: 'المدير',
      notes: '',
    } as never,
    accounts: state.accounts,
    existingEntries: [],
    actor: { id: 'usr-admin', fullName: 'المدير' },
  });
  assert.ok(je);
  const debitLine = je!.lines.find((l) => l.debit > 0)!;
  assert.equal(debitLine.accountCode, '1119');
  assert.notEqual(debitLine.accountId, 'acc-103');
  assert.notEqual(debitLine.accountCode, '1102');
});


