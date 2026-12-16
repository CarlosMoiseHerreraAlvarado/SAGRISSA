import { useCallback, useEffect, useState } from 'react';
import { User, Mail, Bell, Moon, LogOut, Briefcase, CheckCircle2, Wifi, WifiOff, Globe, RefreshCw, RotateCcw, Trash2, Download, Smartphone } from 'lucide-react';
import { MobilePage } from '../../../core/layout/MobilePage';
import { useAuth } from '../../../core/hooks/useAuth';
import { useTheme } from '../../../core/context/useTheme';
import { syncService, type SyncTask } from '../../../core/api/sync.service';
import { fetchApi } from '../../../core/api/api.config';
import {
  clearDeferredInstallPrompt,
  getDeferredInstallPrompt,
  isIosDevice,
  isStandalonePwa,
  subscribeInstallPrompt,
  type BeforeInstallPromptEvent,
} from '../../../core/utils/pwaInstall';
import type { Role } from '../../../types';

const ROLE_LABELS: Record<Role, string> = {
  cliente: 'Cliente',
  vendedor: 'Vendedor',
  supervisor: 'Supervisor',
  gerente: 'Gerente',
  director: 'Director',
  promotor: 'Promotor',
};

const NOTIFICATION_SUBTITLE: Partial<Record<Role, string>> = {
  cliente: 'Estado de pedidos y facturas',
  vendedor: 'Alertas de pedidos y cobros',
  supervisor: 'Aprobaciones y seguimiento de equipo',
  gerente: 'Aprobaciones y metas de división',
  director: 'Alertas ejecutivas y reportes',
};

function getDocumentLabel(role?: Role, doc?: string): string {
  if (role === 'cliente') return 'Código Cliente';
  const digits = (doc ?? '').replace(/\D/g, '');
  if (digits.length === 13) return 'DPI';
  if (digits.length === 9) return 'DUI';
  return 'Usuario';
}

function getSecondaryInfo(role?: Role, division?: string, department?: string, country?: string): { label: string; value: string } {
  if (role === 'cliente') {
    return { label: 'País', value: country || 'Cliente SAGRISA' };
  }
  if (role === 'director') {
    return { label: 'Alcance', value: 'Dirección General' };
  }
  const area = division || department;
  if (area) {
    return { label: 'División', value: area };
  }
  return { label: 'País', value: country || 'SAGRISA' };
}

export default function ProfilePage() {
  const { user, logout } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const [success, setSuccess] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(() => getDeferredInstallPrompt());
  const [isInstalledApp, setIsInstalledApp] = useState<boolean>(() => isStandalonePwa());
  const [installingApp, setInstallingApp] = useState(false);
  const [showInstallGuide, setShowInstallGuide] = useState(false);
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(0);
  const [failedTasks, setFailedTasks] = useState<SyncTask[]>([]);
  const [syncing, setSyncing] = useState(false);

  const role = user?.role;
  const showNotifications = Boolean(role && role !== 'promotor');
  const showOfflineSection = Boolean(user?.isOfflineCapable);

  const [notificationsEnabled, setNotificationsEnabled] = useState(() => {
    try {
      const saved = localStorage.getItem('sagrissa_other_prefs');
      if (!saved) return true;
      const parsed = JSON.parse(saved) as { notifications?: boolean };
      return parsed.notifications ?? true;
    } catch {
      return true;
    }
  });

  const refreshQueues = useCallback(async () => {
    if (!showOfflineSection) return;
    const [queue, failed] = await Promise.all([
      syncService.getQueue().catch(() => []),
      syncService.getFailedQueue().catch(() => []),
    ]);
    setPendingSyncCount(queue.length);
    setFailedTasks(failed);
  }, [showOfflineSection]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    const syncInstallState = () => {
      setInstallPrompt(getDeferredInstallPrompt());
      setIsInstalledApp(isStandalonePwa());
    };
    return subscribeInstallPrompt(syncInstallState);
  }, []);

  useEffect(() => {
    void refreshQueues();
  }, [refreshQueues, isOnline]);

  const handleInstallApp = async () => {
    if (installingApp) return;
    if (!installPrompt) {
      setShowInstallGuide(prev => !prev);
      return;
    }
    setInstallingApp(true);
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        clearDeferredInstallPrompt();
        setIsInstalledApp(true);
        setShowInstallGuide(false);
        showSavedFeedback('Aplicación instalada');
      }
    } finally {
      setInstallingApp(false);
    }
  };

  const showSavedFeedback = (msg = 'Preferencias Actualizadas') => {
    setSuccess(msg);
    window.setTimeout(() => setSuccess(null), 2500);
  };

  const toggleNotifications = async () => {
    let nextValue = !notificationsEnabled;
    if (nextValue) {
      if ('Notification' in window) {
        const permission = await Notification.requestPermission();
        if (permission === 'granted') {
          new Notification('SAGRISA', {
            body: 'Notificaciones activadas correctamente.',
            icon: '/icons/icon-192.png',
          });
        } else {
          nextValue = false;
        }
      } else {
        nextValue = false;
      }
    }
    setNotificationsEnabled(nextValue);
    try {
      localStorage.setItem('sagrissa_other_prefs', JSON.stringify({ notifications: nextValue }));
    } catch {
      // ignore storage quota
    }
    showSavedFeedback();
  };

  const handleDarkToggle = () => {
    toggleTheme();
    showSavedFeedback();
  };

  const handleManualSync = async () => {
    if (!isOnline || syncing) return;
    setSyncing(true);
    try {
      const res = await syncService.processQueue(fetchApi);
      await refreshQueues();
      showSavedFeedback(res.processed > 0 ? `${res.processed} registro(s) sincronizado(s)` : 'Cola revisada');
    } finally {
      setSyncing(false);
    }
  };

  const handleRetryFailed = async (taskId?: string) => {
    if (syncing) return;
    setSyncing(true);
    try {
      await syncService.retryFailed(taskId);
      if (navigator.onLine) {
        await syncService.processQueue(fetchApi);
      }
      await refreshQueues();
      showSavedFeedback('Reintento ejecutado');
    } finally {
      setSyncing(false);
    }
  };

  const handleDiscardFailed = async (taskId?: string) => {
    await syncService.discardFailed(taskId);
    await refreshQueues();
    showSavedFeedback('Pendiente descartado');
  };

  const handleLogout = async () => {
    if (showOfflineSection && (pendingSyncCount > 0 || failedTasks.length > 0)) {
      if (isOnline) await handleManualSync();
      const [queue, failed] = await Promise.all([syncService.getQueue(), syncService.getFailedQueue()]);
      if (queue.length > 0 || failed.length > 0) {
        const confirmed = window.confirm(
          'Hay operaciones pendientes. Aceptar descarta esta cola y cierra sesión; Cancelar conserva la sesión.'
        );
        if (!confirmed) return;
        await syncService.clearQueue();
        await syncService.discardFailed();
      }
    }
    logout();
  };

  const docLabel = getDocumentLabel(role, user?.dui);
  const secondary = getSecondaryInfo(role, user?.division, user?.department, user?.country);
  const roleLabel = role ? ROLE_LABELS[role] : 'Usuario';
  const notifSubtitle = (role && NOTIFICATION_SUBTITLE[role]) || 'Alertas de la aplicación';

  return (
    <MobilePage>
      <header className="px-6 md:px-0 pt-4 md:pt-0 pb-6 flex flex-col gap-1 z-10 relative">
        <h1 className="text-2xl md:text-3xl font-black text-slate-800 dark:text-white tracking-tight">Mi Perfil</h1>
        <p className="text-[12px] font-bold text-brand-blue uppercase tracking-[0.2em]">Configuración de Usuario</p>
      </header>

      <div className="flex flex-col gap-6 px-6 md:px-0 z-10 relative pb-32">
        {/* Tarjeta de perfil */}
        <div className="bg-white dark:bg-slate-900 border border-surface-border dark:border-slate-800 rounded-[32px] p-7 shadow-sm flex flex-col items-center text-center transition-colors">
          <div className="w-20 h-20 rounded-full bg-slate-50 dark:bg-slate-800 flex items-center justify-center text-brand-blue border-4 border-slate-50 dark:border-slate-700 mb-4">
            <User size={40} />
          </div>
          <h3 className="text-xl font-black text-slate-800 dark:text-white">{user?.name || 'Usuario'}</h3>
          <span className="px-4 py-1 bg-brand-blue/10 text-brand-blue text-[10px] font-black uppercase tracking-widest rounded-full mt-2">
            {roleLabel}
          </span>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 w-full mt-6 pt-6 border-t border-slate-100 dark:border-slate-800">
            <div className="flex flex-col items-center">
              <Mail size={16} className="text-slate-400 dark:text-slate-500 mb-1" />
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Correo</span>
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate w-full px-2">
                {user?.email || 'Sin correo registrado'}
              </span>
            </div>
            <div className="flex flex-col items-center">
              {secondary.label === 'País' ? (
                <Globe size={16} className="text-slate-400 dark:text-slate-500 mb-1" />
              ) : (
                <Briefcase size={16} className="text-slate-400 dark:text-slate-500 mb-1" />
              )}
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{secondary.label}</span>
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">{secondary.value}</span>
            </div>
          </div>

          <div className="w-full mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-center gap-3 text-[11px] font-bold text-slate-500 dark:text-slate-400">
            <span>
              {docLabel}: <strong className="text-slate-700 dark:text-slate-200">{user?.dui || '—'}</strong>
            </span>
            {user?.country && secondary.label !== 'País' && (
              <>
                <span className="text-slate-300 dark:text-slate-700">·</span>
                <span>{user.country}</span>
              </>
            )}
          </div>
        </div>

        {/* Confirmación sutil */}
        {success && (
          <div className="flex items-center gap-2 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400 px-4 py-2 rounded-full text-[10px] font-black uppercase tracking-widest mx-auto">
            <CheckCircle2 size={14} /> {success}
          </div>
        )}

        {/* Preferencias */}
        <div className="flex flex-col gap-3">
          <h4 className="text-[13px] font-black text-slate-800 dark:text-slate-200 uppercase tracking-wider px-2">
            Preferencias
          </h4>
          <div className="bg-white dark:bg-slate-900 border border-surface-border dark:border-slate-800 rounded-[32px] overflow-hidden shadow-sm transition-colors divide-y divide-slate-100 dark:divide-slate-800">
            <button
              type="button"
              onClick={handleDarkToggle}
              className="w-full flex items-center justify-between p-5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
            >
              <div className="flex items-center gap-4">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors ${isDark ? 'bg-amber-400/10 text-amber-400' : 'bg-slate-100 text-slate-500 dark:bg-slate-800'}`}>
                  <Moon size={20} />
                </div>
                <div className="text-left">
                  <p className="text-[14px] font-black text-slate-800 dark:text-white">Modo Oscuro</p>
                  <p className="text-[11px] font-medium text-slate-400">{isDark ? 'Tema oscuro activo' : 'Tema claro activo'}</p>
                </div>
              </div>
              <div className={`w-10 h-5 rounded-full relative transition-colors ${isDark ? 'bg-brand-blue' : 'bg-slate-200 dark:bg-slate-700'}`}>
                <div className={`absolute top-1 w-3 h-3 bg-white rounded-full transition-all ${isDark ? 'left-6' : 'left-1'}`} />
              </div>
            </button>

            {showNotifications && (
              <button
                type="button"
                onClick={toggleNotifications}
                className="w-full flex items-center justify-between p-5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
              >
                <div className="flex items-center gap-4">
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors ${notificationsEnabled ? 'bg-brand-blue/10 text-brand-blue' : 'bg-slate-100 text-slate-500 dark:bg-slate-800'}`}>
                    <Bell size={20} />
                  </div>
                  <div className="text-left">
                    <p className="text-[14px] font-black text-slate-800 dark:text-white">Notificaciones</p>
                    <p className="text-[11px] font-medium text-slate-400">{notifSubtitle}</p>
                  </div>
                </div>
                <div className={`w-10 h-5 rounded-full relative transition-colors ${notificationsEnabled ? 'bg-brand-blue' : 'bg-slate-200 dark:bg-slate-700'}`}>
                  <div className={`absolute top-1 w-3 h-3 bg-white rounded-full transition-all ${notificationsEnabled ? 'left-6' : 'left-1'}`} />
                </div>
              </button>
            )}
          </div>
        </div>

        {/* Estado real de conexión y gestión móvil de cola offline (solo roles con operación offline) */}
        {showOfflineSection && (
          <div className="flex flex-col gap-3">
            <h4 className="text-[13px] font-black text-slate-800 dark:text-slate-200 uppercase tracking-wider px-2">
              Estado de Conexión y Sincronización
            </h4>
            <div className="bg-white dark:bg-slate-900 border border-surface-border dark:border-slate-800 rounded-[32px] p-5 shadow-sm flex flex-col gap-4">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${isOnline ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400' : 'bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400'}`}>
                    {isOnline ? <Wifi size={20} /> : <WifiOff size={20} />}
                  </div>
                  <div>
                    <p className="text-sm font-black text-slate-800 dark:text-white">
                      {isOnline ? 'En línea' : 'Sin conexión'}
                    </p>
                    <p className="text-[11px] font-medium text-slate-400">
                      {failedTasks.length > 0
                        ? `${failedTasks.length} pendiente(s) con error de envío`
                        : pendingSyncCount > 0
                          ? `${pendingSyncCount} registro(s) esperando sincronizar`
                          : 'Todo sincronizado'}
                    </p>
                  </div>
                </div>
                <span className={`px-3 py-1 rounded-full text-[11px] font-black ${pendingSyncCount > 0 ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`}>
                  {pendingSyncCount} en cola
                </span>
              </div>

              {pendingSyncCount > 0 && isOnline && (
                <button
                  type="button"
                  disabled={syncing}
                  onClick={handleManualSync}
                  className="w-full py-2.5 rounded-xl bg-brand-blue text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  <RefreshCw size={14} className={syncing ? 'animate-spin' : ''} />
                  {syncing ? 'Sincronizando…' : 'Sincronizar ahora'}
                </button>
              )}

              {failedTasks.length > 0 && (
                <div className="border-t border-slate-100 dark:border-slate-800 pt-3 flex flex-col gap-2">
                  {failedTasks.map((task) => (
                    <div key={task.id} className="rounded-xl bg-red-50/70 dark:bg-red-950/30 border border-red-100 dark:border-red-900/40 p-3 flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-black text-slate-800 dark:text-white uppercase">{task.resource}</span>
                        <span className="text-[11px] font-bold text-red-600 dark:text-red-400">{task.lastStatus ? `HTTP ${task.lastStatus}` : 'Error'}</span>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300">{task.lastError || 'No se pudo enviar al servidor.'}</p>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={syncing || !isOnline}
                          onClick={() => handleRetryFailed(task.id)}
                          className="flex-1 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5 disabled:opacity-50"
                        >
                          <RotateCcw size={12} /> Reintentar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDiscardFailed(task.id)}
                          className="flex-1 py-1.5 rounded-lg bg-red-600/10 text-[11px] font-bold text-red-600 dark:text-red-400 flex items-center justify-center gap-1.5"
                        >
                          <Trash2 size={12} /> Descartar
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Descargar / Instalar App (PWA) */}
        <div className="flex flex-col gap-3">
          <h4 className="text-[13px] font-black text-slate-800 dark:text-slate-200 uppercase tracking-wider px-2">
            Aplicación Móvil / Escritorio
          </h4>
          <div className="bg-white dark:bg-slate-900 border border-surface-border dark:border-slate-800 rounded-[32px] p-5 shadow-sm flex flex-col gap-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3.5">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  isInstalledApp
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400'
                    : 'bg-brand-blue/10 text-brand-blue'
                }`}>
                  <Smartphone size={20} />
                </div>
                <div>
                  <p className="text-[14px] font-black text-slate-800 dark:text-white">
                    {isInstalledApp ? 'Aplicación instalada' : 'Descargar App SAGRISA'}
                  </p>
                  <p className="text-[11px] font-medium text-slate-400">
                    {isInstalledApp
                      ? 'Ya estás usando SAGRISA como aplicación instalada.'
                      : 'Instala SAGRISA en tu dispositivo para acceso directo y modo offline.'}
                  </p>
                </div>
              </div>
              {!isInstalledApp && (
                <button
                  type="button"
                  disabled={installingApp}
                  onClick={() => void handleInstallApp()}
                  className="inline-flex shrink-0 items-center justify-center gap-2 rounded-2xl bg-brand-blue px-4 py-2.5 text-xs font-black uppercase tracking-wider text-white shadow-sm hover:bg-brand-blue/90 disabled:opacity-60"
                >
                  <Download size={15} />
                  {installingApp ? 'Instalando…' : 'Instalar App'}
                </button>
              )}
            </div>
            {!isInstalledApp && showInstallGuide && !installPrompt && (
              <div className="rounded-2xl border border-brand-blue/20 bg-brand-blue/5 p-3.5 text-xs text-slate-700 dark:text-slate-200 space-y-1">
                <p className="font-black text-brand-blue">Cómo instalar en este navegador:</p>
                {isIosDevice() ? (
                  <p>1. Toca el botón <strong>Compartir</strong> en la barra de Safari.<br />2. Elige <strong>«Añadir a pantalla de inicio»</strong> y confirma.</p>
                ) : (
                  <p>1. Abre el menú del navegador (<strong>⋮</strong> o ícono de instalar en la barra).<br />2. Selecciona <strong>«Instalar SAGRISA»</strong> o <strong>«Añadir a pantalla de inicio»</strong>.</p>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Cerrar Sesión */}
        <div className="flex flex-col gap-3">
          <button
            type="button"
            onClick={handleLogout}
            className="w-full py-4 bg-red-50 dark:bg-red-950/40 border border-red-100 dark:border-red-900/50 text-red-600 dark:text-red-400 rounded-[28px] font-black text-[13px] uppercase tracking-widest flex items-center justify-center gap-3 hover:bg-red-600 hover:text-white transition-all shadow-sm mt-2"
          >
            <LogOut size={18} /> Cerrar Sesión
          </button>
        </div>
      </div>
    </MobilePage>
  );
}
