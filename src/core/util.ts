import { dec } from './i18n';

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Escape any value for use in HTML text or a double-quoted attribute. */
export const esc = (v: unknown): string => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c] as string);

/** Parse a number typed with a dot or a comma. NaN when empty or invalid. */
export const num = (v: unknown): number => {
  const n = parseFloat(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
};

export const pad = (n: number): string => String(n).padStart(2, '0');
export const r1 = (n: number): number => Math.round(n * 10) / 10;
/** A weight or other measure as shown: 62.5, or 62,5 in French. */
export const kgS = (n: number): string => dec(r1(n));

/** Session id like the prototype's: "s" + base-36 time + 4 random base-36 characters (e.g. smy0k2a9qz7w). */
export function newId(now: number = Date.now()): string {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return 's' + now.toString(36) + ((a[0] as number) % 1679616).toString(36).padStart(4, '0');
}

/** Lower-case a leading capital unless the word is an acronym: "Wall HSPU" → "wall HSPU", "HSPU negative" stays. */
export const lcFirst = (s: string): string => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);

export const isObj = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === 'object' && !Array.isArray(x);

/** A finite number, or a string holding one; otherwise undefined. */
export const toNum = (x: unknown): number | undefined => {
  if (typeof x === 'number') return Number.isFinite(x) ? x : undefined;
  if (typeof x === 'string' && x.trim() !== '') {
    const n = Number(x);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
};

export const toStr = (x: unknown, d = ''): string =>
  typeof x === 'string' ? x : typeof x === 'number' && Number.isFinite(x) ? String(x) : d;
