const test = require('node:test');
const assert = require('node:assert/strict');
const admin = require('firebase-admin');
const axios = require('axios');
const { sendSms, normalizePhone } = require('./lib/sms');

test('Polish and international numbers', () => {
  for (const phone of ['501 222-333', '501.222.333', '+48 (501) 222 333'])
    assert.equal(normalizePhone(phone), '+48501222333');
  assert.equal(normalizePhone('00447911123456'), '+447911123456');
  assert.equal(normalizePhone('abc'), null);
});

test('owner only, individual links, partial failure and duplicate suppression', async t => {
  admin.initializeApp({ projectId: 'demo-test' });
  const db = admin.firestore();
  process.env.SMS_CONFIG = JSON.stringify({
    sid: 'AC' + 'a'.repeat(32),
    token: 'test',
    from: 'PartyPass',
    users: ['owner', 'other'],
    origin: 'https://example.org',
  });
  const logs = [];
  const docs = {
    'events/e': {
      userId: 'owner',
      date: { toMillis: () => Date.now() + 60000 },
    },
    'guests/a': { eventId: 'e', contactId: 'c' },
    'contacts/c': { userId: 'owner', phone: '501222333' },
    'guests/b': { eventId: 'e', phone: '501222334' },
    'guests/c': { eventId: 'other', phone: '501222335' },
    'guests/d': { eventId: 'e' },
  };
  const get = async key => ({ exists: !!docs[key], data: () => docs[key] });
  t.mock.method(db, 'collection', name => ({
    add: async value => logs.push(value),
    doc: id => {
      const key = name + '/' + id;
      return {
        key,
        get: () => get(key),
        update: patch => Object.assign(docs[key], patch),
      };
    },
    where: (_, op, token) => ({
      limit: () => ({
        get: async () => ({
          docs: [{ data: () => ({ eventId: 'e', eventGuestId: token }) }],
        }),
      }),
    }),
  }));
  const write = (ref, value) => {
    docs[ref.key] = value;
  };
  t.mock.method(db, 'runTransaction', fn =>
    fn({
      get: ref => ref.get(),
      set: write,
      create: write,
    })
  );
  const messages = [];
  t.mock.method(axios, 'post', async (_, body) => {
    messages.push(new URLSearchParams(body));
    if (messages.length === 2) throw Error('timeout');
    return { data: { sid: 'SM1', status: 'queued' } };
  });
  const request = {
    eventId: 'e',
    kind: 'reminder',
    recipients: [...'abcd'].map((id,i) => ({
      eventGuestId: id, rsvpToken: id, expectedPhone: '+4850122233' + (i+3),
    })),
  };
  await assert.rejects(sendSms(request, {}), { code: 'unauthenticated' });
  await assert.rejects(sendSms(request, { auth: { uid: 'other' } }), {
    code: 'permission-denied',
  });
  const owner = { auth: { uid: 'owner' } };
  const result = await sendSms(request, owner);
  assert.deepEqual(
    result.results.map(r => r.status),
    ['sent', 'failed', 'failed', 'skipped']
  );
  assert.equal(result.results[1].retryable, false);
  assert.equal(result.results[2].retryable, false);
  assert.match(result.results[3].error, /Brak numeru/);
  assert.equal(messages[0].get('To'), '+48501222333');
  assert.match(messages[0].get('Body'), /Przypomnienie.*\/rsvp\/a$/);
  assert.match(messages[1].get('Body'), /\/rsvp\/b$/);
  const duplicate = await sendSms(request, owner);
  assert.equal(duplicate.results[0].status, 'skipped');
  assert.match(duplicate.results[0].error, /już próbę/);
  docs['guests/d'].phone = 'incorrect';
  const corrected = { ...request, recipients: [request.recipients[3]] };
  assert.equal((await sendSms(corrected, owner)).results[0].retryable, false);
  docs['guests/d'].phone = '501222336';
  const usage = Object.keys(docs).find(key => key.startsWith('smsUsage/'));
  docs[usage].count = 100;
  const limit = await sendSms(corrected, owner);
  assert.equal(limit.results[0].retryable, false);
  assert.match(limit.results[0].error, /limit/);
  assert.equal(messages.length, 2);
  assert.equal(logs[0].channel, 'sms');
  assert.equal(logs[0].status, 'sent');
  docs['guests/d'].status = 'declined';
  assert.equal((await sendSms(corrected, owner)).results[0].status, 'skipped');
  docs['events/e'].rsvpDeadline = { toMillis: () => 0 };
  await assert.rejects(sendSms(request, owner), {
    code: 'failed-precondition',
  });
});

test('SMS availability reflects separate activation without sending a message', async () => {
  const { smsAvailability } = require('./lib/sms');
  process.env.SMS_CONFIG = JSON.stringify({
    sid: 'AC' + 'a'.repeat(32), token: 'demo', from: 'PartyPass',
    users: ['enabled'], origin: 'https://example.org',
  });
  const check = uid => smsAvailability.run({}, { auth: { uid } });
  assert.deepEqual(await check('enabled'), { enabled: true });
  assert.deepEqual(await check('other'), { enabled: false });
});
