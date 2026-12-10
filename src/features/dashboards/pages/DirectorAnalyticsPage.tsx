import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  ArrowLeft, 
  Globe, 
  TrendingUp, 
  PieChart, 
  FileDown, 
  Loader2, 
  Users, 
  Search, 
  Target,
} from 'lucide-react';
import { MobilePage } from '../../../core/layout/MobilePage';
import { Skeleton } from '../../../core/ui/Skeleton';
import { useAuth } from '../../../core/hooks/useAuth';
import { 
  getBusinessAnalytics, 
  type BusinessAnalytics, 
  type TopClientItem, 
  type ArticleClassItem, 
  type BudgetComparisonItem 
} from '../services/analytics.service';
import { reportsService } from '../services/reports.service';

const fmtMoney = (value: number, currency?: string) => {
  const symbol = currency?.toUpperCase() === 'GTQ' ? 'Q' : '$';
  return `${symbol}${Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

export default function DirectorAnalyticsPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [data, setData] = useState<BusinessAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState('');

  // Filtros interactivos para Top Clientes
  const [topClientCountry, setTopClientCountry] = useState<'all' | 'SV' | 'GT'>('all');
  const [searchClient, setSearchClient] = useState('');

  // Pestaña de presupuesto (por País o por Área)
  const [budgetTab, setBudgetTab] = useState<'country' | 'area'>('country');

  useEffect(() => {
    let mounted = true;
    getBusinessAnalytics()
      .then((res) => {
        if (mounted) {
          setData(res);
          setLoading(false);
        }
      })
      .catch((caught) => {
        if (mounted) {
          setError(caught instanceof Error ? caught.message : 'No fue posible cargar la analítica comercial.');
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => { mounted = false; };
  }, []);

  const handleExport = async (reportId: 'orders' | 'invoices') => {
    setIsExporting(true);
    setError('');
    try {
      await reportsService.downloadReport({
        id: reportId,
        title: reportId === 'orders' ? 'Listado_Pedidos_SAGRISA' : 'Listado_Facturas_SAGRISA',
        type: 'CSV',
        size: 'CSV',
        date: new Date().toISOString().split('T')[0],
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'No fue posible exportar el reporte.');
    } finally {
      setIsExporting(false);
    }
  };

  const regionalCollections = useMemo(() => data?.regionalCollections ?? [], [data]);
  const topClientsList: TopClientItem[] = useMemo(() => data?.topClients ?? [], [data]);

  const filteredTopClients = useMemo(() => {
    return topClientsList.filter(client => {
      const matchCountry = topClientCountry === 'all' || client.country === topClientCountry;
      const q = searchClient.trim().toLowerCase();
      const matchQuery = !q || client.name.toLowerCase().includes(q) || client.code.toLowerCase().includes(q) || (client.clientClass?.toLowerCase().includes(q) ?? false);
      return matchCountry && matchQuery;
    });
  }, [topClientsList, topClientCountry, searchClient]);

  const articleClassesList: ArticleClassItem[] = useMemo(() => data?.articleClasses ?? [], [data]);
  const budgetByCountryList: BudgetComparisonItem[] = useMemo(() => data?.budgetByCountry ?? [], [data]);
  const budgetByAreaList: BudgetComparisonItem[] = useMemo(() => data?.budgetByArea ?? [], [data]);

  const roleSubtitle = user?.role === 'gerente' && user?.division
    ? `Alcance Gerencial · División ${user.division}`
    : 'Visión Estratégica Regional · Dirección General';

  return (
    <MobilePage>
      {/* Pattern Background strictly following brand guidelines */}
      <svg className="absolute top-0 right-10 w-24 h-32 pointer-events-none opacity-40 z-0" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M 0 0 Q 10 60 70 40 Q 90 30 100 40" stroke="#00A9F4" strokeWidth="2.5" strokeDasharray="6 6" fill="none"/>
      </svg>

      {/* Header */}
      <header className="px-6 md:px-0 pt-16 md:pt-0 pb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 z-10 relative">
        <div className="flex items-center gap-3">
          <button 
            type="button" 
            onClick={() => navigate(-1)} 
            className="p-2 -ml-2 rounded-2xl bg-white dark:bg-slate-900 border border-surface-border dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-brand-blue transition-all shadow-sm"
            aria-label="Volver"
          >
            <ArrowLeft size={20} />
          </button>
          <div>
            <h1 className="text-xl md:text-2xl font-black text-ink dark:text-white tracking-tight">
              Reportes & Analytics
            </h1>
            <p className="text-[10px] font-black uppercase tracking-widest text-brand-blue">
              {roleSubtitle}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 self-end sm:self-auto">
          <button 
            type="button"
            onClick={() => handleExport('orders')}
            disabled={isExporting}
            className="px-3 py-2.5 bg-white dark:bg-slate-900 border border-surface-border dark:border-slate-800 text-slate-600 dark:text-slate-300 rounded-2xl text-[11px] font-black uppercase tracking-wider hover:text-brand-blue hover:bg-brand-blue/5 transition-all shadow-sm disabled:opacity-50 flex items-center gap-1.5"
            title="Descargar pedidos en CSV"
          >
            {isExporting ? <Loader2 size={16} className="animate-spin text-brand-blue" /> : <FileDown size={16} />}
            <span className="hidden sm:inline">Pedidos CSV</span>
          </button>
          <button 
            type="button"
            onClick={() => handleExport('invoices')}
            disabled={isExporting}
            className="px-4 py-2.5 bg-brand-blue text-white rounded-2xl text-[11px] font-black uppercase tracking-widest hover:bg-brand-blue/90 shadow-md shadow-brand-blue/20 transition-all disabled:opacity-50"
          >
            {isExporting ? 'Procesando...' : 'Facturas CSV'}
          </button>
        </div>
      </header>

      <div className="flex flex-col gap-8 px-6 md:px-0 z-10 relative pb-28">
        {error && (
          <p role="alert" className="rounded-2xl bg-red-50 dark:bg-red-950/60 p-4 text-sm font-semibold text-red-700 dark:text-red-300">
            {error}
          </p>
        )}

        {/* 1. SECCIÓN: COBROS REGIONALES POR PAÍS (INCLUIR GRÁFICOS) */}
        <section className="bg-white dark:bg-slate-900 border border-surface-border dark:border-slate-800 rounded-3xl p-6 md:p-8 shadow-card dark:shadow-card-dark space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-surface-border dark:border-slate-800">
            <div>
              <span className="text-[10px] font-black text-brand-blue uppercase tracking-widest">
                Distribución Regional de Recaudación
              </span>
              <h2 className="text-xl md:text-2xl font-black text-ink dark:text-white mt-0.5">
                Cobros Regionales por país
              </h2>
            </div>
            <div className="text-right">
              <span className="text-[10px] font-bold text-slate-400 uppercase block">Recaudación por Moneda</span>
              <div className="flex flex-wrap justify-end gap-3 mt-0.5">
                {regionalCollections.map((reg) => (
                  <strong key={reg.country} className="text-sm font-black text-emerald-600">
                    {reg.country.includes('SV') ? 'SV: ' : 'GT: '}
                    {fmtMoney(reg.totalAmount, reg.country.includes('GT') ? 'GTQ' : 'USD')}
                  </strong>
                ))}
              </div>
            </div>
          </div>

          {/* Gráfico comparativo de barras apiladas / progreso por país */}
          <div className="space-y-5">
            {loading ? (
              Array(2).fill(0).map((_, i) => <Skeleton key={i} className="h-20 w-full rounded-2xl" />)
            ) : (
              regionalCollections.map((reg) => (
                <div key={reg.country} className="p-4 rounded-2xl bg-surface-soft/60 dark:bg-slate-800/50 border border-surface-border dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <span className="text-sm">{reg.country.includes('SV') ? '🇸🇻' : '🇬🇹'}</span>
                      <strong className="font-black text-ink dark:text-white">{reg.country}</strong>
                      {typeof reg.count === 'number' && reg.count > 0 && <span className="text-[10px] text-slate-400">({reg.count.toLocaleString()} cobros)</span>}
                    </div>
                    <div className="flex items-center gap-3">
                      <strong className="text-sm font-black text-brand-blue">{fmtMoney(reg.totalAmount, reg.country.includes('GT') ? 'GTQ' : 'USD')}</strong>
                      <span className="text-xs font-black px-2 py-0.5 rounded-full bg-brand-blue/10 text-brand-blue">
                        {reg.percentage}%
                      </span>
                    </div>
                  </div>
                  {/* Barra de progreso visual */}
                  <div className="h-3 w-full bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                    <div 
                      className={`h-full rounded-full transition-all duration-500 ${reg.country.includes('SV') ? 'bg-brand-blue' : 'bg-emerald-500'}`}
                      style={{ width: `${Math.max(8, reg.percentage)}%` }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* 2. SECCIÓN: TENDENCIA SEMESTRAL (EXPLICACIÓN Y COMPARATIVO FACTURADO VS COBRADO) */}
        <section className="bg-white dark:bg-slate-900 border border-surface-border dark:border-slate-800 rounded-3xl p-6 md:p-8 shadow-card dark:shadow-card-dark space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-surface-border dark:border-slate-800">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-brand-blue/10 text-brand-blue flex items-center justify-center font-black">
                <TrendingUp size={20} />
              </div>
              <div>
                <h3 className="text-lg font-black text-ink dark:text-white uppercase tracking-wider">
                  Tendencia Semestral
                </h3>
                <p className="text-xs text-slate-400 font-medium">
                  Evolución cronológica de los últimos 6 meses: Facturación vs. Cobranza
                </p>
              </div>
            </div>

            {/* Leyenda explicativa */}
            <div className="flex items-center gap-4 text-xs font-bold">
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-full bg-brand-blue inline-block" />
                <span className="text-ink dark:text-slate-300">Ventas Facturadas</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-full bg-emerald-500 inline-block" />
                <span className="text-ink dark:text-slate-300">Cobros Efectivos</span>
              </div>
            </div>
          </div>

          {/* Gráfico de Barras Dual por Mes */}
          <div className="space-y-4">
            {loading || !data ? (
              <Skeleton className="h-52 w-full rounded-2xl" />
            ) : (
              <div className="h-60 pt-6 pb-2 px-2 flex items-end justify-between gap-3 overflow-x-auto scrollbar-hide">
                {data.sixMonthTrend.map((trend) => {
                  const maxVal = Math.max(
                    ...data.sixMonthTrend.map(t => Math.max(t.invoiced || t.value, t.collected || 0)),
                    1000
                  );
                  const invoicedHeight = ((trend.invoiced || trend.value) / maxVal) * 100;
                  const collectedHeight = ((trend.collected || 0) / maxVal) * 100;

                  return (
                    <div key={trend.period} className="flex-1 min-w-[50px] max-w-[80px] h-full flex flex-col justify-end items-center group">
                      <div className="w-full flex items-end justify-center gap-1.5 h-44">
                        {/* Barra Facturado */}
                        <div 
                          style={{ height: `${Math.max(6, invoicedHeight)}%` }}
                          className="w-1/2 bg-brand-blue hover:bg-brand-blue/80 rounded-t transition-all"
                          title={`Facturado: $${(trend.invoiced || trend.value).toLocaleString()}`}
                        />
                        {/* Barra Cobrado */}
                        <div 
                          style={{ height: `${Math.max(6, collectedHeight)}%` }}
                          className="w-1/2 bg-emerald-500 hover:bg-emerald-400 rounded-t transition-all"
                          title={`Cobrado: $${(trend.collected || 0).toLocaleString()}`}
                        />
                      </div>
                      <span className="mt-2 text-[10px] font-bold text-slate-400 block whitespace-nowrap">
                        {trend.period}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* 3. SECCIÓN: TOP CLIENTES POR PAÍS */}
        <section className="bg-white dark:bg-slate-900 border border-surface-border dark:border-slate-800 rounded-3xl p-6 md:p-8 shadow-card dark:shadow-card-dark space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-surface-border dark:border-slate-800">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-amber-500/10 text-amber-500 flex items-center justify-center font-black">
                <Users size={20} />
              </div>
              <div>
                <h3 className="text-lg font-black text-ink dark:text-white uppercase tracking-wider">
                  Top Clientes Regionales
                </h3>
                <p className="text-xs text-slate-400 font-medium">
                  Clientes líderes por volumen facturado en el periodo
                </p>
              </div>
            </div>

            {/* Selector de país para clientes */}
            <div className="flex items-center gap-1.5 p-1 bg-surface-soft dark:bg-slate-800 rounded-2xl border border-surface-border dark:border-slate-700">
              {(['all', 'SV', 'GT'] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setTopClientCountry(c)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                    topClientCountry === c
                      ? 'bg-brand-blue text-white shadow-sm font-black'
                      : 'text-ink-muted dark:text-slate-400 hover:text-ink'
                  }`}
                >
                  {c === 'all' ? 'Todos' : c === 'SV' ? '🇸🇻 SV' : '🇬🇹 GT'}
                </button>
              ))}
            </div>
          </div>

          {/* Buscador de clientes */}
          <div className="relative">
            <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchClient}
              onChange={(e) => setSearchClient(e.target.value)}
              placeholder="Buscar cliente por nombre, código o clase..."
              className="w-full pl-11 pr-4 py-3 bg-white dark:bg-slate-900 border border-surface-border dark:border-slate-800 rounded-2xl text-xs text-ink dark:text-white placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-brand-blue transition-all"
            />
          </div>

          {/* Tabla de Top Clientes (Mobile friendly con horizontal scroll) */}
          <div className="overflow-x-auto rounded-2xl border border-surface-border dark:border-slate-800 scrollbar-hide">
            <table className="w-full min-w-[620px] text-left text-xs">
              <thead className="bg-surface-soft dark:bg-slate-800 text-[10px] font-black uppercase tracking-wider text-ink-muted dark:text-slate-400">
                <tr>
                  <th scope="col" className="px-4 py-3">#</th>
                  <th scope="col" className="px-4 py-3">Código</th>
                  <th scope="col" className="px-4 py-3">Cliente</th>
                  <th scope="col" className="px-4 py-3">Clase</th>
                  <th scope="col" className="px-4 py-3">País</th>
                  <th scope="col" className="px-4 py-3 text-right">Volumen Acumulado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-border dark:divide-slate-800 bg-white dark:bg-slate-900">
                {filteredTopClients.map((client, idx) => (
                  <tr key={client.code} className="hover:bg-surface-soft/60 dark:hover:bg-slate-800/60 transition-colors">
                    <td className="px-4 py-3 font-black text-slate-400">{idx + 1}</td>
                    <td className="px-4 py-3 font-bold text-brand-blue">{client.code}</td>
                    <td className="px-4 py-3 font-bold text-ink dark:text-white">{client.name}</td>
                    <td className="px-4 py-3 text-ink-muted dark:text-slate-400 text-[11px] font-semibold">{client.clientClass || 'General'}</td>
                    <td className="px-4 py-3">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-brand-blue/10 text-brand-blue">
                        {client.country === 'SV' ? '🇸🇻 SV' : '🇬🇹 GT'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-black text-emerald-600">
                      {fmtMoney(client.totalAmount, client.country === 'GT' ? 'GTQ' : 'USD')}
                    </td>
                  </tr>
                ))}
                {filteredTopClients.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-400 font-semibold">
                      No se encontraron clientes para el filtro aplicado.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* 4. SECCIÓN: CLASES DE ARTÍCULOS (EN LUGAR DE PARTICIPACIÓN FAMILIAS) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          <section className="bg-white dark:bg-slate-900 border border-surface-border dark:border-slate-800 rounded-3xl p-6 md:p-8 shadow-card dark:shadow-card-dark space-y-6">
            <div className="flex items-center gap-3 pb-4 border-b border-surface-border dark:border-slate-800">
              <div className="w-10 h-10 rounded-2xl bg-purple-500/10 text-purple-500 flex items-center justify-center font-black">
                <PieChart size={20} />
              </div>
              <div>
                <h3 className="text-lg font-black text-ink dark:text-white uppercase tracking-wider">
                  Clases de Artículos
                </h3>
                <p className="text-xs text-slate-400 font-medium">
                  Participación de artículos en pedidos del periodo
                </p>
              </div>
            </div>

            <div className="space-y-4">
              {articleClassesList.length === 0 ? (
                <p className="text-xs text-slate-400 font-semibold py-4 text-center">
                  No hay líneas de pedidos registradas en el periodo actual.
                </p>
              ) : articleClassesList.map((item, idx) => (
                <div key={item.className} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-ink dark:text-white flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-brand-blue" style={{ opacity: Math.max(0.25, 1 - idx * 0.12) }} />
                      {item.className}
                    </span>
                    <div className="flex items-center gap-3">
                      {item.amount ? <span className="text-[11px] font-semibold text-slate-400">{fmtMoney(item.amount)}</span> : null}
                      <span className="font-black text-brand-blue">{item.percentage}%</span>
                    </div>
                  </div>
                  <div className="h-2.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div 
                      className="h-full bg-brand-blue rounded-full transition-all"
                      style={{ width: `${item.percentage}%`, opacity: Math.max(0.25, 1 - idx * 0.12) }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* 5. SECCIÓN: PRESUPUESTO POR PAÍS Y PRESUPUESTO POR ÁREAS */}
          <section className="bg-white dark:bg-slate-900 border border-surface-border dark:border-slate-800 rounded-3xl p-6 md:p-8 shadow-card dark:shadow-card-dark space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-surface-border dark:border-slate-800">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center font-black">
                  <Target size={20} />
                </div>
                <div>
                  <h3 className="text-lg font-black text-ink dark:text-white uppercase tracking-wider">
                    Control Presupuestario
                  </h3>
                  <p className="text-xs text-slate-400 font-medium">
                    Presupuesto comercial frente a ventas reales
                  </p>
                </div>
              </div>

              {/* Selector País vs Área */}
              <div className="flex items-center gap-1 p-1 bg-surface-soft dark:bg-slate-800 rounded-2xl border border-surface-border dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setBudgetTab('country')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                    budgetTab === 'country'
                      ? 'bg-brand-blue text-white shadow-sm font-black'
                      : 'text-ink-muted dark:text-slate-400 hover:text-ink'
                  }`}
                >
                  Por País
                </button>
                <button
                  type="button"
                  onClick={() => setBudgetTab('area')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                    budgetTab === 'area'
                      ? 'bg-brand-blue text-white shadow-sm font-black'
                      : 'text-ink-muted dark:text-slate-400 hover:text-ink'
                  }`}
                >
                  Por Área
                </button>
              </div>
            </div>

            {/* Vista seleccionada (País o Área) */}
            <div className="space-y-4">
              {(budgetTab === 'country' ? budgetByCountryList : budgetByAreaList).map((b) => (
                <div key={b.name} className="p-4 rounded-2xl bg-surface-soft/60 dark:bg-slate-800/50 border border-surface-border dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <strong className="font-black text-ink dark:text-white">{b.name}</strong>
                    <div className="flex items-center gap-2">
                      <span className="text-slate-400">Meta: {fmtMoney(b.budget, /GTQ|GUAT|\bGT\b/i.test(b.name) ? 'GTQ' : 'USD')}</span>
                      <span className="font-black text-emerald-600">Ventas: {fmtMoney(b.actual, /GTQ|GUAT|\bGT\b/i.test(b.name) ? 'GTQ' : 'USD')}</span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/10 text-emerald-600">
                        {b.percentage}%
                      </span>
                    </div>
                  </div>
                  <div className="h-2.5 w-full bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                    <div 
                      className="h-full bg-emerald-500 rounded-full transition-all"
                      style={{ width: `${Math.min(100, b.percentage)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Global Insight Card */}
        <div className="bg-brand-blue/5 border border-brand-blue/10 dark:border-slate-800 p-6 md:p-8 rounded-3xl flex items-start gap-4">
          <Globe size={24} className="text-brand-blue shrink-0 mt-0.5" />
          <div>
            <span className="text-[10px] font-black text-brand-blue uppercase tracking-widest block mb-1">
              Visión Ejecutiva Regional
            </span>
            <p className="text-xs md:text-sm font-medium text-slate-700 dark:text-slate-300 leading-relaxed italic">
              "{data?.globalInsight || 'La operación regional de SAGRISA muestra un desempeño sostenido en la cobertura de cobros y facturación de El Salvador y Guatemala.'}"
            </p>
          </div>
        </div>

      </div>
    </MobilePage>
  );
}
