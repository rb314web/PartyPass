const test = require('node:test');
const assert = require('node:assert/strict');
const admin = require('firebase-admin');
const axios = require('axios');

test('email results reflect provider responses even if history writes fail', async t => {
  process.env.CLOUD_RUNTIME_CONFIG = JSON.stringify({
    emailjs: {
      service_id: 'demo',
      invitation_template_id: 'demo',
      public_key: 'demo',
    },
  });
  const app = admin.initializeApp({ projectId: 'demo-test' });
  t.after(() => app.delete());
  const db = admin.firestore();
  const { sendInvitations } = require('./lib/invitations');
  const logs = [];
  let updates = 0;
  t.mock.method(db, 'collection', name => ({
    doc: () => ({
      get: async () => ({
        exists: true,
        data: () =>
          name === 'events' ? { userId: 'owner' } : { eventId: 'e' },
      }),
      update: async () => {
        updates++;
        throw new Error('unavailable');
      },
    }),
    add: async entry => {
      logs.push(entry.status);
      throw new Error('unavailable');
    },
  }));
  const post = t.mock.method(axios, 'post', async () => ({ status: 200 }));
  const send = () =>
    sendInvitations.run(
      {
        eventId: 'e',
        event: {
          title: 'Urodziny',
          location: 'Poznań',
          date: new Date().toISOString(),
        },
        invitations: [
          {
            eventGuestId: 'a',
            firstName: 'Jan',
            lastName: 'Lis',
            email: 'jan@example.test',
            rsvpUrl: 'https://example.test/rsvp/a',
          },
        ],
        kind: 'invitation',
      },
      { auth: { uid: 'owner' } }
    );

  const accepted = await send();
  assert.deepEqual(accepted.results, [{ eventGuestId: 'a', status: 'sent' }]);
  assert.equal(accepted.sent, 1);
  assert.equal(accepted.failed, 0);
  post.mock.mockImplementation(async () => {
    throw new Error('rejected');
  });
  const rejected = await send();
  assert.deepEqual(rejected.results, [
    { eventGuestId: 'a', status: 'failed', error: 'rejected' },
  ]);
  assert.equal(rejected.failed, 1);
  assert.equal(rejected.sent, 0);
  assert.equal(post.mock.callCount(), 2);
  assert.equal(updates, 1);
  assert.deepEqual(logs, ['sent', 'failed']);
});
