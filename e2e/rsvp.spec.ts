import { test, expect } from '@playwright/test';

for (const scenario of [
  'active',
  'expired',
  'deadline',
  'retry',
  'changed',
  'reply',
  'decline',
  'declinePair',
  'partial',
]) {
  const conflict = scenario === 'changed' || scenario === 'reply';
  const conflictMessage =
    scenario === 'reply'
      ? 'Odpowiedź zmieniła się w innym oknie'
      : 'Skład zaproszenia się zmienił';
  const expired = scenario === 'expired';
  test(
    scenario === 'deadline'
      ? 'an open RSVP form closes when its deadline arrives'
      : scenario === 'partial'
        ? 'partial legacy RSVP asks who attends before saving a note'
        : scenario === 'decline' || scenario === 'declinePair'
          ? 'decline omits hidden diet fields for ' + scenario
          : scenario === 'reply'
            ? 'stale reply requires refresh before resubmitting'
            : scenario === 'changed'
              ? 'stale RSVP requires a refreshed guest list and clears the old form'
              : scenario === 'retry'
                ? 'guest can reopen the same invitation after a missing callable'
                : expired
                  ? 'expired invitation hides details'
                  : 'RSVP uses only the invitation preview and accepts a companion',
    async ({ page }) => {
      if (conflict) await page.setViewportSize({ width: 360, height: 800 });
      const token = 'example-invitation-id';
      const now = Date.now();
      const date = now + 86400000;
      const deadline = scenario === 'deadline' ? now + 60000 : date;
      if (scenario === 'deadline') await page.clock.install();
      let failRead = scenario === 'retry';
      let changed = false;
      let response:
        | {
            status: string;
            plusOne: boolean;
            attendingMemberIds?: string[];
            partyVersion: number;
            replyVersion: number;
            memberDietary?: Record<string, string>;
          }
        | undefined;
      const external: string[] = [];
      if (!expired)
        await page.addInitScript(() =>
          localStorage.setItem('partypass-cookie-consent', 'accepted')
        );
      await page.route('**/*', async route => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.hostname === '127.0.0.1') return route.continue();
        const headers = {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'POST, OPTIONS',
          'Access-Control-Allow-Headers': '*',
        };
        if (url.hostname.endsWith('.cloudfunctions.net')) {
          if (request.method() === 'OPTIONS')
            return route.fulfill({ status: 204, headers });
          const { data } = request.postDataJSON();
          expect(data.token).toBe(token);
          if (url.pathname === '/readInvitation') {
            if (failRead) {
              return route.fulfill({
                status: 404,
                contentType: 'text/html',
                body: 'Page not found',
              });
            }
            return route.fulfill({
              headers,
              json: {
                result: {
                  meta: {
                    id: 'id',
                    eventGuestId: 'guest',
                    eventId: 'event',
                    token,
                    createdAt: Date.now(),
                    expiresAt: deadline,
                    isUsed: false,
                  },
                  event: expired
                    ? null
                    : {
                        title: 'Testowe przyjęcie',
                        coverPattern: 'occasion-wedding',
                        location: '',
                        description: '',
                        date,
                        rsvpDeadline: deadline < date ? deadline : null,
                        allowPlusOne: true,
                        requireRSVP: false,
                      },
                  guest: expired
                    ? null
                    : {
                        firstName: 'Ala',
                        lastName: 'Test',
                        email: 'ala@example.org',
                        replyVersion: response || changed ? 1 : 0,
                        partyVersion:
                          scenario === 'reply'
                            ? 0
                            : response || changed
                              ? 1
                              : 0,
                        ...(scenario === 'reply' && changed
                          ? {
                              status: 'declined',
                              invitedSeatCount: 1,
                              notes: 'Aktualna odmowa',
                            }
                          : response ||
                              changed ||
                              scenario === 'declinePair' ||
                              scenario === 'partial'
                            ? {
                                status:
                                  changed || scenario === 'declinePair'
                                    ? 'pending'
                                    : 'accepted',
                                invitedSeatCount: 2,
                                invitationKind: 'individual_with_companion',
                                ...(scenario === 'partial'
                                  ? { attendingCount: 1 }
                                  : { attendingMemberIds: ['a', 'b'] }),
                                partyMembers: [
                                  {
                                    id: 'a',
                                    role: 'primary',
                                    firstName: 'Ala',
                                    lastName: 'Test',
                                  },
                                  {
                                    id: 'b',
                                    role: 'companion',
                                    firstName: 'Jan',
                                    dietaryRestrictions: 'Poprzednia dieta',
                                    lastName: 'Test',
                                  },
                                ],
                              }
                            : { status: 'pending', invitedSeatCount: 1 }),
                      },
                  eventPassed: false,
                },
              },
            });
          }
          if (url.pathname === '/processRSVPResponse') {
            if (conflict && !changed) {
              expect(data.response.replyVersion).toBe(0);
              expect(data.response.partyVersion).toBe(0);
              changed = true;
              return route.fulfill({
                status: 400,
                headers,
                json: {
                  error: {
                    status: 'FAILED_PRECONDITION',
                    message: 'Skład się zmienił',
                    details: {
                      reason:
                        scenario === 'reply'
                          ? 'reply-changed'
                          : 'party-changed',
                    },
                  },
                },
              });
            }
            response = data.response;
            return route.fulfill({
              headers,
              json: { result: { success: true } },
            });
          }
        }
        external.push(url.hostname);
        return route.abort();
      });
      await page.goto('/rsvp/' + token + '?lang=pl');
      if (scenario === 'retry') {
        await expect(
          page.getByText(/Nie udało się otworzyć zaproszenia/)
        ).toBeVisible();
        await expect(page.getByText(/internal/i)).toHaveCount(0);
        await expect(page.locator('.rsvp-form-card')).toHaveCount(0);
        failRead = false;
        await page.getByRole('button', { name: 'Spróbuj ponownie' }).click();
      }
      if (expired) {
        await page.locator('.cookie-consent__btn--primary').click();
        await expect(
          page.getByText('Czas na odpowiedź już minął')
        ).toBeVisible();
        await expect(page.locator('.rsvp-form-card')).toHaveCount(0);
      } else {
        await expect(
          page.getByRole('heading', { name: 'Testowe przyjęcie' })
        ).toBeVisible();
        if (scenario === 'partial') {
          const submit = page.locator('.rsvp-form-card button[type=submit]');
          await expect(
            page.getByText(/Poprzednia odpowiedź obejmuje/)
          ).toBeVisible();
          await expect(
            page.locator('.rsvp-party__item input[type=checkbox]:checked')
          ).toHaveCount(0);
          await page.locator('#invite-notes').fill('uwaga');
          await submit.click();
          await expect(page.getByRole('alert')).toContainText('Zaznacz');
          expect(response).toBeUndefined();
          await page.getByRole('checkbox', { name: 'Jan Test' }).check();
          await submit.click();
          await expect(page.getByText('Zmień odpowiedź')).toBeVisible();
          expect(response).toMatchObject({
            attendingMemberIds: ['b'],
            notes: 'uwaga',
          });
          return;
        }
        await expect(
          page.getByText('Odpowiedź jest opcjonalna.')
        ).toBeVisible();
        const artwork = page.locator('.invite-pass__art');
        await expect(artwork).toHaveAttribute(
          'data-pattern',
          'occasion-wedding'
        );
        await expect(artwork).toHaveCSS(
          'background-image',
          /occasions\/wedding\.svg/
        );
        await page.locator('.rsvp-option--accepted').click();
        if (scenario === 'deadline') {
          await expect(
            page.getByRole('button', { name: 'Wyślij odpowiedź' })
          ).toBeEnabled();
          await page.clock.fastForward(60000);
          await expect(
            page.getByText('Czas na odpowiedź już minął')
          ).toBeVisible();
          await expect(page.locator('.rsvp-form-card')).toHaveCount(0);
          await expect(page.getByText('Testowe przyjęcie')).toBeVisible();
          expect(response).toBeUndefined();
          return;
        }
        if (scenario === 'decline' || scenario === 'declinePair') {
          await page.locator('#invite-diet').fill('x'.repeat(2001));
          await page.locator('.rsvp-option--declined').click();
          await expect(page.locator('#invite-diet')).toHaveCount(0);
          await page.locator('.rsvp-form-card button[type=submit]').click();
          await expect(page.getByText('Zmień odpowiedź')).toBeVisible();
          expect(response?.status).toBe('declined');
          expect(response).not.toHaveProperty('dietaryRestrictions');
          expect(response).not.toHaveProperty('groupDietary');
          return;
        }
        await page.getByText('Przyjdę z osobą towarzyszącą (+1)').click();
        if (scenario === 'active') {
          const name = page.getByPlaceholder('Nazwisko', { exact: true });
          await expect(page.locator('#companion-name-limit')).toContainText(
            '100'
          );
          await name.fill('x'.repeat(101));
          await page.getByRole('button', { name: 'Wyślij odpowiedź' }).click();
          await expect(page.getByRole('alert')).toContainText('limit 100');
          expect(response).toBeUndefined();
          await name.fill('Test');
        }
        await page.getByRole('button', { name: 'Wyślij odpowiedź' }).click();
        if (conflict) {
          await expect(page.getByRole('alert')).toContainText(conflictMessage);
          const submit = page.locator('.rsvp-form-card button[type=submit]');
          await expect(submit).toBeDisabled();
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth)
          ).toBeLessThanOrEqual(360);
          await page
            .getByRole('button', { name: 'Odśwież zaproszenie' })
            .click();
          await expect(page.getByText(conflictMessage)).toHaveCount(0);
          if (scenario === 'reply') {
            await expect(page.locator('#invite-notes')).toHaveValue(
              'Aktualna odmowa'
            );
            await page.locator('.rsvp-option--accepted').click();
            await submit.click();
            await expect(page.getByText('Zmień odpowiedź')).toBeVisible();
            expect(response).toMatchObject({
              partyVersion: 0,
              replyVersion: 1,
              status: 'accepted',
              plusOne: false,
            });
            return;
          }
          await expect(submit).toBeDisabled();
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth)
          ).toBeLessThanOrEqual(360);
          await page.locator('.rsvp-option--accepted').click();
          await page.getByRole('checkbox', { name: 'Ala Test' }).uncheck();
          const diet = page.locator('.rsvp-party__dietary');
          await expect(diet).toHaveValue('Poprzednia dieta');
          await diet.fill('x'.repeat(501));
          await submit.click();
          await expect(page.getByRole('alert')).toContainText('limit 500');
          expect(response).toBeUndefined();
          await diet.fill('');
          await page.locator('#invite-notes').focus();
          await expect(diet).toHaveValue('');
          await submit.click();
          await expect(page.getByText('Zmień odpowiedź')).toBeVisible();
          expect(response).toMatchObject({
            partyVersion: 1,
            replyVersion: 1,
            attendingMemberIds: ['b'],
            memberDietary: { b: '' },
          });
          return;
        }
        await expect(page.getByText('Zmień odpowiedź')).toBeVisible();
        await expect(page.locator('.invite-confirmation')).toHaveAttribute(
          'data-pattern',
          'occasion-wedding'
        );
        expect(response).toMatchObject({ status: 'accepted', plusOne: true });
        await page.getByRole('button', { name: 'Zmień odpowiedź' }).click();
        const partner = page.getByRole('checkbox', { name: 'Jan Test' });
        await expect(partner).toBeChecked();
        await partner.uncheck();
        await page.locator('.rsvp-form-card button[type=submit]').click();
        await expect(
          page.getByRole('button', { name: 'Zmień odpowiedź' })
        ).toBeVisible();
        expect(response?.partyVersion).toBe(1);
        expect(response?.replyVersion).toBe(1);
        expect(response?.attendingMemberIds).toEqual(['a']);
      }
      expect(
        external.filter(host =>
          /firestore|googletagmanager|google-analytics/.test(host)
        )
      ).toEqual([]);
      expect(
        await page.evaluate(() => JSON.stringify(window.dataLayer || []))
      ).not.toContain(token);
    }
  );
}
