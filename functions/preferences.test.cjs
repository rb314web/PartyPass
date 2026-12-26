const { test } = require('node:test');
const assert = require('node:assert/strict');
const admin = require('firebase-admin');

test('RSVP email defaults survive appearance saves and respect every opt-out', async t => {
  const app = admin.initializeApp({ projectId: 'demo-partypass' });
  t.after(() => app.delete());
  const { organizerEmailEnabled } = require('./lib/rsvp');
  for (const settings of [undefined, { appearance: { language: 'en' } }, { notifications: { email: {} } }])
    assert.equal(organizerEmailEnabled(settings?.notifications?.email), true);
  for (const key of ['enabled', 'guestResponses', 'rsvpUpdates'])
    assert.equal(organizerEmailEnabled({ [key]: false }), false);
});
