import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';

// Locally, the system Chromium when there is one, so no browser download is needed. CI uses
// Playwright's own (npx playwright install chromium).
const executablePath =
  process.env.CHROMIUM_PATH ?? (!process.env.CI && existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
const PORT = 4173;

export default defineConfig({
  testDir: 'tests/e2e',
  workers: 2,
  retries: 0,
  forbidOnly: !!process.env.CI,
  reporter: [['list']],
  outputDir: 'test-results/output',
  use: {
    baseURL: `http://localhost:${PORT}/training-app/`,
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
    // The service worker would answer fetches itself; only the pwa project needs it.
    serviceWorkers: 'block',
    // channel 'chromium': the full browser in new headless mode, like the system one (Chrome's
    // install checks differ in the old headless shell).
    launchOptions: executablePath ? { executablePath } : { channel: 'chromium' },
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'log', testMatch: ['log.spec.ts', 'sort.spec.ts', 'timers.spec.ts', 'theme.spec.ts'] },
    { name: 'mobile', testMatch: 'mobile.spec.ts', use: { viewport: { width: 360, height: 780 } } },
    { name: 'pwa', testMatch: 'pwa.spec.ts', use: { serviceWorkers: 'allow' } },
  ],
  webServer: {
    command: `npm run build && npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/training-app/`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
