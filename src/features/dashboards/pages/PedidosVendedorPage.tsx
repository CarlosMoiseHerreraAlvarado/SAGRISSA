import { useEffect, useState } from 'react';
import { ClipboardList, Copy, Eye, Filter, Plus, Search } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { MobilePage } from '../../../core/layout/MobilePage';
import { EmptyState } from '../../../core/ui/EmptyState';
import { Skeleton } from '../../../core/ui/Skeleton';
import { StatusBadge } from '../../../core/ui/StatusBadge';
import { orderService } from '../../pedidos/services/order.service';
import type { Order } from '../../../types';
import { getCurrencySymbol } from '../../../core/utils/currency';

function formatOrderDate(raw: string): string {
  if (!raw) return '-';
  const trimmed = raw.trim();
  let parsed: Date;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    parsed = new Date(`${trimmed}T12:00:00`);
  } else if (
    (trimmed.includes('T') || /\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(trimmed)) &&
    !/(Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)
  ) {
    parsed = new Date(`${trimmed.replace(' ', 'T')}Z`);
  } else {
    parsed = new Date(trimmed);
  }
  return Number.isNaN(parsed.getTime()) ? trimmed : parsed.toLocaleDateString('es-SV');
}

export default function PedidosVendedorPage() {
  const navigate = useNavigate();
  const [orders, setOrders] = useState<Order[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    orderService.getMyOrders()
      .then(setOrders)
      .catch(caught => setError(caught instanceof Error ? caught.message : 'No fue posible cargar los pedidos.'))
      .finally(() => setLoading(false));
  }, []);

  const filtered = orders.filter(order => {
    const matchesSearch = `${order.orderNumber} ${order.customerName} ${order.customerId}`.toLowerCase().includes(search.toLowerCase());
    const matchesStatus = statusFilter === 'ALL' || order.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  return (
    <MobilePage>
      <header className="px-4 sm:px-6 pb-4 pt-4 md:px-0 md:pt-0">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-black text-slate-800 dark:text-white md:text-2xl truncate">Gestión de pedidos</h1>
            <p className="text-[11px] font-black uppercase tracking-widest text-[#00A9F4] whitespace-nowrap">
              Mis ventas ({filtered.length})
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/app/pedidos/nuevo')}
            className="flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-2xl bg-[#00A9F4] px-4 text-xs font-black uppercase tracking-widest text-white shadow-sm hover:opacity-90 active:scale-95 transition-all"
          >
            <Plus size={18} />
            <span className="sm:hidden">Nuevo</span>
            <span className="hidden sm:inline">Nuevo Pedido</span>
          </button>
        </div>

        <div className="mt-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="flex flex-1 items-center gap-2 rounded-2xl border border-surface-border dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 shadow-sm dark:shadow-card-dark">
            <Search size={18} className="text-slate-400 dark:text-slate-500 shrink-0" />
            <input
              value={search}
              onChange={event => setSearch(event.target.value)}
              placeholder="Buscar por Nº pedido, código o nombre de cliente..."
              className="w-full bg-transparent text-sm font-medium text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none"
              aria-label="Buscar pedido"
            />
          </div>
          <div className="flex items-center gap-2 rounded-2xl border border-surface-border dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2.5 shadow-sm sm:w-64">
            <Filter size={16} className="text-slate-400 shrink-0" />
            <select
              aria-label="Filtrar por estado"
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value)}
              className="w-full bg-transparent text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 outline-none cursor-pointer"
            >
              <option value="ALL">Todos los estados</option>
              <option value="pending_approval">Pendientes de aprobación</option>
              <option value="approved">Aprobados</option>
              <option value="fulfilled">Facturados / Completados</option>
              <option value="draft">Borradores</option>
              <option value="rejected">Rechazados</option>
            </select>
          </div>
        </div>
      </header>

      <div className="px-4 sm:px-6 pb-24 md:px-0">
        {error && (
          <p role="alert" className="mb-6 rounded-2xl bg-red-50 dark:bg-red-950/60 p-4 text-sm font-semibold text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900">
            {error}
          </p>
        )}

        {loading ? (
          <div className="overflow-hidden rounded-3xl border border-surface-border dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            {[1, 2, 3, 4].map(item => <Skeleton key={item} className="h-12 w-full rounded-xl" />)}
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState icon={ClipboardList} title="Sin pedidos" description="No hay pedidos disponibles para los filtros seleccionados." />
        ) : (
          <>
            {/* Lista de tarjetas móvil sin corte horizontal */}
            <div className="sm:hidden space-y-3">
              {filtered.map(order => {
                const itemCount = order.itemCount ?? order.items.length;
                return (
                  <div
                    key={order.id}
                    onClick={() => navigate(`/app/pedidos/${order.id}`)}
                    className="cursor-pointer rounded-3xl border border-surface-border dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm dark:shadow-card-dark space-y-3 active:scale-[0.99] transition-all"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-black text-[#00A9F4]">
                        #{order.orderNumber}
                      </span>
                      <StatusBadge status={order.status} size="sm" />
                    </div>

                    <div className="space-y-1">
                      <p className="text-sm font-bold text-slate-800 dark:text-white leading-snug">
                        {order.customerName}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-semibold text-slate-400">
                        {order.customerId && (
                          <span className="uppercase">{order.customerId}</span>
                        )}
                        <span>· {formatOrderDate(order.dateCreated)}</span>
                        <span>· {itemCount} {itemCount === 1 ? 'ítem' : 'ítems'}</span>
                      </div>
                    </div>

                    <div className="border-t border-slate-100 dark:border-slate-800 pt-3 flex items-center justify-between gap-2">
                      <div>
                        <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Total
                        </span>
                        <span className="text-base font-black text-slate-900 dark:text-white">
                          {getCurrencySymbol(order.customerId)}{(order.totalAmount ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            navigate(`/app/pedidos/${order.id}`);
                          }}
                          className="min-h-10 inline-flex items-center gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 px-3 text-xs font-bold transition-colors"
                        >
                          <Eye size={14} /> Ver
                        </button>
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            navigate(`/app/pedidos/nuevo?replicateId=${encodeURIComponent(order.id)}`);
                          }}
                          title="Replicar pedido anterior en un clic"
                          className="min-h-10 inline-flex items-center gap-1.5 rounded-xl bg-[#00A9F4]/10 hover:bg-[#00A9F4] text-[#00A9F4] hover:text-white px-3 text-xs font-black transition-colors"
                        >
                          <Copy size={14} /> Replicar
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Tabla completa en tablet/escritorio */}
            <div className="hidden sm:block overflow-hidden rounded-3xl border border-surface-border dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm dark:shadow-card-dark">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                  <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-surface-border dark:border-slate-800 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <tr>
                      <th scope="col" className="px-4 py-3.5">Nº Pedido</th>
                      <th scope="col" className="px-4 py-3.5">Cliente</th>
                      <th scope="col" className="px-4 py-3.5">Fecha</th>
                      <th scope="col" className="px-4 py-3.5 text-center">Ítems</th>
                      <th scope="col" className="px-4 py-3.5">Estado</th>
                      <th scope="col" className="px-4 py-3.5 text-right">Monto Total</th>
                      <th scope="col" className="px-4 py-3.5 text-center">Acción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-border dark:divide-slate-800">
                    {filtered.map(order => (
                      <tr
                        key={order.id}
                        onClick={() => navigate(`/app/pedidos/${order.id}`)}
                        className="cursor-pointer hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors"
                      >
                        <td className="whitespace-nowrap px-4 py-3.5 font-black text-[#00A9F4]">
                          {order.orderNumber}
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="font-bold text-slate-800 dark:text-white">{order.customerName}</div>
                          {order.customerId && (
                            <div className="text-[11px] font-semibold text-slate-400 uppercase">{order.customerId}</div>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                          {formatOrderDate(order.dateCreated)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-center">
                          <span className="inline-flex items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-xs font-bold text-slate-700 dark:text-slate-300">
                            {order.itemCount ?? order.items.length}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5">
                          <StatusBadge status={order.status} size="sm" />
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-right font-black text-slate-800 dark:text-white">
                          {getCurrencySymbol(order.customerId)}{(order.totalAmount ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-center">
                          <div className="inline-flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                navigate(`/app/pedidos/${order.id}`);
                              }}
                              className="inline-flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 px-2.5 py-1.5 text-xs font-bold transition-colors"
                            >
                              <Eye size={14} /> Ver
                            </button>
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                navigate(`/app/pedidos/nuevo?replicateId=${encodeURIComponent(order.id)}`);
                              }}
                              title="Replicar pedido anterior en un clic"
                              className="inline-flex items-center gap-1 rounded-xl bg-[#00A9F4]/10 hover:bg-[#00A9F4] text-[#00A9F4] hover:text-white px-2.5 py-1.5 text-xs font-black transition-colors"
                            >
                              <Copy size={14} /> Replicar
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </MobilePage>
  );
}
