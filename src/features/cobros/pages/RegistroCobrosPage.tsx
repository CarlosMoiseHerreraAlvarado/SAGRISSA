import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  Clock,
  CreditCard,
  Landmark,
  Loader2,
  Mail,
  Plus,
  Printer,
  Receipt,
  Search,
  Trash2,
  Upload,
  User,
  Wallet,
  WifiOff
} from 'lucide-react';
import SignatureCanvas from 'react-signature-canvas';
import { useNavigate } from 'react-router-dom';
import { customerService } from '../../facturacion/services/customer.service';
import { Card } from '../../../core/ui/Card';
import { cobrosService, type PendingInvoice } from '../services/cobros.service';
import type { CustomerAccount } from '../../../types';
import { getCurrencyNamePlural, getCurrencySymbol } from '../../../core/utils/currency';

type MetodoCobro = 'efectivo' | 'transferencia' | 'cheque' | 'tarjeta';

interface PaymentLine {
  id: string;
  method: MetodoCobro;
  bank: string;
  cardBrand: string;
  reference: string;
  amount: number;
}

const BANCOS_SAGRISA = [
  'Banco Agrícola, S.A.',
  'Banco Cuscatlán',
  'BAC Credomatic',
  'Banco Industrial',
  'Banrural',
  'Banco Promerica',
  'Banco Davivienda'
];

const MARCAS_TARJETA = ['Visa', 'Mastercard', 'American Express'];

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('No fue posible leer el comprobante.'));
    reader.readAsDataURL(file);
  });
}

function captureCurrentGps(timeoutMs = 3000): Promise<{ latitude?: string; longitude?: string }> {
  return new Promise(resolve => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      resolve({});
      return;
    }
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve({});
      }
    }, timeoutMs);

    navigator.geolocation.getCurrentPosition(
      pos => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        const lat = pos.coords?.latitude;
        const lon = pos.coords?.longitude;
        resolve({
          latitude: typeof lat === 'number' && Number.isFinite(lat) ? lat.toFixed(6) : undefined,
          longitude: typeof lon === 'number' && Number.isFinite(lon) ? lon.toFixed(6) : undefined
        });
      },
      () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve({});
      },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60000 }
    );
  });
}

export default function RegistroCobrosPage() {
  const navigate = useNavigate();
  const sellerSignatureRef = useRef<SignatureCanvas>(null);
  const clientSignatureRef = useRef<SignatureCanvas>(null);

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [loading, setLoading] = useState(false);
  const [loadingCustomerId, setLoadingCustomerId] = useState<string | null>(null);
  const [customers, setCustomers] = useState<CustomerAccount[]>([]);
  const [customerSearch, setCustomerSearch] = useState('');
  const [invoices, setInvoices] = useState<PendingInvoice[]>([]);
  const [invoicesMeta, setInvoicesMeta] = useState<{ fromCache: boolean; updatedAt: number } | null>(null);
  const [cachedSummary, setCachedSummary] = useState<Record<string, { count: number; updatedAt: number }>>({});
  const [queuedOfflineReceipt, setQueuedOfflineReceipt] = useState(false);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerAccount | null>(null);

  // Mapa de abonos por factura (invoice.id -> monto a abonar)
  const [invoiceAllocations, setInvoiceAllocations] = useState<Record<string, number>>({});

  // Líneas de pago (soporta pagos simples o mixtos: Efectivo, Tarjeta, Cheque, Transferencia)
  const [paymentLines, setPaymentLines] = useState<PaymentLine[]>([]);
  const [draftPayment, setDraftPayment] = useState<{
    method: MetodoCobro;
    bank: string;
    cardBrand: string;
    reference: string;
    amount: number;
  }>({
    method: 'transferencia',
    bank: BANCOS_SAGRISA[0],
    cardBrand: MARCAS_TARJETA[0],
    reference: '',
    amount: 0
  });

  const [alternateEmail, setAlternateEmail] = useState('');
  const [observations, setObservations] = useState('');
  const [clientNotPresent, setClientNotPresent] = useState(false);
  const [receiptDraftId, setReceiptDraftId] = useState<string>(() => crypto.randomUUID());
  const [assignedCorrelative, setAssignedCorrelative] = useState<string>('');
  const [assignedMontoLetras, setAssignedMontoLetras] = useState<string>('');
  const uncertainDraftRef = useRef<{ id: string; customerId: string } | null>(null);

  const displayCorrelative = assignedCorrelative || 'Asignación automática';

  useEffect(() => {
    customerService
      .getCustomersList()
      .then(setCustomers)
      .catch(() => setError('No fue posible cargar los clientes asignados.'));
    cobrosService
      .getCachedPendingInvoicesSummary()
      .then(setCachedSummary)
      .catch(() => {});
  }, []);

  const formatUpdatedAt = (timestamp: number) =>
    new Date(timestamp).toLocaleString('es-SV', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

  const selectCustomer = async (customer: CustomerAccount) => {
    if (loading || loadingCustomerId) return;
    setLoading(true);
    setLoadingCustomerId(customer.customerId);
    setError('');
    try {
      let nextDraftId: string = crypto.randomUUID();
      if (uncertainDraftRef.current) {
        const prevUncertain = uncertainDraftRef.current;
        if (navigator.onLine) {
          const persisted = await cobrosService.getPaymentById(prevUncertain.id).catch(() => null);
          if (!persisted && prevUncertain.customerId === customer.customerId) {
            nextDraftId = prevUncertain.id;
          } else {
            uncertainDraftRef.current = null;
          }
        } else if (prevUncertain.customerId === customer.customerId) {
          nextDraftId = prevUncertain.id;
        }
      }

      setSelectedCustomer(customer);
      setReceiptDraftId(nextDraftId);
      setAssignedCorrelative('');
      setAssignedMontoLetras('');
      setQueuedOfflineReceipt(false);
      const { items: pending, fromCache, updatedAt } = await cobrosService.getPendingInvoicesWithMeta(customer.customerId);
      setInvoices(pending);
      setInvoicesMeta({ fromCache, updatedAt });
      setCachedSummary(prev => ({
        ...prev,
        [customer.customerId.trim().toUpperCase()]: { count: pending.length, updatedAt },
      }));

      // Si hay al menos una factura, preseleccionar la primera con su saldo completo
      if (pending.length > 0) {
        setInvoiceAllocations({ [pending[0].id]: pending[0].balance });
        setDraftPayment(prev => ({ ...prev, amount: pending[0].balance }));
      } else {
        setInvoiceAllocations({});
      }
      setPaymentLines([]);
      setStep(2);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'No fue posible cargar las facturas pendientes.');
    } finally {
      setLoading(false);
      setLoadingCustomerId(null);
    }
  };

  // Facturas seleccionadas con su trayectoria (Saldo Inicial, Monto Abonado, Saldo Final)
  const selectedInvoiceTrajectories = useMemo(() => {
    return invoices
      .filter(inv => (invoiceAllocations[inv.id] ?? 0) > 0)
      .map(inv => {
        const abono = Math.min(inv.balance, Math.max(0, Number(invoiceAllocations[inv.id] ?? 0)));
        const saldoFinal = Math.max(0, Number((inv.balance - abono).toFixed(2)));
        return {
          invoice: inv,
          saldoInicial: inv.balance,
          montoAbonado: abono,
          saldoFinal
        };
      });
  }, [invoices, invoiceAllocations]);

  const totalToCollect = useMemo(
    () => selectedInvoiceTrajectories.reduce((acc, item) => acc + item.montoAbonado, 0),
    [selectedInvoiceTrajectories]
  );

  const totalPaymentLines = useMemo(
    () => paymentLines.reduce((acc, l) => acc + l.amount, 0),
    [paymentLines]
  );

  const toggleInvoiceSelection = (inv: PendingInvoice) => {
    setInvoiceAllocations(prev => {
      const next = { ...prev };
      if (next[inv.id] && next[inv.id] > 0) {
        delete next[inv.id];
      } else {
        next[inv.id] = inv.balance;
      }
      return next;
    });
  };

  const updateInvoiceAllocation = (inv: PendingInvoice, rawAmount: number) => {
    const clamped = Number.isNaN(rawAmount) ? 0 : Math.min(inv.balance, Math.max(0, rawAmount));
    setInvoiceAllocations(prev => ({
      ...prev,
      [inv.id]: clamped
    }));
  };

  const continueToPaymentStep = () => {
    if (selectedInvoiceTrajectories.length === 0 || totalToCollect <= 0) {
      setError(`Seleccione al menos una factura e ingrese un monto a abonar mayor a ${currencySymbol}0.00.`);
      return;
    }
    const overAllocated = selectedInvoiceTrajectories.find(t => t.montoAbonado > t.saldoInicial + 0.001);
    if (overAllocated) {
      setError(`El abono de la factura ${overAllocated.invoice.number} no puede superar su saldo (${currencySymbol}${overAllocated.saldoInicial.toFixed(2)}).`);
      return;
    }
    setError('');
    if (paymentLines.length === 0) {
      setDraftPayment(prev => ({ ...prev, amount: Number(totalToCollect.toFixed(2)) }));
    }
    setStep(3);
  };

  const addPaymentLine = () => {
    if (draftPayment.amount <= 0) {
      setError(`Ingrese un monto mayor a ${currencySymbol}0.00 para agregar el medio de pago.`);
      return;
    }
    if (draftPayment.method !== 'efectivo' && !draftPayment.reference.trim()) {
      setError(
        draftPayment.method === 'cheque'
          ? 'Ingrese el número de cheque antes de agregar esta línea de pago.'
          : 'Ingrese el número de referencia o voucher antes de agregar esta línea de pago.'
      );
      return;
    }
    setError('');
    const newLine: PaymentLine = {
      id: `pay-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      method: draftPayment.method,
      bank: draftPayment.method === 'efectivo' ? 'Caja / Efectivo' : draftPayment.bank,
      cardBrand: draftPayment.method === 'tarjeta' ? draftPayment.cardBrand : '',
      reference: draftPayment.reference.trim() || (draftPayment.method === 'efectivo' ? 'EFECTIVO' : ''),
      amount: Number(draftPayment.amount.toFixed(2))
    };
    const nextLines = [...paymentLines, newLine];
    setPaymentLines(nextLines);
    const nextSum = nextLines.reduce((acc, l) => acc + l.amount, 0);
    const remaining = Math.max(0, Number((totalToCollect - nextSum).toFixed(2)));
    setDraftPayment(prev => ({
      ...prev,
      reference: '',
      amount: remaining
    }));
  };

  const removePaymentLine = (id: string) => {
    const nextLines = paymentLines.filter(l => l.id !== id);
    setPaymentLines(nextLines);
    const nextSum = nextLines.reduce((acc, l) => acc + l.amount, 0);
    setDraftPayment(prev => ({
      ...prev,
      amount: Math.max(0, Number((totalToCollect - nextSum).toFixed(2)))
    }));
  };

  const currencySymbol = getCurrencySymbol(selectedCustomer?.customerId);
  const currencyNamePlural = getCurrencyNamePlural(selectedCustomer?.customerId);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (loading || !selectedCustomer || selectedInvoiceTrajectories.length === 0) return;

    // Si el vendedor no presionó "+ Agregar medio de pago", usamos el monto real escrito en pantalla
    const draftAmount = Number.isFinite(draftPayment.amount) ? Number(draftPayment.amount.toFixed(2)) : 0;
    const effectivePayments: PaymentLine[] =
      paymentLines.length > 0
        ? paymentLines
        : [
            {
              id: 'pay-default',
              method: draftPayment.method,
              bank: draftPayment.method === 'efectivo' ? 'Caja / Efectivo' : draftPayment.bank,
              cardBrand: draftPayment.method === 'tarjeta' ? draftPayment.cardBrand : '',
              reference: draftPayment.reference.trim() || (draftPayment.method === 'efectivo' ? 'EFECTIVO' : ''),
              amount: draftAmount
            }
          ];

    const missingRef = effectivePayments.find(p => p.method !== 'efectivo' && !p.reference.trim());
    if (missingRef) {
      setError(
        missingRef.method === 'cheque'
          ? 'El número de cheque es obligatorio para emitir el recibo.'
          : 'El número de referencia o voucher es obligatorio para transferencias y tarjetas.'
      );
      return;
    }

    const sumPayments = Number(effectivePayments.reduce((acc, p) => acc + p.amount, 0).toFixed(2));
    const targetTotal = Number(totalToCollect.toFixed(2));
    if (Math.abs(sumPayments - targetTotal) > 0.02) {
      setError(`La suma de los medios de pago (${currencySymbol}${sumPayments.toFixed(2)}) debe coincidir con el total a abonar (${currencySymbol}${targetTotal.toFixed(2)}).`);
      return;
    }

    const sellerSig =
      sellerSignatureRef.current && !sellerSignatureRef.current.isEmpty()
        ? sellerSignatureRef.current.toDataURL()
        : undefined;
    if (!sellerSig) {
      setError('La firma del vendedor responsable es obligatoria para emitir el recibo.');
      return;
    }

    setLoading(true);
    setError('');

    try {
      if (uncertainDraftRef.current?.id === receiptDraftId && navigator.onLine) {
        const alreadySaved = await cobrosService.getPaymentById(receiptDraftId).catch(() => null);
        if (alreadySaved) {
          uncertainDraftRef.current = null;
          setAssignedCorrelative(alreadySaved.correlativo || 'ASIGNADO');
          setAssignedMontoLetras(alreadySaved.montoLetras || '');
          setQueuedOfflineReceipt(false);
          if (paymentLines.length === 0) {
            setPaymentLines(effectivePayments);
          }
          setStep(4);
          return;
        }
      }

      const [receiptBase64, gps] = await Promise.all([
        receiptFile ? fileToDataUrl(receiptFile) : Promise.resolve(undefined),
        captureCurrentGps()
      ]);

      const clientSig =
        !clientNotPresent && clientSignatureRef.current && !clientSignatureRef.current.isEmpty()
          ? clientSignatureRef.current.toDataURL()
          : undefined;

      const primaryMethod =
        effectivePayments[0].method === 'tarjeta' ? 'transferencia' : effectivePayments[0].method;

      uncertainDraftRef.current = { id: receiptDraftId, customerId: selectedCustomer.customerId };

      const created = await cobrosService.registerPayment({
        id: receiptDraftId,
        codCliente: selectedCustomer.customerId,
        invoiceId: selectedInvoiceTrajectories[0].invoice.id,
        invoiceNumber: selectedInvoiceTrajectories[0].invoice.number,
        customerName: selectedCustomer.name,
        amount: targetTotal,
        paymentMethod: primaryMethod,
        reference: effectivePayments[0].reference || '',
        receiptFileName: receiptFile?.name,
        receiptContentBase64: receiptBase64,
        signatureDataUrl: clientSig,
        sellerSignatureDataUrl: sellerSig,
        latitude: gps.latitude,
        longitude: gps.longitude,
        observaciones: observations.trim() || undefined,
        correo: alternateEmail.trim() || undefined,
        facturas: selectedInvoiceTrajectories.map(traj => ({
          facturaId: traj.invoice.id,
          numFactura: traj.invoice.number,
          montoAbono: traj.montoAbonado
        })),
        pagos: effectivePayments.map(p => ({
          tipo: p.method,
          banco: p.method === 'efectivo' ? undefined : p.bank,
          marcaTarjeta: p.method === 'tarjeta' ? p.cardBrand : undefined,
          referencia: p.reference || undefined,
          monto: p.amount
        }))
      });

      uncertainDraftRef.current = null;
      setAssignedCorrelative(created.correlativo || (created.queuedOffline ? 'PENDIENTE-SYNC' : 'ASIGNADO'));
      setAssignedMontoLetras(created.montoLetras || '');
      setQueuedOfflineReceipt(Boolean(created.queuedOffline));
      if (paymentLines.length === 0) {
        setPaymentLines(effectivePayments);
      }
      if (created.queuedOffline) {
        void cobrosService.getCachedPendingInvoicesSummary().then(setCachedSummary).catch(() => {});
      }
      setStep(4);
    } catch (caught) {
      const status = typeof caught === 'object' && caught !== null && 'status' in caught ? (caught as { status?: number }).status : undefined;
      if (status === 400 || status === 403 || status === 404 || status === 422) {
        uncertainDraftRef.current = null;
      }
      setError(caught instanceof Error ? caught.message : 'No fue posible registrar el cobro.');
    } finally {
      setLoading(false);
    }
  };

  const filteredCustomers = customers.filter(
    c =>
      c.name.toLowerCase().includes(customerSearch.toLowerCase()) ||
      c.customerId.toLowerCase().includes(customerSearch.toLowerCase())
  );

  return (
    <div className="w-full min-w-0 min-h-full overflow-x-clip bg-white dark:bg-slate-950 md:bg-transparent pb-24 md:pb-10">
      <div className="mx-auto w-full min-w-0 max-w-5xl px-4 pb-4 md:px-8 md:pb-8">
        <div className="sticky top-0 z-30 bg-white dark:bg-slate-950 md:bg-surface-soft border-b border-surface-border/60 dark:border-slate-800/60 pt-4 pb-3 mb-3">
          <header className="flex min-w-0 items-center justify-between gap-2 sm:gap-4">
            <div className="flex min-w-0 items-center gap-3 sm:gap-4">
              <button
                type="button"
                onClick={() => (step > 1 && step < 4 ? setStep((step - 1) as 1 | 2 | 3) : navigate(-1))}
                className="min-h-11 min-w-11 shrink-0 rounded-2xl border border-surface-border dark:border-slate-800 text-ink-muted hover:text-brand-blue"
                aria-label="Volver"
              >
                <ArrowLeft size={20} className="mx-auto" />
              </button>
              <div className="min-w-0">
                <h1 className="truncate text-xl font-black tracking-tight text-slate-800 dark:text-white">
                  Registrar cobro
                </h1>
                <p className="truncate text-[11px] font-black uppercase tracking-widest text-[#00A9F4]">
                  {step === 4 ? 'Recibo Provisional Emitido' : `Paso ${step} de 3 · ${displayCorrelative}`}
                </p>
              </div>
            </div>
            {assignedCorrelative && (
              <span className="shrink-0 whitespace-nowrap rounded-xl bg-[#00A9F4]/10 border border-[#00A9F4]/30 px-2.5 py-1.5 text-[11px] sm:px-3 sm:text-xs font-black text-[#00A9F4]">
                {assignedCorrelative}
              </span>
            )}
          </header>

          {step === 1 && (
            <div className="mt-4">
              <h2 id="customer-title" className="mb-3 text-sm font-black uppercase tracking-widest text-slate-800 dark:text-white">
                1. Seleccione el cliente
              </h2>
              <div className="flex items-center gap-3 rounded-2xl border border-surface-border dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 shadow-sm">
                <Search size={18} className="text-slate-400 shrink-0" />
                <input
                  value={customerSearch}
                  onChange={e => setCustomerSearch(e.target.value)}
                  className="w-full outline-none bg-transparent text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 font-bold text-sm"
                  placeholder="Buscar cliente por código o nombre..."
                  aria-label="Buscar cliente"
                />
              </div>
            </div>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="mb-6 flex items-start gap-3 rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/60 px-4 py-3 text-sm font-semibold text-amber-900 dark:text-amber-300"
          >
            <AlertCircle size={18} className="mt-0.5 shrink-0" />
            {error}
          </div>
        )}

        {/* PASO 1: SELECCIONAR CLIENTE */}
        {step === 1 && (
          <section aria-labelledby="customer-title">
            <div className="grid grid-cols-1 min-w-0 gap-3">
              {filteredCustomers.map(customer => {
                const customerCurrency = getCurrencySymbol(customer.customerId);
                const cached = cachedSummary[customer.customerId.trim().toUpperCase()];
                const isSelectingThis = loadingCustomerId === customer.customerId;
                return (
                  <button
                    key={customer.customerId}
                    type="button"
                    disabled={Boolean(loadingCustomerId)}
                    onClick={() => void selectCustomer(customer)}
                    className={`flex w-full min-w-0 min-h-20 items-center justify-between gap-3 rounded-3xl border bg-white dark:bg-slate-900 p-4 sm:p-5 text-left shadow-sm transition-all ${
                      isSelectingThis
                        ? 'border-[#00A9F4] ring-2 ring-[#00A9F4]/20'
                        : 'border-surface-border dark:border-slate-800 hover:border-brand-blue/40 disabled:opacity-60'
                    }`}
                  >
                    <span className="flex items-center gap-4 min-w-0">
                      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-slate-50 dark:bg-slate-800 text-[#00A9F4]">
                        {isSelectingThis ? <Loader2 size={20} className="animate-spin" /> : <User size={20} />}
                      </span>
                      <span className="min-w-0">
                        <strong className="block truncate text-sm font-black text-slate-800 dark:text-white">
                          {customer.name}
                        </strong>
                        <small className="block text-xs font-bold text-[#00A9F4] uppercase">
                          {isSelectingThis
                            ? 'Cargando facturas pendientes…'
                            : `${customer.customerId} · Deuda Total: ${customerCurrency}${customer.totalDebt.toLocaleString('en-US', { minimumFractionDigits: 2 })}`}
                        </small>
                        {cached && !isSelectingThis && (
                          <span className="mt-1 inline-flex items-center gap-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                            <Clock size={11} aria-hidden="true" />
                            Disponible offline ({cached.count} fact.) · act. {formatUpdatedAt(cached.updatedAt)}
                          </span>
                        )}
                      </span>
                    </span>
                    {isSelectingThis
                      ? <Loader2 size={18} className="shrink-0 animate-spin text-[#00A9F4]" />
                      : <ArrowLeft size={18} className="shrink-0 rotate-180 text-slate-400" />}
                  </button>
                );
              })}
            </div>
            {loading && <Loader2 className="mx-auto mt-6 animate-spin text-brand-blue" />}
          </section>
        )}

        {/* PASO 2: ASOCIAR FACTURAS Y TRAYECTORIA DE SALDOS */}
        {step === 2 && (
          <section aria-labelledby="invoice-title" className="space-y-5">
            <div className="rounded-3xl bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <span className="text-[10px] font-black uppercase tracking-widest text-[#00A9F4]">
                  Cliente Seleccionado ({selectedCustomer?.customerId})
                </span>
                <h2 id="invoice-title" className="text-base font-black text-slate-800 dark:text-white">
                  {selectedCustomer?.name}
                </h2>
              </div>
              <div className="text-left sm:text-right">
                <span className="text-[10px] font-bold uppercase text-slate-400 block">
                  Total a Abonar ({selectedInvoiceTrajectories.length} facturas)
                </span>
                <strong className="text-xl font-black text-[#00A9F4]">
                  {currencySymbol}{totalToCollect.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </strong>
              </div>
            </div>

            {invoicesMeta && (
              <div
                role="status"
                className={`flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-xs font-semibold ${
                  invoicesMeta.fromCache
                    ? 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                }`}
              >
                {invoicesMeta.fromCache ? (
                  <WifiOff size={16} className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                ) : (
                  <Clock size={16} className="mt-0.5 shrink-0 text-[#00A9F4]" aria-hidden="true" />
                )}
                <span>
                  {invoicesMeta.fromCache
                    ? `Facturas cargadas desde copia local (actualizadas el ${formatUpdatedAt(invoicesMeta.updatedAt)}). Puede registrar el cobro en cola offline; el saldo final se validará con SAGRISA al sincronizar.`
                    : `Facturas actualizadas el ${formatUpdatedAt(invoicesMeta.updatedAt)} y guardadas localmente para cobro offline.`}
                </span>
              </div>
            )}

            <div className="overflow-hidden rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
              <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-200">
                  2. Asociar Facturas y Trayectoria de Saldos (Saldo Inicial ➔ Abono ➔ Saldo Final)
                </span>
              </div>
              {/* Vista móvil en tarjetas (< md) sin desborde horizontal */}
              <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
                {invoices.length === 0 ? (
                  <p className="px-4 py-8 text-center text-sm font-semibold text-slate-400">
                    Este cliente no tiene facturas pendientes de cobro.
                  </p>
                ) : (
                  invoices.map(invoice => {
                    const allocated = invoiceAllocations[invoice.id] ?? 0;
                    const isChecked = allocated > 0;
                    const saldoFinal = Math.max(0, Number((invoice.balance - allocated).toFixed(2)));
                    return (
                      <div key={invoice.id} className={`p-4 space-y-3 ${isChecked ? 'bg-blue-50/40 dark:bg-sky-950/20' : ''}`}>
                        <div className="flex items-center justify-between gap-2">
                          <label className="flex items-center gap-2.5 cursor-pointer min-w-0">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleInvoiceSelection(invoice)}
                              aria-label={`Seleccionar factura ${invoice.number}`}
                              className="h-4 w-4 accent-[#00A9F4] cursor-pointer shrink-0"
                            />
                            <span className="font-black text-sm text-slate-800 dark:text-white truncate">{invoice.number}</span>
                          </label>
                          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 shrink-0">{invoice.date}</span>
                        </div>
                        <div className="grid grid-cols-3 gap-2 items-center text-xs">
                          <div>
                            <span className="block text-[9px] font-bold uppercase text-slate-400">Saldo Inicial</span>
                            <span className="font-bold text-red-600 dark:text-red-400">
                              {currencySymbol}{invoice.balance.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                            </span>
                          </div>
                          <div>
                            <span className="block text-[9px] font-bold uppercase text-slate-400 mb-0.5">Abono ({currencySymbol})</span>
                            <input
                              type="number"
                              min="0"
                              max={invoice.balance}
                              step="0.01"
                              aria-label={`Monto a abonar en factura ${invoice.number}`}
                              value={allocated}
                              onChange={e => updateInvoiceAllocation(invoice, parseFloat(e.target.value))}
                              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-right text-xs font-black text-slate-800 dark:text-slate-100 focus:border-[#00A9F4] outline-none"
                            />
                          </div>
                          <div className="text-right">
                            <span className="block text-[9px] font-bold uppercase text-slate-400">Saldo Final</span>
                            <span className="font-black text-emerald-600 dark:text-emerald-400">
                              {currencySymbol}{saldoFinal.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full min-w-[660px] border-collapse text-left text-sm">
                  <thead className="bg-slate-50/60 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <tr>
                      <th scope="col" className="px-4 py-3 text-center">Abonar</th>
                      <th scope="col" className="px-4 py-3">Nº Factura</th>
                      <th scope="col" className="px-4 py-3">Fecha</th>
                      <th scope="col" className="px-4 py-3 text-right">Saldo Inicial</th>
                      <th scope="col" className="px-4 py-3 text-right">Monto a Abonar ({currencySymbol})</th>
                      <th scope="col" className="px-4 py-3 text-right">Saldo Final</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {invoices.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-sm font-semibold text-slate-400">
                          Este cliente no tiene facturas pendientes de cobro.
                        </td>
                      </tr>
                    ) : (
                      invoices.map(invoice => {
                        const allocated = invoiceAllocations[invoice.id] ?? 0;
                        const isChecked = allocated > 0;
                        const saldoFinal = Math.max(0, Number((invoice.balance - allocated).toFixed(2)));
                        return (
                          <tr
                            key={invoice.id}
                            className={isChecked ? 'bg-blue-50/40 dark:bg-sky-950/20' : ''}
                          >
                            <td className="px-4 py-3 text-center">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => toggleInvoiceSelection(invoice)}
                                aria-label={`Seleccionar factura ${invoice.number}`}
                                className="h-4 w-4 accent-[#00A9F4] cursor-pointer"
                              />
                            </td>
                            <td className="px-4 py-3 font-black text-slate-800 dark:text-white">
                              {invoice.number}
                            </td>
                            <td className="px-4 py-3 text-xs font-semibold text-slate-500 dark:text-slate-400">
                              {invoice.date}
                            </td>
                            <td className="px-4 py-3 text-right font-bold text-red-600 dark:text-red-400">
                              {currencySymbol}{invoice.balance.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <input
                                type="number"
                                min="0"
                                max={invoice.balance}
                                step="0.01"
                                aria-label={`Monto a abonar en factura ${invoice.number}`}
                                value={allocated}
                                onChange={e => updateInvoiceAllocation(invoice, parseFloat(e.target.value))}
                                className="w-28 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-right text-xs font-black text-slate-800 dark:text-slate-100 focus:border-[#00A9F4] outline-none"
                              />
                            </td>
                            <td className="px-4 py-3 text-right font-black text-emerald-600 dark:text-emerald-400">
                              {currencySymbol}{saldoFinal.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <button
              type="button"
              onClick={continueToPaymentStep}
              disabled={selectedInvoiceTrajectories.length === 0 || totalToCollect <= 0}
              className="w-full py-4 rounded-2xl bg-[#00A9F4] text-white font-black text-xs uppercase tracking-widest shadow-lg disabled:opacity-40 hover:opacity-95 transition-all"
            >
              Continuar a Métodos de Pago y Firmas ({currencySymbol}{totalToCollect.toFixed(2)})
            </button>
          </section>
        )}

        {/* PASO 3: TIPOS DE PAGO (EFECTIVO, TARJETA, CHEQUE, TRANSFERENCIA), CORREO Y FIRMAS */}
        {step === 3 && (
          <form onSubmit={submit} noValidate className="space-y-6">
            <Card padding="lg">
              {/* Resumen de Trayectoria de Facturas a Abonar */}
              {invoicesMeta?.fromCache && (
                <div
                  role="status"
                  className="mb-4 flex items-center gap-2 rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 px-3.5 py-2.5 text-xs font-semibold text-amber-900 dark:text-amber-200"
                >
                  <WifiOff size={14} className="shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                  <span>
                    Cobro en modo offline (saldos guardados el {formatUpdatedAt(invoicesMeta.updatedAt)}). Quedará en cola hasta recuperar conexión.
                  </span>
                </div>
              )}
              <div className="mb-6 rounded-2xl bg-slate-50 dark:bg-slate-800/70 p-4 border border-slate-200/70 dark:border-slate-700">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[10px] font-black uppercase tracking-widest text-[#00A9F4]">
                    Recibo ({displayCorrelative}) · Facturas Asociadas ({selectedInvoiceTrajectories.length})
                  </span>
                  <strong className="text-base font-black text-slate-800 dark:text-white">
                    Total Recibo: {currencySymbol}{totalToCollect.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </strong>
                </div>
                <div className="divide-y divide-slate-200/60 dark:divide-slate-700 text-xs">
                  {selectedInvoiceTrajectories.map(t => (
                    <div key={t.invoice.id} className="py-1.5 flex flex-wrap items-center justify-between gap-2">
                      <span className="font-black text-slate-800 dark:text-white">{t.invoice.number}</span>
                      <span className="text-slate-500 dark:text-slate-300">
                        Saldo Inicial: <strong>{currencySymbol}{t.saldoInicial.toFixed(2)}</strong> ➔ Abono:{' '}
                        <strong className="text-[#00A9F4]">{currencySymbol}{t.montoAbonado.toFixed(2)}</strong> ➔ Saldo Final:{' '}
                        <strong className="text-emerald-600 dark:text-emerald-400">{currencySymbol}{t.saldoFinal.toFixed(2)}</strong>
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Selección de Tipo de Pago: Efectivo, Tarjeta, Cheque, Transferencia */}
              <fieldset className="mb-5">
                <legend className="mb-3 text-xs font-black uppercase tracking-widest text-slate-700 dark:text-slate-200">
                  Seleccione el Tipo de Pago (Permite pagos simples o combinados)
                </legend>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {(
                    [
                      { id: 'efectivo', label: 'Efectivo', icon: Wallet },
                      { id: 'tarjeta', label: 'Tarjeta', icon: CreditCard },
                      { id: 'cheque', label: 'Cheque', icon: Receipt },
                      { id: 'transferencia', label: 'Transferencia', icon: Landmark }
                    ] as const
                  ).map(method => (
                    <button
                      key={method.id}
                      type="button"
                      onClick={() => setDraftPayment(prev => ({ ...prev, method: method.id }))}
                      className={`min-h-16 rounded-2xl border text-xs font-black transition-all ${
                        draftPayment.method === method.id
                          ? 'border-[#00A9F4] bg-[#00A9F4] text-white shadow-md'
                          : 'border-surface-border dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <method.icon aria-hidden="true" size={18} className="mx-auto mb-1" />
                      {method.label}
                    </button>
                  ))}
                </div>
              </fieldset>

              {/* Campos dinámicos según Tipo de Pago */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
                <label className="block text-xs font-black uppercase tracking-widest text-slate-500 dark:text-slate-400">
                  Monto del Pago ({currencySymbol})
                  <input
                    min={paymentLines.length > 0 ? '0' : '0.01'}
                    step="0.01"
                    type="number"
                    value={draftPayment.amount}
                    onChange={e => setDraftPayment({ ...draftPayment, amount: Number(e.target.value) })}
                    className="mt-1.5 min-h-12 w-full rounded-2xl border border-surface-border dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 px-4 text-base font-black outline-none focus:border-[#00A9F4]"
                  />
                </label>

                {draftPayment.method !== 'efectivo' && (
                  <label className="block text-xs font-black uppercase tracking-widest text-slate-500 dark:text-slate-400">
                    <span className="flex items-center gap-1"><Building2 size={13} /> Banco</span>
                    <select
                      value={draftPayment.bank}
                      onChange={e => setDraftPayment({ ...draftPayment, bank: e.target.value })}
                      className="mt-1.5 min-h-12 w-full rounded-2xl border border-surface-border dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 px-3 text-xs font-bold outline-none focus:border-[#00A9F4]"
                    >
                      {BANCOS_SAGRISA.map(b => (
                        <option key={b} value={b}>{b}</option>
                      ))}
                    </select>
                  </label>
                )}

                {draftPayment.method === 'tarjeta' && (
                  <label className="block text-xs font-black uppercase tracking-widest text-slate-500 dark:text-slate-400">
                    Marca de Tarjeta
                    <select
                      value={draftPayment.cardBrand}
                      onChange={e => setDraftPayment({ ...draftPayment, cardBrand: e.target.value })}
                      className="mt-1.5 min-h-12 w-full rounded-2xl border border-surface-border dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 px-3 text-xs font-bold outline-none focus:border-[#00A9F4]"
                    >
                      {MARCAS_TARJETA.map(m => (
                        <option key={m} value={m}>{m}</option>
                      ))}
                    </select>
                  </label>
                )}

                <label className="block text-xs font-black uppercase tracking-widest text-slate-500 dark:text-slate-400">
                  {draftPayment.method === 'cheque' ? 'Nº de Cheque' : 'Nº Referencia / Voucher'}
                  <input
                    value={draftPayment.reference}
                    onChange={e => setDraftPayment({ ...draftPayment, reference: e.target.value })}
                    className="mt-1.5 min-h-12 w-full rounded-2xl border border-surface-border dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 px-4 text-xs font-bold outline-none focus:border-[#00A9F4]"
                    placeholder={draftPayment.method === 'cheque' ? 'Ej: CHK-004921' : 'Ej: AUTH-982341'}
                  />
                </label>
              </div>

              <div className="mb-6 flex justify-end">
                <button
                  type="button"
                  onClick={addPaymentLine}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-[#00A9F4] hover:text-white text-slate-700 dark:text-slate-200 px-4 py-2 text-xs font-black uppercase tracking-wider transition-colors"
                >
                  <Plus size={14} /> Agregar desglose de pago (Pago Mixto)
                </button>
              </div>

              {/* Tabla de Pagos Agregados (cuando es pago mixto) */}
              {paymentLines.length > 0 && (
                <div className="mb-6 overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700">
                  {/* Vista móvil en tarjetas (< md) sin desborde horizontal */}
              <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
                {invoices.length === 0 ? (
                  <p className="px-4 py-8 text-center text-sm font-semibold text-slate-400">
                    Este cliente no tiene facturas pendientes de cobro.
                  </p>
                ) : (
                  invoices.map(invoice => {
                    const allocated = invoiceAllocations[invoice.id] ?? 0;
                    const isChecked = allocated > 0;
                    const saldoFinal = Math.max(0, Number((invoice.balance - allocated).toFixed(2)));
                    return (
                      <div key={invoice.id} className={`p-4 space-y-3 ${isChecked ? 'bg-blue-50/40 dark:bg-sky-950/20' : ''}`}>
                        <div className="flex items-center justify-between gap-2">
                          <label className="flex items-center gap-2.5 cursor-pointer min-w-0">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleInvoiceSelection(invoice)}
                              aria-label={`Seleccionar factura ${invoice.number}`}
                              className="h-4 w-4 accent-[#00A9F4] cursor-pointer shrink-0"
                            />
                            <span className="font-black text-sm text-slate-800 dark:text-white truncate">{invoice.number}</span>
                          </label>
                          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 shrink-0">{invoice.date}</span>
                        </div>
                        <div className="grid grid-cols-3 gap-2 items-center text-xs">
                          <div>
                            <span className="block text-[9px] font-bold uppercase text-slate-400">Saldo Inicial</span>
                            <span className="font-bold text-red-600 dark:text-red-400">
                              {currencySymbol}{invoice.balance.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                            </span>
                          </div>
                          <div>
                            <span className="block text-[9px] font-bold uppercase text-slate-400 mb-0.5">Abono ({currencySymbol})</span>
                            <input
                              type="number"
                              min="0"
                              max={invoice.balance}
                              step="0.01"
                              aria-label={`Monto a abonar en factura ${invoice.number}`}
                              value={allocated}
                              onChange={e => updateInvoiceAllocation(invoice, parseFloat(e.target.value))}
                              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-right text-xs font-black text-slate-800 dark:text-slate-100 focus:border-[#00A9F4] outline-none"
                            />
                          </div>
                          <div className="text-right">
                            <span className="block text-[9px] font-bold uppercase text-slate-400">Saldo Final</span>
                            <span className="font-black text-emerald-600 dark:text-emerald-400">
                              {currencySymbol}{saldoFinal.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="hidden md:block overflow-x-auto">
                    <table className="w-full min-w-[520px] text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800 font-black uppercase text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="px-3 py-2">Método</th>
                        <th className="px-3 py-2">Banco / Tarjeta</th>
                        <th className="px-3 py-2">Referencia</th>
                        <th className="px-3 py-2 text-right">Monto</th>
                        <th className="px-3 py-2 text-center">Quitar</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {paymentLines.map(line => (
                        <tr key={line.id}>
                          <td className="px-3 py-2 font-black uppercase text-[#00A9F4]">{line.method}</td>
                          <td className="px-3 py-2 font-semibold text-slate-700 dark:text-slate-200">
                            {line.bank} {line.cardBrand ? `(${line.cardBrand})` : ''}
                          </td>
                          <td className="px-3 py-2 text-slate-500">{line.reference}</td>
                          <td className="px-3 py-2 text-right font-black text-slate-800 dark:text-white">
                            {currencySymbol}{line.amount.toFixed(2)}
                          </td>
                          <td className="px-3 py-2 text-center">
                            <button
                              type="button"
                              onClick={() => removePaymentLine(line.id)}
                              className="text-red-500 hover:text-red-700"
                              aria-label="Eliminar línea de pago"
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-slate-50 dark:bg-slate-800/80 border-t border-slate-200 dark:border-slate-700 font-black">
                      <tr>
                        <td colSpan={3} className="px-3 py-2 text-right text-slate-600 dark:text-slate-300">
                          Total Desglosado:
                        </td>
                        <td className="px-3 py-2 text-right text-[#00A9F4]">
                          {currencySymbol}{totalPaymentLines.toFixed(2)}
                        </td>
                        <td />
                      </tr>
                    </tfoot>
                  </table>
                  </div>
                </div>
              )}

              {/* Correo Alternativo de Comprobante y Observaciones */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
                <label className="block text-xs font-black uppercase tracking-widest text-slate-500 dark:text-slate-400">
                  <span className="flex items-center gap-1.5">
                    <Mail size={14} className="text-[#00A9F4]" /> Correo de Comprobante (Opcional)
                  </span>
                  <input
                    type="email"
                    value={alternateEmail}
                    onChange={e => setAlternateEmail(e.target.value)}
                    placeholder="Enviar recibo a correo adicional..."
                    className="mt-1.5 min-h-12 w-full rounded-2xl border border-surface-border dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 px-4 text-xs font-bold outline-none focus:border-[#00A9F4]"
                  />
                  <span className="mt-1 block text-[10px] font-medium normal-case text-slate-400">
                    Para envío de comprobante a un correo no registrado en la ficha del cliente.
                  </span>
                </label>

                <label className="block text-xs font-black uppercase tracking-widest text-slate-500 dark:text-slate-400">
                  Observaciones del Cobro
                  <input
                    type="text"
                    value={observations}
                    onChange={e => setObservations(e.target.value)}
                    placeholder="Notas u observaciones del recibo..."
                    className="mt-1.5 min-h-12 w-full rounded-2xl border border-surface-border dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 px-4 text-xs font-bold outline-none focus:border-[#00A9F4]"
                  />
                </label>
              </div>

              {/* Comprobante Adjunto */}
              <label className="mb-6 flex min-h-20 cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-surface-border dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 text-xs font-semibold text-slate-500 dark:text-slate-300">
                <Upload aria-hidden="true" size={18} className="mb-1 text-[#00A9F4]" />
                <span className="max-w-full truncate px-3">
                  {receiptFile?.name ?? 'Adjuntar foto de voucher / cheque / comprobante (PNG, JPG o WEBP · máx. 5 MB)'}
                </span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  onChange={event => {
                    const file = event.target.files?.[0] ?? null;
                    const allowedTypes = ['image/png', 'image/jpeg', 'image/webp'];
                    if (file && !allowedTypes.includes(file.type)) {
                      setError('Formato de comprobante no permitido. Use únicamente imágenes PNG, JPG o WEBP.');
                      setReceiptFile(null);
                      event.target.value = '';
                      return;
                    }
                    if (file && file.size > 5 * 1024 * 1024) {
                      setError('El comprobante adjunto no puede superar 5 MB.');
                      setReceiptFile(null);
                      event.target.value = '';
                      return;
                    }
                    setError('');
                    setReceiptFile(file);
                  }}
                />
              </label>

              {/* Firmas de Responsables: Vendedor (Requerida) y Cliente (Opcional) */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <div className="mb-2 flex items-center justify-between text-xs font-black uppercase tracking-widest text-slate-700 dark:text-slate-200">
                    <span>Firma del Vendedor (Responsable)</span>
                    <button
                      type="button"
                      onClick={() => sellerSignatureRef.current?.clear()}
                      className="text-[#00A9F4] text-[11px]"
                    >
                      Limpiar
                    </button>
                  </div>
                  <div className="h-36 overflow-hidden rounded-2xl border border-surface-border dark:border-slate-700 bg-white">
                    <SignatureCanvas
                      ref={sellerSignatureRef}
                      canvasProps={{ className: 'h-full w-full' }}
                    />
                  </div>
                </div>

                <div>
                  <div className="mb-2 flex items-center justify-between text-xs font-black uppercase tracking-widest text-slate-700 dark:text-slate-200">
                    <span>Firma del Cliente (Opcional)</span>
                    <div className="flex items-center gap-3">
                      <label className="flex items-center gap-1 text-[10px] font-bold normal-case text-slate-400 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={clientNotPresent}
                          onChange={e => setClientNotPresent(e.target.checked)}
                          className="accent-[#00A9F4]"
                        />
                        Cliente ausente en local
                      </label>
                      <button
                        type="button"
                        onClick={() => clientSignatureRef.current?.clear()}
                        className="text-[#00A9F4] text-[11px]"
                      >
                        Limpiar
                      </button>
                    </div>
                  </div>
                  {clientNotPresent ? (
                    <div className="h-36 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-center p-4 text-center text-xs font-bold text-slate-400">
                      Sin firma de cliente (Responsable no se encontraba en el local al momento del cobro)
                    </div>
                  ) : (
                    <div className="h-36 overflow-hidden rounded-2xl border border-surface-border dark:border-slate-700 bg-white">
                      <SignatureCanvas
                        ref={clientSignatureRef}
                        canvasProps={{ className: 'h-full w-full' }}
                      />
                    </div>
                  )}
                </div>
              </div>
            </Card>

            <button
              type="submit"
              disabled={loading}
              className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-[#00A9F4] text-sm font-black uppercase tracking-widest text-white shadow-lg disabled:opacity-60"
            >
              {loading ? <Loader2 className="animate-spin" size={18} /> : <Receipt size={18} />}
              Confirmar Cobro y Generar Recibo
            </button>
          </form>
        )}

        {/* PASO 4: RECIBO PROVISIONAL DE RECEPCIÓN DEL PAGO */}
        {step === 4 && (
          <section className="space-y-6 animate-in zoom-in-95 duration-300">
            <Card padding="lg">
              {queuedOfflineReceipt && (
                <div
                  role="status"
                  className="mb-5 flex items-start gap-3 rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/60 px-4 py-3 text-xs font-semibold text-amber-900 dark:text-amber-200"
                >
                  <WifiOff size={16} className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                  <span>
                    Cobro guardado en cola offline. Se enviará automáticamente al recuperar conexión y permanecerá visible en la barra de <strong>Operaciones pendientes</strong> incluso si recarga la página.
                  </span>
                </div>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4 mb-5">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 flex items-center justify-center">
                    <CheckCircle2 size={28} />
                  </div>
                  <div>
                    <span className="text-[10px] font-black uppercase tracking-widest text-emerald-600">
                      Recibo de Recepción de Pago Emitido
                    </span>
                    <h2 className="text-xl font-black text-slate-800 dark:text-white">
                      Comprobante Nº {displayCorrelative}
                    </h2>
                    {assignedMontoLetras && (
                      <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                        SON: {assignedMontoLetras} {currencyNamePlural}
                      </p>
                    )}
                  </div>
                </div>
                <div className="text-left sm:text-right text-xs text-slate-500">
                  <div>Fecha: <strong>{new Date().toLocaleString('es-SV')}</strong></div>
                  <div>Cliente: <strong>{selectedCustomer?.customerId} — {selectedCustomer?.name}</strong></div>
                  {alternateEmail && <div>Enviado a: <strong>{alternateEmail}</strong></div>}
                </div>
              </div>

              {/* Resumen 1: Facturas Pagadas o Abonadas y su Trayectoria */}
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-200 mb-2">
                1. Facturas Abonadas y Trayectoria de Saldos
              </h3>
              <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 mb-5">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800 font-black uppercase text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5">Factura</th>
                      <th className="px-4 py-2.5 text-right">Saldo Inicial</th>
                      <th className="px-4 py-2.5 text-right">Saldo Abonado</th>
                      <th className="px-4 py-2.5 text-right">Saldo Final</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {selectedInvoiceTrajectories.map(t => (
                      <tr key={t.invoice.id}>
                        <td className="px-4 py-2.5 font-black text-slate-800 dark:text-white">{t.invoice.number}</td>
                        <td className="px-4 py-2.5 text-right text-slate-600 dark:text-slate-300">{currencySymbol}{t.saldoInicial.toFixed(2)}</td>
                        <td className="px-4 py-2.5 text-right font-black text-[#00A9F4]">{currencySymbol}{t.montoAbonado.toFixed(2)}</td>
                        <td className="px-4 py-2.5 text-right font-black text-emerald-600">{currencySymbol}{t.saldoFinal.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Resumen 2: Desglose de Tipos de Pago */}
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-200 mb-2">
                2. Desglose de Tipos de Pago Recibidos
              </h3>
              <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 mb-5">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800 font-black uppercase text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5">Tipo de Pago</th>
                      <th className="px-4 py-2.5">Banco / Marca</th>
                      <th className="px-4 py-2.5">Referencia / Cheque</th>
                      <th className="px-4 py-2.5 text-right">Monto</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {paymentLines.map(line => (
                      <tr key={line.id}>
                        <td className="px-4 py-2.5 font-black uppercase text-[#00A9F4]">{line.method}</td>
                        <td className="px-4 py-2.5 text-slate-700 dark:text-slate-200">
                          {line.bank} {line.cardBrand ? `(${line.cardBrand})` : ''}
                        </td>
                        <td className="px-4 py-2.5 text-slate-500">{line.reference}</td>
                        <td className="px-4 py-2.5 text-right font-black text-slate-800 dark:text-white">
                          {currencySymbol}{line.amount.toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {observations && (
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-4">
                  <strong>Observaciones:</strong> {observations}
                </p>
              )}

              <div className="flex flex-col sm:flex-row gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="flex-1 py-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 font-black text-xs uppercase tracking-widest text-slate-700 dark:text-slate-200 flex items-center justify-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <Printer size={16} /> Imprimir / Guardar PDF
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/app/cobros')}
                  className="flex-1 py-3.5 rounded-2xl bg-[#00A9F4] text-white font-black text-xs uppercase tracking-widest shadow-md"
                >
                  Finalizar y Volver a Cobros
                </button>
              </div>
            </Card>
          </section>
        )}
      </div>
    </div>
  );
}
