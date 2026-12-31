import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 } });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem('partypass-cookie-consent', 'rejected')
  );
  await page.goto('/?lang=pl');
  await page.getByRole('button', { name: 'Otwórz menu' }).click();
});

test('mobile menu scrolls to the chosen section and unlocks the page', async ({
  page,
}) => {
  const menu = page.getByRole('dialog', { name: 'Menu nawigacji' });
  await expect(menu.getByRole('link')).toHaveCount(6);
  await menu.getByRole('link', { name: 'Cennik' }).click();
  await expect(menu).toBeHidden();
  await expect(page.locator('#pricing')).toBeInViewport();
  expect(
    await page.evaluate(() => document.documentElement.style.overflow)
  ).toBe('');
});

test('mobile menu closes with Escape or the button and returns focus', async ({
  page,
}) => {
  const menu = page.getByRole('dialog', { name: 'Menu nawigacji' });
  const toggle = page.getByRole('button', { name: 'Otwórz menu' });
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(toggle).toBeFocused();
  await toggle.click();
  await menu.getByRole('button', { name: 'Zamknij menu' }).click();
  await expect(menu).toBeHidden();
  await toggle.click();
  await menu.locator('button[lang=en]').click();
  await expect(
    page.getByRole('dialog', { name: 'Navigation menu' })
  ).toBeVisible();
});

test('mobile menu opens login and fits a small landscape screen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 568, height: 320 });
  const menu = page.getByRole('dialog', { name: 'Menu nawigacji' });
  await menu.getByRole('button', { name: 'Zaloguj się' }).click();
  await expect(page).toHaveURL(/\/login/);
  await expect(menu).toBeHidden();
});

test('mobile menu stays on screen until its closing animation ends', async ({
  page,
}) => {
  const menu = page.locator('.nav-sheet');
  const leaving = () =>
    menu.evaluate((element: HTMLDialogElement) => {
      element.querySelector<HTMLElement>('.nav-sheet__close')!.click();
      return element.open && element.getAnimations().length > 0;
    });
  await menu.evaluate(element =>
    Promise.all(element.getAnimations().map(animation => animation.finished))
  );
  expect(await leaving()).toBe(true);
  await expect(menu).toBeHidden();
  await expect(menu).not.toHaveAttribute('data-closing');
});
