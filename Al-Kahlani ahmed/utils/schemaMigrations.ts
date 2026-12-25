import type { AppState } from '../types/accounting';
import { deriveCatalogAndBranchStocks } from './masterCatalogService';

/**
 * محرك الترحيل التدريجي الآمن لقاعدة البيانات (Versioned Incremental Schema Migrations)
 * - لا يمسح ولا يعيد إنشاء أي جدول أو سجل قديم أبداً.
 * - ينشئ لقطة تحقق مؤقتة قبل تطبيق أي نسخة جديدة مع تراجع تلقائي (Rollback) عند أي فشل.
 * - يُضيف الحقول/الجداول الجديدة فوق البنية القائمة بقيم افتراضية آمنة فقط.
 */

export const CURRENT_SCHEMA_VERSION = 4;

export interface SchemaMigrationResult {
  state: AppState;
  fromVersion: number;
  toVersion: number;
  appliedMigrations: string[];
  rolledBack: boolean;
  error?: string;
}

interface MigrationStep {
  version: number;
  name: string;
  apply: (state: AppState) => AppState;
}

const MIGRATIONS: MigrationStep[] = [
  {
    version: 2,
    name: 'ensure_core_arrays_and_defaults',
    apply: (s) => ({
      ...s,
      syncOutbox: Array.isArray(s.syncOutbox) ? s.syncOutbox : [],
      auditLogs: Array.isArray(s.auditLogs) ? s.auditLogs : [],
      reminders: Array.isArray(s.reminders) ? s.reminders : [],
    }),
  },
  {
    version: 3,
    name: 'ensure_backup_policy_and_guide_url_defaults',
    apply: (s) => ({
      ...s,
      settings: {
        ...s.settings,
        backupPolicy: s.settings?.backupPolicy || 'annual_only',
        unifiedItemPricingEnabled: Boolean(s.settings?.unifiedItemPricingEnabled),
      },
    }),
  },
  {
    version: 4,
    name: 'derive_master_item_catalog_and_branch_stocks',
    apply: (s) => {
      const derived = deriveCatalogAndBranchStocks(s.items || []);
      return {
        ...s,
        masterItems:
          Array.isArray(s.masterItems) && s.masterItems.length > 0
            ? s.masterItems
            : derived.masterItems,
        branchItemStocks:
          Array.isArray(s.branchItemStocks) && s.branchItemStocks.length > 0
            ? s.branchItemStocks
            : derived.branchItemStocks,
        items: (s.items || []).map((it) => ({
          ...it,
          globalId: it.globalId || it.code || it.id,
          isArchived: Boolean(it.isArchived),
        })),
        schemaVersion: 4,
      };
    },
  },
];

export function runIncrementalStateMigrations(
  inputState: AppState,
  extraSteps: MigrationStep[] = []
): SchemaMigrationResult {
  const fromVersion =
    typeof inputState.schemaVersion === 'number' && Number.isFinite(inputState.schemaVersion)
      ? inputState.schemaVersion
      : 1;

  // نسخة لقطة تحقق مؤقتة قبل الترحيل لضمان التراجع التلقائي (Rollback) عند أي خطأ
  const preMigrationSnapshot = structuredCloneSafe(inputState);
  const steps = [...MIGRATIONS, ...extraSteps].sort((a, b) => a.version - b.version);

  let working = structuredCloneSafe(inputState);
  const appliedMigrations: string[] = [];

  try {
    for (const step of steps) {
      if (step.version > fromVersion) {
        working = step.apply(working);
        working.schemaVersion = step.version;
        appliedMigrations.push(`v${step.version}:${step.name}`);
      }
    }
    const targetVersion = Math.max(fromVersion, CURRENT_SCHEMA_VERSION, working.schemaVersion || fromVersion);
    working.schemaVersion = targetVersion;
    return {
      state: working,
      fromVersion,
      toVersion: targetVersion,
      appliedMigrations,
      rolledBack: false,
    };
  } catch (err) {
    // تراجع تلقائي كامل إلى الحالة السابقة دون إتلاف البيانات
    return {
      state: preMigrationSnapshot,
      fromVersion,
      toVersion: fromVersion,
      appliedMigrations: [],
      rolledBack: true,
      error: err instanceof Error ? err.message : 'فشل الترحيل — تم التراجع التلقائي للحالة السابقة.',
    };
  }
}

function structuredCloneSafe<T>(val: T): T {
  try {
    if (typeof structuredClone === 'function') {
      return structuredClone(val);
    }
  } catch {
    // fall back to JSON clone
  }
  return JSON.parse(JSON.stringify(val)) as T;
}
