// config/firestore.ts
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';
import { firebaseApp, isRsvpDemo } from './firebase';

/**
 * Firestore. Importuj statycznie tylko z kodu ładowanego lazy (panel, RSVP).
 * Kod z paczki startowej (auth, ustawienia języka) używa `loadFirestore()`.
 */
export const db = getFirestore(firebaseApp);
if (isRsvpDemo) connectFirestoreEmulator(db, '127.0.0.1', 8080);
