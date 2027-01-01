// Dane testowe dla Playwright. Używamy wyłącznie emulatorów z npm run test:rsvp.
const admin = require('firebase-admin');
const { randomUUID, createHash } = require('node:crypto');
const projectId = 'demo-partypass';
const env = process.env;
if (
  env.GCLOUD_PROJECT !== projectId ||
  env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080' ||
  env.FIREBASE_AUTH_EMULATOR_HOST !== '127.0.0.1:9099' ||
  env.FIREBASE_STORAGE_EMULATOR_HOST !== '127.0.0.1:9199'
) {
  throw new Error('Test organizatora wymaga lokalnych emulatorów PartyPass.');
}

const app = admin.initializeApp({
  projectId,
  storageBucket: projectId + '.appspot.com',
});
const db = app.firestore();

async function createOwner() {
  const email = randomUUID() + '@example.test';
  const password = randomUUID();
  const { uid } = await app.auth().createUser({
    email,
    password,
    emailVerified: true,
  });
  await db.doc('users/' + uid).set({
    email,
    firstName: 'Ola',
    lastName: 'Test',
    planType: 'starter',
    createdAt: new Date(),
  });
  await db.doc('userSettings/' + uid).set({
    notifications: { email: { enabled: false } },
  });
  return { uid, email, password };
}

// Wywołania w procesie testowym, bez połączenia z bramką lub Secret Managerem.
const service = '123';
const key = randomUUID();
env.AUTOPAY_SERVICE_ID = service;
env.AUTOPAY_SHARED_KEY = key;
env.AUTOPAY_GATE_URL = 'https://testpay.autopay.eu/local-test';
const { beginPayment, paymentNotification } = require('./lib/billing');

async function checkout(authorization, data) {
  const { uid } = await app
    .auth()
    .verifyIdToken(authorization.replace(/^Bearer /, ''));
  return beginPayment.run(data, { auth: { uid } });
}

async function notify(order, paymentStatus, amount = '29.00') {
  const fields = {
    orderID: order.id,
    remoteID: '12345',
    amount,
    currency: 'PLN',
    gatewayID: '1',
    paymentDate: '20260101120000',
    paymentStatus,
    paymentStatusDetails: {
      PENDING: 'WAITING',
      SUCCESS: 'AUTHORIZED',
      FAILURE: 'REJECTED',
    }[paymentStatus],
  };
  const sign = values =>
    createHash('sha256')
      .update([service, ...values, key].join('|'))
      .digest('hex');
  const transaction = Object.entries(fields)
    .map(([k, v]) => '<' + k + '>' + v + '</' + k + '>')
    .join('');
  const xml =
    '<transactionList><serviceID>' +
    service +
    '</serviceID><transactions><transaction>' +
    transaction +
    '</transaction></transactions><hash>' +
    sign(Object.values(fields)) +
    '</hash></transactionList>';
  const body = { transactions: Buffer.from(xml).toString('base64') };
  let response;
  await paymentNotification(
    { method: 'POST', headers: {}, body },
    {
      type() {
        return this;
      },
      send(xml) {
        response = xml;
      },
      sendStatus(status) {
        throw new Error('ITN HTTP ' + status);
      },
    }
  );
  const confirmation = response.match(
    /<confirmation>(\w+)<\/confirmation>/
  )?.[1];
  if (
    !confirmation ||
    !response.includes('<hash>' + sign([order.id, confirmation]) + '</hash>')
  )
    throw new Error('Błędna odpowiedź ITN');
  return confirmation;
}

module.exports = { app, db, createOwner, checkout, notify };
