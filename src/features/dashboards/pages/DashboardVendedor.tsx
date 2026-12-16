import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { PackageSearch, Users, Landmark, FileText, Activity, MapPin, Loader2, ChevronRight } from 'lucide-react';
import { useAuth } from '../../../core/hooks/useAuth';
import { Skeleton } from '../../../core/ui/Skeleton';
import { StatusBadge } from '../../../core/ui/StatusBadge';
import { getGeoLocation } from '../../../core/utils/geolocation';
import { orderService } from '../../pedidos/services/order.service';
import { goalsService, formatGoalCurrency, type SellerGoalsSummary } from '../services/goals.service';
import type { Order } from '../../../types';
import { formatOrderDate } from '../../../core/utils/date';

export default function DashboardVendedor() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [geoLoading, setGeoLoading] = useState(false);
  const [location, setLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [summary, setSummary] = useState<SellerGoalsSummary | null>(null);
  const [recentOrders, setRecentOrders] = useState<Order[]>([]);
  const [dataError, setDataError] = useState('');

  useEffect(() => {
    Promise.all([
      orderService.getMyOrders().catch(() => [] as Order[]),
      goalsService.getSellerSummary('mensual')
    ])
      .then(([orders, goalSummary]) => {
        setRecentOrders(orders.slice(0, 5));
        setSummary(goalSummary);
      })
      .catch(caught => setDataError(caught instanceof Error ? caught.message : 'No fue posible cargar tus indicadores.'))
      .finally(() => setLoading(false));
  }, []);

  const handleGetLocation = async () => {
    setGeoLoading(true);
    setGeoError(null);
    try {
      const pos = await getGeoLocation();
      setLocation({ lat: pos.latitude, lng: pos.longitude });
    } catch (err) {
      setGeoError(err instanceof Error ? err.message : 'Error desconocido');
    } finally {
      setGeoLoading(false);
    }
  };

  const menuItems = [
    { id: 'cat', icon: PackageSearch, label: 'Catálogo Rápido', color: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 border-emerald-100 dark:border-emerald-900', path: '/app/vendedor/catalogo' },
    { id: 'new', icon: FileText, label: 'Registrar Pedido', color: 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 border-blue-100 dark:border-blue-900', path: '/app/pedidos/nuevo' },
    { id: 'cli', icon: Users, label: 'Mis Clientes', color: 'bg-orange-50 dark:bg-orange-950/60 text-orange-600 dark:text-orange-400 border-orange-100 dark:border-orange-900', path: '/app/clientes' },
    { id: 'cob', icon: Landmark, label: 'Hacer Cobro', color: 'bg-purple-50 dark:bg-purple-950/60 text-purple-600 dark:text-purple-400 border-purple-100 dark:border-purple-900', path: '/app/cobros' },
  ];

  return (
    <div className="w-full min-h-screen flex justify-center pb-20 md:pb-0 bg-white dark:bg-slate-950 md:bg-transparent transition-colors">
      
      <div className="w-full xl:max-w-6xl flex flex-col relative md:pt-4 md:px-8">
        
        {/* Pattern Background strictly following Login/Home mockup */}
        <svg className="absolute top-0 right-10 w-24 h-32 pointer-events-none opacity-40" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M 0 0 Q 10 60 70 40 Q 90 30 100 40" stroke="#00A9F4" strokeWidth="2.5" strokeDasharray="6 6" fill="none"/>
        </svg>

        {/* ─── Header (Oculto en Desktop) ─── */}
        <div className="px-8 pt-16 pb-8 z-10 md:hidden">
          <h2 className="text-[#00A9F4] font-bold text-[11px] uppercase tracking-[0.2em] mb-1">Vendedor Principal</h2>
          <h1 className="text-2xl font-black text-slate-800 dark:text-white tracking-tight">Hola, {user?.name?.split(' ')[0] ?? ''}</h1>
        </div>

        {/* ─── Scrollable Content ─── */}
        <div className="flex-1 overflow-y-auto px-6 md:px-0 pb-24 scrollbar-hide z-10">
          
          <div className="flex flex-col gap-8 md:gap-10">

            {/* Metas Card - Solid Style */}
            <div className="bg-[#00A9F4] rounded-[32px] p-6 text-white shadow-lg relative overflow-hidden">
              {dataError && <p role="alert" className="mb-4 rounded-xl bg-white/15 p-3 text-xs font-semibold">{dataError}</p>}
              <div className="flex items-center justify-between gap-3 mb-6">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-white/10 rounded-xl flex items-center justify-center">
                    <Activity size={20} />
                  </div>
                  <div>
                    <span className="font-black text-[15px] tracking-tight block">
                      Rendimiento Mensual{summary?.periodLabel ? ` · ${summary.periodLabel}` : ''}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/app/vendedor/metas')}
                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap bg-white/15 hover:bg-white/25 transition-colors px-2.5 py-1.5 sm:px-3 rounded-xl text-[10px] sm:text-[11px] font-black uppercase tracking-wider"
                >
                  <span>Por trimestre</span>
                  <ChevronRight size={14} />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="bg-white/10 rounded-2xl p-4">
                  <div className="flex items-center justify-between mb-1.5">
                    <p className="text-[10px] font-bold text-white/80 uppercase tracking-wider">Ventas del Mes</p>
                    <span className="text-[10px] font-black bg-white/20 px-2 py-0.5 rounded-full">
                      {summary ? `${Math.min(999, Math.round(summary.sales.percentage))}%` : '0%'}
                    </span>
                  </div>
                  {loading ? (
                    <Skeleton className="h-6 w-32 bg-white/20" />
                  ) : (
                    <div className="flex items-baseline justify-between gap-2">
                      <div>
                        <span className="text-[9px] font-bold uppercase tracking-wider text-white/60 block">Facturado</span>
                        <p className="text-xl font-black">
                          {summary ? formatGoalCurrency(summary.sales.achieved, summary.currency) : '—'}
                        </p>
                      </div>
                      <div className="text-right">
                        <span className="text-[9px] font-bold uppercase tracking-wider text-white/60 block">Presupuesto</span>
                        <p className="text-sm font-black text-white/90">
                          {summary && summary.sales.budget > 0
                            ? formatGoalCurrency(summary.sales.budget, summary.currency)
                            : 'Sin meta'}
                        </p>
                      </div>
                    </div>
                  )}
                  <div className="w-full h-2 bg-black/20 rounded-full mt-3 overflow-hidden">
                    <div
                      className="h-full bg-white rounded-full transition-all duration-500"
                      style={{
                        width: !summary || summary.sales.budget <= 0
                          ? '0%'
                          : `${Math.min(100, Math.max(summary.sales.achieved > 0 ? 4 : 0, Math.round(summary.sales.percentage)))}%`
                      }}
                    />
                  </div>
                </div>
                <div className="bg-white/10 rounded-2xl p-4">
                  <div className="flex items-center justify-between mb-1.5">
                    <p className="text-[10px] font-bold text-white/80 uppercase tracking-wider">Cobros del Mes</p>
                    {summary?.collections.hasBudget && (
                      <span className="text-[10px] font-black bg-white/20 px-2 py-0.5 rounded-full">
                        {`${Math.min(999, Math.round(summary.collections.percentage))}%`}
                      </span>
                    )}
                  </div>
                  {loading ? (
                    <Skeleton className="h-6 w-32 bg-white/20" />
                  ) : (
                    <div className="flex items-baseline justify-between gap-2">
                      <div>
                        <span className="text-[9px] font-bold uppercase tracking-wider text-white/60 block">Total Cobrado</span>
                        <p className="text-xl font-black">
                          {summary ? formatGoalCurrency(summary.collections.achieved, summary.currency) : '—'}
                        </p>
                      </div>
                      <div className="text-right">
                        <span className="text-[9px] font-bold uppercase tracking-wider text-white/60 block">Meta de Cobro</span>
                        <p className="text-sm font-black text-white/90">
                          {summary?.collections.hasBudget
                            ? formatGoalCurrency(summary.collections.budget, summary.currency)
                            : 'Sin meta cargada'}
                        </p>
                      </div>
                    </div>
                  )}
                  <div className="w-full h-2 bg-black/20 rounded-full mt-3 overflow-hidden">
                    <div
                      className="h-full bg-white rounded-full transition-all duration-500"
                      style={{
                        width: !summary || !summary.collections.hasBudget
                          ? '0%'
                          : `${Math.min(100, Math.max(summary.collections.achieved > 0 ? 4 : 0, Math.round(summary.collections.percentage)))}%`
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Geolocalización */}
            <div className="flex flex-col gap-4">
              <h3 className="text-[13px] font-black text-slate-800 dark:text-white uppercase tracking-wider px-2">Ubicación</h3>
              <div className="bg-white dark:bg-slate-900 border border-surface-border dark:border-slate-800 rounded-[32px] p-5 shadow-sm dark:shadow-card-dark">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className={`w-12 h-12 rounded-2xl flex items-center justify-center ${location ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400' : 'bg-slate-50 dark:bg-slate-800 text-slate-400'}`}>
                      {geoLoading ? <Loader2 size={24} className="animate-spin" /> : <MapPin size={24} />}
                    </div>
                    <div className="flex flex-col">
                      <span className="text-[13px] font-bold text-slate-800 dark:text-white">
                        {location ? 'Ubicación Actual' : 'Sin ubicación'}
                      </span>
                      <span className="text-[10px] font-medium text-slate-400">
                        {geoError ? geoError : location ? `${location.lat.toFixed(4)}, ${location.lng.toFixed(4)}` : 'Presiona para obtener tu ubicación'}
                      </span>
                    </div>
                  </div>
                  <button
                    onClick={handleGetLocation}
                    disabled={geoLoading}
                    className="bg-brand-blue text-white px-4 py-2 rounded-xl text-[11px] font-black uppercase tracking-widest hover:bg-brand-dark transition-all disabled:opacity-50"
                  >
                    {geoLoading ? 'Obteniendo...' : location ? 'Actualizar' : 'Obtener'}
                  </button>
                </div>
              </div>
            </div>

            {/* Acciones Rápidas */}
            <div className="flex flex-col gap-4">
              <h3 className="text-[13px] font-black text-slate-800 dark:text-white uppercase tracking-wider px-2">Operaciones</h3>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {menuItems.map((item) => (
                  <button 
                    key={item.id} 
                    onClick={() => navigate(item.path)}
                    className="bg-white dark:bg-slate-900 border border-surface-border dark:border-slate-800 p-5 rounded-[28px] shadow-sm dark:shadow-card-dark flex flex-col gap-4 hover:border-brand-blue/30 transition-all text-left"
                  >
                    <div className={`w-12 h-12 rounded-2xl flex items-center justify-center ${item.color}`}>
                      <item.icon size={24} />
                    </div>
                    <span className="text-[13px] font-bold text-slate-700 dark:text-slate-200 leading-tight">
                      {item.label}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Últimos Pedidos */}
            <div className="flex flex-col gap-4">
              <h3 className="text-[13px] font-black text-slate-800 dark:text-white uppercase tracking-wider px-2">Actividad Reciente</h3>
              <div className="bg-white dark:bg-slate-900 border border-surface-border dark:border-slate-800 rounded-[32px] p-5 shadow-sm dark:shadow-card-dark space-y-4">
                {loading ? (
                  Array(2).fill(0).map((_, i) => <Skeleton key={i} className="h-14 w-full" />)
                ) : recentOrders.length === 0 ? (
                  <p className="py-4 text-center text-sm font-semibold text-ink-muted dark:text-slate-400">No hay pedidos recientes.</p>
                ) : recentOrders.map(order => (
                  <button type="button" key={order.id} className="flex w-full items-center justify-between gap-4 text-left border-b border-surface-border dark:border-slate-800 pb-3 last:border-0 last:pb-0" onClick={() => navigate(`/app/pedidos/${order.id}`)}>
                    <span className="flex flex-col">
                      <span className="text-[13px] font-bold text-slate-800 dark:text-white">{order.customerName}</span>
                      <span className="text-[10px] font-medium text-slate-400">{order.orderNumber} · {formatOrderDate(order.dateCreated)}</span>
                    </span>
                    <StatusBadge status={order.status} size="sm" />
                  </button>
                ))}
              </div>
            </div>

          </div>

        </div>

        {/* Decorative Vertical Dash Line */}
        <svg className="absolute bottom-[10%] right-6 w-2 h-40 pointer-events-none opacity-20" viewBox="0 0 10 100" fill="none" xmlns="http://www.w3.org/2000/svg">
          <line x1="5" y1="0" x2="5" y2="100" stroke="#00A9F4" strokeWidth="2.5" strokeDasharray="6 6" />
        </svg>

      </div>

    </div>
  );
}
