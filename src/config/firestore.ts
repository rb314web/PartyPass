// config/firestore.ts
import { getFirestore } from 'firebase/firestore';
import { firebaseApp } from './firebase';

/**
 * Firestore. Importuj statycznie tylko z kodu ładowanego lazy (panel, RSVP).
 * Kod z paczki startowej (auth, ustawienia języka) używa `loadFirestore()`.
 */
export const db = getFirestore(firebaseApp);
