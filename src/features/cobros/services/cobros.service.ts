import { fetchApi } from '../../../core/api/api.config';
import { trackEvent } from '../../../core/utils/appInsights';
import { API_ENDPOINTS } from '../../../core/api/endpoints';

export interface PendingInvoice {
  id: string;
  number: string;
  total: number;
  balance: number;
  date: string;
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

export const cobrosService = {
  registerPayment: async (payment: RegisterPaymentInput): Promise<PaymentRecord> => {
    const stablePayment: RegisterPaymentInput = {
      ...payment,
      id: payment.id ?? crypto.randomUUID(),
    };

    const response = await fetchApi<PaymentRecord & { _offlineQueued?: boolean }>(API_ENDPOINTS.cobros, {
      method: 'POST',
      body: JSON.stringify(stablePayment),
    });

    if (response._offlineQueued) {
      trackEvent('collections.created.offline', { invoiceId: stablePayment.invoiceId, amount: stablePayment.amount });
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

    trackEvent('collections.created', { invoiceId: stablePayment.invoiceId, amount: stablePayment.amount });
    return response;
  },

  getPaymentHistory: async (): Promise<PaymentRecord[]> => fetchApi<PaymentRecord[]>(API_ENDPOINTS.cobros),

  getPendingInvoices: async (customerId: string): Promise<PendingInvoice[]> => fetchApi<PendingInvoice[]>(API_ENDPOINTS.cobrosPendientes(customerId)),
};
