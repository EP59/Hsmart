import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('login muestra el logo grande centrado y conserva acceso en teléfono', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Comienza tu jornada' })).toBeVisible();
  await expect(page.getByText('La información correcta.', { exact: false })).toHaveCount(0);
  await expect(page.getByText('Un solo espacio para coordinar', { exact: false })).toHaveCount(0);
  const panel = await page.locator('.login-story').boundingBox();
  const brand = await page.locator('.login-logo .brand').boundingBox();
  expect(Math.abs(brand!.x + brand!.width / 2 - (panel!.x + panel!.width / 2))).toBeLessThan(2);
  expect(brand!.width).toBeGreaterThan(350);
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath('login-desktop.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('button', { name: 'Entrar al hospital' })).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBeTruthy();
  await page.screenshot({ path: testInfo.outputPath('login-mobile.png'), fullPage: true });
});

test('modo Vercel actualiza por consultas sin intentar abrir WebSockets', async ({ page }) => {
  let socketAttempts = 0,
    snapshots = 0;
  let publishUpdate = false;
  page.on('websocket', (socket) => {
    if (socket.url().includes('/socket.io')) socketAttempts++;
  });
  page.on('request', (request) => {
    if (request.url().includes('/socket.io')) socketAttempts++;
  });
  await page.route('**/api/config', (route) =>
    route.fulfill({ json: { demo: true, realtime: 'polling', pollIntervalMs: 10000 } }),
  );
  await page.route('**/api/snapshot', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    snapshots++;
    if (publishUpdate) body.beds[0].code = 'H-PRUEBA';
    await route.fulfill({ response, json: body });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Entrar al hospital' }).click();
  await expect(page.getByText('Actualiza cada 10 s', { exact: true })).toBeVisible();
  const initialSnapshots = snapshots;
  publishUpdate = true;
  await expect(page.getByRole('article', { name: /Cama H-PRUEBA,/ })).toBeVisible({
    timeout: 15000,
  });
  expect(socketAttempts).toBe(0);
  expect(snapshots).toBeGreaterThan(initialSnapshots);
});
