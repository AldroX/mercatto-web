/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import React, { useState } from 'react';
import { ServiceProvider, useServices } from './core/di/ServiceContext';
import { ToastProvider } from './shared/components/ToastContext';
import { ErrorBanner, LoadingState } from './shared/components/UiPrimitives';
import { AppRoute, AppShell } from './shared/navigation/AppShell';
import { CombosPage } from './features/combos/CombosPage';
import { CompetitionPage } from './features/competition/CompetitionPage';
import { CustomersPage } from './features/customers/CustomersPage';
import { DashboardPage } from './features/dashboard/DashboardPage';
import { FinancePage } from './features/finance/FinancePage';
import { InventoryPage } from './features/inventory/InventoryPage';
import { OrdersPage } from './features/orders/OrdersPage';
import { ProductsPage } from './features/products/ProductsPage';
import { ProfitabilityPage } from './features/profitability/ProfitabilityPage';
import { PurchasesPage } from './features/purchases/PurchasesPage';
import { RatesPage } from './features/rates/RatesPage';
import { ReportsPage } from './features/reports/ReportsPage';
import { SettingsPage } from './features/settings/SettingsPage';
import { SuppliersPage } from './features/suppliers/SuppliersPage';

const AppContent: React.FC = () => {
  const { ready, initError } = useServices();
  const [route, setRoute] = useState<AppRoute>('dashboard');

  if (initError) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-slate-50 dark:bg-slate-950">
        <div className="max-w-lg w-full">
          <ErrorBanner message={initError} onRetry={() => window.location.reload()} />
        </div>
      </div>
    );
  }

  if (!ready) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-slate-50 dark:bg-slate-950">
        <LoadingState label="Inicializando base de datos local IndexedDB..." />
      </div>
    );
  }

  return (
    <AppShell route={route} onNavigate={setRoute}>
      {route === 'dashboard' && <DashboardPage onNavigate={setRoute} />}
      {route === 'products' && <ProductsPage />}
      {route === 'combos' && <CombosPage />}
      {route === 'orders' && <OrdersPage />}
      {route === 'purchases' && <PurchasesPage />}
      {route === 'suppliers' && <SuppliersPage />}
      {route === 'competition' && <CompetitionPage />}
      {route === 'inventory' && <InventoryPage />}
      {route === 'customers' && <CustomersPage />}
      {route === 'finance' && <FinancePage />}
      {route === 'profitability' && <ProfitabilityPage />}
      {route === 'reports' && <ReportsPage />}
      {route === 'rates' && <RatesPage />}
      {route === 'settings' && <SettingsPage />}
    </AppShell>
  );
};

export default function App() {
  return (
    <ServiceProvider>
      <ToastProvider>
        <AppContent />
      </ToastProvider>
    </ServiceProvider>
  );
}
