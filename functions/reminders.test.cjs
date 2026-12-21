const { test } = require('node:test');
const assert = require('node:assert/strict');
const admin = require('firebase-admin');
const axios = require('axios');
if (!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || ''))
  throw Error('Local emulator required');
process.env.CLOUD_RUNTIME_CONFIG = JSON.stringify({
  app: { base_url: 'https://demo.example.test' },
  emailjs: { service_id: 'demo', template_id: 'demo', public_key: 'demo' },
});
const app = admin.initializeApp({ projectId: 'demo-partypass' });
const db = app.firestore();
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
  t.after(() => app.delete());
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
