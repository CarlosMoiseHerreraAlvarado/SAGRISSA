import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useAuth } from '../../../core/hooks/useAuth';
import { MobilePage } from '../../../core/layout/MobilePage';
import { Skeleton } from '../../../core/ui/Skeleton';
import { goalsService, formatGoalCurrency, type SellerGoalsSummary } from '../services/goals.service';

type PeriodOption = {
  id: 'mes' | 'T1' | 'T2' | 'T3' | 'T4' | 'anual';
  label: string;
  sublabel: string;
  periodo: 'mensual' | 'trimestral' | 'anual';
  valor?: string;
};

const PERIOD_OPTIONS: PeriodOption[] = [
  { id: 'mes', label: 'Mes actual', sublabel: 'En curso', periodo: 'mensual' },
  { id: 'T1', label: 'T1', sublabel: 'Ene – Mar', periodo: 'trimestral', valor: 'T1' },
  { id: 'T2', label: 'T2', sublabel: 'Abr – Jun', periodo: 'trimestral', valor: 'T2' },
  { id: 'T3', label: 'T3', sublabel: 'Jul – Sep', periodo: 'trimestral', valor: 'T3' },
  { id: 'T4', label: 'T4', sublabel: 'Oct – Dic', periodo: 'trimestral', valor: 'T4' },
  { id: 'anual', label: 'Anual', sublabel: 'Ene – Dic', periodo: 'anual', valor: 'Anual' },
];

export default function VendedorMetasPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [selectedId, setSelectedId] = useState<PeriodOption['id']>('T1');
  const [summary, setSummary] = useState<SellerGoalsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const activeOption = PERIOD_OPTIONS.find(p => p.id === selectedId) ?? PERIOD_OPTIONS[1];

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');

    goalsService
      .getSellerSummary(activeOption.periodo, activeOption.valor)
      .then(data => {
        if (active) setSummary(data);
      })
      .catch(caught => {
        if (active) setError(caught instanceof Error ? caught.message : 'No fue posible cargar tus metas.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [activeOption.periodo, activeOption.valor]);

  const currency = summary?.currency ?? 'USD';

  return (
    <MobilePage>
      {/* Encabezado */}
      <header className="px-6 md:px-0 pt-10 md:pt-0 pb-6 flex items-center gap-3">
        <button
          type="button"
          onClick={() => navigate('/app/vendedor/home')}
          className="p-2.5 rounded-2xl bg-white dark:bg-slate-900 border border-surface-border dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:text-brand-blue transition-colors shadow-sm"
          aria-label="Volver al inicio"
        >
          <ArrowLeft size={18} />
        </button>
        <div>
          <h1 className="text-xl md:text-2xl font-black text-slate-800 dark:text-white tracking-tight">
            Mis Metas
          </h1>
          <p className="text-[11px] font-bold uppercase tracking-widest text-[#00A9F4]">
            {user?.name || 'Vendedor'}{summary?.sellerCode ? ` · ${summary.sellerCode}` : ''}
          </p>
        </div>
      </header>

      {/* Selector de periodo */}
      <div className="min-w-0 px-6 md:px-0 pb-6">
        <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide" role="tablist" aria-label="Periodo de metas">
          {PERIOD_OPTIONS.map(opt => {
            const isSelected = opt.id === selectedId;
            return (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setSelectedId(opt.id)}
                className={`shrink-0 px-4 py-2.5 rounded-2xl border text-left transition-colors ${
                  isSelected
                    ? 'bg-[#00A9F4] border-[#00A9F4] text-white'
                    : 'bg-white dark:bg-slate-900 border-surface-border dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-[#00A9F4]/40'
                }`}
              >
                <span className="block text-xs font-black tracking-tight">{opt.label}</span>
                <span className={`block text-[10px] font-semibold ${isSelected ? 'text-white/80' : 'text-slate-400'}`}>
                  {opt.sublabel}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="px-6 md:px-0 pb-4">
          <p role="alert" className="rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 p-4 text-sm font-semibold text-red-700 dark:text-red-300">
            {error}
          </p>
        </div>
      )}

      {/* Tarjeta resumen del periodo */}
      <div className="px-6 md:px-0 pb-6">
        <div className="bg-[#00A9F4] rounded-[32px] p-6 text-white shadow-lg">
          <div className="flex items-center justify-between mb-5">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-white/75">Resumen del periodo</p>
              <h2 className="text-lg font-black tracking-tight">
                {activeOption.label} {summary ? `· ${summary.year}` : ''}
              </h2>
            </div>
            {summary && (
              <span className="text-xs font-black bg-white/20 px-3 py-1 rounded-full">
                {currency}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Ventas */}
            <div className="bg-white/10 rounded-2xl p-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-white/80">Ventas Facturadas</span>
                <span className="text-[11px] font-black bg-white/20 px-2 py-0.5 rounded-full">
                  {summary ? `${Math.round(summary.sales.percentage)}%` : '0%'}
                </span>
              </div>
              {loading ? (
                <Skeleton className="h-7 w-36 bg-white/20" />
              ) : (
                <>
                  <div className="flex items-baseline justify-between gap-2">
                    <div>
                      <span className="block text-[9px] font-bold uppercase tracking-wider text-white/65">Alcanzado</span>
                      <p className="text-xl font-black">
                        {summary ? formatGoalCurrency(summary.sales.achieved, currency) : '—'}
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="block text-[9px] font-bold uppercase tracking-wider text-white/65">Presupuesto</span>
                      <p className="text-sm font-black text-white/90">
                        {summary && summary.sales.budget > 0
                          ? formatGoalCurrency(summary.sales.budget, currency)
                          : 'Sin meta'}
                      </p>
                    </div>
                  </div>
                  <div className="w-full h-2 bg-black/20 rounded-full mt-3 overflow-hidden">
                    <div
                      className="h-full bg-white rounded-full transition-all duration-300"
                      style={{
                        width: !summary || summary.sales.budget <= 0
                          ? '0%'
                          : `${Math.min(100, Math.max(summary.sales.achieved > 0 ? 4 : 0, Math.round(summary.sales.percentage)))}%`
                      }}
                    />
                  </div>
                  {summary && summary.sales.budget > 0 && (
                    <p className="mt-2 text-[11px] font-semibold text-white/80">
                      Por vender: {formatGoalCurrency(summary.sales.pending, currency)}
                    </p>
                  )}
                </>
              )}
            </div>

            {/* Cobros */}
            <div className="bg-white/10 rounded-2xl p-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-white/80">Cobros del Periodo</span>
                {summary?.collections.hasBudget && (
                  <span className="text-[11px] font-black bg-white/20 px-2 py-0.5 rounded-full">
                    {`${Math.round(summary.collections.percentage)}%`}
                  </span>
                )}
              </div>
              {loading ? (
                <Skeleton className="h-7 w-36 bg-white/20" />
              ) : (
                <>
                  <div className="flex items-baseline justify-between gap-2">
                    <div>
                      <span className="block text-[9px] font-bold uppercase tracking-wider text-white/65">Total Cobrado</span>
                      <p className="text-xl font-black">
                        {summary ? formatGoalCurrency(summary.collections.achieved, currency) : '—'}
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="block text-[9px] font-bold uppercase tracking-wider text-white/65">Meta de Cobro</span>
                      <p className="text-sm font-black text-white/90">
                        {summary?.collections.hasBudget
                          ? formatGoalCurrency(summary.collections.budget, currency)
                          : 'Sin meta cargada'}
                      </p>
                    </div>
                  </div>
                  <div className="w-full h-2 bg-black/20 rounded-full mt-3 overflow-hidden">
                    <div
                      className="h-full bg-white rounded-full transition-all duration-300"
                      style={{
                        width: !summary || !summary.collections.hasBudget
                          ? '0%'
                          : `${Math.min(100, Math.max(summary.collections.achieved > 0 ? 4 : 0, Math.round(summary.collections.percentage)))}%`
                      }}
                    />
                  </div>
                  {summary?.collections.hasBudget && (
                    <p className="mt-2 text-[11px] font-semibold text-white/80">
                      Por cobrar: {formatGoalCurrency(summary.collections.pending, currency)}
                    </p>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Desglose mensual del periodo (visible en Trimestres y Anual) */}
      {!loading && summary && summary.months.length > 1 && (
        <section className="px-6 md:px-0 pb-6">
          <h3 className="text-[13px] font-black text-slate-800 dark:text-white uppercase tracking-wider px-2 mb-3">
            Detalle por Mes
          </h3>
          <div className="bg-white dark:bg-slate-900 border border-surface-border dark:border-slate-800 rounded-[28px] overflow-hidden shadow-sm">
            <div className="divide-y divide-surface-border dark:divide-slate-800">
              {summary.months.map(m => (
                <div key={m.month} className="px-5 py-3.5 flex items-center justify-between gap-4">
                  <div className="min-w-[92px]">
                    <p className="text-sm font-black text-slate-800 dark:text-white">{m.label}</p>
                    <p className="text-[11px] font-semibold text-slate-400">
                      Meta: {m.budget > 0 ? formatGoalCurrency(m.budget, currency) : 'Sin meta'}
                    </p>
                  </div>
                  <div className="flex-1 max-w-[160px] hidden sm:block">
                    <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#00A9F4] rounded-full"
                        style={{ width: m.budget > 0 ? `${Math.min(100, Math.round(m.percentage))}%` : '0%' }}
                      />
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-black text-slate-800 dark:text-white">
                      {formatGoalCurrency(m.sales, currency)}
                    </p>
                    <p className={`text-[11px] font-bold ${m.percentage >= 70 ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`}>
                      {m.budget > 0 ? `${Math.round(m.percentage)}%` : '—'}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Desglose por División */}
      <section className="px-6 md:px-0 pb-24">
        <h3 className="text-[13px] font-black text-slate-800 dark:text-white uppercase tracking-wider px-2 mb-3">
          Desglose por División
        </h3>

        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-24 w-full rounded-[28px]" />
            <Skeleton className="h-24 w-full rounded-[28px]" />
          </div>
        ) : !summary || summary.divisions.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-surface-border dark:border-slate-800 rounded-[28px] p-6 text-center shadow-sm">
            <p className="text-sm font-semibold text-slate-500 dark:text-slate-400">
              No hay registros de ventas o presupuesto para este periodo.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {summary.divisions.map(div => (
              <div
                key={div.code}
                className="bg-white dark:bg-slate-900 border border-surface-border dark:border-slate-800 rounded-[28px] p-5 shadow-sm"
              >
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <span className="inline-block text-[10px] font-black uppercase tracking-widest text-[#00A9F4]">
                      {div.code}
                    </span>
                    <h4 className="text-sm font-black text-slate-800 dark:text-white">{div.name}</h4>
                  </div>
                  <span
                    className={`text-xs font-black px-2.5 py-1 rounded-full ${
                      div.percentage >= 70
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {Math.round(div.percentage)}%
                  </span>
                </div>

                <div className="flex items-baseline justify-between text-xs mb-2">
                  <div>
                    <span className="block text-[10px] font-semibold text-slate-400">Facturado</span>
                    <span className="text-base font-black text-slate-800 dark:text-white">
                      {formatGoalCurrency(div.sales, currency)}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="block text-[10px] font-semibold text-slate-400">Presupuesto</span>
                    <span className="text-sm font-bold text-slate-600 dark:text-slate-300">
                      {div.budget > 0 ? formatGoalCurrency(div.budget, currency) : 'Sin meta'}
                    </span>
                  </div>
                </div>

                <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#00A9F4] rounded-full transition-all duration-300"
                    style={{
                      width: div.budget > 0
                        ? `${Math.min(100, Math.max(div.sales > 0 ? 4 : 0, Math.round(div.percentage)))}%`
                        : '0%'
                    }}
                  />
                </div>

                {div.budget > 0 && (
                  <p className="mt-2 text-[11px] font-semibold text-slate-400">
                    Por vender: {formatGoalCurrency(div.pending, currency)}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </MobilePage>
  );
}
