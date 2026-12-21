import { test, expect } from '@playwright/test';

for (const width of [360, 390, 1440]) {
  test('login and registration at ' + width + 'px', async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/login?lang=pl');
    await expect(page.locator('#login-email')).toBeVisible();
    await page.locator('.gate__sheet-foot a').click();
    await page.locator('#register-email').press('Enter');
    await expect(page.locator('#register-firstName')).toHaveAttribute(
      'aria-invalid',
      'true'
    );
    await page.fill('#register-firstName', 'Anna');
    await page.fill('#register-lastName', 'Kowalska');
    await page.fill('#register-email', 'anna@example.org');
    await page.locator('#register-email').press('Enter');
    await expect(page.locator('#register-password')).toBeFocused();
    await expect(
      page.locator('.register-flow__progress li').last()
    ).toHaveAttribute('aria-current', 'step');
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth)
    ).toBeLessThanOrEqual(width);
    await page.locator('.register-flow__back').click();
    await expect(page.locator('#register-email')).toHaveValue(
      'anna@example.org'
    );
  });
}
