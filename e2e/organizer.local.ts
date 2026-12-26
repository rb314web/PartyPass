import { readFile } from 'node:fs/promises';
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
    await page.getByRole('tab', { name: 'Porównaj plany' }).click();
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
  await page.getByRole('button', { name: 'Dalej' }).click();
  await expect(page.locator('[name=title]')).toBeFocused();
  await page.locator('[name=title]').fill(title);
  await page.locator('.cover-picker [data-pattern=lagoon]').click();
  await page.locator('textarea[name=description]').fill('Prywatne przyjęcie');
  await page.getByRole('button', { name: 'Dalej' }).click();
  await page
    .locator('[name=date]')
    .fill(new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
  await page.locator('[name=time]').fill('18:30');
  await page.getByPlaceholder(/Sala konferencyjna/).fill('Warszawa');
  await page.getByRole('button', { name: 'Dalej' }).click();
  await page.locator('[name=maxGuests]').fill('51');
  await expect(page.getByRole('link', { name: 'sprawdź wyższe plany w nowej karcie' })).toHaveAttribute(
    'href',
    '/dashboard/plan'
  );
  await page.locator('[name=maxGuests]').fill('2');
  await page.getByText('Pozwól na towarzysza (+1)').click();
  await page
    .locator('.create-event__navigation')
    .getByRole('button', { name: 'Podsumowanie' })
    .click();
  await expect(page.locator('.event-studio__review').first()).toContainText(
    title
  );
  await page
    .getByRole('button', { name: 'Edytuj · Goście i ustawienia' })
    .click();
  await expect(page.locator('[name=maxGuests]')).toHaveValue('2');
  await page.getByRole('button', { name: 'Wstecz' }).click();
  await expect(page.locator('[name=time]')).toHaveValue('18:30');
  await page.getByRole('button', { name: 'Do podsumowania' }).click();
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
  const image = await page
    .locator('.rsvp-link-modal__qr-image')
    .getAttribute('src');
  const qr = {
    name: 'invitation.png',
    mimeType: 'image/png',
    buffer: Buffer.from(image!.split(',')[1], 'base64'),
  };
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
    await expect(guest.locator('.invite-pass__art')).toHaveAttribute(
      'data-pattern',
      'lagoon'
    );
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
    await page.getByRole('button', { name: 'Wejście i QR' }).click();
    const entry = page.locator('.guest-entry');
    await entry.locator('input[type=file]').setInputFiles(qr);
    await expect(entry).toContainText('Znaleziono zaproszenie');
    await entry.getByRole('button', { name: '1 osoba' }).click();
    await expect(entry.locator('header b')).toHaveText('1 / 2');
    await page.evaluate(async src => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = img.width;
      navigator.mediaDevices.getUserMedia = async () => {
        const stream = canvas.captureStream(10);
        const timer = window.setInterval(() => {
          if (!stream.active) window.clearInterval(timer);
          else canvas.getContext('2d')!.drawImage(img, 0, 0);
        }, 100);
        return stream;
      };
    }, image!);
    await entry.getByRole('button', { name: 'Skanuj QR' }).click();
    await expect(entry).toContainText('Wejście już odnotowane');
    await entry.getByRole('button', { name: '2 osoby' }).click();
    await expect(entry.getByRole('status')).toContainText('na miejscu: 2');
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await entry.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(
      true
    );
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.keyboard.press('Escape');
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Pobierz listę' }).click();
    const csv = await readFile(await (await download).path(), 'utf8');
    expect(csv).toContain('"Na miejscu"');
    expect(csv).toMatch(/;"2"$/);
    await page.getByRole('button', { name: 'Wejście i QR' }).click();
    await expect(entry.locator('header b')).toHaveText('2 / 2');
    await entry.getByRole('button', { name: 'Cofnij' }).click();
    await expect(entry.getByRole('status')).toContainText('na miejscu: 0');
    await page.keyboard.press('Escape');
    expect((await event.get()).get('acceptedCount')).toBe(2);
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
  await page.getByRole('button', { name: 'Wejście i QR' }).click();
  const copyEntry = page.locator('.guest-entry');
  await copyEntry.locator('input[type=file]').setInputFiles(qr);
  await expect(copyEntry).toContainText('Kod nie pasuje');
  await expect(copyEntry.locator('header b')).toHaveText('0 / 2');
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

test('limit wydarzeń blokuje kreator przed wpisaniem danych i prowadzi do planów', async ({
  page,
}) => {
  const { uid } = await login(page);
  const batch = db.batch();
  const date = new Date(Date.now() + 86400000);
  for (let i = 0; i < 10; i++) {
    batch.set(db.collection('events').doc(), {
      userId: uid,
      title: 'Przyjęcie ' + i,
      date,
      status: 'active',
      location: 'Warszawa',
      description: 'Test',
      createdAt: new Date(),
      updatedAt: new Date(),
      maxGuests: 5,
    });
  }
  await batch.commit();
  await page.goto('/dashboard/events/create');
  await expect(page.locator('.event-quota')).toContainText('10 z 10');
  await expect(page.locator('[name=title]')).toHaveCount(0);
  await page
    .locator('.event-quota')
    .getByRole('link', { name: 'Ulepsz plan' })
    .click();
  await expect(page).toHaveURL(/\/dashboard\/plan$/);
});

test('pierwsze kroki po rejestracji, pominięcie i powrót do przewodnika', async ({
  page,
}) => {
  await localOnly(page);
  await page.goto('/register?lang=pl');
  const email = 'guide-' + Date.now() + '@example.test';
  await page.fill('#register-firstName', 'Ala');
  await page.fill('#register-lastName', 'Przykład');
  await page.fill('#register-email', email);
  await page.locator('#register-email').press('Enter');
  await page.fill('#register-password', 'Example-test-456!');
  await page.fill('#register-confirmPassword', 'Example-test-456!');
  await page.locator('.register-flow__terms .gate__check-mark').click();
  await page.locator('.register-flow__submit').click();
  const guide = page.locator('.first-steps');
  await expect(guide).toContainText('Witaj w PartyPass');
  await guide.getByText('Pomiń').click();
  await expect(guide).toHaveCount(0);
  await page.reload();
  await page.getByText('Pokaż pierwsze kroki').click();
  await guide.getByRole('link').click();
  await page.fill('[name=title]', 'Piknik');
  await page.fill('textarea[name=description]', 'Spotkanie w parku');
  await page.getByRole('button', { name: 'Dalej' }).click();
  await page.fill(
    '[name=date]',
    new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
  );
  await page.fill('[name=time]', '15:00');
  await page.getByPlaceholder(/Sala konferencyjna/).fill('Warszawa');
  await page.getByRole('button', { name: 'Dalej' }).click();
  await page
    .locator('.create-event__navigation')
    .getByRole('button', { name: 'Podsumowanie' })
    .click();
  await page.getByRole('button', { name: 'Stwórz wydarzenie' }).click();
  await expect(guide).toContainText('Piknik');
  await guide.getByRole('link', { name: 'Dodaj gościa' }).click();
  await expect(page.getByPlaceholder('Wprowadź imię')).toBeVisible();
  const eventId = page.url().split('/').pop()!;
  const { uid } = await app.auth().getUserByEmail(email);
  await page.getByPlaceholder('Wprowadź imię').fill('Jan');
  await page.getByPlaceholder('Wprowadź nazwisko').fill('Przykład');
  await page
    .getByPlaceholder('np. anna@example.com')
    .fill('guest@example.test');
  await page
    .getByRole('button', { name: 'Dodaj kontakt', exact: true })
    .click();
  await expect(page.getByTitle('Generuj link RSVP i kod QR')).toBeVisible();
  await page.goto('/dashboard');
  await expect(
    guide.getByRole('link', { name: 'Wyślij zaproszenia' })
  ).toBeVisible();
  await guide.getByRole('link', { name: 'Wyślij zaproszenia' }).click();
  await expect(
    page.getByRole('heading', { name: 'Zaproszenia', exact: true })
  ).toBeVisible();
  // Zasymuluj potwierdzenie wysyłki, bez kontaktowania się z gościem.
  await db.collection('invitationLogs').add({
    eventId,
    userId: uid,
    status: 'sent',
    kind: 'invitation',
    sentAt: new Date(),
  });
  await page.goto('/dashboard');
  await expect(guide).toContainText('Wszystko gotowe');
  await guide.getByText('Zakończ').click();
  await expect(guide).toHaveCount(0);
});
