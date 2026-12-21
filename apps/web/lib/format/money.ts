/**
 * Money formatting — the ONLY place prices are divided by 100.
 *
 * Stores amounts as integer minor units (paisa) plus a three-letter currency
 * (AGENTS.md §9). formatMoney never performs arithmetic beyond the minor→major
 * conversion; the server is the source of truth for totals.
 */
export type Money = { amountMinor: number | string; currency: string };

const cache = new Map<string, Intl.NumberFormat>();

export function formatMoney({ amountMinor, currency }: Money): string {
  const major = Number(amountMinor) / 100;
  const whole = Number.isInteger(major);
  const key = `${currency}:${whole}`;
  let formatter = cache.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat('en-PK', {
      style: 'currency',
      currency,
      minimumFractionDigits: whole ? 0 : 2,
      maximumFractionDigits: 2,
    });
    cache.set(key, formatter);
  }
  return formatter.format(major);
}
