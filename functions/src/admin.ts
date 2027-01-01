import * as admin from 'firebase-admin';
import { FieldPath, FieldValue, Timestamp } from 'firebase-admin/firestore';
import * as functions from 'firebase-functions';
import { fromApp } from './region';
import { effectivePlan } from './effectivePlan';

const { HttpsError } = functions.https;
type Auth = functions.https.CallableContext['auth'];
type Snapshot = FirebaseFirestore.DocumentSnapshot;

const PAGE = 25;
const PLANS = ['starter', 'pro', 'enterprise'];
const DAY = 86400000;

// Lista z konfiguracji serwera. Pusta lub brakująca wyłącza panel dla wszystkich.
function isAdminEmail(email: unknown) {
  return (
    typeof email === 'string' &&
    !!email &&
    (process.env.ADMIN_EMAILS || '')
      .split(',')
      .map(item => item.trim().toLowerCase())
      .includes(email.toLowerCase())
  );
}

function requireAdmin(auth: Auth) {
  if (!auth) throw new HttpsError('unauthenticated', 'Zaloguj się.');
  // Bez potwierdzenia każdy mógłby założyć konto na cudzy adres.
  if (auth.token?.email_verified !== true || !isAdminEmail(auth.token.email))
    throw new HttpsError(
      'permission-denied',
      'To konto nie ma dostępu do panelu administratora.'
    );
  return auth.uid;
}

function identifier(value: unknown): string {
  if (
    typeof value !== 'string' ||
    !value ||
    value.length > 128 ||
    value.includes('/')
  )
    throw new HttpsError('invalid-argument', 'Nieprawidłowy identyfikator.');
  return value;
}

const millis = (value: unknown) =>
  value instanceof Timestamp ? value.toMillis() : null;

const count = async (query: FirebaseFirestore.Query) =>
  (await query.count().get()).data().count;

async function accounts(uids: string[]) {
  const found = new Map<string, admin.auth.UserRecord>();
  if (!uids.length) return found;
  const { users } = await admin
    .auth()
    .getUsers([...new Set(uids)].map(uid => ({ uid })));
  users.forEach(user => found.set(user.uid, user));
  return found;
}

async function overview() {
  const db = admin.firestore();
  const users = db.collection('users');
  const payments = db.collection('payments');
  const [total, recent, pro, enterprise, events, active, review] =
    await Promise.all([
      count(users),
      count(
        users.where('createdAt', '>=', Timestamp.fromMillis(Date.now() - 7 * DAY))
      ),
      count(users.where('planType', '==', 'pro')),
      count(users.where('planType', '==', 'enterprise')),
      count(db.collection('events')),
      count(db.collection('events').where('status', '==', 'active')),
      count(payments.where('requiresReview', '==', true)),
    ]);
  return { total, recent, pro, enterprise, events, active, review };
}

async function describe(docs: Snapshot[]) {
  const auth = await accounts(docs.map(doc => doc.id));
  return Promise.all(
    docs.map(async doc => {
      const account = auth.get(doc.id);
      const signedIn = account?.metadata.lastSignInTime;
      return {
        id: doc.id,
        // Adres z Auth, bo starsze profile mogły mieć inny.
        email: account?.email ?? '',
        name: [doc.get('firstName'), doc.get('lastName')]
          .filter(Boolean)
          .join(' '),
        plan: effectivePlan(doc.data()) ?? 'starter',
        paidUntil: millis(doc.get('paidUntil')),
        createdAt: millis(doc.get('createdAt')),
        lastSignIn: signedIn ? Date.parse(signedIn) : null,
        verified: account?.emailVerified ?? false,
        disabled: account?.disabled ?? false,
        isAdmin: isAdminEmail(account?.email),
        events: await count(
          admin.firestore().collection('events').where('userId', '==', doc.id)
        ),
      };
    })
  );
}

async function listUsers(data: { search?: unknown; cursor?: unknown }) {
  const users = admin.firestore().collection('users');
  const search =
    typeof data.search === 'string'
      ? data.search.trim().toLowerCase().slice(0, 200)
      : '';
  if (search) {
    const [matches, exact] = await Promise.all([
      users
        .where('email', '>=', search)
        .where('email', '<', search + '\uf8ff')
        .limit(PAGE)
        .get(),
      search.includes('@')
        ? admin
            .auth()
            .getUserByEmail(search)
            .catch(() => null)
        : null,
    ]);
    const docs: Snapshot[] = [...matches.docs];
    if (exact && !docs.some(doc => doc.id === exact.uid)) {
      const profile = await users.doc(exact.uid).get();
      if (profile.exists) docs.unshift(profile);
    }
    return { users: await describe(docs), next: null };
  }
  let query = users
    .orderBy('createdAt', 'desc')
    .orderBy(FieldPath.documentId(), 'desc')
    .limit(PAGE + 1);
  if (data.cursor) {
    const last = await users.doc(identifier(data.cursor)).get();
    if (last.exists) query = query.startAfter(last);
  }
  const { docs } = await query.get();
  const page = docs.slice(0, PAGE);
  return {
    users: await describe(page),
    next: docs.length > PAGE ? page[PAGE - 1].id : null,
  };
}

async function listPayments(data: { review?: unknown }) {
  const payments = admin.firestore().collection('payments');
  const { docs } = await (data.review === true
    ? payments.where('requiresReview', '==', true).limit(50)
    : payments.orderBy('createdAt', 'desc').limit(50)
  ).get();
  const owners = await accounts(
    docs.map(doc => doc.get('userId')).filter(Boolean)
  );
  return {
    payments: docs.map(doc => ({
      id: doc.id,
      userId: doc.get('userId') ?? null,
      email: owners.get(doc.get('userId'))?.email ?? '',
      amount: doc.get('amount') ?? '',
      plan: doc.get('plan') ?? '',
      cycle: doc.get('cycle') ?? '',
      status: doc.get('requiresReview') ? 'review' : doc.get('status'),
      remoteId: doc.get('remoteId') ?? '',
      createdAt: millis(doc.get('createdAt')),
    })),
  };
}

function logEntry(actor: string, action: string, details: object) {
  return { actor, action, ...details, createdAt: Timestamp.now() };
}

async function setPlan(
  actor: string,
  data: Record<string, unknown>
) {
  const uid = identifier(data.userId);
  const { plan, until } = data;
  if (typeof plan !== 'string' || !PLANS.includes(plan))
    throw new HttpsError('invalid-argument', 'Nieprawidłowy plan.');
  if (
    plan !== 'starter' &&
    until !== null &&
    (!Number.isSafeInteger(until) ||
      (until as number) <= Date.now() ||
      (until as number) > Date.now() + 3660 * DAY)
  )
    throw new HttpsError('invalid-argument', 'Nieprawidłowy termin.');
  const db = admin.firestore();
  const ref = db.doc('users/' + uid);
  await db.runTransaction(async tx => {
    const profile = await tx.get(ref);
    if (!profile.exists)
      throw new HttpsError('not-found', 'Nie znaleziono użytkownika.');
    const before = {
      plan: effectivePlan(profile.data()) ?? 'starter',
      paidUntil: millis(profile.get('paidUntil')),
    };
    // Płatność mogła przedłużyć plan po wczytaniu listy.
    if (
      before.plan !== data.expectedPlan ||
      before.paidUntil !== data.expectedUntil
    )
      throw new HttpsError(
        'aborted',
        'Plan zmienił się w międzyczasie. Odśwież listę i spróbuj ponownie.'
      );
    const end = plan === 'starter' ? null : (until as number | null);
    tx.update(ref, {
      planType: plan,
      paidUntil:
        end === null ? FieldValue.delete() : Timestamp.fromMillis(end),
      requestedPlan: FieldValue.delete(),
    });
    tx.create(
      db.collection('adminLogs').doc(),
      logEntry(actor, 'setPlan', {
        target: uid,
        before,
        after: { plan, paidUntil: end },
      })
    );
  });
}

async function setDisabled(actor: string, data: Record<string, unknown>) {
  const uid = identifier(data.userId);
  const { disabled } = data;
  if (typeof disabled !== 'boolean')
    throw new HttpsError('invalid-argument', 'Nieprawidłowe dane.');
  const auth = admin.auth();
  const account = await auth.getUser(uid).catch(error => {
    if (error?.code === 'auth/user-not-found')
      throw new HttpsError('not-found', 'Nie znaleziono użytkownika.');
    throw error;
  });
  if (disabled && (uid === actor || isAdminEmail(account.email)))
    throw new HttpsError(
      'failed-precondition',
      'Nie można zablokować konta administratora.'
    );
  await auth.updateUser(uid, { disabled });
  if (disabled) await auth.revokeRefreshTokens(uid);
  await admin
    .firestore()
    .collection('adminLogs')
    .add(logEntry(actor, disabled ? 'block' : 'unblock', { target: uid }));
}

// Tylko wpłaty, które Autopay potwierdził, ale kolidowały z aktywnym planem.
async function resolvePayment(actor: string, data: Record<string, unknown>) {
  const db = admin.firestore();
  const ref = db.doc('payments/' + identifier(data.paymentId));
  await db.runTransaction(async tx => {
    const payment = await tx.get(ref);
    if (!payment.get('requiresReview'))
      throw new HttpsError(
        'failed-precondition',
        'Ta płatność nie wymaga już weryfikacji.'
      );
    tx.update(ref, {
      status: 'confirmed',
      requiresReview: FieldValue.delete(),
      paidAt: Timestamp.now(),
    });
    tx.create(
      db.collection('adminLogs').doc(),
      logEntry(actor, 'resolvePayment', { payment: ref.id })
    );
  });
}

export const adminCommand = fromApp().https.onCall(async (data, context) => {
  const actor = requireAdmin(context.auth);
  switch (data?.action) {
    case 'overview':
      return overview();
    case 'users':
      return listUsers(data);
    case 'payments':
      return listPayments(data);
    case 'setPlan':
      await setPlan(actor, data);
      return { ok: true };
    case 'setDisabled':
      await setDisabled(actor, data);
      return { ok: true };
    case 'resolvePayment':
      await resolvePayment(actor, data);
      return { ok: true };
    default:
      throw new HttpsError('invalid-argument', 'Nieznana operacja.');
  }
});
