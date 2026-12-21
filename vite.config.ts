import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

/** GitHub Pages serves the app from https://<user>.github.io/training-app/. */
const BASE = '/training-app/';

/** Pages can't send headers, so the policy goes in a meta tag (built pages only: dev needs inline scripts). */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "style-src-attr 'unsafe-inline'",
  "font-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self' https://api.github.com",
  "manifest-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

function cspMeta(): Plugin {
  return {
    name: 'csp-meta',
    apply: 'build',
    transformIndexHtml(html) {
      const charset = '<meta charset="utf-8">';
      if (!html.includes(charset)) throw new Error('csp-meta: no charset tag to put the policy after');
      return html.replace(charset, `${charset}\n<meta http-equiv="Content-Security-Policy" content="${CSP}">`);
    },
  };
}

/** "1.0.0 · 3f2a9c1": package version and commit, shown in Settings. */
function appVersion(): string {
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
  let sha = (process.env.GITHUB_SHA ?? '').slice(0, 7);
  if (!sha)
    try {
      sha = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    } catch {
      sha = '';
    }
  return sha ? `${pkg.version} · ${sha}` : pkg.version;
}

export default defineConfig({
  base: BASE,
  define: { __APP_VERSION__: JSON.stringify(appVersion()) },
  build: { target: 'es2022' },
  plugins: [
    cspMeta(),
    VitePWA({
      // A new version waits: it starts on the next launch, or from the Reload button outside workouts.
      registerType: 'prompt',
      // The glob below already precaches the icons and the plugin adds the manifest.
      includeManifestIcons: false,
      manifest: {
        id: BASE,
        name: 'Suivi d’entraînement',
        short_name: 'Training',
        description: 'Note tes séances de muscu, calisthenics, course et boxe. Fonctionne hors ligne et se synchronise avec ton propre dépôt GitHub.',
        lang: 'fr',
        start_url: BASE,
        scope: BASE,
        display: 'standalone',
        theme_color: '#c93a1c',
        background_color: '#c93a1c',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
      },
    }),
  ],
});
