const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const admin = require('firebase-admin');
const axios = require('axios');

if (!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || ''))
  throw Error('Local Firestore emulator required');
Object.assign(process.env, {
  APP_BASE_URL: 'https://demo.example.test',
  EMAILJS_SERVICE_ID: 'demo',
  EMAILJS_TEMPLATE_ID: 'demo',
  EMAILJS_PUBLIC_KEY: 'demo',
});
const app = admin.initializeApp({ projectId: 'demo-partypass' });
test.after(() => app.delete());
const db = app.firestore();
const { eventCommand } = require('./lib/events');
const { contactCommand } = require('./lib/contacts');
const { readInvitation, processRSVPResponse } = require('./lib/rsvp');

async function invite(t, couple = true) {
  const mails = [];
  t.mock.method(axios, 'post', async (_, body) => {
    if (typeof body === 'string') {
      mails.push({ to: new URLSearchParams(body).get('To') });
      return { data: { sid: 'SMdemo', status: 'queued' } };
    }
    mails.push(body.template_params);
    return { status: 200 };
  });
  const uid = randomUUID();
  const ctx = { auth: { uid } };
  await db
    .doc('users/' + uid)
    .set({ planType: 'starter', email: 'host@example.test' });
  const { id: eventId } = await eventCommand.run(
    {
      action: 'create',
      title: 'Demo',
      location: 'Poznań',
      date: Date.now() + 86400000,
      allowPlusOne: true,
      maxGuests: 5,
    },
    ctx
  );
  const { id: contactId } = await contactCommand.run(
    {
      action: 'create',
      data: { firstName: 'Ala', lastName: 'Test', email: 'ala@example.test' },
    },
    ctx
  );
  const { id: eventGuestId } = await contactCommand.run(
    {
      action: 'invite',
      eventId,
      contactId,
      data: couple
        ? {
            invitationKind: 'couple',
            plusOneDetails: {
              firstName: 'Jan',
              lastName: 'Test',
              dietaryRestrictions: 'stara',
            },
          }
        : {},
    },
    ctx
  );
  const token = randomUUID();
  await db.doc('rsvpTokens/' + token).set({
    eventId,
    eventGuestId,
    token,
    createdAt: new Date(),
    expiresAt: new Date(Date.now() + 3600000),
  });
  const read = async () => (await readInvitation.run({ token }, {})).guest;
  const event = async () => (await db.doc('events/' + eventId).get()).data();
  const guest = db.doc('guests/' + eventGuestId);
  const change = async (name, dietaryConfirmed = false, snapshot) => {
    const row = snapshot ?? (await guest.get()).data();
    return eventCommand.run(
      {
        eventId,
        contactId,
        action: 'changeParty',
        partyVersion: row.partyVersion ?? 0,
        replyVersion: row.replyVersion ?? 0,
        kind: name ? 'couple' : 'individual',
        partner: name
          ? {
              firstName: name,
              lastName: 'Test',
              dietaryRestrictions: 'stara',
              dietaryConfirmed,
            }
          : null,
      },
      ctx
    );
  };
  const reply = response => processRSVPResponse.run({ token, response }, {});
  const activities = async () =>
    (
      await db.collection('activities').where('eventId', '==', eventId).get()
    ).docs
      .map(d => d.data())
      .filter(r => r.type.startsWith('guest_'));
  return {
    mails,
    read,
    event,
    change,
    reply,
    activities,
    guest,
    token,
    ctx,
    contactId,
    activeGuest: async () => {
      const rows = await db
        .collection('guests')
        .where('eventId', '==', eventId)
        .get();
      assert.equal(rows.size, 1);
      return rows.docs[0];
    },
    updateContact: (data, samePerson = false, options = {}) =>
      contactCommand.run(
        { action: 'update', contactId, data, samePerson, ...options },
        ctx
      ),
    preview: () => readInvitation.run({ token }, {}),
    eventId,
    eventGuestId,
    contact: db.doc('contacts/' + contactId),
  };
}

const stale = error =>
  error.code === 'failed-precondition' &&
  error.details?.reason === 'party-changed';

test('single form opened before adding a partner cannot confirm two people', async t => {
  const { read, event, change, reply, mails, activities } = await invite(
    t,
    false
  );
  const old = await read();
  await change('Jan');
  const current = await read();
  assert.notEqual(current.partyVersion, old.partyVersion);
  for (const partyVersion of [old.partyVersion, undefined]) {
    await assert.rejects(
      reply({ status: 'accepted', plusOne: false, partyVersion }),
      stale
    );
  }
  assert.deepEqual(await read(), current);
  assert.equal((await event()).pendingCount, 2);
  assert.equal(mails.length, 0);
  assert.equal((await activities()).length, 0);
  await reply({
    status: 'accepted',
    partyVersion: current.partyVersion,
    attendingMemberIds: [current.partyMembers[0].id],
  });
  assert.equal((await event()).acceptedCount, 1);
});

test('removing the only attending partner does not transfer their reply', async t => {
  const { read, event, change, reply, mails } = await invite(t);
  const before = await read();
  const onlyPartner = {
    status: 'accepted',
    partyVersion: before.partyVersion,
    attendingMemberIds: [before.partyMembers[1].id],
  };
  await reply(onlyPartner);
  await change(null);
  const after = await read();
  assert.equal(after.status, 'pending');
  assert.equal(after.respondedAt, null);
  assert.deepEqual(after.attendingMemberIds, []);
  assert.equal(after.attendingCount, 0);
  const counts = await event();
  assert.deepEqual(
    [
      counts.guestCount,
      counts.pendingCount,
      counts.acceptedCount,
      counts.declinedCount,
    ],
    [1, 1, 0, 0]
  );
  await assert.rejects(reply(onlyPartner), stale);
  assert.equal(mails.length, 1);
});

test('replacing a partner invalidates their identity and dietary information', async t => {
  const { read, change, reply, mails } = await invite(t);
  const before = await read();
  const id = before.partyMembers[1].id;
  await change('Piotr');
  const next = await read();
  assert.notEqual(next.partyMembers[1].id, id);
  assert.equal(next.partyMembers[1].dietaryRestrictions, '');
  await assert.rejects(
    reply({
      status: 'accepted',
      partyVersion: before.partyVersion,
      attendingMemberIds: [id],
      memberDietary: { [id]: 'nowa' },
    }),
    stale
  );
  assert.deepEqual(await read(), next);
  assert.equal(mails.length, 0);
  await change('Jan');
  await change('Adam', true);
  assert.equal((await read()).partyMembers[1].dietaryRestrictions, 'stara');
});

test('concurrent retries notify once, real party and diet changes notify again', async t => {
  const { read, change, reply, mails, activities, event } = await invite(t);
  const before = await read();
  const [a, b] = before.partyMembers.map(m => m.id);
  const onlyPartner = {
    status: 'accepted',
    partyVersion: before.partyVersion,
    attendingMemberIds: [b],
    memberDietary: { [b]: 'nowa' },
  };
  await Promise.all([reply(onlyPartner), reply(onlyPartner)]);
  await reply(onlyPartner);
  assert.equal(mails.length, 1);
  assert.equal(mails[0].guest_name, 'Jan Test');
  assert.match(mails[0].message, /Jan Test/);
  assert.doesNotMatch(mails[0].message, /Ala/);
  assert.match(mails[0].plusOne, /Jan Test.*nowa/);
  assert.deepEqual(
    (await activities()).map(r => r.guestName),
    ['Jan Test']
  );
  await reply({
    ...onlyPartner,
    replyVersion: (await read()).replyVersion,
    memberDietary: { [b]: '' },
  });
  const cleared = await read();
  assert.equal(cleared.partyMembers[1].dietaryRestrictions, '');
  assert.equal(cleared.plusOneDetails.dietaryRestrictions, '');
  assert.equal(mails.length, 2);
  const both = {
    replyVersion: cleared.replyVersion,
    status: 'accepted',
    partyVersion: before.partyVersion,
    attendingMemberIds: [a, b],
  };
  await reply(both);
  await reply({ ...both, attendingMemberIds: [b, a] });
  assert.equal(mails.length, 3);
  assert.equal(mails[2].guest_name, 'Ala Test i Jan Test');
  assert.equal(mails[2].accepted_count, 2);
  await reply({
    ...both,
    replyVersion: (await read()).replyVersion,
    attendingMemberIds: [a],
  });
  assert.equal(mails[3].guest_name, 'Ala Test');
  assert.equal(mails[3].plusOne, '');
  await change(null);
  assert.deepEqual((await read()).attendingMemberIds, [a]);
  assert.equal((await event()).acceptedCount, 1);
});

test('a guest-added companion appears in the notification and retry is idempotent', async t => {
  const { reply, mails, read } = await invite(t, false);
  const response = {
    partyVersion: 0,
    status: 'accepted',
    plusOne: true,
    plusOneDetails: {
      firstName: 'Barbara',
      lastName: 'Demo',
      dietaryRestrictions: 'dieta',
    },
  };
  await reply(response);
  await reply(response);
  assert.equal(mails.length, 1);
  assert.match(mails[0].plusOne, /Barbara Demo.*dieta/);
  assert.equal((await read()).partyVersion, 1);
  await assert.rejects(reply({ ...response, notes: 'nieaktualne' }), stale);
  assert.equal(mails.length, 1);
});

test('legacy pair without stored member IDs can confirm just the partner and remove their diet', async t => {
  const { guest, read, reply, mails } = await invite(t);
  await guest.update({ partyMembers: admin.firestore.FieldValue.delete() });
  const preview = await read();
  assert.equal(preview.partyMembers[1].firstName, 'Jan');
  const id = preview.partyMembers[1].id;
  const response = {
    status: 'accepted',
    partyVersion: preview.partyVersion,
    attendingMemberIds: [id],
    memberDietary: { [id]: '' },
  };
  await reply(response);
  await reply(response);
  const updated = await read();
  assert.deepEqual(updated.attendingMemberIds, [id]);
  assert.equal(updated.plusOneDetails.dietaryRestrictions, '');
  assert.equal(updated.partyMembers[1].dietaryRestrictions, '');
  assert.equal(mails.length, 1);
  assert.equal(mails[0].guest_name, 'Jan Test');
});

test('clearing an inherited dietary restriction is a real change even with the same status', async t => {
  const { contact, reply, read, mails } = await invite(t, false);
  await contact.update({ dietaryRestrictions: 'bez mleka' });
  await reply({ status: 'accepted' });
  assert.equal((await read()).dietaryRestrictions, 'bez mleka');
  await reply({
    status: 'accepted',
    replyVersion: (await read()).replyVersion,
    dietaryRestrictions: '',
  });
  await reply({
    status: 'accepted',
    replyVersion: (await read()).replyVersion,
    dietaryRestrictions: '',
  });
  assert.equal((await read()).dietaryRestrictions, '');
  assert.equal((await contact.get()).get('dietaryRestrictions'), 'bez mleka');
  assert.equal(mails.length, 2);
});

test('name correction keeps the link but rejects an old RSVP and refreshes the primary name', async t => {
  const x = await invite(t);
  const before = await x.read();
  await x.updateContact({ lastName: 'Nowak' });
  const next = await x.read();
  assert.equal(next.partyMembers[0].lastName, 'Nowak');
  assert.equal(next.lastName, 'Nowak');
  assert.notEqual(next.partyVersion, before.partyVersion);
  const response = {
    status: 'accepted',
    attendingMemberIds: [before.partyMembers[0].id],
  };
  await assert.rejects(
    x.reply({ ...response, partyVersion: before.partyVersion }),
    stale
  );
  assert.equal(x.mails.length, 0);
  await x.reply({ ...response, partyVersion: next.partyVersion });
  assert.equal(x.mails[0].guest_name, 'Ala Nowak');
});

test('replacing a contact revokes both link formats and resets active attendance', async t => {
  const x = await invite(t);
  const before = await x.read();
  const response = {
    status: 'accepted',
    attendingMemberIds: [before.partyMembers[0].id],
    notes: 'poprzednia osoba',
  };
  await x.reply(response);
  const legacy = await db
    .collection('rsvpTokens')
    .add({ eventId: x.eventId, guestId: x.eventGuestId, token: randomUUID() });
  await x.updateContact({ firstName: 'Ewa', email: 'ewa@example.test' });
  assert.equal(await x.preview(), null);
  assert.equal((await legacy.get()).exists, false);
  await assert.rejects(x.reply(response), { code: 'not-found' });
  assert.equal((await x.guest.get()).exists, false);
  const current = (await x.activeGuest()).data();
  assert.equal(current.partyMembers[0].firstName, 'Ewa');
  assert.notEqual(current.partyMembers[0].id, before.partyMembers[0].id);
  assert.equal(current.rsvpNotes, undefined);
  assert.equal(current.status, 'pending');
  assert.deepEqual(current.attendingMemberIds, []);
  const event = await x.event();
  assert.deepEqual(
    [
      event.pendingCount,
      event.acceptedCount,
      event.declinedCount,
      event.guestCount,
    ],
    [1, 0, 0, 1]
  );
  assert.equal(x.mails.length, 1);
});

test('outdated organizer cannot replace the new partner or roll back dietary changes', async t => {
  const x = await invite(t);
  const original = await x.guest.get();
  await x.change('Jan');
  assert.ok((await x.guest.get()).updateTime.isEqual(original.updateTime));
  await x.change('Piotr');
  const current = (await x.guest.get()).data();
  const id = current.partyMembers[1].id;
  const response = {
    partyVersion: current.partyVersion,
    status: 'accepted',
    attendingMemberIds: [id],
  };
  await x.reply(response);
  const editor = (await x.guest.get()).data();
  await x.reply({
    ...response,
    replyVersion: editor.replyVersion,
    memberDietary: { [id]: 'nowa' },
  });
  await assert.rejects(x.change('Jan', false, original.data()), {
    code: 'aborted',
  });
  await assert.rejects(x.change('Piotr', false, editor), { code: 'aborted' });
  const result = await x.read();
  assert.equal(result.partyMembers[1].firstName, 'Piotr');
  assert.equal(result.plusOneDetails.dietaryRestrictions, 'nowa');
  assert.equal((await x.event()).acceptedCount, 1);
});

test('diet summary includes selected members only and ignores hidden field edits', async t => {
  const x = await invite(t);
  const [a, b] = (await x.read()).partyMembers.map(m => m.id);
  const response = {
    status: 'accepted',
    attendingMemberIds: [a],
    dietaryRestrictions: '',
  };
  await x.reply({
    ...response,
    memberDietary: { [a]: 'bez mleka', [b]: 'ukryta' },
  });
  assert.equal(x.mails[0].dietary_restrictions, 'Ala Test — bez mleka');
  const row = await x.read();
  assert.equal(row.partyMembers[1].dietaryRestrictions, 'stara');
  assert.equal(row.plusOneDetails.dietaryRestrictions, 'stara');
  await x.reply({
    ...response,
    replyVersion: row.replyVersion,
    memberDietary: { [a]: '' },
  });
  assert.equal(x.mails[1].dietary_restrictions, '');
  await x.reply({ ...response, memberDietary: { [b]: 'ignorowana' } });
  assert.equal(x.mails.length, 2);
});

test('explicit correction of name and address preserves attendance but retires the link', async t => {
  const x = await invite(t, false);
  await x.reply({ status: 'accepted', notes: 'aktualne' });
  await x.updateContact(
    { lastName: 'Nowak', email: 'nowak@example.test' },
    true
  );
  assert.equal(await x.preview(), null);
  const row = (await x.guest.get()).data();
  assert.equal(row.status, 'accepted');
  assert.equal(row.rsvpNotes, 'aktualne');
  assert.equal(row.partyMembers[0].lastName, 'Nowak');
  assert.equal((await x.event()).acceptedCount, 1);
});

test('changing recipient preserves checked-in attendance under the original identity', async t => {
  const x = await invite(t, false);
  await x.reply({ status: 'accepted' });
  await x.guest.update({ checkedInCount: 1 });
  await x.updateContact({ firstName: 'Ewa', email: 'ewa@example.test' });
  const row = (await x.guest.get()).data();
  assert.equal(row.contactId, undefined);
  assert.equal(row.firstName, 'Ala');
  assert.equal(row.checkedInCount, 1);
  assert.equal(row.status, 'accepted');
  assert.equal(await x.preview(), null);
});

async function issue(x, guest) {
  const token = randomUUID();
  await db.collection('rsvpTokens').add({
    eventId: x.eventId,
    eventGuestId: guest.id,
    token,
    createdAt: new Date(),
    expiresAt: new Date(Date.now() + 3600000),
  });
  return token;
}
async function sms(x, id, token, phone) {
  process.env.SMS_CONFIG = JSON.stringify({
    sid: 'AC' + 'a'.repeat(32),
    token: 'demo',
    from: 'PartyPass',
    origin: 'https://demo.example.test',
    users: [x.ctx.auth.uid],
  });
  return reqSms(
    {
      eventId: x.eventId,
      kind: 'invitation',
      recipients: [
        { eventGuestId: id, rsvpToken: token, expectedPhone: phone },
      ],
    },
    x.ctx
  );
}
const { sendSms: reqSms } = require('./lib/sms');

test('replacement after separate rename requires a decision and drops inherited personal data and guest-added companion', async t => {
  const x = await invite(t, false);
  const old = {
    phone: '501222333',
    notes: 'private',
    dietaryRestrictions: 'old',
    tags: ['family'],
  };
  await x.updateContact(old);
  await x.reply({
    status: 'accepted',
    plusOne: true,
    plusOneDetails: { firstName: 'Jan', dietaryRestrictions: 'diet' },
    notes: 'old reply',
  });
  await x.updateContact({ firstName: 'Ewa' });
  const data = { ...old, email: 'ewa@example.test' };
  await assert.rejects(
    contactCommand.run(
      { action: 'update', contactId: x.contactId, data },
      x.ctx
    ),
    { code: 'failed-precondition' }
  );
  await x.updateContact(data, false, { keepPartner: true });
  assert.equal(await x.preview(), null);
  const c = (await x.contact.get()).data();
  assert.deepEqual(
    [c.phone, c.notes, c.dietaryRestrictions, c.tags],
    ['', '', '', []]
  );
  const guest = await x.activeGuest();
  const token = await issue(x, guest);
  const g = (await readInvitation.run({ token }, {})).guest;
  assert.equal(g.partyMembers.length, 1);
  assert.equal(g.plusOneDetails, undefined);
  assert.deepEqual(
    [g.status, g.notes, g.dietaryRestrictions, g.firstName],
    ['pending', '', '', 'Ewa']
  );
  const e = await x.event();
  assert.deepEqual([e.guestCount, e.pendingCount, e.acceptedCount], [1, 1, 0]);
  assert.equal((await sms(x, guest.id, token, old.phone)).skipped, 1);
  assert.equal(
    x.mails.some(m => m.to),
    false
  );
  assert.equal(
    (
      await db
        .collection('smsUsage')
        .where('userId', '==', x.ctx.auth.uid)
        .get()
    ).size,
    0
  );
});

test('organizer can retain a named partner without their previous RSVP or diet', async t => {
  const x = await invite(t);
  await x.updateContact({ email: 'different@example.test' }, false, {
    keepPartner: true,
  });
  const g = await x.activeGuest();
  assert.deepEqual(
    [
      g.get('invitedSeatCount'),
      g.get('partyMembers')[1].firstName,
      g.get('plusOneDetails.dietaryRestrictions'),
    ],
    [2, 'Jan', '']
  );
  assert.equal((await x.event()).pendingCount, 2);
});

test('replacement uses its own SMS lock and the same account quota, corrections reuse the lock', async t => {
  const x = await invite(t, false);
  await x.updateContact({ phone: '501222333' });
  assert.equal((await sms(x, x.guest.id, x.token, '501222333')).sent, 1);
  await x.updateContact({ email: 'corrected@example.test' }, true);
  const corrected = await issue(x, x.guest);
  assert.equal((await sms(x, x.guest.id, corrected, '501222333')).skipped, 1);
  await x.updateContact({ email: 'new@example.test' }, false, {
    replacementDetails: { phone: '501222344' },
  });
  const guest = await x.activeGuest();
  const token = await issue(x, guest);
  assert.equal((await sms(x, guest.id, token, '501222344')).sent, 1);
  assert.equal((await sms(x, guest.id, token, '501222344')).skipped, 1);
  assert.deepEqual(
    x.mails.map(m => m.to),
    ['+48501222333', '+48501222344']
  );
  const usage = await db
    .collection('smsUsage')
    .where('userId', '==', x.ctx.auth.uid)
    .get();
  assert.equal(
    usage.docs.reduce((n, r) => n + r.get('count'), 0),
    2
  );
});

test('contact diet never becomes a group note when only the partner attends', async t => {
  const x = await invite(t);
  await x.updateContact({ dietaryRestrictions: 'only Ala' });
  const g = await x.read();
  assert.equal(g.dietaryRestrictions, '');
  const response = {
    status: 'accepted',
    attendingMemberIds: [g.partyMembers[1].id],
  };
  await x.reply({ ...response, dietaryRestrictions: 'only Ala' });
  assert.equal(x.mails[0].dietary_restrictions, 'Jan Test — stara');
  await x.reply({
    ...response,
    replyVersion: (await x.read()).replyVersion,
    groupDietary: 'shared',
  });
  assert.equal(x.mails[1].dietary_restrictions, 'shared · Jan Test — stara');
  assert.equal((await x.read()).dietaryRestrictions, 'shared');
});

test('a stale editor cannot replace or remove a checked-in partner', async t => {
  const x = await invite(t);
  const snapshot = (await x.guest.get()).data();
  for (const checkedInCount of [1, 2]) {
    await x.guest.update({ checkedInCount });
    const before = (await x.guest.get()).data();
    for (const name of ['Adam', null]) {
      await assert.rejects(x.change(name, false, snapshot), {
        code: 'failed-precondition',
      });
      assert.deepEqual((await x.guest.get()).data(), before);
    }
  }
  await x.guest.update({ checkedInCount: 0 });
  await x.change('Adam');
  const after = (await x.guest.get()).data();
  assert.equal(after.partyMembers[1].firstName, 'Adam');
  assert.equal(after.checkedInCount, 0);
});

test('adding a partner keeps the single RSVP diet out of group notes', async t => {
  const x = await invite(t, false);
  await x.reply({ status: 'accepted', dietaryRestrictions: 'bez mleka' });
  await x.change('Jan');
  const pair = await x.read();
  assert.equal(pair.partyMembers[0].dietaryRestrictions, 'bez mleka');
  assert.equal(pair.dietaryRestrictions, '');
  await x.reply({
    status: 'accepted',
    partyVersion: pair.partyVersion,
    replyVersion: pair.replyVersion,
    attendingMemberIds: [pair.partyMembers[1].id],
  });
  assert.equal(x.mails[1].dietary_restrictions, 'Jan Test — stara');
});

test('removing a partner keeps only the primary member diet', async t => {
  const x = await invite(t);
  const id = (await x.read()).partyMembers[0].id;
  await x.reply({
    status: 'accepted',
    attendingMemberIds: [id],
    memberDietary: { [id]: 'bez jaj' },
    groupDietary: 'dla pary',
  });
  await x.change(null);
  const single = await x.read();
  assert.equal(single.status, 'accepted');
  assert.equal(single.dietaryRestrictions, 'bez jaj');
  assert.equal((await x.guest.get()).get('groupDietary'), undefined);
});

test('changing seat count preserves explicit diet changes and clears', async t => {
  const x = await invite(t, false);
  await x.updateContact({ dietaryRestrictions: 'z kontaktu' });
  await x.reply({ status: 'accepted', dietaryRestrictions: '' });
  for (const [before, after] of [
    ['', 'nowa'],
    ['nowa', ''],
  ]) {
    await x.change('Jan');
    const pair = await x.read();
    const primary = pair.partyMembers[0];
    assert.equal(primary.dietaryRestrictions, before);
    assert.equal(pair.dietaryRestrictions, '');
    await x.reply({
      status: 'accepted',
      partyVersion: pair.partyVersion,
      replyVersion: pair.replyVersion,
      attendingMemberIds: [primary.id],
      memberDietary: { [primary.id]: after },
    });
    await x.change(null);
    assert.equal((await x.read()).dietaryRestrictions, after);
  }
});

test('recipient replacement persists the original contact creation time', async t => {
  const x = await invite(t);
  const created = (await x.contact.get()).get('createdAt');
  const result = await x.updateContact({ email: 'nowy@example.test' });
  assert.equal(result.createdAt, created.toMillis());
  assert.ok(created.isEqual((await x.contact.get()).get('createdAt')));
});

test('an old RSVP cannot overwrite a later decision or trigger mail again', async t => {
  const x = await invite(t, false);
  const old = {
    status: 'accepted',
    replyVersion: (await x.read()).replyVersion,
    notes: '',
  };
  await x.reply(old);
  await x.reply(old);
  const latest = {
    status: 'declined',
    replyVersion: (await x.read()).replyVersion,
    notes: 'nie przyjdę',
  };
  await x.reply(latest);
  await x.reply(latest);
  for (const reply of [old, { status: 'accepted' }])
    await assert.rejects(
      x.reply(reply),
      err => err.details?.reason === 'reply-changed'
    );
  const current = await x.read();
  assert.equal(current.replyVersion, 2);
  assert.equal(current.notes, latest.notes);
  assert.equal(current.status, 'declined');
  assert.equal((await x.event()).acceptedCount, 0);
  assert.equal((await x.activities()).length, 2);
  assert.equal(x.mails.length, 2);
});

test('concurrent different replies from one preview commit only one decision', async t => {
  const x = await invite(t, false);
  const { replyVersion } = await x.read();
  const results = await Promise.allSettled(
    ['accepted', 'declined'].map(status => x.reply({ status, replyVersion }))
  );
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(
    results.find(r => r.status === 'rejected').reason.details.reason,
    'reply-changed'
  );
  assert.equal(x.mails.length, 1);
});

test('changing or removing the partner clears shared text but keeps the primary diet', async t => {
  for (const name of ['Adam', null]) {
    const x = await invite(t);
    const [a, b] = (await x.read()).partyMembers.map(m => m.id);
    await x.reply({
      status: 'accepted',
      attendingMemberIds: [a, b],
      memberDietary: { [a]: 'bez jaj' },
      groupDietary: 'Jan bez mleka',
      notes: 'transport Jana',
    });
    await x.change(name);
    if (!name) await x.change('Adam');
    const g = await x.read();
    assert.equal(g.notes, '');
    assert.equal(g.dietaryRestrictions, '');
    assert.equal(g.partyMembers[0].dietaryRestrictions, 'bez jaj');
    await x.reply({
      status: 'accepted',
      partyVersion: g.partyVersion,
      replyVersion: g.replyVersion,
      attendingMemberIds: [g.partyMembers[1].id],
    });
    assert.doesNotMatch(x.mails[1].dietary_restrictions, /Jan|mleka|jaj/);
    assert.equal(x.mails[1].notes, '');
  }
});

test('legacy group text is not assigned to a missing primary member', async t => {
  const x = await invite(t);
  await x.updateContact({ dietaryRestrictions: 'bez jaj' });
  await x.guest.update({
    partyMembers: admin.firestore.FieldValue.delete(),
    rsvpDietaryRestrictions: 'dla grupy',
  });
  const g = await x.read();
  assert.equal(g.dietaryRestrictions, 'dla grupy');
  assert.equal(g.partyMembers[0].dietaryRestrictions, 'bez jaj');
  await x.reply({
    status: 'accepted',
    attendingMemberIds: ['primary'],
    groupDietary: '',
  });
  const after = await x.read();
  assert.equal(after.dietaryRestrictions, '');
  assert.equal(after.partyMembers[0].dietaryRestrictions, 'bez jaj');
  assert.equal(x.mails[0].dietary_restrictions, 'Ala Test — bez jaj');
});

test('RSVP rejects oversized text before writing and keeps the full boundary value', async t => {
  const x = await invite(t);
  const id = (await x.read()).partyMembers[0].id;
  const base = { status: 'accepted', attendingMemberIds: [id] };
  const diet = 'x'.repeat(500);
  const notes = 'y'.repeat(2000);
  for (const fields of [
    { memberDietary: { [id]: diet + 'a' } },
    { notes: notes + 'a' },
    { groupDietary: notes + 'a' },
  ])
    await assert.rejects(
      x.reply({ ...base, ...fields }),
      e => e.details?.reason === 'text-too-long'
    );
  assert.equal(x.mails.length, 0);
  assert.equal((await x.read()).status, 'pending');
  await x.reply({
    ...base,
    memberDietary: { [id]: diet },
    notes,
    groupDietary: notes,
  });
  const saved = await x.read();
  assert.equal(saved.partyMembers[0].dietaryRestrictions, diet);
  assert.equal(saved.notes, notes);
  assert.equal(saved.dietaryRestrictions, notes);
  const y = await invite(t, false);
  for (const fields of [
    { dietaryRestrictions: notes + 'a' },
    { plusOne: true, plusOneDetails: { dietaryRestrictions: diet + 'a' } },
  ])
    await assert.rejects(y.reply({ status: 'accepted', ...fields }), {
      code: 'invalid-argument',
    });
  assert.equal((await y.event()).guestCount, 1);
});
