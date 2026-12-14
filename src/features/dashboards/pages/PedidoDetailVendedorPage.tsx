import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Clock, Package, Printer, Share2, User, Copy } from 'lucide-react';
import { MobilePage } from '../../../core/layout/MobilePage';
import { StatusBadge } from '../../../core/ui/StatusBadge';
import { Skeleton } from '../../../core/ui/Skeleton';
import { EmptyState } from '../../../core/ui/EmptyState';
import { orderService } from '../../pedidos/services/order.service';
import type { Order } from '../../../types';
import { getCurrencySymbol } from '../../../core/utils/currency';
import { formatOrderDate } from '../../../core/utils/date';

export default function PedidoDetailVendedorPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(Boolean(id));
  const [error, setError] = useState(id ? '' : 'Pedido no especificado.');
  const [order, setOrder] = useState<Order | null>(null);
  const [shareFeedback, setShareFeedback] = useState('');
  useEffect(() => {
    if (!id) return;

    let mounted = true;
    orderService.getOrderById(id)
      .then(data => {
        if (mounted) setOrder(data);
      })
      .catch(caught => {
        if (mounted) setError(caught instanceof Error ? caught.message : 'No fue posible cargar el pedido.');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [id]);

  if (loading) {
    return (
      <MobilePage>
        <div className="flex flex-col gap-6 px-6 pb-32 pt-16 md:px-0 md:pt-0">
          <Skeleton className="h-48 w-full rounded-[40px]" />
          <Skeleton className="h-64 w-full rounded-[40px]" />
        </div>
      </MobilePage>
    );
  }

  if (error || !order) {
    return (
      <div className="w-full min-h-screen bg-white px-6 pt-14 md:bg-transparent md:px-8 md:pt-6">
        <EmptyState
          title={error || 'Pedido no encontrado'}
          description="No se pudo obtener información real de este pedido desde Azure."
          action={{ label: 'Volver a pedidos', onClick: () => navigate(-1) }}
        />
      </div>
    );
  }

  const symbol = getCurrencySymbol(order.customerId);

  const handleShare = async () => {
    const summary = `Pedido ${order.orderNumber} · ${order.customerName} · Total: ${symbol}${(order.totalAmount ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: `Pedido ${order.orderNumber}`, text: summary });
        return;
      }
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(summary);
        setShareFeedback('Resumen copiado');
        window.setTimeout(() => setShareFeedback(''), 2500);
      }
    } catch {
      // Usuario canceló o sin permisos de portapapeles
    }
  };

  return (
    <MobilePage>
      <header className="relative z-10 flex items-center justify-between gap-2 px-4 pb-6 pt-16 sm:px-6 md:px-0 md:pt-0">
        <div className="flex min-w-0 items-center gap-2 sm:gap-4">
          <button type="button" onClick={() => navigate(-1)} className="-ml-2 min-h-10 min-w-10 shrink-0 p-2 text-slate-400 hover:text-[#00A9F4] transition-colors sm:min-h-11 sm:min-w-11" aria-label="Volver">
            <ArrowLeft aria-hidden="true" size={22} className="mx-auto" />
          </button>
          <div className="min-w-0">
            <h1 className="truncate text-lg font-black tracking-tight text-slate-800 dark:text-white sm:text-xl md:text-2xl">{order.orderNumber}</h1>
            <p className="truncate text-[10px] font-bold uppercase tracking-widest text-[#00A9F4]">
              {shareFeedback || 'Detalle del pedido'}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => navigate(`/app/pedidos/nuevo?replicateId=${encodeURIComponent(order.id)}`)}
            className="flex shrink-0 items-center gap-1.5 rounded-xl bg-[#00A9F4] text-white px-2.5 py-2 text-[11px] font-black uppercase tracking-wider shadow-sm hover:bg-brand-dark transition-all sm:px-3.5 sm:py-2.5 sm:text-xs"
            title="Replicar este pedido en uno nuevo"
          >
            <Copy size={15} /> Replicar
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-10 min-w-10 shrink-0 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-100 dark:border-slate-700 p-2 text-slate-400 dark:text-slate-300 hover:text-[#00A9F4] transition-colors sm:min-h-11 sm:min-w-11 sm:p-2.5"
            aria-label="Imprimir pedido"
            title="Imprimir pedido"
          >
            <Printer aria-hidden="true" size={18} className="mx-auto" />
          </button>
          <button
            type="button"
            onClick={() => void handleShare()}
            className="min-h-10 min-w-10 shrink-0 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-100 dark:border-slate-700 p-2 text-slate-400 dark:text-slate-300 hover:text-[#00A9F4] transition-colors sm:min-h-11 sm:min-w-11 sm:p-2.5"
            aria-label="Compartir pedido"
            title="Compartir resumen del pedido"
          >
            <Share2 aria-hidden="true" size={18} className="mx-auto" />
          </button>
        </div>
      </header>

      <div className="relative z-10 flex flex-col gap-6 px-6 pb-32 md:px-0 md:pb-8">
        <section className="rounded-[40px] border border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm dark:shadow-card-dark sm:p-8">
          <div className="mb-8 flex items-start justify-between gap-4">
            <div>
              <StatusBadge status={order.status} />
              <p className="mt-2 flex items-center gap-1 text-[11px] font-bold uppercase text-slate-400">
                <Clock size={12} /> {formatOrderDate(order.dateCreated)}
              </p>
            </div>
            <div className="text-right">
              <p className="mb-1 text-[10px] font-bold uppercase text-slate-400">Monto total</p>
              <p className="text-2xl font-black text-slate-800 dark:text-white">
                {symbol}{(order.totalAmount ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </p>
            </div>
          </div>

          <div className="space-y-4 border-t border-slate-100 dark:border-slate-800 pt-6">
            <div className="flex items-center gap-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-50 dark:bg-slate-800 text-slate-400"><User size={16} /></div>
              <div>
                <span className="text-sm font-bold text-slate-700 dark:text-slate-200 block">{order.customerName}</span>
                {order.customerId && order.customerName !== order.customerId && (
                  <span className="text-[11px] font-semibold text-slate-400 uppercase">{order.customerId}</span>
                )}
              </div>
            </div>
            {order.deliveryAddress && <p className="text-xs font-medium leading-tight text-slate-500 dark:text-slate-400">{order.deliveryAddress}</p>}
          </div>
        </section>

        <section className="flex flex-col gap-4">
          <h2 className="px-2 text-[13px] font-black uppercase tracking-wider text-slate-800 dark:text-white">Productos ({order.items.length})</h2>
          <div className="overflow-hidden rounded-[40px] border border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm dark:shadow-card-dark">
            {order.items.length === 0 ? (
              <p className="p-6 text-center text-sm font-semibold text-slate-400">Este pedido no tiene detalle disponible.</p>
            ) : order.items.map((item, index) => (
              <div key={`${item.productId}-${index}`} className={`flex items-center justify-between p-4 sm:p-6 ${index !== order.items.length - 1 ? 'border-b border-slate-100 dark:border-slate-800' : ''}`}>
                <div className="flex items-center gap-4">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-50 dark:bg-slate-800 text-slate-300 dark:text-slate-500"><Package size={20} /></div>
                  <div>
                    <p className="text-sm font-black text-slate-800 dark:text-white">{item.productName}</p>
                    <p className="text-[11px] font-bold uppercase text-slate-400">{item.quantity} unidades · {symbol}{(item.unitPrice ?? 0).toFixed(2)}</p>
                  </div>
                </div>
                <p className="text-sm font-black text-slate-700 dark:text-slate-200">{symbol}{(item.totalPrice ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </MobilePage>
  );
}