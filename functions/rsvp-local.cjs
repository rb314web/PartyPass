// Wyłącznie dla trybu npm run dev:rsvp.
const admin = require('firebase-admin');
const projectId = 'demo-partypass';
if (
  process.env.GCLOUD_PROJECT !== projectId ||
  process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080'
) {
  throw new Error('Dane przykładowe wymagają lokalnego emulatora Firestore.');
}

const app = admin.initializeApp({ projectId });
const db = app.firestore();

async function seedInvitation() {
  const now = new Date();
  const date = new Date(now.getTime() + 7 * 86400000);
  const userId = 'demo-owner';
  const eventId = 'demo-event';
  const eventGuestId = 'demo-guest';
  const token = 'demo-zaproszenie';
  const batch = db.batch();
  batch.set(db.doc('users/' + userId), { planType: 'starter' });
  batch.set(db.doc('userSettings/' + userId), {
    notifications: { email: { enabled: false } },
  });
  batch.set(db.doc('events/' + eventId), {
    userId,
    title: 'Przyjęcie testowe',
    description: 'Lokalny przykład RSVP',
    status: 'active',
    location: 'Warszawa',
    latitude: 52.2297,
    longitude: 21.0122,
    date,
    createdAt: now,
    updatedAt: now,
    requireRSVP: true,
    allowPlusOne: true,
    maxGuests: 2,
    guestCount: 1,
    pendingCount: 1,
    acceptedCount: 0,
    declinedCount: 0,
  });
  batch.set(db.doc('guests/' + eventGuestId), {
    userId,
    eventId,
    firstName: 'Ala',
    lastName: 'Test',
    status: 'pending',
    invitedAt: now,
    createdAt: now,
    invitedSeatCount: 1,
    attendingCount: 0,
  });
  batch.set(db.doc('rsvpTokens/' + token), {
    eventId,
    eventGuestId,
    token,
    createdAt: now,
    expiresAt: date,
    isUsed: false,
  });
  await batch.commit();
  console.log(
    'Zaproszenie testowe — http://127.0.0.1:3001/rsvp/' + token + '?lang=pl'
  );
}

seedInvitation().finally(() => app.delete());
