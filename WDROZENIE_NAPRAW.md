# PartyPass po audycie z 19 grudnia 2026

[Audytem objęto stan sprzed napraw](AUDYT_PARTYPASS_2026-12-19.md). Poniższe kroki dotyczą wdrożenia zmian lokalnych.

## Kolejność wdrożenia

1. Na oddzielnym projekcie testowym Firebase przygotuj Functions, Firestore, Storage i Cloud Scheduler. Zostaw wyłączone przyjmowanie płatności w interfejsie. Jeśli poprzedni klucz trafił do przeglądarki, wymień go przed wdrożeniem.
2. Ustaw sekret poleceniem `firebase functions:secrets:set AUTOPAY_SHARED_KEY` dla właściwego projektu. W konfiguracji Functions ustaw `AUTOPAY_SERVICE_ID` i pełny `AUTOPAY_GATE_URL` z przypisaną ścieżką usługi. Użyj osobnych danych dla testów i produkcji. Flaga interfejsu nie blokuje wywołań funkcji na serwerze.
3. Wdróż indeksy z `firestore.indexes.json` i Functions, w tym `eventCommand`, `contactCommand`, `readInvitation` i `processRSVPResponse`. Poczekaj na gotowość indeksu historii wysyłek. W jednym oknie przełączenia wstrzymaj zapisy ze starszych klientów, udostępnij nową aplikację, odśwież otwarte sesje i włącz `firestore.rules`. Po zmianie reguł poprzedni klient traci bezpośredni dostęp do danych potrzebnych do RSVP i zapisów wydarzeń. [Procedura i testy migracji](functions/CONTACTS_MIGRATION.md)
4. Sprawdź logi funkcji i harmonogram wygaszania planów co 15 minut. Na koncie testowym zweryfikuj usuwanie profilu, wydarzeń i plików po usunięciu użytkownika Firebase Auth. Zachowane zamówienia tracą powiązanie przez userId. Starsze wpisy SMS bez identyfikatora właściciela wymagają osobnego przeglądu.
5. W Autopay ustaw adres HTTPS funkcji `paymentNotification` jako odbiorcę ITN oraz adres powrotu w domenie aplikacji pod `/payment/return`. Integracja obsługuje pojedynczą transakcję w PLN, standardowy zestaw pól bez rozszerzeń i SHA-256 z separatorem pionowej kreski. Porównaj konfigurację usługi z [dokumentacją Autopay](https://developers.autopay.pl/pdf?documentId=663).
6. W testowej wersji frontendu ustaw `VITE_PAYMENTS_ENABLED=true`. Sprawdź zakup, odmowę, opóźnione i powtórzone ITN, odświeżenie strony powrotu i stan planu po ponownym logowaniu. Dopiero po tych próbach powtórz wdrożenie dla właściwego projektu z produkcyjną bramką i włącz sprzedaż w kompilacji produkcyjnej.

## Wydarzenia i zaproszenia

- Przed przełączeniem uzgodnij liczniki historycznych wydarzeń z listami gości. Do limitu wliczają się miejsca ze wszystkich zapisanych wydarzeń, także zakończonych i anulowanych. Para zajmuje dwa miejsca. Panel liczy odsetek odpowiedzi dla aktywnych wydarzeń.
- Sprawdź działanie linku bez logowania, odmowę po anulowaniu i wygaśnięciu oraz brak identyfikatora zaproszenia w analityce. Obowiązuje najwcześniejszy z terminów ważności linku, odpowiedzi RSVP i rozpoczęcia wydarzenia. Po wydłużeniu terminu sprawdź, czy trzeba wysłać nowy link.
- Porównaj obie opcje kopiowania na fikcyjnych danych. Kopia ma nowy termin wydarzenia i nie dziedziczy terminu RSVP ani odpowiedzi. Wysyłka jest osobnym krokiem po zapisie. Po częściowym błędzie sprawdź historię przed ponowieniem. Organizator może wysłać przypomnienia ręcznie lub włączyć [harmonogram e-mail](README.md#automatyczne-przypomnienia) w edycji wydarzenia. Kopia ma wyłączony harmonogram.
- Potwierdź usunięcie dokumentów gości i tokenów razem z wydarzeniem. Osobno przejrzyj osierocone tokeny po wydarzeniach skasowanych przed wdrożeniem. Zmiana kodu nie wykonuje migracji historycznych rekordów.
- Przy tworzeniu i edycji wydarzenia nowe okładki trafiają do `events/{userId}/`. Sprawdź zapis i usuwanie plików na projekcie testowym z jego regułami Storage. Starsze wersje edytora zapisywały zdjęcia w `events/{eventId}/`. Jeśli skasowano już dokument wydarzenia, funkcja usuwania konta nie ma powiązania z tym katalogiem. Takie pliki wymagają osobnego przeglądu z potwierdzeniem właściciela.

## Obsługa zamówień

Zakup jest jednorazowy. Pro kosztuje 29 zł za miesiąc lub 290 zł za rok, Enterprise odpowiednio 99 zł lub 990 zł. Potwierdź cennik przed startem. Wybór przy rejestracji zapisuje preferencję. Dopiero potwierdzenie serwerowe aktywuje plan. Dotychczasowe płatne konta bez paidUntil wymagają osobnej decyzji o migracji.

Monitoruj zamówienia z requiresReview równym true. Jeśli klient opłaci dwa różne plany, drugi wymaga ręcznego rozliczenia z operatorem. Sprawdź obie wpłaty przed przyznaniem dostępu lub zwrotem. Ponowienie powiadomienia po wygaśnięciu pierwszego planu nie rozwiąże konfliktu.
