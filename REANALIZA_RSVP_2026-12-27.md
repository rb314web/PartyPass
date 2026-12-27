# PartyPass — weryfikacja RSVP i wysyłek po poprawkach SMS

27 grudnia 2026 · lokalny stan projektu na bazie `39c915c` · 75 zmienionych lub nowych ścieżek przed dodaniem raportu

## Stan po naprawach

W kodzie PartyPass poprawiono sześć opisanych niżej problemów. Formularz sprawdza wersję składu, a serwer porównuje odpowiedzi w transakcji. Przy zmianie nazwiska lub imienia drugiej osoby organizator musi ponownie potwierdzić jej dietę, a zaproszenie wraca do statusu „Oczekuje”. Przy sprzecznych numerach system pomija wysyłkę SMS. Organizator może poprawić lub usunąć numer w szczegółach wydarzenia.

Końcowa weryfikacja lokalna na Node.js 22.24.0 zakończyła się wynikiem **329/329**. Przeszło 261 testów Vitest, 33 testy funkcji, 25 publicznych scenariuszy Chromium i 10 scenariuszy integracyjnych na emulatorach Firebase. Przeszły też ESLint, TypeScript, obie kompilacje i `git diff --check`. Pokrycie linii w Vitest wyniosło 20,91%. Ten pomiar nie obejmuje prób w Playwright.

[Test w dwóch oknach](e2e/organizer.local.ts) potwierdził, że po zastąpieniu Jana Piotrem wysłanie starego formularza pozostawiło dokument gościa i liczniki bez zmian. Po odświeżeniu gość potwierdził wyłącznie Piotra. Dieta Jana nie została przeniesiona. [Testy funkcji](functions/party-rsvp.test.cjs) obejmują też starsze zaproszenia bez identyfikatorów osób i usunięcie diety odziedziczonej z kontaktu.

Emulator Functions użył Node 22 i demonstracyjnego `SMS_CONFIG` z pustą listą aktywnych kont. Panel prawidłowo rozpoznał brak aktywacji SMS. Testy wysyłek korzystały z atrap EmailJS i Twilio. Nie przeprowadzono wdrożenia ani migracji danych produkcyjnych. [Instrukcja wdrożenia](WDROZENIE_NAPRAW.md#aktualizacja-obecności-wysyłki-i-storage) zawiera kolejność zmian oraz próby odbiorcze w punktach 10–12.

## Wyniki audytu sprzed napraw

**Rekomendacja wydaniowa.** Najpierw zabezpieczyć zapis odpowiedzi po zmianie składu zaproszenia. Na emulatorze osoba dopisana po otwarciu formularza została automatycznie uznana za obecną. Osobna próba wykazała przeniesienie informacji o diecie na zmienionego uczestnika. W następnej kolejności poprawić spójność listy gości, treść powiadomień i zgodność starszych danych.

## P1. Otwarty formularz RSVP może zapisać odpowiedź za inną osobę

Próby wykonano na osobnej instancji emulatora Firestore, używając funkcji tworzenia wydarzenia, zapraszania kontaktów, odczytu i zapisu RSVP oraz zmiany składu.

| Formularz widoczny dla gościa | Zmiana przed wysłaniem | Wynik po stronie serwera |
|---|---|---|
| Ewa, jedno miejsce, brak wcześniejszej odpowiedzi | Organizator dopisał Adama | Odpowiedź Ewy z `plusOne: false` potwierdziła Ewę i Adama. Licznik wzrósł do 2. |
| Ala i Jan, zaznaczony tylko Jan | Dane Jana zastąpiono danymi Piotra | Identyfikator pozostał ten sam. Potwierdzenie i dietę Jana zapisano Piotrowi. |
| Ala i Jan, zaznaczony tylko Jan | Organizator usunął drugą osobę | Serwer przyjął odpowiedź zawierającą nieaktualny identyfikator Jana i zapisał obecność Ali. |

[Formularz RSVP](src/pages/RSVP/RSVP.tsx#L262) wysyła identyfikatory wybranych osób tylko dla zaproszenia wieloosobowego. [Funkcja zapisująca](functions/src/rsvp.ts#L461) interpretuje odpowiedź według liczby miejsc w chwili zapisu. Dla pary brak identyfikatorów domyślnie oznacza wszystkie miejsca. Dla pojedynczego miejsca serwer ignoruje przekazaną listę. [Edycja partnera](functions/src/events.ts#L403) zachowuje identyfikator także przy zastąpieniu osoby.

**Naprawa i test odbiorczy.** Przekazać z podglądem wersję składu i porównać ją w transakcji zapisu. Przy zmianie poprosić gościa o ponowne sprawdzenie listy. Zastąpienie uczestnika powinno unieważnić jego poprzednią odpowiedź i dane przypisane do jego identyfikatora. We wszystkich trzech próbach przestarzały formularz powinien pozostawić stan po edycji organizatora bez zmian, bez dodatkowego e-maila.

## P2. Panel organizatora może rozłączyć licznik i nazwiska

- **Zmniejszenie zaproszenia.** Na emulatorze obecność potwierdził tylko Jan. Po zmianie składu na jedno miejsce [funkcja zmiany zaproszenia](functions/src/events.ts#L409) zachowała licznik 1 i wpisała Alę na listę potwierdzonych. Nie było kolejnej odpowiedzi gościa. Opcja [„Idzie sam”](src/components/dashboard/Events/EventDetails/EventDetails.tsx#L1032) nie wyjaśnia, że zmienia również wcześniej zapisaną odpowiedź. Należy uzyskać jawną decyzję organizatora lub przywrócić oczekiwanie na odpowiedź.
- **Ręczna zmiana statusu.** W próbie rzeczywistej [usługi klienta](src/services/firebase/eventGuestService.ts#L279) z atrapą transakcji wybrany był tylko Jan. Po przejściu na oczekujący licznik wynosił 0, ale identyfikator Jana pozostał. Po ponownym potwierdzeniu licznik gościa i wydarzenia wynosił 2, a lista nadal zawierała tylko Jana. [Widok osób](src/components/dashboard/Events/EventDetails/EventGuestPartyDisplay.tsx#L22) odczytuje tę listę w pierwszej kolejności.

**Naprawa i test odbiorczy.** W obu ścieżkach aktualizować status, identyfikatory i liczniki razem. Sprawdzić przejścia między potwierdzeniem częściowym, oczekiwaniem, odmową i ponownym potwierdzeniem. Liczba wybranych osób powinna odpowiadać licznikowi, a usunięcie uczestnika nie może przenosić jego odpowiedzi.

## P2. Powiadomienie organizatora wskazuje niewłaściwego uczestnika

Gdy obecność potwierdził wyłącznie Jan, w bazie był zaznaczony Jan, ale do atrapy EmailJS trafiła wiadomość o potwierdzeniu Ali. W oddzielnym przypadku gość dopisał Barbarę. W bazie widniały dwie osoby, natomiast pole `plusOne` w żądaniu do EmailJS pozostało puste.

[Powiadomienie](functions/src/rsvp.ts#L333) korzysta z kontaktu głównego i pola `plusOneType`, którego [formularz](src/pages/RSVP/RSVP.tsx#L266) nie wysyła. [Wpis aktywności](functions/src/rsvp.ts#L606) także odwołuje się do pierwszego uczestnika. Tworzyć opis ze składu zatwierdzonego w transakcji i odróżnić osobę odpowiadającą od uczestników. Przetestować wybór każdego z partnerów osobno, obojga oraz dopisanie osoby towarzyszącej.

## P2. Powtórzenie tej samej odpowiedzi wysyła drugi e-mail

Dwukrotne przekazanie identycznej odpowiedzi dla jednego tokenu dało dwa wywołania atrapy EmailJS i jeden wpis analityczny `guest_responded`. Liczba potwierdzonych miejsc pozostała prawidłowa. Dotyczy to powiadomień o RSVP kierowanych do organizatora. Testy blokady przypomnień dla gości nadal przechodzą.

[Ścieżka po zapisie](functions/src/rsvp.ts#L635) ponownie wywołuje powiadomienie, nawet gdy dane odpowiedzi są identyczne. Powiązać powiadomienie z konkretną zmianą odpowiedzi. Samo porównanie statusu nie wystarczy, bo przy statusie „potwierdzono” może zmienić się skład grupy. Sprawdzić powtórzenie po utracie potwierdzenia, dwa równoczesne zapisy oraz rzeczywistą zmianę członków grupy bez zmiany statusu.

## P2. Wyczyszczenie diety pokazuje inną wartość niż wysłana

W Chromium na skompilowanej aplikacji z atrapą funkcji wyczyściłem opis diety partnera. Po zmianie fokusu i tuż przed wysłaniem pole nadal wyświetlało poprzedni tekst. Żądanie zawierało pusty ciąg. [Kontrolka](src/pages/RSVP/RSVPPartyAttendance.tsx#L58) używa operatora `||`, który dla świadomie usuniętej wartości przywraca tekst początkowy.

Na emulatorze przy zmianie diety [zapis odpowiedzi](functions/src/rsvp.ts#L524) zmienił wartość w `partyMembers`, a w `plusOneDetails` zachował starszą. Zastosować `??` w polu i wybrać jedno źródło danych lub synchronizować oba zapisy. Sprawdzić edycję, wyczyszczenie i ponowne otwarcie formularza.

## P2. Starsze dane telefonu gościa bez kontaktu mogą wskazywać dwa numery

**Zakres jest ograniczony.** Trasa [starszego edytora](src/pages/Dashboard/Dashboard.tsx#L72) przekierowuje do kontaktów. Nie potwierdziłem, że obecny panel tworzy rozbieżność przez tę trasę. Dotyczy to istniejących niespójnych dokumentów oraz wywołań starej usługi. Nie badano liczby takich danych w produkcji.

[Dodawanie gościa](functions/src/events.ts#L312) zapisuje oba pola telefonu. [Starsza edycja](src/services/firebase/guestService.ts#L308) aktualizuje tylko `phoneNumber`. W teście usług z atrapą Firestore po zmianie numeru edytor zwrócił nowy numer, a [lista zaproszeń](src/services/firebase/eventGuestService.ts#L159) nadal zwracała poprzedni z `phone`.

Na emulatorze odtworzyłem wynik takiego zapisu. Po zmianie lub wyczyszczeniu wyłącznie `phoneNumber` atrapa Twilio dostała w obu przypadkach stary numer. Dla dokumentu zawierającego wyłącznie `phoneNumber` [serwer SMS](functions/src/sms.ts#L122) zgłosił brak telefonu. Kontrolna próba z aktualizacją obu pól i otwartym starym panelem poprawnie zatrzymała SMS.

**Naprawa i test odbiorczy.** Ujednolicić odczyt i zapis. Dla sprzecznych pól zatrzymać wysyłkę do potwierdzenia numeru. Obsłużyć starsze dokumenty z jednym polem. Zachować pierwszeństwo aktualnego kontaktu, jeżeli gość jest z nim powiązany. Przetestować również usunięcie telefonu.

## Weryfikacja standardowa

| Kontrola | Wynik |
|---|---:|
| Vitest z pokryciem, 65 plików | 257/257 |
| Funkcje, w tym testy SMS i przypomnień | 26/26 |
| RSVP i panel organizatora na emulatorach | 8/8 |
| Publiczne scenariusze Chromium | 24/24 |
| Razem | **315/315** |
| ESLint, TypeScript, kompilacje klienta i funkcji, git diff --check | poprawnie |

Pokrycie linii frontendu w Vitest wyniosło 20,51%. Dla zapisu postępu poczty wykonano 121 ze 122 linii. Dla RSVP.tsx, RSVPPartyAttendance.tsx oraz EventGuestPartyDisplay.tsx raport Vitest wykazał zero wykonanych linii. Osobne testy Playwright nie wchodzą do tego pomiaru.

Wszystkie dodatkowe próby przeprowadzono na fikcyjnych danych poza standardowym zestawem. Użyto Node 24, projekt funkcji deklaruje Node 22. Emulator integracyjny nie miał dostępu do SMS_CONFIG. Osobne testy SMS używały konfiguracji demonstracyjnej. EmailJS i Twilio zastąpiono atrapami. Nie wykonano wdrożenia ani realnych wysyłek. Zasady przechowywania historii po usunięciu wydarzenia pozostają osobną decyzją z [poprzedniego raportu](REANALIZA_PARTYPASS_2026-12-27.md).
