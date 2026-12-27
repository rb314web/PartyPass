import { test, expect, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('https://www.googletagmanager.com/**', route => route.abort());
});

async function acceptCookies(page: Page) {
  const acceptButton = page.getByRole('button', { name: /akceptuję analitykę|accept analytics/i });
  if (await acceptButton.isVisible().catch(() => false)) {
    await acceptButton.click();
  }
}

async function scrollToSection(page: Page, id: string) {
  await page.locator(`#${id}`).scrollIntoViewIfNeeded();
  await expect(page.locator(`#${id}`)).toBeInViewport();
}

for (const language of ['pl', 'en']) {
  for (const width of [320, 360, 390, 1440]) {
    test(`yearly prices in ${language} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/?lang=' + language);
      await acceptCookies(page);
      await scrollToSection(page, 'pricing');
      await expect(page.getByText('29 PLN').first()).toBeVisible();
      const yearly = page.getByRole('button', { name: /rocznie|yearly/i });
      await yearly.click();
      await expect(yearly).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(() => yearly.evaluate(button => {
        const indicator = button.parentElement!
          .querySelector('.pricing-plans__billing-indicator')!.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(button);
        return Array.from(range.getClientRects()).every(rect =>
          rect.left >= indicator.left - 1 && rect.right <= indicator.right + 1
        );
      })).toBe(true);
      for (const [plan, month, year] of [['pro','24','290'],['enterprise','83','990']]) {
        const card = page.locator(`[data-plan=${plan}]`);
        await expect(card.locator('.pricing-plans__tier-amount')).toHaveText(`≈ ${month} PLN`);
        await expect(card.locator('.pricing-plans__tier-interval')).toHaveText(language === 'pl' ? '/miesiąc' : '/month');
        const note = card.locator('.pricing-plans__tier-note');
        await expect(note).toBeVisible();
        await expect(note).toHaveText(`${year} PLN ${language === 'pl' ? 'za rok' : 'per year'}`);
      }
    });
  }
}

test('mobile features stack below the heading without splitting words', async ({ page }) => {
  await page.setViewportSize({ width: 435, height: 880 });
  await page.goto('/?lang=pl#features');
  const panel = page.locator('.features__panel');
  await expect(panel).toBeVisible();
  await expect.poll(() => panel.evaluate(element => {
    const header = document.querySelector('.features__header')!;
    return element.getBoundingClientRect().top >= header.getBoundingClientRect().bottom;
  })).toBe(true);
  await expect(page.locator('.features__item-description').first()).toHaveCSS('hyphens', 'manual');
});

test.describe('Landing page smoke', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await acceptCookies(page);
  });

  test('hero primary CTA navigates to register with starter plan', async ({ page }) => {
    await page.locator('#hero').getByRole('button', { name: /rozpocznij za darmo|start for free/i }).first().click();
    await expect(page).toHaveURL(/\/register\?plan=starter/);
  });

  for (const width of [320, 435, 1440]) {
    test(`contact validation preserves form dimensions at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/?lang=pl#contact');
      const form = page.locator('#contact form');
      await expect(form).toBeVisible();
      const measure = () => form.evaluate(element =>
        [element, ...element.querySelectorAll('.pp-input, textarea, button[type="submit"]')]
          .map(node => {
            const rect = node.getBoundingClientRect();
            return [rect.width, rect.height, rect.top - element.getBoundingClientRect().top];
          })
      );
      const initial = await measure();
      const expectStableLayout = async () => {
        const actual = await measure();
        expect(actual).toHaveLength(initial.length);
        actual.forEach((rect, index) =>
          rect.forEach((value, axis) =>
            expect(value).toBeCloseTo(initial[index][axis], 1)
          )
        );
      };
      await form.locator('button[type="submit"]').click();
      await expect(form.locator('.pp-field-error:visible')).toHaveCount(3);
      await expectStableLayout();
      await form.locator('#contact-name').fill('Anna Kowalska');
      await form.locator('#contact-email').fill('anna@');
      await form.locator('button[type="submit"]').click();
      await expect(form.locator('#contact-email-error')).toContainText('Nieprawidłowy');
      await expectStableLayout();
    });
  }

  test('contact form validates required fields', async ({ page }) => {
    await page.evaluate(() => document.getElementById('contact')?.scrollIntoView());
    await page.waitForSelector('#contact form', { timeout: 15_000 });

    const submitButton = page.locator('#contact button[type="submit"]');
    await expect(submitButton).toBeVisible();
    await submitButton.click();

    await expect(page.locator('#contact-name-error')).toHaveText(/imię jest wymagane|name is required/i, {
      timeout: 10_000,
    });
    await expect(page.locator('#contact-email-error')).toHaveText(
      /email jest wymagany|email is required/i
    );
    await expect(page.locator('#contact-message-error')).toHaveText(
      /wiadomość jest wymagana|message is required/i
    );
  });

  test('header anchor navigates to pricing section', async ({ page }) => {
    await page.getByRole('link', { name: /^cennik$|^pricing$/i }).first().click();
    await expect(page.locator('#pricing')).toBeInViewport();
  });

  test('header anchor navigates to faq section', async ({ page }) => {
    await page
      .getByRole('navigation', { name: /primary navigation/i })
      .getByRole('link', { name: /^faq$/i })
      .click();
    await expect(page.locator('#faq')).toBeInViewport();
  });
});

test.describe('Cookie consent', () => {
  test('blocks analytics until accepted', async ({ page, context }) => {
    let gtagRequested = false;
    page.on('request', (request) => {
      if (request.url().includes('googletagmanager.com/gtag')) {
        gtagRequested = true;
      }
    });

    await context.clearCookies();
    await page.addInitScript(() => {
      localStorage.removeItem('partypass-cookie-consent');
    });
    await page.goto('/');

    await expect(page.getByRole('region', { name: /pliki cookie|cookies and analytics/i })).toBeVisible();

    await page.waitForTimeout(1500);
    expect(gtagRequested).toBe(false);

    await page.getByRole('button', { name: /akceptuję analitykę|accept analytics/i }).click();
    await expect(page.getByRole('region', { name: /pliki cookie|cookies and analytics/i })).toBeHidden();
  });
});
