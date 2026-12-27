# PartyPass — ponowna analiza RSVP po poprawkach

27 grudnia 2026 · lokalny stan na bazie `39c915c` · Node.js 22.24.0

## Stan po poprawkach

W kodzie PartyPass wprowadzono poprawki dla wszystkich pięciu ustaleń. Poniżej opisano zachowanie po zmianach. Dalsza część zachowuje wyniki pierwotnych prób.

| Obszar | Zachowanie po poprawce |
|---|---|
| Główny kontakt | [Zmiana danych](functions/src/contacts.ts#L313) synchronizuje nazwę i wersję. Zmiana adresu e-mail unieważnia stare linki i kody QR. Przy równoczesnej zmianie imienia lub nazwiska panel wymaga decyzji o zachowaniu tożsamości. |
| Konflikt w edytorze | [Serwer](functions/src/events.ts#L365) porównuje wersje składu i odpowiedzi. Stare okno nie nadpisze zmiany uczestnika lub jego diety. Panel pobiera aktualne dane po konflikcie. |
| Dieta w powiadomieniach | [Wspólne zestawienie](functions/src/invitationDiet.ts) pokazuje uwagi ogólne oraz diety wybranych osób w powiadomieniu, liście gości i historii kontaktu. |
| Ukryte pola | Formularz usuwa roboczą zmianę po odznaczeniu osoby. [Funkcja RSVP](functions/src/rsvp.ts#L549) również pomija zmiany pól osób spoza odpowiedzi. |
| Zapis bez zmian | [Porównanie przed zapisem](functions/src/events.ts#L422) pozostawia wersję i czas modyfikacji zaproszenia bez zmian. |

Przy wymianie adresata aktywna odpowiedź wraca do statusu „Oczekuje”. W przypadku wydarzeń zakończonych, odwołanych, po terminie lub z odnotowanym wejściem poprzedni uczestnik zostaje zachowany oddzielnie. Przy korekcie tej samej osoby odpowiedź zostaje zachowana. W obu przypadkach po zmianie e-maila potrzebny jest nowy link. Szczegóły zawierają punkty 13–15 [instrukcji wdrożenia](WDROZENIE_NAPRAW.md).

**Weryfikacja po zmianach na Node.js 22.24.0 zakończyła się wynikiem 337/337.** Przeszły 263 testy Vitest, 39 testów funkcji, 25 publicznych scenariuszy Chromium i 10 scenariuszy integracyjnych Firebase. Pokrycie linii w Vitest wyniosło 21,52%. ESLint, TypeScript, kompilacje i `git diff --check` przeszły poprawnie. Wysyłki sprawdzono na atrapach EmailJS i Twilio. Nie było wdrożenia ani migracji danych produkcyjnych.

## Ustalenia sprzed poprawek

**Pierwotna rekomendacja obejmowała wstrzymanie wydania do usunięcia dwóch błędów P1.** Ochrona formularza gościa po podmianie partnera działa w scenariuszu z poprzedniego raportu. Pozostały dwie ścieżki, w których zapis może dotyczyć innej osoby lub cofnąć nowszą odpowiedź.

## P1. Po edycji kontaktu zaproszenie i powiadomienie wskazują różne osoby

W zaproszeniu dla Ali i Jana zmieniłem przez `contactCommand` imię i adres e-mail głównego kontaktu na dane Ewy. Przed zmianą i po niej `partyVersion` wynosiło 0. Ponowny odczyt zwrócił Ewę w `guest.firstName` oraz Alę w `partyMembers[0]`. Stary formularz z wyborem pierwszej osoby został przyjęty. Licznik wzrósł do 1, a do atrapy EmailJS trafiło „Ewa Test”. Rozbieżność występuje także przy zwykłej korekcie nazwiska. Przypisanie odpowiedzi innej osobie wymaga zastąpienia danych kontaktu.

[Edycja kontaktu](functions/src/contacts.ts#L270) nie zmienia składu powiązanych zaproszeń. [Podgląd](functions/src/rsvp.ts#L803) łączy bieżący kontakt z kopią listy osób. [Formularz](src/pages/RSVP/RSVPPartyAttendance.tsx#L36) wyświetla kopię, a [powiadomienie](functions/src/rsvp.ts#L316) używa bieżącego kontaktu.

**Kryterium naprawy.** Wprowadzić spójne dane głównego gościa oraz kontrolę wersji kontaktu w transakcji RSVP. Odróżnić korektę danych od wymiany adresata. Przy wymianie unieważnić stary link. Otwarty formularz nie może zmienić liczników ani wysłać wiadomości na podstawie nieaktualnych danych.

## P1. Starszy edytor organizatora cofa zmianę partnera i potwierdzenie gościa

Dwa okna zaczynają z Janem. W pierwszym organizator wpisuje Piotra. Piotr potwierdza udział jako jedyny uczestnik pary. Zapis danych Jana ze starszego okna przeszedł bez ostrzeżenia. Wersja wzrosła z 1 do 2, wrócił Jan, status zmienił się na „Oczekuje”, a liczba potwierdzeń spadła z 1 do 0.

[Panel](src/components/dashboard/Events/EventDetails/EventDetails.tsx#L418) przechowuje dane z chwili otwarcia. [Wywołanie zmiany](src/services/firebase/eventGuestService.ts#L405) nie przekazuje oczekiwanej wersji. [Serwer](functions/src/events.ts#L408) interpretuje poprzednie dane jako kolejną wymianę partnera.

**Kryterium naprawy.** Porównać w transakcji wersję odczytaną przy otwarciu edytora. Uwzględnić też zmiany diety przez gościa, po których sama wersja składu pozostaje taka sama. Po konflikcie pokazać aktualne dane do ponownego zatwierdzenia. W tej próbie Piotr i jego potwierdzenie muszą pozostać bez zmian.

## P2. Dieta głównego uczestnika znika z powiadomienia i zestawienia

Przy wyborze tylko Ali zapisałem „bez mleka” przy jej nazwisku i pozostawiłem ogólne pole puste. Po odczycie wartość była w `partyMembers[0].dietaryRestrictions`. Ogólne pole było puste, a żaden parametr wiadomości EmailJS nie zawierał „bez mleka”. [Zestawienie kontaktu](src/services/firebase/eventGuestService.ts#L445) pobiera wyłącznie ogólną wartość. Ten ostatni wniosek wynika z kodu.

[Formularz](src/pages/RSVP/RSVP.tsx#L747) pokazuje dla pary osobne pola przy uczestnikach i [pole ogólne](src/pages/RSVP/RSVP.tsx#L825). [Wysyłka](functions/src/rsvp.ts#L732) przekazuje ogólną dietę i osobno dane partnera. Trzeba prezentować ograniczenia przy każdej wybranej osobie w powiadomieniu i panelu, także po wyczyszczeniu pola.

## P2. Ukryte pole diety nadal bierze udział w zapisie

Po wpisaniu diety Jana i odznaczeniu go formularz usuwa widoczne pole. [Obsługa wyboru](src/pages/RSVP/RSVP.tsx#L587) pozostawia tekst w pamięci, [wysyłka](src/pages/RSVP/RSVP.tsx#L283) przekazuje całą mapę, a [serwer](functions/src/rsvp.ts#L603) zapisuje ją także dla nieobecnych. W próbie na emulatorze potwierdziłem wyłącznie Alę. Nowa dieta Jana trafiła również do `plusOneDetails`.

**Kryterium naprawy.** Przesyłać i stosować jedynie zmiany przypisane do zaznaczonych osób. Poprzednio zapisane dane odznaczonego uczestnika powinny pozostać niezmienione.

## P3. Zapis niezmienionego składu unieważnia otwarte RSVP

Zapis Jana z tymi samymi danymi pozostawił identyczne `partyMembers`, ale [podniósł wersję](functions/src/events.ts#L466) z 0 do 1. Gość otrzymał `party-changed` mimo braku zmiany. Przy identycznym składzie, typie zaproszenia i danych nie wykonywać aktualizacji. Sprawdzić, czy wcześniej otwarty formularz daje się wtedy wysłać.

## Weryfikacja

Ponownie skompilowałem Functions. Na lokalnym Firestore przeszły 33 standardowe testy funkcji. Dodatkowo wykonałem sześć prób diagnostycznych na fikcyjnych danych. Rejestrowały skutki operacji, więc ich zakończenie nie oznacza poprawności działania. Wszystkie opisane wyniki pochodzą z tych prób lub z oznaczonej inspekcji kodu. W próbie równoczesnej edycji diety przez organizatora i gościa starszy zapis organizatora zastąpił „nowa” wartością „stara” mimo zachowania statusu potwierdzonego.

W osobnej próbie Chromium na emulatorach Firebase otworzyłem edytor z dietą Jana „bez mleka”. Gość wpisał „bez jajek”, odznaczył Jana i potwierdził tylko Alę. W bazie widniało „bez jajek”. Zapis otwartego wcześniej edytora przywrócił „bez mleka”. W obu odczytach lista obecnych zawierała wyłącznie Alę.

`git diff --check` nie wykazał błędów. [Poprzedni wynik 329/329](REANALIZA_RSVP_2026-12-27.md) pochodzi z wcześniejszej weryfikacji. W tej analizie nie powtarzałem całego zestawu klienta. Nie zmieniałem kodu aplikacji, nie wykonywałem rzeczywistych wysyłek ani wdrożenia.
