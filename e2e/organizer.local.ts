import { expect, test, type Page } from '@playwright/test';
import {
  app,
  db,
  createOwner,
  checkout,
  notify,
} from '../functions/organizer-local.cjs';

async function localOnly(page: Page) {
  await page.route('**/*', route =>
    new URL(route.request().url()).hostname === '127.0.0.1'
      ? route.continue()
      : route.abort()
  );
  await page.addInitScript(() =>
    localStorage.setItem('partypass-cookie-consent', 'rejected')
  );
}

async function login(page: Page) {
  const owner = await createOwner();
  await localOnly(page);
  await page.goto('/login?lang=pl');
  await page.locator('input[name=email]').fill(owner.email);
  await page.locator('input[name=password]').fill(owner.password);
  await page.locator('form button[type=submit]').click();
  await expect(page).toHaveURL(/\/dashboard$/);
  return owner;
}

test.afterAll(async () => app.delete());

test('Autopay lokalnie: odmowa, powrót przed ITN, zgodność kwoty i ponowne potwierdzenie', async ({
  page,
}) => {
  const { uid } = await login(page);
  const profile = db.doc('users/' + uid);
  const gateway = 'https://testpay.autopay.eu/local-test';
  // Tylko lokalny handler Functions z testowym kluczem. Formularz nie opuszcza Playwright.
  await page.route('**/us-central1/beginPayment', async route => {
    const request = route.request();
    const headers = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'authorization,content-type',
      'Access-Control-Allow-Methods': 'POST,OPTIONS',
    };
    if (request.method() === 'OPTIONS')
      return route.fulfill({ status: 204, headers });
    const result = await checkout(
      request.headers().authorization,
      request.postDataJSON().data
    );
    await route.fulfill({ headers, json: { result } });
  });
  await page.route(gateway, route =>
    route.fulfill({ contentType: 'text/html', body: 'Test' })
  );
  async function buyPro() {
    await page.goto('/dashboard/plan');
    const form = page.waitForRequest(gateway);
    await page
      .locator('.plan-settings__plan-card')
      .filter({ hasText: '29 PLN/miesiąc' })
      .getByRole('button', { name: 'Kup plan' })
      .click();
    const request = await form;
    expect(request.method()).toBe('POST');
    const fields = Object.fromEntries(new URLSearchParams(request.postData()!));
    expect(fields).toEqual({
      ServiceID: '123',
      Amount: '29.00',
      OrderID: expect.any(String),
      Hash: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    await page.waitForURL(gateway);
    const order = db.doc('payments/' + fields.OrderID);
    expect((await order.get()).data()).toMatchObject({
      userId: uid,
      status: 'pending',
      plan: 'pro',
      cycle: 'monthly',
    });
    return order;
  }
  const refused = await buyPro();
  expect(await notify(refused, 'FAILURE')).toBe('CONFIRMED');
  await page.goto('/payment/return?OrderID=' + refused.id);
  await expect(
    page.getByText('Płatność nie powiodła się. Spróbuj ponownie.')
  ).toBeVisible();
  expect((await refused.get()).get('status')).toBe('failed');
  expect((await profile.get()).get('planType')).toBe('starter');

  const order = await buyPro();
  expect(await notify(order, 'PENDING')).toBe('CONFIRMED');
  await page.goto('/payment/return?OrderID=' + order.id);
  await expect(
    page.getByText('Płatność jest w trakcie realizacji...')
  ).toBeVisible();
  expect(await notify(order, 'SUCCESS', '1.00')).toBe('NOTCONFIRMED');
  expect((await order.get()).get('status')).toBe('pending');
  expect((await profile.get()).get('planType')).toBe('starter');
  expect(await notify(order, 'SUCCESS')).toBe('CONFIRMED');
  const until = (await profile.get()).get('paidUntil').toMillis();
  await expect(
    page.getByText('Płatność została pomyślnie zrealizowana!')
  ).toBeVisible();
  expect(await notify(order, 'SUCCESS')).toBe('CONFIRMED');
  expect((await profile.get()).get('paidUntil').toMillis()).toBe(until);
  await page.reload();
  await page.getByRole('button', { name: 'Kontynuuj' }).click();
  await expect(page).toHaveURL(/\/dashboard\/plan$/);
  await expect(page.locator('.plan-settings__current-name')).toContainText(
    'Pro'
  );
  await expect(page.locator('.plan-settings__invoice')).toHaveCount(2);
  await expect(page.locator('.plan-settings__billing')).toContainText(
    'Opłacone'
  );
  await expect(page.locator('.plan-settings__billing')).toContainText(
    'Nieudane'
  );
});

test('usunięcie konta w panelu uruchamia sprzątanie Firestore i Storage tylko dla właściciela', async ({
  page,
}) => {
  const { uid, password } = await login(page);
  const other = await createOwner();
  // Starsza okładka również musi zniknąć, choć wydarzenie usunięto przed kontem.
  const removed = await db.collection('events').add({
    userId: uid,
    title: 'Wydarzenie z okładką',
    description: 'Test',
    location: 'Warszawa',
    date: new Date(Date.now() + 86400000),
    createdAt: new Date(),
    updatedAt: new Date(),
    status: 'active',
    maxGuests: 10,
    guestCount: 0,
    pendingCount: 0,
    acceptedCount: 0,
    declinedCount: 0,
  });
  const bucket = app.storage().bucket();
  const covers = [];
  for (const image of ['public/logo192.png', 'public/logo512.png']) {
    await page.goto('/dashboard/events/edit/' + removed.id);
    await page.locator('input[name=image]').setInputFiles(image);
    await page.getByRole('button', { name: 'Zapisz zmiany' }).click();
    await expect(page).toHaveURL('/dashboard/events/' + removed.id);
    const url = new URL((await removed.get()).get('imageUrl'));
    const file = bucket.file(decodeURIComponent(url.pathname.split('/o/')[1]));
    expect((await file.exists())[0]).toBe(true);
    covers.push(file);
  }
  await page.getByRole('button', { name: 'Usuń wydarzenie' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Usuń wydarzenie' })
    .click();
  await expect(page).toHaveURL('/dashboard/events');
  expect((await removed.get()).exists).toBe(false);

  const event = db.collection('events').doc();
  const guest = db.collection('guests').doc();
  const token = db.collection('rsvpTokens').doc();
  const payment = db.collection('payments').doc();
  const survivor = db.collection('events').doc();
  const batch = db.batch();
  batch.set(event, { userId: uid });
  batch.set(guest, { eventId: event.id });
  batch.set(token, { eventId: event.id, eventGuestId: guest.id });
  batch.set(payment, { userId: uid, status: 'confirmed', amount: '29.00' });
  batch.set(survivor, { userId: other.uid });
  const records = [
    'contactWrites',
    'contacts',
    'invitationLogs',
    'activities',
    'notifications',
    'analytics',
    'smsUsage',
    'smsDispatches',
  ].map(name => db.doc(name + '/' + uid));
  for (const ref of records) batch.set(ref, { userId: uid });
  await batch.commit();
  const files = ['avatars/' + uid, 'events/' + uid, 'events/' + event.id].map(
    path => bucket.file(path + '/image.txt')
  );
  const otherFile = bucket.file('events/' + other.uid + '/image.txt');
  for (const file of [...files, otherFile]) {
    await file.save('test', { resumable: false });
    expect((await file.exists())[0]).toBe(true);
  }

  await page.goto('/dashboard/settings');
  await page.getByRole('tab', { name: /Bezpieczeństwo/ }).click();
  await page.getByRole('button', { name: 'Usuń konto' }).click();
  const dialog = page.getByRole('dialog');
  const confirm = dialog.getByRole('button', { name: 'Usuń konto' });
  await dialog.getByPlaceholder('Twoje hasło').fill(password);
  await expect(confirm).toBeDisabled();
  await dialog.getByPlaceholder('USUŃ KONTO').fill('USUŃ KONTO');
  await confirm.click();

  const profile = db.doc('users/' + uid);
  await expect
    .poll(async () => (await profile.get()).exists, { timeout: 30000 })
    .toBe(false);
  await expect(app.auth().getUser(uid)).rejects.toMatchObject({
    code: 'auth/user-not-found',
  });
  for (const ref of [
    ...records,
    db.doc('userSettings/' + uid),
    event,
    guest,
    token,
  ])
    expect((await ref.get()).exists, ref.path).toBe(false);
  for (const file of [...files, ...covers])
    expect((await file.exists())[0], file.name).toBe(false);
  expect((await payment.get()).data()).toEqual({
    status: 'confirmed',
    amount: '29.00',
  });
  expect((await otherFile.exists())[0]).toBe(true);
  expect((await survivor.get()).get('userId')).toBe(other.uid);
  expect((await app.auth().getUser(other.uid)).email).toBe(other.email);
});

test('organizator tworzy wydarzenie i zaprasza gościa, który potwierdza dwa miejsca bez konta', async ({
  page,
  browser,
}) => {
  const { uid } = await login(page);
  const title = 'Spotkanie testowe';
  await page.goto('/dashboard/events/create');
  await page.locator('[name=title]').fill(title);
  await page.locator('textarea[name=description]').fill('Prywatne przyjęcie');
  await page.getByRole('button', { name: 'Dalej' }).click();
  await page
    .locator('[name=date]')
    .fill(new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
  await page.locator('[name=time]').fill('18:30');
  await page.getByPlaceholder(/Sala konferencyjna/).fill('Warszawa');
  await page.getByRole('button', { name: 'Dalej' }).click();
  await page.locator('[name=maxGuests]').fill('2');
  await page.getByText('Pozwól na towarzysza (+1)').click();
  await page.getByRole('button', { name: 'Stwórz wydarzenie' }).click();
  await page.locator('.event-card').getByText(title).click();
  await page.getByRole('button', { name: 'Dodaj gości' }).click();
  await page.getByRole('button', { name: 'Dodaj nowy kontakt' }).click();
  await page.getByPlaceholder('Wprowadź imię').fill('Jan');
  await page.getByPlaceholder('Wprowadź nazwisko').fill('Przykład');
  await page
    .getByPlaceholder('np. anna@example.com')
    .fill('guest@example.test');
  await page
    .getByPlaceholder('Dodaj notatki...')
    .fill('Tylko dla organizatora');
  await page
    .getByRole('button', { name: 'Dodaj kontakt', exact: true })
    .click();
  await page.getByTitle('Generuj link RSVP i kod QR').click();
  const link = page.getByRole('link', { name: 'Podgląd jako gość' });
  await expect(link).toHaveAttribute(
    'href',
    /^http:\/\/127\.0\.0\.1:3001\/rsvp\//
  );
  const url = (await link.getAttribute('href'))!;
  const events = await db.collection('events').where('userId', '==', uid).get();
  expect(events.size).toBe(1);
  const event = events.docs[0].ref;
  expect(events.docs[0].data()).toMatchObject({
    title,
    isPublic: false,
    allowPlusOne: true,
    guestCount: 1,
    pendingCount: 1,
  });

  const guest = await browser.newPage({ locale: 'pl-PL' });
  try {
    await localOnly(guest);
    const preview = guest.waitForResponse(
      r =>
        r.url().endsWith('/readInvitation') && r.request().method() === 'POST'
    );
    await guest.goto(url);
    await expect(guest.getByRole('heading', { name: title })).toBeVisible();
    expect(await (await preview).text()).not.toContain(
      'Tylko dla organizatora'
    );
    await guest.locator('.rsvp-option--accepted').click();
    await guest.getByText('Przyjdę z osobą towarzyszącą (+1)').click();
    await guest.locator('.rsvp-plus-one__row input').first().fill('Anna');
    await guest.locator('.rsvp-plus-one__row input').last().fill('Test');
    await guest.getByRole('button', { name: 'Wyślij odpowiedź' }).click();
    await expect(
      guest.getByRole('button', { name: 'Zmień odpowiedź' })
    ).toBeVisible();
    await page.reload();
    await expect(page.getByTitle('Zmień status')).toHaveAttribute(
      'data-status',
      'accepted'
    );
    expect((await event.get()).data()).toMatchObject({
      guestCount: 2,
      acceptedCount: 2,
      pendingCount: 0,
    });

    await event.update({ rsvpDeadline: new Date(Date.now() - 60000) });
    await guest.reload();
    await expect(guest.getByText('Czas na odpowiedź już minął')).toBeVisible();
    await expect(guest.getByText(title)).toHaveCount(0);
    await expect(guest.locator('.rsvp-form-card')).toHaveCount(0);
  } finally {
    await guest.close();
  }

  await page.getByRole('button', { name: 'Duplikuj', exact: true }).click();
  await page.getByText('Inna data').click();
  await page.getByLabel('Godzina kopii').fill('20:15');
  await page.getByText('Uwzględnij gości z oryginalnego wydarzenia').click();
  await expect(
    page.getByRole('radio', { name: /bez wysyłania zaproszeń/ })
  ).toBeChecked();
  await page.getByRole('button', { name: 'Duplikuj wydarzenie' }).click();
  await page
    .locator('.event-card')
    .getByText(title + ' (kopia)')
    .click();
  await expect(page.locator('.occasion-when')).toContainText('20:15');
  await expect(page.getByTitle('Zmień status')).toHaveAttribute(
    'data-status',
    'pending'
  );
  const copyId = new URL(page.url()).pathname.split('/').pop();
  expect(copyId).not.toBe(event.id);
  const copy = await db.doc('events/' + copyId).get();
  expect(copy.data()).toMatchObject({
    guestCount: 2,
    acceptedCount: 0,
    pendingCount: 2,
  });
  expect(copy.get('rsvpDeadline')).toBeUndefined();
  const guests = await db
    .collection('guests')
    .where('eventId', '==', copyId)
    .get();
  expect(guests.size).toBe(1);
  expect(guests.docs[0].get('partyMembers')[1].firstName).toBe('Anna');
  for (const name of ['rsvpTokens', 'invitationLogs'])
    expect(
      (await db.collection(name).where('eventId', '==', copyId).get()).empty
    ).toBe(true);
});
