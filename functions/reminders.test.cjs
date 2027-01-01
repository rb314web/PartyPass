const { test } = require('node:test');
const assert = require('node:assert/strict');
const admin = require('firebase-admin');
const axios = require('axios');
if (!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || ''))
  throw Error('Local emulator required');
Object.assign(process.env, {
    APP_BASE_URL: 'https://demo.example.test', EMAILJS_SERVICE_ID: 'demo',
    EMAILJS_TEMPLATE_ID: 'demo', EMAILJS_PUBLIC_KEY: 'demo',
  });
const app = admin.initializeApp({ projectId: 'demo-partypass' });
const db = app.firestore();
test.after(() => app.delete());
const { runReminders, isDue } = require('./lib/reminders');
const day = 86400000;
const start = Date.UTC(2035, 5, 21, 15);
const settings = {
  automaticEmail: true,
  sendReminders: true,
  reminderDays: [7, 1],
};
test('no legacy opt-in, late, cancelled or closed sends', () => {
  const event = {
    settings,
    status: 'active',
    date: admin.firestore.Timestamp.fromMillis(start),
  };
  const due = start - day;
  assert.ok(isDue(event, 1, due));
  assert.ok(!isDue(event, 1, due - 1));
  assert.ok(!isDue(event, 1, due + 3600000));
  assert.ok(
    !isDue(
      { ...event, settings: { ...settings, automaticEmail: undefined } },
      1,
      due
    )
  );
  assert.ok(!isDue({ ...event, status: 'cancelled' }, 1, due));
  assert.ok(
    !isDue(
      { ...event, rsvpDeadline: admin.firestore.Timestamp.fromMillis(due) },
      1,
      due
    )
  );
});
test('both schedules, concurrent workers, responses and provider failure', async t => {

  const post = t.mock.method(axios, 'post', async () => ({ status: 200 }));
  const userId = db.collection('users').doc().id;
  await db.doc('users/' + userId).set({ planType: 'starter' });
  const { eventCommand } = require('./lib/events');
  const { id: eventId } = await eventCommand.run(
    {
      action: 'create',
      title: 'Test',
      location: 'Poznań',
      date: start,
      maxGuests: 20,
      reminderDays: [1, 7, 1, 55],
    },
    { auth: { uid: userId } }
  );
  assert.deepEqual(
    (await db.doc('events/' + eventId).get()).get('settings.reminderDays'),
    [7, 1]
  );
  for (const status of [
    'pending',
    'accepted',
    'declined',
    'maybe',
    'no-invite',
    'changed',
  ]) {
    const guest = db.collection('guests').doc();
    const email = status + '@example.test';
    await guest.set({
      eventId,
      userId,
      email,
      status: ['changed', 'no-invite'].includes(status) ? 'pending' : status,
    });
    await db.collection('rsvpTokens').add({
      eventId,
      eventGuestId: guest.id,
      token: guest.id,
      expiresAt: new Date(start),
    });
    if (status !== 'no-invite')
      await db.collection('invitationLogs').add({
        userId,
        eventId,
        eventGuestId: guest.id,
        recipient: status === 'changed' ? 'old@example.test' : email,
        channel: 'email',
        kind: 'invitation',
        status: 'sent',
        sentAt: new Date(start - 9 * day),
      });
  }
  const run = days =>
    runReminders(
      () => start - days * day,
      async () => {}
    );
  await Promise.all([run(7), run(7)]);
  assert.equal(post.mock.callCount(), 1);
  assert.equal(
    post.mock.calls[0].arguments[1].template_params.to_email,
    'pending@example.test'
  );
  post.mock.mockImplementation(async () => {
    throw Error('timeout');
  });
  await run(1);
  await run(1);
  assert.equal(post.mock.callCount(), 2);
  const logs = await db
    .collection('invitationLogs')
    .where('eventId', '==', eventId)
    .get();
  assert.deepEqual(
    logs.docs
      .filter(r => r.get('automaticDays'))
      .map(r => r.get('status'))
      .sort(),
    ['failed', 'sent']
  );
});

test('incomplete history and links do not block reminders to other guests', async t => {
  const post = t.mock.method(axios, 'post', async () => ({ status: 200 }));
  const date = new Date(start + 30 * day);
  const now = +date - day;
  const userId = 'history-owner';
  const event = await db.collection('events').add({ date, userId, status: 'active', settings });
  t.after(() => event.delete());
  for (const id of ['ready', 'unknown-date', 'broken-link', 'unknown-reminder']) {
    const email = id + '@example.test';
    const guest = await db.collection('guests').add({
      userId, eventId: event.id, email, status: 'pending',
    });
    const target = { eventId: event.id, eventGuestId: guest.id };
    await db.collection('rsvpTokens').add({
      ...target, token: guest.id, expiresAt: id === 'broken-link' ? 'unknown' : date,
    });
    const log = { ...target, userId, recipient: email, channel: 'email', status: 'sent' };
    await db.collection('invitationLogs').add({
      ...log, kind: 'invitation', sentAt: new Date(now - day),
    });
    if (id.startsWith('unknown-')) {
      await db.collection('invitationLogs').add({
        ...log, kind: id === 'unknown-date' ? 'invitation' : 'reminder',
      });
    }
  }
  assert.equal(await runReminders(() => now, async () => {}), 1);
  assert.deepEqual(post.mock.calls.map(call => call.arguments[1].template_params.to_email), [
    'ready@example.test',
  ]);
});

for (const first of ['manual', 'automatic', 'timeout', 'invitation']) {
  test('shared reminder reservation: ' + first + ' first', async t => {
    const { sendInvitations } = require('./lib/invitations');
    const now = Date.now();
    const date = new Date(now + day - 60000);
    const userId = 'reminder-owner';
    const event = { title: 'Test', location: 'Poznań', date: date.toISOString() };
    const eventRef = await db.collection('events').add({
      ...event, date, userId, status: 'active', settings,
    });
    t.after(() => eventRef.delete());
    const eventId = eventRef.id;
    const email = first + '@example.test';
    const guest = await db.collection('guests').add({
      userId, eventId, email, status: 'pending',
    });
    const eventGuestId = guest.id;
    await db.collection('rsvpTokens').add({
      eventId, eventGuestId, token: guest.id, expiresAt: date,
    });
    await db.collection('invitationLogs').add({
      eventId, eventGuestId, userId, recipient: email, channel: 'email',
      kind: 'invitation', status: 'sent', sentAt: new Date(now - day),
    });
    const schedule = () => runReminders(() => now, async () => {});
    const manualFirst = first === 'manual' || first === 'invitation';
    const kind = first === 'invitation' ? 'invitation' : 'reminder';
    const manual = (previousDispatchId) => sendInvitations.run({
      eventId, event, kind,
      dispatchId: db.collection('emailDispatches').doc().id,
      invitations: [{
        eventGuestId, email, firstName: 'Jan', lastName: 'Lis',
        rsvpUrl: 'https://demo.example.test/rsvp/' + guest.id, previousDispatchId,
      }],
    }, { auth: { uid: userId, token: { email_verified: true } } });

    // Run the competing path after reservation but before provider acknowledgement.
    let competing;
    const post = t.mock.method(axios, 'post', async () => ({ status: 200 }));
    post.mock.mockImplementationOnce(async () => {
      competing = manualFirst ? await schedule() : (await manual()).sent;
      if (first === 'timeout') throw Error('timeout');
      return { status: 200 };
    });
    const sent = manualFirst ? (await manual()).sent : await schedule();
    assert.equal(competing, 0);
    assert.equal(sent, first === 'timeout' ? 0 : 1);
    assert.equal((await manual()).skipped, 1);
    assert.equal(await schedule(), 0);
    assert.equal(post.mock.callCount(), 1);
    const marker = (await guest.get()).get('manualEmail.' + kind);
    assert.equal(marker.status, first === 'timeout' ? 'pending' : 'sent');
    if (first === 'automatic') {
      assert.equal((await manual(marker.id)).sent, 1);
      assert.equal(post.mock.callCount(), 2);
    }
  });
}
