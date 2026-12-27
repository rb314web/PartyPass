# PartyPass — platforma do zarządzania wydarzeniami

[![React](https://img.shields.io/badge/React-19-blue.svg)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.3-blue.svg)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-6-646CFF.svg)](https://vitejs.dev/)
[![Firebase](https://img.shields.io/badge/Firebase-12-orange.svg)](https://firebase.google.com/)
[![Vitest](https://img.shields.io/badge/Tests-Vitest-brightgreen.svg)](https://vitest.dev/)

PartyPass to aplikacja do organizacji wydarzeń: kreator wydarzeń, lista gości, zaproszenia e-mail, publiczna strona RSVP, analityka i plany cenowe (Starter / Pro / Enterprise).

## Główne funkcje

**Organizator**
- Tworzenie i edycja wydarzeń (lokalizacja na mapie, dress code, deadline RSVP)
- Kontakty i import gości
- Zaproszenia e-mail (EmailJS + Cloud Functions)
- Dashboard z analityką, aktywnościami i limitami planu

**Gość**
- Publiczny link `/rsvp/:token` bez konta
- Potwierdzenie / odmowa / „może”, plus-one, preferencje żywieniowe

**Aplikacja**
- Landing PL/EN, demo interaktywne, strony prawne (Terms, Privacy, RODO)
- Tryb jasny/ciemny, przełącznik języka
- Responsywny panel (sidebar + bottom nav na mobile)

## Szybki start

### Wymagania
- Node.js 22, Java 21+ do testów emulatora
- npm
- Projekt Firebase (Auth, Firestore, Storage i Functions)

### Instalacja

```bash
git clone <repo-url> partypass
cd partypass
npm ci
npm ci --prefix functions
cp .env.example .env
# Uzupełnij .env — patrz sekcja „Zmienne środowiskowe”
npm start
```

Aplikacja: [http://localhost:3000](http://localhost:3000)

## Skrypty

| Polecenie | Opis |
|-----------|------|
| `npm start` / `npm run dev` | Serwer deweloperski (Vite, port 3000) |
| `npm run build` | `tsc --noEmit` + build produkcyjny |
| `npm test` | Testy (Vitest) |
| `npm run test:watch` | Vitest w trybie watch |
| `npm run lint` | ESLint |
| `npm run format` | Prettier |

## Stack technologiczny

| Warstwa | Technologia |
|---------|-------------|
| UI | React 19, TypeScript, SCSS (design system `pp-*`) |
| Build | Vite 6 |
| Routing | React Router 7 |
| Stan serwera | TanStack React Query |
| Stan globalny | React Context (auth, theme, language) |
| Backend | Firebase Auth, Firestore, Storage, Functions |
| i18n | i18next (pl, en) |
| Mapy | Leaflet |
| E-mail | EmailJS |
| Testy | Vitest + Testing Library |

## Struktura projektu

```
src/
├── components/
│   ├── auth/           # Login, Register, AuthLayout, AuthGuard
│   ├── common/         # Header, Toast, Theme, i18n UI
│   ├── dashboard/      # Panel organizatora
│   ├── landing/        # Marketing
│   └── rsvp/           # Podgląd zaproszenia
├── pages/              # Landing, Dashboard, RSVP, Legal, Demo
├── hooks/              # useAuth, useLanguage, useNotifications…
├── services/
│   ├── firebase/       # eventService, guestService, newRSVPService…
│   └── emailService.ts
├── constants/          # plany, motion, limity
├── config/             # firebase.ts, queryClient.ts
├── i18n/locales/       # pl.json, en.json
├── types/
└── styles/globals/     # tokeny, przyciski, formularze

functions/              # Firebase Cloud Functions (RSVP, zaproszenia)
firestore.rules         # Reguły bezpieczeństwa Firestore
```

## Trasy aplikacji

| Ścieżka | Dostęp |
|---------|--------|
| `/` | Landing |
| `/login`, `/register`, `/forgot-password` | Auth (tylko niezalogowani) |
| `/rsvp/:token` | Publiczne RSVP |
| `/dashboard/*` | Panel (wymaga logowania) |
| `/terms`, `/privacy`, `/rodo` | Dokumenty prawne |

## Zmienne środowiskowe

Skopiuj `.env.example` → `.env`. Projekt używa prefiksu `REACT_APP_*` (kompatybilność z Vite przez `vite.config.ts`). Stopniowo wprowadzany jest też alias `VITE_*` — oba działają.

Wymagane minimum:
- `REACT_APP_FIREBASE_*` — konfiguracja Firebase
- `REACT_APP_BASE_URL` — URL aplikacji (linki RSVP)

Opcjonalne:
- `REACT_APP_EMAILJS_*` — formularz kontaktowy i powiadomienia z przeglądarki
- `VITE_PAYMENTS_ENABLED=true` — pokazuje opcję zakupu po konfiguracji Autopay na serwerze (zobacz [wdrożenie](WDROZENIE_NAPRAW.md))
- `REACT_APP_OPENWEATHER_API_KEY` — pogoda (fallback: Open-Meteo)

## Firebase

1. Utwórz projekt w [Firebase Console](https://console.firebase.google.com/)
2. Włącz Authentication (email + Google), Firestore, Storage
3. Zbuduj backend poleceniem `npm --prefix functions run build`. Funkcje obsługują m.in. kontakty, tworzenie i kopiowanie wydarzeń, zmiany liczby miejsc oraz publiczne RSVP.
4. Najpierw sprawdź wersję na projekcie testowym. Wdróż indeksy i Functions, następnie nowego klienta i reguły Firestore w jednym oknie wdrożeniowym. Starszy klient odczytuje dokument wydarzenia bezpośrednio i zapisuje wydarzenia z przeglądarki. Po zmianie reguł wymaga odświeżenia. [Instrukcja wdrożenia](WDROZENIE_NAPRAW.md)

## Wysyłka zaproszeń po aktualizacji

Zaproszenia i przypomnienia e-mail przechodzą przez funkcję `sendInvitations` (do 100 adresatów w panelu, partie po 10). Przed aktualizacją klienta skonfiguruj [zmienne środowiskowe Functions](functions/README.md) oraz zezwól w EmailJS na wywołania serwerowe. Wdróż Functions razem z zależnościami z katalogu `functions`. Same zmienne w przeglądarce nie wystarczą.

W szablonie zaproszenia zachowaj link `{{rsvp_url}}`. Opcja QR przekazuje do `qr_code` obraz PNG jako data URL lub pusty ciąg. Dodaj do szablonu HTML poniższy fragment i sprawdź oba warianty na skrzynce testowej. Część programów pocztowych ukrywa obrazy osadzone w ten sposób.

```html
{{#qr_code}}
<img src="{{qr_code}}" alt="Kod QR do odpowiedzi RSVP" width="240" height="240">
{{/qr_code}}
```

Strefę czasową wydarzenia ustala urządzenie organizatora podczas zapisu terminu. Starsze wydarzenia bez strefy używają `Europe/Warsaw`. Przypomnienia trafiają wyłącznie do osób bez odpowiedzi. Historia pokazuje przyjęcie przez dostawcę, błąd lub pominięcie. Nie potwierdza doręczenia do skrzynki ani na telefon.

## Automatyczne przypomnienia

W kreatorze i edytorze wydarzenia można zaznaczyć oba terminy lub jeden z nich. Są liczone jako 168 i 24 godziny przed rozpoczęciem. Domyślnie oba są wyłączone, również dla starszych wydarzeń i kopii. Odznaczenie opcji i zapis wyłącza kolejne wysyłki.

Funkcja `sendScheduledReminders` działa co 5 minut przez Cloud Scheduler. Potrzebuje konfiguracji EmailJS opisanej powyżej i publicznego adresu HTTPS aplikacji w `APP_BASE_URL` po stronie Functions. Wdróż ją razem z `eventCommand`, `sendInvitations` i nowym klientem. Sprawdź harmonogram i logi na projekcie testowym.

Wiadomość otrzyma tylko gość bez odpowiedzi, z aktywnym linkiem i wcześniejszym zaproszeniem e-mail zarejestrowanym przez PartyPass na ten sam adres. Po zamknięciu RSVP wysyłka jest pomijana. Po opóźnieniu harmonogram nadrabia do godziny. Historia rezerwuje jedną próbę na gościa, termin i datę wydarzenia. Przy braku potwierdzenia sprawdź EmailJS przed ręczną wysyłką. Wiadomości korzystają z limitu konta EmailJS.

## Lokalny podgląd zaproszenia gościa

Użyj Node.js 22 i Javy 21 lub nowszej dostępnej w `PATH`. Po instalacji zależności w obu katalogach uruchom w katalogu PartyPass poniższe polecenie.

```sh
npm run dev:rsvp
```

Otwórz [testowe zaproszenie](http://127.0.0.1:3001/rsvp/demo-zaproszenie?lang=pl). Możesz potwierdzić obecność, dodać osobę towarzyszącą, odświeżyć stronę i zmienić odpowiedź. Tryb używa projektu `demo-partypass` i lokalnych emulatorów Functions, Firestore, Auth oraz Storage. Wymaga wolnych portów 3001, 5001, 8080, 9099 i 9199. Przykładowy organizator ma wyłączone powiadomienia e-mail. Ctrl+C kończy sesję i usuwa dane przykładowe.

Zwykłe `npm start` używa projektu z konfiguracji aplikacji. Polecenie `npm run check:rsvp` sprawdza w tym projekcie dostęp z przeglądarki, odczyt losowego identyfikatora oraz odrzucenie pustego żądania zapisu. Nie podawaj linku gościa. Jeśli `readInvitation` lub `processRSVPResponse` zwracają HTTP 404, sprawdź wdrożenie obu funkcji w regionie `us-central1`. Podgląd lokalny działa bez wdrażania tych funkcji do chmury. Prawdziwe zaproszenia pozostają w swoim projekcie.

## Testowanie

```bash
npm test
npm test -- --coverage
```

Testy Functions i reguł wykorzystują lokalny emulator. Wykonaj je po kompilacji backendu.

```sh
npm --prefix functions run build
npx firebase emulators:exec --project demo-partypass --only firestore 'node --test functions/*.test.cjs'
```

Po zatrzymaniu podglądu uruchom `npm run test:rsvp`. Polecenie samo uruchamia i zatrzymuje lokalne emulatory. Przed pierwszym testem zainstaluj przeglądarkę poleceniem `npx playwright install chromium`.

Na czas testów Playwright tworzy w `functions/.secret.local` demonstracyjną konfigurację SMS z pustą listą aktywnych kont. Po zakończeniu usuwa tylko własny, niezmieniony plik. Jeśli plik już istnieje, Playwright pozostawia go bez zmian. W takim przypadku emulator użyje lokalnego `SMS_CONFIG` i testowe konto organizatora powinno mieć wyłączone SMS. Testy wysyłki do Twilio korzystają z atrapy.

Scenariusz z dwoma oknami przeglądarki sprawdza zmianę partnera w trakcie wypełniania RSVP. Stara odpowiedź ma zostać odrzucona bez zmiany liczników. Po odświeżeniu gość wybiera nową osobę, a poprzednia dieta nie może zostać do niej przypisana.

Testy w Chromium obejmują tworzenie wydarzenia i kontaktu, otwarcie linku przez gościa bez konta, odpowiedź z osobą towarzyszącą, wygaśnięcie zaproszenia, duplikowanie wydarzenia oraz usuwanie konta z plikami. Test usuwania sprawdza działanie funkcji po skasowaniu użytkownika w Auth. Emulator Storage korzysta z domyślnych reguł projektu demonstracyjnego. Uprawnienia do plików w docelowym projekcie wymagają osobnego sprawdzenia.

W teście zakupu Playwright przechwytuje formularz przed wysłaniem do Autopay. Lokalne funkcje obsługują zamówienie i symulowane powiadomienia ITN z jednorazowym kluczem testowym. Test sprawdza powrót do aplikacji, zmianę planu i historię zamówień. Instrukcje dotyczące rzeczywistej bramki testowej znajdziesz w [planie wdrożenia](WDROZENIE_NAPRAW.md).

Dla kompilacji bez konfiguracji produkcyjnej ustaw testowe identyfikatory tak jak w CI. Nie publikuj tej kompilacji.

```sh
REACT_APP_FIREBASE_API_KEY=demo-key REACT_APP_FIREBASE_PROJECT_ID=demo-partypass REACT_APP_FIREBASE_APP_ID=demo-partypass npm run test:e2e
```

## CI/CD

Workflow: `.github/workflows/ci-cd.yml` — na push/PR do `main` i `develop`:
- ESLint
- `tsc --noEmit`
- `npm test`
- `npm run build`
- testy Chromium oraz Functions z emulatorem Firestore na Node 22

Zadania testowe używają identyfikatorów demo. Zadania staging i production pobierają zmienne Firebase z odpowiadających im środowisk GitHub i pomijają budowanie bez FIREBASE_PROJECT_ID. Publikacja pozostaje szkieletem.

## Deployment

Zadania GitHub Actions `prepare-staging` i `prepare-production` przygotowują paczki hostingu po ustawieniu zmiennych środowiska w GitHub. Nie publikują ich automatycznie. Sprawdź zwłaszcza konfigurację Firebase, Turnstile, EmailJS, analityki i `VITE_PAYMENTS_ENABLED` w odpowiednim środowisku. Paczka `hosting-<środowisko>-<SHA>` jest dostępna przez 7 dni. Przy wydaniu tej paczki rozpakuj ją do pustego katalogu `dist` w kopii repozytorium z tej samej rewizji, pomiń ponowną kompilację i wybierz właściwy projekt Firebase. Po publikacji porównaj `/version.json` z SHA paczki. W rejestrze wydań zapisz środowisko, datę, SHA i wynik kontroli.

Przed publikacją nowego panelu wdróż aktualne funkcje `processRSVPResponse`, `smsAvailability` i `sendSmsInvitations` w tym samym projekcie. Funkcja wysyłająca SMS pomija odbiorców ze starszego klienta bez potwierdzonego numeru (`expectedPhone`). Obie funkcje SMS korzystają z listy aktywowanych kont w `SMS_CONFIG`. Zakup Pro nie aktywuje SMS. Sprawdź działanie konta z aktywacją i bez niej oraz skrzynkę `support@partypass.pl` używaną dla płatności wymagających weryfikacji. Po rozliczeniu konfliktu uaktualnij status zamówienia i usuń oznaczenie `requiresReview`.

Poniższe polecenia dotyczą wyłącznie hostingu. Zmiany backendu oraz reguł wprowadź zgodnie z [procedurą wdrożenia](WDROZENIE_NAPRAW.md).

```bash
npm run build
firebase deploy --only hosting
```

Alternatywnie: Netlify / Vercel z katalogiem `dist` i zmiennymi z `.env.example`.

## Standardy

- ESLint (`eslint-config-react-app`) + Prettier
- Komponenty: PascalCase; pliki: PascalCase dla komponentów
- Commity: opisowe, po angielsku lub polsku — spójnie w ramach PR

## Licencja

MIT — patrz `LICENSE`.
