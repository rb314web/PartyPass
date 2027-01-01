# Firebase Cloud Functions

Cloud Functions dla aplikacji PartyPass wysyłające e-maile przez Brevo.

## Konfiguracja

### 1. Zainstaluj zależności

```bash
cd functions
npm install
```

### 2. Skonfiguruj Brevo

1. Załóż konto na [brevo.com](https://www.brevo.com), dodaj domenę nadawcy i jej rekordy DNS.
2. Utwórz klucz API i zapisz go jako sekret. Nie wpisuj go do żadnego pliku `.env`.

       npx firebase functions:secrets:set BREVO_API_KEY

3. Uzupełnij `functions/.env.<projectId>`:

       APP_BASE_URL=https://partypass.pl
       ADMIN_EMAILS=admin@example.com
       EMAIL_FROM=zaproszenia@partypass.pl
       CONTACT_EMAIL=kontakt@partypass.pl
       EMAIL_DAILY_LIMIT=300

`EMAIL_DAILY_LIMIT` to limit całego serwisu na dobę UTC. Po zmianie planu Brevo zwiększ go i wdróż funkcje ponownie.

### 3. Turnstile (opcjonalnie)

Ochrona formularza na stronie głównej wymaga obu stron naraz: `REACT_APP_TURNSTILE_SITE_KEY` w kompilacji hostingu oraz `TURNSTILE_ENABLED=true` w pliku powyżej i sekretu `TURNSTILE_SECRET_KEY`.

## Development

### Kompilacja TypeScript

```bash
npm run build
```

### Emulator lokalny

```bash
npm run serve
```

## Deploy

### Deploy wszystkich funkcji

```bash
npm run deploy
```

### Deploy konkretnej funkcji

```bash
firebase deploy --only functions:sendInvitations
```

## Wymagania

- Node.js 22
- Firebase CLI
- Konto Brevo (darmowy plan: 300 e-maili dziennie)

## Troubleshooting

### „Wysyłka e-maili nie jest jeszcze skonfigurowana”
Ustaw sekret `BREVO_API_KEY` i wdróż funkcje ponownie.

### Brevo odrzuca wiadomości
Sprawdź wpis „Brevo nie potwierdziło przyjęcia wiadomości” w `npx firebase functions:log`. Najczęstsze przyczyny to niezweryfikowana domena nadawcy, zły klucz albo wyczerpany limit.

### Testowanie lokalnie
Użyj emulatora:
```bash
npm run serve
```
I w kliencie połącz się z emulatorem (odkomentuj linię w `src/config/firebase.ts`).
