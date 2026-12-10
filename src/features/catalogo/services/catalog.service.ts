import { fetchApi } from '../../../core/api/api.config';
import { syncService } from '../../../core/api/sync.service';
import type { BackendProducto, Product } from '../../../types';
import { API_ENDPOINTS } from '../../../core/api/endpoints';

const FAMILY_NAME_MAP: Record<string, string> = {
  'A': 'Agrícola',
  'V': 'Veterinaria',
  'I': 'Industrial y Servicios',
  'T': 'Talleres',
  'P': 'Proyectos',
  'GENERAL': 'General',
  'Agricola': 'Agrícola',
  'Agrícola': 'Agrícola',
  'Veterinaria': 'Veterinaria',
  'Industrial y Servicios': 'Industrial y Servicios',
  'Talleres': 'Talleres',
  'Proyectos': 'Proyectos',
};

function mapProducto(product: BackendProducto): Product {
  const rawFamily = (product.familia ?? product.categoria ?? '').trim();
  const normalizedFamily = FAMILY_NAME_MAP[rawFamily] || rawFamily || 'General';
  const warehouse = (product.bodega ?? '').trim() || 'Sin bodega';

  return {
    id: `${product.codigo}_${warehouse}`,
    sku: product.codigo,
    name: product.nombre || product.codigo,
    description: product.descripcion ?? '',
    family: normalizedFamily,
    division: product.division ?? undefined,
    clase: product.clase ?? undefined,
    fechaVencimiento: product.fechaVencimiento ?? undefined,
    estadoVencimiento: (product.estadoVencimiento as 'VIGENTE' | 'POR VENCER' | 'VENCIDO') ?? undefined,
    pais: product.pais ?? undefined,
    lote: product.lote ?? undefined,
    price: Number.isFinite(Number(product.precio)) ? Number(product.precio) : 0,
    stock: Number.isFinite(Number(product.stock)) ? Number(product.stock) : 0,
    warehouse,
    presentation: (product.presentacion ?? '').trim() || 'Unidad',
  };
}

type PagedApiResponse<T> = { items?: T[] };
type CatalogApiResponse = Partial<Product> & {
  codigo?: string;
  nombre?: string;
  presentacion?: string;
  precio?: number;
  bodega?: string;
  familia?: string;
  descripcion?: string;
  stock?: number;
  activo?: boolean;
  _offlineQueued?: boolean;
  syncTaskId?: string;
};

function mapSavedProduct(value: CatalogApiResponse, fallback: Product): Product {
  if (value.codigo || value.nombre || value.precio !== undefined) {
    return mapProducto({
      codigo: value.codigo ?? fallback.sku,
      nombre: value.nombre ?? fallback.name,
      presentacion: value.presentacion ?? fallback.presentation,
      precio: value.precio ?? fallback.price,
      bodega: value.bodega ?? fallback.warehouse,
      activo: true,
      familia: value.familia ?? value.family ?? fallback.family,
      descripcion: value.descripcion ?? fallback.description,
      stock: value.stock ?? fallback.stock,
    });
  }
  return { ...fallback, ...value };
}

function toBackendProduct(product: Partial<Product>) {
  return {
    codigo: product.sku,
    nombre: product.name,
    descripcion: product.description,
    familia: product.family,
    presentacion: product.presentation,
    precio: product.price,
    stock: product.stock,
    bodega: product.warehouse,
    activo: true,
  };
}

export const catalogService = {
  async getProducts(familia?: string): Promise<Product[]> {
    const ownerId = syncService.getCurrentOwnerId();
    try {
      const query = familia && familia !== 'Todos' ? `&familia=${encodeURIComponent(familia)}` : '';
      const response = await fetchApi<BackendProducto[] | PagedApiResponse<BackendProducto> | null>(
        `${API_ENDPOINTS.productos}?pageNumber=1&pageSize=500${query}`
      );
      const raw = Array.isArray(response) ? response : response?.items ?? [];
      const products = raw.map(mapProducto);
      if (!query && products.length > 0) {
        await syncService.saveCatalogLocally(products, ownerId);
      }
      return products;
    } catch (caught) {
      if (!navigator.onLine) {
        const local = await syncService.getCatalogLocally(ownerId);
        if (local.length > 0) {
          return familia && familia !== 'Todos'
            ? local.filter(p => p.family === familia)
            : local;
        }
      }
      throw caught;
    }
  },
  async getProductBySku(sku: string): Promise<Product | undefined> {
    const data = await fetchApi<BackendProducto | null>(`${API_ENDPOINTS.productos}/${encodeURIComponent(sku)}`);
    return data ? mapProducto(data) : undefined;
  },
  createProduct: async (product: Omit<Product, 'id'>): Promise<Product> => {
    const fallback = { ...product, id: `offline-${Date.now()}` } as Product;
    const response = await fetchApi<CatalogApiResponse>(API_ENDPOINTS.productos, {
      method: 'POST',
      body: JSON.stringify(toBackendProduct(product)),
    });
    if (response._offlineQueued) {
      return { ...fallback, queuedOffline: true, syncStatus: 'pending', syncTaskId: response.syncTaskId };
    }
    return mapSavedProduct(response, fallback);
  },
  updateProduct: async (id: string, product: Partial<Product>): Promise<Product> => {
    const codigo = (product.sku || id.split('_')[0] || id).trim();
    const fallback = { ...product, id } as Product;
    const response = await fetchApi<CatalogApiResponse>(`${API_ENDPOINTS.productos}/${encodeURIComponent(codigo)}`, {
      method: 'PUT',
      body: JSON.stringify(toBackendProduct(product)),
    });
    if (response._offlineQueued) {
      return { ...fallback, queuedOffline: true, syncStatus: 'pending', syncTaskId: response.syncTaskId };
    }
    return mapSavedProduct(response, fallback);
  },
};
