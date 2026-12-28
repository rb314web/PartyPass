# PartyPass — starsze zaproszenia i obsługa wejścia

28 grudnia 2026 · lokalny stan roboczy na bazie aa0b771 · Node.js 22.24.0

Wszystkie cztery ustalenia dotyczą starszych lub niepełnych dokumentów. Testy na danych syntetycznych potwierdzają skutki. Liczba takich dokumentów na produkcji pozostaje nieznana.

## Stan po naprawach

Cztery problemy odtworzone w audycie naprawiono lokalnie. Brak jednej daty obsługuje [odczyt listy](src/services/firebase/eventGuestService.ts). Jeśli brakuje obu, panel sygnalizuje to przy wpisie, a pole daty w CSV pozostaje puste.

[Powiązanie starszego wpisu](functions/src/legacyLinks.ts) jest utrwalane przy zmianie lub usuwaniu pary, zmianie adresata i odłączaniu kontaktu. Wpis pozostaje w bazie. Do rozpoznawania używane są [wspólne kryteria](functions/src/legacyInvitations.ts#L65), w tym zgodność imienia, nazwiska i różnica czasu poniżej pięciu sekund. Wpisy z własnymi danymi kontaktowymi, zapisaną odpowiedzią lub wejściem są pomijane przy dopasowaniu. W razie kilku dopasowań wpisy pozostają widoczne z ostrzeżeniem. Porównanie starszych wpisów wymaga odczytu listy wydarzenia. Nie wykonano migracji istniejących danych. Osierocone wpisy po wcześniejszych zmianach wymagają sprawdzenia.

Jeśli z pary przychodzi jedna niezidentyfikowana osoba, [formularz](src/pages/RSVP/RSVP.tsx) wymaga wyboru przed potwierdzeniem. Ręczna zmiana między „Potwierdził” i „Może” zachowuje jedną osobę, bez przypisywania nazwiska i diety. Panel, historia kontaktu, backend i [reguły wejścia](firestore.rules#L42) rozpoznają starszą parę z samymi danymi partnera. Jawny limit jednego miejsca ma pierwszeństwo.

Ponowiono sześć prób usług z audytu na emulatorze. Wszystkie przeszły. Po wymianie partnera zarówno panel, jak i baza pokazały 2 miejsca, a po usunięciu zaproszenia 0. Zapis 2/2 powiódł się. [Test Chromium](e2e/rsvp.spec.ts#L21) potwierdził, że po edycji notatki trzeba wybrać uczestnika i do serwera trafia tylko wskazany identyfikator. Instrukcje operacyjne zawierają punkty 21–23 [dokumentacji wdrożenia](WDROZENIE_NAPRAW.md).

**Weryfikacja lokalna po naprawach obejmowała 381 zaliczonych testów projektu.** Przeszło 69 testów backendu, 272 testy Vitest, 29 publicznych scenariuszy Chromium i 11 scenariuszy z emulatorami Firebase. Poza tym zestawem przeprowadzono opisane wyżej próby usług. Przeszły TypeScript, ESLint, kompilacje funkcji i Vite oraz git diff --check. Frontend używał konfiguracji demonstracyjnej Firebase. Nie wdrażano zmian produkcyjnych.

## Ustalenia audytu sprzed napraw

## P1 — jeden brak daty blokuje całą listę

Do wydarzenia z poprawnym zaproszeniem dodałem dawny wpis partnera z invitedAt, bez createdAt. Pobranie listy zakończyło się błędem odczytu toDate. [Mapowanie](src/services/firebase/eventGuestService.ts#L84) zakłada obecność obu dat, a [filtrowanie dodatkowych dokumentów](src/services/firebase/eventGuestService.ts#L270) następuje dopiero po mapowaniu. Ten sam odczyt zasila stanowisko wejścia.

Zalecam wykorzystać dostępną datę, gdy brakuje drugiej. Przy braku obu dat odizolować wadliwy rekord i pokazać ostrzeżenie bez blokowania pozostałych osób. Sprawdzić również usunięcie gościa z niepełnym wpisem.

## P1 — dawny wpis partnera wraca po zmianie lub usunięciu pary

Odtworzyłem model z parą Ala i Jan oraz oddzielnym wpisem Jana z tą samą datą zaproszenia. Początkowo panel liczył dwa miejsca. Po wymianie Jana na Adama panel liczył trzy miejsca, a dokument wydarzenia dwa. W osobnej próbie po usunięciu zaproszenia panel pokazywał Jana i jedno miejsce, choć licznik wydarzenia wynosił zero.

[Filtr](src/utils/partyInvitationUtils.ts#L388) rozpoznaje wpis po aktualnym nazwisku, imieniu i zbliżonym czasie. [Zmiana składu i usunięcie](functions/src/events.ts#L327) nie utrwalają związku z dodatkowym wpisem. Po zmianie znika podstawa do ukrycia go.

Zalecam przypisać potwierdzonym wpisom trwałe powiązanie z zaproszeniem i stosować je także przy kopiowaniu wydarzenia. Nie usuwać automatycznie danych wyłącznie na podstawie nazwiska i czasu. Niejednoznaczne dopasowania wymagają sprawdzenia.

## P1 — edycja notatki może zmienić frekwencję z 1/2 na 2/2

Dla zaakceptowanej pary z attendingCount równym 1, bez attendingMemberIds, [formularz RSVP](src/pages/RSVP/RSVP.tsx#L220) zaznaczył obie osoby. W Chromium po zmianie wyłącznie notatki przechwycone żądanie zawierało oba identyfikatory. W osobnej próbie w emulatorze [ręczna zmiana na „Może”](src/services/firebase/eventGuestService.ts#L343) przypisała pojedyncze miejsce pierwszej osobie bez informacji, kto potwierdził udział.

Zalecam wymagać jawnego wskazania osoby przy niejednoznacznym składzie. Przy zmianie samego statusu zachować liczbę oraz brak rozstrzygnięcia do czasu wyboru. Sprawdzić licznik, dietę i treść powiadomienia.

## P2 — para z samym plusOneDetails ma różną liczbę miejsc w różnych widokach

Usunąłem z testowej pary invitedSeatCount, partyMembers oraz plusOneType, pozostawiając dane drugiej osoby. Podgląd RSVP i zbiorcze liczenie dokumentów zwróciły dwa miejsca. Panel wydarzenia i historia kontaktu zwróciły jedno. Bezpośrednia próba zapisania dwóch wejść przez usługę stanowiska zakończyła się permission-denied w emulatorze.

[Mapowanie panelu](src/services/firebase/eventGuestService.ts#L105) zastępuje brak typu wartością none, [historia](src/services/firebase/eventGuestService.ts#L485) domyślnie przyjmuje jedno miejsce, a [reguły Firestore](firestore.rules#L50) nie uwzględniają tego wariantu. [Backend](functions/src/invitationCounts.ts#L8) uwzględnia imię lub nazwisko partnera.

Zalecam ujednolicić rozpoznawanie miejsc w widokach i regułach oraz zachować pierwszeństwo jawnego limitu jednego miejsca. Przetestować 1/2, 2/2 i odrzucenie 3/2.

## Weryfikacja

Przeszły 63 testy funkcji, 7 standardowych scenariuszy RSVP w Chromium, kompilacja funkcji i git diff --check. Dodatkowa próba potwierdziła odrzucenie przestarzałych zmian statusu po nowej odpowiedzi i zmianie składu oraz brak zwiększenia wersji po wyborze identycznego statusu.

Pięć dodatkowych prób usług na emulatorze i jedna próba formularza ujawniły powyższe rozbieżności. Uruchomiono je poza repozytorium po poprawieniu konfiguracji tymczasowego testu. Chromium korzystał z lokalnej kompilacji demonstracyjnej i atrap wywołań. Nie zmieniano kodu aplikacji ani danych produkcyjnych.
