const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const admin = require('firebase-admin');
const axios = require('axios');

if (!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || ''))
  throw Error('Local Firestore emulator required');

test('SMS reserves only confirmed numbers and skips changes without using quota', async t => {
  const app = admin.initializeApp({ projectId: 'demo-partypass' });
  t.after(() => app.delete());
  const db = app.firestore();
  const { sendSms } = require('./lib/sms');
  const uid = randomUUID();
  process.env.SMS_CONFIG = JSON.stringify({
    sid: 'AC' + 'a'.repeat(32),
    token: 'demo',
    from: 'PartyPass',
    origin: 'https://demo.example.test',
    users: [uid],
  });
  const calls = [];
  t.mock.method(axios, 'post', async (_, body) => {
    calls.push(new URLSearchParams(body).get('To'));
    return { data: { sid: 'SMdemo', status: 'queued' } };
  });
  const eventId = randomUUID();
  await db.doc('events/' + eventId).set({
    userId: uid,
    status: 'active',
    date: new Date(Date.now() + 86400000),
  });
  const recipients = [];
  for (const phone of ['501.222.333', '']) {
    const id = randomUUID();
    await db.doc('contacts/' + id).set({ userId: uid, phone });
    await db.doc('guests/' + id).set({
      eventId,
      contactId: id,
      status: 'pending',
      phone: '501222333',
    });
    await db
      .doc('rsvpTokens/' + id)
      .set({ eventId, eventGuestId: id, token: id });
    recipients.push({ eventGuestId: id, rsvpToken: id, expectedPhone: phone });
  }
  const send = () =>
    sendSms({ eventId, kind: 'reminder', recipients }, { auth: { uid } });
  const usage = () =>
    db.collection('smsUsage').where('userId', '==', uid).get();
  const contact = db.doc('contacts/' + recipients[0].eventGuestId);
  await contact.update({ phone: '501222399' });
  await db
    .doc('contacts/' + recipients[1].eventGuestId)
    .update({ phone: '501222398' });
  assert.equal((await send()).skipped, 2);
  await contact.update({ phone: admin.firestore.FieldValue.delete() });
  assert.equal((await send()).skipped, 2);
  await contact.update({ phone: '+48 501-222-333' });
  delete recipients[0].expectedPhone;
  assert.equal((await send()).skipped, 2);
  assert.equal((await usage()).size, 0);
  assert.deepEqual(calls, []);
  recipients[0].expectedPhone = '501.222.333';
  const result = await send();
  assert.equal(result.sent, 1);
  assert.equal(result.skipped, 1);
  assert.deepEqual(calls, ['+48501222333']);
  assert.equal((await usage()).docs[0].get('count'), 1);
  const sentTo = index =>
    db.doc('guests/' + recipients[index].eventGuestId).get();
  assert.equal((await sentTo(0)).get('smsStatus.reminder.status'), 'sent');
  assert.equal((await sentTo(1)).get('smsStatus'), undefined);

  const id = randomUUID();
  const standalone = db.doc('guests/' + id);
  await db
    .doc('rsvpTokens/' + id)
    .set({ eventId, eventGuestId: id, token: id });
  recipients.splice(0, recipients.length, {
    eventGuestId: id,
    rsvpToken: id,
    expectedPhone: '501222333',
  });
  for (const phoneNumber of ['501222399', '', null]) {
    await standalone.set({
      eventId,
      status: 'pending',
      phone: '501222333',
      phoneNumber,
    });
    const result = await send();
    assert.equal(result.skipped, 1);
    assert.match(result.results[0].error, /Rozbieżne/);
  }
  assert.equal((await usage()).docs[0].get('count'), 1);
  assert.equal(calls.length, 1);
  await standalone.set({
    eventId,
    status: 'pending',
    phoneNumber: '501.222.333',
  });
  assert.equal((await send()).sent, 1);
  assert.equal(calls[1], '+48501222333');
});
