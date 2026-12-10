export type CurrencyCode = 'USD' | 'GTQ';

export function resolveCountryCode(countryOrCode?: string | null): 'SV' | 'GT' {
  const raw = (countryOrCode ?? '').trim().toUpperCase();
  if (raw === 'GT' || raw.startsWith('GT') || raw.includes('GUAT') || raw === 'GTQ') {
    return 'GT';
  }
  return 'SV';
}

export function getCurrencyCode(countryOrCode?: string | null): CurrencyCode {
  return resolveCountryCode(countryOrCode) === 'GT' ? 'GTQ' : 'USD';
}

export function getCurrencySymbol(countryOrCode?: string | null): '$' | 'Q' {
  return getCurrencyCode(countryOrCode) === 'GTQ' ? 'Q' : '$';
}

export function getCurrencyNamePlural(countryOrCode?: string | null): 'DÓLARES' | 'QUETZALES' {
  return getCurrencyCode(countryOrCode) === 'GTQ' ? 'QUETZALES' : 'DÓLARES';
}

export function formatMoney(amount: unknown, countryOrCode?: string | null): string {
  const num = Number(amount);
  const safe = Number.isFinite(num) ? num : 0;
  const symbol = getCurrencySymbol(countryOrCode);
  return `${symbol}${safe.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
