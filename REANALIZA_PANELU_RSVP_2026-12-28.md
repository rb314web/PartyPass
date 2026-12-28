# PartyPass — równoczesne zmiany w panelu organizatora

28 grudnia 2026 · stan roboczy na bazie aa0b771 · Node.js 22.24.0

## Stan po naprawach

Naprawiono lokalnie wszystkie trzy problemy. [Panel](src/components/dashboard/Events/EventDetails/EventDetails.tsx#L353) zachowuje zaproszenie wybrane podczas otwierania menu lub okna usuwania. [Transakcja statusu](src/services/firebase/eventGuestService.ts#L290) porównuje wersje składu i odpowiedzi. Konflikt powoduje odświeżenie listy. Bieżący status jest wyłączony w menu, a jego ponowny zapis pozostawia wersję i czas odpowiedzi bez zmian.

[Serwer](functions/src/events.ts#L327) wymaga identyfikatora zaproszenia, sprawdza jego wersje i blokuje usunięcie przy dodatniej liczbie wejść. W panelu można wycofać się z okna usuwania. Przed usunięciem zaproszenia z odnotowanym wejściem trzeba cofnąć obecność.

Przeszły 63 testy funkcji, 268 testów Vitest i 11 scenariuszy integracyjnych Chromium z emulatorami Firebase. [Test panelu](e2e/organizer.local.ts#L617) obejmuje zmianę odpowiedzi i partnera przy otwartym menu oraz rejestrację wejścia po otwarciu okna usuwania. Przeszły również TypeScript, ESLint, kompilacje funkcji i Vite oraz git diff --check. Bez wdrożenia i migracji produkcyjnej. Po wdrożeniu należy przeładować otwarte karty zgodnie z punktami 19–20 [instrukcji](WDROZENIE_NAPRAW.md).

## Ustalenia sprzed napraw

## P1 — starszy widok organizatora może nadpisać odpowiedź lub potwierdzić inny skład

W dwóch próbach użyłem [metody aktualizacji statusu](src/services/firebase/eventGuestService.ts#L284) z identyfikatorem zapamiętanym przed zmianą.

1. Po wczytaniu oczekującego zaproszenia gość odmówił i wpisał „nie przyjdę”. Potwierdzenie ze starego widoku ustawiło status accepted i licznik potwierdzonych na 1. Pozostała notatka „nie przyjdę”.
2. Na liście była para z Janem. W drugim oknie organizator wymienił Jana na Adama. Potwierdzenie z pierwszego widoku objęło obie osoby, w tym Adama. Zaproszenie straciło status pending.

[Menu statusu](src/components/dashboard/Events/EventDetails/EventDetails.tsx#L381) nie przekazuje wersji wyświetlanej odpowiedzi ani składu. Transakcja odczytuje aktualny dokument, ale nie może porównać go z widokiem organizatora.

Zalecam zachować przy otwieraniu menu identyfikator zaproszenia, partyVersion i replyVersion. W transakcji porównać je z dokumentem przed zapisem. Po konflikcie odświeżyć listę i poprosić o ponowny wybór. Sprawdzić, czy odrzucony zapis pozostawia bez zmian status, listę uczestników i liczniki.

## P1 — potwierdzenie usunięcia może skasować właśnie zarejestrowane wejście

Po odczycie zaproszenia bez wejść zapisałem checkedInCount równe 1, po czym wykonałem removeGuest dla wcześniejszego wyboru. Dokument gościa zniknął wraz z informacją o wejściu, liczba gości spadła do zera, a link RSVP przestał działać.

[Okno usuwania](src/components/dashboard/Events/EventDetails/DeleteGuestModal.tsx) ostrzega o nieodwracalności, ale pokazuje tylko dane kontaktu. [Panel](src/components/dashboard/Events/EventDetails/EventDetails.tsx#L353) ponownie wyszukuje zaproszenie po kontakcie. [Serwer](functions/src/events.ts#L346) usuwa dokument i tokeny bez porównania wersji i liczby wejść.

Zalecam powiązać potwierdzenie z konkretnym zaproszeniem i stanem z chwili otwarcia okna. Jeśli w międzyczasie odnotowano wejście, zachować dokument i link oraz pokazać aktualny stan. Rozwiązanie spójne z edycją składu to wymaganie wcześniejszego cofnięcia obecności.

## P2 — ponowny wybór bieżącego statusu powoduje pozorny konflikt

Po potwierdzeniu przez gościa otworzyłem odpowiedź w wersji 1. Organizator ponownie wybrał „Potwierdził”. [Transakcja](src/services/firebase/eventGuestService.ts#L334) podniosła wersję do 2 i zmieniła czas odpowiedzi. Próba dopisania notatki z wcześniej otwartego formularza zakończyła się błędem reply-changed.

Zalecam wyłączyć aktywną pozycję w menu i po sprawdzeniu wersji zakończyć transakcję bez zapisu, gdy status jest identyczny. Test powinien sprawdzić również niezmienione respondedAt i updatedAt.

## Weryfikacja

Przeszło 60 testów funkcji na emulatorze Firestore i 7 scenariuszy publicznego RSVP w Chromium. Przeszły kompilacje funkcji i Vite oraz git diff --check. Cztery dodatkowe próby poza repozytorium odtworzyły trzy problemy opisane wyżej.

Próby panelu wywoływały kod usług bezpośrednio na emulatorze z testowym kontem organizatora. Sekwencję działań dwóch okien odtworzyłem przez zapis między odczytem a potwierdzeniem. W Chromium uruchomiłem publiczny formularz z atrapami wywołań Firebase. Nie zmieniałem kodu aplikacji ani danych produkcyjnych.
