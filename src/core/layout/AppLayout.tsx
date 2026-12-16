import { useCallback, useEffect, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  ChevronRight,
  ClipboardList,
  Clock,
  CloudSync,
  DollarSign,
  FileText,
  Home,
  LogOut,
  MoreHorizontal,
  Package,
  RefreshCcw,
  Settings,
  Target,
  Trash2,
  Users,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useOfflineSync } from '../hooks/useOfflineSync';
import { SYNC_QUEUE_UPDATED_EVENT, syncService, type SyncTask } from '../api/sync.service';
import { fetchApi } from '../api/api.config';
import type { Permission, Role } from '../../types';
import { hasPermission } from '../auth/permissions';
import { BottomSheet } from '../ui/BottomSheet';
import { APP_ROUTES } from '../routing/routes';
import { getCurrencySymbol } from '../utils/currency';

function formatTaskSummary(task: SyncTask): { title: string; subtitle: string } {
  const payload = task.payload ?? {};
  if (task.resource === 'collections') {
    const customerName = typeof payload.customerName === 'string' && payload.customerName.trim()
      ? payload.customerName.trim()
      : (typeof payload.codCliente === 'string' ? payload.codCliente : 'Cliente');
    const codCliente = typeof payload.codCliente === 'string' ? payload.codCliente : undefined;
    const currency = getCurrencySymbol(codCliente);
    const amount = typeof payload.amount === 'number' ? `${currency}${payload.amount.toFixed(2)}` : '';
    const invoice = typeof payload.invoiceNumber === 'string' && payload.invoiceNumber ? ` · Fact. ${payload.invoiceNumber}` : '';
    return {
      title: `Cobro offline${amount ? ` (${amount})` : ''}`,
      subtitle: `${customerName}${invoice}`,
    };
  }
  if (task.resource === 'orders') {
    const customerId = typeof payload.customerId === 'string'
      ? payload.customerId
      : (typeof payload.codCliente === 'string' ? payload.codCliente : '');
    const items = Array.isArray(payload.items) ? payload.items.length : 0;
    const currency = getCurrencySymbol(customerId);
    const total = typeof payload.total === 'number' ? ` · ${currency}${payload.total.toFixed(2)}` : '';
    return {
      title: `Pedido offline${customerId ? ` · ${customerId}` : ''}`,
      subtitle: `${items > 0 ? `${items} línea(s)` : 'Pedido en cola'}${total}`,
    };
  }
  return {
    title: 'Actualización de catálogo',
    subtitle: `${task.method} ${task.endpoint}`,
  };
}

interface NavItem {
  label: string;
  path: string;
  Icon: typeof Home;
  permission?: Permission;
}

const NAV_CONFIG: Record<Role, NavItem[]> = {
  cliente: [
    { label: 'Inicio', path: APP_ROUTES.cliente.home, Icon: Home },
    { label: 'Cartera', path: APP_ROUTES.cliente.cartera, Icon: DollarSign },
    { label: 'Operaciones', path: APP_ROUTES.cliente.operaciones, Icon: ClipboardList, permission: 'orders.read' },
    { label: 'Catálogo', path: APP_ROUTES.cliente.catalogo, Icon: Package, permission: 'catalog.read' },
    { label: 'Facturas', path: APP_ROUTES.cliente.facturas, Icon: FileText },
    { label: 'Ajustes', path: APP_ROUTES.config, Icon: Settings },
  ],
  vendedor: [
    { label: 'Inicio', path: APP_ROUTES.vendedor.home, Icon: Home },
    { label: 'Catálogo', path: APP_ROUTES.vendedor.catalogo, Icon: Package, permission: 'catalog.read' },
    { label: 'Pedidos', path: APP_ROUTES.vendedor.pedidos, Icon: ClipboardList },
    { label: 'Clientes', path: APP_ROUTES.vendedor.clientes, Icon: Users, permission: 'customers.read' },
    { label: 'Cobros', path: APP_ROUTES.vendedor.cobros, Icon: DollarSign, permission: 'collections.read' },
    { label: 'Ajustes', path: APP_ROUTES.config, Icon: Settings },
  ],
  supervisor: [
    { label: 'Inicio', path: '/app/supervisor/home', Icon: Home },
    { label: 'Metas', path: '/app/supervisor/metas', Icon: BarChart3 },
    { label: 'Aprobaciones', path: '/app/supervisor/aprobaciones', Icon: DollarSign },
    { label: 'Inventario', path: '/app/supervisor/catalogo', Icon: Package },
    { label: 'Equipo', path: '/app/supervisor/equipo', Icon: Users },
    { label: 'Ajustes', path: APP_ROUTES.config, Icon: Settings },
  ],
  gerente: [
    { label: 'Inicio', path: '/app/gerente/home', Icon: Home },
    { label: 'Metas', path: '/app/gerente/metas', Icon: BarChart3 },
    { label: 'Autorizaciones', path: '/app/gerente/aprobaciones', Icon: DollarSign },
    { label: 'Inventario', path: '/app/gerente/catalogo', Icon: Package },
    { label: 'Ajustes', path: APP_ROUTES.config, Icon: Settings },
  ],
  director: [
    { label: 'Inicio', path: '/app/director/home', Icon: Home },
    { label: 'Metas', path: '/app/director/metas', Icon: Target },
    { label: 'Reportes', path: '/app/director/analytics', Icon: BarChart3 },
    { label: 'Inventario', path: '/app/director/catalogo', Icon: Package },
    { label: 'Ajustes', path: APP_ROUTES.config, Icon: Settings },
  ],
  promotor: [
    { label: 'Catálogo', path: APP_ROUTES.promotor.catalogo, Icon: Package, permission: 'catalog.read' },
    { label: 'Ajustes', path: APP_ROUTES.config, Icon: Settings },
  ],
};

const MOBILE_PRIMARY_PATHS: Record<Role, string[]> = {
  cliente: [APP_ROUTES.cliente.home, APP_ROUTES.cliente.cartera, APP_ROUTES.cliente.operaciones, APP_ROUTES.cliente.facturas],
  vendedor: [APP_ROUTES.vendedor.home, APP_ROUTES.vendedor.catalogo, APP_ROUTES.vendedor.pedidos, APP_ROUTES.vendedor.cobros],
  supervisor: ['/app/supervisor/home', '/app/supervisor/metas', '/app/supervisor/aprobaciones', '/app/supervisor/catalogo'],
  gerente: ['/app/gerente/home', '/app/gerente/metas', '/app/gerente/aprobaciones', '/app/gerente/catalogo'],
  director: ['/app/director/home', '/app/director/metas', '/app/director/analytics', '/app/director/catalogo'],
  promotor: [APP_ROUTES.promotor.catalogo, APP_ROUTES.config],
};

export default function AppLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [isSyncing, setIsSyncing] = useState(false);
  const [pendingTasks, setPendingTasks] = useState<SyncTask[]>([]);
  const [failedTasks, setFailedTasks] = useState<SyncTask[]>([]);
  const [syncMessage, setSyncMessage] = useState('');
  const [isQueueSheetOpen, setIsQueueSheetOpen] = useState(false);
  // El panel "Más" se cierra solo al cambiar de ruta: su estado se deriva del pathname.
  const [moreOpenPath, setMoreOpenPath] = useState<string | null>(null);
  const isMoreOpen = moreOpenPath === location.pathname;
  const setIsMoreOpen = (open: boolean) => setMoreOpenPath(open ? location.pathname : null);

  const pendingCount = pendingTasks.length;
  const failedCount = failedTasks.length;
  const canUseOfflineQueue = Boolean(user?.isOfflineCapable);

  useOfflineSync();

  const refreshQueue = useCallback(async () => {
    const [queue, failed] = await Promise.all([syncService.getQueue(), syncService.getFailedQueue()]);
    setPendingTasks(queue);
    setFailedTasks(failed);
  }, []);

  useEffect(() => {
    void refreshQueue();
    const handleSyncUpdated = () => {
      void refreshQueue();
    };
    window.addEventListener(SYNC_QUEUE_UPDATED_EVENT, handleSyncUpdated);
    const interval = window.setInterval(() => {
      void refreshQueue();
    }, 5000);
    return () => {
      window.removeEventListener(SYNC_QUEUE_UPDATED_EVENT, handleSyncUpdated);
      window.clearInterval(interval);
    };
  }, [isOnline, refreshQueue]);

  useEffect(() => {
    const updateStatus = () => setIsOnline(navigator.onLine);
    window.addEventListener('online', updateStatus);
    window.addEventListener('offline', updateStatus);
    return () => {
      window.removeEventListener('online', updateStatus);
      window.removeEventListener('offline', updateStatus);
    };
  }, []);

  const handleManualSync = async () => {
    if (!isOnline || isSyncing) return;
    setIsSyncing(true);
    setSyncMessage('Sincronizando operaciones pendientes...');
    try {
      const result = await syncService.processQueue(fetchApi);
      await refreshQueue();
      setSyncMessage(result.authExpired
        ? 'La sesión expiró. Inicie sesión para continuar la sincronización.'
        : result.pending > 0
        ? `${result.pending} operación(es) requieren atención.`
        : result.failed > 0
          ? `${result.failed} operación(es) fallaron y requieren revisión.`
          : 'Sincronización completada.');
    } catch (caught) {
      setSyncMessage(caught instanceof Error ? caught.message : 'No fue posible sincronizar.');
    } finally {
      setIsSyncing(false);
      window.setTimeout(() => setSyncMessage(''), 4000);
    }
  };

  const handleRetryFailed = async (taskId?: string) => {
    await syncService.retryFailed(taskId);
    await refreshQueue();
    setSyncMessage(taskId ? 'Operación devuelta a la cola.' : 'Operaciones fallidas devueltas a la cola.');
    window.setTimeout(() => setSyncMessage(''), 4000);
  };

  const handleDiscardFailed = async (taskId?: string) => {
    const promptText = taskId
      ? '¿Descartar esta operación fallida? Esta acción no se puede deshacer.'
      : '¿Descartar todas las operaciones fallidas de esta sesión?';
    if (!window.confirm(promptText)) return;
    await syncService.discardFailed(taskId);
    await refreshQueue();
    setSyncMessage(taskId ? 'Operación descartada.' : 'Operaciones fallidas descartadas.');
    window.setTimeout(() => setSyncMessage(''), 4000);
  };

  const handleLogout = async () => {
    const hasOperations = pendingCount > 0 || failedCount > 0;
    if (hasOperations && isOnline) await handleManualSync();
    const [queue, failed] = await Promise.all([syncService.getQueue(), syncService.getFailedQueue()]);
    if ((queue.length > 0 || failed.length > 0) && !window.confirm('Hay operaciones pendientes. Aceptar descarta esta cola y cierra sesión; Cancelar conserva la sesión.')) return;
    if (queue.length > 0 || failed.length > 0) {
      await syncService.clearQueue();
      await syncService.discardFailed();
    }
    logout();
  };

  const navItems = user
    ? (NAV_CONFIG[user.role] || []).filter(item => !item.permission || hasPermission(user.permissions, item.permission))
    : [];
  const primaryPaths = user ? (MOBILE_PRIMARY_PATHS[user.role] || []) : [];
  const mobilePrimaryItems = primaryPaths
    .map(path => navItems.find(item => item.path === path))
    .filter((item): item is NavItem => Boolean(item))
    .slice(0, 4);
  const mobileMoreItems = navItems.filter(item => !mobilePrimaryItems.some(primary => primary.path === item.path));
  const currentPath = location.pathname;
  const isActive = (path: string) => currentPath === path || currentPath.startsWith(`${path}/`);
  const goTo = (path: string) => {
    setIsMoreOpen(false);
    navigate(path);
  };

  return (
    <div className="flex h-full min-h-screen w-full max-w-[100vw] overflow-hidden bg-surface-soft dark:bg-slate-950 lg:h-screen transition-colors">
      {/* Desktop & Tablet Sidebar */}
      <aside className="hidden w-[260px] shrink-0 flex-col border-r border-surface-border dark:border-slate-800 bg-white dark:bg-slate-900 lg:flex lg:z-10 transition-colors">
        <div className="flex h-20 items-center gap-3 border-b border-surface-border dark:border-slate-800 px-8">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-blue shadow-sm">
            <span className="font-logo text-sm font-black text-white">S</span>
          </div>
          <span className="font-logo text-xl font-black tracking-tight text-ink dark:text-white">SAGRISA</span>
        </div>

        <nav className="flex-1 space-y-1.5 overflow-y-auto px-4 py-6" aria-label="Navegación principal">
          <p className="mb-2 px-4 text-[10px] font-bold uppercase tracking-widest text-ink-muted dark:text-slate-400">Navegación</p>
          {navItems.map(({ label, path: itemPath, Icon }) => {
            const active = isActive(itemPath);
            return (
              <button
                key={itemPath}
                type="button"
                onClick={() => goTo(itemPath)}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-12 w-full items-center gap-3.5 rounded-2xl px-4 py-3 text-left text-sm font-bold transition-all ${
                  active 
                    ? 'bg-brand-blue text-white shadow-card' 
                    : 'text-ink-muted dark:text-slate-400 hover:bg-surface-soft dark:hover:bg-slate-800 hover:text-ink dark:hover:text-white'
                }`}
              >
                <Icon aria-hidden="true" size={18} strokeWidth={active ? 2.5 : 2} />
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </nav>

        {/* Sync Status Box (solo roles con capacidad offline) */}
        {canUseOfflineQueue && (
          <div className="mx-4 mb-4 rounded-2xl border border-surface-border dark:border-slate-800 bg-surface-soft dark:bg-slate-800/60 px-5 py-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className={`h-2 w-2 rounded-full ${isOnline ? 'animate-pulse bg-emerald-500' : 'bg-amber-500'}`} />
                <span className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400">
                  {isOnline ? 'En línea' : 'Modo local'}
                </span>
              </div>
              <CloudSync aria-hidden="true" size={14} className={isSyncing ? 'animate-spin text-brand-blue' : 'text-slate-400'} />
            </div>
            {(pendingCount > 0 || failedCount > 0) && (
              <button
                type="button"
                onClick={() => setIsQueueSheetOpen(true)}
                className="mb-2 flex w-full items-center justify-between rounded-xl bg-white dark:bg-slate-900 px-3 py-2 text-left text-[10px] font-bold border border-surface-border dark:border-slate-700 hover:border-brand-blue/50"
              >
                <span className={failedCount > 0 ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400'}>
                  {pendingCount > 0 ? `${pendingCount} en cola` : ''}
                  {pendingCount > 0 && failedCount > 0 ? ' · ' : ''}
                  {failedCount > 0 ? `${failedCount} con error` : ''}
                </span>
                <ChevronRight size={13} className="text-slate-400" aria-hidden="true" />
              </button>
            )}
            {failedCount > 0 && (
              <div className="mb-2 flex gap-3 px-1">
                <button type="button" onClick={() => void handleRetryFailed()} className="text-[9px] font-black text-brand-blue underline">Reintentar</button>
                <button type="button" onClick={() => void handleDiscardFailed()} className="text-[9px] font-black text-red-500 underline">Descartar</button>
              </div>
            )}
            {syncMessage && <p role="status" className="mb-2 text-[10px] font-bold text-brand-blue">{syncMessage}</p>}
            <button
              type="button"
              onClick={() => void handleManualSync()}
              disabled={!isOnline || isSyncing}
              className="flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-surface-border dark:border-slate-700 bg-white dark:bg-slate-900 py-1.5 text-[9px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-300 hover:text-brand-blue disabled:opacity-40"
            >
              <RefreshCcw aria-hidden="true" size={12} className={isSyncing ? 'animate-spin' : undefined} />
              Sincronizar
            </button>
          </div>
        )}

        {/* User profile footer */}
        <div className="border-t border-surface-border dark:border-slate-800 bg-surface-soft/50 dark:bg-slate-900 px-6 py-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 flex-col">
              <span className="truncate text-xs font-black text-ink dark:text-white">{user?.name}</span>
              <span className="truncate text-[10px] font-bold uppercase tracking-widest text-brand-blue">{user?.role}</span>
            </div>
            <button 
              type="button" 
              className="p-2 text-slate-400 hover:text-red-500 rounded-xl" 
              onClick={() => void handleLogout()} 
              title="Cerrar sesión" 
              aria-label="Cerrar sesión"
            >
              <LogOut aria-hidden="true" size={16} />
            </button>
          </div>
        </div>
      </aside>

      {/* Main App Container */}
      <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        {(!isOnline || (canUseOfflineQueue && (pendingCount > 0 || failedCount > 0))) && (
          <div
            role="status"
            className={`safe-top z-50 flex min-h-11 flex-wrap items-center justify-between gap-2 px-4 py-2 text-white shadow-sm ${
              !isOnline
                ? 'bg-amber-600'
                : failedCount > 0
                  ? 'bg-red-600'
                  : 'bg-brand-blue'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2.5">
              {!isOnline ? (
                <WifiOff aria-hidden="true" size={16} className="shrink-0" />
              ) : failedCount > 0 ? (
                <AlertTriangle aria-hidden="true" size={16} className="shrink-0" />
              ) : (
                <CloudSync aria-hidden="true" size={16} className={`shrink-0 ${isSyncing ? 'animate-spin' : ''}`} />
              )}
              <span className="text-[11px] font-black uppercase tracking-wider">
                {!isOnline
                  ? 'Modo offline · Operando con almacenamiento local'
                  : failedCount > 0
                    ? `${failedCount} operación(es) fallida(s)${pendingCount > 0 ? ` · ${pendingCount} en cola` : ''}`
                    : `${pendingCount} operación(es) pendiente(s) de sincronizar`}
              </span>
            </div>

            {canUseOfflineQueue && (pendingCount > 0 || failedCount > 0) && (
              <div className="flex items-center gap-2">
                {isOnline && pendingCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleManualSync()}
                    disabled={isSyncing}
                    className="inline-flex min-h-8 items-center gap-1.5 rounded-xl bg-white/20 px-3 py-1 text-[10px] font-black uppercase tracking-wider text-white hover:bg-white/30 disabled:opacity-50"
                  >
                    <RefreshCcw aria-hidden="true" size={12} className={isSyncing ? 'animate-spin' : undefined} />
                    {isSyncing ? 'Sincronizando…' : 'Sincronizar'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsQueueSheetOpen(true)}
                  className="inline-flex min-h-8 items-center gap-1 rounded-xl bg-white px-3 py-1 text-[10px] font-black uppercase tracking-wider text-slate-900 shadow-sm hover:bg-slate-100"
                >
                  Ver cola ({pendingCount + failedCount})
                  <ChevronRight aria-hidden="true" size={13} />
                </button>
              </div>
            )}
          </div>
        )}

        <main className="min-w-0 flex-1 overflow-x-hidden overflow-y-auto pb-[calc(72px+env(safe-area-inset-bottom))] lg:pb-0">
          <Outlet />
        </main>

        {/* Mobile Navigation Bar (Fixed bottom with Safe Area and z-40) */}
        <nav 
          className="fixed inset-x-0 bottom-0 z-40 flex h-[72px] border-t border-surface-border dark:border-slate-800 bg-white dark:bg-slate-900 shadow-[0_-2px_10px_rgba(0,0,0,0.03)] safe-bottom lg:hidden transition-colors" 
          aria-label="Navegación móvil"
        >
          {mobilePrimaryItems.map(({ label, path: itemPath, Icon }) => {
            const active = isActive(itemPath);
            return (
              <button
                key={itemPath}
                type="button"
                onClick={() => goTo(itemPath)}
                aria-current={active ? 'page' : undefined}
                className={`relative flex min-w-0 min-h-12 flex-1 flex-col items-center justify-center gap-1 px-1 transition-all ${
                  active ? 'text-brand-blue' : 'text-ink-muted dark:text-slate-400 hover:text-ink dark:hover:text-white'
                }`}
              >
                {active && <div aria-hidden="true" className="absolute left-1/2 top-0 h-1 w-8 -translate-x-1/2 rounded-b-full bg-brand-blue" />}
                <Icon aria-hidden="true" size={22} strokeWidth={active ? 2.5 : 1.8} />
                <span className={`mobile-nav-label max-w-full truncate text-[10px] ${active ? 'font-bold' : 'font-medium'}`}>{label}</span>
              </button>
            );
          })}
          {mobileMoreItems.length > 0 && (
            <button
              type="button"
              onClick={() => setIsMoreOpen(true)}
              aria-haspopup="dialog"
              aria-expanded={isMoreOpen}
              className={`relative flex min-w-0 min-h-12 flex-1 flex-col items-center justify-center gap-1 px-1 text-ink-muted dark:text-slate-400 transition-all ${
                mobileMoreItems.some(item => isActive(item.path)) ? 'text-brand-blue' : ''
              }`}
            >
              {mobileMoreItems.some(item => isActive(item.path)) && (
                <div aria-hidden="true" className="absolute left-1/2 top-0 h-1 w-8 -translate-x-1/2 rounded-b-full bg-brand-blue" />
              )}
              <MoreHorizontal aria-hidden="true" size={22} />
              <span className="mobile-nav-label max-w-full truncate text-[10px] font-medium">Más</span>
            </button>
          )}
        </nav>

        {/* Mobile More Options BottomSheet */}
        <BottomSheet open={isMoreOpen} title="Más opciones de navegación" onClose={() => setIsMoreOpen(false)}>
          <nav className="grid gap-2" aria-label="Más opciones de navegación">
            {canUseOfflineQueue && (pendingCount > 0 || failedCount > 0) && (
              <button
                type="button"
                onClick={() => {
                  setIsMoreOpen(false);
                  setIsQueueSheetOpen(true);
                }}
                className="flex min-h-12 w-full items-center justify-between gap-3 rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/60 px-4 py-3 text-left text-sm font-bold text-amber-900 dark:text-amber-200"
              >
                <span className="flex items-center gap-3">
                  <CloudSync aria-hidden="true" size={19} />
                  <span>Operaciones pendientes ({pendingCount + failedCount})</span>
                </span>
                <ChevronRight aria-hidden="true" size={16} />
              </button>
            )}
            {mobileMoreItems.map(({ label, path: itemPath, Icon }) => {
              const active = isActive(itemPath);
              return (
                <button
                  key={itemPath}
                  type="button"
                  onClick={() => goTo(itemPath)}
                  aria-current={active ? 'page' : undefined}
                  className={`flex min-h-12 w-full items-center gap-3.5 rounded-2xl px-4 py-3 text-left text-sm font-bold transition-colors ${
                    active 
                      ? 'bg-brand-blue text-white' 
                      : 'bg-surface-soft dark:bg-slate-800 text-ink dark:text-white hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  <Icon aria-hidden="true" size={19} />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
        </BottomSheet>

        {/* Operaciones Pendientes BottomSheet (visible en móvil y escritorio, persiste tras recarga) */}
        <BottomSheet
          open={isQueueSheetOpen}
          title="Operaciones pendientes de sincronización"
          onClose={() => setIsQueueSheetOpen(false)}
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-surface-border dark:border-slate-800 bg-surface-soft dark:bg-slate-800/70 px-4 py-3">
              <div className="flex items-center gap-2">
                <div className={`h-2.5 w-2.5 rounded-full ${isOnline ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                <span className="text-xs font-black text-ink dark:text-white">
                  {isOnline ? 'Conexión disponible' : 'Sin conexión · Guardado localmente'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void handleManualSync()}
                disabled={!isOnline || isSyncing || pendingCount === 0}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-brand-blue px-3.5 py-1.5 text-[11px] font-black uppercase tracking-wider text-white disabled:opacity-40"
              >
                <RefreshCcw aria-hidden="true" size={13} className={isSyncing ? 'animate-spin' : undefined} />
                {isSyncing ? 'Sincronizando…' : 'Sincronizar ahora'}
              </button>
            </div>

            {syncMessage && (
              <p role="status" className="rounded-xl bg-brand-blue/10 px-3.5 py-2 text-xs font-bold text-brand-blue">
                {syncMessage}
              </p>
            )}

            {pendingCount === 0 && failedCount === 0 ? (
              <p className="py-6 text-center text-sm font-semibold text-ink-muted">
                No hay operaciones pendientes ni fallidas en este dispositivo.
              </p>
            ) : (
              <>
                {pendingTasks.length > 0 && (
                  <section aria-label="En cola para sincronizar" className="space-y-2">
                    <h3 className="text-[11px] font-black uppercase tracking-widest text-amber-600 dark:text-amber-400">
                      En cola ({pendingTasks.length})
                    </h3>
                    {pendingTasks.map(task => {
                      const info = formatTaskSummary(task);
                      return (
                        <div
                          key={task.id}
                          className="rounded-2xl border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 p-3.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-black text-slate-800 dark:text-white">{info.title}</p>
                              <p className="truncate text-xs font-semibold text-slate-600 dark:text-slate-300">{info.subtitle}</p>
                            </div>
                            <span className="shrink-0 rounded-lg bg-amber-100 dark:bg-amber-900/60 px-2 py-0.5 text-[10px] font-black uppercase text-amber-800 dark:text-amber-200">
                              Pendiente
                            </span>
                          </div>
                          <p className="mt-1.5 flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            <Clock size={12} aria-hidden="true" />
                            Guardada el {new Date(task.timestamp).toLocaleString('es-SV')}
                          </p>
                        </div>
                      );
                    })}
                  </section>
                )}

                {failedTasks.length > 0 && (
                  <section aria-label="Operaciones fallidas" className="space-y-2">
                    <div className="flex items-center justify-between">
                      <h3 className="text-[11px] font-black uppercase tracking-widest text-red-600 dark:text-red-400">
                        Requieren revisión ({failedTasks.length})
                      </h3>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => void handleRetryFailed()}
                          className="text-[11px] font-black text-brand-blue underline"
                        >
                          Reintentar todas
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDiscardFailed()}
                          className="text-[11px] font-black text-red-600 underline"
                        >
                          Descartar todas
                        </button>
                      </div>
                    </div>
                    {failedTasks.map(task => {
                      const info = formatTaskSummary(task);
                      return (
                        <div
                          key={task.id}
                          className="rounded-2xl border border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 p-3.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-black text-slate-800 dark:text-white">{info.title}</p>
                              <p className="truncate text-xs font-semibold text-slate-600 dark:text-slate-300">{info.subtitle}</p>
                            </div>
                            <span className="shrink-0 rounded-lg bg-red-100 dark:bg-red-900/60 px-2 py-0.5 text-[10px] font-black uppercase text-red-700 dark:text-red-200">
                              Error
                            </span>
                          </div>
                          {task.lastError && (
                            <p className="mt-1.5 text-xs font-semibold text-red-700 dark:text-red-300">
                              {task.lastError}
                            </p>
                          )}
                          <div className="mt-2.5 flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                              {new Date(task.timestamp).toLocaleString('es-SV')}
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => void handleRetryFailed(task.id)}
                                className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-brand-blue px-2.5 py-1 text-[10px] font-black uppercase text-white"
                              >
                                <RefreshCcw size={11} aria-hidden="true" />
                                Reintentar
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDiscardFailed(task.id)}
                                className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-red-200 dark:border-red-800 bg-white dark:bg-slate-900 px-2.5 py-1 text-[10px] font-black uppercase text-red-600"
                              >
                                <Trash2 size={11} aria-hidden="true" />
                                Descartar
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </section>
                )}
              </>
            )}
          </div>
        </BottomSheet>
      </div>
    </div>
  );
}
