import React from 'react';
import { useStore } from '../context/StoreContext';
import { MobileLayout } from './MobileLayout';
import { MobileDashboardView } from './MobileDashboardView';
import { MobileInvoicesView } from './MobileInvoicesView';
import { MobileVouchersView } from './MobileVouchersView';
import { MobilePartiesView } from './MobilePartiesView';
import { DefinitionsHubView } from '../components/DefinitionsHubView';
import { QuotesView } from '../components/QuotesView';
import { TransfersView } from '../components/TransfersView';
import { WarehouseEntriesView } from '../components/WarehouseEntriesView';
import { WarehousesHubView } from '../components/WarehousesHubView';
import { InventoryView } from '../components/InventoryView';
import { RegionsView } from '../components/RegionsView';
import { AccountingView } from '../components/AccountingView';
import { ReportsView } from '../components/ReportsView';
import { CustomerMapView } from '../components/CustomerMapView';
import { FinanceHubView } from '../components/FinanceHubView';
import { OperationsHubView } from '../components/OperationsHubView';
import { WorkspaceHubView } from '../components/WorkspaceHubView';
import { AdminView } from '../components/AdminView';
import { SubscriptionsView } from '../components/SubscriptionsView';
import { SettingsView } from '../components/SettingsView';
import { SyncMergeView } from '../components/SyncMergeView';
import { AuditLogView } from '../components/AuditLogView';
import { AlertsCenterView } from '../components/AlertsCenterView';

export function MobileAppShell() {
  const { activeNav } = useStore();

  return (
    <MobileLayout>
      {activeNav === 'dashboard' && <MobileDashboardView />}
      {activeNav === 'definitions' && <DefinitionsHubView compact />}
      {activeNav === 'sales' && <MobileInvoicesView invoiceType="sale" />}
      {activeNav === 'purchases' && <MobileInvoicesView invoiceType="purchase" />}
      {activeNav === 'sales_return' && <MobileInvoicesView invoiceType="sale_return" />}
      {activeNav === 'purchases_return' && <MobileInvoicesView invoiceType="purchase_return" />}
      {activeNav === 'vouchers' && <MobileVouchersView />}
      {activeNav === 'parties' && <MobilePartiesView />}
      {activeNav === 'quotes' && <QuotesView />}
      {activeNav === 'warehouses' && <WarehousesHubView />}
      {activeNav === 'transfers' && <TransfersView />}
      {activeNav === 'warehouse_entries' && <WarehouseEntriesView />}
      {activeNav === 'inventory' && <InventoryView />}
      {activeNav === 'regions' && <RegionsView />}
      {activeNav === 'accounting' && <AccountingView />}
      {activeNav === 'customer_map' && <CustomerMapView />}
      {activeNav === 'finance_hub' && <FinanceHubView />}
      {activeNav === 'operations_hub' && <OperationsHubView />}
      {activeNav === 'workspace_hub' && <WorkspaceHubView />}
      {activeNav === 'reports' && <ReportsView />}
      {activeNav === 'admin' && <AdminView />}
      {activeNav === 'audit_log' && <AuditLogView />}
      {activeNav === 'alerts_center' && <AlertsCenterView />}
      {activeNav === 'subscriptions' && <SubscriptionsView />}
      {activeNav === 'sync_merge' && <SyncMergeView />}
      {activeNav === 'settings' && <SettingsView />}
    </MobileLayout>
  );
}
