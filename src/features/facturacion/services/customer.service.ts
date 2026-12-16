import { fetchApi } from '../../../core/api/api.config';
import { syncService } from '../../../core/api/sync.service';
import type { BackendCliente, CustomerAccount } from '../../../types';
import { API_ENDPOINTS } from '../../../core/api/endpoints';

/**
 * Mapea un ClienteDto del backend al CustomerAccount del frontend.
 * Algunos campos (aging, DUI) pueden ser opcionales según los datos disponibles.
 */
type PagedApiResponse<T> = { items?: T[] };

function mapCliente(
  c: BackendCliente & { dui?: string; tpago?: string; direccion?: string; telefono?: string }
): CustomerAccount {
  return {
    customerId: c.codCliente,
    name: c.nomCliente,
    dui: c.dui || '',
    totalDebt: Number(c.totalDeuda) || 0,
    availableCredit: Number(c.saldoCredito) || 0,
    creditLimit: Number(c.montoCredito) || 0,
    paymentTerm: c.tPago || c.tpago || '',
    city: c.ciudad || '',
    address: c.direccion || '',
    phone: c.telefono || '',
    email: c.correo || '',
    aging0to30: 0,
    aging31to60: 0,
    aging61to90: 0,
    aging91to120: 0,
    aging120Plus: 0
  };
}

export interface CustomerTransactionSummary {
  id: string;
  correlativo: string;
  invoiceNumber: string;
  amount: number;
  paymentMethod: string;
  reference?: string;
  date: string;
  status: string;
}

export interface CustomerFinancialSummary {
  codCliente: string;
  lastPayment: number;
  lastPaymentDate: string;
  daysToPay: number;
  lastInvoice: number;
  lastInvoiceDate: string;
  creditTerm: string;
  creditDays: number;
  totalDebt: number;
  openInvoices: number;
  aging: { range: string; amount: number }[];
  transactions: CustomerTransactionSummary[];
}

/**
 * Servicio de Clientes.
 * Conecta a GET /clientes mediante la API con respaldo offline local.
 */
export const customerService = {
  getCustomersList: async (): Promise<CustomerAccount[]> => {
    const ownerId = syncService.getCurrentOwnerId();
    try {
      const response = await fetchApi<BackendCliente[] | PagedApiResponse<BackendCliente> | null>(`${API_ENDPOINTS.clientes}?pageNumber=1&pageSize=500`);
      const data = Array.isArray(response) ? response : response?.items ?? [];
      const mapped = data.map(mapCliente);
      if (mapped.length > 0) {
        await syncService.saveCustomersLocally(mapped, ownerId);
      }
      return mapped;
    } catch (caught) {
      if (!navigator.onLine || caught instanceof TypeError) {
        return syncService.getCustomersLocally(ownerId);
      }
      throw caught;
    }
  },
  getCustomerByCode: async (code: string): Promise<CustomerAccount | undefined> => {
    const trimmed = code.trim();
    if (!trimmed) return undefined;
    try {
      const response = await fetchApi<BackendCliente>(`${API_ENDPOINTS.clientes}/${encodeURIComponent(trimmed)}`);
      return response ? mapCliente(response) : undefined;
    } catch {
      const ownerId = syncService.getCurrentOwnerId();
      const local = await syncService.getCustomersLocally(ownerId);
      return local.find(c => c.customerId.toLowerCase() === trimmed.toLowerCase());
    }
  },
  getFinancialSummary: async (code: string): Promise<CustomerFinancialSummary | null> => {
    const trimmed = code.trim();
    if (!trimmed || !navigator.onLine) return null;
    return fetchApi<CustomerFinancialSummary>(`${API_ENDPOINTS.clientes}/${encodeURIComponent(trimmed)}/resumen-financiero`);
  }
};
