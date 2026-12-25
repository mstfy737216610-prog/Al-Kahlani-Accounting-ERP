import test from 'node:test';
import assert from 'node:assert/strict';
import { runIncrementalStateMigrations, CURRENT_SCHEMA_VERSION } from './schemaMigrations';
import {
  canMutateMasterCatalog,
  deriveCatalogAndBranchStocks,
  filterItemStocksForBranch,
  upsertMasterItemAcrossBranches,
} from './masterCatalogService';
import { createCleanInitialState } from '../data/seedData';
import type { Branch, InventoryItem } from '../types/accounting';

const branches: Branch[] = [
  { id: 'br-1', code: 'B1', name: 'الفرع الرئيسي', city: 'صنعاء', phone: '', address: '', isActive: true, createdAt: '2026-01-01' },
  { id: 'br-2', code: 'B2', name: 'فرع إب', city: 'إب', phone: '', address: '', isActive: true, createdAt: '2026-01-01' },
];

function sampleItem(overrides: Partial<InventoryItem> = {}): InventoryItem {
  return {
    id: 'itm-1',
    globalId: 'ITEM-001',
    code: 'P-100',
    barcode: '628123456',
    branchId: 'br-1',
    name: 'مبيد زراعي أ',
    unit: 'لتر',
    itemType: 'مبيد',
    costPrice: 1000,
    sellPrice: 1500,
    reorderLevel: 5,
    specialGroupId: null,
    extraUnits: [{ id: 'u-box', unitName: 'كرتون', packFactor: 12, sellPrice: 17000 }],
    stockByWarehouse: { 'wh-br1': 40 },
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

test('schema migrations upgrade incrementally without deleting existing records', () => {
  const base = createCleanInitialState();
  base.schemaVersion = 1;
  base.branches = branches;
  base.items = [sampleItem()];

  const res = runIncrementalStateMigrations(base);
  assert.equal(res.rolledBack, false);
  assert.equal(res.fromVersion, 1);
  assert.equal(res.toVersion, CURRENT_SCHEMA_VERSION);
  assert.ok(res.appliedMigrations.length >= 1);
  assert.equal(res.state.items.length, 1);
  assert.equal(res.state.masterItems?.length, 1);
  assert.equal(res.state.branchItemStocks?.length, 1);
  assert.equal(res.state.masterItems?.[0].globalId, 'ITEM-001');
  assert.equal(res.state.branchItemStocks?.[0].stockByWarehouse['wh-br1'], 40);
});

test('schema migration rolls back cleanly if a migration throws', () => {
  const base = createCleanInitialState();
  base.schemaVersion = 1;
  base.items = [sampleItem()];

  const res = runIncrementalStateMigrations(base, [
    {
      version: 99,
      name: 'failing_step',
      apply: () => {
        throw new Error('boom');
      },
    },
  ]);

  assert.equal(res.rolledBack, true);
  assert.equal(res.toVersion, 1);
  assert.equal(res.state.items.length, 1);
  assert.equal(res.state.items[0].name, 'مبيد زراعي أ');
});

test('only admin can mutate Master Item Catalog definitions', () => {
  assert.equal(canMutateMasterCatalog('admin'), true);
  assert.equal(canMutateMasterCatalog('branch_manager'), false);
  assert.equal(canMutateMasterCatalog('trusted'), false);
  assert.equal(canMutateMasterCatalog('junior'), false);
  assert.equal(canMutateMasterCatalog(null), false);
});

test('master catalog propagates definition & units across branches without overwriting local stock or prices', () => {
  const br1Item = sampleItem({
    id: 'itm-br1',
    branchId: 'br-1',
    stockByWarehouse: { 'wh-1': 50 },
    costPrice: 1000,
    sellPrice: 1500,
  });
  const br2Item = sampleItem({
    id: 'itm-br2',
    branchId: 'br-2',
    stockByWarehouse: { 'wh-2': 12 },
    costPrice: 1100,
    sellPrice: 1650,
  });

  const { masterItems } = deriveCatalogAndBranchStocks([br1Item]);
  const updatedMaster = {
    ...masterItems[0],
    name: 'مبيد زراعي مطوّر',
    extraUnits: [{ id: 'u-box', unitName: 'كرتون', packFactor: 12 }],
    updatedAt: '2026-06-01T00:00:00Z',
  };

  const out = upsertMasterItemAcrossBranches({
    items: [br1Item, br2Item],
    masterItems,
    branches: [...branches, { id: 'br-3', code: 'B3', name: 'فرع تعز', city: 'تعز', phone: '', address: '', isActive: true, createdAt: '2026-01-01' }],
    master: updatedMaster,
    unifiedItemPricingEnabled: false,
    defaultSellPrice: 1500,
  });

  assert.equal(out.items.length, 3);
  assert.equal(out.updatedCount, 2);
  assert.equal(out.insertedCount, 1);

  const afterBr2 = out.items.find((i) => i.branchId === 'br-2')!;
  assert.equal(afterBr2.name, 'مبيد زراعي مطوّر');
  assert.equal(afterBr2.stockByWarehouse['wh-2'], 12);
  assert.equal(afterBr2.sellPrice, 1650);
  assert.equal(afterBr2.costPrice, 1100);

  const afterBr3 = out.items.find((i) => i.branchId === 'br-3')!;
  assert.equal(afterBr3.name, 'مبيد زراعي مطوّر');
  assert.deepEqual(afterBr3.stockByWarehouse, {});
});

test('branch stock view hides other branches warehouse quantities for non-admins', () => {
  const mixed = sampleItem({
    stockByWarehouse: { 'wh-br1': 30, 'wh-br2': 85 },
  });
  const branchView = filterItemStocksForBranch(mixed, new Set(['wh-br1']), 'branch_manager');
  assert.deepEqual(branchView.stockByWarehouse, { 'wh-br1': 30 });

  const adminView = filterItemStocksForBranch(mixed, new Set(['wh-br1']), 'admin');
  assert.deepEqual(adminView.stockByWarehouse, { 'wh-br1': 30, 'wh-br2': 85 });
});
