const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const admin = require('firebase-admin');
const axios = require('axios');
const functions = require('firebase-functions');

if (!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || ''))
  throw Error('Local Firestore emulator required');
Object.assign(process.env, {
  APP_BASE_URL: 'https://demo.example.test',
  BREVO_API_KEY: 'sekretny-klucz',
  EMAIL_DAILY_LIMIT: '100000',
  CONTACT_EMAIL: 'kontakt@example.test',
});
const app = admin.initializeApp({ projectId: 'demo-partypass' });
test.after(() => app.delete());
const db = app.firestore();
const { sendMail, rejectionText, isEmailRejection } = require('./lib/mailer');
const { invitationMail } = require('./lib/mailTemplates');
const { emailCommand } = require('./lib/contactMail');
const mail = { to: 'gosc@example.test', subject: 'Test', html: 'x', text: 'x' };
const message = (data = {}) => ({
  action: 'contact', name: 'Anna', email: randomUUID() + '@example.test',
  message: 'Dzień dobry', ...data,
});

test('a guest never waits long for the provider', async t => {
  const post = t.mock.method(axios, 'post', async () => ({ status: 201 }));
  await sendMail(mail);
  const { timeout } = post.mock.calls[0].arguments[2];
  assert.ok(timeout > 0 && timeout <= 10000);
});

test('user text cannot inject HTML or Brevo template tags', async t => {
  const post = t.mock.method(axios, 'post', async () => ({ status: 201 }));
  const bad = '<img src=x onerror=alert(1)> {{ contact.EMAIL }} {% if 1 %}';
  await sendMail({
    ...mail,
    name: 'Jan\r\nLis {{x}}',
    subject: 'Urodziny\r\nBcc: a@example.test {{ contact.EMAIL }}',
    ...invitationMail({
      name: bad, message: bad, date: bad, qr: false,
      url: 'https://demo.example.test/rsvp/a',
      event: { title: bad, location: bad, description: bad },
    }),
  });
  const body = post.mock.calls[0].arguments[1];
  assert.doesNotMatch(body.htmlContent, /<img|\{[{%#]/);
  assert.doesNotMatch(body.textContent + body.subject + body.to[0].name, /\{[{%#]/);
  assert.doesNotMatch(body.subject + body.to[0].name, /[\r\n]/);
});

test('provider errors never carry the API key or the recipient into logs', async t => {
  const logged = [];
  t.mock.method(functions.logger, 'error', (...args) => logged.push(args));
  const fail = (status, code) =>
    Object.assign(new Error('x'), {
      isAxiosError: true,
      config: { headers: { 'api-key': process.env.BREVO_API_KEY } },
      response: { status, data: { code, message: 'bad gosc@example.test' } },
    });
  const post = t.mock.method(axios, 'post', async () => { throw fail(400, 'not_enough_credits'); });
  const caught = async () => sendMail(mail).then(assert.fail, error => error);
  const limit = await caught();
  assert.match(rejectionText(limit), /limit e-maili/);
  assert.ok(isEmailRejection(limit));
  post.mock.mockImplementation(async () => { throw fail(500); });
  const outage = await caught();
  assert.ok(!isEmailRejection(outage));
  const seen = require('node:util').inspect([logged, limit, outage], { depth: 9 });
  assert.doesNotMatch(seen, /sekretny-klucz|gosc@example/);
});

test('contact form validates, limits senders and replies to the author', async t => {
  await db.doc('emailUsage/contact').delete();
  const post = t.mock.method(axios, 'post', async () => ({ status: 201 }));
  const run = (data, context = {}) => emailCommand.run(data, context);
  await assert.rejects(run({ action: 'inne' }), { code: 'invalid-argument' });
  await assert.rejects(run(message({ email: 'zly' })), { code: 'invalid-argument' });
  await assert.rejects(run(message({ message: ' ' })), { code: 'invalid-argument' });
  await assert.rejects(run({ action: 'test' }), { code: 'unauthenticated' });
  await assert.rejects(
    run({ action: 'test' }, { auth: { uid: 'u', token: { email: 'u@example.test' } } }),
    { code: 'failed-precondition' }
  );
  assert.equal(post.mock.callCount(), 0);
  const one = message();
  for (let i = 0; i < 5; i++) await run(one);
  await assert.rejects(run(one), { code: 'resource-exhausted' });
  const body = post.mock.calls[0].arguments[1];
  assert.equal(body.to[0].email, 'kontakt@example.test');
  assert.equal(body.replyTo.email, one.email);

  // Anonimowy spam wyczerpuje tylko własną pulę.
  await db.doc('emailUsage/contact').update({ anonymous: 40 });
  await assert.rejects(run(message()), { code: 'resource-exhausted' });
  const auth = { uid: randomUUID(), token: { email: 'host@example.test', email_verified: true } };
  await run({ action: 'test' }, { auth });
  assert.equal(post.mock.calls.at(-1).arguments[1].to[0].email, 'host@example.test');
  assert.equal(post.mock.callCount(), 6);

  // Wspólny limit serwisu. Inne testy tylko zwiększają ten licznik.
  process.env.EMAIL_DAILY_LIMIT = '1';
  await assert.rejects(run({ action: 'test' }, { auth }), /całego serwisu/);
  process.env.EMAIL_DAILY_LIMIT = '100000';
  delete process.env.BREVO_API_KEY;
  await assert.rejects(run(one), { code: 'failed-precondition' });
  process.env.BREVO_API_KEY = 'sekretny-klucz';
});

test('captcha is verified on the server when enabled', async t => {
  await db.doc('emailUsage/contact').delete();
  Object.assign(process.env, { TURNSTILE_ENABLED: 'true', TURNSTILE_SECRET_KEY: 's' });
  t.after(() => delete process.env.TURNSTILE_ENABLED);
  let success = false;
  const sent = [];
  t.mock.method(axios, 'post', async (url, body) => {
    if (url.includes('turnstile')) return { data: { success: success && body.response === 'ok' } };
    sent.push(body);
    return { status: 201 };
  });
  const run = data => emailCommand.run(message(data), {});
  await assert.rejects(run(), { code: 'failed-precondition' });
  await assert.rejects(run({ turnstileToken: 'ok' }), { code: 'failed-precondition' });
  assert.equal(sent.length, 0);
  success = true;
  await run({ turnstileToken: 'ok' });
  assert.equal(sent.length, 1);
});

test('verification mail goes only to the account address and links to the app', async t => {
  await db.doc('emailUsage/verification').delete();
  const post = t.mock.method(axios, 'post', async () => ({ status: 201 }));
  const account = { email: 'host@example.test', emailVerified: false };
  t.mock.method(admin.auth(), 'getUser', async () => account);
  t.mock.method(admin.auth(), 'generateEmailVerificationLink', async email =>
    'https://demo.firebaseapp.com/__/auth/action?mode=verifyEmail&oobCode=kod-' + email.split('@')[0] + '&apiKey=x');
  const run = (data = {}, uid = 'organizer') =>
    emailCommand.run({ action: 'verify', ...data }, uid ? { auth: { uid, token: {} } } : {});

  await assert.rejects(run({}, null), { code: 'unauthenticated' });
  assert.deepEqual(await run({ email: 'obcy@example.test' }), { sent: true });
  const body = post.mock.calls[0].arguments[1];
  assert.equal(body.to[0].email, 'host@example.test');
  assert.equal(body.subject, 'Potwierdź adres e-mail w PartyPass');
  assert.match(body.textContent, /https:\/\/demo\.example\.test\/auth\/action\?mode=verifyEmail&oobCode=kod-host&lang=pl/);
  assert.doesNotMatch(body.htmlContent + body.textContent, /firebaseapp/);

  await run({ language: 'en' });
  const english = post.mock.calls[1].arguments[1];
  assert.equal(english.subject, 'Confirm your email address in PartyPass');
  assert.doesNotMatch(english.textContent + english.htmlContent, /[ąćęłńóśźż]/i);

  await run();
  await assert.rejects(run(), { code: 'resource-exhausted' });
  await db.doc('emailUsage/verification').update({ total: 60 });
  await assert.rejects(run({}, 'inny'), { code: 'resource-exhausted' });
  account.emailVerified = true;
  assert.deepEqual(await run(), { sent: false });
  assert.equal(post.mock.callCount(), 3);
});
