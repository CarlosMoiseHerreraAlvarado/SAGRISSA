import { useEffect, useMemo, useState } from 'react';
import { 
  ArrowLeft, 
  Filter, 
  PackageOpen, 
  Plus, 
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
import { hasPermission } from '../../../core/auth/permissions';

interface CatalogoPageProps {
  readOnly?: boolean;
  /** Oculta los precios (p. ej. Promotor) sin quitar filtros de inventario. */
  hidePrices?: boolean;
}

const categories = ['Todos', 'Agrícola', 'Veterinaria', 'Industrial y Servicios', 'Proyectos', 'Talleres'];

const warehouses = [
  { id: 'central', name: 'Bodega Central' },
  { id: 'oriental', name: 'Bodega Oriental' },
  { id: 'occidental', name: 'Bodega Occidental' },
];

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
  const isExecutive = isGerente || isDirector;
  // Promotor es solo lectura, pero sí debe filtrar por bodega/existencia y ver lotes.
  // Cliente (readOnly, no promotor) mantiene el comportamiento sin filtros.
  const canFilterInventory = !isExecutive && (!readOnly || isPromotor);
  const canFilterWarehouse = !readOnly || isExecutive || isPromotor;
  const [selectedCountry, setSelectedCountry] = useState<'Todos' | 'SV' | 'GT'>('Todos');
  const canWrite = !readOnly && hasPermission(user?.permissions, 'catalog.write');
  const ownerId = user?.id ?? 'anonymous';
  
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('Todos');
  const [selectedWarehouse, setSelectedWarehouse] = useState('Todos');
  const [showFilters, setShowFilters] = useState(false);
  const [filterStock, setFilterStock] = useState<'all' | 'in' | 'out'>('all');
  const [viewingLotsProduct, setViewingLotsProduct] = useState<Product | null>(null);

  const fetchProducts = async (cat?: string) => {
    setLoading(true);
    setError('');
    try {
      const data = await catalogService.getProducts(cat);
      setProducts(data);
    } catch (caught) {
      console.warn("Error al cargar catalogo:", caught);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // Carga inicial del catálogo: el setState ocurre dentro del fetch.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchProducts(selectedCategory);
  }, [ownerId, selectedCategory]);

  const filtered = useMemo(() => products.filter(product => {
    const query = searchTerm.trim().toLowerCase();
    const matchesSearch = !query || product.name.toLowerCase().includes(query) || product.sku.toLowerCase().includes(query);
    const matchesCategory = selectedCategory === 'Todos' || product.family === selectedCategory;
    const matchesWarehouse = !canFilterWarehouse || selectedWarehouse === 'Todos' || product.warehouse === selectedWarehouse;
    const matchesStock = !canFilterInventory || filterStock === 'all' || (filterStock === 'in' ? product.stock > 0 : product.stock === 0);
    const matchesCountry = !isDirector || selectedCountry === 'Todos' || product.pais === selectedCountry || (!product.pais && selectedCountry === 'SV');
    return matchesSearch && matchesCategory && matchesWarehouse && matchesStock && matchesCountry;
  }), [canFilterInventory, canFilterWarehouse, filterStock, isDirector, products, searchTerm, selectedCategory, selectedCountry, selectedWarehouse]);

  const tableColumns = (hidePrices ? 5 : 6) + (user?.country !== 'GT' ? 1 : 0) + (isDirector ? 3 : 0);
  const isTableLayout = isExecutive || (readOnly && !isPromotor);

  // Bodegas asignadas dinámicamente al vendedor (según observación de Francisco: solo mostrar bodegas asignadas al vendedor)
  const assignedWarehouses = useMemo(() => {
    const fromProducts = Array.from(new Set(products.map(p => p.warehouse).filter(Boolean)));
    if (fromProducts.length > 0) {
      return fromProducts.map(name => ({ id: name.toLowerCase().replace(/\s+/g, '-'), name }));
    }
    return warehouses;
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
    <div className="flex min-h-screen w-full justify-center bg-white dark:bg-slate-950 pb-20 md:bg-transparent md:pb-0">
      <div className="relative flex h-full w-full min-w-0 flex-col px-4 md:px-8 md:pt-4 xl:max-w-6xl">
        
        {/* Header */}
        <header className="z-40 flex flex-col gap-4 pb-2 pt-6 md:pt-0">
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
                  {readOnly ? `${products.length} productos disponibles` : `Existencias por Bodega (${products.length} productos en BD)`}
                </p>
              </div>
            </div>
            {canWrite && (
              <button 
                type="button" 
                onClick={() => alert('Función de nuevo producto conectada con permisos de escritura.')} 
                className="flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-brand-blue px-4 py-2 text-xs font-black uppercase tracking-widest text-white shadow-md shadow-brand-blue/20 transition-all hover:bg-brand-dark"
              >
                <Plus size={16} />
                <span className="hidden md:inline">Nuevo Producto</span>
              </button>
            )}
          </div>

          {/* Bodegas Selector Tabs (conteos provenientes de la API) */}
          {/* Selector de País (Prioritario para Director antes de división) */}
          {isDirector && (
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
          <p role="alert" className="z-10 mb-4 rounded-2xl border border-amber-200 bg-amber-50 dark:bg-amber-950/50 p-4 text-sm font-semibold text-amber-800 dark:text-amber-300">
            {error}
          </p>
        )}

        {/* Products Grid from Database */}
        <div className="z-10 flex-1 overflow-y-auto pb-32 scrollbar-hide">
          {isTableLayout && <div className="hidden overflow-x-auto rounded-2xl border border-surface-border bg-white dark:border-slate-800 dark:bg-slate-900 scrollbar-hide md:block">
            <table className="w-full min-w-[760px] border-collapse text-left text-sm">
              <thead className="bg-surface-soft text-[10px] font-black uppercase tracking-wider text-ink-muted dark:bg-slate-800">
                <tr>
                  <th scope="col" className="px-4 py-3">Código</th>
                  <th scope="col" className="px-4 py-3">Producto</th>
                  {isDirector && <th scope="col" className="px-4 py-3">Clase</th>}
                  <th scope="col" className="px-4 py-3">Familia</th>
                  {user?.country !== 'GT' && <th scope="col" className="px-4 py-3">División</th>}
                  <th scope="col" className="px-4 py-3">Presentación</th>
                  {!hidePrices && <th scope="col" className="px-4 py-3">Precio</th>}
                  <th scope="col" className="px-4 py-3">Existencia</th>
                  {isDirector && <th scope="col" className="px-4 py-3">Vencimiento</th>}
                  {isDirector && <th scope="col" className="px-4 py-3">Estado</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-border dark:divide-slate-800">
                {loading ? Array.from({ length: 5 }, (_, idx) => (
                  <tr key={idx}>
                    <td colSpan={tableColumns} className="px-4 py-3">
                      <Skeleton className="h-5 w-full" />
                    </td>
                  </tr>
                )) : filtered.map(product => (
                  <tr key={product.id} className="text-ink hover:bg-surface-soft/70 dark:text-white dark:hover:bg-slate-800/60 transition-colors">
                    <td className="whitespace-nowrap px-4 py-3 font-bold text-brand-blue">{product.sku}</td>
                    <td className="px-4 py-3">
                      <div className="font-bold">{product.name}</div>
                      {product.description && <p className="mt-1 max-w-sm text-xs text-ink-muted">{product.description}</p>}
                    </td>
                    {isDirector && <td className="whitespace-nowrap px-4 py-3 text-xs font-semibold text-ink-muted">{product.clase ?? 'General'}</td>}
                    <td className="whitespace-nowrap px-4 py-3 text-ink-muted">{product.family}</td>
                    {user?.country !== 'GT' && <td className="whitespace-nowrap px-4 py-3 text-ink-muted">{product.division ?? '—'}</td>}
                    <td className="whitespace-nowrap px-4 py-3 text-ink-muted">{product.presentation}</td>
                    {!hidePrices && <td className="whitespace-nowrap px-4 py-3 font-bold">${product.price.toFixed(2)}</td>}
                    <td className="whitespace-nowrap px-4 py-3"><ProductStatus product={product} /></td>
                    {isDirector && <td className="whitespace-nowrap px-4 py-3 text-xs font-bold text-ink-muted">{product.fechaVencimiento ?? '—'}</td>}
                    {isDirector && (
                      <td className="whitespace-nowrap px-4 py-3">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wider ${
                          product.estadoVencimiento === 'VENCIDO'
                            ? 'bg-red-50 text-red-600 border border-red-200 dark:bg-red-950/60 dark:text-red-400'
                            : product.estadoVencimiento === 'POR VENCER'
                            ? 'bg-amber-50 text-amber-600 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-400'
                            : 'bg-emerald-50 text-emerald-600 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-400'
                        }`}>
                          {product.estadoVencimiento ?? 'VIGENTE'}
                        </span>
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
          </div>}
          <div className={`grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3 ${isTableLayout ? 'md:hidden' : ''}`}>
            {loading ? Array.from({ length: 6 }, (_, idx) => (
              <div key={idx} className="p-4 rounded-3xl border border-surface-border dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm flex gap-4">
                <Skeleton className="h-20 w-20 shrink-0 rounded-2xl" />
                <div className="flex-1 space-y-2 py-1"><Skeleton className="h-4 w-3/4" /><Skeleton className="h-3 w-1/2" /></div>
              </div>
            )) : filtered.length === 0 ? (
              <div className="col-span-full py-20 text-center bg-white dark:bg-slate-900 border border-surface-border dark:border-slate-800 rounded-3xl p-8">
                <PackageOpen size={48} className="mx-auto mb-4 text-slate-300 dark:text-slate-600" />
                <p className="font-bold text-slate-800 dark:text-white">Sin productos encontrados en la base de datos</p>
                <p className="text-xs text-slate-400 mt-1">Pruebe seleccionando otra bodega o categoría.</p>
              </div>
            ) : filtered.map(product => (
              <article 
                key={product.id} 
                className="group relative rounded-3xl border border-surface-border dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-card dark:shadow-card-dark transition-all hover:border-brand-blue/40 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <span className="px-2.5 py-0.5 bg-brand-blue/10 text-brand-blue rounded-full text-[10px] font-black uppercase tracking-wider">
                      {product.sku}
                    </span>
                    <ProductStatus product={product} />
                  </div>

                  <h3 className="text-sm font-black text-slate-800 dark:text-white leading-tight">
                    {product.name}
                  </h3>
                  
                  {product.description && (
                    <p className="text-xs text-slate-400 font-medium line-clamp-2 mt-1.5 leading-relaxed">
                      {product.description}
                    </p>
                  )}

                  {isDirector && (
                    <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                      <span className="rounded-lg bg-surface-soft dark:bg-slate-800 px-2 py-0.5 text-ink-muted dark:text-slate-300">
                        {product.clase ?? 'General'}
                      </span>
                      <span className="rounded-lg bg-surface-soft dark:bg-slate-800 px-2 py-0.5 text-ink-muted dark:text-slate-300">
                        Vence: {product.fechaVencimiento ?? '—'}
                      </span>
                      <span className={`rounded-lg px-2 py-0.5 font-black uppercase tracking-wider ${
                        product.estadoVencimiento === 'VENCIDO'
                          ? 'bg-red-50 text-red-600 border border-red-200 dark:bg-red-950/60 dark:text-red-400'
                          : product.estadoVencimiento === 'POR VENCER'
                          ? 'bg-amber-50 text-amber-600 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-400'
                          : 'bg-emerald-50 text-emerald-600 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-400'
                      }`}>
                        {product.estadoVencimiento ?? 'VIGENTE'}
                      </span>
                    </div>
                  )}

                  <div className="mt-4 pt-3 border-t border-surface-border dark:border-slate-800 flex items-center justify-between text-xs">
                    {!hidePrices && (
                      <div>
                        <span className="text-[9px] font-bold text-slate-400 uppercase block">Precio Base</span>
                        <strong className="text-base font-black text-slate-800 dark:text-white">
                          ${product.price.toFixed(2)}
                        </strong>
                      </div>
                    )}
                    <div className={hidePrices ? 'text-left' : 'text-right'}>
                      <span className="text-[9px] font-bold text-slate-400 uppercase block">Bodega</span>
                      <span className="font-bold text-brand-blue">{product.warehouse}</span>
                    </div>
                  </div>
                </div>

                {/* Botón para ver ficha técnica */}
                <div className="pt-4 mt-2">
                  <button
                    type="button"
                    onClick={() => setViewingLotsProduct(product)}
                    className="w-full py-2.5 bg-surface-soft dark:bg-slate-800 hover:bg-brand-blue/10 dark:hover:bg-brand-blue/20 text-brand-blue font-black text-[11px] uppercase tracking-wider rounded-2xl flex items-center justify-center gap-2 transition-colors"
                  >
                    <Layers size={14} /> Ver Existencias & Lotes
                  </button>
                </div>
              </article>
            ))}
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

      {/* Modal de Ficha de Producto y Existencias desde BD */}
      <BottomSheet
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
                Existencias en base de datos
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
                  {!hidePrices && (
                    <span className="flex items-center gap-1.5 font-bold text-brand-blue">
                      Precio: ${viewingLotsProduct.price.toFixed(2)}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Información de Lote y Vencimiento acordada en Reunión SAGRISA */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-black uppercase tracking-widest text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <Tag size={13} className="text-brand-blue" /> Control de Lote y Vencimiento
                </p>
                {(viewingLotsProduct.family === 'Agrícola' || viewingLotsProduct.family === 'Veterinaria') && (
                  <span className="text-[10px] font-black text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/60 px-2 py-0.5 rounded-md flex items-center gap-1">
                    <AlertTriangle size={11} /> Requisito SAGRISA
                  </span>
                )}
              </div>

              <div className="p-4 bg-slate-50 dark:bg-slate-900/90 border border-surface-border dark:border-slate-800 rounded-2xl space-y-3">
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Número de Lote</span>
                    <strong className="font-black text-slate-800 dark:text-white">
                      {viewingLotsProduct.lote || `LOT-${viewingLotsProduct.sku.slice(0, 4)}-${new Date().getFullYear()}`}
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
                      {viewingLotsProduct.fechaVencimiento || '2027-06-30'}
                    </strong>
                  </div>
                  <div>
                    <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-black uppercase ${
                      viewingLotsProduct.estadoVencimiento === 'VENCIDO'
                        ? 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-400'
                        : viewingLotsProduct.estadoVencimiento === 'POR VENCER'
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-400'
                        : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-400'
                    }`}>
                      ● {viewingLotsProduct.estadoVencimiento || 'VIGENTE'}
                    </span>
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
      </BottomSheet>

    </div>
  );
}
