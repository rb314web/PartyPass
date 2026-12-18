# Kontakty i RSVP — migracja lokalna

Zmiana obejmuje klienta, funkcje contactCommand, readInvitation i processRSVPResponse oraz firestore.rules. Starszy klient zapisuje kontakty i czyta zaproszenia bezpośrednio. Po zmianie reguł te operacje zwrócą permission-denied. Nowy klient wymaga dostępnych funkcji. Nie publikuj samych reguł ani samego klienta.

## Próba lokalna

Uruchom polecenia z katalogu PartyPass po instalacji zależności aplikacji i functions. Użyj Node 22 i emulatora Firestore z regułami z tego repozytorium. Testy funkcji wywołują handlery lokalnie. Dane testowe mają losowe identyfikatory. Testy wiadomości korzystają z atrap.

```sh
npm --prefix functions run build
npx vitest run
npx tsc --noEmit
firebase emulators:exec --only firestore --project demo-partypass 'node --test functions/*.test.cjs'
```

Test kontaktów wymaga FIRESTORE_EMULATOR_HOST w postaci 127.0.0.1:port. Gdy emulator już działa, można uruchomić ostatni test bez Firebase CLI.

```sh
FIRESTORE_EMULATOR_HOST=127.0.0.1:18281 node --test functions/*.test.cjs
```

## Przygotowanie

1. Na odizolowanej kopii sprawdź właścicieli wydarzeń i kontaktów, powiązania gości, daty dokumentów i duplikaty adresów po usunięciu skrajnych spacji i zmianie liter na małe. Rozstrzygnij duplikaty ręcznie, zachowując historię i tokeny. Nie kopiuj prywatnych notatek do pól rsvpNotes i rsvpDietaryRestrictions. Dla starszych odpowiedzi rozróżnienie autora notatki może wymagać weryfikacji.
2. Porównaj guestCount i liczniki statusów z liczbą miejsc w zaproszeniach, w tym dla par i starszych dokumentów osób towarzyszących. Skoryguj rozbieżności przed przełączeniem. Sprawdź wielkość największych historii pod kątem limitów transakcji Firestore. Zweryfikuj indeksy zapytań na środowisku testowym.
3. Potwierdź przypisania planów. Funkcje korzystają z users.planType oraz liczników wydarzeń. Rejestracja pozwala wybrać plan, a organizator może zmieniać liczniki wydarzenia. Przed wykorzystaniem limitów do rozliczeń potrzebne są wiarygodne uprawnienia nadawane przez backend i kontrola wszystkich ścieżek zapisu gości. Odczyt pojedynczego wydarzenia pozostaje publiczny.
4. Przygotuj kopię danych, wersje aplikacji, funkcji i reguł, uzgodnij okno przełączenia oraz możliwość wymuszenia odświeżenia otwartych kart. Przećwicz poniższe kroki na środowisku testowym bez rzeczywistych wysyłek.

## Kolejność przełączenia po osobnej zgodzie

1. Udostępnij trzy funkcje w projekcie i regionie klienta. Sprawdź logowanie i wywołania przez SDK, w tym aktywny i wygasły link. Na czas przełączenia wstrzymaj zapisy ze starych klientów.
2. Udostępnij nowy frontend i odśwież starsze sesje. Dopóki stare reguły pozwalają na bezpośrednie zapisy, wynik sprawdzenia adresów może się zdezaktualizować.
3. Włącz nowe reguły. Jeśli podczas okresu przejściowego były bezpośrednie zapisy, usuń flagę normalized z dokumentów contactWrites dotkniętych kont przez Admin SDK. Kolejny zapis ponownie sprawdzi starsze adresy. Zweryfikuj duplikaty i liczniki przed wznowieniem ruchu.
4. Na dwóch kontach sprawdź odrzucenie obcych odczytów, edycję, konflikt wersji, import, ostatnie miejsce, częściowe ponowienie i usunięcie kontaktu z historią. W prywatnym oknie sprawdź odczyt i zmianę odpowiedzi oraz odmowę po terminie. Monitoruj permission-denied, failed-precondition, aborted, opóźnienia i koszty odczytów.

## Wycofanie

W razie błędów wstrzymaj dotknięte operacje. Zachowaj restrykcyjne reguły i działające funkcje. Przywróć ostatni klient zgodny z tym interfejsem albo pokaż tryb konserwacji do czasu poprawki. Starszy klient wymaga dostosowania przed przywróceniem. Nie przywracaj publicznego dostępu do gości ani tokenów. Uzgodnij zapisy z okna migracji i odtwarzaj tylko zweryfikowane uszkodzone rekordy z kopii. Powtórz testy kontrolne przed wznowieniem ruchu.
