import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, History, Landmark, Wallet, CreditCard, Search, Plus } from 'lucide-react';
import { cobrosService, type PaymentRecord } from '../services/cobros.service';
import { ListCard, ListCardHeader, ListCardFooter } from '../../../core/ui/ListCard';
import { SkeletonListItem } from '../../../core/ui/Skeleton';
import { ErrorState } from '../../../core/ui/ErrorState';
import { APP_ROUTES } from '../../../core/routing/routes';
import { useAuth } from '../../../core/hooks/useAuth';
import { getCurrencySymbol } from '../../../core/utils/currency';
import { formatOrderDate } from '../../../core/utils/date';

interface HistorialPagosPageProps { readOnly?: boolean; }

export default function HistorialPagosPage({ readOnly = false }: HistorialPagosPageProps) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let mounted = true;
    cobrosService.getPaymentHistory()
      .then(data => { if (mounted) setPayments(data); })
      .catch(caught => { if (mounted) setError(caught instanceof Error ? caught.message : 'No fue posible cargar el historial de cobros.'); })
      .finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, []);

  const getIcon = (method: string) => {
    if (method === 'efectivo') return Wallet;
    if (method === 'cheque') return CreditCard;
    return Landmark;
  };

  const filtered = payments.filter(p =>
    (p.invoiceNumber || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
    (p.customerName || '').toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div className="w-full min-h-screen flex justify-center bg-white md:bg-transparent pb-20 md:pb-10">
      <div className="w-full h-full xl:max-w-6xl flex flex-col relative md:pt-4 md:px-8">
        
        {/* Header */}
        <div className="sticky top-0 z-30 bg-white dark:bg-slate-950 md:bg-surface-soft border-b border-surface-border/60 dark:border-slate-800/60 p-4 sm:p-6 md:p-0 md:pt-2 md:pb-6 flex flex-col gap-4 sm:gap-6 mb-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2 sm:gap-3">
              <button 
                type="button"
                onClick={() => navigate(-1)}
                aria-label="Volver"
                className="-ml-2 min-h-11 min-w-11 shrink-0 rounded-xl p-2 text-slate-400 transition-colors hover:text-brand-blue focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue md:hidden"
              >
                <ArrowLeft size={22} aria-hidden="true" />
              </button>
              <h1 className="truncate text-lg sm:text-xl md:text-2xl font-black text-slate-800 dark:text-white tracking-tight">Historial de Cobros</h1>
            </div>
            
            {!readOnly && <button onClick={() => navigate(APP_ROUTES.vendedor.nuevoCobro)} className="min-h-11 shrink-0 whitespace-nowrap bg-brand-blue text-white px-3.5 sm:px-5 py-2.5 rounded-2xl text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 shadow-lg shadow-brand-blue/20 hover:opacity-90 transition-all"><Plus size={15} /><span>Nuevo Cobro</span></button>}
          </div>

          <div className="flex items-center bg-white border border-slate-200 rounded-2xl px-4 py-3 shadow-sm focus-within:ring-2 focus-within:ring-brand-blue/15 transition-all">
            <Search size={18} className="text-slate-300 mr-2" />
            <input 
              type="text" 
              placeholder="Buscar por factura o cliente..." 
              className="w-full text-sm font-medium text-slate-700 bg-transparent outline-none" 
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
            />
          </div>
        </div>

        {/* List */}
        <div className="flex-1 overflow-y-auto px-6 md:px-0 pb-20 scrollbar-hide">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {loading ? (
              <>
                <SkeletonListItem />
                <SkeletonListItem />
              </>
            ) : error ? (
              <div className="col-span-full"><ErrorState message={error} onRetry={() => window.location.reload()} /></div>
            ) : filtered.length === 0 ? (
              <div className="col-span-full text-center py-20 flex flex-col items-center opacity-30">
                <History size={48} className="mb-4" />
                <p className="font-black text-xs uppercase tracking-widest">No hay cobros registrados</p>
              </div>
            ) : (
              filtered.map(payment => {
                const Icon = getIcon(payment.paymentMethod);
                const statusBadge = payment.status === 'rejected'
                  ? { label: 'Rechazado', cls: 'bg-red-50 text-red-600 border-red-100', dot: 'bg-red-500' }
                  : payment.status === 'pending'
                    ? { label: 'Pendiente', cls: 'bg-amber-50 text-amber-700 border-amber-100', dot: 'bg-amber-500' }
                    : { label: 'Aplicado', cls: 'bg-emerald-50 text-emerald-600 border-emerald-100', dot: 'bg-emerald-500' };
                const paymentRecord = payment as PaymentRecord & { codCliente?: string; customerId?: string };
                const symbol = getCurrencySymbol(paymentRecord.codCliente || paymentRecord.customerId || user?.country);
                return (
                  <ListCard key={payment.id}>
                    <ListCardHeader 
                      title={payment.invoiceNumber}
                      badge={
                        <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[9px] font-black uppercase border ${statusBadge.cls}`}>
                          <div className={`w-1.5 h-1.5 rounded-full ${statusBadge.dot}`} />
                          {statusBadge.label}
                        </div>
                      }
                    />
                    
                    <div className="mb-6">
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Cliente</p>
                      <p className="text-[13px] font-black text-slate-800">{payment.customerName}</p>
                    </div>

                    <div className="flex justify-between items-end">
                      <div className="flex items-center gap-2">
                        <div className="p-2 bg-slate-50 dark:bg-slate-800 text-slate-400 rounded-lg">
                          <Icon size={14} />
                        </div>
                        <div>
                          <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest mb-0.5">Método</p>
                          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-300 uppercase">{payment.paymentMethod}</span>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-0.5">Monto</p>
                        <p className="text-lg font-black text-slate-800 dark:text-white">
                          {symbol}{Number(payment.amount ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </p>
                      </div>
                    </div>

                    <ListCardFooter 
                      label="Fecha"
                      value={formatOrderDate(payment.date)}
                    />
                  </ListCard>
                );
              })
            )}
          </div>
        </div>

      </div>
    </div>
  );
}
