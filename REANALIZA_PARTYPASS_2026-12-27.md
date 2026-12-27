# PartyPass — weryfikacja po poprawkach z 27 grudnia 2026

Analiza lokalnego stanu na bazie `39c915c`, z 67 zmienionymi lub nowymi ścieżkami przed dodaniem raportu. Priorytetem były ostatnie poprawki, równoległa praca organizatorów, wybór odbiorców i związane z tym dane. Zalecam wstrzymać aktywację SMS na kolejnych kontach do usunięcia P1.

## P1 — osobisty link RSVP może trafić na numer niewidoczny przy zatwierdzeniu

[Panel](src/components/dashboard/Events/InvitationManager/DeliveryPanel.tsx#L88) pokazuje liczbę osób z telefonem. [Żądanie SMS](src/components/dashboard/Events/InvitationManager/useInvitationManager.ts#L439) zawiera identyfikator gościa i token każdego zaznaczonego, również przy pustym numerze. [Funkcja SMS](functions/src/sms.ts#L101) pobiera aktualny numer kontaktu. Nie zna numeru, który widział organizator.

Potwierdziłem obie części w osobnych próbach.

1. Dwie osoby, jedna z telefonem. Hook wyświetlił licznik 1 i przekazał funkcji obie osoby.
2. Na emulatorze zmieniłem numer A i uzupełniłem pusty numer B po przygotowaniu listy. Funkcja przekazała atrapie Twilio osobiste linki na oba nowe numery. Trzeci kontakt w tej próbie służył do sprawdzenia formatu numeru opisanego poniżej.

Skutkiem może być dodatkowy płatny SMS i przekazanie linku odbiorcy, którego organizator nie sprawdził. Próba dotyczy kont z aktywnymi SMS. Nie wykonano rzeczywistych połączeń z Twilio.

**Zalecenie.** Pominąć osoby bez telefonu już w panelu. Przekazywać oczekiwany numer w ujednoliconym formacie lub wersję danych kontaktu. W [transakcji rezerwującej SMS](functions/src/sms.ts#L145) sprawdzić aktualny kontakt, gościa, status odpowiedzi i termin. Przy różnicy pominąć wysyłkę bez zużycia limitu i poprosić o ponowne potwierdzenie. Numer docelowy zawsze pobierać z serwera.

**Test regresji.** Dla zmiany A i uzupełnienia B oczekiwane jest zero wywołań dostawcy. Dla niezmienionego A i uzupełnionego B oczekiwane jest jedno wywołanie do A.

## P2 — druga karta może nadpisać postęp pierwszej wysyłki

W teście dwóch instancji panelu współdzielących localStorage karta A wybrała 25 osób. Po rozpoczęciu pierwszej dziesiątki karta B wysłała wiadomość do osobnej, 26. osoby. Następnie dla A zasymulowałem 10 sukcesów, 10 wyników nieznanych bez wpisów serwera i 5 nierozpoczętych wysyłek.

Panel A poprawnie pokazał 5 osób do ponowienia. Po otwarciu nowego panelu zaznaczonych było **15 zamiast 5**. Dodatkowe 10 osób miało nieznany wynik. Nie doszło do automatycznej wysyłki. Test wykazał błędne zaznaczenie, bez dowodu na podwójne doręczenie.

[Rozpoczęcie operacji](src/components/dashboard/Events/InvitationManager/useInvitationManager.ts#L406) kopiuje pozostałe identyfikatory poprzedniej operacji. [Zapis postępu](src/components/dashboard/Events/InvitationManager/mailProgress.ts#L57) ma jeden klucz na użytkownika, wydarzenie i rodzaj wiadomości. Karta B zmienia numer próby. Kolejne aktualizacje A są pomijane w liniach 69 i 88, więc druga dziesiątka pozostaje wśród nierozpoczętych.

**Zalecenie.** Rozdzielić zapis według identyfikatora wysyłki i zachować odrębny postęp każdej operacji. Przy wznowieniu uzgadniać wyniki z serwerem i wykluczać osoby z wynikiem nieznanym w którejkolwiek aktywnej operacji. Test powinien sprawdzić obie kolejności zakończenia i zaznaczenie wyłącznie ostatnich pięciu osób z A.

## P3 — kontakty i SMS różnie interpretują kropki w telefonie

[Zapis kontaktu](functions/src/contacts.ts#L67) zaakceptował fikcyjny numer `501.222.335`. [Normalizacja SMS](functions/src/sms.ts#L22) zwróciła null. Funkcja odrzuciła wysyłkę i wskazała możliwość ponowienia. Ponowienie z tym samym formatem również się nie powiedzie.

**Zalecenie.** Ujednolicić usuwanie separatorów oraz sprawdzać możliwość wysyłki już przy wyborze gościa. Przetestować równoważne formaty z kropkami, spacjami i myślnikami.

## Do decyzji — historia po usunięciu wydarzenia

Na emulatorze [usunięcie wydarzenia](functions/src/events.ts#L253) usunęło wydarzenie, gości i tokeny. Pozostały cztery wpisy invitationLogs, w tym testowy wpis e-mail z nazwą i adresem odbiorcy. [Reguły](firestore.rules#L109) pozwalają właścicielowi odczytać historię. [Usuwanie konta](functions/src/accountCleanup.ts#L46) obejmuje tę kolekcję.

Nie ustaliłem wymaganego okresu przechowywania. Warto określić, czy historia ma pozostać po usunięciu wydarzenia, na jak długo i czy potrzebuje danych odbiorcy. Nie klasyfikuję tej obserwacji jako potwierdzonego błędu.

## Wyniki weryfikacji

| Kontrola | Wynik |
|---|---:|
| Vitest, 64 pliki | 251/251 |
| Funkcje, w tym rezerwacje przypomnień i brak potwierdzenia | 25/25 |
| Scenariusze RSVP i organizatora w emulatorach | 8/8 |
| Publiczne testy Chromium, w tym formularz 320, 435 i 1440 px | 24/24 |
| Lint, TypeScript, obie kompilacje i git diff --check | poprawnie |

Wszystkie 308 standardowych testów przeszło. Dodatkowe próby diagnostyczne były tymczasowe. Test oczekujący pięciu osób przy dwóch kartach nie przeszedł. Próby SMS używały lokalnej konfiguracji demonstracyjnej i atrapy Twilio. Emulator integracyjny nie miał dostępu do SMS_CONFIG. Lokalnie użyto Node 24, projekt funkcji wskazuje Node 22. Nie sprawdzano produkcji ani rzeczywistych doręczeń. Kod aplikacji pozostał bez zmian.
