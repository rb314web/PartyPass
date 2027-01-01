const assert = require('node:assert/strict');
const { test } = require('node:test');
const admin = require('firebase-admin');
const firebase = require('firebase/app');
const sdk = require('firebase/firestore');
const { randomUUID } = require('node:crypto');
const host = process.env.FIRESTORE_EMULATOR_HOST;
const projectId = 'demo-partypass';
if (!/^127\.0\.0\.1:\d+$/.test(host || ''))
  throw Error('Requires local Firestore emulator on 127.0.0.1');
admin.initializeApp({ projectId });
const db = admin.firestore();
const built = process.env.PP_FUNCTIONS_BUILD || './lib';
const { contactCommand, cleanContact, checkSeats } = require(
  built + '/contacts'
);
const { readInvitation, processRSVPResponse } = require(built + '/rsvp');
const uid = randomUUID(),
  other = randomUUID(),
  eventId = randomUUID();
const call = (action, args, user = uid) =>
  contactCommand.run({ action, ...args }, { auth: { uid: user } });
const data = {
  firstName: 'Ala',
  lastName: 'Test',
  email: 'ALa@example.org',
  notes: 'private',
  dietaryRestrictions: 'vegan',
};
test('validation', () => {
  assert.throws(() => cleanContact({ ...data, email: 'a@b@x.pl' }));
  assert.throws(() => cleanContact({ ...data, phone: '12abc' }));
  assert.throws(() =>
    checkSeats(
      { status: 'active', guestCount: 2, maxGuests: 3 },
      'couple',
      0,
      50
    )
  );
  assert.throws(() =>
    checkSeats(
      { status: 'active', allowPlusOne: false },
      'individual_with_companion',
      0,
      50
    )
  );
  assert.throws(() => checkSeats({ status: 'active' }, 'individual', 50, 50));
});
test('contact lifecycle, transaction limits, RSVP privacy and access rules', async t => {
  const client = user => {
    const app = firebase.initializeApp({ projectId }, randomUUID());
    const store = sdk.getFirestore(app);
    sdk.connectFirestoreEmulator(
      store,
      '127.0.0.1',
      Number(host.split(':')[1]),
      user ? { mockUserToken: { sub: user, user_id: user } } : {}
    );
    t.after(async () => {
      await sdk.terminate(store);
      await firebase.deleteApp(app);
    });
    return store;
  };
  const mine = client(uid),
    foreign = client(other),
    anon = client();
  await assert.rejects(
    sdk.setDoc(sdk.doc(mine, 'users', uid), { planType: 'pro' }),
    { code: 'permission-denied' }
  );
  await sdk.setDoc(sdk.doc(mine, 'users', uid), {
    planType: 'starter',
    requestedPlan: 'pro',
  });
  await assert.rejects(
    sdk.updateDoc(sdk.doc(mine, 'users', uid), { paidUntil: new Date() }),
    { code: 'permission-denied' }
  );
  const order = db.collection('payments').doc();
  await order.set({ userId: uid, status: 'pending' });
  assert.equal(
    (await sdk.getDoc(sdk.doc(mine, order.path))).get('status'),
    'pending'
  );
  await assert.rejects(sdk.getDoc(sdk.doc(foreign, order.path)), {
    code: 'permission-denied',
  });
  await assert.rejects(
    sdk.updateDoc(sdk.doc(mine, order.path), { status: 'confirmed' }),
    { code: 'permission-denied' }
  );
  await db
    .doc('userSettings/' + uid)
    .set({ notifications: { email: { enabled: false } } });
  const event = db.doc('events/' + eventId);
  await event.set({
    userId: uid,
    status: 'active',
    guestCount: 0,
    pendingCount: 0,
    maxGuests: 1,
    description: '',
    updatedAt: new Date(),
    title: 'Zaproszenie',
    coverPattern: 'lagoon',
    location: 'Test',
    isPublic: false,
    privateMetadata: 'internal',
    date: new Date(Date.now() + 3600000),
  });
  const created = await call('create', { data });
  const contactId = created.id;
  assert.equal(created.contact.email, 'ala@example.org');
  await assert.rejects(call('create', { data }), { code: 'already-exists' });
  await assert.rejects(call('delete', { contactId }, other), {
    code: 'permission-denied',
  });
  await assert.rejects(call('update', { contactId, data, version: 1 }), {
    code: 'aborted',
  });
  const guest = await call('invite', { eventId, contactId, data: {} });
  await assert.rejects(call('invite', { eventId, contactId, data: {} }), {
    code: 'already-exists',
  });
  const next = await call('create', {
    data: { ...data, email: 'b@example.org' },
  });
  await assert.rejects(
    call('invite', { eventId, contactId: next.id, data: {} }),
    { code: 'resource-exhausted' }
  );
  const token = randomUUID();
  await sdk.setDoc(sdk.doc(mine, 'rsvpTokens', token), {
    eventId,
    eventGuestId: guest.id,
    token,
    isUsed: false,
    createdAt: new Date(),
    expiresAt: new Date(Date.now() + 3600000),
  });
  const path = 'guests/' + guest.id;
  const entry = sdk.doc(mine, path);
  await sdk.updateDoc(entry, { checkedInCount: 1 });
  for (const checkedInCount of [2, -1, 0.5]) {
    await assert.rejects(sdk.updateDoc(entry, { checkedInCount }), {
      code: 'permission-denied',
    });
  }
  await sdk.updateDoc(entry, { checkedInCount: 0 });
  const oldPair = db.collection('guests').doc();
  await oldPair.set({eventId,userId:uid,plusOneDetails:{lastName:'Test'}});
  const oldEntry = sdk.doc(mine,oldPair.path);
  for(const checkedInCount of [1,2]) await sdk.updateDoc(oldEntry,{checkedInCount});
  await assert.rejects(sdk.updateDoc(oldEntry,{checkedInCount:3}),{code:'permission-denied'});
  for(const patch of [{invitedSeatCount:1},{invitedSeatCount:admin.firestore.FieldValue.delete(),plusOneType:'none'}]){
    await oldPair.update({...patch,checkedInCount:0});
    await assert.rejects(sdk.updateDoc(oldEntry,{checkedInCount:2}),{code:'permission-denied'});
  }
  await oldPair.update({ legacyCompanionOf: guest.id });
  for (const patch of [{ checkedInCount: 1 }, { status: 'accepted' }]) {
    await assert.rejects(sdk.updateDoc(oldEntry, patch), {
      code: 'permission-denied',
    });
  }
  await assert.rejects(
    sdk.setDoc(sdk.doc(mine, 'rsvpTokens', randomUUID()), {
      eventId,
      eventGuestId: oldPair.id,
      token: randomUUID(),
      isUsed: false,
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 3600000),
    }),
    { code: 'permission-denied' }
  );
  await oldPair.delete();
  const tokensForEvent = store =>
    sdk.query(
      sdk.collection(store, 'rsvpTokens'),
      sdk.where('eventId', '==', eventId)
    );
  assert.equal((await sdk.getDocs(tokensForEvent(mine))).size, 1);
  await assert.rejects(sdk.getDocs(tokensForEvent(foreign)), {
    code: 'permission-denied',
  });
  await db
    .collection('invitationLogs')
    .add({ eventId, userId: uid, sentAt: new Date() });
  const logs = store =>
    sdk.query(
      sdk.collection(store, 'invitationLogs'),
      sdk.where('userId', '==', uid),
      sdk.where('eventId', '==', eventId),
      sdk.orderBy('sentAt', 'desc')
    );
  assert.equal((await sdk.getDocs(logs(mine))).size, 1);
  await assert.rejects(sdk.getDocs(logs(foreign)), {
    code: 'permission-denied',
  });
  assert.equal(
    (
      await sdk.getDocs(
        sdk.query(
          sdk.collection(mine, 'guests'),
          sdk.where('userId', '==', uid)
        )
      )
    ).size,
    1
  );
  assert.equal(
    (
      await sdk.getDocs(
        sdk.query(
          sdk.collection(mine, 'rsvpTokens'),
          sdk.where('eventId', '==', eventId),
          sdk.where('eventGuestId', '==', guest.id)
        )
      )
    ).size,
    1
  );
  await assert.rejects(
    sdk.updateDoc(sdk.doc(mine, 'users', uid), { planType: 'enterprise' }),
    { code: 'permission-denied' }
  );
  await assert.rejects(
    sdk.updateDoc(sdk.doc(mine, path), { contactId: next.id }),
    { code: 'permission-denied' }
  );
  assert((await sdk.getDoc(sdk.doc(mine, path))).exists());
  assert.equal(
    (
      await sdk.getDocs(
        sdk.query(
          sdk.collection(mine, 'guests'),
          sdk.where('eventId', 'in', [eventId])
        )
      )
    ).size,
    1
  );
  for (const stranger of [foreign, anon]) {
    for (const key of [
      'events/' + eventId,
      path,
      'rsvpTokens/' + token,
      'contacts/' + contactId,
    ])
      await assert.rejects(sdk.getDoc(sdk.doc(stranger, key)), {
        code: 'permission-denied',
      });
    await assert.rejects(sdk.getDocs(sdk.collection(stranger, 'guests')), {
      code: 'permission-denied',
    });
  }
  await assert.rejects(
    sdk.updateDoc(sdk.doc(mine, 'contacts', contactId), { notes: 'invalid' }),
    { code: 'permission-denied' }
  );
  assert.ok((await sdk.getDoc(sdk.doc(mine, 'events', eventId))).exists());
  const mineEvent = sdk.doc(mine, 'events', eventId);
  await event.update({ status: 'completed' });
  await assert.rejects(
    sdk.updateDoc(mineEvent, { status: 'active', date: new Date(0) }),
    { code: 'permission-denied' }
  );
  await sdk.updateDoc(mineEvent, { status: 'active', date: new Date(Date.now() + 3600000) });
  await sdk.updateDoc(mineEvent, {
    description: 'Po zmianie',
    updatedAt: new Date(),
  });
  await assert.rejects(sdk.updateDoc(mineEvent, { guestCount: 0 }), {
    code: 'permission-denied',
  });
  await assert.rejects(
    sdk.updateDoc(sdk.doc(mine, path), { invitedSeatCount: 2 }),
    { code: 'permission-denied' }
  );
  await assert.rejects(sdk.deleteDoc(mineEvent), { code: 'permission-denied' });
  await assert.rejects(
    sdk.addDoc(
      sdk.collection(mine, 'events'),
      (await sdk.getDoc(mineEvent)).data()
    ),
    { code: 'permission-denied' }
  );
  assert.equal(await readInvitation.run({ token: randomUUID() }, {}), null);
  const preview = await readInvitation.run({ token }, {});
  assert.equal(preview.guest.notes, '');
  assert.equal(preview.guest.partyVersion, 0);
  await assert.rejects(sdk.updateDoc(sdk.doc(mine, path), {partyVersion: 10}), {
    code: 'permission-denied',
  });
  assert.equal(preview.event.title, 'Zaproszenie');
  assert.equal(preview.event.coverPattern, 'lagoon');
  assert.equal(preview.event.location, 'Test');
  assert.equal(preview.event.description, 'Po zmianie');
  assert.equal(preview.event.userId, undefined);
  assert.equal(preview.event.privateMetadata, undefined);
  assert.equal(preview.event.guestCount, undefined);
  await processRSVPResponse.run(
    {
      token,
      response: {
        status: 'accepted',
        notes: 'public response',
        dietaryRestrictions: 'diet',
      },
    },
    {}
  );
  const metrics = await db
    .collection('analytics')
    .where('eventId', '==', eventId)
    .get();
  assert.equal(
    metrics.docs.filter(d => d.get('metricType') === 'guest_responded').length,
    1
  );
  assert.equal(
    (await db.doc('contacts/' + contactId).get()).get('notes'),
    'private'
  );
  assert.equal(
    (await db.doc('contacts/' + contactId).get()).get('dietaryRestrictions'),
    'vegan'
  );
  assert.equal(
    (await readInvitation.run({ token }, {})).guest.notes,
    'public response'
  );
  await call('delete', { contactId });
  const detached = (await db.doc(path).get()).data();
  assert.equal(detached.contactId, undefined);
  assert.equal(detached.firstName, 'Ala');
  assert.equal(detached.notes, undefined);
  assert.equal(detached.status, 'accepted');
  assert.equal((await event.get()).get('acceptedCount'), 1);
  assert.equal(
    (await readInvitation.run({ token }, {})).guest.firstName,
    'Ala'
  );
  const tokenDoc = db.doc('rsvpTokens/' + token);
  // Skrócenie terminu po wystawieniu linku obowiązuje również już otwarty formularz.
  await event.update({ rsvpDeadline: new Date(Date.now() - 60000) });
  const closed = await readInvitation.run({ token }, {});
  assert.equal(closed.event, null);
  assert.equal(closed.guest, null);
  assert.equal(closed.eventPassed, false);
  assert.equal(closed.cancelled, false);
  assert.equal(closed.closed.location, 'Test');
  assert.equal(closed.closed.status, 'accepted');
  await assert.rejects(
    processRSVPResponse.run({ token, response: { status: 'declined' } }, {}),
    { code: 'failed-precondition' }
  );
  assert.equal((await db.doc(path).get()).get('status'), 'accepted');
  assert.equal((await event.get()).get('acceptedCount'), 1);
  await event.update({ rsvpDeadline: new Date(Date.now() + 7200000) });
  await tokenDoc.update({ expiresAt: new Date(0) });
  assert.equal((await readInvitation.run({ token }, {})).event, null);
  await assert.rejects(
    processRSVPResponse.run({ token, response: { status: 'accepted' } }, {}),
    { code: 'failed-precondition' }
  );
  await tokenDoc.update({ expiresAt: new Date(Date.now() + 3600000) });
  await event.update({ status: 'completed' });
  const completed = await readInvitation.run({ token }, {});
  assert.equal(completed.eventPassed, true);
  assert.equal(completed.closed, null);
  assert.equal(completed.event, null);
  assert.equal(completed.guest, null);
  await assert.rejects(
    processRSVPResponse.run({ token, response: { status: 'declined' } }, {}),
    { code: 'failed-precondition' }
  );
  assert.equal((await db.doc(path).get()).get('status'), 'accepted');
  await event.update({ status: 'cancelled' });
  const cancelled = await readInvitation.run({ token }, {});
  assert.equal(cancelled.cancelled, true);
  assert.equal(cancelled.guest, null);
  assert.equal(cancelled.event, null);
  assert.equal(cancelled.closed.title, 'Zaproszenie');
  await assert.rejects(
    processRSVPResponse.run({ token, response: { status: 'declined' } }, {}),
    { code: 'failed-precondition' }
  );
  await event.update({ status: 'active', date: new Date(0) });
  const expired = await readInvitation.run({ token }, {});
  assert.equal(expired.guest, null);
  assert.equal(expired.event, null);
  assert.equal(expired.eventPassed, true);
  await assert.rejects(
    processRSVPResponse.run({ token, response: { status: 'declined' } }, {}),
    { code: 'failed-precondition' }
  );
});
test('starszy link z guestId działa aż do upływu terminu RSVP', async () => {
  const owner = randomUUID();
  const event = db.collection('events').doc();
  const guest = db.collection('guests').doc();
  const token = 'old-link-' + randomUUID();
  await event.set({
    userId: owner,
    title: 'Starsze zaproszenie',
    date: new Date(Date.now() + 86400000),
    status: 'active',
    guestCount: 1,
    pendingCount: 1,
  });
  await guest.set({
    eventId: event.id,
    firstName: 'Ala',
    status: 'pending',
    notes: 'Prywatna notatka organizatora',
  });
  await db.collection('rsvpTokens').add({
    eventId: event.id,
    guestId: guest.id,
    token,
    createdAt: new Date(),
  });

  const read = () => readInvitation.run({ token }, {});
  const reply = () =>
    processRSVPResponse.run({ token, response: { status: 'accepted' } }, {});
  const preview = await read();
  assert.equal(preview.meta.eventGuestId, guest.id);
  assert.equal(preview.guest.firstName, 'Ala');
  assert.equal(preview.guest.notes, '');
  await reply();
  assert.equal((await read()).guest.status, 'accepted');
  assert.equal((await event.get()).get('acceptedCount'), 1);
  await event.update({ rsvpDeadline: new Date(Date.now() - 60000) });
  const expired = await read();
  assert.equal(expired.guest, null);
  assert.equal(expired.event, null);
  await assert.rejects(reply(), { code: 'failed-precondition' });
});

test('niepełne powiązania zaproszenia nie powodują awarii odczytu ani zapisu', async () => {
  for (const fields of [
    { eventId },
    { eventId, guestId: 'guest/invalid' },
    { eventGuestId: 'guest' },
  ]) {
    const token = randomUUID();
    await db.collection('rsvpTokens').add({ token, ...fields });
    assert.equal(await readInvitation.run({ token }, {}), null);
    await assert.rejects(
      processRSVPResponse.run({ token, response: { status: 'accepted' } }, {}),
      { code: 'not-found' }
    );
  }
});

test('concurrent creates and legacy addresses', async () => {
  const owner = randomUUID();
  const legacy = db.collection('contacts').doc();
  await legacy.set({ ...data, userId: owner, email: ' ALA@example.org ' });
  await assert.rejects(call('create', { data }, owner), {
    code: 'already-exists',
  });
  await legacy.delete();
  const results = await Promise.allSettled([
    call('create', { data }, owner),
    call('create', { data }, owner),
  ]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(
    results.find(r => r.status === 'rejected').reason.code,
    'already-exists'
  );
});

test('płatność przyznaje plan tylko raz i tylko dla zgodnego zamówienia', async () => {
  const { beginPayment, settle } = require(built + '/billing');
  process.env.AUTOPAY_SERVICE_ID = '123';
  process.env.AUTOPAY_SHARED_KEY = 'local-test';
  process.env.AUTOPAY_GATE_URL = 'https://testpay.autopay.eu/path';
  const uid = randomUUID(),
    profile = db.doc('users/' + uid);
  await profile.set({ planType: 'starter' });
  const order = await beginPayment.run(
    { plan: 'pro', cycle: 'monthly', amount: 1 },
    { auth: { uid } }
  );
  assert.equal(order.fields.Amount, '29.00');
  for (const [plan, expected] of [
    ['pro', '290.00'],
    ['enterprise', '990.00'],
  ]) {
    const annual = await beginPayment.run(
      { plan, cycle: 'yearly' },
      { auth: { uid } }
    );
    assert.equal(annual.fields.Amount, expected);
  }
  const other = await beginPayment.run(
    { plan: 'enterprise', cycle: 'monthly' },
    { auth: { uid } }
  );
  const terms = {
    serviceID: '123',
    orderID: order.fields.OrderID,
    remoteID: '22',
    amount: '29.00',
    currency: 'PLN',
    paymentStatus: 'SUCCESS',
  };
  assert.equal(await settle({ ...terms, amount: '1.00' }), false);
  assert.equal((await profile.get()).get('planType'), 'starter');
  assert.equal(await settle(terms), true);
  const updated = await profile.get();
  assert.equal(updated.get('planType'), 'pro');
  await assert.rejects(
    beginPayment.run(
      { plan: 'enterprise', cycle: 'monthly' },
      { auth: { uid } }
    ),
    { code: 'failed-precondition' }
  );
  assert.equal(await settle(terms), true);
  assert.equal(
    (await profile.get()).get('paidUntil').toMillis(),
    updated.get('paidUntil').toMillis()
  );
  const conflict = { ...terms, orderID: other.fields.OrderID, amount: '99.00' };
  assert.equal(await settle(conflict), false);
  assert.equal((await profile.get()).get('planType'), 'pro');
  assert.equal(
    (await db.doc('payments/' + conflict.orderID).get()).get('requiresReview'),
    true
  );
  await profile.update({ paidUntil: new Date(0) });
  await require(built + '/billing').expirePlans.run({});
  assert.equal(await settle(conflict), false);
  assert.equal((await profile.get()).get('planType'), 'starter');
});

test('sprzątanie konta można wznowić bez naruszenia danych innego konta', async () => {
  const { removeAccountData } = require(built + '/accountCleanup');
  const owner = randomUUID(),
    event = db.collection('events').doc();
  const refs = [
    'users',
    'userSettings',
    'contactWrites',
    'contacts',
    'invitationLogs',
    'notifications',
    'analytics',
    'activities',
    'smsUsage',
    'emailUsage',
    'smsDispatches',
  ].map(name => db.doc(name + '/' + owner));
  for (const ref of [...refs, event]) await ref.set({ userId: owner });
  for (const name of ['guests', 'rsvpTokens']) {
    const ref = db.collection(name).doc();
    await ref.set({ eventId: event.id });
    refs.push(ref);
  }
  const survivor = db.collection('contacts').doc();
  await survivor.set({ userId: other });
  await assert.rejects(
    removeAccountData(owner, async path => {
      if (path.includes(event.id)) throw Error('offline');
    })
  );
  assert.ok((await event.get()).exists);
  await removeAccountData(owner, async () => {});
  await removeAccountData(owner, async () => {});
  for (const ref of [...refs, event])
    assert.equal((await ref.get()).exists, false);
  assert.ok((await survivor.get()).exists);
});

test('wydarzenie z parą, kopiowanie, limity i usuwanie zależnych tokenów', async () => {
  const { eventCommand } = require(built + '/events');
  const owner = randomUUID();
  const run = (action, input = {}, user = owner) =>
    eventCommand.run({ action, ...input }, { auth: { uid: user } });
  await db.doc('users/' + owner).set({ planType: 'pro' });
  const data = {
    title: 'Rocznica',
    date: Date.now() + 86400000,
    location: 'Warszawa',
    maxGuests: 50,
    allowPlusOne: true,
    isPrivate: true,
    requireRSVP: false,
    latitude: 52.23,
    longitude: 21.01,
    rsvpDeadline: Date.now() + 3600000,
  };
  const { id: eventId } = await run('create', data);
  const event = db.doc('events/' + eventId);
  const saved = (await event.get()).data();
  assert.equal(saved.allowPlusOne, true);
  assert.equal(saved.isPublic, false);
  assert.equal(saved.requireRSVP, false);
  assert.equal(saved.latitude, data.latitude);
  assert.equal(saved.longitude, data.longitude);
  assert.equal(saved.settings.sendReminders, false);
  assert.equal(saved.settings.automaticEmail, false);
  await event.update({'settings.automaticEmail':true,'settings.sendReminders':true,'settings.reminderDays':[7,1]});
  const contact = await call(
    'create',
    { data: { firstName: 'Ala', lastName: 'Test', email: 'ala@example.org' } },
    owner
  );
  const { id: guestId } = await call(
    'invite',
    {
      eventId,
      contactId: contact.id,
      data: { invitationKind: 'individual_with_companion' },
    },
    owner
  );
  await run('changeParty', {
    eventId,
    guestId,
    kind: 'couple',
    partner: { firstName: 'Jan', lastName: 'Test' },
  });
  const guest = db.doc('guests/' + guestId);
  await guest.update({ checkedInCount: 2 });
  await assert.rejects(run('changeParty', {eventId, guestId, partyVersion: 1, kind:'individual'}),
    {code:'failed-precondition'});
  assert.equal((await guest.get()).get('invitedSeatCount'), 2);
  await guest.update({
    checkedInCount: 0,
    status: 'accepted',
    attendingCount: 2,
    rsvpNotes: 'stare',
    rsvpToken: 'stary',
  });
  const opts = {
    eventId,
    title: 'Kopia',
    date: Date.now() + 172800000,
    includeGuests: true,
  };
  await db.doc('users/' + other).set({ planType: 'starter' });
  await assert.rejects(run('duplicate', opts, other), {
    code: 'permission-denied',
  });
  const { id: copyId } = await run('duplicate', opts);
  const copy = (await db.doc('events/' + copyId).get()).data();
  assert.equal(copy.guestCount, 2);
  assert.equal(copy.pendingCount, 2);
  assert.equal(copy.rsvpDeadline, undefined);
  assert.equal(copy.settings.automaticEmail, false);
  assert.deepEqual(copy.settings.reminderDays, []);
  assert.equal(copy.allowPlusOne, true);
  const copied = await db
    .collection('guests')
    .where('eventId', '==', copyId)
    .get();
  assert.equal(copied.size, 1);
  const row = copied.docs[0].data();
  assert.equal(row.status, 'pending');
  assert.equal(row.invitedSeatCount, 2);
  assert.equal(row.contactId, contact.id);
  assert.equal(row.partyMembers[1].firstName, 'Jan');
  assert.equal(row.invitationKind, 'couple');
  assert.equal(row.rsvpNotes, undefined);
  assert.equal(row.rsvpToken, undefined);
  const old = await db.collection('guests').add({
    eventId,
    userId: owner,
    firstName: 'Ewa',
    email: 'ewa@example.org',
    invitedAt: (await guest.get()).get('invitedAt'),
    status: 'pending',
  });
  const withLegacy = await run('duplicate', opts);
  assert.equal(withLegacy.seats, 3);
  const oldCopies = await db
    .collection('guests')
    .where('eventId', '==', withLegacy.id)
    .get();
  assert.ok(oldCopies.docs.some(d => d.get('email') === 'ewa@example.org'));
  await run('delete', { eventId: withLegacy.id });
  await old.delete();
  const legacy = await run('addGuest', {
    eventId,
    guest: { firstName: 'Ewa', email: 'ewa@example.org' },
  });
  const token = db.collection('rsvpTokens').doc();
  await token.set({ eventId, eventGuestId: legacy.id, token: randomUUID() });
  await run('removeGuest', { eventId, guestId: legacy.id });
  assert.equal((await token.get()).exists, false);
  assert.equal((await event.get()).get('guestCount'), 2);
  await db
    .collection('events')
    .add({ userId: owner, status: 'completed', guestCount: 494 });
  await db
    .collection('events')
    .add({ userId: owner, status: 'cancelled', guestCount: 1 });
  await assert.rejects(run('duplicate', opts), { code: 'resource-exhausted' });
  const all = db.collection('events').where('userId', '==', owner);
  assert.equal((await all.get()).size, 4);
  const { id: last } = await run('addGuest', {
    eventId,
    guest: { firstName: 'Ewa' },
  });
  await assert.rejects(
    run('changeParty', { eventId, guestId: last, kind: 'couple' }),
    { code: 'resource-exhausted' }
  );
  await assert.rejects(
    run('addGuest', { eventId, guest: { firstName: 'Jan' } }),
    { code: 'resource-exhausted' }
  );
  await token.set({ eventId, eventGuestId: guestId, token: randomUUID() });
  await run('delete', { eventId });
  assert.equal((await event.get()).exists, false);
  assert.equal((await token.get()).exists, false);
  assert.equal((await guest.get()).exists, false);
  assert.ok((await copied.docs[0].ref.get()).exists);
  assert.ok((await db.doc('contacts/' + contact.id).get()).exists);
});

test('tworzenie i kopiowanie współdzielą ostatnie miejsce w planie', async () => {
  const { eventCommand } = require(built + '/events');
  const owner = randomUUID();
  await db.doc('users/' + owner).set({ planType: 'pro' });
  const run = (action, data) =>
    eventCommand.run({ action, ...data }, { auth: { uid: owner } });
  const data = {
    title: 'Test',
    location: 'Test',
    maxGuests: 5,
    date: Date.now() + 86400000,
  };
  const { id } = await run('create', data);
  for (let i = 0; i < 48; i++)
    await db.collection('events').add({ userId: owner, guestCount: 0 });
  const results = await Promise.allSettled([
    run('create', data),
    run('duplicate', { ...data, eventId: id }),
  ]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(
    results.find(r => r.status === 'rejected').reason.code,
    'resource-exhausted'
  );
  assert.equal(
    (await db.collection('events').where('userId', '==', owner).get()).size,
    50
  );
});

for (const [planType, events, seats, contacts] of [
  ['starter', 1, 10, 50],
  ['pro', 50, 500, 1000],
]) {
  test(
    planType +
      ': granice kontaktów, miejsc i wydarzeń oraz przejście na Enterprise',
    async () => {
      const { eventCommand } = require(built + '/events');
      const owner = randomUUID();
      const profile = db.doc('users/' + owner);
      await profile.set({ planType });
      const run = (action, input) =>
        eventCommand.run({ action, ...input }, { auth: { uid: owner } });
      const options = {
        title: 'Test',
        date: Date.now() + 86400000,
        location: 'Test',
        maxGuests: 10,
      };
      const { id: eventId } = await run('create', options);
      const seed = db.batch();
      for (let i = 0; i < events - 2; i++) {
        seed.create(db.collection('events').doc(), {
          userId: owner,
          status: 'completed',
          guestCount: i === 0 ? seats - 1 : 0,
        });
      }
      await seed.commit();
      // Jedno wydarzenie w planie, więc wszystkie miejsca zajmuje ono samo.
      const event = db.doc('events/' + eventId);
      if (events === 1)
        await event.update({ guestCount: seats - 1, maxGuests: seats + 5 });
      for (let offset = 0; offset < contacts - 1; offset += 400) {
        const batch = db.batch();
        for (let i = offset; i < Math.min(offset + 400, contacts - 1); i++) {
          batch.create(db.collection('contacts').doc(), {
            userId: owner,
            email: i + '@example.test',
          });
        }
        await batch.commit();
      }
      const addContact = email =>
        call('create', { data: { ...data, email } }, owner);
      const { id: contactId } = await addContact('last@example.test');
      const invite = () =>
        call('invite', { eventId, contactId, data: {} }, owner);
      await invite();
      const extraContact = () => addContact('another@example.test');
      const addGuest = () =>
        run('addGuest', { eventId, guest: { firstName: 'Jan' } });
      const copy = includeGuests =>
        run('duplicate', { ...options, eventId, includeGuests });
      const full = { code: 'resource-exhausted' };
      await assert.rejects(extraContact(), full);
      await assert.rejects(addGuest(), full);
      await assert.rejects(copy(true), full);
      if (events > 1) {
        const { id } = await copy(false);
        assert.equal((await db.doc('events/' + id).get()).get('guestCount'), 0);
      }
      await assert.rejects(run('create', options), full);
      await assert.rejects(copy(false), full);
      await profile.update({ planType: 'enterprise' });
      await extraContact();
      await addGuest();
      if (events === 1) await event.update({ guestCount: 2 });
      assert.equal((await copy(true)).seats, 2);
    }
  );
}

test('RSVP z osobą towarzyszącą rezerwuje drugie miejsce dokładnie raz', async () => {
  const { eventCommand } = require(built + '/events');
  const owner = randomUUID();
  await db.doc('users/' + owner).set({ planType: 'starter' });
  await db
    .doc('userSettings/' + owner)
    .set({ notifications: { email: { enabled: false } } });
  const run = (action, input) =>
    eventCommand.run({ action, ...input }, { auth: { uid: owner } });
  const { id: eventId } = await run('create', {
    title: 'Test',
    location: 'Test',
    maxGuests: 1,
    date: Date.now() + 86400000,
    allowPlusOne: true,
  });
  const event = db.doc('events/' + eventId);
  const contact = await call('create', { data }, owner);
  const guest = await call(
    'invite',
    { eventId, contactId: contact.id, data: {} },
    owner
  );
  const token = randomUUID();
  await db.doc('rsvpTokens/' + token).set({
    eventId,
    eventGuestId: guest.id,
    token,
    isUsed: false,
    createdAt: new Date(),
    expiresAt: new Date(Date.now() + 3600000),
  });
  const respond = () =>
    processRSVPResponse.run(
      {
        token,
        response: {
          status: 'accepted',
          plusOne: true,
          plusOneType: 'withDetails',
          plusOneDetails: { firstName: 'Jan', lastName: 'Test' },
        },
      },
      {}
    );
  await assert.rejects(respond(), { code: 'failed-precondition' });
  await event.update({ maxGuests: 2 });
  const full = await db
    .collection('events')
    .add({ userId: owner, guestCount: 9, status: 'completed' });
  await assert.rejects(respond(), { code: 'resource-exhausted' });
  assert.equal((await event.get()).get('pendingCount'), 1);
  await full.update({ guestCount: 8 });
  await respond();
  await respond();
  const saved = (await event.get()).data();
  assert.equal(saved.guestCount, 2);
  assert.equal(saved.acceptedCount, 2);
  assert.equal(saved.pendingCount, 0);
  const preview = await readInvitation.run({ token }, {});
  assert.equal(preview.guest.invitedSeatCount, 2);
  assert.equal(preview.guest.partyMembers[1].firstName, 'Jan');
  assert.deepEqual(
    preview.guest.attendingMemberIds,
    preview.guest.partyMembers.map(member => member.id)
  );
  await processRSVPResponse.run(
    {
      token,
      response: {
        status: 'accepted',
        partyVersion: preview.guest.partyVersion,
        replyVersion: preview.guest.replyVersion,
        attendingMemberIds: [preview.guest.partyMembers[0].id],
      },
    },
    {}
  );
  assert.equal((await event.get()).get('acceptedCount'), 1);
  assert.equal((await event.get()).get('declinedCount'), 1);
  const currentGuest = await db.doc('guests/' + guest.id).get();
  await run('removeGuest', { eventId, guestId: guest.id,
    partyVersion: currentGuest.get('partyVersion'), replyVersion: currentGuest.get('replyVersion') });
  assert.equal((await event.get()).get('guestCount'), 0);
  assert.equal((await event.get()).get('acceptedCount'), 0);
  assert.equal(await readInvitation.run({ token }, {}), null);
});

test('concurrent retries deliver one email per dispatch and guest', async t => {
  const { sendInvitations } = require(built + '/invitations');
  const axios = require('axios');
  const post = t.mock.method(axios, 'post', async () => ({ status: 201 }));
  Object.assign(process.env, {
    APP_BASE_URL: 'https://demo.example.test',
    BREVO_API_KEY: 'demo', EMAIL_DAILY_LIMIT: '100000',
  });
  const eventId = randomUUID();
  const token = randomUUID();
  const eventGuestId = randomUUID();
  const owner = randomUUID();
  const date = new Date(Date.now() + 86400000);
  await db.doc('events/' + eventId).set({
    title:'Test',location:'Test',userId: owner, date,
  });
  const contactId = randomUUID();
  const contact = db.doc('contacts/' + contactId);
  await contact.set({userId:owner,email:'corrected@example.test'});
  await db.doc('guests/' + eventGuestId).set({ eventId, contactId });
  await db.doc('rsvpTokens/' + token).set({ eventId, eventGuestId, token });
  const payload = {
    dispatchId: randomUUID(), eventId, kind: 'invitation',
    event: { title: 'Test', location: 'Test', date:date.toISOString() },
    invitations: [{
      eventGuestId, firstName: 'Jan', lastName: 'Test',
      email: 'guest@example.test', rsvpUrl: 'https://example.test/rsvp/' + token,
    }],
  };
  const auth = { uid: owner, token: { email_verified: true } };
  const send = () => sendInvitations.run(payload, { auth });
  await assert.rejects(
    sendInvitations.run(payload, { auth: { uid: owner, token: { email_verified: false } } }),
    { code: 'failed-precondition' }
  );
  assert.equal(post.mock.callCount(), 0);
  assert.match((await send()).results[0].error, /Adres e-mail/);
  await contact.update({email:'guest@example.test'});
  await db.doc('events/'+eventId).update({location:'New room'});
  assert.match((await send()).results[0].error, /Dane wydarzenia/);
  assert.equal(post.mock.callCount(),0);
  payload.event.location='New room';
  await Promise.all([send(), send()]);
  assert.equal((await send()).sent, 1);
  assert.equal(post.mock.callCount(), 1);
  const previous = payload.dispatchId;
  payload.dispatchId = randomUUID();
  assert.equal((await send()).skipped,1);
  assert.equal(post.mock.callCount(),1);
  payload.invitations[0].previousDispatchId = previous;
  const other = {...payload,dispatchId:randomUUID()};
  await Promise.all([send(),sendInvitations.run(other,{auth})]);
  assert.equal(post.mock.callCount(),2);
  assert.equal(post.mock.calls[1].arguments[1].textContent.match(/^Gdzie: (.*)$/m)[1],'New room');
  // Adres z żądania wskazuje obcą domenę, wiadomość musi prowadzić do aplikacji.
  for (const call of post.mock.calls)
    for (const body of [call.arguments[1].htmlContent, call.arguments[1].textContent])
      assert.deepEqual([...new Set(body.match(/https?:\/\/[^\s"<]*\/rsvp\/[^\s"<]*/g))], ['https://demo.example.test/rsvp/' + token]);
  const usage = await db.collection('emailUsage').where('userId', '==', owner).get();
  assert.equal(usage.docs[0].get('count'), 2);
  // Oba dni, aby zmiana daty UTC w trakcie testu nie ominęła limitu.
  for (const shift of [0, 86400000]) {
    const day = new Date(Date.now() + shift).toISOString().slice(0, 10);
    await db.doc('emailUsage/' + day + '-' + owner).set({ userId: owner, count: 100 });
  }
  payload.dispatchId = randomUUID();
  payload.invitations[0].previousDispatchId = (await db.doc('guests/' + eventGuestId).get())
    .get('manualEmail.invitation.id');
  assert.match((await send()).results[0].error, /dzienny limit 100/);
  assert.equal(post.mock.callCount(), 2);
});

test('automatic completion uses server time and commits a single activity and notification', async () => {
  const { eventCommand } = require(built + '/events');
  const owner = randomUUID();
  await db.doc('users/' + owner).set({ planType: 'starter' });
  const ref = db.collection('events').doc();
  const run = (user = owner) => eventCommand.run(
    { action: 'completeIfPast', eventId: ref.id, now: Date.now() + 864000000 },
    { auth: { uid: user } }
  );
  const related = name => db.collection(name).where('eventId', '==', ref.id).get();
  await ref.set({ userId: owner, title: 'Test', date: new Date(Date.now() + 86400000), status: 'active' });
  assert.ok((await run()).retryAfterMs > 0);
  assert.equal((await ref.get()).get('status'), 'active');
  await ref.update({ date: new Date(0), status: 'cancelled' });
  assert.equal((await run()).changed, false);
  assert.equal((await ref.get()).get('status'), 'cancelled');
  await ref.update({ status: 'active' });
  await assert.rejects(run(uid), { code: 'permission-denied' });
  assert.equal((await related('activities')).size, 0);
  const responses = await Promise.all([run(), run()]);
  assert.equal(responses.filter(result => result.changed).length, 1);
  assert.equal((await run()).changed, false);
  assert.equal((await ref.get()).get('status'), 'completed');
  const activities = await related('activities');
  const notifications = await related('notifications');
  assert.equal(activities.size, 1);
  assert.equal(notifications.size, 1);
  assert.equal(notifications.docs[0].get('activityId'), activities.docs[0].id);
  assert.equal(notifications.docs[0].get('userId'), owner);
});

test('profile email must match the signed-in account', async t => {
  const user = randomUUID();
  const app = firebase.initializeApp({ projectId }, randomUUID());
  const store = sdk.getFirestore(app);
  sdk.connectFirestoreEmulator(store, '127.0.0.1', Number(host.split(':')[1]), {
    mockUserToken: { sub: user, user_id: user, email: 'owner@example.test' },
  });
  t.after(async () => {
    await sdk.terminate(store);
    await firebase.deleteApp(app);
  });
  const ref = sdk.doc(store, 'users', user);
  const denied = { code: 'permission-denied' };
  const profile = { planType: 'starter', firstName: 'Ala' };
  await assert.rejects(sdk.setDoc(ref, { ...profile, email: 'victim@example.test' }), denied);
  await sdk.setDoc(ref, { ...profile, email: 'Owner@example.test' });
  for (const email of ['victim@example.test', ['victim@example.test']])
    await assert.rejects(sdk.updateDoc(ref, { email }), denied);
  await sdk.updateDoc(ref, { firstName: 'Ola' });
  // Starszy profil z innym adresem nadal można edytować i poprawić.
  await db.doc('users/' + user).update({ email: 'old@example.test' });
  await sdk.updateDoc(ref, { firstName: 'Ewa' });
  await sdk.updateDoc(ref, { email: 'owner@example.test' });
});

test('postponing an active event keeps the sent invitation links working', async () => {
  const { extendLinks } = require(built + '/linkExpiry');
  const { Timestamp } = admin.firestore;
  const at = hours => Timestamp.fromMillis(Date.now() + hours * 3600000);
  const ref = db.collection('events').doc();
  const guest = db.collection('guests').doc();
  const first = { userId: uid, title: 'Test', status: 'active', location: 'L', date: at(2), rsvpDeadline: at(-1) };
  const later = { ...first, date: at(200), rsvpDeadline: at(100) };
  const latest = { ...later, rsvpDeadline: at(150) };
  const sent = db.collection('rsvpTokens').doc();
  const old = db.collection('rsvpTokens').doc();
  const end = async link => (await link.get()).get('expiresAt').toMillis();
  const token = randomUUID();
  await guest.set({ eventId: ref.id, userId: uid, firstName: 'Ala', lastName: 'Test', status: 'pending', invitedSeatCount: 1 });
  await sent.set({ eventId: ref.id, eventGuestId: guest.id, token, createdAt: at(-9), expiresAt: first.rsvpDeadline });
  await old.set({ eventId: ref.id, eventGuestId: guest.id, token: randomUUID(), createdAt: at(-9), expiresAt: at(-5) });

  // Wznowienie i skrócenie terminu nie przedłużają linków.
  await ref.set(later);
  assert.equal(await extendLinks(ref.id, { ...first, status: 'completed' }, later), 0);
  assert.equal(await extendLinks(ref.id, latest, later), 0);
  assert.equal((await readInvitation.run({ token }, {})).guest, null);

  // Dwie szybkie zmiany, których zdarzenia dotarły w odwrotnej kolejności.
  await ref.set(latest);
  assert.equal(await extendLinks(ref.id, later, latest), 0);
  assert.equal(await extendLinks(ref.id, first, later), 1);
  assert.equal(await end(sent), latest.rsvpDeadline.toMillis());
  assert.ok((await readInvitation.run({ token }, {})).guest);
  assert.ok(await end(old) < Date.now());
  assert.equal(await extendLinks(ref.id, first, later), 0);
});

test('replies leave enough transaction attempts for a busy event', async t => {
  t.mock.method(console, 'error', () => {});
  const { Timestamp } = admin.firestore;
  const at = hours => Timestamp.fromMillis(Date.now() + hours * 3600000);
  const ref = db.collection('events').doc();
  // Równoległa seria blokuje emulator współdzielony z innymi plikami testów,
  // dlatego odpowiedzi idą po kolei, a test pilnuje limitu prób transakcji.
  const size = 2;
  const tokens = Array.from({ length: size }, () => randomUUID());
  const batch = db.batch();
  batch.set(ref, { userId: uid, title: 'Test', status: 'active', location: 'L', maxGuests: size,
    guestCount: size, pendingCount: size, acceptedCount: 0, date: at(100), createdAt: at(-5) });
  for (const token of tokens) {
    const guest = db.collection('guests').doc();
    batch.set(guest, { eventId: ref.id, userId: uid, firstName: 'Ala', lastName: 'Test',
      status: 'pending', invitedSeatCount: 1, invitedAt: at(-5), createdAt: at(-5) });
    batch.set(db.collection('rsvpTokens').doc(), { eventId: ref.id, eventGuestId: guest.id,
      token, createdAt: at(-5), expiresAt: at(100) });
  }
  await batch.commit();
  const transaction = t.mock.method(db, 'runTransaction');
  for (const token of tokens)
    await processRSVPResponse.run({ token, response: { status: 'accepted', attendingCount: 1 } }, {});
  const attempts = transaction.mock.calls.map(call => call.arguments[1]?.maxAttempts);
  assert.equal(attempts.filter(value => value >= 20).length, size);
  const event = (await ref.get()).data();
  assert.equal(event.acceptedCount, size);
  assert.equal(event.pendingCount, 0);
});

test('deleting an event removes its delivery history with guest addresses', async () => {
  const { eventCommand } = require(built + '/events');
  const ref = db.collection('events').doc();
  await ref.set({ userId: uid, title: 'Test', status: 'active', guestCount: 0 });
  const logs = db.collection('invitationLogs');
  const entry = { guestName: 'Ala Test', recipient: 'ala@example.test', status: 'sent' };
  const [removed, otherEvent, otherOwner] = await Promise.all([
    logs.add({ ...entry, eventId: ref.id, userId: uid }),
    logs.add({ ...entry, eventId: 'inne', userId: uid }),
    logs.add({ ...entry, eventId: ref.id, userId: other }),
  ]);
  await eventCommand.run({ action: 'delete', eventId: ref.id }, { auth: { uid } });
  assert.equal((await removed.get()).exists, false);
  assert.ok((await otherEvent.get()).exists);
  assert.ok((await otherOwner.get()).exists);
});
