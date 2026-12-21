// The app's language: French by default, English from Settings. Each text is written in both
// languages where it is used: tr('Rest day', 'Jour de repos'). Names that come from coach.json or
// from saved sessions (templates, exercises, goals, notes) are the data's own and stay as they are;
// only the app's built-in names (Run, Boxing, Free…) are translated, for display only.

export type Lang = 'fr' | 'en';
export const LANGS: readonly Lang[] = ['fr', 'en'];
export const DEFAULT_LANG: Lang = 'fr';
/** Each language's name, in that language (the choice in Settings). */
export const LANG_NAMES: Record<Lang, string> = { fr: 'Français', en: 'English' };

let cur: Lang = DEFAULT_LANG;

export const lang = (): Lang => cur;

/** Use `l` if it is a known language, else the default. Returns the language now in use. */
export function setLang(l: unknown): Lang {
  cur = LANGS.includes(l as Lang) ? (l as Lang) : DEFAULT_LANG;
  return cur;
}

/** For dates and times. */
export const locale = (): string => (cur === 'fr' ? 'fr-FR' : 'en-GB');

/**
 * French typography: a no-break space before : and inside « », a narrow one before ; ? and !,
 * so the sign never starts a line.
 */
const frSpaces = (s: string): string =>
  s
    .replace(/ :/g, '\u00a0:')
    .replace(/ ([;?!])/g, '\u202f$1')
    .replace(/« /g, '«\u00a0')
    .replace(/ »/g, '\u00a0»');

/** The text in the current language. */
export const tr = (en: string, fr: string): string => (cur === 'fr' ? frSpaces(fr) : en);

/** Singular or plural for `n`: French uses the singular for 0 and 1, English only for 1. */
export const pl = (n: number, en: string, enMany: string, fr: string, frMany: string): string =>
  cur === 'fr' ? frSpaces(Math.abs(n) < 2 ? fr : frMany) : n === 1 ? en : enMany;

/** A number as shown: a decimal comma in French (62,5), a point in English (62.5). */
export const dec = (n: number | string): string => (cur === 'fr' ? String(n).replace('.', ',') : String(n));
