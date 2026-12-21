import { locale } from './i18n';
import { pad } from './util';

/** Local date as YYYY-MM-DD. */
export const ymd = (d: Date): string => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
export const today = (): string => ymd(new Date());

/** Parse YYYY-MM-DD as a local date. */
export const pD = (s: string): Date => {
  const [y, m, d] = String(s).split('-').map(Number);
  return new Date(y || 2000, (m || 1) - 1, d || 1);
};

export const addDays = (s: string, n: number): string => {
  const d = pD(s);
  d.setDate(d.getDate() + n);
  return ymd(d);
};

/** Day of week, Monday = 0. */
export const dow = (s: string): number => (pD(s).getDay() + 6) % 7;
export const monday = (s: string): string => addDays(s, -dow(s));

export const fmtD = (
  s: string,
  o: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' },
): string => pD(s).toLocaleDateString(locale(), o);
