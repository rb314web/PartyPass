import * as functions from 'firebase-functions';

// Baza (eur3) i Storage są w Europie. Ten sam region jest w src/config/firebase.ts.
const REGION = 'europe-west1';

// Za każdym razem nowy obiekt: runWith() zmienia go na miejscu, więc wspólny
// przekazywałby pamięć, limity i sekrety kolejnym funkcjom.

/** Zadania w tle i funkcje, których nie było jeszcze w starym regionie. */
export const inEurope = () => functions.region(REGION);

/**
 * Funkcje wywoływane ze strony. Stary region obsługuje karty otwarte przed
 * przeniesieniem. Po usunięciu funkcji z us-central1 wystarczy `inEurope`.
 */
export const fromApp = () => functions.region(REGION, 'us-central1');
