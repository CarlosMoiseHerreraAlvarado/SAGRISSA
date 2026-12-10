import { useCallback, useEffect, useMemo, useState } from 'react';
import { 
  ArrowLeft, 
  Filter, 
  Loader2,
  PackageOpen, 
  Search,
  Warehouse,
  Layers,
  Globe,
  Tag,
  Calendar,
  AlertTriangle
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { catalogService } from '../services/catalog.service';
import type { Product } from '../../../types';
import { useAuth } from '../../../core/hooks/useAuth';
import { BottomSheet } from '../../../core/ui/BottomSheet';
import { Skeleton } from '../../../core/ui/Skeleton';
import { ErrorState } from '../../../core/ui/ErrorState';
import { formatMoney } from '../../../core/utils/currency';

interface CatalogoPageProps {
  readOnly?: boolean;
  /** Oculta los precios (p. ej. Promotor) sin quitar filtros de inventario. */
  hidePrices?: boolean;
}

const categories = ['Todos', 'Agrícola', 'Veterinaria', 'Industrial y Servicios', 'Proyectos', 'Talleres', 'General'];
const CATALOG_PAGE_SIZE = 120;

function ProductStatus({ product }: { product: Product }) {
  if (product.syncStatus === 'pending' || product.queuedOffline) {
    return <span className="rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/60 px-2 py-1 text-[10px] font-bold text-amber-700 dark:text-amber-300">Pendiente</span>;
  }
  if (product.stock === 0) {
    return <span className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/60 px-2 py-1 text-[10px] font-bold text-red-600 dark:text-red-400">Agotado</span>;
  }
  if (product.stock < 20) {
    return <span className="rounded-lg border border-orange-200 dark:border-orange-900 bg-orange-50 dark:bg-orange-950/60 px-2 py-1 text-[10px] font-bold text-orange-600 dark:text-orange-400">Solo {product.stock}</span>;
  }
  return <span className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">{product.stock} un.</span>;
}

export default function CatalogoPage({ readOnly = false, hidePrices = false }: CatalogoPageProps) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const isGerente = user?.role === 'gerente';
  const isDirector = user?.role === 'director';
  const isPromotor = user?.role === 'promotor';
  const isCliente = user?.role === 'cliente';
  const effectiveHidePrices = hidePrices || isPromotor || isCliente;
  const isExecutive = isGerente || isDirector;
  // Promotor es solo lectura, pero sí debe filtrar por bodega/existencia y ver lotes.
  // Cliente solo consulta código, producto, familia y presentación (sin precios, existencias ni lotes).
  const canFilterInventory = !isExecutive && (!readOnly || isPromotor);
  const canFilterWarehouse = !readOnly || isExecutive || isPromotor;
  const showWarehouseAndLots = !isCliente && !isExecutive;
  const [selectedCountry, setSelectedCountry] = useState<'Todos' | 'SV' | 'GT'>('Todos');
  const ownerId = user?.id ?? 'anonymous';
  
  const [products, setProducts] = useState<Product[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('Todos');
  const [selectedWarehouse, setSelectedWarehouse] = useState('Todos');
  const [showFilters, setShowFilters] = useState(false);
  const [filterStock, setFilterStock] = useState<'all' | 'in' | 'out'>('all');
  const [viewingLotsProduct, setViewingLotsProduct] = useState<Product | null>(null);
  const handleOpenLots = (product: Product) => {
    if (isCliente) return;
    setViewingLotsProduct(product);
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchTerm.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchTerm]);

  const fetchProductsPage = useCallback(async (page: number, cat: string, query: string, append: boolean) => {
    if (append) setLoadingMore(true);
    else setLoading(true);
    setError('');
    try {
      const result = await catalogService.getProductsPage({
        pageNumber: page,
        pageSize: CATALOG_PAGE_SIZE,
        familia: cat,
        query: query || undefined,
      });
      setProducts(prev => {
        if (!append) return result.items;
        const map = new Map<string, Product>();
        for (const item of prev) map.set(item.id, item);
        for (const item of result.items) map.set(item.id, item);
        return Array.from(map.values());
      });
      setTotalCount(result.totalCount);
      setPageNumber(result.pageNumber);
      setHasMore(result.hasMore);
    } catch (caught) {
      if (!append) {
        setProducts([]);
        setTotalCount(0);
        setHasMore(false);
      }
      setError(caught instanceof Error ? caught.message : 'No fue posible cargar el catálogo de productos.');
    } finally {
      if (append) setLoadingMore(false);
      else setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Carga paginada del catálogo: el setState ocurre dentro del fetch.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchProductsPage(1, selectedCategory, debouncedSearch, false);
  }, [ownerId, selectedCategory, debouncedSearch, fetchProductsPage]);

  useEffect(() => {
    if (user?.isOfflineCapable) {
      catalogService.prefetchCatalogForOffline();
    }
  }, [ownerId, user?.isOfflineCapable]);

  const handleLoadMore = () => {
    if (loadingMore || !hasMore) return;
    void fetchProductsPage(pageNumber + 1, selectedCategory, debouncedSearch, true);
  };

  const hasCountryMetadata = useMemo(() => products.some(p => Boolean(p.pais)), [products]);

  const filtered = useMemo(() => products.filter(product => {
    const query = searchTerm.trim().toLowerCase();
    const matchesSearch = !query || product.name.toLowerCase().includes(query) || product.sku.toLowerCase().includes(query);
    const matchesCategory = selectedCategory === 'Todos' || product.family === selectedCategory;
    const matchesWarehouse = !canFilterWarehouse || selectedWarehouse === 'Todos' || product.warehouse === selectedWarehouse;
    const matchesStock = !canFilterInventory || filterStock === 'all' || (filterStock === 'in' ? product.stock > 0 : product.stock === 0);
    const matchesCountry = !isDirector || !hasCountryMetadata || selectedCountry === 'Todos' || product.pais === selectedCountry;
    return matchesSearch && matchesCategory && matchesWarehouse && matchesStock && matchesCountry;
  }), [canFilterInventory, canFilterWarehouse, filterStock, hasCountryMetadata, isDirector, products, searchTerm, selectedCategory, selectedCountry, selectedWarehouse]);

  const tableColumns = isCliente
    ? 4
    : (effectiveHidePrices ? 5 : 6) +
      (user?.country !== 'GT' ? 1 : 0) +
      (showWarehouseAndLots ? 2 : 0) +
      (isDirector ? 3 : 0);
  const displayTotal = totalCount || products.length;

  const assignedWarehouses = useMemo(() => {
    const fromProducts = Array.from(new Set(products.map(p => p.warehouse).filter(Boolean)));
    return fromProducts.map(name => ({ id: name.toLowerCase().replace(/\s+/g, '-'), name }));
  }, [products]);

  // Contar productos por bodega dinámicamente desde la BD
  const warehouseCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    assignedWarehouses.forEach(w => { counts[w.name] = 0; });
    products.forEach(p => {
      if (p.warehouse) {
        counts[p.warehouse] = (counts[p.warehouse] || 0) + 1;
      }
    });
    return counts;
  }, [products, assignedWarehouses]);

  return (
    <div className="flex h-full w-full justify-center overflow-hidden bg-white dark:bg-slate-950 md:bg-transparent">
      <div className="relative flex h-full w-full min-w-0 flex-col overflow-hidden px-4 md:px-8 md:pt-4 xl:max-w-6xl">
        
        {/* Header estático: título, filtros y buscador no se mueven al scrollear productos */}
        <header className="z-30 shrink-0 flex flex-col gap-2.5 md:gap-3.5 pb-3 pt-4 md:pt-0 bg-white dark:bg-slate-950 md:bg-transparent">
          <div className="flex min-w-0 items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              {!isPromotor && (
                <button 
                  type="button" 
                  onClick={() => navigate(-1)} 
                  className="-ml-2 min-h-11 min-w-11 rounded-xl p-2 text-slate-500 hover:text-brand-blue md:hidden" 
                  aria-label="Volver"
                >
                  <ArrowLeft size={20} />
                </button>
              )}
              <div>
                <h1 className="truncate text-2xl font-black tracking-tight text-slate-800 dark:text-white md:text-3xl">
                  {readOnly ? 'Catálogo de productos' : 'Inventario & Catálogo'}
                </h1>
                <p className="text-[11px] font-black uppercase tracking-widest text-brand-blue">
                  {isCliente
                    ? `${displayTotal.toLocaleString('en-US')} productos en catálogo`
                    : readOnly
                      ? `${displayTotal.toLocaleString('en-US')} productos disponibles`
                      : `Existencias por Bodega (${displayTotal.toLocaleString('en-US')} productos)`}
                </p>
              </div>
            </div>
          </div>

          {/* Selector de País (solo cuando los productos incluyen país) */}
          {isDirector && hasCountryMetadata && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-hide">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 mr-1 flex items-center gap-1 shrink-0">
                <Globe size={13} className="text-brand-blue" /> País:
              </span>
              {(['Todos', 'SV', 'GT'] as const).map(c => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setSelectedCountry(c)}
                  className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                    selectedCountry === c
                      ? 'bg-brand-blue text-white shadow-sm font-black'
                      : 'bg-white dark:bg-slate-900 border border-surface-border dark:border-slate-800 text-ink-muted dark:text-slate-400 hover:text-ink'
                  }`}
                >
                  {c === 'Todos' ? '🌐 Todos los Países' : c === 'SV' ? '🇸🇻 El Salvador' : '🇬🇹 Guatemala'}
                </button>
              ))}
            </div>
          )}

          {canFilterWarehouse && <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-hide">
            <button
              type="button"
              onClick={() => setSelectedWarehouse('Todos')}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs font-black uppercase tracking-wider whitespace-nowrap transition-all ${
                selectedWarehouse === 'Todos'
                  ? 'bg-brand-blue text-white shadow-sm'
                  : 'bg-white dark:bg-slate-900 border border-surface-border dark:border-slate-800 text-slate-400 hover:text-slate-700 dark:hover:text-white'
              }`}
            >
              <Warehouse size={15} /> {(isExecutive || isPromotor) ? `Todas las Bodegas (${products.length})` : `Mis Bodegas Asignadas (${products.length})`}
            </button>
            {assignedWarehouses.map(w => (
              <button
                key={w.id}
                type="button"
                onClick={() => setSelectedWarehouse(w.name)}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs font-black uppercase tracking-wider whitespace-nowrap transition-all ${
                  selectedWarehouse === w.name
                    ? 'bg-brand-blue text-white shadow-sm'
                    : 'bg-white dark:bg-slate-900 border border-surface-border dark:border-slate-800 text-slate-400 hover:text-slate-700 dark:hover:text-white'
                }`}
              >
                <span>{w.name}</span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] ${
                  selectedWarehouse === w.name ? 'bg-white/20 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                }`}>
                  {warehouseCounts[w.name] || 0}
                </span>
              </button>
            ))}
          </div>}

          {/* Search & Filters */}
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex min-w-0 flex-1 items-center rounded-2xl border border-surface-border dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 shadow-sm focus-within:ring-2 focus-within:ring-brand-blue/15">
              <Search size={18} className="mr-2 shrink-0 text-slate-400" />
              <input 
                type="search" 
                placeholder="Buscar por código, nombre..." 
                className="w-full bg-transparent text-sm font-medium text-slate-800 dark:text-white outline-none placeholder:text-slate-400" 
                value={searchTerm} 
                onChange={e => setSearchTerm(e.target.value)} 
              />
            </div>
            {canFilterInventory && <button
              type="button" 
              onClick={() => setShowFilters(true)} 
              className={`flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-2xl border p-3 shadow-sm transition-all ${
                showFilters 
                  ? 'border-brand-blue bg-brand-blue text-white' 
                  : 'border-surface-border dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-400 hover:border-brand-blue'
              }`}
            >
              <Filter size={18} />
            </button>}
          </div>

          {/* Division Categories Tabs */}
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-2 scrollbar-hide">
            {categories.map(cat => (
              <button 
                key={cat} 
                type="button" 
                onClick={() => setSelectedCategory(cat)} 
                className={`min-h-11 shrink-0 whitespace-nowrap rounded-xl border px-4 py-2 text-[11px] font-black uppercase tracking-widest transition-all ${
                  selectedCategory === cat 
                    ? 'border-brand-blue bg-brand-blue text-white shadow-md shadow-brand-blue/20' 
                    : 'border-surface-border dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-400 hover:border-brand-blue/30'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </header>

        {error && (
          <p role="alert" className="z-10 shrink-0 mb-3 rounded-2xl border border-amber-200 bg-amber-50 dark:bg-amber-950/50 p-3 text-sm font-semibold text-amber-800 dark:text-amber-300">
            {error}
          </p>
        )}

        {/* Área exclusiva de scroll para productos (lista unificada en todos los roles) */}
        <div className="z-10 flex min-h-0 flex-1 flex-col overflow-hidden pb-3 md:pb-5">
          {/* Vista Lista / Tabla en Desktop y Tablet (todos los roles) */}
          <div className="hidden min-h-0 flex-1 overflow-auto rounded-2xl border border-surface-border bg-white dark:border-slate-800 dark:bg-slate-900 md:block">
            <table className={`w-full border-collapse text-left text-sm ${isCliente ? 'min-w-[560px]' : 'min-w-[820px]'}`}>
              <thead className="sticky top-0 z-20 bg-surface-soft text-[10px] font-black uppercase tracking-wider text-ink-muted shadow-[0_1px_0_0_rgba(148,163,184,0.25)] dark:bg-slate-800">
                <tr>
                  <th scope="col" className="px-4 py-3">Código</th>
                  <th scope="col" className="px-4 py-3">Producto</th>
                  {!isCliente && isDirector && <th scope="col" className="px-4 py-3">Clase</th>}
                  <th scope="col" className="px-4 py-3">Familia</th>
                  {!isCliente && user?.country !== 'GT' && <th scope="col" className="px-4 py-3">División</th>}
                  <th scope="col" className="px-4 py-3">Presentación</th>
                  {showWarehouseAndLots && <th scope="col" className="px-4 py-3">Bodega</th>}
                  {!effectiveHidePrices && <th scope="col" className="px-4 py-3">Precio</th>}
                  {!isCliente && <th scope="col" className="px-4 py-3">Existencia</th>}
                  {!isCliente && isDirector && <th scope="col" className="px-4 py-3">Vencimiento</th>}
                  {!isCliente && isDirector && <th scope="col" className="px-4 py-3">Estado</th>}
                  {showWarehouseAndLots && <th scope="col" className="px-4 py-3 text-right">Lotes</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-border dark:divide-slate-800">
                {loading ? Array.from({ length: 6 }, (_, idx) => (
                  <tr key={idx}>
                    <td colSpan={tableColumns} className="px-4 py-3">
                      <Skeleton className="h-5 w-full" />
                    </td>
                  </tr>
                )) : filtered.map(product => (
                  <tr
                    key={product.id}
                    onClick={!isCliente ? () => handleOpenLots(product) : undefined}
                    title={!isCliente ? 'Clic para ver ficha y lotes del producto' : undefined}
                    className={`${!isCliente ? 'cursor-pointer ' : ''}text-ink hover:bg-surface-soft/70 dark:text-white dark:hover:bg-slate-800/60 transition-colors`}
                  >
                    <td className="whitespace-nowrap px-4 py-3 font-bold text-brand-blue">{product.sku}</td>
                    <td className="px-4 py-3">
                      <div className="font-bold">{product.name}</div>
                      {!isCliente && product.description && <p className="mt-0.5 max-w-sm text-xs text-ink-muted">{product.description}</p>}
                    </td>
                    {!isCliente && isDirector && <td className="whitespace-nowrap px-4 py-3 text-xs font-semibold text-ink-muted">{product.clase ?? '—'}</td>}
                    <td className="whitespace-nowrap px-4 py-3 text-ink-muted">{product.family}</td>
                    {!isCliente && user?.country !== 'GT' && <td className="whitespace-nowrap px-4 py-3 text-ink-muted">{product.division ?? '—'}</td>}
                    <td className="whitespace-nowrap px-4 py-3 text-ink-muted">{product.presentation}</td>
                    {showWarehouseAndLots && (
                      <td className="whitespace-nowrap px-4 py-3 text-xs font-bold text-brand-blue">
                        {product.warehouse || '—'}
                      </td>
                    )}
                    {!effectiveHidePrices && <td className="whitespace-nowrap px-4 py-3 font-bold">{formatMoney(product.price, product.pais || user?.country)}</td>}
                    {!isCliente && <td className="whitespace-nowrap px-4 py-3"><ProductStatus product={product} /></td>}
                    {!isCliente && isDirector && <td className="whitespace-nowrap px-4 py-3 text-xs font-bold text-ink-muted">{product.fechaVencimiento ?? '—'}</td>}
                    {!isCliente && isDirector && (
                      <td className="whitespace-nowrap px-4 py-3">
                        {product.fechaVencimiento && product.estadoVencimiento ? (
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wider ${
                            product.estadoVencimiento === 'VENCIDO'
                              ? 'bg-red-50 text-red-600 border border-red-200 dark:bg-red-950/60 dark:text-red-400'
                              : product.estadoVencimiento === 'POR VENCER'
                              ? 'bg-amber-50 text-amber-600 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-400'
                              : 'bg-emerald-50 text-emerald-600 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-400'
                          }`}>
                            {product.estadoVencimiento}
                          </span>
                        ) : (
                          <span className="text-xs text-ink-muted">—</span>
                        )}
                      </td>
                    )}
                    {showWarehouseAndLots && (
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            handleOpenLots(product);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-surface-soft px-3 py-1.5 text-[11px] font-black uppercase tracking-wider text-brand-blue transition-colors hover:bg-brand-blue/10 dark:bg-slate-800 dark:hover:bg-brand-blue/20"
                        >
                          <Layers size={13} /> Lotes
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
                {!loading && filtered.length === 0 && (
                  <tr>
                    <td colSpan={tableColumns} className="px-4 py-12 text-center text-sm font-semibold text-ink-muted">
                      No se encontraron productos con los filtros aplicados.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Paginación compacta en Desktop/Tablet */}
          {!loading && !error && totalCount > 0 && (
            <div className="hidden shrink-0 items-center justify-between gap-3 pt-3 md:flex">
              <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                Mostrando {filtered.length} de {totalCount.toLocaleString('en-US')} productos
                {products.length < totalCount ? ` (${products.length.toLocaleString('en-US')} cargados)` : ''}
              </p>
              {hasMore && (
                <button
                  type="button"
                  onClick={handleLoadMore}
                  disabled={loadingMore}
                  className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-brand-blue/30 bg-brand-blue/10 px-4 py-2 text-xs font-black uppercase tracking-wider text-brand-blue hover:bg-brand-blue hover:text-white transition-colors disabled:opacity-50"
                >
                  {loadingMore && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
                  {loadingMore
                    ? 'Cargando más productos…'
                    : `Cargar más productos (${(totalCount - products.length).toLocaleString('en-US')} restantes)`}
                </button>
              )}
            </div>
          )}

          {/* Vista Lista compacta en Móvil (< md) */}
          <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto pb-2 md:hidden">
            {loading ? Array.from({ length: 6 }, (_, idx) => (
              <div key={idx} className="p-4 rounded-2xl border border-surface-border dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm space-y-2">
                <Skeleton className="h-4 w-1/3" />
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-3 w-1/2" />
              </div>
            )) : error ? (
              <ErrorState message={error} onRetry={() => void fetchProductsPage(1, selectedCategory, debouncedSearch, false)} />
            ) : filtered.length === 0 ? (
              <div className="py-16 text-center bg-white dark:bg-slate-900 border border-surface-border dark:border-slate-800 rounded-3xl p-8">
                <PackageOpen size={44} className="mx-auto mb-3 text-slate-300 dark:text-slate-600" />
                <p className="font-bold text-slate-800 dark:text-white">Sin productos encontrados</p>
                <p className="text-xs text-slate-400 mt-1">Pruebe seleccionando otra bodega o categoría.</p>
              </div>
            ) : filtered.map(product => (
              <article 
                key={product.id} 
                className="rounded-2xl border border-surface-border dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm transition-all hover:border-brand-blue/40"
              >
                <div className="flex items-start justify-between gap-2 mb-1.5">
                  <span className="px-2.5 py-0.5 bg-brand-blue/10 text-brand-blue rounded-full text-[10px] font-black uppercase tracking-wider">
                    {product.sku}
                  </span>
                  {!isCliente && <ProductStatus product={product} />}
                </div>

                <h3 className="text-sm font-black text-slate-800 dark:text-white leading-tight">
                  {product.name}
                </h3>
                
                {!isCliente && product.description && (
                  <p className="text-xs text-slate-400 font-medium line-clamp-2 mt-1 leading-relaxed">
                    {product.description}
                  </p>
                )}

                <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                  <span>
                    <strong className="font-bold text-slate-700 dark:text-slate-300">Familia:</strong> {product.family || '—'}
                  </span>
                  <span>
                    <strong className="font-bold text-slate-700 dark:text-slate-300">Presentación:</strong> {product.presentation || '—'}
                  </span>
                </div>

                {!isCliente && isDirector && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                    {product.clase && (
                      <span className="rounded-lg bg-surface-soft dark:bg-slate-800 px-2 py-0.5 text-ink-muted dark:text-slate-300">
                        {product.clase}
                      </span>
                    )}
                    <span className="rounded-lg bg-surface-soft dark:bg-slate-800 px-2 py-0.5 text-ink-muted dark:text-slate-300">
                      Vence: {product.fechaVencimiento ?? '—'}
                    </span>
                    {product.fechaVencimiento && product.estadoVencimiento && (
                      <span className={`rounded-lg px-2 py-0.5 font-black uppercase tracking-wider ${
                        product.estadoVencimiento === 'VENCIDO'
                          ? 'bg-red-50 text-red-600 border border-red-200 dark:bg-red-950/60 dark:text-red-400'
                          : product.estadoVencimiento === 'POR VENCER'
                          ? 'bg-amber-50 text-amber-600 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-400'
                          : 'bg-emerald-50 text-emerald-600 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-400'
                      }`}>
                        {product.estadoVencimiento}
                      </span>
                    )}
                  </div>
                )}

                {!isCliente && (
                  <div className="mt-3 pt-2.5 border-t border-surface-border dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-4">
                      {!effectiveHidePrices && (
                        <div>
                          <span className="text-[9px] font-bold text-slate-400 uppercase block">Precio Base</span>
                          <strong className="text-sm font-black text-slate-800 dark:text-white">
                            {formatMoney(product.price, product.pais || user?.country)}
                          </strong>
                        </div>
                      )}
                      <div>
                        <span className="text-[9px] font-bold text-slate-400 uppercase block">Bodega</span>
                        <span className="font-bold text-brand-blue">{product.warehouse || '—'}</span>
                      </div>
                    </div>

                    {showWarehouseAndLots && (
                      <button
                        type="button"
                        onClick={() => handleOpenLots(product)}
                        className="shrink-0 px-3 py-2 bg-surface-soft dark:bg-slate-800 hover:bg-brand-blue/10 dark:hover:bg-brand-blue/20 text-brand-blue font-black text-[10px] uppercase tracking-wider rounded-xl flex items-center gap-1.5 transition-colors"
                      >
                        <Layers size={13} /> Existencias & Lotes
                      </button>
                    )}
                  </div>
                )}
              </article>
            ))}

            {!loading && !error && totalCount > 0 && (
              <div className="mt-3 flex flex-col items-center gap-2.5 pb-4">
                <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                  Mostrando {filtered.length} de {totalCount.toLocaleString('en-US')} productos
                  {products.length < totalCount ? ` (${products.length.toLocaleString('en-US')} cargados)` : ''}
                </p>
                {hasMore && (
                  <button
                    type="button"
                    onClick={handleLoadMore}
                    disabled={loadingMore}
                    className="inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl border border-brand-blue/30 bg-brand-blue/10 px-6 py-2.5 text-xs font-black uppercase tracking-wider text-brand-blue hover:bg-brand-blue hover:text-white transition-colors disabled:opacity-50"
                  >
                    {loadingMore && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
                    {loadingMore
                      ? 'Cargando más productos…'
                      : `Cargar más productos (${(totalCount - products.length).toLocaleString('en-US')} restantes)`}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

      </div>

      {/* Modal de Filtros */}
      {canFilterInventory && <BottomSheet open={showFilters} title="Filtros de Inventario" onClose={() => setShowFilters(false)}>
        <div className="space-y-6">
          <fieldset>
            <legend className="mb-3 text-[10px] font-black uppercase tracking-widest text-slate-400">Disponibilidad en Existencia</legend>
            <div className="grid grid-cols-3 gap-2">
              {(['all', 'in', 'out'] as const).map(value => (
                <button 
                  key={value} 
                  type="button" 
                  onClick={() => setFilterStock(value)} 
                  className={`py-3 rounded-2xl border text-xs font-black uppercase transition-all ${
                    filterStock === value 
                      ? 'border-brand-blue bg-brand-blue text-white shadow-sm' 
                      : 'border-surface-border dark:border-slate-800 bg-surface-soft dark:bg-slate-800 text-slate-400'
                  }`}
                >
                  {value === 'all' ? 'Todos' : value === 'in' ? 'Con Stock' : 'Agotados'}
                </button>
              ))}
            </div>
          </fieldset>

          <button 
            type="button" 
            onClick={() => setShowFilters(false)} 
            className="w-full py-4 rounded-2xl bg-brand-blue text-xs font-black uppercase tracking-widest text-white shadow-md shadow-brand-blue/20"
          >
            Aplicar Filtros
          </button>
        </div>
      </BottomSheet>}

      {/* Modal de Ficha de Producto y Existencias desde BD (solo Staff/Promotor, nunca Cliente) */}
      {!isCliente && <BottomSheet
        open={Boolean(viewingLotsProduct)}
        title={`Ficha de Existencias`}
        onClose={() => setViewingLotsProduct(null)}
      >
        {viewingLotsProduct && (
          <div className="space-y-5 pb-4">
            
            <div className="border-b border-surface-border dark:border-slate-800 pb-3">
              <span className="text-[10px] font-black uppercase tracking-widest text-brand-blue">
                {viewingLotsProduct.sku} · {viewingLotsProduct.warehouse}
              </span>
              <h3 className="text-base font-black text-slate-800 dark:text-white mt-1 leading-tight">
                {viewingLotsProduct.name}
              </h3>
              <p className="text-xs font-bold text-slate-400 mt-1">
                Presentación: {viewingLotsProduct.presentation} · Familia: {viewingLotsProduct.family}
              </p>
            </div>

            <div className="space-y-3">
              <p className="text-[11px] font-black uppercase tracking-widest text-slate-800 dark:text-slate-200">
                Existencias disponibles
              </p>

              <div className="p-4 bg-white dark:bg-slate-900 border border-surface-border dark:border-slate-800 rounded-2xl shadow-sm space-y-2">
                <div className="flex items-center justify-between">
                  <span className="px-2.5 py-0.5 bg-brand-blue/10 text-brand-blue font-black text-xs rounded-lg">
                    Código {viewingLotsProduct.sku}
                  </span>
                  <strong className="text-sm font-black text-emerald-600 dark:text-emerald-400">
                    Stock: {viewingLotsProduct.stock.toLocaleString()} unidades
                  </strong>
                </div>

                <div className="flex items-center justify-between text-xs text-slate-400 pt-1">
                  <span className="flex items-center gap-1.5">
                    <Warehouse size={13} className="text-brand-blue" /> {viewingLotsProduct.warehouse}
                  </span>
                  {!effectiveHidePrices && (
                    <span className="flex items-center gap-1.5 font-bold text-brand-blue">
                      Precio: {formatMoney(viewingLotsProduct.price, viewingLotsProduct.pais || user?.country)}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Información de Lote y Vencimiento (solo datos reales del ERP) */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-black uppercase tracking-widest text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <Tag size={13} className="text-brand-blue" /> Control de Lote y Vencimiento
                </p>
                {(viewingLotsProduct.family === 'Agrícola' || viewingLotsProduct.family === 'Veterinaria') && (
                  <span className="text-[10px] font-black text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/60 px-2 py-0.5 rounded-md flex items-center gap-1">
                    <AlertTriangle size={11} /> Control de lote
                  </span>
                )}
              </div>

              <div className="p-4 bg-slate-50 dark:bg-slate-900/90 border border-surface-border dark:border-slate-800 rounded-2xl space-y-3">
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Número de Lote</span>
                    <strong className="font-black text-slate-800 dark:text-white">
                      {viewingLotsProduct.lote || 'Sin lote registrado'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Saldo del Lote</span>
                    <strong className="font-black text-emerald-600 dark:text-emerald-400">
                      {viewingLotsProduct.stock} {viewingLotsProduct.presentation || 'unidades'}
                    </strong>
                  </div>
                </div>

                <div className="border-t border-slate-200/80 dark:border-slate-800 pt-2 flex items-center justify-between">
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase block flex items-center gap-1">
                      <Calendar size={12} /> Fecha de Vencimiento
                    </span>
                    <strong className="text-xs font-black text-slate-800 dark:text-white">
                      {viewingLotsProduct.fechaVencimiento || 'Sin fecha registrada'}
                    </strong>
                  </div>
                  <div>
                    {viewingLotsProduct.fechaVencimiento && viewingLotsProduct.estadoVencimiento ? (
                      <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-black uppercase ${
                        viewingLotsProduct.estadoVencimiento === 'VENCIDO'
                          ? 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-400'
                          : viewingLotsProduct.estadoVencimiento === 'POR VENCER'
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-400'
                          : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-400'
                      }`}>
                        ● {viewingLotsProduct.estadoVencimiento}
                      </span>
                    ) : (
                      <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                        No aplica
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setViewingLotsProduct(null)}
              className="w-full py-4 bg-brand-blue text-white font-black text-xs uppercase tracking-widest rounded-2xl shadow-md transition-all"
            >
              Cerrar Ficha
            </button>

          </div>
        )}
      </BottomSheet>}

    </div>
  );
}
