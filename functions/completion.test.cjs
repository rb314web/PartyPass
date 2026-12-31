const { test } = require('node:test');
const assert = require('node:assert/strict');
const admin = require('firebase-admin');
const { randomUUID } = require('node:crypto');

if (!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || ''))
  throw Error('Local Firestore emulator required');
const app = admin.initializeApp({ projectId: 'demo-partypass' });
test.after(() => app.delete());
const db = app.firestore();
const { finishDueEvents, eventCommand } = require('./lib/events');

test('scheduled completion paginates equal dates and shares the transition with an open tab', async () => {
  const owner = randomUUID();
  const batch = db.batch();
  batch.set(db.collection('users').doc(owner), { planType: 'starter' });
  function add(status, date, userId = owner) {
    const ref = db.collection('events').doc();
    batch.set(ref, { userId, title: 'Test', date, status });
    return ref;
  }
  const past = new Date(Date.now() - 60000);
  const due = Array.from({ length: 51 }, () => add('active', past));
  const legacy = add('draft', past);
  const future = add('active', new Date(Date.now() + 86400000));
  const cancelled = add('cancelled', past);
  const orphan = add('active', past, randomUUID());
  await batch.commit();
  const [sweep] = await Promise.all([
    finishDueEvents(),
    eventCommand.run(
      { action: 'completeIfPast', eventId: due[0].id },
      { auth: { uid: owner } }
    ),
  ]);
  assert.equal(sweep.failures, 0);
  for (const row of await db.getAll(...due, legacy))
    assert.equal(row.get('status'), 'completed');
  assert.equal((await future.get()).get('status'), 'active');
  assert.equal((await orphan.get()).get('status'), 'active');
  assert.equal((await cancelled.get()).get('status'), 'cancelled');
  await finishDueEvents();
  for (const name of ['activities', 'notifications']) {
    const rows = await db.collection(name).where('userId', '==', owner).get();
    assert.equal(rows.size, 52);
    assert.deepEqual(
      new Set(rows.docs.map(row => row.get('eventId'))),
      new Set([...due, legacy].map(row => row.id))
    );
  }
});
