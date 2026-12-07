// ------------------
// Base User Types
// ------------------
export type Role = 'cliente' | 'vendedor' | 'supervisor' | 'gerente' | 'director' | 'promotor';

export type Permission =
  | 'account.read'
  | 'catalog.read'
  | 'catalog.write'
  | 'customers.read'
  | 'orders.read'
  | 'orders.create'
  | 'orders.update'
  | 'collections.read'
  | 'collections.create'
  | 'approvals.read'
  | 'approvals.decide'
  | 'goals.read'
  | 'analytics.read'
  | 'reports.read'
  | 'reports.export'
  | 'invoices.read';

export type OfflineCapability = 'orders.write' | 'collections.write' | 'catalog.write';

export interface AccessScope {
  country?: string;
  region?: string;
  sellerIds?: string[];
  customerIds?: string[];
}

export interface User {
  id: string;
  name: string;
  dui: string;
  role: Role;
  email?: string;
  department?: string;
  area?: string;
  division?: string;
  country?: string;
  claims: string[];
  permissions: Permission[];
  scope: AccessScope;
  offlineCapabilities: OfflineCapability[];
  isOfflineCapable: boolean;
}

// ------------------
// Catalog & Inventory
// ------------------
export interface Product {
  id: string;
  sku: string;
  name: string;
  description: string;
  family: string;
  division?: string;
  clase?: string;
  fechaVencimiento?: string;
  estadoVencimiento?: 'VIGENTE' | 'POR VENCER' | 'VENCIDO';
  pais?: string;
  lote?: string;
  price: number;
  stock: number;
  warehouse: string;
  presentation: string;
  queuedOffline?: boolean;
  syncStatus?: 'synced' | 'pending' | 'failed';
  syncError?: string;
  syncTaskId?: string;
}

// ------------------
// Orders & Sales
// ------------------
export type OrderStatus = 'draft' | 'pending_approval' | 'approved' | 'rejected' | 'fulfilled';

export interface OrderItem {
  productId: string;
  sku?: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  warehouse?: string;
  presentation?: string;
}

export interface Order {
  id: string;
  orderNumber: string;
  customerId: string;
  customerName: string;
  dateCreated: string;
  deliveryDate: string;
  deliveryAddress: string;
  observations: string;
  status: OrderStatus;
  items: OrderItem[];
  itemCount?: number;
  paymentTerm?: string;
  totalAmount: number;
  latitude?: number;
  longitude?: number;
  queuedOffline?: boolean;
}

// ------------------
// Customers
// ------------------
export interface CustomerAccount {
  customerId: string;
  name: string;
  dui: string;
  totalDebt: number;
  availableCredit: number;
  creditLimit?: number;
  paymentTerm?: string;
  city?: string;
  address?: string;
  phone?: string;
  email?: string;
  aging0to30: number;
  aging31to60: number;
  aging61to90: number;
  aging91to120: number;
  aging120Plus: number;
}

// ------------------
// Invoices & Collections
// ------------------
export type InvoiceStatus = 'unpaid' | 'partial' | 'paid' | 'cancelled';

export interface Invoice {
  id: string;
  invoiceNumber: string;
  orderId?: string;
  date: string;
  totalAmount: number;
  balance: number;
  status: InvoiceStatus;
}

// ------------------
// Backend API Types (ASP.NET Core)
// ------------------
export interface BackendLoginRequest {
  dui: string;
  pin: string;
}

export interface BackendLoginResponse {
  id?: string;
  nombre: string;
  codVendedor: string;
  cargo: string;
  rol: string;
  token: string;
  accessToken?: string;
  expiresAt?: string;
  email?: string;
  division?: string;
  pais?: string;
  permissions?: Permission[];
  claims?: string[];
  scope?: AccessScope;
  offlineCapabilities?: OfflineCapability[];
}

export interface BackendCliente {
  codCliente: string;
  nomCliente: string;
  clase: string | null;
  vendedor: string | null;
  ciudad: string | null;
  tPago: string | null;
  inactive: number;
  hold: number;
  lPrecios: string | null;
  montoCredito: number;
  totalDeuda: number;
  saldoCredito: number;
  correo: string | null;
}

export interface BackendPedidoEncabezado {
  numPedido: string;
  codCliente: string;
  nomCliente?: string | null;
  codVendedor: string;
  tpago: string;
  fechaPedido: string;
  fechaEntrega: string | null;
  plazoEntregaPedido: number;
  observacion: string;
  totalPedido: number;
  pais: string;
  idDireccion: number;
  direccionEntrega?: string | null;
  latitud?: number | null;
  longitud?: number | null;
  estCorr: string;
  fechHoraInsert: string;
  origen: string;
  idBac: string;
  idClieCaf: string;
  estadoBac: string;
  orderCaf: string;
  estatus: string;
  numFactura: string;
  errCorreo: string;
  cantidadItems?: number;
}

export interface BackendPedidoDetalle {
  numPedido: string;
  codCliente: string;
  codProducto: string;
  nomProducto: string;
  presentacion: string;
  cantidad: number;
  precioUnitario: number;
  precioTotal: number;
  codVendedor: string;
  bodega: string;
  origen: string;
}

export interface BackendPedidoResponse {
  encabezado: BackendPedidoEncabezado;
  detalle: BackendPedidoDetalle[];
}

export interface BackendProducto {
  id?: string;
  codigo: string;
  nombre: string;
  descripcion?: string | null;
  presentacion: string;
  precio: number;
  stock: number;
  bodega: string;
  activo: boolean;
  familia?: string | null;
  categoria?: string | null;
  division?: string | null;
  clase?: string | null;
  fechaVencimiento?: string | null;
  estadoVencimiento?: string | null;
  pais?: string | null;
  lote?: string | null;
}
