import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Calendar, MapPin, FileDown, Receipt, CheckCircle, Loader2 } from 'lucide-react';
import { Card } from '../../../core/ui/Card';
import { StatusBadge } from '../../../core/ui/StatusBadge';
import { Skeleton } from '../../../core/ui/Skeleton';
import { useAuth } from '../../../core/hooks/useAuth';

import { getFacturaById, downloadInvoicePdf, type InvoiceDetail } from '../services/factura.service';
import { ErrorState } from '../../../core/ui/ErrorState';

export default function FacturaDetailCliente() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [loading, setLoading] = useState(() => Boolean(id));
  const [isDownloading, setIsDownloading] = useState(false);
  const [error, setError] = useState(() => (id ? '' : 'Factura no especificada.'));
  const [invoice, setInvoice] = useState<InvoiceDetail | null>(null);

  useEffect(() => {
    if (!id) return;
    let mounted = true;
    
    getFacturaById(id).then(data => {
      if (mounted) {
        setInvoice(data);
        setLoading(false);
      }
    }).catch(caught => {
      if (mounted) { setError(caught instanceof Error ? caught.message : 'No fue posible cargar la factura.'); setLoading(false); }
    });

    return () => { mounted = false; };
  }, [id]);

  const handleDownload = async () => {
    if (!id) return;
    setIsDownloading(true);
    try {
      await downloadInvoicePdf(id, invoice?.number);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'No fue posible descargar el PDF.');
    } finally {
      setIsDownloading(false);
    }
  };

  const sym = (invoice?.customer?.id || user?.country || '').toUpperCase().startsWith('GT') ? 'Q' : '$';
  const fmtMoney = (v?: number | null) => `${sym}${Number(v ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  return (
    <div className="w-full min-h-screen flex justify-center bg-white dark:bg-slate-950 md:bg-transparent pb-20 md:pb-10">
      <div className="w-full h-full xl:max-w-6xl flex flex-col relative md:pt-4 md:px-8">

        {/* Header */}
        <div className="p-6 md:px-0 md:pt-0 md:pb-8 border-b border-slate-100 dark:border-slate-800 md:border-none flex items-center justify-between sticky top-0 md:relative bg-white/90 dark:bg-slate-950/90 md:bg-transparent backdrop-blur-md md:backdrop-blur-none z-30">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Volver"
              className="-ml-2 min-h-11 min-w-11 rounded-full p-2 text-brand-blue transition-all hover:bg-slate-50 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue"
              onClick={() => navigate(-1)}
            >
              <ArrowLeft size={24} aria-hidden="true" />
            </button>
            <span className="text-[13px] md:text-[15px] font-black text-slate-800 dark:text-white uppercase tracking-widest">
              Detalle Documento
            </span>
          </div>
          
          <button 
            disabled={isDownloading || loading}
            onClick={handleDownload}
            className="flex items-center gap-2 bg-brand-blue/10 text-brand-blue px-4 py-2 rounded-xl text-[11px] font-black uppercase tracking-widest hover:bg-brand-blue hover:text-white transition-all disabled:opacity-50"
          >
            {isDownloading ? <Loader2 size={16} className="animate-spin" /> : <FileDown size={16} />}
            <span className="hidden sm:inline">PDF</span>
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6 pb-24 md:pb-10 scrollbar-hide">
          <div className="flex flex-col gap-6">

            {/* Info Header */}
            <Card padding="lg" className="relative overflow-hidden shadow-xl shadow-slate-200/40 border-slate-100">
              <svg className="absolute bottom-[-10px] right-[-10px] w-24 h-24 pointer-events-none opacity-10" viewBox="0 0 100 100" fill="none">
                <path d="M 0 50 Q 50 20 80 80" stroke="#00A9F4" strokeWidth="2.5" strokeDasharray="6 6" fill="none"/>
              </svg>

              {error ? <ErrorState message={error} onRetry={() => window.location.reload()} /> : loading || !invoice ? (
                <div className="space-y-4">
                  <Skeleton width="60%" height={16} />
                  <Skeleton width="40%" height={16} />
                  <Skeleton width="80%" height={16} />
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-y-5 mb-6">
                    <div>
                      <p className="text-[10px] font-bold text-brand-blue uppercase tracking-widest mb-1">Referencia</p>
                      <p className="font-black text-slate-800 dark:text-white text-[14px]">{invoice.number}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Fecha Contable</p>
                      <p className="font-black text-slate-800 dark:text-white text-[14px]">{invoice.date}</p>
                    </div>
                    <div>
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Número Pedido</p>
                      <p className="font-black text-brand-blue text-[14px]">{invoice.orderNumber || '—'}</p>
                    </div>
                    <div className="text-right flex flex-col items-end gap-1">
                      <StatusBadge status={invoice.status} />
                      {(invoice.daysOverdue ?? 0) > 0 && (
                        <span className="text-[10px] font-bold text-red-500">
                          {invoice.daysOverdue} días vencido · Vence {invoice.dueDate}
                        </span>
                      )}
                    </div>
                    {(invoice.creditTerm || (invoice.daysToPay ?? 0) > 0) && (
                      <div>
                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Condición Crédito</p>
                        <p className="font-bold text-slate-700 dark:text-slate-200 text-xs">
                          {invoice.creditTerm || '—'} {(invoice.daysToPay ?? 0) > 0 ? `· Prom. pago ${invoice.daysToPay}d` : ''}
                        </p>
                      </div>
                    )}
                    {(invoice.lastPayment ?? 0) > 0 && (
                      <div className="text-right">
                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Último Pago Cliente</p>
                        <p className="font-black text-emerald-600 dark:text-emerald-400 text-xs">
                          {fmtMoney(invoice.lastPayment)} {invoice.lastPaymentDate ? `(${invoice.lastPaymentDate})` : ''}
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="pt-5 border-t border-slate-200 dark:border-slate-800 flex justify-between items-end">
                    <div>
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Titular Cuenta</p>
                      <p className="font-black text-slate-800 dark:text-white text-[14px]">{invoice.customer?.name || user?.name || 'Cliente'}</p>
                      <p className="text-[11px] font-medium text-slate-400">ID: {invoice.customer?.id || '—'}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Saldo Pendiente</p>
                      <p className="font-black text-red-500 text-lg">
                        {fmtMoney(invoice.balance)}
                      </p>
                    </div>
                  </div>
                </>
              )}
            </Card>

            {/* Items & Credit Notes */}
            <div className="flex flex-col gap-4">
              <h3 className="text-[13px] font-black text-slate-800 uppercase tracking-wider px-2">
                Líneas Detalle
              </h3>
              <Card padding="none" className="overflow-hidden shadow-lg shadow-slate-200/30">
                {loading || !invoice ? (
                  <div className="p-5 space-y-4">
                    <Skeleton height={60} />
                    <Skeleton height={60} />
                  </div>
                ) : (
                  <>
                    {(invoice.items ?? []).length === 0 ? (
                      <div className="p-5 text-xs font-semibold text-slate-400">
                        No hay líneas de detalle disponibles en las vistas ERP para este documento.
                      </div>
                    ) : (invoice.items ?? []).map((item, idx) => (
                      <div
                        key={idx}
                        className="p-5 flex flex-col gap-3 border-b border-slate-50 dark:border-slate-800"
                      >
                        <p className="font-bold text-slate-700 dark:text-slate-200 text-[12px] pr-8">
                          {item.name}
                        </p>
                        <div className="flex justify-between items-center">
                          <span className="text-[11px] font-black text-brand-blue bg-blue-50 dark:bg-blue-950/50 px-2 py-1 rounded-md">
                            {item.quantity} UNIDADES {item.price > 0 ? `· ${fmtMoney(item.price)} c/u` : ''}
                          </span>
                          <span className="font-black text-sm text-slate-800 dark:text-white">
                            {fmtMoney(Number(item.price ?? 0) * Number(item.quantity ?? 0))}
                          </span>
                        </div>
                      </div>
                    ))}

                    {/* Credit Notes Section */}
                    {invoice.creditNotes && invoice.creditNotes.length > 0 && (
                      <div className="bg-orange-50/50 p-5 border-b border-orange-100">
                        <p className="text-[10px] font-black text-orange-400 uppercase tracking-widest mb-3 flex items-center gap-2">
                          <Receipt size={14} />
                          Notas de Crédito Aplicadas
                        </p>
                        {invoice.creditNotes.map(nc => {
                          const invSym = (invoice.customer?.id || user?.country || '').toUpperCase().startsWith('GT') ? 'Q' : '$';
                          return (
                            <div key={nc.id} className="flex justify-between items-center mb-2 last:mb-0">
                              <div className="flex flex-col">
                                <span className="text-[11px] font-black text-slate-700">{nc.number}</span>
                                <span className="text-[10px] font-medium text-slate-400">{nc.reason}</span>
                              </div>
                              <span className="font-black text-sm text-orange-600">-{invSym}{Number(nc.amount ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}

                <div className="bg-slate-800 p-6 flex justify-between items-center text-white">
                  <div className="flex flex-col">
                    <span className="text-[10px] font-black uppercase tracking-widest opacity-60">Total Facturado</span>
                    <span className="text-xl font-black">
                      {((invoice?.customer?.id || user?.country || '').toUpperCase().startsWith('GT') ? 'Q' : '$')}
                      {Number(invoice?.total ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  {invoice && (
                    <div className="h-10 w-10 bg-white/10 rounded-xl flex items-center justify-center">
                      <CheckCircle size={20} className="text-emerald-400" />
                    </div>
                  )}
                </div>
              </Card>
            </div>

            {/* Abonos y Transacciones sobre esta factura */}
            {invoice && (invoice.payments?.length ?? 0) > 0 && (
              <div className="flex flex-col gap-4">
                <h3 className="text-[13px] font-black text-slate-800 dark:text-white uppercase tracking-wider px-2 flex items-center gap-2">
                  <Receipt size={16} className="text-emerald-500" />
                  Abonos y Transacciones
                </h3>
                <Card padding="none" className="overflow-hidden shadow-sm">
                  {invoice.payments!.map((pago, idx) => (
                    <div key={`${pago.correlativo}-${idx}`} className="p-4 flex items-center justify-between gap-3 border-b last:border-b-0 border-slate-100 dark:border-slate-800">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-black text-slate-800 dark:text-white">{pago.correlativo}</span>
                          <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                            {pago.paymentMethod}
                          </span>
                          <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-md ${
                            pago.status.toUpperCase().includes('APLIC') || pago.status.toUpperCase().includes('FINAL')
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                          }`}>
                            {pago.status}
                          </span>
                        </div>
                        <p className="text-[11px] font-medium text-slate-400 mt-1">
                          {pago.date}{pago.bank ? ` · ${pago.bank}` : ''}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-black text-emerald-600 dark:text-emerald-400">
                          -{fmtMoney(pago.amount)}
                        </p>
                        <p className="text-[10px] font-semibold text-slate-400">
                          Saldo: {fmtMoney(pago.newBalance)}
                        </p>
                      </div>
                    </div>
                  ))}
                </Card>
              </div>
            )}

            {/* Delivery Info */}
            <div className="flex flex-col gap-4">
              <h3 className="text-[13px] font-black text-slate-800 dark:text-white uppercase tracking-wider px-2 flex items-center gap-2">
                <Calendar size={16} className="text-brand-blue" />
                Planificación Entrega
              </h3>
              <Card className="shadow-sm">
                <div className="flex flex-col gap-4">
                  <div className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-100 dark:border-slate-800 flex gap-4">
                    <div className="p-3 bg-white dark:bg-slate-900 rounded-xl shadow-sm h-fit">
                      <MapPin size={16} className="text-brand-blue" />
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase">Lugar de Entrega {invoice?.warehouse ? `· Bodega ${invoice.warehouse}` : ''}</span>
                      {loading || !invoice ? (
                        <Skeleton width="180px" height={14} className="mt-1" />
                      ) : (
                        <>
                          <p className="text-[13px] font-bold text-slate-700 dark:text-slate-200 leading-tight">
                            {invoice.delivery?.address || 'Dirección no registrada'}
                          </p>
                          {invoice.delivery?.notes && (
                            <p className="text-[11px] font-medium text-slate-400 mt-1">
                              Nota pedido: {invoice.delivery.notes}
                            </p>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </Card>
            </div>

          </div>
        </div>

      </div>
    </div>
  );
}
