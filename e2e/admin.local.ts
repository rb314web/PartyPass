import { expect, test, type Page } from '@playwright/test';
import { app, db, createOwner } from '../functions/organizer-local.cjs';

// Adres z ADMIN_EMAILS w skrypcie test:rsvp.
const ADMIN = 'admin@example.test';

async function signIn(page: Page, email: string, password: string) {
  await page.route('**/*', route =>
    new URL(route.request().url()).hostname === '127.0.0.1'
      ? route.continue()
      : route.abort()
  );
  await page.addInitScript(() =>
    localStorage.setItem('partypass-cookie-consent', 'rejected')
  );
  await page.goto('/admin?lang=pl');
  await expect(page).toHaveURL(/\/login/);
  await page.locator('input[name=email]').fill(email);
  await page.locator('input[name=password]').fill(password);
  await page.locator('form button[type=submit]').click();
  await expect(page).toHaveURL(/\/admin/);
}

test.afterAll(async () => app.delete());

test('zwykłe konto nie otwiera panelu administratora', async ({ page }) => {
  const owner = await createOwner();
  await signIn(page, owner.email, owner.password);
  await expect(page.getByRole('heading', { name: 'Brak dostępu' })).toBeVisible();
  await expect(page.getByRole('table')).toHaveCount(0);
});

test('administrator nadaje plan, blokuje i odblokowuje konto', async ({ page }) => {
  const boss = await createOwner();
  const auth = app.auth();
  const earlier = await auth.getUserByEmail(ADMIN).catch(() => null);
  if (earlier) await auth.deleteUser(earlier.uid);
  await auth.updateUser(boss.uid, { email: ADMIN, emailVerified: true });
  await db.doc('users/' + boss.uid).update({ email: ADMIN });
  const client = await createOwner();

  await signIn(page, ADMIN, boss.password);
  await page.getByRole('searchbox').fill(client.email);
  await page.getByRole('button', { name: 'Szukaj' }).click();
  const row = page.getByRole('row').filter({ hasText: client.email });
  await expect(row).toContainText('Starter');
  await row.getByRole('button', { name: 'Zmień plan' }).click();
  await page.getByRole('dialog').getByRole('combobox').selectOption('pro');
  await page.getByRole('dialog').getByRole('button', { name: 'Zapisz' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(row).toContainText('Pro');
  const profile = (await db.doc('users/' + client.uid).get()).data();
  expect(profile?.planType).toBe('pro');
  expect(profile?.paidUntil.toMillis()).toBeGreaterThan(Date.now());

  await row.getByRole('button', { name: 'Zablokuj' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Zablokuj' }).click();
  await expect(row).toContainText('Zablokowane');
  expect((await auth.getUser(client.uid)).disabled).toBe(true);
  await row.getByRole('button', { name: 'Odblokuj' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Odblokuj' }).click();
  await expect(row).not.toContainText('Zablokowane');
  expect((await auth.getUser(client.uid)).disabled).toBe(false);

  await page.screenshot({ path: test.info().outputPath('admin.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
  ).toBe(true);
  await page.screenshot({ path: test.info().outputPath('admin-mobile.png') });
});
