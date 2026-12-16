import { downloadApiFile, fetchApi } from '../../../core/api/api.config';

export interface InvoiceItem { name: string; quantity: number; price: number; }
export interface InvoicePaymentTransaction {
  correlativo: string;
  date: string;
  amount: number;
  previousBalance: number;
  newBalance: number;
  paymentMethod: string;
  bank?: string;
  status: string;
}
export interface CreditNote { id: string; number: string; date: string; amount: number; reason: string; }
export type InvoiceStatus = 'pending' | 'paid' | 'overdue';
export interface InvoiceSummary { 
  id: string; 
  number: string; 
  date: string; 
  dueDate?: string;
  total: number; 
  balance: number; 
  status: InvoiceStatus; 
  codCliente?: string;
}
export interface InvoiceDetail extends InvoiceSummary {
  orderNumber: string;
  dueDate: string;
  daysOverdue?: number;
  creditTerm?: string;
  warehouse?: string;
  lastPayment?: number;
  lastPaymentDate?: string;
  daysToPay?: number;
  customer: { name: string; id: string };
  items: InvoiceItem[];
  payments?: InvoicePaymentTransaction[];
  creditNotes?: CreditNote[];
  delivery: { address: string; notes: string };
}

export function downloadInvoicePdf(id: string, invoiceNumber?: string): Promise<void> {
  const label = (invoiceNumber || id).replace(/[^a-zA-Z0-9._-]/g, '_');
  return downloadApiFile(`/invoices/${encodeURIComponent(id)}/pdf`, `SAGRISA_Factura_${label}.pdf`);
}

export function getFacturaById(id: string): Promise<InvoiceDetail> {
  return fetchApi<InvoiceDetail>(`/invoices/${encodeURIComponent(id)}`);
}

export async function getInvoices(codCliente?: string): Promise<InvoiceSummary[]> {
  const query = codCliente ? `?codCliente=${encodeURIComponent(codCliente)}&pageSize=200` : '?pageSize=200';
  const response = await fetchApi<InvoiceSummary[] | { items?: InvoiceSummary[] } | null>(`/invoices${query}`);
  if (Array.isArray(response)) return response;
  return Array.isArray(response?.items) ? response.items : [];
}

export const facturaService = { getFacturaById, getInvoices };
