import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

async function login(page: Page, profile = 'admin') {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Comienza tu jornada' })).toBeVisible();
  await page.getByLabel('Perfil de prueba').selectOption(profile);
  await page.getByRole('button', { name: 'Entrar al hospital' }).click();
  await expect(page.getByRole('heading', { name: 'El hospital, de un vistazo' })).toBeVisible();
  await expect(page.getByText('Sincronizado', { exact: true })).toBeVisible();
}

test('ingreso, asignación, alta y limpieza se reflejan en otra sesión', async ({
  page,
  browser,
}) => {
  await login(page);
  const second = await browser.newContext({ baseURL: 'http://localhost:5173' });
  const observer = await second.newPage();
  await login(observer);
  const snapshot = await (await page.request.get('/api/snapshot')).json();
  const bed = snapshot.beds.find((b: { status: string }) => b.status === 'available');
  const name = `Paciente ${Date.now()}`;
  await page.getByRole('button', { name: 'Nuevo ingreso', exact: true }).click();
  await page.getByRole('button', { name: 'Registrar paciente', exact: true }).click();
  await page.getByLabel('Nombre(s) *', { exact: true }).fill(name);
  await page.getByLabel('Apellidos *', { exact: true }).fill('Prueba automatizada');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Registrar paciente', exact: true })
    .click();
  await expect(page.getByRole('heading', { name: 'Registrar ingreso', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Confirmar ingreso', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Gestión de camas', exact: true }).click();
  const card = page.getByRole('article', { name: new RegExp(`Cama ${bed.code},`) });
  const observerCard = observer.getByRole('article', { name: new RegExp(`Cama ${bed.code},`) });
  await card.getByRole('button', { name: 'Asignar cama', exact: true }).click();
  const value = await page
    .getByLabel('Paciente con ingreso activo')
    .locator('option')
    .filter({ hasText: name })
    .getAttribute('value');
  await page.getByLabel('Paciente con ingreso activo').selectOption(value!);
  await page.getByRole('dialog').getByRole('button', { name: 'Asignar cama', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(observerCard).toContainText(name);
  await card.getByRole('button', { name: 'Registrar alta' }).click();
  await page.getByRole('button', { name: 'Confirmar alta' }).click();
  await expect(observerCard).toContainText('Pendiente de limpieza');
  await card.getByRole('button', { name: 'Iniciar limpieza' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Iniciar limpieza' }).click();
  await expect(observerCard).toContainText('Limpieza en curso');
  await card.getByRole('button', { name: 'Confirmar preparación' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirmar cama preparada' }).click();
  await expect(observerCard).toContainText('Lista para recibir');
  await second.close();
});

test('rol limpieza protege datos y rechaza operaciones no autorizadas', async ({ page }) => {
  await login(page, 'limpieza');
  const snapshot = await (await page.request.get('/api/snapshot')).json();
  expect(snapshot.admissions).toEqual([]);
  expect(
    snapshot.beds.every(
      (b: { patientName: unknown; recordNumber: unknown }) =>
        b.patientName === null && b.recordNumber === null,
    ),
  ).toBeTruthy();
  expect((await page.request.get('/api/patients')).status()).toBe(403);
  expect(
    (
      await page.request.post('/api/patients', {
        headers: { Origin: 'http://localhost:5173', 'Idempotency-Key': crypto.randomUUID() },
        data: { givenName: 'No', familyName: 'Autorizado' },
      })
    ).status(),
  ).toBe(403);
  await expect(page.getByRole('button', { name: 'Nuevo ingreso', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Admisión y pacientes', exact: true })).toHaveCount(
    0,
  );
});

test('error, reintento, vacío y desconexión se muestran explícitamente', async ({
  page,
  context,
}) => {
  await login(page);
  await page.route('**/api/snapshot', (route) =>
    route.fulfill({ status: 503, json: { message: 'No se pudo consultar el estado de camas.' } }),
  );
  await page.getByRole('button', { name: 'Actualizar camas', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('No se pudo consultar');
  await page.unroute('**/api/snapshot');
  await page.getByRole('button', { name: 'Reintentar', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.route('**/api/snapshot', (route) =>
    route.fulfill({ json: { beds: [], admissions: [], updatedAt: new Date().toISOString() } }),
  );
  await page.getByRole('button', { name: 'Actualizar camas', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sin camas registradas aún' })).toBeVisible();
  await context.setOffline(true);
  await expect(page.getByText('Sin conexión', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Nuevo ingreso', exact: true })).toBeDisabled();
  await context.setOffline(false);
});

test('escritorio, tablet y teléfono: sin desbordes y accesibilidad AA', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  await login(page);
  for (const [name, width, height] of [
    ['desktop', 1512, 982],
    ['tablet', 820, 1180],
    ['mobile', 390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBeTruthy();
    const result = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(
      result.violations,
      `${name}: ${JSON.stringify(result.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) })))}`,
    ).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath(`${name}.png`), fullPage: true });
    if (name === 'tablet') {
      await page.getByRole('button', { name: 'Abrir menú', exact: true }).click();
      await expect(page.locator('#close-menu')).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(page.getByRole('button', { name: 'Cerrar sesión', exact: true })).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('button', { name: 'Abrir menú', exact: true })).toBeFocused();
    }
  }
  await page.setViewportSize({ width: 1512, height: 982 });
  await page.getByRole('button', { name: 'Modo nocturno', exact: true }).click();
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath('dark.png'), fullPage: true });
});

test('formulario conserva datos, valida al salir y mantiene foco dentro del diálogo', async ({
  page,
}) => {
  await login(page);
  await page.getByRole('button', { name: 'Nuevo ingreso', exact: true }).click();
  await page.getByRole('button', { name: 'Registrar paciente', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await page.getByLabel('Nombre(s) *', { exact: true }).fill('Nombre conservado');
  await page.getByLabel('Apellidos *', { exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByText('Escribe los apellidos.', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Registrar paciente', exact: true }).click();
  await expect(page.getByLabel('Nombre(s) *', { exact: true })).toHaveValue('Nombre conservado');
  await expect(page.locator('#familyName')).toBeFocused();
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});
