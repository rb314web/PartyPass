const { test } = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const { sendEmailJs } = require('./lib/emailjsClient');

test('organizer notification has a time limit so a guest never waits for the provider', async t => {
  const post = t.mock.method(axios, 'post', async () => ({ status: 200 }));
  await sendEmailJs({ serviceId: 's', templateId: 't', publicKey: 'p' }, {});
  const { timeout } = post.mock.calls[0].arguments[2];
  assert.ok(timeout > 0 && timeout <= 10000);
});
