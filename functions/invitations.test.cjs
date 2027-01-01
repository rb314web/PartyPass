const test = require('node:test');
const assert = require('node:assert/strict');
const admin = require('firebase-admin');
const axios = require('axios');

test('email results reflect provider responses even if history writes fail', async t => {
  Object.assign(process.env, {
    APP_BASE_URL: 'https://demo.example.test',
    EMAILJS_SERVICE_ID: 'demo',
    EMAILJS_TEMPLATE_ID: 'demo',
    EMAILJS_PUBLIC_KEY: 'demo',
  });
  const app = admin.initializeApp({ projectId: 'demo-test' });
  t.after(() => app.delete());
  const db = admin.firestore();
  const { sendInvitations } = require('./lib/invitations');
  const logs = [];
  const locks = new Map();
  t.mock.method(db, 'runTransaction', async fn =>
    fn({
      get: async ref => ref.get ? ref.get() : ({
        exists: locks.has(ref.id),
        get: () => locks.get(ref.id),
      }),
      update: () => {},
      set: () => {},
      create: (ref, data) => locks.set(ref.id, data.status),
    })
  );
  t.mock.method(db, 'batch', () => ({
    update: (ref, data) => { if (data.status) locks.set(ref.id, data.status); },
    commit: async () => {},
  }));
  const date = new Date('2099-07-01T18:15:00+02:00');
  const event = {
    userId: 'owner', title:'Urodziny', location:'Poznań',
    date: admin.firestore.Timestamp.fromDate(date),
  };
  let updates = 0;
  t.mock.method(db, 'collection', name => ({
    where: () => ({
      limit: () => ({
        get: async () => ({
          docs: [{ref:{get:async()=>({data:()=>({token:'a',eventId:'e',eventGuestId:'a'})})}}],
        }),
      }),
    }),
    doc: id =>
      name === 'emailDispatches'
        ? { id, update: async data => locks.set(id, data.status) }
        : {
            get: async () => ({
              exists: true,
              data: () => (name === 'events' ? event : { eventId: 'e', email:'jan@example.test' }),
            }),
            update: async () => {
              updates++;
              throw new Error('unavailable');
            },
          },
    add: async entry => {
      logs.push(entry.status);
      throw new Error('unavailable');
    },
  }));
  const post = t.mock.method(axios, 'post', async () => ({ status: 200 }));
  const send = (includeQR = false, id) =>
    sendInvitations.run(
      {
        dispatchId:
          id || (includeQR ? 'dispatch-00000001' : 'dispatch-00000002'),
        includeQR,
        eventId: 'e',
        event: {
          title: 'Urodziny',
          location: 'Poznań',
          date: date.toISOString(),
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
      { auth: { uid: 'owner', token: { email_verified: true } } }
    );

  const accepted = await send(true);
  const params = post.mock.calls[0].arguments[1].template_params;
  assert.match(params.qr_code, /^data:image\/png/);
  assert.match(params.event_date, /18:15/);
  assert.equal(params.rsvp_url, 'https://demo.example.test/rsvp/a');
  assert.deepEqual(accepted.results, [{ eventGuestId: 'a', status: 'sent' }]);
  assert.equal(accepted.sent, 1);
  assert.equal(accepted.failed, 0);
  post.mock.mockImplementation(async () => {
    throw Object.assign(new Error('rejected'), {
      isAxiosError: true,
      response: { status: 400 },
    });
  });
  assert.equal((await send(true)).sent, 1);
  assert.equal(post.mock.callCount(), 1);
  const rejected = await send();
  assert.deepEqual(rejected.results, [
    { eventGuestId: 'a', status: 'failed', error: 'rejected' },
  ]);
  assert.equal(rejected.failed, 1);
  assert.equal(rejected.sent, 0);
  assert.equal(post.mock.calls[1].arguments[1].template_params.qr_code, '');
  event.rsvpDeadline = admin.firestore.Timestamp.fromMillis(0);
  await assert.rejects(send(), { code: 'failed-precondition' });
  assert.equal(post.mock.callCount(), 2);
  assert.equal(updates, 1);
  assert.deepEqual(logs, ['sent', 'failed']);
  delete event.rsvpDeadline;
  post.mock.mockImplementation(async () => {
    throw new Error('timeout');
  });
  for (let i = 0; i < 2; i++) {
    const uncertain = await send(false, 'dispatch-00000003');
    assert.equal(uncertain.results[0].retryable, false);
  }
  assert.equal(post.mock.callCount(), 3);
});
