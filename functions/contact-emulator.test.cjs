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
    for (const key of [path, 'rsvpTokens/' + token, 'contacts/' + contactId])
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
  assert.equal((await readInvitation.run({ token }, {})).guest.notes, '');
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
  await event.update({ status: 'cancelled' });
  assert.equal(await readInvitation.run({ token }, {}), null);
  await assert.rejects(
    processRSVPResponse.run({ token, response: { status: 'declined' } }, {}),
    { code: 'failed-precondition' }
  );
  await event.update({ status: 'active', date: new Date(0) });
  assert.equal((await readInvitation.run({ token }, {})).guest, null);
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
