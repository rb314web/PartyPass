# PartyPass — zmiana adresata po poprawkach RSVP

27 grudnia 2026 · lokalny stan na bazie `39c915c` · Node.js 22.24.0

## Stan po poprawkach z 28 grudnia

Wprowadzono poprawki dla pięciu ustaleń oraz dodatkowej obserwacji z panelu wejścia.

- Przy każdej zmianie e-maila [edytor](src/components/dashboard/Contacts/EditContactModal/EditContactModal.tsx) wymaga decyzji o tożsamości. [Serwer](functions/src/contacts.ts#L275) odrzuca zmianę bez decyzji. Przy wymianie odczytuje telefon, notatki, tagi i dietę wyłącznie z danych przeznaczonych dla nowego adresata.
- [Nowe zaproszenie](functions/src/contacts.ts#L426) otrzymuje własny identyfikator. Dotychczasowe linki są wycofywane. Historia i blokady SMS pozostają przy poprzednim zaproszeniu. Limit dzienny nadal obejmuje całe konto. Zwykła korekta zachowuje identyfikator i blokadę wysyłki.
- Osoby dopisane przez gości nie przechodzą na nowe zaproszenie. W parach utworzonych przez organizatora zachowanie drugiej osoby wymaga jawnego wyboru. Liczniki są przeliczane w transakcji.
- [Formularz i zapis RSVP](functions/src/rsvp.ts#L596) rozdzielają wspólne uwagi dietetyczne od diety kontaktu. Dla starszych odpowiedzi tekst zgodny z dietą głównego kontaktu jest traktowany jako informacja o tej osobie.
- [Stanowisko wejścia](src/components/dashboard/Events/EventDetails/arrivalService.ts) odświeża powiązany kontakt przy zmianie dokumentu lub wersji składu. Zapis ze starego widoku sprawdza aktualny dokument, wersję i licznik.

Szczegóły operacyjne zawierają punkty 13–18 [instrukcji wdrożenia](WDROZENIE_NAPRAW.md).

**Weryfikacja lokalna po naprawach obejmowała 343 zaliczone testy.** Na Node.js 22.24.0 przeszły 264 testy Vitest, 43 testy funkcji, 25 publicznych scenariuszy Chromium i 11 scenariuszy z emulatorami Firebase. W pierwszym przebiegu integracyjnym przeszło 10 scenariuszy. Po poprawieniu nazwy przycisku w teście [próba dwóch stanowisk](e2e/organizer.local.ts#L843) przeszła w osobnym przebiegu. Otwarta lista pokazała nowy adres i nazwisko, po czym zapis wejścia zmienił licznik na 1/1. Przeszły też TypeScript, ESLint, obie kompilacje i `git diff --check`. EmailJS oraz Twilio zastąpiono atrapami. Nie wykonano migracji ani wdrożenia.

## Ustalenia audytu sprzed poprawek

**W pierwotnej analizie zaleciłem wstrzymanie publikacji do zamknięcia trzech P1.** Usunięcie starych linków zadziałało. Problem dotyczy danych i historii, które nowa osoba dziedziczy po poprzedniej.

## P1. Nowy link może trafić na telefon poprzedniego gościa

W próbie zmieniłem Alę na Ewę, zmieniłem e-mail i przekazałem `samePerson: false`. Pozostałe pola miały wartości wstępnie wypełnione przez [edytor](src/components/dashboard/Contacts/EditContactModal/EditContactModal.tsx#L42). Kontakt Ewy zachował numer, notatkę, ograniczenia dietetyczne i tagi Ali. Stary link zwrócił null. Po utworzeniu nowego linku i zleceniu wysyłki do atrapy Twilio trafił SMS na numer Ali. Sama zmiana kontaktu nie wysyła SMS.

[Zapis](functions/src/contacts.ts#L365) resetuje odpowiedź, ale zachowuje przekazane dane kontaktowe. [Lista](src/services/firebase/newRSVPService.ts#L432) i [serwer SMS](functions/src/sms.ts#L131) korzystają z tego samego odziedziczonego numeru, więc sprawdzenie zgodności przechodzi.

**Warunek odbioru.** Przy wyborze nowej osoby wyczyścić pola osobiste w formularzu i wymagać jawnego wprowadzenia telefonu. Serwer powinien zablokować odziedziczony numer do jego potwierdzenia. Bez potwierdzenia zero wywołań dostawcy i zero zużycia limitu. Sprawdzić również korektę tej samej osoby.

## P1. Nowe zaproszenie ujawnia osobę towarzyszącą poprzedniego gościa

Ala miała jedno miejsce. W RSVP dopisała Jana z dietą „bez mleka”. Po wymianie Ali na Ewę nowy link pokazał status „Oczekuje” i puste uwagi, ale nadal dwa miejsca oraz imię, nazwisko i dietę Jana. Potwierdziłem to w obu polach zwróconych przez `readInvitation`.

[Zmiana kontaktu](functions/src/contacts.ts#L381) zastępuje tylko pierwszy element listy i zachowuje `plusOneDetails`. [Podgląd](functions/src/rsvp.ts#L768) przekazuje listę nowemu gościowi.

**Warunek odbioru.** Usunąć dane osoby dopisanej przez poprzedniego gościa. Dla pary wskazanej przez organizatora wymagać decyzji o zachowaniu drugiej osoby. Sprawdzić odczyt nowego linku i zgodność liczników miejsc po obu decyzjach.

## P1. Dwie kolejne edycje pozwalają przenieść cudzą odpowiedź

Ala potwierdziła jedno miejsce i zapisała dietę oraz uwagę. Najpierw zmieniłem imię na Ewa, następnie w osobnym zapisie adres e-mail. Nowy link Ewy zwrócił potwierdzenie, dietę i uwagę Ali. Licznik potwierdzonych pozostał równy 1.

[Formularz](src/components/dashboard/Contacts/EditContactModal/EditContactModal.tsx#L160) i [funkcja](functions/src/contacts.ts#L365) rozpoznają wymianę tylko przy jednoczesnej zmianie imienia lub nazwiska i adresu. Ten warunek nie obejmuje także osób o identycznych imionach i nazwiskach.

**Warunek odbioru.** Oddzielić operację zmiany osoby od korekty danych. Przy zmianie adresu powiązanego z zaproszeniem wymagać jawnej decyzji o zachowaniu odpowiedzi również wtedy, gdy imię i nazwisko nie uległy zmianie. Testować obie kolejności zmian i osoby o tych samych danych.

## P2. Wiadomość o udziale Jana zawiera także dietę nieobecnej Ali

Po przypisaniu ograniczenia „tylko Ala” w kontakcie wysłałem RSVP z zaznaczonym wyłącznie Janem i domyślną wartością pola ogólnego. Atrapa EmailJS otrzymała nazwisko Jana oraz tekst „tylko Ala · Jan Test — stara”. Serwer poprawnie odrzuca ukryte pola członków pary, ale [podgląd](functions/src/rsvp.ts#L781) kopiuje dietę kontaktu do pola ogólnego, a [zestawienie](functions/src/invitationDiet.ts#L15) zawsze je uwzględnia.

**Warunek odbioru.** Rozdzielić domyślną dietę kontaktu od uwag całej grupy. Po odznaczeniu Ali tylko jawne uwagi grupowe i dieta Jana powinny trafić do wiadomości oraz panelu.

## P2. Poprzedni SMS blokuje nowego adresata do końca dnia UTC

Pierwszy SMS został przyjęty przez atrapę. Następnie wymieniłem adresata, podałem inny telefon i utworzyłem nowy link. Druga próba została pominięta z komunikatem o wcześniejszej wysyłce. [Klucz dziennej rezerwacji](functions/src/sms.ts#L107) zawiera identyfikator dokumentu gościa, który nie zmienia się przy wymianie osoby.

**Warunek odbioru.** Powiązać rezerwację z konkretnym adresatem. Zachować blokadę duplikatów i niepewnych prób dla tej samej osoby oraz wspólny limit konta. Zwykła edycja danych nie powinna zerować blokady.

## Dodatkowa obserwacja z kodu do sprawdzenia na dwóch stanowiskach

[Lista wejściowa](src/components/dashboard/Events/EventDetails/arrivalService.ts#L26) przechowuje kontakty przez cały czas działania nasłuchu. [Usługa](src/services/firebase/eventGuestService.ts#L216) pomija wcześniej pobrane identyfikatory. Po wymianie osoby pod tym samym identyfikatorem panel może pokazać nowe nazwisko i poprzedni e-mail. [Zapis wejścia](src/components/dashboard/Events/EventDetails/arrivalService.ts#L94) porównuje licznik, ale nie wersję składu. Nie wliczam tej obserwacji do pięciu odtworzonych ustaleń.

## Zakres weryfikacji

Przeszło 39 standardowych testów funkcji, kompilacja Functions i `git diff --check`. Pięć dodatkowych prób diagnostycznych rejestrowało faktyczny wynik, w tym zachowania błędne. W próbie kontrolnej korekta nazwiska odświeżyła dane, wcześniejszy formularz otrzymał `party-changed`, a identyczny zapis składu zachował wersję 1.

Użyłem tymczasowego skryptu opartego na [testach RSVP](functions/party-rsvp.test.cjs), emulatora Firestore, fikcyjnych danych i atrap obu dostawców. Nowe linki powstały w emulatorze. Żądania odpowiadały polom przekazywanym przez klienta. Nie uruchamiałem w tej analizie przeglądarki ani pełnego zestawu frontendu. Nie badałem skali zjawiska na produkcji. Nie zmieniałem kodu aplikacji.
