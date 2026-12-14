/**
 * Formatea una fecha del ERP/API en formato estricto día/mes/año (DD/MM/YYYY)
 * sin desplazar el día por conversión UTC cuando viene sin hora o a medianoche.
 */
export function formatOrderDate(raw: string | undefined | null): string {
  if (!raw) return '-';
  const trimmed = raw.trim();
  if (!trimmed) return '-';

  // Fecha pura (YYYY-MM-DD) o medianoche del ERP (YYYY-MM-DDT00:00:00[Z]):
  // usar los dígitos del calendario directamente para no retroceder un día en UTC-6.
  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s]00:00:00(?:\.0+)?(?:Z|[+-]\d{2}:?\d{2})?)?$/i.exec(trimmed);
  if (dateOnlyMatch) {
    const [, year, month, day] = dateOnlyMatch;
    return `${day}/${month}/${year}`;
  }

  const normalized = /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(trimmed)
    ? trimmed.replace(' ', 'T')
    : trimmed;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return trimmed;

  const day = String(parsed.getDate()).padStart(2, '0');
  const month = String(parsed.getMonth() + 1).padStart(2, '0');
  const year = parsed.getFullYear();
  return `${day}/${month}/${year}`;
}
