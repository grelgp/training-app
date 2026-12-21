// Applies the app's colour: the CSS accent (styles.css, :root[data-accent]), the browser and
// status bar colour, and the home screen icon an iPhone takes when the page is added to it.

import { BAR, touchIcon } from '../core/theme';
import type { Theme } from '../core/types';

export function applyTheme(t: Theme): void {
  const root = document.documentElement;
  if (t === 'red') delete root.dataset.accent;
  else root.dataset.accent = t;
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m) => {
    m.content = (m.media ?? '').includes('dark') ? BAR[t].dark : BAR[t].light;
  });
  const icon = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
  if (icon) icon.href = import.meta.env.BASE_URL + touchIcon(t);
}
