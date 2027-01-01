const { test } = require('node:test');
const assert = require('node:assert/strict');

process.env.GCLOUD_PROJECT = 'demo-partypass';
const all = require('./lib/index');
test.after(() => require('firebase-admin').app().delete());

test('functions run near the database and do not share options or secrets', () => {
  const secrets = {};
  for (const [name, fn] of Object.entries(all)) {
    const { region, secretEnvironmentVariables } = fn.__endpoint;
    assert.equal(region[0], 'europe-west1', name);
    const keys = (secretEnvironmentVariables || []).map(secret => secret.key);
    if (keys.length) secrets[name] = keys;
  }
  assert.deepEqual(secrets, {
    processRSVPResponse: ['BREVO_API_KEY'],
    sendInvitations: ['BREVO_API_KEY'],
    sendSmsInvitations: ['SMS_CONFIG'],
    smsAvailability: ['SMS_CONFIG'],
    beginPayment: ['AUTOPAY_SHARED_KEY'],
    paymentNotification: ['AUTOPAY_SHARED_KEY'],
    sendScheduledReminders: ['BREVO_API_KEY'],
    emailCommand: ['BREVO_API_KEY'],
  });
  assert.equal(all.readInvitation.__endpoint.availableMemoryMb, 1024);
  assert.notEqual(all.eventCommand.__endpoint.availableMemoryMb, 1024);
});
