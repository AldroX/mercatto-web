import React, { useState } from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  Boxes,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Download,
  FileSpreadsheet,
  Home,
  Layers,
  Menu,
  Moon,
  MoreHorizontal,
  Package,
  RefreshCw,
  Scale,
  Settings,
  ShoppingBag,
  Sun,
  Truck,
  Users,
  Wallet,
  WifiOff,
  X,
} from 'lucide-react';
import { useServices } from '../../core/di/ServiceContext';
import { useOnlineStatus } from '../../core/pwa/useOnlineStatus';
import { usePWAInstall } from '../../core/pwa/usePWAInstall';
import { useSWUpdate } from '../../core/pwa/useSWUpdate';
import { ModalDialog } from '../components/UiPrimitives';

export type AppRoute =
  | 'dashboard'
  | 'products'
  | 'combos'
  | 'orders'
  | 'purchases'
  | 'suppliers'
  | 'competition'
  | 'inventory'
  | 'customers'
  | 'finance'
  | 'profitability'
  | 'reports'
  | 'rates'
  | 'settings';

interface NavItem {
  id: AppRoute;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  primary?: boolean;
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Inicio', icon: Home, primary: true },
  { id: 'products', label: 'Productos', icon: Package, primary: true },
  { id: 'combos', label: 'Combos', icon: Layers, primary: true },
  { id: 'orders', label: 'Pedidos', icon: ClipboardList, primary: true },
  { id: 'purchases', label: 'Compras', icon: ShoppingBag },
  { id: 'suppliers', label: 'Proveedores', icon: Truck },
  { id: 'competition', label: 'Competencia', icon: Scale },
  { id: 'inventory', label: 'Inventario', icon: Boxes },
  { id: 'customers', label: 'Clientes', icon: Users },
  { id: 'finance', label: 'Finanzas', icon: Wallet },
  { id: 'profitability', label: 'Rentabilidad', icon: BarChart3 },
  { id: 'reports', label: 'Reportes', icon: FileSpreadsheet },
  { id: 'rates', label: 'Tasas', icon: ArrowLeftRight },
  { id: 'settings', label: 'Ajustes', icon: Settings },
];

export const AppShell: React.FC<{
  route: AppRoute;
  onNavigate: (route: AppRoute) => void;
  children: React.ReactNode;
}> = ({ route, onNavigate, children }) => {
  const { settings, useCases, refreshSettings, storageStatus } = useServices();
  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const { needRefresh, applyUpdate, dismissUpdate } = useSWUpdate();

  const [collapsed, setCollapsed] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [iosGuideOpen, setIosGuideOpen] = useState(false);

  const activeNav = NAV_ITEMS.find((n) => n.id === route) ?? NAV_ITEMS[0];
  const primaryItems = NAV_ITEMS.filter((n) => n.primary);
  const secondaryItems = NAV_ITEMS.filter((n) => !n.primary);

  const isDark = settings?.theme === 'dark';

  const toggleTheme = async () => {
    await useCases.updateSettings({ theme: isDark ? 'light' : 'dark' });
    await refreshSettings();
  };

  const daysSinceBackup = settings?.lastBackupAt
    ? Math.floor((Date.now() - Date.parse(settings.lastBackupAt)) / (1000 * 60 * 60 * 24))
    : null;
  const backupStale =
    settings &&
    (daysSinceBackup === null || daysSinceBackup >= (settings.backupReminderDays ?? 7));

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside
        aria-label="Navegación principal"
        className={`hidden lg:flex flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0 transition-[width] duration-200 ${
          collapsed ? 'w-[72px]' : 'w-[248px]'
        }`}
      >
        <div className="h-14 flex items-center justify-between px-4 border-b border-slate-200 dark:border-slate-800">
          {!collapsed && (
            <button
              type="button"
              onClick={() => onNavigate('dashboard')}
              className="font-display text-lg font-bold tracking-tight text-[#0F4C5C] dark:text-[#2294B2] whitespace-nowrap shrink-0"
            >
              Comercia
            </button>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#0F4C5C]"
            aria-label={collapsed ? 'Expandir menú lateral' : 'Colapsar menú lateral'}
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-1">
          {NAV_ITEMS.map((item, index) => {
            const Icon = item.icon;
            const active = route === item.id;
            const showDivider = index === 4;
            return (
              <React.Fragment key={item.id}>
                {showDivider && (
                  <div className="my-2 border-t border-slate-200 dark:border-slate-800" />
                )}
                <button
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  title={collapsed ? item.label : undefined}
                  aria-current={active ? 'page' : undefined}
                  className={`w-full flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#0F4C5C]/10 text-[#0F4C5C] dark:bg-[#2294B2]/15 dark:text-[#58C4E0]'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </button>
              </React.Fragment>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={toggleTheme}
            className="w-full flex items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            aria-label={isDark ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
          >
            {isDark ? <Sun className="w-4 h-4 shrink-0" /> : <Moon className="w-4 h-4 shrink-0" />}
            {!collapsed && <span>{isDark ? 'Tema claro' : 'Tema oscuro'}</span>}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar (3-zone contract) */}
        <header className="h-14 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 lg:px-6 flex items-center justify-between gap-8 shrink-0">
          {/* Zone 1: Brand/Breadcrumb context */}
          <div className="flex items-center gap-2 min-w-0 text-sm">
            <span className="lg:hidden font-display font-bold text-[#0F4C5C] dark:text-[#2294B2] whitespace-nowrap shrink-0">
              Comercia
            </span>
            <span className="lg:hidden text-slate-300 dark:text-slate-700">/</span>
            <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
              {activeNav.label}
            </span>
          </div>

          {/* Zone 2: Minimal context text (no pill soup) */}
          <div className="hidden md:flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
            {!isOnline && (
              <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-400 font-medium">
                <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
                Modo sin conexión
              </span>
            )}
            {storageStatus?.lowStorageWarning && (
              <span className="text-red-600 dark:text-red-400 font-medium">
                Almacenamiento casi lleno
              </span>
            )}
            {backupStale && (
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="text-amber-700 dark:text-amber-400 hover:underline whitespace-nowrap"
              >
                {daysSinceBackup === null
                  ? 'Sin respaldo ZIP aún'
                  : `Último respaldo hace ${daysSinceBackup} días`}
              </button>
            )}
          </div>

          {/* Zone 3: Single Primary Action (Install PWA or Quick Order / Theme on mobile) */}
          <div className="flex items-center gap-2 shrink-0">
            {!isInstalled && isInstallable && (
              <button
                type="button"
                onClick={install}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C5C] dark:bg-[#2294B2] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0B3A46] whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                Instalar app
              </button>
            )}
            {!isInstalled && !isInstallable && isIOS && (
              <button
                type="button"
                onClick={() => setIosGuideOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
              >
                Instalar en iOS
              </button>
            )}
            <button
              type="button"
              onClick={toggleTheme}
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
              aria-label={isDark ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setMoreOpen(true)}
              className="hidden sm:inline-flex lg:hidden items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-1.5 text-xs font-medium"
            >
              <Menu className="w-4 h-4" />
              Módulos
            </button>
          </div>
        </header>

        {/* Non-interrupting Service Worker update bar */}
        {needRefresh && (
          <div
            role="status"
            className="bg-[#0F4C5C] text-white px-4 py-2 text-xs flex items-center justify-between gap-4"
          >
            <span>Hay una nueva versión lista. Actualiza cuando termines tu operación actual.</span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={applyUpdate}
                className="inline-flex items-center gap-1 rounded bg-white text-[#0F4C5C] px-2.5 py-1 font-semibold"
              >
                <RefreshCw className="w-3 h-3" />
                Actualizar ahora
              </button>
              <button
                type="button"
                onClick={dismissUpdate}
                className="p-1 hover:bg-white/10 rounded"
                aria-label="Posponer actualización"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Viewport Content */}
        <main className="flex-1 overflow-y-auto px-4 py-5 pb-24 lg:px-8 lg:py-6 lg:pb-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation (compact <= 60px, < 15% mobile viewport) */}
      <nav
        aria-label="Navegación móvil"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 h-14 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm grid grid-cols-5"
      >
        {primaryItems.map((item) => {
          const Icon = item.icon;
          const active = route === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setMoreOpen(false);
                onNavigate(item.id);
              }}
              className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
                active
                  ? 'text-[#0F4C5C] dark:text-[#58C4E0]'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="w-5 h-5" aria-hidden="true" />
              <span className="truncate max-w-[64px]">{item.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMoreOpen(true)}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            !primaryItems.some((p) => p.id === route)
              ? 'text-[#0F4C5C] dark:text-[#58C4E0]'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <MoreHorizontal className="w-5 h-5" aria-hidden="true" />
          <span>Más</span>
        </button>
      </nav>

      {/* "Más" Drawer Modal for Secondary Modules */}
      <ModalDialog
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        title="Todos los módulos"
        subtitle="Acceso completo a operaciones comerciales y configuración"
        maxWidth="md"
      >
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {secondaryItems.map((item) => {
            const Icon = item.icon;
            const active = route === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onNavigate(item.id);
                  setMoreOpen(false);
                }}
                className={`flex items-center gap-3 rounded-lg border p-3 text-left text-sm font-medium transition-colors ${
                  active
                    ? 'border-[#0F4C5C] bg-[#0F4C5C]/5 text-[#0F4C5C] dark:border-[#2294B2] dark:bg-[#2294B2]/10 dark:text-[#58C4E0]'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      </ModalDialog>

      {/* iOS Safari Install Guide */}
      <ModalDialog
        open={iosGuideOpen}
        onClose={() => setIosGuideOpen(false)}
        title="Instalar Comercia en iPhone / iPad"
        maxWidth="sm"
      >
        <ol className="space-y-2 text-sm text-slate-600 dark:text-slate-300 list-decimal pl-5">
          <li>Toca el botón <strong>Compartir</strong> en la barra inferior de Safari.</li>
          <li>Desplázate y selecciona <strong>Agregar a inicio</strong>.</li>
          <li>Confirma para ejecutar Comercia como aplicación independiente y sin conexión.</li>
        </ol>
      </ModalDialog>
    </div>
  );
};
