import { test, expect } from '@playwright/test';

test('a guest can answer and reload an invitation through local Firebase', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.route('**/*', route => {
    const { hostname } = new URL(route.request().url());
    return hostname === '127.0.0.1' ? route.continue() : route.abort();
  });
  await page.addInitScript(() =>
    localStorage.setItem('partypass-cookie-consent', 'rejected')
  );
  await page.goto('/rsvp/demo-zaproszenie?lang=pl');
  await expect(
    page.getByRole('heading', { name: 'Przyjęcie testowe' })
  ).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#invite-title')).toBeInViewport();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth)
  ).toBeLessThanOrEqual(360);
  await expect(
    page.locator('.invite-pass__map .event-location-map__actions')
  ).toBeVisible();
  await page.locator('.rsvp-option--accepted').click();
  await expect(
    page.getByRole('link', { name: 'Informacja RODO' })
  ).toHaveAttribute('href', '/rodo');
  await page.getByText('Przyjdę z osobą towarzyszącą (+1)').click();
  await page.getByRole('button', { name: 'Wyślij odpowiedź' }).click();
  await expect(
    page.getByRole('button', { name: 'Zmień odpowiedź' })
  ).toBeVisible({ timeout: 15000 });
  await page.reload();
  await expect(page.locator('.rsvp-party__check input:checked')).toHaveCount(2);
  await page.goto('/rsvp/nieistniejacy-link?lang=pl');
  await expect(page.getByText('Nie znaleziono zaproszenia')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Spróbuj ponownie' })
  ).toHaveCount(0);
});
