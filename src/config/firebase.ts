// config/firebase.ts
import { initializeApp } from 'firebase/app';
import {
  connectAuthEmulator,
  initializeAuth,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
} from 'firebase/auth';
import type { Analytics } from 'firebase/analytics';
import type { FirebaseStorage } from 'firebase/storage';
import type { Functions } from 'firebase/functions';
import { firebaseAuthDomain, readEnv } from './env';
import { isSensitivePath } from '../utils/analyticsPath';

export const isRsvpDemo = import.meta.env.DEV && import.meta.env.MODE === 'rsvp-demo';

const projectId = readEnv('FIREBASE_PROJECT_ID')?.trim();
const firebaseConfig = {
  apiKey: readEnv('FIREBASE_API_KEY'),
  authDomain: firebaseAuthDomain(projectId),
  projectId,
  storageBucket: readEnv('FIREBASE_STORAGE_BUCKET'),
  messagingSenderId: readEnv('FIREBASE_MESSAGING_SENDER_ID'),
  appId: readEnv('FIREBASE_APP_ID'),
  measurementId: readEnv('FIREBASE_MEASUREMENT_ID'),
};

if (!firebaseConfig.apiKey || !firebaseConfig.projectId) {
  console.error(
    'Konfiguracja Firebase jest niekompletna. Ustaw zmienne w .env',
    '(wzór: .env.example). Wymagane: REACT_APP_FIREBASE_API_KEY lub VITE_FIREBASE_API_KEY.'
  );
}

const app = initializeApp(firebaseConfig);

/** Instancja aplikacji Firebase (np. dla `config/firestore`). */
export const firebaseApp = app;

/**
 * Wymagane przy starcie — stan logowania.
 *
 * Jak `getAuth()`, ale BEZ `popupRedirectResolver`: `getAuth()` od razu ładuje
 * `__/auth/iframe.js` (~95 kB) i odpytuje konfigurację projektu, nawet gdy nikt się
 * nie loguje (strona główna). Resolver przekazujemy dopiero przy logowaniu przez
 * Google (`signInWithPopup(auth, provider, browserPopupRedirectResolver)`).
 * Lista persistence = domyślna z `getAuth()` w przeglądarce.
 */
export const auth = initializeAuth(app, {
  persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence],
});
if (isRsvpDemo) connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });

// Firestore (`db`) jest w `config/firestore` — osobno, żeby SDK Firestore (~60 kB gzip)
// nie trafiał do paczki startowej strony głównej. Kod startowy ładuje go dynamicznie.

let storageInstance: FirebaseStorage | null = null;
let storageLoad: Promise<FirebaseStorage> | null = null;

/** Storage ładowany on-demand (upload awatara, zdjęć wydarzeń). */
export function getFirebaseStorage(): Promise<FirebaseStorage> {
  if (storageInstance) {
    return Promise.resolve(storageInstance);
  }

  if (!storageLoad) {
    storageLoad = import('firebase/storage').then(({ getStorage, connectStorageEmulator }) => {
      storageInstance = getStorage(app);
      if (isRsvpDemo) connectStorageEmulator(storageInstance, '127.0.0.1', 9199);
      return storageInstance;
    });
  }

  return storageLoad;
}

/** Ten sam region ustawia functions/src/region.ts. */
const FUNCTIONS_REGION = 'europe-west1';
let functionsInstance: Functions | null = null;
let functionsLoad: Promise<Functions> | null = null;

let analyticsInstance: Analytics | null = null;
let analyticsLoad: Promise<Analytics | null> | null = null;

/** Firebase Analytics — tylko w przeglądarce, gdy measurementId jest ustawione. */
export function getFirebaseAnalytics(): Promise<Analytics | null> {
  if (typeof window === 'undefined' || !firebaseConfig.measurementId || isSensitivePath(window.location.pathname)) {
    return Promise.resolve(null);
  }

  if (analyticsInstance) {
    return Promise.resolve(analyticsInstance);
  }

  if (!analyticsLoad) {
    analyticsLoad = import('firebase/analytics').then(({ getAnalytics, isSupported }) =>
      isSupported().then(supported => {
        if (!supported) {
          return null;
        }
        analyticsInstance = getAnalytics(app);
        return analyticsInstance;
      })
    );
  }

  return analyticsLoad;
}

/** Cloud Functions ładowane on-demand (RSVP, zaproszenia). */
export function getFirebaseFunctions(): Promise<Functions> {
  if (functionsInstance) {
    return Promise.resolve(functionsInstance);
  }

  if (!functionsLoad) {
    functionsLoad = import('firebase/functions').then(({ getFunctions, connectFunctionsEmulator }) => {
      functionsInstance = getFunctions(app, FUNCTIONS_REGION);
      if (isRsvpDemo) connectFunctionsEmulator(functionsInstance, '127.0.0.1', 5001);
      return functionsInstance;
    });
  }

  return functionsLoad;
}

export default app;
