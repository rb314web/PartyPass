import { expect, test } from '@playwright/test';

test('route titles and canonical addresses follow the public page and language', async ({
  page,
}) => {
  for (const [path, title] of [
    ['/login', 'Sign in'],
    ['/register', 'Sign up'],
    ['/privacy', 'Privacy Policy'],
    ['/terms', 'Terms of Service'],
    ['/rodo', 'GDPR Information'],
    ['/', 'PartyPass'],
  ]) {
    await page.goto(path + '?lang=en');
    await expect(page).toHaveTitle(new RegExp(title));
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute(
      'href',
      'https://partypass.pl' + path + '?lang=en'
    );
    await expect(page.locator('link[hreflang=pl]')).toHaveAttribute(
      'href',
      'https://partypass.pl' + path
    );
  }
  await page.goto('/terms?lang=pl');
  await expect(page).toHaveTitle(/Regulamin/);
  await expect(page.locator('link[rel=canonical]')).toHaveAttribute(
    'href',
    'https://partypass.pl/terms'
  );
});
