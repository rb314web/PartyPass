# PartyPass — ponowna analiza edycji i odmowy RSVP

28 grudnia 2026 · lokalny stan roboczy na bazie aa0b771 · Node.js 22.24.0

## Stan po naprawach

Cztery problemy poprawiono lokalnie. Podgląd i edycja składu korzystają ze [wspólnej funkcji](functions/src/primaryMember.ts), która odtwarza brakującą dietę i zachowuje świadomie wyczyszczone pole. Przy odmowie formularz i serwer pomijają ukryte pola diety, pozostawiając wcześniej zapisane preferencje. Notatka nadal podlega walidacji.

[Dane osoby towarzyszącej](functions/src/rsvpLimits.ts) mają limit 100 znaków osobno dla imienia i nazwiska. Dłuższy wpis wymaga poprawienia przed zapisem. Odczyt starszych nazw zachowuje ich pełną treść. Przy dodawaniu miejsca serwer sprawdza aktualność odpowiedzi przed dostępnością. Identyczne ponowienie zapisu nie wysyła drugiej wiadomości.

Zachowano obecną zasadę wyboru partnera i doprecyzowano ją w [edytorze kontaktu](src/components/dashboard/Contacts/EditContactModal/EditContactModal.tsx). Liczy się bieżący typ zaproszenia. Opcja zachowania drugiej osoby obejmuje też zaproszenia zmienione przez organizatora na parę.

Przeszło 60 testów funkcji na emulatorze Firestore, w tym [7 nowych testów](functions/party-rsvp.test.cjs#L856), 264 testy Vitest i 7 [scenariuszy RSVP w Chromium](e2e/rsvp.spec.ts). Przeszły też TypeScript, ESLint, kompilacje funkcji i Vite oraz git diff --check. Frontend skompilowano z konfiguracją demonstracyjną Firebase. Bez wdrożenia i migracji danych historycznych.

## Wyniki audytu sprzed napraw

## P1 — edycja starszej pary usuwa dietę pierwszej osoby z RSVP i powiadomienia

W emulatorze ustawiłem dietę kontaktu „bez jaj” oraz starszą parę z plusOneDetails bez partyMembers. Pierwszy odczyt zwrócił „bez jaj” przy pierwszej osobie. Po wymianie Jana na Adama pole było puste. Po potwierdzeniu tylko pierwszej osoby bez ponownego wpisywania diety powiadomienie też miało pustą dietę. Sam kontakt nadal przechowywał poprawną wartość.

[Podgląd](functions/src/rsvp.ts#L198) odtwarza dietę z kontaktu. [Edytor składu](functions/src/events.ts#L399) tworzy pierwszego uczestnika bez diety, a przy wymianie partnera liczba miejsc pozostaje taka sama. Kolejny odczyt używa już zapisanego uczestnika.

Zalecam wspólną funkcję odtwarzającą brakujących uczestników. Przy istniejącej osobie zachować jawnie wyczyszczoną dietę. Sprawdzić również zmianę typu pary oraz edycję samej diety partnera.

## P2 — ukryta dieta jest wysyłana przy odmowie i może zablokować zapis

W Chromium wybrałem udział, wpisałem dietę i zmieniłem decyzję na odmowę. Pole zniknęło. Dla 12 znaków przechwycone żądanie ze statusem declined zawierało tekst „ukryta dieta”. Dla 2001 znaków formularz wyświetlił błąd limitu i nie wysłał odmowy. W tym widoku nie dało się poprawić pola.

[Warunek widoczności](src/pages/RSVP/RSVP.tsx#L769) nie występuje przy [budowaniu odpowiedzi](src/pages/RSVP/RSVP.tsx#L268). [Serwer](functions/src/rsvp.ts#L607) zapisuje przesłane pole także przy odmowie. Zalecam pominąć pola diety przy odmowie w kliencie i serwerze przed walidacją, pozostawiając wcześniej zapisaną dietę bez zmian. Sprawdzić pojedyncze zaproszenie i parę.

## P2 — imię i nazwisko osoby towarzyszącej są skracane bez ostrzeżenia

Przy dodawaniu osoby towarzyszącej wysłałem imię i nazwisko po 101 znaków. Oba pola po odczycie miały po 100 znaków. [Funkcja normalizująca](functions/src/rsvp.ts#L182) obcina tekst, a [walidacja współdzielona](functions/src/rsvpLimits.ts) pomija oba pola. Zalecam widoczny limit i odrzucenie przekroczenia przed zapisem. Nie skracać istniejących nazw podczas odczytu.

## P3 — brak miejsca przesłania konflikt odpowiedzi

Po otwarciu pojedynczego zaproszenia zapisałem odmowę z drugiego okna i ograniczyłem wydarzenie do jednego miejsca. Stary formularz z dodatkową osobą otrzymał informację o braku miejsc bez przyczyny reply-changed. [Kontrola dostępności](functions/src/rsvp.ts#L624) poprzedza [kontrolę wersji odpowiedzi](functions/src/rsvp.ts#L673). Zapis został prawidłowo zablokowany, ale użytkownik nie otrzymuje od razu możliwości odświeżenia. Dla faktycznego rozszerzenia składu sprawdzić wersję przed dostępnością, zachowując obsługę identycznych ponowień.

## Obserwacja dotycząca zachowania partnera

Gość dopisał Jana. Organizator zmienił typ zaproszenia na parę bez zmiany Jana. Przy wymianie głównego adresata z opcją zachowania partnerów nowa para nadal zawierała Jana. [Reguła](functions/src/contacts.ts#L426) sprawdza aktualny typ i rolę. W interfejsie zapisano, że osoby dopisane przez gości zostaną usunięte. To rozbieżność opisu i działania po świadomej zmianie typu przez organizatora. Należy doprecyzować opis albo zachować informację o pochodzeniu uczestnika.

## Weryfikacja

Przeszły kompilacje funkcji i Vite, 53 testy backendu na emulatorze Firestore, 5 scenariuszy RSVP w Chromium oraz git diff --check. Cztery dodatkowe próby backendu i dwie przeglądarkowe uruchomiłem tymczasowo poza repozytorium. Użyłem konfiguracji demonstracyjnej, atrapy EmailJS i przechwyconych wywołań formularza. Nie zmieniałem kodu aplikacji ani danych produkcyjnych.
