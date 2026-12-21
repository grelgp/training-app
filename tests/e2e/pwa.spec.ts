// The built app is installable and opens offline after the first visit.

import { chromium, expect, test } from '@playwright/test';

test('installable, and opens offline after the first visit', async ({ baseURL }, testInfo) => {
  // Chrome never offers to install from incognito, which Playwright's usual contexts are: use a real profile.
  const ctx = await chromium.launchPersistentContext(testInfo.outputPath('profile'), {
    ...testInfo.project.use.launchOptions,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'allow',
  });
  try {
    const page = ctx.pages()[0] ?? (await ctx.newPage());
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(baseURL ?? '');
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });

    // Chrome's own install checks (what the "Install app" menu item relies on).
    const cdp = await ctx.newCDPSession(page);
    const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
    expect(installabilityErrors).toEqual([]);
    const app = await cdp.send('Page.getAppManifest');
    expect(app.errors).toEqual([]);
    const manifest = JSON.parse(app.data ?? '{}') as Record<string, unknown>;
    expect(manifest).toMatchObject({
      name: 'Suivi d’entraînement',
      short_name: 'Training',
      display: 'standalone',
      start_url: '/training-app/',
      scope: '/training-app/',
    });

    // Offline: the service worker serves the page, scripts, styles and fonts.
    await ctx.setOffline(true);
    await page.reload();
    await expect(page.locator('.band h1')).toHaveText('Suivi d’entraînement');
    await expect(page.locator('.pill').first()).toHaveText('Non connecté');
    await expect(page.locator('#nav button')).toHaveCount(4);
    const fonts = await page.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts].filter((f) => f.status === 'loaded').map((f) => `${f.family} ${f.weight}`);
    });
    expect(fonts).toEqual(expect.arrayContaining(['Barlow 400', 'Barlow Condensed 700']));
    await page.locator('#nav button[data-v="log"]').click();
    await expect(page.locator('.band h1')).toHaveText('Historique');
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});
