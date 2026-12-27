import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildChildAccountForCashbox,
  buildChildAccountForItem,
  checkAccountCanDelete,
  checkCustomerGroupCanDelete,
  checkRegionCanDelete,
  generateNextChildAccountCode,
  isEmployeeLinkingAllowedForParent,
  validateAccountSaveGuard,
  validateCustomerSaveGuard,
  validateItemSaveGuard,
  validateSupplierSaveGuard,
} from './coaGuardService';
import { createSeedState } from './testFixtures';

test('isEmployeeLinkingAllowedForParent blocks cashboxes/banks/customers/inventory and allows salaries/custody', () => {
  const state = createSeedState();

  assert.equal(isEmployeeLinkingAllowedForParent('acc-101', 'asset', state.accounts), false);
  assert.equal(isEmployeeLinkingAllowedForParent('acc-101-s', 'asset', state.accounts), false);
  assert.equal(isEmployeeLinkingAllowedForParent('acc-102', 'asset', state.accounts), false);
  assert.equal(isEmployeeLinkingAllowedForParent('acc-103', 'asset', state.accounts), false);
  assert.equal(isEmployeeLinkingAllowedForParent('acc-104', 'asset', state.accounts), false);
  assert.equal(isEmployeeLinkingAllowedForParent('acc-201', 'liability', state.accounts), false);

  assert.equal(isEmployeeLinkingAllowedForParent('acc-501', 'expense', state.accounts), true);
  assert.equal(isEmployeeLinkingAllowedForParent('acc-105', 'asset', state.accounts), true);
});

test('validateAccountSaveGuard prevents employee linking under cashbox, duplicates, and self-parenting', () => {
  const state = createSeedState();

  const blockedEmp = validateAccountSaveGuard({
    code: '110199',
    name: 'موظف داخل الصندوق',
    category: 'asset',
    parentId: 'acc-101',
    branchId: 'br-sanaa',
    linkAsEmployee: true,
    accounts: state.accounts,
  });
  assert.equal(blockedEmp.ok, false);

  const allowedEmp = validateAccountSaveGuard({
    code: '510101',
    name: 'مستحقات أحمد الموظف',
    category: 'expense',
    parentId: 'acc-501',
    branchId: 'br-sanaa',
    linkAsEmployee: true,
    accounts: state.accounts,
  });
  assert.equal(allowedEmp.ok, true);
  assert.equal(allowedEmp.resolvedCategory, 'expense');

  const dupName = validateAccountSaveGuard({
    code: '510999',
    name: 'صندوق فرع صنعاء الرئيسي',
    category: 'asset',
    parentId: 'acc-101',
    branchId: 'br-sanaa',
    accounts: state.accounts,
  });
  assert.equal(dupName.ok, false);

  const selfParent = validateAccountSaveGuard({
    id: 'acc-502',
    code: '5102',
    name: 'حساب معدل',
    category: 'expense',
    parentId: 'acc-502',
    branchId: 'br-sanaa',
    accounts: state.accounts,
  });
  assert.equal(selfParent.ok, false);
});

test('buildChildAccountForCashbox & buildChildAccountForItem generate non-colliding COA child accounts', () => {
  const state = createSeedState();
  const nextCashCode = generateNextChildAccountCode('acc-101', state.accounts, '1101');
  assert.ok(nextCashCode.startsWith('1101'));
  assert.equal(state.accounts.some((a) => a.code === nextCashCode), false);

  const cbAcc = buildChildAccountForCashbox({
    cashbox: {
      id: 'cb-new',
      branchId: 'br-sanaa',
      name: 'صندوق الطوارئ',
      openingBalance: 0,
      balance: 25000,
      isPrimary: false,
    },
    accounts: state.accounts,
  });
  assert.equal(cbAcc.parentId, 'acc-101');
  assert.equal(cbAcc.linkedCashboxId, 'cb-new');
  assert.equal(cbAcc.balance, 25000);

  const itemAcc = buildChildAccountForItem({
    item: state.items[0],
    accounts: state.accounts,
  });
  assert.equal(itemAcc.parentId, 'acc-104');
  assert.equal(itemAcc.linkedItemId, state.items[0].id);
  assert.ok(itemAcc.balance > 0);
});

test('validateItemSaveGuard, validateCustomerSaveGuard, and validateSupplierSaveGuard isolate duplicates per branch', () => {
  const state = createSeedState();

  const dupItem = validateItemSaveGuard({
    code: 'P-1001',
    name: 'صنف مختلف',
    branchId: 'br-sanaa',
    items: state.items,
  });
  assert.equal(dupItem.ok, false);

  const otherBranchItem = validateItemSaveGuard({
    code: 'P-1001',
    name: 'صنف فرع مستقل',
    branchId: 'br-hodeidah',
    items: state.items,
  });
  assert.equal(otherBranchItem.ok, true);

  const dupCustPhone = validateCustomerSaveGuard({
    name: 'عميل جديد',
    phone: '770123451',
    branchId: 'br-sanaa',
    customers: state.customers,
  });
  assert.equal(dupCustPhone.ok, true);
  assert.ok(dupCustPhone.warning && dupCustPhone.warning.includes('مشترك'));

  const dupCustName = validateCustomerSaveGuard({
    name: state.customers.find((c) => c.branchId === 'br-sanaa')?.name || '',
    phone: '779999000',
    branchId: 'br-sanaa',
    customers: state.customers,
  });
  assert.equal(dupCustName.ok, false);

  const dupSupp = validateSupplierSaveGuard({
    name: 'شركة الرواد الدولية لاستيراد المبيدات',
    branchId: 'br-sanaa',
    suppliers: state.suppliers,
  });
  assert.equal(dupSupp.ok, false);
});

test('checkAccountCanDelete, checkRegionCanDelete, and checkCustomerGroupCanDelete guard linked entities', () => {
  const state = createSeedState();

  const sysCheck = checkAccountCanDelete('acc-100', state);
  assert.equal(sysCheck.ok, false);
  assert.equal(sysCheck.canArchiveOnly, false);

  const nonZeroCheck = checkAccountCanDelete('acc-502', state);
  assert.equal(nonZeroCheck.ok, false);
  assert.equal(nonZeroCheck.canArchiveOnly, true);

  const unusedZeroAccount = {
    id: 'acc-unused-test',
    code: '5199',
    name: 'حساب تجريبي فارغ',
    category: 'expense' as const,
    parentId: 'acc-500',
    branchId: 'br-sanaa',
    balance: 0,
  };
  const canDeleteUnused = checkAccountCanDelete('acc-unused-test', {
    ...state,
    accounts: [...state.accounts, unusedZeroAccount],
  });
  assert.equal(canDeleteUnused.ok, true);

  const regionCheck = checkRegionCanDelete('reg-khadasha', state);
  assert.equal(regionCheck.ok, false);

  const groupCheck = checkCustomerGroupCanDelete('cg-s1', state);
  assert.equal(groupCheck.ok, false);
});
