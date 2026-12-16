import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  ArrowLeft, Search, User, MapPin, Phone, ChevronRight, FileText, 
  X, Calendar, Plus, CheckCircle, AlertCircle, Clock
} from 'lucide-react';
import { MobilePage } from '../../../core/layout/MobilePage';
import { Skeleton } from '../../../core/ui/Skeleton';
import { ErrorState } from '../../../core/ui/ErrorState';
import { customerService, type CustomerFinancialSummary } from '../../facturacion/services/customer.service';
import { facturaService, type InvoiceSummary } from '../../facturacion/services/factura.service';
import type { CustomerAccount } from '../../../types';
import { formatOrderDate } from '../../../core/utils/date';
import { getCurrencySymbol } from '../../../core/utils/currency';

export default function ClientesAsignadosPage() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [clientes, setClientes] = useState<CustomerAccount[]>([]);

  // Estado para el modal / drawer de detalle del cliente e historial de facturas
  const [selectedCliente, setSelectedCliente] = useState<CustomerAccount | null>(null);
  const [clientInvoices, setClientInvoices] = useState<InvoiceSummary[]>([]);
  const [financialSummary, setFinancialSummary] = useState<CustomerFinancialSummary | null>(null);
  const [loadingInvoices, setLoadingInvoices] = useState(false);
  const [invoicesError, setInvoicesError] = useState('');
  const [invoiceTab, setInvoiceTab] = useState<'all' | 'pending' | 'paid' | 'payments'>('all');
  const [invoiceSearch, setInvoiceSearch] = useState('');

  const loadClientes = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await customerService.getCustomersList();
      setClientes(data);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'No fue posible cargar la cartera de clientes.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadClientes();
  }, [loadClientes]);

  const loadInvoicesForCliente = useCallback(async (customerId: string) => {
    setLoadingInvoices(true);
    setInvoicesError('');
    try {
      const [data, summary] = await Promise.all([
        facturaService.getInvoices(customerId),
        customerService.getFinancialSummary(customerId).catch(() => null),
      ]);
      setClientInvoices(data);
      setFinancialSummary(summary);
    } catch (caught) {
      setClientInvoices([]);
      setInvoicesError(caught instanceof Error ? caught.message : 'No fue posible cargar las facturas del cliente.');
    } finally {
      setLoadingInvoices(false);
    }
  }, []);

  const handleOpenCliente = useCallback((cliente: CustomerAccount) => {
    setSelectedCliente(cliente);
    setClientInvoices([]);
    setFinancialSummary(null);
    setInvoicesError('');
    setInvoiceSearch('');
    setInvoiceTab('all');
    void loadInvoicesForCliente(cliente.customerId);
  }, [loadInvoicesForCliente]);

  const handleCloseModal = useCallback(() => {
    setSelectedCliente(null);
    setClientInvoices([]);
    setFinancialSummary(null);
    setInvoicesError('');
  }, []);

  useEffect(() => {
    if (!selectedCliente) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelectedCliente(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedCliente]);

  const filtered = clientes.filter(c => 
    c.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    c.customerId.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const filteredInvoices = clientInvoices.filter(inv => {
    const matchesSearch = inv.number.toLowerCase().includes(invoiceSearch.toLowerCase());
    if (!matchesSearch) return false;
    if (invoiceTab === 'pending') return inv.status === 'pending' || inv.status === 'overdue' || inv.balance > 0;
    if (invoiceTab === 'paid') return inv.status === 'paid' && inv.balance <= 0;
    return true;
  });

  const pendingCount = clientInvoices.filter(i => i.status === 'pending' || i.status === 'overdue' || i.balance > 0).length;
  const paidCount = clientInvoices.filter(i => i.status === 'paid' && i.balance <= 0).length;

  return (
    <MobilePage>
      <div className="sticky top-0 z-30 bg-white dark:bg-slate-950 md:bg-surface-soft border-b border-surface-border/60 dark:border-slate-800/60 px-6 md:px-0 pt-4 md:pt-2 pb-4 mb-2">
        <header className="pb-4 flex items-center gap-4">
          <button onClick={() => navigate(-1)} className="p-2 -ml-2 text-slate-400 hover:text-[#00A9F4] transition-colors">
            <ArrowLeft size={24} />
          </button>
          <div>
            <h1 className="text-xl md:text-2xl font-black text-slate-800 dark:text-white tracking-tight">Mis Clientes</h1>
            <p className="text-[10px] font-bold text-[#00A9F4] uppercase tracking-widest">Cartera Asignada &bull; {clientes.length} Clientes</p>
          </div>
        </header>

        {/* Barra de búsqueda */}
        <div className="flex items-center bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl px-4 py-3 shadow-sm dark:shadow-card-dark focus-within:ring-2 focus-within:ring-[#00A9F4]/20 transition-all">
          <Search size={18} className="text-slate-400 dark:text-slate-500 mr-2" />
          <input 
            type="text" 
            placeholder="Buscar por nombre o código de cliente..." 
            className="w-full text-sm font-medium text-slate-700 dark:text-slate-100 bg-transparent outline-none placeholder:text-slate-400 dark:placeholder:text-slate-500"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
          {searchTerm && (
            <button onClick={() => setSearchTerm('')} className="text-slate-400 hover:text-slate-600">
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      {/* Listado de Clientes */}
      <div className="flex flex-col gap-4 px-6 md:px-0 z-10 relative pb-24">
        {loading ? (
          Array(4).fill(0).map((_, i) => <Skeleton key={i} className="h-32 w-full rounded-[32px]" />)
        ) : error ? (
          <ErrorState message={error} onRetry={() => void loadClientes()} />
        ) : filtered.length === 0 ? (
          <div className="text-center py-12 bg-white dark:bg-slate-900 rounded-[32px] border border-slate-100 dark:border-slate-800 p-8">
            <User size={36} className="mx-auto text-slate-300 mb-3" />
            <p className="text-sm font-bold text-slate-700 dark:text-slate-200">No se encontraron clientes</p>
            <p className="text-xs text-slate-400 mt-1">Prueba con otro término de búsqueda</p>
          </div>
        ) : (
          filtered.map((cliente) => {
            const sym = getCurrencySymbol(cliente.customerId);
            return (
            <div 
              key={cliente.customerId} 
              className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-5 md:p-6 rounded-[32px] shadow-sm dark:shadow-card-dark hover:border-[#00A9F4]/40 hover:shadow-md transition-all group cursor-pointer"
              onClick={() => handleOpenCliente(cliente)}
            >
              <div className="flex justify-between items-start gap-3">
                <div className="flex items-center gap-3.5">
                  <div className="w-12 h-12 rounded-2xl bg-slate-50 dark:bg-slate-800 flex items-center justify-center text-slate-400 group-hover:bg-[#00A9F4]/10 group-hover:text-[#00A9F4] transition-colors shrink-0">
                    <User size={22} />
                  </div>
                  <div>
                    <h3 className="font-black text-slate-800 dark:text-white text-[15px] leading-snug group-hover:text-[#00A9F4] transition-colors">
                      {cliente.name}
                    </h3>
                    <div className="flex flex-wrap items-center gap-2 mt-1">
                      <span className="text-[10px] font-black text-slate-500 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md uppercase">
                        {cliente.customerId}
                      </span>
                      {cliente.paymentTerm && (
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider whitespace-nowrap flex items-center gap-1">
                          &bull; {cliente.paymentTerm}
                        </span>
                      )}
                      {cliente.city && (
                        <span className="text-[10px] font-bold text-slate-400 flex items-center gap-0.5">
                          <MapPin size={10} /> {cliente.city}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <p className="text-[15px] font-black text-slate-800 dark:text-white">
                    {sym}{cliente.totalDebt.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                  <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">Saldo Pendiente</p>
                </div>
              </div>
              
              {/* Barra inferior de acciones */}
              <div className="mt-4 pt-4 border-t border-slate-50 dark:border-slate-800/60 flex justify-between items-center">
                 <div className="flex gap-2">
                    {cliente.phone && (
                      <button 
                        onClick={(e) => {
                          e.stopPropagation();
                          window.location.href = `tel:${cliente.phone}`;
                        }}
                        className="p-2 bg-slate-50 dark:bg-slate-800 rounded-xl text-slate-400 hover:text-[#00A9F4] hover:bg-[#00A9F4]/10 transition-colors"
                        title="Llamar al cliente"
                      >
                         <Phone size={14} />
                      </button>
                    )}
                    <button 
                      onClick={(e) => {
                        e.stopPropagation();
                        handleOpenCliente(cliente);
                      }}
                      className="px-3 py-1.5 bg-slate-50 dark:bg-slate-800 rounded-xl text-slate-600 dark:text-slate-300 hover:text-[#00A9F4] hover:bg-[#00A9F4]/10 transition-colors text-[11px] font-black uppercase flex items-center gap-1.5"
                    >
                       <FileText size={13} className="text-[#00A9F4]" />
                       <span>Ver Facturas</span>
                    </button>
                 </div>

                 <button 
                   onClick={(e) => {
                     e.stopPropagation();
                     navigate(`/app/pedidos/nuevo?clienteId=${cliente.customerId}`);
                   }}
                   className="text-[11px] font-black text-[#00A9F4] hover:text-[#008cc9] uppercase flex items-center gap-1 bg-[#00A9F4]/10 hover:bg-[#00A9F4]/20 px-3 py-1.5 rounded-xl transition-all"
                 >
                    <span>Nuevo Pedido</span>
                    <ChevronRight size={13} />
                 </button>
              </div>
            </div>
          );
          })
        )}
      </div>

      {/* ========================================================= */}
      {/* MODAL / DRAWER DE DETALLE DEL CLIENTE E HISTORIAL FACTURAS */}
      {/* ========================================================= */}
      {selectedCliente && (
        <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-900/60 backdrop-blur-sm p-0 md:p-6 transition-opacity animate-in fade-in duration-200">
          <div 
            className="w-full md:max-w-2xl bg-white dark:bg-slate-900 rounded-t-[36px] md:rounded-[36px] shadow-2xl border border-slate-100 dark:border-slate-800 flex flex-col max-h-[90vh] overflow-hidden animate-in slide-in-from-bottom duration-300"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header del modal */}
            <div className="p-6 pb-4 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between bg-slate-50/50 dark:bg-slate-800/40">
              <div className="flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-2xl bg-[#00A9F4]/10 text-[#00A9F4] flex items-center justify-center shrink-0">
                  <User size={24} />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-black bg-[#00A9F4] text-white px-2 py-0.5 rounded-md uppercase tracking-wider">
                      {selectedCliente.customerId}
                    </span>
                    {selectedCliente.paymentTerm && (
                      <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase">
                        {selectedCliente.paymentTerm}
                      </span>
                    )}
                  </div>
                  <h2 className="text-lg md:text-xl font-black text-slate-800 dark:text-white mt-0.5 leading-snug">
                    {selectedCliente.name}
                  </h2>
                  {(selectedCliente.address || selectedCliente.city) && (
                    <p className="text-[11px] text-slate-400 flex items-center gap-1 mt-0.5">
                      <MapPin size={11} /> {selectedCliente.address || selectedCliente.city}
                    </p>
                  )}
                </div>
              </div>
              <button 
                onClick={handleCloseModal}
                className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-white rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                aria-label="Cerrar modal"
              >
                <X size={20} />
              </button>
            </div>

            {/* Tarjetas de Estado Financiero y Crédito */}
            <div className="p-4 sm:p-6 pb-3 grid grid-cols-3 gap-2 sm:gap-3 border-b border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div className="flex flex-col justify-between bg-slate-50 dark:bg-slate-800/70 p-3 sm:p-3.5 rounded-2xl border border-slate-100 dark:border-slate-800">
                <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest block mb-1">
                  Saldo Deudor
                </span>
                <span className={`text-sm sm:text-[15px] font-black ${selectedCliente.totalDebt > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                  {getCurrencySymbol(selectedCliente.customerId)}{selectedCliente.totalDebt.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>

              <div className="flex flex-col justify-between bg-slate-50 dark:bg-slate-800/70 p-3 sm:p-3.5 rounded-2xl border border-slate-100 dark:border-slate-800">
                <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest block mb-1">
                  Límite Crédito
                </span>
                <span className="text-sm sm:text-[15px] font-black text-slate-800 dark:text-slate-100">
                  {getCurrencySymbol(selectedCliente.customerId)}{(selectedCliente.creditLimit ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>

              <div className="flex flex-col justify-between bg-slate-50 dark:bg-slate-800/70 p-3 sm:p-3.5 rounded-2xl border border-slate-100 dark:border-slate-800">
                <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest block mb-1">
                  Disponible
                </span>
                <span className="text-sm sm:text-[15px] font-black text-[#00A9F4]">
                  {getCurrencySymbol(selectedCliente.customerId)}{selectedCliente.availableCredit.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>

              {financialSummary && (
                <>
                  <div className="flex flex-col justify-between bg-emerald-50/60 dark:bg-emerald-950/30 p-3 rounded-2xl border border-emerald-100 dark:border-emerald-900/40">
                    <span className="text-[9px] font-bold text-emerald-700 dark:text-emerald-300 uppercase tracking-widest block mb-1">
                      Último Pago
                    </span>
                    <span className="text-xs sm:text-sm font-black text-emerald-700 dark:text-emerald-300">
                      {getCurrencySymbol(selectedCliente.customerId)}{financialSummary.lastPayment.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                    {financialSummary.lastPaymentDate && (
                      <span className="text-[10px] font-semibold text-emerald-600/80 dark:text-emerald-400/80">
                        {formatOrderDate(financialSummary.lastPaymentDate)}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-col justify-between bg-slate-50 dark:bg-slate-800/70 p-3 rounded-2xl border border-slate-100 dark:border-slate-800">
                    <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest block mb-1">
                      Prom. Días Pago
                    </span>
                    <span className="text-xs sm:text-sm font-black text-slate-800 dark:text-slate-100">
                      {financialSummary.daysToPay} días
                    </span>
                  </div>

                  <div className="flex flex-col justify-between bg-slate-50 dark:bg-slate-800/70 p-3 rounded-2xl border border-slate-100 dark:border-slate-800">
                    <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest block mb-1">
                      Última Factura
                    </span>
                    <span className="text-xs sm:text-sm font-black text-slate-800 dark:text-slate-100">
                      {getCurrencySymbol(selectedCliente.customerId)}{financialSummary.lastInvoice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                    {financialSummary.lastInvoiceDate && (
                      <span className="text-[10px] font-semibold text-slate-400">
                        {formatOrderDate(financialSummary.lastInvoiceDate)}
                      </span>
                    )}
                  </div>
                </>
              )}
            </div>

            {financialSummary && financialSummary.aging.some(a => a.amount > 0) && (
              <div className="px-4 sm:px-6 py-2.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/60 flex flex-wrap gap-2">
                {financialSummary.aging.map(bucket => (
                  <span key={bucket.range} className="text-[10px] font-bold px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                    {bucket.range}: <strong>{getCurrencySymbol(selectedCliente.customerId)}{bucket.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                  </span>
                ))}
              </div>
            )}

            {/* Pestañas de Facturas y Transacciones */}
            <div className="px-4 sm:px-6 pt-4 pb-2 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div className="flex flex-wrap gap-1.5">
                <button
                  onClick={() => setInvoiceTab('all')}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-black uppercase transition-all ${
                    invoiceTab === 'all'
                      ? 'bg-[#00A9F4] text-white shadow-sm'
                      : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  Todas ({clientInvoices.length})
                </button>
                <button
                  onClick={() => setInvoiceTab('pending')}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-black uppercase transition-all ${
                    invoiceTab === 'pending'
                      ? 'bg-amber-500 text-white shadow-sm'
                      : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  Pendientes ({pendingCount})
                </button>
                <button
                  onClick={() => setInvoiceTab('paid')}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-black uppercase transition-all ${
                    invoiceTab === 'paid'
                      ? 'bg-emerald-500 text-white shadow-sm'
                      : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  Históricas / Pagadas ({paidCount})
                </button>
                <button
                  onClick={() => setInvoiceTab('payments')}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-black uppercase transition-all ${
                    invoiceTab === 'payments'
                      ? 'bg-indigo-500 text-white shadow-sm'
                      : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  Transacciones ({financialSummary?.transactions.length ?? 0})
                </button>
              </div>
            </div>

            {/* Buscador de Factura dentro del modal */}
            <div className="px-6 py-2.5 bg-slate-50/50 dark:bg-slate-800/30 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/60 rounded-xl px-3 py-2 text-xs">
                <Search size={14} className="text-slate-400 mr-2 shrink-0" />
                <input
                  type="text"
                  placeholder="Filtrar por número de factura (ej. FAEL...)"
                  className="w-full bg-transparent outline-none text-slate-700 dark:text-slate-200 font-medium"
                  value={invoiceSearch}
                  onChange={(e) => setInvoiceSearch(e.target.value)}
                />
                {invoiceSearch && (
                  <button onClick={() => setInvoiceSearch('')} className="text-slate-400 hover:text-slate-600">
                    <X size={14} />
                  </button>
                )}
              </div>
            </div>

            {/* Listado de Facturas o Transacciones */}
            <div className="flex-1 overflow-y-auto p-6 space-y-3 max-h-[42vh] scrollbar-thin">
              {loadingInvoices ? (
                Array(3).fill(0).map((_, i) => <Skeleton key={i} className="h-20 w-full rounded-2xl" />)
              ) : invoicesError ? (
                <ErrorState message={invoicesError} onRetry={() => void loadInvoicesForCliente(selectedCliente.customerId)} />
              ) : invoiceTab === 'payments' ? (
                (financialSummary?.transactions.length ?? 0) === 0 ? (
                  <div className="text-center py-10 bg-slate-50/50 dark:bg-slate-800/20 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800">
                    <FileText size={32} className="mx-auto text-slate-300 dark:text-slate-600 mb-2" />
                    <p className="text-xs font-bold text-slate-600 dark:text-slate-400">
                      No hay transacciones recientes registradas para este cliente
                    </p>
                  </div>
                ) : (
                  financialSummary!.transactions
                    .filter(t => !invoiceSearch || t.invoiceNumber.toLowerCase().includes(invoiceSearch.toLowerCase()) || t.correlativo.toLowerCase().includes(invoiceSearch.toLowerCase()))
                    .map(tx => (
                      <div key={tx.id} className="bg-white dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 p-4 rounded-2xl flex items-center justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-black text-slate-800 dark:text-white text-[13px]">{tx.correlativo || tx.invoiceNumber}</span>
                            <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-200">
                              {tx.paymentMethod}
                            </span>
                            <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-md ${
                              tx.status === 'applied'
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                                : tx.status === 'rejected'
                                ? 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300'
                                : 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
                            }`}>
                              {tx.status === 'applied' ? 'Aplicado' : tx.status === 'rejected' ? 'Anulado' : 'Pendiente'}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-400 font-medium mt-1">
                            Factura {tx.invoiceNumber || '—'} · {formatOrderDate(tx.date)}
                          </p>
                        </div>
                        <p className="text-[13px] font-black text-emerald-600 dark:text-emerald-400 shrink-0">
                          {getCurrencySymbol(selectedCliente.customerId)}{tx.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </p>
                      </div>
                    ))
                )
              ) : filteredInvoices.length === 0 ? (
                <div className="text-center py-10 bg-slate-50/50 dark:bg-slate-800/20 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800">
                  <FileText size={32} className="mx-auto text-slate-300 dark:text-slate-600 mb-2" />
                  <p className="text-xs font-bold text-slate-600 dark:text-slate-400">
                    {invoiceTab === 'pending'
                      ? 'No hay facturas con saldo pendiente para este cliente'
                      : invoiceTab === 'paid'
                      ? 'No hay facturas pagadas registradas'
                      : 'No se encontraron facturas para este cliente'}
                  </p>
                  {invoiceTab === 'pending' && selectedCliente.totalDebt > 0 && (
                    <p className="text-[11px] text-amber-600 dark:text-amber-400 mt-2 max-w-sm mx-auto">
                      El saldo deudor ({getCurrencySymbol(selectedCliente.customerId)}{selectedCliente.totalDebt.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}) proviene del estado general en ERP; no hay facturas FAEL individuales con saldo pendiente en este historial.
                    </p>
                  )}
                </div>
              ) : (
                filteredInvoices.map((inv) => {
                  const isPaid = inv.status === 'paid' && inv.balance <= 0;
                  const isOverdue = inv.status === 'overdue';
                  return (
                    <div 
                      key={inv.id}
                      onClick={() => navigate(`/app/facturas/${inv.id}`)}
                      className="bg-white dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 p-4 rounded-2xl hover:border-[#00A9F4]/40 hover:shadow-sm transition-all cursor-pointer flex items-center justify-between gap-3 group"
                    >
                      <div className="flex items-center gap-3">
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                          isPaid 
                            ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400' 
                            : isOverdue 
                            ? 'bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-400' 
                            : 'bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400'
                        }`}>
                          {isPaid ? <CheckCircle size={18} /> : isOverdue ? <AlertCircle size={18} /> : <Clock size={18} />}
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-black text-slate-800 dark:text-white text-[13px] group-hover:text-[#00A9F4] transition-colors">
                              {inv.number}
                            </span>
                            <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-md ${
                              isPaid 
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300' 
                                : isOverdue 
                                ? 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300' 
                                : 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
                            }`}>
                              {isPaid ? 'Pagada' : isOverdue ? 'Vencida' : 'Pendiente'}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-400 font-medium mt-1">
                            <span className="inline-flex items-center gap-1 whitespace-nowrap">
                              <Calendar size={11} className="shrink-0" /> Emisión: {formatOrderDate(inv.date)}
                            </span>
                            {inv.dueDate && (
                              <span className="whitespace-nowrap">&bull; Vence: {formatOrderDate(inv.dueDate)}</span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <p className="text-[13px] font-black text-slate-800 dark:text-white">
                          {getCurrencySymbol(selectedCliente.customerId)}{inv.total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </p>
                        <p className="text-[10px] font-bold text-slate-400">
                          {isPaid ? `Saldo: ${getCurrencySymbol(selectedCliente.customerId)}0.00` : `Saldo: ${getCurrencySymbol(selectedCliente.customerId)}${inv.balance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                        </p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Footer con Botón para Crear Pedido */}
            <div className="p-5 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-3">
              <button
                onClick={() => setSelectedCliente(null)}
                className="px-5 py-3 rounded-2xl text-xs font-black text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors uppercase tracking-wider"
              >
                Cerrar
              </button>

              <button
                onClick={() => navigate(`/app/pedidos/nuevo?clienteId=${selectedCliente.customerId}`)}
                className="flex-1 flex items-center justify-center gap-2 bg-[#00A9F4] hover:bg-[#0096da] text-white px-6 py-3.5 rounded-2xl text-xs font-black uppercase tracking-wider shadow-lg shadow-[#00A9F4]/25 transition-all hover:scale-[1.01] active:scale-[0.99]"
              >
                <Plus size={16} />
                <span>Crear Pedido para este Cliente</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <svg className="absolute bottom-[5%] right-6 w-2 h-40 pointer-events-none opacity-20" viewBox="0 0 10 100" fill="none">
        <line x1="5" y1="0" x2="5" y2="100" stroke="#00A9F4" strokeWidth="2.5" strokeDasharray="6 6" />
      </svg>
    </MobilePage>
  );
}
