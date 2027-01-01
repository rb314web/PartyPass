import { effectivePlan } from './effectivePlan';
import * as admin from 'firebase-admin';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import * as functions from 'firebase-functions';
import { inEurope } from './region';
import { createHash, timingSafeEqual } from 'crypto';
import { SaxesParser } from 'saxes';

const { HttpsError } = functions.https;
const prices = {
  pro: { monthly: 29, yearly: 290 },
  enterprise: { monthly: 99, yearly: 990 },
};
const secure = inEurope().runWith({ secrets: ['AUTOPAY_SHARED_KEY'] });

function config() {
  const service = process.env.AUTOPAY_SERVICE_ID || '';
  const key = process.env.AUTOPAY_SHARED_KEY || '';
  const endpoint = process.env.AUTOPAY_GATE_URL || '';
  if (
    !/^\d{1,10}$/.test(service) ||
    !key ||
    !/^https:\/\/(testpay|pay)\.autopay\.eu\/[a-zA-Z0-9_./-]+$/.test(endpoint)
  )
    throw new HttpsError('failed-precondition', 'Płatności są niedostępne.');
  return { service, key, endpoint };
}

export function digest(fields: string[], key: string) {
  return createHash('sha256')
    .update([...fields, key].join('|'))
    .digest('hex');
}

export const beginPayment = secure.https.onCall(async (data, context) => {
  const uid = context.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Zaloguj się.');
  const { service, key, endpoint } = config();
  const plan: string = data?.plan;
  const cycle: string = data?.cycle;
  if (
    (plan !== 'pro' && plan !== 'enterprise') ||
    (cycle !== 'monthly' && cycle !== 'yearly')
  )
    throw new HttpsError('invalid-argument', 'Nieprawidłowy plan.');
  const db = admin.firestore();
  const amount = prices[plan][cycle].toFixed(2);
  const order = db.collection('payments').doc();
  await db.runTransaction(async tx => {
    const profile = await tx.get(db.doc('users/' + uid));
    if (!profile.exists || effectivePlan(profile.data()) !== 'starter')
      throw new HttpsError(
        'failed-precondition',
        'Płatny plan jest już aktywny lub profil jest niedostępny.'
      );
    tx.create(order, {
      userId: uid,
      amount,
      cycle,
      plan,
      service,
      status: 'pending',
      createdAt: Timestamp.now(),
    });
  });
  return {
    endpoint,
    fields: {
      ServiceID: service,
      OrderID: order.id,
      Amount: amount,
      Hash: digest([service, order.id, amount], key),
    },
  };
});

// Standardowy ITN, bez rozszerzeń koszyka i prowizji. Każde pole ma stałą pozycję.
const sequence = [
  'orderID',
  'remoteID',
  'amount',
  'currency',
  'gatewayID',
  'paymentDate',
  'paymentStatus',
  'paymentStatusDetails',
];
export function readNotification(xml: string, service: string, key: string) {
  const names = [
    'transactionList',
    'serviceID',
    'transactions',
    'transaction',
    ...sequence,
    'hash',
  ];
  const depths = [0, 1, 1, 2, ...sequence.map(() => 3), 1];
  const fields: Record<string, string> = {};
  const stack: string[] = [];
  let i = 0;
  const reject = (): never => {
    throw new Error('Nieprawidłowy ITN');
  };
  const parser = new SaxesParser();
  parser.on('doctype', reject);
  parser.on('cdata', reject);
  parser.on('opentag', tag => {
    if (
      tag.name !== names[i] ||
      stack.length !== depths[i] ||
      Object.keys(tag.attributes).length
    )
      reject();
    stack.push(tag.name);
    i++;
  });
  parser.on('text', text => {
    const name = stack[stack.length - 1];
    if (text.trim()) fields[name] = (fields[name] || '') + text;
  });
  parser.on('closetag', () => {
    stack.pop();
  });
  parser.write(xml).close();
  const values = sequence.map(name => fields[name]);
  if (
    i !== names.length ||
    fields.serviceID !== service ||
    values.some(v => !v || v.includes('|')) ||
    !/^[a-zA-Z0-9]{1,32}$/.test(fields.orderID) ||
    !/^[a-f0-9]{64}$/.test(fields.hash || '') ||
    !timingSafeEqual(
      Buffer.from(fields.hash),
      Buffer.from(digest([service, ...values], key))
    )
  )
    reject();
  return fields;
}

export async function settle(fields: Record<string, string>) {
  const db = admin.firestore();
  const order = db.doc('payments/' + fields.orderID);
  return db.runTransaction(async tx => {
    const payment = (await tx.get(order)).data();
    if (
      !payment ||
      !payment.userId ||
      fields.serviceID !== payment.service ||
      fields.currency !== 'PLN' ||
      payment.amount !== fields.amount
    )
      return false;
    if (payment.status === 'confirmed') return true;
    if (payment.requiresReview) return false;
    if (fields.paymentStatus === 'SUCCESS') {
      const account = db.doc('users/' + payment.userId);
      const profile = await tx.get(account);
      if (!profile.exists) return false;
      const active = effectivePlan(profile.data());
      if (active !== 'starter' && active !== payment.plan) {
        tx.update(order, { requiresReview: true, remoteId: fields.remoteID });
        functions.logger.error('Konflikt opłaconych planów', {
          orderId: order.id,
        });
        return false;
      }
      const start = new Date();
      const prior = profile.get('paidUntil')?.toMillis() || 0;
      const end = new Date(Math.max(start.getTime(), prior));
      const day = end.getUTCDate();
      end.setUTCMonth(
        end.getUTCMonth() + (payment.cycle === 'yearly' ? 12 : 1),
        1
      );
      const last = new Date(
        Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)
      ).getUTCDate();
      end.setUTCDate(Math.min(day, last));
      tx.update(account, {
        planType: payment.plan,
        paidUntil: end,
        requestedPlan: FieldValue.delete(),
      });
      tx.update(order, {
        status: 'confirmed',
        remoteId: fields.remoteID,
        paidAt: start,
      });
    } else if (fields.paymentStatus === 'FAILURE') {
      tx.update(order, { status: 'failed' });
    } else if (fields.paymentStatus !== 'PENDING') return false;
    return true;
  });
}

export const paymentNotification = secure.https.onRequest(async (req, res) => {
  const payload = req.body?.transactions;
  if (
    req.method !== 'POST' ||
    typeof payload !== 'string' ||
    payload.length > 32768
  ) {
    res.sendStatus(400);
    return;
  }
  const { service, key } = config();
  let fields;
  try {
    fields = readNotification(
      Buffer.from(payload, 'base64').toString('utf8'),
      service,
      key
    );
  } catch {
    res.sendStatus(400);
    return;
  }
  const confirmation = (await settle(fields)) ? 'CONFIRMED' : 'NOTCONFIRMED';
  const id = fields.orderID;
  const hash = digest([service, id, confirmation], key);
  res
    .type('application/xml')
    .send(
      `<?xml version="1.0" encoding="UTF-8"?><confirmationList><serviceID>${service}</serviceID><transactionsConfirmations><transactionConfirmed><orderID>${id}</orderID><confirmation>${confirmation}</confirmation></transactionConfirmed></transactionsConfirmations><hash>${hash}</hash></confirmationList>`
    );
});

export const expirePlans = inEurope().pubsub
  .schedule('every 15 minutes')
  .onRun(async () => {
    const db = admin.firestore();
    const now = Timestamp.now();
    const expired = await db
      .collection('users')
      .where('paidUntil', '<=', now)
      .get();
    for (const doc of expired.docs) {
      await db.runTransaction(async tx => {
        const current = await tx.get(doc.ref);
        if (current.get('paidUntil')?.toMillis() <= now.toMillis())
          tx.update(doc.ref, {
            planType: 'starter',
            paidUntil: FieldValue.delete(),
          });
      });
    }
  });
