import { fetchApi } from '../../../core/api/api.config';
import type { BackendPedidoEncabezado, BackendPedidoResponse, Order, OrderStatus } from '../../../types';
import { trackEvent } from '../../../core/utils/appInsights';
import { API_ENDPOINTS } from '../../../core/api/endpoints';

type PagedApiResponse<T> = { items?: T[] };
type OrderInput = Partial<Order>;
type OfflineOrderResponse = Order & { _offlineQueued?: boolean; syncTaskId?: string };
type BackendCreateOrderPayload = {
  id?: string;
  codCliente: string;
  tpago: string;
  fechaEntrega?: string;
  observacion?: string;
  direccionEntrega?: string;
  latitud?: number;
  longitud?: number;
  detalles: Array<{
    codProducto: string;
    cantidad: number;
    precioUnitario?: number;
    bodega?: string;
  }>;
};

function mapEstatus(estatus?: string | null): OrderStatus {
  const map: Record<string, OrderStatus> = {
    activo: 'approved',
    ac: 'approved',
    ap: 'approved',
    aprobado: 'approved',
    approved: 'approved',
    pe: 'pending_approval',
    pendiente: 'pending_approval',
    pending: 'pending_approval',
    re: 'rejected',
    anulado: 'rejected',
    rechazado: 'rejected',
    rejected: 'rejected',
    nu: 'fulfilled',
    procesado: 'fulfilled',
    procesado_erp: 'fulfilled',
    facturado: 'fulfilled',
  };
  return map[(estatus ?? '').trim().toLowerCase()] ?? 'draft';
}

function mapPedidoEncabezado(pedido: BackendPedidoEncabezado): Order {
  return {
    id: pedido.numPedido,
    orderNumber: pedido.numPedido,
    customerId: pedido.codCliente,
    customerName: pedido.nomCliente?.trim() || pedido.codCliente,
    dateCreated: pedido.fechaPedido,
    deliveryDate: pedido.fechaEntrega ?? '',
    deliveryAddress: pedido.direccionEntrega ?? '',
    observations: pedido.observacion ?? '',
    status: mapEstatus(pedido.estatus),
    items: [],
    itemCount: pedido.cantidadItems ?? 0,
    paymentTerm: pedido.tpago?.trim() || 'Contado',
    totalAmount: pedido.totalPedido,
    latitude: pedido.latitud ?? undefined,
    longitude: pedido.longitud ?? undefined,
  };
}

function mapPedidoResponse(data: BackendPedidoResponse): Order {
  const order = mapPedidoEncabezado(data.encabezado);
  order.items = (data.detalle ?? []).map(detail => ({
    productId: detail.codProducto,
    sku: detail.codProducto,
    productName: detail.nomProducto,
    quantity: detail.cantidad,
    unitPrice: detail.precioUnitario,
    totalPrice: detail.precioTotal,
    warehouse: detail.bodega,
    presentation: detail.presentacion,
  }));
  order.itemCount = order.items.length;
  return order;
}

function toBackendCreatePayload(payload: OrderInput): BackendCreateOrderPayload {
  const codCliente = String(payload.customerId ?? '').trim();
  const detalles = (payload.items ?? []).map(item => ({
    codProducto: (item.sku || item.productId).trim(),
    cantidad: item.quantity,
    precioUnitario: item.unitPrice,
    bodega: item.warehouse || undefined,
  }));

  if (!codCliente) throw new Error('Debe seleccionar un cliente antes de crear el pedido.');
  if (detalles.length === 0) throw new Error('Debe agregar al menos un producto al pedido.');

  return {
    id: payload.id || undefined,
    codCliente,
    tpago: payload.paymentTerm?.trim() || 'Contado',
    fechaEntrega: payload.deliveryDate || undefined,
    observacion: payload.observations ?? '',
    direccionEntrega: payload.deliveryAddress ?? '',
    latitud: payload.latitude,
    longitud: payload.longitude,
    detalles,
  };
}

function isOfflineQueued(value: unknown): value is OfflineOrderResponse {
  return Boolean(value && typeof value === 'object' && '_offlineQueued' in value && (value as { _offlineQueued?: boolean })._offlineQueued === true);
}

export const orderService = {
  getMyOrders: async (): Promise<Order[]> => {
    const response = await fetchApi<BackendPedidoEncabezado[] | PagedApiResponse<BackendPedidoEncabezado> | null>(`${API_ENDPOINTS.pedidos}?pageNumber=1&pageSize=500`);
    const data = Array.isArray(response) ? response : response?.items ?? [];
    return data.map(mapPedidoEncabezado);
  },
  getOrderById: async (id: string): Promise<Order> => {
    const data = await fetchApi<BackendPedidoResponse>(`${API_ENDPOINTS.pedidos}/${encodeURIComponent(id)}`);
    return mapPedidoResponse(data);
  },

  createOrder: async (orderPayload: OrderInput): Promise<Order> => {
    const stableOrderPayload = { ...orderPayload, id: orderPayload.id ?? crypto.randomUUID() };
    const response = await fetchApi<BackendPedidoResponse | OfflineOrderResponse>(API_ENDPOINTS.pedidos, {
      method: 'POST',
      body: JSON.stringify(toBackendCreatePayload(stableOrderPayload)),
    });

    if (isOfflineQueued(response)) {
      trackEvent('orders.created.offline', { itemCount: orderPayload.items?.length ?? 0 });
      return {
        ...stableOrderPayload,
        orderNumber: 'PENDIENTE',
        status: 'pending_approval',
        dateCreated: new Date().toISOString(),
        items: orderPayload.items ?? [],
        totalAmount: orderPayload.totalAmount ?? 0,
        queuedOffline: true,
      } as Order;
    }

    const created = 'encabezado' in response ? mapPedidoResponse(response) : response;
    trackEvent('orders.created', { itemCount: created.items?.length ?? 0 });
    return created;
  },

  updateOrder: async (id: string, orderPayload: OrderInput): Promise<Order> => {
    void orderPayload;
    throw new Error(`La edición del pedido ${id} todavía no está disponible en la API de Azure.`);
  },
};
