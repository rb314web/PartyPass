# PartyPass — audyt przekrojowy z 26 grudnia 2026

Wersja `39c915c`. Rekomenduję wstrzymać rozszerzenie wdrożenia do sprawdzenia konfiguracji Storage i rozwiązania problemów z obecnością, czasem wydarzeń i wysyłką. Wyniki dotyczą lokalnej kopii. P1 oznacza duży wpływ na organizatora lub gotowość wydania, P2 oznacza istotną poprawę jakości. Nie stwierdziłem utraty danych produkcyjnych.

## Co sprawdzono

| Próba | Wynik | Zakres |
|---|---|---|
| npm run build, kompilacja functions, ESLint | OK | Lokalny build Vite z identyfikatorami demo, Node 24.21.0. CI i Functions wskazują Node 22 |
| Vitest z coverage i 4 procesami | 236/236, 61 plików | Linie i instrukcje 19,04%, funkcje 57,06%, gałęzie 73,12% według raportu V8. Wyniki nie obejmują testów E2E |
| node --test functions/*.test.cjs | 20/20 | Firestore na 127.0.0.1:8189, reguły z repozytorium. Kontakty, limity, współbieżność, płatności, usuwanie konta, RSVP, przypomnienia, atrapy dostawców |
| Playwright na buildzie | 23/23 | Chromium, formularze logowania i rejestracji, oferta PL/EN, zgody, walidacja kontaktu, RSVP z atrapą API |
| npm run test:rsvp | 6/6 | Projekt demo-partypass, Auth, Functions, Firestore, Storage. Organizator, pierwsze kroki, limit wydarzeń, gość z osobą towarzyszącą, usuwanie konta, symulowane płatności |
| Dodatkowa próba zmiany zaproszenia | **Błąd 2/1** | Izolowany emulator, szczegóły poniżej |

Łącznie 285 zaliczonych testów w tych przebiegach. W poprzednim przebiegu równoległym zawiódł [test ustawień](src/components/dashboard/Settings/Settings.test.tsx#L39). Osobno i przy czterech procesach przechodził. Brak dowodu na konkretną przyczynę. Powtórzyć na Node 22 i zapisać stan DOM przy błędzie.

## P1 — przed rozszerzeniem wdrożenia

### 1. Stan obecności po zmianie liczby miejsc

**Odtworzone na emulatorze.** Utworzyłem konto Starter i wydarzenie z możliwością przyjścia z osobą towarzyszącą. Dodałem kontakt, wystawiłem zaproszenie na dwa miejsca i ustawiłem w danych testowych checkedInCount na 2. Wywołałem eventCommand z akcją changeParty i typem individual. Wynik w Firestore to individual, checkedInCount 2, invitedSeatCount 1. Stan wejścia przygotowałem bezpośrednio w bazie, bez użycia kamery.

[Zmiana zaproszenia](functions/src/events.ts#L359) koryguje attendingCount i uczestników, ale pomija checkedInCount. [Zapis obecności](src/components/dashboard/Events/EventDetails/arrivalService.ts#L62) pilnuje limitu tylko w chwili odprawy. [Panel](src/components/dashboard/Events/EventDetails/GuestCheckIn.tsx#L113) sumuje te pola osobno. [Eksport CSV](src/components/dashboard/Events/EventDetails/EventDetails.tsx#L495) odczytuje ponownie zapisaną wartość.

Zablokować w transakcji zmniejszenie liczby miejsc poniżej faktycznej obecności. Dać obsłudze możliwość jawnej korekty wejść. Sprawdzić kolejności odprawa → edycja i edycja → odprawa oraz równoległe operacje. W każdej ścieżce liczba obecnych ma mieścić się w zakresie od zera do liczby miejsc. Zachować historię rozbieżności do ręcznej weryfikacji.

### 2. Edycja opisu może zmienić godzinę w zaproszeniach

**Analiza kodu.** [Edycja](src/components/dashboard/Events/EditEvent/EditEvent.tsx#L235) odczytuje czas w lokalnej strefie urządzenia i [zawsze odsyła datę](src/components/dashboard/Events/EditEvent/EditEvent.tsx#L358). [Serwis](src/services/firebase/eventService.ts#L257) wtedy zastępuje timeZone strefą przeglądarki. [Wiadomości](functions/src/invitations.ts#L45) i [przypomnienia](functions/src/reminders.ts#L181) formatują godzinę według zapisanej strefy.

Przykład do testu na dwóch urządzeniach. Termin 15 stycznia 2027 o 18.00 w Warszawie odpowiada 12.00 w Nowym Jorku. Zapis samego opisu z Nowego Jorku może zachować moment UTC, lecz zmienić godzinę podawaną w mailu na 12.00. Zachować strefę wydarzenia i edytować czas w tej strefie. Sprawdzić też termin RSVP oraz zmianę czasu letniego.

### 3. Duża wysyłka może zakończyć się częściowym sukcesem bez podsumowania

**Obliczenie na podstawie kodu, bez rzeczywistych wysyłek.** [Serwer](functions/src/invitations.ts#L184) przyjmuje do 100 wiadomości na 300 sekund. [Pętla](functions/src/invitations.ts#L239) wysyła kolejno. Przy 100 poprawnych adresach 99 przerw po 1,2 s zabiera 118,8 s. Na jedną wiadomość z odczytami, dostawcą i zapisami zostaje średnio 1,812 s. Przy 2 s na pozycję potrzeba co najmniej 318,8 s. [Klient](src/services/firebase/invitationService.ts#L94) oczekuje jednego wyniku. Ponowienie całej grupy może powtórzyć dostarczone wiadomości.

Zapisywać postęp według identyfikatora wysyłki i odbiorcy, obsługiwać krótsze partie oraz rozróżniać wynik nieznany od błędu. Testować z atrapą 100 odbiorców i opóźnieniem 2 s, przerwaniem pracy i wznowieniem. Nie wysyłać drugi raz pozycji przyjętych przez dostawcę.

### 4. Nie można potwierdzić reguł Storage na podstawie repozytorium

**Potwierdzone lokalnie.** [firebase.json](firebase.json#L1) podaje port emulatora Storage. Nie wskazuje wersjonowanego pliku reguł Storage. Emulator zgłosił użycie domyślnej otwartej konfiguracji demo. Test usuwania konta potwierdza sprzątanie plików. Nie rozstrzyga, jakie uprawnienia obowiązują na produkcji.

Porównać konfigurację środowiska testowego i produkcji z zamierzoną polityką, zapisać ją w repozytorium, podłączyć do emulatora i CI. Testować dozwolone działania właściciela, odmowę dla pozostałych kont i zasady udostępniania okładki zaproszonym. Nie publikować domyślnej konfiguracji demo.

### 5. Migracja konfiguracji e-mail przed końcem marca 2027

[Firebase zapowiada, że po marcu 2027 nowe wdrożenia z functions.config() będą odrzucane](https://firebase.google.com/docs/functions/config-env). Projekt nadal używa tej metody w [zaproszeniach](functions/src/invitations.ts#L214), [kliencie EmailJS](functions/src/emailjsClient.ts#L16) i [index.ts](functions/src/index.ts#L46). Ryzyko dotyczy następnych wdrożeń. Nie potwierdzono awarii działających funkcji.

Przenieść zwykłe parametry i sekrety do odpowiednich mechanizmów konfiguracji Functions. Zaktualizować instrukcje, komunikaty błędów oraz testy. Sprawdzić wdrożenie testowe i wszystkie rodzaje wiadomości z kontrolowanym odbiorcą.

## P2 — jakość działania i utrzymanie

| Obszar | Dowód i wpływ | Zmiana i kryterium odbioru |
|---|---|---|
| Lista na wejściu | [Subskrypcja](src/components/dashboard/Events/EventDetails/arrivalService.ts#L17) aktualizuje tylko mapę liczników. [Panel](src/components/dashboard/Events/EventDetails/GuestCheckIn.tsx#L113) filtruje wcześniej pobrane osoby. Nowej osoby dodanej na drugim stanowisku może brakować mimo aktualizacji liczników | Synchronizować skład listy i RSVP. Sprawdzić dodanie i skan na dwóch urządzeniach bez przeładowania |
| Nawigacja w panelu | [EventDetails](src/components/dashboard/Events/EventDetails/EventDetails.tsx#L130) zapisuje wynik dwóch odczytów bez kontroli aktualnego id. Opóźniony wynik A może zastąpić B przy ponownym użyciu komponentu | Powiązać wynik z bieżącym id. Test przejścia A → B z odpowiedzią A na końcu |
| Wydajność list | [getEventGuests](src/services/firebase/eventGuestService.ts#L195) pobiera całą listę i równolegle wszystkie partie kontaktów po 10. Dla 500 unikalnych kontaktów to 51 zapytań przed wyświetleniem danych | Zmierzyć 50, 500 i 2000 rekordów. Ograniczyć współbieżność, pobierać dane partiami, zachować pełny eksport |
| Cykl życia zdjęć | [Tworzenie](src/services/firebase/eventService.ts#L164) przesyła zdjęcie przed zapisem wydarzenia. [Edycja](src/services/firebase/eventService.ts#L308) tworzy nowy plik. [Usunięcie](src/services/firebase/eventService.ts#L391) obejmuje bieżący URL. Poprzednie pliki mogą zostać do usunięcia konta | Sprzątać niepowiązane pliki po potwierdzeniu wyniku operacji. Sprawdzić wymianę zdjęcia i odrzucony zapis |
| Język | [Profil](src/components/dashboard/Settings/ProfileSettings/ProfileSettings.tsx#L286) oferuje PL, EN, DE, FR. [Przełącznik](src/hooks/useLanguage.tsx#L90) zapisuje osobne ustawienie wyglądu. Dostępne słowniki PL i EN | Rozdzielić język korespondencji od interfejsu albo ujednolicić ustawienia i sprawdzić ponowne logowanie |
| Konfiguracja klienta | [Vite](vite.config.ts#L16) przekazuje do definicji process.env szerokie grupy REACT_APP_ i VITE_. Sam zapis nie dowodzi ujawnienia sekretów | Jawna lista parametrów publicznych, test buildu ze sztuczną zmienną kontrolną |
| Wydanie | [CI](.github/workflows/ci-cd.yml#L178) warunkuje przygotowanie i wysłanie artefaktu identyfikatorem projektu. Brak wartości może pominąć oba kroki | Wymagać artefaktu dla oczekiwanego wydania lub jawnie oznaczać pominięcie |
| Płatności | [Wygaśnięcie](functions/src/billing.ts#L227) uruchamia się co 15 minut, [limity](functions/src/events.ts#L113) korzystają z planType. Po paidUntil możliwe opóźnienie powrotu do Starter | Ustalić dopuszczalne opóźnienie. Zweryfikować granicę ważności i zachowanie przy opóźnieniu harmonogramu |

## UX, SEO i pomiary

Lighthouse, jeden pomiar lokalny strony głównej z buildem demo i domyślną symulacją mobilną. Wydajność **82**, dostępność **100**, dobre praktyki **100**, SEO **100**. Przekroczono minima w [konfiguracji CI](lighthouserc.cjs#L15). FCP 2,8 s, LCP 3,5 s, TBT 240 ms, CLS 0,048. Lighthouse oszacował potencjalną oszczędność 300 ms dla blokującego CSS. Wynik laboratoryjny nie opisuje rozkładu czasów u klientów.

Na zrzutach 360 × 800 w języku angielskim oba główne przyciski pozostają widoczne. Baner zgody zasłania większość przykładu zaproszenia. W pierwszym pomiarze LCP był tekst zgody. Po wybraniu tylko niezbędnych cookies i odświeżeniu obserwator wskazał obraz. Mierzyć oba warianty osobno. W pierwszej kolejności wydzielić CSS pierwszego widoku i powtórzyć pomiar co najmniej trzy razy. Nie opóźniać informacji o zgodzie.

**SEO potwierdzone w Chromium.** Bezpośrednie wejścia na /login, /register, /terms i /privacy pokazały angielskie nagłówki, polski tytuł strony głównej i canonical prowadzący do /. Wariant /?lang=en również wskazał canonical na /. [Szablon](index.html#L77) i [hook strony głównej](src/hooks/useLandingSeo.ts#L23) nie zapewniają niezależnych metadanych dla tras z [mapy witryny](public/sitemap.xml). Ustalić strony przeznaczone do indeksowania, zapewnić im własne tytuły i spójne adresy kanoniczne, sprawdzić bezpośrednie wejścia i nawigację SPA.

## Ocena poprzednich poprawek i granice audytu

Testy potwierdziły obsługę domyślnych zgód RSVP, osobną dostępność SMS oraz lokalną obsługę powiadomień o płatnościach. [Mapowanie płatności](src/services/autopayService.ts#L24) i [strona powrotu](src/pages/PaymentReturn/PaymentReturn.tsx#L55) obsługują stan review. Warto utrzymać te testy przy migracji konfiguracji.

Testy przeprowadzono w izolowanym projekcie demo. Java 25 wymagała tymczasowej kopii środowiska z poprawionymi ścieżkami do systemowej konfiguracji i stref czasowych. Nie zmieniano systemowej Javy. Nie wykonywano rzeczywistych płatności, wysyłek do gości, wdrożeń, sprawdzenia produkcyjnych polityk ani pełnego przeglądu zależności. Nie testowano fizycznej kamery, Safari, Firefoksa, czytników ekranu ani każdego widoku dashboardu na urządzeniach. Wynik Lighthouse nie stanowi potwierdzenia zgodności całego produktu z WCAG.

## Kolejność prac

1. Dodać regresję 2/1 i poprawić transakcję. Utrwalić konfigurację Storage oraz testy dostępu.
2. Zachować strefę wydarzenia. Dodać testy przeglądarkowe w dwóch strefach i test obsługi dwóch stanowisk.
3. Rozdzielić wysyłkę na wznawialne partie, przenieść konfigurację Functions i sprawdzić wdrożenie testowe.
4. Powtórzyć testy na Node 22, dodać testy obecności i priorytetowych ścieżek z niskim pokryciem. GuestCheckIn.tsx i arrivalService.ts miały po 0% pokrycia linii w Vitest.
5. Uzupełnić metadane, zmierzyć duże listy i oba warianty strony głównej, następnie zweryfikować pozostałe punkty P2.
