import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAccountSubtreeBalance,
  computeCashboxAlerts,
  computeFieldChanges,
  filterRegionCustomers,
  getEffectivePermissions,
} from './erpHelpers';
import type { Account, Branch, Cashbox, Customer, UserAccount } from '../types/accounting';

describe('erpHelpers — Permissions, Alerts, Diffs, Regions, Accounts', () => {
  it('computes effective permissions with strict branch isolation by default', () => {
    const junior: UserAccount = {
      id: 'u1',
      username: 'j',
      password: '1',
      fullName: 'Junior',
      role: 'junior',
      branchId: 'b1',
      phone: '0500000000',
      createdAt: '2026-01-01',
      isActive: true,
      permissions: { canEdit: true },
    };
    const eff = getEffectivePermissions(junior);
    assert.equal(eff.canCreate, true);
    assert.equal(eff.canEdit, true);
    assert.equal(eff.canDelete, false);
    assert.equal(eff.canViewAllBranches, false);

    const admin: UserAccount = { ...junior, role: 'admin', permissions: { canDelete: false } };
    assert.equal(getEffectivePermissions(admin).canDelete, true);
    assert.equal(getEffectivePermissions(admin).canViewAllBranches, true);
  });

  it('detects cashbox deficit, unclosed daily, and unclosed monthly alerts', () => {
    const branches: Branch[] = [
      { id: 'br-1', code: 'B1', name: 'الفرع الرئيسي', isActive: true, city: 'صنعاء', phone: '123' } as Branch,
    ];
    const cashboxes: Cashbox[] = [
      {
        id: 'cb-1',
        branchId: 'br-1',
        name: 'الصندوق الرئيسي',
        openingBalance: 500000,
        isPrimary: true,
        balance: 500000,
        countedBalance: 475000,
        lastClosedDate: '2026-12-05',
        lastClosedMonth: '2026-11',
      },
      {
        id: 'cb-2',
        branchId: 'br-1',
        name: 'صندوق مقفل',
        openingBalance: 100000,
        isPrimary: false,
        balance: 100000,
        countedBalance: 100000,
        lastClosedDate: '2026-12-06',
        lastClosedMonth: '2026-12',
      },
    ];
    const alerts = computeCashboxAlerts({ cashboxes, branches, todayIso: '2026-12-06' });
    assert.equal(alerts.length, 3);
    const deficit = alerts.find((a) => a.kind === 'deficit');
    assert.ok(deficit);
    assert.equal(deficit.variance, -25000);
    assert.equal(deficit.severity, 'critical');
    assert.ok(alerts.some((a) => a.kind === 'unclosed_daily' && a.cashbox.id === 'cb-1'));
    assert.ok(alerts.some((a) => a.kind === 'unclosed_monthly' && a.cashbox.id === 'cb-1'));
  });

  it('computes before/after field diffs for admin override transparency', () => {
    const diffs = computeFieldChanges(
      { name: 'خالد', balance: 150000, isSuspended: 'نشط' },
      { name: 'خالد', balance: 100000, isSuspended: 'موقوف' },
      { name: 'الاسم', balance: 'الرصيد', isSuspended: 'الحالة' }
    );
    assert.equal(diffs.length, 2);
    assert.deepEqual(diffs[0], { field: 'الرصيد', before: '150000', after: '100000' });
    assert.deepEqual(diffs[1], { field: 'الحالة', before: 'نشط', after: 'موقوف' });
  });

  it('filters region customers for all, suspended, and unpaid >= N days (خداشة)', () => {
    const customers: Customer[] = [
      {
        id: 'c1',
        code: 'C-001',
        branchId: 'br-1',
        regionId: 'reg-khadasha',
        groupId: 'grp-1',
        name: 'أحمد الهمداني',
        phone: '111',
        openingBalance: 0,
        balance: 50000,
        lastPaymentDate: '2026-11-20',
        createdAt: '2026-01-01',
      },
      {
        id: 'c2',
        code: 'C-002',
        branchId: 'br-1',
        regionId: 'reg-khadasha',
        groupId: 'grp-1',
        name: 'خالد الصلاحي',
        phone: '222',
        openingBalance: 0,
        balance: 150000,
        lastPaymentDate: '2026-09-01',
        isSuspended: true,
        createdAt: '2026-01-01',
      },
      {
        id: 'c3',
        code: 'C-003',
        branchId: 'br-1',
        regionId: 'reg-other',
        groupId: 'grp-1',
        name: 'عميل آخر',
        phone: '333',
        openingBalance: 0,
        balance: 90000,
        lastPaymentDate: '2026-01-01',
        createdAt: '2026-01-01',
      },
    ];

    const all = filterRegionCustomers({
      customers,
      regionId: 'reg-khadasha',
      filter: 'all',
      unpaidDays: 60,
      todayIso: '2026-12-06',
    });
    assert.equal(all.length, 2);

    const suspended = filterRegionCustomers({
      customers,
      regionId: 'reg-khadasha',
      filter: 'suspended',
      unpaidDays: 60,
      todayIso: '2026-12-06',
    });
    assert.equal(suspended.length, 1);
    assert.equal(suspended[0].id, 'c2');

    const unpaid60 = filterRegionCustomers({
      customers,
      regionId: 'reg-khadasha',
      filter: 'unpaid_period',
      unpaidDays: 60,
      todayIso: '2026-12-06',
    });
    assert.equal(unpaid60.length, 1);
    assert.equal(unpaid60[0].id, 'c2');
  });

  it('rolls up hierarchical Chart of Accounts subtree balances accurately', () => {
    const accounts: Account[] = [
      { id: 'a1', branchId: 'br-1', code: '1', name: 'الأصول', category: 'asset', parentId: null, balance: 0 },
      { id: 'a11', branchId: 'br-1', code: '11', name: 'الأصول المتداولة', category: 'asset', parentId: 'a1', balance: 0 },
      { id: 'a111', branchId: 'br-1', code: '1101', name: 'الصندوق', category: 'asset', parentId: 'a11', balance: 250000 },
      { id: 'a112', branchId: 'br-1', code: '1102', name: 'البنك', category: 'asset', parentId: 'a11', balance: 750000 },
    ];
    assert.equal(computeAccountSubtreeBalance('a1', accounts), 1000000);
    assert.equal(computeAccountSubtreeBalance('a11', accounts), 1000000);
    assert.equal(computeAccountSubtreeBalance('a111', accounts), 250000);
  });

  it('enforces strict hash-based verification for Platform Owner Portal and unified login', async () => {
    const {
      hashOwnerPortalPassword,
      verifyOwnerPortalCredentials,
      verifyUnifiedOwnerCredentials,
    } = await import('./erpHelpers');
    const { hashMasterKey } = await import('./licenseEngine');

    const expectedPasswordHash = hashOwnerPortalPassword('owner-pass-test-123');
    const expectedActivationKeyHash = hashMasterKey('MASTER-TEST-9988');

    assert.equal(
      verifyOwnerPortalCredentials({
        username: 'مصطفى احمد سيف عبده',
        password: 'owner-pass-test-123',
        activationKey: 'MASTER-TEST-9988',
        expectedPasswordHash,
        expectedActivationKeyHash,
      }).ok,
      true
    );
    // Wrong key fails
    assert.equal(
      verifyOwnerPortalCredentials({
        username: 'مصطفى احمد سيف عبده',
        password: 'owner-pass-test-123',
        activationKey: 'wrong-key',
        expectedPasswordHash,
        expectedActivationKeyHash,
      }).ok,
      false
    );
    // Unified owner login accepts email or phone with hash check
    assert.equal(
      verifyUnifiedOwnerCredentials({
        identifier: 'owner@test.example',
        password: 'owner-pass-test-123',
        expectedEmail: 'owner@test.example',
        expectedPhone: '737000000',
        expectedPasswordHash,
        expectedActivationKeyHash,
      }).ok,
      true
    );
    assert.equal(
      verifyUnifiedOwnerCredentials({
        identifier: '737000000',
        password: 'wrong-password',
        expectedEmail: 'owner@test.example',
        expectedPhone: '737000000',
        expectedPasswordHash,
        expectedActivationKeyHash,
      }).ok,
      false
    );
  });

  it('detects duplicate invoices, customer phones, and account codes', async () => {
    const { detectDuplicates } = await import('./erpHelpers');
    const branches: Branch[] = [
      { id: 'b1', code: 'B1', name: 'الفرع الرئيسي', isActive: true, city: 'صنعاء', phone: '123', address: '', createdAt: '' },
    ];
    const dups = detectDuplicates({
      branches,
      invoices: [
        { id: 'i1', branchId: 'b1', invoiceNumber: 'SL-100', type: 'sale', date: '2026-12-06', partyId: 'c1', partyName: 'أحمد', netTotal: 50000 },
        { id: 'i2', branchId: 'b1', invoiceNumber: 'SL-100', type: 'sale', date: '2026-12-06', partyId: 'c1', partyName: 'أحمد', netTotal: 50000 },
      ],
      customers: [
        { id: 'c1', code: 'C1', branchId: 'b1', regionId: 'r1', groupId: 'g1', name: 'أحمد علي', phone: '737216610', openingBalance: 0, balance: 0, lastPaymentDate: null, createdAt: '' },
        { id: 'c2', code: 'C2', branchId: 'b1', regionId: 'r1', groupId: 'g1', name: 'احمد علي', phone: '737216610', openingBalance: 0, balance: 0, lastPaymentDate: null, createdAt: '' },
      ],
      suppliers: [],
      accounts: [
        { id: 'a1', branchId: 'b1', code: '1101', name: 'الصندوق', category: 'asset', parentId: null, balance: 0 },
        { id: 'a2', branchId: 'b1', code: '1101', name: 'صندوق آخر', category: 'asset', parentId: null, balance: 0 },
      ],
      vouchers: [],
    });
    assert.ok(dups.some((d) => d.kind === 'invoice'));
    assert.ok(dups.some((d) => d.kind === 'customer' && d.title.includes('737216610')));
    assert.ok(dups.some((d) => d.kind === 'account' && d.title.includes('1101')));
  });

  it('prefers per-branch logo & phone in print headers and builds instant payment receipt messages', async () => {
    const { getBranchPrintHeader, buildPaymentReceiptMessage } = await import('./erpHelpers');
    const hdr = getBranchPrintHeader(
      {
        id: 'b2',
        code: 'BR-02',
        name: 'فرع إب',
        city: 'إب',
        phone: '04-999888',
        phoneSecondary: '777111222',
        address: 'الشارع العام',
        logoDataUrl: 'data:image/png;base64,BRANCH',
        isActive: true,
        createdAt: '',
      },
      {
        companyName: 'مؤسسة المشترك',
        companyNameEn: 'Sub ERP',
        companySubtitle: 'فرعي',
        companyLogoDataUrl: 'data:image/png;base64,COMPANY',
        phone: '01-000000',
        taxNumber: 'T-1',
        currency: 'ريال',
        currencySymbol: 'ر.س',
        invoiceFooterNote: 'شكراً',
      } as never,
      'fallback.jpg'
    );
    assert.equal(hdr.logoUrl, 'data:image/png;base64,BRANCH');
    assert.equal(hdr.phone, '04-999888');
    assert.equal(hdr.phoneSecondary, '777111222');

    const msg = buildPaymentReceiptMessage({
      customerName: 'أحمد الهمداني',
      amount: 20000,
      remainingBalance: 30000,
      docNo: 'RC-2026-010',
      date: '2026-12-07',
      companyName: 'مؤسسة المشترك',
      branchName: 'فرع إب',
      branchPhone: '04-999888',
      symbol: 'ر.س',
    });
    // Customer name is OFF by default for privacy
    assert.equal(msg.includes('أحمد الهمداني'), false);
    assert.ok(msg.includes('20,000'));
    assert.ok(msg.includes('30,000'));

    const msgWithOptionalFields = buildPaymentReceiptMessage({
      customerName: 'أحمد الهمداني',
      amount: 20000,
      remainingBalance: 30000,
      docNo: 'RC-2026-010',
      date: '2026-12-07',
      companyName: 'مؤسسة المشترك',
      branchName: 'فرع إب',
      branchPhone: '04-999888',
      symbol: 'ر.س',
      blocks: {
        order: ['customerName', 'docNo', 'amount', 'newBalance'],
        enabled: {
          customerName: true,
          docNo: true,
          date: false,
          amount: true,
          previousBalance: false,
          newBalance: true,
          notes: false,
          company: false,
          phone: false,
        },
      },
    });
    assert.ok(msgWithOptionalFields.includes('أحمد الهمداني'));
    assert.ok(msgWithOptionalFields.includes('RC-2026-010'));

    // When useCustomTemplate is true, customTemplate must override visual blocks
    const customMsg = buildPaymentReceiptMessage({
      customerName: 'سالم محمد',
      amount: 1500,
      previousBalance: 4000,
      remainingBalance: 2500,
      docNo: 'RC-99',
      date: '2026-12-20',
      companyName: 'متجر الأمل',
      symbol: 'ر.ي',
      customTemplate: 'أهلاً {customer} — وصل مبلغ {amount} المتبقي {balance} رقم {docNo}',
      useCustomTemplate: true,
      blocks: {
        order: ['docNo'],
        enabled: {
          customerName: false,
          docNo: true,
          date: false,
          amount: false,
          previousBalance: false,
          newBalance: false,
          notes: false,
          company: false,
          phone: false,
        },
      },
    });
    assert.ok(customMsg.includes('سالم محمد'));
    assert.ok(customMsg.includes('1,500'));
    assert.ok(customMsg.includes('2,500'));
    assert.ok(customMsg.includes('RC-99'));
  });

  it('pinpoints balance sheet unposted docs, unbalanced entries, and subledger diffs', async () => {
    const { computeBalanceSheet } = await import('./journalEngine');
    const bs = computeBalanceSheet({
      branchId: 'all',
      state: {
        branches: [{ id: 'b1', code: 'B1', name: 'الفرع', isActive: true, city: '', phone: '', address: '', createdAt: '' }],
        cashboxes: [{ id: 'cb1', branchId: 'b1', name: 'الصندوق', balance: 5000, accountId: 'acc-101' }],
        customers: [{ id: 'c1', branchId: 'b1', code: 'C1', regionId: 'r1', groupId: 'g1', name: 'عميل', phone: '', openingBalance: 0, balance: 1000, lastPaymentDate: null, createdAt: '' }],
        suppliers: [],
        warehouses: [],
        items: [],
        accounts: [
          { id: 'acc-101', branchId: 'b1', code: '101', name: 'الصندوق', category: 'asset', parentId: null, balance: 4000 },
          { id: 'acc-102', branchId: 'b1', code: '102', name: 'العملاء', category: 'asset', parentId: null, balance: 1000 },
          { id: 'acc-301', branchId: 'b1', code: '301', name: 'رأس المال', category: 'equity', parentId: null, balance: 5000 },
        ],
        invoices: [],
        vouchers: [
          {
            id: 'v1',
            branchId: 'b1',
            voucherNumber: 'V-1',
            type: 'receipt_customer',
            date: '2026-12-20',
            cashboxId: 'cb1',
            accountId: 'acc-102',
            amount: 500,
            createdByUserId: 'u1',
            createdByName: 'admin',
            createdAt: '2026-12-20T10:00:00Z',
          },
        ],
        journalEntries: [
          {
            id: 'je1',
            branchId: 'b1',
            entryNumber: 'JE-1',
            date: '2026-12-20',
            referenceType: 'manual',
            description: 'قيد غير متوازن',
            lines: [],
            totalDebit: 1000,
            totalCredit: 800,
            isBalanced: false,
            createdByUserId: 'u1',
            createdByName: 'admin',
            createdAt: '2026-12-20T10:00:00Z',
          },
        ],
      } as never,
    });
    assert.equal(bs.isBalanced, false);
    assert.equal(bs.unpostedDocsCount, 1);
    assert.equal(bs.unbalancedEntriesCount, 1);
    assert.ok(bs.diagnostics.some((d) => d.id === 'unposted_docs'));
    assert.ok(bs.diagnostics.some((d) => d.id === 'unbalanced_entries'));
    assert.ok(bs.diagnostics.some((d) => d.id === 'cashbox_gl_diff'));
    for (const diag of bs.diagnostics) {
      assert.notEqual(diag.targetTab, 'tree', 'Diagnostic targetTab must not point to removed tree tab');
    }
  });

  it('converts non-UUID sync IDs deterministically into valid canonical UUIDs', async () => {
    const { toCanonicalUuid } = await import('./cloudSyncService');
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const valid = '123E4567-E89B-12D3-A456-426614174000';
    assert.equal(toCanonicalUuid(valid), valid.toLowerCase());
    const mapped1 = toCanonicalUuid('br-main');
    const mapped2 = toCanonicalUuid('br-main');
    assert.match(mapped1, uuidRegex);
    assert.equal(mapped1, mapped2);
    assert.notEqual(mapped1, toCanonicalUuid('br-other'));
  });

  it('keeps multi-currency totals separated in buildDailyMovementReport', async () => {
    const { buildDailyMovementReport } = await import('./dailyMovementEngine');
    const report = buildDailyMovementReport({
      branches: [{ id: 'b1', code: 'B1', name: 'الفرع', isActive: true, city: '', phone: '', address: '', createdAt: '' }],
      cashboxes: [
        { id: 'cb-yer', name: 'صندوق ريال', branchId: 'b1', openingBalance: 10000, balance: 15000, currency: 'YER' } as never,
        { id: 'cb-usd', name: 'صندوق دولار', branchId: 'b1', openingBalance: 200, balance: 300, currency: 'USD' } as never,
      ],
      invoices: [],
      vouchers: [
        { id: 'v1', branchId: 'b1', voucherNumber: 'V-1', type: 'receipt_customer', direction: 'in', date: '2026-12-20', cashboxId: 'cb-yer', amount: 5000, currency: 'YER', createdByUserId: 'u1', createdByName: 'admin', createdAt: '' } as never,
        { id: 'v2', branchId: 'b1', voucherNumber: 'V-2', type: 'receipt_customer', direction: 'in', date: '2026-12-20', cashboxId: 'cb-usd', amount: 100, currency: 'USD', createdByUserId: 'u1', createdByName: 'admin', createdAt: '' } as never,
      ],
      cashTransfers: [],
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
      branchId: 'all',
      defaultCurrency: 'YER',
    });
    assert.equal(report.totalsByCurrency.length, 2);
    const yer = report.totalsByCurrency.find((t) => t.currency === 'YER');
    const usd = report.totalsByCurrency.find((t) => t.currency === 'USD');
    assert.equal(yer?.openingBalance, 10000);
    assert.equal(yer?.totalCashIn, 5000);
    assert.equal(yer?.closingBalance, 15000);
    assert.equal(usd?.openingBalance, 200);
    assert.equal(usd?.totalCashIn, 100);
    assert.equal(usd?.closingBalance, 300);
    // Primary totals must NOT mix 5000 YER + 100 USD into 5100
    assert.equal(report.totals.totalCashIn, 5000);
  });

  it('scopes computeSystemAlerts low-stock alerts to matching branch warehouses', async () => {
    const { computeSystemAlerts } = await import('./rules');
    const baseState = {
      settings: { defaultGraceAlertDays: 30 },
      branches: [
        { id: 'b1', code: 'B1', name: 'الفرع 1', isActive: true, city: '', phone: '' },
        { id: 'b2', code: 'B2', name: 'الفرع 2', isActive: true, city: '', phone: '' },
      ],
      warehouses: [
        { id: 'w1', branchId: 'b1', name: 'مخزن 1' },
        { id: 'w2', branchId: 'b2', name: 'مخزن 2' },
      ],
      customers: [],
      invoices: [],
      vouchers: [],
      journalEntries: [],
      regions: [],
      customerGroups: [],
      stockTransfers: [],
      items: [
        {
          id: 'it-1',
          branchId: 'b1',
          name: 'صنف تجريبي',
          reorderLevel: 10,
          stockByWarehouse: { w1: 3 },
        },
        {
          id: 'it-2',
          branchId: 'b2',
          name: 'صنف فرع آخر',
          reorderLevel: 10,
          stockByWarehouse: { w2: 2 },
        },
        {
          id: 'it-3',
          branchId: 'b1',
          name: 'صنف بلا مخزن',
          reorderLevel: 10,
          stockByWarehouse: {},
        },
      ],
    } as never;

    const alertsB1 = computeSystemAlerts(baseState, 'b1', 'admin', 'b1', '2026-12-20');
    assert.equal(alertsB1.lowStockItems.length, 1);
    assert.equal(alertsB1.lowStockItems[0].item.id, 'it-1');
    assert.equal(alertsB1.lowStockItems[0].totalStock, 3);
  });

  it('allows cloud_and_drive sync only when serverSubscriptionConfirmed is true (without grant)', async () => {
    const { isCloudSyncAllowedForSubscriber } = await import('./licenseEngine');
    const unconfirmed = isCloudSyncAllowedForSubscriber({
      subscriptionMode: 'cloud_and_drive',
      serverSubscriptionConfirmed: false,
      currentDeviceFingerprint: 'DEV-1234',
      todayIso: '2026-12-25',
    });
    assert.equal(unconfirmed.allowed, false);

    const confirmed = isCloudSyncAllowedForSubscriber({
      subscriptionMode: 'cloud_and_drive',
      serverSubscriptionConfirmed: true,
      currentDeviceFingerprint: 'DEV-1234',
      todayIso: '2026-12-25',
    });
    assert.equal(confirmed.allowed, true);

    const driveOnly = isCloudSyncAllowedForSubscriber({
      subscriptionMode: 'drive_only',
      serverSubscriptionConfirmed: true,
      currentDeviceFingerprint: 'DEV-1234',
      todayIso: '2026-12-25',
    });
    assert.equal(driveOnly.allowed, false);
  });

  it('reuses deleted invoice numbering gaps only when reuseDeletedGap is enabled', async () => {
    const { generateNextSmartCode, getDefaultSmartNumbering } = await import('./rbacNumbering');
    const config = getDefaultSmartNumbering();
    config.sale = {
      ...config.sale,
      prefix: 'INV',
      includeBranchCode: false,
      yearFormat: 'none',
      includeMonth: false,
      separator: '-',
      padLength: 4,
      startAt: 1,
    };
    const existing = ['INV-0001', 'INV-0003'];
    const ascending = generateNextSmartCode({
      docKey: 'sale',
      config,
      existingCodes: existing,
      dateIso: '2026-12-25',
      reuseDeletedGap: false,
    });
    assert.equal(ascending, 'INV-0004');
    const reused = generateNextSmartCode({
      docKey: 'sale',
      config,
      existingCodes: existing,
      dateIso: '2026-12-25',
      reuseDeletedGap: true,
    });
    assert.equal(reused, 'INV-0002');
  });

  it('rolls back posted journal entries strictly after asOfDate in computeBalanceSheet', async () => {
    const { computeBalanceSheet } = await import('./journalEngine');
    // At 2026-12-10: cash=10000, equity=10000 (balanced).
    // On 2026-12-20: cash sale of 2000 moves cash to 12000 and revenue to 2000.
    const bsHist = computeBalanceSheet({
      branchId: 'all',
      asOfDate: '2026-12-10',
      state: {
        branches: [{ id: 'b1', code: 'B1', name: 'الفرع', isActive: true, city: '', phone: '', address: '', createdAt: '' }],
        cashboxes: [{ id: 'cb1', branchId: 'b1', name: 'الصندوق', balance: 12000, accountId: 'acc-101' }],
        customers: [],
        suppliers: [],
        warehouses: [],
        items: [],
        accounts: [
          { id: 'acc-101', branchId: 'b1', code: '101', name: 'الصندوق', category: 'asset', parentId: null, balance: 12000 },
          { id: 'acc-301', branchId: 'b1', code: '301', name: 'رأس المال', category: 'equity', parentId: null, balance: 10000 },
          { id: 'acc-401', branchId: 'b1', code: '401', name: 'المبيعات', category: 'revenue', parentId: null, balance: 2000 },
        ],
        invoices: [],
        vouchers: [],
        journalEntries: [
          {
            id: 'je-post',
            branchId: 'b1',
            entryNumber: 'JE-20',
            date: '2026-12-20',
            referenceType: 'invoice',
            referenceId: 'inv-20',
            description: 'بيع نقدي لاحق',
            lines: [
              { accountId: 'acc-101', accountName: 'الصندوق', debit: 2000, credit: 0 },
              { accountId: 'acc-401', accountName: 'المبيعات', debit: 0, credit: 2000 },
            ],
            totalDebit: 2000,
            totalCredit: 2000,
            isBalanced: true,
            createdByUserId: 'u1',
            createdByName: 'admin',
            createdAt: '2026-12-20T10:00:00Z',
          },
        ],
      } as never,
    });
    assert.equal(bsHist.assets.cashAndCashboxes, 10000);
    assert.equal(bsHist.equity.currentNetIncome, 0);
    assert.equal(bsHist.balanceDifference, 0);
    assert.equal(bsHist.isBalanced, true);
  });

  it('detects below-cost sales in buildFullAlertsCenter for owners/managers', async () => {
    const { buildFullAlertsCenter } = await import('./alertsCenterEngine');
    const alerts = buildFullAlertsCenter({
      branchId: 'b1',
      todayIso: '2026-12-25',
      symbol: 'ر.ي',
      currentUser: {
        id: 'u-admin',
        username: 'admin',
        fullName: 'المدير العام',
        role: 'admin',
        branchId: 'b1',
        isActive: true,
        permissions: {},
      } as never,
      state: {
        settings: { defaultGraceAlertDays: 30, subscriptionMode: 'drive_only' },
        branches: [{ id: 'b1', code: 'B1', name: 'الفرع 1', isActive: true, city: '', phone: '' }],
        users: [],
        regions: [],
        customerGroups: [],
        customers: [],
        suppliers: [],
        cashboxes: [{ id: 'cb1', branchId: 'b1', name: 'الصندوق', balance: 0, accountId: 'acc-101' }],
        warehouses: [{ id: 'w1', branchId: 'b1', name: 'مخزن 1' }],
        accounts: [
          { id: 'acc-101', branchId: 'b1', code: '101', name: 'الصندوق', category: 'asset', parentId: null, balance: 0 },
        ],
        items: [{ id: 'it-1', branchId: 'b1', name: 'مبيد ألفا', costPrice: 1000, stockByWarehouse: { w1: 5 } }],
        invoices: [
          {
            id: 'inv-loss',
            invoiceNumber: 'INV-900',
            type: 'sale',
            status: 'posted',
            branchId: 'b1',
            warehouseId: 'w1',
            date: '2026-12-25',
            partyId: 'cash',
            partyName: 'عميل نقدي',
            paymentMethod: 'cash',
            lines: [
              { id: 'l1', itemId: 'it-1', itemName: 'مبيد ألفا', unit: 'piece', quantity: 2, unitPrice: 700, costPrice: 1000, lineTotal: 1400, isSpecial: false, specialGroupId: null },
            ],
            subtotal: 1400,
            discount: 0,
            netTotal: 1400,
            totalCost: 2000,
            createdByUserId: 'u-admin',
            createdByName: 'المدير العام',
            createdByRole: 'admin',
            createdAt: '2026-12-25T09:00:00Z',
          },
        ],
        vouchers: [],
        journalEntries: [],
        dailyShiftClosings: [],
        stockRequests: [],
        syncOutbox: [],
        auditLogs: [],
        alertActions: [],
      } as never,
    });
    const belowCost = alerts.find((a) => a.category === 'below_cost_sale');
    assert.ok(belowCost, 'Expected below_cost_sale alert to be emitted');
    assert.equal(belowCost?.amount, 600);
    assert.equal(belowCost?.entityName, 'INV-900');
  });
});
