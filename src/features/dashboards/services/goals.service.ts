import { fetchApi } from '../../../core/api/api.config';

export interface DivisionGoal {
  id: string;
  code: 'AGR' | 'VET' | 'IND' | 'PRO' | 'TAL';
  name: string;
  projection: number;   // Presupuesto / Meta
  sales: number;        // Ventas alcanzadas
  pendingToSell: number;// Por vender
  collections: number;  // Cobros alcanzados
  pendingToCollect: number; // Por cobrar
  percentage: number;
}

export interface SellerPerformance {
  id: string;
  name: string;
  code: string;
  avatar?: string;
  sales: number;
  projection: number;
  collections: number;
  percentage: number;
  division: string;
}

export interface PeriodGoalData {
  periodType: 'mensual' | 'trimestral' | 'anual';
  periodLabel: string;
  currency: 'USD' | 'GTQ' | string;
  totalProjection: number;
  totalSales: number;
  totalPendingToSell: number;
  totalCollections: number;
  totalPendingToCollect: number;
  progressPercentage: number;
  divisions: DivisionGoal[];
  sellers: SellerPerformance[];
}

export interface GoalItem {
  id: string;
  title: string;
  current: number;
  target: number;
  unit: string;
  owner?: string;
  status?: string;
}

export interface SellerGoalsDivisionItem {
  code: string;
  name: string;
  sales: number;
  budget: number;
  pending: number;
  percentage: number;
}

export interface SellerGoalsMonthItem {
  month: number;
  label: string;
  sales: number;
  budget: number;
  percentage: number;
  collections: number;
  collectionsBudget: number;
}

export interface SellerGoalsSummary {
  periodType: 'mensual' | 'trimestral' | 'anual';
  periodLabel: string;
  year: number;
  monthStart: number;
  monthEnd: number;
  currency: 'USD' | 'GTQ' | string;
  sellerCode: string;
  sales: {
    achieved: number;
    budget: number;
    pending: number;
    percentage: number;
  };
  collections: {
    achieved: number;
    budget: number;
    hasBudget: boolean;
    pending: number;
    percentage: number;
  };
  divisions: SellerGoalsDivisionItem[];
  months: SellerGoalsMonthItem[];
}

export function formatGoalCurrency(amount: number, currency: string = 'USD'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const symbol = currency.toUpperCase() === 'GTQ' ? 'Q' : '$';
  return `${symbol}${safe.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

interface BackendDivisionResponse {
  id: string;
  title: string;
  code: 'AGR' | 'VET' | 'IND' | 'PRO' | 'TAL';
  name: string;
  projection: number;
  sales: number;
  pendingToSell: number;
  collections: number;
  percentage: number;
  current: number;
  target: number;
  unit?: string;
  owner?: string;
}

interface BackendTeamResponse {
  id: string;
  name: string;
  code?: string;
  role: string;
  monthlySales: number;
  projection?: number;
  collections?: number;
  performance: number;
  region: string;
  division?: string;
}

export const goalsService = {
  async getGoals(scope?: string, pais?: 'SV' | 'GT'): Promise<GoalItem[]> {
    const params = new URLSearchParams();
    if (scope) params.set('scope', scope);
    if (pais) params.set('pais', pais);
    const qs = params.toString();
    const query = qs ? `?${qs}` : '';
    const response = await fetchApi<BackendDivisionResponse[] | { data: BackendDivisionResponse[] }>(`/goals${query}`);
    const items = Array.isArray(response) ? response : Array.isArray(response?.data) ? response.data : [];

    return items.map(d => ({
      id: d.id,
      title: d.title || `${d.name} (${d.code})`,
      current: Number(d.current ?? d.sales ?? 0),
      target: Number(d.target ?? d.projection ?? 0),
      unit: pais === 'GT' ? 'GTQ' : (d.unit || 'USD'),
      owner: d.owner || 'División Comercial',
      status: d.percentage >= 70 ? 'on_track' : 'needs_attention',
    }));
  },

  async getPeriodGoalData(
    periodType: 'mensual' | 'trimestral' | 'anual',
    periodValue: string = new Date().toLocaleDateString('es-SV', { month: 'long' }),
    vendedor?: string,
    pais?: 'SV' | 'GT'
  ): Promise<PeriodGoalData> {
    const params = new URLSearchParams({
      scope: periodType,
      periodo: periodType,
      valor: periodValue,
      ...(vendedor ? { vendedor } : {}),
      ...(pais ? { pais } : {})
    });
    const query = `?${params.toString()}`;
    const [goalsRes, teamRes] = await Promise.all([
      fetchApi<BackendDivisionResponse[] | { data: BackendDivisionResponse[] }>(`/goals${query}`).catch(() => []),
      fetchApi<BackendTeamResponse[] | { data: BackendTeamResponse[] }>(`/team${query}`).catch(() => [])
    ]);

    const rawDivisions = Array.isArray(goalsRes) ? goalsRes : Array.isArray(goalsRes?.data) ? goalsRes.data : [];
    const rawTeam = Array.isArray(teamRes) ? teamRes : Array.isArray(teamRes?.data) ? teamRes.data : [];

    const currency = pais === 'GT'
      ? 'GTQ'
      : pais === 'SV'
        ? 'USD'
        : (rawDivisions[0]?.unit || 'USD');

    const divisions: DivisionGoal[] = rawDivisions.map(d => {
      const proj = Number(d.projection || d.target || 0);
      const sales = Number(d.sales || d.current || 0);
      const coll = Number(d.collections || 0);
      return {
        id: d.id || `div-${d.code?.toLowerCase() || 'gen'}`,
        code: d.code || 'AGR',
        name: d.name || 'División Comercial',
        projection: proj,
        sales: sales,
        pendingToSell: Math.max(0, proj - sales),
        collections: coll,
        pendingToCollect: Math.max(0, proj - coll),
        percentage: proj > 0 ? Math.round((sales / proj) * 100) : 0,
      };
    });

    const sellers: SellerPerformance[] = rawTeam.map((t, idx) => ({
      id: t.id || `sel-${idx}`,
      name: t.name || 'Vendedor Comercial',
      code: t.code || t.id || `seller-${idx + 1}`,
      sales: Number(t.monthlySales || 0),
      projection: Number(t.projection || 0),
      collections: Number(t.collections || 0),
      percentage: Number(t.performance || 0),
      division: t.division || 'Sin división',
    }));

    const totalProj = divisions.reduce((sum, d) => sum + d.projection, 0);
    const totalSales = divisions.reduce((sum, d) => sum + d.sales, 0);
    const totalPendingToSell = Math.max(0, totalProj - totalSales);
    const totalColl = divisions.reduce((sum, d) => sum + d.collections, 0);
    const totalPendingToCollect = Math.max(0, totalProj - totalColl);
    const progress = totalProj > 0 ? Math.round((totalSales / totalProj) * 100) : 0;

    return {
      periodType,
      periodLabel: periodValue,
      currency,
      totalProjection: totalProj,
      totalSales: totalSales,
      totalPendingToSell: totalPendingToSell,
      totalCollections: totalColl,
      totalPendingToCollect: totalPendingToCollect,
      progressPercentage: progress,
      divisions,
      sellers,
    };
  },

  async getSellerSummary(
    periodo: 'mensual' | 'trimestral' | 'anual' = 'mensual',
    valor?: string,
    vendedor?: string,
    year?: number
  ): Promise<SellerGoalsSummary> {
    const params = new URLSearchParams({ periodo });
    if (valor) params.set('valor', valor);
    if (vendedor) params.set('vendedor', vendedor);
    if (year) params.set('year', String(year));
    const response = await fetchApi<SellerGoalsSummary | { data?: SellerGoalsSummary } | null>(`/goals/resumen?${params.toString()}`);
    const resolved = response && typeof response === 'object' && 'data' in response && response.data
      ? response.data
      : (response as SellerGoalsSummary | null);

    if (!resolved || typeof resolved !== 'object') {
      const nowMonth = new Date().getMonth() + 1;
      return {
        periodType: periodo,
        periodLabel: valor || '',
        year: year ?? new Date().getFullYear(),
        monthStart: nowMonth,
        monthEnd: nowMonth,
        currency: 'USD',
        sellerCode: vendedor || '',
        sales: { achieved: 0, budget: 0, pending: 0, percentage: 0 },
        collections: { achieved: 0, budget: 0, hasBudget: false, pending: 0, percentage: 0 },
        divisions: [],
        months: [],
      };
    }

    return {
      ...resolved,
      sales: resolved.sales ?? { achieved: 0, budget: 0, pending: 0, percentage: 0 },
      collections: resolved.collections ?? { achieved: 0, budget: 0, hasBudget: false, pending: 0, percentage: 0 },
      divisions: Array.isArray(resolved.divisions) ? resolved.divisions : [],
      months: Array.isArray(resolved.months) ? resolved.months : [],
    };
  },
};
