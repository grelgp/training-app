// The app's colour and the setup link. Each person has their own training-data repo, and its
// coach.json can set "theme". A setup link such as ?theme=purple&repo=training-data-sam colours
// the app and fills in the repo name before the token is saved (and, on iPhone, before Add to
// Home Screen, which keeps the address and the icon of the page as it is then).

import { themeName } from './coach';
import type { Theme } from './types';

/** What a setup link carries. Never the token: that is pasted in Settings. */
export interface Link {
  theme?: Theme;
  repo?: string;
}

/** A GitHub repo name: letters, digits, '.', '-' and '_'. */
const REPO = /^[A-Za-z0-9._-]{1,100}$/;

/** Read a setup link's query string (`?theme=purple&repo=training-data-sam`); anything else is ignored. */
export function parseLink(search: string): Link {
  const q = new URLSearchParams(search),
    out: Link = {};
  const theme = themeName(q.get('theme'));
  if (theme) out.theme = theme;
  const repo = (q.get('repo') ?? '').trim();
  if (REPO.test(repo) && repo !== '.' && repo !== '..') out.repo = repo;
  return out;
}

/** coach.json's colour wins; then the setup link's; then red. */
export const pickTheme = (coach: Theme | undefined, link: Theme | undefined): Theme => coach ?? link ?? 'red';

/** The browser bar and status bar colour of each theme, for light and dark mode (the band's colour). */
export const BAR: Record<Theme, { light: string; dark: string }> = {
  red: { light: '#c93a1c', dark: '#a32f19' },
  purple: { light: '#7c3aed', dark: '#5b21b6' },
};

/** The home screen icon of each theme, in public/. */
export const touchIcon = (t: Theme): string => (t === 'red' ? 'apple-touch-icon.png' : `apple-touch-icon-${t}.png`);
