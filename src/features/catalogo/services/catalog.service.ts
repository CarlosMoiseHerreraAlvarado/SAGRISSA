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
  const pais = (product.pais ?? '').trim().toUpperCase() || undefined;
  const id = pais ? `${pais}_${product.codigo}_${warehouse}` : `${product.codigo}_${warehouse}`;

  return {
    id,
    sku: product.codigo,
    name: product.nombre || product.codigo,
    description: product.descripcion ?? '',
    family: normalizedFamily,
    division: product.division ?? undefined,
    clase: product.clase ?? undefined,
    fechaVencimiento: product.fechaVencimiento ?? undefined,
    estadoVencimiento: (product.estadoVencimiento as 'VIGENTE' | 'POR VENCER' | 'VENCIDO') ?? undefined,
    pais,
    lote: product.lote ?? undefined,
    price: Number.isFinite(Number(product.precio)) ? Number(product.precio) : 0,
    stock: Number.isFinite(Number(product.stock)) ? Number(product.stock) : 0,
    warehouse,
    presentation: (product.presentacion ?? '').trim() || 'Unidad',
  };
}

type PagedApiResponse<T> = {
  items?: T[];
  pageNumber?: number;
  pageSize?: number;
  totalCount?: number;
};

export interface ProductPageResult {
  items: Product[];
  pageNumber: number;
  pageSize: number;
  totalCount: number;
  hasMore: boolean;
  fromCache: boolean;
}

export interface ProductQueryParams {
  pageNumber?: number;
  pageSize?: number;
  familia?: string;
  query?: string;
}

const FULL_CATALOG_PAGE_SIZE = 1000;
const MAX_CATALOG_PAGES = 25;
const MEMORY_CACHE_TTL_MS = 300_000;

let fullCatalogMemoryCache: { ownerId: string; timestamp: number; items: Product[] } | null = null;
let fullCatalogInFlight: { ownerId: string; promise: Promise<Product[]> } | null = null;

function invalidateCatalogMemoryCache(): void {
  fullCatalogMemoryCache = null;
  fullCatalogInFlight = null;
}

function dedupeProducts(products: Product[]): Product[] {
  const seen = new Map<string, Product>();
  for (const product of products) {
    seen.set(product.id, product);
  }
  return Array.from(seen.values());
}

function buildProductUrl(pageNumber: number, pageSize: number, familia?: string, query?: string): string {
  const params = new URLSearchParams();
  params.set('pageNumber', String(pageNumber));
  params.set('pageSize', String(pageSize));
  if (familia && familia !== 'Todos') params.set('familia', familia);
  const trimmedQuery = query?.trim();
  if (trimmedQuery) params.set('query', trimmedQuery);
  return `${API_ENDPOINTS.productos}?${params.toString()}`;
}

function parsePagedResponse(
  response: BackendProducto[] | PagedApiResponse<BackendProducto> | null,
  pageNumber: number,
  pageSize: number
): { items: Product[]; totalCount: number } {
  if (Array.isArray(response)) {
    const items = response.map(mapProducto);
    return { items, totalCount: items.length };
  }
  const items = Array.isArray(response?.items) ? response.items.map(mapProducto) : [];
  const totalCount = typeof response?.totalCount === 'number' && Number.isFinite(response.totalCount)
    ? response.totalCount
    : items.length;
  return { items, totalCount: Math.max(totalCount, (pageNumber - 1) * pageSize + items.length) };
}

function filterProductsLocally(products: Product[], familia?: string, query?: string): Product[] {
  const q = query?.trim().toLowerCase() ?? '';
  return products.filter(p => {
    const matchesFam = !familia || familia === 'Todos' || p.family === familia;
    const matchesQuery =
      !q ||
      p.name.toLowerCase().includes(q) ||
      p.sku.toLowerCase().includes(q) ||
      p.description.toLowerCase().includes(q);
    return matchesFam && matchesQuery;
  });
}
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
  async getProductsPage({
    pageNumber = 1,
    pageSize = 120,
    familia,
    query,
  }: ProductQueryParams = {}): Promise<ProductPageResult> {
    const ownerId = syncService.getCurrentOwnerId();
    const safePage = Math.max(1, pageNumber);
    const safeSize = Math.min(FULL_CATALOG_PAGE_SIZE, Math.max(1, pageSize));

    const serveFromLocalCache = async (): Promise<ProductPageResult | null> => {
      const local = await syncService.getCatalogLocally(ownerId);
      if (local.length === 0) return null;
      const filtered = filterProductsLocally(local, familia, query);
      const start = (safePage - 1) * safeSize;
      const pageItems = filtered.slice(start, start + safeSize);
      return {
        items: pageItems,
        pageNumber: safePage,
        pageSize: safeSize,
        totalCount: filtered.length,
        hasMore: start + pageItems.length < filtered.length,
        fromCache: true,
      };
    };

    if (!navigator.onLine) {
      const cached = await serveFromLocalCache();
      if (cached) return cached;
      throw new Error('Sin conexión y sin catálogo guardado localmente. Conéctese a Internet al menos una vez para cargar los productos.');
    }

    try {
      const response = await fetchApi<BackendProducto[] | PagedApiResponse<BackendProducto> | null>(
        buildProductUrl(safePage, safeSize, familia, query)
      );
      const { items, totalCount } = parsePagedResponse(response, safePage, safeSize);
      const loadedUpTo = (safePage - 1) * safeSize + items.length;
      const hasMore = loadedUpTo < totalCount && items.length > 0;
      return {
        items,
        pageNumber: safePage,
        pageSize: safeSize,
        totalCount,
        hasMore,
        fromCache: false,
      };
    } catch (caught) {
      if (!navigator.onLine || caught instanceof TypeError) {
        const cached = await serveFromLocalCache();
        if (cached) return cached;
      }
      throw caught;
    }
  },

  invalidateCache(): void {
    invalidateCatalogMemoryCache();
  },

  async getProducts(
    familia?: string,
    query?: string,
    options?: { forceRefresh?: boolean }
  ): Promise<Product[]> {
    const ownerId = syncService.getCurrentOwnerId();
    const isFullUnfiltered = (!familia || familia === 'Todos') && !query?.trim();
    const forceRefresh = options?.forceRefresh === true;

    if (isFullUnfiltered && !forceRefresh) {
      if (
        fullCatalogMemoryCache &&
        fullCatalogMemoryCache.ownerId === ownerId &&
        Date.now() - fullCatalogMemoryCache.timestamp < MEMORY_CACHE_TTL_MS
      ) {
        return fullCatalogMemoryCache.items;
      }

      if (fullCatalogInFlight && fullCatalogInFlight.ownerId === ownerId) {
        return fullCatalogInFlight.promise;
      }
    }

    const loadProducts = async (): Promise<Product[]> => {
      try {
        // Si hay búsqueda específica, el servidor filtra en SQL sobre todo el catálogo
        if (query?.trim()) {
          const page = await catalogService.getProductsPage({
            pageNumber: 1,
            pageSize: 500,
            familia,
            query,
          });
          return page.items;
        }

        // Carga paginada completa (en bloques de 1000) para nunca cortar catálogos grandes en 500
        const firstPage = await catalogService.getProductsPage({
          pageNumber: 1,
          pageSize: FULL_CATALOG_PAGE_SIZE,
          familia,
        });

        const allItems = [...firstPage.items];
        const totalPages = Math.min(
          MAX_CATALOG_PAGES,
          Math.ceil(firstPage.totalCount / FULL_CATALOG_PAGE_SIZE)
        );

        // Descargar páginas restantes en lotes controlados de 3 para no saturar SQL Server
        for (let pageStart = 2; pageStart <= totalPages; pageStart += 3) {
          const batchPages: number[] = [];
          for (let p = pageStart; p < pageStart + 3 && p <= totalPages; p += 1) {
            batchPages.push(p);
          }
          const batchResults = await Promise.all(
            batchPages.map(p =>
              catalogService.getProductsPage({
                pageNumber: p,
                pageSize: FULL_CATALOG_PAGE_SIZE,
                familia,
              })
            )
          );
          for (const res of batchResults) {
            allItems.push(...res.items);
          }
        }

        const deduped = dedupeProducts(allItems);
        if (isFullUnfiltered && deduped.length > 0) {
          fullCatalogMemoryCache = { ownerId, timestamp: Date.now(), items: deduped };
          await syncService.saveCatalogLocally(deduped, ownerId);
        }
        return deduped;
      } catch (caught) {
        if (!navigator.onLine || caught instanceof TypeError) {
          const local = await syncService.getCatalogLocally(ownerId);
          if (local.length > 0) {
            return filterProductsLocally(local, familia, query);
          }
        }
        throw caught;
      }
    };

    if (!isFullUnfiltered) {
      return loadProducts();
    }

    const promise = loadProducts().finally(() => {
      if (fullCatalogInFlight?.promise === promise) {
        fullCatalogInFlight = null;
      }
    });
    fullCatalogInFlight = { ownerId, promise };
    return promise;
  },

  prefetchCatalogForOffline(): void {
    if (!navigator.onLine) return;
    void catalogService.getProducts().catch(() => {});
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
    invalidateCatalogMemoryCache();
    return mapSavedProduct(response, fallback);
  },
  updateProduct: async (id: string, product: Partial<Product>): Promise<Product> => {
    const cleanId = id.replace(/^(SV|GT)_/i, '');
    const codigo = (product.sku || cleanId.split('_')[0] || id).trim();
    const fallback = { ...product, id } as Product;
    const response = await fetchApi<CatalogApiResponse>(`${API_ENDPOINTS.productos}/${encodeURIComponent(codigo)}`, {
      method: 'PUT',
      body: JSON.stringify(toBackendProduct(product)),
    });
    if (response._offlineQueued) {
      return { ...fallback, queuedOffline: true, syncStatus: 'pending', syncTaskId: response.syncTaskId };
    }
    invalidateCatalogMemoryCache();
    return mapSavedProduct(response, fallback);
  },
};
