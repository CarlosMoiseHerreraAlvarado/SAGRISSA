import { fetchApi } from '../../../core/api/api.config';
import { syncService } from '../../../core/api/sync.service';
import { trackEvent } from '../../../core/utils/appInsights';
import { API_ENDPOINTS } from '../../../core/api/endpoints';

export interface PendingInvoice {
  id: string;
  number: string;
  total: number;
  balance: number;
  date: string;
}

export interface PendingInvoicesResult {
  items: PendingInvoice[];
  fromCache: boolean;
  updatedAt: number;
}

export interface PaymentRecord {
  id: string;
  correlativo?: string;
  montoLetras?: string;
  invoiceId: string;
  invoiceNumber: string;
  customerName: string;
  amount: number;
  paymentMethod: 'efectivo' | 'transferencia' | 'cheque';
  reference?: string;
  receiptFileName?: string;
  signatureDataUrl?: string;
  date: string;
  status: 'applied' | 'pending' | 'rejected';
  queuedOffline?: boolean;
}

export interface ReceiptInvoiceAllocationInput {
  facturaId: string;
  numFactura: string;
  montoAbono: number;
}

export interface ReceiptPaymentLineInput {
  tipo: 'efectivo' | 'transferencia' | 'cheque' | 'tarjeta';
  banco?: string;
  marcaTarjeta?: string;
  referencia?: string;
  monto: number;
}

export interface RegisterPaymentInput {
  id?: string;
  codCliente?: string;
  invoiceId: string;
  invoiceNumber: string;
  customerName: string;
  amount: number;
  paymentMethod: PaymentRecord['paymentMethod'];
  reference: string;
  receiptFileName?: string;
  receiptContentBase64?: string;
  signatureDataUrl?: string;
  sellerSignatureDataUrl?: string;
  latitude?: string;
  longitude?: string;
  observaciones?: string;
  correo?: string;
  facturas?: ReceiptInvoiceAllocationInput[];
  pagos?: ReceiptPaymentLineInput[];
}

const COBROS_UPLOAD_TIMEOUT_MS = 75000;
const COBROS_RECOVERY_PROBE_TIMEOUT_MS = 15000;

function isUncertainUploadError(caught: unknown): boolean {
  if (caught instanceof TypeError) return true;
  if (!(caught instanceof Error)) return false;
  const withMeta = caught as Error & { isTimeout?: boolean; status?: number };
  if (withMeta.isTimeout || caught.message.includes('tardó demasiado')) return true;
  if (typeof withMeta.status === 'number') {
    // 502/503/504 en un proxy o App Service pueden ocurrir cuando el backend sí alcanzó a hacer commit.
    return withMeta.status === 502 || withMeta.status === 503 || withMeta.status === 504;
  }
  return false;
}

export const cobrosService = {
  getPaymentById: async (id: string): Promise<PaymentRecord | null> => {
    if (!id || !navigator.onLine) return null;
    try {
      const found = await fetchApi<PaymentRecord>(API_ENDPOINTS.cobroDetalle(id), {
        method: 'GET',
        timeoutMs: COBROS_RECOVERY_PROBE_TIMEOUT_MS,
      });
      return found && typeof found === 'object' && 'id' in found ? found : null;
    } catch (caught) {
      const status = typeof caught === 'object' && caught !== null && 'status' in caught ? (caught as { status?: number }).status : undefined;
      if (status === 404) return null;
      throw caught;
    }
  },

  registerPayment: async (payment: RegisterPaymentInput): Promise<PaymentRecord> => {
    const stablePayment: RegisterPaymentInput = {
      ...payment,
      id: payment.id ?? crypto.randomUUID(),
    };

    let response: PaymentRecord & { _offlineQueued?: boolean };
    try {
      response = await fetchApi<PaymentRecord & { _offlineQueued?: boolean }>(API_ENDPOINTS.cobros, {
        method: 'POST',
        body: JSON.stringify(stablePayment),
        timeoutMs: COBROS_UPLOAD_TIMEOUT_MS,
      });
    } catch (caught) {
      if (navigator.onLine && stablePayment.id && isUncertainUploadError(caught)) {
        await new Promise(resolve => window.setTimeout(resolve, 1200));
        const recovered = await cobrosService.getPaymentById(stablePayment.id).catch(() => null);
        if (recovered) {
          trackEvent('collections.recovered_after_timeout', { method: stablePayment.paymentMethod });
          return recovered;
        }
      }
      throw caught;
    }

    if (response._offlineQueued) {
      trackEvent('collections.created.offline', { method: stablePayment.paymentMethod });
      if (stablePayment.codCliente) {
        try {
          const cached = await syncService.getPendingInvoicesLocally<PendingInvoice>(stablePayment.codCliente);
          if (cached) {
            const allocations = new Map<string, number>();
            if (Array.isArray(stablePayment.facturas) && stablePayment.facturas.length > 0) {
              for (const alloc of stablePayment.facturas) {
                allocations.set(alloc.facturaId, (allocations.get(alloc.facturaId) ?? 0) + Number(alloc.montoAbono || 0));
              }
            } else if (stablePayment.invoiceId) {
              allocations.set(stablePayment.invoiceId, Number(stablePayment.amount || 0));
            }
            const adjusted = cached.items
              .map(inv => {
                const paid = allocations.get(inv.id) ?? 0;
                if (paid <= 0) return inv;
                return { ...inv, balance: Math.max(0, Number((inv.balance - paid).toFixed(2))) };
              })
              .filter(inv => inv.balance > 0);
            await syncService.savePendingInvoicesLocally(stablePayment.codCliente, adjusted, undefined, cached.updatedAt);
          }
        } catch {
          // No bloquear el recibo offline si falla el ajuste local de caché
        }
      }
      return {
        id: stablePayment.id!,
        correlativo: 'PENDIENTE-SYNC',
        invoiceId: stablePayment.invoiceId,
        invoiceNumber: stablePayment.invoiceNumber || 'PENDIENTE',
        customerName: stablePayment.customerName || 'Cliente',
        amount: stablePayment.amount,
        paymentMethod: stablePayment.paymentMethod,
        reference: stablePayment.reference,
        receiptFileName: stablePayment.receiptFileName,
        signatureDataUrl: stablePayment.signatureDataUrl,
        date: new Date().toISOString(),
        status: 'pending',
        queuedOffline: true,
      };
    }

    trackEvent('collections.created', { method: stablePayment.paymentMethod });
    return response;
  },

  getPaymentHistory: async (): Promise<PaymentRecord[]> => {
    const response = await fetchApi<PaymentRecord[] | { items?: PaymentRecord[] } | null>(`${API_ENDPOINTS.cobros}?pageNumber=1&pageSize=200`);
    if (Array.isArray(response)) return response;
    return Array.isArray(response?.items) ? response.items : [];
  },

  getPendingInvoicesWithMeta: async (customerId: string): Promise<PendingInvoicesResult> => {
    const readCached = async () => syncService.getPendingInvoicesLocally<PendingInvoice>(customerId);

    if (!navigator.onLine) {
      const cached = await readCached();
      if (cached) {
        return { items: cached.items, fromCache: true, updatedAt: cached.updatedAt };
      }
      throw new Error(
        'Sin conexión y sin facturas guardadas localmente para este cliente. Seleccione este cliente con conexión al menos una vez para habilitar cobros offline.'
      );
    }

    try {
      const response = await fetchApi<PendingInvoice[] | { items?: PendingInvoice[] } | null>(
        API_ENDPOINTS.cobrosPendientes(customerId)
      );
      const items = Array.isArray(response)
        ? response
        : Array.isArray(response?.items)
          ? response.items
          : [];
      const updatedAt = await syncService.savePendingInvoicesLocally(customerId, items);
      return { items, fromCache: false, updatedAt };
    } catch (caught) {
      const isTimeout = caught instanceof Error && caught.message.includes('tardó demasiado');
      const isNetworkFailure = !navigator.onLine || caught instanceof TypeError || isTimeout;
      if (isNetworkFailure) {
        const cached = await readCached();
        if (cached) {
          return { items: cached.items, fromCache: true, updatedAt: cached.updatedAt };
        }
      }
      throw caught;
    }
  },

  getPendingInvoices: async (customerId: string): Promise<PendingInvoice[]> => {
    const result = await cobrosService.getPendingInvoicesWithMeta(customerId);
    return result.items;
  },

  getCachedPendingInvoicesSummary: async (): Promise<Record<string, { count: number; updatedAt: number }>> => {
    return syncService.getPendingInvoicesTimestamps();
  },
};
