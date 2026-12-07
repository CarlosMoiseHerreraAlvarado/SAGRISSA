import { useEffect, useState } from 'react';
import { User, Mail, Smartphone, Bell, Moon, LogOut, Briefcase, CheckCircle2, Wifi, WifiOff, Globe } from 'lucide-react';
import { MobilePage } from '../../../core/layout/MobilePage';
import { useAuth } from '../../../core/hooks/useAuth';
import { useTheme } from '../../../core/context/useTheme';
import { syncService } from '../../../core/api/sync.service';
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

const OFFLINE_ROLES: Role[] = ['vendedor', 'supervisor', 'promotor'];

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
  const [success, setSuccess] = useState(false);
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(0);
  const [failedSyncCount, setFailedSyncCount] = useState<number>(0);

  const role = user?.role;
  const showNotifications = Boolean(role && role !== 'promotor');
  const showOfflineSection = Boolean(role && OFFLINE_ROLES.includes(role));

  const [preferences, setPreferences] = useState(() => {
    const defaults = { notifications: true, offlineSync: true };
    const saved = localStorage.getItem('sagrissa_other_prefs');
    if (!saved) return defaults;
    try {
      return { ...defaults, ...(JSON.parse(saved) as Partial<typeof defaults>) };
    } catch {
      return defaults;
    }
  });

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
    if (!showOfflineSection) return;
    let active = true;
    Promise.all([
      syncService.getQueue().catch(() => []),
      syncService.getFailedQueue().catch(() => []),
    ]).then(([queue, failed]) => {
      if (!active) return;
      setPendingSyncCount(queue.length);
      setFailedSyncCount(failed.length);
    });
    return () => {
      active = false;
    };
  }, [showOfflineSection, isOnline]);

  const showSavedFeedback = () => {
    setSuccess(true);
    setTimeout(() => setSuccess(false), 2000);
  };

  const togglePreference = async (key: keyof typeof preferences) => {
    const isActivating = !preferences[key];
    const newPrefs = { ...preferences, [key]: isActivating };

    if (key === 'notifications' && isActivating) {
      if ('Notification' in window) {
        const permission = await Notification.requestPermission();
        if (permission === 'granted') {
          new Notification('SAGRISA', {
            body: 'Notificaciones activadas correctamente.',
            icon: '/icons/icon-192.svg',
          });
        } else {
          newPrefs.notifications = false;
        }
      } else {
        newPrefs.notifications = false;
      }
    }

    setPreferences(newPrefs);
    localStorage.setItem('sagrissa_other_prefs', JSON.stringify(newPrefs));
    showSavedFeedback();
  };

  const handleDarkToggle = () => {
    toggleTheme();
    showSavedFeedback();
  };

  const docLabel = getDocumentLabel(role, user?.dui);
  const secondary = getSecondaryInfo(role, user?.division, user?.department, user?.country);
  const roleLabel = role ? ROLE_LABELS[role] : 'Usuario';
  const notifSubtitle = (role && NOTIFICATION_SUBTITLE[role]) || 'Alertas de la aplicación';

  return (
    <MobilePage>
      <header className="px-6 md:px-0 pt-16 md:pt-0 pb-8 flex flex-col gap-1 z-10 relative">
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
            <CheckCircle2 size={14} /> Preferencias Actualizadas
          </div>
        )}

        {/* Preferencias */}
        <div className="flex flex-col gap-3">
          <h4 className="text-[13px] font-black text-slate-800 dark:text-slate-200 uppercase tracking-wider px-2">
            Preferencias
          </h4>
          <div className="bg-white dark:bg-slate-900 border border-surface-border dark:border-slate-800 rounded-[32px] overflow-hidden shadow-sm transition-colors divide-y divide-slate-100 dark:divide-slate-800">
            {/* Modo Oscuro (todos los roles) */}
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

            {/* Notificaciones (oculto en Promotor) */}
            {showNotifications && (
              <button
                type="button"
                onClick={() => togglePreference('notifications')}
                className="w-full flex items-center justify-between p-5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
              >
                <div className="flex items-center gap-4">
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors ${preferences.notifications ? 'bg-brand-blue/10 text-brand-blue' : 'bg-slate-100 text-slate-500 dark:bg-slate-800'}`}>
                    <Bell size={20} />
                  </div>
                  <div className="text-left">
                    <p className="text-[14px] font-black text-slate-800 dark:text-white">Notificaciones</p>
                    <p className="text-[11px] font-medium text-slate-400">{notifSubtitle}</p>
                  </div>
                </div>
                <div className={`w-10 h-5 rounded-full relative transition-colors ${preferences.notifications ? 'bg-brand-blue' : 'bg-slate-200 dark:bg-slate-700'}`}>
                  <div className={`absolute top-1 w-3 h-3 bg-white rounded-full transition-all ${preferences.notifications ? 'left-6' : 'left-1'}`} />
                </div>
              </button>
            )}

            {/* Sincronización Offline (solo Vendedor, Supervisor y Promotor) */}
            {showOfflineSection && (
              <button
                type="button"
                onClick={() => togglePreference('offlineSync')}
                className="w-full flex items-center justify-between p-5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
              >
                <div className="flex items-center gap-4">
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors ${preferences.offlineSync ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400' : 'bg-slate-100 text-slate-500 dark:bg-slate-800'}`}>
                    <Smartphone size={20} />
                  </div>
                  <div className="text-left">
                    <p className="text-[14px] font-black text-slate-800 dark:text-white">Sincronización Offline</p>
                    <p className="text-[11px] font-medium text-slate-400">
                      {role === 'promotor' ? 'Caché local del catálogo' : 'Respaldo local cuando no hay señal'}
                    </p>
                  </div>
                </div>
                <div className={`w-10 h-5 rounded-full relative transition-colors ${preferences.offlineSync ? 'bg-emerald-500' : 'bg-slate-200 dark:bg-slate-700'}`}>
                  <div className={`absolute top-1 w-3 h-3 bg-white rounded-full transition-all ${preferences.offlineSync ? 'left-6' : 'left-1'}`} />
                </div>
              </button>
            )}
          </div>
        </div>

        {/* Estado real de conexión y cola offline (solo Vendedor, Supervisor y Promotor) */}
        {showOfflineSection && (
          <div className="flex flex-col gap-3">
            <h4 className="text-[13px] font-black text-slate-800 dark:text-slate-200 uppercase tracking-wider px-2">
              Estado de Conexión
            </h4>
            <div className="bg-white dark:bg-slate-900 border border-surface-border dark:border-slate-800 rounded-[32px] p-5 shadow-sm flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${isOnline ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400' : 'bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400'}`}>
                  {isOnline ? <Wifi size={20} /> : <WifiOff size={20} />}
                </div>
                <div>
                  <p className="text-sm font-black text-slate-800 dark:text-white">
                    {isOnline ? 'En línea' : 'Sin conexión'}
                  </p>
                  <p className="text-[11px] font-medium text-slate-400">
                    {role === 'promotor'
                      ? 'Catálogo disponible para consulta'
                      : failedSyncCount > 0
                        ? `${failedSyncCount} pendiente(s) con error de envío`
                        : pendingSyncCount > 0
                          ? `${pendingSyncCount} registro(s) esperando sincronizar`
                          : 'Todo sincronizado'}
                  </p>
                </div>
              </div>
              {role !== 'promotor' && (
                <span className={`px-3 py-1 rounded-full text-[11px] font-black ${pendingSyncCount > 0 ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`}>
                  {pendingSyncCount} en cola
                </span>
              )}
            </div>
          </div>
        )}

        {/* Cerrar Sesión */}
        <div className="flex flex-col gap-3">
          <button
            type="button"
            onClick={logout}
            className="w-full py-4 bg-red-50 dark:bg-red-950/40 border border-red-100 dark:border-red-900/50 text-red-600 dark:text-red-400 rounded-[28px] font-black text-[13px] uppercase tracking-widest flex items-center justify-center gap-3 hover:bg-red-600 hover:text-white transition-all shadow-sm mt-2"
          >
            <LogOut size={18} /> Cerrar Sesión
          </button>
        </div>
      </div>
    </MobilePage>
  );
}
