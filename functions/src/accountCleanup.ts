import * as admin from 'firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import * as functions from 'firebase-functions';

async function clearMatches(query: admin.firestore.Query) {
  while (true) {
    const page = await query.limit(250).get();
    if (page.empty) return;
    const batch = admin.firestore().batch();
    page.docs.forEach(doc => batch.delete(doc.ref));
    await batch.commit();
  }
}

async function clearFiles(prefix: string) {
  await admin.storage().bucket().deleteFiles({ prefix });
}

// Klucze wydarzeń pozostają dostępne do chwili usunięcia zależnych danych.
// Po przerwaniu ponowne wykonanie rozpoczyna się od pozostałych dokumentów.
export async function removeAccountData(uid: string, removeFiles = clearFiles) {
  const db = admin.firestore();
  const owned = (name: string) =>
    db.collection(name).where('userId', '==', uid);
  await removeFiles('avatars/' + uid + '/');
  await removeFiles('events/' + uid + '/');
  while (true) {
    const page = await owned('events').limit(20).get();
    if (page.empty) break;
    for (const event of page.docs) {
      await clearMatches(
        db.collection('rsvpTokens').where('eventId', '==', event.id)
      );
      await clearMatches(
        db.collection('guests').where('eventId', '==', event.id)
      );
      // Starsze edycje zdjęcia używały identyfikatora wydarzenia.
      if (
        /^[A-Za-z0-9]{20}$/.test(event.id) &&
        !(await db.collection('users').doc(event.id).get()).exists
      )
        await removeFiles('events/' + event.id + '/');
      await event.ref.delete();
    }
  }
  for (const name of [
    'contacts',
    'guests',
    'activities',
    'notifications',
    'analytics',
    'invitationLogs',
    'emailDispatches',
    'emailUsage',
    'smsDispatches',
    'smsUsage',
  ])
    await clearMatches(owned(name));
  // Zachowaj historię rozliczeń bez powiązania z usuniętym kontem.
  for (const payment of (await owned('payments').get()).docs)
    await payment.ref.update({ userId: FieldValue.delete() });
  const batch = db.batch();
  for (const name of ['contactWrites', 'userSettings', 'users'])
    batch.delete(db.collection(name).doc(uid));
  await batch.commit();
}

export const cleanupDeletedAccount = functions
  .runWith({ failurePolicy: true, timeoutSeconds: 540 })
  .auth.user()
  .onDelete(user => removeAccountData(user.uid));
