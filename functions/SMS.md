# Zaproszenia SMS przez Twilio

W katalogu PartyPass sprawdź projekt poleceniem `npx firebase-tools use`.
Użyj konta z dostępem do projektu Firebase i Secret Managera.
Uruchom `npx firebase-tools functions:secrets:set SMS_CONFIG` i wprowadź w ukrytym polu jednowierszowy JSON z własnymi wartościami.

```json
{"sid":"AC...","token":"TWILIO_AUTH_TOKEN","from":"+12025550123","origin":"https://example.org","users":["UID_ORGANIZATORA"]}
```

Podaj Account SID i Auth Token Twilio, nadawcę SMS z konta Twilio, publiczną domenę aplikacji HTTPS bez końcowego ukośnika i listę dozwolonych UID Firebase Authentication. Nie umieszczaj sekretu w Vite ani w repozytorium.

Po sprawdzeniu zmian przeznaczonych do publikacji wykonaj poniższe polecenia z katalogu PartyPass. Hosting opublikuje cały bieżący frontend.

```sh
npm --prefix functions ci
npm --prefix functions run build
node --test functions/sms.test.cjs
npm run build
npx firebase-tools deploy --only functions:sendSmsInvitations
npx firebase-tools deploy --only hosting
```

Po zmianie sekretu ponownie wdróż funkcję. W szczegółach wydarzenia otwórz zaproszenia i zaznacz jednego gościa testowego z własnym numerem. Wysyłka przez Twilio może być płatna. Sprawdź status w logach Twilio i otwórz link RSVP na telefonie.

Limit wynosi 50 zaznaczonych gości i 100 zarezerwowanych prób na organizatora dziennie UTC. Każdy rodzaj wiadomości można wysłać raz na gościa i wydarzenie w danym dniu UTC. Po błędzie lub przekroczeniu czasu rezerwacja pozostaje do końca dnia. Przed kolejną próbą sprawdź logi Twilio. Status accepted w smsDispatches oznacza przyjęcie przez API. Status pending wymaga weryfikacji. Numery dziewięciocyfrowe mają domyślny prefiks +48.
