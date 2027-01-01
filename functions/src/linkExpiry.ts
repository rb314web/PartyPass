import * as admin from 'firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import * as functions from 'firebase-functions';

type Data = FirebaseFirestore.DocumentData | undefined;

// Ten sam termin, z którym panel wydaje linki: RSVP, a bez niego początek wydarzenia.
function replyDeadline(event: Data) {
  if (!(event?.date instanceof Timestamp)) return 0;
  const date = event.date.toMillis();
  return event.rsvpDeadline instanceof Timestamp
    ? Math.min(date, event.rsvpDeadline.toMillis())
    : date;
}

/**
 * Link zapamiętuje termin z chwili wydania. Gdy organizator przesunie termin na
 * później, wysłane wcześniej linki muszą działać do nowego terminu. Wznowienie
 * zakończonego lub odwołanego wydarzenia celowo nie przedłuża linków.
 */
export async function extendLinks(eventId: string, before: Data, after: Data) {
  const previous = replyDeadline(before);
  if (
    before?.status !== 'active' ||
    after?.status !== 'active' ||
    !previous ||
    replyDeadline(after) <= previous
  )
    return 0;
  const db = admin.firestore();
  return db.runTransaction(async tx => {
    // Zdarzenia mogą dotrzeć w innej kolejności, dlatego liczy się bieżący zapis.
    const event = (await tx.get(db.collection('events').doc(eventId))).data();
    const deadline = replyDeadline(event);
    if (event?.status !== 'active' || deadline <= previous) return 0;
    const links = await tx.get(
      db.collection('rsvpTokens').where('eventId', '==', eventId)
    );
    let extended = 0;
    for (const link of links.docs) {
      const expires = link.get('expiresAt');
      if (!(expires instanceof Timestamp)) continue;
      const end = expires.toMillis();
      // Wcześniej wygasłe linki pozostają nieważne.
      if (end < previous || end >= deadline) continue;
      tx.update(link.ref, { expiresAt: Timestamp.fromMillis(deadline) });
      extended++;
    }
    return extended;
  });
}

export const extendInvitationLinks = functions
  .runWith({ failurePolicy: true })
  .firestore.document('events/{eventId}')
  .onUpdate((change, context) =>
    extendLinks(
      context.params.eventId,
      change.before.data(),
      change.after.data()
    )
  );
