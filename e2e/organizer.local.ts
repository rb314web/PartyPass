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
  await page.route('**/europe-west1/beginPayment', async route => {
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
    timeZone: 'Asia/Tokyo',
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
    expect((await removed.get()).get('timeZone')).toBe('Asia/Tokyo');
    const file = bucket.file(decodeURIComponent(url.pathname.split('/o/')[1]));
    expect((await file.exists())[0]).toBe(true);
    if (covers.length) expect((await covers[0].exists())[0]).toBe(false);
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

test('kreator wydarzenia zapisuje własne zdjęcie jako okładkę', async ({ page }) => {
  const { uid } = await login(page);
  await page.goto('/dashboard/events/create');
  const input = page.locator('input[name=image]');
  await input.setInputFiles({
    name: 'notatka.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('x'),
  });
  await expect(page.getByText('Wybierz plik graficzny.')).toBeVisible();
  await input.setInputFiles('public/logo192.png');
  await expect(page.getByText('Wybierz plik graficzny.')).toHaveCount(0);
  await expect(page.locator('.cover-summary img')).toHaveAttribute('src', /^blob:/);
  await expect(page.locator('.cover-summary img')).toHaveCSS('opacity', '1');
  await expect(page.locator('.cover-picker input:checked')).toHaveCount(0);
  // Motyw i zdjęcie wykluczają się nawzajem.
  await page.locator('.cover-picker [data-pattern=lagoon]').click();
  await expect(page.locator('.cover-summary img')).toHaveCount(0);
  await input.setInputFiles('public/logo192.png');
  await page.getByRole('button', { name: 'Usuń zdjęcie' }).click();
  await expect(page.locator('.cover-picker input:checked')).toHaveValue('lagoon');
  // Zdjęcie jak z telefonu: 4000×3000 z metadanymi.
  const photo = Buffer.from(
    await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 4000;
      canvas.height = 3000;
      const context = canvas.getContext('2d')!;
      for (let i = 0; i < 4000; i++) {
        context.fillStyle = `hsl(${i % 360} 80% 50%)`;
        context.fillRect((i * 97) % 4000, (i * 61) % 3000, 150, 110);
      }
      return canvas.toDataURL('image/jpeg', 0.98).split(',')[1];
    }),
    'base64'
  );
  const exif = Buffer.from('Exif\0\0GPS-SEKRET');
  const segment = Buffer.from([0xff, 0xe1, 0, exif.length + 2]);
  const original = Buffer.concat([photo.subarray(0, 2), segment, exif, photo.subarray(2)]);
  await input.setInputFiles({ name: 'telefon.jpeg', mimeType: 'image/jpeg', buffer: original });
  const preview = await page.locator('.cover-summary').boundingBox();
  expect(preview!.width / preview!.height).toBeGreaterThan(1.5);
  await page.screenshot({ path: test.info().outputPath('kreator.png'), fullPage: true });

  await page.locator('[name=title]').fill('Bal ze zdjęciem');
  await page.locator('textarea[name=description]').fill('Opis');
  await page.getByRole('button', { name: 'Dalej' }).click();
  await page
    .locator('[name=date]')
    .fill(new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
  await page.locator('[name=time]').fill('18:30');
  await page.getByPlaceholder(/Sala konferencyjna/).fill('Warszawa');
  await page.getByRole('button', { name: 'Dalej' }).click();
  await page
    .locator('.create-event__navigation')
    .getByRole('button', { name: 'Podsumowanie' })
    .click();
  await expect(page.locator('.event-studio__review').first()).toContainText('telefon.jpeg');
  await page.getByRole('button', { name: 'Stwórz wydarzenie' }).click();
  const card = page.locator('.event-card').filter({ hasText: 'Bal ze zdjęciem' });
  await expect(card.locator('.event-cover img')).toHaveAttribute('src', /telefon\.jpg/);
  await expect(card.locator('.event-cover img')).toHaveCSS('opacity', '1');

  const event = (await db.collection('events').where('userId', '==', uid).get()).docs[0];
  const url = new URL(event.get('imageUrl'));
  const file = app.storage().bucket().file(decodeURIComponent(url.pathname.split('/o/')[1]));
  expect(file.name.startsWith('events/' + uid + '/')).toBe(true);
  const [stored] = await file.download();
  expect(original.includes('GPS-SEKRET')).toBe(true);
  expect(stored.includes('GPS-SEKRET')).toBe(false);
  expect(stored.length).toBeLessThan(original.length / 2);
  test.info().annotations.push({ type: 'rozmiar', description: `${original.length} -> ${stored.length}` });
  const size = await page.evaluate(async data => {
    const image = new Image();
    image.src = 'data:image/jpeg;base64,' + data;
    await image.decode();
    return [image.naturalWidth, image.naturalHeight];
  }, stored.toString('base64'));
  expect(size).toEqual([1920, 1440]);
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
  await expect(page.locator('[name=maxGuests]')).toHaveValue('10');
  await page.locator('[name=maxGuests]').fill('11');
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

  await expect(page.getByText('Nie wysłano jeszcze zaproszenia')).toBeVisible();
  await page.keyboard.press('Escape');
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
  };
  const posts: any[] = [];
  let outcome: 'failed' | 'sent' = 'failed';
  await page.route('**/sendInvitations', async route => {
    if (route.request().method() !== 'POST')
      return route.fulfill({ status: 204, headers: cors });
    const { data } = route.request().postDataJSON();
    posts.push(data);
    const id = data.invitations[0].eventGuestId;
    await new Promise(resolve => setTimeout(resolve, 300));
    await db.doc('guests/' + id).update({
      'manualEmail.invitation': { id: data.dispatchId, status: outcome, at: new Date() },
    });
    await route.fulfill({
      headers: cors,
      json: { result: { sent: 0, failed: 0, skipped: 0, results: [{ eventGuestId: id, status: outcome, error: 'Testowa odmowa' }] } },
    });
  });
  await page.locator('.event-details__guests').screenshot({ path: test.info().outputPath('wyslij.png') });
  await page.getByRole('button', { name: 'Wyślij zaproszenie', exact: true }).click();
  await expect(page.getByText('Testowa odmowa')).toBeVisible();
  outcome = 'sent';
  await page.getByRole('button', { name: 'Wyślij ponownie' }).click();
  await expect(page.getByText('Zaproszenie wysłane na guest@example.test.')).toBeVisible();
  await expect(page.getByText('E-mail: zaproszenie wysłane')).toBeVisible();
  await expect(page.locator('.event-details__guest-invite')).toHaveCount(0);
  expect(posts).toHaveLength(2);
  expect(posts[1]).toMatchObject({
    eventId: event.id,
    kind: 'invitation',
    includeQR: true,
    invitations: [{ email: 'guest@example.test', rsvpUrl: url }],
  });
  await page.unroute('**/sendInvitations');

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
    // Wynik wysyłki pojawia się przy gościu bez odświeżania strony.
    const invited = (await db.collection('guests').where('eventId', '==', event.id).get()).docs.find(row => row.get('contactId'))!;
    const sent = { status: 'sent', at: new Date() };
    await invited.ref.update({
      manualEmail: { invitation: { id: 'test', ...sent }, reminder: { id: 'test2', ...sent, status: 'failed' } },
      smsStatus: { invitation: sent },
    });
    await expect(page.getByText('E-mail: zaproszenie wysłane')).toBeVisible();
    await expect(page.getByText('SMS: zaproszenie wysłane')).toBeVisible();
    await page.locator('.event-details__guests').screenshot({ path: test.info().outputPath('goscie.png') });
    expect((await event.get()).data()).toMatchObject({
      guestCount: 2,
      acceptedCount: 2,
      pendingCount: 0,
    });

    await event.update({ rsvpDeadline: new Date(Date.now() - 60000) });
    await guest.reload();
    await expect(guest.getByText('Czas na odpowiedź już minął')).toBeVisible();
    await expect(guest.getByText(title)).toBeVisible();
    await expect(guest.locator('.rsvp-form-card')).toHaveCount(0);
    await page.getByRole('button', { name: 'Wejście i QR' }).click();
    const entry = page.locator('.guest-entry');
    await entry.locator('input[type=file]').setInputFiles(qr);
    await expect(entry).toContainText('Znaleziono zaproszenie');
    const invitationRows = await db.collection('guests').where('eventId', '==', event.id).get();
    const invitation = invitationRows.docs.find(row => row.get('contactId'))!;
    await invitation.ref.update({ partyVersion: (invitation.get('partyVersion') ?? 0) + 1 });
    await expect(entry).toContainText('Zeskanuj aktualny kod ponownie');
    await expect(entry.getByText('Wróć do pełnej listy')).toHaveCount(0);
    await entry.locator('input[type=file]').setInputFiles(qr);
    await expect(entry).toContainText('Znaleziono zaproszenie');
    await invitation.ref.update({ checkedInCount: 1 });
    await expect(entry.getByRole('status')).toContainText('Wejście już odnotowane');
    await invitation.ref.update({ checkedInCount: 0 });
    await expect(entry.getByRole('status')).toContainText('Znaleziono zaproszenie');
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
    await invitation.ref.update({ checkedInCount: 1 });
    await expect(entry.getByRole('status')).toContainText('na miejscu: 1');
    await invitation.ref.update({ checkedInCount: 0 });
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
  // Darmowy plan ma jedno wydarzenie, więc kopię tworzy dopiero wyższy plan.
  await expect(page.getByText('Osiągnięto limit wydarzeń').first()).toBeVisible();
  await db.doc('users/' + uid).update({ planType: 'pro' });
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

test.describe('Zmiana czasu', () => {
  test.use({ timezoneId: 'Europe/Warsaw' });
  const march = new Date(Date.UTC(new Date().getUTCFullYear() + 1, 2, 31));
  march.setUTCDate(31 - march.getUTCDay());

  test('ostrzeżenie o terminie przypomnienia uwzględnia strefę wydarzenia', async ({ page }) => {
    const { uid } = await login(page);
    // Sunday 18:00 UTC. On Saturday the reminder is due at 18:00 UTC,
    // thirty minutes after RSVP closes, despite the Warsaw clock change.
    const date = new Date(+march + 18 * 3600000);
    const rsvpDeadline = new Date(+date - 24.5 * 3600000);
    const event = await db.collection('events').add({
      userId: uid, title: 'Wiosna', location: 'Londyn', description: 'Spotkanie',
      date, rsvpDeadline, timeZone: 'UTC', createdAt: new Date(),
      status: 'active', maxGuests: 10, guestCount: 0,
    });
    await page.goto('/dashboard/events/edit/' + event.id);
    await expect(page.getByText(/Po zamknięciu RSVP/)).toHaveCount(1);
    await page.locator('#rsvpDeadlineTime').fill('18:30');
    await expect(page.getByText(/Po zamknięciu RSVP/)).toHaveCount(0);
  });

  test('kreator odrzuca nieistniejącą godzinę wydarzenia i terminu RSVP', async ({ page }) => {
    await login(page);
    await page.goto('/dashboard/events/create');
    await page.locator('[name=title]').fill('Wiosna');
    await page.locator('textarea[name=description]').fill('Spotkanie');
    const next = page.getByRole('button', { name: 'Dalej' });
    await next.click();
    const day = march.toISOString().slice(0, 10);
    await page.locator('[name=date]').fill(day);
    await page.locator('[name=time]').fill('02:30');
    await page.getByPlaceholder(/Sala konferencyjna/).fill('Warszawa');
    await next.click();
    await expect(page.locator('[name=time]')).toBeFocused();
    await expect(page.getByText(/Ta godzina nie istnieje/)).toBeVisible();
    await page.locator('[name=time]').fill('04:00');
    await next.click();
    await page.locator('[name=rsvpDeadlineDate]').fill(day);
    await page.locator('[name=rsvpDeadlineTime]').fill('02:30');
    const review = page.locator('.create-event__navigation').getByRole('button', { name: 'Podsumowanie' });
    await review.click();
    await expect(page.getByText(/Nieprawidłowy termin RSVP/)).toBeVisible();
    await page.locator('[name=rsvpDeadlineTime]').fill('01:30');
    await review.click();
    await expect(page.locator('.event-studio__review').first()).toContainText('Wiosna');
  });
});

test('limit wydarzeń blokuje kreator przed wpisaniem danych i prowadzi do planów', async ({
  page,
}) => {
  const { uid } = await login(page);
  const batch = db.batch();
  const date = new Date(Date.now() + 86400000);
  for (let i = 0; i < 1; i++) {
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
  await expect(page.locator('.event-quota')).toContainText('1 z 1');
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
  await expect(page.getByRole('radio', { name: 'SMS' })).toBeDisabled();
  await expect(
    page.getByText('Wysyłka SMS wymaga osobnej aktywacji na koncie.')
  ).toBeVisible();
  await page.getByTitle('Podgląd QR').click();
  await expect(page.getByAltText('Kod QR dla Jan')).toHaveAttribute('src', /^data:image\/png/);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Pobierz QR', exact: true }).last().click();
  expect((await download).suggestedFilename()).toMatch(/\.png$/);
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

test('Storage pozwala właścicielowi zarządzać obrazami i odrzuca obce konto', async () => {
  const { initializeApp, deleteApp } = await import('firebase/app');
  const { getAuth, connectAuthEmulator, signInWithEmailAndPassword, signOut } = await import('firebase/auth');
  const { getStorage, connectStorageEmulator, ref, uploadBytes, deleteObject, getMetadata } = await import('firebase/storage');
  const client = initializeApp({projectId:'demo-partypass', apiKey:'demo', storageBucket:'demo-partypass.appspot.com'}, 'storage-test');
  try {
    const auth = getAuth(client);
    connectAuthEmulator(auth, 'http://127.0.0.1:9099');
    const storage = getStorage(client);
    connectStorageEmulator(storage, '127.0.0.1', 9199);
    const owner = await createOwner();
    const other = await createOwner();
    const file = ref(storage, 'avatars/' + owner.uid + '/test.png');
    const upload = (contentType: string) => uploadBytes(file, new Uint8Array([1]), {contentType});
    const denied = {code:'storage/unauthorized'};
    await signInWithEmailAndPassword(auth, owner.email, owner.password);
    await expect(upload('text/plain')).rejects.toMatchObject(denied);
    await upload('image/png');
    await signOut(auth);
    await expect(getMetadata(file)).rejects.toMatchObject(denied);
    await signInWithEmailAndPassword(auth, other.email, other.password);
    await expect(getMetadata(file)).rejects.toMatchObject(denied);
    await expect(upload('image/png')).rejects.toMatchObject(denied);
    await expect(deleteObject(file)).rejects.toMatchObject(denied);
    await signInWithEmailAndPassword(auth, owner.email, owner.password);
    await deleteObject(file);
  } finally {
    await deleteApp(client);
  }
});

test('wejście aktualizuje listę po dodaniu gościa na drugim stanowisku', async ({page}) => {
  const {uid} = await login(page);
  const event = await db.collection('events').add({
    userId:uid, title:'Lista na żywo', date:new Date(Date.now()+86400000),
    location:'Warszawa', description:'Test', createdAt:new Date(), updatedAt:new Date(),
    status:'active', maxGuests:10, guestCount:1, pendingCount:1,
  });
  const add = (firstName:string) => db.collection('guests').add({
    eventId:event.id, userId:uid, firstName, lastName:'Test', status:'pending',
    invitedAt:new Date(), createdAt:new Date(), invitedSeatCount:1,
  });
  await add('Jan');
  await page.goto('/dashboard/events/'+event.id);
  await page.getByRole('button',{name:'Wejście i QR'}).click();
  const entry=page.locator('.guest-entry');
  await expect(entry).toContainText('Jan Test');
  const second=await add('Anna');
  await expect(entry).toContainText('Anna Test');
  await second.update({status:'accepted', checkedInCount:1});
  await expect(entry.locator('header b')).toHaveText('1 / 2');
  await second.delete();
  await expect(entry.locator('header b')).toHaveText('0 / 1');
  await expect(entry).not.toContainText('Anna Test');
  await event.update({status: 'cancelled'});
  await expect(entry.getByRole('alert')).toContainText('Wydarzenie odwołane');
  await expect(entry.locator('.guest-entry__row')).toHaveCount(0);
  await event.update({status: 'active'});
  await expect(entry).toContainText('Jan Test');
  await event.update({status: 'cancelled', title: 'Odwołane spotkanie'});
  await expect(entry).toContainText('Odwołane spotkanie');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Wejście i QR' })).toBeDisabled();
  await expect(page.locator('[data-state="cancelled"]')).toContainText('Odwołane');
});

test('potwierdzenie telefonu i ręczne zmiany statusu pary w panelu organizatora', async ({
  page,
}) => {
  const { uid } = await login(page);
  const event = await db.collection('events').add({
    userId: uid,
    title: 'Zaproszenie dla pary',
    date: new Date(Date.now() + 86400000),
    location: 'Poznań',
    description: 'Test',
    createdAt: new Date(),
    updatedAt: new Date(),
    status: 'active',
    maxGuests: 10,
    guestCount: 2,
    acceptedCount: 1,
    declinedCount: 1,
    pendingCount: 0,
    maybeCount: 0,
  });
  const guest = await db.collection('guests').add({
    eventId: event.id,
    userId: uid,
    firstName: 'Ala',
    lastName: 'Test',
    email: 'ala@example.test',
    phone: '501222333',
    phoneNumber: '',
    invitedAt: new Date(),
    createdAt: new Date(),
    status: 'accepted',
    invitedSeatCount: 2,
    attendingCount: 1,
    attendingMemberIds: ['b'],
    invitationKind: 'couple',
    partyMembers: [
      { id: 'a', role: 'primary', firstName: 'Ala', lastName: 'Test' },
      { id: 'b', role: 'partner', firstName: 'Jan', lastName: 'Test' },
    ],
  });
  await page.goto('/dashboard/events/' + event.id);
  await page.getByRole('button', { name: 'Wejście i QR' }).click();
  await expect(page.locator('.guest-entry__row')).toContainText('Potwierdził · Jan Test · Na miejscu');
  await page.keyboard.press('Escape');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Pobierz listę' }).click();
  const csv = await readFile(await (await download).path(), 'utf8');
  expect(csv).toContain(';"2";"Jan Test";"1";"Jan Test";"0"');
  const confirm = page.getByRole('button', { name: 'Potwierdź telefon' });
  await confirm.click();
  await page.getByLabel('Numer telefonu', { exact: true }).fill('501222399');
  await page.getByRole('button', { name: 'Zapisz telefon' }).click();
  await expect(confirm).toHaveCount(0);
  expect((await guest.get()).data()).toMatchObject({
    phone: '501222399',
    phoneNumber: '501222399',
    attendingMemberIds: ['b'],
  });

  const statusButton = page.locator('.event-details__guest-status-button');
  const option = (status: string) => page.locator(
    `.event-details__status-dropdown-item[data-status="${status}"]`
  );
  await statusButton.click();
  await expect(option('accepted')).toBeDisabled();
  // Another window receives a new reply while the menu stays open.
  await guest.update({ status: 'declined', replyVersion: 1, attendingCount: 0, attendingMemberIds: [] });
  await event.update({ acceptedCount: 0, declinedCount: 2 });
  await option('maybe').click();
  await expect(statusButton).toHaveAttribute('data-status', 'declined');
  await expect(statusButton).toBeEnabled();
  expect((await guest.get()).get('replyVersion')).toBe(1);

  await statusButton.click();
  const members = (await guest.get()).get('partyMembers');
  await guest.update({
    partyVersion: 1,
    partyMembers: [members[0], { ...members[1], id: 'c', firstName: 'Adam' }],
  });
  await option('accepted').click();
  await expect(page.locator('.event-details__guest-name')).toContainText('Adam');
  await expect(statusButton).toBeEnabled();
  expect((await guest.get()).get('status')).toBe('declined');

  const setStatus = async (status: string) => {
    await statusButton.click();
    await page
      .locator(`.event-details__status-dropdown-item[data-status="${status}"]`)
      .click();
    await expect(statusButton).toBeEnabled();
    await expect(statusButton).toHaveAttribute('data-status', status);
  };
  await setStatus('pending');
  expect((await guest.get()).data()).toMatchObject({
    attendingCount: 0,
    attendingMemberIds: [],
    respondedAt: null,
  });
  expect((await event.get()).data()).toMatchObject({
    acceptedCount: 0,
    declinedCount: 0,
    pendingCount: 2,
  });
  await setStatus('accepted');
  expect((await guest.get()).data()).toMatchObject({
    attendingCount: 2,
    attendingMemberIds: ['a', 'c'],
  });
  expect((await event.get()).data()).toMatchObject({
    acceptedCount: 2,
    declinedCount: 0,
    pendingCount: 0,
  });

  const remove = page.locator('.event-details__guest-remove');
  const dialog = page.getByRole('dialog');
  const confirmRemoval = dialog.getByRole('button', { name: 'Usuń gościa', exact: true });
  await remove.click();
  await expect(confirmRemoval).toBeEnabled();
  await guest.update({ checkedInCount: 1 });
  await confirmRemoval.click();
  await expect(dialog).toHaveCount(0);
  expect((await guest.get()).get('checkedInCount')).toBe(1);
  expect((await event.get()).get('guestCount')).toBe(2);
  await page.reload();
  await remove.click();
  await expect(confirmRemoval).toBeDisabled();
  await expect(dialog).toContainText('cofnij obecność');
  await dialog.getByRole('button', {name:'Anuluj'}).click();
  await expect(dialog).toHaveCount(0);
});

test('zmiana partnera w drugim oknie blokuje stare RSVP i pozwala wybrać nowego uczestnika', async ({
  page,
  browser,
}) => {
  const { uid } = await login(page);
  const event = db.collection('events').doc();
  const contact = db.collection('contacts').doc();
  const invitation = db.collection('guests').doc();
  const link = db.collection('rsvpTokens').doc();
  const now = new Date();
  const date = new Date(Date.now() + 86400000);
  const batch = db.batch();
  batch.set(event, {
    userId: uid,
    title: 'Zmiana składu pary',
    date,
    location: 'Poznań',
    description: 'Test',
    createdAt: now,
    updatedAt: now,
    status: 'active',
    maxGuests: 2,
    guestCount: 2,
    pendingCount: 2,
    acceptedCount: 0,
    declinedCount: 0,
  });
  const primary = { firstName: 'Ala', lastName: 'Test' };
  const partner = {
    firstName: 'Jan',
    lastName: 'Test',
    dietaryRestrictions: 'bez mleka',
  };
  batch.set(contact, {
    ...primary,
    userId: uid,
    email: 'ala@example.test',
    createdAt: now,
  });
  batch.set(invitation, {
    userId: uid,
    eventId: event.id,
    contactId: contact.id,
    invitedAt: now,
    createdAt: now,
    status: 'pending',
    invitedSeatCount: 2,
    attendingCount: 0,
    attendingMemberIds: [],
    invitationKind: 'couple',
    plusOneType: 'withDetails',
    plusOneDetails: partner,
    partyMembers: [
      { id: 'a', role: 'primary', ...primary },
      { id: 'b', role: 'partner', ...partner },
    ],
  });
  batch.set(link, {
    eventId: event.id,
    eventGuestId: invitation.id,
    token: link.id,
    createdAt: now,
    expiresAt: date,
  });
  await batch.commit();
  const guest = await browser.newPage({ locale: 'pl-PL' });
  try {
    await localOnly(guest);
    await guest.goto(new URL('/rsvp/' + link.id + '?lang=pl', page.url()).href);
    await guest.locator('.rsvp-option--accepted').click();
    await guest.getByRole('checkbox', { name: 'Ala Test' }).uncheck();
    const diet = guest.locator('.rsvp-party__dietary');
    await expect(diet).toHaveValue('bez mleka');
    await diet.fill('bez jajek');

    await page.goto('/dashboard/events/' + event.id);
    await page.getByTitle('Edytuj informacje o osobie towarzyszącej').click();
    await page.locator('#edit-plusone-firstname').fill('Piotr');
    await expect(page.locator('#edit-plusone-dietary')).toHaveValue('');
    await page.locator('button[form="plus-one-form"]').click();
    await expect(page.locator('#plus-one-form')).toHaveCount(0);
    const edited = (await invitation.get()).data()!;
    const partnerId = edited.partyMembers[1].id;
    expect(partnerId).not.toBe('b');
    expect(edited.partyVersion).toBe(1);

    const submit = guest.getByRole('button', { name: 'Wyślij odpowiedź' });
    await submit.click();
    await expect(guest.getByRole('alert')).toContainText(
      'Skład zaproszenia się zmienił'
    );
    await expect(submit).toBeDisabled();
    expect((await invitation.get()).data()).toEqual(edited);
    expect((await event.get()).data()).toMatchObject({
      pendingCount: 2,
      acceptedCount: 0,
    });

    await guest.getByRole('button', { name: 'Odśwież zaproszenie' }).click();
    await guest.locator('.rsvp-option--accepted').click();
    await guest.getByRole('checkbox', { name: 'Ala Test' }).uncheck();
    await expect(
      guest.getByRole('checkbox', { name: 'Piotr Test' })
    ).toBeChecked();
    await expect(diet).toHaveValue('');
    await page.getByTitle('Edytuj informacje o osobie towarzyszącej').click();
    await expect(page.locator('#edit-plusone-firstname')).toHaveValue('Piotr');
    await guest.getByRole('checkbox', { name: 'Ala Test' }).check();
    await diet.first().fill('ukryta');
    await guest.getByRole('checkbox', { name: 'Ala Test' }).uncheck();
    await diet.fill('bez jajek');
    const sent = guest.waitForRequest(
      r => r.url().endsWith('/processRSVPResponse') && r.method() === 'POST'
    );
    await submit.click();
    expect((await sent).postDataJSON().data.response.memberDietary).toEqual({
      [partnerId]: 'bez jajek',
    });
    await expect(
      guest.getByRole('button', { name: 'Zmień odpowiedź' })
    ).toBeVisible();
    expect((await invitation.get()).data()).toMatchObject({
      attendingMemberIds: [partnerId],
      attendingCount: 1,
      plusOneDetails: { firstName: 'Piotr', dietaryRestrictions: 'bez jajek' },
    });
    await page.locator('button[form="plus-one-form"]').click();
    await expect(page.locator('#plus-one-form')).toHaveCount(0);
    await expect(page.locator('.event-details__guest-diet')).toContainText(
      'Piotr Test — bez jajek'
    );
    expect((await invitation.get()).get('plusOneDetails.dietaryRestrictions')).toBe('bez jajek');
    expect((await event.get()).data()).toMatchObject({
      pendingCount: 0,
      acceptedCount: 1,
      declinedCount: 1,
    });
  } finally {
    await guest.close();
  }
});

test('wymiana adresata aktualizuje otwarte stanowisko wejścia', async ({ page }) => {
  const { uid } = await login(page);
  const event = db.collection('events').doc();
  const contact = db.collection('contacts').doc();
  const guest = db.collection('guests').doc();
  const now = new Date();
  const batch = db.batch();
  batch.set(event, {
    userId: uid, title: 'Wejście', location: 'Poznań', description: 'Test',
    date: new Date(Date.now() + 86400000), createdAt: now, updatedAt: now,
    status: 'active', maxGuests: 10, guestCount: 1, pendingCount: 1,
  });
  batch.set(contact, {
    userId: uid, firstName: 'Ala', lastName: 'Test', createdAt: now,
    email: 'ala@example.test', phone: '501222333', notes: 'prywatne',
    dietaryRestrictions: 'bez mleka', tags: ['Rodzina'],
  });
  batch.set(guest, {
    eventId: event.id, userId: uid, contactId: contact.id, createdAt: now,
    invitedAt: now, status: 'pending', invitedSeatCount: 1,
  });
  await batch.commit();
  await page.goto('/dashboard/events/' + event.id);
  await page.getByRole('button', { name: 'Wejście i QR' }).click();
  const entry = page.locator('.guest-entry');
  await expect(entry).toContainText('ala@example.test');
  const editor = await page.context().newPage();
  try {
    await localOnly(editor);
    await editor.goto('/dashboard/contacts');
    await editor.getByRole('button', { name: 'Edytuj kontakt: Ala Test' }).click();
    await editor.locator('#edit-contact-modal-email').fill('ewa@example.test');
    const save = editor.getByRole('button', { name: 'Zapisz zmiany' });
    await expect(save).toBeDisabled();
    await editor.getByRole('radio', { name: /Nie, zmieniam/ }).check();
    await expect(editor.locator('#edit-contact-modal-phone')).toHaveValue('');
    await expect(editor.locator('#edit-contact-modal-notes')).toHaveValue('');
    await editor.locator('#edit-contact-modal-firstName').fill('Ewa');
    await save.click();
    await expect(entry).toContainText('ewa@example.test');
    await expect(entry).toContainText('Ewa Test');
    await expect(entry).not.toContainText('ala@example.test');
    expect((await guest.get()).exists).toBe(false);
    expect((await contact.get()).data()).toMatchObject({
      phone: '', notes: '', dietaryRestrictions: '', tags: [],
    });
    await entry.getByRole('button', { name: 'Na miejscu', exact: true }).click();
    await expect(entry.locator('header b')).toHaveText('1 / 1');
  } finally {
    await editor.close();
  }
});

test('dwa wpisy tej samej pary wymagają wskazania osobnego zaproszenia', async ({
  page,
}) => {
  const { uid } = await login(page);
  const event = db.collection('events').doc();
  const contact = db.collection('contacts').doc();
  const main = db.collection('guests').doc();
  const extra = db.collection('guests').doc();
  const keep = db.collection('guests').doc();
  const now = new Date();
  const batch = db.batch();
  batch.set(event, {
    userId: uid, title: 'Lista par', location: 'Poznań', description: 'Test',
    date: new Date(Date.now() + 86400000), createdAt: now, updatedAt: now,
    status: 'active', maxGuests: 4, guestCount: 4, pendingCount: 4,
  });
  batch.set(contact, {
    userId: uid, firstName: 'Ala', lastName: 'Test', createdAt: now,
    email: 'ala@example.test',
  });
  const guest = {
    eventId: event.id, userId: uid, createdAt: now,
    invitedAt: now, status: 'pending',
  };
  const partner = { firstName: 'Jan', lastName: 'Test' };
  batch.set(main, {
    ...guest, contactId: contact.id, invitedSeatCount: 2,
    plusOneType: 'withDetails', plusOneDetails: partner,
  });
  for (const row of [extra, keep]) {
    batch.set(row, { ...guest, ...partner });
    batch.set(db.collection('rsvpTokens').doc(), {
      eventId: event.id, eventGuestId: row.id, token: row.id,
      createdAt: now, expiresAt: new Date(Date.now() + 86400000),
    });
  }
  await batch.commit();
  await page.goto('/dashboard/events/' + event.id);
  const review = page.getByRole('button', { name: 'Sprawdź zaproszenia' });
  const exportList = page.getByRole('button', { name: 'Pobierz listę' });
  await expect(exportList).toBeEnabled();
  await expect(review).toHaveCount(0);
  // A correction in another tab makes the previously independent entries ambiguous.
  await event.update({ guestCount: 3, pendingCount: 3 });
  await exportList.click();
  await expect(review).toBeVisible();
  const entry = page.locator('.guest-entry');
  const openEntry = page.getByRole('button', { name: 'Wejście i QR' });
  await openEntry.click();
  await expect(entry.locator('header')).toContainText('0 / 3');
  await expect(entry.getByRole('alert')).toContainText('Nierozstrzygnięte miejsca: 1');
  await expect(entry.locator('.guest-entry__row')).toHaveCount(1);
  await event.update({ guestCount: 4, pendingCount: 4 });
  await expect(entry.locator('.guest-entry__row')).toHaveCount(3);
  await expect(entry.locator('header')).toContainText('0 / 4');
  await event.update({ guestCount: 3, pendingCount: 3 });
  await expect(entry.locator('.guest-entry__row')).toHaveCount(1);
  await expect(entry.getByRole('alert')).toContainText('Nierozstrzygnięte miejsca: 1');
  await page.keyboard.press('Escape');
  await review.click();
  const confirm = page.getByRole('button', { name: 'Zatwierdź wybór' });
  await expect(confirm).toBeDisabled();
  await page.getByRole('checkbox', { name: new RegExp(keep.id) }).check();
  // Another tab issued a new RSVP link after the organizer opened the modal.
  const newer = db.collection('rsvpTokens').doc();
  await newer.set({
    eventId: event.id, guestId: extra.id, token: newer.id,
    createdAt: new Date(), expiresAt: new Date(Date.now() + 86400000),
  });
  await confirm.click();
  await expect(page.getByText('Zaproszenia zmieniły się. Sprawdź listę i wybierz ponownie.')).toBeVisible();
  expect((await newer.get()).exists).toBe(true);
  expect((await extra.get()).get('legacyCompanionOf')).toBeUndefined();
  await review.click();
  await expect(confirm).toBeDisabled();
  await page.getByRole('checkbox', { name: new RegExp(keep.id) }).check();
  await confirm.click();
  await expect(review).toHaveCount(0);
  await openEntry.click();
  await expect(entry.locator('.guest-entry__row')).toHaveCount(2);
  await expect(entry.locator('header')).toContainText('0 / 3');
  await expect(entry.getByRole('alert')).toHaveCount(0);
  expect((await extra.get()).get('legacyCompanionOf')).toBe(main.id);
  expect((await keep.get()).get('invitedSeatCount')).toBe(1);
  expect((await event.get()).get('guestCount')).toBe(3);
  const tokens = await db.collection('rsvpTokens').where('eventId', '==', event.id).get();
  expect(tokens.docs.map(row => row.get('eventGuestId'))).toEqual([keep.id]);
});

test('wydanie i wycofanie linku zmienia listę wejść bez edycji gości', async ({ page }) => {
  const { uid } = await login(page);
  const event = db.collection('events').doc();
  const now = new Date();
  const batch = db.batch();
  batch.set(event, {
    userId: uid, title: 'Linki par', location: 'Poznań', description: 'Test',
    date: new Date(Date.now() + 86400000), createdAt: now, updatedAt: now,
    status: 'active', maxGuests: 6, guestCount: 5, pendingCount: 5,
  });
  const guest = { eventId: event.id, userId: uid, invitedAt: now, createdAt: now, status: 'pending' };
  const candidates = ['Jan', 'Adam'].map(firstName => {
    const contact = db.collection('contacts').doc();
    const partner = { firstName, lastName: 'Test' };
    batch.set(contact, { userId: uid, firstName: 'Ala', lastName: firstName, createdAt: now });
    batch.set(db.collection('guests').doc(), {
      ...guest, contactId: contact.id, invitedSeatCount: 2,
      plusOneType: 'withDetails', plusOneDetails: partner,
    });
    const row = db.collection('guests').doc();
    batch.set(row, { ...guest, ...partner });
    return row;
  });
  await batch.commit();
  await page.goto('/dashboard/events/' + event.id);
  await page.getByRole('button', { name: 'Wejście i QR' }).click();
  const entry = page.locator('.guest-entry');
  const rows = entry.locator('.guest-entry__row');
  await expect(rows).toHaveCount(2);
  await expect(entry.getByRole('alert')).toContainText('Nierozstrzygnięte miejsca: 1');
  const link = db.collection('rsvpTokens').doc();
  await link.set({
    eventId: event.id, eventGuestId: candidates[0].id, token: link.id,
    createdAt: now, expiresAt: new Date(Date.now() + 86400000),
  });
  await expect(rows).toHaveCount(3);
  await expect(entry.getByRole('alert')).toHaveCount(0);
  await link.delete();
  await expect(rows).toHaveCount(2);
  await expect(entry.getByRole('alert')).toContainText('Nierozstrzygnięte miejsca: 1');
  await expect(entry.locator('header b')).toHaveText('0 / 5');
});

test('automatyczne zakończenie wydarzenia w dwóch kartach tworzy jedną aktywność', async ({ page }) => {
  const { uid } = await login(page);
  const event = await db.collection('events').add({
    userId: uid, title: 'Minione spotkanie', location: 'Toruń', description: 'Test',
    date: new Date(Date.now() - 60000), createdAt: new Date(), updatedAt: new Date(),
    status: 'active', maxGuests: 10, guestCount: 0,
  });
  const second = await page.context().newPage();
  try {
    await localOnly(second);
    await Promise.all([page, second].map(async tab => {
      await tab.goto('/dashboard/events/' + event.id);
      await expect(tab.locator('[data-state="completed"]')).toContainText('Zakończone');
    }));
    expect((await event.get()).get('status')).toBe('completed');
    const history = await db.collection('activities').where('eventId', '==', event.id).get();
    const updates = history.docs.filter(row => row.get('type') === 'event_updated');
    expect(updates).toHaveLength(1);
    const notes = await db.collection('notifications').where('eventId', '==', event.id).get();
    expect(notes.docs.map(row => row.get('activityId'))).toEqual([updates[0].id]);
  } finally {
    await second.close();
  }
});

test('otwarta karta kończy wydarzenie po terminie bez przeładowania', async ({ page }) => {
  const { uid } = await login(page);
  const event = await db.collection('events').add({
    userId: uid, title: 'Spotkanie dziś', location: 'Toruń', description: 'Test',
    date: new Date(Date.now() + 10000), createdAt: new Date(), updatedAt: new Date(),
    status: 'active', maxGuests: 10, guestCount: 0,
  });
  const firstCheck = page.waitForResponse(response =>
    response.url().endsWith('/eventCommand') && response.request().method() === 'POST'
  );
  await page.goto('/dashboard/events/' + event.id);
  const response = await firstCheck;
  expect((await response.json()).result.retryAfterMs).toBeGreaterThan(0);
  await expect(page.locator('[data-state="active"]')).toContainText('Aktywne');
  await expect(page.locator('[data-state="completed"]')).toContainText('Zakończone', { timeout: 25000 });
  expect((await event.get()).get('status')).toBe('completed');
});

test('zmiana terminu zakończonego wydarzenia wymaga świadomego wznowienia', async ({ page }) => {
  const { uid } = await login(page);
  const event = await db.collection('events').add({
    userId: uid, title: 'Powrót', location: 'Toruń', description: 'Spotkanie',
    date: new Date(Date.now() - 86400000), createdAt: new Date(), updatedAt: new Date(),
    rsvpDeadline: new Date(Date.now() - 172800000), timeZone: 'Europe/Warsaw',
    status: 'completed', maxGuests: 10, guestCount: 0,
  });
  const edit = '/dashboard/events/edit/' + event.id;
  const reopen = page.getByRole('checkbox', { name: /Wznów wydarzenie/ });
  const save = page.getByRole('button', { name: 'Zapisz zmiany' });
  await page.goto(edit);
  const future = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  await page.locator('#date').fill(future);
  await expect(reopen).not.toBeChecked();
  await save.click();
  await expect(page.locator('[data-state="completed"]')).toBeVisible();
  expect((await event.get()).get('status')).toBe('completed');
  await page.goto(edit);
  await reopen.check();
  await expect(page.getByRole('alert')).toContainText('Termin RSVP już minął');
  await page.locator('#rsvpDeadlineDate').fill('');
  await page.locator('#rsvpDeadlineTime').fill('');
  await event.update({ guestCount: 1, pendingCount: 1 });
  await save.click();
  await expect(page.locator('[data-state="active"]')).toBeVisible();
  expect((await event.get()).data()).toMatchObject({
    status: 'active', guestCount: 1, pendingCount: 1, rsvpDeadline: null,
  });
});

test('przesunięcie terminu w formularzu przedłuża wysłany link RSVP', async ({ page }) => {
  const { uid } = await login(page);
  const date = new Date(Date.now() + 86400000);
  const event = await db.collection('events').add({
    userId: uid, title: 'Przesunięte', location: 'Toruń', description: 'Spotkanie',
    date, createdAt: new Date(), updatedAt: new Date(), timeZone: 'Europe/Warsaw',
    status: 'active', maxGuests: 10, guestCount: 0,
  });
  const link = await db.collection('rsvpTokens').add({
    eventId: event.id, eventGuestId: 'guest-' + event.id, token: crypto.randomUUID(),
    createdAt: new Date(), expiresAt: date,
  });
  await page.goto('/dashboard/events/edit/' + event.id);
  await page.locator('input[type=file]').setInputFiles({
    name: 'duze.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(10 * 1024 * 1024 + 1),
  });
  await expect(page.getByText('Zdjęcie może mieć najwyżej 10 MB.')).toBeVisible();
  await page.locator('#date').fill(new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
  await page.getByRole('button', { name: 'Zapisz zmiany' }).click();
  await expect(page.locator('[data-state="active"]')).toBeVisible();
  await expect.poll(async () => {
    const [saved, sent] = await Promise.all([event.get(), link.get()]);
    return sent.get('expiresAt').toMillis() === saved.get('date').toMillis() &&
      saved.get('date').toMillis() > date.getTime();
  }, { timeout: 15000 }).toBe(true);
});

test('starszy formularz nie nadpisuje nowego terminu ani anulowania', async ({ page }) => {
  const { uid } = await login(page);
  const event = await db.collection('events').add({
    userId: uid, title: 'Pierwszy termin', location: 'Toruń', description: 'Spotkanie',
    date: new Date(Date.now() + 86400000), createdAt: new Date(), updatedAt: new Date(),
    status: 'active', maxGuests: 10, guestCount: 0,
  });
  await page.goto('/dashboard/events/edit/' + event.id);
  const title = page.locator('#title');
  await title.fill('Moja zmiana');
  const next = new Date(Date.now() + 7 * 86400000);
  await event.update({ date: next });
  await page.getByRole('button', { name: 'Zapisz zmiany' }).click();
  await expect(page.getByText(/Wydarzenie zmieniło się w trakcie edycji/)).toBeVisible();
  await expect(title).toHaveValue('Moja zmiana');
  expect((await event.get()).get('date').toMillis()).toBe(next.getTime());
  await page.reload();
  await title.fill('Druga zmiana');
  await event.update({ status: 'cancelled' });
  await page.getByRole('button', { name: 'Zapisz zmiany' }).click();
  await expect(page.getByText(/Wydarzenie zmieniło się w trakcie edycji/)).toBeVisible();
  expect((await event.get()).data()).toMatchObject({ title: 'Pierwszy termin', status: 'cancelled' });
  await page.reload();
  await expect(title).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /Wznów wydarzenie/ })).toHaveCount(0);
});

test('reset hasła pokazuje potwierdzenie, a błąd rejestracji zachowuje dane formularza', async ({ page }) => {
  const owner = await createOwner();
  await localOnly(page);
  await page.goto('/forgot-password?lang=pl');
  await page.locator('input[name=email]').fill(owner.email);
  await page.locator('form button[type=submit]').click();
  await expect(page.getByText('Jeśli konto istnieje, wysłaliśmy wiadomość')).toBeVisible();

  await page.goto('/register?lang=pl');
  await page.locator('[name=firstName]').fill('Jan');
  await page.locator('[name=lastName]').fill('Test');
  await page.locator('[name=email]').fill(owner.email);
  await page.locator('form button[type=submit]').click();
  await page.locator('[name=password]').fill('Haslo12345!');
  await page.locator('[name=confirmPassword]').fill('Haslo12345!');
  await page.locator('.register-flow__terms .gate__check-mark').click();
  await page.locator('form button[type=submit]').click();
  await expect(page.getByText('Użytkownik z tym adresem email już istnieje')).toBeVisible();
  await expect(page.locator('[name=password]')).toHaveValue('Haslo12345!');
});

test('logowanie wraca do otwartej strony i odtwarza brakujący profil', async ({ page }) => {
  const owner = await createOwner();
  await db.doc('users/' + owner.uid).delete();
  await localOnly(page);
  await page.goto('/dashboard/contacts?lang=pl');
  await expect(page).toHaveURL(/\/login/);
  await page.locator('input[name=email]').fill(owner.email);
  await page.locator('input[name=password]').fill(owner.password);
  await page.locator('form button[type=submit]').click();
  await expect(page).toHaveURL(/\/dashboard\/contacts/);
  expect((await db.doc('users/' + owner.uid).get()).data()).toMatchObject({
    email: owner.email,
    planType: 'starter',
  });
});

test('link z maila potwierdza adres i otwiera panel z komunikatem', async ({ page }) => {
  const { uid, email } = await login(page);
  await app.auth().updateUser(uid, { emailVerified: false });
  await page.reload();
  const banner = page.locator('.verify-email');
  await expect(banner).toContainText('Potwierdź adres');
  await banner.getByRole('button', { name: 'Wyślij link ponownie' }).click();
  await expect(banner).toContainText('Wysłaliśmy nowy link');
  const { oobCodes } = await (
    await fetch('http://127.0.0.1:9099/emulator/v1/projects/demo-partypass/oobCodes')
  ).json();
  const { oobCode } = oobCodes.findLast(
    (sent: { email: string; requestType: string }) =>
      sent.email === email && sent.requestType === 'VERIFY_EMAIL'
  );
  await page.goto('/auth/action?mode=verifyEmail&lang=pl&oobCode=' + oobCode);
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByText('Adres e-mail potwierdzony')).toBeVisible();
  await expect(banner).toHaveCount(0);
  expect((await app.auth().getUser(uid)).emailVerified).toBe(true);
});

test('zmiana i usuwanie konta pokazują wynik bez zamykania formularza', async ({ page }) => {
  const owner = await login(page);
  await page.goto('/dashboard/settings');
  await page.getByRole('tab', { name: /Bezpieczeństwo/ }).click();
  await page.locator('#security-current-password').fill('zle-haslo');
  await page.locator('#security-new-password').fill('NoweHaslo123!');
  await page.locator('#security-confirm-password').fill('NoweHaslo123!');
  const save = page.locator('form button[type=submit]');
  await save.click();
  await expect(page.getByText('Nieprawidłowe hasło')).toBeVisible();
  await page.locator('#security-current-password').fill(owner.password);
  await save.click();
  await expect(page.getByText('Hasło zostało zmienione')).toBeVisible();

  await page.getByRole('button', { name: 'Usuń konto' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByPlaceholder('Twoje hasło').fill('zle-haslo');
  await dialog.getByPlaceholder('USUŃ KONTO').fill('USUŃ KONTO');
  await dialog.getByRole('button', { name: 'Usuń konto' }).click();
  await expect(dialog.getByText('Nieprawidłowe hasło')).toBeVisible();
});

test('aktywności usuwają tylko własne wygasłe powiadomienia', async ({ page }) => {
  const { uid } = await login(page);
  const add = (userId: string, expiresAt: Date | null) =>
    db.collection('notifications').add({
      userId, expiresAt, type: 'activity', priority: 'low', title: 'Test',
      message: 'Test', read: false, timestamp: new Date(), createdAt: new Date(),
    });
  const past = new Date(Date.now() - 1000);
  const expired = await add(uid, past);
  const kept = [
    await add(uid, null),
    await add(uid, new Date(Date.now() + 86400000)),
    await add('inne-konto', past),
  ];
  await page.goto('/dashboard/activities');
  await expect.poll(async () => (await expired.get()).exists).toBe(false);
  for (const row of kept) expect((await row.get()).exists).toBe(true);
});

test('gość widzi opis, a organizator na bieżąco dietę, wiadomość i notatkę', async ({ page, browser }) => {
  const { uid } = await login(page);
  const now = new Date();
  const event = await db.collection('events').add({
    userId: uid, title: 'Kolacja', location: 'Poznań', description: 'Opis dla gości',
    date: new Date(Date.now() + 86400000), createdAt: now, updatedAt: now,
    status: 'active', maxGuests: 1, guestCount: 1, pendingCount: 1,
    acceptedCount: 0, declinedCount: 0, allowPlusOne: true,
  });
  // The contact was deleted earlier; the invitation stays editable.
  const row = await db.collection('guests').add({
    userId: uid, eventId: event.id, firstName: 'Ala', lastName: 'Test',
    email: 'ala@example.test', status: 'pending', invitedSeatCount: 1,
    invitationKind: 'individual', eventSpecificNotes: 'Stolik 7',
    createdAt: now, invitedAt: now,
  });
  await db.collection('rsvpTokens').add({
    eventId: event.id, eventGuestId: row.id, token: 'opis-' + row.id,
    createdAt: now, expiresAt: new Date(Date.now() + 86400000),
  });
  await page.goto('/dashboard/events/' + event.id);
  const status = page.getByTitle('Zmień status');
  await expect(status).toHaveAttribute('data-status', 'pending');

  const guest = await browser.newPage({ locale: 'pl-PL' });
  try {
    await localOnly(guest);
    await guest.goto(new URL('/rsvp/opis-' + row.id + '?lang=pl', page.url()).href);
    await expect(guest.getByText('Opis dla gości')).toBeVisible();
    await guest.locator('.rsvp-option--accepted').click();
    await guest.locator('#invite-diet').fill('bez orzechów');
    await guest.locator('#invite-notes').fill('Będę później');
    await guest.getByRole('button', { name: 'Wyślij odpowiedź' }).click();
    await expect(guest.getByRole('button', { name: 'Zmień odpowiedź' })).toBeVisible();
  } finally {
    await guest.close();
  }
  // No reload of the organizer's page.
  await expect(status).toHaveAttribute('data-status', 'accepted');
  const list = page.locator('.event-details__guest');
  await expect(list).toContainText('Dieta: bez orzechów');
  await expect(list).toContainText('Wiadomość od gościa: Będę później');
  await expect(list).toContainText('Twoja notatka: Stolik 7');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Pobierz listę' }).click();
  const csv = await readFile(await (await download).path(), 'utf8');
  expect(csv).toContain('"bez orzechów";"Będę później";"Stolik 7"');

  // A full event explains why the new person is missing.
  await page.getByRole('button', { name: 'Dodaj gości' }).click();
  await page.getByRole('button', { name: 'Dodaj nowy kontakt' }).click();
  await page.getByPlaceholder('Wprowadź imię').fill('Nowy');
  await page.getByPlaceholder('Wprowadź nazwisko').fill('Gość');
  await page.getByPlaceholder('np. anna@example.com').fill('nowy@example.test');
  await page.getByRole('button', { name: 'Dodaj kontakt', exact: true }).click();
  await expect(page.getByText(/zapisano, ale nie dodano go do wydarzenia\. Brak wolnych miejsc\.$/)).toBeVisible();

  await event.update({ maxGuests: 2 });
  await page.getByTitle('Edytuj informacje o osobie towarzyszącej').click();
  await page.locator('#plus-one-form').getByLabel('Z osobą towarzyszącą').check();
  await page.locator('#edit-plusone-firstname').fill('Jan');
  await page.locator('button[form="plus-one-form"]').click();
  await expect(page.locator('#plus-one-form')).toHaveCount(0);
  await expect(list).toContainText('Ala Test i Jan');
  expect((await event.get()).data()).toMatchObject({ guestCount: 2, pendingCount: 2, acceptedCount: 0 });

  await page.goto('/dashboard/events/edit/' + event.id);
  await page.locator('[name=maxGuests]').fill('1');
  await page.getByRole('button', { name: 'Zapisz zmiany' }).click();
  await expect(page.getByText(/Miejsca zajęte przez zaproszenia: 2/)).toBeVisible();
  // Another tab adds an invitation after this form was opened.
  await event.update({ guestCount: 4, maxGuests: 5 });
  await page.locator('[name=maxGuests]').fill('3');
  await page.getByRole('button', { name: 'Zapisz zmiany' }).click();
  await expect(page.getByText(/Miejsca zajęte przez zaproszenia: 4/)).toBeVisible();
});

test('Menu konta na stronie głównej: linki, klawiatura, zamykanie i wylogowanie', async ({
  page,
}) => {
  const { email } = await login(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?lang=pl');
  const trigger = page.getByRole('button', { name: 'Menu konta: Ola Test' });
  const plan = page.getByRole('link', { name: 'Plan Starter' });
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(plan).toBeHidden();

  await trigger.click();
  await expect(plan).toBeVisible();
  await expect(page.locator('.user-menu--open')).toContainText(email);
  await page.keyboard.press('Escape');
  await expect(plan).toBeHidden();
  await expect(trigger).toBeFocused();

  // Keyboard: open, walk through every item, leave the menu.
  await page.keyboard.press('Enter');
  await expect(plan).toBeVisible();
  for (const name of ['Dashboard', 'Plan Starter', 'Ustawienia']) {
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name, exact: true })).toBeFocused();
  }
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Wyloguj się' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(plan).toBeHidden();

  await trigger.click();
  await page.mouse.click(200, 500);
  await expect(plan).toBeHidden();

  await trigger.click();
  await plan.click();
  await expect(page).toHaveURL(/\/dashboard\/plan$/);

  await page.goto('/?lang=pl');
  await trigger.click();
  await page.getByRole('button', { name: 'Wyloguj się' }).click();
  await expect(trigger).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Zaloguj się' })).toBeVisible();
});

test('organizator odwołuje i przywraca wydarzenie, a gość widzi aktualny stan', async ({ page, browser }) => {
  const { uid } = await login(page);
  const now = new Date();
  const event = await db.collection('events').add({
    userId: uid, title: 'Bal zimowy', location: 'Poznań, Stary Rynek 1', description: 'Opis',
    date: new Date(Date.now() + 3 * 86400000), createdAt: now, updatedAt: now,
    status: 'active', maxGuests: 5, guestCount: 1, pendingCount: 1,
    acceptedCount: 0, declinedCount: 0,
  });
  const row = await db.collection('guests').add({
    userId: uid, eventId: event.id, firstName: 'Ala', lastName: 'Test',
    email: 'ala@example.test', status: 'pending', invitedSeatCount: 1,
    invitationKind: 'individual', createdAt: now, invitedAt: now,
  });
  await db.collection('rsvpTokens').add({
    eventId: event.id, eventGuestId: row.id, token: 'bal-' + row.id,
    createdAt: now, expiresAt: new Date(Date.now() + 3 * 86400000),
  });
  await page.goto('/dashboard/events/' + event.id);
  await page.getByRole('button', { name: 'Odwołaj', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Odwołaj wydarzenie' }).click();
  await expect(page.locator('[data-state="cancelled"]')).toContainText('Odwołane');
  await expect(page.getByText('Wydarzenie zostało odwołane.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Dodaj gości' })).toBeDisabled();
  expect((await event.get()).get('status')).toBe('cancelled');

  const guest = await browser.newPage({ locale: 'pl-PL' });
  try {
    await localOnly(guest);
    const link = new URL('/rsvp/bal-' + row.id, page.url()).href;
    await guest.goto(link + '?lang=pl');
    await expect(guest.getByRole('heading', { name: 'Wydarzenie odwołane' })).toBeVisible();
    await expect(guest.getByText('Bal zimowy')).toBeVisible();
    await guest.goto(link + '?lang=en');
    await expect(guest.getByRole('heading', { name: 'Event cancelled' })).toBeVisible();

    await page.getByRole('button', { name: 'Przywróć' }).click();
    await expect(page.locator('[data-state="active"]')).toBeVisible();
    await guest.goto(link + '?lang=pl');
    await guest.locator('.rsvp-option--accepted').click();
    await guest.getByRole('button', { name: 'Wyślij odpowiedź' }).click();
    await expect(guest.getByRole('button', { name: 'Zmień odpowiedź' })).toBeVisible();

    // After the deadline the guest still sees when, where and their own reply.
    await event.update({ rsvpDeadline: new Date(Date.now() - 60000) });
    await guest.reload();
    await expect(guest.getByRole('heading', { name: 'Czas na odpowiedź już minął' })).toBeVisible();
    await expect(guest.getByText('Bal zimowy')).toBeVisible();
    await expect(guest.getByText(/Stary Rynek 1/)).toBeVisible();
    await expect(guest.getByText(/^Twoja odpowiedź:/)).toBeVisible();
  } finally {
    await guest.close();
  }
  const notifications = await db.collection('notifications').where('eventId', '==', event.id).get();
  expect(notifications.docs.map(doc => doc.get('title'))).toContain('Nowa odpowiedź gościa');
});

test('wydarzenie z ponad 20 gośćmi się otwiera', async ({ page }) => {
  const { uid } = await login(page);
  const now = new Date();
  const batch = db.batch();
  const event = db.collection('events').doc();
  batch.set(event, {
    userId: uid, title: 'Duże spotkanie', location: 'Poznań', description: 'Opis',
    date: new Date(Date.now() + 86400000), createdAt: now, updatedAt: now,
    status: 'active', maxGuests: 50, guestCount: 45, pendingCount: 45,
  });
  for (let i = 0; i < 45; i++) {
    const contact = db.collection('contacts').doc();
    const person = { userId: uid, firstName: 'Osoba' + i, lastName: 'Test', email: `o${i}@example.test`, createdAt: now };
    batch.set(contact, person);
    batch.set(db.collection('guests').doc(), {
      ...person, eventId: event.id, contactId: contact.id, status: 'pending',
      invitedSeatCount: 1, invitationKind: 'individual', invitedAt: now,
    });
  }
  await batch.commit();
  await page.goto('/dashboard/events/' + event.id);
  await expect(page.locator('.event-details__guest')).toHaveCount(45);
});

test('panel po angielsku nie zawiera polskich tekstów', async ({ page }) => {
  test.setTimeout(150000);
  const { uid } = await login(page);
  await db.doc('users/' + uid).update({ planType: 'pro' });
  const now = new Date();
  const base = { userId: uid, location: 'London', description: 'Sample', createdAt: now, updatedAt: now, maxGuests: 9 };
  const event = await db.collection('events').add({
    ...base, title: 'Party', date: new Date(Date.now() + 3 * 86400000), status: 'active',
    guestCount: 2, pendingCount: 1, acceptedCount: 1, allowPlusOne: true, tags: ['fun'],
  });
  await db.collection('events').add({ ...base, title: 'Old', date: new Date(Date.now() - 9 * 86400000), status: 'completed', guestCount: 0 });
  await db.collection('events').add({ ...base, title: 'Off', date: new Date(Date.now() + 9 * 86400000), status: 'cancelled', guestCount: 0 });
  for (const [name, status] of [['Ann', 'accepted'], ['Bob', 'pending']]) {
    const person = { userId: uid, firstName: name, lastName: 'Smith', email: name + '@example.test', createdAt: now };
    const contact = await db.collection('contacts').add(person);
    await db.collection('guests').add({
      ...person, eventId: event.id, contactId: contact.id, status, invitedAt: now,
      invitedSeatCount: 1, invitationKind: 'individual',
      ...(status === 'accepted' ? { respondedAt: now, attendingCount: 1 } : {}),
    });
  }
  for (const [type, message] of [
    ['guest_accepted', 'Ann Smith: Potwierdził obecność'],
    ['event_updated', 'Zaktualizowano wydarzenie "Party"'],
    ['event_cancelled', 'Odwołano wydarzenie "Off"'],
  ])
    await db.collection('activities').add({ userId: uid, type, message, eventTitle: 'Party', eventId: event.id, timestamp: now });
  await db.collection('notifications').add({
    userId: uid, type: 'activity', priority: 'medium', title: 'Nowa odpowiedź gościa',
    message: 'Ann Smith: Potwierdził obecność (Party)', actionLabel: 'Zobacz wydarzenie',
    actionUrl: '/dashboard/events/' + event.id, read: false, timestamp: now, createdAt: now, expiresAt: null,
  });

  const polish = /[ąćęłńóśźż]|\b(wydarze\w*|go[sś]ci\w*|dodaj|anuluj|zapisz|usu[nń]|brak|wszystk\w*|kontakt\w*|szukaj|wybierz|termin|miejsc\w*|dzisiaj|jutro|edytuj|filtry|status zap\w*|imi[eę]|nazwisko|telefon|oczekuj\w*|potwierdz\w*|dieta|notatk\w*|wczoraj|teraz|dni|temu|godz|oraz|lub|dla|nie|nowe|nowy|ulubione|rok|osob[ay]|bez limitu)\b|\d (z|o) \d/i;
  const problems = new Set<string>();
  const check = async (where: string) => {
    // Lazy views and data replace their skeletons shortly after the route opens.
    await page.waitForTimeout(900);
    const texts = await page.evaluate(() => {
      const found: string[] = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const parent = walker.currentNode.parentElement;
        if (parent && !parent.closest('script,style,noscript,[lang=pl],.language-switcher,.leaflet-container'))
          found.push(walker.currentNode.textContent?.trim() || '');
      }
      document.querySelectorAll('[aria-label],[title],[placeholder],[alt]').forEach(item => {
        if (item.closest('.language-switcher,.leaflet-container')) return;
        for (const name of ['aria-label', 'title', 'placeholder', 'alt'])
          found.push(item.getAttribute(name) || '');
      });
      return found;
    });
    for (const text of texts)
      if (polish.test(text)) {
        problems.add(where + ': ' + text.slice(0, 120));
        console.log('PL-LEFT ' + where + ': ' + text.slice(0, 160));
      }
  };
  const open = async (path: string) => {
    await page.goto(path + (path.includes('?') ? '&' : '?') + 'lang=en');
    await check(path);
  };
  await page.evaluate(() => localStorage.setItem('partypass-language', 'en'));
  for (const path of ['', '/activities', '/analytics', '/plan', '/contact', '/search?q=an', '/contacts/import'])
    await open('/dashboard' + path);
  // Contact filters stay in the page on desktop, so this covers them too.
  await open('/dashboard/contacts');
  await page.getByRole('button', { name: 'Add contact' }).first().click();
  await check('nowy kontakt');
  await open('/dashboard/events');
  await page.getByRole('button', { name: 'Filters' }).click();
  await page.getByRole('button', { name: 'List view' }).click();
  await check('lista wydarzeń');
  await page.getByRole('button', { name: 'Grid view' }).click();
  await open('/dashboard/settings');
  for (const tab of await page.getByRole('tab').all()) {
    await tab.click();
    await check('ustawienia ' + (await tab.textContent()));
  }
  await open('/dashboard/events/edit/' + event.id);
  await open('/dashboard/events/create');
  await page.getByRole('button', { name: 'Next' }).click();
  await check('kreator 1');
  await page.locator('[name=title]').fill('New');
  await page.locator('textarea[name=description]').fill('Text');
  await page.getByRole('button', { name: 'Next' }).click();
  await check('kreator 2');
  await page.locator('[name=date]').fill(new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
  await page.locator('[name=time]').fill('18:30');
  await page.getByPlaceholder(/Conference room/).fill('London');
  await page.getByRole('button', { name: 'Next' }).click();
  await check('kreator 3');
  await page.locator('[name=maxGuests]').fill('5');
  await page.locator('.create-event__navigation').getByRole('button', { name: 'Summary' }).click();
  await check('kreator 4');
  await open('/dashboard/events/' + event.id);
  for (const name of ['Cancel event', 'Duplicate', 'Delete event', 'Send invitations', 'Check-in and QR']) {
    await page.getByRole('button', { name, exact: true }).first().click();
    await check('okno ' + name);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  await page.getByTitle('Edit plus-one information').first().click();
  await check('osoba towarzysząca');
  await page.keyboard.press('Escape');
  await page.getByTitle('Generate RSVP link and QR code').first().click();
  await check('link RSVP');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Add guests' }).click();
  await page.getByRole('button', { name: 'Add from contacts' }).click();
  await check('dodawanie z kontaktów');
  expect([...problems]).toEqual([]);
});
