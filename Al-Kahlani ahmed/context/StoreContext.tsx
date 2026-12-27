import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type {
  Account,
  AlertActionCategory,
  AlertActionRecord,
  AlertActionStatus,
  AppNotification,
  AppNotificationCategory,
  AppSettings,
  AppState,
  AttendancePermissionEntry,
  AttendanceRecord,
  AuditAction,
  AuditLogEntry,
  BankCheck,
  Branch,
  BranchApproval,
  Budget,
  Cashbox,
  CashTransfer,
  CheckStatus,
  ClientSubscription,
  CurrencyRate,
  Customer,
  CustomerGroup,
  CustomerMessageLog,
  CustomerTransfer,
  CustomRoleTemplate,
  DailyShiftClosing,
  DeepLinkTarget,
  DeltaSyncPackage,
  DeviceSessionRecord,
  EmployeeRecord,
  ExpenseCategoryItem,
  FieldChangeDiff,
  GeoLocation,
  HolidayRecord,
  InventoryItem,
  Invoice,
  InvoiceLine,
  InvoiceType,
  JournalEntry,
  JournalLine,
  JournalReferenceType,
  LateEditMergePolicy,
  LateModificationAlert,
  NavSection,
  OpeningBalanceRecord,
  OrganizationSetupPackage,
  OrganizationSyncConfig,
  OwnerBroadcastAd,
  OwnerBroadcastLevel,
  OwnerSubscriptionSettings,
  PaymentMethod,
  PlatformOverviewStats,
  PriceQuote,
  ProductLedgerEntry,
  QuoteStatus,
  Region,
  ReminderNote,
  Remittance,
  RemittanceStatus,
  RoleDefinition,
  SpecialItemGroup,
  StockRequest,
  StockTransfer,
  StocktakeLine,
  StocktakeReport,
  Supplier,
  SyncOutboxEntry,
  TickerAnnouncement,
  TickerLevel,
  TradeNetworkPartner,
  TransferReconciliation,
  UserAccount,
  Voucher,
  VoucherType,
  Warehouse,
  WarehouseEntry,
  WarehouseEntryKind,
  WarehouseEntryLine,
  WorkScheduleConfig,
} from '../types/accounting';
import {
  checkDailyExpenseLimit,
  checkIsHoliday,
  computeDailyExpenseCapForStatus,
  computeMonthlyAttendanceSummary,
  computePermissionDurationMinutes,
  computeWorkerDailyExpenseOverdraw,
  formatMinutesArabic,
  generateNextStocktakeNumber,
  getCurrentTimeHHMM,
  getPendingStocktakeAlerts,
  getResolvedExpenseCategories,
  getResolvedWorkSchedule,
  recalculateAttendanceMetrics,
  summarizeStocktakeLines,
  WORKER_EXPENSE_CATEGORY_ID,
  WORKER_EXPENSE_CATEGORY_NAME,
} from '../utils/attendanceExpenseStocktake';
import { createCleanInitialState } from '../data/seedData';
import {
  addDaysToIso,
  calculateInvoiceTotals,
  computeSystemAlerts,
  daysRemaining,
  evaluateSpecialItemEligibility,
  generateLicenseKey,
  getVoucherDirection,
  roundMoney,
  scopeByBranch,
  type SystemAlerts,
} from '../utils/rules';
import {
  computeCashboxAlerts,
  computeFieldChanges,
  detectDuplicates,
  hashOwnerPortalPassword,
  hasPermission,
  normalizeArabicText,
  verifyOwnerPortalCredentials,
  verifyUnifiedOwnerCredentials,
  type CashboxAlertItem,
  type DuplicateAlertItem,
} from '../utils/erpHelpers';
import {
  executeCustomerExcelImportBatch,
  executeItemExcelImportBatch,
  executeSupplierExcelImportBatch,
  normalizeCodeForDedupe,
  normalizePhoneForDedupe,
  type RawCustomerImportRow,
  type RawItemImportRow,
  type RawSupplierImportRow,
} from '../utils/excelImportEngine';
import {
  evaluateSubscriptionAccess,
  generateBranchJoinKey,
  getDeviceFingerprint,
  hashMasterKey,
  isCloudSyncAllowedForSubscriber,
  loadLastSeenEpochDay,
  normalizeBranchJoinKey,
  validateCloudSyncGrantToken,
} from '../utils/licenseEngine';
import { getAndroidBridge, mirrorStateToDurableStorage, saveSafetySnapshot, setNativeSecureScreen } from '../utils/databaseEngine';
import { runIncrementalStateMigrations } from '../utils/schemaMigrations';
import {
  buildMasterCatalogEntry,
  canMutateMasterCatalog,
  upsertMasterItemAcrossBranches,
} from '../utils/masterCatalogService';
import {
  appendProcessedChecksums,
  buildTimestampedBackupFilename,
  hashUserPassword,
  runIncrementalBatchMerge,
  matchUserCredentials,
  normalizePasswordSecret,
  sanitizeStateForStorage,
  updateBranchSyncCursor,
  type BatchMergeResult,
  type IncomingSyncFileCandidate,
} from '../utils/backupSyncEngine';
import {
  canUserUseCashbox,
  canUserUseWarehouse,
  checkUserDiscountLimit,
  generateBranchPrefixAndRange,
  generateNextBranchCode,
  generateNextGroupCode,
  generateNextSmartCode,
  getEffectiveBranchAssignment,
  getResolvedNumbering,
  getUserAccessibleBranchIds,
  hasBranchPermission,
  renumberInvoicesAfterDelete,
  renumberVouchersAfterDelete,
  resolveOpeningBalanceByOrigin,
} from '../utils/rbacNumbering';
import { computeCustomerAgingAndOverdue } from '../utils/customerAgingEngine';
import {
  buildDeltaPackage,
  buildOrganizationSetupPackage,
  ensureRecordUuid,
  generateUuid,
  getBranchNumberRange,
  getDefaultSyncConfig,
  isValidEmail,
  mergeDeltaPackageIntoState,
  normalizeSyncEmail,
  validateDeltaPackage,
  validateOrganizationSetupPackage,
  type MergeSummary,
} from '../utils/syncEngine';
import {
  checkRealInternetConnectivity,
  subscribeConnectivityEvents,
  type ConnectivitySnapshot,
} from '../utils/connectivityService';
import {
  createDefaultRoleDefinitions,
  DEFAULT_SUPABASE_PUBLISHABLE_KEY,
  DEFAULT_SUPABASE_URL,
  dedupeSyncOutbox,
  deleteOwnerBroadcastRemote,
  deleteRemoteSubscription,
  derivePhoneAuthEmail,
  enqueueOutboxEntry,
  ensureBranchAuthAndLinkSession,
  ensureSupabaseAuthSession,
  fetchOwnerBroadcasts,
  fetchPlatformOverviewStats,
  fetchRemoteSubscriptions,
  filterActiveOwnerAds,
  getOutboxCapacityStatus,
  mergeCloudSyncOutcomeIntoLatestState,
  rebindStateOwnerUid,
  refreshSupabaseSession,
  registerOwnerAccountInState,
  repairSyncRange,
  resolveOwnerUserId,
  resolveSupabaseConfig,
  resolveTenantId,
  runCloudSyncAll,
  runCloudSyncPreFlight,
  sanitizeCloudUrl,
  signInWithSupabasePassword,
  stampSyncMetadata,
  SYNCABLE_TABLE_NAMES,
  upsertOwnerBroadcast,
  upsertRemoteSubscription,
  verifyBranchJoinKeyRemote,
  type CloudSyncSummary,
  type SyncableTableName,
  type SyncPreFlightReport,
  type SyncRepairMode,
} from '../utils/cloudSyncService';
import {
  DEFAULT_OWNER_MASTER_KEY_HASH,
  DEFAULT_OWNER_PASSWORD_HASH,
} from '../config/ownerConfig';
import {
  loadDeviceBranchBinding,
  saveDeviceBranchBinding,
} from '../utils/tenantDbSync';
import {
  evaluateOfflineSyncHealth,
  getTrustedEpochMs,
  getTrustedIsoTimestamp,
  type OfflineSyncHealthStatus,
} from '../utils/monotonicClock';
import {
  buildBranchScopedSequenceNumber,
  buildPendingSyncBreakdown,
  reconcileInventoryQuantitiesFromLedger,
  type PendingSyncBreakdown,
} from '../utils/branchSyncEnhancements';
import {
  applyJournalEntryToAccounts,
  backfillJournalEntriesFromState,
  buildJournalEntriesForCustomerOpening,
  buildJournalEntryFromCashTransfer,
  buildJournalEntryFromInvoice,
  buildJournalEntryFromOpeningBalance,
  buildJournalEntryFromStocktake,
  buildJournalEntryFromVoucher,
  buildYearEndClosingJournalEntry,
  createBalancedJournalEntry,
  ensureEssentialChartOfAccounts,
  renumberJournalEntriesAfterDelete,
  resolveWorkerExpensesAccount,
} from '../utils/journalEngine';
import { getSecureCloudSession, setSecureCloudSession } from '../utils/secureSessionStore';
import {
  getConfiguredAutoBackupFolderName,
  isAutoBackupDueNow,
  pickAutoBackupFolder,
  writeBackupToConfiguredFolder,
} from '../utils/autoFolderBackup';
import {
  buildChildAccountForCashbox,
  buildChildAccountForItem,
  checkAccountCanDelete,
  checkCustomerGroupCanDelete,
  checkRegionCanDelete,
  isEmployeeLinkingAllowedForParent,
  validateAccountSaveGuard,
  validateCustomerSaveGuard,
  validateItemSaveGuard,
  validateSupplierSaveGuard,
} from '../utils/coaGuardService';
import {
  buildChainedAuditEntry,
  checkPeriodLock,
  detectInvoiceAnomalyWarnings,
} from '../utils/alertsOversightEngine';

const STORAGE_KEY = 'alkahlani_agro_accounting_v5_clean';
const SESSION_KEY = 'alkahlani_agro_session_v5_clean';
const OWNER_SESSION_KEY = 'alkahlani_owner_portal_v4';
const PLATFORM_OWNER_SESSION_KEY = 'alkahlani_platform_owner_unified_v1';

export interface ToastMessage {
  id: string;
  kind: 'success' | 'error' | 'warning' | 'info';
  text: string;
}

export interface CreateInvoiceInput {
  type: InvoiceType;
  warehouseId: string;
  date: string;
  partyId: string;
  partyName: string;
  regionId?: string;
  paymentMethod: PaymentMethod;
  cashboxId?: string;
  lines: InvoiceLine[];
  discount: number;
  notes?: string;
  quickReceiptAmount?: number;
}

export interface CreateVoucherInput {
  type: VoucherType;
  date: string;
  cashboxId: string;
  accountId: string;
  partyId?: string;
  partyName?: string;
  amount: number;
  reference?: string;
  notes: string;
  expenseCategoryId?: string;
  expenseCategoryName?: string;
  recipientName?: string;
  adminApprovedOverride?: boolean;
}

interface StoreContextValue {
  state: AppState;
  currentUser: UserAccount | null;
  activeBranchId: string | 'all';
  setActiveBranchId: (id: string | 'all') => void;
  /** The concrete branch ID under which new operations are recorded (user's working branch, per Section 2). */
  workingBranchId: string;
  activeNav: NavSection;
  setActiveNav: (nav: NavSection) => void;
  deepLink: DeepLinkTarget | null;
  jumpToRecord: (target: Omit<DeepLinkTarget, 'nonce'>) => void;
  clearDeepLink: () => void;
  alertsModalOpen: boolean;
  setAlertsModalOpen: (open: boolean) => void;
  alerts: SystemAlerts;
  cashboxAlerts: CashboxAlertItem[];
  duplicateAlerts: DuplicateAlertItem[];
  unseenAdminOverrides: AuditLogEntry[];
  acknowledgeAdminOverride: (auditId: string) => void;
  markNotificationRead: (notificationId: string) => void;
  markAllNotificationsRead: () => void;
  isOwnerPortal: boolean;
  isOwnerPreviewingSubscriber: boolean;
  isPlatformOwnerSession: boolean;
  loginOwnerPortal: (username: string, password: string, activationKey: string) => { ok: boolean; error?: string };
  logoutOwnerPortal: () => void;
  enterSubscriberPreview: () => void;
  returnToOwnerPortal: () => void;
  quickSetCustomerRegion: (customerId: string, regionId: string) => void;
  todayIso: string;
  toasts: ToastMessage[];
  pushToast: (kind: ToastMessage['kind'], text: string) => void;
  dismissToast: (id: string) => void;

  // Connectivity & Global Online Cloud Sync
  connectivity: ConnectivitySnapshot;
  isCloudSyncing: boolean;
  lastCloudSyncSummary: CloudSyncSummary | null;
  syncOutboxCount: number;
  pendingSyncBreakdown: PendingSyncBreakdown;
  offlineSyncHealth: OfflineSyncHealthStatus;
  subscriptionAccess: { isReadOnly: boolean; reason?: string; daysLeft?: number };
  runCloudSyncNow: (silent?: boolean, options?: { fullRepull?: boolean }) => Promise<CloudSyncSummary>;
  pullFullCloudArchive: () => Promise<{ ok: boolean; pulledCount: number; message: string }>;
  runSyncPreFlightNow: () => Promise<SyncPreFlightReport>;
  retryOutboxEntry: (entryId: string) => Promise<void>;
  retryAllFailedOutbox: () => Promise<void>;
  cleanResetUnregisteredState: () => void;
  signInCloudSession: (email: string, password: string) => Promise<{ ok: boolean; error?: string; requiresEmailConfirmation?: boolean }>;
  refreshCloudTokenNow: () => Promise<boolean>;
  joinBranchWithKey: (joinKey: string) => Promise<{ ok: boolean; branchName?: string; error?: string }>;
  syncRemoteSubscriptionsNow: (silent?: boolean) => Promise<{ ok: boolean; count?: number; error?: string }>;
  platformOverviewStats: PlatformOverviewStats | null;
  ownerCloudStatus: {
    state: 'connected' | 'offline' | 'auth_needed';
    error?: string;
    lastCheckedAt?: string;
  };
  refreshPlatformOverviewStats: () => Promise<PlatformOverviewStats | null>;
  reconnectOwnerCloudSession: (password: string) => Promise<{ ok: boolean; error?: string }>;
  syncOwnerBroadcastsNow: (
    silent?: boolean,
    includeInactive?: boolean
  ) => Promise<{ ok: boolean; count?: number; error?: string }>;
  saveOwnerBroadcastAd: (input: {
    id?: string;
    title: string;
    message: string;
    level: OwnerBroadcastLevel;
    promoCode?: string;
    discountPercent?: number;
    ctaLabel?: string;
    ctaUrl?: string;
    expiresAt?: string;
    isActive?: boolean;
  }) => Promise<{ ok: boolean; ad?: OwnerBroadcastAd; error?: string }>;
  toggleOwnerBroadcastAd: (id: string) => void;
  deleteOwnerBroadcastAd: (id: string) => void;
  runSyncRepair: (params: {
    tableName: string;
    fromDateIso: string;
    toDateIso: string;
    mode: SyncRepairMode;
  }) => { ok: boolean; affectedCount: number; message: string };
  activateCloudSyncGrant: (token: string) => { ok: boolean; message: string; expiresAt?: string };

  // Auth (Unified Login + Owner Registration + Employee Login)
  login: (
    username: string,
    password: string,
    selectedBranchId?: string,
    activationKey?: string
  ) => Promise<{ ok: boolean; error?: string; isPlatformOwner?: boolean }>;
  loginEmployee: (identifier: string, password: string, selectedBranchId?: string) => Promise<{ ok: boolean; error?: string }>;
  registerOwner: (input: {
    fullName: string;
    countryCode: string;
    phone: string;
    email?: string;
    password: string;
    storeName?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  logout: () => void;
  revokeDeviceSession: (sessionId: string) => void;

  // Invoices
  createInvoice: (input: CreateInvoiceInput) => { ok: boolean; invoice?: Invoice; error?: string };
  updateInvoice: (input: {
    id: string;
    warehouseId?: string;
    date?: string;
    paymentMethod?: PaymentMethod;
    cashboxId?: string;
    lines?: InvoiceLine[];
    discount: number;
    netTotal?: number;
    notes?: string;
    reason?: string;
  }) => { ok: boolean; invoice?: Invoice; lateEditLogged?: boolean; error?: string };
  deleteInvoice: (invoiceId: string) => { ok: boolean; error?: string };

  // Vouchers
  createVoucher: (input: CreateVoucherInput) => {
    ok: boolean;
    voucher?: Voucher;
    pendingApproval?: boolean;
    approval?: BranchApproval;
    error?: string;
  };
  updateVoucher: (input: {
    id: string;
    date?: string;
    cashboxId?: string;
    accountId?: string;
    partyId?: string;
    partyName?: string;
    amount: number;
    reference?: string;
    notes: string;
    expenseCategoryId?: string;
    expenseCategoryName?: string;
    recipientName?: string;
    reason?: string;
  }) => { ok: boolean; voucher?: Voucher; lateEditLogged?: boolean; error?: string };
  deleteVoucher: (voucherId: string) => { ok: boolean; error?: string };

  // Double-Entry Journal
  createManualJournalEntry: (input: {
    branchId?: string;
    date: string;
    description: string;
    lines: Array<Omit<JournalLine, 'id'>>;
  }) => { ok: boolean; entry?: JournalEntry; error?: string };
  runJournalBackfill: () => { ok: boolean; addedCount: number };

  // Transfers
  createStockTransfer: (input: {
    date: string;
    fromWarehouseId: string;
    toBranchId: string;
    toWarehouseId: string;
    itemId: string;
    quantity: number;
    transferPrice?: number;
    currency?: string;
    notes?: string;
  }) => { ok: boolean; error?: string };
  receiveStockTransfer: (transferId: string) => { ok: boolean; error?: string };
  cancelStockTransfer: (transferId: string) => { ok: boolean; error?: string };
  createCashTransfer: (input: {
    date: string;
    fromCashboxId: string;
    toBranchId: string;
    toCashboxId: string;
    amount: number;
    currency?: string;
    notes?: string;
    requireApproval?: boolean;
  }) => { ok: boolean; transfer?: CashTransfer; error?: string };
  receiveCashTransfer: (transferId: string) => { ok: boolean; error?: string };
  cancelCashTransfer: (transferId: string) => { ok: boolean; error?: string };
  reconcileTransfer: (input: {
    transferType: 'stock' | 'cash';
    transferId: string;
    receivedAmount: number;
    notes?: string;
  }) => { ok: boolean; reconciliation?: TransferReconciliation; error?: string };
  decideBranchApproval: (input: {
    approvalId: string;
    decision: 'approved' | 'rejected';
    notes?: string;
  }) => { ok: boolean; error?: string };
  createDailyShiftClosing: (input: {
    cashboxId: string;
    actualCash: number;
    shiftDate?: string;
    notes?: string;
  }) => { ok: boolean; closing?: DailyShiftClosing; error?: string };
  transferCustomer: (input: {
    customerId: string;
    toBranchId: string;
    toRegionId?: string;
    toGroupId?: string;
    date: string;
    currency?: string;
    notes?: string;
  }) => { ok: boolean; error?: string };
  receiveCustomerTransfer: (transferId: string) => { ok: boolean; error?: string };
  cancelCustomerTransfer: (transferId: string) => { ok: boolean; error?: string };

  // Inter-Branch Stock Requests (طلب تحويل / تزويد بضاعة بين الفروع)
  createStockRequest: (input: {
    fromBranchId: string;
    fromWarehouseId: string;
    toBranchId?: string;
    itemId: string;
    requestedQty: number;
    notes?: string;
  }) => { ok: boolean; request?: StockRequest; error?: string };
  respondToStockRequest: (input: {
    requestId: string;
    action: 'dispatch' | 'reject';
    dispatchedQty?: number;
    fromWarehouseId?: string;
    rejectionReason?: string;
  }) => { ok: boolean; request?: StockRequest; error?: string };
  confirmStockRequestReceipt: (input: {
    requestId: string;
    toWarehouseId?: string;
    receiverName: string;
    receivedQty: number;
    shortageNote?: string;
  }) => { ok: boolean; request?: StockRequest; error?: string };
  decideStockRequestShortage: (input: {
    requestId: string;
    senderDecision: string;
    adminDecision: 'approve' | 'reject';
    adminNotes?: string;
  }) => { ok: boolean; error?: string };

  // Main Warehouse Entries (Inbound & Branch Supply Dispatches)
  createWarehouseEntry: (input: {
    kind: WarehouseEntryKind;
    date: string;
    sourceName: string;
    sourceBranchId?: string;
    sourceWarehouseId?: string;
    targetBranchId: string;
    targetWarehouseId: string;
    referenceDoc?: string;
    driverName?: string;
    driverPhone?: string;
    notes?: string;
    receiveImmediately?: boolean;
    lines: Array<{
      itemId: string;
      quantity: number;
      unitCost: number;
      unitName?: string;
      packFactor?: number;
      quantityInBaseUnit?: number;
      batchNumber?: string;
      expiryDate?: string;
    }>;
  }) => { ok: boolean; entry?: WarehouseEntry; error?: string };
  receiveWarehouseEntry: (entryId: string) => { ok: boolean; error?: string };
  deleteWarehouseEntry: (entryId: string) => { ok: boolean; error?: string };

  // Inventory & Special Groups & Warehouses
  saveItem: (item: Omit<InventoryItem, 'id' | 'createdAt' | 'branchId'> & { id?: string; branchId?: string }) => { ok: boolean; error?: string };
  deleteItem: (id: string) => { ok: boolean; error?: string };
  saveSpecialGroup: (group: Omit<SpecialItemGroup, 'id' | 'branchId'> & { id?: string }) => { ok: boolean; error?: string };
  deleteSpecialGroup: (id: string) => { ok: boolean; error?: string };
  saveWarehouse: (wh: Omit<Warehouse, 'id' | 'branchId'> & { id?: string; branchId?: string }) => { ok: boolean; error?: string };
  deleteWarehouse: (id: string) => { ok: boolean; error?: string };
  reconcileAndSyncInventoryQuantities: (branchId?: string | 'all') => {
    ok: boolean;
    updatedCount: number;
    message: string;
  };
  deleteCustomUnit: (unitName: string) => { ok: boolean; error?: string };
  renameCustomUnit: (oldName: string, newName: string) => { ok: boolean; error?: string };
  deleteCustomItemGroup: (groupName: string) => { ok: boolean; error?: string };
  renameCustomItemGroup: (oldName: string, newName: string) => { ok: boolean; error?: string };

  // Parties (Customers, Suppliers, Regions, Customer Groups)
  saveCustomer: (customer: Omit<Customer, 'id' | 'createdAt' | 'branchId'> & { id?: string }) => { ok: boolean; error?: string };
  deleteCustomer: (id: string) => { ok: boolean; error?: string };
  saveSupplier: (supplier: Omit<Supplier, 'id' | 'createdAt' | 'branchId'> & { id?: string }) => { ok: boolean; error?: string };
  deleteSupplier: (id: string) => { ok: boolean; error?: string };
  saveRegion: (region: Omit<Region, 'id' | 'branchId'> & { id?: string }) => { ok: boolean; region?: Region; error?: string };
  deleteRegion: (id: string) => { ok: boolean; error?: string };
  saveCustomerGroup: (cg: Omit<CustomerGroup, 'id' | 'branchId'> & { id?: string }) => { ok: boolean; group?: CustomerGroup; error?: string };
  deleteCustomerGroup: (id: string) => { ok: boolean; error?: string };
  importExcelCustomers: (params: {
    rows: RawCustomerImportRow[];
    sourceFileName?: string;
    preventDuplicates?: boolean;
  }) => {
    ok: boolean;
    added: number;
    createdGroups: string[];
    createdRegions: string[];
    skippedDuplicates: number;
    error?: string;
  };
  importExcelSuppliers: (params: {
    rows: RawSupplierImportRow[];
    sourceFileName?: string;
    preventDuplicates?: boolean;
  }) => {
    ok: boolean;
    added: number;
    skippedDuplicates: number;
    error?: string;
  };
  importExcelItems: (params: {
    rows: RawItemImportRow[];
    targetWarehouseId: string;
    sourceFileName?: string;
    preventDuplicates?: boolean;
  }) => {
    ok: boolean;
    added: number;
    addedGroups: string[];
    addedUnits: string[];
    skippedDuplicates: number;
    error?: string;
  };

  // Accounting
  saveAccount: (
    acc: Omit<Account, 'id'> & {
      id?: string;
      linkAsEmployee?: boolean;
      employeeJobTitle?: string;
      employeePhone?: string;
      employeeBaseSalary?: number;
      employeeDailyAllowance?: number;
    }
  ) => { ok: boolean; account?: Account; employee?: EmployeeRecord; error?: string };
  deleteAccount: (id: string) => { ok: boolean; error?: string };
  archiveAccount: (id: string, isActive: boolean) => { ok: boolean; error?: string };
  executeYearEndClosing: (params: {
    closingDate: string;
    branchId: string;
    notes?: string;
  }) => { ok: boolean; entry?: JournalEntry; netIncome?: number; error?: string };
  saveCashbox: (cb: Omit<Cashbox, 'id' | 'branchId'> & { id?: string; branchId?: string }) => { ok: boolean; error?: string };
  saveBudget: (bdg: Omit<Budget, 'id'> & { id?: string }) => { ok: boolean; error?: string };
  deleteBudget: (id: string) => { ok: boolean; error?: string };

  // Admin
  saveBranch: (branch: Omit<Branch, 'id' | 'createdAt'> & { id?: string }) => { ok: boolean; error?: string; branch?: Branch };
  setBranchDefaults: (
    branchId: string,
    defaults: { defaultCashboxId?: string; defaultWarehouseId?: string }
  ) => { ok: boolean; error?: string };
  updateUserResourceLinks: (
    userId: string,
    links: {
      allowedCashboxIds?: string[];
      allowedWarehouseIds?: string[];
      defaultCashboxId?: string;
      defaultWarehouseId?: string;
    }
  ) => { ok: boolean; error?: string };
  deleteBranch: (branchId: string) => { ok: boolean; error?: string };
  generateBranchOneTimeToken: (branchId: string) => Promise<{ ok: boolean; token?: string; branchName?: string; error?: string }>;
  regenerateBranchJoinKey: (branchId: string) => { ok: boolean; branchJoinKey?: string; error?: string };
  saveUser: (user: Omit<UserAccount, 'id' | 'createdAt'> & { id?: string }) => { ok: boolean; error?: string };
  deleteUser: (id: string) => { ok: boolean; error?: string };
  saveCustomRole: (role: Omit<CustomRoleTemplate, 'id'> & { id?: string }) => { ok: boolean; error?: string };
  deleteCustomRole: (id: string) => { ok: boolean; error?: string };
  saveRoleDefinition: (
    roleDef: Omit<
      RoleDefinition,
      'id' | 'globalId' | 'syncFlag' | 'createdAt' | 'updatedAt' | 'lastSyncTime' | 'userId' | 'branchId'
    > & { id?: string; branchId?: string }
  ) => { ok: boolean; role?: RoleDefinition; error?: string };
  deleteRoleDefinition: (id: string) => { ok: boolean; error?: string };

  // Subscriptions (Super Admin / Owner)
  saveSubscription: (
    sub: Omit<ClientSubscription, 'id' | 'createdAt' | 'licenseKey'> & {
      id?: string;
      licenseKey?: string;
    }
  ) => Promise<{ ok: boolean; error?: string }>;
  provisionSubscriberAccount: (input: {
    officeName: string;
    ownerName: string;
    phone: string;
    email?: string;
    password?: string;
    city: string;
    plan: ClientSubscription['plan'];
    amount: number;
    maxBranches: number;
    syncMode: 'cloud' | 'drive_only';
  }) => Promise<{ ok: boolean; subscription?: ClientSubscription; cloudProvisioned?: boolean; error?: string }>;
  renewSubscription: (id: string, extraDays: number, fee: number) => Promise<{ ok: boolean; error?: string }>;
  toggleSubscriptionStatus: (id: string) => Promise<{ ok: boolean; error?: string }>;
  deleteSubscription: (id: string) => { ok: boolean; error?: string };
  setOwnerSubscriptions: (nextSubs: ClientSubscription[], message?: string) => void;
  updateOwnerConfig: (
    partial: Partial<OwnerSubscriptionSettings> & {
      newPortalPassword?: string;
      newPortalActivationKey?: string;
    }
  ) => void;
  sendOwnerBroadcast: (input: {
    title: string;
    message: string;
    severity?: 'info' | 'warning' | 'urgent';
  }) => { ok: boolean; error?: string };
  runAutoLocalBackupNow: (label?: string) => Promise<boolean>;
  pickDailyBackupFolder: () => Promise<{ ok: boolean; folderName?: string; cancelled?: boolean; error?: string }>;
  runDailyFolderBackupNow: (silent?: boolean) => Promise<{ ok: boolean; fileName?: string; folderName?: string; error?: string }>;

  // Geolocation (Google Maps pins)
  updateCustomerLocation: (customerId: string, location: GeoLocation | null) => void;
  updateBranchLocation: (branchId: string, location: GeoLocation | null) => void;
  quickAddCustomerAtLocation: (input: {
    name: string;
    phone: string;
    regionId?: string;
    notes?: string;
    location: GeoLocation;
  }) => { ok: boolean; customer?: Customer; error?: string };

  // Multi-currency, Remittances, Checks
  saveCurrency: (cur: Omit<CurrencyRate, 'id' | 'updatedAt'> & { id?: string }) => { ok: boolean; error?: string };
  deleteCurrency: (id: string) => { ok: boolean; error?: string };
  saveRemittance: (rem: Omit<Remittance, 'id' | 'branchId' | 'localAmount' | 'createdByName' | 'createdAt'> & { id?: string }) => { ok: boolean; error?: string };
  updateRemittanceStatus: (id: string, status: RemittanceStatus) => void;
  deleteRemittance: (id: string) => void;
  saveCheck: (chk: Omit<BankCheck, 'id' | 'branchId' | 'createdAt'> & { id?: string }) => { ok: boolean; error?: string };
  updateCheckStatus: (id: string, status: CheckStatus) => void;
  deleteCheck: (id: string) => void;

  // Price Quotes & Payroll
  saveQuote: (q: Omit<PriceQuote, 'id' | 'quoteNumber' | 'branchId' | 'createdByName' | 'createdAt'> & { id?: string; quoteNumber?: string }) => { ok: boolean; error?: string };
  updateQuoteStatus: (id: string, status: QuoteStatus) => void;
  deleteQuote: (id: string) => void;
  convertQuoteToInvoice: (quoteId: string, paymentMethod: PaymentMethod) => { ok: boolean; error?: string };
  saveEmployee: (emp: Omit<EmployeeRecord, 'id' | 'branchId'> & { id?: string; branchId?: string }) => { ok: boolean; error?: string };
  deleteEmployee: (id: string) => void;
  postMonthlyPayroll: (
    monthIso: string,
    options?: { applyAttendanceAdjustments?: boolean; customAdjustments?: Record<string, number> }
  ) => { ok: boolean; count?: number; total?: number; error?: string };

  // Attendance, Permissions & Holidays
  checkInEmployee: (
    employeeId: string,
    dateIso: string,
    timeHHMM?: string,
    notes?: string
  ) => { ok: boolean; record?: AttendanceRecord; lateMinutes?: number; error?: string };
  addAttendancePermission: (input: {
    employeeId: string;
    dateIso: string;
    outTime: string;
    returnTime?: string;
    reason: string;
  }) => { ok: boolean; error?: string };
  returnFromPermission: (
    recordId: string,
    permissionId: string,
    returnTime: string
  ) => { ok: boolean; error?: string };
  checkOutEmployee: (
    employeeId: string,
    dateIso: string,
    timeHHMM?: string
  ) => { ok: boolean; record?: AttendanceRecord; error?: string };
  markEmployeeAbsent: (
    employeeId: string,
    dateIso: string,
    notes?: string
  ) => { ok: boolean; error?: string };
  markEmployeeHalfDay: (
    employeeId: string,
    dateIso: string,
    notes?: string
  ) => { ok: boolean; record?: AttendanceRecord; error?: string };
  markUnmarkedAbsentForDate: (dateIso: string) => { ok: boolean; markedCount?: number; error?: string };
  payEmployeeDailyExpense: (input: {
    employeeId: string;
    dateIso: string;
    cashboxId: string;
    amount: number;
    notes?: string;
  }) => { ok: boolean; voucher?: Voucher; overdrawAmount?: number; error?: string };
  decideDailyExpenseOverdraw: (input: {
    recordId: string;
    decision: 'approved_company' | 'rejected_deduct_salary';
    reason?: string;
  }) => { ok: boolean; record?: AttendanceRecord; error?: string };
  deleteAttendanceRecord: (recordId: string) => void;
  saveHoliday: (
    hol: Omit<HolidayRecord, 'id' | 'createdByName' | 'createdAt'> & { id?: string }
  ) => { ok: boolean; error?: string };
  deleteHoliday: (id: string) => { ok: boolean; error?: string };
  updateBranchWorkSchedule: (
    branchId: string,
    schedule: WorkScheduleConfig
  ) => { ok: boolean; error?: string };
  updateEmployeeWorkSchedule: (
    employeeId: string,
    schedule: Partial<WorkScheduleConfig> | undefined
  ) => { ok: boolean; error?: string };

  // Expense Control (Categories & Daily Branch Limits)
  saveExpenseCategory: (input: { id?: string; name: string; description?: string; isActive?: boolean }) => { ok: boolean; error?: string };
  deleteExpenseCategory: (id: string) => { ok: boolean; error?: string };
  updateBranchExpenseLimit: (branchId: string, limit: number | null) => { ok: boolean; error?: string };

  // Warehouse Stocktake Reconciliation & Instant Admin Alerts
  pendingStocktakeAlerts: StocktakeReport[];
  saveStocktakeReport: (input: {
    date: string;
    warehouseId: string;
    itemGroupFilter?: string;
    lines: StocktakeLine[];
    notes?: string;
  }) => { ok: boolean; report?: StocktakeReport; error?: string };
  notifyAdminStocktake: (reportId: string) => { ok: boolean; error?: string };
  approveAndSettleStocktake: (reportId: string, settlementNotes?: string) => { ok: boolean; error?: string };
  rejectStocktake: (reportId: string, reason?: string) => { ok: boolean; error?: string };
  deleteStocktakeReport: (reportId: string) => { ok: boolean; error?: string };

  // Reminders & Commercial Network
  saveReminder: (rmd: Omit<ReminderNote, 'id' | 'branchId' | 'createdByName' | 'createdAt'> & { id?: string }) => void;
  toggleReminderDone: (id: string) => void;
  deleteReminder: (id: string) => void;
  saveNetworkPartner: (p: Omit<TradeNetworkPartner, 'id' | 'branchId' | 'networkCode' | 'createdAt'> & { id?: string; networkCode?: string }) => void;
  deleteNetworkPartner: (id: string) => void;

  // Regions bulk assignment
  assignCustomersToRegion: (regionId: string, customerIds: string[]) => { ok: boolean; error?: string };

  // Cashbox counting & daily/monthly closing
  closeOrCountCashbox: (
    cashboxId: string,
    input: {
      countedBalance: number;
      closeDaily?: boolean;
      closeMonthly?: boolean;
      zeroOut?: boolean;
      notes?: string;
    }
  ) => { ok: boolean; error?: string };

  // Opening Balances (Customers, Branch Currency Accounts & Products — Ledger Transfer Only for Accounts)
  saveOpeningBalanceCustomer: (input: {
    customerId: string;
    amount: number;
    date: string;
    isLedgerTransfer?: boolean;
    ledgerBookRef?: string;
    currencyCode?: string;
    notes?: string;
  }) => { ok: boolean; error?: string };
  saveOpeningBalanceCurrencyAccount: (input: {
    branchId?: string;
    accountName: string;
    currencyCode: string;
    amount: number;
    date: string;
    isLedgerTransfer: boolean;
    ledgerBookRef?: string;
    notes?: string;
  }) => { ok: boolean; error?: string };
  saveOpeningBalanceItem: (input: {
    itemId: string;
    warehouseId: string;
    quantity: number;
    unitCost: number;
    date: string;
    notes?: string;
  }) => { ok: boolean; error?: string };
  deleteOpeningBalance: (id: string) => { ok: boolean; error?: string };

  // Admin News Ticker Announcements
  saveTickerAnnouncement: (input: {
    id?: string;
    text: string;
    level: TickerLevel;
    branchId: string | 'all';
    isActive: boolean;
  }) => { ok: boolean; error?: string };
  toggleTickerAnnouncement: (id: string) => void;
  deleteTickerAnnouncement: (id: string) => void;

  // Customer Messaging Log (SMS / WhatsApp)
  logCustomerMessage: (input: {
    customerId: string;
    customerName: string;
    phone: string;
    channel: 'sms' | 'whatsapp';
    mode: 'auto' | 'manual';
    body: string;
  }) => void;

  // Alerts & Collections Center Lifecycle
  upsertAlertAction: (input: {
    alertKey: string;
    category: AlertActionCategory;
    status: AlertActionStatus;
    branchId?: string;
    entityId?: string;
    entityName?: string;
    promiseToPayDate?: string;
    promisedAmount?: number;
    baselineOverdueAtPromise?: number;
    snoozeUntil?: string;
    assignedToUserId?: string;
    resolutionNote?: string;
    dismissReason?: string;
  }) => { ok: boolean; error?: string };
  reopenAlertAction: (alertKey: string) => void;

  // Settings & Backup
  updateSettings: (partial: Partial<AppSettings>) => void;
  restoreBackup: (jsonText: string, options?: { markLicenseActivated?: boolean }) => { ok: boolean; error?: string };
  importFullDatabaseAndLogin: (params: {
    stateJson: string;
    selectedBranchId: string;
    username: string;
    password: string;
    sourceLabel?: string;
  }) => { ok: boolean; error?: string; branchName?: string; userFullName?: string };
  resetDemoData: () => void;

  // Offline-First Sync, Delta Merge & Post-Sync Tamper Alerts
  pendingLateModAlerts: LateModificationAlert[];
  updateSyncConfig: (partial: Partial<OrganizationSyncConfig>) => void;
  updateBranchDocRange: (branchId: string, start: number, end: number) => { ok: boolean; error?: string };
  updateBranchDriveSubfolder: (branchId: string, folderUrl: string) => void;
  resetBranchSyncCursor: (branchId: string) => void;
  exportOrganizationFile: (params: {
    orgSyncEmail: string;
    targetBranchId?: string | 'all';
  }) => { ok: true; pkg: OrganizationSetupPackage; json: string; filename: string } | { ok: false; error: string };
  importOrganizationFile: (params: {
    jsonText: string;
    selectedBranchId: string;
    username: string;
    password: string;
  }) => { ok: boolean; error?: string; branchName?: string; userFullName?: string };
  exportBranchDeltaPackage: (params?: {
    branchId?: string;
    includeAllBranchRecords?: boolean;
  }) => { ok: true; pkg: DeltaSyncPackage; json: string; filename: string } | { ok: false; error: string };
  mergeDeltaPackageJson: (params: {
    jsonText: string;
    policy?: LateEditMergePolicy;
    fileName?: string;
  }) => { ok: true; summary: MergeSummary; newAlerts: LateModificationAlert[] } | { ok: false; error: string };
  mergeDeltaBatchIncremental: (params: {
    candidates: IncomingSyncFileCandidate[];
    policy?: LateEditMergePolicy;
    folderKey?: string;
    ignoreTimestampCursor?: boolean;
  }) => BatchMergeResult;
  resolveLateModAlert: (params: {
    alertId: string;
    decision: 'approved' | 'reverted';
    reviewNote?: string;
  }) => { ok: boolean; error?: string };
  simulateDemoLateEditMerge: () => {
    ok: true;
    summary: MergeSummary;
    newAlerts: LateModificationAlert[];
  } | { ok: false; error: string };
}

const StoreContext = createContext<StoreContextValue | null>(null);

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function loadInitialState(): AppState {
  const seed = createCleanInitialState();
  const envSupaUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim();
  const envSupaKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();
  const ownerIdDefault = seed.settings.ownerUserId || 'usr-admin';

  try {
    let raw: string | null = null;
    const bridgeRaw = getAndroidBridge()?.loadSqliteState?.();
    if (bridgeRaw && bridgeRaw.trim().startsWith('{')) {
      raw = bridgeRaw;
    } else {
      raw = localStorage.getItem(STORAGE_KEY);
    }
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppState>;
      if (parsed && Array.isArray(parsed.branches) && Array.isArray(parsed.users) && parsed.settings) {
        const parsedSyncCfg = parsed.settings.syncConfig;
        const LEGACY_DEMO_BRANCH_IDS = new Set(['br-sanaa', 'br-ibb', 'br-dhamar', 'br-hodeidah']);
        const hasAnyRealRecords =
          (parsed.invoices?.length ?? 0) > 0 ||
          (parsed.vouchers?.length ?? 0) > 0 ||
          (parsed.customers?.length ?? 0) > 0 ||
          (parsed.suppliers?.length ?? 0) > 0 ||
          (parsed.items?.length ?? 0) > 0;
        const onlyLegacyDemoBranches =
          parsed.branches.length > 0 && parsed.branches.every((b) => LEGACY_DEMO_BRANCH_IDS.has(b.id));
        const cleanedBranches =
          !hasAnyRealRecords && onlyLegacyDemoBranches
            ? seed.branches
            : parsed.branches;
        const cleanedBranchIdSet = new Set(cleanedBranches.map((b) => b.id));
        const hasRealActiveAdmin = parsed.users.some(
          (u) => u.id !== 'usr-admin' && u.role === 'admin' && u.isActive
        );
        const rawUsers = hasRealActiveAdmin
          ? parsed.users.filter((u) => !(u.id === 'usr-admin' && !u.isActive))
          : parsed.users;
        const loadedState: AppState = {
          ...seed,
          ...parsed,
          branches: cleanedBranches,
          warehouses:
            !hasAnyRealRecords && onlyLegacyDemoBranches
              ? seed.warehouses
              : (parsed.warehouses || seed.warehouses).filter((w) => cleanedBranchIdSet.has(w.branchId)),
          cashboxes:
            !hasAnyRealRecords && onlyLegacyDemoBranches
              ? seed.cashboxes
              : (parsed.cashboxes || seed.cashboxes).filter((cb) => cleanedBranchIdSet.has(cb.branchId)),
          users: rawUsers,
          subscriptions: Array.isArray(parsed.subscriptions) ? parsed.subscriptions : seed.subscriptions,
          ownerConfig: (() => {
            const LEGACY_PASS_HASH =
              'e062911248a93bed135c1d7da1a0e5b59a76d2af52ab156fcc2011d0d3636aec';
            const LEGACY_KEY_HASH =
              '02a067e8519befe15a1acf8cb7661b113fc6e1752f765901ca2492bd2de26f6d';
            const mergedOwner = parsed.ownerConfig
              ? { ...seed.ownerConfig, ...parsed.ownerConfig }
              : seed.ownerConfig;
            return {
              ...mergedOwner,
              ownerPortalPasswordHash:
                !mergedOwner.ownerPortalPasswordHash ||
                mergedOwner.ownerPortalPasswordHash === LEGACY_PASS_HASH
                  ? DEFAULT_OWNER_PASSWORD_HASH
                  : mergedOwner.ownerPortalPasswordHash,
              ownerPortalActivationKeyHash:
                !mergedOwner.ownerPortalActivationKeyHash ||
                mergedOwner.ownerPortalActivationKeyHash === LEGACY_KEY_HASH
                  ? DEFAULT_OWNER_MASTER_KEY_HASH
                  : mergedOwner.ownerPortalActivationKeyHash,
            };
          })(),
          currencies: Array.isArray(parsed.currencies) ? parsed.currencies : seed.currencies,
          remittances: Array.isArray(parsed.remittances) ? parsed.remittances : seed.remittances,
          checks: Array.isArray(parsed.checks) ? parsed.checks : seed.checks,
          quotes: Array.isArray(parsed.quotes) ? parsed.quotes : seed.quotes,
          employees: Array.isArray(parsed.employees) ? parsed.employees : seed.employees,
          roles:
            Array.isArray(parsed.roles) && parsed.roles.length > 0
              ? parsed.roles
              : createDefaultRoleDefinitions(ownerIdDefault),
          productLedger: Array.isArray(parsed.productLedger) ? parsed.productLedger : [],
          cashTransfers: Array.isArray(parsed.cashTransfers) ? parsed.cashTransfers : [],
          transferReconciliations: Array.isArray(parsed.transferReconciliations)
            ? parsed.transferReconciliations
            : [],
          branchApprovals: Array.isArray(parsed.branchApprovals) ? parsed.branchApprovals : [],
          dailyShiftClosings: Array.isArray(parsed.dailyShiftClosings)
            ? parsed.dailyShiftClosings
            : [],
          syncOutbox: Array.isArray(parsed.syncOutbox) ? dedupeSyncOutbox(parsed.syncOutbox) : [],
          deviceSessions: Array.isArray(parsed.deviceSessions) ? parsed.deviceSessions : [],
          journalEntries: Array.isArray(parsed.journalEntries) ? parsed.journalEntries : [],
          stockRequests: Array.isArray(parsed.stockRequests) ? parsed.stockRequests : [],
          appNotifications: Array.isArray(parsed.appNotifications) ? parsed.appNotifications : [],
          reminders: Array.isArray(parsed.reminders) ? parsed.reminders : seed.reminders,
          networkPartners: Array.isArray(parsed.networkPartners) ? parsed.networkPartners : seed.networkPartners,
          warehouseEntries: Array.isArray(parsed.warehouseEntries) ? parsed.warehouseEntries : seed.warehouseEntries,
          tickerAnnouncements: Array.isArray(parsed.tickerAnnouncements) ? parsed.tickerAnnouncements : seed.tickerAnnouncements,
          ownerBroadcasts: Array.isArray(parsed.ownerBroadcasts) ? parsed.ownerBroadcasts : seed.ownerBroadcasts || [],
          messageLogs: Array.isArray(parsed.messageLogs) ? parsed.messageLogs : seed.messageLogs,
          openingBalances: Array.isArray(parsed.openingBalances) ? parsed.openingBalances : seed.openingBalances,
          attendanceRecords: Array.isArray(parsed.attendanceRecords) ? parsed.attendanceRecords : seed.attendanceRecords,
          holidays: Array.isArray(parsed.holidays) ? parsed.holidays : seed.holidays,
          stocktakeReports: Array.isArray(parsed.stocktakeReports) ? parsed.stocktakeReports : seed.stocktakeReports,
          settings: {
            ...seed.settings,
            ...parsed.settings,
            ownerUserId: parsed.settings.ownerUserId || ownerIdDefault,
            hasRegisteredAccount:
              parsed.settings.hasRegisteredAccount ??
              (hasRealActiveAdmin ||
                hasAnyRealRecords ||
                parsed.branches.some((b) => b.id !== 'br-main' && !LEGACY_DEMO_BRANCH_IDS.has(b.id))),
            syncConfig: (() => {
              const savedBinding = loadDeviceBranchBinding();
              return {
                ...(seed.settings.syncConfig || getDefaultSyncConfig(parsed.settings.companyEmail)),
                ...(parsedSyncCfg || {}),
                tenantId:
                  parsedSyncCfg?.tenantId ||
                  savedBinding?.tenantId ||
                  parsed.settings.ownerUserId ||
                  ownerIdDefault,
                deviceRole: parsedSyncCfg?.lockedBranchId
                  ? 'branch_offline'
                  : savedBinding
                    ? 'branch_offline'
                    : parsedSyncCfg?.deviceRole || 'hq_admin',
                lockedBranchId: parsedSyncCfg?.lockedBranchId || savedBinding?.branchId,
                supabaseUrl: sanitizeCloudUrl(parsedSyncCfg?.supabaseUrl || envSupaUrl),
                supabaseAnonKey:
                  parsedSyncCfg?.supabaseAnonKey || envSupaKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY,
                autoSyncEnabled: parsedSyncCfg?.autoSyncEnabled === true,
                syncIntervalSec: parsedSyncCfg?.syncIntervalSec || 60,
              };
            })(),
            alertSchedule: { ...seed.settings.alertSchedule!, ...(parsed.settings.alertSchedule || {}) },
            messaging: { ...seed.settings.messaging!, ...(parsed.settings.messaging || {}) },
            defaultWorkSchedule: {
              ...seed.settings.defaultWorkSchedule!,
              ...(parsed.settings.defaultWorkSchedule || {}),
            },
            expenseCategories:
              Array.isArray(parsed.settings.expenseCategories) && parsed.settings.expenseCategories.length > 0
                ? parsed.settings.expenseCategories
                : seed.settings.expenseCategories,
          },
        };
        const secureSession = getSecureCloudSession();
        const sanitizedLoaded = sanitizeStateForStorage({
          ...loadedState,
          accounts: ensureEssentialChartOfAccounts(loadedState.accounts || []),
        });
        if (secureSession?.accessToken && sanitizedLoaded.settings.syncConfig) {
          return runIncrementalStateMigrations({
            ...sanitizedLoaded,
            settings: {
              ...sanitizedLoaded.settings,
              syncConfig: {
                ...sanitizedLoaded.settings.syncConfig,
                supabaseAccessToken: secureSession.accessToken,
                supabaseRefreshToken: secureSession.refreshToken,
              },
            },
          }).state;
        }
        return runIncrementalStateMigrations(sanitizedLoaded).state;
      }
    }
  } catch {
    // fallback to seed
  }
  return runIncrementalStateMigrations({
    ...seed,
    roles: seed.roles && seed.roles.length > 0 ? seed.roles : createDefaultRoleDefinitions(ownerIdDefault),
    productLedger: seed.productLedger || [],
    cashTransfers: seed.cashTransfers || [],
    transferReconciliations: seed.transferReconciliations || [],
    branchApprovals: seed.branchApprovals || [],
    dailyShiftClosings: seed.dailyShiftClosings || [],
    syncOutbox: seed.syncOutbox || [],
    journalEntries: seed.journalEntries || [],
    stockRequests: seed.stockRequests || [],
    appNotifications: seed.appNotifications || [],
    ownerBroadcasts: seed.ownerBroadcasts || [],
    settings: {
      ...seed.settings,
      ownerUserId: ownerIdDefault,
      syncConfig: {
        ...(seed.settings.syncConfig || getDefaultSyncConfig(seed.settings.companyEmail)),
        tenantId:
          seed.settings.syncConfig?.tenantId ||
          loadDeviceBranchBinding()?.tenantId ||
          ownerIdDefault,
        lockedBranchId: loadDeviceBranchBinding()?.branchId || seed.settings.syncConfig?.lockedBranchId,
        deviceRole: loadDeviceBranchBinding() ? 'branch_offline' : seed.settings.syncConfig?.deviceRole || 'hq_admin',
        supabaseUrl: sanitizeCloudUrl(envSupaUrl || seed.settings.syncConfig?.supabaseUrl),
        supabaseAnonKey:
          envSupaKey || seed.settings.syncConfig?.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY,
        autoSyncEnabled: false,
        syncIntervalSec: 60,
      },
    },
  }).state;
}

function loadInitialSession(_state: AppState): UserAccount | null {
  // القفل الإلزامي عند إغلاق أو إعادة فتح التطبيق:
  // نمسح أي مؤشر جلسة مستخدم قديم في localStorage حتى يطلب النظام كلمة المرور دائماً
  // مع الإبقاء التام على ارتباط الفرع (DEVICE_BRANCH_BINDING_KEY) وقاعدة البيانات المشفرة دون أي مساس.
  try {
    localStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(OWNER_SESSION_KEY);
    localStorage.removeItem(PLATFORM_OWNER_SESSION_KEY);
  } catch {
    // ignore
  }
  return null;
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [state, rawSetState] = useState<AppState>(() => {
    const initial = loadInitialState();
    const res = backfillJournalEntriesFromState(initial, { id: 'system', fullName: 'الترحيل التلقائي' });
    return res.addedCount > 0 ? { ...initial, journalEntries: res.entries } : initial;
  });
  const setState: React.Dispatch<React.SetStateAction<AppState>> = React.useCallback((updater) => {
    rawSetState((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      if (
        next.auditLogs &&
        next.auditLogs !== prev.auditLogs &&
        next.auditLogs.length > prev.auditLogs.length
      ) {
        const addedCount = next.auditLogs.length - prev.auditLogs.length;
        const newEntries = next.auditLogs.slice(0, addedCount);
        const chainedReversed: AuditLogEntry[] = [];
        let prevLog: AuditLogEntry | null = prev.auditLogs[0] ?? null;
        for (let i = newEntries.length - 1; i >= 0; i--) {
          const rawEntry = newEntries[i];
          const chained: AuditLogEntry = rawEntry.rowHash
            ? rawEntry
            : buildChainedAuditEntry({
                id: rawEntry.id,
                timestamp: rawEntry.timestamp,
                branchId: rawEntry.branchId,
                userId: rawEntry.userId,
                userName: rawEntry.userName,
                userRole: rawEntry.userRole,
                action: rawEntry.action,
                entityType: rawEntry.entityType,
                entityId: rawEntry.entityId,
                entityLabel: rawEntry.entityLabel,
                oldValue: rawEntry.oldValue,
                newValue: rawEntry.newValue,
                notes: rawEntry.notes,
                isAdminOverride: rawEntry.isAdminOverride,
                fieldChanges: rawEntry.fieldChanges,
                targetNav: rawEntry.targetNav,
                targetTab: rawEntry.targetTab,
                targetRecordId: rawEntry.targetRecordId,
                severity: rawEntry.severity,
                previousLog: prevLog,
              });
          if (rawEntry.acknowledgedByUserIds) {
            chained.acknowledgedByUserIds = rawEntry.acknowledgedByUserIds;
          }
          chainedReversed.push(chained);
          prevLog = chained;
        }
        const combinedLogs = [...chainedReversed.reverse(), ...next.auditLogs.slice(addedCount)];
        const maxAuditLogs =
          next.settings.memoryMode === 'developer_full' ? 5000 : 1500;
        return {
          ...next,
          auditLogs:
            combinedLogs.length > maxAuditLogs
              ? combinedLogs.slice(0, maxAuditLogs)
              : combinedLogs,
        };
      }
      return next;
    });
  }, []);
  const [currentUserId, setCurrentUserId] = useState<string | null>(() => {
    const initial = loadInitialState();
    return loadInitialSession(initial)?.id ?? null;
  });
  const [activeBranchId, setActiveBranchIdState] = useState<string | 'all'>(() => {
    const initial = loadInitialState();
    const locked = initial.settings.syncConfig?.lockedBranchId;
    if (locked && initial.branches.some((b) => b.id === locked)) {
      return locked;
    }
    const u = loadInitialSession(initial);
    if (!u) return 'all';
    return u.role === 'admin' ? 'all' : u.branchId;
  });
  const [activeNav, setActiveNav] = useState<NavSection>('dashboard');
  const [deepLink, setDeepLink] = useState<DeepLinkTarget | null>(null);
  const [alertsModalOpen, setAlertsModalOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // الترحيل التلقائي: أي فاتورة أو سند بدون قيد يومي يُرحّل تلقائياً بعد الاستيراد أو المزامنة أو الاستعادة
  useEffect(() => {
    const invCount = state.invoices.length;
    const vCount = state.vouchers.length;
    if (invCount === 0 && vCount === 0) return;
    const res = backfillJournalEntriesFromState(state, { id: 'system', fullName: 'الترحيل التلقائي' });
    if (res.addedCount > 0) {
      rawSetState((prev) => {
        const recheck = backfillJournalEntriesFromState(prev, { id: 'system', fullName: 'الترحيل التلقائي' });
        return recheck.addedCount > 0 ? { ...prev, journalEntries: recheck.entries } : prev;
      });
    }
  }, [state.invoices.length, state.vouchers.length, state.journalEntries?.length]);
  const [isOwnerPortal, setIsOwnerPortal] = useState<boolean>(false);
  const [isOwnerPreviewingSubscriber, setIsOwnerPreviewingSubscriber] = useState(false);
  const [isPlatformOwnerSession, setIsPlatformOwnerSession] = useState<boolean>(false);
  const [connectivity, setConnectivity] = useState<ConnectivitySnapshot>({
    isOnline: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
    isReachable: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
    checkedAt: Date.now(),
    source: 'navigator',
  });
  const [isCloudSyncing, setIsCloudSyncing] = useState(false);
  const [lastCloudSyncSummary, setLastCloudSyncSummary] = useState<CloudSyncSummary | null>(null);
  const [platformOverviewStats, setPlatformOverviewStats] = useState<PlatformOverviewStats | null>(null);
  const [ownerCloudStatus, setOwnerCloudStatus] = useState<{
    state: 'connected' | 'offline' | 'auth_needed';
    error?: string;
    lastCheckedAt?: string;
  }>(() => {
    const online = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
    if (!online) return { state: 'offline' };
    return {
      state: state.settings.syncConfig?.supabaseAccessToken ? 'connected' : 'auth_needed',
    };
  });

  const todayIso = useMemo(() => getTodayIso(), []);
  const stateRef = React.useRef<AppState>(state);
  stateRef.current = state;

  const currentUser = useMemo(
    () => (currentUserId ? state.users.find((u) => u.id === currentUserId) ?? null : null),
    [currentUserId, state.users]
  );

  // تفعيل FLAG_SECURE تلقائياً في شاشات كلمات المرور والرواتب وسجل الرقابة والإدارة وبوابة المطور
  useEffect(() => {
    const needsSecureScreen =
      !currentUserId ||
      isOwnerPortal ||
      activeNav === 'audit_log' ||
      activeNav === 'operations_hub' ||
      activeNav === 'admin';
    setNativeSecureScreen(needsSecureScreen);
  }, [currentUserId, isOwnerPortal, activeNav]);

  // القفل التلقائي القابل للضبط من الإعدادات (الافتراضي: 5 دقائق — القفل الفوري عند زر تسجيل الخروج فقط أو عند اختيار «فوري»)
  useEffect(() => {
    if (!currentUserId && !isOwnerPortal) return;
    const timeoutMins =
      typeof state.settings.autoLockTimeoutMinutes === 'number'
        ? state.settings.autoLockTimeoutMinutes
        : 5;
    const IDLE_LOCK_MS = timeoutMins === 0 ? 5_000 : timeoutMins * 60 * 1000;
    const BACKGROUND_LOCK_MS = timeoutMins === 0 ? 1_000 : timeoutMins * 60 * 1000;
    let lastActivity = Date.now();
    let hiddenAt: number | null = null;

    const clearSessionKeepBranch = () => {
      setCurrentUserId(null);
      setAlertsModalOpen(false);
      setIsOwnerPreviewingSubscriber(false);
      setIsPlatformOwnerSession(false);
      setIsOwnerPortal(false);
      try {
        localStorage.removeItem(SESSION_KEY);
        localStorage.removeItem(OWNER_SESSION_KEY);
        localStorage.removeItem(PLATFORM_OWNER_SESSION_KEY);
      } catch {
        // ignore
      }
    };

    const bumpActivity = () => {
      lastActivity = Date.now();
    };
    const onVisibility = () => {
      if (document.hidden) {
        hiddenAt = Date.now();
      } else if (hiddenAt && Date.now() - hiddenAt >= BACKGROUND_LOCK_MS) {
        clearSessionKeepBranch();
      } else {
        hiddenAt = null;
        lastActivity = Date.now();
      }
    };

    const win = window as unknown as {
      __alkahlaniOnAppResume?: (elapsedMs: number) => void;
    };
    win.__alkahlaniOnAppResume = (elapsedMs: number) => {
      if (Number(elapsedMs) >= BACKGROUND_LOCK_MS) {
        clearSessionKeepBranch();
      }
    };

    const events = ['pointerdown', 'keydown', 'touchstart', 'scroll'];
    for (const ev of events) {
      window.addEventListener(ev, bumpActivity, { passive: true });
    }
    document.addEventListener('visibilitychange', onVisibility);
    const intervalId = window.setInterval(() => {
      if (Date.now() - lastActivity >= IDLE_LOCK_MS) {
        clearSessionKeepBranch();
      }
    }, 15_000);

    return () => {
      for (const ev of events) {
        window.removeEventListener(ev, bumpActivity);
      }
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(intervalId);
      delete win.__alkahlaniOnAppResume;
    };
  }, [currentUserId, isOwnerPortal, state.settings.autoLockTimeoutMinutes]);

  const syncOutboxCount = useMemo(
    () =>
      (state.syncOutbox || []).filter(
        (o) =>
          o.status !== 'synced' &&
          (!currentUser || currentUser.role === 'admin' || o.branchId === currentUser.branchId)
      ).length,
    [state.syncOutbox, currentUser]
  );

  const pendingSyncBreakdown = useMemo(
    () =>
      buildPendingSyncBreakdown(
        state,
        currentUser && currentUser.role !== 'admin' ? currentUser.branchId : 'all'
      ),
    [state, currentUser]
  );

  const subscriptionAccess = useMemo(() => {
    const tenant = resolveTenantId(state);
    const matchedSub = (state.subscriptions || []).find(
      (s) =>
        (s.tenantId && s.tenantId === tenant) ||
        s.officeName.trim() === state.settings.companyName.trim()
    );
    if (!matchedSub) {
      return { isReadOnly: false };
    }
    const evalRes = evaluateSubscriptionAccess(matchedSub, todayIso);
    return {
      isReadOnly: !evalRes.ok,
      reason: evalRes.error,
      daysLeft: daysRemaining(matchedSub.endDate, todayIso),
    };
  }, [state, todayIso]);

  const ensureWriteAllowed = (dateIso?: string, branchId?: string | null): { ok: boolean; error?: string } => {
    if (!isOwnerPortal && subscriptionAccess.isReadOnly) {
      return {
        ok: false,
        error:
          subscriptionAccess.reason ||
          'الاشتراك منتهٍ أو موقوف — النظام في وضع القراءة فقط (يُسمح بالعرض والطباعة وتصدير النسخ الاحتياطية).',
      };
    }
    if (dateIso) {
      const lockRes = checkPeriodLock({
        dateIso,
        branchId,
        lockedUntilDate: state.settings.lockedUntilDate,
        branchLockedDates: state.settings.branchLockedDates,
      });
      if (lockRes.locked) {
        return { ok: false, error: lockRes.error };
      }
    }
    return { ok: true };
  };

  const offlineSyncHealth = useMemo(() => {
    const rawLastSync =
      lastCloudSyncSummary?.syncedAtIso ||
      state.settings.syncConfig?.lastOnlinePushAt ||
      state.settings.syncConfig?.lastOnlinePullAt;
    const parsedMs =
      typeof rawLastSync === 'number'
        ? rawLastSync
        : rawLastSync
          ? Date.parse(String(rawLastSync))
          : NaN;
    return evaluateOfflineSyncHealth({
      lastOnlineSyncMs: Number.isFinite(parsedMs) ? parsedMs : null,
      nowSystemMs: Date.now(),
      trustedNowMs: getTrustedEpochMs(),
    });
  }, [
    lastCloudSyncSummary?.syncedAtIso,
    state.settings.syncConfig?.lastOnlinePushAt,
    state.settings.syncConfig?.lastOnlinePullAt,
    state.invoices.length,
    state.vouchers.length,
  ]);

  const lastAutoSnapMsRef = React.useRef<number>(0);

  // Single Source of Truth persistence:
  // - On Android SQLCipher runtime: keep ONLY SQLCipher + tiny session pointers in EncryptedSharedPreferences (no duplicated full localStorage copy).
  // - Full backups are strictly ANNUAL (once per year) or MANUAL by admin only (no continuous 5-min / daily full backup bloat).
  useEffect(() => {
    const syncToken = state.settings.syncConfig?.supabaseAccessToken;
    const refreshToken = state.settings.syncConfig?.supabaseRefreshToken;
    if (syncToken) {
      setSecureCloudSession({ accessToken: syncToken, refreshToken });
    }
    const sanitized = sanitizeStateForStorage(state);
    let serialized = '';
    try {
      serialized = JSON.stringify(sanitized);
      const androidBridge = (
        window as unknown as {
          AlKahlaniAndroid?: { saveSqliteState?: (json: string, sum: string) => boolean };
        }
      ).AlKahlaniAndroid;
      if (androidBridge && typeof androidBridge.saveSqliteState === 'function') {
        // Android SQLCipher owns full persistence; mirror asynchronously below without duplicating in localStorage
      } else {
        localStorage.setItem(STORAGE_KEY, serialized);
      }
    } catch (storageErr) {
      if (!(window as unknown as { __alkQuotaWarned?: boolean }).__alkQuotaWarned) {
        (window as unknown as { __alkQuotaWarned?: boolean }).__alkQuotaWarned = true;
        console.warn('localStorage quota reached; relying on durable IndexedDB/SQLite mirror.', storageErr);
        pushToast(
          'warning',
          'ذاكرة المتصفح المحلية امتلأت (5MB) — يتم الحفظ في القاعدة المتينة. يرجى تصدير نسخة احتياطية وأرشفة السنة السابقة.'
        );
      }
    }
    if (!serialized) return;
    const timer = window.setTimeout(() => {
      void mirrorStateToDurableStorage(serialized);
      const policy = sanitized.settings.backupPolicy || 'annual_only';
      const currentYear = new Date().getUTCFullYear();
      const annualDue =
        policy === 'annual_only' &&
        (!sanitized.settings.lastAnnualBackupYear ||
          sanitized.settings.lastAnnualBackupYear < currentYear);
      // Only perform automatic full safety snapshot once per year (annual close policy) — never continuously every 5 min
      if (annualDue && lastAutoSnapMsRef.current === 0) {
        lastAutoSnapMsRef.current = Date.now();
        void saveSafetySnapshot(sanitized, `نسخة إقفال سنوي ${currentYear}`);
        try {
          localStorage.setItem('alkahlani_last_auto_local_backup_iso', new Date().toISOString());
        } catch {
          // ignore
        }
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [state]);

  // Annual-only folder backup check (daily automatic full backup stopped per storage bloat policy)
  const dailyFolderBackupRunningRef = React.useRef(false);
  useEffect(() => {
    const checkAndRunAnnualFolderBackup = async () => {
      if (dailyFolderBackupRunningRef.current) return;
      const cur = stateRef.current;
      // Full backup allowed automatically ONCE per year only when backupPolicy is 'annual_only'
      if (cur.settings.backupPolicy === 'manual_only') return;
      const currentYear = new Date().getUTCFullYear();
      if (cur.settings.lastAnnualBackupYear && cur.settings.lastAnnualBackupYear >= currentYear) {
        return;
      }
      const todayStr = getTodayIso();
      if (!todayStr.endsWith('-12-31')) return;
      const folderName = cur.settings.autoBackupFolderName || (await getConfiguredAutoBackupFolderName());
      if (!folderName) return;

      dailyFolderBackupRunningRef.current = true;
      try {
        const res = await writeBackupToConfiguredFolder(cur, { todayIso: todayStr });
        if (res.ok) {
          setState((prev) => ({
            ...prev,
            settings: {
              ...prev.settings,
              autoBackupFolderName: res.folderName,
              lastAnnualBackupYear: currentYear,
              lastAutoDailyFolderBackupDate: todayStr,
            },
          }));
          pushToast('success', `تم إنشاء النسخة الاحتياطية السنوية في مجلد: ${res.folderName}`);
        }
      } finally {
        dailyFolderBackupRunningRef.current = false;
      }
    };

    const startupTimer = window.setTimeout(() => {
      void checkAndRunAnnualFolderBackup();
    }, 8000);
    const intervalId = window.setInterval(() => {
      void checkAndRunAnnualFolderBackup();
    }, 3600_000);

    return () => {
      window.clearTimeout(startupTimer);
      window.clearInterval(intervalId);
    };
  }, []);

  // Sync theme & font size classes on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (state.settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    root.classList.remove('font-size-sm', 'font-size-md', 'font-size-lg');
    root.classList.add(`font-size-${state.settings.fontSize || 'md'}`);
    root.classList.remove('ui-density-compact', 'ui-density-comfortable', 'ui-density-spacious');
    root.classList.add(`ui-density-${state.settings.uiDensity || 'comfortable'}`);
    root.classList.remove('ui-radius-sharp', 'ui-radius-rounded', 'ui-radius-soft');
    root.classList.add(`ui-radius-${state.settings.uiCardRadius || 'rounded'}`);
    root.dataset.brandTheme = state.settings.themeColor || 'navy';
  }, [
    state.settings.theme,
    state.settings.fontSize,
    state.settings.uiDensity,
    state.settings.uiCardRadius,
    state.settings.themeColor,
  ]);

  const setActiveBranchId = (id: string | 'all') => {
    if (!currentUser) return;
    const locked = state.settings.syncConfig?.lockedBranchId;
    if (locked && state.branches.some((b) => b.id === locked)) {
      setActiveBranchIdState(locked);
      return;
    }
    if (currentUser.role !== 'admin') {
      const accessible = getUserAccessibleBranchIds(currentUser, state.branches);
      if (id !== 'all' && accessible.includes(id)) {
        setActiveBranchIdState(id);
      } else {
        setActiveBranchIdState(currentUser.branchId);
      }
      return;
    }
    setActiveBranchIdState(id);
  };

  // Concrete branch where new documents are recorded (Section 2: user's working branch, or admin's currently filtered branch if explicitly chosen)
  const workingBranchId = useMemo(() => {
    const locked = state.settings.syncConfig?.lockedBranchId;
    if (locked && state.branches.some((b) => b.id === locked)) {
      return locked;
    }
    if (!currentUser) return state.branches[0]?.id ?? 'br-sanaa';
    if (currentUser.role === 'admin') {
      return activeBranchId === 'all' ? currentUser.branchId : activeBranchId;
    }
    const accessible = getUserAccessibleBranchIds(currentUser, state.branches);
    if (activeBranchId !== 'all' && accessible.includes(activeBranchId)) {
      return activeBranchId;
    }
    return currentUser.branchId;
  }, [currentUser, activeBranchId, state.branches, state.settings.syncConfig?.lockedBranchId]);

  const alerts = useMemo(() => {
    if (!currentUser) {
      return { overdueCustomers: [], lowStockItems: [], pendingTransfersCount: 0 };
    }
    return computeSystemAlerts(
      state,
      activeBranchId,
      currentUser.role,
      currentUser.branchId,
      todayIso
    );
  }, [state, activeBranchId, currentUser, todayIso]);

  const pushToast = (kind: ToastMessage['kind'], text: string) => {
    const id = makeId('toast');
    setToasts((prev) => [...prev.slice(-3), { id, kind, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  };

  const dismissToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  const inferNavFromEntityType = (entityType: string): NavSection | undefined => {
    if (entityType.includes('مبيعات') && entityType.includes('مردود')) return 'sales_return';
    if (entityType.includes('مشتريات') && entityType.includes('مردود')) return 'purchases_return';
    if (entityType.includes('مبيعات')) return 'sales';
    if (entityType.includes('مشتريات')) return 'purchases';
    if (entityType.includes('فاتورة')) return 'sales';
    if (entityType.includes('سند')) return 'vouchers';
    if (entityType.includes('عميل') || entityType.includes('مورد')) return 'parties';
    if (entityType.includes('منطقة')) return 'regions';
    if (entityType.includes('صندوق') || entityType.includes('حساب') || entityType.includes('افتتاحي')) return 'accounting';
    if (entityType.includes('مخزن') || entityType.includes('نقل مخزني') || entityType.includes('إذن إدخال') || entityType.includes('توريد') || entityType.includes('جرد')) return 'warehouses';
    if (entityType.includes('صنف')) return 'inventory';
    if (entityType.includes('موظف') || entityType.includes('دوام') || entityType.includes('حضور') || entityType.includes('استئذان') || entityType.includes('انصراف') || entityType.includes('رواتب')) return 'operations_hub';
    if (entityType.includes('مستخدم') || entityType.includes('فرع')) return 'admin';
    return undefined;
  };

  const makeAudit = (
    user: UserAccount,
    action: AuditAction,
    entityType: string,
    entityId: string,
    entityLabel: string,
    oldValue: string | null,
    newValue: string | null,
    branchId: string | null = workingBranchId,
    notes?: string,
    extra?: {
      fieldChanges?: FieldChangeDiff[];
      targetNav?: NavSection;
      targetTab?: string;
      targetRecordId?: string;
      isAdminOverride?: boolean;
    }
  ): AuditLogEntry => {
    const autoOverride =
      extra?.isAdminOverride ??
      (user.role === 'admin' &&
        Boolean(branchId) &&
        (action === 'update' ||
          action === 'delete' ||
          action === 'override' ||
          (action === 'create' && branchId !== user.branchId)));
    const adminBannerNote =
      autoOverride && (!notes || !notes.includes('تم دخول الادمن'))
        ? notes
          ? `تم دخول الادمن وعدل البيانات — ${notes}`
          : 'تم دخول الادمن وعدل البيانات'
        : notes;
    const inferredNav = extra?.targetNav ?? inferNavFromEntityType(entityType);
    const inferredTab =
      extra?.targetTab ??
      (entityType.includes('صندوق')
        ? 'cashboxes'
        : entityType.includes('افتتاحي')
        ? 'opening_balances'
        : undefined);
    const inferredSeverity: 'info' | 'warning' | 'critical' =
      action === 'delete' || action === 'override' || action === 'login_failed' || autoOverride
        ? 'critical'
        : action === 'update' || action === 'restore'
          ? 'warning'
          : 'info';
    return {
      id: makeId('aud'),
      timestamp: new Date().toISOString(),
      branchId,
      userId: user.id,
      userName: user.fullName,
      userRole: user.role,
      action,
      entityType,
      entityId,
      entityLabel,
      oldValue,
      newValue,
      notes: adminBannerNote,
      isAdminOverride: autoOverride,
      severity: inferredSeverity,
      fieldChanges: extra?.fieldChanges,
      targetNav: inferredNav,
      targetTab: inferredTab,
      targetRecordId: extra?.targetRecordId ?? entityId,
      acknowledgedByUserIds: [],
    };
  };

  const makeNotification = (params: {
    category: AppNotificationCategory;
    title: string;
    message: string;
    branchId?: string;
    targetUserId?: string;
    severity?: AppNotification['severity'];
    referenceNav?: NavSection;
    referenceId?: string;
  }): AppNotification => ({
    id: makeId('ntf'),
    category: params.category,
    title: params.title,
    message: params.message,
    branchId: params.branchId,
    targetUserId: params.targetUserId,
    severity: params.severity || 'info',
    referenceNav: params.referenceNav,
    referenceId: params.referenceId,
    isRead: false,
    createdAt: getTrustedIsoTimestamp(),
  });

  const jumpToRecord: StoreContextValue['jumpToRecord'] = (target) => {
    if (target.branchId && currentUser && hasPermission(currentUser, 'canViewAllBranches')) {
      setActiveBranchIdState(target.branchId);
    }
    setActiveNav(target.nav);
    setDeepLink({ ...target, nonce: Date.now() + Math.random() });
  };

  const clearDeepLink = () => setDeepLink(null);

  const cashboxAlerts = useMemo(() => {
    const visibleCashboxes =
      !currentUser
        ? []
        : hasPermission(currentUser, 'canViewAllBranches')
        ? activeBranchId === 'all'
          ? state.cashboxes
          : state.cashboxes.filter((c) => c.branchId === activeBranchId)
        : state.cashboxes.filter((c) => c.branchId === currentUser.branchId);
    return computeCashboxAlerts({
      cashboxes: visibleCashboxes,
      branches: state.branches,
      todayIso,
      schedule: state.settings.alertSchedule,
    });
  }, [state.cashboxes, state.branches, currentUser, activeBranchId, todayIso, state.settings.alertSchedule]);

  const duplicateAlerts = useMemo(() => {
    if (!currentUser) return [];
    const allowAll = hasPermission(currentUser, 'canViewAllBranches');
    const scope = <T extends { branchId: string | null }>(arr: T[]) =>
      allowAll
        ? activeBranchId === 'all'
          ? arr
          : arr.filter((x) => x.branchId === activeBranchId || x.branchId === null)
        : arr.filter((x) => x.branchId === currentUser.branchId || x.branchId === null);
    return detectDuplicates({
      invoices: scope(state.invoices),
      customers: scope(state.customers),
      suppliers: scope(state.suppliers),
      accounts: scope(state.accounts),
      vouchers: scope(state.vouchers),
      branches: state.branches,
    });
  }, [
    currentUser,
    activeBranchId,
    state.invoices,
    state.customers,
    state.suppliers,
    state.accounts,
    state.vouchers,
    state.branches,
  ]);

  const unseenAdminOverrides = useMemo(() => {
    if (!currentUser || currentUser.role === 'admin') return [];
    return state.auditLogs.filter(
      (l) =>
        l.isAdminOverride &&
        l.branchId === currentUser.branchId &&
        !(l.acknowledgedByUserIds || []).includes(currentUser.id)
    );
  }, [state.auditLogs, currentUser]);

  const acknowledgeAdminOverride = (auditId: string) => {
    if (!currentUser) return;
    setState((prev) => ({
      ...prev,
      auditLogs: prev.auditLogs.map((l) =>
        l.id === auditId
          ? { ...l, acknowledgedByUserIds: [...new Set([...(l.acknowledgedByUserIds || []), currentUser.id])] }
          : l
      ),
    }));
  };

  const markNotificationRead: StoreContextValue['markNotificationRead'] = (notificationId) => {
    setState((prev) => ({
      ...prev,
      appNotifications: (prev.appNotifications || []).map((n) =>
        n.id === notificationId ? { ...n, isRead: true } : n
      ),
    }));
  };

  const markAllNotificationsRead: StoreContextValue['markAllNotificationsRead'] = () => {
    setState((prev) => ({
      ...prev,
      appNotifications: (prev.appNotifications || []).map((n) => ({ ...n, isRead: true })),
    }));
  };

  const pendingLateModAlerts = useMemo<LateModificationAlert[]>(() => {
    return (state.lateModAlerts || []).filter((a) => a.status === 'pending_review');
  }, [state.lateModAlerts]);

  const pendingStocktakeAlerts = useMemo<StocktakeReport[]>(() => {
    return getPendingStocktakeAlerts(state.stocktakeReports || []);
  }, [state.stocktakeReports]);

  const refreshCloudTokenNow: StoreContextValue['refreshCloudTokenNow'] = async () => {
    const resolved = resolveSupabaseConfig(stateRef.current.settings.syncConfig);
    const refreshToken = stateRef.current.settings.syncConfig?.supabaseRefreshToken;
    if (!refreshToken) return false;
    const res = await refreshSupabaseSession({
      supabaseUrl: resolved.supabaseUrl,
      supabaseAnonKey: resolved.supabaseAnonKey,
      refreshToken,
    });
    if (!res.ok) return false;
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        syncConfig: {
          ...(prev.settings.syncConfig || getDefaultSyncConfig(prev.settings.companyEmail)),
          supabaseUrl: resolved.supabaseUrl,
          supabaseAnonKey: resolved.supabaseAnonKey,
          supabaseAccessToken: res.session.accessToken,
          supabaseRefreshToken: res.session.refreshToken || refreshToken,
          supabaseTokenExpiresAt: res.session.expiresAt,
          ...(res.session.userId ? { cloudUserId: res.session.userId } : {}),
          ...(res.session.email ? { cloudAuthEmail: res.session.email } : {}),
        },
      },
    }));
    return true;
  };

  const signInCloudSession: StoreContextValue['signInCloudSession'] = async (email, password) => {
    const resolved = resolveSupabaseConfig(stateRef.current.settings.syncConfig);
    const res = await signInWithSupabasePassword({
      supabaseUrl: resolved.supabaseUrl,
      supabaseAnonKey: resolved.supabaseAnonKey,
      email,
      password,
    });
    if (!res.ok) {
      pushToast('error', res.error);
      return {
        ok: false,
        error: res.error,
        requiresEmailConfirmation: res.requiresEmailConfirmation,
      };
    }
    setState((prev) => {
      const remoteUid = res.session.userId;
      const rebound = remoteUid ? rebindStateOwnerUid(prev, remoteUid) : prev;
      return {
        ...rebound,
        settings: {
          ...rebound.settings,
          syncConfig: {
            ...(rebound.settings.syncConfig || getDefaultSyncConfig(rebound.settings.companyEmail)),
            supabaseUrl: resolved.supabaseUrl,
            supabaseAnonKey: resolved.supabaseAnonKey,
            supabaseAccessToken: res.session.accessToken,
            supabaseRefreshToken: res.session.refreshToken,
            supabaseTokenExpiresAt: res.session.expiresAt,
            ...(remoteUid ? { cloudUserId: remoteUid, tenantId: remoteUid } : {}),
            cloudAuthEmail: res.session.email || email.trim().toLowerCase(),
          },
        },
      };
    });
    pushToast('success', 'تم ربط جلسة المزامنة السحابية ومواءمة المعرّفات تلقائياً.');
    window.setTimeout(() => {
      void runCloudSyncNow(true);
    }, 150);
    return { ok: true };
  };

  const syncRemoteSubscriptionsNow: StoreContextValue['syncRemoteSubscriptionsNow'] = async (
    silent = false
  ) => {
    const resolved = resolveSupabaseConfig(stateRef.current.settings.syncConfig);
    const res = await fetchRemoteSubscriptions({
      supabaseUrl: resolved.supabaseUrl,
      supabaseAnonKey: resolved.supabaseAnonKey,
      accessToken: stateRef.current.settings.syncConfig?.supabaseAccessToken,
    });
    if (!res.ok) {
      if (!silent) pushToast('warning', `تعذر مزامنة الاشتراكات من السحابة (${res.error}).`);
      return { ok: false, error: res.error };
    }
    setState((prev) => {
      const merged = new Map<string, ClientSubscription>();
      for (const localSub of prev.subscriptions) merged.set(localSub.id, localSub);
      for (const remoteSub of res.subscriptions) merged.set(remoteSub.id, remoteSub);

      const myTenantId = (prev.settings.syncConfig?.tenantId || '').trim();
      const myOwnerUid = (prev.settings.ownerUserId || prev.settings.syncConfig?.cloudUserId || '').trim();
      const mySub = res.subscriptions.find(
        (s) =>
          (myTenantId && s.tenantId === myTenantId) ||
          (myOwnerUid && (s.tenantId === myOwnerUid || s.id === myOwnerUid))
      );
      const nextSettings = { ...prev.settings };
      if (mySub) {
        const isActiveRemote = mySub.status === 'active' || mySub.status === 'trial';
        if (mySub.syncMode === 'cloud' && isActiveRemote) {
          nextSettings.subscriptionMode = 'cloud_and_drive';
          nextSettings.serverSubscriptionConfirmedAt = new Date().toISOString();
        } else {
          nextSettings.subscriptionMode = 'drive_only';
          nextSettings.serverSubscriptionConfirmedAt = undefined;
        }
      }

      return {
        ...prev,
        settings: nextSettings,
        subscriptions: Array.from(merged.values()),
      };
    });
    if (!silent) {
      pushToast('success', `تمت مزامنة ${res.subscriptions.length} اشتراك من السحابة.`);
    }
    return { ok: true, count: res.subscriptions.length };
  };

  const refreshPlatformOverviewStats: StoreContextValue['refreshPlatformOverviewStats'] = async () => {
    const resolved = resolveSupabaseConfig(stateRef.current.settings.syncConfig);
    const token = stateRef.current.settings.syncConfig?.supabaseAccessToken;
    if (!token) {
      setOwnerCloudStatus((prev) => ({
        state: connectivity.isOnline ? 'auth_needed' : 'offline',
        error: prev.error,
        lastCheckedAt: new Date().toISOString(),
      }));
      return null;
    }
    const res = await fetchPlatformOverviewStats({
      supabaseUrl: resolved.supabaseUrl,
      supabaseAnonKey: resolved.supabaseAnonKey,
      accessToken: token,
    });
    if (res.ok) {
      setPlatformOverviewStats(res.stats);
      setOwnerCloudStatus({
        state: 'connected',
        lastCheckedAt: new Date().toISOString(),
      });
      return res.stats;
    }
    setOwnerCloudStatus({
      state: connectivity.isOnline ? 'auth_needed' : 'offline',
      error: res.error,
      lastCheckedAt: new Date().toISOString(),
    });
    return null;
  };

  const syncOwnerBroadcastsNow: StoreContextValue['syncOwnerBroadcastsNow'] = async (
    silent = true,
    includeInactive = false
  ) => {
    const resolved = resolveSupabaseConfig(stateRef.current.settings.syncConfig);
    const res = await fetchOwnerBroadcasts({
      supabaseUrl: resolved.supabaseUrl,
      supabaseAnonKey: resolved.supabaseAnonKey,
      accessToken: stateRef.current.settings.syncConfig?.supabaseAccessToken,
      includeInactive,
    });
    if (!res.ok) {
      if (!silent) pushToast('warning', `تعذر مزامنة الإعلانات من السحابة (${res.error}).`);
      return { ok: false, error: res.error };
    }
    setState((prev) => {
      const mergedMap = new Map<string, OwnerBroadcastAd>();
      if (includeInactive) {
        for (const localAd of prev.ownerBroadcasts || []) mergedMap.set(localAd.id, localAd);
        for (const remoteAd of res.broadcasts) mergedMap.set(remoteAd.id, remoteAd);
      } else {
        // For subscribers/visitors, keep any remote active ads plus local-only ads updated more recently
        for (const remoteAd of res.broadcasts) mergedMap.set(remoteAd.id, remoteAd);
        for (const localAd of prev.ownerBroadcasts || []) {
          if (!mergedMap.has(localAd.id)) {
            mergedMap.set(localAd.id, localAd);
          }
        }
      }
      const nextBroadcasts = Array.from(mergedMap.values()).sort((a, b) =>
        (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt)
      );
      return {
        ...prev,
        ownerBroadcasts: nextBroadcasts,
      };
    });
    if (!silent) {
      pushToast('success', `تمت مزامنة ${res.broadcasts.length} إعلان/عرض من السحابة.`);
    }
    return { ok: true, count: res.broadcasts.length };
  };

  const connectOwnerCloudSession = async (
    password: string,
    options?: { silent?: boolean }
  ): Promise<{ ok: boolean; error?: string }> => {
    const silent = options?.silent ?? true;
    const online = typeof navigator === 'undefined' ? connectivity.isOnline : navigator.onLine !== false;
    if (!online) {
      setOwnerCloudStatus({
        state: 'offline',
        error: 'الجهاز غير متصل بالإنترنت حالياً.',
        lastCheckedAt: new Date().toISOString(),
      });
      return { ok: false, error: 'الجهاز غير متصل بالإنترنت حالياً.' };
    }
    const curState = stateRef.current;
    const resolved = resolveSupabaseConfig(curState.settings.syncConfig);
    const ownerEmail = (
      curState.ownerConfig.ownerPortalEmail ||
      curState.ownerConfig.supportEmail ||
      ''
    )
      .trim()
      .toLowerCase();
    if (!ownerEmail || !password.trim()) {
      return { ok: false, error: 'بيانات البريد أو كلمة المرور غير مكتملة.' };
    }
    const res = await ensureSupabaseAuthSession({
      supabaseUrl: resolved.supabaseUrl,
      supabaseAnonKey: resolved.supabaseAnonKey,
      email: ownerEmail,
      password: password.trim(),
      metadata: {
        role: 'super_admin',
        full_name: curState.ownerConfig.ownerName,
        phone: curState.ownerConfig.ownerPhone,
      },
    });
    if (!res.ok) {
      setOwnerCloudStatus({
        state: 'auth_needed',
        error: res.error,
        lastCheckedAt: new Date().toISOString(),
      });
      if (!silent) {
        pushToast('warning', `تعذر ربط جلسة السحابة (${res.error}). تحقق من الاتصال بالشبكة أو بيانات الحساب السحابي.`);
      }
      return { ok: false, error: res.error };
    }
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        syncConfig: {
          ...(prev.settings.syncConfig || getDefaultSyncConfig(prev.settings.companyEmail)),
          supabaseUrl: resolved.supabaseUrl,
          supabaseAnonKey: resolved.supabaseAnonKey,
          supabaseAccessToken: res.session.accessToken,
          supabaseRefreshToken: res.session.refreshToken,
          supabaseTokenExpiresAt: res.session.expiresAt,
          ...(res.session.userId ? { cloudUserId: res.session.userId } : {}),
          cloudAuthEmail: res.session.email || ownerEmail,
        },
      },
    }));
    setOwnerCloudStatus({
      state: 'connected',
      lastCheckedAt: new Date().toISOString(),
    });
    if (!silent) {
      pushToast('success', 'تم ربط جلسة مطوّر المنصة بالسحابة وتحديث البيانات فوراً.');
    }
    void syncRemoteSubscriptionsNow(true);
    void syncOwnerBroadcastsNow(true, true);
    void refreshPlatformOverviewStats();
    return { ok: true };
  };

  const reconnectOwnerCloudSession: StoreContextValue['reconnectOwnerCloudSession'] = async (
    password
  ) => {
    return connectOwnerCloudSession(password, { silent: false });
  };

  const joinBranchWithKey: StoreContextValue['joinBranchWithKey'] = async (rawJoinKey) => {
    const cleanKey = normalizeBranchJoinKey(rawJoinKey);
    if (!cleanKey) {
      return { ok: false, error: 'يرجى إدخال رمز الدخول المؤقت للفرع.' };
    }
    const resolved = resolveSupabaseConfig(stateRef.current.settings.syncConfig);
    const remoteRes = await verifyBranchJoinKeyRemote({
      supabaseUrl: resolved.supabaseUrl,
      supabaseAnonKey: resolved.supabaseAnonKey,
      joinKey: cleanKey,
    });

    const nowIso = getTrustedIsoTimestamp();

    const mergeByIdOrGlobal = <T extends { id: string; globalId?: string }>(
      localRows: T[],
      remoteRows: T[]
    ): T[] => {
      if (remoteRows.length === 0) return localRows;
      const map = new Map<string, T>();
      for (const item of localRows) map.set(item.globalId || item.id, item);
      for (const item of remoteRows) map.set(item.globalId || item.id, item);
      return Array.from(map.values());
    };

    const pickAndAutoLoginBranchUser = (
      branch: Branch,
      candidateUsers: UserAccount[],
      defaultTenantUid: string
    ) => {
      const branchActiveUsers = candidateUsers.filter(
        (u) => u.branchId === branch.id && u.isActive !== false && u.role !== 'admin'
      );
      const branchAnyActive = candidateUsers.filter(
        (u) => u.branchId === branch.id && u.isActive !== false
      );
      let operator: UserAccount | undefined =
        branchActiveUsers.find((u) => u.role === 'branch_manager') ||
        branchActiveUsers[0] ||
        branchAnyActive[0];

      let provisionedOperator: UserAccount | null = null;
      if (!operator) {
        provisionedOperator = {
          id: `usr-branch-${branch.id}`,
          globalId: generateUuid(),
          tenantId: defaultTenantUid,
          userId: defaultTenantUid,
          username: `branch_${branch.code || branch.id}`,
          password: '',
          fullName: `موظف ${branch.name}`,
          employeeNumber: '1',
          role: 'branch_manager',
          branchId: branch.id,
          phone: branch.phone || '',
          isActive: true,
          syncFlag: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        operator = provisionedOperator;
      }

      if (provisionedOperator) {
        setState((prev) => ({
          ...prev,
          users: prev.users.some((u) => u.id === provisionedOperator!.id)
            ? prev.users
            : [...prev.users, provisionedOperator!],
        }));
      }

      setIsPlatformOwnerSession(false);
      setIsOwnerPortal(false);
      setCurrentUserId(operator.id);
      setActiveBranchIdState(branch.id);
      setActiveNav('dashboard');
      return operator;
    };

    if (remoteRes.ok) {
      const subObj = remoteRes.subscription as Partial<ClientSubscription> | null | undefined;
      if (subObj) {
        const subCheck = evaluateSubscriptionAccess(
          {
            officeName: String(subObj.officeName || ''),
            maxBranches: Number(subObj.maxBranches || 10),
            endDate: String((subObj as { end_date?: string }).end_date || subObj.endDate || '2099-12-31'),
            status: (subObj.status as ClientSubscription['status']) || 'active',
          },
          todayIso
        );
        if (!subCheck.ok) {
          return { ok: false, error: subCheck.error || 'اشتراك الشركة غير مفعل.' };
        }
      }

      let nextUsersSnapshot: UserAccount[] = [];
      const sanitizedBranch: Branch = {
        ...remoteRes.branch,
        oneTimeJoinToken: undefined,
        oneTimeJoinTokenCreatedAt: undefined,
      };
      const sanitizedBranches: Branch[] = (
        remoteRes.branches.length > 0 ? remoteRes.branches : [sanitizedBranch]
      ).map((b) =>
        b.id === sanitizedBranch.id
          ? { ...b, oneTimeJoinToken: undefined, oneTimeJoinTokenCreatedAt: undefined }
          : b
      );

      let branchCloudSyncActive = false;
      setState((prev) => {
        const curCfg = prev.settings.syncConfig || getDefaultSyncConfig(prev.settings.companyEmail);
        const existingWhForBranch =
          remoteRes.warehouses.some((w) => w.branchId === sanitizedBranch.id) ||
          prev.warehouses.some((w) => w.branchId === sanitizedBranch.id);
        const existingCbForBranch =
          remoteRes.cashboxes.some((c) => c.branchId === sanitizedBranch.id) ||
          prev.cashboxes.some((c) => c.branchId === sanitizedBranch.id);
        const existingUsersById = new Map(prev.users.map((u) => [u.id, u]));
        const mergedUsers =
          remoteRes.users.length > 0
            ? remoteRes.users.map((ru) => {
                const localMatch = existingUsersById.get(ru.id);
                return {
                  ...ru,
                  password: '',
                  passwordHash: ru.passwordHash || localMatch?.passwordHash || '',
                };
              })
            : prev.users;
        nextUsersSnapshot = mergedUsers;

        const mergedWarehouses = mergeByIdOrGlobal(prev.warehouses, remoteRes.warehouses);
        const finalWarehouses = existingWhForBranch
          ? mergedWarehouses
          : [
              ...mergedWarehouses,
              {
                id: `wh-${sanitizedBranch.id}`,
                branchId: sanitizedBranch.id,
                name: `مخزن ${sanitizedBranch.name}`,
                location: sanitizedBranch.address || sanitizedBranch.city,
                isPrimary: true,
              },
            ];

        const mergedCashboxes = mergeByIdOrGlobal(prev.cashboxes, remoteRes.cashboxes);
        const finalCashboxes = existingCbForBranch
          ? mergedCashboxes
          : [
              ...mergedCashboxes,
              {
                id: `cb-${sanitizedBranch.id}`,
                branchId: sanitizedBranch.id,
                name: `صندوق ${sanitizedBranch.name}`,
                openingBalance: 0,
                balance: 0,
                isPrimary: true,
              },
            ];

        const remoteSub = remoteRes.subscription as
          | { status?: string; syncMode?: string; sync_mode?: string; isActive?: boolean; endDate?: string; end_date?: string }
          | null
          | undefined;
        const remoteSubMode = String(remoteSub?.syncMode || remoteSub?.sync_mode || '').toLowerCase();
        const remoteSubStatus = String(remoteSub?.status || '').toLowerCase();
        const remoteSubActive =
          remoteSub !== null &&
          remoteSub !== undefined &&
          remoteSub.isActive !== false &&
          remoteSubStatus !== 'suspended' &&
          remoteSubStatus !== 'expired' &&
          remoteSubStatus !== 'cancelled' &&
          (!remoteSub.endDate && !remoteSub.end_date
            ? true
            : String(remoteSub.endDate || remoteSub.end_date).slice(0, 10) >= todayIso);
        const branchShouldEnableCloudSync =
          remoteSubActive &&
          remoteSubMode !== 'drive_only' &&
          remoteSubMode !== 'local_only';
        branchCloudSyncActive = branchShouldEnableCloudSync;

        return {
          ...prev,
          branches: sanitizedBranches,
          roles: remoteRes.roles.length > 0 ? remoteRes.roles : prev.roles,
          employees: remoteRes.employees.length > 0 ? remoteRes.employees : prev.employees,
          users: mergedUsers,
          warehouses: finalWarehouses,
          cashboxes: finalCashboxes,
          customers: mergeByIdOrGlobal(prev.customers, remoteRes.customers),
          items: mergeByIdOrGlobal(prev.items, remoteRes.items),
          settings: {
            ...prev.settings,
            companyName: remoteRes.company?.companyName?.trim() || prev.settings.companyName,
            phone: remoteRes.company?.phone?.trim() || prev.settings.phone,
            ownerUserId: remoteRes.userId || prev.settings.ownerUserId,
            subscriptionMode: branchShouldEnableCloudSync
              ? 'cloud_and_drive'
              : prev.settings.subscriptionMode,
            serverSubscriptionConfirmedAt: branchShouldEnableCloudSync
              ? nowIso
              : prev.settings.serverSubscriptionConfirmedAt,
            syncConfig: {
              ...curCfg,
              tenantId: remoteRes.tenantId || remoteRes.userId,
              cloudUserId: remoteRes.userId || curCfg.cloudUserId,
              supabaseUrl: resolved.supabaseUrl,
              supabaseAnonKey: resolved.supabaseAnonKey,
              deviceRole: 'branch_offline',
              lockedBranchId: sanitizedBranch.id,
              branchJoinKey: cleanKey,
              autoSyncEnabled: branchShouldEnableCloudSync ? true : curCfg.autoSyncEnabled,
              licenseLockedLocally: true,
              licenseActivatedViaImportAt: curCfg.licenseActivatedViaImportAt || nowIso,
              masterKeyRequiredForAdminOverride: true,
            },
          },
        };
      });

      saveDeviceBranchBinding({
        tenantId: remoteRes.tenantId || remoteRes.userId,
        branchId: sanitizedBranch.id,
        branchName: sanitizedBranch.name,
        companyName: remoteRes.company?.companyName?.trim(),
        deviceRole: 'branch_offline',
        lockedAt: nowIso,
      });

      pickAndAutoLoginBranchUser(
        sanitizedBranch,
        nextUsersSnapshot.length > 0 ? nextUsersSnapshot : stateRef.current.users,
        remoteRes.tenantId || remoteRes.userId
      );
      const authJoinRes = await ensureBranchAuthAndLinkSession({
        supabaseUrl: resolved.supabaseUrl,
        supabaseAnonKey: resolved.supabaseAnonKey,
        branchId: sanitizedBranch.id,
        branchJoinKey: sanitizedBranch.branchJoinKey || cleanKey,
        tenantId: remoteRes.tenantId || remoteRes.userId,
      });
      if (authJoinRes.ok) {
        setState((prev) => ({
          ...prev,
          settings: {
            ...prev.settings,
            syncConfig: {
              ...(prev.settings.syncConfig || getDefaultSyncConfig(prev.settings.companyEmail)),
              supabaseAccessToken: authJoinRes.session.accessToken,
              supabaseRefreshToken: authJoinRes.session.refreshToken,
              supabaseTokenExpiresAt: authJoinRes.session.expiresAt,
              cloudAuthEmail: authJoinRes.session.email || prev.settings.syncConfig?.cloudAuthEmail,
            },
          },
        }));
        // If parent subscriber has an active cloud subscription, trigger an immediate silent pull so branch stays in sync right away
        if (
          branchCloudSyncActive ||
          (stateRef.current.settings.subscriptionMode === 'cloud_and_drive' &&
            stateRef.current.settings.serverSubscriptionConfirmedAt)
        ) {
          window.setTimeout(() => {
            void runCloudSyncNow(true);
          }, 400);
        }
      }
      window.dispatchEvent(new CustomEvent('alk-license-state-changed'));
      pushToast(
        'success',
        `تم ربط فرع «${sanitizedBranch.name}» والدخول التلقائي! يمكنك العمل بدون إنترنت فوراً.`
      );
      return { ok: true, branchName: sanitizedBranch.name };
    }

    // Offline / local fallback: match one_time_join_token or branch_join_key against local state
    const localBranch = stateRef.current.branches.find(
      (b) =>
        (b.oneTimeJoinToken && normalizeBranchJoinKey(b.oneTimeJoinToken) === cleanKey) ||
        normalizeBranchJoinKey(b.branchJoinKey || '') === cleanKey
    );
    if (localBranch && localBranch.isActive !== false) {
      const matchedViaOneTime = Boolean(
        localBranch.oneTimeJoinToken && normalizeBranchJoinKey(localBranch.oneTimeJoinToken) === cleanKey
      );
      const tenant = localBranch.tenantId || resolveTenantId(stateRef.current);
      const matchedSub = stateRef.current.subscriptions.find(
        (s) =>
          (s.tenantId && s.tenantId === tenant) ||
          s.officeName.trim() === stateRef.current.settings.companyName.trim()
      );
      if (matchedSub) {
        const subCheck = evaluateSubscriptionAccess(matchedSub, todayIso);
        if (!subCheck.ok) return { ok: false, error: subCheck.error || 'اشتراك الشركة غير مفعل.' };
      }
      const offlineCloudEnabled =
        matchedSub?.syncMode === 'cloud' &&
        evaluateSubscriptionAccess(matchedSub, todayIso).ok;
      setState((prev) => {
        const curCfg = prev.settings.syncConfig || getDefaultSyncConfig(prev.settings.companyEmail);
        return {
          ...prev,
          branches: matchedViaOneTime
            ? prev.branches.map((b) =>
                b.id === localBranch.id
                  ? { ...b, oneTimeJoinToken: undefined, oneTimeJoinTokenCreatedAt: undefined }
                  : b
              )
            : prev.branches,
          settings: {
            ...prev.settings,
            subscriptionMode: offlineCloudEnabled ? 'cloud_and_drive' : prev.settings.subscriptionMode,
            serverSubscriptionConfirmedAt: offlineCloudEnabled
              ? prev.settings.serverSubscriptionConfirmedAt || nowIso
              : prev.settings.serverSubscriptionConfirmedAt,
            syncConfig: {
              ...curCfg,
              tenantId: tenant,
              deviceRole: 'branch_offline',
              lockedBranchId: localBranch.id,
              branchJoinKey: cleanKey,
              autoSyncEnabled: offlineCloudEnabled ? true : curCfg.autoSyncEnabled,
              licenseLockedLocally: true,
              licenseActivatedViaImportAt: curCfg.licenseActivatedViaImportAt || nowIso,
              masterKeyRequiredForAdminOverride: true,
            },
          },
        };
      });
      saveDeviceBranchBinding({
        tenantId: tenant,
        branchId: localBranch.id,
        branchName: localBranch.name,
        companyName: stateRef.current.settings.companyName,
        deviceRole: 'branch_offline',
        lockedAt: nowIso,
      });
      pickAndAutoLoginBranchUser(localBranch, stateRef.current.users, tenant);
      window.dispatchEvent(new CustomEvent('alk-license-state-changed'));
      pushToast(
        'success',
        `تم ربط فرع «${localBranch.name}» والدخول التلقائي بنجاح! يعمل النظام الآن أوفلاين بالكامل.`
      );
      return { ok: true, branchName: localBranch.name };
    }

    return {
      ok: false,
      error: remoteRes.error || 'الرمز المؤقت أو مفتاح ربط الفرع غير صحيح أو منتهي الاستخدام.',
    };
  };

  const runCloudSyncNow: StoreContextValue['runCloudSyncNow'] = async (silent = false, options) => {
    const syncGate = isCloudSyncAllowedForSubscriber({
      subscriptionMode: stateRef.current.settings.subscriptionMode,
      cloudSyncGrant: stateRef.current.settings.cloudSyncGrant,
      serverSubscriptionConfirmed: Boolean(stateRef.current.settings.serverSubscriptionConfirmedAt),
      currentDeviceFingerprint: getDeviceFingerprint(),
      todayIso,
      lastSeenEpochDay: loadLastSeenEpochDay(),
      isPlatformOwner: isOwnerPortal || isPlatformOwnerSession,
    });
    if (!syncGate.allowed && !options?.fullRepull) {
      const skipped: CloudSyncSummary = {
        ok: false,
        mode: 'offline_queued',
        pushedCount: 0,
        deletedCount: 0,
        pulledCount: 0,
        remainingOutboxCount: (stateRef.current.syncOutbox || []).filter((o) => o.status !== 'synced').length,
        syncedAtIso: getTrustedIsoTimestamp(),
        message: syncGate.reason,
        nextState: stateRef.current,
      };
      setLastCloudSyncSummary(skipped);
      if (!silent) {
        pushToast('warning', syncGate.reason);
      }
      return skipped;
    }
    setIsCloudSyncing(true);
    try {
      const cfg = stateRef.current.settings.syncConfig;
      const resolved = resolveSupabaseConfig(cfg);
      let activeAccessToken = (cfg?.supabaseAccessToken || '').trim();
      const expiresAt = cfg?.supabaseTokenExpiresAt || 0;
      if (
        cfg?.supabaseRefreshToken &&
        expiresAt > 0 &&
        Date.now() > expiresAt - 60_000
      ) {
        const refreshed = await refreshSupabaseSession({
          supabaseUrl: resolved.supabaseUrl,
          supabaseAnonKey: resolved.supabaseAnonKey,
          refreshToken: cfg.supabaseRefreshToken,
        });
        if (refreshed.ok) {
          activeAccessToken = refreshed.session.accessToken;
        }
      }

      if (
        !activeAccessToken &&
        cfg?.deviceRole === 'branch_offline' &&
        cfg?.lockedBranchId &&
        cfg?.branchJoinKey
      ) {
        const branchAuth = await ensureBranchAuthAndLinkSession({
          supabaseUrl: resolved.supabaseUrl,
          supabaseAnonKey: resolved.supabaseAnonKey,
          branchId: cfg.lockedBranchId,
          branchJoinKey: cfg.branchJoinKey,
          tenantId: cfg.tenantId || cfg.cloudUserId,
        });
        if (branchAuth.ok) {
          activeAccessToken = branchAuth.session.accessToken;
          setState((prev) => ({
            ...prev,
            settings: {
              ...prev.settings,
              syncConfig: {
                ...(prev.settings.syncConfig || getDefaultSyncConfig(prev.settings.companyEmail)),
                supabaseAccessToken: branchAuth.session.accessToken,
                supabaseRefreshToken: branchAuth.session.refreshToken,
                supabaseTokenExpiresAt: branchAuth.session.expiresAt,
                cloudAuthEmail: branchAuth.session.email || prev.settings.syncConfig?.cloudAuthEmail,
              },
            },
          }));
        }
      }

      if (silent && !activeAccessToken) {
        const outboxStat = getOutboxCapacityStatus(stateRef.current.syncOutbox);
        const queuedCount = outboxStat.pendingCount;
        if (outboxStat.isNearCap) {
          pushToast(
            'warning',
            `تنبيه: طابور المزامنة اقترب من الحد الأقصى (${outboxStat.totalCount}/5000). يرجى تفعيل جلسة المزامنة لرفع البيانات.`
          );
        }
        const queuedOutcome: CloudSyncSummary = {
          ok: true,
          mode: 'offline_queued',
          pushedCount: 0,
          deletedCount: 0,
          pulledCount: 0,
          remainingOutboxCount: queuedCount,
          syncedAtIso: getTrustedIsoTimestamp(),
          message: 'تم حفظ العمليات محلياً وسيتم رفعها تلقائياً بمجرد تفعيل جلسة المزامنة السحابية.',
          nextState: stateRef.current,
        };
        setLastCloudSyncSummary(queuedOutcome);
        return queuedOutcome;
      }

      const snap = await checkRealInternetConnectivity({
        probeUrl: resolved.supabaseUrl,
        anonKey: resolved.supabaseAnonKey,
      });
      setConnectivity(snap);

      // Self-heal legacy uid-*/usr-* owner IDs before syncing when cloudUserId is a valid UUID
      let stateForSync = stateRef.current;
      const cloudUid = cfg?.cloudUserId?.trim();
      const currentOwner = resolveOwnerUserId(stateForSync);
      if (
        cloudUid &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cloudUid) &&
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(currentOwner)
      ) {
        stateForSync = rebindStateOwnerUid(stateForSync, cloudUid);
        setState((prev) => rebindStateOwnerUid(prev, cloudUid));
      }

      const outcome = await runCloudSyncAll({
        state: stateForSync,
        supabaseUrl: resolved.supabaseUrl,
        supabaseAnonKey: resolved.supabaseAnonKey,
        accessToken: activeAccessToken,
        isOnline: snap.isReachable,
        syncDirection: cfg?.syncDirection || 'both',
        conflictPolicy: cfg?.conflictPolicy || 'latest_wins',
        fullRepull: Boolean(options?.fullRepull),
        onRefreshToken: async () => {
          const rt = stateRef.current.settings.syncConfig?.supabaseRefreshToken;
          if (!rt) return null;
          const res = await refreshSupabaseSession({
            supabaseUrl: resolved.supabaseUrl,
            supabaseAnonKey: resolved.supabaseAnonKey,
            refreshToken: rt,
          });
          return res.ok ? res.session : null;
        },
      });
      setState((prev) => mergeCloudSyncOutcomeIntoLatestState(prev, outcome));
      setLastCloudSyncSummary(outcome);
      const capAfter = getOutboxCapacityStatus(outcome.nextState.syncOutbox);
      if (capAfter.isNearCap) {
        pushToast(
          'warning',
          `طابور المزامنة ممتلئ بنسبة ${Math.round(capAfter.usageRatio * 100)}% (${capAfter.totalCount}/5000).`
        );
      }
      if (!silent) {
        if (outcome.mode === 'synced') {
          pushToast('success', outcome.message);
        } else if (outcome.mode === 'offline_queued') {
          pushToast('info', outcome.message);
        } else {
          pushToast('warning', outcome.message);
        }
      }
      return outcome;
    } finally {
      setIsCloudSyncing(false);
    }
  };

  const pullFullCloudArchive: StoreContextValue['pullFullCloudArchive'] = async () => {
    if (!isOwnerPortal && !isPlatformOwnerSession) {
      const msg = 'سحب جميع التحديثات والأرشيف الكامل متاح من بوابة المطور فقط.';
      pushToast('error', msg);
      return { ok: false, pulledCount: 0, message: msg };
    }
    if (stateRef.current.settings.subscriptionMode === 'drive_only') {
      const msg = 'باقة الحساب الحالية هي Google Drive / محلي فقط بدون سحابة فورية.';
      pushToast('warning', msg);
      return { ok: false, pulledCount: 0, message: msg };
    }
    const outcome = await runCloudSyncNow(false, { fullRepull: true });
    if (outcome.ok) {
      const actorUser: UserAccount = currentUser || {
        id: 'owner-portal',
        username: stateRef.current.ownerConfig.ownerName || 'platform-owner',
        password: '',
        fullName: stateRef.current.ownerConfig.ownerName || 'مالك المنصة',
        role: 'admin',
        branchId: 'all',
        phone: '',
        isActive: true,
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        auditLogs: [
          makeAudit(
            actorUser,
            'restore',
            'سحب جميع التحديثات من السحابة',
            'cloud-repull',
            stateRef.current.settings.companyName,
            null,
            `تم سحب ${outcome.pulledCount} سجل عبر قناة RLS الآمنة`,
            null
          ),
          ...prev.auditLogs,
        ],
      }));
    }
    return {
      ok: outcome.ok,
      pulledCount: outcome.pulledCount,
      message: outcome.message,
    };
  };

  const runSyncPreFlightNow: StoreContextValue['runSyncPreFlightNow'] = async () => {
    const cfg = stateRef.current.settings.syncConfig;
    const resolved = resolveSupabaseConfig(cfg);
    return runCloudSyncPreFlight({
      state: stateRef.current,
      supabaseUrl: resolved.supabaseUrl,
      supabaseAnonKey: resolved.supabaseAnonKey,
      accessToken: cfg?.supabaseAccessToken,
      isOnline: connectivity.isOnline,
    });
  };

  const retryOutboxEntry: StoreContextValue['retryOutboxEntry'] = async (entryId) => {
    setState((prev) => ({
      ...prev,
      syncOutbox: (prev.syncOutbox || []).map((e) =>
        e.id === entryId ? { ...e, status: 'pending', retryCount: 0, lastError: undefined } : e
      ),
    }));
    await new Promise((r) => setTimeout(r, 30));
    await runCloudSyncNow(false);
  };

  const retryAllFailedOutbox: StoreContextValue['retryAllFailedOutbox'] = async () => {
    setState((prev) => ({
      ...prev,
      syncOutbox: (prev.syncOutbox || []).map((e) =>
        e.status === 'failed' ? { ...e, status: 'pending', retryCount: 0, lastError: undefined } : e
      ),
    }));
    await new Promise((r) => setTimeout(r, 30));
    await runCloudSyncNow(false);
  };

  const runSyncRepair: StoreContextValue['runSyncRepair'] = (params) => {
    const validTable: SyncableTableName | 'all' =
      params.tableName === 'all' ||
      (SYNCABLE_TABLE_NAMES as readonly string[]).includes(params.tableName)
        ? (params.tableName as SyncableTableName | 'all')
        : 'all';
    const res = repairSyncRange({
      state: stateRef.current,
      tableName: validTable,
      fromDateIso: params.fromDateIso,
      toDateIso: params.toDateIso,
      mode: params.mode,
    });
    if (res.ok) {
      setState(res.nextState);
      pushToast('success', res.message);
    } else {
      pushToast('error', res.message);
    }
    return { ok: res.ok, affectedCount: res.affectedCount, message: res.message };
  };

  const activateCloudSyncGrant: StoreContextValue['activateCloudSyncGrant'] = (token) => {
    const fp = getDeviceFingerprint();
    const check = validateCloudSyncGrantToken({
      token,
      currentDeviceFingerprint: fp,
      referenceDate: todayIso,
      lastSeenEpochDay: loadLastSeenEpochDay(),
    });
    if (!check.valid || !check.expiresAt) {
      pushToast('error', check.message);
      return { ok: false, message: check.message };
    }
    const nowIso = getTrustedIsoTimestamp();
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        subscriptionMode: 'cloud_and_drive',
        cloudSyncGrant: {
          token: token.trim().toUpperCase(),
          enabled: true,
          grantedAt: nowIso,
          expiresAt: check.expiresAt!,
          deviceFingerprint: fp,
          days: check.days,
        },
        syncConfig: {
          ...(prev.settings.syncConfig || getDefaultSyncConfig(prev.settings.companyEmail)),
          autoSyncEnabled: true,
        },
      },
    }));
    pushToast('success', check.message);
    return { ok: true, message: check.message, expiresAt: check.expiresAt };
  };

  // Monitor real connectivity + auto-sync when coming back online or on periodic interval
  useEffect(() => {
    const syncCfg = state.settings.syncConfig;
    const autoEnabled = syncCfg?.autoSyncEnabled === true;
    void checkRealInternetConnectivity({
      probeUrl: syncCfg?.supabaseUrl || DEFAULT_SUPABASE_URL,
      anonKey: syncCfg?.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY,
    }).then(setConnectivity);

    const canAutoSync = () => {
      const c = stateRef.current.settings.syncConfig;
      if (!currentUserId || c?.autoSyncEnabled !== true) return false;
      const grant = isCloudSyncAllowedForSubscriber({
        subscriptionMode: stateRef.current.settings.subscriptionMode,
        cloudSyncGrant: stateRef.current.settings.cloudSyncGrant,
        serverSubscriptionConfirmed: Boolean(stateRef.current.settings.serverSubscriptionConfirmedAt),
        currentDeviceFingerprint: getDeviceFingerprint(),
        todayIso,
        lastSeenEpochDay: loadLastSeenEpochDay(),
        isPlatformOwner: isOwnerPortal || isPlatformOwnerSession,
      });
      if (!grant.allowed) return false;
      const hasToken = Boolean(c?.supabaseAccessToken?.trim());
      const hasUuidTenant = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        (c?.tenantId || c?.cloudUserId || '').trim()
      );
      return hasToken && hasUuidTenant;
    };

    const unsubscribe = subscribeConnectivityEvents({
      onStatusChange: (snap) => setConnectivity(snap),
      onReconnect: () => {
        if (canAutoSync()) {
          void runCloudSyncNow(true);
        }
      },
      probeUrl: syncCfg?.supabaseUrl || DEFAULT_SUPABASE_URL,
      anonKey: syncCfg?.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY,
    });

    const syncIntervalMs = Math.max(
      15000,
      (syncCfg?.syncIntervalSec || 60) * 1000
    );
    const timer = autoEnabled
      ? window.setInterval(() => {
          if (canAutoSync()) {
            void runCloudSyncNow(true);
          }
        }, syncIntervalMs)
      : null;

    return () => {
      unsubscribe();
      if (timer !== null) window.clearInterval(timer);
    };
  }, [
    currentUserId,
    state.settings.syncConfig?.autoSyncEnabled,
    state.settings.syncConfig?.syncIntervalSec,
    state.settings.syncConfig?.supabaseUrl,
    state.settings.syncConfig?.supabaseAnonKey,
    state.settings.cloudSyncGrant?.token,
    state.settings.cloudSyncGrant?.expiresAt,
  ]);

  // Sync active owner ads & developer telemetry automatically when online
  useEffect(() => {
    if (!connectivity.isOnline) {
      setOwnerCloudStatus((prev) => ({ ...prev, state: 'offline' }));
      return;
    }
    const isDev = isOwnerPortal || isPlatformOwnerSession;
    void syncOwnerBroadcastsNow(true, isDev);
    if (isDev && stateRef.current.settings.syncConfig?.supabaseAccessToken) {
      void syncRemoteSubscriptionsNow(true);
      void refreshPlatformOverviewStats();
    }
  }, [connectivity.isOnline, isOwnerPortal, isPlatformOwnerSession]);

  // Debounced immediate push whenever new pending mutations enter syncOutbox while online & authenticated
  const pendingNewOutboxCount = useMemo(
    () => (state.syncOutbox || []).filter((o) => o.status === 'pending').length,
    [state.syncOutbox]
  );

  useEffect(() => {
    const syncCfg = stateRef.current.settings.syncConfig;
    if (
      !currentUserId ||
      pendingNewOutboxCount === 0 ||
      !connectivity.isOnline ||
      syncCfg?.autoSyncEnabled !== true
    ) {
      return;
    }
    const grant = isCloudSyncAllowedForSubscriber({
      subscriptionMode: stateRef.current.settings.subscriptionMode,
      cloudSyncGrant: stateRef.current.settings.cloudSyncGrant,
      serverSubscriptionConfirmed: Boolean(stateRef.current.settings.serverSubscriptionConfirmedAt),
      currentDeviceFingerprint: getDeviceFingerprint(),
      todayIso,
      lastSeenEpochDay: loadLastSeenEpochDay(),
      isPlatformOwner: isOwnerPortal || isPlatformOwnerSession,
    });
    if (!grant.allowed) return;
    const hasToken = Boolean(syncCfg?.supabaseAccessToken?.trim());
    const hasUuidTenant = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      (syncCfg?.tenantId || syncCfg?.cloudUserId || '').trim()
    );
    if (!hasToken || !hasUuidTenant) return;

    const debounceId = window.setTimeout(() => {
      void runCloudSyncNow(true);
    }, 1500);
    return () => window.clearTimeout(debounceId);
  }, [
    pendingNewOutboxCount,
    currentUserId,
    connectivity.isOnline,
    state.settings.syncConfig?.autoSyncEnabled,
    state.settings.syncConfig?.supabaseAccessToken,
    state.settings.syncConfig?.tenantId,
    state.settings.syncConfig?.cloudUserId,
  ]);

  // Event-driven in-app toast alerts for overdue due-dates, expiring subscriptions, pending branch transfers & late edits
  const notifiedEventsRef = React.useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!currentUser || isOwnerPortal) return;
    const keys = notifiedEventsRef.current;

    if (alerts.overdueCustomers.length > 0) {
      const k = `overdue:${todayIso}:${alerts.overdueCustomers.length}`;
      if (!keys.has(k)) {
        keys.add(k);
        pushToast(
          'warning',
          `تنبيه تحصيل: يوجد ${alerts.overdueCustomers.length} عميل متجاوز لموعد الاستحقاق.`
        );
      }
    }

    const pendingApprovalsCount = (state.branchApprovals || []).filter((a) => a.status === 'pending').length;
    const pendingCashTransfers = (state.cashTransfers || []).filter((t) => t.status === 'pending').length;
    const totalPendingBranchOps = alerts.pendingTransfersCount + pendingCashTransfers + pendingApprovalsCount;
    if (totalPendingBranchOps > 0) {
      const k = `branch-ops:${totalPendingBranchOps}`;
      if (!keys.has(k)) {
        keys.add(k);
        pushToast(
          'info',
          `يوجد ${totalPendingBranchOps} تحويل أو طلب اعتماد بانتظار المراجعة بين الفروع.`
        );
      }
    }

    if (currentUser.role === 'admin' && pendingLateModAlerts.length > 0) {
      const k = `late-edits:${pendingLateModAlerts.length}`;
      if (!keys.has(k)) {
        keys.add(k);
        pushToast(
          'warning',
          `تنبيه رقابي: يوجد ${pendingLateModAlerts.length} تعديل متأخر بعد المزامنة بانتظار الاعتماد.`
        );
      }
    }

    if (currentUser.role === 'admin') {
      const tenant = resolveTenantId(state);
      const mySub = (state.subscriptions || []).find(
        (s) =>
          (s.tenantId && s.tenantId === tenant) ||
          s.officeName.trim() === state.settings.companyName.trim()
      );
      if (mySub) {
        const rem = daysRemaining(mySub.endDate, todayIso);
        if (rem <= 7) {
          const k = `sub-exp:${mySub.id}:${rem <= 0 ? 'expired' : 'soon'}`;
          if (!keys.has(k)) {
            keys.add(k);
            pushToast(
              rem < 0 ? 'error' : 'warning',
              rem < 0
                ? `انتهت صلاحية اشتراك «${mySub.officeName}» بتاريخ ${mySub.endDate}.`
                : `تذكير الاشتراك: يتبقى ${rem} يوم على انتهاء اشتراك «${mySub.officeName}».`
            );
          }
        }
      }
    }
  }, [
    currentUser,
    isOwnerPortal,
    todayIso,
    alerts.overdueCustomers.length,
    alerts.pendingTransfersCount,
    state.branchApprovals,
    state.cashTransfers,
    pendingLateModAlerts.length,
    state.subscriptions,
    state.settings.companyName,
  ]);

  const login: StoreContextValue['login'] = async (
    username,
    password,
    selectedBranchId,
    activationKey
  ) => {
    const trimmedPass = password.trim();
    const curState = stateRef.current;

    // 0. Unified Platform Owner / Developer Portal entry right from the main login screen
    const unifiedDevCheck = verifyUnifiedOwnerCredentials({
      identifier: username,
      password,
      activationKey,
      expectedUsername: curState.ownerConfig.ownerPortalUsername,
      expectedPasswordHash: curState.ownerConfig.ownerPortalPasswordHash,
      expectedActivationKeyHash: curState.ownerConfig.ownerPortalActivationKeyHash,
      expectedPhone: curState.ownerConfig.ownerPhone,
      expectedEmail: curState.ownerConfig.ownerPortalEmail || curState.ownerConfig.supportEmail,
    });
    if (unifiedDevCheck.ok) {
      const ownerAccount =
        curState.users.find((u) => u.role === 'admin' && u.isActive) ??
        curState.users.find((u) => u.role === 'admin') ??
        curState.users[0];
      setIsPlatformOwnerSession(true);
      setIsOwnerPortal(true);
      setIsOwnerPreviewingSubscriber(false);
      if (ownerAccount) {
        setCurrentUserId(ownerAccount.id);
      }
      setActiveBranchIdState('all');
      setAlertsModalOpen(false);
      void connectOwnerCloudSession(trimmedPass, { silent: true });
      pushToast('success', `مرحباً ${curState.ownerConfig.ownerName} — تم فتح لوحة مطوّر النظام بنجاح.`);
      return { ok: true, isPlatformOwner: true };
    }

    // 1. Standard Store Owner / Branch Manager / Employee credential lookup (username, employeeNumber, phone, email)
    let auth = matchUserCredentials({
      users: curState.users,
      branches: curState.branches,
      username,
      password,
      selectedBranchId,
    });

    // If the branch was freshly joined via verify_and_join_branch RPC (which securely strips password fields),
    // bind the employee's first-time offline PIN locally on this joined device when password length >= 3.
    const syncCfg = curState.settings.syncConfig;
    const isJoinedDevice = Boolean(syncCfg?.licenseLockedLocally && syncCfg?.branchJoinKey);
    let pinBoundUserId: string | null = null;
    if (
      !auth.ok &&
      auth.reason === 'wrong_password' &&
      auth.user &&
      !auth.user.password &&
      !auth.user.passwordHash &&
      auth.user.isActive &&
      isJoinedDevice &&
      trimmedPass.length >= 3 &&
      (auth.user.branchId === syncCfg?.lockedBranchId || auth.user.role === 'admin')
    ) {
      const targetUser: UserAccount = {
        ...auth.user,
        password: '',
        passwordHash: hashUserPassword(trimmedPass),
      };
      const retryAuth = matchUserCredentials({
        users: curState.users.map((u) => (u.id === targetUser.id ? targetUser : u)),
        branches: curState.branches,
        username,
        password: trimmedPass,
        selectedBranchId,
      });
      if (retryAuth.ok) {
        auth = retryAuth;
        pinBoundUserId = targetUser.id;
      }
    }

    // 2. Cloud Reinstall / New Device Hydrated Login (Supabase Auth + Full Pull)
    const canTryNetworkLogin =
      connectivity.isOnline || (typeof navigator !== 'undefined' && navigator.onLine !== false);
    if (
      !auth.ok &&
      (auth.reason === 'not_found' || auth.reason === 'wrong_password') &&
      canTryNetworkLogin &&
      trimmedPass.length >= 3
    ) {
      const cleanId = username.trim();
      const digitsOnly = cleanId.replace(/[^\d]/g, '');
      const candidateEmail = cleanId.includes('@')
        ? cleanId.toLowerCase()
        : digitsOnly.length >= 6
          ? derivePhoneAuthEmail('+967', digitsOnly)
          : '';

      if (candidateEmail) {
        const resolvedCfg = resolveSupabaseConfig(syncCfg);
        const cloudSignIn = await signInWithSupabasePassword({
          supabaseUrl: resolvedCfg.supabaseUrl,
          supabaseAnonKey: resolvedCfg.supabaseAnonKey,
          email: candidateEmail,
          password: trimmedPass,
        });

        if (cloudSignIn.ok && cloudSignIn.session.accessToken && cloudSignIn.session.userId) {
          const remoteUid = cloudSignIn.session.userId;
          const seedBase = createCleanInitialState();
          const hydrationBase: AppState = {
            ...seedBase,
            ownerConfig: curState.ownerConfig,
            subscriptions: curState.subscriptions,
            users: [],
            branches: [],
            warehouses: [],
            cashboxes: [],
            employees: [],
            roles: [],
            customers: [],
            suppliers: [],
            items: [],
            invoices: [],
            vouchers: [],
            stockTransfers: [],
            cashTransfers: [],
            transferReconciliations: [],
            branchApprovals: [],
            dailyShiftClosings: [],
            productLedger: [],
            syncOutbox: [],
            settings: {
              ...seedBase.settings,
              ownerUserId: remoteUid,
              companyEmail: cloudSignIn.session.email || candidateEmail,
              syncConfig: {
                ...(seedBase.settings.syncConfig || getDefaultSyncConfig(candidateEmail)),
                supabaseUrl: resolvedCfg.supabaseUrl,
                supabaseAnonKey: resolvedCfg.supabaseAnonKey,
                supabaseAccessToken: cloudSignIn.session.accessToken,
                supabaseRefreshToken: cloudSignIn.session.refreshToken,
                supabaseTokenExpiresAt: cloudSignIn.session.expiresAt,
                cloudUserId: remoteUid,
                tenantId: remoteUid,
                cloudAuthEmail: cloudSignIn.session.email || candidateEmail,
                orgSyncEmail: cloudSignIn.session.email || candidateEmail,
                tableSyncWatermarks: {},
                lastOnlinePullAt: 0,
              },
            },
          };

          const pulledOutcome = await runCloudSyncAll({
            state: hydrationBase,
            supabaseUrl: resolvedCfg.supabaseUrl,
            supabaseAnonKey: resolvedCfg.supabaseAnonKey,
            accessToken: cloudSignIn.session.accessToken,
            isOnline: true,
          });

          let hydratedState = pulledOutcome.nextState;
          let matchedRemoteUser =
            hydratedState.users.find(
              (u) =>
                (u.email || '').trim().toLowerCase() === candidateEmail ||
                u.role === 'admin'
            ) || hydratedState.users[0];

          const fallbackMainBranch = hydratedState.branches[0];
          if (!matchedRemoteUser) {
            matchedRemoteUser = {
              id: `usr-${remoteUid.slice(-8)}`,
              globalId: generateUuid(),
              tenantId: remoteUid,
              userId: remoteUid,
              username: cleanId,
              password: '',
              passwordHash: hashUserPassword(trimmedPass),
              fullName: cleanId,
              role: 'admin',
              branchId: fallbackMainBranch?.id || '',
              phone: digitsOnly,
              email: cloudSignIn.session.email || candidateEmail,
              isActive: true,
              syncFlag: 1,
              createdAt: getTrustedIsoTimestamp(),
              updatedAt: getTrustedIsoTimestamp(),
            };
            hydratedState = {
              ...hydratedState,
              users: [matchedRemoteUser, ...hydratedState.users],
            };
          } else {
            const boundId = matchedRemoteUser.id;
            matchedRemoteUser = {
              ...matchedRemoteUser,
              password: '',
              passwordHash: hashUserPassword(trimmedPass),
              userId: remoteUid,
              tenantId: remoteUid,
            };
            hydratedState = {
              ...hydratedState,
              users: hydratedState.users.map((u) => (u.id === boundId ? matchedRemoteUser! : u)),
            };
          }

          if (hydratedState.branches.length > 0 && fallbackMainBranch?.name) {
            hydratedState = {
              ...hydratedState,
              settings: {
                ...hydratedState.settings,
                hasRegisteredAccount: true,
                companyName: fallbackMainBranch.name.replace(/ — الفرع الرئيسي$/, '') || hydratedState.settings.companyName,
              },
            };
          }

          const targetBranch =
            matchedRemoteUser.role === 'admin'
              ? selectedBranchId && selectedBranchId !== 'auto'
                ? selectedBranchId
                : 'all'
              : matchedRemoteUser.branchId;

          const nowHydrate = getTrustedIsoTimestamp();
          const deviceSessionId = `dev-${getAndroidBridge() ? 'android' : 'web'}-${matchedRemoteUser.id}`;
          const newDeviceSession: DeviceSessionRecord = {
            id: deviceSessionId,
            userId: matchedRemoteUser.id,
            userName: matchedRemoteUser.fullName,
            branchId: targetBranch === 'all' ? matchedRemoteUser.branchId : targetBranch,
            deviceLabel: getAndroidBridge() ? 'تطبيق أندرويد' : 'متصفح الويب',
            platform: getAndroidBridge() ? 'android' : 'web',
            startedAt: nowHydrate,
            lastSeenAt: nowHydrate,
            isRevoked: false,
          };
          hydratedState = sanitizeStateForStorage({
            ...hydratedState,
            deviceSessions: [
              newDeviceSession,
              ...(hydratedState.deviceSessions || []).filter((s) => s.id !== deviceSessionId),
            ].slice(0, 40),
          });
          setState(hydratedState);
          setIsPlatformOwnerSession(false);
          setIsOwnerPortal(false);
          setCurrentUserId(matchedRemoteUser.id);
          setActiveBranchIdState(targetBranch);
          setActiveNav('dashboard');
          pushToast(
            'success',
            `تم تسجيل الدخول واستعادة بيانات السحابة بنجاح (${pulledOutcome.pulledCount} سجل).`
          );
          return { ok: true, isPlatformOwner: false };
        }
      }
    }

    if (!auth.ok) {
      const clean = username.trim();
      const logUser: UserAccount = auth.user || {
        id: 'guest',
        username: clean || 'unknown',
        password: '',
        fullName: clean || 'مستخدم غير معروف',
        role: 'junior',
        branchId: curState.branches[0]?.id || '',
        phone: '',
        isActive: false,
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        auditLogs: [
          makeAudit(
            logUser,
            'login_failed',
            auth.reason === 'inactive' ? 'محاولة دخول مرفوضة' : 'محاولة دخول فاشلة',
            auth.user ? auth.user.id : 'auth-fail',
            auth.user ? auth.user.username : clean || 'فارغ',
            null,
            auth.error,
            auth.user ? auth.user.branchId : prev.branches[0]?.id || ''
          ),
          ...prev.auditLogs,
        ],
      }));
      return { ok: false, error: auth.error };
    }

    if (pinBoundUserId) {
      const boundHash = hashUserPassword(trimmedPass);
      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) =>
          u.id === pinBoundUserId ? { ...u, password: '', passwordHash: boundHash } : u
        ),
      }));
    }

    const user = auth.user;
    const nextBranch = auth.targetBranchId;

    setIsPlatformOwnerSession(false);
    setIsOwnerPortal(false);
    setCurrentUserId(user.id);
    setActiveBranchIdState(nextBranch);
    setActiveNav('dashboard');
    // Automatic silent background cloud auth for admins / owners when online
    if (connectivity.isOnline && user.role === 'admin' && trimmedPass.length >= 3) {
      const resolvedCfg = resolveSupabaseConfig(stateRef.current.settings.syncConfig);
      const derivedEmail = (
        user.email?.trim() ||
        stateRef.current.settings.syncConfig?.cloudAuthEmail?.trim() ||
        derivePhoneAuthEmail(user.countryCode, user.phone || '')
      ).toLowerCase();
      if (derivedEmail && resolvedCfg.supabaseUrl && resolvedCfg.supabaseAnonKey) {
        void ensureSupabaseAuthSession({
          supabaseUrl: resolvedCfg.supabaseUrl,
          supabaseAnonKey: resolvedCfg.supabaseAnonKey,
          email: derivedEmail,
          password: trimmedPass,
          metadata: {
            full_name: user.fullName,
            phone: user.phone,
            user_id: user.userId || user.id,
            tenant_id: user.tenantId || user.userId || user.id,
          },
        }).then((sessionRes) => {
          if (!sessionRes.ok) return;
          setState((prev) => {
            const remoteUid = sessionRes.session.userId;
            const rebound = remoteUid ? rebindStateOwnerUid(prev, remoteUid) : prev;
            return {
              ...rebound,
              settings: {
                ...rebound.settings,
                syncConfig: {
                  ...(rebound.settings.syncConfig || getDefaultSyncConfig(rebound.settings.companyEmail)),
                  supabaseUrl: resolvedCfg.supabaseUrl,
                  supabaseAnonKey: resolvedCfg.supabaseAnonKey,
                  supabaseAccessToken: sessionRes.session.accessToken,
                  supabaseRefreshToken: sessionRes.session.refreshToken,
                  supabaseTokenExpiresAt: sessionRes.session.expiresAt,
                  ...(remoteUid ? { cloudUserId: remoteUid, tenantId: remoteUid } : {}),
                  cloudAuthEmail: sessionRes.session.email || derivedEmail,
                },
              },
            };
          });
          window.setTimeout(() => {
            void runCloudSyncNow(true);
          }, 150);
        });
      }
    }

    const userAlerts = computeSystemAlerts(curState, nextBranch, user.role, user.branchId, todayIso);
    if (userAlerts.overdueCustomers.length > 0 || userAlerts.lowStockItems.length > 0) {
      setAlertsModalOpen(true);
    }
    const chosenBranchName =
      nextBranch === 'all'
        ? 'جميع الفروع'
        : curState.branches.find((b) => b.id === nextBranch)?.name || user.branchId;
    const nowIsoLogin = getTrustedIsoTimestamp();
    const devSessId = `dev-${getAndroidBridge() ? 'android' : 'web'}-${user.id}`;
    const devSession: DeviceSessionRecord = {
      id: devSessId,
      userId: user.id,
      userName: user.fullName,
      branchId: nextBranch === 'all' ? user.branchId : nextBranch,
      deviceLabel: getAndroidBridge() ? 'تطبيق أندرويد' : 'متصفح الويب',
      platform: getAndroidBridge() ? 'android' : 'web',
      startedAt: nowIsoLogin,
      lastSeenAt: nowIsoLogin,
      isRevoked: false,
    };
    setState((prev) => ({
      ...prev,
      deviceSessions: [
        devSession,
        ...(prev.deviceSessions || []).filter((s) => s.id !== devSessId),
      ].slice(0, 40),
      auditLogs: [
        makeAudit(
          user,
          'login',
          'جلسة مستخدم',
          user.id,
          user.username,
          null,
          `تسجيل دخول (${user.fullName}) — ${chosenBranchName}`,
          nextBranch === 'all' ? user.branchId : nextBranch
        ),
        ...prev.auditLogs,
      ],
    }));
    return { ok: true, isPlatformOwner: false };
  };

  const loginEmployee: StoreContextValue['loginEmployee'] = async (
    identifier,
    password,
    selectedBranchId
  ) => {
    const auth = matchUserCredentials({
      users: stateRef.current.users,
      branches: stateRef.current.branches,
      username: identifier,
      password,
      selectedBranchId,
    });
    if (!auth.ok) {
      return { ok: false, error: auth.error };
    }
    if (!auth.user.isActive) {
      return { ok: false, error: 'حساب الموظف غير نشط حالياً (is_active != 1).' };
    }
    return login(identifier, password, selectedBranchId);
  };

  const registerOwner: StoreContextValue['registerOwner'] = async (input) => {
    const res = registerOwnerAccountInState({
      state: stateRef.current,
      fullName: input.fullName,
      countryCode: input.countryCode,
      phone: input.phone,
      email: input.email,
      password: input.password,
      storeName: input.storeName,
    });
    if (!res.ok || !res.nextState || !res.ownerUser || !res.mainBranch) {
      return { ok: false, error: res.error || 'تعذر تسجيل حساب المالك.' };
    }
    let finalState = res.nextState;
    const ownerUserId = res.ownerUser.userId || res.ownerUser.id;
    const authEmail =
      (input.email || '').trim().toLowerCase() ||
      res.ownerUser.email ||
      derivePhoneAuthEmail(input.countryCode, input.phone);

    // Silent background Supabase Auth signup + login when online
    const resolved = resolveSupabaseConfig(finalState.settings.syncConfig);
    if (resolved.supabaseUrl && resolved.supabaseAnonKey && connectivity.isOnline && authEmail) {
      const authRes = await ensureSupabaseAuthSession({
        supabaseUrl: resolved.supabaseUrl,
        supabaseAnonKey: resolved.supabaseAnonKey,
        email: authEmail,
        password: input.password,
        metadata: {
          full_name: input.fullName.trim(),
          phone: `${input.countryCode.trim()}${input.phone.trim()}`,
          user_id: ownerUserId,
          tenant_id: ownerUserId,
        },
      });
      if (authRes.ok) {
        const remoteUid = authRes.session.userId;
        if (remoteUid) {
          finalState = rebindStateOwnerUid(finalState, remoteUid);
        }
        finalState = {
          ...finalState,
          settings: {
            ...finalState.settings,
            syncConfig: {
              ...(finalState.settings.syncConfig || getDefaultSyncConfig()),
              tenantId: remoteUid || ownerUserId,
              supabaseUrl: resolved.supabaseUrl,
              supabaseAnonKey: resolved.supabaseAnonKey,
              cloudAuthEmail: authRes.session.email || authEmail,
              ...(remoteUid ? { cloudUserId: remoteUid } : {}),
              supabaseAccessToken: authRes.session.accessToken,
              supabaseRefreshToken: authRes.session.refreshToken,
              supabaseTokenExpiresAt: authRes.session.expiresAt,
            },
          },
        };
      }
    }

    setState(finalState);
    setIsPlatformOwnerSession(false);
    setIsOwnerPortal(false);
    setCurrentUserId(res.ownerUser.id);
    setActiveBranchIdState('all');
    setActiveNav('dashboard');
    // Do NOT auto-run cloud sync for new subscribers — sync remains disabled until developer issues a timed grant
    pushToast(
      'success',
      `مرحباً ${res.ownerUser.fullName}! تم إنشاء حساب المالك وربط «${res.mainBranch.name}» بنجاح.`
    );
    return { ok: true };
  };

  const logout = () => {
    if (currentUser) {
      const exiting = currentUser;
      const nowExit = getTrustedIsoTimestamp();
      setState((prev) => ({
        ...prev,
        deviceSessions: (prev.deviceSessions || []).map((s) =>
          s.userId === exiting.id ? { ...s, lastSeenAt: nowExit } : s
        ),
        auditLogs: [
          makeAudit(
            exiting,
            'logout',
            'جلسة مستخدم',
            exiting.id,
            exiting.username,
            null,
            `تسجيل خروج (${exiting.fullName})`,
            exiting.branchId
          ),
          ...prev.auditLogs,
        ],
      }));
    }
    setCurrentUserId(null);
    setAlertsModalOpen(false);
    setIsOwnerPreviewingSubscriber(false);
    setIsPlatformOwnerSession(false);
    setIsOwnerPortal(false);
    try {
      localStorage.removeItem(SESSION_KEY);
      localStorage.removeItem(OWNER_SESSION_KEY);
      localStorage.removeItem(PLATFORM_OWNER_SESSION_KEY);
      // Note: DEVICE_BRANCH_BINDING_KEY is intentionally preserved across logout
      // so a one-time paired branch device logs back in directly without re-asking for the join key.
    } catch {
      // ignore
    }
  };

  const revokeDeviceSession: StoreContextValue['revokeDeviceSession'] = (sessionId) => {
    if (!currentUser || (currentUser.role !== 'admin' && !isOwnerPortal)) return;
    const nowIso = getTrustedIsoTimestamp();
    setState((prev) => ({
      ...prev,
      deviceSessions: (prev.deviceSessions || []).map((s) =>
        s.id === sessionId ? { ...s, isRevoked: true, lastSeenAt: nowIso } : s
      ),
    }));
    pushToast('info', 'تم إيقاف جلسة الجهاز المحددة.');
  };

  const loginOwnerPortal: StoreContextValue['loginOwnerPortal'] = (
    username,
    password,
    activationKey
  ) => {
    const curState = stateRef.current;
    const check = verifyOwnerPortalCredentials({
      username,
      password,
      activationKey,
      expectedUsername: curState.ownerConfig.ownerPortalUsername,
      expectedPasswordHash: curState.ownerConfig.ownerPortalPasswordHash,
      expectedActivationKeyHash: curState.ownerConfig.ownerPortalActivationKeyHash,
      expectedPhone: curState.ownerConfig.ownerPhone,
      expectedEmail: curState.ownerConfig.ownerPortalEmail || curState.ownerConfig.supportEmail,
    });
    if (!check.ok) return check;

    const ownerAccount =
      curState.users.find((u) => u.role === 'admin' && u.isActive) ??
      curState.users.find((u) => u.role === 'admin') ??
      curState.users[0];

    setIsPlatformOwnerSession(true);
    setIsOwnerPortal(true);
    setIsOwnerPreviewingSubscriber(false);
    if (ownerAccount) {
      setCurrentUserId(ownerAccount.id);
    }
    setActiveBranchIdState('all');
    setAlertsModalOpen(false);
    if (password.trim()) {
      void connectOwnerCloudSession(password, { silent: true });
    }
    pushToast('success', `مرحباً ${curState.ownerConfig.ownerName} — تم فتح بوابة المطور بنجاح.`);
    return { ok: true };
  };

  const logoutOwnerPortal = () => {
    logout();
  };

  const enterSubscriberPreview = () => {
    const adminUser = state.users.find((u) => u.role === 'admin' && u.isActive) ?? state.users[0];
    if (!adminUser) return;
    setIsOwnerPortal(false);
    setIsOwnerPreviewingSubscriber(true);
    setCurrentUserId(adminUser.id);
    setActiveBranchIdState('all');
    setActiveNav('dashboard');
    setAlertsModalOpen(false);
  };

  const returnToOwnerPortal = () => {
    setIsOwnerPreviewingSubscriber(false);
    setIsOwnerPortal(true);
  };

  const quickSetCustomerRegion = (customerId: string, regionId: string) => {
    if (!currentUser) return;
    const target = state.customers.find((c) => c.id === customerId);
    if (!target) return;
    if (currentUser.role !== 'admin' && target.branchId !== currentUser.branchId) {
      pushToast('error', 'لا يمكن تعديل عميل يتبع فرعاً آخر.');
      return;
    }
    const oldRegName = state.regions.find((r) => r.id === target.regionId)?.name || 'بدون منطقة';
    const newRegName = state.regions.find((r) => r.id === regionId)?.name || 'بدون منطقة';
    if (target.regionId === regionId) return;
    setState((prev) => ({
      ...prev,
      customers: prev.customers.map((c) => (c.id === customerId ? { ...c, regionId } : c)),
      auditLogs: [
        makeAudit(
          currentUser,
          'update',
          'ربط عميل بمنطقة',
          target.id,
          target.name,
          oldRegName,
          newRegName,
          target.branchId,
          undefined,
          {
            fieldChanges: [{ field: 'المنطقة', before: oldRegName, after: newRegName }],
            targetNav: 'regions',
            targetRecordId: regionId,
          }
        ),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', `تم ربط "${target.name}" بمنطقة "${newRegName}".`);
  };

  const createInvoice = (input: CreateInvoiceInput) => {
    if (!currentUser) return { ok: false, error: 'الرجاء تسجيل الدخول أولاً.' };
    const writeGuard = ensureWriteAllowed(input.date, workingBranchId);
    if (!writeGuard.ok) {
      return { ok: false, error: writeGuard.error };
    }
    if (!hasBranchPermission(currentUser, workingBranchId, 'canCreate')) {
      return { ok: false, error: 'لا تملك صلاحية إنشاء فواتير جديدة في هذا الفرع.' };
    }
    const rawSubtotal = input.lines.reduce((s, l) => s + l.lineTotal, 0);
    const discCheck = checkUserDiscountLimit({
      user: currentUser,
      branchId: workingBranchId,
      subtotal: rawSubtotal,
      discountAmount: input.discount || 0,
    });
    if (!discCheck.ok) {
      return { ok: false, error: discCheck.error || 'لا تملك صلاحية منح هذا الخصم.' };
    }
    const brAssign = getEffectiveBranchAssignment(currentUser, workingBranchId);
    const previewNet = Math.max(0, rawSubtotal - (input.discount || 0));
    if (
      currentUser.role !== 'admin' &&
      brAssign.maxInvoiceAmount !== null &&
      brAssign.maxInvoiceAmount !== undefined &&
      brAssign.maxInvoiceAmount > 0 &&
      previewNet > brAssign.maxInvoiceAmount
    ) {
      return {
        ok: false,
        error: `قيمة الفاتورة (${previewNet.toLocaleString('en-US')}) تتجاوز الحد الأقصى المسموح لك في هذا الفرع (${brAssign.maxInvoiceAmount.toLocaleString('en-US')}).`,
      };
    }
    if (!input.warehouseId) return { ok: false, error: 'يرجى اختيار المخزن.' };
    const selectedWh = state.warehouses.find((w) => w.id === input.warehouseId);
    if (!selectedWh) return { ok: false, error: 'المخزن المختار غير موجود.' };
    if (!canUserUseWarehouse(selectedWh, currentUser)) {
      return { ok: false, error: `لا تملك صلاحية العمل على المخزن "${selectedWh.name}".` };
    }
    if (!input.partyId) return { ok: false, error: 'يرجى اختيار العميل أو المورد.' };
    if (input.lines.length === 0) return { ok: false, error: 'يجب إضافة صنف واحد على الأقل للفاتورة.' };
    if (input.paymentMethod === 'cash') {
      if (!input.cashboxId) return { ok: false, error: 'يرجى اختيار الصندوق للدفع النقدي.' };
      const selectedCb = state.cashboxes.find((c) => c.id === input.cashboxId);
      if (!selectedCb) return { ok: false, error: 'الصندوق المختار غير موجود.' };
      if (!canUserUseCashbox(selectedCb, currentUser)) {
        return { ok: false, error: `لا تملك صلاحية التحصيل أو الصرف من الصندوق "${selectedCb.name}".` };
      }
    }

    const branchId = workingBranchId;
    const isSale = input.type === 'sale';
    const isPurchase = input.type === 'purchase';
    const isSaleReturn = input.type === 'sale_return';
    const isPurchaseReturn = input.type === 'purchase_return';

    // Validate stock availability for outgoing operations (sale / purchase_return)
    if (isSale || isPurchaseReturn) {
      for (const line of input.lines) {
        const itm = state.items.find((i) => i.id === line.itemId && i.branchId === branchId);
        if (!itm) return { ok: false, error: `الصنف "${line.itemName}" غير موجود في هذا الفرع.` };
        const avail = Number(itm.stockByWarehouse[input.warehouseId] || 0);
        if (line.quantity > avail) {
          return {
            ok: false,
            error: `الكمية المطلوبة من "${itm.name}" (${line.quantity}) أكبر من المتوفر بالمخزن (${avail}).`,
          };
        }
      }
    }

    // Re-verify Section 6 Smart Special-Item rules server-style on save
    if (isSale) {
      const customer =
        input.partyId === 'cash_customer'
          ? null
          : state.customers.find((c) => c.id === input.partyId && c.branchId === branchId) ?? null;

      for (const line of input.lines) {
        const itm = state.items.find((i) => i.id === line.itemId);
        if (!itm || !itm.specialGroupId) continue;
        const grp = state.specialGroups.find((g) => g.id === itm.specialGroupId) ?? null;
        const check = evaluateSpecialItemEligibility({
          item: itm,
          specialGroup: grp,
          customer,
          userRole: currentUser.role,
          referenceDate: input.date,
          currency: state.settings.currencySymbol,
        });
        if (check.decision === 'block') {
          return { ok: false, error: check.message };
        }
        if (check.decision === 'warn_override' && !line.overrideApplied) {
          return { ok: false, error: `يجب تأكيد تجاوز التحذير للصنف المميز "${itm.name}".` };
        }
      }
    }

    const totals = calculateInvoiceTotals(input.lines, input.discount);
    const anomaly = detectInvoiceAnomalyWarnings({
      candidate: {
        branchId,
        type: input.type,
        partyId: input.partyId,
        netTotal: totals.netTotal,
        subtotal: totals.subtotal,
        discount: totals.discount,
        lines: input.lines,
      },
      existingInvoices: state.invoices,
      allowBelowCost: currentUser.role === 'admin' || hasBranchPermission(currentUser, branchId, 'canEditInvoicePrices'),
    });
    if (anomaly.requiresAdminApproval) {
      return {
        ok: false,
        error: anomaly.warnings[0] || 'سعر البيع أقل من الحد التشغيلي المعتمد — يتطلب اعتماد المدير.',
      };
    }
    for (const wMsg of anomaly.warnings) {
      pushToast('warning', wMsg);
    }
    const numCfg = getResolvedNumbering(state.settings);
    const brIndex = Math.max(1, state.branches.findIndex((b) => b.id === branchId) + 1);
    const brObj = state.branches.find((b) => b.id === branchId) ?? null;
    const invRule = numCfg[input.type];
    const existingBranchInvNumbers = state.invoices
      .filter(
        (i) =>
          i.type === input.type &&
          (invRule?.includeBranchCode ? true : i.branchId === branchId)
      )
      .map((i) => i.invoiceNumber);
    const invoiceNumber = generateNextSmartCode({
      docKey: input.type,
      config: numCfg,
      existingCodes: existingBranchInvNumbers,
      branch: brObj,
      branchIndex: brIndex,
      dateIso: input.date,
      reuseDeletedGap: Boolean(state.settings.reuseDeletedDocNumbers),
    });
    const checkAllBranches = Boolean(
      invRule?.includeBranchCode && numCfg.globalSequenceAcrossBranches !== false
    );
    const isDuplicateInvNum = state.invoices.some(
      (i) =>
        i.type === input.type &&
        (checkAllBranches ? true : i.branchId === branchId) &&
        i.invoiceNumber.trim().toUpperCase() === invoiceNumber.trim().toUpperCase()
    );
    if (isDuplicateInvNum) {
      return {
        ok: false,
        error: `رقم الفاتورة (${invoiceNumber}) مسجل مسبقاً. تم إيقاف الحفظ لمنع التكرار.`,
      };
    }

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const newInvoice: Invoice = stampSyncMetadata(
      {
        id: makeId('inv'),
        uuid: generateUuid(),
        invoiceNumber,
        type: input.type,
        branchId,
        warehouseId: input.warehouseId,
        date: input.date,
        partyId: input.partyId,
        partyName: input.partyName,
        regionId: input.regionId,
        paymentMethod: input.paymentMethod,
        cashboxId: input.paymentMethod === 'cash' ? input.cashboxId : undefined,
        lines: input.lines.map((l) => ({
          ...l,
          lineTotal: roundMoney(l.quantity * l.unitPrice),
        })),
        subtotal: totals.subtotal,
        discount: totals.discount,
        netTotal: totals.netTotal,
        totalCost: totals.totalCost,
        notes: input.notes?.trim() || undefined,
        createdByUserId: currentUser.id,
        createdByName: currentUser.fullName,
        createdByRole: currentUser.role,
        createdAt: nowIso,
        updatedAt: nowIso,
        version: 1,
        isSynced: false,
        isModifiedAfterSync: false,
        isDeletedAfterSync: false,
        frozenForReview: false,
      },
      { userId: ownerUid, branchId, nowIso }
    );

    const overrides = newInvoice.lines.filter((l) => l.overrideApplied);

    setState((prev) => {
      // Update warehouse stock & append productLedger movements
      const stockDeltaSign = isSale || isPurchaseReturn ? -1 : 1;
      const newLedgerEntries: ProductLedgerEntry[] = [];
      const touchedItems: InventoryItem[] = [];
      const items = prev.items.map((itm) => {
        const matchedLines = newInvoice.lines.filter((l) => l.itemId === itm.id);
        if (matchedLines.length === 0) return itm;
        const qtySum = matchedLines.reduce(
          (s, l) => s + (l.quantityInBaseUnit && l.quantityInBaseUnit > 0 ? l.quantityInBaseUnit : l.quantity),
          0
        );
        const currentQty = Number(itm.stockByWarehouse[input.warehouseId] || 0);
        const nextQty = roundMoney(currentQty + stockDeltaSign * qtySum);
        const firstLine = matchedLines[0];
        const firstBaseQty =
          firstLine.quantityInBaseUnit && firstLine.quantityInBaseUnit > 0
            ? firstLine.quantityInBaseUnit
            : firstLine.quantity;
        const baseUnitCost = firstBaseQty > 0 ? roundMoney(firstLine.lineTotal / firstBaseQty) : firstLine.unitPrice;
        const updatedCost = isPurchase && baseUnitCost > 0 ? baseUnitCost : itm.costPrice;
        newLedgerEntries.push(
          stampSyncMetadata(
            {
              id: makeId('led'),
              branchId,
              warehouseId: input.warehouseId,
              itemId: itm.id,
              itemName: itm.name,
              date: newInvoice.date,
              movementType: input.type,
              referenceNumber: newInvoice.invoiceNumber,
              qtyIn: stockDeltaSign > 0 ? roundMoney(qtySum) : 0,
              qtyOut: stockDeltaSign < 0 ? roundMoney(qtySum) : 0,
              balanceAfter: nextQty,
              notes: newInvoice.partyName,
              createdAt: nowIso,
            },
            { userId: ownerUid, branchId, nowIso }
          )
        );
        const updatedItm: InventoryItem = {
          ...itm,
          costPrice: updatedCost,
          stockByWarehouse: {
            ...itm.stockByWarehouse,
            [input.warehouseId]: nextQty,
          },
          syncFlag: 0 as const,
          updatedAt: nowIso,
        };
        touchedItems.push(updatedItm);
        return updatedItm;
      });

      // Update customer balance (credit sale increases debt; credit sale_return reduces debt)
      let customers = prev.customers;
      let touchedCustomer: Customer | undefined;
      if ((isSale || isSaleReturn) && input.partyId !== 'cash_customer' && input.paymentMethod === 'credit') {
        const delta = isSale ? newInvoice.netTotal : -newInvoice.netTotal;
        customers = prev.customers.map((c) => {
          if (c.id !== input.partyId) return c;
          touchedCustomer = { ...c, balance: roundMoney(c.balance + delta), syncFlag: 0 as const, updatedAt: nowIso };
          return touchedCustomer;
        });
      }

      // Update supplier balance (credit purchase increases payable; credit purchase_return reduces payable)
      let suppliers = prev.suppliers;
      let touchedSupplier: Supplier | undefined;
      if ((isPurchase || isPurchaseReturn) && input.paymentMethod === 'credit') {
        const delta = isPurchase ? newInvoice.netTotal : -newInvoice.netTotal;
        suppliers = prev.suppliers.map((s) => {
          if (s.id !== input.partyId) return s;
          touchedSupplier = { ...s, balance: roundMoney(s.balance + delta), syncFlag: 0 as const, updatedAt: nowIso };
          return touchedSupplier;
        });
      }

      // Update cashbox balance if cash
      let cashboxes = prev.cashboxes;
      let touchedCashbox: Cashbox | undefined;
      if (input.paymentMethod === 'cash' && input.cashboxId) {
        const cashDelta = isSale || isPurchaseReturn ? newInvoice.netTotal : -newInvoice.netTotal;
        cashboxes = prev.cashboxes.map((cb) => {
          if (cb.id !== input.cashboxId) return cb;
          touchedCashbox = {
            ...cb,
            balance: roundMoney(cb.balance + cashDelta),
            syncFlag: 0 as const,
            updatedAt: nowIso,
          };
          return touchedCashbox;
        });
      }

      const typeNameMap: Record<InvoiceType, string> = {
        sale: 'فاتورة مبيعات',
        purchase: 'فاتورة مشتريات',
        sale_return: 'مردود مبيعات',
        purchase_return: 'مردود مشتريات',
      };

      const newAudits: AuditLogEntry[] = [
        makeAudit(
          currentUser,
          'create',
          typeNameMap[input.type],
          newInvoice.id,
          newInvoice.invoiceNumber,
          null,
          `الطرف: ${newInvoice.partyName} | الصافي: ${newInvoice.netTotal} ${prev.settings.currencySymbol} | الدفع: ${
            newInvoice.paymentMethod === 'cash' ? 'نقدي' : 'آجل'
          }`,
          branchId
        ),
      ];

      if (overrides.length > 0) {
        newAudits.unshift(
          makeAudit(
            currentUser,
            'override',
            'تجاوز شرط صنف مميز',
            newInvoice.id,
            newInvoice.invoiceNumber,
            'عميل غير مؤهل',
            overrides.map((o) => `${o.itemName} (${o.overrideReason || 'تجاوز موثوق'})`).join('، '),
            branchId
          )
        );
      }

      let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: isSaleReturn || isPurchaseReturn ? 'returns' : 'invoices',
        operation: 'INSERT',
        recordId: newInvoice.id,
        globalId: newInvoice.globalId || newInvoice.uuid!,
        payload: newInvoice,
        userId: ownerUid,
        branchId,
        nowIso,
      });
      for (const ti of touchedItems) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'inventory_items',
          operation: 'UPDATE',
          recordId: ti.id,
          globalId: ti.globalId || ti.id,
          payload: ti,
          userId: ownerUid,
          branchId: ti.branchId,
          nowIso,
        });
      }
      for (const led of newLedgerEntries) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'product_ledger',
          operation: 'INSERT',
          recordId: led.id,
          globalId: led.globalId!,
          payload: led,
          userId: ownerUid,
          branchId,
          nowIso,
        });
      }
      if (touchedCustomer) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'customers',
          operation: 'UPDATE',
          recordId: touchedCustomer.id,
          globalId: touchedCustomer.globalId || touchedCustomer.id,
          payload: touchedCustomer,
          userId: ownerUid,
          branchId: touchedCustomer.branchId,
          nowIso,
        });
      }
      if (touchedSupplier) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'suppliers',
          operation: 'UPDATE',
          recordId: touchedSupplier.id,
          globalId: touchedSupplier.globalId || touchedSupplier.id,
          payload: touchedSupplier,
          userId: ownerUid,
          branchId: touchedSupplier.branchId,
          nowIso,
        });
      }
      if (touchedCashbox) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'cashboxes',
          operation: 'UPDATE',
          recordId: touchedCashbox.id,
          globalId: touchedCashbox.globalId || touchedCashbox.id,
          payload: touchedCashbox,
          userId: ownerUid,
          branchId: touchedCashbox.branchId,
          nowIso,
        });
      }

      const brObjForJe = prev.branches.find((b) => b.id === branchId);
      const autoJournal = buildJournalEntryFromInvoice({
        invoice: newInvoice,
        accounts: prev.accounts,
        existingEntries: prev.journalEntries || [],
        actor: { id: currentUser.id, fullName: currentUser.fullName },
        ownerUserId: ownerUid,
        cashboxes,
        customers,
        branchPrefix: brObjForJe?.code,
      });
      let nextAccounts = autoJournal
        ? applyJournalEntryToAccounts(prev.accounts, autoJournal)
        : prev.accounts;
      let nextEntries = autoJournal ? [autoJournal, ...(prev.journalEntries || [])] : (prev.journalEntries || []);
      if (autoJournal) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'journal_entries',
          operation: 'INSERT',
          recordId: autoJournal.id,
          globalId: autoJournal.globalId!,
          payload: autoJournal,
          userId: ownerUid,
          branchId,
          nowIso,
        });
      }

      // Atomic quick receipt on credit sale (posts Cash Dr / Customer AR Cr — never Cash->Cash or stale state!)
      let nextVouchers = prev.vouchers;
      let nextCustomers = customers;
      let nextCashboxes = cashboxes;
      const quickAmt = roundMoney(Number(input.quickReceiptAmount) || 0);
      if (
        input.type === 'sale' &&
        input.paymentMethod === 'credit' &&
        input.partyId !== 'cash_customer' &&
        quickAmt > 0 &&
        input.cashboxId
      ) {
        const targetCust = nextCustomers.find((c) => c.id === input.partyId);
        const arAccId = targetCust?.accountId || 'acc-102';
        const brIdxQ = Math.max(1, prev.branches.findIndex((b) => b.id === branchId) + 1);
        const qrNumber = buildBranchScopedSequenceNumber({
          prefix: 'RC',
          branch: brObjForJe ?? null,
          branchIndex: brIdxQ,
          datePart: input.date.slice(0, 4),
          existingNumbers: prev.vouchers.map((v) => v.voucherNumber),
          padLength: 4,
        });
        const qrVoucher: Voucher = stampSyncMetadata(
          {
            id: makeId('vch'),
            voucherNumber: qrNumber,
            type: 'receipt_customer',
            direction: 'in',
            date: input.date,
            branchId,
            cashboxId: input.cashboxId,
            accountId: arAccId,
            partyId: input.partyId,
            partyName: input.partyName || targetCust?.name || '',
            amount: quickAmt,
            reference: invoiceNumber,
            notes: `دفعة/واصل فوري على فاتورة ${invoiceNumber}`,
            status: 'posted',
            settlementAllocations: [{ invoiceId: newInvoice.id, invoiceNumber, amount: quickAmt }],
            createdByUserId: currentUser.id,
            createdByName: currentUser.fullName,
            createdAt: nowIso,
          },
          { userId: ownerUid, branchId, nowIso }
        );
        nextVouchers = [qrVoucher, ...nextVouchers];
        nextCashboxes = nextCashboxes.map((cb) =>
          cb.id === input.cashboxId
            ? { ...cb, balance: roundMoney(cb.balance + quickAmt), syncFlag: 0 as const, updatedAt: nowIso }
            : cb
        );
        nextCustomers = nextCustomers.map((c) => {
          if (c.id !== input.partyId) return c;
          const latestDate = !c.lastPaymentDate || input.date >= c.lastPaymentDate ? input.date : c.lastPaymentDate;
          return {
            ...c,
            balance: roundMoney(c.balance - quickAmt),
            lastPaymentDate: latestDate,
            syncFlag: 0 as const,
            updatedAt: nowIso,
          };
        });
        const qrJournal = buildJournalEntryFromVoucher({
          voucher: qrVoucher,
          accounts: nextAccounts,
          existingEntries: nextEntries,
          actor: { id: currentUser.id, fullName: currentUser.fullName },
          ownerUserId: ownerUid,
          cashboxes: nextCashboxes,
          customers: nextCustomers,
          suppliers: prev.suppliers,
          branchPrefix: brObjForJe?.code,
        });
        if (qrJournal) {
          nextAccounts = applyJournalEntryToAccounts(nextAccounts, qrJournal);
          nextEntries = [qrJournal, ...nextEntries];
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'journal_entries',
            operation: 'INSERT',
            recordId: qrJournal.id,
            globalId: qrJournal.globalId!,
            payload: qrJournal,
            userId: ownerUid,
            branchId,
            nowIso,
          });
        }
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'expenses',
          operation: 'INSERT',
          recordId: qrVoucher.id,
          globalId: qrVoucher.globalId || qrVoucher.uuid!,
          payload: qrVoucher,
          userId: ownerUid,
          branchId,
          nowIso,
        });
      }

      return {
        ...prev,
        items,
        customers: nextCustomers,
        suppliers,
        cashboxes: nextCashboxes,
        accounts: nextAccounts,
        invoices: [newInvoice, ...prev.invoices],
        vouchers: nextVouchers,
        productLedger: [...newLedgerEntries, ...(prev.productLedger || [])],
        journalEntries: nextEntries,
        syncOutbox: nextOutbox,
        auditLogs: [...newAudits, ...prev.auditLogs],
      };
    });

    const quickReceiptMsg =
      input.type === 'sale' &&
      input.paymentMethod === 'credit' &&
      input.partyId !== 'cash_customer' &&
      roundMoney(Number(input.quickReceiptAmount) || 0) > 0 &&
      input.cashboxId
        ? ' وإصدار سند قبض فوري على الفاتورة'
        : '';

    pushToast('success', `تم حفظ المستند ${invoiceNumber}${quickReceiptMsg} وتحديث المخزون والأرصدة تلقائياً.`);
    return { ok: true, invoice: newInvoice };
  };

  const updateInvoice: StoreContextValue['updateInvoice'] = (input) => {
    if (!currentUser) return { ok: false, error: 'الرجاء تسجيل الدخول.' };
    const oldInv = state.invoices.find((i) => i.id === input.id);
    if (!oldInv) return { ok: false, error: 'الفاتورة غير موجودة.' };

    const lockOrig = ensureWriteAllowed(oldInv.date, oldInv.branchId);
    if (!lockOrig.ok) return { ok: false, error: lockOrig.error };
    if (input.date && input.date !== oldInv.date) {
      const lockNew = ensureWriteAllowed(input.date, oldInv.branchId);
      if (!lockNew.ok) return { ok: false, error: lockNew.error };
    }

    if (!hasBranchPermission(currentUser, oldInv.branchId, 'canEdit')) {
      return { ok: false, error: 'لا تملك صلاحية تعديل الفواتير في هذا الفرع.' };
    }

    const nextLines: InvoiceLine[] = (input.lines ?? oldInv.lines).map((l) => ({
      ...l,
      quantity: Math.max(0.0001, Number(l.quantity) || 0),
      unitPrice: Math.max(0, roundMoney(Number(l.unitPrice) || 0)),
      lineTotal: roundMoney((Number(l.quantity) || 0) * (Number(l.unitPrice) || 0)),
    }));
    if (nextLines.length === 0) {
      return { ok: false, error: 'يجب أن تحتوي الفاتورة على صنف واحد على الأقل.' };
    }

    // Check granular permissions when deleting lines or modifying unit prices
    const oldLineIds = new Set(oldInv.lines.map((l) => l.id));
    const nextLineIds = new Set(nextLines.map((l) => l.id));
    const hasDeletedLine = oldInv.lines.some((ol) => !nextLineIds.has(ol.id) && !nextLines.some((nl) => nl.itemId === ol.itemId));
    if (hasDeletedLine && !hasBranchPermission(currentUser, oldInv.branchId, 'canDeleteInvoiceLines')) {
      return { ok: false, error: 'ليست لديك صلاحية حذف أصناف من الفاتورة — اطلب صلاحية حذف البنود من المدير.' };
    }

    const hasEditedPrice = nextLines.some((nl) => {
      const matched = oldInv.lines.find((ol) => ol.id === nl.id || (ol.itemId === nl.itemId && ol.unit === nl.unit));
      if (!matched) return false;
      return roundMoney(nl.unitPrice) !== roundMoney(matched.unitPrice);
    });
    if (hasEditedPrice && !hasBranchPermission(currentUser, oldInv.branchId, 'canEditInvoicePrices')) {
      return { ok: false, error: 'ليست لديك صلاحية تعديل أسعار الأصناف داخل الفاتورة.' };
    }

    const nextWarehouseId = input.warehouseId || oldInv.warehouseId;
    const nextDate = input.date || oldInv.date;
    const nextPaymentMethod = input.paymentMethod || oldInv.paymentMethod;
    const nextCashboxId =
      nextPaymentMethod === 'cash'
        ? input.cashboxId || oldInv.cashboxId || state.cashboxes.find((c) => c.branchId === oldInv.branchId)?.id
        : undefined;
    if (nextPaymentMethod === 'cash' && !nextCashboxId) {
      return { ok: false, error: 'يرجى اختيار الصندوق للدفع النقدي.' };
    }

    const cleanDiscount = Math.max(0, roundMoney(input.discount));
    const totals = calculateInvoiceTotals(nextLines, cleanDiscount);
    const computedNet =
      input.lines !== undefined
        ? totals.netTotal
        : typeof input.netTotal === 'number' && input.netTotal >= 0
          ? roundMoney(input.netTotal)
          : totals.netTotal;

    if (cleanDiscount !== oldInv.discount || nextLines.length !== oldInv.lines.length) {
      const discCheck = checkUserDiscountLimit({
        user: currentUser,
        branchId: oldInv.branchId,
        subtotal: totals.subtotal,
        discountAmount: cleanDiscount,
      });
      if (!discCheck.ok) {
        return { ok: false, error: discCheck.error || 'قيمة الخصم تتجاوز الحد المسموح لك.' };
      }
    }

    const isSale = oldInv.type === 'sale';
    const isPurchase = oldInv.type === 'purchase';
    const isSaleReturn = oldInv.type === 'sale_return';
    const isPurchaseReturn = oldInv.type === 'purchase_return';

    // Validate stock availability when modifying outgoing invoices (sale / purchase_return)
    if (isSale || isPurchaseReturn) {
      const requestedByItem = new Map<string, number>();
      for (const ln of nextLines) {
        requestedByItem.set(ln.itemId, roundMoney((requestedByItem.get(ln.itemId) || 0) + ln.quantity));
      }
      const oldOnTargetWhByItem = new Map<string, number>();
      if (oldInv.warehouseId === nextWarehouseId) {
        for (const ol of oldInv.lines) {
          oldOnTargetWhByItem.set(ol.itemId, roundMoney((oldOnTargetWhByItem.get(ol.itemId) || 0) + ol.quantity));
        }
      }
      for (const [itemId, reqQty] of requestedByItem.entries()) {
        const itm = state.items.find((i) => i.id === itemId);
        if (!itm) return { ok: false, error: 'أحد الأصناف المختارة غير موجود.' };
        const effectiveAvail = roundMoney(
          Number(itm.stockByWarehouse[nextWarehouseId] || 0) + (oldOnTargetWhByItem.get(itemId) || 0)
        );
        if (reqQty > effectiveAvail) {
          return {
            ok: false,
            error: `الكمية المطلوبة من "${itm.name}" (${reqQty}) تتجاوز المتوفر بالمخزن (${effectiveAvail}).`,
          };
        }
      }
    }

    const nextNotes = input.notes !== undefined ? input.notes.trim() || undefined : oldInv.notes;
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const wasSynced = Boolean(oldInv.isSynced);
    const nextVersion = (oldInv.version || 1) + 1;
    const recordUuid = ensureRecordUuid('inv', oldInv);

    const updatedInv: Invoice = stampSyncMetadata(
      {
        ...oldInv,
        uuid: recordUuid,
        warehouseId: nextWarehouseId,
        date: nextDate,
        paymentMethod: nextPaymentMethod,
        cashboxId: nextCashboxId,
        lines: nextLines,
        subtotal: totals.subtotal,
        discount: cleanDiscount,
        netTotal: computedNet,
        totalCost: totals.totalCost,
        notes: nextNotes,
        updatedAt: nowIso,
        version: nextVersion,
        isModifiedAfterSync: wasSynced ? true : oldInv.isModifiedAfterSync,
      },
      { userId: ownerUid, branchId: oldInv.branchId, syncFlag: 0, nowIso }
    );

    const oldLinesSummary = oldInv.lines.map((l) => `${l.itemName}×${l.quantity}`).join('، ');
    const newLinesSummary = updatedInv.lines.map((l) => `${l.itemName}×${l.quantity}`).join('، ');
    const changes = computeFieldChanges(
      {
        date: oldInv.date,
        warehouse: state.warehouses.find((w) => w.id === oldInv.warehouseId)?.name || oldInv.warehouseId,
        paymentMethod: oldInv.paymentMethod === 'cash' ? 'نقدي' : 'آجل',
        lines: oldLinesSummary,
        discount: oldInv.discount,
        netTotal: oldInv.netTotal,
        notes: oldInv.notes || '—',
      },
      {
        date: updatedInv.date,
        warehouse: state.warehouses.find((w) => w.id === updatedInv.warehouseId)?.name || updatedInv.warehouseId,
        paymentMethod: updatedInv.paymentMethod === 'cash' ? 'نقدي' : 'آجل',
        lines: newLinesSummary,
        discount: updatedInv.discount,
        netTotal: updatedInv.netTotal,
        notes: updatedInv.notes || '—',
      },
      {
        date: 'التاريخ',
        warehouse: 'المخزن',
        paymentMethod: 'طريقة الدفع',
        lines: 'البنود والكميات',
        discount: 'الخصم',
        netTotal: 'صافي الفاتورة',
        notes: 'الملاحظات',
      }
    );

    setState((prev) => {
      // 1. Atomic stock reversal (oldInv) + re-application (updatedInv) + ledger & outbox sync
      const revertStockSign = isSale || isPurchaseReturn ? 1 : -1;
      const applyStockSign = -revertStockSign;
      const touchedItems: InventoryItem[] = [];
      const newLedgerEntries: ProductLedgerEntry[] = [];
      const items = prev.items.map((itm) => {
        const oldQty = oldInv.lines
          .filter((l) => l.itemId === itm.id)
          .reduce((s, l) => s + l.quantity, 0);
        const newQty = updatedInv.lines
          .filter((l) => l.itemId === itm.id)
          .reduce((s, l) => s + l.quantity, 0);
        if (oldQty === 0 && newQty === 0) return itm;
        const nextStock = { ...itm.stockByWarehouse };
        if (oldQty !== 0) {
          nextStock[oldInv.warehouseId] = roundMoney((nextStock[oldInv.warehouseId] || 0) + revertStockSign * oldQty);
        }
        if (newQty !== 0) {
          nextStock[updatedInv.warehouseId] = roundMoney((nextStock[updatedInv.warehouseId] || 0) + applyStockSign * newQty);
        }
        const netDeltaQty = roundMoney(
          (nextStock[updatedInv.warehouseId] || 0) - (itm.stockByWarehouse[updatedInv.warehouseId] || 0)
        );
        if (netDeltaQty !== 0) {
          newLedgerEntries.push(
            stampSyncMetadata(
              {
                id: makeId('led'),
                branchId: oldInv.branchId,
                warehouseId: updatedInv.warehouseId,
                itemId: itm.id,
                itemName: itm.name,
                date: updatedInv.date,
                movementType: 'adjustment',
                referenceNumber: updatedInv.invoiceNumber,
                qtyIn: netDeltaQty > 0 ? netDeltaQty : 0,
                qtyOut: netDeltaQty < 0 ? Math.abs(netDeltaQty) : 0,
                balanceAfter: nextStock[updatedInv.warehouseId] || 0,
                notes: `تسوية تعديل مستند ${updatedInv.invoiceNumber}`,
                createdAt: nowIso,
              },
              { userId: ownerUid, branchId: oldInv.branchId, nowIso }
            )
          );
        }
        const updatedItem: InventoryItem = {
          ...itm,
          stockByWarehouse: nextStock,
          syncFlag: 0 as const,
          updatedAt: nowIso,
        };
        touchedItems.push(updatedItem);
        return updatedItem;
      });

      // 2. Atomic customer credit balance reversal + re-application
      let customers = prev.customers;
      let touchedCustomer: Customer | undefined;
      if ((isSale || isSaleReturn) && oldInv.partyId !== 'cash_customer') {
        const oldCreditDelta = oldInv.paymentMethod === 'credit' ? (isSale ? -oldInv.netTotal : oldInv.netTotal) : 0;
        const newCreditDelta = updatedInv.paymentMethod === 'credit' ? (isSale ? updatedInv.netTotal : -updatedInv.netTotal) : 0;
        const netCustDelta = roundMoney(oldCreditDelta + newCreditDelta);
        if (netCustDelta !== 0) {
          customers = prev.customers.map((c) => {
            if (c.id !== oldInv.partyId) return c;
            touchedCustomer = {
              ...c,
              balance: roundMoney(c.balance + netCustDelta),
              syncFlag: 0 as const,
              updatedAt: nowIso,
            };
            return touchedCustomer;
          });
        }
      }

      // 3. Atomic supplier credit balance reversal + re-application
      let suppliers = prev.suppliers;
      let touchedSupplier: Supplier | undefined;
      if (isPurchase || isPurchaseReturn) {
        const oldSupDelta = oldInv.paymentMethod === 'credit' ? (isPurchase ? -oldInv.netTotal : oldInv.netTotal) : 0;
        const newSupDelta = updatedInv.paymentMethod === 'credit' ? (isPurchase ? updatedInv.netTotal : -updatedInv.netTotal) : 0;
        const netSupDelta = roundMoney(oldSupDelta + newSupDelta);
        if (netSupDelta !== 0) {
          suppliers = prev.suppliers.map((s) => {
            if (s.id !== oldInv.partyId) return s;
            touchedSupplier = {
              ...s,
              balance: roundMoney(s.balance + netSupDelta),
              syncFlag: 0 as const,
              updatedAt: nowIso,
            };
            return touchedSupplier;
          });
        }
      }

      // 4. Atomic cashbox reversal + re-application
      let cashboxes = prev.cashboxes;
      const touchedCashboxes: Cashbox[] = [];
      const oldCashDelta =
        oldInv.paymentMethod === 'cash' && oldInv.cashboxId
          ? (isSale || isPurchaseReturn ? -oldInv.netTotal : oldInv.netTotal)
          : 0;
      const newCashDelta =
        updatedInv.paymentMethod === 'cash' && updatedInv.cashboxId
          ? (isSale || isPurchaseReturn ? updatedInv.netTotal : -updatedInv.netTotal)
          : 0;
      if (oldCashDelta !== 0 || newCashDelta !== 0) {
        cashboxes = prev.cashboxes.map((cb) => {
          let delta = 0;
          if (cb.id === oldInv.cashboxId) delta += oldCashDelta;
          if (cb.id === updatedInv.cashboxId) delta += newCashDelta;
          if (delta === 0) return cb;
          const nextCb = { ...cb, balance: roundMoney(cb.balance + delta), syncFlag: 0 as const, updatedAt: nowIso };
          touchedCashboxes.push(nextCb);
          return nextCb;
        });
      }

      const brName = prev.branches.find((b) => b.id === oldInv.branchId)?.name || oldInv.branchId;
      let nextPendingEdits = prev.pendingBranchEditsLog || [];
      if (wasSynced) {
        const lateEntry: LateModificationAlert = {
          id: makeId('lmod'),
          uuid: recordUuid,
          entityType: 'invoice',
          entityId: oldInv.id,
          docNumber: oldInv.invoiceNumber,
          branchId: oldInv.branchId,
          branchName: brName,
          action: 'modified_after_sync',
          modifiedByUserId: currentUser.id,
          modifiedByUserName: currentUser.fullName,
          modifiedAt: nowIso,
          syncedAt: oldInv.syncedAt || oldInv.createdAt,
          oldAmount: oldInv.netTotal,
          newAmount: updatedInv.netTotal,
          oldNotes: oldInv.notes,
          newNotes: input.reason ? `${updatedInv.notes || ''} (سبب التعديل: ${input.reason})`.trim() : updatedInv.notes,
          oldSnapshot: { ...oldInv } as unknown as Record<string, unknown>,
          newSnapshot: { ...updatedInv } as unknown as Record<string, unknown>,
          fieldChanges:
            changes.length > 0
              ? changes
              : [
                  {
                    field: 'صافي الفاتورة',
                    before: String(oldInv.netTotal),
                    after: String(updatedInv.netTotal),
                  },
                ],
          status: 'pending_review',
        };
        nextPendingEdits = [lateEntry, ...nextPendingEdits];
      }

      const auditEntry = makeAudit(
        currentUser,
        'update',
        wasSynced ? 'تعديل فاتورة بعد المزامنة ⚠️' : 'تعديل فاتورة',
        oldInv.id,
        oldInv.invoiceNumber,
        `الصافي: ${oldInv.netTotal} | الخصم: ${oldInv.discount} | الأصناف: ${oldInv.lines.length}`,
        `الصافي: ${updatedInv.netTotal} | الخصم: ${updatedInv.discount} | الأصناف: ${updatedInv.lines.length}${input.reason ? ` | السبب: ${input.reason}` : ''}`,
        oldInv.branchId
      );
      auditEntry.fieldChanges = changes;

      let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: isSaleReturn || isPurchaseReturn ? 'returns' : 'invoices',
        operation: 'UPDATE',
        recordId: updatedInv.id,
        globalId: updatedInv.globalId || updatedInv.uuid!,
        payload: updatedInv,
        userId: ownerUid,
        branchId: oldInv.branchId,
        nowIso,
      });
      for (const ti of touchedItems) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'inventory_items',
          operation: 'UPDATE',
          recordId: ti.id,
          globalId: ti.globalId || ti.id,
          payload: ti,
          userId: ownerUid,
          branchId: ti.branchId,
          nowIso,
        });
      }
      for (const led of newLedgerEntries) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'product_ledger',
          operation: 'INSERT',
          recordId: led.id,
          globalId: led.globalId!,
          payload: led,
          userId: ownerUid,
          branchId: oldInv.branchId,
          nowIso,
        });
      }
      if (touchedCustomer) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'customers',
          operation: 'UPDATE',
          recordId: touchedCustomer.id,
          globalId: touchedCustomer.globalId || touchedCustomer.id,
          payload: touchedCustomer,
          userId: ownerUid,
          branchId: touchedCustomer.branchId,
          nowIso,
        });
      }
      if (touchedSupplier) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'suppliers',
          operation: 'UPDATE',
          recordId: touchedSupplier.id,
          globalId: touchedSupplier.globalId || touchedSupplier.id,
          payload: touchedSupplier,
          userId: ownerUid,
          branchId: touchedSupplier.branchId,
          nowIso,
        });
      }
      for (const tc of touchedCashboxes) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'cashboxes',
          operation: 'UPDATE',
          recordId: tc.id,
          globalId: tc.globalId || tc.id,
          payload: tc,
          userId: ownerUid,
          branchId: tc.branchId,
          nowIso,
        });
      }

      const markedJournals: JournalEntry[] = [];
      const reversedJournals = (prev.journalEntries || []).map((je) => {
        if (je.referenceType === 'invoice' && je.referenceId === oldInv.id && !je.isReversed) {
          const rev: JournalEntry = { ...je, isReversed: true, syncFlag: 0, updatedAt: nowIso };
          markedJournals.push(rev);
          return rev;
        }
        return je;
      });
      for (const rj of markedJournals) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'journal_entries',
          operation: 'UPDATE',
          recordId: rj.id,
          globalId: rj.globalId || rj.id,
          payload: rj,
          userId: ownerUid,
          branchId: rj.branchId,
          nowIso,
        });
      }
      const replacementJournal = buildJournalEntryFromInvoice({
        invoice: updatedInv,
        accounts: prev.accounts,
        existingEntries: reversedJournals,
        actor: { id: currentUser.id, fullName: currentUser.fullName },
        ownerUserId: ownerUid,
      });
      if (replacementJournal) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'journal_entries',
          operation: 'INSERT',
          recordId: replacementJournal.id,
          globalId: replacementJournal.globalId!,
          payload: replacementJournal,
          userId: ownerUid,
          branchId: updatedInv.branchId,
          nowIso,
        });
      }

      return {
        ...prev,
        items,
        customers,
        suppliers,
        cashboxes,
        invoices: prev.invoices.map((i) => (i.id === oldInv.id ? updatedInv : i)),
        productLedger: [...newLedgerEntries, ...(prev.productLedger || [])],
        journalEntries: replacementJournal ? [replacementJournal, ...reversedJournals] : reversedJournals,
        pendingBranchEditsLog: nextPendingEdits,
        syncOutbox: nextOutbox,
        auditLogs: [auditEntry, ...prev.auditLogs],
      };
    });

    if (wasSynced) {
      pushToast(
        'warning',
        `تم تعديل الفاتورة ${oldInv.invoiceNumber} وتحديث المخزون والحسابات — تم وسمها (عُدّلت بعد الرفع).`
      );
    } else {
      pushToast('success', `تم حفظ تعديل الفاتورة ${oldInv.invoiceNumber} وتحديث المخزون والحسابات تلقائياً.`);
    }
    return { ok: true, invoice: updatedInv, lateEditLogged: wasSynced };
  };

  const deleteInvoice = (invoiceId: string) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const inv = state.invoices.find((i) => i.id === invoiceId);
    if (!inv) return { ok: false, error: 'الفاتورة غير موجودة.' };
    const lockDel = ensureWriteAllowed(inv.date, inv.branchId);
    if (!lockDel.ok) return { ok: false, error: lockDel.error };
    if (!hasBranchPermission(currentUser, inv.branchId, 'canDelete')) {
      return { ok: false, error: 'لا تملك صلاحية حذف الفواتير في هذا الفرع.' };
    }

    const isSale = inv.type === 'sale';
    const isPurchase = inv.type === 'purchase';
    const isSaleReturn = inv.type === 'sale_return';
    const isPurchaseReturn = inv.type === 'purchase_return';

    setState((prev) => {
      const deleteNowIso = getTrustedIsoTimestamp();
      const ownerUid = resolveOwnerUserId(prev);
      const reverseStockSign = isSale || isPurchaseReturn ? 1 : -1;
      const touchedItems: InventoryItem[] = [];
      const reversalLedgers: ProductLedgerEntry[] = [];
      const items = prev.items.map((itm) => {
        const matched = inv.lines.filter((l) => l.itemId === itm.id);
        if (matched.length === 0) return itm;
        const qty = matched.reduce((s, l) => s + l.quantity, 0);
        const cur = Number(itm.stockByWarehouse[inv.warehouseId] || 0);
        const nextQty = Math.max(0, roundMoney(cur + reverseStockSign * qty));
        reversalLedgers.push(
          stampSyncMetadata(
            {
              id: makeId('led'),
              branchId: inv.branchId,
              warehouseId: inv.warehouseId,
              itemId: itm.id,
              itemName: itm.name,
              date: todayIso,
              movementType: 'adjustment',
              referenceNumber: inv.invoiceNumber,
              qtyIn: reverseStockSign > 0 ? roundMoney(qty) : 0,
              qtyOut: reverseStockSign < 0 ? roundMoney(qty) : 0,
              balanceAfter: nextQty,
              notes: `عكس حركة حذف مستند ${inv.invoiceNumber}`,
              createdAt: deleteNowIso,
            },
            { userId: ownerUid, branchId: inv.branchId, nowIso: deleteNowIso }
          )
        );
        const updatedItem: InventoryItem = {
          ...itm,
          stockByWarehouse: {
            ...itm.stockByWarehouse,
            [inv.warehouseId]: nextQty,
          },
          syncFlag: 0 as const,
          updatedAt: deleteNowIso,
        };
        touchedItems.push(updatedItem);
        return updatedItem;
      });

      let customers = prev.customers;
      let touchedCustomer: Customer | undefined;
      if ((isSale || isSaleReturn) && inv.partyId !== 'cash_customer' && inv.paymentMethod === 'credit') {
        const delta = isSale ? -inv.netTotal : inv.netTotal;
        customers = prev.customers.map((c) => {
          if (c.id !== inv.partyId) return c;
          touchedCustomer = {
            ...c,
            balance: roundMoney(c.balance + delta),
            syncFlag: 0 as const,
            updatedAt: deleteNowIso,
          };
          return touchedCustomer;
        });
      }

      let suppliers = prev.suppliers;
      let touchedSupplier: Supplier | undefined;
      if ((isPurchase || isPurchaseReturn) && inv.paymentMethod === 'credit') {
        const delta = isPurchase ? -inv.netTotal : inv.netTotal;
        suppliers = prev.suppliers.map((s) => {
          if (s.id !== inv.partyId) return s;
          touchedSupplier = {
            ...s,
            balance: roundMoney(s.balance + delta),
            syncFlag: 0 as const,
            updatedAt: deleteNowIso,
          };
          return touchedSupplier;
        });
      }

      let cashboxes = prev.cashboxes;
      let touchedCashbox: Cashbox | undefined;
      if (inv.paymentMethod === 'cash' && inv.cashboxId) {
        const cashDelta = isSale || isPurchaseReturn ? -inv.netTotal : inv.netTotal;
        cashboxes = prev.cashboxes.map((cb) => {
          if (cb.id !== inv.cashboxId) return cb;
          touchedCashbox = {
            ...cb,
            balance: roundMoney(cb.balance + cashDelta),
            syncFlag: 0 as const,
            updatedAt: deleteNowIso,
          };
          return touchedCashbox;
        });
      }

      const brName = prev.branches.find((b) => b.id === inv.branchId)?.name || inv.branchId;
      let nextPendingEdits = prev.pendingBranchEditsLog || [];
      if (inv.isSynced) {
        const tombstone: LateModificationAlert = {
          id: makeId('ldel'),
          uuid: ensureRecordUuid('inv', inv),
          entityType: 'invoice',
          entityId: inv.id,
          docNumber: inv.invoiceNumber,
          branchId: inv.branchId,
          branchName: brName,
          action: 'deleted_after_sync',
          modifiedByUserId: currentUser.id,
          modifiedByUserName: currentUser.fullName,
          modifiedAt: deleteNowIso,
          syncedAt: inv.syncedAt || inv.createdAt,
          oldAmount: inv.netTotal,
          newAmount: 0,
          oldNotes: inv.notes,
          newNotes: 'تم حذف الفاتورة محلياً بعد رفعها للمدير العام',
          oldSnapshot: { ...inv } as unknown as Record<string, unknown>,
          fieldChanges: [
            {
              field: 'حالة الفاتورة',
              before: `معتمدة (${inv.netTotal})`,
              after: 'محذوفة بعد المزامنة',
            },
          ],
          status: 'pending_review',
        };
        nextPendingEdits = [tombstone, ...nextPendingEdits];
      }

      let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: isSaleReturn || isPurchaseReturn ? 'returns' : 'invoices',
        operation: 'DELETE',
        recordId: inv.id,
        globalId: inv.globalId || ensureRecordUuid('inv', inv),
        payload: { id: inv.id, globalId: inv.globalId || ensureRecordUuid('inv', inv), syncFlag: 2 },
        userId: ownerUid,
        branchId: inv.branchId,
        nowIso: deleteNowIso,
      });
      for (const ti of touchedItems) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'inventory_items',
          operation: 'UPDATE',
          recordId: ti.id,
          globalId: ti.globalId || ti.id,
          payload: ti,
          userId: ownerUid,
          branchId: ti.branchId,
          nowIso: deleteNowIso,
        });
      }
      for (const led of reversalLedgers) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'product_ledger',
          operation: 'INSERT',
          recordId: led.id,
          globalId: led.globalId!,
          payload: led,
          userId: ownerUid,
          branchId: inv.branchId,
          nowIso: deleteNowIso,
        });
      }
      if (touchedCustomer) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'customers',
          operation: 'UPDATE',
          recordId: touchedCustomer.id,
          globalId: touchedCustomer.globalId || touchedCustomer.id,
          payload: touchedCustomer,
          userId: ownerUid,
          branchId: touchedCustomer.branchId,
          nowIso: deleteNowIso,
        });
      }
      if (touchedSupplier) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'suppliers',
          operation: 'UPDATE',
          recordId: touchedSupplier.id,
          globalId: touchedSupplier.globalId || touchedSupplier.id,
          payload: touchedSupplier,
          userId: ownerUid,
          branchId: touchedSupplier.branchId,
          nowIso: deleteNowIso,
        });
      }
      if (touchedCashbox) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'cashboxes',
          operation: 'UPDATE',
          recordId: touchedCashbox.id,
          globalId: touchedCashbox.globalId || touchedCashbox.id,
          payload: touchedCashbox,
          userId: ownerUid,
          branchId: touchedCashbox.branchId,
          nowIso: deleteNowIso,
        });
      }

      const reversedJournalRows: JournalEntry[] = [];
      const nextJournalEntries = (prev.journalEntries || []).map((je) => {
        if (je.referenceType === 'invoice' && je.referenceId === inv.id && !je.isReversed) {
          const rev: JournalEntry = { ...je, isReversed: true, syncFlag: 0, updatedAt: deleteNowIso };
          reversedJournalRows.push(rev);
          return rev;
        }
        return je;
      });
      for (const rj of reversedJournalRows) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'journal_entries',
          operation: 'UPDATE',
          recordId: rj.id,
          globalId: rj.globalId || rj.id,
          payload: rj,
          userId: ownerUid,
          branchId: rj.branchId,
          nowIso: deleteNowIso,
        });
      }

      const rawCombinedLedger = [...reversalLedgers, ...(prev.productLedger || [])];
      const shouldRenumber =
        !inv.isSynced && prev.settings.autoRenumberOnDelete !== false;
      const brObjRen = prev.branches.find((b) => b.id === inv.branchId) ?? null;
      const brIdxRen = Math.max(1, prev.branches.findIndex((b) => b.id === inv.branchId) + 1);
      const effectiveLockedDate =
        prev.settings.branchLockedDates?.[inv.branchId] || prev.settings.lockedUntilDate;
      const renResult = shouldRenumber
        ? renumberInvoicesAfterDelete({
            invoices: prev.invoices,
            deletedInvoice: inv,
            config: getResolvedNumbering(prev.settings),
            branch: brObjRen,
            branches: prev.branches,
            branchIndex: brIdxRen,
            lockedUntilDate: effectiveLockedDate,
            journalEntries: nextJournalEntries,
            productLedger: rawCombinedLedger,
          })
        : {
            invoices: prev.invoices.filter((i) => i.id !== invoiceId),
            journalEntries: nextJournalEntries,
            productLedger: rawCombinedLedger,
            renumberedMap: {} as Record<string, string>,
            renumberedCount: 0,
          };

      const branchPrefixById = Object.fromEntries(
        prev.branches.map((b, i) => [b.id, b.branchPrefix || b.code || `B${i + 1}`])
      );
      const jeRenResult = shouldRenumber
        ? renumberJournalEntriesAfterDelete({
            entries: renResult.journalEntries,
            targetYear: inv.date.slice(0, 4),
            lockedUntilDate: effectiveLockedDate,
            branchPrefixById,
          })
        : { entries: renResult.journalEntries, renumberedCount: 0 };

      return {
        ...prev,
        items,
        customers,
        suppliers,
        cashboxes,
        invoices: renResult.invoices,
        productLedger: renResult.productLedger,
        journalEntries: jeRenResult.entries,
        pendingBranchEditsLog: nextPendingEdits,
        syncOutbox: nextOutbox,
        auditLogs: [
          makeAudit(
            currentUser,
            'delete',
            inv.isSynced ? 'حذف فاتورة بعد المزامنة ⚠️' : 'فاتورة',
            inv.id,
            inv.invoiceNumber,
            `الطرف: ${inv.partyName} | الصافي: ${inv.netTotal}`,
            renResult.renumberedCount > 0
              ? `تم الحذف وعكس الأثر وإعادة ترقيم ${renResult.renumberedCount} فاتورة محلية تسلسلياً`
              : 'تم الحذف وعكس الأثر المخزني والمالي',
            inv.branchId
          ),
          ...prev.auditLogs,
        ],
      };
    });
    pushToast(
      inv.isSynced ? 'warning' : 'info',
      inv.isSynced
        ? `تم حذف الفاتورة ${inv.invoiceNumber} — تم تسجيل إشعار حذف متأخر لإرساله للمدير العام.`
        : `تم حذف الفاتورة ${inv.invoiceNumber} وعكس أثرها تلقائياً.`
    );
    return { ok: true };
  };

  const createVoucher = (input: CreateVoucherInput) => {
    if (!currentUser) return { ok: false, error: 'الرجاء تسجيل الدخول.' };
    const writeGuard = ensureWriteAllowed(input.date, workingBranchId);
    if (!writeGuard.ok) return { ok: false, error: writeGuard.error };
    if (!hasBranchPermission(currentUser, workingBranchId, 'canCreate')) {
      return { ok: false, error: 'لا تملك صلاحية إنشاء سندات مالية في هذا الفرع.' };
    }
    if (!input.cashboxId) return { ok: false, error: 'يرجى اختيار الصندوق.' };
    const selectedCb = state.cashboxes.find((c) => c.id === input.cashboxId);
    if (!selectedCb) return { ok: false, error: 'الصندوق المختار غير موجود.' };
    if (!canUserUseCashbox(selectedCb, currentUser)) {
      return { ok: false, error: `لا تملك صلاحية التعامل مع الصندوق "${selectedCb.name}".` };
    }
    if (!input.accountId) return { ok: false, error: 'يرجى اختيار الحساب المالي.' };
    if (input.amount <= 0) return { ok: false, error: 'يجب أن يكون المبلغ أكبر من صفر.' };
    if ((input.type === 'receipt_customer' || input.type === 'payment_customer') && !input.partyId) {
      return { ok: false, error: 'يرجى اختيار العميل.' };
    }
    if (input.type === 'payment_supplier' && !input.partyId) {
      return { ok: false, error: 'يرجى اختيار المورد.' };
    }

    const direction = getVoucherDirection(input.type);
    const branchId = workingBranchId;
    const brObj = state.branches.find((b) => b.id === branchId) ?? null;

    // Expense Control: mandatory category, recipient & daily branch spending cap check for general_expense
    if (input.type === 'general_expense') {
      if (!input.expenseCategoryId && !input.expenseCategoryName?.trim()) {
        return { ok: false, error: 'يرجى اختيار بند المصروف (قائمة إلزامية).' };
      }
      if (!input.recipientName?.trim()) {
        return { ok: false, error: 'يرجى إدخال اسم المستلم الفعلي للمصروف.' };
      }
      const isAdminUser = currentUser.role === 'admin';
      const limitCheck = checkDailyExpenseLimit({
        branch: brObj,
        vouchers: state.vouchers,
        dateIso: input.date,
        newAmount: input.amount,
        isAdmin: isAdminUser,
        adminApprovedOverride: isAdminUser && Boolean(input.adminApprovedOverride),
      });
      if (limitCheck.blocked && limitCheck.limit !== null) {
        const nowIso = getTrustedIsoTimestamp();
        const ownerUid = resolveOwnerUserId(state);
        const brIdx = Math.max(1, state.branches.findIndex((b) => b.id === branchId) + 1);
        const approvalRec: BranchApproval = stampSyncMetadata(
          {
            id: makeId('apr'),
            branchId,
            requestNumber: buildBranchScopedSequenceNumber({
              prefix: 'APR',
              branch: brObj,
              branchIndex: brIdx,
              datePart: input.date.slice(0, 4),
              existingNumbers: (state.branchApprovals || []).map((a) => a.requestNumber),
              padLength: 4,
            }),
            date: input.date,
            requestType: 'expense_limit',
            summary: `طلب تجاوز سقف المصروف اليومي (${limitCheck.limit.toLocaleString('en-US')}) لصرف ${roundMoney(input.amount).toLocaleString('en-US')} لـ ${input.recipientName?.trim() || 'مصروف'}`,
            amountOrQty: roundMoney(input.amount),
            payloadJson: JSON.stringify(input),
            status: 'pending',
            requestedByUserId: currentUser.id,
            requestedByName: currentUser.fullName,
            createdAt: nowIso,
          },
          { userId: ownerUid, branchId, nowIso }
        );
        const limitNotif = makeNotification({
          category: 'expense_limit',
          title: 'طلب موافقة تجاوز سقف المصروف اليومي',
          message: `طلب ${currentUser.fullName} صرف ${roundMoney(input.amount).toLocaleString('en-US')} ${state.settings.currencySymbol} (السقف اليومي للفرع: ${limitCheck.limit.toLocaleString('en-US')}). لم يُسجّل السند بانتظار موافقة الإدارة.`,
          branchId,
          severity: 'urgent',
          referenceNav: 'transfers',
          referenceId: approvalRec.id,
        });
        setState((prev) => ({
          ...prev,
          branchApprovals: [approvalRec, ...(prev.branchApprovals || [])],
          appNotifications: [limitNotif, ...(prev.appNotifications || [])].slice(0, 200),
          syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
            tableName: 'branch_approvals',
            operation: 'INSERT',
            recordId: approvalRec.id,
            globalId: approvalRec.globalId!,
            payload: approvalRec,
            userId: ownerUid,
            branchId,
            nowIso,
          }),
          auditLogs: [
            makeAudit(
              currentUser,
              'create',
              'طلب موافقة مصروف متجاوز للسقف',
              approvalRec.id,
              approvalRec.requestNumber,
              `المتبقي اليوم: ${(limitCheck.remainingBefore ?? 0).toLocaleString('en-US')}`,
              `طلب صرف ${roundMoney(input.amount).toLocaleString('en-US')} — معلق للموافقة`,
              branchId
            ),
            ...prev.auditLogs,
          ],
        }));
        const errMsg = `تم تجاوز سقف الصرف اليومي للفرع (${limitCheck.limit.toLocaleString('en-US')} ${state.settings.currencySymbol}). تم إرسال طلب اعتماد للإدارة رقم ${approvalRec.requestNumber} ولن يُصرف المبلغ إلا بعد الموافقة.`;
        pushToast('warning', errMsg);
        return { ok: false, pendingApproval: true, approval: approvalRec, error: errMsg };
      }
    }

    const numCfg = getResolvedNumbering(state.settings);
    const brIndex = Math.max(1, state.branches.findIndex((b) => b.id === branchId) + 1);
    const vchRule = numCfg[input.type];
    const voucherNumber = generateNextSmartCode({
      docKey: input.type,
      config: numCfg,
      existingCodes: state.vouchers
        .filter(
          (v) =>
            v.type === input.type &&
            (vchRule?.includeBranchCode ? true : v.branchId === branchId)
        )
        .map((v) => v.voucherNumber),
      branch: brObj,
      branchIndex: brIndex,
      dateIso: input.date,
    });

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const resolvedCategoryName =
      input.type === 'general_expense'
        ? input.expenseCategoryName?.trim() ||
          getResolvedExpenseCategories(state.settings).find((c) => c.id === input.expenseCategoryId)?.name ||
          'أخرى'
        : input.type === 'salary_payment'
          ? 'سُلف ورواتب'
          : undefined;
    const newVoucher: Voucher = stampSyncMetadata(
      {
        id: makeId('vch'),
        uuid: generateUuid(),
        voucherNumber,
        type: input.type,
        branchId,
        date: input.date,
        cashboxId: input.cashboxId,
        accountId: input.accountId,
        partyId: input.partyId,
        partyName: input.partyName || input.recipientName?.trim() || undefined,
        amount: roundMoney(input.amount),
        direction,
        reference: input.reference?.trim() || undefined,
        notes: input.notes.trim(),
        expenseCategoryId: input.expenseCategoryId || undefined,
        expenseCategoryName: resolvedCategoryName,
        recipientName: input.recipientName?.trim() || undefined,
        approvedByAdmin:
          input.type === 'general_expense' && (currentUser.role === 'admin' || input.adminApprovedOverride)
            ? true
            : undefined,
        approvedByName:
          input.type === 'general_expense' && currentUser.role === 'admin'
            ? currentUser.fullName
            : undefined,
        createdByUserId: currentUser.id,
        createdByName: currentUser.fullName,
        createdAt: nowIso,
        updatedAt: nowIso,
        version: 1,
        isSynced: false,
        isModifiedAfterSync: false,
        isDeletedAfterSync: false,
        frozenForReview: false,
      },
      { userId: ownerUid, branchId, nowIso }
    );

    setState((prev) => {
      const cashDelta = direction === 'in' ? newVoucher.amount : -newVoucher.amount;
      let touchedCashbox: Cashbox | undefined;
      const cashboxes = prev.cashboxes.map((cb) => {
        if (cb.id !== input.cashboxId) return cb;
        touchedCashbox = { ...cb, balance: roundMoney(cb.balance + cashDelta), syncFlag: 0 as const, updatedAt: nowIso };
        return touchedCashbox;
      });

      let customers = prev.customers;
      let touchedCustomer: Customer | undefined;
      let prevCustomerBalance = 0;
      let oldPartyText: string | null = null;
      if ((input.type === 'receipt_customer' || input.type === 'payment_customer') && input.partyId) {
        const isRefund = input.type === 'payment_customer';
        customers = prev.customers.map((c) => {
          if (c.id !== input.partyId) return c;
          prevCustomerBalance = c.balance;
          oldPartyText = `رصيد ${c.name}: ${c.balance}`;
          const latestDate = isRefund
            ? c.lastPaymentDate
            : !c.lastPaymentDate || input.date >= c.lastPaymentDate
              ? input.date
              : c.lastPaymentDate;
          touchedCustomer = {
            ...c,
            balance: roundMoney(isRefund ? c.balance + newVoucher.amount : c.balance - newVoucher.amount),
            lastPaymentDate: latestDate,
            syncFlag: 0 as const,
            updatedAt: nowIso,
          };
          return touchedCustomer;
        });
      }

      let suppliers = prev.suppliers;
      let touchedSupplier: Supplier | undefined;
      if (input.type === 'payment_supplier' && input.partyId) {
        suppliers = prev.suppliers.map((s) => {
          if (s.id !== input.partyId) return s;
          oldPartyText = `رصيد ${s.name}: ${s.balance}`;
          touchedSupplier = {
            ...s,
            balance: roundMoney(s.balance - newVoucher.amount),
            syncFlag: 0 as const,
            updatedAt: nowIso,
          };
          return touchedSupplier;
        });
      }

      const accounts = prev.accounts.map((acc) => {
        if (acc.id !== input.accountId) return acc;
        if (acc.category === 'expense') {
          return { ...acc, balance: roundMoney(acc.balance + newVoucher.amount) };
        }
        return acc;
      });

      let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'expenses',
        operation: 'INSERT',
        recordId: newVoucher.id,
        globalId: newVoucher.globalId || newVoucher.uuid!,
        payload: newVoucher,
        userId: ownerUid,
        branchId,
        nowIso,
      });
      if (touchedCustomer) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'customers',
          operation: 'UPDATE',
          recordId: touchedCustomer.id,
          globalId: touchedCustomer.globalId || touchedCustomer.id,
          payload: touchedCustomer,
          userId: ownerUid,
          branchId: touchedCustomer.branchId,
          nowIso,
        });
      }
      if (touchedSupplier) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'suppliers',
          operation: 'UPDATE',
          recordId: touchedSupplier.id,
          globalId: touchedSupplier.globalId || touchedSupplier.id,
          payload: touchedSupplier,
          userId: ownerUid,
          branchId: touchedSupplier.branchId,
          nowIso,
        });
      }
      if (touchedCashbox) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'cashboxes',
          operation: 'UPDATE',
          recordId: touchedCashbox.id,
          globalId: touchedCashbox.globalId || touchedCashbox.id,
          payload: touchedCashbox,
          userId: ownerUid,
          branchId: touchedCashbox.branchId,
          nowIso,
        });
      }

      const brObjV = prev.branches.find((b) => b.id === branchId);
      const autoJournal = buildJournalEntryFromVoucher({
        voucher: newVoucher,
        accounts: prev.accounts,
        existingEntries: prev.journalEntries || [],
        actor: { id: currentUser.id, fullName: currentUser.fullName },
        ownerUserId: ownerUid,
        cashboxes,
        customers,
        suppliers,
        branchPrefix: brObjV?.code,
      });
      const updatedAccounts = autoJournal
        ? applyJournalEntryToAccounts(prev.accounts, autoJournal)
        : accounts;
      if (autoJournal) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'journal_entries',
          operation: 'INSERT',
          recordId: autoJournal.id,
          globalId: autoJournal.globalId!,
          payload: autoJournal,
          userId: ownerUid,
          branchId,
          nowIso,
        });
      }

      const nextNotifications = [...(prev.appNotifications || [])];
      if (
        input.type === 'receipt_customer' &&
        touchedCustomer &&
        touchedCustomer.balance > 0 &&
        newVoucher.amount < prevCustomerBalance
      ) {
        nextNotifications.unshift(
          makeNotification({
            category: 'partial_payment',
            title: `سداد جزئي على دين العميل ${touchedCustomer.name}`,
            message: `تم قبض ${newVoucher.amount.toLocaleString('en-US')} ${prev.settings.currencySymbol} (سند ${voucherNumber}) — المتبقي على العميل: ${touchedCustomer.balance.toLocaleString('en-US')} ${prev.settings.currencySymbol}.`,
            branchId,
            severity: 'info',
            referenceNav: 'vouchers',
            referenceId: newVoucher.id,
          })
        );
      }
      if (input.type === 'general_expense' || input.type === 'salary_payment') {
        const targetName = (input.recipientName || input.partyName || '').trim().toLowerCase();
        const empMatch = targetName
          ? prev.employees.find(
              (e) => e.isActive && e.fullName.trim().toLowerCase() === targetName
            )
          : undefined;
        if (empMatch) {
          const brMatch = prev.branches.find((b) => b.id === empMatch.branchId) ?? null;
          const sched = getResolvedWorkSchedule(prev.settings, brMatch, empMatch);
          const empSummary = computeMonthlyAttendanceSummary({
            employee: empMatch,
            monthIso: input.date.slice(0, 7),
            records: prev.attendanceRecords || [],
            holidays: prev.holidays || [],
            schedule: sched,
            todayIso,
            hourlyDelayPenalty: prev.settings.hourlyDelayPenalty ?? 500,
            employeeVouchers: [newVoucher, ...prev.vouchers],
          });
          if (empSummary.exceedsPayableCap) {
            nextNotifications.unshift(
              makeNotification({
                category: 'salary_limit',
                title: `تنبيه عاجل: تجاوز سقف مستحقات ${empMatch.fullName}`,
                message: `بلغت مسحوبات الشهر ${empSummary.withdrawnThisMonth.toLocaleString('en-US')} وتجاوزت الراتب والمصروف المستحق (${empSummary.netPayableBalance.toLocaleString('en-US')}).`,
                branchId,
                severity: 'urgent',
                referenceNav: 'operations_hub',
                referenceId: empMatch.id,
              })
            );
          } else if (
            input.type === 'general_expense' &&
            empSummary.dailyExpenseAllowance > 0 &&
            empSummary.excessDailyExpenseDeduction > 0
          ) {
            nextNotifications.unshift(
              makeNotification({
                category: 'expense_limit',
                title: `تجاوز مصروف يومي للموظف ${empMatch.fullName}`,
                message: `صرف الموظف مصروفاً إضافياً قدره ${empSummary.excessDailyExpenseDeduction.toLocaleString('en-US')} فوق استحقاق أيام حضوره وسيُخصم من راتبه الأساسي.`,
                branchId,
                severity: 'high',
                referenceNav: 'operations_hub',
                referenceId: empMatch.id,
              })
            );
          }
        }
      }

      const voucherAudit = makeAudit(
        currentUser,
        'create',
        direction === 'in' ? 'سند قبض' : 'سند صرف',
        newVoucher.id,
        newVoucher.voucherNumber,
        oldPartyText,
        `المبلغ: ${newVoucher.amount} ${prev.settings.currencySymbol} | ${newVoucher.partyName || newVoucher.notes}`,
        branchId
      );
      if (voucherAudit.isAdminOverride) {
        nextNotifications.unshift(
          makeNotification({
            category: 'admin_branch_edit',
            title: 'تم دخول الادمن وعدل البيانات',
            message: `أضاف مدير النظام ${currentUser.fullName} السند ${newVoucher.voucherNumber} في الفرع.`,
            branchId,
            severity: 'high',
            referenceNav: 'vouchers',
            referenceId: newVoucher.id,
          })
        );
      }

      // Auto-resolve customer overdue alert ONLY if the full overdue debt is cleared (never on partial token payment)
      let nextAlertActions = prev.alertActions || [];
      if (input.type === 'receipt_customer' && touchedCustomer) {
        const custAlertKey = `overdue_customer:${touchedCustomer.id}`;
        const existingAction = nextAlertActions.find((a) => a.alertKey === custAlertKey);
        if (existingAction && (existingAction.status === 'promised' || existingAction.status === 'snoozed' || existingAction.status === 'open')) {
          const postAging = computeCustomerAgingAndOverdue({
            customers: [touchedCustomer],
            invoices: prev.invoices || [],
            vouchers: [newVoucher, ...(prev.vouchers || [])],
            journalEntries: autoJournal ? [autoJournal, ...(prev.journalEntries || [])] : prev.journalEntries || [],
            branches: prev.branches || [],
            regions: prev.regions || [],
            customerGroups: prev.customerGroups || [],
            asOfDate: todayIso,
            defaultGraceDays: prev.settings.defaultGraceAlertDays || 30,
            branchId: 'all',
          });
          const row = postAging.rows.find((r) => r.customerId === touchedCustomer!.id);
          if (!row || row.overdueAmount <= 0.01) {
            nextAlertActions = nextAlertActions.map((a) =>
              a.alertKey === custAlertKey
                ? {
                    ...a,
                    status: 'resolved' as const,
                    resolutionNote: `تم السداد بالكامل بسند قبض ${newVoucher.voucherNumber}`,
                    handledBy: currentUser.fullName,
                    handledAt: nowIso,
                  }
                : a
            );
          }
        }
      }

      return {
        ...prev,
        cashboxes,
        customers,
        suppliers,
        accounts: updatedAccounts,
        vouchers: [newVoucher, ...prev.vouchers],
        journalEntries: autoJournal ? [autoJournal, ...(prev.journalEntries || [])] : prev.journalEntries,
        appNotifications: nextNotifications.slice(0, 200),
        alertActions: nextAlertActions,
        syncOutbox: nextOutbox,
        auditLogs: [voucherAudit, ...prev.auditLogs],
      };
    });

    pushToast('success', `تم تسجيل السند ${voucherNumber} بنجاح.`);
    return { ok: true, voucher: newVoucher };
  };

  const deleteVoucher = (voucherId: string) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const v = state.vouchers.find((x) => x.id === voucherId);
    if (!v) return { ok: false, error: 'السند غير موجود.' };
    const lockDel = ensureWriteAllowed(v.date, v.branchId);
    if (!lockDel.ok) return { ok: false, error: lockDel.error };
    if (!hasBranchPermission(currentUser, v.branchId, 'canDelete')) {
      return { ok: false, error: 'لا تملك صلاحية حذف السندات في هذا الفرع.' };
    }

    setState((prev) => {
      const deleteNowIso = getTrustedIsoTimestamp();
      const ownerUid = resolveOwnerUserId(prev);
      const cashDelta = v.direction === 'in' ? -v.amount : v.amount;
      let touchedCashbox: Cashbox | undefined;
      const cashboxes = prev.cashboxes.map((cb) => {
        if (cb.id !== v.cashboxId) return cb;
        touchedCashbox = {
          ...cb,
          balance: roundMoney(cb.balance + cashDelta),
          syncFlag: 0 as const,
          updatedAt: deleteNowIso,
        };
        return touchedCashbox;
      });
      let touchedCustomer: Customer | undefined;
      const customers =
        v.type === 'receipt_customer' && v.partyId
          ? prev.customers.map((c) => {
              if (c.id !== v.partyId) return c;
              touchedCustomer = {
                ...c,
                balance: roundMoney(c.balance + v.amount),
                syncFlag: 0 as const,
                updatedAt: deleteNowIso,
              };
              return touchedCustomer;
            })
          : prev.customers;
      let touchedSupplier: Supplier | undefined;
      const suppliers =
        v.type === 'payment_supplier' && v.partyId
          ? prev.suppliers.map((s) => {
              if (s.id !== v.partyId) return s;
              touchedSupplier = {
                ...s,
                balance: roundMoney(s.balance + v.amount),
                syncFlag: 0 as const,
                updatedAt: deleteNowIso,
              };
              return touchedSupplier;
            })
          : prev.suppliers;
      const accounts = prev.accounts.map((acc) =>
        acc.id === v.accountId && acc.category === 'expense'
          ? { ...acc, balance: Math.max(0, roundMoney(acc.balance - v.amount)) }
          : acc
      );

      const brName = prev.branches.find((b) => b.id === v.branchId)?.name || v.branchId;
      let nextPendingEdits = prev.pendingBranchEditsLog || [];
      if (v.isSynced) {
        const tombstone: LateModificationAlert = {
          id: makeId('ldel'),
          uuid: ensureRecordUuid('vch', v),
          entityType: 'voucher',
          entityId: v.id,
          docNumber: v.voucherNumber,
          branchId: v.branchId,
          branchName: brName,
          action: 'deleted_after_sync',
          modifiedByUserId: currentUser.id,
          modifiedByUserName: currentUser.fullName,
          modifiedAt: deleteNowIso,
          syncedAt: v.syncedAt || v.createdAt,
          oldAmount: v.amount,
          newAmount: 0,
          oldNotes: v.notes,
          newNotes: 'تم حذف السند محلياً بعد رفعه للمدير العام',
          oldSnapshot: { ...v } as unknown as Record<string, unknown>,
          fieldChanges: [
            {
              field: 'حالة السند',
              before: `معتمد (${v.amount})`,
              after: 'محذوف بعد المزامنة',
            },
          ],
          status: 'pending_review',
        };
        nextPendingEdits = [tombstone, ...nextPendingEdits];
      }

      let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'expenses',
        operation: 'DELETE',
        recordId: v.id,
        globalId: v.globalId || ensureRecordUuid('vch', v),
        payload: { id: v.id, globalId: v.globalId || ensureRecordUuid('vch', v), syncFlag: 2 },
        userId: ownerUid,
        branchId: v.branchId,
        nowIso: deleteNowIso,
      });
      if (touchedCustomer) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'customers',
          operation: 'UPDATE',
          recordId: touchedCustomer.id,
          globalId: touchedCustomer.globalId || touchedCustomer.id,
          payload: touchedCustomer,
          userId: ownerUid,
          branchId: touchedCustomer.branchId,
          nowIso: deleteNowIso,
        });
      }
      if (touchedSupplier) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'suppliers',
          operation: 'UPDATE',
          recordId: touchedSupplier.id,
          globalId: touchedSupplier.globalId || touchedSupplier.id,
          payload: touchedSupplier,
          userId: ownerUid,
          branchId: touchedSupplier.branchId,
          nowIso: deleteNowIso,
        });
      }
      if (touchedCashbox) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'cashboxes',
          operation: 'UPDATE',
          recordId: touchedCashbox.id,
          globalId: touchedCashbox.globalId || touchedCashbox.id,
          payload: touchedCashbox,
          userId: ownerUid,
          branchId: touchedCashbox.branchId,
          nowIso: deleteNowIso,
        });
      }

      const reversedJournals: JournalEntry[] = [];
      const nextJournalEntries = (prev.journalEntries || []).map((je) => {
        if ((je.referenceType === 'voucher' || je.referenceType === 'payroll') && je.referenceId === v.id && !je.isReversed) {
          const rev: JournalEntry = { ...je, isReversed: true, syncFlag: 0, updatedAt: deleteNowIso };
          reversedJournals.push(rev);
          return rev;
        }
        return je;
      });
      for (const rj of reversedJournals) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'journal_entries',
          operation: 'UPDATE',
          recordId: rj.id,
          globalId: rj.globalId || rj.id,
          payload: rj,
          userId: ownerUid,
          branchId: rj.branchId,
          nowIso: deleteNowIso,
        });
      }

      const shouldRenumberV =
        !v.isSynced && prev.settings.autoRenumberOnDelete !== false;
      const brObjRenV = prev.branches.find((b) => b.id === v.branchId) ?? null;
      const brIdxRenV = Math.max(1, prev.branches.findIndex((b) => b.id === v.branchId) + 1);
      const effectiveLockedDateV =
        prev.settings.branchLockedDates?.[v.branchId] || prev.settings.lockedUntilDate;
      const renResultV = shouldRenumberV
        ? renumberVouchersAfterDelete({
            vouchers: prev.vouchers,
            deletedVoucher: v,
            config: getResolvedNumbering(prev.settings),
            branch: brObjRenV,
            branches: prev.branches,
            branchIndex: brIdxRenV,
            lockedUntilDate: effectiveLockedDateV,
            journalEntries: nextJournalEntries,
          })
        : {
            vouchers: prev.vouchers.filter((x) => x.id !== voucherId),
            journalEntries: nextJournalEntries,
            renumberedMap: {} as Record<string, string>,
            renumberedCount: 0,
          };

      const branchPrefixByIdV = Object.fromEntries(
        prev.branches.map((b, i) => [b.id, b.branchPrefix || b.code || `B${i + 1}`])
      );
      const jeRenResultV = shouldRenumberV
        ? renumberJournalEntriesAfterDelete({
            entries: renResultV.journalEntries,
            targetYear: v.date.slice(0, 4),
            lockedUntilDate: effectiveLockedDateV,
            branchPrefixById: branchPrefixByIdV,
          })
        : { entries: renResultV.journalEntries, renumberedCount: 0 };

      return {
        ...prev,
        cashboxes,
        customers,
        suppliers,
        accounts,
        vouchers: renResultV.vouchers,
        journalEntries: jeRenResultV.entries,
        pendingBranchEditsLog: nextPendingEdits,
        syncOutbox: nextOutbox,
        auditLogs: [
          makeAudit(
            currentUser,
            'delete',
            v.isSynced ? 'حذف سند بعد المزامنة ⚠️' : 'سند مالي',
            v.id,
            v.voucherNumber,
            `المبلغ: ${v.amount} | ${v.partyName || v.notes}`,
            renResultV.renumberedCount > 0
              ? `تم الحذف وعكس الرصيد وإعادة ترقيم ${renResultV.renumberedCount} سند محلي تسلسلياً`
              : 'تم الحذف وعكس الرصيد',
            v.branchId
          ),
          ...prev.auditLogs,
        ],
      };
    });
    pushToast(
      v.isSynced ? 'warning' : 'info',
      v.isSynced
        ? `تم حذف السند ${v.voucherNumber} — تم تسجيل تنبيه حذف متأخر لإرساله للمدير العام.`
        : `تم حذف السند ${v.voucherNumber} وعكس أثره.`
    );
    return { ok: true };
  };

  const updateVoucher: StoreContextValue['updateVoucher'] = (input) => {
    if (!currentUser) return { ok: false, error: 'الرجاء تسجيل الدخول.' };
    const oldV = state.vouchers.find((v) => v.id === input.id);
    if (!oldV) return { ok: false, error: 'السند غير موجود.' };
    const lockOrig = ensureWriteAllowed(oldV.date, oldV.branchId);
    if (!lockOrig.ok) return { ok: false, error: lockOrig.error };
    if (input.date && input.date !== oldV.date) {
      const lockNew = ensureWriteAllowed(input.date, oldV.branchId);
      if (!lockNew.ok) return { ok: false, error: lockNew.error };
    }
    if (!hasBranchPermission(currentUser, oldV.branchId, 'canEditVoucher')) {
      return { ok: false, error: 'لا تملك صلاحية تعديل السندات المالية في هذا الفرع.' };
    }
    if (oldV.isSynced && !hasBranchPermission(currentUser, oldV.branchId, 'canEditPostedVoucher')) {
      return { ok: false, error: 'لا تملك صلاحية تعديل السندات المرحلة والمعتمدة بعد المزامنة.' };
    }
    const newAmount = roundMoney(Number(input.amount) || 0);
    if (newAmount <= 0) return { ok: false, error: 'يجب أن يكون المبلغ أكبر من صفر.' };

    const nextDate = input.date || oldV.date;
    const nextCashboxId = input.cashboxId || oldV.cashboxId;
    const nextAccountId = input.accountId || oldV.accountId;
    const nextPartyId = input.partyId !== undefined ? input.partyId : oldV.partyId;
    const nextPartyName = input.partyName !== undefined ? input.partyName : oldV.partyName;
    const nextNotes = input.notes.trim();
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const wasSynced = Boolean(oldV.isSynced);
    const recordUuid = ensureRecordUuid('vch', oldV);

    const updatedVoucher: Voucher = stampSyncMetadata(
      {
        ...oldV,
        uuid: recordUuid,
        date: nextDate,
        cashboxId: nextCashboxId,
        accountId: nextAccountId,
        partyId: nextPartyId,
        partyName: nextPartyName,
        amount: newAmount,
        reference: input.reference !== undefined ? input.reference.trim() || undefined : oldV.reference,
        notes: nextNotes,
        expenseCategoryId: input.expenseCategoryId !== undefined ? input.expenseCategoryId : oldV.expenseCategoryId,
        expenseCategoryName: input.expenseCategoryName !== undefined ? input.expenseCategoryName : oldV.expenseCategoryName,
        recipientName: input.recipientName !== undefined ? input.recipientName.trim() || undefined : oldV.recipientName,
        updatedAt: nowIso,
        lastEditedByUserId: currentUser.id,
        lastEditedByName: currentUser.fullName,
        lastEditedAt: nowIso,
        version: (oldV.version || 1) + 1,
        isModifiedAfterSync: wasSynced || oldV.isModifiedAfterSync,
      },
      { userId: ownerUid, branchId: oldV.branchId, syncFlag: 0, nowIso }
    );

    const changes = computeFieldChanges(
      {
        amount: oldV.amount,
        date: oldV.date,
        partyName: oldV.partyName || '',
        notes: oldV.notes,
        cashboxId: oldV.cashboxId,
      },
      {
        amount: updatedVoucher.amount,
        date: updatedVoucher.date,
        partyName: updatedVoucher.partyName || '',
        notes: updatedVoucher.notes,
        cashboxId: updatedVoucher.cashboxId,
      },
      {
        amount: 'المبلغ',
        date: 'التاريخ',
        partyName: 'الطرف / المستلم',
        notes: 'البيان',
        cashboxId: 'الصندوق',
      }
    );

    setState((prev) => {
      const revCashDelta = oldV.direction === 'in' ? -oldV.amount : oldV.amount;
      const appCashDelta = updatedVoucher.direction === 'in' ? updatedVoucher.amount : -updatedVoucher.amount;
      const touchedCashboxes: Cashbox[] = [];
      const cashboxes = prev.cashboxes.map((cb) => {
        let delta = 0;
        if (cb.id === oldV.cashboxId) delta += revCashDelta;
        if (cb.id === updatedVoucher.cashboxId) delta += appCashDelta;
        if (delta === 0) return cb;
        const nextCb = { ...cb, balance: roundMoney(cb.balance + delta), syncFlag: 0 as const, updatedAt: nowIso };
        touchedCashboxes.push(nextCb);
        return nextCb;
      });

      const touchedCustomers: Customer[] = [];
      const customers = prev.customers.map((c) => {
        let delta = 0;
        if (oldV.type === 'receipt_customer' && oldV.partyId === c.id) delta += oldV.amount;
        if (updatedVoucher.type === 'receipt_customer' && updatedVoucher.partyId === c.id) delta -= updatedVoucher.amount;
        if (delta === 0) return c;
        const nextC = { ...c, balance: roundMoney(c.balance + delta), syncFlag: 0 as const, updatedAt: nowIso };
        touchedCustomers.push(nextC);
        return nextC;
      });

      const touchedSuppliers: Supplier[] = [];
      const suppliers = prev.suppliers.map((s) => {
        let delta = 0;
        if (oldV.type === 'payment_supplier' && oldV.partyId === s.id) delta += oldV.amount;
        if (updatedVoucher.type === 'payment_supplier' && updatedVoucher.partyId === s.id) delta -= updatedVoucher.amount;
        if (delta === 0) return s;
        const nextS = { ...s, balance: roundMoney(s.balance + delta), syncFlag: 0 as const, updatedAt: nowIso };
        touchedSuppliers.push(nextS);
        return nextS;
      });

      const accounts = prev.accounts.map((acc) => {
        let delta = 0;
        if (acc.id === oldV.accountId && acc.category === 'expense') delta -= oldV.amount;
        if (acc.id === updatedVoucher.accountId && acc.category === 'expense') delta += updatedVoucher.amount;
        if (delta === 0) return acc;
        return { ...acc, balance: Math.max(0, roundMoney(acc.balance + delta)) };
      });

      const brName = prev.branches.find((b) => b.id === oldV.branchId)?.name || oldV.branchId;
      let nextPendingEdits = prev.pendingBranchEditsLog || [];
      if (wasSynced) {
        nextPendingEdits = [
          {
            id: makeId('lmod'),
            uuid: recordUuid,
            entityType: 'voucher',
            entityId: oldV.id,
            docNumber: oldV.voucherNumber,
            branchId: oldV.branchId,
            branchName: brName,
            action: 'modified_after_sync',
            modifiedByUserId: currentUser.id,
            modifiedByUserName: currentUser.fullName,
            modifiedAt: nowIso,
            syncedAt: oldV.syncedAt || oldV.createdAt,
            oldAmount: oldV.amount,
            newAmount: updatedVoucher.amount,
            oldNotes: oldV.notes,
            newNotes: input.reason ? `${updatedVoucher.notes} (${input.reason})` : updatedVoucher.notes,
            oldSnapshot: { ...oldV } as unknown as Record<string, unknown>,
            newSnapshot: { ...updatedVoucher } as unknown as Record<string, unknown>,
            fieldChanges: changes,
            status: 'pending_review',
          },
          ...nextPendingEdits,
        ];
      }

      let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'expenses',
        operation: 'UPDATE',
        recordId: updatedVoucher.id,
        globalId: updatedVoucher.globalId || recordUuid,
        payload: updatedVoucher,
        userId: ownerUid,
        branchId: updatedVoucher.branchId,
        nowIso,
      });
      for (const tc of touchedCustomers) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'customers',
          operation: 'UPDATE',
          recordId: tc.id,
          globalId: tc.globalId || tc.id,
          payload: tc,
          userId: ownerUid,
          branchId: tc.branchId,
          nowIso,
        });
      }
      for (const ts of touchedSuppliers) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'suppliers',
          operation: 'UPDATE',
          recordId: ts.id,
          globalId: ts.globalId || ts.id,
          payload: ts,
          userId: ownerUid,
          branchId: ts.branchId,
          nowIso,
        });
      }
      for (const tcb of touchedCashboxes) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'cashboxes',
          operation: 'UPDATE',
          recordId: tcb.id,
          globalId: tcb.globalId || tcb.id,
          payload: tcb,
          userId: ownerUid,
          branchId: tcb.branchId,
          nowIso,
        });
      }

      const markedJournals: JournalEntry[] = [];
      const reversedJournals = (prev.journalEntries || []).map((je) => {
        if ((je.referenceType === 'voucher' || je.referenceType === 'payroll') && je.referenceId === oldV.id && !je.isReversed) {
          const rev: JournalEntry = { ...je, isReversed: true, syncFlag: 0, updatedAt: nowIso };
          markedJournals.push(rev);
          return rev;
        }
        return je;
      });
      for (const rj of markedJournals) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'journal_entries',
          operation: 'UPDATE',
          recordId: rj.id,
          globalId: rj.globalId || rj.id,
          payload: rj,
          userId: ownerUid,
          branchId: rj.branchId,
          nowIso,
        });
      }
      const replacementJournal = buildJournalEntryFromVoucher({
        voucher: updatedVoucher,
        accounts: prev.accounts,
        existingEntries: reversedJournals,
        actor: { id: currentUser.id, fullName: currentUser.fullName },
        ownerUserId: ownerUid,
        cashboxes,
        customers,
        suppliers,
      });
      if (replacementJournal) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'journal_entries',
          operation: 'INSERT',
          recordId: replacementJournal.id,
          globalId: replacementJournal.globalId!,
          payload: replacementJournal,
          userId: ownerUid,
          branchId: updatedVoucher.branchId,
          nowIso,
        });
      }

      return {
        ...prev,
        cashboxes,
        customers,
        suppliers,
        accounts,
        vouchers: prev.vouchers.map((v) => (v.id === oldV.id ? updatedVoucher : v)),
        journalEntries: replacementJournal ? [replacementJournal, ...reversedJournals] : reversedJournals,
        pendingBranchEditsLog: nextPendingEdits,
        syncOutbox: nextOutbox,
        auditLogs: [
          makeAudit(
            currentUser,
            'update',
            wasSynced ? 'تعديل سند بعد المزامنة ⚠️' : 'تعديل سند مالي',
            oldV.id,
            oldV.voucherNumber,
            `المبلغ: ${oldV.amount} | ${oldV.partyName || oldV.notes}`,
            `المبلغ: ${updatedVoucher.amount} | ${updatedVoucher.partyName || updatedVoucher.notes}${input.reason ? ` | ${input.reason}` : ''}`,
            oldV.branchId,
            input.reason,
            { fieldChanges: changes, targetNav: 'vouchers', targetRecordId: oldV.id }
          ),
          ...prev.auditLogs,
        ],
      };
    });

    pushToast(
      wasSynced ? 'warning' : 'success',
      wasSynced
        ? `تم تعديل السند ${oldV.voucherNumber} وتحديث الصندوق والذمم — سُجّل تنبيه تعديل متأخر.`
        : `تم تحديث السند ${oldV.voucherNumber} وعكس/تطبيق الرصيد بنجاح.`
    );
    return { ok: true, voucher: updatedVoucher, lateEditLogged: wasSynced };
  };

  const createManualJournalEntry: StoreContextValue['createManualJournalEntry'] = (input) => {
    if (!currentUser) return { ok: false, error: 'الرجاء تسجيل الدخول.' };
    if (!hasBranchPermission(currentUser, workingBranchId, 'canManageAccounts') && currentUser.role !== 'admin') {
      return { ok: false, error: 'لا تملك صلاحية تسجيل القيود اليومية اليدوية.' };
    }
    if (!input.description.trim()) return { ok: false, error: 'يرجى كتابة شرح القيد المحاسبي.' };
    const branchId = input.branchId || workingBranchId;
    const ownerUid = resolveOwnerUserId(state);
    const nowIso = getTrustedIsoTimestamp();
    const brObjM = state.branches.find((b) => b.id === branchId);
    const res = createBalancedJournalEntry({
      branchId,
      branchPrefix: brObjM?.code,
      date: input.date || todayIso,
      existingEntries: state.journalEntries || [],
      accounts: state.accounts,
      referenceType: 'manual',
      description: input.description.trim(),
      lines: input.lines,
      actor: { id: currentUser.id, fullName: currentUser.fullName },
      ownerUserId: ownerUid,
      nowIso,
    });
    if (!res.ok) return { ok: false, error: res.error };

    const entry = res.entry;
    setState((prev) => {
      const lineAccDelta = new Map<string, number>();
      for (const l of entry.lines) {
        lineAccDelta.set(l.accountId, roundMoney((lineAccDelta.get(l.accountId) || 0) + l.debit - l.credit));
      }
      const accounts = prev.accounts.map((acc) => {
        const netDr = lineAccDelta.get(acc.id);
        if (!netDr) return acc;
        const debitNormal = acc.category === 'asset' || acc.category === 'expense';
        return { ...acc, balance: roundMoney(acc.balance + (debitNormal ? netDr : -netDr)) };
      });
      return {
        ...prev,
        accounts,
        journalEntries: [entry, ...(prev.journalEntries || [])],
        syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'journal_entries',
          operation: 'INSERT',
          recordId: entry.id,
          globalId: entry.globalId!,
          payload: entry,
          userId: ownerUid,
          branchId,
          nowIso,
        }),
        auditLogs: [
          makeAudit(
            currentUser,
            'create',
            'قيد يومي يدوي',
            entry.id,
            entry.entryNumber,
            null,
            `${entry.description} | مدين/دائن: ${entry.totalDebit}`,
            branchId,
            undefined,
            { targetNav: 'accounting', targetTab: 'journal', targetRecordId: entry.id }
          ),
          ...prev.auditLogs,
        ],
      };
    });
    pushToast('success', `تم اعتماد القيد اليومي ${entry.entryNumber} بنجاح.`);
    return { ok: true, entry };
  };

  const runJournalBackfill: StoreContextValue['runJournalBackfill'] = () => {
    const actor = currentUser
      ? { id: currentUser.id, fullName: currentUser.fullName }
      : { id: 'usr-admin', fullName: 'النظام' };
    const result = backfillJournalEntriesFromState(state, actor);
    if (result.addedCount === 0) {
      pushToast('info', 'جميع المستندات الحالية مرحّلة مسبقاً إلى دفتر القيود.');
      return { ok: true, addedCount: 0 };
    }
    setState((prev) => ({
      ...prev,
      journalEntries: result.entries,
    }));
    pushToast('success', `تم ترحيل ${result.addedCount} قيد محاسبي تاريخي إلى دفتر القيود.`);
    return { ok: true, addedCount: result.addedCount };
  };

  const createStockTransfer: StoreContextValue['createStockTransfer'] = (input) => {
    if (!currentUser) return { ok: false, error: 'الرجاء تسجيل الدخول.' };
    const fromBranchId = workingBranchId;
    if (input.toBranchId === fromBranchId) {
      return { ok: false, error: 'يجب اختيار فرع مستلم مختلف عن الفرع المصدر.' };
    }
    if (input.quantity <= 0) return { ok: false, error: 'الكمية يجب أن تكون أكبر من صفر.' };
    const item = state.items.find((i) => i.id === input.itemId && i.branchId === fromBranchId);
    if (!item) return { ok: false, error: 'الصنف غير موجود في الفرع المصدر.' };
    const avail = Number(item.stockByWarehouse[input.fromWarehouseId] || 0);
    if (input.quantity > avail) {
      return { ok: false, error: `الكمية المطلوبة (${input.quantity}) أكبر من المتوفر (${avail}).` };
    }

    const numCfg = getResolvedNumbering(state.settings);
    const fromBrIndex = Math.max(1, state.branches.findIndex((b) => b.id === fromBranchId) + 1);
    const fromBrObj = state.branches.find((b) => b.id === fromBranchId) ?? null;
    const transferNumber = generateNextSmartCode({
      docKey: 'stock_transfer',
      config: numCfg,
      existingCodes: state.stockTransfers
        .filter((t) => (numCfg.stock_transfer.includeBranchCode ? true : t.fromBranchId === fromBranchId))
        .map((t) => t.transferNumber),
      branch: fromBrObj,
      branchIndex: fromBrIndex,
      dateIso: input.date,
    });
    const autoReceive = state.settings.autoApproveTransfers;

    const unitTransferPrice =
      typeof input.transferPrice === 'number' && Number.isFinite(input.transferPrice) && input.transferPrice >= 0
        ? roundMoney(input.transferPrice)
        : roundMoney(item.costPrice);
    const qtyRounded = roundMoney(input.quantity);
    const transferCurrency = (input.currency || state.settings.currencySymbol || 'ر.ي').trim() || 'ر.ي';

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const newTransfer: StockTransfer = stampSyncMetadata(
      {
        id: makeId('tr'),
        transferNumber,
        date: input.date,
        fromBranchId,
        fromWarehouseId: input.fromWarehouseId,
        toBranchId: input.toBranchId,
        toWarehouseId: input.toWarehouseId,
        itemId: item.id,
        itemCode: item.code,
        itemName: item.name,
        unit: item.unit,
        itemType: item.itemType,
        costPrice: item.costPrice,
        sellPrice: item.sellPrice,
        transferPrice: unitTransferPrice,
        totalValue: roundMoney(qtyRounded * unitTransferPrice),
        currency: transferCurrency,
        quantity: qtyRounded,
        status: (autoReceive ? 'received' : 'pending') as 'pending' | 'received',
        notes: input.notes?.trim() || undefined,
        createdByUserId: currentUser.id,
        createdByName: currentUser.fullName,
        receivedByUserId: autoReceive ? currentUser.id : undefined,
        receivedByName: autoReceive ? currentUser.fullName : undefined,
        receivedAt: autoReceive ? nowIso : undefined,
        createdAt: nowIso,
      },
      { userId: ownerUid, branchId: fromBranchId, nowIso }
    );

    setState((prev) => {
      const nextSrcQty = roundMoney(avail - input.quantity);
      let items = prev.items.map((i) =>
        i.id === item.id
          ? {
              ...i,
              stockByWarehouse: {
                ...i.stockByWarehouse,
                [input.fromWarehouseId]: nextSrcQty,
              },
              syncFlag: 0 as const,
              updatedAt: nowIso,
            }
          : i
      );

      const ledgerEntries: ProductLedgerEntry[] = [
        stampSyncMetadata(
          {
            id: makeId('led'),
            branchId: fromBranchId,
            warehouseId: input.fromWarehouseId,
            itemId: item.id,
            itemName: item.name,
            date: input.date,
            movementType: 'transfer_out',
            referenceNumber: transferNumber,
            qtyIn: 0,
            qtyOut: roundMoney(input.quantity),
            balanceAfter: nextSrcQty,
            notes: `تحويل إلى فرع آخر`,
            createdAt: nowIso,
          },
          { userId: ownerUid, branchId: fromBranchId, nowIso }
        ),
      ];

      // If auto-approved, add directly to destination branch
      if (autoReceive) {
        const destMatch = items.find(
          (i) => i.branchId === input.toBranchId && (i.name === item.name || i.code === item.code)
        );
        if (destMatch) {
          const cur = Number(destMatch.stockByWarehouse[input.toWarehouseId] || 0);
          const nextDestQty = roundMoney(cur + input.quantity);
          items = items.map((i) =>
            i.id === destMatch.id
              ? {
                  ...i,
                  stockByWarehouse: {
                    ...i.stockByWarehouse,
                    [input.toWarehouseId]: nextDestQty,
                  },
                  syncFlag: 0 as const,
                  updatedAt: nowIso,
                }
              : i
          );
          ledgerEntries.push(
            stampSyncMetadata(
              {
                id: makeId('led'),
                branchId: input.toBranchId,
                warehouseId: input.toWarehouseId,
                itemId: destMatch.id,
                itemName: destMatch.name,
                date: input.date,
                movementType: 'transfer_in',
                referenceNumber: transferNumber,
                qtyIn: roundMoney(input.quantity),
                qtyOut: 0,
                balanceAfter: nextDestQty,
                notes: `استلام تحويل مخزني تلقائي`,
                createdAt: nowIso,
              },
              { userId: ownerUid, branchId: input.toBranchId, nowIso }
            )
          );
        } else {
          const newDestItem: InventoryItem = stampSyncMetadata(
            {
              id: makeId('itm'),
              code: item.code,
              branchId: input.toBranchId,
              name: item.name,
              activeIngredient: item.activeIngredient,
              unit: item.unit,
              itemType: item.itemType,
              costPrice: item.costPrice,
              sellPrice: item.sellPrice,
              reorderLevel: item.reorderLevel,
              expiryDate: item.expiryDate,
              specialGroupId: null,
              stockByWarehouse: { [input.toWarehouseId]: roundMoney(input.quantity) },
              createdAt: nowIso,
            },
            { userId: ownerUid, branchId: input.toBranchId, nowIso }
          );
          items = [...items, newDestItem];
          ledgerEntries.push(
            stampSyncMetadata(
              {
                id: makeId('led'),
                branchId: input.toBranchId,
                warehouseId: input.toWarehouseId,
                itemId: newDestItem.id,
                itemName: newDestItem.name,
                date: input.date,
                movementType: 'transfer_in',
                referenceNumber: transferNumber,
                qtyIn: roundMoney(input.quantity),
                qtyOut: 0,
                balanceAfter: roundMoney(input.quantity),
                notes: `استلام تحويل مخزني تلقائي`,
                createdAt: nowIso,
              },
              { userId: ownerUid, branchId: input.toBranchId, nowIso }
            )
          );
        }
      }

      const toBranchName = prev.branches.find((b) => b.id === input.toBranchId)?.name ?? input.toBranchId;
      let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'stock_transfers',
        operation: 'INSERT',
        recordId: newTransfer.id,
        globalId: newTransfer.globalId!,
        payload: newTransfer,
        userId: ownerUid,
        branchId: fromBranchId,
        nowIso,
      });
      for (const led of ledgerEntries) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'product_ledger',
          operation: 'INSERT',
          recordId: led.id,
          globalId: led.globalId!,
          payload: led,
          userId: ownerUid,
          branchId: led.branchId,
          nowIso,
        });
      }

      return {
        ...prev,
        items,
        stockTransfers: [newTransfer, ...prev.stockTransfers],
        productLedger: [...ledgerEntries, ...(prev.productLedger || [])],
        syncOutbox: nextOutbox,
        auditLogs: [
          makeAudit(
            currentUser,
            'transfer',
            'نقل مخزني',
            newTransfer.id,
            transferNumber,
            `رصيد ${item.name} بالمصدر: ${avail}`,
            `نقل ${input.quantity} ${item.unit} إلى ${toBranchName} (${
              autoReceive ? 'معتمد تلقائياً' : 'بانتظار الاستلام'
            })`,
            fromBranchId
          ),
          ...prev.auditLogs,
        ],
      };
    });

    pushToast(
      'success',
      autoReceive
        ? `تم تنفيذ واستلام النقل ${transferNumber} تلقائياً.`
        : `تم إرسال طلب النقل ${transferNumber} وخصم الكمية من المصدر بانتظار تأكيد الاستلام.`
    );
    return { ok: true };
  };

  const receiveStockTransfer = (transferId: string) => {
    if (!currentUser) return { ok: false, error: 'الرجاء تسجيل الدخول.' };
    const tr = state.stockTransfers.find((t) => t.id === transferId);
    if (!tr || tr.status !== 'pending') return { ok: false, error: 'عملية النقل غير متاحة للاستلام.' };
    if (currentUser.role !== 'admin' && currentUser.branchId !== tr.toBranchId) {
      return { ok: false, error: 'يحق فقط للفرع المستلم أو مدير النظام تأكيد الاستلام.' };
    }

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);

    setState((prev) => {
      let items = [...prev.items];
      const destMatch = items.find(
        (i) => i.branchId === tr.toBranchId && (i.name === tr.itemName || i.code === tr.itemCode)
      );
      let destItemId = destMatch?.id || makeId('itm');
      let nextDestQty = tr.quantity;
      let touchedDestItem: InventoryItem;
      let destItemOp: 'INSERT' | 'UPDATE' = 'UPDATE';
      if (destMatch) {
        const cur = Number(destMatch.stockByWarehouse[tr.toWarehouseId] || 0);
        nextDestQty = roundMoney(cur + tr.quantity);
        touchedDestItem = {
          ...destMatch,
          stockByWarehouse: {
            ...destMatch.stockByWarehouse,
            [tr.toWarehouseId]: nextDestQty,
          },
          syncFlag: 0 as const,
          updatedAt: nowIso,
        };
        items = items.map((i) => (i.id === destMatch.id ? touchedDestItem : i));
      } else {
        destItemOp = 'INSERT';
        touchedDestItem = stampSyncMetadata(
          {
            id: destItemId,
            code: tr.itemCode,
            branchId: tr.toBranchId,
            name: tr.itemName,
            unit: tr.unit,
            itemType: tr.itemType,
            costPrice: tr.costPrice,
            sellPrice: tr.sellPrice,
            reorderLevel: 10,
            specialGroupId: null,
            stockByWarehouse: { [tr.toWarehouseId]: tr.quantity },
            createdAt: nowIso,
          },
          { userId: ownerUid, branchId: tr.toBranchId, nowIso }
        );
        items.push(touchedDestItem);
      }

      const updatedTransfer: StockTransfer = stampSyncMetadata(
        {
          ...tr,
          status: 'received',
          receivedByUserId: currentUser.id,
          receivedByName: currentUser.fullName,
          receivedAt: nowIso,
        },
        { userId: ownerUid, branchId: tr.fromBranchId, syncFlag: 0, nowIso }
      );

      const ledEntry: ProductLedgerEntry = stampSyncMetadata(
        {
          id: makeId('led'),
          branchId: tr.toBranchId,
          warehouseId: tr.toWarehouseId,
          itemId: destItemId,
          itemName: tr.itemName,
          date: todayIso,
          movementType: 'transfer_in' as const,
          referenceNumber: tr.transferNumber,
          qtyIn: roundMoney(tr.quantity),
          qtyOut: 0,
          balanceAfter: nextDestQty,
          notes: `استلام نقل مخزني من فرع`,
          createdAt: nowIso,
        },
        { userId: ownerUid, branchId: tr.toBranchId, nowIso }
      );

      let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'stock_transfers',
        operation: 'UPDATE',
        recordId: updatedTransfer.id,
        globalId: updatedTransfer.globalId!,
        payload: updatedTransfer,
        userId: ownerUid,
        branchId: tr.toBranchId,
        nowIso,
      });
      nextOutbox = enqueueOutboxEntry(nextOutbox, {
        tableName: 'inventory_items',
        operation: destItemOp,
        recordId: touchedDestItem.id,
        globalId: touchedDestItem.globalId || touchedDestItem.id,
        payload: touchedDestItem,
        userId: ownerUid,
        branchId: tr.toBranchId,
        nowIso,
      });
      nextOutbox = enqueueOutboxEntry(nextOutbox, {
        tableName: 'product_ledger',
        operation: 'INSERT',
        recordId: ledEntry.id,
        globalId: ledEntry.globalId!,
        payload: ledEntry,
        userId: ownerUid,
        branchId: tr.toBranchId,
        nowIso,
      });

      return {
        ...prev,
        items,
        stockTransfers: prev.stockTransfers.map((t) => (t.id === transferId ? updatedTransfer : t)),
        productLedger: [ledEntry, ...(prev.productLedger || [])],
        syncOutbox: nextOutbox,
        auditLogs: [
          makeAudit(
            currentUser,
            'receive',
            'تأكيد استلام نقل',
            tr.id,
            tr.transferNumber,
            'قيد الانتظار',
            `تم استلام ${tr.quantity} ${tr.unit} من ${tr.itemName} وإضافتها للمخزن المستلم`,
            tr.toBranchId
          ),
          ...prev.auditLogs,
        ],
      };
    });

    pushToast('success', `تم تأكيد استلام ${tr.transferNumber} وإضافة الكمية للمخزن المستلم.`);
    return { ok: true };
  };

  const cancelStockTransfer = (transferId: string) => {
    if (!currentUser) return { ok: false, error: 'الرجاء تسجيل الدخول.' };
    if (currentUser.role === 'junior') return { ok: false, error: 'غير مصرح للمبتدئ بإلغاء النقل.' };
    const tr = state.stockTransfers.find((t) => t.id === transferId);
    if (!tr || tr.status !== 'pending') return { ok: false, error: 'لا يمكن إلغاء هذه العملية.' };

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const updatedTransfer = stampSyncMetadata(
      { ...tr, status: 'cancelled' as const },
      { userId: ownerUid, branchId: tr.fromBranchId, syncFlag: 0, nowIso }
    );

    setState((prev) => {
      let restoredItem: InventoryItem | null = null;
      const items = prev.items.map((i) => {
        if (i.id !== tr.itemId) return i;
        const cur = Number(i.stockByWarehouse[tr.fromWarehouseId] || 0);
        restoredItem = {
          ...i,
          stockByWarehouse: {
            ...i.stockByWarehouse,
            [tr.fromWarehouseId]: roundMoney(cur + tr.quantity),
          },
          syncFlag: 0 as const,
          updatedAt: nowIso,
        };
        return restoredItem;
      });
      let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'stock_transfers',
        operation: 'UPDATE',
        recordId: updatedTransfer.id,
        globalId: updatedTransfer.globalId!,
        payload: updatedTransfer,
        userId: ownerUid,
        branchId: tr.fromBranchId,
        nowIso,
      });
      if (restoredItem) {
        const itm: InventoryItem = restoredItem;
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'inventory_items',
          operation: 'UPDATE',
          recordId: itm.id,
          globalId: itm.globalId || itm.id,
          payload: itm,
          userId: ownerUid,
          branchId: itm.branchId,
          nowIso,
        });
      }
      return {
        ...prev,
        items,
        stockTransfers: prev.stockTransfers.map((t) => (t.id === transferId ? updatedTransfer : t)),
        syncOutbox: nextOutbox,
        auditLogs: [
          makeAudit(
            currentUser,
            'update',
            'إلغاء نقل مخزني',
            tr.id,
            tr.transferNumber,
            'قيد الانتظار',
            `تم الإلغاء وإرجاع ${tr.quantity} ${tr.unit} للمخزن المصدر`,
            tr.fromBranchId
          ),
          ...prev.auditLogs,
        ],
      };
    });

    pushToast('info', `تم إلغاء النقل ${tr.transferNumber} وإرجاع الكمية للمخزن المصدر.`);
    return { ok: true };
  };

  // --- Inter-Branch Cash Transfers, Reconciliations, Approvals & Shift Closings ---
  const createCashTransfer: StoreContextValue['createCashTransfer'] = (input) => {
    if (!currentUser) return { ok: false, error: 'الرجاء تسجيل الدخول.' };
    if (!hasBranchPermission(currentUser, workingBranchId, 'canCreate')) {
      return { ok: false, error: 'ليست لديك صلاحية إنشاء تحويلات نقدية.' };
    }
    const fromBranchId = workingBranchId;
    if (input.toBranchId === fromBranchId) {
      return { ok: false, error: 'يجب اختيار فرع مستلم مختلف عن الفرع المصدر.' };
    }
    const cleanAmt = roundMoney(Number(input.amount) || 0);
    if (cleanAmt <= 0) return { ok: false, error: 'مبلغ التحويل النقدي يجب أن يكون أكبر من صفر.' };
    const srcCashbox = state.cashboxes.find((c) => c.id === input.fromCashboxId && c.branchId === fromBranchId);
    if (!srcCashbox) return { ok: false, error: 'الصندوق المصدر غير موجود.' };
    const destCashbox = state.cashboxes.find((c) => c.id === input.toCashboxId && c.branchId === input.toBranchId);
    if (!destCashbox) return { ok: false, error: 'الصندوق المستلم غير موجود.' };
    if (cleanAmt > srcCashbox.balance) {
      return { ok: false, error: `المبلغ (${cleanAmt}) يتجاوز رصيد الصندوق (${srcCashbox.balance}).` };
    }

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const srcBr = state.branches.find((b) => b.id === fromBranchId) ?? null;
    const srcBrIdx = Math.max(1, state.branches.findIndex((b) => b.id === fromBranchId) + 1);
    const transferNumber = buildBranchScopedSequenceNumber({
      prefix: 'CT',
      branch: srcBr,
      branchIndex: srcBrIdx,
      datePart: input.date.slice(0, 4),
      existingNumbers: (state.cashTransfers || []).map((t) => t.transferNumber),
      padLength: 4,
    });
    const autoReceive = Boolean(state.settings.autoApproveTransfers) && !input.requireApproval;

    const newTransfer: CashTransfer = stampSyncMetadata(
      {
        id: makeId('ctrx'),
        transferNumber,
        date: input.date,
        fromBranchId,
        toBranchId: input.toBranchId,
        fromCashboxId: srcCashbox.id,
        toCashboxId: destCashbox.id,
        amount: cleanAmt,
        currency: (input.currency || state.settings.currencySymbol || 'ر.ي').trim() || 'ر.ي',
        status: autoReceive ? 'received' : 'pending',
        notes: input.notes?.trim() || undefined,
        createdByUserId: currentUser.id,
        createdByName: currentUser.fullName,
        receivedByUserId: autoReceive ? currentUser.id : undefined,
        receivedByName: autoReceive ? currentUser.fullName : undefined,
        receivedAt: autoReceive ? nowIso : undefined,
        createdAt: nowIso,
      },
      { userId: ownerUid, branchId: fromBranchId, nowIso }
    );

    const approvalRecord: BranchApproval | null = input.requireApproval
      ? stampSyncMetadata(
          {
            id: makeId('apr'),
            branchId: fromBranchId,
            targetBranchId: input.toBranchId,
            requestNumber: buildBranchScopedSequenceNumber({
              prefix: 'APR',
              branch: srcBr,
              branchIndex: srcBrIdx,
              datePart: input.date.slice(0, 4),
              existingNumbers: (state.branchApprovals || []).map((a) => a.requestNumber),
              padLength: 4,
            }),
            date: input.date,
            requestType: 'cash_transfer' as const,
            referenceId: newTransfer.id,
            summary: `اعتماد تحويل نقدي ${transferNumber} بمبلغ ${cleanAmt.toLocaleString('en-US')} إلى ${state.branches.find((b) => b.id === input.toBranchId)?.name || input.toBranchId}`,
            amountOrQty: cleanAmt,
            status: 'pending' as const,
            requestedByUserId: currentUser.id,
            requestedByName: currentUser.fullName,
            createdAt: nowIso,
          },
          { userId: ownerUid, branchId: fromBranchId, nowIso }
        )
      : null;

    setState((prev) => {
      const touchedCashboxes: Cashbox[] = [];
      const cashboxes = prev.cashboxes.map((cb) => {
        if (cb.id === srcCashbox.id) {
          const updated: Cashbox = {
            ...cb,
            balance: roundMoney(cb.balance - cleanAmt),
            syncFlag: 0 as const,
            updatedAt: nowIso,
          };
          touchedCashboxes.push(updated);
          return updated;
        }
        if (autoReceive && cb.id === destCashbox.id) {
          const updated: Cashbox = {
            ...cb,
            balance: roundMoney(cb.balance + cleanAmt),
            syncFlag: 0 as const,
            updatedAt: nowIso,
          };
          touchedCashboxes.push(updated);
          return updated;
        }
        return cb;
      });
      let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'cash_transfers',
        operation: 'INSERT',
        recordId: newTransfer.id,
        globalId: newTransfer.globalId!,
        payload: newTransfer,
        userId: ownerUid,
        branchId: fromBranchId,
        nowIso,
      });
      for (const cb of touchedCashboxes) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'cashboxes',
          operation: 'UPDATE',
          recordId: cb.id,
          globalId: cb.globalId || cb.id,
          payload: cb,
          userId: ownerUid,
          branchId: cb.branchId,
          nowIso,
        });
      }
      if (approvalRecord) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'branch_approvals',
          operation: 'INSERT',
          recordId: approvalRecord.id,
          globalId: approvalRecord.globalId!,
          payload: approvalRecord,
          userId: ownerUid,
          branchId: fromBranchId,
          nowIso,
        });
      }
      const autoJournal = buildJournalEntryFromCashTransfer({
        transfer: newTransfer,
        accounts: prev.accounts,
        existingEntries: prev.journalEntries || [],
        actor: { id: currentUser.id, fullName: currentUser.fullName },
        ownerUserId: ownerUid,
      });
      if (autoJournal) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'journal_entries',
          operation: 'INSERT',
          recordId: autoJournal.id,
          globalId: autoJournal.globalId!,
          payload: autoJournal,
          userId: ownerUid,
          branchId: fromBranchId,
          nowIso,
        });
      }
      return {
        ...prev,
        cashboxes,
        cashTransfers: [newTransfer, ...(prev.cashTransfers || [])],
        branchApprovals: approvalRecord
          ? [approvalRecord, ...(prev.branchApprovals || [])]
          : prev.branchApprovals,
        journalEntries: autoJournal ? [autoJournal, ...(prev.journalEntries || [])] : prev.journalEntries,
        syncOutbox: nextOutbox,
        auditLogs: [
          makeAudit(
            currentUser,
            'transfer',
            'تحويل نقدي بين الفروع',
            newTransfer.id,
            transferNumber,
            `رصيد ${srcCashbox.name}: ${srcCashbox.balance}`,
            `تحويل ${cleanAmt} إلى ${destCashbox.name}`,
            fromBranchId
          ),
          ...prev.auditLogs,
        ],
      };
    });

    pushToast('success', `تم إنشاء التحويل النقدي ${transferNumber} بمبلغ ${cleanAmt.toLocaleString('en-US')}.`);
    return { ok: true, transfer: newTransfer };
  };

  const receiveCashTransfer: StoreContextValue['receiveCashTransfer'] = (transferId) => {
    if (!currentUser) return { ok: false, error: 'الرجاء تسجيل الدخول.' };
    const tr = (state.cashTransfers || []).find((t) => t.id === transferId);
    if (!tr || tr.status !== 'pending') return { ok: false, error: 'التحويل النقدي غير متاح للاستلام.' };
    if (currentUser.role !== 'admin' && currentUser.branchId !== tr.toBranchId) {
      return { ok: false, error: 'يحق للفرع المستلم أو مدير النظام تأكيد استلام النقدية.' };
    }

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const updated: CashTransfer = stampSyncMetadata(
      {
        ...tr,
        status: 'received',
        receivedByUserId: currentUser.id,
        receivedByName: currentUser.fullName,
        receivedAt: nowIso,
      },
      { userId: ownerUid, branchId: tr.toBranchId, syncFlag: 0, nowIso }
    );

    setState((prev) => {
      let touchedCb: Cashbox | null = null;
      const cashboxes = prev.cashboxes.map((cb) => {
        if (cb.id !== tr.toCashboxId) return cb;
        touchedCb = {
          ...cb,
          balance: roundMoney(cb.balance + tr.amount),
          syncFlag: 0 as const,
          updatedAt: nowIso,
        };
        return touchedCb;
      });
      let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'cash_transfers',
        operation: 'UPDATE',
        recordId: updated.id,
        globalId: updated.globalId!,
        payload: updated,
        userId: ownerUid,
        branchId: tr.toBranchId,
        nowIso,
      });
      if (touchedCb) {
        const cbRec: Cashbox = touchedCb;
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'cashboxes',
          operation: 'UPDATE',
          recordId: cbRec.id,
          globalId: cbRec.globalId || cbRec.id,
          payload: cbRec,
          userId: ownerUid,
          branchId: cbRec.branchId,
          nowIso,
        });
      }
      return {
        ...prev,
        cashboxes,
        cashTransfers: (prev.cashTransfers || []).map((t) => (t.id === transferId ? updated : t)),
        syncOutbox: nextOutbox,
        auditLogs: [
          makeAudit(
            currentUser,
            'receive',
            'استلام تحويل نقدي',
            tr.id,
            tr.transferNumber,
            'قيد الانتظار',
            `استلام مبلغ ${tr.amount} في صندوق الفرع`,
            tr.toBranchId
          ),
          ...prev.auditLogs,
        ],
      };
    });

    pushToast('success', `تم استلام التحويل النقدي ${tr.transferNumber} وتوريده للصندوق.`);
    return { ok: true };
  };

  const cancelCashTransfer: StoreContextValue['cancelCashTransfer'] = (transferId) => {
    if (!currentUser) return { ok: false, error: 'الرجاء تسجيل الدخول.' };
    if (currentUser.role === 'junior') return { ok: false, error: 'غير مصرح للمبتدئ بإلغاء التحويل النقدي.' };
    const tr = (state.cashTransfers || []).find((t) => t.id === transferId);
    if (!tr || tr.status !== 'pending') return { ok: false, error: 'لا يمكن إلغاء هذا التحويل.' };

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const updated = stampSyncMetadata(
      { ...tr, status: 'cancelled' as const },
      { userId: ownerUid, branchId: tr.fromBranchId, syncFlag: 0, nowIso }
    );

    setState((prev) => {
      let touchedCb: Cashbox | null = null;
      const cashboxes = prev.cashboxes.map((cb) => {
        if (cb.id !== tr.fromCashboxId) return cb;
        touchedCb = {
          ...cb,
          balance: roundMoney(cb.balance + tr.amount),
          syncFlag: 0 as const,
          updatedAt: nowIso,
        };
        return touchedCb;
      });
      let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'cash_transfers',
        operation: 'UPDATE',
        recordId: updated.id,
        globalId: updated.globalId!,
        payload: updated,
        userId: ownerUid,
        branchId: tr.fromBranchId,
        nowIso,
      });
      if (touchedCb) {
        const cbRec: Cashbox = touchedCb;
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'cashboxes',
          operation: 'UPDATE',
          recordId: cbRec.id,
          globalId: cbRec.globalId || cbRec.id,
          payload: cbRec,
          userId: ownerUid,
          branchId: cbRec.branchId,
          nowIso,
        });
      }
      return {
        ...prev,
        cashboxes,
        cashTransfers: (prev.cashTransfers || []).map((t) => (t.id === transferId ? updated : t)),
        syncOutbox: nextOutbox,
        auditLogs: [
          makeAudit(
            currentUser,
            'update',
            'إلغاء تحويل نقدي',
            tr.id,
            tr.transferNumber,
            'قيد الانتظار',
            `إرجاع ${tr.amount} إلى الصندوق المصدر`,
            tr.fromBranchId
          ),
          ...prev.auditLogs,
        ],
      };
    });
    pushToast('info', `تم إلغاء التحويل النقدي ${tr.transferNumber}.`);
    return { ok: true };
  };

  const reconcileTransfer: StoreContextValue['reconcileTransfer'] = (input) => {
    if (!currentUser) return { ok: false, error: 'الرجاء تسجيل الدخول.' };
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);

    let transferNumber = '';
    let fromBranchId = workingBranchId;
    let toBranchId = workingBranchId;
    let expectedValue = 0;

    if (input.transferType === 'stock') {
      const tr = state.stockTransfers.find((t) => t.id === input.transferId);
      if (!tr) return { ok: false, error: 'التحويل المخزني غير موجود.' };
      transferNumber = tr.transferNumber;
      fromBranchId = tr.fromBranchId;
      toBranchId = tr.toBranchId;
      expectedValue = tr.quantity;
    } else {
      const ct = (state.cashTransfers || []).find((t) => t.id === input.transferId);
      if (!ct) return { ok: false, error: 'التحويل النقدي غير موجود.' };
      transferNumber = ct.transferNumber;
      fromBranchId = ct.fromBranchId;
      toBranchId = ct.toBranchId;
      expectedValue = ct.amount;
    }

    const actualValue = roundMoney(Number(input.receivedAmount) || 0);
    const discrepancy = roundMoney(actualValue - expectedValue);
    const status: TransferReconciliation['status'] = discrepancy === 0 ? 'reconciled' : 'disputed';

    const toBrObj = state.branches.find((b) => b.id === toBranchId) ?? null;
    const toBrIndex = Math.max(1, state.branches.findIndex((b) => b.id === toBranchId) + 1);
    const reconciliationNumber = buildBranchScopedSequenceNumber({
      prefix: 'REC',
      branch: toBrObj,
      branchIndex: toBrIndex,
      datePart: todayIso.slice(0, 4),
      existingNumbers: (state.transferReconciliations || []).map((r) => r.reconciliationNumber),
      padLength: 4,
    });

    const rec: TransferReconciliation = stampSyncMetadata(
      {
        id: makeId('rec'),
        branchId: toBranchId,
        reconciliationNumber,
        date: todayIso,
        transferKind: input.transferType,
        transferId: input.transferId,
        transferNumber,
        fromBranchId,
        toBranchId,
        expectedValue,
        actualValue,
        discrepancy,
        status,
        notes: input.notes?.trim() || undefined,
        reconciledByUserId: currentUser.id,
        reconciledByName: currentUser.fullName,
        reconciledAt: nowIso,
        createdAt: nowIso,
      },
      { userId: ownerUid, branchId: toBranchId, nowIso }
    );

    setState((prev) => ({
      ...prev,
      transferReconciliations: [rec, ...(prev.transferReconciliations || [])],
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'transfer_reconciliations',
        operation: 'INSERT',
        recordId: rec.id,
        globalId: rec.globalId!,
        payload: rec,
        userId: ownerUid,
        branchId: toBranchId,
        nowIso,
      }),
      auditLogs: [
        makeAudit(
          currentUser,
          'update',
          'تسوية تحويل فرعي',
          rec.id,
          rec.reconciliationNumber,
          `المتوقع: ${expectedValue}`,
          `المستلم الفعلي: ${actualValue} (الفرق: ${discrepancy})`,
          toBranchId
        ),
        ...prev.auditLogs,
      ],
    }));

    pushToast(
      discrepancy === 0 ? 'success' : 'warning',
      discrepancy === 0
        ? `تمت مطابقة التحويل ${transferNumber} دون فروقات (${rec.reconciliationNumber}).`
        : `تم تسجيل تسوية بفارق ${discrepancy} للتحويل ${transferNumber}.`
    );
    return { ok: true, reconciliation: rec };
  };

  const decideBranchApproval: StoreContextValue['decideBranchApproval'] = (input) => {
    if (
      !currentUser ||
      (currentUser.role !== 'admin' &&
        currentUser.role !== 'branch_manager' &&
        !hasPermission(currentUser, 'canApproveBranchExpenseOverflow'))
    ) {
      return { ok: false, error: 'صلاحية الاعتماد مخصصة للمدير العام أو من لديه صلاحية اعتماد تجاوز السقف.' };
    }
    const target = (state.branchApprovals || []).find((a) => a.id === input.approvalId);
    if (!target) return { ok: false, error: 'طلب الاعتماد غير موجود.' };
    if (target.status !== 'pending') {
      return { ok: false, error: 'تم البت في هذا الطلب مسبقاً.' };
    }

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const updated: BranchApproval = stampSyncMetadata(
      {
        ...target,
        status: input.decision,
        decidedByUserId: currentUser.id,
        decidedByName: currentUser.fullName,
        decidedAt: nowIso,
        decisionNote: input.notes?.trim() || undefined,
      },
      { userId: ownerUid, branchId: target.branchId, syncFlag: 0, nowIso }
    );

    // If approved expense_limit request carries a voucher payload, execute the voucher cleanly now
    let approvedVoucher: Voucher | null = null;
    let parsedInput: CreateVoucherInput | null = null;
    if (input.decision === 'approved' && target.requestType === 'expense_limit' && target.payloadJson) {
      try {
        parsedInput = JSON.parse(target.payloadJson) as CreateVoucherInput;
      } catch {
        parsedInput = null;
      }
    }

    if (parsedInput) {
      const brObj = state.branches.find((b) => b.id === target.branchId) ?? null;
      const brIndex = Math.max(1, state.branches.findIndex((b) => b.id === target.branchId) + 1);
      const numCfg = getResolvedNumbering(state.settings);
      const voucherNumber = generateNextSmartCode({
        docKey: 'general_expense',
        config: numCfg,
        existingCodes: state.vouchers
          .filter(
            (v) =>
              v.type === 'general_expense' &&
              (numCfg.general_expense.includeBranchCode ? true : v.branchId === target.branchId)
          )
          .map((v) => v.voucherNumber),
        branch: brObj,
        branchIndex: brIndex,
        dateIso: parsedInput.date || target.date,
      });
      approvedVoucher = stampSyncMetadata(
        {
          id: makeId('vch'),
          uuid: generateUuid(),
          voucherNumber,
          type: 'general_expense' as const,
          branchId: target.branchId,
          date: parsedInput.date || target.date,
          cashboxId: parsedInput.cashboxId,
          accountId: parsedInput.accountId,
          partyId: parsedInput.partyId,
          partyName: parsedInput.partyName || parsedInput.recipientName?.trim() || undefined,
          amount: roundMoney(parsedInput.amount),
          direction: 'out' as const,
          reference: parsedInput.reference?.trim() || undefined,
          notes: `${parsedInput.notes} (اعتماد ${updated.requestNumber})`,
          expenseCategoryId: parsedInput.expenseCategoryId || undefined,
          expenseCategoryName: parsedInput.expenseCategoryName || 'أخرى',
          recipientName: parsedInput.recipientName?.trim() || undefined,
          approvedByAdmin: true,
          approvedByName: currentUser.fullName,
          createdByUserId: target.requestedByUserId,
          createdByName: target.requestedByName,
          createdAt: nowIso,
          updatedAt: nowIso,
          version: 1,
          isSynced: false,
          isModifiedAfterSync: false,
          isDeletedAfterSync: false,
          frozenForReview: false,
        },
        { userId: ownerUid, branchId: target.branchId, nowIso }
      );
    }

    setState((prev) => {
      let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'branch_approvals',
        operation: 'UPDATE',
        recordId: updated.id,
        globalId: updated.globalId!,
        payload: updated,
        userId: ownerUid,
        branchId: target.branchId,
        nowIso,
      });

      let nextCashboxes = prev.cashboxes;
      let nextAccounts = prev.accounts;
      let nextVouchers = prev.vouchers;
      let nextJournals = prev.journalEntries || [];

      if (approvedVoucher) {
        let touchedCashbox: Cashbox | undefined;
        nextCashboxes = prev.cashboxes.map((cb) => {
          if (cb.id !== approvedVoucher!.cashboxId) return cb;
          touchedCashbox = {
            ...cb,
            balance: roundMoney(cb.balance - approvedVoucher!.amount),
            syncFlag: 0 as const,
            updatedAt: nowIso,
          };
          return touchedCashbox;
        });
        nextAccounts = prev.accounts.map((acc) =>
          acc.id === approvedVoucher!.accountId && acc.category === 'expense'
            ? { ...acc, balance: roundMoney(acc.balance + approvedVoucher!.amount) }
            : acc
        );
        nextVouchers = [approvedVoucher, ...prev.vouchers];
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'expenses',
          operation: 'INSERT',
          recordId: approvedVoucher.id,
          globalId: approvedVoucher.globalId || approvedVoucher.uuid!,
          payload: approvedVoucher,
          userId: ownerUid,
          branchId: target.branchId,
          nowIso,
        });
        if (touchedCashbox) {
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'cashboxes',
            operation: 'UPDATE',
            recordId: touchedCashbox.id,
            globalId: touchedCashbox.globalId || touchedCashbox.id,
            payload: touchedCashbox,
            userId: ownerUid,
            branchId: touchedCashbox.branchId,
            nowIso,
          });
        }
        const autoJournal = buildJournalEntryFromVoucher({
          voucher: approvedVoucher,
          accounts: prev.accounts,
          existingEntries: nextJournals,
          actor: { id: currentUser.id, fullName: currentUser.fullName },
          ownerUserId: ownerUid,
        });
        if (autoJournal) {
          nextJournals = [autoJournal, ...nextJournals];
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'journal_entries',
            operation: 'INSERT',
            recordId: autoJournal.id,
            globalId: autoJournal.globalId!,
            payload: autoJournal,
            userId: ownerUid,
            branchId: target.branchId,
            nowIso,
          });
        }
      }

      return {
        ...prev,
        cashboxes: nextCashboxes,
        accounts: nextAccounts,
        vouchers: nextVouchers,
        journalEntries: nextJournals,
        branchApprovals: (prev.branchApprovals || []).map((a) => (a.id === target.id ? updated : a)),
        syncOutbox: nextOutbox,
        auditLogs: [
          makeAudit(
            currentUser,
            'update',
            'قرار اعتماد فرع',
            updated.id,
            updated.requestNumber,
            'قيد الانتظار',
            input.decision === 'approved'
              ? approvedVoucher
                ? `معتمد وتم قيد السند ${approvedVoucher.voucherNumber}`
                : 'معتمد'
              : 'مرفوض',
            target.branchId
          ),
          ...prev.auditLogs,
        ],
      };
    });

    pushToast(
      input.decision === 'approved' ? 'success' : 'info',
      approvedVoucher
        ? `تم اعتماد الطلب ${updated.requestNumber} وترحيل السند ${approvedVoucher.voucherNumber} تلقائياً.`
        : `تم ${input.decision === 'approved' ? 'اعتماد' : 'رفض'} الطلب ${updated.requestNumber}.`
    );
    return { ok: true };
  };

  const createDailyShiftClosing: StoreContextValue['createDailyShiftClosing'] = (input) => {
    if (!currentUser) return { ok: false, error: 'الرجاء تسجيل الدخول.' };
    const cb = state.cashboxes.find((c) => c.id === input.cashboxId);
    if (!cb) return { ok: false, error: 'الصندوق المحدد غير موجود.' };

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const actualCash = roundMoney(Number(input.actualCash) || 0);
    const variance = roundMoney(actualCash - cb.balance);
    const shiftDate = input.shiftDate || todayIso;
    const cbBrObj = state.branches.find((b) => b.id === cb.branchId) ?? null;
    const cbBrIndex = Math.max(1, state.branches.findIndex((b) => b.id === cb.branchId) + 1);
    const shiftNumber = buildBranchScopedSequenceNumber({
      prefix: 'SHF',
      branch: cbBrObj,
      branchIndex: cbBrIndex,
      datePart: shiftDate.replace(/-/g, ''),
      existingNumbers: (state.dailyShiftClosings || []).map((s) => s.shiftNumber),
      padLength: 2,
    });

    const closing: DailyShiftClosing = stampSyncMetadata(
      {
        id: makeId('shf'),
        branchId: cb.branchId,
        cashboxId: cb.id,
        shiftNumber,
        date: shiftDate,
        openedByUserId: currentUser.id,
        openedByName: currentUser.fullName,
        closedByUserId: currentUser.id,
        closedByName: currentUser.fullName,
        openingCash: cb.openingBalance,
        expectedCash: cb.balance,
        actualCash,
        variance,
        status: 'closed',
        notes: input.notes?.trim() || undefined,
        createdAt: nowIso,
      },
      { userId: ownerUid, branchId: cb.branchId, nowIso }
    );

    setState((prev) => ({
      ...prev,
      dailyShiftClosings: [closing, ...(prev.dailyShiftClosings || [])],
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'daily_shift_closings',
        operation: 'INSERT',
        recordId: closing.id,
        globalId: closing.globalId!,
        payload: closing,
        userId: ownerUid,
        branchId: cb.branchId,
        nowIso,
      }),
    }));

    pushToast('success', `تم إقفال الوردية ${shiftNumber} (الفرق: ${variance}).`);
    return { ok: true, closing };
  };

  const transferCustomer: StoreContextValue['transferCustomer'] = (input) => {
    if (!currentUser) return { ok: false, error: 'الرجاء تسجيل الدخول.' };
    if (currentUser.role === 'junior') {
      return { ok: false, error: 'صلاحية نقل حسابات العملاء مخصصة للمدير أو الموظف الموثوق.' };
    }
    const customer = state.customers.find((c) => c.id === input.customerId);
    if (!customer) return { ok: false, error: 'العميل غير موجود.' };
    if (customer.branchId === input.toBranchId) {
      return { ok: false, error: 'العميل مسجل بالفعل في هذا الفرع.' };
    }

    const numCfg = getResolvedNumbering(state.settings);
    const fromBrIndex = Math.max(1, state.branches.findIndex((b) => b.id === customer.branchId) + 1);
    const fromBrObj = state.branches.find((b) => b.id === customer.branchId) ?? null;
    const transferNumber = generateNextSmartCode({
      docKey: 'customer_transfer',
      config: numCfg,
      existingCodes: state.customerTransfers
        .filter((t) => (numCfg.customer_transfer.includeBranchCode ? true : t.fromBranchId === customer.branchId))
        .map((t) => t.transferNumber),
      branch: fromBrObj,
      branchIndex: fromBrIndex,
      dateIso: input.date,
    });
    const destRegion =
      input.toRegionId || state.regions.find((r) => r.branchId === input.toBranchId)?.id || '';
    const destGroup =
      input.toGroupId || state.customerGroups.find((g) => g.branchId === input.toBranchId)?.id || '';

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const autoReceive = Boolean(state.settings.autoApproveTransfers);
    const transferCurrency = (input.currency || state.settings.currencySymbol || 'ر.ي').trim() || 'ر.ي';

    const record: CustomerTransfer = stampSyncMetadata(
      {
        id: makeId('ct'),
        transferNumber,
        date: input.date,
        customerId: customer.id,
        customerName: customer.name,
        fromBranchId: customer.branchId,
        toBranchId: input.toBranchId,
        toRegionId: destRegion,
        toGroupId: destGroup,
        transferredBalance: customer.balance,
        currency: transferCurrency,
        status: autoReceive ? 'received' : 'pending',
        notes: input.notes?.trim() || undefined,
        createdByUserId: currentUser.id,
        createdByName: currentUser.fullName,
        receivedByUserId: autoReceive ? currentUser.id : undefined,
        receivedByName: autoReceive ? currentUser.fullName : undefined,
        receivedAt: autoReceive ? nowIso : undefined,
        createdAt: nowIso,
      },
      { userId: ownerUid, branchId: customer.branchId, nowIso }
    );

    setState((prev) => {
      const fromName = prev.branches.find((b) => b.id === customer.branchId)?.name ?? customer.branchId;
      const toName = prev.branches.find((b) => b.id === input.toBranchId)?.name ?? input.toBranchId;
      let transferredCustomer: Customer | null = null;
      const nextCustomers = autoReceive
        ? prev.customers.map((c) => {
            if (c.id !== customer.id) return c;
            transferredCustomer = {
              ...c,
              branchId: input.toBranchId,
              regionId: destRegion,
              groupId: destGroup,
              syncFlag: 0 as const,
              updatedAt: nowIso,
            };
            return transferredCustomer;
          })
        : prev.customers;
      let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'customer_transfers',
        operation: 'INSERT',
        recordId: record.id,
        globalId: record.globalId || record.id,
        payload: record,
        userId: ownerUid,
        branchId: customer.branchId,
        nowIso,
      });
      if (transferredCustomer) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'customers',
          operation: 'UPDATE',
          recordId: (transferredCustomer as Customer).id,
          globalId: (transferredCustomer as Customer).globalId || (transferredCustomer as Customer).id,
          payload: transferredCustomer,
          userId: ownerUid,
          branchId: input.toBranchId,
          nowIso,
        });
      }
      return {
        ...prev,
        customers: nextCustomers,
        customerTransfers: [record, ...prev.customerTransfers],
        syncOutbox: nextOutbox,
        auditLogs: [
          makeAudit(
            currentUser,
            'transfer',
            autoReceive ? 'نقل حساب عميل (معتمد تلقائياً)' : 'طلب نقل حساب عميل (بانتظار الاستلام)',
            customer.id,
            customer.name,
            `الفرع: ${fromName} | الرصيد: ${customer.balance} ${transferCurrency}`,
            `الفرع الجديد: ${toName} | الرصيد المنقول: ${customer.balance} ${transferCurrency}`,
            input.toBranchId
          ),
          ...prev.auditLogs,
        ],
      };
    });

    pushToast(
      'success',
      autoReceive
        ? `تم نقل حساب العميل "${customer.name}" بالكامل إلى الفرع الجديد.`
        : `تم إرسال طلب نقل العميل "${customer.name}" بانتظار تأكيد الفرع المستلم.`
    );
    return { ok: true };
  };

  const receiveCustomerTransfer: StoreContextValue['receiveCustomerTransfer'] = (transferId) => {
    if (!currentUser) return { ok: false, error: 'الرجاء تسجيل الدخول.' };
    const tr = state.customerTransfers.find((t) => t.id === transferId);
    if (!tr || tr.status !== 'pending') {
      return { ok: false, error: 'طلب نقل العميل غير متاح للاستلام.' };
    }
    if (currentUser.role !== 'admin' && currentUser.branchId !== tr.toBranchId) {
      return { ok: false, error: 'يحق للفرع المستلم أو مدير النظام تأكيد استلام العميل.' };
    }
    const customer = state.customers.find((c) => c.id === tr.customerId);
    if (!customer) return { ok: false, error: 'العميل غير موجود.' };

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const destRegion =
      tr.toRegionId || state.regions.find((r) => r.branchId === tr.toBranchId)?.id || '';
    const destGroup =
      tr.toGroupId || state.customerGroups.find((g) => g.branchId === tr.toBranchId)?.id || '';

    const updatedTr: CustomerTransfer = stampSyncMetadata(
      {
        ...tr,
        status: 'received',
        receivedByUserId: currentUser.id,
        receivedByName: currentUser.fullName,
        receivedAt: nowIso,
      },
      { userId: ownerUid, branchId: tr.toBranchId, syncFlag: 0, nowIso }
    );

    setState((prev) => {
      let movedCustomer: Customer | null = null;
      const customers = prev.customers.map((c) => {
        if (c.id !== tr.customerId) return c;
        movedCustomer = {
          ...c,
          branchId: tr.toBranchId,
          regionId: destRegion,
          groupId: destGroup,
          syncFlag: 0 as const,
          updatedAt: nowIso,
        };
        return movedCustomer;
      });
      let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'customer_transfers',
        operation: 'UPDATE',
        recordId: updatedTr.id,
        globalId: updatedTr.globalId || updatedTr.id,
        payload: updatedTr,
        userId: ownerUid,
        branchId: tr.toBranchId,
        nowIso,
      });
      if (movedCustomer) {
        const mc: Customer = movedCustomer;
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'customers',
          operation: 'UPDATE',
          recordId: mc.id,
          globalId: mc.globalId || mc.id,
          payload: mc,
          userId: ownerUid,
          branchId: tr.toBranchId,
          nowIso,
        });
      }
      return {
        ...prev,
        customers,
        customerTransfers: prev.customerTransfers.map((t) => (t.id === transferId ? updatedTr : t)),
        syncOutbox: nextOutbox,
        auditLogs: [
          makeAudit(
            currentUser,
            'receive',
            'تأكيد استلام نقل عميل',
            tr.id,
            tr.transferNumber,
            'قيد الانتظار',
            `تم اعتماد نقل العميل ${tr.customerName} برصيد ${tr.transferredBalance} إلى الفرع المستلم`,
            tr.toBranchId
          ),
          ...prev.auditLogs,
        ],
      };
    });

    pushToast('success', `تم تأكيد استلام العميل "${tr.customerName}" وتحديث جاري الفروع.`);
    return { ok: true };
  };

  const cancelCustomerTransfer: StoreContextValue['cancelCustomerTransfer'] = (transferId) => {
    if (!currentUser) return { ok: false, error: 'الرجاء تسجيل الدخول.' };
    if (currentUser.role === 'junior') {
      return { ok: false, error: 'غير مصرح للمبتدئ بإلغاء نقل العميل.' };
    }
    const tr = state.customerTransfers.find((t) => t.id === transferId);
    const effectiveStatus = tr?.status ?? 'received';
    if (!tr || effectiveStatus === 'cancelled') {
      return { ok: false, error: 'لا يمكن إلغاء هذه العملية.' };
    }
    if (effectiveStatus === 'received' && currentUser.role !== 'admin') {
      return { ok: false, error: 'إلغاء نقل عميل معتمد مخصص لمدير النظام فقط.' };
    }

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const updatedTr: CustomerTransfer = stampSyncMetadata(
      { ...tr, status: 'cancelled' },
      { userId: ownerUid, branchId: tr.fromBranchId, syncFlag: 0, nowIso }
    );

    setState((prev) => {
      let restoredCustomer: Customer | null = null;
      const customers =
        effectiveStatus === 'received'
          ? prev.customers.map((c) => {
              if (c.id !== tr.customerId) return c;
              restoredCustomer = {
                ...c,
                branchId: tr.fromBranchId,
                syncFlag: 0 as const,
                updatedAt: nowIso,
              };
              return restoredCustomer;
            })
          : prev.customers;
      let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'customer_transfers',
        operation: 'UPDATE',
        recordId: updatedTr.id,
        globalId: updatedTr.globalId || updatedTr.id,
        payload: updatedTr,
        userId: ownerUid,
        branchId: tr.fromBranchId,
        nowIso,
      });
      if (restoredCustomer) {
        const rc: Customer = restoredCustomer;
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'customers',
          operation: 'UPDATE',
          recordId: rc.id,
          globalId: rc.globalId || rc.id,
          payload: rc,
          userId: ownerUid,
          branchId: tr.fromBranchId,
          nowIso,
        });
      }
      return {
        ...prev,
        customers,
        customerTransfers: prev.customerTransfers.map((t) => (t.id === transferId ? updatedTr : t)),
        syncOutbox: nextOutbox,
        auditLogs: [
          makeAudit(
            currentUser,
            'update',
            'إلغاء نقل عميل وعكس جاري الفروع',
            tr.id,
            tr.transferNumber,
            effectiveStatus === 'received' ? 'معتمد / مستلم' : 'قيد الانتظار',
            `تم إلغاء نقل العميل ${tr.customerName} وعكس أثره من كشوفات الطرفين`,
            tr.fromBranchId
          ),
          ...prev.auditLogs,
        ],
      };
    });

    pushToast('info', `تم إلغاء نقل العميل ${tr.transferNumber} وعكس أثره من جاري الفروع.`);
    return { ok: true };
  };

  // --- Inventory CRUD (Two-Layer Master Item Catalog: Admin-Only Master Definitions + Isolated Branch Stocks) ---
  const saveItem: StoreContextValue['saveItem'] = (input) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const writeGuard = ensureWriteAllowed(undefined, input.branchId || workingBranchId);
    if (!writeGuard.ok) return { ok: false, error: writeGuard.error };
    if (!input.name.trim()) return { ok: false, error: 'يرجى إدخال اسم الصنف.' };
    const branchId = input.branchId || workingBranchId;
    const isAdmin = canMutateMasterCatalog(currentUser.role);

    // إضافة أو تعديل أسماء الأصناف والوحدات محصور في الأدمن فقط (المادة 18)
    if (!input.id && !isAdmin) {
      return {
        ok: false,
        error: 'إضافة أصناف جديدة إلى الدليل المركزي محصور في مدير النظام (الأدمن) فقط. الفروع تستخدم الأصناف الموحّدة مباشرة.',
      };
    }
    if (input.id) {
      const prevCheck = state.items.find((i) => i.id === input.id);
      if (prevCheck && !isAdmin) {
        const masterChanged =
          input.name.trim() !== prevCheck.name.trim() ||
          (input.code || '').trim() !== prevCheck.code.trim() ||
          (input.barcode || '') !== (prevCheck.barcode || '') ||
          input.unit !== prevCheck.unit ||
          input.specialGroupId !== prevCheck.specialGroupId ||
          JSON.stringify((input.extraUnits || []).map((u) => [u.unitName, u.packFactor])) !==
            JSON.stringify((prevCheck.extraUnits || []).map((u) => [u.unitName, u.packFactor]));
        if (masterChanged) {
          return {
            ok: false,
            error: 'تعديل اسم الصنف أو الكود أو الوحدات محصور في الأدمن فقط. يمكنك تحديث كمية وسعر الفرع فقط.',
          };
        }
      }
    }

    if (!isAdmin && !hasBranchPermission(currentUser, branchId, 'canManageItems')) {
      return { ok: false, error: 'ليست لديك صلاحية إدارة الأصناف في هذا الفرع.' };
    }
    if (input.id && !isAdmin && !hasBranchPermission(currentUser, branchId, 'canEdit')) {
      return { ok: false, error: 'ليست لديك صلاحية تعديل بيانات الأصناف.' };
    }
    const effectiveCode = input.id
      ? input.code.trim()
      : input.code.trim() || `P-${1000 + state.items.length + 1}`;
    const itemDupCheck = validateItemSaveGuard({
      id: input.id,
      code: effectiveCode,
      barcode: input.barcode,
      name: input.name,
      branchId,
      items: state.items,
    });
    if (!itemDupCheck.ok) {
      return { ok: false, error: itemDupCheck.error };
    }
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const unifiedPricing = Boolean(state.settings.unifiedItemPricingEnabled);

    if (input.id) {
      const prevItem = state.items.find((i) => i.id === input.id);
      if (!prevItem) return { ok: false, error: 'الصنف غير موجود.' };
      const updatedItem = stampSyncMetadata(
        {
          ...prevItem,
          ...input,
          id: prevItem.id,
          globalId: prevItem.globalId || effectiveCode || prevItem.id,
          branchId: prevItem.branchId,
          code: effectiveCode,
          name: input.name.trim(),
        },
        { userId: ownerUid, branchId: prevItem.branchId, syncFlag: 0, nowIso }
      );
      const masterEntry = buildMasterCatalogEntry(updatedItem, {
        userId: ownerUid,
        nowIso,
        unifiedSellPrice: unifiedPricing ? updatedItem.sellPrice : null,
        isArchived: Boolean(updatedItem.isArchived),
      });
      setState((prev) => {
        const synced = isAdmin
          ? upsertMasterItemAcrossBranches({
              items: prev.items.map((i) => (i.id === input.id ? updatedItem : i)),
              masterItems: prev.masterItems || [],
              branches: prev.branches,
              master: masterEntry,
              unifiedItemPricingEnabled: Boolean(prev.settings.unifiedItemPricingEnabled),
              defaultCostPrice: updatedItem.costPrice,
              defaultSellPrice: updatedItem.sellPrice,
              defaultReorderLevel: updatedItem.reorderLevel,
              makeItemId: (bid) => makeId(`itm-${bid}`),
            })
          : {
              items: prev.items.map((i) => (i.id === input.id ? updatedItem : i)),
              masterItems: prev.masterItems || [],
            };
        return {
          ...prev,
          items: synced.items,
          masterItems: synced.masterItems,
          syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
            tableName: 'inventory_items',
            operation: 'UPDATE',
            recordId: updatedItem.id,
            globalId: updatedItem.globalId!,
            payload: updatedItem,
            userId: ownerUid,
            branchId: updatedItem.branchId,
            nowIso,
          }),
          auditLogs: [
            makeAudit(
              currentUser,
              'update',
              'صنف',
              prevItem.id,
              input.name,
              `سعر البيع: ${prevItem.sellPrice} | المجموعة: ${prevItem.specialGroupId || 'عادي'}`,
              `سعر البيع: ${input.sellPrice} | المجموعة: ${input.specialGroupId || 'عادي'}`,
              prevItem.branchId
            ),
            ...prev.auditLogs,
          ],
        };
      });
      pushToast('success', `تم تحديث بيانات الصنف "${input.name}" ومزامنة تعريفه مع جميع الفروع.`);
    } else {
      const newItem: InventoryItem = stampSyncMetadata(
        {
          ...input,
          id: makeId('itm'),
          branchId,
          code: effectiveCode,
          name: input.name.trim(),
          isArchived: false,
          createdAt: nowIso,
        },
        { userId: ownerUid, branchId, nowIso }
      );
      const masterEntry = buildMasterCatalogEntry(newItem, {
        userId: ownerUid,
        nowIso,
        unifiedSellPrice: unifiedPricing ? newItem.sellPrice : null,
        isArchived: false,
      });
      const itemSubAcc = state.accounts.some((a) => a.id === 'acc-104')
        ? buildChildAccountForItem({ item: newItem, accounts: state.accounts })
        : null;
      setState((prev) => {
        const synced = upsertMasterItemAcrossBranches({
          items: [newItem, ...prev.items],
          masterItems: prev.masterItems || [],
          branches: prev.branches,
          master: masterEntry,
          unifiedItemPricingEnabled: Boolean(prev.settings.unifiedItemPricingEnabled),
          defaultCostPrice: newItem.costPrice,
          defaultSellPrice: newItem.sellPrice,
          defaultReorderLevel: newItem.reorderLevel,
          makeItemId: (bid) => makeId(`itm-${bid}`),
        });
        let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'inventory_items',
          operation: 'INSERT',
          recordId: newItem.id,
          globalId: newItem.globalId!,
          payload: newItem,
          userId: ownerUid,
          branchId,
          nowIso,
        });
        if (itemSubAcc) {
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'accounts',
            operation: 'INSERT',
            recordId: itemSubAcc.id,
            globalId: itemSubAcc.id,
            payload: itemSubAcc,
            userId: ownerUid,
            branchId,
            nowIso,
          });
        }
        return {
          ...prev,
          items: synced.items,
          masterItems: synced.masterItems,
          accounts: itemSubAcc ? [...prev.accounts, itemSubAcc] : prev.accounts,
          syncOutbox: nextOutbox,
          auditLogs: [
            makeAudit(
              currentUser,
              'create',
              'صنف',
              newItem.id,
              newItem.name,
              null,
              `الكود: ${newItem.code} | سعر البيع: ${newItem.sellPrice} | عمّم على ${prev.branches.length} فرع`,
              branchId
            ),
            ...prev.auditLogs,
          ],
        };
      });
      pushToast('success', `تم إضافة الصنف "${newItem.name}" وتعميم تعريفه ووحداته على جميع الفروع.`);
    }
    return { ok: true };
  };

  // أرشفة ناعمة للصنف بدلاً من الحذف النهائي (No Hard Delete) — محصورة في الأدمن فقط
  const deleteItem = (id: string) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    if (!canMutateMasterCatalog(currentUser.role)) {
      return { ok: false, error: 'أرشفة أو إخفاء الأصناف من الدليل المركزي محصور في مدير النظام (الأدمن) فقط.' };
    }
    const itm = state.items.find((i) => i.id === id);
    if (!itm) return { ok: false, error: 'الصنف غير موجود.' };
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const gid = itm.globalId || itm.code || itm.id;
    const archivedItem: InventoryItem = { ...itm, isArchived: true, updatedAt: nowIso, syncFlag: 0 };
    setState((prev) => ({
      ...prev,
      items: prev.items.map((i) =>
        (i.globalId || i.code || i.id) === gid ? { ...i, isArchived: true, updatedAt: nowIso, syncFlag: 0 } : i
      ),
      masterItems: (prev.masterItems || []).map((m) =>
        m.globalId === gid ? { ...m, isArchived: true, updatedAt: nowIso, syncFlag: 0 } : m
      ),
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'inventory_items',
        operation: 'UPDATE',
        recordId: itm.id,
        globalId: gid,
        payload: archivedItem,
        userId: ownerUid,
        branchId: itm.branchId,
        nowIso,
      }),
      auditLogs: [
        makeAudit(currentUser, 'update', 'صنف (أرشفة)', itm.id, itm.name, `الكود: ${itm.code}`, 'مؤرشف (No Hard Delete)', itm.branchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('info', `تمت أرشفة الصنف "${itm.name}" بأمان دون حذف السجلات التاريخية.`);
    return { ok: true };
  };

  const reconcileAndSyncInventoryQuantities: StoreContextValue['reconcileAndSyncInventoryQuantities'] = (
    branchId = 'all'
  ) => {
    if (!currentUser) {
      return { ok: false, updatedCount: 0, message: 'الرجاء تسجيل الدخول.' };
    }
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const targetBranchId =
      branchId && branchId !== 'all'
        ? branchId
        : currentUser.role === 'admin'
          ? activeBranchId
          : currentUser.branchId;
    const result = reconcileInventoryQuantitiesFromLedger({
      items: state.items,
      warehouses: state.warehouses,
      productLedger: state.productLedger || [],
      branchId: targetBranchId,
      nowIso,
      ownerUserId: ownerUid,
    });

    if (result.updatedItemsCount > 0) {
      setState((prev) => {
        let nextOutbox = prev.syncOutbox;
        for (const item of result.touchedItems) {
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'inventory_items',
            operation: 'UPDATE',
            recordId: item.id,
            globalId: item.globalId || item.id,
            payload: item,
            userId: ownerUid,
            branchId: item.branchId,
            nowIso,
          });
        }
        return {
          ...prev,
          items: result.nextItems,
          syncOutbox: nextOutbox,
          auditLogs: [
            makeAudit(
              currentUser,
              'update',
              'فحص ومزامنة كميات المخزون',
              targetBranchId,
              targetBranchId === 'all' ? 'كافة الفروع' : targetBranchId,
              null,
              `تمت مطابقة وتحديث ${result.updatedItemsCount} صنف (${result.reconciledWarehousesCount} رصيد مخزن)`,
              targetBranchId === 'all' ? workingBranchId : targetBranchId
            ),
            ...prev.auditLogs,
          ],
        };
      });
      const msg = `تم فحص ومزامنة المخزون وتحديث كميات ${result.updatedItemsCount} صنف وإدراجها في طابور المزامنة.`;
      pushToast('success', msg);
      return { ok: true, updatedCount: result.updatedItemsCount, message: msg };
    }

    const msg = 'جميع كميات الأصناف متطابقة تماماً مع دفتر حركات المخزون.';
    pushToast('info', msg);
    return { ok: true, updatedCount: 0, message: msg };
  };

  // --- Inter-Branch Stock Requests Workflow ---
  const createStockRequest: StoreContextValue['createStockRequest'] = (input) => {
    if (!currentUser) return { ok: false, error: 'الرجاء تسجيل الدخول.' };
    if (!hasBranchPermission(currentUser, workingBranchId, 'canCreate')) {
      return { ok: false, error: 'ليست لديك صلاحية إنشاء طلبات بضاعة.' };
    }
    const reqBranchId = workingBranchId;
    if (input.fromBranchId === reqBranchId) {
      return { ok: false, error: 'يرجى اختيار فرع مرسل مختلف عن فرعك الحالي.' };
    }
    const qty = roundMoney(Number(input.requestedQty) || 0);
    if (qty <= 0) return { ok: false, error: 'يجب أن تكون الكمية المطلوبة أكبر من صفر.' };
    const srcItem = state.items.find((i) => i.id === input.itemId && i.branchId === input.fromBranchId);
    if (!srcItem) return { ok: false, error: 'الصنف المحدد غير موجود في الفرع المصدر.' };

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const reqBrObj = state.branches.find((b) => b.id === reqBranchId) ?? null;
    const brIndex = Math.max(1, state.branches.findIndex((b) => b.id === reqBranchId) + 1);
    const requestNumber = buildBranchScopedSequenceNumber({
      prefix: 'SRQ',
      branch: reqBrObj,
      branchIndex: brIndex,
      datePart: todayIso.slice(0, 4),
      existingNumbers: (state.stockRequests || []).map((r) => r.requestNumber),
      padLength: 4,
    });
    const toWh =
      state.warehouses.find((w) => w.branchId === reqBranchId && w.isPrimary) ??
      state.warehouses.find((w) => w.branchId === reqBranchId);

    const requestRec: StockRequest = stampSyncMetadata(
      {
        id: makeId('srq'),
        requestNumber,
        date: todayIso,
        fromBranchId: input.fromBranchId,
        fromWarehouseId: input.fromWarehouseId,
        toBranchId: input.toBranchId || reqBranchId,
        toWarehouseId: toWh?.id || '',
        itemId: srcItem.id,
        itemCode: srcItem.code,
        itemName: srcItem.name,
        unit: srcItem.unit,
        requestedQty: qty,
        status: 'pending_target',
        notes: input.notes?.trim() || undefined,
        requestedByUserId: currentUser.id,
        requestedByName: currentUser.fullName,
        createdAt: nowIso,
      },
      { userId: ownerUid, branchId: input.fromBranchId, nowIso }
    );

    const reqNotif = makeNotification({
      category: 'stock_request',
      title: `طلب تزويد مخزني جديد (${requestNumber})`,
      message: `طلب فرع (${reqBrObj?.name || reqBranchId}) عدد ${qty} ${srcItem.unit} من «${srcItem.name}».`,
      branchId: input.fromBranchId,
      severity: 'high',
      referenceNav: 'transfers',
      referenceId: requestRec.id,
    });

    setState((prev) => ({
      ...prev,
      stockRequests: [requestRec, ...(prev.stockRequests || [])],
      appNotifications: [reqNotif, ...(prev.appNotifications || [])].slice(0, 200),
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'stock_requests',
        operation: 'INSERT',
        recordId: requestRec.id,
        globalId: requestRec.globalId!,
        payload: requestRec,
        userId: ownerUid,
        branchId: input.fromBranchId,
        nowIso,
      }),
      auditLogs: [
        makeAudit(
          currentUser,
          'create',
          'طلب بضاعة بين الفروع',
          requestRec.id,
          requestNumber,
          null,
          `طلب ${qty} ${srcItem.unit} من ${srcItem.name}`,
          reqBranchId
        ),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', `تم إرسال طلب البضاعة ${requestNumber} بنجاح.`);
    return { ok: true, request: requestRec };
  };

  const respondToStockRequest: StoreContextValue['respondToStockRequest'] = (input) => {
    if (!currentUser) return { ok: false, error: 'الرجاء تسجيل الدخول.' };
    const req = (state.stockRequests || []).find((r) => r.id === input.requestId);
    if (!req || req.status !== 'pending_target') {
      return { ok: false, error: 'الطلب غير متاح للاستجابة.' };
    }
    if (currentUser.role !== 'admin' && currentUser.branchId !== req.fromBranchId) {
      return { ok: false, error: 'يمكن فقط للفرع المطلوب منه أو مدير النظام الرد على الطلب.' };
    }

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);

    if (input.action === 'reject') {
      const reason = (input.rejectionReason || '').trim();
      if (!reason) return { ok: false, error: 'يرجى إدخال سبب رفض طلب البضاعة.' };
      const updated: StockRequest = stampSyncMetadata(
        {
          ...req,
          status: 'rejected_by_target',
          rejectionReason: reason,
          dispatchedByUserId: currentUser.id,
          dispatchedByName: currentUser.fullName,
          dispatchedAt: nowIso,
        },
        { userId: ownerUid, branchId: req.fromBranchId, syncFlag: 0, nowIso }
      );
      const notif = makeNotification({
        category: 'stock_request',
        title: `رُفض طلب البضاعة ${req.requestNumber}`,
        message: `رفض الفرع المرسل طلب "${req.itemName}" السبب: ${reason}.`,
        branchId: req.toBranchId,
        severity: 'high',
        referenceNav: 'transfers',
        referenceId: updated.id,
      });
      setState((prev) => ({
        ...prev,
        stockRequests: (prev.stockRequests || []).map((r) => (r.id === req.id ? updated : r)),
        appNotifications: [notif, ...(prev.appNotifications || [])].slice(0, 200),
        syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'stock_requests',
          operation: 'UPDATE',
          recordId: updated.id,
          globalId: updated.globalId!,
          payload: updated,
          userId: ownerUid,
          branchId: req.fromBranchId,
          nowIso,
        }),
      }));
      pushToast('info', `تم رفض الطلب ${req.requestNumber}.`);
      return { ok: true, request: updated };
    }

    const dispatchWhId = input.fromWarehouseId || req.fromWarehouseId;
    const srcItem = state.items.find((i) => i.id === req.itemId && i.branchId === req.fromBranchId);
    if (!srcItem) return { ok: false, error: 'الصنف لم يعد متوفراً في الفرع المرسل.' };
    const avail = srcItem.stockByWarehouse[dispatchWhId] ?? 0;
    const qty = roundMoney(Number(input.dispatchedQty ?? req.requestedQty));
    if (qty <= 0) return { ok: false, error: 'الكمية المرسلة يجب أن تكون أكبر من صفر.' };
    if (qty > avail) {
      return { ok: false, error: `الرصيد المتاح بالمخزن (${avail}) أقل من الكمية المرسلة (${qty}).` };
    }

    const updated: StockRequest = stampSyncMetadata(
      {
        ...req,
        fromWarehouseId: dispatchWhId,
        dispatchedQty: qty,
        status: 'dispatched',
        dispatchedByUserId: currentUser.id,
        dispatchedByName: currentUser.fullName,
        dispatchedAt: nowIso,
      },
      { userId: ownerUid, branchId: req.fromBranchId, syncFlag: 0, nowIso }
    );

    const ledgerOut: ProductLedgerEntry = stampSyncMetadata(
      {
        id: makeId('led'),
        date: todayIso,
        branchId: req.fromBranchId,
        warehouseId: dispatchWhId,
        itemId: srcItem.id,
        itemName: srcItem.name,
        movementType: 'transfer_out' as const,
        referenceNumber: req.requestNumber,
        qtyIn: 0,
        qtyOut: qty,
        balanceAfter: roundMoney(avail - qty),
        userId: ownerUid,
        notes: `صرف طلب بضاعة لفرع آخر (${req.requestNumber}) — ${currentUser.fullName}`,
        createdAt: nowIso,
      },
      { userId: ownerUid, branchId: req.fromBranchId, nowIso }
    );

    const notif = makeNotification({
      category: 'stock_request',
      title: `تم إرسال البضاعة للطلب ${req.requestNumber}`,
      message: `تم شحن ${qty} ${req.unit} من «${req.itemName}» وبانتظار تأكيد الاستلام.`,
      branchId: req.toBranchId,
      severity: 'info',
      referenceNav: 'transfers',
      referenceId: updated.id,
    });

    setState((prev) => {
      let touchedSrcItem: InventoryItem | undefined;
      const items = prev.items.map((it) => {
        if (it.id !== srcItem.id) return it;
        const nextStock = { ...it.stockByWarehouse, [dispatchWhId]: roundMoney(avail - qty) };
        touchedSrcItem = { ...it, stockByWarehouse: nextStock, syncFlag: 0 as const, updatedAt: nowIso };
        return touchedSrcItem;
      });
      let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'stock_requests',
        operation: 'UPDATE',
        recordId: updated.id,
        globalId: updated.globalId!,
        payload: updated,
        userId: ownerUid,
        branchId: req.fromBranchId,
        nowIso,
      });
      if (touchedSrcItem) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'inventory_items',
          operation: 'UPDATE',
          recordId: touchedSrcItem.id,
          globalId: touchedSrcItem.globalId || touchedSrcItem.id,
          payload: touchedSrcItem,
          userId: ownerUid,
          branchId: touchedSrcItem.branchId,
          nowIso,
        });
      }
      nextOutbox = enqueueOutboxEntry(nextOutbox, {
        tableName: 'product_ledger',
        operation: 'INSERT',
        recordId: ledgerOut.id,
        globalId: ledgerOut.globalId!,
        payload: ledgerOut,
        userId: ownerUid,
        branchId: req.fromBranchId,
        nowIso,
      });
      return {
        ...prev,
        items,
        productLedger: [ledgerOut, ...(prev.productLedger || [])],
        stockRequests: (prev.stockRequests || []).map((r) => (r.id === req.id ? updated : r)),
        appNotifications: [notif, ...(prev.appNotifications || [])].slice(0, 200),
        syncOutbox: nextOutbox,
      };
    });
    pushToast('success', `تم صرف وإرسال ${qty} ${req.unit} للطلب ${req.requestNumber}.`);
    return { ok: true, request: updated };
  };

  const confirmStockRequestReceipt: StoreContextValue['confirmStockRequestReceipt'] = (input) => {
    if (!currentUser) return { ok: false, error: 'الرجاء تسجيل الدخول.' };
    const req = (state.stockRequests || []).find((r) => r.id === input.requestId);
    if (!req || req.status !== 'dispatched') {
      return { ok: false, error: 'الطلب ليس في حالة شحن بانتظار الاستلام.' };
    }
    if (currentUser.role !== 'admin' && currentUser.branchId !== req.toBranchId) {
      return { ok: false, error: 'تأكيد الاستلام مخصص للفرع الطالب للبضاعة أو مدير النظام.' };
    }
    if (!input.receiverName.trim()) {
      return { ok: false, error: 'يرجى إدخال اسم الموظف المستلم.' };
    }
    const dispatchedQty = req.dispatchedQty ?? req.requestedQty;
    const receivedQty = roundMoney(Number(input.receivedQty));
    if (receivedQty < 0 || receivedQty > dispatchedQty) {
      return { ok: false, error: `الكمية المستلمة يجب أن تكون بين 0 و ${dispatchedQty}.` };
    }

    const toWhId =
      input.toWarehouseId ||
      req.toWarehouseId ||
      state.warehouses.find((w) => w.branchId === req.toBranchId)?.id ||
      '';
    if (!toWhId) return { ok: false, error: 'لا يوجد مخزن محدد للاستلام في الفرع.' };

    const srcItem = state.items.find((i) => i.id === req.itemId);
    const shortageQty = roundMoney(Math.max(0, dispatchedQty - receivedQty));
    const status: StockRequest['status'] =
      shortageQty > 0 ? 'partial_shortage_pending' : 'received_full';
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);

    const updated: StockRequest = stampSyncMetadata(
      {
        ...req,
        toWarehouseId: toWhId,
        receiverName: input.receiverName.trim(),
        receivedQty,
        shortageQty,
        shortageNote: input.shortageNote?.trim() || undefined,
        status,
        receivedByUserId: currentUser.id,
        receivedAt: nowIso,
      },
      { userId: ownerUid, branchId: req.toBranchId, syncFlag: 0, nowIso }
    );

    const destExisting = state.items.find(
      (i) => i.branchId === req.toBranchId && (i.code === req.itemCode || i.name === req.itemName)
    );
    const destItemId = destExisting?.id || makeId('itm');
    const prevStock = destExisting ? (destExisting.stockByWarehouse[toWhId] ?? 0) : 0;
    const nextQty = roundMoney(prevStock + receivedQty);

    const ledgerIn: ProductLedgerEntry = stampSyncMetadata(
      {
        id: makeId('led'),
        date: todayIso,
        branchId: req.toBranchId,
        warehouseId: toWhId,
        itemId: destItemId,
        itemName: req.itemName,
        movementType: 'transfer_in' as const,
        referenceNumber: req.requestNumber,
        qtyIn: receivedQty,
        qtyOut: 0,
        balanceAfter: nextQty,
        userId: ownerUid,
        notes:
          shortageQty > 0
            ? `استلام ناقص للطلب ${req.requestNumber} (عجز ${shortageQty} ${req.unit}) — ${input.receiverName.trim()}`
            : `استلام كامل للطلب ${req.requestNumber} — ${input.receiverName.trim()}`,
        createdAt: nowIso,
      },
      { userId: ownerUid, branchId: req.toBranchId, nowIso }
    );

    const notif =
      shortageQty > 0
        ? makeNotification({
            category: 'stock_shortage',
            title: `عجز استلام طلب بضاعة ${req.requestNumber}`,
            message: `استلم «${input.receiverName.trim()}» كمية ${receivedQty} من أصل ${dispatchedQty} (${req.itemName}). العجز: ${shortageQty} ${req.unit}. يتطلب قرار المرسل والادمن.`,
            branchId: req.fromBranchId,
            severity: 'urgent',
            referenceNav: 'transfers',
            referenceId: updated.id,
          })
        : null;

    setState((prev) => {
      let nextItems = prev.items;
      let touchedDestItem: InventoryItem;
      if (destExisting) {
        touchedDestItem = {
          ...destExisting,
          stockByWarehouse: { ...destExisting.stockByWarehouse, [toWhId]: nextQty },
          syncFlag: 0 as const,
          updatedAt: nowIso,
        };
        nextItems = prev.items.map((it) => (it.id === destExisting.id ? touchedDestItem : it));
      } else {
        touchedDestItem = stampSyncMetadata(
          {
            id: destItemId,
            code: req.itemCode,
            name: req.itemName,
            branchId: req.toBranchId,
            itemType: srcItem?.itemType || 'أخرى',
            unit: req.unit,
            costPrice: srcItem?.costPrice ?? 0,
            sellPrice: srcItem?.sellPrice ?? 0,
            reorderLevel: srcItem?.reorderLevel ?? 5,
            specialGroupId: null,
            stockByWarehouse: { [toWhId]: receivedQty },
            createdAt: nowIso,
          },
          { userId: ownerUid, branchId: req.toBranchId, nowIso }
        );
        nextItems = [...prev.items, touchedDestItem];
      }

      let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'stock_requests',
        operation: 'UPDATE',
        recordId: updated.id,
        globalId: updated.globalId!,
        payload: updated,
        userId: ownerUid,
        branchId: req.toBranchId,
        nowIso,
      });
      nextOutbox = enqueueOutboxEntry(nextOutbox, {
        tableName: 'inventory_items',
        operation: destExisting ? 'UPDATE' : 'INSERT',
        recordId: touchedDestItem.id,
        globalId: touchedDestItem.globalId || touchedDestItem.id,
        payload: touchedDestItem,
        userId: ownerUid,
        branchId: req.toBranchId,
        nowIso,
      });
      nextOutbox = enqueueOutboxEntry(nextOutbox, {
        tableName: 'product_ledger',
        operation: 'INSERT',
        recordId: ledgerIn.id,
        globalId: ledgerIn.globalId!,
        payload: ledgerIn,
        userId: ownerUid,
        branchId: req.toBranchId,
        nowIso,
      });

      return {
        ...prev,
        items: nextItems,
        productLedger: [ledgerIn, ...(prev.productLedger || [])],
        stockRequests: (prev.stockRequests || []).map((r) => (r.id === req.id ? updated : r)),
        appNotifications: notif ? [notif, ...(prev.appNotifications || [])].slice(0, 200) : prev.appNotifications,
        syncOutbox: nextOutbox,
        auditLogs: [
          makeAudit(
            currentUser,
            'update',
            'استلام طلب بضاعة بين الفروع',
            req.id,
            req.requestNumber,
            `مرسل: ${dispatchedQty}`,
            `مستلم: ${receivedQty} | عجز: ${shortageQty}`,
            req.toBranchId
          ),
          ...prev.auditLogs,
        ],
      };
    });

    pushToast(
      shortageQty > 0 ? 'warning' : 'success',
      shortageQty > 0
        ? `تم تسجيل استلام ${receivedQty} وفتح محضر عجز (${shortageQty}) للإدارة.`
        : `تم استلام الطلب ${req.requestNumber} بالكامل.`
    );
    return { ok: true, request: updated };
  };

  const decideStockRequestShortage: StoreContextValue['decideStockRequestShortage'] = (input) => {
    if (
      !currentUser ||
      (currentUser.role !== 'admin' && !hasPermission(currentUser, 'canApproveTransferShortage'))
    ) {
      return { ok: false, error: 'قرار اعتماد أو رفض عجز النقل مخصص لمدير النظام أو المخوّل باعتماد العجز.' };
    }
    const req = (state.stockRequests || []).find((r) => r.id === input.requestId);
    if (!req || req.status !== 'partial_shortage_pending') {
      return { ok: false, error: 'الطلب ليس في انتظار تسوية عجز.' };
    }
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const updated: StockRequest = stampSyncMetadata(
      {
        ...req,
        senderShortageDecision: input.senderDecision.trim() || 'مراجعة المرسل',
        adminShortageNotes: input.adminNotes?.trim() || undefined,
        status: input.adminDecision === 'approve' ? 'shortage_approved' : 'shortage_rejected',
      },
      { userId: ownerUid, branchId: req.toBranchId, syncFlag: 0, nowIso }
    );
    const notif = makeNotification({
      category: 'stock_shortage',
      title: `قرار الإدارة في عجز ${req.requestNumber}`,
      message:
        input.adminDecision === 'approve'
          ? `اعتمدت الإدارة عجز (${req.shortageQty} ${req.unit}) لصنف «${req.itemName}».`
          : `رفضت الإدارة العجز (${req.shortageQty} ${req.unit}) وتم تسجيل ملاحظة تحميل/خصم: ${input.adminNotes || input.senderDecision}.`,
      branchId: req.toBranchId,
      severity: 'info',
      referenceNav: 'transfers',
      referenceId: updated.id,
    });
    setState((prev) => ({
      ...prev,
      stockRequests: (prev.stockRequests || []).map((r) => (r.id === req.id ? updated : r)),
      appNotifications: [notif, ...(prev.appNotifications || [])].slice(0, 200),
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'stock_requests',
        operation: 'UPDATE',
        recordId: updated.id,
        globalId: updated.globalId!,
        payload: updated,
        userId: ownerUid,
        branchId: req.toBranchId,
        nowIso,
      }),
      auditLogs: [
        makeAudit(
          currentUser,
          'update',
          'تسوية عجز طلب بضاعة',
          req.id,
          req.requestNumber,
          `عجز: ${req.shortageQty}`,
          `${input.adminDecision === 'approve' ? 'اعتماد' : 'رفض'} — ${input.senderDecision}`,
          req.toBranchId
        ),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', `تم حسم عجز الطلب ${req.requestNumber}.`);
    return { ok: true };
  };

  const deleteCustomUnit: StoreContextValue['deleteCustomUnit'] = (unitName) => {
    if (!currentUser || !hasBranchPermission(currentUser, workingBranchId, 'canEdit')) {
      return { ok: false, error: 'ليست لديك صلاحية تعديل الوحدات.' };
    }
    const clean = unitName.trim();
    const inUse = state.items.some(
      (i) => i.unit === clean || (i.extraUnits || []).some((u) => u.unitName === clean)
    );
    if (inUse) {
      return { ok: false, error: `لا يمكن حذف الوحدة «${clean}» لأنها مستخدمة في أصناف حالية.` };
    }
    updateSettings({
      customUnits: (state.settings.customUnits ?? []).filter((u) => u !== clean),
    });
    pushToast('info', `تم حذف الوحدة «${clean}».`);
    return { ok: true };
  };

  const renameCustomUnit: StoreContextValue['renameCustomUnit'] = (oldName, newName) => {
    if (!currentUser || !hasBranchPermission(currentUser, workingBranchId, 'canEdit')) {
      return { ok: false, error: 'ليست لديك صلاحية تعديل الوحدات.' };
    }
    const cleanOld = oldName.trim();
    const cleanNew = newName.trim();
    if (!cleanNew) return { ok: false, error: 'يرجى إدخال اسم الوحدة الجديد.' };
    if (cleanOld === cleanNew) return { ok: true };
    const nowIso = getTrustedIsoTimestamp();
    setState((prev) => {
      const existing = prev.settings.customUnits ?? [];
      const nextUnits = existing
        .map((u) => (u === cleanOld ? cleanNew : u))
        .filter((u, idx, arr) => arr.indexOf(u) === idx);
      if (!nextUnits.includes(cleanNew)) nextUnits.push(cleanNew);
      return {
        ...prev,
        items: prev.items.map((it) => {
          const hasMatchingExtra = (it.extraUnits || []).some((u) => u.unitName === cleanOld);
          if (it.unit !== cleanOld && !hasMatchingExtra) return it;
          return {
            ...it,
            unit: it.unit === cleanOld ? cleanNew : it.unit,
            extraUnits: it.extraUnits?.map((u) =>
              u.unitName === cleanOld ? { ...u, unitName: cleanNew } : u
            ),
            updatedAt: nowIso,
            syncFlag: 0 as const,
          };
        }),
        settings: {
          ...prev.settings,
          customUnits: nextUnits,
        },
      };
    });
    pushToast('success', `تم تعديل اسم الوحدة من «${cleanOld}» إلى «${cleanNew}» وتحديث الأصناف المرتبطة.`);
    return { ok: true };
  };

  const deleteCustomItemGroup: StoreContextValue['deleteCustomItemGroup'] = (groupName) => {
    if (!currentUser || !hasBranchPermission(currentUser, workingBranchId, 'canEdit')) {
      return { ok: false, error: 'ليست لديك صلاحية تعديل مجموعات الأصناف.' };
    }
    const clean = groupName.trim();
    const inUse = state.items.some((i) => i.itemType === clean);
    if (inUse) {
      return { ok: false, error: `لا يمكن حذف المجموعة «${clean}» لأنها مستخدمة في أصناف حالية.` };
    }
    updateSettings({
      customItemGroups: (state.settings.customItemGroups ?? []).filter((g) => g !== clean),
    });
    pushToast('info', `تم حذف المجموعة «${clean}».`);
    return { ok: true };
  };

  const renameCustomItemGroup: StoreContextValue['renameCustomItemGroup'] = (oldName, newName) => {
    if (!currentUser || !hasBranchPermission(currentUser, workingBranchId, 'canEdit')) {
      return { ok: false, error: 'ليست لديك صلاحية تعديل مجموعات الأصناف.' };
    }
    const cleanOld = oldName.trim();
    const cleanNew = newName.trim();
    if (!cleanNew) return { ok: false, error: 'يرجى إدخال اسم المجموعة الجديد.' };
    if (cleanOld === cleanNew) return { ok: true };
    const nowIso = getTrustedIsoTimestamp();
    setState((prev) => {
      const existing = prev.settings.customItemGroups ?? [];
      const nextGroups = existing
        .map((g) => (g === cleanOld ? cleanNew : g))
        .filter((g, idx, arr) => arr.indexOf(g) === idx);
      if (!nextGroups.includes(cleanNew)) nextGroups.push(cleanNew);
      return {
        ...prev,
        items: prev.items.map((it) =>
          it.itemType === cleanOld
            ? {
                ...it,
                itemType: cleanNew,
                updatedAt: nowIso,
                syncFlag: 0 as const,
              }
            : it
        ),
        settings: {
          ...prev.settings,
          customItemGroups: nextGroups,
        },
      };
    });
    pushToast('success', `تم تعديل اسم المجموعة من «${cleanOld}» إلى «${cleanNew}» وتحديث الأصناف المرتبطة.`);
    return { ok: true };
  };

  const saveSpecialGroup: StoreContextValue['saveSpecialGroup'] = (input) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    if (!input.name.trim()) return { ok: false, error: 'يرجى إدخال اسم المجموعة المميزة.' };
    if (input.gracePeriodDays === null && input.maxDebtLimit === null) {
      return { ok: false, error: 'يجب تحديد شرط واحد على الأقل (فترة السماح أو حد الدين).' };
    }
    const branchId = workingBranchId;
    if (input.id) {
      const old = state.specialGroups.find((g) => g.id === input.id);
      if (!old) return { ok: false, error: 'المجموعة غير موجودة.' };
      setState((prev) => ({
        ...prev,
        specialGroups: prev.specialGroups.map((g) =>
          g.id === input.id ? { ...g, ...input, id: g.id, branchId: g.branchId } : g
        ),
        auditLogs: [
          makeAudit(
            currentUser,
            'update',
            'مجموعة أصناف مميزة',
            old.id,
            input.name,
            `سماح: ${old.gracePeriodDays ?? 'بدون'} يوم | حد دين: ${old.maxDebtLimit ?? 'بدون'}`,
            `سماح: ${input.gracePeriodDays ?? 'بدون'} يوم | حد دين: ${input.maxDebtLimit ?? 'بدون'}`,
            old.branchId
          ),
          ...prev.auditLogs,
        ],
      }));
      pushToast('success', `تم تحديث المجموعة المميزة "${input.name}".`);
    } else {
      const created: SpecialItemGroup = {
        ...input,
        id: makeId('sg'),
        branchId,
        name: input.name.trim(),
      };
      setState((prev) => ({
        ...prev,
        specialGroups: [...prev.specialGroups, created],
        auditLogs: [
          makeAudit(
            currentUser,
            'create',
            'مجموعة أصناف مميزة',
            created.id,
            created.name,
            null,
            `سماح: ${created.gracePeriodDays ?? 'بدون'} يوم | حد دين: ${created.maxDebtLimit ?? 'بدون'}`,
            branchId
          ),
          ...prev.auditLogs,
        ],
      }));
      pushToast('success', `تم إنشاء المجموعة المميزة "${created.name}".`);
    }
    return { ok: true };
  };

  const deleteSpecialGroup = (id: string) => {
    if (!currentUser || currentUser.role === 'junior') {
      return { ok: false, error: 'غير مصرح.' };
    }
    const grp = state.specialGroups.find((g) => g.id === id);
    if (!grp) return { ok: false, error: 'المجموعة غير موجودة.' };
    setState((prev) => ({
      ...prev,
      specialGroups: prev.specialGroups.filter((g) => g.id !== id),
      items: prev.items.map((i) => (i.specialGroupId === id ? { ...i, specialGroupId: null } : i)),
      auditLogs: [
        makeAudit(currentUser, 'delete', 'مجموعة أصناف مميزة', grp.id, grp.name, grp.name, 'محذوفة (فك ربط الأصناف)', grp.branchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('info', `تم حذف المجموعة "${grp.name}".`);
    return { ok: true };
  };

  const saveWarehouse: StoreContextValue['saveWarehouse'] = (input) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const targetBranchId =
      currentUser.role === 'admin' && input.branchId
        ? input.branchId
        : workingBranchId;
    if (!hasBranchPermission(currentUser, targetBranchId, 'canManageWarehouses')) {
      return { ok: false, error: 'ليست لديك صلاحية إدارة المخازن في هذا الفرع.' };
    }
    if (!input.name.trim()) return { ok: false, error: 'يرجى إدخال اسم المخزن.' };
    if (!state.branches.some((b) => b.id === targetBranchId)) {
      return { ok: false, error: 'يرجى اختيار فرع صحيح لربط المخزن به.' };
    }
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const tenantId = resolveTenantId(state);
    const cleanAssigned = Array.isArray(input.assignedUserIds)
      ? Array.from(new Set(input.assignedUserIds.filter(Boolean)))
      : undefined;

    if (input.id) {
      const oldWh = state.warehouses.find((w) => w.id === input.id);
      if (!oldWh) return { ok: false, error: 'المخزن غير موجود.' };
      if (!hasBranchPermission(currentUser, oldWh.branchId, 'canManageWarehouses')) {
        return { ok: false, error: 'ليست لديك صلاحية تعديل هذا المخزن.' };
      }
      if (targetBranchId !== oldWh.branchId) {
        const hasStock = state.items.some((i) => Number(i.stockByWarehouse[oldWh.id] || 0) !== 0);
        if (hasStock) {
          return { ok: false, error: 'لا يمكن نقل مخزن يحتوي على أرصدة أصناف إلى فرع آخر.' };
        }
      }
      const updatedWh = stampSyncMetadata(
        {
          ...oldWh,
          ...input,
          id: oldWh.id,
          branchId: targetBranchId,
          tenantId,
          name: input.name.trim(),
          assignedUserIds: cleanAssigned !== undefined ? cleanAssigned : oldWh.assignedUserIds,
        },
        { userId: ownerUid, branchId: targetBranchId, syncFlag: 0, nowIso }
      );
      setState((prev) => ({
        ...prev,
        warehouses: prev.warehouses.map((w) => {
          if (w.id === input.id) return updatedWh;
          if (updatedWh.isPrimary && w.branchId === targetBranchId && w.isPrimary) {
            return { ...w, isPrimary: false };
          }
          return w;
        }),
        syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'warehouses',
          operation: 'UPDATE',
          recordId: updatedWh.id,
          globalId: updatedWh.globalId!,
          payload: updatedWh,
          userId: ownerUid,
          branchId: updatedWh.branchId,
          nowIso,
        }),
        auditLogs: [
          makeAudit(currentUser, 'update', 'مخزن', updatedWh.id, updatedWh.name, oldWh.name, updatedWh.location, updatedWh.branchId),
          ...prev.auditLogs,
        ],
      }));
    } else {
      const created: Warehouse = stampSyncMetadata(
        {
          ...input,
          id: makeId('wh'),
          tenantId,
          branchId: targetBranchId,
          name: input.name.trim(),
          assignedUserIds: cleanAssigned,
          createdAt: nowIso,
        },
        { userId: ownerUid, branchId: targetBranchId, syncFlag: 0, nowIso }
      );
      setState((prev) => ({
        ...prev,
        warehouses: [
          ...prev.warehouses.map((w) =>
            created.isPrimary && w.branchId === targetBranchId && w.isPrimary
              ? { ...w, isPrimary: false }
              : w
          ),
          created,
        ],
        syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'warehouses',
          operation: 'INSERT',
          recordId: created.id,
          globalId: created.globalId!,
          payload: created,
          userId: ownerUid,
          branchId: targetBranchId,
          nowIso,
        }),
        auditLogs: [
          makeAudit(currentUser, 'create', 'مخزن', created.id, created.name, null, created.location, targetBranchId),
          ...prev.auditLogs,
        ],
      }));
    }
    pushToast('success', `تم حفظ المخزن "${input.name.trim()}".`);
    return { ok: true };
  };

  const deleteWarehouse: StoreContextValue['deleteWarehouse'] = (id) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const wh = state.warehouses.find((w) => w.id === id);
    if (!wh) return { ok: false, error: 'المخزن غير موجود.' };
    if (!hasBranchPermission(currentUser, wh.branchId, 'canManageWarehouses')) {
      return { ok: false, error: 'ليست لديك صلاحية حذف هذا المخزن.' };
    }
    const hasStock = state.items.some((i) => Number(i.stockByWarehouse[wh.id] || 0) !== 0);
    if (hasStock) {
      return { ok: false, error: 'لا يمكن حذف مخزن يحتوي على أرصدة أصناف — صفّر الرصيد أو انقله أولاً.' };
    }
    const usedInInvoices = state.invoices.some((inv) => inv.warehouseId === wh.id);
    if (usedInInvoices) {
      return { ok: false, error: 'لا يمكن حذف مخزن مرتبط بفواتير مسجلة.' };
    }
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    setState((prev) => ({
      ...prev,
      warehouses: prev.warehouses.filter((w) => w.id !== id),
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'warehouses',
        operation: 'DELETE',
        recordId: wh.id,
        globalId: wh.globalId || wh.id,
        payload: wh,
        userId: ownerUid,
        branchId: wh.branchId,
        nowIso,
      }),
      auditLogs: [
        makeAudit(currentUser, 'delete', 'مخزن', wh.id, wh.name, wh.location, null, wh.branchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('info', `تم حذف المخزن "${wh.name}".`);
    return { ok: true };
  };

  // --- Parties CRUD ---
  const saveCustomer: StoreContextValue['saveCustomer'] = (input) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const writeGuard = ensureWriteAllowed(undefined, workingBranchId);
    if (!writeGuard.ok) return { ok: false, error: writeGuard.error };
    if (!input.name.trim()) return { ok: false, error: 'يرجى إدخال اسم العميل.' };
    const branchId = currentUser.role === 'admin' ? workingBranchId : currentUser.branchId;
    const cusDupGuard = validateCustomerSaveGuard({
      id: input.id,
      name: input.name,
      phone: input.phone,
      branchId: input.id ? (state.customers.find((c) => c.id === input.id)?.branchId || branchId) : branchId,
      customers: state.customers,
    });
    if (!cusDupGuard.ok) return { ok: false, error: cusDupGuard.error };
    if (cusDupGuard.warning) {
      pushToast('warning', cusDupGuard.warning);
    }
    if (input.id) {
      const old = state.customers.find((c) => c.id === input.id);
      if (!old) return { ok: false, error: 'العميل غير موجود.' };
      if (!hasBranchPermission(currentUser, old.branchId, 'canEdit')) {
        return { ok: false, error: 'لا تملك صلاحية تعديل بيانات العملاء في هذا الفرع.' };
      }
      if (
        input.name.trim() !== old.name.trim() &&
        !hasBranchPermission(currentUser, old.branchId, 'canEditCustomerName')
      ) {
        return { ok: false, error: 'لا تملك صلاحية تعديل اسم العميل بعد الحفظ.' };
      }
      const oldRegName = state.regions.find((r) => r.id === old.regionId)?.name || old.regionId;
      const newRegName = state.regions.find((r) => r.id === input.regionId)?.name || input.regionId;
      const diffs = computeFieldChanges(
        {
          name: old.name,
          farmName: old.farmName || '',
          phone: old.phone,
          region: oldRegName,
          creditLimit: old.creditLimit ?? '',
          nextPaymentDueDate: old.nextPaymentDueDate || '',
          status: old.isSuspended ? 'موقوف' : 'نشط',
          balance: old.balance,
        },
        {
          name: input.name,
          farmName: input.farmName || '',
          phone: input.phone,
          region: newRegName,
          creditLimit: input.creditLimit ?? '',
          nextPaymentDueDate: input.nextPaymentDueDate || '',
          status: input.isSuspended ? 'موقوف' : 'نشط',
          balance: input.balance,
        },
        {
          name: 'الاسم',
          farmName: 'اسم المزرعة',
          phone: 'الهاتف',
          region: 'المنطقة',
          creditLimit: 'الحد الائتماني',
          nextPaymentDueDate: 'تاريخ الاستحقاق',
          status: 'الحالة',
          balance: 'الرصيد',
        }
      );
      const nowIso = getTrustedIsoTimestamp();
      const ownerUid = resolveOwnerUserId(state);
      const updatedCustomer = stampSyncMetadata(
        {
          ...old,
          ...input,
          id: old.id,
          branchId: old.branchId,
          suspendedAt: input.isSuspended ? (old.suspendedAt || todayIso) : undefined,
          nextPaymentDueDate: input.nextPaymentDueDate?.trim() || null,
        },
        { userId: ownerUid, branchId: old.branchId, syncFlag: 0, nowIso }
      );
      const editCusAudit = makeAudit(
        currentUser,
        'update',
        'عميل',
        old.id,
        input.name,
        `المنطقة: ${oldRegName} | الهاتف: ${old.phone} | الحالة: ${old.isSuspended ? 'موقوف' : 'نشط'}`,
        `المنطقة: ${newRegName} | الهاتف: ${input.phone} | الحالة: ${input.isSuspended ? 'موقوف' : 'نشط'}`,
        old.branchId,
        undefined,
        { fieldChanges: diffs, targetNav: 'parties', targetRecordId: old.id }
      );
      setState((prev) => {
        const nextNotifs = [...(prev.appNotifications || [])];
        if (editCusAudit.isAdminOverride) {
          nextNotifs.unshift(
            makeNotification({
              category: 'admin_branch_edit',
              title: 'تم دخول الادمن وعدل البيانات',
              message: `عدّل مدير النظام ${currentUser.fullName} بيانات العميل «${input.name}».`,
              branchId: old.branchId,
              severity: 'high',
              referenceNav: 'parties',
              referenceId: old.id,
            })
          );
        }
        return {
          ...prev,
          customers: prev.customers.map((c) => (c.id === input.id ? updatedCustomer : c)),
          appNotifications: nextNotifs.slice(0, 200),
          syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
            tableName: 'customers',
            operation: 'UPDATE',
            recordId: updatedCustomer.id,
            globalId: updatedCustomer.globalId!,
            payload: updatedCustomer,
            userId: ownerUid,
            branchId: updatedCustomer.branchId,
            nowIso,
          }),
          auditLogs: [editCusAudit, ...prev.auditLogs],
        };
      });
      pushToast('success', `تم تحديث بيانات العميل "${input.name}".`);
    } else {
      if (
        !hasBranchPermission(currentUser, branchId, 'canCreate') ||
        !hasBranchPermission(currentUser, branchId, 'canAddCustomer')
      ) {
        return { ok: false, error: 'لا تملك صلاحية إضافة عملاء جدد في هذا الفرع.' };
      }
      const nKey = normalizeArabicText(input.name);
      const pKey = normalizePhoneForDedupe(input.phone);
      const cKey = normalizeCodeForDedupe(input.code);
      const dupCustomer = state.customers.find(
        (c) =>
          c.branchId === branchId &&
          ((nKey && normalizeArabicText(c.name) === nKey) ||
            (pKey && normalizePhoneForDedupe(c.phone) === pKey) ||
            (cKey && normalizeCodeForDedupe(c.code) === cKey))
      );
      if (dupCustomer) {
        return {
          ok: false,
          error: `الحساب مكرر: العميل «${dupCustomer.name}» مسجل مسبقاً في هذا الفرع (${dupCustomer.code}).`,
        };
      }
      const originCheck = resolveOpeningBalanceByOrigin({
        accountOrigin: input.accountOrigin ?? 'new_account',
        openingBalance: Number(input.openingBalance || 0),
        ledgerBookRef: input.ledgerBookRef,
        requireRefWhenNonZero: false,
      });
      if (!originCheck.ok) {
        return { ok: false, error: originCheck.error };
      }
      const numCfg = getResolvedNumbering(state.settings);
      const brIndex = Math.max(1, state.branches.findIndex((b) => b.id === branchId) + 1);
      const brObj = state.branches.find((b) => b.id === branchId) ?? null;
      const branchGroups = state.customerGroups.filter((g) => g.branchId === branchId);
      const grpObj = branchGroups.find((g) => g.id === input.groupId) ?? null;
      const grpIndex = grpObj ? Math.max(1, branchGroups.findIndex((g) => g.id === grpObj.id) + 1) : 1;
      const autoCode = generateNextSmartCode({
        docKey: 'customer',
        config: numCfg,
        existingCodes: state.customers
          .filter((c) => (numCfg.customer.includeBranchCode ? true : c.branchId === branchId))
          .map((c) => c.code),
        branch: brObj,
        branchIndex: brIndex,
        group: grpObj,
        groupIndex: grpIndex,
        dateIso: todayIso,
      });
      const nowIso = getTrustedIsoTimestamp();
      const ownerUid = resolveOwnerUserId(state);
      const created: Customer = stampSyncMetadata(
        {
          ...input,
          id: makeId('cus'),
          branchId,
          code: input.code.trim() || autoCode,
          name: input.name.trim(),
          suspendedAt: input.isSuspended ? todayIso : undefined,
          nextPaymentDueDate: input.nextPaymentDueDate?.trim() || null,
          accountOrigin: originCheck.effectiveOrigin,
          ledgerBookRef: originCheck.effectiveOrigin === 'ledger_transfer' ? input.ledgerBookRef?.trim() || undefined : undefined,
          ledgerTransferDate:
            originCheck.effectiveOrigin === 'ledger_transfer'
              ? input.ledgerTransferDate || todayIso
              : undefined,
          currencyCode: input.currencyCode || state.settings.currencySymbol,
          openingBalance: originCheck.effectiveOpeningBalance,
          balance: originCheck.effectiveOpeningBalance,
          createdAt: nowIso,
        },
        { userId: ownerUid, branchId, nowIso }
      );
      const openingRec: OpeningBalanceRecord | null =
        created.accountOrigin === 'ledger_transfer' && created.openingBalance !== 0
          ? {
              id: makeId('ob'),
              kind: 'customer',
              branchId,
              date: created.ledgerTransferDate || todayIso,
              entityId: created.id,
              entityName: `${created.code} · ${created.name}`,
              amount: created.openingBalance,
              sourceKind: 'ledger_transfer',
              ledgerBookRef: created.ledgerBookRef,
              currencyCode: created.currencyCode,
              notes: created.ledgerBookRef
                ? `نقل حساب من الدفاتر (${created.ledgerBookRef})`
                : 'نقل حساب عميل من الدفاتر القديمة',
              createdByName: currentUser.fullName,
              createdAt: nowIso,
            }
          : null;
      setState((prev) => {
        const obJournal = openingRec
          ? buildJournalEntryFromOpeningBalance({
              opening: openingRec,
              accounts: prev.accounts,
              existingEntries: prev.journalEntries || [],
              actor: { id: currentUser.id, fullName: currentUser.fullName },
              ownerUserId: ownerUid,
            })
          : null;
        let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'customers',
          operation: 'INSERT',
          recordId: created.id,
          globalId: created.globalId!,
          payload: created,
          userId: ownerUid,
          branchId,
          nowIso,
        });
        if (obJournal) {
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'journal_entries',
            operation: 'INSERT',
            recordId: obJournal.id,
            globalId: obJournal.globalId!,
            payload: obJournal,
            userId: ownerUid,
            branchId,
            nowIso,
          });
        }
        const newCusNotif = makeNotification({
          category: 'new_customer',
          title: `تمت إضافة عميل جديد: ${created.name}`,
          message: `سجّل ${currentUser.fullName} العميل «${created.name}» في فرع ${brObj?.name || branchId}.`,
          branchId,
          severity: 'info',
          referenceNav: 'parties',
          referenceId: created.id,
        });
        return {
          ...prev,
          customers: [created, ...prev.customers],
          openingBalances: openingRec ? [openingRec, ...prev.openingBalances] : prev.openingBalances,
          journalEntries: obJournal ? [obJournal, ...(prev.journalEntries || [])] : prev.journalEntries,
          appNotifications: [newCusNotif, ...(prev.appNotifications || [])].slice(0, 200),
          syncOutbox: nextOutbox,
          auditLogs: [
            makeAudit(
              currentUser,
              'create',
              'عميل',
              created.id,
              created.name,
              null,
              created.accountOrigin === 'ledger_transfer'
                ? `منقول من الدفاتر | رصيد افتتاحي: ${created.openingBalance}${created.ledgerBookRef ? ` (${created.ledgerBookRef})` : ''}`
                : 'عميل جديد (بدون رصيد افتتاحي - 0)',
              branchId
            ),
            ...prev.auditLogs,
          ],
        };
      });
      pushToast(
        'success',
        created.accountOrigin === 'ledger_transfer'
          ? `تم نقل حساب العميل "${created.name}" (${created.code}) من الدفاتر برصيد افتتاحي ${created.openingBalance.toLocaleString('en-US')}.`
          : `تم تسجيل العميل الجديد "${created.name}" (${created.code}) بدون رصيد افتتاحي.`
      );
    }
    return { ok: true };
  };

  const deleteCustomer = (id: string) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const c = state.customers.find((x) => x.id === id);
    if (!c) return { ok: false, error: 'العميل غير موجود.' };
    if (!hasBranchPermission(currentUser, c.branchId, 'canDelete')) {
      return { ok: false, error: 'لا تملك صلاحية حذف العملاء في هذا الفرع.' };
    }
    if (c.balance !== 0) {
      return { ok: false, error: 'لا يمكن حذف عميل لديه رصيد مالي غير صفري.' };
    }
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    setState((prev) => ({
      ...prev,
      customers: prev.customers.filter((x) => x.id !== id),
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'customers',
        operation: 'DELETE',
        recordId: c.id,
        globalId: c.globalId || c.id,
        payload: { id: c.id, globalId: c.globalId || c.id, syncFlag: 2 },
        userId: ownerUid,
        branchId: c.branchId,
        nowIso,
      }),
      auditLogs: [
        makeAudit(currentUser, 'delete', 'عميل', c.id, c.name, c.code, 'محذوف', c.branchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('info', `تم حذف العميل "${c.name}".`);
    return { ok: true };
  };

  const saveSupplier: StoreContextValue['saveSupplier'] = (input) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const writeGuard = ensureWriteAllowed(undefined, workingBranchId);
    if (!writeGuard.ok) return { ok: false, error: writeGuard.error };
    if (!input.name.trim()) return { ok: false, error: 'يرجى إدخال اسم المورد.' };
    const branchId = workingBranchId;
    const supGuard = validateSupplierSaveGuard({
      id: input.id,
      name: input.name,
      phone: input.phone,
      branchId: input.id ? (state.suppliers.find((s) => s.id === input.id)?.branchId || branchId) : branchId,
      suppliers: state.suppliers,
    });
    if (!supGuard.ok) return { ok: false, error: supGuard.error };
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    if (input.id) {
      const old = state.suppliers.find((s) => s.id === input.id);
      if (!old) return { ok: false, error: 'المورد غير موجود.' };
      if (!hasBranchPermission(currentUser, old.branchId, 'canEdit')) {
        return { ok: false, error: 'لا تملك صلاحية تعديل بيانات الموردين في هذا الفرع.' };
      }
      const updatedSup = stampSyncMetadata(
        { ...old, ...input, id: old.id, branchId: old.branchId },
        { userId: ownerUid, branchId: old.branchId, syncFlag: 0, nowIso }
      );
      setState((prev) => ({
        ...prev,
        suppliers: prev.suppliers.map((s) => (s.id === input.id ? updatedSup : s)),
        syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'suppliers',
          operation: 'UPDATE',
          recordId: updatedSup.id,
          globalId: updatedSup.globalId!,
          payload: updatedSup,
          userId: ownerUid,
          branchId: updatedSup.branchId,
          nowIso,
        }),
        auditLogs: [
          makeAudit(currentUser, 'update', 'مورد', old.id, input.name, old.phone, input.phone, old.branchId),
          ...prev.auditLogs,
        ],
      }));
    } else {
      if (!hasBranchPermission(currentUser, branchId, 'canCreate')) {
        return { ok: false, error: 'لا تملك صلاحية إضافة موردين جدد في هذا الفرع.' };
      }
      const nKey = normalizeArabicText(input.name);
      const pKey = normalizePhoneForDedupe(input.phone);
      const cKey = normalizeCodeForDedupe(input.code);
      const dupSupplier = state.suppliers.find(
        (s) =>
          s.branchId === branchId &&
          ((nKey && normalizeArabicText(s.name) === nKey) ||
            (pKey && normalizePhoneForDedupe(s.phone) === pKey) ||
            (cKey && normalizeCodeForDedupe(s.code) === cKey))
      );
      if (dupSupplier) {
        return {
          ok: false,
          error: `الحساب مكرر: المورد «${dupSupplier.name}» مسجل مسبقاً في هذا الفرع (${dupSupplier.code}).`,
        };
      }
      const originCheck = resolveOpeningBalanceByOrigin({
        accountOrigin: input.accountOrigin ?? 'new_account',
        openingBalance: Number(input.openingBalance || 0),
        ledgerBookRef: input.ledgerBookRef,
        requireRefWhenNonZero: false,
      });
      if (!originCheck.ok) {
        return { ok: false, error: originCheck.error };
      }
      const numCfg = getResolvedNumbering(state.settings);
      const brIndex = Math.max(1, state.branches.findIndex((b) => b.id === branchId) + 1);
      const brObj = state.branches.find((b) => b.id === branchId) ?? null;
      const autoCode = generateNextSmartCode({
        docKey: 'supplier',
        config: numCfg,
        existingCodes: state.suppliers
          .filter((s) => (numCfg.supplier.includeBranchCode ? true : s.branchId === branchId))
          .map((s) => s.code),
        branch: brObj,
        branchIndex: brIndex,
        dateIso: todayIso,
      });
      const created: Supplier = stampSyncMetadata(
        {
          ...input,
          id: makeId('sup'),
          branchId,
          code: input.code.trim() || autoCode,
          name: input.name.trim(),
          accountOrigin: originCheck.effectiveOrigin,
          ledgerBookRef: originCheck.effectiveOrigin === 'ledger_transfer' ? input.ledgerBookRef?.trim() || undefined : undefined,
          ledgerTransferDate:
            originCheck.effectiveOrigin === 'ledger_transfer'
              ? input.ledgerTransferDate || todayIso
              : undefined,
          currencyCode: input.currencyCode || state.settings.currencySymbol,
          openingBalance: originCheck.effectiveOpeningBalance,
          balance: originCheck.effectiveOpeningBalance,
          createdAt: nowIso,
        },
        { userId: ownerUid, branchId, nowIso }
      );
      const openingRec: OpeningBalanceRecord | null =
        created.accountOrigin === 'ledger_transfer' && created.openingBalance !== 0
          ? {
              id: makeId('ob'),
              kind: 'supplier',
              branchId,
              date: created.ledgerTransferDate || todayIso,
              entityId: created.id,
              entityName: `${created.code} · ${created.name}`,
              amount: created.openingBalance,
              sourceKind: 'ledger_transfer',
              ledgerBookRef: created.ledgerBookRef,
              currencyCode: created.currencyCode,
              notes: created.ledgerBookRef
                ? `نقل حساب مورد من الدفاتر (${created.ledgerBookRef})`
                : 'نقل حساب مورد من الدفاتر القديمة',
              createdByName: currentUser.fullName,
              createdAt: nowIso,
            }
          : null;
      setState((prev) => ({
        ...prev,
        suppliers: [created, ...prev.suppliers],
        openingBalances: openingRec ? [openingRec, ...prev.openingBalances] : prev.openingBalances,
        syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'suppliers',
          operation: 'INSERT',
          recordId: created.id,
          globalId: created.globalId!,
          payload: created,
          userId: ownerUid,
          branchId,
          nowIso,
        }),
        auditLogs: [
          makeAudit(
            currentUser,
            'create',
            'مورد',
            created.id,
            created.name,
            null,
            created.accountOrigin === 'ledger_transfer'
              ? `منقول من الدفاتر | رصيد افتتاحي: ${created.openingBalance}`
              : 'مورد جديد (بدون رصيد افتتاحي - 0)',
            branchId
          ),
          ...prev.auditLogs,
        ],
      }));
    }
    pushToast('success', `تم حفظ المورد "${input.name}".`);
    return { ok: true };
  };

  const deleteSupplier = (id: string) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const s = state.suppliers.find((x) => x.id === id);
    if (!s) return { ok: false, error: 'المورد غير موجود.' };
    if (!hasBranchPermission(currentUser, s.branchId, 'canDelete')) {
      return { ok: false, error: 'لا تملك صلاحية حذف الموردين في هذا الفرع.' };
    }
    if (s.balance !== 0) return { ok: false, error: 'لا يمكن حذف مورد لديه رصيد قائم.' };
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    setState((prev) => ({
      ...prev,
      suppliers: prev.suppliers.filter((x) => x.id !== id),
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'suppliers',
        operation: 'DELETE',
        recordId: s.id,
        globalId: s.globalId || s.id,
        payload: { id: s.id, globalId: s.globalId || s.id, syncFlag: 2 },
        userId: ownerUid,
        branchId: s.branchId,
        nowIso,
      }),
      auditLogs: [
        makeAudit(currentUser, 'delete', 'مورد', s.id, s.name, s.code, 'محذوف', s.branchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('info', `تم حذف المورد "${s.name}".`);
    return { ok: true };
  };

  const saveRegion: StoreContextValue['saveRegion'] = (input) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const cleanName = input.name.trim();
    if (!cleanName) return { ok: false, error: 'يرجى إدخال اسم المنطقة.' };
    const branchId = workingBranchId;
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    if (input.id) {
      const existing = state.regions.find((r) => r.id === input.id);
      const updated: Region = existing
        ? { ...existing, ...input, id: existing.id, branchId: existing.branchId, name: cleanName }
        : { ...input, id: input.id, branchId, name: cleanName };
      setState((prev) => ({
        ...prev,
        regions: prev.regions.map((r) => (r.id === input.id ? updated : r)),
        syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'regions',
          operation: 'UPDATE',
          recordId: updated.id,
          globalId: updated.id,
          payload: updated,
          userId: ownerUid,
          branchId: updated.branchId,
          nowIso,
        }),
      }));
      pushToast('success', `تم حفظ المنطقة "${updated.name}".`);
      return { ok: true, region: updated };
    } else {
      const duplicate = state.regions.find(
        (r) => r.branchId === branchId && normalizeArabicText(r.name) === normalizeArabicText(cleanName)
      );
      if (duplicate) {
        pushToast('info', `المنطقة "${duplicate.name}" مسجلة مسبقاً في هذا الفرع.`);
        return { ok: true, region: duplicate };
      }
      const created: Region = { ...input, id: makeId('reg'), branchId, name: cleanName };
      setState((prev) => ({
        ...prev,
        regions: [...prev.regions, created],
        syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'regions',
          operation: 'INSERT',
          recordId: created.id,
          globalId: created.id,
          payload: created,
          userId: ownerUid,
          branchId,
          nowIso,
        }),
      }));
      pushToast('success', `تم حفظ المنطقة "${created.name}".`);
      return { ok: true, region: created };
    }
  };

  const deleteRegion = (id: string) => {
    if (!currentUser || currentUser.role === 'junior') return { ok: false, error: 'غير مصرح.' };
    const guard = checkRegionCanDelete(id, state);
    if (!guard.ok) {
      pushToast('error', guard.reason || 'لا يمكن حذف هذه المنطقة.');
      return { ok: false, error: guard.reason };
    }
    const target = state.regions.find((r) => r.id === id);
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    setState((prev) => ({
      ...prev,
      regions: prev.regions.filter((r) => r.id !== id),
      syncOutbox: target
        ? enqueueOutboxEntry(prev.syncOutbox, {
            tableName: 'regions',
            operation: 'DELETE',
            recordId: target.id,
            globalId: target.id,
            payload: { id: target.id },
            userId: ownerUid,
            branchId: target.branchId,
            nowIso,
          })
        : prev.syncOutbox,
    }));
    pushToast('info', 'تم حذف المنطقة.');
    return { ok: true };
  };

  const saveCustomerGroup: StoreContextValue['saveCustomerGroup'] = (input) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const cleanName = input.name.trim();
    if (!cleanName) return { ok: false, error: 'يرجى إدخال اسم مجموعة العملاء.' };
    const branchId = workingBranchId;
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    if (input.id) {
      const existing = state.customerGroups.find((g) => g.id === input.id);
      const updated: CustomerGroup = existing
        ? { ...existing, ...input, id: existing.id, branchId: existing.branchId, name: cleanName }
        : { ...input, id: input.id, branchId, name: cleanName };
      setState((prev) => ({
        ...prev,
        customerGroups: prev.customerGroups.map((g) => (g.id === input.id ? updated : g)),
        syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'customer_groups',
          operation: 'UPDATE',
          recordId: updated.id,
          globalId: updated.id,
          payload: updated,
          userId: ownerUid,
          branchId: updated.branchId,
          nowIso,
        }),
      }));
      pushToast('success', `تم حفظ المجموعة "${updated.name}".`);
      return { ok: true, group: updated };
    } else {
      const duplicate = state.customerGroups.find(
        (g) => g.branchId === branchId && normalizeArabicText(g.name) === normalizeArabicText(cleanName)
      );
      if (duplicate) {
        pushToast('info', `مجموعة العملاء "${duplicate.name}" مسجلة مسبقاً في هذا الفرع.`);
        return { ok: true, group: duplicate };
      }
      const numCfg = getResolvedNumbering(state.settings);
      const brIndex = Math.max(1, state.branches.findIndex((b) => b.id === branchId) + 1);
      const brObj = state.branches.find((b) => b.id === branchId) ?? null;
      const autoCode = generateNextGroupCode({
        branch: brObj,
        branchIndex: brIndex,
        existingGroups: state.customerGroups,
        config: numCfg,
      });
      const created: CustomerGroup = {
        ...input,
        id: makeId('cg'),
        branchId,
        code: input.code?.trim() || autoCode,
        name: cleanName,
      };
      setState((prev) => ({
        ...prev,
        customerGroups: [...prev.customerGroups, created],
        syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'customer_groups',
          operation: 'INSERT',
          recordId: created.id,
          globalId: created.id,
          payload: created,
          userId: ownerUid,
          branchId,
          nowIso,
        }),
      }));
      pushToast('success', `تم حفظ المجموعة "${created.name}".`);
      return { ok: true, group: created };
    }
  };

  const deleteCustomerGroup = (id: string) => {
    if (!currentUser || currentUser.role === 'junior') return { ok: false, error: 'غير مصرح.' };
    const guard = checkCustomerGroupCanDelete(id, state);
    if (!guard.ok) {
      pushToast('error', guard.reason || 'لا يمكن حذف هذه المجموعة.');
      return { ok: false, error: guard.reason };
    }
    const target = state.customerGroups.find((g) => g.id === id);
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    setState((prev) => ({
      ...prev,
      customerGroups: prev.customerGroups.filter((g) => g.id !== id),
      syncOutbox: target
        ? enqueueOutboxEntry(prev.syncOutbox, {
            tableName: 'customer_groups',
            operation: 'DELETE',
            recordId: target.id,
            globalId: target.id,
            payload: { id: target.id },
            userId: ownerUid,
            branchId: target.branchId,
            nowIso,
          })
        : prev.syncOutbox,
    }));
    pushToast('info', 'تم حذف مجموعة العملاء.');
    return { ok: true };
  };

  const importExcelCustomers: StoreContextValue['importExcelCustomers'] = ({
    rows,
    sourceFileName = 'Excel',
    preventDuplicates = true,
  }) => {
    if (!currentUser) {
      return { ok: false, added: 0, createdGroups: [], createdRegions: [], skippedDuplicates: 0, error: 'غير مصرح.' };
    }
    const branchId = currentUser.role === 'admin' ? workingBranchId : currentUser.branchId;
    if (!hasBranchPermission(currentUser, branchId, 'canCreate') || !hasBranchPermission(currentUser, branchId, 'canAddCustomer')) {
      return {
        ok: false,
        added: 0,
        createdGroups: [],
        createdRegions: [],
        skippedDuplicates: 0,
        error: 'لا تملك صلاحية استيراد عملاء جدد في هذا الفرع.',
      };
    }

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const brIndex = Math.max(1, state.branches.findIndex((b) => b.id === branchId) + 1);
    const brObj = state.branches.find((b) => b.id === branchId) ?? null;

    const batch = executeCustomerExcelImportBatch({
      rows,
      branch: brObj,
      branchId,
      branchIndex: brIndex,
      existingCustomers: state.customers,
      existingGroups: state.customerGroups,
      existingRegions: state.regions,
      accounts: state.accounts,
      existingJournalEntries: state.journalEntries || [],
      numberingConfig: getResolvedNumbering(state.settings),
      currencySymbol: state.settings.currencySymbol,
      todayIso,
      nowIso,
      ownerUserId: ownerUid,
      actor: { id: currentUser.id, fullName: currentUser.fullName },
      sourceFileName,
      preventDuplicates,
    });

    if (batch.createdCustomers.length > 0 || batch.createdGroups.length > 0 || batch.createdRegions.length > 0) {
      setState((prev) => {
        let nextOutbox = prev.syncOutbox;
        for (const reg of batch.createdRegions) {
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'regions',
            operation: 'INSERT',
            recordId: reg.id,
            globalId: reg.id,
            payload: reg,
            userId: ownerUid,
            branchId,
            nowIso,
          });
        }
        for (const grp of batch.createdGroups) {
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'customer_groups',
            operation: 'INSERT',
            recordId: grp.id,
            globalId: grp.id,
            payload: grp,
            userId: ownerUid,
            branchId,
            nowIso,
          });
        }
        for (const cus of batch.createdCustomers) {
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'customers',
            operation: 'INSERT',
            recordId: cus.id,
            globalId: cus.globalId || cus.id,
            payload: cus,
            userId: ownerUid,
            branchId,
            nowIso,
          });
        }
        for (const ob of batch.openingBalances) {
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'opening_balances',
            operation: 'INSERT',
            recordId: ob.id,
            globalId: ob.id,
            payload: ob,
            userId: ownerUid,
            branchId,
            nowIso,
          });
        }
        for (const je of batch.journalEntries) {
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'journal_entries',
            operation: 'INSERT',
            recordId: je.id,
            globalId: je.globalId || je.id,
            payload: je,
            userId: ownerUid,
            branchId,
            nowIso,
          });
        }
        return {
          ...prev,
          regions: [...prev.regions, ...batch.createdRegions],
          customerGroups: [...prev.customerGroups, ...batch.createdGroups],
          customers: [...batch.createdCustomers, ...prev.customers],
          openingBalances: [...batch.openingBalances, ...prev.openingBalances],
          journalEntries: [...batch.journalEntries, ...(prev.journalEntries || [])],
          syncOutbox: nextOutbox,
          auditLogs: [
            makeAudit(
              currentUser,
              'create',
              'استيراد عملاء Excel',
              batch.createdCustomers[0]?.id || branchId,
              `${batch.createdCustomers.length} عميل`,
              null,
              `مجموعات مضافة: ${batch.createdGroups.map((g) => g.name).join('، ') || 'لا يوجد'} | مستبعد للتكرار: ${batch.skippedDuplicates}`,
              branchId
            ),
            ...prev.auditLogs,
          ],
        };
      });
    }

    return {
      ok: batch.createdCustomers.length > 0 || batch.skippedDuplicates > 0,
      added: batch.createdCustomers.length,
      createdGroups: batch.createdGroups.map((g) => g.name),
      createdRegions: batch.createdRegions.map((r) => r.name),
      skippedDuplicates: batch.skippedDuplicates,
    };
  };

  const importExcelSuppliers: StoreContextValue['importExcelSuppliers'] = ({
    rows,
    sourceFileName = 'Excel',
    preventDuplicates = true,
  }) => {
    if (!currentUser) {
      return { ok: false, added: 0, skippedDuplicates: 0, error: 'غير مصرح.' };
    }
    const branchId = currentUser.role === 'admin' ? workingBranchId : currentUser.branchId;
    if (!hasBranchPermission(currentUser, branchId, 'canCreate')) {
      return { ok: false, added: 0, skippedDuplicates: 0, error: 'لا تملك صلاحية استيراد الموردين في هذا الفرع.' };
    }
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const brIndex = Math.max(1, state.branches.findIndex((b) => b.id === branchId) + 1);
    const brObj = state.branches.find((b) => b.id === branchId) ?? null;

    const batch = executeSupplierExcelImportBatch({
      rows,
      branch: brObj,
      branchId,
      branchIndex: brIndex,
      existingSuppliers: state.suppliers,
      accounts: state.accounts,
      existingJournalEntries: state.journalEntries || [],
      numberingConfig: getResolvedNumbering(state.settings),
      currencySymbol: state.settings.currencySymbol,
      todayIso,
      nowIso,
      ownerUserId: ownerUid,
      actorName: currentUser.fullName,
      actor: { id: currentUser.id, fullName: currentUser.fullName },
      sourceFileName,
      preventDuplicates,
    });

    if (batch.createdSuppliers.length > 0) {
      setState((prev) => {
        let nextOutbox = prev.syncOutbox;
        for (const sup of batch.createdSuppliers) {
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'suppliers',
            operation: 'INSERT',
            recordId: sup.id,
            globalId: sup.globalId || sup.id,
            payload: sup,
            userId: ownerUid,
            branchId,
            nowIso,
          });
        }
        for (const ob of batch.openingBalances) {
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'opening_balances',
            operation: 'INSERT',
            recordId: ob.id,
            globalId: ob.id,
            payload: ob,
            userId: ownerUid,
            branchId,
            nowIso,
          });
        }
        for (const je of batch.journalEntries) {
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'journal_entries',
            operation: 'INSERT',
            recordId: je.id,
            globalId: je.globalId || je.id,
            payload: je,
            userId: ownerUid,
            branchId,
            nowIso,
          });
        }
        return {
          ...prev,
          suppliers: [...batch.createdSuppliers, ...prev.suppliers],
          openingBalances: [...batch.openingBalances, ...prev.openingBalances],
          journalEntries: [...batch.journalEntries, ...(prev.journalEntries || [])],
          syncOutbox: nextOutbox,
          auditLogs: [
            makeAudit(
              currentUser,
              'create',
              'استيراد موردين Excel',
              batch.createdSuppliers[0]?.id || branchId,
              `${batch.createdSuppliers.length} مورد`,
              null,
              `قيود افتتاحية: ${batch.journalEntries.length} | مستبعد للتكرار: ${batch.skippedDuplicates}`,
              branchId
            ),
            ...prev.auditLogs,
          ],
        };
      });
    }

    return {
      ok: batch.createdSuppliers.length > 0 || batch.skippedDuplicates > 0,
      added: batch.createdSuppliers.length,
      skippedDuplicates: batch.skippedDuplicates,
    };
  };

  const importExcelItems: StoreContextValue['importExcelItems'] = ({
    rows,
    targetWarehouseId,
    sourceFileName = 'Excel',
    preventDuplicates = true,
  }) => {
    if (!currentUser) {
      return { ok: false, added: 0, addedGroups: [], addedUnits: [], skippedDuplicates: 0, error: 'غير مصرح.' };
    }
    const branchId = currentUser.role === 'admin' ? workingBranchId : currentUser.branchId;
    if (!hasBranchPermission(currentUser, branchId, 'canManageItems')) {
      return {
        ok: false,
        added: 0,
        addedGroups: [],
        addedUnits: [],
        skippedDuplicates: 0,
        error: 'ليست لديك صلاحية استيراد الأصناف في هذا الفرع.',
      };
    }
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const targetWhName = state.warehouses.find((w) => w.id === targetWarehouseId)?.name;

    const batch = executeItemExcelImportBatch({
      rows,
      branchId,
      targetWarehouseId,
      targetWarehouseName: targetWhName,
      existingItems: state.items,
      existingGroups: state.settings.customItemGroups ?? [],
      existingUnits: state.settings.customUnits ?? [],
      accounts: state.accounts,
      existingJournalEntries: state.journalEntries || [],
      actor: { id: currentUser.id, fullName: currentUser.fullName },
      actorName: currentUser.fullName,
      todayIso,
      sourceFileName,
      nowIso,
      ownerUserId: ownerUid,
      preventDuplicates,
    });

    if (batch.createdItems.length > 0) {
      setState((prev) => {
        let nextOutbox = prev.syncOutbox;
        for (const itm of batch.createdItems) {
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'inventory_items',
            operation: 'INSERT',
            recordId: itm.id,
            globalId: itm.globalId || itm.id,
            payload: itm,
            userId: ownerUid,
            branchId,
            nowIso,
          });
        }
        for (const led of batch.productLedgerEntries) {
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'product_ledger',
            operation: 'INSERT',
            recordId: led.id,
            globalId: led.globalId || led.id,
            payload: led,
            userId: ownerUid,
            branchId,
            nowIso,
          });
        }
        for (const ob of batch.openingBalances) {
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'opening_balances',
            operation: 'INSERT',
            recordId: ob.id,
            globalId: ob.id,
            payload: ob,
            userId: ownerUid,
            branchId,
            nowIso,
          });
        }
        for (const je of batch.journalEntries) {
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'journal_entries',
            operation: 'INSERT',
            recordId: je.id,
            globalId: je.globalId || je.id,
            payload: je,
            userId: ownerUid,
            branchId,
            nowIso,
          });
        }
        const nextUnits = Array.from(new Set([...(prev.settings.customUnits ?? []), ...batch.addedUnits]));
        const nextGroups = Array.from(new Set([...(prev.settings.customItemGroups ?? []), ...batch.addedGroups]));
        return {
          ...prev,
          items: [...batch.createdItems, ...prev.items],
          productLedger: [...batch.productLedgerEntries, ...(prev.productLedger || [])],
          openingBalances: [...batch.openingBalances, ...prev.openingBalances],
          journalEntries: [...batch.journalEntries, ...(prev.journalEntries || [])],
          settings: {
            ...prev.settings,
            customUnits: nextUnits,
            customItemGroups: nextGroups,
          },
          syncOutbox: nextOutbox,
          auditLogs: [
            makeAudit(
              currentUser,
              'create',
              'استيراد أصناف Excel',
              batch.createdItems[0]?.id || branchId,
              `${batch.createdItems.length} صنف`,
              null,
              `قيود افتتاحية: ${batch.journalEntries.length} | حركات مخزون: ${batch.productLedgerEntries.length} | مستبعد للتكرار: ${batch.skippedDuplicates}`,
              branchId
            ),
            ...prev.auditLogs,
          ],
        };
      });
    }

    return {
      ok: batch.createdItems.length > 0 || batch.skippedDuplicates > 0,
      added: batch.createdItems.length,
      addedGroups: batch.addedGroups,
      addedUnits: batch.addedUnits,
      skippedDuplicates: batch.skippedDuplicates,
    };
  };

  const executeYearEndClosing: StoreContextValue['executeYearEndClosing'] = ({
    closingDate,
    branchId,
    notes,
  }) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'إقفال السنة المالية متاح لمدير النظام فقط.' };
    }
    const built = buildYearEndClosingJournalEntry({
      state: stateRef.current,
      closingDate,
      branchId,
      actor: { id: currentUser.id, fullName: currentUser.fullName },
      ownerUserId: resolveOwnerUserId(stateRef.current),
      notes,
    });
    if (!built.ok) {
      return { ok: false, error: built.error };
    }
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(stateRef.current);
    setState((prev) => {
      const nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'journal_entries',
        operation: 'INSERT',
        recordId: built.entry.id,
        globalId: built.entry.globalId || built.entry.id,
        payload: built.entry,
        userId: ownerUid,
        branchId,
        nowIso,
      });
      const nextAccounts = applyJournalEntryToAccounts(prev.accounts, built.entry);
      const nextBranchLocks = { ...(prev.settings.branchLockedDates || {}) };
      if (branchId && branchId !== 'all') {
        const curLock = nextBranchLocks[branchId];
        if (!curLock || closingDate > curLock) {
          nextBranchLocks[branchId] = closingDate;
        }
      }
      return {
        ...prev,
        accounts: nextAccounts,
        journalEntries: [built.entry, ...(prev.journalEntries || [])],
        settings: {
          ...prev.settings,
          branchLockedDates: nextBranchLocks,
        },
        syncOutbox: nextOutbox,
        auditLogs: [
          makeAudit(
            currentUser,
            'update',
            'إقفال السنة المالية',
            built.entry.id,
            built.entry.referenceNumber || `CLS-${closingDate.slice(0, 4)}`,
            `إيرادات: ${built.preview.totalRevenue} | مصروفات: ${built.preview.totalExpense}`,
            `تم ترحيل صافي الربح/الخسارة (${built.preview.netIncome}) للأرباح المبقاة (acc-302) مع الإبقاء الكامل على أرصدة العملاء والموردين والصناديق والأصول.`,
            branchId
          ),
          ...prev.auditLogs,
        ],
      };
    });
    pushToast(
      'success',
      `تم تنفيذ قيد إقفال السنة المالية (${built.entry.referenceNumber}) بنجاح دون المساس بأي حساب عميل أو مورد أو صندوق أو أصل.`
    );
    return { ok: true, entry: built.entry, netIncome: built.preview.netIncome };
  };

  // --- Accounting CRUD (with bidirectional COA <-> Employee Sync) ---
  const saveAccount: StoreContextValue['saveAccount'] = (input) => {
    if (!currentUser || !hasPermission(currentUser, 'canManageAccounts')) {
      return { ok: false, error: 'لا تملك صلاحية تعديل شجرة الحسابات.' };
    }
    const writeGuard = ensureWriteAllowed(undefined, input.branchId || workingBranchId);
    if (!writeGuard.ok) return { ok: false, error: writeGuard.error };
    const guard = validateAccountSaveGuard({
      id: input.id,
      code: input.code,
      name: input.name,
      category: input.category,
      parentId: input.parentId,
      branchId: input.branchId,
      linkAsEmployee: input.linkAsEmployee === true,
      accounts: state.accounts,
    });
    if (!guard.ok) return { ok: false, error: guard.error };

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);

    const canLinkEmployee = isEmployeeLinkingAllowedForParent(
      input.parentId,
      guard.resolvedCategory,
      state.accounts
    );
    const shouldSyncEmployee = input.linkAsEmployee === true && canLinkEmployee;

    if (input.id) {
      const old = state.accounts.find((a) => a.id === input.id);
      if (!old) return { ok: false, error: 'الحساب غير موجود.' };
      const updatedAcc: Account = {
        ...old,
        code: input.code.trim(),
        name: input.name.trim(),
        category: guard.resolvedCategory,
        parentId: input.parentId,
        branchId: input.branchId,
        balance: input.balance,
        isActive: input.isActive !== undefined ? input.isActive : old.isActive ?? true,
      };
      let updatedEmp: EmployeeRecord | undefined;
      setState((prev) => {
        let nextEmployees = prev.employees;
        let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'accounts',
          operation: 'UPDATE',
          recordId: updatedAcc.id,
          globalId: updatedAcc.id,
          payload: updatedAcc,
          userId: ownerUid,
          branchId: updatedAcc.branchId || workingBranchId,
          nowIso,
        });
        if (old.linkedEmployeeId) {
          nextEmployees = prev.employees.map((e) => {
            if (e.id !== old.linkedEmployeeId) return e;
            updatedEmp = stampSyncMetadata(
              {
                ...e,
                fullName: updatedAcc.name,
                jobTitle: input.employeeJobTitle?.trim() || e.jobTitle,
                phone: input.employeePhone?.trim() ?? e.phone,
                baseSalary:
                  input.employeeBaseSalary !== undefined ? roundMoney(input.employeeBaseSalary) : e.baseSalary,
                dailyExpenseAllowance:
                  input.employeeDailyAllowance !== undefined
                    ? roundMoney(input.employeeDailyAllowance)
                    : e.dailyExpenseAllowance,
                accountId: updatedAcc.id,
              },
              { userId: ownerUid, branchId: e.branchId, syncFlag: 0, nowIso }
            );
            return updatedEmp;
          });
          if (updatedEmp) {
            nextOutbox = enqueueOutboxEntry(nextOutbox, {
              tableName: 'employees',
              operation: 'UPDATE',
              recordId: updatedEmp.id,
              globalId: updatedEmp.globalId || updatedEmp.id,
              payload: updatedEmp,
              userId: ownerUid,
              branchId: updatedEmp.branchId,
              nowIso,
            });
          }
        }
        return {
          ...prev,
          accounts: prev.accounts.map((a) => (a.id === input.id ? updatedAcc : a)),
          employees: nextEmployees,
          syncOutbox: nextOutbox,
          auditLogs: [
            makeAudit(
              currentUser,
              'update',
              'حساب مالي',
              old.id,
              updatedAcc.name,
              `${old.code} - ${old.name}`,
              `${updatedAcc.code} - ${updatedAcc.name}`,
              updatedAcc.branchId
            ),
            ...prev.auditLogs,
          ],
        };
      });
      pushToast('success', `تم تحديث الحساب "${updatedAcc.name}".`);
      return { ok: true, account: updatedAcc, employee: updatedEmp };
    } else {
      const accId = makeId('acc');
      const empBranchId = input.branchId || workingBranchId;
      let createdEmployee: EmployeeRecord | undefined;
      if (shouldSyncEmployee) {
        const existingInBranch = state.employees.filter((e) => e.branchId === empBranchId);
        const maxNum = existingInBranch.reduce((mx, e) => {
          const n = parseInt(String(e.employeeNumber || e.code || '').replace(/[^\d]/g, ''), 10);
          return Number.isFinite(n) && n > mx ? n : mx;
        }, 0);
        const nextEmpNo = String(maxNum + 1);
        createdEmployee = stampSyncMetadata(
          {
            id: makeId('emp'),
            branchId: empBranchId,
            code: nextEmpNo,
            employeeNumber: nextEmpNo,
            accountId: accId,
            fullName: input.name.trim(),
            jobTitle: input.employeeJobTitle?.trim() || 'موظف',
            phone: input.employeePhone?.trim() || '',
            baseSalary: roundMoney(Number(input.employeeBaseSalary) || 0),
            allowances: 0,
            deductions: 0,
            dailyExpenseAllowance: roundMoney(Number(input.employeeDailyAllowance) || 0),
            isActive: true,
            createdAt: nowIso,
          },
          { userId: ownerUid, branchId: empBranchId, syncFlag: 0, nowIso }
        );
      }

      const created: Account = {
        id: accId,
        code: input.code.trim(),
        name: input.name.trim(),
        category: guard.resolvedCategory,
        parentId: input.parentId,
        branchId: input.branchId,
        balance: input.balance,
        isSystem: input.isSystem,
        isActive: input.isActive !== false,
        linkedEmployeeId: createdEmployee?.id,
      };
      setState((prev) => {
        let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'accounts',
          operation: 'INSERT',
          recordId: created.id,
          globalId: created.id,
          payload: created,
          userId: ownerUid,
          branchId: created.branchId || workingBranchId,
          nowIso,
        });
        if (createdEmployee) {
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'employees',
            operation: 'INSERT',
            recordId: createdEmployee.id,
            globalId: createdEmployee.globalId!,
            payload: createdEmployee,
            userId: ownerUid,
            branchId: createdEmployee.branchId,
            nowIso,
          });
        }
        return {
          ...prev,
          accounts: [...prev.accounts, created],
          employees: createdEmployee ? [...prev.employees, createdEmployee] : prev.employees,
          syncOutbox: nextOutbox,
          auditLogs: [
            makeAudit(
              currentUser,
              'create',
              createdEmployee ? 'حساب مالي + موظف' : 'حساب مالي',
              created.id,
              created.name,
              null,
              `${created.code} (${created.branchId ? 'خاص بفرع' : 'عام'})`,
              created.branchId
            ),
            ...prev.auditLogs,
          ],
        };
      });
      pushToast(
        'success',
        createdEmployee
          ? `تم إضافة الحساب "${created.name}" وإدراجه تلقائياً في شؤون الموظفين برقم ${createdEmployee.employeeNumber}.`
          : `تم حفظ الحساب "${created.name}".`
      );
      return { ok: true, account: created, employee: createdEmployee };
    }
  };

  const deleteAccount = (id: string) => {
    if (!currentUser || currentUser.role !== 'admin') return { ok: false, error: 'الحذف متاح لمدير النظام فقط.' };
    const acc = state.accounts.find((a) => a.id === id);
    if (!acc) return { ok: false, error: 'الحساب غير موجود.' };
    const delCheck = checkAccountCanDelete(id, state);
    if (!delCheck.ok) {
      return { ok: false, error: delCheck.reason || 'لا يمكن حذف هذا الحساب.' };
    }
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    setState((prev) => ({
      ...prev,
      accounts: prev.accounts.filter((a) => a.id !== id),
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'accounts',
        operation: 'DELETE',
        recordId: acc.id,
        globalId: acc.id,
        payload: { id: acc.id },
        userId: ownerUid,
        branchId: acc.branchId || workingBranchId,
        nowIso,
      }),
      auditLogs: [
        makeAudit(currentUser, 'delete', 'حساب مالي', acc.id, acc.name, acc.code, 'محذوف', acc.branchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('info', `تم حذف الحساب "${acc.name}".`);
    return { ok: true };
  };

  const archiveAccount: StoreContextValue['archiveAccount'] = (id, isActive) => {
    if (!currentUser || !hasPermission(currentUser, 'canManageAccounts')) {
      return { ok: false, error: 'لا تملك صلاحية تعديل حالة الحساب.' };
    }
    const acc = state.accounts.find((a) => a.id === id);
    if (!acc) return { ok: false, error: 'الحساب غير موجود.' };
    if (acc.isSystem && !isActive) {
      return { ok: false, error: 'لا يمكن تعطيل حساب نظامي أساسي.' };
    }
    const updatedAcc: Account = { ...acc, isActive };
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    setState((prev) => ({
      ...prev,
      accounts: prev.accounts.map((a) => (a.id === id ? updatedAcc : a)),
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'accounts',
        operation: 'UPDATE',
        recordId: updatedAcc.id,
        globalId: updatedAcc.id,
        payload: updatedAcc,
        userId: ownerUid,
        branchId: updatedAcc.branchId || workingBranchId,
        nowIso,
      }),
      auditLogs: [
        makeAudit(
          currentUser,
          'update',
          isActive ? 'تفعيل حساب مالي' : 'أرشفة حساب مالي',
          acc.id,
          acc.name,
          acc.isActive === false ? 'مؤرشف/معطل' : 'نشط',
          isActive ? 'نشط' : 'مؤرشف/معطل',
          acc.branchId
        ),
        ...prev.auditLogs,
      ],
    }));
    pushToast('info', isActive ? `تم إعادة تفعيل الحساب "${acc.name}".` : `تم أرشفة الحساب "${acc.name}".`);
    return { ok: true };
  };

  const saveCashbox: StoreContextValue['saveCashbox'] = (input) => {
    if (!currentUser || !hasPermission(currentUser, 'canManageCashboxes')) {
      return { ok: false, error: 'لا تملك صلاحية إدارة الصناديق.' };
    }
    const writeGuard = ensureWriteAllowed(undefined, workingBranchId);
    if (!writeGuard.ok) return { ok: false, error: writeGuard.error };
    if (!input.name.trim()) return { ok: false, error: 'يرجى إدخال اسم الصندوق.' };
    const branchId = input.branchId || workingBranchId;
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const tenantId = resolveTenantId(state);
    if (input.id) {
      const oldCb = state.cashboxes.find((c) => c.id === input.id);
      if (!oldCb) return { ok: false, error: 'الصندوق غير موجود.' };
      const targetBranchId = input.branchId || oldCb.branchId;
      const updatedCb = stampSyncMetadata(
        {
          ...oldCb,
          ...input,
          id: oldCb.id,
          branchId: targetBranchId,
          tenantId,
          name: input.name.trim(),
          kind: input.kind ?? oldCb.kind ?? 'cash',
          currency: input.currency ?? oldCb.currency,
          assignedUserIds: Array.isArray(input.assignedUserIds)
            ? input.assignedUserIds
            : oldCb.assignedUserIds,
        },
        { userId: ownerUid, branchId: targetBranchId, syncFlag: 0, nowIso }
      );
      setState((prev) => {
        let nextAccounts = prev.accounts;
        let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'cashboxes',
          operation: 'UPDATE',
          recordId: updatedCb.id,
          globalId: updatedCb.globalId!,
          payload: updatedCb,
          userId: ownerUid,
          branchId: updatedCb.branchId,
          nowIso,
        });
        if (oldCb.accountId && oldCb.name !== updatedCb.name) {
          let touchedAcc: Account | undefined;
          nextAccounts = prev.accounts.map((a) => {
            if (a.id !== oldCb.accountId) return a;
            touchedAcc = { ...a, name: updatedCb.name };
            return touchedAcc;
          });
          if (touchedAcc) {
            nextOutbox = enqueueOutboxEntry(nextOutbox, {
              tableName: 'accounts',
              operation: 'UPDATE',
              recordId: touchedAcc.id,
              globalId: touchedAcc.id,
              payload: touchedAcc,
              userId: ownerUid,
              branchId: updatedCb.branchId,
              nowIso,
            });
          }
        }
        return {
          ...prev,
          cashboxes: prev.cashboxes.map((cb) => (cb.id === input.id ? updatedCb : cb)),
          accounts: nextAccounts,
          syncOutbox: nextOutbox,
          auditLogs: [
            makeAudit(
              currentUser,
              'update',
              'تعديل صندوق',
              updatedCb.id,
              updatedCb.name,
              `${oldCb.name} | الرصيد: ${oldCb.balance}`,
              `${updatedCb.name} | الرصيد: ${updatedCb.balance}`,
              updatedCb.branchId
            ),
            ...prev.auditLogs,
          ],
        };
      });
    } else {
      const cbId = makeId('cb');
      const createdDraft: Cashbox = stampSyncMetadata(
        {
          ...input,
          id: cbId,
          tenantId,
          branchId,
          name: input.name.trim(),
          kind: input.kind || 'cash',
          currency: input.currency,
          assignedUserIds: Array.isArray(input.assignedUserIds) ? input.assignedUserIds : undefined,
          balance: roundMoney(input.openingBalance),
          createdAt: nowIso,
        },
        { userId: ownerUid, branchId, syncFlag: 0, nowIso }
      );
      const childAcc = buildChildAccountForCashbox({ cashbox: createdDraft, accounts: state.accounts });
      const created: Cashbox = { ...createdDraft, accountId: childAcc.id };
      setState((prev) => {
        let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'cashboxes',
          operation: 'INSERT',
          recordId: created.id,
          globalId: created.globalId!,
          payload: created,
          userId: ownerUid,
          branchId,
          nowIso,
        });
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'accounts',
          operation: 'INSERT',
          recordId: childAcc.id,
          globalId: childAcc.id,
          payload: childAcc,
          userId: ownerUid,
          branchId,
          nowIso,
        });
        return {
          ...prev,
          cashboxes: [...prev.cashboxes, created],
          accounts: [...prev.accounts, childAcc],
          syncOutbox: nextOutbox,
          auditLogs: [
            makeAudit(
              currentUser,
              'create',
              'صندوق',
              created.id,
              created.name,
              null,
              `رصيد افتتاحي: ${created.openingBalance} | حساب شجرة: ${childAcc.code}`,
              branchId
            ),
            ...prev.auditLogs,
          ],
        };
      });
    }
    pushToast('success', `تم حفظ الصندوق "${input.name}" وربطه تلقائياً بشجرة الحسابات.`);
    return { ok: true };
  };

  const setBranchDefaults: StoreContextValue['setBranchDefaults'] = (branchId, defaults) => {
    if (!currentUser || (!hasPermission(currentUser, 'canManageCashboxes') && currentUser.role !== 'admin')) {
      return { ok: false, error: 'لا تملك صلاحية تعديل الإعدادات الافتراضية للفرع.' };
    }
    const targetBr = state.branches.find((b) => b.id === branchId);
    if (!targetBr) return { ok: false, error: 'الفرع غير موجود.' };
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const updatedBr: Branch = stampSyncMetadata(
      {
        ...targetBr,
        defaultCashboxId: defaults.defaultCashboxId || undefined,
        defaultWarehouseId: defaults.defaultWarehouseId || undefined,
      },
      { userId: ownerUid, branchId: targetBr.id, syncFlag: 0, nowIso }
    );
    setState((prev) => ({
      ...prev,
      branches: prev.branches.map((b) => (b.id === branchId ? updatedBr : b)),
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'branches',
        operation: 'UPDATE',
        recordId: updatedBr.id,
        globalId: updatedBr.globalId || updatedBr.id,
        payload: updatedBr,
        userId: ownerUid,
        branchId: updatedBr.id,
        nowIso,
      }),
      auditLogs: [
        makeAudit(
          currentUser,
          'update',
          'ربط افتراضيات الفرع',
          updatedBr.id,
          updatedBr.name,
          `صندوق: ${targetBr.defaultCashboxId || '-'} | مخزن: ${targetBr.defaultWarehouseId || '-'}`,
          `صندوق: ${updatedBr.defaultCashboxId || '-'} | مخزن: ${updatedBr.defaultWarehouseId || '-'}`,
          updatedBr.id
        ),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', `تم حفظ الصندوق والمخزن الافتراضيين للفرع "${targetBr.name}".`);
    return { ok: true };
  };

  const updateUserResourceLinks: StoreContextValue['updateUserResourceLinks'] = (userId, links) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'ربط المستخدمين بالصناديق والمخازن متاح للمدير العام فقط.' };
    }
    const targetUser = state.users.find((u) => u.id === userId);
    if (!targetUser) return { ok: false, error: 'المستخدم غير موجود.' };
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const allowedCashboxIds = links.allowedCashboxIds ?? [];
    const allowedWarehouseIds = links.allowedWarehouseIds ?? [];
    const defaultCashboxId =
      links.defaultCashboxId && (allowedCashboxIds.length === 0 || allowedCashboxIds.includes(links.defaultCashboxId))
        ? links.defaultCashboxId
        : undefined;
    const defaultWarehouseId =
      links.defaultWarehouseId && (allowedWarehouseIds.length === 0 || allowedWarehouseIds.includes(links.defaultWarehouseId))
        ? links.defaultWarehouseId
        : undefined;

    const updatedUser: UserAccount = stampSyncMetadata(
      {
        ...targetUser,
        allowedCashboxIds: allowedCashboxIds.length > 0 ? allowedCashboxIds : undefined,
        allowedWarehouseIds: allowedWarehouseIds.length > 0 ? allowedWarehouseIds : undefined,
        defaultCashboxId,
        defaultWarehouseId,
      },
      { userId: ownerUid, branchId: targetUser.branchId, syncFlag: 0, nowIso }
    );

    setState((prev) => {
      let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'users',
        operation: 'UPDATE',
        recordId: updatedUser.id,
        globalId: updatedUser.globalId || updatedUser.id,
        payload: updatedUser,
        userId: ownerUid,
        branchId: updatedUser.branchId,
        nowIso,
      });

      // Keep cashbox.assignedUserIds consistent bidirectionally ONLY when restricting or removing explicit assignment
      const nextCashboxes = prev.cashboxes.map((cb) => {
        const currentAssigned = Array.isArray(cb.assignedUserIds) ? cb.assignedUserIds : [];
        const hasUser = currentAssigned.includes(userId);
        const shouldHave = allowedCashboxIds.includes(cb.id);
        if (currentAssigned.length > 0 && hasUser && !shouldHave) {
          const patched = stampSyncMetadata(
            { ...cb, assignedUserIds: currentAssigned.filter((id) => id !== userId) },
            { userId: ownerUid, branchId: cb.branchId, syncFlag: 0, nowIso }
          );
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'cashboxes',
            operation: 'UPDATE',
            recordId: patched.id,
            globalId: patched.globalId || patched.id,
            payload: patched,
            userId: ownerUid,
            branchId: patched.branchId,
            nowIso,
          });
          return patched;
        }
        return cb;
      });

      const nextWarehouses = prev.warehouses.map((wh) => {
        const currentAssigned = Array.isArray(wh.assignedUserIds) ? wh.assignedUserIds : [];
        const hasUser = currentAssigned.includes(userId);
        const shouldHave = allowedWarehouseIds.includes(wh.id);
        if (currentAssigned.length > 0 && hasUser && !shouldHave) {
          const patched = stampSyncMetadata(
            { ...wh, assignedUserIds: currentAssigned.filter((id) => id !== userId) },
            { userId: ownerUid, branchId: wh.branchId, syncFlag: 0, nowIso }
          );
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'warehouses',
            operation: 'UPDATE',
            recordId: patched.id,
            globalId: patched.globalId || patched.id,
            payload: patched,
            userId: ownerUid,
            branchId: patched.branchId,
            nowIso,
          });
          return patched;
        }
        return wh;
      });

      return {
        ...prev,
        users: prev.users.map((u) => (u.id === userId ? updatedUser : u)),
        cashboxes: nextCashboxes,
        warehouses: nextWarehouses,
        syncOutbox: nextOutbox,
        auditLogs: [
          makeAudit(
            currentUser,
            'update',
            'ربط المستخدم بالموارد',
            updatedUser.id,
            updatedUser.fullName,
            null,
            `صناديق مسموحة: ${allowedCashboxIds.length || 'الكل'} | مخازن مسموحة: ${allowedWarehouseIds.length || 'الكل'}`,
            updatedUser.branchId
          ),
          ...prev.auditLogs,
        ],
      };
    });
    pushToast('success', `تم حفظ ربط الصناديق والمخازن للمستخدم "${targetUser.fullName}".`);
    return { ok: true };
  };

  const saveBudget: StoreContextValue['saveBudget'] = (input) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    if (!input.accountId) return { ok: false, error: 'يرجى اختيار الحساب أولاً.' };
    if (input.plannedAmount <= 0) return { ok: false, error: 'يرجى إدخال مبلغ ميزانية صحيح.' };
    const resolvedBranchId =
      !input.branchId || input.branchId === 'all'
        ? state.branches[0]?.id || 'br-main'
        : input.branchId;
    const ownerUid = resolveOwnerUserId(state);
    const nowIso = getTrustedIsoTimestamp();
    if (input.id) {
      setState((prev) => ({
        ...prev,
        budgets: prev.budgets.map((b) =>
          b.id === input.id
            ? stampSyncMetadata(
                { ...b, ...input, id: b.id, branchId: resolvedBranchId },
                { userId: ownerUid, branchId: resolvedBranchId, nowIso }
              )
            : b
        ),
      }));
    } else {
      const created: Budget = stampSyncMetadata(
        { ...input, id: makeId('bdg'), branchId: resolvedBranchId },
        { userId: ownerUid, branchId: resolvedBranchId, nowIso }
      );
      setState((prev) => ({
        ...prev,
        budgets: [...prev.budgets, created],
        auditLogs: [
          makeAudit(currentUser, 'create', 'ميزانية تقديرية', created.id, `${created.fiscalYear}`, null, `المخطط: ${created.plannedAmount}`, created.branchId),
          ...prev.auditLogs,
        ],
      }));
    }
    pushToast('success', 'تم حفظ الميزانية التقديرية.');
    return { ok: true };
  };

  const deleteBudget = (id: string) => {
    if (!currentUser || currentUser.role === 'junior') return { ok: false, error: 'غير مصرح.' };
    setState((prev) => ({ ...prev, budgets: prev.budgets.filter((b) => b.id !== id) }));
    pushToast('info', 'تم حذف الميزانية.');
    return { ok: true };
  };

  // --- Admin CRUD ---
  const saveBranch: StoreContextValue['saveBranch'] = (input) => {
    if (!currentUser || currentUser.role !== 'admin') return { ok: false, error: 'للمدير العام فقط.' };
    if (!input.name.trim()) return { ok: false, error: 'يرجى إدخال اسم الفرع.' };
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const tenantId = resolveTenantId(state);

    if (input.id) {
      const oldBr = state.branches.find((b) => b.id === input.id);
      if (!oldBr) return { ok: false, error: 'الفرع غير موجود.' };
      const prefix = input.branchPrefix?.trim() || oldBr.branchPrefix || `B${Math.max(1, state.branches.findIndex((b) => b.id === oldBr.id) + 1)}`;
      const joinKey = normalizeBranchJoinKey(input.branchJoinKey || '') || oldBr.branchJoinKey || generateBranchJoinKey(prefix);
      const updatedBr: Branch = stampSyncMetadata(
        {
          ...oldBr,
          ...input,
          id: oldBr.id,
          tenantId,
          branchPrefix: prefix,
          branchJoinKey: joinKey,
        },
        { userId: ownerUid, branchId: oldBr.id, syncFlag: 0, nowIso }
      );
      setState((prev) => {
        const demotedBranches: Branch[] = [];
        const nextBranches = prev.branches.map((b) => {
          if (b.id === input.id) return updatedBr;
          if (updatedBr.isMain && b.isMain) {
            const demoted: Branch = { ...b, isMain: false, syncFlag: 0, updatedAt: nowIso };
            demotedBranches.push(demoted);
            return demoted;
          }
          return b;
        });
        let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'branches',
          operation: 'UPDATE',
          recordId: updatedBr.id,
          globalId: updatedBr.globalId!,
          payload: updatedBr,
          userId: ownerUid,
          branchId: updatedBr.id,
          nowIso,
        });
        for (const db of demotedBranches) {
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'branches',
            operation: 'UPDATE',
            recordId: db.id,
            globalId: db.globalId || db.id,
            payload: db,
            userId: ownerUid,
            branchId: db.id,
            nowIso,
          });
        }
        return {
          ...prev,
          branches: nextBranches,
          syncOutbox: nextOutbox,
        };
      });
      pushToast('success', `تم تحديث بيانات الفرع "${input.name}".`);
      return { ok: true, branch: updatedBr };
    } else {
      const matchedSub = state.subscriptions.find(
        (s) =>
          (s.tenantId && s.tenantId === tenantId) ||
          s.officeName.trim() === state.settings.companyName.trim()
      );
      if (matchedSub) {
        const subCheck = evaluateSubscriptionAccess(
          matchedSub,
          todayIso,
          state.branches.length + 1
        );
        if (!subCheck.ok) {
          return { ok: false, error: subCheck.error || 'اشتراك الشركة غير مفعل.' };
        }
      }
      const branchId = makeId('br');
      const numCfg = getResolvedNumbering(state.settings);
      const nextBr = generateNextBranchCode(state.branches, numCfg);
      const autoMeta = generateBranchPrefixAndRange(state.branches);
      const branchPrefix = input.branchPrefix?.trim() || autoMeta.branchPrefix;
      const docNumberRangeStart = input.docNumberRangeStart ?? autoMeta.docNumberRangeStart;
      const docNumberRangeEnd = input.docNumberRangeEnd ?? autoMeta.docNumberRangeEnd;
      const branchJoinKey =
        normalizeBranchJoinKey(input.branchJoinKey || '') || generateBranchJoinKey(branchPrefix);

      const created: Branch = stampSyncMetadata(
        {
          ...input,
          id: branchId,
          tenantId,
          code: input.code.trim() || nextBr.code,
          numericCode: input.numericCode?.trim() || nextBr.numericCode,
          branchPrefix,
          branchJoinKey,
          docNumberRangeStart,
          docNumberRangeEnd,
          name: input.name.trim(),
          createdAt: nowIso,
        },
        { userId: ownerUid, branchId, nowIso }
      );
      // Branch is created cleanly WITHOUT auto-creating a default warehouse or cashbox.
      // Admin explicitly creates & links warehouses, cashboxes, users, and employees.
      setState((prev) => {
        const outbox = enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'branches',
          operation: 'INSERT',
          recordId: created.id,
          globalId: created.globalId!,
          payload: created,
          userId: ownerUid,
          branchId: created.id,
          nowIso,
        });
        return {
          ...prev,
          branches: created.isMain
            ? [...prev.branches.map((b) => (b.isMain ? { ...b, isMain: false } : b)), created]
            : [...prev.branches, created],
          syncOutbox: outbox,
          auditLogs: [
            makeAudit(
              currentUser,
              'create',
              'فرع جديد',
              created.id,
              created.name,
              null,
              'فرع مستقل — يرجى إنشاء وربط المخازن والصناديق يدوياً',
              created.id
            ),
            ...prev.auditLogs,
          ],
        };
      });
      if (connectivity.isOnline) {
        window.setTimeout(() => {
          void runCloudSyncNow(true);
        }, 120);
      }
      pushToast(
        'success',
        `تم إنشاء الفرع "${created.name}". يمكنك الآن إنشاء وربط المخازن والصناديق والموظفين به يدوياً.`
      );
      return { ok: true, branch: created };
    }
  };

  const deleteBranch: StoreContextValue['deleteBranch'] = (branchId) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'حذف الفروع متاح للمدير العام فقط.' };
    }
    const target = state.branches.find((b) => b.id === branchId);
    if (!target) return { ok: false, error: 'الفرع غير موجود.' };
    if (target.isMain || state.branches.length <= 1) {
      return { ok: false, error: 'لا يمكن حذف الفرع الرئيسي الوحيد.' };
    }
    const hasTransactions =
      state.invoices.some((i) => i.branchId === branchId) ||
      state.vouchers.some((v) => v.branchId === branchId) ||
      state.stockTransfers.some((t) => t.fromBranchId === branchId || t.toBranchId === branchId);
    if (hasTransactions) {
      return {
        ok: false,
        error: 'الفرع مرتبط بفواتير أو سندات أو تحويلات — يمكنك إيقاف تفعيله من التعديل بدلاً من حذفه.',
      };
    }

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);

    setState((prev) => {
      const removedWh = prev.warehouses.filter((w) => w.branchId === branchId);
      const removedCb = prev.cashboxes.filter((c) => c.branchId === branchId);
      let outbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'branches',
        operation: 'DELETE',
        recordId: target.id,
        globalId: target.globalId || target.id,
        payload: target,
        userId: ownerUid,
        branchId: target.id,
        nowIso,
      });
      for (const wh of removedWh) {
        if (wh.globalId) {
          outbox = enqueueOutboxEntry(outbox, {
            tableName: 'warehouses',
            operation: 'DELETE',
            recordId: wh.id,
            globalId: wh.globalId,
            payload: wh,
            userId: ownerUid,
            branchId,
            nowIso,
          });
        }
      }
      for (const cb of removedCb) {
        if (cb.globalId) {
          outbox = enqueueOutboxEntry(outbox, {
            tableName: 'cashboxes',
            operation: 'DELETE',
            recordId: cb.id,
            globalId: cb.globalId,
            payload: cb,
            userId: ownerUid,
            branchId,
            nowIso,
          });
        }
      }
      return {
        ...prev,
        branches: prev.branches.filter((b) => b.id !== branchId),
        warehouses: prev.warehouses.filter((w) => w.branchId !== branchId),
        cashboxes: prev.cashboxes.filter((c) => c.branchId !== branchId),
        regions: prev.regions.filter((r) => r.branchId !== branchId),
        customerGroups: prev.customerGroups.filter((g) => g.branchId !== branchId),
        syncOutbox: outbox,
        auditLogs: [
          makeAudit(currentUser, 'delete', 'فرع', target.id, target.name, target.name, 'حذف فرع غير مرتبط بعمليات', target.id),
          ...prev.auditLogs,
        ],
      };
    });
    if (activeBranchId === branchId) {
      setActiveBranchIdState('all');
    }
    if (connectivity.isOnline) {
      window.setTimeout(() => {
        void runCloudSyncNow(true);
      }, 120);
    }
    pushToast('info', `تم حذف الفرع "${target.name}".`);
    return { ok: true };
  };

  const generateBranchOneTimeToken: StoreContextValue['generateBranchOneTimeToken'] = async (
    branchId
  ) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'إنشاء رمز دخول الفرع المؤقت متاح للمدير العام فقط.' };
    }
    const br = stateRef.current.branches.find((b) => b.id === branchId);
    if (!br) return { ok: false, error: 'الفرع غير موجود.' };
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(stateRef.current);
    const tenantId = resolveTenantId(stateRef.current);
    const token = generateUuid();
    const updatedBr = stampSyncMetadata(
      {
        ...br,
        tenantId,
        oneTimeJoinToken: token,
        oneTimeJoinTokenCreatedAt: nowIso,
      },
      { userId: ownerUid, branchId: br.id, syncFlag: 0, nowIso }
    );
    setState((prev) => ({
      ...prev,
      branches: prev.branches.map((b) => (b.id === branchId ? updatedBr : b)),
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'branches',
        operation: 'UPDATE',
        recordId: updatedBr.id,
        globalId: updatedBr.globalId!,
        payload: updatedBr,
        userId: ownerUid,
        branchId: updatedBr.id,
        nowIso,
      }),
      auditLogs: [
        makeAudit(
          currentUser,
          'update',
          'رمز دخول فرع مؤقت',
          br.id,
          br.name,
          null,
          `تم إنشاء رمز دخول مؤقت صالح لمرة واحدة للفرع ${br.name}`,
          br.id
        ),
        ...prev.auditLogs,
      ],
    }));

    if (connectivity.isOnline) {
      window.setTimeout(() => {
        void runCloudSyncNow(true);
      }, 80);
    }
    pushToast('success', `تم إنشاء رمز دخول مؤقت للفرع «${br.name}».`);
    return { ok: true, token, branchName: br.name };
  };

  const regenerateBranchJoinKey: StoreContextValue['regenerateBranchJoinKey'] = (branchId) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'تجديد مفتاح ربط الفرع متاح للمدير العام فقط.' };
    }
    const br = state.branches.find((b) => b.id === branchId);
    if (!br) return { ok: false, error: 'الفرع غير موجود.' };
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const tenantId = resolveTenantId(state);
    const prefix = br.branchPrefix || 'B1';
    const nextKey = generateBranchJoinKey(prefix);
    const updatedBr = stampSyncMetadata(
      {
        ...br,
        tenantId,
        branchJoinKey: nextKey,
      },
      { userId: ownerUid, branchId: br.id, syncFlag: 0, nowIso }
    );
    setState((prev) => ({
      ...prev,
      branches: prev.branches.map((b) => (b.id === branchId ? updatedBr : b)),
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'branches',
        operation: 'UPDATE',
        recordId: updatedBr.id,
        globalId: updatedBr.globalId!,
        payload: updatedBr,
        userId: ownerUid,
        branchId: updatedBr.id,
        nowIso,
      }),
    }));
    pushToast('success', `تم توليد مفتاح ربط جديد للفرع «${br.name}»: ${nextKey}`);
    return { ok: true, branchJoinKey: nextKey };
  };

  const saveUser: StoreContextValue['saveUser'] = (input) => {
    if (!currentUser || currentUser.role !== 'admin') return { ok: false, error: 'للمدير العام فقط.' };
    if (!input.username.trim() || !input.fullName.trim()) {
      return { ok: false, error: 'يرجى إدخال اسم المستخدم والاسم الكامل.' };
    }
    const duplicate = state.users.find(
      (u) => u.username.toLowerCase() === input.username.trim().toLowerCase() && u.id !== input.id
    );
    if (duplicate) return { ok: false, error: 'اسم المستخدم مستخدم بالفعل.' };

    const cleanEmpNo = (input.employeeNumber || '').trim();
    if (cleanEmpNo) {
      const dupEmp = state.users.find(
        (u) => (u.employeeNumber || '').trim().toLowerCase() === cleanEmpNo.toLowerCase() && u.id !== input.id
      );
      if (dupEmp) return { ok: false, error: `رقم الموظف (${cleanEmpNo}) مسجّل لمستخدم آخر.` };
    }

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);

    if (input.id) {
      const old = state.users.find((u) => u.id === input.id);
      if (!old) return { ok: false, error: 'المستخدم غير موجود.' };
      const nextPass = normalizePasswordSecret(input.password);
      const nextHash = nextPass
        ? hashUserPassword(nextPass)
        : old.passwordHash || (old.password ? hashUserPassword(old.password) : '');
      const cleanedUpdate: UserAccount = stampSyncMetadata(
        {
          ...old,
          ...input,
          id: old.id,
          username: input.username.trim(),
          fullName: input.fullName.trim(),
          password: '',
          passwordHash: nextHash,
        },
        { userId: ownerUid, branchId: input.branchId || old.branchId, syncFlag: 0, nowIso }
      );
      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) => (u.id === input.id ? cleanedUpdate : u)),
        syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'users',
          operation: 'UPDATE',
          recordId: cleanedUpdate.id,
          globalId: cleanedUpdate.globalId!,
          payload: cleanedUpdate,
          userId: ownerUid,
          branchId: cleanedUpdate.branchId,
          nowIso,
        }),
        auditLogs: [
          makeAudit(currentUser, 'update', 'مستخدم', old.id, cleanedUpdate.username, `الصلاحية: ${old.role}`, `الصلاحية: ${cleanedUpdate.role}`, cleanedUpdate.branchId),
          ...prev.auditLogs,
        ],
      }));
    } else {
      const cleanPass = normalizePasswordSecret(input.password);
      if (!cleanPass) return { ok: false, error: 'يرجى إدخال كلمة المرور.' };
      const branchUsers = state.users.filter((u) => u.branchId === input.branchId);
      const maxUsrNo = branchUsers.reduce((mx, u) => {
        const n = parseInt(String(u.employeeNumber || '').replace(/[^\d]/g, ''), 10);
        return Number.isFinite(n) && n > mx ? n : mx;
      }, 0);
      const empNum = input.employeeNumber?.trim() || String(maxUsrNo + 1);
      const created: UserAccount = stampSyncMetadata(
        {
          ...input,
          id: makeId('usr'),
          username: input.username.trim(),
          fullName: input.fullName.trim(),
          employeeNumber: empNum,
          password: '',
          passwordHash: hashUserPassword(cleanPass),
          createdAt: nowIso,
        },
        { userId: ownerUid, branchId: input.branchId, nowIso }
      );
      setState((prev) => ({
        ...prev,
        users: [...prev.users, created],
        syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'users',
          operation: 'INSERT',
          recordId: created.id,
          globalId: created.globalId!,
          payload: created,
          userId: ownerUid,
          branchId: created.branchId,
          nowIso,
        }),
        auditLogs: [
          makeAudit(currentUser, 'create', 'مستخدم', created.id, created.username, null, `${created.fullName} (${created.role})`, created.branchId),
          ...prev.auditLogs,
        ],
      }));
    }
    pushToast('success', `تم حفظ حساب المستخدم "${input.fullName.trim()}".`);
    return { ok: true };
  };

  const deleteUser = (id: string) => {
    if (!currentUser || currentUser.role !== 'admin') return { ok: false, error: 'للمدير العام فقط.' };
    if (id === currentUser.id) return { ok: false, error: 'لا يمكنك حذف حسابك الحالي.' };
    const u = state.users.find((x) => x.id === id);
    if (!u) return { ok: false, error: 'المستخدم غير موجود.' };
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    setState((prev) => ({
      ...prev,
      users: prev.users.filter((x) => x.id !== id),
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'users',
        operation: 'DELETE',
        recordId: u.id,
        globalId: u.globalId || u.id,
        payload: { id: u.id, globalId: u.globalId || u.id, syncFlag: 2 },
        userId: ownerUid,
        branchId: u.branchId,
        nowIso,
      }),
      auditLogs: [
        makeAudit(currentUser, 'delete', 'مستخدم', u.id, u.username, u.fullName, 'محذوف', u.branchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('info', `تم حذف المستخدم "${u.fullName}".`);
    return { ok: true };
  };

  const saveCustomRole: StoreContextValue['saveCustomRole'] = (input) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'إدارة قوالب الأدوار متاحة للمدير العام فقط.' };
    }
    if (!input.name.trim()) return { ok: false, error: 'يرجى إدخال اسم الدور الوظيفي.' };
    const existing = state.settings.customRoles || [];
    const roleItem: CustomRoleTemplate = {
      ...input,
      id: input.id || makeId('role'),
      code: (input.code || 'ROL').trim().toUpperCase(),
      name: input.name.trim(),
      isSystem: false,
    };
    const nextRoles = input.id
      ? existing.map((r) => (r.id === input.id ? roleItem : r))
      : [...existing, roleItem];
    setState((prev) => ({
      ...prev,
      settings: { ...prev.settings, customRoles: nextRoles },
      auditLogs: [
        makeAudit(
          currentUser,
          input.id ? 'update' : 'create',
          'قالب دور وظيفي',
          roleItem.id,
          `${roleItem.code} · ${roleItem.name}`,
          null,
          `خصم حتى ${roleItem.maxDiscountPercent}%`,
          null
        ),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', `تم حفظ قالب الدور "${roleItem.name}".`);
    return { ok: true };
  };

  const deleteCustomRole: StoreContextValue['deleteCustomRole'] = (id) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'للمدير العام فقط.' };
    }
    const existing = state.settings.customRoles || [];
    const target = existing.find((r) => r.id === id);
    if (!target) return { ok: false, error: 'قالب الدور غير موجود.' };
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        customRoles: (prev.settings.customRoles || []).filter((r) => r.id !== id),
      },
      auditLogs: [
        makeAudit(currentUser, 'delete', 'قالب دور وظيفي', id, target.name, target.code, 'محذوف', null),
        ...prev.auditLogs,
      ],
    }));
    pushToast('info', `تم حذف قالب الدور "${target.name}".`);
    return { ok: true };
  };

  const saveRoleDefinition: StoreContextValue['saveRoleDefinition'] = (input) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'إدارة جدول الأدوار والصلاحيات JSON متاحة للمالك أو المدير العام فقط.' };
    }
    if (!input.name.trim()) return { ok: false, error: 'يرجى إدخال اسم الدور الوظيفي.' };
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const branchId = input.branchId || workingBranchId;
    const normalizedPermissions = { ...input.permissions };
    const permissionsJson = JSON.stringify(normalizedPermissions, null, 2);

    const existing = (state.roles || []).find((r) => r.id === input.id);
    const roleDef: RoleDefinition = stampSyncMetadata(
      {
        id: input.id || makeId('rdef'),
        code: (input.code || 'ROLE').trim().toUpperCase(),
        name: input.name.trim(),
        description: input.description?.trim() || undefined,
        baseRole: input.baseRole,
        permissions: normalizedPermissions,
        permissionsJson,
        branchId,
        createdAt: existing?.createdAt || nowIso,
      },
      { userId: ownerUid, branchId, syncFlag: 0, nowIso }
    );

    setState((prev) => {
      const currentRoles = prev.roles && prev.roles.length > 0 ? prev.roles : createDefaultRoleDefinitions(ownerUid, nowIso);
      const exists = currentRoles.some((r) => r.id === roleDef.id);
      const nextRoles = exists
        ? currentRoles.map((r) => (r.id === roleDef.id ? roleDef : r))
        : [roleDef, ...currentRoles];
      return {
        ...prev,
        roles: nextRoles,
        syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'roles',
          operation: exists ? 'UPDATE' : 'INSERT',
          recordId: roleDef.id,
          globalId: roleDef.globalId!,
          payload: roleDef,
          userId: ownerUid,
          branchId,
          nowIso,
        }),
        auditLogs: [
          makeAudit(
            currentUser,
            exists ? 'update' : 'create',
            'دور صلاحيات سحابي (roles)',
            roleDef.id,
            roleDef.name,
            null,
            permissionsJson,
            branchId
          ),
          ...prev.auditLogs,
        ],
      };
    });
    pushToast('success', `تم حفظ الدور "${roleDef.name}" بصيغة JSON وجدولته للمزامنة.`);
    return { ok: true, role: roleDef };
  };

  const deleteRoleDefinition: StoreContextValue['deleteRoleDefinition'] = (id) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'للمدير العام فقط.' };
    }
    const target = (state.roles || []).find((r) => r.id === id);
    if (!target) return { ok: false, error: 'الدور غير موجود.' };
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    setState((prev) => ({
      ...prev,
      roles: (prev.roles || []).filter((r) => r.id !== id),
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'roles',
        operation: 'DELETE',
        recordId: target.id,
        globalId: target.globalId || target.id,
        payload: { id: target.id, globalId: target.globalId || target.id, syncFlag: 2 },
        userId: ownerUid,
        branchId: target.branchId || workingBranchId,
        nowIso,
      }),
    }));
    pushToast('info', `تم حذف الدور "${target.name}".`);
    return { ok: true };
  };

  // --- Subscriptions & Owner Config ---
  const setOwnerSubscriptions: StoreContextValue['setOwnerSubscriptions'] = (nextSubs, message) => {
    setState((prev) => ({
      ...prev,
      subscriptions: nextSubs,
    }));
    if (message) pushToast('success', message);
  };

  const saveSubscription: StoreContextValue['saveSubscription'] = async (input) => {
    if (!isOwnerPortal && !isPlatformOwnerSession) {
      return { ok: false, error: 'إدارة الاشتراكات متاحة لمطور المنصة فقط.' };
    }
    if (!input.officeName.trim() || !input.ownerName.trim()) {
      return { ok: false, error: 'يرجى إدخال اسم المكتب واسم المالك.' };
    }
    const resolved = resolveSupabaseConfig(stateRef.current.settings.syncConfig);
    const actorUser: UserAccount = currentUser || {
      id: 'owner-portal',
      username: stateRef.current.ownerConfig.ownerName,
      password: '',
      fullName: stateRef.current.ownerConfig.ownerName,
      role: 'admin',
      branchId: 'all',
      phone: '',
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    if (input.id) {
      const old = stateRef.current.subscriptions.find((s) => s.id === input.id);
      if (!old) return { ok: false, error: 'الاشتراك غير موجود.' };
      const updatedSub: ClientSubscription = {
        ...old,
        ...input,
        id: old.id,
        tenantId: old.tenantId || input.tenantId || old.id,
        licenseKey: old.licenseKey,
      };
      if (connectivity.isOnline) {
        const remoteRes = await upsertRemoteSubscription({
          supabaseUrl: resolved.supabaseUrl,
          supabaseAnonKey: resolved.supabaseAnonKey,
          accessToken: stateRef.current.settings.syncConfig?.supabaseAccessToken,
          subscription: updatedSub,
          ownerUserId: resolveOwnerUserId(stateRef.current),
        });
        if (!remoteRes.ok) {
          const msg = remoteRes.error || 'تعذر حفظ تعديل الاشتراك على السحابة.';
          pushToast('error', msg);
          return { ok: false, error: msg };
        }
      }
      setState((prev) => ({
        ...prev,
        subscriptions: prev.subscriptions.map((s) => (s.id === input.id ? updatedSub : s)),
        auditLogs: [
          makeAudit(
            actorUser,
            'subscription',
            'تعديل اشتراك',
            old.id,
            old.licenseKey,
            `ينتهي: ${old.endDate} | الحالة: ${old.status}`,
            `ينتهي: ${input.endDate} | الحالة: ${input.status} | المبلغ: ${input.amount}`,
            null
          ),
          ...prev.auditLogs,
        ],
      }));
      pushToast('success', `تم تحديث اشتراك "${input.officeName}" وتأكيده على السحابة.`);
    } else {
      const subId = makeId('sub');
      const licenseKey = input.licenseKey?.trim() || generateLicenseKey(Number(input.startDate.slice(0, 4)) || 2026);
      const created: ClientSubscription = {
        ...input,
        id: subId,
        tenantId: input.tenantId || subId,
        licenseKey,
        officeName: input.officeName.trim(),
        ownerName: input.ownerName.trim(),
        createdAt: new Date().toISOString(),
      };
      if (connectivity.isOnline) {
        const remoteRes = await upsertRemoteSubscription({
          supabaseUrl: resolved.supabaseUrl,
          supabaseAnonKey: resolved.supabaseAnonKey,
          accessToken: stateRef.current.settings.syncConfig?.supabaseAccessToken,
          subscription: created,
          ownerUserId: resolveOwnerUserId(stateRef.current),
        });
        if (!remoteRes.ok) {
          const msg = remoteRes.error || 'تعذر تسجيل الاشتراك على السحابة.';
          pushToast('error', msg);
          return { ok: false, error: msg };
        }
      }
      setState((prev) => ({
        ...prev,
        subscriptions: [created, ...prev.subscriptions],
        auditLogs: [
          makeAudit(
            actorUser,
            'subscription',
            'فتح اشتراك جديد',
            created.id,
            created.licenseKey,
            null,
            `${created.officeName} | حتى ${created.endDate} | ${created.amount} ${prev.settings.currencySymbol}`,
            null
          ),
          ...prev.auditLogs,
        ],
      }));
      pushToast('success', `تم فتح اشتراك "${created.officeName}" وتأكيده على السحابة.`);
    }
    return { ok: true };
  };

  const provisionSubscriberAccount: StoreContextValue['provisionSubscriberAccount'] = async (input) => {
    if (!isOwnerPortal && !isPlatformOwnerSession) {
      return { ok: false, error: 'تفعيل المشتركين متاح من بوابة المطور فقط.' };
    }
    if (!input.officeName.trim() || !input.ownerName.trim()) {
      return { ok: false, error: 'يرجى إدخال اسم المكتب واسم المالك.' };
    }
    const days =
      input.plan === 'annual' ? 365 : input.plan === 'semi_annual' ? 182 : input.plan === 'monthly' ? 30 : 14;
    const cleanEmail = (input.email || '').trim().toLowerCase();
    const cleanPhone = (input.phone || '').trim();
    const rawPassword = (input.password || '').trim();
    const derivedEmail =
      cleanEmail || (cleanPhone.replace(/\D/g, '').length >= 6 ? derivePhoneAuthEmail('+967', cleanPhone) : '');

    let provisionedTenantId = generateUuid();
    let cloudProvisioned = false;

    const resolved = resolveSupabaseConfig(stateRef.current.settings.syncConfig);
    if (
      input.syncMode === 'cloud' &&
      connectivity.isOnline &&
      derivedEmail &&
      rawPassword.length >= 6
    ) {
      const authRes = await ensureSupabaseAuthSession({
        supabaseUrl: resolved.supabaseUrl,
        supabaseAnonKey: resolved.supabaseAnonKey,
        email: derivedEmail,
        password: rawPassword,
        metadata: {
          role: 'subscriber_admin',
          full_name: input.ownerName.trim(),
          office_name: input.officeName.trim(),
          phone: cleanPhone,
          sync_mode: input.syncMode,
        },
      });
      if (authRes.ok && authRes.session.userId) {
        provisionedTenantId = authRes.session.userId;
        cloudProvisioned = true;
      }
    }

    const subId = makeId('sub');
    const licenseKey = generateLicenseKey(Number(todayIso.slice(0, 4)) || 2026);
    const created: ClientSubscription = {
      id: subId,
      tenantId: provisionedTenantId,
      licenseKey,
      officeName: input.officeName.trim(),
      ownerName: input.ownerName.trim(),
      phone: cleanPhone,
      email: cleanEmail || undefined,
      syncMode: input.syncMode,
      city: input.city.trim() || '—',
      plan: input.plan,
      maxBranches: Math.max(1, Number(input.maxBranches) || 1),
      amount: Math.max(0, Number(input.amount) || 0),
      isPaid: true,
      startDate: todayIso,
      endDate: addDaysToIso(todayIso, days),
      status: 'active',
      notes: cloudProvisioned
        ? 'مفعّل تلقائياً مع المزامنة السحابية (UUID معتمد)'
        : input.syncMode === 'drive_only'
          ? 'مفعّل على وضع Google Drive / محلي'
          : 'مضاف من واجهة المطور',
      createdAt: new Date().toISOString(),
    };

    const actorUser: UserAccount = currentUser || {
      id: 'owner-portal',
      username: stateRef.current.ownerConfig.ownerName,
      password: '',
      fullName: stateRef.current.ownerConfig.ownerName,
      role: 'admin',
      branchId: 'all',
      phone: '',
      isActive: true,
      createdAt: new Date().toISOString(),
    };

    setState((prev) => ({
      ...prev,
      subscriptions: [created, ...prev.subscriptions],
      auditLogs: [
        makeAudit(
          actorUser,
          'subscription',
          'فتح وتفعيل اشتراك',
          created.id,
          created.licenseKey,
          null,
          `${created.officeName} | tenant: ${created.tenantId} | الوضع: ${created.syncMode}`,
          null
        ),
        ...prev.auditLogs,
      ],
    }));

    if (connectivity.isOnline) {
      await upsertRemoteSubscription({
        supabaseUrl: resolved.supabaseUrl,
        supabaseAnonKey: resolved.supabaseAnonKey,
        accessToken: stateRef.current.settings.syncConfig?.supabaseAccessToken,
        subscription: created,
        ownerUserId: resolveOwnerUserId(stateRef.current),
      });
    }

    pushToast(
      'success',
      cloudProvisioned
        ? `تم تفعيل «${created.officeName}» وربط حسابه السحابي تلقائياً.`
        : `تم إضافة اشتراك «${created.officeName}» بنجاح.`
    );
    return { ok: true, subscription: created, cloudProvisioned };
  };

  const renewSubscription: StoreContextValue['renewSubscription'] = async (id, extraDays, fee) => {
    if (!isOwnerPortal && !isPlatformOwnerSession) {
      return { ok: false, error: 'إدارة الاشتراكات متاحة لمطور المنصة فقط.' };
    }
    const actorUser: UserAccount = currentUser || {
      id: 'owner-portal',
      username: stateRef.current.ownerConfig.ownerName,
      password: '',
      fullName: stateRef.current.ownerConfig.ownerName,
      role: 'admin',
      branchId: 'all',
      phone: '',
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    const sub = stateRef.current.subscriptions.find((s) => s.id === id);
    if (!sub) return { ok: false, error: 'الاشتراك غير موجود.' };
    const baseDate = sub.endDate >= todayIso ? sub.endDate : todayIso;
    const nextEnd = addDaysToIso(baseDate, extraDays);
    const updatedSub: ClientSubscription = {
      ...sub,
      endDate: nextEnd,
      amount: roundMoney(fee),
      isPaid: true,
      status: 'active',
      plan: extraDays >= 360 ? 'annual' : extraDays >= 180 ? 'semi_annual' : extraDays >= 28 ? 'monthly' : 'trial',
    };
    if (connectivity.isOnline) {
      const resolved = resolveSupabaseConfig(stateRef.current.settings.syncConfig);
      const remoteRes = await upsertRemoteSubscription({
        supabaseUrl: resolved.supabaseUrl,
        supabaseAnonKey: resolved.supabaseAnonKey,
        accessToken: stateRef.current.settings.syncConfig?.supabaseAccessToken,
        subscription: updatedSub,
        ownerUserId: resolveOwnerUserId(stateRef.current),
      });
      if (!remoteRes.ok) {
        const msg = remoteRes.error || 'تعذر تأكيد تجديد الاشتراك على السحابة.';
        pushToast('error', msg);
        return { ok: false, error: msg };
      }
    }
    setState((prev) => ({
      ...prev,
      subscriptions: prev.subscriptions.map((s) => (s.id === id ? updatedSub : s)),
      auditLogs: [
        makeAudit(
          actorUser,
          'subscription',
          'تجديد اشتراك',
          sub.id,
          sub.licenseKey,
          `الانتهاء السابق: ${sub.endDate}`,
          `تم التجديد +${extraDays} يوم حتى ${nextEnd} | الرسوم: ${fee}`,
          null
        ),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', `تم تجديد اشتراك "${sub.officeName}" حتى ${nextEnd} وتأكيده على السحابة.`);
    return { ok: true };
  };

  const toggleSubscriptionStatus: StoreContextValue['toggleSubscriptionStatus'] = async (id) => {
    if (!isOwnerPortal && !isPlatformOwnerSession) {
      return { ok: false, error: 'إدارة الاشتراكات متاحة لمطور المنصة فقط.' };
    }
    const actorUser: UserAccount = currentUser || {
      id: 'owner-portal',
      username: stateRef.current.ownerConfig.ownerName,
      password: '',
      fullName: stateRef.current.ownerConfig.ownerName,
      role: 'admin',
      branchId: 'all',
      phone: '',
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    const sub = stateRef.current.subscriptions.find((s) => s.id === id);
    if (!sub) return { ok: false, error: 'الاشتراك غير موجود.' };
    const nextStatus: ClientSubscription['status'] =
      sub.status === 'active' || sub.status === 'trial' ? 'suspended' : 'active';
    const updatedSub: ClientSubscription = { ...sub, status: nextStatus };
    if (connectivity.isOnline) {
      const resolved = resolveSupabaseConfig(stateRef.current.settings.syncConfig);
      const remoteRes = await upsertRemoteSubscription({
        supabaseUrl: resolved.supabaseUrl,
        supabaseAnonKey: resolved.supabaseAnonKey,
        accessToken: stateRef.current.settings.syncConfig?.supabaseAccessToken,
        subscription: updatedSub,
        ownerUserId: resolveOwnerUserId(stateRef.current),
      });
      if (!remoteRes.ok) {
        const msg = remoteRes.error || 'تعذر تغيير حالة الاشتراك على السحابة.';
        pushToast('error', msg);
        return { ok: false, error: msg };
      }
    }
    setState((prev) => ({
      ...prev,
      subscriptions: prev.subscriptions.map((s) => (s.id === id ? updatedSub : s)),
      auditLogs: [
        makeAudit(
          actorUser,
          'subscription',
          nextStatus === 'suspended' ? 'إيقاف اشتراك' : 'تفعيل اشتراك',
          sub.id,
          sub.licenseKey,
          sub.status,
          nextStatus,
          null
        ),
        ...prev.auditLogs,
      ],
    }));
    pushToast(
      'info',
      nextStatus === 'suspended'
        ? `تم إيقاف اشتراك "${sub.officeName}" وتأكيد التحديث على السحابة.`
        : `تم تفعيل اشتراك "${sub.officeName}" وتأكيد التحديث على السحابة.`
    );
    return { ok: true };
  };

  const deleteSubscription = (id: string) => {
    if (!isOwnerPortal && !isPlatformOwnerSession) {
      return { ok: false, error: 'إدارة الاشتراكات متاحة لمطور المنصة فقط.' };
    }
    const actorUser: UserAccount = currentUser || {
      id: 'owner-portal',
      username: state.ownerConfig.ownerName,
      password: '',
      fullName: state.ownerConfig.ownerName,
      role: 'admin',
      branchId: 'all',
      phone: '',
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    const sub = state.subscriptions.find((s) => s.id === id);
    if (!sub) return { ok: false, error: 'الاشتراك غير موجود.' };
    setState((prev) => ({
      ...prev,
      subscriptions: prev.subscriptions.filter((s) => s.id !== id),
      auditLogs: [
        makeAudit(actorUser, 'delete', 'اشتراك عميل', sub.id, sub.licenseKey, sub.officeName, 'محذوف', null),
        ...prev.auditLogs,
      ],
    }));
    if (connectivity.isOnline) {
      const resolved = resolveSupabaseConfig(state.settings.syncConfig);
      void deleteRemoteSubscription({
        supabaseUrl: resolved.supabaseUrl,
        supabaseAnonKey: resolved.supabaseAnonKey,
        accessToken: state.settings.syncConfig?.supabaseAccessToken,
        id: sub.id,
      });
    }
    pushToast('info', `تم حذف سجل اشتراك "${sub.officeName}".`);
    return { ok: true };
  };

  const updateOwnerConfig: StoreContextValue['updateOwnerConfig'] = (partial) => {
    if (!isOwnerPortal && !isPlatformOwnerSession) {
      return;
    }
    const { newPortalPassword, newPortalActivationKey, ...rest } = partial;
    const hashedPatch: Partial<OwnerSubscriptionSettings> = { ...rest };
    if (newPortalPassword && newPortalPassword.trim()) {
      hashedPatch.ownerPortalPasswordHash = hashOwnerPortalPassword(newPortalPassword);
    }
    if (newPortalActivationKey && newPortalActivationKey.trim()) {
      hashedPatch.ownerPortalActivationKeyHash = hashMasterKey(newPortalActivationKey);
    }
    setState((prev) => ({
      ...prev,
      ownerConfig: { ...prev.ownerConfig, ...hashedPatch },
    }));
  };

  const buildTickerFromBroadcastAd = (ad: OwnerBroadcastAd): TickerAnnouncement => {
    const promoPart = ad.promoCode ? ` | كود الخصم: ${ad.promoCode}` : '';
    const discPart = ad.discountPercent ? ` (خصم ${ad.discountPercent}%)` : '';
    return {
      id: `tkr-ad-${ad.id}`,
      title: ad.title,
      text: `${ad.title}${discPart}: ${ad.body}${promoPart}`,
      level: ad.level,
      branchId: 'all',
      isActive: ad.isActive,
      isOwnerAd: true,
      promoCode: ad.promoCode,
      discountPercent: ad.discountPercent,
      ctaLabel: ad.ctaLabel,
      ctaUrl: ad.ctaUrl,
      expiresAt: ad.expiresAt,
      createdByName: stateRef.current.ownerConfig.ownerName,
      createdAt: ad.createdAt,
    };
  };

  const saveOwnerBroadcastAd: StoreContextValue['saveOwnerBroadcastAd'] = async (input) => {
    if (!isOwnerPortal && !isPlatformOwnerSession) {
      return { ok: false, error: 'إدارة الإعلانات متاحة لمطوّر النظام فقط.' };
    }
    const cleanTitle = input.title.trim();
    const cleanMsg = input.message.trim();
    if (!cleanTitle || !cleanMsg) {
      return { ok: false, error: 'يرجى كتابة عنوان ونص الإعلان.' };
    }
    const nowIso = getTrustedIsoTimestamp();
    const existing = input.id
      ? (stateRef.current.ownerBroadcasts || []).find((a) => a.id === input.id)
      : undefined;
    const ad: OwnerBroadcastAd = {
      id: existing?.id || makeId('ad'),
      title: cleanTitle,
      body: cleanMsg,
      level: input.level || 'promo',
      promoCode: input.promoCode?.trim().toUpperCase() || undefined,
      discountPercent:
        input.discountPercent && input.discountPercent > 0
          ? Math.min(100, Math.round(input.discountPercent))
          : undefined,
      ctaLabel: input.ctaLabel?.trim() || undefined,
      ctaUrl: input.ctaUrl?.trim() || undefined,
      expiresAt: input.expiresAt?.trim() || undefined,
      isActive: input.isActive !== false,
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso,
    };

    const syncedTicker = buildTickerFromBroadcastAd(ad);
    const shouldNotify = !existing && ad.isActive;
    const ntf = shouldNotify
      ? makeNotification({
          category: 'owner_broadcast',
          title: ad.title,
          message: `${ad.body}${ad.promoCode ? ` — كود الخصم: ${ad.promoCode}` : ''}`,
          severity:
            ad.level === 'urgent' ? 'urgent' : ad.level === 'warning' ? 'warning' : 'info',
          referenceNav: 'subscriptions',
        })
      : null;

    setState((prev) => {
      const prevAds = prev.ownerBroadcasts || [];
      const nextAds = existing
        ? prevAds.map((a) => (a.id === ad.id ? ad : a))
        : [ad, ...prevAds];
      const nextTickers = [
        syncedTicker,
        ...prev.tickerAnnouncements.filter((t) => t.id !== syncedTicker.id),
      ].slice(0, 60);
      return {
        ...prev,
        ownerBroadcasts: nextAds.slice(0, 100),
        tickerAnnouncements: nextTickers,
        appNotifications: ntf
          ? [ntf, ...(prev.appNotifications || [])].slice(0, 200)
          : prev.appNotifications,
      };
    });

    if (connectivity.isOnline) {
      const resolved = resolveSupabaseConfig(stateRef.current.settings.syncConfig);
      const token = stateRef.current.settings.syncConfig?.supabaseAccessToken;
      if (token) {
        const upRes = await upsertOwnerBroadcast({
          supabaseUrl: resolved.supabaseUrl,
          supabaseAnonKey: resolved.supabaseAnonKey,
          accessToken: token,
          broadcast: ad,
        });
        if (!upRes.ok) {
          pushToast('warning', `تم حفظ الإعلان محلياً، لكن تعذر رفعه للسحابة (${upRes.error}).`);
          return { ok: true, ad };
        }
      } else {
        pushToast('info', 'تم حفظ الإعلان محلياً. لظهوره لباقي الأجهزة اربط جلسة السحابة أعلى اللوحة.');
        return { ok: true, ad };
      }
    }

    pushToast('success', existing ? 'تم تحديث الإعلان ومزامنته بنجاح.' : 'تم نشر الإعلان والعرض الترويجي بنجاح.');
    return { ok: true, ad };
  };

  const toggleOwnerBroadcastAd: StoreContextValue['toggleOwnerBroadcastAd'] = (id) => {
    if (!isOwnerPortal && !isPlatformOwnerSession) return;
    const existing = (stateRef.current.ownerBroadcasts || []).find((a) => a.id === id);
    if (!existing) return;
    const updated: OwnerBroadcastAd = {
      ...existing,
      isActive: !existing.isActive,
      updatedAt: getTrustedIsoTimestamp(),
    };
    const syncedTicker = buildTickerFromBroadcastAd(updated);
    setState((prev) => ({
      ...prev,
      ownerBroadcasts: (prev.ownerBroadcasts || []).map((a) => (a.id === id ? updated : a)),
      tickerAnnouncements: [
        syncedTicker,
        ...prev.tickerAnnouncements.filter((t) => t.id !== syncedTicker.id),
      ].slice(0, 60),
    }));
    if (connectivity.isOnline && stateRef.current.settings.syncConfig?.supabaseAccessToken) {
      const resolved = resolveSupabaseConfig(stateRef.current.settings.syncConfig);
      void upsertOwnerBroadcast({
        supabaseUrl: resolved.supabaseUrl,
        supabaseAnonKey: resolved.supabaseAnonKey,
        accessToken: stateRef.current.settings.syncConfig?.supabaseAccessToken,
        broadcast: updated,
      });
    }
    pushToast('info', updated.isActive ? `تم تفعيل عرض «${updated.title}».` : `تم إيقاف عرض «${updated.title}» مؤقتاً.`);
  };

  const deleteOwnerBroadcastAd: StoreContextValue['deleteOwnerBroadcastAd'] = (id) => {
    if (!isOwnerPortal && !isPlatformOwnerSession) return;
    const target = (stateRef.current.ownerBroadcasts || []).find((a) => a.id === id);
    if (!target) return;
    setState((prev) => ({
      ...prev,
      ownerBroadcasts: (prev.ownerBroadcasts || []).filter((a) => a.id !== id),
      tickerAnnouncements: prev.tickerAnnouncements.filter((t) => t.id !== `tkr-ad-${id}`),
    }));
    if (connectivity.isOnline && stateRef.current.settings.syncConfig?.supabaseAccessToken) {
      const resolved = resolveSupabaseConfig(stateRef.current.settings.syncConfig);
      void deleteOwnerBroadcastRemote({
        supabaseUrl: resolved.supabaseUrl,
        supabaseAnonKey: resolved.supabaseAnonKey,
        accessToken: stateRef.current.settings.syncConfig?.supabaseAccessToken,
        id,
      });
    }
    pushToast('info', `تم حذف الإعلان «${target.title}».`);
  };

  const sendOwnerBroadcast: StoreContextValue['sendOwnerBroadcast'] = (input) => {
    if (!isOwnerPortal && !isPlatformOwnerSession) {
      return { ok: false, error: 'إرسال إشعارات المنصة متاح لمطوّر النظام فقط.' };
    }
    const cleanTitle = input.title.trim();
    const cleanMsg = input.message.trim();
    if (!cleanTitle || !cleanMsg) {
      return { ok: false, error: 'يرجى كتابة عنوان ونص التعميم.' };
    }
    const level: OwnerBroadcastLevel =
      input.severity === 'urgent' ? 'urgent' : input.severity === 'warning' ? 'warning' : 'info';
    void saveOwnerBroadcastAd({
      title: cleanTitle,
      message: cleanMsg,
      level,
      isActive: true,
    });
    return { ok: true };
  };

  // --- Geolocation (Google Maps Pins) ---
  const updateCustomerLocation = (customerId: string, location: GeoLocation | null) => {
    if (!currentUser) return;
    const target = state.customers.find((c) => c.id === customerId);
    if (!target) return;
    const oldVal = target.location ? `${target.location.lat.toFixed(5)}, ${target.location.lng.toFixed(5)}` : 'غير محدد';
    const newVal = location ? `${location.lat.toFixed(5)}, ${location.lng.toFixed(5)}${location.label ? ` (${location.label})` : ''}` : 'تمت إزالة الموقع';
    setState((prev) => ({
      ...prev,
      customers: prev.customers.map((c) => (c.id === customerId ? { ...c, location } : c)),
      auditLogs: [
        makeAudit(currentUser, 'update', 'موقع عميل (خرائط)', customerId, target.name, oldVal, newVal, target.branchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', location ? `تم حفظ موقع العميل "${target.name}" على الخريطة.` : `تمت إزالة موقع العميل "${target.name}".`);
  };

  const updateBranchLocation = (branchId: string, location: GeoLocation | null) => {
    if (!currentUser) return;
    const target = state.branches.find((b) => b.id === branchId);
    if (!target) return;
    setState((prev) => ({
      ...prev,
      branches: prev.branches.map((b) => (b.id === branchId ? { ...b, location } : b)),
      auditLogs: [
        makeAudit(
          currentUser,
          'update',
          'موقع فرع (خرائط)',
          branchId,
          target.name,
          target.location ? `${target.location.lat.toFixed(5)}, ${target.location.lng.toFixed(5)}` : 'غير محدد',
          location ? `${location.lat.toFixed(5)}, ${location.lng.toFixed(5)}` : 'تمت إزالة الموقع',
          branchId
        ),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', location ? `تم تحديث موقع "${target.name}" على الخريطة.` : `تمت إزالة موقع "${target.name}".`);
  };

  // --- Multi-Currency ---
  const saveCurrency = (input: Omit<CurrencyRate, 'id' | 'updatedAt'> & { id?: string }) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const code = input.code.trim().toUpperCase();
    if (!code || !input.name.trim() || input.rateToBase <= 0) {
      return { ok: false, error: 'يرجى إدخال رمز العملة واسمها وسعر صرف أكبر من صفر.' };
    }
    const id = input.id || makeId('cur');
    const record: CurrencyRate = { ...input, id, code, updatedAt: todayIso };
    setState((prev) => {
      const exists = prev.currencies.some((c) => c.id === id);
      const list = exists
        ? prev.currencies.map((c) => (c.id === id ? record : c))
        : [...prev.currencies, record];
      return {
        ...prev,
        currencies: list,
        auditLogs: [
          makeAudit(currentUser, exists ? 'update' : 'create', 'سعر صرف عملة', id, `${code} (${input.name})`, null, `1 ${code} = ${input.rateToBase} ${prev.settings.currencySymbol}`, null),
          ...prev.auditLogs,
        ],
      };
    });
    pushToast('success', `تم حفظ العملة ${code}.`);
    return { ok: true };
  };

  const deleteCurrency = (id: string) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const target = state.currencies.find((c) => c.id === id);
    if (!target) return { ok: false, error: 'العملة غير موجودة.' };
    if (target.isBase) return { ok: false, error: 'لا يمكن حذف العملة الأساسية.' };
    setState((prev) => ({
      ...prev,
      currencies: prev.currencies.filter((c) => c.id !== id),
      auditLogs: [
        makeAudit(currentUser, 'delete', 'عملة', id, target.code, `${target.name} (${target.rateToBase})`, null, null),
        ...prev.auditLogs,
      ],
    }));
    pushToast('info', `تم حذف العملة ${target.code}.`);
    return { ok: true };
  };

  // --- Remittances ---
  const saveRemittance = (input: Omit<Remittance, 'id' | 'branchId' | 'localAmount' | 'createdByName' | 'createdAt'> & { id?: string }) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    if (!input.transferNumber.trim() || !input.senderName.trim() || !input.receiverName.trim() || input.amount <= 0) {
      return { ok: false, error: 'يرجى إكمال رقم الحوالة والمرسل والمستلم والمبلغ.' };
    }
    const id = input.id || makeId('rem');
    const localAmount = roundMoney(input.amount * (input.exchangeRate || 1));
    const record: Remittance = {
      ...input,
      id,
      branchId: workingBranchId,
      localAmount,
      createdByName: currentUser.fullName,
      createdAt: new Date().toISOString(),
    };
    setState((prev) => ({
      ...prev,
      remittances: input.id
        ? prev.remittances.map((r) => (r.id === id ? record : r))
        : [record, ...prev.remittances],
      auditLogs: [
        makeAudit(currentUser, input.id ? 'update' : 'create', 'حوالة مالية', id, record.transferNumber, null, `${record.company} | ${record.amount} ${record.currencyCode} (${localAmount} محلي)`, workingBranchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', `تم حفظ الحوالة رقم ${record.transferNumber}.`);
    return { ok: true };
  };

  const updateRemittanceStatus = (id: string, status: RemittanceStatus) => {
    if (!currentUser) return;
    const target = state.remittances.find((r) => r.id === id);
    if (!target) return;
    setState((prev) => ({
      ...prev,
      remittances: prev.remittances.map((r) => (r.id === id ? { ...r, status } : r)),
      auditLogs: [
        makeAudit(currentUser, 'update', 'حالة حوالة', id, target.transferNumber, target.status, status, target.branchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', 'تم تحديث حالة الحوالة.');
  };

  const deleteRemittance = (id: string) => {
    if (!currentUser) return;
    const target = state.remittances.find((r) => r.id === id);
    if (!target) return;
    setState((prev) => ({
      ...prev,
      remittances: prev.remittances.filter((r) => r.id !== id),
      auditLogs: [
        makeAudit(currentUser, 'delete', 'حوالة مالية', id, target.transferNumber, `${target.amount} ${target.currencyCode}`, null, target.branchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('info', 'تم حذف الحوالة.');
  };

  // --- Bank Checks ---
  const saveCheck = (input: Omit<BankCheck, 'id' | 'branchId' | 'createdAt'> & { id?: string }) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    if (!input.checkNumber.trim() || !input.partyName.trim() || input.amount <= 0) {
      return { ok: false, error: 'يرجى إدخال رقم الشيك والجهة والمبلغ.' };
    }
    const id = input.id || makeId('chk');
    const record: BankCheck = { ...input, id, branchId: workingBranchId, createdAt: new Date().toISOString() };
    setState((prev) => ({
      ...prev,
      checks: input.id ? prev.checks.map((c) => (c.id === id ? record : c)) : [record, ...prev.checks],
      auditLogs: [
        makeAudit(currentUser, input.id ? 'update' : 'create', 'شيك بنكي', id, record.checkNumber, null, `${record.bankName} | ${record.partyName} | ${record.amount}`, workingBranchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', `تم حفظ الشيك رقم ${record.checkNumber}.`);
    return { ok: true };
  };

  const updateCheckStatus = (id: string, status: CheckStatus) => {
    if (!currentUser) return;
    const target = state.checks.find((c) => c.id === id);
    if (!target) return;
    setState((prev) => ({
      ...prev,
      checks: prev.checks.map((c) => (c.id === id ? { ...c, status } : c)),
      auditLogs: [
        makeAudit(currentUser, 'update', 'حالة شيك', id, target.checkNumber, target.status, status, target.branchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', 'تم تحديث حالة الشيك.');
  };

  const deleteCheck = (id: string) => {
    if (!currentUser) return;
    const target = state.checks.find((c) => c.id === id);
    if (!target) return;
    setState((prev) => ({
      ...prev,
      checks: prev.checks.filter((c) => c.id !== id),
      auditLogs: [
        makeAudit(currentUser, 'delete', 'شيك بنكي', id, target.checkNumber, `${target.amount}`, null, target.branchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('info', 'تم حذف الشيك.');
  };

  // --- Price Quotes & Orders ---
  const saveQuote = (input: Omit<PriceQuote, 'id' | 'quoteNumber' | 'branchId' | 'createdByName' | 'createdAt'> & { id?: string; quoteNumber?: string }) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    if (!input.customerId || input.lines.length === 0) {
      return { ok: false, error: 'اختر عميلاً وأضف صنفاً واحداً على الأقل.' };
    }
    const id = input.id || makeId('qt');
    const quoteNumber = input.quoteNumber || `QT-${todayIso.slice(0, 4)}-${String(state.quotes.length + 1).padStart(3, '0')}`;
    const record: PriceQuote = {
      ...input,
      id,
      quoteNumber,
      branchId: workingBranchId,
      createdByName: currentUser.fullName,
      createdAt: new Date().toISOString(),
    };
    setState((prev) => ({
      ...prev,
      quotes: input.id ? prev.quotes.map((q) => (q.id === id ? record : q)) : [record, ...prev.quotes],
      auditLogs: [
        makeAudit(currentUser, input.id ? 'update' : 'create', 'عرض سعر / طلب', id, quoteNumber, null, `${record.customerName} | الصافي: ${record.netTotal}`, workingBranchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', `تم حفظ عرض السعر ${quoteNumber}.`);
    return { ok: true };
  };

  const updateQuoteStatus = (id: string, status: QuoteStatus) => {
    if (!currentUser) return;
    setState((prev) => ({
      ...prev,
      quotes: prev.quotes.map((q) => (q.id === id ? { ...q, status } : q)),
    }));
  };

  const deleteQuote = (id: string) => {
    if (!currentUser) return;
    const target = state.quotes.find((q) => q.id === id);
    if (!target) return;
    setState((prev) => ({
      ...prev,
      quotes: prev.quotes.filter((q) => q.id !== id),
      auditLogs: [
        makeAudit(currentUser, 'delete', 'عرض سعر', id, target.quoteNumber, `${target.netTotal}`, null, target.branchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('info', 'تم حذف عرض السعر.');
  };

  const convertQuoteToInvoice = (quoteId: string, paymentMethod: PaymentMethod) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const quote = state.quotes.find((q) => q.id === quoteId);
    if (!quote) return { ok: false, error: 'عرض السعر غير موجود.' };
    if (quote.status === 'converted') return { ok: false, error: 'تم تحويل هذا العرض مسبقاً.' };
    const wh = state.warehouses.find((w) => w.branchId === workingBranchId && w.isPrimary) ?? state.warehouses.find((w) => w.branchId === workingBranchId);
    if (!wh) return { ok: false, error: 'لا يوجد مخزن معرف للفرع الحالي.' };
    const cb = state.cashboxes.find((c) => c.branchId === workingBranchId && c.isPrimary) ?? state.cashboxes.find((c) => c.branchId === workingBranchId);
    const customer = state.customers.find((c) => c.id === quote.customerId);
    const invLines: InvoiceLine[] = quote.lines.map((ln) => {
      const itm = state.items.find((i) => i.id === ln.itemId);
      const sg = itm?.specialGroupId ? state.specialGroups.find((g) => g.id === itm.specialGroupId) : null;
      return {
        id: makeId('ln'),
        itemId: ln.itemId,
        itemName: ln.itemName,
        unit: ln.unit,
        quantity: ln.quantity,
        unitPrice: ln.unitPrice,
        costPrice: ln.costPrice,
        lineTotal: ln.lineTotal,
        isSpecial: Boolean(itm?.specialGroupId),
        specialGroupId: itm?.specialGroupId ?? null,
        specialGroupName: sg?.name,
      };
    });
    const res = createInvoice({
      type: 'sale',
      warehouseId: wh.id,
      date: todayIso,
      partyId: quote.customerId,
      partyName: quote.customerName,
      regionId: customer?.regionId,
      paymentMethod,
      cashboxId: paymentMethod === 'cash' ? cb?.id : undefined,
      lines: invLines,
      discount: quote.discount,
      notes: `محوّل من عرض السعر ${quote.quoteNumber}${quote.notes ? ` — ${quote.notes}` : ''}`,
    });
    if (!res.ok) return { ok: false, error: res.error };
    setState((prev) => ({
      ...prev,
      quotes: prev.quotes.map((q) =>
        q.id === quoteId
          ? { ...q, status: 'converted', convertedInvoiceNumber: res.invoice?.invoiceNumber }
          : q
      ),
    }));
    pushToast('success', `تم تحويل العرض ${quote.quoteNumber} إلى فاتورة مبيعات ${res.invoice?.invoiceNumber}.`);
    return { ok: true };
  };

  // --- Payroll Employees (linked bidirectionally with Chart of Accounts) ---
  const saveEmployee = (input: Omit<EmployeeRecord, 'id' | 'branchId'> & { id?: string; branchId?: string }) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    if (!input.fullName.trim()) return { ok: false, error: 'يرجى إدخال اسم الموظف.' };
    const existing = input.id ? state.employees.find((e) => e.id === input.id) : undefined;
    if (
      !existing &&
      state.users.some(
        (u) =>
          u.role === 'admin' &&
          ((input as { linkedUserId?: string }).linkedUserId === u.id ||
            (normalizeArabicText(u.fullName) === normalizeArabicText(input.fullName) &&
              u.phone &&
              input.phone &&
              normalizePhoneForDedupe(u.phone) === normalizePhoneForDedupe(input.phone)))
      )
    ) {
      return { ok: false, error: 'مالك المنشأة / الأدمن العام لا يُضاف كموظف في كشف الرواتب.' };
    }
    const id = input.id || makeId('emp');
    const targetBranchId = input.branchId || existing?.branchId || workingBranchId;
    const writeGuard = ensureWriteAllowed(undefined, targetBranchId);
    if (!writeGuard.ok) return { ok: false, error: writeGuard.error };
    if (!hasBranchPermission(currentUser, targetBranchId, 'canManageAttendance')) {
      return { ok: false, error: 'لا تملك صلاحية إدارة الموظفين والدوام في هذا الفرع.' };
    }
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);

    const branchEmployees = state.employees.filter((e) => e.branchId === targetBranchId && e.id !== id);
    const maxSeq = branchEmployees.reduce((mx, e) => {
      const n = parseInt(String(e.employeeNumber || e.code || '').replace(/[^\d]/g, ''), 10);
      return Number.isFinite(n) && n > mx ? n : mx;
    }, 0);
    const nextSeq = String(maxSeq + 1);
    const empNumber = input.employeeNumber?.trim() || existing?.employeeNumber || nextSeq;

    const salariesParent =
      state.accounts.find((a) => a.id === 'acc-501') ??
      state.accounts.find((a) => a.category === 'expense' && a.name.includes('رواتب'));
    let linkedAccountId = input.accountId || existing?.accountId;
    let syncedAccount: Account | null = null;
    let accountOp: 'INSERT' | 'UPDATE' | null = null;

    if (!linkedAccountId && salariesParent) {
      const siblings = state.accounts.filter((a) => a.parentId === salariesParent.id);
      const nextSubCode = `${salariesParent.code}${String(siblings.length + 1).padStart(2, '0')}`;
      linkedAccountId = makeId('acc');
      syncedAccount = {
        id: linkedAccountId,
        code: nextSubCode,
        name: input.fullName.trim(),
        category: 'expense',
        parentId: salariesParent.id,
        branchId: targetBranchId,
        balance: 0,
        linkedEmployeeId: id,
      };
      accountOp = 'INSERT';
    } else if (linkedAccountId) {
      const oldAcc = state.accounts.find((a) => a.id === linkedAccountId);
      if (oldAcc && oldAcc.name !== input.fullName.trim()) {
        syncedAccount = { ...oldAcc, name: input.fullName.trim(), linkedEmployeeId: id };
        accountOp = 'UPDATE';
      }
    }

    const record: EmployeeRecord = stampSyncMetadata(
      {
        ...existing,
        ...input,
        id,
        branchId: targetBranchId,
        code: input.code?.trim() || existing?.code || empNumber,
        employeeNumber: empNumber,
        accountId: linkedAccountId,
      },
      { userId: ownerUid, branchId: targetBranchId, syncFlag: 0, nowIso }
    );
    setState((prev) => {
      let nextAccounts = prev.accounts;
      let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'employees',
        operation: input.id ? 'UPDATE' : 'INSERT',
        recordId: record.id,
        globalId: record.globalId!,
        payload: record,
        userId: ownerUid,
        branchId: targetBranchId,
        nowIso,
      });
      if (syncedAccount && accountOp) {
        nextAccounts =
          accountOp === 'INSERT'
            ? [...prev.accounts, syncedAccount]
            : prev.accounts.map((a) => (a.id === syncedAccount!.id ? syncedAccount! : a));
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'accounts',
          operation: accountOp,
          recordId: syncedAccount.id,
          globalId: syncedAccount.id,
          payload: syncedAccount,
          userId: ownerUid,
          branchId: targetBranchId,
          nowIso,
        });
      }
      return {
        ...prev,
        accounts: nextAccounts,
        employees: input.id ? prev.employees.map((e) => (e.id === id ? record : e)) : [...prev.employees, record],
        syncOutbox: nextOutbox,
        auditLogs: [
          makeAudit(
            currentUser,
            input.id ? 'update' : 'create',
            'موظف (رواتب)',
            id,
            record.fullName,
            null,
            `أساسي: ${record.baseSalary} | بدلات: ${record.allowances}`,
            targetBranchId
          ),
          ...prev.auditLogs,
        ],
      };
    });
    pushToast('success', `تم حفظ بيانات الموظف ${record.fullName} وربطه بشجرة الحسابات.`);
    return { ok: true };
  };

  const deleteEmployee = (id: string) => {
    if (!currentUser) return;
    const existing = state.employees.find((e) => e.id === id);
    if (!existing) return;
    if (!hasBranchPermission(currentUser, existing.branchId, 'canManageAttendance')) {
      pushToast('error', 'لا تملك صلاحية حذف سجلات الموظفين في هذا الفرع.');
      return;
    }
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    setState((prev) => ({
      ...prev,
      employees: prev.employees.filter((e) => e.id !== id),
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'employees',
        operation: 'DELETE',
        recordId: existing.id,
        globalId: existing.globalId || existing.id,
        payload: { id: existing.id, globalId: existing.globalId || existing.id, syncFlag: 2 },
        userId: ownerUid,
        branchId: existing.branchId,
        nowIso,
      }),
    }));
    pushToast('info', 'تم حذف سجل الموظف.');
  };

  const postMonthlyPayroll = (
    monthIso: string,
    options?: { applyAttendanceAdjustments?: boolean; customAdjustments?: Record<string, number> }
  ) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    if (!hasBranchPermission(currentUser, workingBranchId, 'canManageAttendance')) {
      return { ok: false, error: 'لا تملك صلاحية ترحيل الرواتب في هذا الفرع.' };
    }
    const eligible = state.employees.filter(
      (e) => e.branchId === workingBranchId && e.isActive && e.lastPaidMonth !== monthIso
    );
    if (eligible.length === 0) {
      return { ok: false, error: `تم صرف رواتب جميع موظفي هذا الفرع لشهر ${monthIso} مسبقاً.` };
    }
    const cb = state.cashboxes.find((c) => c.branchId === workingBranchId && c.isPrimary) ?? state.cashboxes.find((c) => c.branchId === workingBranchId);
    const salaryAcc = state.accounts.find((a) => a.category === 'expense' && a.name.includes('رواتب')) ?? state.accounts.find((a) => a.category === 'expense');
    if (!cb || !salaryAcc) return { ok: false, error: 'تعذر إيجاد صندوق نقدي أو حساب مصروف رواتب للفرع.' };

    const prefix = `PY-${monthIso.replace('-', '')}-`;
    let maxSeq = 0;
    for (const v of state.vouchers) {
      if (v.voucherNumber.startsWith(prefix)) {
        const n = Number(v.voucherNumber.slice(prefix.length));
        if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
      }
    }

    const brObj = state.branches.find((b) => b.id === workingBranchId) ?? null;
    const brIndex = Math.max(1, state.branches.findIndex((b) => b.id === workingBranchId) + 1);
    const numCfg = getResolvedNumbering(state.settings);
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    let totalPaid = 0;
    const newVouchers: Voucher[] = [];
    const paidEmpIds = new Set<string>();
    const usedVoucherNumbers = state.vouchers
      .filter(
        (v) =>
          v.type === 'salary_payment' &&
          (numCfg.salary_payment.includeBranchCode ? true : v.branchId === workingBranchId)
      )
      .map((v) => v.voucherNumber);
    eligible.forEach((emp) => {
      let attendanceAdj = 0;
      let attNote = '';
      if (options?.customAdjustments && typeof options.customAdjustments[emp.id] === 'number') {
        attendanceAdj = roundMoney(options.customAdjustments[emp.id]);
      } else if (options?.applyAttendanceAdjustments) {
        const sched = getResolvedWorkSchedule(state.settings, brObj, emp);
        const summary = computeMonthlyAttendanceSummary({
          employee: emp,
          monthIso,
          records: state.attendanceRecords || [],
          holidays: state.holidays || [],
          schedule: sched,
          todayIso,
          hourlyDelayPenalty: state.settings.hourlyDelayPenalty ?? 500,
          employeeVouchers: state.vouchers,
        });
        attendanceAdj = roundMoney(
          -summary.absenceDeductionAmount -
            summary.halfDayDeductionAmount -
            summary.delayPenaltyAmount -
            summary.excessDailyExpenseDeduction -
            summary.withdrawnThisMonth
        );
      }
      if (attendanceAdj !== 0) {
        attNote =
          attendanceAdj > 0
            ? ` (تسوية مضافة: +${attendanceAdj})`
            : ` (بعد خصم غياب/تأخير/زيادة خرج/سلف: ${attendanceAdj})`;
      }

      const net = Math.max(0, roundMoney(emp.baseSalary + emp.allowances - emp.deductions + attendanceAdj));
      if (net <= 0) return;
      paidEmpIds.add(emp.id);
      const voucherNumber = generateNextSmartCode({
        docKey: 'salary_payment',
        config: numCfg,
        existingCodes: usedVoucherNumbers,
        branch: brObj,
        branchIndex: brIndex,
        dateIso: todayIso,
      });
      usedVoucherNumbers.push(voucherNumber);
      totalPaid = roundMoney(totalPaid + net);
      newVouchers.push(
        stampSyncMetadata(
          {
            id: makeId('vch'),
            uuid: generateUuid(),
            voucherNumber,
            type: 'salary_payment',
            branchId: workingBranchId,
            date: todayIso,
            cashboxId: cb.id,
            accountId: salaryAcc.id,
            partyName: emp.fullName,
            recipientName: emp.fullName,
            expenseCategoryId: 'exp-salaries',
            expenseCategoryName: 'سُلف ورواتب',
            amount: net,
            direction: 'out',
            reference: monthIso,
            notes: `صرف راتب شهر ${monthIso} — ${emp.jobTitle}${attNote}`,
            createdByUserId: currentUser.id,
            createdByName: currentUser.fullName,
            createdAt: nowIso,
            updatedAt: nowIso,
            version: 1,
            isSynced: false,
            isModifiedAfterSync: false,
            isDeletedAfterSync: false,
            frozenForReview: false,
          },
          { userId: ownerUid, branchId: workingBranchId, nowIso }
        )
      );
    });

    if (newVouchers.length === 0) {
      return { ok: false, error: 'صافي الراتب المستحق يساوي صفراً لجميع الموظفين المؤهلين بعد الخصومات.' };
    }

    setState((prev) => {
      const updatedEmployees: EmployeeRecord[] = [];
      const nextEmployees = prev.employees.map((e) => {
        if (!paidEmpIds.has(e.id)) return e;
        const updatedEmp: EmployeeRecord = {
          ...e,
          lastPaidMonth: monthIso,
          syncFlag: 0 as const,
          updatedAt: nowIso,
        };
        updatedEmployees.push(updatedEmp);
        return updatedEmp;
      });
      let nextOutbox = prev.syncOutbox;
      for (const nv of newVouchers) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'expenses',
          operation: 'INSERT',
          recordId: nv.id,
          globalId: nv.globalId || nv.uuid!,
          payload: nv,
          userId: ownerUid,
          branchId: workingBranchId,
          nowIso,
        });
      }
      for (const ue of updatedEmployees) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'employees',
          operation: 'UPDATE',
          recordId: ue.id,
          globalId: ue.globalId || ue.id,
          payload: ue,
          userId: ownerUid,
          branchId: ue.branchId,
          nowIso,
        });
      }

      let updatedCashbox: Cashbox | null = null;
      const nextCashboxes = prev.cashboxes.map((c) => {
        if (c.id !== cb.id) return c;
        updatedCashbox = {
          ...c,
          balance: roundMoney(c.balance - totalPaid),
          syncFlag: 0 as const,
          updatedAt: nowIso,
        };
        return updatedCashbox;
      });
      if (updatedCashbox) {
        const cbRec: Cashbox = updatedCashbox;
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'cashboxes',
          operation: 'UPDATE',
          recordId: cbRec.id,
          globalId: cbRec.globalId || cbRec.id,
          payload: cbRec,
          userId: ownerUid,
          branchId: cbRec.branchId,
          nowIso,
        });
      }

      return {
        ...prev,
        vouchers: [...newVouchers, ...prev.vouchers],
        cashboxes: nextCashboxes,
        accounts: prev.accounts.map((a) => (a.id === salaryAcc.id ? { ...a, balance: roundMoney(a.balance + totalPaid) } : a)),
        employees: nextEmployees,
        syncOutbox: nextOutbox,
        auditLogs: [
          makeAudit(
            currentUser,
            'create',
            'ترحيل مسير رواتب',
            `pay-${monthIso}`,
            `رواتب ${monthIso}`,
            null,
            `عدد الموظفين: ${newVouchers.length} | الإجمالي: ${totalPaid}${options?.applyAttendanceAdjustments ? ' | مربوط بفارق الدوام' : ''}`,
            workingBranchId
          ),
          ...prev.auditLogs,
        ],
      };
    });
    pushToast('success', `تم ترحيل رواتب ${newVouchers.length} موظفاً بإجمالي ${totalPaid.toLocaleString('en-US')} ${state.settings.currencySymbol}.`);
    return { ok: true, count: newVouchers.length, total: totalPaid };
  };

  // --- Attendance, Permissions & Holidays ---
  const checkInEmployee = (employeeId: string, dateIso: string, timeHHMM?: string, notes?: string) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const emp = state.employees.find((e) => e.id === employeeId);
    if (!emp) return { ok: false, error: 'الموظف غير موجود.' };
    if (!hasBranchPermission(currentUser, emp.branchId, 'canManageAttendance')) {
      return { ok: false, error: 'لا تملك صلاحية تسجيل الدوام في هذا الفرع.' };
    }
    const br = state.branches.find((b) => b.id === emp.branchId) ?? null;
    const sched = getResolvedWorkSchedule(state.settings, br, emp);
    const hol = checkIsHoliday(dateIso, emp.branchId, emp.id, sched, state.holidays || []);
    const actualIn = (timeHHMM || getCurrentTimeHHMM()).trim();

    const existing = (state.attendanceRecords || []).find(
      (r) => r.employeeId === employeeId && r.date === dateIso
    );
    const perms = existing?.permissions || [];
    const metrics = recalculateAttendanceMetrics({
      checkInTime: actualIn,
      checkOutTime: existing?.checkOutTime,
      permissions: perms,
      schedule: sched,
      isHoliday: hol.isHoliday,
    });

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const dailyCap = computeDailyExpenseCapForStatus(emp.dailyExpenseAllowance, metrics.status);
    const record: AttendanceRecord = stampSyncMetadata(
      {
        id: existing?.id || makeId('att'),
        branchId: emp.branchId,
        employeeId: emp.id,
        date: dateIso,
        checkInTime: actualIn,
        checkOutTime: existing?.checkOutTime,
        ...metrics,
        dailyExpenseCapAmount: dailyCap,
        dailyExpensePaidAmount: existing?.dailyExpensePaidAmount,
        dailyExpenseSettled: existing?.dailyExpenseSettled,
        dailyExpenseCashboxId: existing?.dailyExpenseCashboxId,
        dailyExpenseVoucherId: existing?.dailyExpenseVoucherId,
        dailyExpenseOverdrawAmount: existing?.dailyExpenseOverdrawAmount,
        dailyExpenseOverdrawStatus: existing?.dailyExpenseOverdrawStatus,
        dailyExpenseOverdrawApprovedByUserId: existing?.dailyExpenseOverdrawApprovedByUserId,
        dailyExpenseOverdrawApprovedByName: existing?.dailyExpenseOverdrawApprovedByName,
        dailyExpenseOverdrawDecisionAt: existing?.dailyExpenseOverdrawDecisionAt,
        dailyExpenseOverdrawReason: existing?.dailyExpenseOverdrawReason,
        permissions: perms,
        notes: notes?.trim() || existing?.notes || (hol.label ? `دوام إضافي في: ${hol.label}` : undefined),
        recordedByUserId: currentUser.id,
        recordedByName: currentUser.fullName,
        updatedAt: nowIso,
      },
      { userId: ownerUid, branchId: emp.branchId, nowIso }
    );

    setState((prev) => {
      const list = prev.attendanceRecords || [];
      return {
        ...prev,
        attendanceRecords: existing
          ? list.map((r) => (r.id === record.id ? record : r))
          : [record, ...list],
        syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'attendance_records',
          operation: existing ? 'UPDATE' : 'INSERT',
          recordId: record.id,
          globalId: record.globalId!,
          payload: record,
          userId: ownerUid,
          branchId: emp.branchId,
          nowIso,
        }),
        auditLogs: [
          makeAudit(
            currentUser,
            existing ? 'update' : 'create',
            metrics.status === 'half_day' ? 'تسجيل حضور (نصف يوم)' : 'تسجيل حضور',
            record.id,
            `${emp.fullName} (${dateIso})`,
            existing?.checkInTime || null,
            `حضور: ${actualIn}${metrics.status === 'half_day' ? ' (نصف يوم — سقف الخرج نصف اليومي)' : metrics.lateMinutes > 0 ? ` — تأخير: ${formatMinutesArabic(metrics.lateMinutes)}` : ''}${hol.isHoliday ? ' (يوم عطلة - إضافي)' : ''}`,
            emp.branchId
          ),
          ...prev.auditLogs,
        ],
      };
    });

    const allowNote =
      !existing && dailyCap > 0
        ? ` · سقف الخرج المستحق لليوم (${dailyCap.toLocaleString('en-US')} ${state.settings.currencySymbol})`
        : '';

    if (hol.isHoliday) {
      pushToast('info', `تم تسجيل حضور ${emp.fullName} في يوم عطلة (${hol.label}) — يُحسب كدوام إضافي${allowNote}.`);
    } else if (metrics.status === 'half_day') {
      pushToast('warning', `تم تسجيل ${emp.fullName} الساعة ${actualIn} — حُسب تلقائياً (نصف يوم) ونصف سقف الخرج${allowNote}.`);
    } else if (metrics.lateMinutes > 0) {
      pushToast('warning', `تم تسجيل حضور ${emp.fullName} الساعة ${actualIn} — تأخير: ${formatMinutesArabic(metrics.lateMinutes)}${allowNote}.`);
    } else {
      pushToast('success', `تم تسجيل حضور ${emp.fullName} في الوقت الرسمي (${actualIn})${allowNote}.`);
    }
    return { ok: true, record, lateMinutes: metrics.lateMinutes };
  };

  const addAttendancePermission = (input: {
    employeeId: string;
    dateIso: string;
    outTime: string;
    returnTime?: string;
    reason: string;
  }) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    if (!input.reason.trim()) {
      return { ok: false, error: 'خانة سبب الاستئذان / الظرف الطارئ إجبارية.' };
    }
    if (!input.outTime.trim()) {
      return { ok: false, error: 'يرجى تحديد وقت الخروج المستأذن.' };
    }
    if (input.returnTime?.trim() && input.returnTime.trim() <= input.outTime.trim()) {
      return { ok: false, error: 'وقت العودة يجب أن يكون بعد وقت الخروج المستأذن.' };
    }
    const emp = state.employees.find((e) => e.id === input.employeeId);
    if (!emp) return { ok: false, error: 'الموظف غير موجود.' };
    if (!hasBranchPermission(currentUser, emp.branchId, 'canManageAttendance')) {
      return { ok: false, error: 'لا تملك صلاحية تسجيل الاستئذان في هذا الفرع.' };
    }
    const br = state.branches.find((b) => b.id === emp.branchId) ?? null;
    const sched = getResolvedWorkSchedule(state.settings, br, emp);
    const hol = checkIsHoliday(input.dateIso, emp.branchId, emp.id, sched, state.holidays || []);

    const existing = (state.attendanceRecords || []).find(
      (r) => r.employeeId === input.employeeId && r.date === input.dateIso
    );
    const dur = computePermissionDurationMinutes(
      input.outTime,
      input.returnTime?.trim() || undefined,
      existing?.checkOutTime || sched.endTime
    );
    const newPerm: AttendancePermissionEntry = {
      id: makeId('prm'),
      outTime: input.outTime.trim(),
      returnTime: input.returnTime?.trim() || undefined,
      durationMinutes: dur,
      reason: input.reason.trim(),
      recordedByName: currentUser.fullName,
      createdAt: new Date().toISOString(),
    };
    const nextPerms = [...(existing?.permissions || []), newPerm];
    const effectiveCheckIn = existing?.checkInTime || sched.startTime;
    const metrics = recalculateAttendanceMetrics({
      checkInTime: effectiveCheckIn,
      checkOutTime: existing?.checkOutTime,
      permissions: nextPerms,
      schedule: sched,
      isHoliday: hol.isHoliday,
    });

    const record: AttendanceRecord = {
      id: existing?.id || makeId('att'),
      branchId: emp.branchId,
      employeeId: emp.id,
      date: input.dateIso,
      checkInTime: effectiveCheckIn,
      checkOutTime: existing?.checkOutTime,
      ...metrics,
      permissions: nextPerms,
      notes: existing?.notes,
      recordedByUserId: currentUser.id,
      recordedByName: currentUser.fullName,
      updatedAt: new Date().toISOString(),
    };

    setState((prev) => {
      const list = prev.attendanceRecords || [];
      return {
        ...prev,
        attendanceRecords: existing
          ? list.map((r) => (r.id === record.id ? record : r))
          : [record, ...list],
        auditLogs: [
          makeAudit(
            currentUser,
            'create',
            'استئذان / ظرف طارئ',
            record.id,
            `${emp.fullName} (${input.dateIso})`,
            null,
            `من ${newPerm.outTime}${newPerm.returnTime ? ` إلى ${newPerm.returnTime}` : ''} (${formatMinutesArabic(dur)}) — السبب: ${newPerm.reason}`,
            emp.branchId
          ),
          ...prev.auditLogs,
        ],
      };
    });
    pushToast('info', `تم تسجيل استئذان ${emp.fullName} (${formatMinutesArabic(dur)}).`);
    return { ok: true };
  };

  const returnFromPermission = (recordId: string, permissionId: string, returnTime: string) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const existing = (state.attendanceRecords || []).find((r) => r.id === recordId);
    if (!existing) return { ok: false, error: 'سجل الدوام غير موجود.' };
    const emp = state.employees.find((e) => e.id === existing.employeeId);
    if (!emp) return { ok: false, error: 'الموظف غير موجود.' };
    if (!hasBranchPermission(currentUser, emp.branchId, 'canManageAttendance')) {
      return { ok: false, error: 'لا تملك صلاحية تعديل سجلات الاستئذان في هذا الفرع.' };
    }
    const br = state.branches.find((b) => b.id === emp.branchId) ?? null;
    const sched = getResolvedWorkSchedule(state.settings, br, emp);
    const hol = checkIsHoliday(existing.date, emp.branchId, emp.id, sched, state.holidays || []);

    const targetPerm = existing.permissions.find((p) => p.id === permissionId);
    if (!targetPerm) return { ok: false, error: 'سجل الاستئذان غير موجود.' };
    if (!returnTime.trim() || returnTime.trim() <= targetPerm.outTime) {
      return { ok: false, error: 'وقت العودة يجب أن يكون بعد وقت الخروج المستأذن.' };
    }

    const nextPerms = existing.permissions.map((p) => {
      if (p.id !== permissionId) return p;
      const dur = computePermissionDurationMinutes(p.outTime, returnTime.trim(), sched.endTime);
      return { ...p, returnTime: returnTime.trim(), durationMinutes: dur };
    });
    const metrics = recalculateAttendanceMetrics({
      checkInTime: existing.checkInTime,
      checkOutTime: existing.checkOutTime,
      permissions: nextPerms,
      schedule: sched,
      isHoliday: hol.isHoliday,
    });

    setState((prev) => ({
      ...prev,
      attendanceRecords: (prev.attendanceRecords || []).map((r) =>
        r.id === recordId ? { ...r, ...metrics, permissions: nextPerms, updatedAt: new Date().toISOString() } : r
      ),
    }));
    pushToast('success', `تم تسجيل عودة ${emp.fullName} الساعة ${returnTime}.`);
    return { ok: true };
  };

  const checkOutEmployee = (employeeId: string, dateIso: string, timeHHMM?: string) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const emp = state.employees.find((e) => e.id === employeeId);
    if (!emp) return { ok: false, error: 'الموظف غير موجود.' };
    if (!hasBranchPermission(currentUser, emp.branchId, 'canManageAttendance')) {
      return { ok: false, error: 'لا تملك صلاحية تسجيل الانصراف في هذا الفرع.' };
    }
    const existing = (state.attendanceRecords || []).find(
      (r) => r.employeeId === employeeId && r.date === dateIso
    );
    if (!existing || !existing.checkInTime) {
      return { ok: false, error: 'يجب تسجيل حضور الموظف أولاً قبل تسجيل الانصراف.' };
    }
    const br = state.branches.find((b) => b.id === emp.branchId) ?? null;
    const sched = getResolvedWorkSchedule(state.settings, br, emp);
    const hol = checkIsHoliday(dateIso, emp.branchId, emp.id, sched, state.holidays || []);
    const actualOut = (timeHHMM || getCurrentTimeHHMM()).trim();

    const updatedPerms = existing.permissions.map((p) => {
      if (p.returnTime) return p;
      return {
        ...p,
        durationMinutes: computePermissionDurationMinutes(p.outTime, undefined, actualOut),
      };
    });
    const metrics = recalculateAttendanceMetrics({
      checkInTime: existing.checkInTime,
      checkOutTime: actualOut,
      permissions: updatedPerms,
      schedule: sched,
      isHoliday: hol.isHoliday,
    });

    const updated: AttendanceRecord = {
      ...existing,
      checkOutTime: actualOut,
      permissions: updatedPerms,
      ...metrics,
      updatedAt: new Date().toISOString(),
    };

    setState((prev) => ({
      ...prev,
      attendanceRecords: (prev.attendanceRecords || []).map((r) => (r.id === existing.id ? updated : r)),
      auditLogs: [
        makeAudit(
          currentUser,
          'update',
          'تسجيل انصراف',
          updated.id,
          `${emp.fullName} (${dateIso})`,
          existing.checkOutTime || null,
          `انصراف: ${actualOut} — الصافي: ${formatMinutesArabic(metrics.actualWorkedMinutes)}`,
          emp.branchId
        ),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', `تم إغلاق دوام ${emp.fullName} — صافي الساعات الفعلية: ${formatMinutesArabic(metrics.actualWorkedMinutes)}.`);
    return { ok: true, record: updated };
  };

  const markEmployeeAbsent = (employeeId: string, dateIso: string, notes?: string) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const emp = state.employees.find((e) => e.id === employeeId);
    if (!emp) return { ok: false, error: 'الموظف غير موجود.' };
    if (!hasBranchPermission(currentUser, emp.branchId, 'canManageAttendance')) {
      return { ok: false, error: 'لا تملك صلاحية تسجيل الغياب في هذا الفرع.' };
    }
    const br = state.branches.find((b) => b.id === emp.branchId) ?? null;
    const sched = getResolvedWorkSchedule(state.settings, br, emp);
    const hol = checkIsHoliday(dateIso, emp.branchId, emp.id, sched, state.holidays || []);
    if (hol.isHoliday) {
      return { ok: false, error: `لا يمكن تسجيل غياب في يوم عطلة معتمدة (${hol.label}).` };
    }
    const existing = (state.attendanceRecords || []).find(
      (r) => r.employeeId === employeeId && r.date === dateIso
    );
    const metrics = recalculateAttendanceMetrics({
      permissions: [],
      schedule: sched,
      isHoliday: false,
      explicitAbsent: true,
    });
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const record: AttendanceRecord = stampSyncMetadata(
      {
        id: existing?.id || makeId('att'),
        branchId: emp.branchId,
        employeeId: emp.id,
        date: dateIso,
        ...metrics,
        permissions: [],
        notes: notes?.trim() || 'غياب',
        recordedByUserId: currentUser.id,
        recordedByName: currentUser.fullName,
        updatedAt: nowIso,
      },
      { userId: ownerUid, branchId: emp.branchId, nowIso }
    );
    setState((prev) => {
      const list = prev.attendanceRecords || [];
      return {
        ...prev,
        attendanceRecords: existing ? list.map((r) => (r.id === record.id ? record : r)) : [record, ...list],
        syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'attendance_records',
          operation: existing ? 'UPDATE' : 'INSERT',
          recordId: record.id,
          globalId: record.globalId!,
          payload: record,
          userId: ownerUid,
          branchId: emp.branchId,
          nowIso,
        }),
        auditLogs: [
          makeAudit(
            currentUser,
            existing ? 'update' : 'create',
            'تسجيل غياب موظف',
            record.id,
            `${emp.fullName} (${dateIso})`,
            existing?.status || null,
            record.notes || 'غياب',
            emp.branchId
          ),
          ...prev.auditLogs,
        ],
      };
    });
    pushToast('warning', `تم تسجيل غياب ${emp.fullName} ليوم ${dateIso} — لا يُحتسب له مصروف يومي لهذا اليوم.`);
    return { ok: true };
  };

  const markEmployeeHalfDay: StoreContextValue['markEmployeeHalfDay'] = (employeeId, dateIso, notes) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const emp = state.employees.find((e) => e.id === employeeId);
    if (!emp) return { ok: false, error: 'الموظف غير موجود.' };
    if (!hasBranchPermission(currentUser, emp.branchId, 'canManageAttendance')) {
      return { ok: false, error: 'لا تملك صلاحية تعديل حالة الدوام في هذا الفرع.' };
    }
    const br = state.branches.find((b) => b.id === emp.branchId) ?? null;
    const sched = getResolvedWorkSchedule(state.settings, br, emp);
    const hol = checkIsHoliday(dateIso, emp.branchId, emp.id, sched, state.holidays || []);
    if (hol.isHoliday) {
      return { ok: false, error: `لا يمكن تسجيل نصف يوم في يوم عطلة معتمدة (${hol.label}).` };
    }
    const existing = (state.attendanceRecords || []).find(
      (r) => r.employeeId === employeeId && r.date === dateIso
    );
    const effectiveCheckIn = existing?.checkInTime || sched.halfDayCutoffTime || '12:00';
    const metrics = recalculateAttendanceMetrics({
      checkInTime: effectiveCheckIn,
      checkOutTime: existing?.checkOutTime,
      permissions: existing?.permissions || [],
      schedule: sched,
      isHoliday: false,
      explicitHalfDay: true,
    });
    const halfCap = computeDailyExpenseCapForStatus(emp.dailyExpenseAllowance, 'half_day');
    const paidAlready = existing?.dailyExpensePaidAmount || 0;
    const { overdrawAmount } = computeWorkerDailyExpenseOverdraw({
      dailyCap: halfCap,
      projectedPaidTotal: paidAlready,
    });
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const record: AttendanceRecord = stampSyncMetadata(
      {
        id: existing?.id || makeId('att'),
        branchId: emp.branchId,
        employeeId: emp.id,
        date: dateIso,
        checkInTime: effectiveCheckIn,
        checkOutTime: existing?.checkOutTime,
        ...metrics,
        dailyExpenseCapAmount: halfCap,
        dailyExpensePaidAmount: existing?.dailyExpensePaidAmount,
        dailyExpenseSettled: existing?.dailyExpenseSettled,
        dailyExpenseCashboxId: existing?.dailyExpenseCashboxId,
        dailyExpenseVoucherId: existing?.dailyExpenseVoucherId,
        dailyExpenseOverdrawAmount: overdrawAmount > 0 ? overdrawAmount : 0,
        dailyExpenseOverdrawStatus: overdrawAmount > 0 ? (existing?.dailyExpenseOverdrawStatus || 'pending') : undefined,
        permissions: existing?.permissions || [],
        notes: notes?.trim() || existing?.notes || 'نصف يوم',
        recordedByUserId: currentUser.id,
        recordedByName: currentUser.fullName,
        updatedAt: nowIso,
      },
      { userId: ownerUid, branchId: emp.branchId, nowIso }
    );
    setState((prev) => {
      const list = prev.attendanceRecords || [];
      return {
        ...prev,
        attendanceRecords: existing ? list.map((r) => (r.id === record.id ? record : r)) : [record, ...list],
        syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'attendance_records',
          operation: existing ? 'UPDATE' : 'INSERT',
          recordId: record.id,
          globalId: record.globalId!,
          payload: record,
          userId: ownerUid,
          branchId: emp.branchId,
          nowIso,
        }),
        auditLogs: [
          makeAudit(
            currentUser,
            existing ? 'update' : 'create',
            'تسجيل نصف يوم',
            record.id,
            `${emp.fullName} (${dateIso})`,
            existing?.status || null,
            `نصف يوم — سقف الخرج: ${halfCap.toLocaleString('en-US')} ${prev.settings.currencySymbol}`,
            emp.branchId
          ),
          ...prev.auditLogs,
        ],
      };
    });
    pushToast('warning', `تم تحويل دوام ${emp.fullName} ليوم ${dateIso} إلى «نصف يوم» — خُفّض سقف الخرج إلى ${halfCap.toLocaleString('en-US')} ${state.settings.currencySymbol}.`);
    return { ok: true, record };
  };

  const markUnmarkedAbsentForDate = (dateIso: string) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    if (!hasBranchPermission(currentUser, workingBranchId, 'canManageAttendance')) {
      return { ok: false, error: 'لا تملك صلاحية تثبيت الغياب في هذا الفرع.' };
    }
    const scoped = scopeByBranch(state.employees, activeBranchId, currentUser.role, workingBranchId).filter(
      (e) => e.isActive
    );
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const createdRecords: AttendanceRecord[] = [];

    for (const emp of scoped) {
      const existing = (state.attendanceRecords || []).find(
        (r) => r.employeeId === emp.id && r.date === dateIso
      );
      if (existing) continue;
      const br = state.branches.find((b) => b.id === emp.branchId) ?? null;
      const sched = getResolvedWorkSchedule(state.settings, br, emp);
      const hol = checkIsHoliday(dateIso, emp.branchId, emp.id, sched, state.holidays || []);
      if (hol.isHoliday) continue;

      const metrics = recalculateAttendanceMetrics({
        permissions: [],
        schedule: sched,
        isHoliday: false,
        explicitAbsent: true,
      });
      createdRecords.push(
        stampSyncMetadata(
          {
            id: makeId('att'),
            branchId: emp.branchId,
            employeeId: emp.id,
            date: dateIso,
            ...metrics,
            permissions: [],
            notes: 'غياب تلقائي (غير مسجل حتى نهاية الدوام)',
            recordedByUserId: currentUser.id,
            recordedByName: currentUser.fullName,
            updatedAt: nowIso,
          },
          { userId: ownerUid, branchId: emp.branchId, nowIso }
        )
      );
    }

    if (createdRecords.length === 0) {
      pushToast('info', `جميع الموظفين النشطين ليوم ${dateIso} مسجلون مسبقاً أو في عطلة معتمدة.`);
      return { ok: true, markedCount: 0 };
    }

    setState((prev) => {
      let nextOutbox = prev.syncOutbox;
      for (const rec of createdRecords) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'attendance_records',
          operation: 'INSERT',
          recordId: rec.id,
          globalId: rec.globalId!,
          payload: rec,
          userId: ownerUid,
          branchId: rec.branchId,
          nowIso,
        });
      }
      return {
        ...prev,
        attendanceRecords: [...createdRecords, ...(prev.attendanceRecords || [])],
        syncOutbox: nextOutbox,
        auditLogs: [
          makeAudit(
            currentUser,
            'create',
            'تثبيت غياب جماعي',
            `att-bulk-${dateIso}`,
            dateIso,
            null,
            `تثبيت غياب ${createdRecords.length} موظفاً غير مسجلين ليوم ${dateIso}`,
            workingBranchId
          ),
          ...prev.auditLogs,
        ],
      };
    });

    pushToast('warning', `تم تثبيت غياب ${createdRecords.length} موظفاً غير مسجلين ليوم ${dateIso} دون مصروف يومي.`);
    return { ok: true, markedCount: createdRecords.length };
  };

  const payEmployeeDailyExpense: StoreContextValue['payEmployeeDailyExpense'] = (input) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const emp = state.employees.find((e) => e.id === input.employeeId);
    if (!emp) return { ok: false, error: 'الموظف غير موجود.' };
    if (!hasBranchPermission(currentUser, emp.branchId, 'canManageAttendance')) {
      return { ok: false, error: 'لا تملك صلاحية صرف المصروف اليومي في هذا الفرع.' };
    }
    const existing = (state.attendanceRecords || []).find(
      (r) => r.employeeId === emp.id && r.date === input.dateIso
    );
    if (!existing || existing.status === 'absent' || !existing.checkInTime) {
      return {
        ok: false,
        error: `لا يمكن صرف مصروف يومي للموظف «${emp.fullName}» لأنه غائب أو لم يُسجّل حضوره بتاريخ ${input.dateIso}.`,
      };
    }

    const amount = roundMoney(Number(input.amount));
    if (!Number.isFinite(amount) || amount < 0) {
      return { ok: false, error: 'أدخل مبلغ مصروف يومي صحيح (0 أو أكثر).' };
    }
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);

    if (amount === 0) {
      if ((existing.dailyExpensePaidAmount || 0) > 0) {
        return {
          ok: false,
          error: `تم صرف ${existing.dailyExpensePaidAmount?.toLocaleString('en-US')} مسبقاً من الصندوق لهذا اليوم.`,
        };
      }
      const updatedAtt: AttendanceRecord = stampSyncMetadata(
        {
          ...existing,
          dailyExpensePaidAmount: 0,
          dailyExpenseSettled: true,
          notes: input.notes?.trim() || existing.notes || 'لم يستلم مصروفاً يومياً',
          updatedAt: nowIso,
        },
        { userId: ownerUid, branchId: emp.branchId, syncFlag: 0, nowIso }
      );
      setState((prev) => ({
        ...prev,
        attendanceRecords: (prev.attendanceRecords || []).map((r) => (r.id === updatedAtt.id ? updatedAtt : r)),
        syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'attendance_records',
          operation: 'UPDATE',
          recordId: updatedAtt.id,
          globalId: updatedAtt.globalId || updatedAtt.id,
          payload: updatedAtt,
          userId: ownerUid,
          branchId: emp.branchId,
          nowIso,
        }),
      }));
      pushToast('info', `تم تثبيت عدم أخذ مصروف يومي للموظف ${emp.fullName} بتاريخ ${input.dateIso}.`);
      return { ok: true };
    }

    const cb = state.cashboxes.find((c) => c.id === input.cashboxId);
    if (!cb) return { ok: false, error: 'يرجى اختيار الصندوق المراد الصرف منه.' };
    if (cb.branchId !== emp.branchId && currentUser.role !== 'admin') {
      return { ok: false, error: 'يجب الصرف من صندوق نفس الفرع.' };
    }
    if (cb.balance < amount && currentUser.role !== 'admin') {
      return {
        ok: false,
        error: `رصيد الصندوق «${cb.name}» (${cb.balance.toLocaleString('en-US')}) أقل من مبلغ الصرف (${amount.toLocaleString('en-US')}).`,
      };
    }

    const ensuredAccounts = ensureEssentialChartOfAccounts(state.accounts);
    const workerExpenseAcc =
      resolveWorkerExpensesAccount(ensuredAccounts, emp.branchId) ??
      ensuredAccounts.find((a) => a.category === 'expense' && !a.isGroup);

    const dailyCap = computeDailyExpenseCapForStatus(emp.dailyExpenseAllowance, existing.status);
    const projectedPaidTotal = roundMoney((existing.dailyExpensePaidAmount || 0) + amount);
    const { overdrawAmount, exceedsCap } = computeWorkerDailyExpenseOverdraw({
      dailyCap,
      projectedPaidTotal,
    });

    const brObj = state.branches.find((b) => b.id === emp.branchId) ?? null;
    const brIndex = Math.max(1, state.branches.findIndex((b) => b.id === emp.branchId) + 1);
    const numCfg = getResolvedNumbering(state.settings);
    const voucherNumber = generateNextSmartCode({
      docKey: 'general_expense',
      config: numCfg,
      existingCodes: state.vouchers
        .filter(
          (v) =>
            v.type === 'general_expense' &&
            (numCfg.general_expense.includeBranchCode ? true : v.branchId === emp.branchId)
        )
        .map((v) => v.voucherNumber),
      branch: brObj,
      branchIndex: brIndex,
      dateIso: input.dateIso,
    });

    const newVoucher: Voucher = stampSyncMetadata(
      {
        id: makeId('vch'),
        uuid: generateUuid(),
        voucherNumber,
        type: 'general_expense',
        branchId: emp.branchId,
        date: input.dateIso,
        cashboxId: cb.id,
        accountId: workerExpenseAcc?.id || 'acc-509',
        partyName: emp.fullName,
        recipientName: emp.fullName,
        expenseCategoryId: WORKER_EXPENSE_CATEGORY_ID,
        expenseCategoryName: WORKER_EXPENSE_CATEGORY_NAME,
        amount,
        direction: 'out',
        reference: `خرج يومي ${input.dateIso}`,
        notes:
          input.notes?.trim() ||
          `صرف خرجيات عمال — ${emp.fullName} (${existing.status === 'half_day' ? 'نصف يوم' : 'حضور'} ${input.dateIso})${exceedsCap ? ` · زيادة عن السقف: ${overdrawAmount.toLocaleString('en-US')}` : ''}`,
        createdByUserId: currentUser.id,
        createdByName: currentUser.fullName,
        createdAt: nowIso,
        updatedAt: nowIso,
        version: 1,
        isSynced: false,
        isModifiedAfterSync: false,
        isDeletedAfterSync: false,
        frozenForReview: false,
      },
      { userId: ownerUid, branchId: emp.branchId, nowIso }
    );

    const updatedAtt: AttendanceRecord = stampSyncMetadata(
      {
        ...existing,
        dailyExpenseCapAmount: dailyCap,
        dailyExpensePaidAmount: projectedPaidTotal,
        dailyExpenseCashboxId: cb.id,
        dailyExpenseVoucherId: newVoucher.id,
        dailyExpenseOverdrawAmount: exceedsCap ? overdrawAmount : 0,
        dailyExpenseOverdrawStatus: exceedsCap ? 'pending' : undefined,
        dailyExpenseOverdrawApprovedByUserId: exceedsCap ? undefined : existing.dailyExpenseOverdrawApprovedByUserId,
        dailyExpenseOverdrawApprovedByName: exceedsCap ? undefined : existing.dailyExpenseOverdrawApprovedByName,
        dailyExpenseOverdrawDecisionAt: exceedsCap ? undefined : existing.dailyExpenseOverdrawDecisionAt,
        dailyExpenseOverdrawReason: exceedsCap ? undefined : existing.dailyExpenseOverdrawReason,
        updatedAt: nowIso,
      },
      { userId: ownerUid, branchId: emp.branchId, syncFlag: 0, nowIso }
    );

    setState((prev) => {
      const baseAccounts = ensureEssentialChartOfAccounts(prev.accounts);
      let touchedCb: Cashbox | undefined;
      const nextCashboxes = prev.cashboxes.map((c) => {
        if (c.id !== cb.id) return c;
        touchedCb = { ...c, balance: roundMoney(c.balance - amount), syncFlag: 0 as const, updatedAt: nowIso };
        return touchedCb;
      });
      const nextAccounts = baseAccounts.map((a) =>
        a.id === newVoucher.accountId ? { ...a, balance: roundMoney(a.balance + amount) } : a
      );
      const autoJournal = buildJournalEntryFromVoucher({
        voucher: newVoucher,
        accounts: nextAccounts,
        existingEntries: prev.journalEntries || [],
        actor: { id: currentUser.id, fullName: currentUser.fullName },
        ownerUserId: ownerUid,
      });

      const nextNotifications = [...(prev.appNotifications || [])];
      if (exceedsCap) {
        nextNotifications.unshift(
          makeNotification({
            category: 'expense_limit',
            title: `موافقة أدمن مطلوبة: زيادة خرجيات عمال (${emp.fullName})`,
            message: `تم صرف ${projectedPaidTotal.toLocaleString('en-US')} ${prev.settings.currencySymbol} يوم ${input.dateIso} بينما السقف المستحق ${dailyCap.toLocaleString('en-US')} — الزيادة ${overdrawAmount.toLocaleString('en-US')} ${prev.settings.currencySymbol} بانتظار اعتماد الأدمن (على الشركة أو خصم من الراتب).`,
            branchId: emp.branchId,
            severity: 'urgent',
            referenceNav: 'operations_hub',
            referenceId: emp.id,
          })
        );
      }

      let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'expenses',
        operation: 'INSERT',
        recordId: newVoucher.id,
        globalId: newVoucher.globalId || newVoucher.uuid!,
        payload: newVoucher,
        userId: ownerUid,
        branchId: emp.branchId,
        nowIso,
      });
      if (touchedCb) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'cashboxes',
          operation: 'UPDATE',
          recordId: touchedCb.id,
          globalId: touchedCb.globalId || touchedCb.id,
          payload: touchedCb,
          userId: ownerUid,
          branchId: touchedCb.branchId,
          nowIso,
        });
      }
      nextOutbox = enqueueOutboxEntry(nextOutbox, {
        tableName: 'attendance_records',
        operation: 'UPDATE',
        recordId: updatedAtt.id,
        globalId: updatedAtt.globalId || updatedAtt.id,
        payload: updatedAtt,
        userId: ownerUid,
        branchId: emp.branchId,
        nowIso,
      });
      if (autoJournal) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'journal_entries',
          operation: 'INSERT',
          recordId: autoJournal.id,
          globalId: autoJournal.globalId!,
          payload: autoJournal,
          userId: ownerUid,
          branchId: emp.branchId,
          nowIso,
        });
      }

      return {
        ...prev,
        vouchers: [newVoucher, ...prev.vouchers],
        cashboxes: nextCashboxes,
        accounts: nextAccounts,
        appNotifications: nextNotifications,
        attendanceRecords: (prev.attendanceRecords || []).map((r) => (r.id === updatedAtt.id ? updatedAtt : r)),
        journalEntries: autoJournal ? [autoJournal, ...(prev.journalEntries || [])] : prev.journalEntries,
        syncOutbox: nextOutbox,
        auditLogs: [
          makeAudit(
            currentUser,
            'create',
            'صرف خرجيات عمال',
            newVoucher.id,
            `${emp.fullName} (${input.dateIso})`,
            null,
            `المبلغ: ${amount} ${prev.settings.currencySymbol} | حساب: خرجيات عمال | الصندوق: ${cb.name}${exceedsCap ? ` | زيادة عن السقف: ${overdrawAmount} (بانتظار موافقة الأدمن)` : ' | ضمن السقف'}`,
            emp.branchId
          ),
          ...prev.auditLogs,
        ],
      };
    });

    if (exceedsCap) {
      pushToast(
        'warning',
        `تم صرف ${amount.toLocaleString('en-US')} ${state.settings.currencySymbol} من «${cb.name}» لحساب خرجيات عمال — توجد زيادة قدرها ${overdrawAmount.toLocaleString('en-US')} ${state.settings.currencySymbol} بانتظار موافقة الأدمن.`
      );
    } else {
      pushToast(
        'success',
        `تم صرف خرجيات عمال (${amount.toLocaleString('en-US')} ${state.settings.currencySymbol}) لـ ${emp.fullName} من «${cb.name}» دون مساس بالراتب الأساسي.`
      );
    }
    return { ok: true, voucher: newVoucher, overdrawAmount };
  };

  const decideDailyExpenseOverdraw: StoreContextValue['decideDailyExpenseOverdraw'] = (input) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const existing = (state.attendanceRecords || []).find((r) => r.id === input.recordId);
    if (!existing) return { ok: false, error: 'سجل الحضور غير موجود.' };
    const emp = state.employees.find((e) => e.id === existing.employeeId);
    if (!emp) return { ok: false, error: 'الموظف غير موجود.' };
    const canApprove =
      currentUser.role === 'admin' ||
      hasBranchPermission(currentUser, emp.branchId, 'canApproveEmployeeOverdraw');
    if (!canApprove) {
      return { ok: false, error: 'اعتماد أو رفض الزيادة عن سقف الخرج محصور في صلاحية الأدمن فقط.' };
    }
    const overdrawAmt = Math.max(0, roundMoney(existing.dailyExpenseOverdrawAmount || 0));
    if (overdrawAmt <= 0) {
      return { ok: false, error: 'لا توجد زيادة عن السقف في هذا السجل.' };
    }
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const updated: AttendanceRecord = stampSyncMetadata(
      {
        ...existing,
        dailyExpenseOverdrawStatus: input.decision,
        dailyExpenseOverdrawApprovedByUserId: currentUser.id,
        dailyExpenseOverdrawApprovedByName: currentUser.fullName,
        dailyExpenseOverdrawDecisionAt: nowIso,
        dailyExpenseOverdrawReason:
          input.reason?.trim() ||
          (input.decision === 'approved_company'
            ? 'اعتماد الزيادة على الشركة (خرجيات عمال)'
            : 'رفض الزيادة — تُخصم من راتب العامل'),
        updatedAt: nowIso,
      },
      { userId: ownerUid, branchId: emp.branchId, syncFlag: 0, nowIso }
    );
    setState((prev) => ({
      ...prev,
      attendanceRecords: (prev.attendanceRecords || []).map((r) => (r.id === updated.id ? updated : r)),
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'attendance_records',
        operation: 'UPDATE',
        recordId: updated.id,
        globalId: updated.globalId || updated.id,
        payload: updated,
        userId: ownerUid,
        branchId: emp.branchId,
        nowIso,
      }),
      auditLogs: [
        makeAudit(
          currentUser,
          'update',
          input.decision === 'approved_company'
            ? 'اعتماد زيادة خرجيات عمال على الشركة'
            : 'رفض زيادة خرجيات عمال (خصم من الراتب)',
          updated.id,
          `${emp.fullName} (${updated.date})`,
          existing.dailyExpenseOverdrawStatus || 'pending',
          `المبلغ: ${overdrawAmt} ${prev.settings.currencySymbol} | السبب: ${updated.dailyExpenseOverdrawReason}`,
          emp.branchId
        ),
        ...prev.auditLogs,
      ],
    }));
    pushToast(
      input.decision === 'approved_company' ? 'success' : 'warning',
      input.decision === 'approved_company'
        ? `تم اعتماد زيادة ${overdrawAmt.toLocaleString('en-US')} ${state.settings.currencySymbol} لـ ${emp.fullName} على حساب الشركة (خرجيات عمال) دون خصم من الراتب.`
        : `تم رفض زيادة ${overdrawAmt.toLocaleString('en-US')} ${state.settings.currencySymbol} لـ ${emp.fullName} — ستُخصم من راتبه الأساسي.`
    );
    return { ok: true, record: updated };
  };

  const deleteAttendanceRecord = (recordId: string) => {
    if (!currentUser) return;
    const existing = (state.attendanceRecords || []).find((r) => r.id === recordId);
    if (!existing) return;
    if (!hasBranchPermission(currentUser, existing.branchId, 'canManageAttendance')) {
      pushToast('error', 'لا تملك صلاحية حذف سجلات الدوام في هذا الفرع.');
      return;
    }
    const empName = existing
      ? state.employees.find((e) => e.id === existing.employeeId)?.fullName || existing.employeeId
      : recordId;
    setState((prev) => ({
      ...prev,
      attendanceRecords: (prev.attendanceRecords || []).filter((r) => r.id !== recordId),
      auditLogs: existing
        ? [
            makeAudit(
              currentUser,
              'delete',
              'حذف سجل دوام',
              recordId,
              `${empName} (${existing.date})`,
              existing.status,
              'تم الحذف',
              existing.branchId
            ),
            ...prev.auditLogs,
          ]
        : prev.auditLogs,
    }));
    pushToast('info', 'تم حذف سجل الدوام.');
  };

  const saveHoliday = (input: Omit<HolidayRecord, 'id' | 'createdByName' | 'createdAt'> & { id?: string }) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'إعداد العُطل والإجازات مسموح لمدير النظام فقط.' };
    }
    if (!input.date || !input.name.trim()) {
      return { ok: false, error: 'يرجى تحديد تاريخ واسم العطلة.' };
    }
    const id = input.id || makeId('hol');
    const record: HolidayRecord = {
      ...input,
      id,
      name: input.name.trim(),
      createdByName: currentUser.fullName,
      createdAt: new Date().toISOString(),
    };
    setState((prev) => {
      const list = prev.holidays || [];
      return {
        ...prev,
        holidays: input.id ? list.map((h) => (h.id === id ? record : h)) : [record, ...list],
        auditLogs: [
          makeAudit(currentUser, input.id ? 'update' : 'create', 'عطلة / إجازة', id, `${record.name} (${record.date})`, null, record.branchId === 'all' ? 'جميع الفروع' : record.branchId, record.branchId === 'all' ? null : record.branchId),
          ...prev.auditLogs,
        ],
      };
    });
    pushToast('success', `تم حفظ العطلة «${record.name}» بتاريخ ${record.date}.`);
    return { ok: true };
  };

  const deleteHoliday = (id: string) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'حذف العُطل مسموح لمدير النظام فقط.' };
    }
    setState((prev) => ({
      ...prev,
      holidays: (prev.holidays || []).filter((h) => h.id !== id),
    }));
    pushToast('info', 'تم حذف العطلة.');
    return { ok: true };
  };

  const updateBranchWorkSchedule = (branchId: string, schedule: WorkScheduleConfig) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'تعديل جدول الدوام الرسمي مسموح لمدير النظام فقط.' };
    }
    setState((prev) => ({
      ...prev,
      branches: prev.branches.map((b) => (b.id === branchId ? { ...b, workSchedule: schedule } : b)),
      auditLogs: [
        makeAudit(currentUser, 'update', 'جدول دوام فرع', branchId, prev.branches.find((b) => b.id === branchId)?.name || branchId, null, `${schedule.startTime} - ${schedule.endTime} (${schedule.requiredDailyHours} س / سماح ${schedule.graceMinutes} د)`, branchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', 'تم تحديث جدول الدوام الرسمي للفرع.');
    return { ok: true };
  };

  const updateEmployeeWorkSchedule = (employeeId: string, schedule: Partial<WorkScheduleConfig> | undefined) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'تعديل جدول دوام الموظف مسموح لمدير النظام فقط.' };
    }
    setState((prev) => ({
      ...prev,
      employees: prev.employees.map((e) => (e.id === employeeId ? { ...e, workSchedule: schedule } : e)),
    }));
    pushToast('success', 'تم تحديث جدول دوام الموظف.');
    return { ok: true };
  };

  // --- Expense Control (Categories & Daily Branch Limits) ---
  const saveExpenseCategory = (input: { id?: string; name: string; description?: string; isActive?: boolean }) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'إدارة بنود المصروفات مسموحة لمدير النظام فقط.' };
    }
    const clean = input.name.trim();
    if (!clean) return { ok: false, error: 'يرجى إدخال اسم البند.' };
    const current = getResolvedExpenseCategories(state.settings);
    const dup = current.find((c) => c.name === clean && c.id !== input.id);
    if (dup) return { ok: false, error: 'يوجد بند مصروف بهذا الاسم مسبقاً.' };
    const id = input.id || makeId('exp');
    const item: ExpenseCategoryItem = {
      id,
      name: clean,
      description: input.description?.trim() || undefined,
      isActive: input.isActive !== false,
    };
    const next = input.id ? current.map((c) => (c.id === id ? { ...c, ...item } : c)) : [...current, item];
    setState((prev) => ({
      ...prev,
      settings: { ...prev.settings, expenseCategories: next },
    }));
    pushToast('success', `تم حفظ بند المصروف «${clean}».`);
    return { ok: true };
  };

  const deleteExpenseCategory = (id: string) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'حذف بنود المصروفات مسموح لمدير النظام فقط.' };
    }
    const current = getResolvedExpenseCategories(state.settings);
    if (current.length <= 1) return { ok: false, error: 'يجب الإبقاء على بند واحد على الأقل.' };
    setState((prev) => ({
      ...prev,
      settings: { ...prev.settings, expenseCategories: current.filter((c) => c.id !== id) },
    }));
    pushToast('info', 'تم حذف بند المصروف.');
    return { ok: true };
  };

  const updateBranchExpenseLimit = (branchId: string, limit: number | null) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'تحديد سقف الصرف اليومي مسموح لمدير النظام فقط.' };
    }
    const cleanLimit = limit !== null && limit > 0 ? roundMoney(limit) : null;
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    setState((prev) => {
      let updatedBranch: Branch | null = null;
      const nextBranches = prev.branches.map((b) => {
        if (b.id !== branchId) return b;
        updatedBranch = { ...b, dailyExpenseLimit: cleanLimit, syncFlag: 0 as const, updatedAt: nowIso };
        return updatedBranch;
      });
      const nextOutbox = updatedBranch
        ? enqueueOutboxEntry(prev.syncOutbox, {
            tableName: 'branches',
            operation: 'UPDATE',
            recordId: (updatedBranch as Branch).id,
            globalId: (updatedBranch as Branch).globalId || (updatedBranch as Branch).id,
            payload: updatedBranch,
            userId: ownerUid,
            branchId,
            nowIso,
          })
        : prev.syncOutbox;
      return {
        ...prev,
        branches: nextBranches,
        syncOutbox: nextOutbox,
        auditLogs: [
          makeAudit(
            currentUser,
            'update',
            'سقف صرف يومي للفرع',
            branchId,
            prev.branches.find((b) => b.id === branchId)?.name || branchId,
            null,
            cleanLimit ? `${cleanLimit} ${prev.settings.currencySymbol}` : 'بدون سقف',
            branchId
          ),
          ...prev.auditLogs,
        ],
      };
    });
    pushToast('success', cleanLimit ? `تم ضبط سقف الصرف اليومي للفرع إلى ${cleanLimit.toLocaleString('en-US')} ${state.settings.currencySymbol}.` : 'تم إلغاء سقف الصرف اليومي للفرع.');
    return { ok: true };
  };

  // --- Warehouse Stocktake Reconciliation & Instant Admin Alerts ---
  const saveStocktakeReport = (input: {
    date: string;
    warehouseId: string;
    itemGroupFilter?: string;
    lines: StocktakeLine[];
    notes?: string;
  }) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    if (!input.warehouseId) return { ok: false, error: 'يرجى اختيار المخزن.' };
    if (!input.lines || input.lines.length === 0) {
      return { ok: false, error: 'لا توجد أصناف في كشف المطابقة.' };
    }
    const wh = state.warehouses.find((w) => w.id === input.warehouseId);
    if (!wh) return { ok: false, error: 'المخزن غير موجود.' };
    const br = state.branches.find((b) => b.id === wh.branchId);
    const existing = state.stocktakeReports || [];
    const reportNumber = generateNextStocktakeNumber(existing, input.date);
    const summary = summarizeStocktakeLines(input.lines);
    const nowIso = new Date().toISOString();

    const report: StocktakeReport = {
      id: makeId('stk'),
      reportNumber,
      date: input.date,
      branchId: wh.branchId,
      branchName: br?.name || wh.branchId,
      warehouseId: wh.id,
      warehouseName: wh.name,
      itemGroupFilter: input.itemGroupFilter || undefined,
      lines: input.lines,
      ...summary,
      status: 'saved',
      notes: input.notes?.trim() || undefined,
      createdByUserId: currentUser.id,
      createdByName: currentUser.fullName,
      createdAt: nowIso,
    };

    // IMPORTANT: Book stock quantities are NOT altered here — only upon System Admin approval/settlement!
    setState((prev) => ({
      ...prev,
      stocktakeReports: [report, ...(prev.stocktakeReports || [])],
      auditLogs: [
        makeAudit(
          currentUser,
          'create',
          'محضر مطابقة وجرد مخزن',
          report.id,
          report.reportNumber,
          null,
          summary.hasDiscrepancy
            ? `المخزن: ${wh.name} | نواقص: ${summary.shortageCount} | زوائد: ${summary.surplusCount} | صافي الفارق: ${summary.netVarianceValue}`
            : `المخزن: ${wh.name} | مطابق بالكامل (${summary.matchedCount} صنف)`,
          wh.branchId,
          undefined,
          { targetNav: 'inventory', targetTab: 'stocktake', targetRecordId: report.id }
        ),
        ...prev.auditLogs,
      ],
    }));

    if (summary.hasDiscrepancy) {
      pushToast(
        'warning',
        `تم حفظ محضر المطابقة ${reportNumber} (${summary.affectedCount} صنف بفوارق). تم تنبيه مدير النظام ولن تُعدّل الكميات الدفترية إلا بعد اعتماده.`
      );
    } else {
      pushToast('success', `تم حفظ محضر المطابقة ${reportNumber} — المخزن مطابق بالكامل.`);
    }
    return { ok: true, report };
  };

  const notifyAdminStocktake = (reportId: string) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const report = (state.stocktakeReports || []).find((r) => r.id === reportId);
    if (!report) return { ok: false, error: 'المحضر غير موجود.' };
    if (report.status === 'settled' || report.status === 'rejected') {
      return { ok: false, error: 'لا يمكن إرسال تنبيه لمحضر منتهٍ (معتمد أو مرفوض).' };
    }
    const nowIso = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      stocktakeReports: (prev.stocktakeReports || []).map((r) =>
        r.id === reportId
          ? { ...r, status: 'sent_to_admin', adminNotifiedAt: nowIso, adminDismissedAlert: false }
          : r
      ),
      auditLogs: [
        makeAudit(
          currentUser,
          'override',
          'إرسال تنبيه نواقص/زوائد للمدير',
          report.id,
          report.reportNumber,
          null,
          `فرع ${report.branchName} أرسل محضر جرد (${report.affectedCount} أصناف متأثرة — صافي الفارق: ${report.netVarianceValue})`,
          report.branchId,
          undefined,
          { targetNav: 'inventory', targetTab: 'stocktake', targetRecordId: report.id }
        ),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', `تم إرسال إشعار فوري وعاجل لمدير النظام بالمحضر ${report.reportNumber}.`);
    return { ok: true };
  };

  const approveAndSettleStocktake = (reportId: string, settlementNotes?: string) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'اعتماد وتسوية فوارق المخزن مسموح لمدير النظام فقط.' };
    }
    const report = (state.stocktakeReports || []).find((r) => r.id === reportId);
    if (!report) return { ok: false, error: 'المحضر غير موجود.' };
    if (report.status === 'settled') {
      return { ok: false, error: 'تم اعتماد وتصفية هذا المحضر مسبقاً.' };
    }
    if (report.status === 'rejected') {
      return { ok: false, error: 'لا يمكن اعتماد محضر مرفوض؛ يرجى إنشاء كشف جرد جديد.' };
    }
    const diffLines = report.lines.filter((l) => l.status !== 'matched');
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const diffs: FieldChangeDiff[] = diffLines.map((l) => ({
      field: `${l.itemName} (${report.warehouseName})`,
      before: String(l.bookQty),
      after: `${l.actualQty} (${l.status === 'shortage' ? `ناقص ${l.shortageQty}` : `زائد ${l.surplusQty}`})`,
    }));

    setState((prev) => {
      const touchedItems: InventoryItem[] = [];
      const newLedgerEntries: ProductLedgerEntry[] = [];
      const nextItems = prev.items.map((itm) => {
        const line = diffLines.find((l) => l.itemId === itm.id);
        if (!line) return itm;
        const updatedItem: InventoryItem = {
          ...itm,
          stockByWarehouse: {
            ...itm.stockByWarehouse,
            [report.warehouseId]: line.actualQty,
          },
          syncFlag: 0 as const,
          updatedAt: nowIso,
        };
        touchedItems.push(updatedItem);
        newLedgerEntries.push(
          stampSyncMetadata(
            {
              id: makeId('led'),
              branchId: report.branchId,
              warehouseId: report.warehouseId,
              itemId: itm.id,
              itemName: itm.name,
              date: report.date || todayIso,
              movementType: 'adjustment',
              referenceNumber: report.reportNumber,
              qtyIn: line.surplusQty > 0 ? roundMoney(line.surplusQty) : 0,
              qtyOut: line.shortageQty > 0 ? roundMoney(line.shortageQty) : 0,
              balanceAfter: line.actualQty,
              notes: `تسوية جرد مخزن (${report.warehouseName})`,
              createdAt: nowIso,
            },
            { userId: ownerUid, branchId: report.branchId, nowIso }
          )
        );
        return updatedItem;
      });

      let nextOutbox = prev.syncOutbox;
      for (const ti of touchedItems) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'inventory_items',
          operation: 'UPDATE',
          recordId: ti.id,
          globalId: ti.globalId || ti.id,
          payload: ti,
          userId: ownerUid,
          branchId: ti.branchId,
          nowIso,
        });
      }
      for (const le of newLedgerEntries) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'product_ledger',
          operation: 'INSERT',
          recordId: le.id,
          globalId: le.globalId || le.id,
          payload: le,
          userId: ownerUid,
          branchId: le.branchId,
          nowIso,
        });
      }

      const settledReport: StocktakeReport = {
        ...report,
        status: 'settled',
        settledByUserId: currentUser.id,
        settledByName: currentUser.fullName,
        settledAt: nowIso,
        settlementNotes: settlementNotes?.trim() || undefined,
        adminDismissedAlert: true,
      };
      const stkJournal = buildJournalEntryFromStocktake({
        report: settledReport,
        accounts: prev.accounts,
        existingEntries: prev.journalEntries || [],
        actor: { id: currentUser.id, fullName: currentUser.fullName },
        ownerUserId: ownerUid,
      });
      if (stkJournal) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'journal_entries',
          operation: 'INSERT',
          recordId: stkJournal.id,
          globalId: stkJournal.globalId!,
          payload: stkJournal,
          userId: ownerUid,
          branchId: report.branchId,
          nowIso,
        });
      }

      return {
        ...prev,
        items: nextItems,
        productLedger: [...newLedgerEntries, ...(prev.productLedger || [])],
        journalEntries: stkJournal ? [stkJournal, ...(prev.journalEntries || [])] : prev.journalEntries,
        syncOutbox: nextOutbox,
        stocktakeReports: (prev.stocktakeReports || []).map((r) =>
          r.id === reportId ? settledReport : r
        ),
        auditLogs: [
          makeAudit(
            currentUser,
            'override',
            'اعتماد وتصفية جرد مخزن',
            report.id,
            report.reportNumber,
            `نواقص: ${report.shortageCount} | زوائد: ${report.surplusCount}`,
            `تم تعديل الأرصدة الدفترية لعدد ${diffLines.length} أصناف في ${report.warehouseName}${settlementNotes ? ` — ${settlementNotes}` : ''}`,
            report.branchId,
            undefined,
            { fieldChanges: diffs, targetNav: 'inventory', targetTab: 'stocktake', targetRecordId: report.id }
          ),
          ...prev.auditLogs,
        ],
      };
    });
    pushToast('success', `تم اعتماد المحضر ${report.reportNumber} وتحديث كميات المخزن وتصفية الفوارق.`);
    return { ok: true };
  };

  const rejectStocktake = (reportId: string, reason?: string) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'رفض المحضر مسموح لمدير النظام فقط.' };
    }
    const report = (state.stocktakeReports || []).find((r) => r.id === reportId);
    if (!report) return { ok: false, error: 'المحضر غير موجود.' };
    if (report.status === 'settled') {
      return { ok: false, error: 'لا يمكن رفض محضر تم اعتماده وتصفيته مسبقاً.' };
    }
    const cleanReason = reason?.trim() || 'مرفوض — يُطلب إعادة الجرد';
    setState((prev) => ({
      ...prev,
      stocktakeReports: (prev.stocktakeReports || []).map((r) =>
        r.id === reportId
          ? {
              ...r,
              status: 'rejected',
              settledByUserId: currentUser.id,
              settledByName: currentUser.fullName,
              settledAt: new Date().toISOString(),
              settlementNotes: cleanReason,
              adminDismissedAlert: true,
            }
          : r
      ),
      auditLogs: [
        makeAudit(
          currentUser,
          'override',
          'رفض محضر جرد مخزن',
          report.id,
          report.reportNumber,
          report.status,
          cleanReason,
          report.branchId,
          undefined,
          { targetNav: 'inventory', targetTab: 'stocktake', targetRecordId: report.id }
        ),
        ...prev.auditLogs,
      ],
    }));
    pushToast('info', 'تم رفض محضر المطابقة دون تعديل كميات المخزن.');
    return { ok: true };
  };

  const deleteStocktakeReport = (reportId: string) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'حذف المحاضر مسموح لمدير النظام فقط.' };
    }
    const r = (state.stocktakeReports || []).find((x) => x.id === reportId);
    if (r?.status === 'settled') {
      return { ok: false, error: 'لا يمكن حذف محضر جرد معتمد ومصفّى.' };
    }
    setState((prev) => ({
      ...prev,
      stocktakeReports: (prev.stocktakeReports || []).filter((x) => x.id !== reportId),
    }));
    pushToast('info', 'تم حذف محضر المطابقة.');
    return { ok: true };
  };

  // --- Reminders & Notes ---
  const saveReminder = (input: Omit<ReminderNote, 'id' | 'branchId' | 'createdByName' | 'createdAt'> & { id?: string }) => {
    if (!currentUser || !input.title.trim()) return;
    const id = input.id || makeId('rmd');
    const record: ReminderNote = {
      ...input,
      id,
      branchId: workingBranchId,
      createdByName: currentUser.fullName,
      createdAt: new Date().toISOString(),
    };
    setState((prev) => ({
      ...prev,
      reminders: input.id ? prev.reminders.map((r) => (r.id === id ? record : r)) : [record, ...prev.reminders],
    }));
    pushToast('success', 'تم حفظ التذكير.');
  };

  const toggleReminderDone = (id: string) => {
    setState((prev) => ({
      ...prev,
      reminders: prev.reminders.map((r) => (r.id === id ? { ...r, isDone: !r.isDone } : r)),
    }));
  };

  const deleteReminder = (id: string) => {
    setState((prev) => ({ ...prev, reminders: prev.reminders.filter((r) => r.id !== id) }));
    pushToast('info', 'تم حذف التذكير.');
  };

  // --- Commercial Network (الشبكة التجارية) ---
  const saveNetworkPartner = (input: Omit<TradeNetworkPartner, 'id' | 'branchId' | 'networkCode' | 'createdAt'> & { id?: string; networkCode?: string }) => {
    if (!currentUser || !input.partnerName.trim()) return;
    const id = input.id || makeId('net');
    const networkCode = input.networkCode || `NET-ALK-${Math.floor(1000 + Math.random() * 9000)}`;
    const record: TradeNetworkPartner = {
      ...input,
      id,
      branchId: workingBranchId,
      networkCode,
      createdAt: new Date().toISOString(),
    };
    setState((prev) => ({
      ...prev,
      networkPartners: input.id
        ? prev.networkPartners.map((p) => (p.id === id ? record : p))
        : [record, ...prev.networkPartners],
      auditLogs: [
        makeAudit(currentUser, input.id ? 'update' : 'create', 'الشبكة التجارية', id, networkCode, null, `${record.partnerName} | سقف: ${record.creditCeiling}`, workingBranchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', `تم حفظ الشريك "${record.partnerName}" في الشبكة التجارية.`);
  };

  const deleteNetworkPartner = (id: string) => {
    if (!currentUser) return;
    setState((prev) => ({ ...prev, networkPartners: prev.networkPartners.filter((p) => p.id !== id) }));
    pushToast('info', 'تمت إزالة الشريك من الشبكة التجارية.');
  };

  // --- Settings & Backup ---
  const updateSettings = (partial: Partial<AppSettings>) => {
    const keys = Object.keys(partial);
    const onlyOwnDashboardLayout = () => {
      if (!currentUser || !partial.userDashboardLayouts) return false;
      const prevMap = state.settings.userDashboardLayouts || {};
      const nextMap = partial.userDashboardLayouts;
      const allKeys = new Set([...Object.keys(prevMap), ...Object.keys(nextMap)]);
      for (const uid of allKeys) {
        if (uid === currentUser.id) continue;
        if (prevMap[uid] !== nextMap[uid]) return false;
      }
      return true;
    };
    const isPersonalUiPrefOnly =
      keys.length > 0 &&
      keys.every(
        (k) =>
          k === 'theme' ||
          k === 'fontSize' ||
          k === 'uiDensity' ||
          k === 'cardRadius' ||
          k === 'dashboardShortcutIds' ||
          k === 'customDashboardButtons' ||
          (k === 'userDashboardLayouts' && onlyOwnDashboardLayout())
      );
    if (currentUser && !isPersonalUiPrefOnly && !hasPermission(currentUser, 'canManageSettings')) {
      pushToast('error', 'لا تملك صلاحية تعديل إعدادات النظام العامة.');
      return;
    }
    setState((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...partial },
    }));
  };

  // --- Main Warehouse Entries (Inbound & Branch Dispatches) ---
  const createWarehouseEntry: StoreContextValue['createWarehouseEntry'] = (input) => {
    if (!currentUser) return { ok: false, error: 'يجب تسجيل الدخول أولاً.' };
    if (!input.lines || input.lines.length === 0) {
      return { ok: false, error: 'أضف صنفاً واحداً على الأقل قبل حفظ السند.' };
    }
    const targetWh = state.warehouses.find((w) => w.id === input.targetWarehouseId);
    if (!targetWh) return { ok: false, error: 'يرجى اختيار المخزن المستلم.' };
    if (!hasBranchPermission(currentUser, targetWh.branchId, 'canManageWarehouses')) {
      return { ok: false, error: 'لا تملك صلاحية إدارة السندات المخزنية في هذا الفرع.' };
    }
    if (!canUserUseWarehouse(targetWh, currentUser)) {
      return { ok: false, error: `لا تملك صلاحية الإدخال إلى المخزن "${targetWh.name}".` };
    }
    if (input.kind === 'branch_dispatch' && input.sourceWarehouseId) {
      const srcWh = state.warehouses.find((w) => w.id === input.sourceWarehouseId);
      if (srcWh && !canUserUseWarehouse(srcWh, currentUser)) {
        return { ok: false, error: `لا تملك صلاحية الصرف من المخزن "${srcWh.name}".` };
      }
    }

    const builtLines: WarehouseEntryLine[] = [];
    for (const raw of input.lines) {
      const qty = Number(raw.quantity);
      const unitCost = roundMoney(Number(raw.unitCost));
      if (!Number.isFinite(qty) || qty <= 0) {
        return { ok: false, error: 'يجب أن تكون الكمية أكبر من صفر لجميع الأصناف.' };
      }
      const srcItem = state.items.find((i) => i.id === raw.itemId);
      if (!srcItem) return { ok: false, error: 'أحد الأصناف المختارة غير موجود.' };

      const selectedUnitName = (raw.unitName || srcItem.unit).trim() || srcItem.unit;
      const matchedExtra = (srcItem.extraUnits || []).find((u) => u.unitName === selectedUnitName);
      const packFactor =
        Number.isFinite(raw.packFactor) && (raw.packFactor as number) > 0
          ? Number(raw.packFactor)
          : selectedUnitName === srcItem.unit
            ? 1
            : matchedExtra && matchedExtra.packFactor > 0
              ? matchedExtra.packFactor
              : 1;
      const quantityInBaseUnit =
        Number.isFinite(raw.quantityInBaseUnit) && (raw.quantityInBaseUnit as number) > 0
          ? roundMoney(Number(raw.quantityInBaseUnit))
          : roundMoney(qty * packFactor);

      if (input.kind === 'branch_dispatch') {
        if (!input.sourceWarehouseId) {
          return { ok: false, error: 'يرجى تحديد المخزن المُصدِّر.' };
        }
        const avail = srcItem.stockByWarehouse[input.sourceWarehouseId] ?? 0;
        if (quantityInBaseUnit > avail) {
          return {
            ok: false,
            error: `الرصيد غير كافٍ للصنف "${srcItem.name}" في المخزن المصدر (المطلوب: ${quantityInBaseUnit} ${srcItem.unit}، المتوفر: ${avail} ${srcItem.unit}).`,
          };
        }
      }

      const safeUnitCost = Number.isFinite(unitCost) && unitCost >= 0 ? unitCost : roundMoney(srcItem.costPrice * packFactor);
      builtLines.push({
        id: makeId('wel'),
        itemId: srcItem.id,
        itemCode: srcItem.code,
        itemName: srcItem.name,
        unit: srcItem.unit,
        unitName: selectedUnitName,
        packFactor,
        quantityInBaseUnit,
        itemType: srcItem.itemType,
        quantity: qty,
        unitCost: safeUnitCost,
        sellPrice: srcItem.sellPrice,
        lineTotal: roundMoney(qty * safeUnitCost),
        batchNumber: raw.batchNumber?.trim() || undefined,
        expiryDate: raw.expiryDate?.trim() || srcItem.expiryDate,
      });
    }

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const prefix =
      input.kind === 'branch_dispatch'
        ? 'DSP'
        : input.kind === 'opening_balance'
        ? 'OPN'
        : input.kind === 'adjustment_in'
        ? 'ADJ'
        : 'IN';
    const targetBrObj = state.branches.find((b) => b.id === targetWh.branchId) ?? null;
    const targetBrIndex = Math.max(1, state.branches.findIndex((b) => b.id === targetWh.branchId) + 1);
    const numCfg = getResolvedNumbering(state.settings);
    const branchEntryCodes = state.warehouseEntries
      .filter((e) => e.targetBranchId === targetWh.branchId)
      .map((e) => e.entryNumber);
    const entryNumber =
      numCfg.presetId === 'simple_sequential'
        ? String(
            branchEntryCodes.reduce((mx, c) => {
              const n = parseInt(String(c || '').replace(/[^\d]/g, ''), 10);
              return Number.isFinite(n) && n > mx ? n : mx;
            }, 0) + 1
          )
        : buildBranchScopedSequenceNumber({
            prefix,
            branch: targetBrObj,
            branchIndex: targetBrIndex,
            datePart: input.date.slice(0, 4),
            existingNumbers: branchEntryCodes,
            padLength: 3,
          });
    const totalQuantity = roundMoney(builtLines.reduce((s, l) => s + l.quantity, 0));
    const totalValue = roundMoney(builtLines.reduce((s, l) => s + l.lineTotal, 0));
    const shouldReceiveNow =
      input.kind !== 'branch_dispatch' || Boolean(input.receiveImmediately) || state.settings.autoApproveTransfers;

    const entry: WarehouseEntry = {
      id: makeId('we'),
      entryNumber,
      kind: input.kind,
      status: shouldReceiveNow ? 'posted' : 'in_transit',
      date: input.date,
      sourceName: input.sourceName.trim() || 'المصدر / المخزن المُرسِل',
      sourceBranchId: input.sourceBranchId,
      sourceWarehouseId: input.sourceWarehouseId,
      targetBranchId: targetWh.branchId,
      targetWarehouseId: targetWh.id,
      referenceDoc: input.referenceDoc?.trim() || undefined,
      driverName: input.driverName?.trim() || undefined,
      driverPhone: input.driverPhone?.trim() || undefined,
      lines: builtLines,
      totalQuantity,
      totalValue,
      notes: input.notes?.trim() || undefined,
      createdByUserId: currentUser.id,
      createdByName: currentUser.fullName,
      receivedByName: shouldReceiveNow ? currentUser.fullName : undefined,
      receivedAt: shouldReceiveNow ? nowIso : undefined,
      createdAt: nowIso,
    };

    setState((prev) => {
      const nextItems = prev.items.map((it) => ({
        ...it,
        stockByWarehouse: { ...it.stockByWarehouse },
      }));
      const touchedItemOps = new Map<string, { item: InventoryItem; op: 'INSERT' | 'UPDATE' }>();
      const newLedgerEntries: ProductLedgerEntry[] = [];

      for (const line of builtLines) {
        const baseQty =
          line.quantityInBaseUnit && line.quantityInBaseUnit > 0 ? line.quantityInBaseUnit : line.quantity;
        const baseUnitCost = baseQty > 0 ? roundMoney(line.lineTotal / baseQty) : line.unitCost;

        if (input.kind === 'branch_dispatch' && input.sourceWarehouseId) {
          const srcIdx = nextItems.findIndex((i) => i.id === line.itemId);
          if (srcIdx >= 0) {
            const cur = nextItems[srcIdx].stockByWarehouse[input.sourceWarehouseId] ?? 0;
            const nextQty = roundMoney(Math.max(0, cur - baseQty));
            nextItems[srcIdx].stockByWarehouse[input.sourceWarehouseId] = nextQty;
            nextItems[srcIdx].syncFlag = 0;
            nextItems[srcIdx].updatedAt = nowIso;
            touchedItemOps.set(nextItems[srcIdx].id, { item: nextItems[srcIdx], op: 'UPDATE' });
            newLedgerEntries.push(
              stampSyncMetadata(
                {
                  id: makeId('led'),
                  branchId: nextItems[srcIdx].branchId,
                  warehouseId: input.sourceWarehouseId,
                  itemId: nextItems[srcIdx].id,
                  itemName: nextItems[srcIdx].name,
                  date: input.date,
                  movementType: 'transfer_out',
                  referenceNumber: entryNumber,
                  qtyIn: 0,
                  qtyOut: roundMoney(baseQty),
                  balanceAfter: nextQty,
                  notes: `صرف توريد مخزني إلى ${targetWh.name}${line.unitName && line.unitName !== line.unit ? ` (${line.quantity} ${line.unitName})` : ''}`,
                  createdAt: nowIso,
                },
                { userId: ownerUid, branchId: nextItems[srcIdx].branchId, nowIso }
              )
            );
          }
        }

        if (shouldReceiveNow) {
          let dstIdx = nextItems.findIndex(
            (i) => i.branchId === targetWh.branchId && (i.id === line.itemId || i.code === line.itemCode)
          );
          if (dstIdx >= 0) {
            const cur = nextItems[dstIdx].stockByWarehouse[targetWh.id] ?? 0;
            const nextQty = roundMoney(cur + baseQty);
            nextItems[dstIdx].stockByWarehouse[targetWh.id] = nextQty;
            if (input.kind !== 'branch_dispatch' && baseUnitCost > 0) {
              nextItems[dstIdx].costPrice = baseUnitCost;
            }
            if (line.expiryDate) {
              nextItems[dstIdx].expiryDate = line.expiryDate;
            }
            nextItems[dstIdx].syncFlag = 0;
            nextItems[dstIdx].updatedAt = nowIso;
            touchedItemOps.set(nextItems[dstIdx].id, {
              item: nextItems[dstIdx],
              op: touchedItemOps.get(nextItems[dstIdx].id)?.op || 'UPDATE',
            });
            newLedgerEntries.push(
              stampSyncMetadata(
                {
                  id: makeId('led'),
                  branchId: targetWh.branchId,
                  warehouseId: targetWh.id,
                  itemId: nextItems[dstIdx].id,
                  itemName: line.itemName,
                  date: input.date,
                  movementType: input.kind === 'branch_dispatch' ? 'transfer_in' : 'adjustment',
                  referenceNumber: entryNumber,
                  qtyIn: roundMoney(baseQty),
                  qtyOut: 0,
                  balanceAfter: nextQty,
                  notes: `سند مخزني ${entryNumber} (${targetWh.name})${line.unitName && line.unitName !== line.unit ? ` (${line.quantity} ${line.unitName})` : ''}`,
                  createdAt: nowIso,
                },
                { userId: ownerUid, branchId: targetWh.branchId, nowIso }
              )
            );
          } else {
            const srcTemplate = prev.items.find((i) => i.id === line.itemId);
            const createdItem: InventoryItem = stampSyncMetadata(
              {
                id: makeId('itm'),
                code: line.itemCode,
                branchId: targetWh.branchId,
                name: line.itemName,
                activeIngredient: srcTemplate?.activeIngredient,
                unit: line.unit,
                extraUnits: srcTemplate?.extraUnits,
                itemType: line.itemType,
                costPrice: baseUnitCost,
                sellPrice: line.sellPrice,
                minSellPrice: srcTemplate?.minSellPrice,
                reorderLevel: srcTemplate?.reorderLevel ?? 10,
                expiryDate: line.expiryDate,
                specialGroupId: null,
                stockByWarehouse: { [targetWh.id]: roundMoney(baseQty) },
                createdAt: nowIso,
              },
              { userId: ownerUid, branchId: targetWh.branchId, nowIso }
            );
            nextItems.push(createdItem);
            touchedItemOps.set(createdItem.id, { item: createdItem, op: 'INSERT' });
            newLedgerEntries.push(
              stampSyncMetadata(
                {
                  id: makeId('led'),
                  branchId: targetWh.branchId,
                  warehouseId: targetWh.id,
                  itemId: createdItem.id,
                  itemName: line.itemName,
                  date: input.date,
                  movementType: input.kind === 'branch_dispatch' ? 'transfer_in' : 'adjustment',
                  referenceNumber: entryNumber,
                  qtyIn: roundMoney(baseQty),
                  qtyOut: 0,
                  balanceAfter: roundMoney(baseQty),
                  notes: `سند مخزني ${entryNumber} (${targetWh.name})${line.unitName && line.unitName !== line.unit ? ` (${line.quantity} ${line.unitName})` : ''}`,
                  createdAt: nowIso,
                },
                { userId: ownerUid, branchId: targetWh.branchId, nowIso }
              )
            );
          }
        }
      }

      let nextOutbox = prev.syncOutbox;
      for (const { item, op } of touchedItemOps.values()) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'inventory_items',
          operation: op,
          recordId: item.id,
          globalId: item.globalId || item.id,
          payload: item,
          userId: ownerUid,
          branchId: item.branchId,
          nowIso,
        });
      }
      for (const le of newLedgerEntries) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'product_ledger',
          operation: 'INSERT',
          recordId: le.id,
          globalId: le.globalId || le.id,
          payload: le,
          userId: ownerUid,
          branchId: le.branchId,
          nowIso,
        });
      }

      const nextAccounts =
        input.kind === 'branch_dispatch'
          ? prev.accounts
          : prev.accounts.map((a) =>
              a.id === 'acc-104' ? { ...a, balance: roundMoney(a.balance + totalValue) } : a
            );

      const labelKind =
        input.kind === 'branch_dispatch'
          ? 'توريد من المخزن الرئيسي'
          : input.kind === 'opening_balance'
          ? 'رصيد افتتاحي مخزني'
          : input.kind === 'adjustment_in'
          ? 'تسوية جردية بالزيادة'
          : 'إذن إدخال مخزن رئيسي';

      const audit = makeAudit(
        currentUser,
        input.kind === 'branch_dispatch' ? 'transfer' : 'create',
        labelKind,
        entry.id,
        entry.entryNumber,
        null,
        `${builtLines.length} صنف (${totalQuantity} وحدة) | القيمة: ${totalValue.toLocaleString('en-US')} ${prev.settings.currencySymbol} | إلى: ${targetWh.name}`,
        targetWh.branchId
      );

      return {
        ...prev,
        items: nextItems,
        accounts: nextAccounts,
        warehouseEntries: [entry, ...prev.warehouseEntries],
        productLedger: [...newLedgerEntries, ...(prev.productLedger || [])],
        syncOutbox: nextOutbox,
        auditLogs: [audit, ...prev.auditLogs],
      };
    });

    pushToast(
      'success',
      input.kind === 'branch_dispatch'
        ? shouldReceiveNow
          ? `تم صرف واعتماد التوريد ${entryNumber} وإضافة الكميات إلى ${targetWh.name}.`
          : `تم إصدار إرسالية التوريد ${entryNumber} وهي الآن في الطريق إلى ${targetWh.name}.`
        : `تم حفظ إذن الإدخال ${entryNumber} وتحديث رصيد ${targetWh.name} بنجاح.`
    );
    return { ok: true, entry };
  };

  const receiveWarehouseEntry = (entryId: string) => {
    if (!currentUser) return { ok: false, error: 'يجب تسجيل الدخول أولاً.' };
    const entry = state.warehouseEntries.find((e) => e.id === entryId);
    if (!entry) return { ok: false, error: 'السند غير موجود.' };
    if (!hasBranchPermission(currentUser, entry.targetBranchId, 'canManageWarehouses')) {
      return { ok: false, error: 'لا تملك صلاحية استلام السندات المخزنية في هذا الفرع.' };
    }
    if (entry.status !== 'in_transit') return { ok: false, error: 'هذا السند معتمد أو ملغي مسبقاً.' };

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);

    setState((prev) => {
      const nextItems = prev.items.map((it) => ({
        ...it,
        stockByWarehouse: { ...it.stockByWarehouse },
      }));
      const touchedItemOps = new Map<string, { item: InventoryItem; op: 'INSERT' | 'UPDATE' }>();
      const newLedgerEntries: ProductLedgerEntry[] = [];

      for (const line of entry.lines) {
        const dstIdx = nextItems.findIndex(
          (i) => i.branchId === entry.targetBranchId && (i.id === line.itemId || i.code === line.itemCode)
        );
        if (dstIdx >= 0) {
          const cur = nextItems[dstIdx].stockByWarehouse[entry.targetWarehouseId] ?? 0;
          const nextQty = roundMoney(cur + line.quantity);
          nextItems[dstIdx].stockByWarehouse[entry.targetWarehouseId] = nextQty;
          if (line.expiryDate) nextItems[dstIdx].expiryDate = line.expiryDate;
          nextItems[dstIdx].syncFlag = 0;
          nextItems[dstIdx].updatedAt = nowIso;
          touchedItemOps.set(nextItems[dstIdx].id, {
            item: nextItems[dstIdx],
            op: touchedItemOps.get(nextItems[dstIdx].id)?.op || 'UPDATE',
          });
          newLedgerEntries.push(
            stampSyncMetadata(
              {
                id: makeId('led'),
                branchId: entry.targetBranchId,
                warehouseId: entry.targetWarehouseId,
                itemId: nextItems[dstIdx].id,
                itemName: line.itemName,
                date: todayIso,
                movementType: 'transfer_in',
                referenceNumber: entry.entryNumber,
                qtyIn: roundMoney(line.quantity),
                qtyOut: 0,
                balanceAfter: nextQty,
                notes: `استلام توريد مخزني ${entry.entryNumber}`,
                createdAt: nowIso,
              },
              { userId: ownerUid, branchId: entry.targetBranchId, nowIso }
            )
          );
        } else {
          const srcTemplate = prev.items.find((i) => i.id === line.itemId);
          const createdItem: InventoryItem = stampSyncMetadata(
            {
              id: makeId('itm'),
              code: line.itemCode,
              branchId: entry.targetBranchId,
              name: line.itemName,
              activeIngredient: srcTemplate?.activeIngredient,
              unit: line.unit,
              itemType: line.itemType,
              costPrice: line.unitCost,
              sellPrice: line.sellPrice,
              minSellPrice: srcTemplate?.minSellPrice,
              reorderLevel: srcTemplate?.reorderLevel ?? 10,
              expiryDate: line.expiryDate,
              specialGroupId: null,
              stockByWarehouse: { [entry.targetWarehouseId]: line.quantity },
              createdAt: nowIso,
            },
            { userId: ownerUid, branchId: entry.targetBranchId, nowIso }
          );
          nextItems.push(createdItem);
          touchedItemOps.set(createdItem.id, { item: createdItem, op: 'INSERT' });
          newLedgerEntries.push(
            stampSyncMetadata(
              {
                id: makeId('led'),
                branchId: entry.targetBranchId,
                warehouseId: entry.targetWarehouseId,
                itemId: createdItem.id,
                itemName: line.itemName,
                date: todayIso,
                movementType: 'transfer_in',
                referenceNumber: entry.entryNumber,
                qtyIn: roundMoney(line.quantity),
                qtyOut: 0,
                balanceAfter: roundMoney(line.quantity),
                notes: `استلام توريد مخزني ${entry.entryNumber}`,
                createdAt: nowIso,
              },
              { userId: ownerUid, branchId: entry.targetBranchId, nowIso }
            )
          );
        }
      }

      let nextOutbox = prev.syncOutbox;
      for (const { item, op } of touchedItemOps.values()) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'inventory_items',
          operation: op,
          recordId: item.id,
          globalId: item.globalId || item.id,
          payload: item,
          userId: ownerUid,
          branchId: item.branchId,
          nowIso,
        });
      }
      for (const le of newLedgerEntries) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'product_ledger',
          operation: 'INSERT',
          recordId: le.id,
          globalId: le.globalId || le.id,
          payload: le,
          userId: ownerUid,
          branchId: le.branchId,
          nowIso,
        });
      }

      const audit = makeAudit(
        currentUser,
        'receive',
        'استلام توريد مخزن رئيسي',
        entry.id,
        entry.entryNumber,
        'في الطريق',
        `تم الاستلام وإضافة ${entry.totalQuantity} وحدة إلى المخزن المستلم`,
        entry.targetBranchId
      );
      return {
        ...prev,
        items: nextItems,
        productLedger: [...newLedgerEntries, ...(prev.productLedger || [])],
        syncOutbox: nextOutbox,
        warehouseEntries: prev.warehouseEntries.map((e) =>
          e.id === entryId
            ? {
                ...e,
                status: 'posted',
                receivedByName: currentUser.fullName,
                receivedAt: nowIso,
              }
            : e
        ),
        auditLogs: [audit, ...prev.auditLogs],
      };
    });

    pushToast('success', `تم تأكيد استلام التوريد ${entry.entryNumber} وإضافة الكميات للمخزون.`);
    return { ok: true };
  };

  const deleteWarehouseEntry = (entryId: string) => {
    if (!currentUser) return { ok: false, error: 'يجب تسجيل الدخول أولاً.' };
    const entry = state.warehouseEntries.find((e) => e.id === entryId);
    if (!entry) return { ok: false, error: 'السند غير موجود.' };
    if (!hasBranchPermission(currentUser, entry.targetBranchId, 'canManageWarehouses')) {
      return { ok: false, error: 'لا تملك صلاحية حذف السندات المخزنية في هذا الفرع.' };
    }

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);

    setState((prev) => {
      const nextItems = prev.items.map((it) => ({
        ...it,
        stockByWarehouse: { ...it.stockByWarehouse },
      }));
      const touchedItems = new Map<string, InventoryItem>();
      const newLedgerEntries: ProductLedgerEntry[] = [];

      for (const line of entry.lines) {
        if (entry.status === 'posted') {
          const dstIdx = nextItems.findIndex(
            (i) => i.branchId === entry.targetBranchId && (i.id === line.itemId || i.code === line.itemCode)
          );
          if (dstIdx >= 0) {
            const cur = nextItems[dstIdx].stockByWarehouse[entry.targetWarehouseId] ?? 0;
            const nextQty = roundMoney(Math.max(0, cur - line.quantity));
            nextItems[dstIdx].stockByWarehouse[entry.targetWarehouseId] = nextQty;
            nextItems[dstIdx].syncFlag = 0;
            nextItems[dstIdx].updatedAt = nowIso;
            touchedItems.set(nextItems[dstIdx].id, nextItems[dstIdx]);
            newLedgerEntries.push(
              stampSyncMetadata(
                {
                  id: makeId('led'),
                  branchId: entry.targetBranchId,
                  warehouseId: entry.targetWarehouseId,
                  itemId: nextItems[dstIdx].id,
                  itemName: line.itemName,
                  date: todayIso,
                  movementType: 'adjustment',
                  referenceNumber: `${entry.entryNumber}-REV`,
                  qtyIn: 0,
                  qtyOut: roundMoney(line.quantity),
                  balanceAfter: nextQty,
                  notes: `عكس حذف السند المخزني ${entry.entryNumber}`,
                  createdAt: nowIso,
                },
                { userId: ownerUid, branchId: entry.targetBranchId, nowIso }
              )
            );
          }
        }
        if (entry.kind === 'branch_dispatch' && entry.sourceWarehouseId) {
          const srcIdx = nextItems.findIndex((i) => i.id === line.itemId);
          if (srcIdx >= 0) {
            const cur = nextItems[srcIdx].stockByWarehouse[entry.sourceWarehouseId] ?? 0;
            const nextQty = roundMoney(cur + line.quantity);
            nextItems[srcIdx].stockByWarehouse[entry.sourceWarehouseId] = nextQty;
            nextItems[srcIdx].syncFlag = 0;
            nextItems[srcIdx].updatedAt = nowIso;
            touchedItems.set(nextItems[srcIdx].id, nextItems[srcIdx]);
            newLedgerEntries.push(
              stampSyncMetadata(
                {
                  id: makeId('led'),
                  branchId: nextItems[srcIdx].branchId,
                  warehouseId: entry.sourceWarehouseId,
                  itemId: nextItems[srcIdx].id,
                  itemName: nextItems[srcIdx].name,
                  date: todayIso,
                  movementType: 'adjustment',
                  referenceNumber: `${entry.entryNumber}-REV`,
                  qtyIn: roundMoney(line.quantity),
                  qtyOut: 0,
                  balanceAfter: nextQty,
                  notes: `استرجاع كمية بعد إلغاء سند ${entry.entryNumber}`,
                  createdAt: nowIso,
                },
                { userId: ownerUid, branchId: nextItems[srcIdx].branchId, nowIso }
              )
            );
          }
        }
      }

      let nextOutbox = prev.syncOutbox;
      for (const item of touchedItems.values()) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'inventory_items',
          operation: 'UPDATE',
          recordId: item.id,
          globalId: item.globalId || item.id,
          payload: item,
          userId: ownerUid,
          branchId: item.branchId,
          nowIso,
        });
      }
      for (const le of newLedgerEntries) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'product_ledger',
          operation: 'INSERT',
          recordId: le.id,
          globalId: le.globalId || le.id,
          payload: le,
          userId: ownerUid,
          branchId: le.branchId,
          nowIso,
        });
      }

      const nextAccounts =
        entry.kind === 'branch_dispatch'
          ? prev.accounts
          : prev.accounts.map((a) =>
              a.id === 'acc-104' ? { ...a, balance: roundMoney(Math.max(0, a.balance - entry.totalValue)) } : a
            );

      const audit = makeAudit(
        currentUser,
        'delete',
        'إلغاء سند مخزني',
        entry.id,
        entry.entryNumber,
        `${entry.totalQuantity} وحدة (${entry.totalValue.toLocaleString('en-US')} ${prev.settings.currencySymbol})`,
        'تم الحذف وعكس الحركة المخزنية',
        entry.targetBranchId
      );

      return {
        ...prev,
        items: nextItems,
        accounts: nextAccounts,
        warehouseEntries: prev.warehouseEntries.filter((e) => e.id !== entryId),
        productLedger: [...newLedgerEntries, ...(prev.productLedger || [])],
        syncOutbox: nextOutbox,
        auditLogs: [audit, ...prev.auditLogs],
      };
    });

    pushToast('info', `تم حذف السند ${entry.entryNumber} وعكس أثره المخزني.`);
    return { ok: true };
  };

  const quickAddCustomerAtLocation: StoreContextValue['quickAddCustomerAtLocation'] = (input) => {
    if (!currentUser) return { ok: false, error: 'يجب تسجيل الدخول أولاً.' };
    const name = input.name.trim();
    if (!name) return { ok: false, error: 'يرجى إدخال اسم العميل أو المزرعة.' };
    const brId = workingBranchId;
    const region =
      state.regions.find((r) => r.id === input.regionId) ??
      state.regions.find((r) => r.branchId === brId) ??
      state.regions[0];
    const group =
      state.customerGroups.find((g) => g.branchId === brId) ?? state.customerGroups[0];
    const code = `C-${101 + state.customers.length}`;
    const newCus: Customer = {
      id: makeId('cus'),
      code,
      branchId: brId,
      name,
      phone: input.phone.trim() || '770000000',
      regionId: region?.id ?? '',
      groupId: group?.id ?? '',
      openingBalance: 0,
      balance: 0,
      lastPaymentDate: null,
      notes: input.notes?.trim() || 'تمت الإضافة مباشرة من خريطة جوجل',
      location: input.location,
      createdAt: new Date().toISOString(),
    };
    setState((prev) => ({
      ...prev,
      customers: [newCus, ...prev.customers],
      auditLogs: [
        makeAudit(
          currentUser,
          'create',
          'عميل جديد (من الخريطة)',
          newCus.id,
          newCus.name,
          null,
          `إحداثيات: ${input.location.lat.toFixed(5)}, ${input.location.lng.toFixed(5)}`,
          brId
        ),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', `تمت إضافة العميل "${newCus.name}" وتثبيت موقعه مباشرة على الخريطة.`);
    return { ok: true, customer: newCus };
  };

  const restoreBackup: StoreContextValue['restoreBackup'] = (jsonText, options) => {
    try {
      const parsed = JSON.parse(jsonText) as AppState;
      if (!parsed || !Array.isArray(parsed.branches) || !Array.isArray(parsed.users) || !parsed.settings) {
        return { ok: false, error: 'ملف النسخة الاحتياطية غير صالح أو ناقص.' };
      }
      const nowIso = new Date().toISOString();
      const existingLogs = currentUser
        ? [
            makeAudit(
              currentUser,
              'restore',
              'نسخة احتياطية',
              'system',
              'استعادة قاعدة البيانات',
              null,
              `تمت الاستعادة (${parsed.invoices?.length ?? 0} فاتورة، ${parsed.customers?.length ?? 0} عميل)`,
              null
            ),
            ...(parsed.auditLogs || []),
          ]
        : parsed.auditLogs || [];
      const nextSettings = options?.markLicenseActivated
        ? {
            ...parsed.settings,
            syncConfig: {
              ...(parsed.settings.syncConfig || getDefaultSyncConfig(parsed.settings.companyEmail)),
              licenseLockedLocally: true,
              licenseActivatedViaImportAt: nowIso,
              masterKeyRequiredForAdminOverride: true,
              lastOrgFileImportAt: nowIso,
            },
          }
        : parsed.settings;
      setState(sanitizeStateForStorage({ ...parsed, settings: nextSettings, auditLogs: existingLogs }));
      pushToast('success', 'تمت استعادة النسخة الاحتياطية بنجاح.');
      return { ok: true };
    } catch {
      return { ok: false, error: 'تعذّر قراءة ملف JSON. تأكد من صحة الملف.' };
    }
  };

  const importFullDatabaseAndLogin: StoreContextValue['importFullDatabaseAndLogin'] = ({
    stateJson,
    selectedBranchId,
    username,
    password,
    sourceLabel,
  }) => {
    try {
      const parsed = JSON.parse(stateJson) as AppState;
      if (!parsed || !Array.isArray(parsed.branches) || !Array.isArray(parsed.users) || !parsed.settings) {
        return { ok: false, error: 'ملف قاعدة البيانات غير صالح أو ناقص.' };
      }
      const auth = matchUserCredentials({
        users: parsed.users,
        branches: parsed.branches,
        username,
        password,
        selectedBranchId: selectedBranchId || 'auto',
      });
      if (!auth.ok) {
        return { ok: false, error: auth.error };
      }
      const matchedUser = auth.user;
      const branch = auth.branch;
      const targetBranchId = auth.targetBranchId;

      const auditEntry = makeAudit(
        matchedUser,
        'restore',
        'تحميل قاعدة بيانات',
        'system',
        parsed.settings.databaseName || parsed.settings.companyName || 'قاعدة بيانات',
        null,
        `تحميل قاعدة البيانات (${sourceLabel || 'Google Drive / ملف'}) والدخول إلى ${
          targetBranchId === 'all' ? 'جميع الفروع' : branch?.name || targetBranchId
        }`,
        targetBranchId === 'all' ? matchedUser.branchId : targetBranchId
      );

      const nowIso = new Date().toISOString();
      const baseSyncCfg =
        parsed.settings.syncConfig || getDefaultSyncConfig(parsed.settings.companyEmail);
      const isBranchDevice = matchedUser.role !== 'admin' || Boolean(baseSyncCfg.lockedBranchId);
      const effectiveLockedBranch =
        baseSyncCfg.lockedBranchId && parsed.branches.some((b) => b.id === baseSyncCfg.lockedBranchId)
          ? baseSyncCfg.lockedBranchId
          : isBranchDevice && targetBranchId !== 'all'
            ? targetBranchId
            : undefined;
      setState(
        sanitizeStateForStorage({
          ...parsed,
          settings: {
            ...parsed.settings,
            hasRegisteredAccount: true,
            syncConfig: {
              ...baseSyncCfg,
              deviceRole: isBranchDevice ? 'branch_offline' : 'hq_admin',
              lockedBranchId: effectiveLockedBranch,
              licenseLockedLocally: true,
              licenseActivatedViaImportAt: baseSyncCfg.licenseActivatedViaImportAt || nowIso,
              masterKeyRequiredForAdminOverride: true,
              lastOrgFileImportAt: nowIso,
            },
          },
          auditLogs: [auditEntry, ...(parsed.auditLogs || [])],
        })
      );
      setCurrentUserId(matchedUser.id);
      setActiveBranchIdState(effectiveLockedBranch || targetBranchId);
      setActiveNav('dashboard');
      pushToast(
        'success',
        `تم تحميل قاعدة البيانات (${parsed.settings.companyName}) وتسجيل دخول ${matchedUser.fullName} بنجاح.`
      );
      return {
        ok: true,
        branchName: targetBranchId === 'all' ? 'جميع الفروع' : branch?.name,
        userFullName: matchedUser.fullName,
      };
    } catch {
      return { ok: false, error: 'تعذّر قراءة بيانات القاعدة المحمّلة.' };
    }
  };

  const assignCustomersToRegion: StoreContextValue['assignCustomersToRegion'] = (
    regionId,
    customerIds
  ) => {
    if (!currentUser || !hasPermission(currentUser, 'canManageRegions')) {
      return { ok: false, error: 'ليست لديك صلاحية إدارة المناطق.' };
    }
    const region = state.regions.find((r) => r.id === regionId);
    if (!region) return { ok: false, error: 'المنطقة غير موجودة.' };
    const idSet = new Set(customerIds);
    const prevCount = state.customers.filter((c) => c.regionId === regionId).length;
    setState((prev) => ({
      ...prev,
      customers: prev.customers.map((c) => {
        if (idSet.has(c.id)) return { ...c, regionId };
        if (c.regionId === regionId && !idSet.has(c.id)) return { ...c, regionId: '' };
        return c;
      }),
      auditLogs: [
        makeAudit(
          currentUser,
          'update',
          'منطقة',
          region.id,
          region.name,
          `عدد العملاء سابقاً: ${prevCount}`,
          `عدد العملاء بعد التحديث: ${idSet.size}`,
          region.branchId,
          'تحديث ربط العملاء بالمنطقة',
          {
            fieldChanges: [
              { field: 'العملاء المرتبطون', before: String(prevCount), after: String(idSet.size) },
            ],
            targetNav: 'regions',
            targetRecordId: region.id,
          }
        ),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', `تم حفظ ربط ${idSet.size} عميل بمنطقة "${region.name}".`);
    return { ok: true };
  };

  const closeOrCountCashbox: StoreContextValue['closeOrCountCashbox'] = (cashboxId, input) => {
    if (!currentUser || !hasPermission(currentUser, 'canManageCashboxes')) {
      return { ok: false, error: 'ليست لديك صلاحية جرد أو إقفال الصندوق.' };
    }
    const cb = state.cashboxes.find((c) => c.id === cashboxId);
    if (!cb) return { ok: false, error: 'الصندوق غير موجود.' };
    const counted = roundMoney(input.countedBalance);
    const nextBalance = input.zeroOut ? 0 : cb.balance;
    const variance = roundMoney(counted - cb.balance);
    const currentMonth = todayIso.slice(0, 7);
    const diffs = computeFieldChanges(
      {
        counted: cb.countedBalance ?? cb.balance,
        lastClosedDate: cb.lastClosedDate || 'غير مقفل',
        lastClosedMonth: cb.lastClosedMonth || 'غير مقفل',
        balance: cb.balance,
      },
      {
        counted: input.zeroOut ? 0 : counted,
        lastClosedDate: input.closeDaily ? todayIso : cb.lastClosedDate || 'غير مقفل',
        lastClosedMonth: input.closeMonthly ? currentMonth : cb.lastClosedMonth || 'غير مقفل',
        balance: nextBalance,
      },
      {
        counted: 'الجرد الفعلي',
        lastClosedDate: 'آخر إقفال يومي',
        lastClosedMonth: 'آخر إقفال شهري',
        balance: 'الرصيد الدفتري',
      }
    );
    setState((prev) => ({
      ...prev,
      cashboxes: prev.cashboxes.map((c) =>
        c.id === cashboxId
          ? {
              ...c,
              balance: nextBalance,
              countedBalance: input.zeroOut ? 0 : counted,
              lastClosedDate: input.closeDaily ? todayIso : c.lastClosedDate,
              lastClosedMonth: input.closeMonthly ? currentMonth : c.lastClosedMonth,
              closingNotes: input.notes ?? c.closingNotes,
            }
          : c
      ),
      auditLogs: [
        makeAudit(
          currentUser,
          'update',
          'صندوق',
          cb.id,
          cb.name,
          `دفتري: ${cb.balance} | فعلي: ${cb.countedBalance ?? cb.balance}`,
          `دفتري: ${nextBalance} | فعلي: ${input.zeroOut ? 0 : counted} | الفرق: ${variance}`,
          cb.branchId,
          input.notes,
          { fieldChanges: diffs, targetNav: 'accounting', targetTab: 'cashboxes', targetRecordId: cb.id }
        ),
        ...prev.auditLogs,
      ],
    }));
    if (variance < 0 && !input.zeroOut) {
      pushToast('warning', `تم تسجيل جرد "${cb.name}" بوجود عجز قدره ${Math.abs(variance).toLocaleString('en-US')}.`);
    } else {
      pushToast('success', `تم حفظ جرد وإقفال "${cb.name}" بنجاح.`);
    }
    return { ok: true };
  };

  const saveOpeningBalanceCustomer: StoreContextValue['saveOpeningBalanceCustomer'] = (input) => {
    if (!currentUser || !hasBranchPermission(currentUser, workingBranchId, 'canManageOpeningBalances')) {
      return { ok: false, error: 'ليست لديك صلاحية إدارة الأرصدة الافتتاحية في هذا الفرع.' };
    }
    const cust = state.customers.find((c) => c.id === input.customerId);
    if (!cust) return { ok: false, error: 'العميل غير موجود.' };
    const newOpening = roundMoney(input.amount);
    const isTransfer =
      input.isLedgerTransfer === true ||
      (input.isLedgerTransfer === undefined && cust.accountOrigin === 'ledger_transfer');
    const originCheck = resolveOpeningBalanceByOrigin({
      accountOrigin: isTransfer ? 'ledger_transfer' : 'new_account',
      openingBalance: newOpening,
      ledgerBookRef: input.ledgerBookRef ?? cust.ledgerBookRef,
      requireRefWhenNonZero: false,
    });
    if (!originCheck.ok) {
      return { ok: false, error: originCheck.error };
    }
    const delta = roundMoney(newOpening - cust.openingBalance);
    const nextBalance = roundMoney(cust.balance + delta);
    const rec: OpeningBalanceRecord = {
      id: makeId('ob'),
      kind: 'customer',
      branchId: cust.branchId,
      date: input.date || todayIso,
      entityId: cust.id,
      entityName: `${cust.code} · ${cust.name}`,
      amount: newOpening,
      sourceKind: isTransfer ? 'ledger_transfer' : 'new_account',
      ledgerBookRef: input.ledgerBookRef?.trim() || cust.ledgerBookRef || undefined,
      currencyCode: input.currencyCode || cust.currencyCode || state.settings.currencySymbol,
      notes:
        input.notes?.trim() ||
        (isTransfer ? 'نقل رصيد حساب عميل من الدفاتر القديمة' : 'تصفير الرصيد الافتتاحي'),
      createdByName: currentUser.fullName,
      createdAt: new Date().toISOString(),
    };
    setState((prev) => {
      const obJournal = buildJournalEntryFromOpeningBalance({
        opening: rec,
        accounts: prev.accounts,
        existingEntries: prev.journalEntries || [],
        actor: { id: currentUser.id, fullName: currentUser.fullName },
        ownerUserId: resolveOwnerUserId(prev),
      });
      return {
        ...prev,
        customers: prev.customers.map((c) =>
          c.id === cust.id
            ? {
                ...c,
                accountOrigin: newOpening !== 0 ? 'ledger_transfer' : isTransfer ? 'ledger_transfer' : 'new_account',
                ledgerBookRef: input.ledgerBookRef?.trim() || c.ledgerBookRef,
                ledgerTransferDate: newOpening !== 0 ? input.date || todayIso : c.ledgerTransferDate,
                currencyCode: input.currencyCode || c.currencyCode,
                openingBalance: newOpening,
                balance: nextBalance,
              }
            : c
        ),
        openingBalances: [rec, ...prev.openingBalances],
        journalEntries: obJournal ? [obJournal, ...(prev.journalEntries || [])] : prev.journalEntries,
        auditLogs: [
        makeAudit(
          currentUser,
          'update',
          'رصيد افتتاحي عميل (نقل دفاتر)',
          cust.id,
          cust.name,
          `افتتاحي: ${cust.openingBalance} | رصيد: ${cust.balance}`,
          `افتتاحي: ${newOpening} | رصيد: ${nextBalance}${rec.ledgerBookRef ? ` | مرجع: ${rec.ledgerBookRef}` : ''}`,
          cust.branchId,
          input.notes,
          {
            fieldChanges: [
              { field: 'الرصيد الافتتاحي', before: String(cust.openingBalance), after: String(newOpening) },
              { field: 'الرصيد الحالي', before: String(cust.balance), after: String(nextBalance) },
            ],
            targetNav: 'accounting',
            targetTab: 'opening_balances',
            targetRecordId: rec.id,
          }
        ),
        ...prev.auditLogs,
      ],
      };
    });
    pushToast('success', `تم اعتماد الرصيد الافتتاحي المرحّل من الدفاتر للعميل "${cust.name}".`);
    return { ok: true };
  };

  const saveOpeningBalanceCurrencyAccount: StoreContextValue['saveOpeningBalanceCurrencyAccount'] = (input) => {
    if (!currentUser || !hasBranchPermission(currentUser, workingBranchId, 'canManageOpeningBalances')) {
      return { ok: false, error: 'ليست لديك صلاحية إدارة الأرصدة الافتتاحية في هذا الفرع.' };
    }
    if (!input.accountName.trim()) {
      return { ok: false, error: 'يرجى إدخال اسم حساب العملة.' };
    }
    const amt = roundMoney(input.amount);
    const originCheck = resolveOpeningBalanceByOrigin({
      accountOrigin: input.isLedgerTransfer ? 'ledger_transfer' : 'new_account',
      openingBalance: amt,
      ledgerBookRef: input.ledgerBookRef,
      requireRefWhenNonZero: true,
    });
    if (!originCheck.ok) {
      return { ok: false, error: originCheck.error };
    }
    const targetBranchId = input.branchId || workingBranchId;
    const rec: OpeningBalanceRecord = {
      id: makeId('ob'),
      kind: 'currency_account',
      branchId: targetBranchId,
      date: input.date || todayIso,
      entityId: makeId('curacc'),
      entityName: `${input.accountName.trim()} (${input.currencyCode})`,
      amount: originCheck.effectiveOpeningBalance,
      sourceKind: originCheck.effectiveOrigin,
      ledgerBookRef: input.ledgerBookRef?.trim() || undefined,
      currencyCode: input.currencyCode,
      notes: input.notes?.trim() || 'نقل رصيد حساب عملة للفرع من الدفاتر القديمة',
      createdByName: currentUser.fullName,
      createdAt: new Date().toISOString(),
    };
    setState((prev) => {
      const obJournal = buildJournalEntryFromOpeningBalance({
        opening: rec,
        accounts: prev.accounts,
        existingEntries: prev.journalEntries || [],
        actor: { id: currentUser.id, fullName: currentUser.fullName },
        ownerUserId: resolveOwnerUserId(prev),
      });
      return {
        ...prev,
        openingBalances: [rec, ...prev.openingBalances],
        journalEntries: obJournal ? [obJournal, ...(prev.journalEntries || [])] : prev.journalEntries,
        auditLogs: [
          makeAudit(
            currentUser,
            'create',
            'رصيد افتتاحي حساب عملة فرع',
            rec.id,
            rec.entityName,
            null,
            `${rec.amount} ${rec.currencyCode}${rec.ledgerBookRef ? ` | مرجع: ${rec.ledgerBookRef}` : ''}`,
            targetBranchId
          ),
          ...prev.auditLogs,
        ],
      };
    });
    pushToast('success', `تم تسجيل حساب العملة "${rec.entityName}" كرصيد افتتاحي مرحّل من الدفاتر.`);
    return { ok: true };
  };

  const saveOpeningBalanceItem: StoreContextValue['saveOpeningBalanceItem'] = (input) => {
    if (!currentUser || !hasPermission(currentUser, 'canManageOpeningBalances')) {
      return { ok: false, error: 'ليست لديك صلاحية إدارة الأرصدة الافتتاحية.' };
    }
    const item = state.items.find((i) => i.id === input.itemId);
    const wh = state.warehouses.find((w) => w.id === input.warehouseId);
    if (!item || !wh) return { ok: false, error: 'الصنف أو المخزن غير موجود.' };
    const qty = Number(input.quantity) || 0;
    const cost = roundMoney(input.unitCost);
    if (qty <= 0) return { ok: false, error: 'يجب إدخال كمية أكبر من صفر.' };
    const prevQty = item.stockByWarehouse[wh.id] || 0;
    const nextQty = prevQty + qty;
    const totalVal = roundMoney(qty * cost);
    const rec: OpeningBalanceRecord = {
      id: makeId('ob'),
      kind: 'item',
      branchId: wh.branchId,
      date: input.date || todayIso,
      entityId: item.id,
      entityName: item.name,
      warehouseId: wh.id,
      warehouseName: wh.name,
      quantity: qty,
      unitCost: cost,
      amount: totalVal,
      notes: input.notes?.trim() || 'رصيد افتتاحي للبضاعة',
      createdByName: currentUser.fullName,
      createdAt: new Date().toISOString(),
    };
    setState((prev) => {
      const obJournal = buildJournalEntryFromOpeningBalance({
        opening: rec,
        accounts: prev.accounts,
        existingEntries: prev.journalEntries || [],
        actor: { id: currentUser.id, fullName: currentUser.fullName },
        ownerUserId: resolveOwnerUserId(prev),
      });
      return {
        ...prev,
        items: prev.items.map((i) =>
          i.id === item.id
            ? {
                ...i,
                costPrice: cost > 0 ? cost : i.costPrice,
                stockByWarehouse: { ...i.stockByWarehouse, [wh.id]: nextQty },
              }
            : i
        ),
        openingBalances: [rec, ...prev.openingBalances],
        journalEntries: obJournal ? [obJournal, ...(prev.journalEntries || [])] : prev.journalEntries,
        auditLogs: [
        makeAudit(
          currentUser,
          'create',
          'رصيد افتتاحي بضاعة',
          item.id,
          `${item.name} — ${wh.name}`,
          `الكمية: ${prevQty}`,
          `الكمية: ${nextQty} (+${qty} × ${cost})`,
          wh.branchId,
          input.notes,
          {
            fieldChanges: [
              { field: `مخزون ${wh.name}`, before: String(prevQty), after: String(nextQty) },
              { field: 'تكلفة الوحدة', before: String(item.costPrice), after: String(cost) },
            ],
            targetNav: 'accounting',
            targetTab: 'opening_balances',
            targetRecordId: rec.id,
          }
        ),
        ...prev.auditLogs,
      ],
      };
    });
    pushToast('success', `تم إضافة رصيد افتتاحي (${qty} ${item.unit}) للصنف "${item.name}".`);
    return { ok: true };
  };

  const deleteOpeningBalance: StoreContextValue['deleteOpeningBalance'] = (id) => {
    if (!currentUser || !hasPermission(currentUser, 'canDelete')) {
      return { ok: false, error: 'ليست لديك صلاحية الحذف.' };
    }
    const nowIso = getTrustedIsoTimestamp();
    setState((prev) => ({
      ...prev,
      openingBalances: prev.openingBalances.filter((r) => r.id !== id),
      journalEntries: (prev.journalEntries || []).map((je) =>
        je.referenceType === 'opening_balance' && je.referenceId === id && !je.isReversed
          ? { ...je, isReversed: true, syncFlag: 0, updatedAt: nowIso }
          : je
      ),
    }));
    pushToast('info', 'تم حذف سجل الرصيد الافتتاحي.');
    return { ok: true };
  };

  const saveTickerAnnouncement: StoreContextValue['saveTickerAnnouncement'] = (input) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'فقط مدير النظام يمكنه إدارة شريط الأخبار والتنبيهات.' };
    }
    if (!input.text.trim()) return { ok: false, error: 'أدخل نص التنبيه أولاً.' };
    if (input.id) {
      setState((prev) => ({
        ...prev,
        tickerAnnouncements: prev.tickerAnnouncements.map((t) =>
          t.id === input.id ? { ...t, text: input.text.trim(), level: input.level, branchId: input.branchId, isActive: input.isActive } : t
        ),
      }));
      pushToast('success', 'تم تحديث خبر الشريط.');
    } else {
      const created: TickerAnnouncement = {
        id: makeId('tck'),
        text: input.text.trim(),
        level: input.level,
        branchId: input.branchId,
        isActive: input.isActive,
        createdByName: currentUser.fullName,
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        tickerAnnouncements: [created, ...prev.tickerAnnouncements],
      }));
      pushToast('success', 'تم نشر التنبيه في الشريط العلوي.');
    }
    return { ok: true };
  };

  const toggleTickerAnnouncement = (id: string) => {
    if (!currentUser || currentUser.role !== 'admin') return;
    setState((prev) => ({
      ...prev,
      tickerAnnouncements: prev.tickerAnnouncements.map((t) =>
        t.id === id ? { ...t, isActive: !t.isActive } : t
      ),
    }));
  };

  const deleteTickerAnnouncement = (id: string) => {
    if (!currentUser || currentUser.role !== 'admin') return;
    setState((prev) => ({
      ...prev,
      tickerAnnouncements: prev.tickerAnnouncements.filter((t) => t.id !== id),
    }));
    pushToast('info', 'تم حذف الخبر من الشريط.');
  };

  const logCustomerMessage: StoreContextValue['logCustomerMessage'] = (input) => {
    if (!currentUser) return;
    const entry: CustomerMessageLog = {
      id: makeId('msg'),
      branchId: workingBranchId,
      customerId: input.customerId,
      customerName: input.customerName,
      phone: input.phone,
      channel: input.channel,
      mode: input.mode,
      body: input.body,
      createdAt: new Date().toISOString(),
      sentByName: currentUser.fullName,
    };
    setState((prev) => ({
      ...prev,
      messageLogs: [entry, ...prev.messageLogs],
    }));
  };

  const upsertAlertAction: StoreContextValue['upsertAlertAction'] = (input) => {
    if (!currentUser) return { ok: false, error: 'يجب تسجيل الدخول أولاً.' };
    if (input.status === 'dismissed' && !(input.dismissReason || '').trim()) {
      return { ok: false, error: 'يرجى إدخال سبب الاستبعاد / الإغلاق.' };
    }
    if (input.status === 'snoozed') {
      if (!(input.snoozeUntil || '').trim()) {
        return { ok: false, error: 'يرجى تحديد تاريخ نهاية التأجيل.' };
      }
      if (!(input.resolutionNote || input.dismissReason || '').trim()) {
        return { ok: false, error: 'يرجى كتابة سبب التأجيل.' };
      }
    }
    if (input.status === 'promised' && !(input.promiseToPayDate || '').trim()) {
      return { ok: false, error: 'يرجى تحديد تاريخ وعد السداد.' };
    }

    const nowIso = getTrustedIsoTimestamp();
    const effectiveBranch = input.branchId || workingBranchId;
    setState((prev) => {
      const existing = (prev.alertActions || []).find((a) => a.alertKey === input.alertKey);
      const nextRecord: AlertActionRecord = {
        alertKey: input.alertKey,
        category: input.category,
        branchId: effectiveBranch,
        entityId: input.entityId ?? existing?.entityId,
        entityName: input.entityName ?? existing?.entityName,
        status: input.status,
        promiseToPayDate:
          input.status === 'promised'
            ? input.promiseToPayDate
            : input.status === 'open'
              ? undefined
              : existing?.promiseToPayDate,
        promisedAmount:
          input.status === 'promised'
            ? input.promisedAmount
            : input.status === 'open'
              ? undefined
              : existing?.promisedAmount,
        baselineOverdueAtPromise:
          input.status === 'promised'
            ? input.baselineOverdueAtPromise ?? existing?.baselineOverdueAtPromise
            : existing?.baselineOverdueAtPromise,
        snoozeUntil: input.status === 'snoozed' ? input.snoozeUntil : undefined,
        assignedToUserId: input.assignedToUserId ?? existing?.assignedToUserId,
        resolutionNote: input.resolutionNote?.trim() || existing?.resolutionNote,
        dismissReason: input.dismissReason?.trim() || existing?.dismissReason,
        handledBy: currentUser.fullName,
        handledAt: nowIso,
      };
      const filtered = (prev.alertActions || []).filter((a) => a.alertKey !== input.alertKey);
      const actionDesc =
        input.status === 'promised'
          ? `تحديد موعد سداد (${input.promiseToPayDate})${input.promisedAmount ? ` بمبلغ ${input.promisedAmount}` : ''}`
          : input.status === 'snoozed'
            ? `تأجيل التنبيه حتى ${input.snoozeUntil} — ${input.resolutionNote || input.dismissReason || ''}`
            : input.status === 'dismissed'
              ? `استبعاد/إغلاق التنبيه — ${input.dismissReason || ''}`
              : input.status === 'resolved'
                ? `معالجة وإغلاق التنبيه — ${input.resolutionNote || ''}`
                : 'تحديث حالة التنبيه';

      const auditEntry = makeAudit(
        currentUser,
        'update',
        'مركز التنبيهات والتحصيل',
        input.entityId || input.alertKey,
        input.entityName || input.alertKey,
        existing ? `الحالة السابقة: ${existing.status}` : null,
        actionDesc,
        effectiveBranch
      );

      return {
        ...prev,
        alertActions: [nextRecord, ...filtered],
        auditLogs: [auditEntry, ...prev.auditLogs],
      };
    });

    if (input.status === 'promised') {
      pushToast('success', `تم حفظ موعد السداد (${input.promiseToPayDate}) في مركز التنبيهات.`);
    } else if (input.status === 'snoozed') {
      pushToast('info', `تم تأجيل التنبيه حتى ${input.snoozeUntil}.`);
    } else if (input.status === 'dismissed' || input.status === 'resolved') {
      pushToast('success', 'تم إغلاق التنبيه وأرشفته في سجل المعالجات.');
    }
    return { ok: true };
  };

  const reopenAlertAction: StoreContextValue['reopenAlertAction'] = (alertKey) => {
    if (!currentUser) return;
    const nowIso = getTrustedIsoTimestamp();
    setState((prev) => {
      const existing = (prev.alertActions || []).find((a) => a.alertKey === alertKey);
      if (!existing) return prev;
      const auditEntry = makeAudit(
        currentUser,
        'update',
        'مركز التنبيهات والتحصيل',
        existing.entityId || alertKey,
        existing.entityName || alertKey,
        `الحالة السابقة: ${existing.status}`,
        'إعادة فتح التنبيه للمتابعة',
        existing.branchId || workingBranchId
      );
      return {
        ...prev,
        alertActions: (prev.alertActions || []).filter((a) => a.alertKey !== alertKey),
        auditLogs: [auditEntry, ...prev.auditLogs],
      };
    });
    void nowIso;
    pushToast('info', 'تمت إعادة فتح التنبيه وإرجاعه إلى القائمة النشطة.');
  };

  const resetDemoData = () => {
    const fresh = sanitizeStateForStorage(createCleanInitialState());
    setState(fresh);
    setCurrentUserId(null);
    setIsOwnerPortal(false);
    setIsPlatformOwnerSession(false);
    setIsOwnerPreviewingSubscriber(false);
    setActiveBranchIdState('all');
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
      localStorage.removeItem(SESSION_KEY);
      localStorage.removeItem(OWNER_SESSION_KEY);
      localStorage.removeItem(PLATFORM_OWNER_SESSION_KEY);
    } catch {
      // ignore
    }
    pushToast('info', 'تم تصفير قاعدة البيانات بنجاح والعودة إلى شاشة الدخول.');
  };

  const cleanResetUnregisteredState = () => {
    const fresh = sanitizeStateForStorage(createCleanInitialState());
    setState(fresh);
    setCurrentUserId(null);
    setIsOwnerPortal(false);
    setIsPlatformOwnerSession(false);
    setIsOwnerPreviewingSubscriber(false);
    setActiveBranchIdState('all');
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
      localStorage.removeItem(SESSION_KEY);
      localStorage.removeItem(OWNER_SESSION_KEY);
      localStorage.removeItem(PLATFORM_OWNER_SESSION_KEY);
    } catch {
      // ignore
    }
    pushToast('success', 'تمت تهيئة بداية نظيفة ومعزولة بنجاح. يمكنك الآن إنشاء حساب مالك جديد أو ربط فرع.');
  };

  // ==================== OFFLINE-FIRST SYNC, DELTA MERGE & TAMPER ALERTS ====================

  const updateSyncConfig: StoreContextValue['updateSyncConfig'] = (partial) => {
    setState((prev) => {
      const current = prev.settings.syncConfig || getDefaultSyncConfig(prev.settings.companyEmail);
      const next: OrganizationSyncConfig = {
        ...current,
        ...partial,
        orgSyncEmail:
          partial.orgSyncEmail !== undefined
            ? normalizeSyncEmail(partial.orgSyncEmail)
            : current.orgSyncEmail,
      };
      return {
        ...prev,
        settings: {
          ...prev.settings,
          syncConfig: next,
        },
      };
    });
    pushToast('success', 'تم حفظ إعدادات المزامنة والبريد الموحّد للمؤسسة.');
  };

  const updateBranchDocRange: StoreContextValue['updateBranchDocRange'] = (branchId, start, end) => {
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 1 || end <= start) {
      return { ok: false, error: 'يجب أن يكون نطاق الأرقام صحيحاً (النهاية أكبر من البداية).' };
    }
    const overlap = state.branches.find((b, idx) => {
      if (b.id === branchId) return false;
      const r = getBranchNumberRange(b, idx);
      return start <= r.end && end >= r.start;
    });
    if (overlap) {
      return {
        ok: false,
        error: `النطاق (${start}–${end}) يتداخل مع نطاق فرع (${overlap.name}). اختر نطاقاً فريداً لكل فرع.`,
      };
    }
    setState((prev) => ({
      ...prev,
      branches: prev.branches.map((b) =>
        b.id === branchId ? { ...b, docNumberRangeStart: Math.floor(start), docNumberRangeEnd: Math.floor(end) } : b
      ),
    }));
    pushToast('success', `تم تحديث نطاق ترقيم المستندات (${start}–${end}).`);
    return { ok: true };
  };

  const exportOrganizationFile: StoreContextValue['exportOrganizationFile'] = ({
    orgSyncEmail,
    targetBranchId = 'all',
  }) => {
    const cleanEmail = normalizeSyncEmail(orgSyncEmail);
    if (!isValidEmail(cleanEmail)) {
      return { ok: false, error: 'يرجى إدخال بريد إلكتروني صحيح لربط المؤسسة وجميع الفروع.' };
    }
    const nowIso = new Date().toISOString();
    const actorName = currentUser?.fullName || 'مدير النظام';
    const pkg = buildOrganizationSetupPackage({
      state,
      exportedBy: actorName,
      orgSyncEmail: cleanEmail,
      targetBranchId,
      nowIso,
    });
    const json = JSON.stringify(pkg, null, 2);
    const brObj =
      targetBranchId === 'all'
        ? null
        : state.branches.find((b) => b.id === targetBranchId) || null;
    const filename = buildTimestampedBackupFilename({
      dbSlug: state.settings.databaseName || state.settings.companyName || 'alkahlani_erp',
      branchCode: targetBranchId === 'all' ? 'ALL' : brObj?.code || targetBranchId,
      branchName: brObj?.name,
      kind: 'org_setup',
      date: nowIso,
    });

    setState((prev) => {
      const curCfg = prev.settings.syncConfig || getDefaultSyncConfig(cleanEmail);
      const logEntry = {
        id: makeId('sync'),
        direction: 'export_org' as const,
        timestamp: nowIso,
        actorName,
        branchId: targetBranchId,
        branchName:
          targetBranchId === 'all'
            ? 'جميع الفروع'
            : prev.branches.find((b) => b.id === targetBranchId)?.name || targetBranchId,
        orgSyncEmail: cleanEmail,
        newInvoicesCount: 0,
        skippedInvoicesCount: 0,
        newVouchersCount: 0,
        skippedVouchersCount: 0,
        newCustomersCount: pkg.customers.length,
        lateEditsDetectedCount: 0,
        packageChecksum: pkg.checksum,
        notes: `تصدير ملف المؤسسة (${pkg.branches.length} فرع / ${pkg.users.length} مستخدم)`,
      };
      return {
        ...prev,
        settings: {
          ...prev.settings,
          syncConfig: {
            ...curCfg,
            orgSyncEmail: cleanEmail,
            lastOrgFileExportAt: nowIso,
          },
        },
        syncHistory: [logEntry, ...(prev.syncHistory || [])],
      };
    });
    pushToast('success', `تم إنشاء ملف المؤسسة (${filename}) مختوماً ببصمة SHA-256.`);
    return { ok: true, pkg, json, filename };
  };

  const importOrganizationFile: StoreContextValue['importOrganizationFile'] = ({
    jsonText,
    selectedBranchId,
    username,
    password,
  }) => {
    const check = validateOrganizationSetupPackage(jsonText);
    if (!check.ok) return { ok: false, error: check.error };
    const { pkg } = check;
    const auth = matchUserCredentials({
      users: pkg.users,
      branches: pkg.branches,
      username,
      password,
      selectedBranchId: selectedBranchId || 'auto',
    });
    if (!auth.ok) {
      return { ok: false, error: auth.error };
    }
    const matchedUser = auth.user;
    const branch = auth.branch || pkg.branches.find((b) => b.id === selectedBranchId) || pkg.branches[0];
    if (!branch) return { ok: false, error: 'الفرع المختار غير موجود داخل ملف المؤسسة.' };

    const nowIso = new Date().toISOString();
    const isBranchDevice = matchedUser.role !== 'admin';

    setState((prev) => {
      const nextSyncCfg: OrganizationSyncConfig = {
        orgId: pkg.orgId,
        orgSyncEmail: normalizeSyncEmail(pkg.orgSyncEmail),
        deviceRole: isBranchDevice ? 'branch_offline' : 'hq_admin',
        lockedBranchId: isBranchDevice ? branch.id : undefined,
        lateEditMergePolicy: pkg.settings.syncConfig?.lateEditMergePolicy || 'freeze_for_review',
        licenseLockedLocally: true,
        licenseActivatedViaImportAt: nowIso,
        masterKeyRequiredForAdminOverride: true,
        lastOrgFileImportAt: nowIso,
      };
      const logEntry = {
        id: makeId('sync'),
        direction: 'import_org' as const,
        timestamp: nowIso,
        actorName: matchedUser.fullName,
        branchId: branch.id,
        branchName: branch.name,
        orgSyncEmail: pkg.orgSyncEmail,
        newInvoicesCount: 0,
        skippedInvoicesCount: 0,
        newVouchersCount: 0,
        skippedVouchersCount: 0,
        newCustomersCount: pkg.customers.length,
        lateEditsDetectedCount: 0,
        packageChecksum: pkg.checksum,
        notes: isBranchDevice
          ? `تفعيل فرع (${branch.name}) محلياً للعمل بدون إنترنت`
          : 'استيراد ملف المؤسسة على جهاز المدير العام',
      };
      return sanitizeStateForStorage({
        ...prev,
        branches: pkg.branches,
        warehouses: pkg.warehouses,
        cashboxes: pkg.cashboxes,
        regions: pkg.regions,
        customerGroups: pkg.customerGroups,
        specialGroups: pkg.specialGroups,
        items: pkg.items,
        accounts: pkg.accounts,
        users: pkg.users,
        customers: pkg.customers,
        suppliers: pkg.suppliers,
        ownerConfig: { ...prev.ownerConfig, ...pkg.ownerConfig },
        settings: {
          ...prev.settings,
          ...pkg.settings,
          hasRegisteredAccount: true,
          syncConfig: nextSyncCfg,
        },
        syncHistory: [logEntry, ...(prev.syncHistory || [])],
      });
    });

    setCurrentUserId(matchedUser.id);
    setActiveBranchIdState(isBranchDevice ? branch.id : 'all');
    setActiveNav('dashboard');
    pushToast(
      'success',
      `تم تفعيل الفرع (${branch.name}) وربطه بالبريد الموحّد (${pkg.orgSyncEmail}) بنجاح — يعمل الآن بدون إنترنت!`
    );
    return { ok: true, branchName: branch.name, userFullName: matchedUser.fullName };
  };

  const exportBranchDeltaPackage: StoreContextValue['exportBranchDeltaPackage'] = (params) => {
    const branchId = params?.branchId || workingBranchId;
    const includeAllBranchRecords = Boolean(params?.includeAllBranchRecords);
    const nowIso = new Date().toISOString();
    const actorName = currentUser?.fullName || 'موظف الفرع';
    const res = buildDeltaPackage({
      state,
      branchId,
      exportedBy: actorName,
      includeAllBranchRecords,
      nowIso,
    });
    if (!res.ok) return { ok: false, error: res.error };

    const { pkg } = res;
    const exportedInvIds = new Set(pkg.invoices.map((i) => i.id));
    const exportedVchIds = new Set(pkg.vouchers.map((v) => v.id));
    const exportedEditIds = new Set(pkg.editsLog.map((e) => e.id));
    const filename = buildTimestampedBackupFilename({
      dbSlug: state.settings.databaseName || state.settings.companyName || 'alkahlani_erp',
      branchCode: pkg.branchCode,
      branchName: pkg.branchName,
      kind: 'branch_delta',
      date: nowIso,
    });

    setState((prev) => {
      const curCfg = prev.settings.syncConfig || getDefaultSyncConfig(prev.settings.companyEmail);
      const logEntry = {
        id: makeId('sync'),
        direction: 'export_delta' as const,
        timestamp: nowIso,
        actorName,
        branchId: pkg.branchId,
        branchName: pkg.branchName,
        orgSyncEmail: pkg.orgSyncEmail,
        newInvoicesCount: pkg.invoices.length,
        skippedInvoicesCount: 0,
        newVouchersCount: pkg.vouchers.length,
        skippedVouchersCount: 0,
        newCustomersCount: pkg.customers.length,
        lateEditsDetectedCount: pkg.editsLog.length,
        packageChecksum: pkg.checksum,
        notes: `تصدير حزمة دلتا (${pkg.invoices.length} فاتورة، ${pkg.vouchers.length} سند، ${pkg.editsLog.length} سجل تعديل متأخر)`,
      };
      return {
        ...prev,
        invoices: prev.invoices.map((i) =>
          exportedInvIds.has(i.id)
            ? {
                ...i,
                uuid: ensureRecordUuid('inv', i),
                isSynced: true,
                syncedAt: i.syncedAt || nowIso,
                isModifiedAfterSync: false,
              }
            : i
        ),
        vouchers: prev.vouchers.map((v) =>
          exportedVchIds.has(v.id)
            ? {
                ...v,
                uuid: ensureRecordUuid('vch', v),
                isSynced: true,
                syncedAt: v.syncedAt || nowIso,
                isModifiedAfterSync: false,
              }
            : v
        ),
        pendingBranchEditsLog: (prev.pendingBranchEditsLog || []).filter(
          (e) => !exportedEditIds.has(e.id)
        ),
        settings: {
          ...prev.settings,
          syncConfig: {
            ...curCfg,
            lastDeltaExportAt: nowIso,
          },
        },
        syncHistory: [logEntry, ...(prev.syncHistory || [])],
      };
    });

    pushToast(
      'success',
      `تم تجهيز حزمة الفرع (${pkg.branchName}): ${pkg.invoices.length} فاتورة و ${pkg.vouchers.length} سند.`
    );
    return { ok: true, pkg, json: JSON.stringify(pkg, null, 2), filename };
  };

  const mergeDeltaPackageJson: StoreContextValue['mergeDeltaPackageJson'] = ({
    jsonText,
    policy,
    fileName,
  }) => {
    const validated = validateDeltaPackage(jsonText);
    if (!validated.ok) return { ok: false, error: validated.error };

    const mergedByName = currentUser?.fullName || 'مدير النظام';
    const nowIso = new Date().toISOString();
    const result = mergeDeltaPackageIntoState({
      hqState: state,
      delta: validated.pkg,
      mergedByName,
      policy,
      nowIso,
    });
    if (!result.ok) return { ok: false, error: result.error };

    const fileTs = validated.pkg.generatedAt || nowIso;
    const prevCfg = result.nextState.settings.syncConfig || getDefaultSyncConfig(state.settings.companyEmail);
    const updatedCursors = updateBranchSyncCursor({
      existingMap: prevCfg.branchLastSyncMap,
      pkg: validated.pkg,
      fileName:
        fileName ||
        buildTimestampedBackupFilename({
          dbSlug: state.settings.databaseName || state.settings.companyName,
          branchCode: validated.pkg.branchCode,
          kind: 'branch_delta',
          date: fileTs,
        }),
      fileTimestampIso: fileTs,
      mergedInvoices: result.summary.newInvoicesCount,
      mergedVouchers: result.summary.newVouchersCount,
    });

    setState({
      ...result.nextState,
      settings: {
        ...result.nextState.settings,
        syncConfig: {
          ...prevCfg,
          lastSyncAt: fileTs,
          branchLastSyncMap: updatedCursors,
          processedFileChecksums: appendProcessedChecksums(prevCfg.processedFileChecksums, [
            validated.pkg.checksum,
          ]),
        },
      },
    });
    if (result.newAlerts.length > 0) {
      pushToast(
        'warning',
        `⚠️ تم الدمج مع رصد ${result.newAlerts.length} تعديل/حذف متأخر بعد المزامنة! راجع الشريط الأمني الأحمر.`
      );
    } else {
      pushToast(
        'success',
        `تم دمج حزمة (${result.summary.branchName}): ${result.summary.newInvoicesCount} فاتورة جديدة، ${result.summary.newVouchersCount} سند جديد (تم تخطي ${result.summary.skippedInvoicesCount + result.summary.skippedVouchersCount} مكرر بالـ UUID).`
      );
    }
    return { ok: true, summary: result.summary, newAlerts: result.newAlerts };
  };

  const mergeDeltaBatchIncremental: StoreContextValue['mergeDeltaBatchIncremental'] = ({
    candidates,
    policy,
    folderKey,
    ignoreTimestampCursor,
  }) => {
    const actorName = currentUser?.fullName || 'مدير النظام';
    const effectivePolicy =
      policy || state.settings.syncConfig?.lateEditMergePolicy || 'freeze_for_review';
    const batchRes = runIncrementalBatchMerge({
      hqState: state,
      candidates,
      policy: effectivePolicy,
      actorName,
      folderKey,
      ignoreTimestampCursor,
    });

    if (batchRes.mergedFilesCount > 0) {
      setState(batchRes.nextState);
      if (batchRes.allNewAlerts.length > 0) {
        pushToast(
          'warning',
          `تم دمج ${batchRes.mergedFilesCount} ملف جديد مع رصد ${batchRes.allNewAlerts.length} تعديل/حذف متأخر بعد الرفع!`
        );
      } else {
        pushToast(
          'success',
          `تم دمج ${batchRes.mergedFilesCount} ملف جديد (${batchRes.totalNewInvoices} فاتورة، ${batchRes.totalNewVouchers} سند) وتجاهل ${batchRes.filterReport.skippedOlder.length + batchRes.filterReport.skippedDuplicate.length} ملف قديم/مكرر.`
        );
      }
    } else if (
      batchRes.filterReport.skippedOlder.length + batchRes.filterReport.skippedDuplicate.length >
      0
    ) {
      pushToast(
        'info',
        `جميع الملفات المفحوصة (${batchRes.filterReport.totalScanned}) تمت مزامنتها مسبقاً أو أقدم من آخر مزامنة.`
      );
    } else {
      pushToast('error', 'لم يُعثر على ملفات مزامنة صالحة (.alk-delta.json) للدمج.');
    }

    return batchRes;
  };

  const updateBranchDriveSubfolder: StoreContextValue['updateBranchDriveSubfolder'] = (
    branchId,
    folderUrl
  ) => {
    const br = state.branches.find((b) => b.id === branchId);
    if (!br) return;
    setState((prev) => {
      const cfg = prev.settings.syncConfig || getDefaultSyncConfig(prev.settings.companyEmail);
      const map = { ...(cfg.branchLastSyncMap || {}) };
      const existing = map[branchId];
      map[branchId] = {
        branchId: br.id,
        branchCode: br.code,
        branchName: br.name,
        lastSyncAt: existing?.lastSyncAt || '',
        lastFileName: existing?.lastFileName,
        lastChecksum: existing?.lastChecksum,
        driveSubfolderUrl: folderUrl.trim(),
        totalMergedFiles: existing?.totalMergedFiles ?? 0,
        totalMergedInvoices: existing?.totalMergedInvoices ?? 0,
        totalMergedVouchers: existing?.totalMergedVouchers ?? 0,
      };
      return {
        ...prev,
        settings: {
          ...prev.settings,
          syncConfig: { ...cfg, branchLastSyncMap: map },
        },
      };
    });
    pushToast('success', `تم حفظ رابط مجلد Google Drive لفرع «${br.name}».`);
  };

  const resetBranchSyncCursor: StoreContextValue['resetBranchSyncCursor'] = (branchId) => {
    const br = state.branches.find((b) => b.id === branchId);
    setState((prev) => {
      const cfg = prev.settings.syncConfig || getDefaultSyncConfig(prev.settings.companyEmail);
      const map = { ...(cfg.branchLastSyncMap || {}) };
      if (map[branchId]) {
        map[branchId] = {
          ...map[branchId],
          lastSyncAt: '',
          lastFileName: undefined,
          lastChecksum: undefined,
        };
      }
      return {
        ...prev,
        settings: {
          ...prev.settings,
          syncConfig: {
            ...cfg,
            branchLastSyncMap: map,
            processedFileChecksums: [],
          },
        },
      };
    });
    pushToast('info', `تمت إعادة ضبط مؤشر آخر مزامنة لفرع «${br?.name || branchId}» — سيبقى منع التكرار بالـ UUID فعالاً.`);
  };

  const resolveLateModAlert: StoreContextValue['resolveLateModAlert'] = ({
    alertId,
    decision,
    reviewNote,
  }) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'فقط المدير العام يملك صلاحية اعتماد أو استرجاع التعديلات المتأخرة.' };
    }
    const alert = (state.lateModAlerts || []).find((a) => a.id === alertId);
    if (!alert) return { ok: false, error: 'التنبيه غير موجود.' };
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);

    setState((prev) => {
      let invoices = prev.invoices;
      let vouchers = prev.vouchers;
      let customers = prev.customers;
      let suppliers = prev.suppliers;
      let cashboxes = prev.cashboxes;
      let items = prev.items.map((it) => ({ ...it, stockByWarehouse: { ...it.stockByWarehouse } }));
      let nextOutbox = prev.syncOutbox;

      const touchedItemIds = new Set<string>();
      const touchedCustomerIds = new Set<string>();
      const touchedSupplierIds = new Set<string>();
      const touchedCashboxIds = new Set<string>();
      const stockSign = (type: Invoice['type']) =>
        type === 'sale' || type === 'purchase_return' ? -1 : 1;

      const applyInvoiceStockDelta = (
        whId: string,
        lines: Invoice['lines'],
        invType: Invoice['type'],
        multiplier: 1 | -1
      ) => {
        const dir = stockSign(invType) * multiplier;
        for (const ln of lines) {
          const itemIdx = items.findIndex((it) => it.id === ln.itemId);
          if (itemIdx >= 0) {
            const qty = roundMoney(ln.quantityInBaseUnit || ln.quantity);
            const cur = items[itemIdx].stockByWarehouse[whId] ?? 0;
            items[itemIdx].stockByWarehouse[whId] = roundMoney(Math.max(0, cur + dir * qty));
            items[itemIdx].syncFlag = 0;
            items[itemIdx].updatedAt = nowIso;
            touchedItemIds.add(items[itemIdx].id);
          }
        }
      };

      const applyInvoiceFinanceDelta = (inv: Invoice, signedDelta: number) => {
        if (signedDelta === 0) return;
        const isCredit = inv.paymentMethod === 'credit';
        const isSaleSide = inv.type === 'sale' || inv.type === 'sale_return';
        const isReturn = inv.type === 'sale_return' || inv.type === 'purchase_return';
        const sign = isReturn ? -1 : 1;
        if (isCredit) {
          if (isSaleSide && inv.partyId !== 'cash_customer') {
            customers = customers.map((c) => {
              if (c.id !== inv.partyId) return c;
              touchedCustomerIds.add(c.id);
              return { ...c, balance: roundMoney(c.balance + sign * signedDelta), syncFlag: 0 as const, updatedAt: nowIso };
            });
          } else if (!isSaleSide) {
            suppliers = suppliers.map((s) => {
              if (s.id !== inv.partyId) return s;
              touchedSupplierIds.add(s.id);
              return { ...s, balance: roundMoney(s.balance + sign * signedDelta), syncFlag: 0 as const, updatedAt: nowIso };
            });
          }
        } else if (inv.cashboxId) {
          const cbDir = isSaleSide ? 1 : -1;
          cashboxes = cashboxes.map((cb) => {
            if (cb.id !== inv.cashboxId) return cb;
            touchedCashboxIds.add(cb.id);
            return { ...cb, balance: roundMoney(cb.balance + cbDir * sign * signedDelta), syncFlag: 0 as const, updatedAt: nowIso };
          });
        }
      };

      if (alert.entityType === 'invoice') {
        const currentInv = prev.invoices.find(
          (i) => i.id === alert.entityId || ensureRecordUuid('inv', i) === alert.uuid
        );
        const snapOld = alert.oldSnapshot as Partial<Invoice> | undefined;
        const snapNew = alert.newSnapshot as Partial<Invoice> | undefined;

        if (decision === 'approved') {
          if (alert.action === 'deleted_after_sync' && currentInv) {
            applyInvoiceFinanceDelta(currentInv, -currentInv.netTotal);
            applyInvoiceStockDelta(currentInv.warehouseId, currentInv.lines, currentInv.type, -1);
            invoices = invoices.filter((i) => i.id !== currentInv.id);
            const tbl = currentInv.type === 'sale_return' || currentInv.type === 'purchase_return' ? 'returns' : 'invoices';
            nextOutbox = enqueueOutboxEntry(nextOutbox, {
              tableName: tbl,
              operation: 'DELETE',
              recordId: currentInv.id,
              globalId: currentInv.globalId || currentInv.uuid || currentInv.id,
              payload: { id: currentInv.id, globalId: currentInv.globalId || currentInv.uuid || currentInv.id, syncFlag: 2 },
              userId: ownerUid,
              branchId: currentInv.branchId,
              nowIso,
            });
          } else if (currentInv) {
            const targetNet = typeof snapNew?.netTotal === 'number' ? snapNew.netTotal : alert.newAmount;
            const delta = roundMoney(targetNet - currentInv.netTotal);
            applyInvoiceFinanceDelta(currentInv, delta);
            if (snapNew?.lines && Array.isArray(snapNew.lines)) {
              applyInvoiceStockDelta(currentInv.warehouseId, currentInv.lines, currentInv.type, -1);
              applyInvoiceStockDelta(snapNew.warehouseId || currentInv.warehouseId, snapNew.lines, currentInv.type, 1);
            }
            const updatedInv: Invoice = {
              ...currentInv,
              lines: snapNew?.lines ? snapNew.lines : currentInv.lines,
              warehouseId: snapNew?.warehouseId || currentInv.warehouseId,
              date: snapNew?.date || currentInv.date,
              subtotal: typeof snapNew?.subtotal === 'number' ? snapNew.subtotal : currentInv.subtotal,
              netTotal: targetNet,
              discount: typeof snapNew?.discount === 'number' ? snapNew.discount : currentInv.discount,
              notes: snapNew?.notes !== undefined ? snapNew.notes : alert.newNotes ?? currentInv.notes,
              version: Math.max(currentInv.version || 1, (snapNew?.version || 1)),
              isModifiedAfterSync: false,
              frozenForReview: false,
              syncFlag: 0 as const,
              updatedAt: nowIso,
            };
            invoices = invoices.map((i) => (i.id === currentInv.id ? updatedInv : i));
            const tbl = updatedInv.type === 'sale_return' || updatedInv.type === 'purchase_return' ? 'returns' : 'invoices';
            nextOutbox = enqueueOutboxEntry(nextOutbox, {
              tableName: tbl,
              operation: 'UPDATE',
              recordId: updatedInv.id,
              globalId: updatedInv.globalId || updatedInv.uuid || updatedInv.id,
              payload: updatedInv,
              userId: ownerUid,
              branchId: updatedInv.branchId,
              nowIso,
            });
          }
        } else {
          if (currentInv) {
            const origNet = typeof snapOld?.netTotal === 'number' ? snapOld.netTotal : alert.oldAmount;
            const delta = roundMoney(origNet - currentInv.netTotal);
            applyInvoiceFinanceDelta(currentInv, delta);
            if (snapOld?.lines && Array.isArray(snapOld.lines)) {
              applyInvoiceStockDelta(currentInv.warehouseId, currentInv.lines, currentInv.type, -1);
              applyInvoiceStockDelta(snapOld.warehouseId || currentInv.warehouseId, snapOld.lines, currentInv.type, 1);
            }
            const revertedInv: Invoice = {
              ...currentInv,
              lines: snapOld?.lines ? snapOld.lines : currentInv.lines,
              warehouseId: snapOld?.warehouseId || currentInv.warehouseId,
              date: snapOld?.date || currentInv.date,
              subtotal: typeof snapOld?.subtotal === 'number' ? snapOld.subtotal : currentInv.subtotal,
              netTotal: origNet,
              discount: typeof snapOld?.discount === 'number' ? snapOld.discount : currentInv.discount,
              notes: snapOld?.notes !== undefined ? snapOld.notes : alert.oldNotes ?? currentInv.notes,
              isModifiedAfterSync: false,
              isDeletedAfterSync: false,
              frozenForReview: false,
              syncFlag: 0 as const,
              updatedAt: nowIso,
            };
            invoices = invoices.map((i) => (i.id === currentInv.id ? revertedInv : i));
            const tbl = revertedInv.type === 'sale_return' || revertedInv.type === 'purchase_return' ? 'returns' : 'invoices';
            nextOutbox = enqueueOutboxEntry(nextOutbox, {
              tableName: tbl,
              operation: 'UPDATE',
              recordId: revertedInv.id,
              globalId: revertedInv.globalId || revertedInv.uuid || revertedInv.id,
              payload: revertedInv,
              userId: ownerUid,
              branchId: revertedInv.branchId,
              nowIso,
            });
          } else if (snapOld && snapOld.id) {
            const restored: Invoice = {
              ...(snapOld as Invoice),
              isModifiedAfterSync: false,
              isDeletedAfterSync: false,
              frozenForReview: false,
              syncFlag: 0 as const,
              updatedAt: nowIso,
            };
            applyInvoiceFinanceDelta(restored, restored.netTotal);
            applyInvoiceStockDelta(restored.warehouseId, restored.lines, restored.type, 1);
            invoices = [restored, ...invoices];
            const tbl = restored.type === 'sale_return' || restored.type === 'purchase_return' ? 'returns' : 'invoices';
            nextOutbox = enqueueOutboxEntry(nextOutbox, {
              tableName: tbl,
              operation: 'INSERT',
              recordId: restored.id,
              globalId: restored.globalId || restored.uuid || restored.id,
              payload: restored,
              userId: ownerUid,
              branchId: restored.branchId,
              nowIso,
            });
          }
        }
      } else if (alert.entityType === 'voucher') {
        const currentVch = prev.vouchers.find(
          (v) => v.id === alert.entityId || ensureRecordUuid('vch', v) === alert.uuid
        );
        const snapOld = alert.oldSnapshot as Partial<Voucher> | undefined;
        if (decision === 'approved' && alert.action === 'deleted_after_sync' && currentVch) {
          vouchers = vouchers.filter((v) => v.id !== currentVch.id);
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'expenses',
            operation: 'DELETE',
            recordId: currentVch.id,
            globalId: currentVch.globalId || currentVch.uuid || currentVch.id,
            payload: { id: currentVch.id, globalId: currentVch.globalId || currentVch.uuid || currentVch.id, syncFlag: 2 },
            userId: ownerUid,
            branchId: currentVch.branchId,
            nowIso,
          });
        } else if (currentVch) {
          const targetAmt = decision === 'approved' ? alert.newAmount : alert.oldAmount;
          const delta = roundMoney(targetAmt - currentVch.amount);
          if (delta !== 0 && currentVch.cashboxId) {
            const sign = currentVch.direction === 'in' ? 1 : -1;
            cashboxes = cashboxes.map((cb) => {
              if (cb.id !== currentVch.cashboxId) return cb;
              touchedCashboxIds.add(cb.id);
              return { ...cb, balance: roundMoney(cb.balance + sign * delta), syncFlag: 0 as const, updatedAt: nowIso };
            });
          }
          const updatedVch: Voucher = {
            ...currentVch,
            amount: targetAmt,
            notes: decision === 'approved' ? alert.newNotes || currentVch.notes : snapOld?.notes || currentVch.notes,
            isModifiedAfterSync: false,
            isDeletedAfterSync: false,
            frozenForReview: false,
            syncFlag: 0 as const,
            updatedAt: nowIso,
          };
          vouchers = vouchers.map((v) => (v.id === currentVch.id ? updatedVch : v));
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'expenses',
            operation: 'UPDATE',
            recordId: updatedVch.id,
            globalId: updatedVch.globalId || updatedVch.uuid || updatedVch.id,
            payload: updatedVch,
            userId: ownerUid,
            branchId: updatedVch.branchId,
            nowIso,
          });
        }
      }

      for (const itId of touchedItemIds) {
        const it = items.find((x) => x.id === itId);
        if (it) {
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'inventory_items',
            operation: 'UPDATE',
            recordId: it.id,
            globalId: it.globalId || it.id,
            payload: it,
            userId: ownerUid,
            branchId: it.branchId,
            nowIso,
          });
        }
      }
      for (const cId of touchedCustomerIds) {
        const c = customers.find((x) => x.id === cId);
        if (c) {
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'customers',
            operation: 'UPDATE',
            recordId: c.id,
            globalId: c.globalId || c.id,
            payload: c,
            userId: ownerUid,
            branchId: c.branchId,
            nowIso,
          });
        }
      }
      for (const sId of touchedSupplierIds) {
        const s = suppliers.find((x) => x.id === sId);
        if (s) {
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'suppliers',
            operation: 'UPDATE',
            recordId: s.id,
            globalId: s.globalId || s.id,
            payload: s,
            userId: ownerUid,
            branchId: s.branchId,
            nowIso,
          });
        }
      }
      for (const cbId of touchedCashboxIds) {
        const cb = cashboxes.find((x) => x.id === cbId);
        if (cb) {
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'cashboxes',
            operation: 'UPDATE',
            recordId: cb.id,
            globalId: cb.globalId || cb.id,
            payload: cb,
            userId: ownerUid,
            branchId: cb.branchId,
            nowIso,
          });
        }
      }

      const nextAlerts = (prev.lateModAlerts || []).map((a) =>
        a.id === alertId
          ? {
              ...a,
              status: decision,
              reviewedBy: currentUser.fullName,
              reviewedAt: nowIso,
              reviewNote: reviewNote?.trim() || undefined,
            }
          : a
      );

      const auditEntry = makeAudit(
        currentUser,
        decision === 'approved' ? 'update' : 'override',
        decision === 'approved' ? 'اعتماد تعديل فرع متأخر' : 'استرجاع النسخة الأصلية (رفض تعديل متأخر)',
        alert.entityId,
        alert.docNumber,
        `أصل المركز: ${alert.oldAmount} | تعديل الفرع: ${alert.newAmount}`,
        `القرار: ${decision === 'approved' ? 'معتمد' : 'مسترجع للأصل'}${reviewNote ? ` | ${reviewNote}` : ''}`,
        alert.branchId
      );

      return {
        ...prev,
        invoices,
        vouchers,
        customers,
        suppliers,
        cashboxes,
        items,
        syncOutbox: nextOutbox,
        lateModAlerts: nextAlerts,
        auditLogs: [auditEntry, ...prev.auditLogs],
      };
    });

    pushToast(
      decision === 'approved' ? 'success' : 'info',
      decision === 'approved'
        ? `تم اعتماد تعديل المستند ${alert.docNumber} وفك التجميد.`
        : `تم رفض التعديل واسترجاع النسخة الأصلية للمستند ${alert.docNumber} بنجاح.`
    );
    return { ok: true };
  };

  const simulateDemoLateEditMerge: StoreContextValue['simulateDemoLateEditMerge'] = () => {
    const syncCfg = state.settings.syncConfig || getDefaultSyncConfig(state.settings.companyEmail);
    const branch = state.branches[0];
    if (!branch) return { ok: false, error: 'لا يوجد فرع في النظام لإجراء المحاكاة.' };

    const nowIso = new Date().toISOString();
    const yesterdayIso = new Date(Date.now() - 86400_000).toISOString();
    const baseInv = state.invoices.find((i) => i.branchId === branch.id) || state.invoices[0];
    const targetBranch = baseInv
      ? state.branches.find((b) => b.id === baseInv.branchId) || branch
      : branch;

    let workingHqState = state;
    let targetInv: Invoice;

    if (baseInv) {
      const stableUuid = ensureRecordUuid('inv', baseInv);
      targetInv = {
        ...baseInv,
        uuid: stableUuid,
        isSynced: true,
        syncedAt: baseInv.syncedAt || yesterdayIso,
        version: baseInv.version || 1,
      };
      workingHqState = {
        ...state,
        invoices: state.invoices.map((i) => (i.id === baseInv.id ? targetInv : i)),
      };
    } else {
      const cust = state.customers[0];
      const wh = state.warehouses[0];
      targetInv = {
        id: 'inv-sim-1055',
        uuid: ensureRecordUuid('inv', { id: 'inv-sim-1055', branchId: targetBranch.id }),
        invoiceNumber: `SL-${nowIso.slice(0, 4)}-1055`,
        type: 'sale',
        branchId: targetBranch.id,
        warehouseId: wh?.id || 'wh-1',
        date: yesterdayIso.slice(0, 10),
        partyId: cust?.id || 'cash_customer',
        partyName: cust?.name || 'عميل نقدي',
        paymentMethod: 'credit',
        lines: [],
        subtotal: 50000,
        discount: 0,
        netTotal: 50000,
        totalCost: 38000,
        notes: 'فاتورة مبيعات معتمدة ومرفوعة أمس',
        createdByUserId: 'usr-branch-demo',
        createdByName: 'أحمد صالح (محاسب الفرع)',
        createdByRole: 'trusted',
        createdAt: yesterdayIso,
        updatedAt: yesterdayIso,
        version: 1,
        isSynced: true,
        syncedAt: yesterdayIso,
      };
      workingHqState = {
        ...state,
        invoices: [targetInv, ...state.invoices],
      };
    }

    const oldNet = targetInv.netTotal;
    const tamperedDiscount = roundMoney((targetInv.discount || 0) + Math.max(500, Math.round(oldNet * 0.1)));
    const tamperedNet = Math.max(0, roundMoney(oldNet - Math.max(500, Math.round(oldNet * 0.1))));

    const tamperedInv: Invoice = {
      ...targetInv,
      discount: tamperedDiscount,
      netTotal: tamperedNet,
      notes: `${targetInv.notes ? targetInv.notes + ' | ' : ''}تم إضافة خصم إضافي بعد المزامنة`,
      updatedAt: nowIso,
      version: (targetInv.version || 1) + 1,
      isSynced: true,
      isModifiedAfterSync: true,
      createdByName: 'أحمد صالح (محاسب الفرع)',
    };

    const simulatedBranchState: AppState = {
      ...workingHqState,
      settings: {
        ...workingHqState.settings,
        syncConfig: syncCfg,
      },
      invoices: [tamperedInv],
      vouchers: [],
      pendingBranchEditsLog: [
        {
          id: makeId('sim-lmod'),
          uuid: targetInv.uuid!,
          entityType: 'invoice',
          entityId: targetInv.id,
          docNumber: targetInv.invoiceNumber,
          branchId: targetBranch.id,
          branchName: targetBranch.name,
          action: 'modified_after_sync',
          modifiedByUserId: 'usr-branch-demo',
          modifiedByUserName: 'أحمد صالح (محاسب الفرع)',
          modifiedAt: nowIso,
          syncedAt: yesterdayIso,
          oldAmount: oldNet,
          newAmount: tamperedNet,
          oldNotes: targetInv.notes,
          newNotes: tamperedInv.notes,
          oldSnapshot: { ...targetInv } as unknown as Record<string, unknown>,
          newSnapshot: { ...tamperedInv } as unknown as Record<string, unknown>,
          fieldChanges: [
            {
              field: 'الخصم',
              before: String(targetInv.discount || 0),
              after: String(tamperedDiscount),
            },
            {
              field: 'صافي الفاتورة',
              before: String(oldNet),
              after: String(tamperedNet),
            },
          ],
          status: 'pending_review',
        },
      ],
    };

    const built = buildDeltaPackage({
      state: simulatedBranchState,
      branchId: targetBranch.id,
      exportedBy: 'أحمد صالح (محاسب الفرع)',
      nowIso,
    });
    if (!built.ok) return { ok: false, error: built.error };

    const merged = mergeDeltaPackageIntoState({
      hqState: workingHqState,
      delta: built.pkg,
      mergedByName: currentUser?.fullName || 'مدير النظام',
      nowIso,
    });
    if (!merged.ok) return { ok: false, error: merged.error };

    setState(merged.nextState);
    pushToast(
      'warning',
      `⚠️ محاكاة ناجحة: تم دمج حزمة (${targetBranch.name}) ورصد تعديل متأخر على الفاتورة ${targetInv.invoiceNumber}!`
    );
    return { ok: true, summary: merged.summary, newAlerts: merged.newAlerts };
  };

  const runAutoLocalBackupNow: StoreContextValue['runAutoLocalBackupNow'] = async (
    label = 'نسخة محلية يدوية فورية'
  ) => {
    const snap = await saveSafetySnapshot(state, label);
    const nowIso = new Date().toISOString();
    try {
      localStorage.setItem('alkahlani_last_auto_local_backup_iso', nowIso);
    } catch {
      // ignore
    }
    if (snap) {
      setState((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          syncConfig: {
            ...(prev.settings.syncConfig || getDefaultSyncConfig(prev.settings.companyEmail)),
            lastAutoLocalBackupAt: nowIso,
          },
        },
      }));
      pushToast('success', 'تم حفظ نسخة الأمان المحلية الفورية بنجاح.');
      return true;
    }
    pushToast('error', 'تعذّر حفظ نسخة الأمان المحلية على هذا المتصفح.');
    return false;
  };

  const pickDailyBackupFolder: StoreContextValue['pickDailyBackupFolder'] = async () => {
    const res = await pickAutoBackupFolder();
    if (res.ok) {
      setState((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          autoBackupFolderName: res.folderName,
        },
      }));
      pushToast('success', `تم تعيين مجلد النسخ اليومي التلقائي: ${res.folderName}`);
      return { ok: true, folderName: res.folderName };
    }
    if (!res.cancelled) {
      pushToast('warning', res.error);
    }
    return { ok: false, cancelled: res.cancelled, error: res.error };
  };

  const runDailyFolderBackupNow: StoreContextValue['runDailyFolderBackupNow'] = async (silent = false) => {
    const res = await writeBackupToConfiguredFolder(stateRef.current, { todayIso });
    if (res.ok) {
      setState((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          autoBackupFolderName: res.folderName,
          lastAutoDailyFolderBackupDate: todayIso,
        },
      }));
      if (!silent) {
        pushToast('success', `تم حفظ النسخة المضغوطة (${res.fileName}) داخل مجلد: ${res.folderName}`);
      }
      return { ok: true, fileName: res.fileName, folderName: res.folderName };
    }
    if (!silent) {
      pushToast('warning', res.error);
    }
    return { ok: false, error: res.error };
  };

  return (
    <StoreContext.Provider
      value={{
        state,
        currentUser,
        activeBranchId,
        setActiveBranchId,
        workingBranchId,
        activeNav,
        setActiveNav,
        deepLink,
        jumpToRecord,
        clearDeepLink,
        alertsModalOpen,
        setAlertsModalOpen,
        alerts,
        cashboxAlerts,
        duplicateAlerts,
        unseenAdminOverrides,
        acknowledgeAdminOverride,
        markNotificationRead,
        markAllNotificationsRead,
        isOwnerPortal,
        isOwnerPreviewingSubscriber,
        isPlatformOwnerSession,
        loginOwnerPortal,
        logoutOwnerPortal,
        enterSubscriberPreview,
        returnToOwnerPortal,
        quickSetCustomerRegion,
        todayIso,
        toasts,
        pushToast,
        dismissToast,
        connectivity,
        isCloudSyncing,
        lastCloudSyncSummary,
        syncOutboxCount,
        pendingSyncBreakdown,
        offlineSyncHealth,
        subscriptionAccess,
        runCloudSyncNow,
        pullFullCloudArchive,
        runSyncPreFlightNow,
        retryOutboxEntry,
        retryAllFailedOutbox,
        cleanResetUnregisteredState,
        signInCloudSession,
        refreshCloudTokenNow,
        joinBranchWithKey,
        syncRemoteSubscriptionsNow,
        platformOverviewStats,
        ownerCloudStatus,
        refreshPlatformOverviewStats,
        reconnectOwnerCloudSession,
        syncOwnerBroadcastsNow,
        saveOwnerBroadcastAd,
        toggleOwnerBroadcastAd,
        deleteOwnerBroadcastAd,
        runSyncRepair,
        activateCloudSyncGrant,
        login,
        loginEmployee,
        registerOwner,
        logout,
        revokeDeviceSession,
        createInvoice,
        updateInvoice,
        deleteInvoice,
        createVoucher,
        updateVoucher,
        deleteVoucher,
        createManualJournalEntry,
        runJournalBackfill,
        createStockTransfer,
        receiveStockTransfer,
        cancelStockTransfer,
        createCashTransfer,
        receiveCashTransfer,
        cancelCashTransfer,
        reconcileTransfer,
        decideBranchApproval,
        createDailyShiftClosing,
        transferCustomer,
        receiveCustomerTransfer,
        cancelCustomerTransfer,
        createStockRequest,
        respondToStockRequest,
        confirmStockRequestReceipt,
        decideStockRequestShortage,
        createWarehouseEntry,
        receiveWarehouseEntry,
        deleteWarehouseEntry,
        saveItem,
        deleteItem,
        reconcileAndSyncInventoryQuantities,
        deleteCustomUnit,
        renameCustomUnit,
        deleteCustomItemGroup,
        renameCustomItemGroup,
        saveSpecialGroup,
        deleteSpecialGroup,
        saveWarehouse,
        deleteWarehouse,
        saveCustomer,
        deleteCustomer,
        saveSupplier,
        deleteSupplier,
        saveRegion,
        deleteRegion,
        saveCustomerGroup,
        deleteCustomerGroup,
        importExcelCustomers,
        importExcelSuppliers,
        importExcelItems,
        saveAccount,
        deleteAccount,
        archiveAccount,
        executeYearEndClosing,
        saveCashbox,
        saveBudget,
        deleteBudget,
        saveBranch,
        setBranchDefaults,
        updateUserResourceLinks,
        deleteBranch,
        generateBranchOneTimeToken,
        regenerateBranchJoinKey,
        saveUser,
        deleteUser,
        saveSubscription,
        provisionSubscriberAccount,
        renewSubscription,
        toggleSubscriptionStatus,
        deleteSubscription,
        setOwnerSubscriptions,
        updateOwnerConfig,
        sendOwnerBroadcast,
        runAutoLocalBackupNow,
        pickDailyBackupFolder,
        runDailyFolderBackupNow,
        updateCustomerLocation,
        updateBranchLocation,
        quickAddCustomerAtLocation,
        saveCurrency,
        deleteCurrency,
        saveRemittance,
        updateRemittanceStatus,
        deleteRemittance,
        saveCheck,
        updateCheckStatus,
        deleteCheck,
        saveQuote,
        updateQuoteStatus,
        deleteQuote,
        convertQuoteToInvoice,
        saveEmployee,
        deleteEmployee,
        postMonthlyPayroll,
        checkInEmployee,
        addAttendancePermission,
        returnFromPermission,
        checkOutEmployee,
        markEmployeeAbsent,
        markEmployeeHalfDay,
        markUnmarkedAbsentForDate,
        payEmployeeDailyExpense,
        decideDailyExpenseOverdraw,
        deleteAttendanceRecord,
        saveHoliday,
        deleteHoliday,
        updateBranchWorkSchedule,
        updateEmployeeWorkSchedule,
        saveExpenseCategory,
        deleteExpenseCategory,
        updateBranchExpenseLimit,
        pendingStocktakeAlerts,
        saveStocktakeReport,
        notifyAdminStocktake,
        approveAndSettleStocktake,
        rejectStocktake,
        deleteStocktakeReport,
        saveReminder,
        toggleReminderDone,
        deleteReminder,
        saveNetworkPartner,
        deleteNetworkPartner,
        assignCustomersToRegion,
        closeOrCountCashbox,
        saveOpeningBalanceCustomer,
        saveOpeningBalanceCurrencyAccount,
        saveOpeningBalanceItem,
        deleteOpeningBalance,
        saveCustomRole,
        deleteCustomRole,
        saveRoleDefinition,
        deleteRoleDefinition,
        saveTickerAnnouncement,
        toggleTickerAnnouncement,
        deleteTickerAnnouncement,
        logCustomerMessage,
        upsertAlertAction,
        reopenAlertAction,
        updateSettings,
        restoreBackup,
        importFullDatabaseAndLogin,
        resetDemoData,
        pendingLateModAlerts,
        updateSyncConfig,
        updateBranchDocRange,
        updateBranchDriveSubfolder,
        resetBranchSyncCursor,
        exportOrganizationFile,
        importOrganizationFile,
        exportBranchDeltaPackage,
        mergeDeltaPackageJson,
        mergeDeltaBatchIncremental,
        resolveLateModAlert,
        simulateDemoLateEditMerge,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
}

export function useStore(): StoreContextValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used within StoreProvider');
  return ctx;
}
