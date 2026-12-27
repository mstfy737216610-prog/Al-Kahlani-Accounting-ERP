import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canUserAccessNavSection,
  makeVirtualRoleUser,
  moveItemInOrder,
  resolveUserDashboardLayout,
  toggleSectionInOrder,
} from './dashboardLayout';
import type { NavSection } from '../types/accounting';

test('canUserAccessNavSection enforces role and granular permissions', () => {
  const admin = makeVirtualRoleUser('admin');
  const junior = makeVirtualRoleUser('junior');

  assert.equal(canUserAccessNavSection(admin, 'admin'), true);
  assert.equal(canUserAccessNavSection(admin, 'subscriptions'), true);
  assert.equal(canUserAccessNavSection(admin, 'accounting'), true);
  assert.equal(canUserAccessNavSection(admin, 'reports'), true);

  assert.equal(canUserAccessNavSection(junior, 'sales'), true);
  assert.equal(canUserAccessNavSection(junior, 'vouchers'), true);
  assert.equal(canUserAccessNavSection(junior, 'subscriptions'), false);
  assert.equal(canUserAccessNavSection(junior, 'admin'), false);
  assert.equal(canUserAccessNavSection(junior, 'accounting'), false);
  assert.equal(canUserAccessNavSection(junior, 'reports'), false);

  // Grant junior reports explicitly
  const juniorWithReports = {
    ...junior,
    permissions: { ...junior.permissions, canViewReports: true },
  };
  assert.equal(canUserAccessNavSection(juniorWithReports, 'reports'), true);
});

test('resolveUserDashboardLayout honors exact order and fallback hierarchy', () => {
  const user = {
    id: 'u-junior',
    ...makeVirtualRoleUser('junior'),
  };

  // User override wins over role and legacy, strips unauthorized sections, preserves order
  const resUser = resolveUserDashboardLayout(
    {
      dashboardShortcutIds: ['parties', 'sales'],
      defaultRoleDashboardLayouts: {
        junior: { pinnedSections: ['inventory', 'sales'] },
      },
      userDashboardLayouts: {
        'u-junior': {
          pinnedSections: ['vouchers', 'admin', 'sales', 'reports', 'vouchers'] as NavSection[],
          customButtons: [
            { id: 'c1', label: 'فواتيري', nav: 'sales', color: 'blue' },
            { id: 'c2', label: 'إدارة محجوبة', nav: 'subscriptions', color: 'rose' },
          ],
        },
      },
    },
    user,
    'desktop'
  );
  assert.equal(resUser.source, 'user');
  assert.deepEqual(resUser.pinnedSections, ['vouchers', 'sales']);
  assert.deepEqual(
    resUser.customButtons.map((b) => b.id),
    ['c1']
  );

  // Falls back to role template when user has no override
  const resRole = resolveUserDashboardLayout(
    {
      dashboardShortcutIds: ['parties', 'sales'],
      defaultRoleDashboardLayouts: {
        junior: { pinnedSections: ['inventory', 'sales', 'subscriptions'] },
      },
    },
    user,
    'mobile'
  );
  assert.equal(resRole.source, 'role');
  assert.deepEqual(resRole.pinnedSections, ['inventory', 'sales']);

  // Falls back to legacy global dashboardShortcutIds in exact order
  const resLegacy = resolveUserDashboardLayout(
    { dashboardShortcutIds: ['parties', 'vouchers', 'sales'] },
    user,
    'desktop'
  );
  assert.equal(resLegacy.source, 'legacy');
  assert.deepEqual(resLegacy.pinnedSections, ['parties', 'vouchers', 'sales']);

  // Falls back to mobile defaults filtered by permissions
  const resDefaultMobile = resolveUserDashboardLayout({}, user, 'mobile');
  assert.equal(resDefaultMobile.source, 'default');
  assert.deepEqual(resDefaultMobile.pinnedSections, ['sales', 'vouchers']);
});

test('moveItemInOrder and toggleSectionInOrder work immutably', () => {
  const start: NavSection[] = ['sales', 'vouchers', 'parties', 'reports'];
  assert.deepEqual(moveItemInOrder(start, 2, 'up'), ['sales', 'parties', 'vouchers', 'reports']);
  assert.deepEqual(moveItemInOrder(start, 1, 'down'), ['sales', 'parties', 'vouchers', 'reports']);
  assert.deepEqual(moveItemInOrder(start, 3, 'top'), ['reports', 'sales', 'vouchers', 'parties']);
  assert.deepEqual(moveItemInOrder(start, 0, 'bottom'), ['vouchers', 'parties', 'reports', 'sales']);
  assert.deepEqual(start, ['sales', 'vouchers', 'parties', 'reports']); // immutable

  assert.deepEqual(toggleSectionInOrder(start, 'parties'), ['sales', 'vouchers', 'reports']);
  assert.deepEqual(toggleSectionInOrder(start, 'inventory'), ['sales', 'vouchers', 'parties', 'reports', 'inventory']);
});
