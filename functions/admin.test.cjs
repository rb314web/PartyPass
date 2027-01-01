const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const admin = require('firebase-admin');

if (!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || ''))
  throw Error('Local Firestore emulator required');
process.env.ADMIN_EMAILS = ' Boss@Example.test , second@example.test';
const app = admin.initializeApp({ projectId: 'demo-partypass' });
test.after(() => app.delete());
const db = app.firestore();
const { adminCommand } = require('./lib/admin');

const boss = randomUUID();
const as = (email, email_verified = true, uid = boss) => ({
  auth: { uid, token: { email, email_verified } },
});
const call = (data, context = as('boss@example.test')) =>
  adminCommand.run(data, context);

function stubAuth(t, records) {
  const calls = [];
  const auth = admin.auth();
  t.mock.method(auth, 'getUsers', async ids => ({
    users: ids.map(({ uid }) => records[uid]).filter(Boolean),
  }));
  t.mock.method(auth, 'getUser', async uid => {
    if (records[uid]) return records[uid];
    throw Object.assign(Error('missing'), { code: 'auth/user-not-found' });
  });
  t.mock.method(auth, 'getUserByEmail', async email => {
    const found = Object.values(records).find(r => r.email === email);
    if (found) return found;
    throw Error('missing');
  });
  t.mock.method(auth, 'updateUser', async (uid, change) =>
    calls.push([uid, change])
  );
  t.mock.method(auth, 'revokeRefreshTokens', async uid => calls.push([uid]));
  return calls;
}
const record = (uid, email) => ({
  uid,
  email,
  emailVerified: true,
  disabled: false,
  metadata: {},
});

test('only a verified address from ADMIN_EMAILS opens any operation', async () => {
  const actions = [
    'overview',
    'users',
    'payments',
    'setPlan',
    'setDisabled',
    'resolvePayment',
  ];
  for (const action of actions) {
    await assert.rejects(call({ action }, {}), { code: 'unauthenticated' });
    for (const context of [
      as('guest@example.test'),
      as('boss@example.test', false),
      as(undefined),
      as(''),
    ])
      await assert.rejects(call({ action }, context), {
        code: 'permission-denied',
      });
  }
  const list = process.env.ADMIN_EMAILS;
  for (const empty of ['', undefined]) {
    if (empty === undefined) delete process.env.ADMIN_EMAILS;
    else process.env.ADMIN_EMAILS = empty;
    await assert.rejects(call({ action: 'overview' }), {
      code: 'permission-denied',
    });
    await assert.rejects(call({ action: 'overview' }, as('')), {
      code: 'permission-denied',
    });
  }
  process.env.ADMIN_EMAILS = list;
  assert.equal(typeof (await call({ action: 'overview' })).total, 'number');
});

test('plan changes are checked against the current plan and logged', async t => {
  const uid = randomUUID();
  const email = uid + '@example.test';
  stubAuth(t, { [uid]: record(uid, email) });
  const ref = db.doc('users/' + uid);
  await ref.set({
    email,
    firstName: 'Ala',
    planType: 'starter',
    requestedPlan: 'pro',
    createdAt: new Date(),
  });
  const until = Date.now() + 86400000;
  const change = {
    action: 'setPlan',
    userId: uid,
    plan: 'pro',
    until,
    expectedPlan: 'starter',
    expectedUntil: null,
  };
  for (const bad of [
    { plan: 'gold' },
    { until: Date.now() - 1 },
    { until: 'x' },
    { until: undefined },
    { userId: 'a/b' },
  ])
    await assert.rejects(call({ ...change, ...bad }), {
      code: 'invalid-argument',
    });
  await assert.rejects(call({ ...change, userId: randomUUID() }), {
    code: 'not-found',
  });
  await call(change);
  let profile = (await ref.get()).data();
  assert.equal(profile.planType, 'pro');
  assert.equal(profile.paidUntil.toMillis(), until);
  assert.equal('requestedPlan' in profile, false);
  // The list loaded before the change is now stale.
  await assert.rejects(call(change), { code: 'aborted' });

  const found = await call({ action: 'users', search: email.toUpperCase() });
  assert.deepEqual(
    found.users.map(u => [u.id, u.plan, u.paidUntil, u.events]),
    [[uid, 'pro', until, 0]]
  );
  await call({
    ...change,
    plan: 'starter',
    until: null,
    expectedPlan: 'pro',
    expectedUntil: until,
  });
  profile = (await ref.get()).data();
  assert.equal(profile.planType, 'starter');
  assert.equal('paidUntil' in profile, false);
  const logs = await db.collection('adminLogs').where('target', '==', uid).get();
  assert.equal(logs.size, 2);
  assert.ok(logs.docs.every(doc => doc.get('actor') === boss));
});

test('the user list pages through every account once', async t => {
  stubAuth(t, {});
  const marker = randomUUID();
  const createdAt = new Date(Date.now() + 86400000);
  const batch = db.batch();
  for (let i = 0; i < 30; i++)
    batch.set(db.doc(`users/${marker}-${i}`), {
      planType: 'starter',
      createdAt,
    });
  await batch.commit();
  const seen = [];
  let cursor = null;
  do {
    const page = await call({ action: 'users', cursor });
    seen.push(...page.users.map(u => u.id));
    cursor = page.next;
  } while (cursor);
  assert.equal(new Set(seen).size, seen.length);
  assert.equal(seen.filter(id => id.startsWith(marker)).length, 30);
});

test('blocking signs the account out but never an administrator', async t => {
  const uid = randomUUID(),
    second = randomUUID();
  const calls = stubAuth(t, {
    [uid]: record(uid, 'ala@example.test'),
    [boss]: record(boss, 'boss@example.test'),
    [second]: record(second, 'Second@example.test'),
  });
  const block = (userId, disabled = true) =>
    call({ action: 'setDisabled', userId, disabled });
  await assert.rejects(block(boss), { code: 'failed-precondition' });
  await assert.rejects(block(second), { code: 'failed-precondition' });
  await assert.rejects(block(randomUUID()), { code: 'not-found' });
  await assert.rejects(block(uid, 'yes'), { code: 'invalid-argument' });
  assert.deepEqual(calls, []);
  await block(uid);
  await block(uid, false);
  assert.deepEqual(calls, [
    [uid, { disabled: true }],
    [uid],
    [uid, { disabled: false }],
  ]);
});

test('only payments waiting for review can be settled by hand', async t => {
  stubAuth(t, {});
  const ref = db.collection('payments').doc();
  await ref.set({
    amount: '29.00',
    plan: 'pro',
    status: 'pending',
    createdAt: new Date(),
  });
  const resolve = () => call({ action: 'resolvePayment', paymentId: ref.id });
  await assert.rejects(resolve(), { code: 'failed-precondition' });
  await ref.update({ requiresReview: true });
  const { payments } = await call({ action: 'payments', review: true });
  assert.equal(payments.find(p => p.id === ref.id).status, 'review');
  await resolve();
  assert.equal((await ref.get()).get('status'), 'confirmed');
  await assert.rejects(resolve(), { code: 'failed-precondition' });
});
