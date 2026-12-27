# PartyPass — ponowna analiza zmian składu zaproszenia

28 grudnia 2026 · lokalny emulator Firestore · Node.js 22.24.0

## Stan po naprawie

Naprawiono lokalnie wszystkie cztery zgłoszenia. [Zmiana składu](functions/src/events.ts#L416) blokuje usunięcie lub wymianę drugiej osoby przy dodatnim liczniku wejść. Organizator wybiera „Cofnij” w panelu wejścia i po edycji zaznacza obecnych ponownie. Przy zmianie liczby miejsc funkcja przenosi dietę głównej osoby między odpowiedzią indywidualną a profilem uczestnika, zachowując także celowo pustą wartość. [Zapis kontaktu](functions/src/contacts.ts#L484) zachowuje datę utworzenia. Jeśli daty już brakuje, przy kolejnym zapisie funkcja przyjmuje czas tego zapisu.

Przeszło 48 testów backendu na emulatorze Firestore, w tym [5 nowych testów regresji](functions/party-rsvp.test.cjs#L611), oraz 20 wybranych testów Vitest. Kompilacja funkcji i kontrola formatowania zakończyły się powodzeniem. Nie wykonywano migracji ani wdrożenia.

## Wyniki audytu przed naprawą

Zalecam wstrzymać publikację zmian składu do poprawienia obsługi wejść i diet. W obecnym zestawie przeszły 43 z 43 testów funkcji. Cztery dodatkowe próby na osobnych wydarzeniach odtworzyły poniższe błędy. Użyłem funkcji pomocniczej invite z [testów RSVP](functions/party-rsvp.test.cjs#L22) oraz atrap wysyłki. Dodatkowe próby uruchomiłem tymczasowo poza repozytorium.

## P1 — nowa osoba dziedziczy obecność

Na zaproszeniu dla pary zapisałem checkedInCount równe 2. Następnie organizator zamienił Jana na Adama przez changeParty. Po zapisie zaproszenie miało status pending, drugą osobą był Adam, a licznik nadal wynosił 2/2. [Kontrola liczby miejsc](functions/src/events.ts#L377) przepuszcza wymianę bez zmiany rozmiaru grupy. [Zapis](functions/src/events.ts#L481) zmienia identyfikator osoby i zachowuje poprzednią obecność.

Zalecam wymagać uzgodnienia obecności przed wymianą lub usunięciem osoby przy niezerowym liczniku. Przy 1/2 sam licznik nie określa, kto już wszedł. Test powinien objąć oba stany oraz równoczesny zapis z drugiego stanowiska.

## P1 — dieta osoby staje się uwagą dla całej pary

Gość pojedynczy potwierdził obecność z dietą „bez mleka”. Organizator dodał Jana przez changeParty. Ponowny odczyt RSVP zwrócił „bez mleka” w uwagach grupowych i puste pole diety pierwszej osoby. Przy odpowiedzi samego Jana jego zgłoszeniu może towarzyszyć ograniczenie żywieniowe Ali.

[Zmiana składu](functions/src/events.ts#L405) bierze zapisany wcześniej profil osoby, pomijając nowszą odpowiedź indywidualną. [Odczyt starszych danych](functions/src/invitationDiet.ts#L17) rozpoznaje różniący się tekst jako wspólny. Przy przejściu 1 → 2 należy przenieść aktualną odpowiedź do pierwszej osoby i jawnie ustawić puste uwagi grupowe. Zachować też świadome wyczyszczenie diety.

## P1 — po usunięciu partnera znika dieta pozostającej osoby

W parze tylko Ala potwierdziła udział i podała „bez jaj”. Po usunięciu Jana status pozostał accepted. [Odczyt RSVP](functions/src/rsvp.ts#L807) zwrócił pustą dietę indywidualną, chociaż w partyMembers[0] nadal widniało „bez jaj”. [Panel organizatora](src/services/firebase/eventGuestService.ts#L140) również pobiera dietę pojedynczej osoby z innego pola.

Przy przejściu 2 → 1 należy zapisać aktualną dietę pozostającej osoby w rsvpDietaryRestrictions. Sprawdzić również cykl 1 → 2 → 1 z różnymi wartościami i usunięciem poprzedniego wpisu.

## P2 — wymiana adresata usuwa datę utworzenia kontaktu

Po zmianie e-maila z samePerson równym false funkcja zwróciła poprzednią datę utworzenia, a dokument Firestore nie zawierał createdAt. [Pełny zapis](functions/src/contacts.ts#L478) pomija to pole dla istniejących kontaktów. [Lista](src/services/firebase/contactService.ts#L140) zastępuje brak bieżącą datą, co zmienia sortowanie i filtrowanie po odświeżeniu.

Zalecam zapisać tę samą datę, którą zwraca funkcja, i sprawdzić zgodność po ponownym pobraniu kontaktu.

## Zakres

Sprawdzono lokalny backend oraz powiązane ścieżki odczytu w interfejsie. W tej rundzie nie uruchamiano przeglądarki ani środowiska produkcyjnego. Kod aplikacji i dane produkcyjne pozostały bez zmian.
