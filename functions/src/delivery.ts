import * as functions from 'firebase-functions';

export function eventZone(zone: unknown) {
  if (typeof zone === 'string' && zone) {
    try {
      return new Intl.DateTimeFormat('pl', { timeZone: zone }).resolvedOptions()
        .timeZone;
    } catch {
      /* Older events use Polish local time. */
    }
  }
  return 'Europe/Warsaw';
}

export function assertOpen(event: FirebaseFirestore.DocumentData) {
  const end = Math.min(
    event.date?.toMillis?.() ?? 0,
    event.rsvpDeadline?.toMillis?.() ?? Infinity
  );
  if (
    event.status === 'cancelled' ||
    event.status === 'completed' ||
    !(end > Date.now())
  )
    throw new functions.https.HttpsError(
      'failed-precondition',
      'Termin RSVP minął lub wydarzenie jest niedostępne.'
    );
}
