import React from 'react';
import { useStore } from '../context/StoreContext';
import { DesktopLayout } from './DesktopLayout';
import { DesktopDashboardView } from './DesktopDashboardView';
import { DefinitionsHubView } from '../components/DefinitionsHubView';
import { InvoicesView } from '../components/InvoicesView';
import { QuotesView } from '../components/QuotesView';
import { VouchersView } from '../components/VouchersView';
import { TransfersView } from '../components/TransfersView';
import { WarehouseEntriesView } from '../components/WarehouseEntriesView';
import { WarehousesHubView } from '../components/WarehousesHubView';
import { InventoryView } from '../components/InventoryView';
import { PartiesView } from '../components/PartiesView';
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

export function DesktopAppShell() {
  const { activeNav } = useStore();

  return (
    <DesktopLayout>
      {activeNav === 'dashboard' && <DesktopDashboardView />}
      {activeNav === 'definitions' && <DefinitionsHubView />}
      {activeNav === 'sales' && <InvoicesView invoiceType="sale" />}
      {activeNav === 'purchases' && <InvoicesView invoiceType="purchase" />}
      {activeNav === 'sales_return' && <InvoicesView invoiceType="sale_return" />}
      {activeNav === 'purchases_return' && <InvoicesView invoiceType="purchase_return" />}
      {activeNav === 'quotes' && <QuotesView />}
      {activeNav === 'vouchers' && <VouchersView />}
      {activeNav === 'warehouses' && <WarehousesHubView />}
      {activeNav === 'transfers' && <TransfersView />}
      {activeNav === 'warehouse_entries' && <WarehouseEntriesView />}
      {activeNav === 'inventory' && <InventoryView />}
      {activeNav === 'parties' && <PartiesView />}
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
    </DesktopLayout>
  );
}
