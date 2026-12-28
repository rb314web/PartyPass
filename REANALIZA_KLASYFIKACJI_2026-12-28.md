# PartyPass — ponowna analiza klasyfikacji starszych zaproszeń

28 grudnia 2026 · lokalne zmiany na bazie aa0b771 · Node.js 22.24.0

## Stan po naprawie lokalnej

Wszystkie siedem prób z tego raportu przeszło po zmianach. Dodanie partnera w panelu i przez RSVP pozostawiło trzy miejsca w wydarzeniu, na liście i w kopii. Niezależna para zachowała dwa miejsca po usunięciu pierwszego zaproszenia. Zmiana składu jednego z dwóch kandydatów pozostawiła pięć miejsc na liście i w bazie.

W pierwotnej próbie ze starą kartą samodzielny wpis pozostaje teraz widoczny. Zapis poprzedniego wyboru odrzuca kontrola wersji. Osobne testy obejmują dokumenty z już zapisanym polem `legacyCompanionOf` i zgodnymi wersjami. Instrukcję dla starszych danych zawiera [opis wdrożenia](WDROZENIE_NAPRAW.md).

## Wynik przed naprawą

W siedmiu nowych próbach na emulatorze Firestore odtworzono sześć rozbieżności. Próba kontrolna z własnym linkiem w starszym formacie guestId i trzema miejscami przeszła. Wyniki dotyczą syntetycznych danych. Nie określono częstości tych przypadków w działającej aplikacji.

## P1 — starsze zaproszenie na dwie osoby znika razem z inną parą

Utwórz parę z kontaktem, a następnie niezależne zaproszenie dla osoby o imieniu i nazwisku partnera z tą samą datą zaproszenia. Drugi dokument ma status pending, plusOneType ustawione na withDetails i plusOneDetails z danymi kolejnej osoby. Nie ma tablicy uczestników, jawnej liczby miejsc, kontaktu ani tokenu. Ustaw cztery miejsca w wydarzeniu.

Panel i kopia pokazały po dwa miejsca. Po usunięciu pierwszej pary panel pokazał zero, choć wydarzenie miało nadal dwa miejsca. Drugi dokument otrzymał trwałe oznaczenie legacyCompanionOf.

[Obliczanie miejsc](functions/src/legacyInvitations.ts#L28) rozpoznaje drugą parę, ale [wybór kandydatów](functions/src/legacyInvitations.ts#L73) pomija ten wariant. Przed dopasowaniem należy wykluczyć wpisy mające własną osobę towarzyszącą, również w formacie withoutDetails. Sprawdzić zachowanie dwóch miejsc po usunięciu pierwszej pary i czterech w kopii.

## P1 — rozszerzenie zaproszenia ukrywa już policzonego gościa

Zacznij od dwóch pojedynczych zaproszeń z tą samą datą. Pierwsze jest powiązane z kontaktem. Drugie to starszy oczekujący wpis bez telefonu, adresu, linku i jawnej liczby miejsc. Do pierwszego dodaj partnera o imieniu i nazwisku drugiego gościa.

Zarówno po [edycji organizatora](functions/src/events.ts#L464), jak i po [odpowiedzi RSVP](functions/src/rsvp.ts#L667) licznik wzrósł z dwóch do trzech. Panel pozostał przy dwóch miejscach i kopia zawierała tylko dwa. [Kontrola liczby miejsc](functions/src/legacyInvitations.ts#L136) chroni dodatkowy wpis wyłącznie wtedy, gdy ma własny token. Dane wejściowe miały prawidłowy licznik.

Przy zmianie składu zachować informację, że poprzednio samodzielny wpis był już liczony. Gdy brakuje dowodu powiązania, pozostawić go widocznym z ostrzeżeniem. Objąć tą samą obsługą oba sposoby rozszerzenia zaproszenia.

## P1 — poprzedni widok pozwala zapisać status i wejście ukrytego gościa

Zachowaj wybór drugiego gościa przed rozszerzeniem z poprzedniej próby. Po rozszerzeniu zmień imię partnera. Funkcja utrwali powiązanie drugiego wpisu. W dwóch osobnych próbach użyto poprzedniego wyboru i usług aplikacji z uprawnieniami organizatora.

- [Ręczny zapis statusu](src/services/firebase/eventGuestService.ts#L343) ustawił accepted i zwiększył acceptedCount z zera do jednego. Jedyna widoczna para nadal oczekiwała na odpowiedź.
- [Zapis wejścia](src/components/dashboard/Events/EventDetails/arrivalService.ts#L111) zwrócił true i ustawił checkedInCount na jeden w ukrytym dokumencie.

[Utrwalenie powiązania](functions/src/legacyLinks.ts#L102) nie zmienia wersji sprawdzanych przez klienta. Obie transakcje powinny odrzucać dokument z legacyCompanionOf. Analogiczne ograniczenie powinno obowiązywać w [regułach aktualizacji](firestore.rules#L60). Próby dotyczyły wywołań usług ze starszym wyborem. Nie mierzono czasu odświeżenia interfejsu.

## P2 — edycja jednego z dwóch kandydatów ukrywa drugiego

Przygotuj parę i dwa identyczne dodatkowe wpisy z czterema miejscami. Przez eventCommand z akcją changeParty rozszerz jeden z dodatkowych wpisów o inną osobę. Wydarzenie ma pięć miejsc, a panel pokazuje cztery. Po zapisaniu składu pierwszy kandydat przestaje spełniać warunki wyszukiwania. Drugi staje się jedynym dopasowaniem.

[Zachowanie niejednoznaczności](functions/src/events.ts#L464) powinno objąć również rozszerzanie pojedynczego wpisu. Próbę wykonano bezpośrednio przez funkcję projektu. [Formularz organizatora](src/components/dashboard/Events/EventDetails/EventDetails.tsx#L415) sprawdza identyfikator kontaktu, więc dostępności tej operacji z formularza dla wpisu bez kontaktu nie potwierdzono.

## Zakres weryfikacji

Uruchomiono kompilację funkcji, tymczasowe próby z rzeczywistymi usługami aplikacji i lokalnymi regułami Firestore oraz git diff --check. Wysyłkę zastąpiono atrapą. Nie wykonywano migracji, wdrożenia ani ponownego pełnego zestawu testów.
