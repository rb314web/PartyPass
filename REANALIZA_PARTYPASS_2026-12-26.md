# PartyPass — weryfikacja po poprawkach P1 i P2

26 grudnia 2026. Lokalna wersja robocza na bazie commit 39c915c, wraz z niezatwierdzonymi plikami. **Przed szerszą wysyłką zaproszeń zalecam zamknąć dwie pozycje P1.** Poprzedni wniosek o pełnym rozwiązaniu problemu wysyłki był zbyt szeroki.

## P1. Zmiana adresu kontaktu po otwarciu listy

**Odtworzone na atrapach Firestore i EmailJS.** Lista zawierała jan@example.test, a bieżący kontakt i gość mieli już updated@example.test. Funkcja przekazała dostawcy jan@example.test wraz z indywidualnym linkiem RSVP. Nie wysłano prawdziwego e-maila.

[Panel](src/components/dashboard/Events/InvitationManager/useInvitationManager.ts#L61) pobiera odbiorców przy otwarciu. [Klient](src/services/firebase/invitationService.ts#L102) przekazuje zapamiętany adres. [Serwer](functions/src/invitations.ts#L84) sprawdza powiązanie gościa z wydarzeniem i status odpowiedzi, ale [szablon](functions/src/invitations.ts#L119) korzysta z adresu przekazanego przez klienta. Ryzyko rośnie, gdy organizator poprawi błędny adres w innej karcie lub w trakcie długiej wysyłki.

**Kryterium odbioru.** Przy rezerwacji wysyłki odczytać bieżący kontakt albo dane gościa bez kontaktu. Jeśli adres różni się od zaakceptowanego w panelu, pominąć tę osobę, wskazać zmianę i poprosić o odświeżenie. Pozostałe zaproszenia powinny dojść. Podobne porównanie wykonują już [przypomnienia automatyczne](functions/src/reminders.ts#L131).

## P1. Ponowne otwarcie panelu umożliwia zdublowanie trwającej wysyłki

**Dwie osobne próby lokalne.** W teście hooka pierwsza wysyłka pozostawała w toku. Zamknąłem panel i otworzyłem go ponownie. W historii osoba A miała już zapisaną wysyłkę. Panel zaznaczył ponownie A, B i C, ponieważ nie odpowiedziały na RSVP. Drugie kliknięcie wysyłki przekazało serwisowi tę samą listę. Samo otwarcie okna niczego nie wysyła.

W próbie backendu dwa żądania z tym samym identyfikatorem i gościem dały jedno wywołanie atrapy EmailJS. Nowy identyfikator dla tej samej osoby dał drugie wywołanie. [Okno można zamknąć podczas pracy](src/components/dashboard/Events/InvitationManager/InvitationManager.tsx#L31), [domyślny wybór](src/components/dashboard/Events/InvitationManager/useInvitationManager.ts#L96) obejmuje wszystkie oczekujące RSVP, a [kolejna wysyłka tworzy nowy identyfikator](src/services/firebase/invitationService.ts#L99). [Rezerwacja](functions/src/invitations.ts#L293) chroni tylko tę samą operację.

**Kryterium odbioru.** Zachować identyfikator i postęp wysyłki po wyjściu z okna. Po powrocie pokazać pozycje przyjęte, niepewne i nierozpoczęte. Wznowienie ma objąć wyłącznie bezpieczne pozycje. Powtórne zaproszenie wymaga świadomego wyboru. Przetestować zamknięcie po pierwszej partii, dwie karty i utratę odpowiedzi dostawcy.

## P2. Inne ustalenia z kodu

| Obszar | Pozostałe ryzyko i test odbioru |
|---|---|
| Strefy czasowe | [Edytor](src/components/dashboard/Events/EditEvent/EditEvent.tsx#L222) i [RSVP](src/pages/RSVP/RSVP.tsx#L296) stosują strefę wydarzenia. [Szczegóły](src/components/dashboard/Events/EventDetails/EventDetails.tsx#L576) i [formatowanie](src/hooks/useAppearance.tsx#L9) korzystają ze strefy urządzenia bez oznaczenia. Dla 00.30 w Warszawie widok w Nowym Jorku może pokazać poprzedni dzień. Ujednolicić prezentację lub oznaczyć obie strefy. |
| Dane wydarzenia w e-mailu | [Wysyłka](functions/src/invitations.ts#L359) odświeża datę i strefę, lecz lokalizacja i opis pochodzą z wcześniejszych danych panelu. Zmienić salę między partiami i sprawdzić, czy system zatrzyma wysyłkę do potwierdzenia aktualnej treści. |
| Duże listy | [Zapytania o kontakty](src/services/firebase/eventGuestService.ts#L210) ograniczono do czterech równoległych. [Generowanie zaproszeń](src/services/firebase/newRSVPService.ts#L412) nadal przygotowuje każdy QR kolejno przed pokazaniem panelu, również przy wysyłce bez QR. Zmierzyć otwarcie 500 i 2000 zaproszeń. Generować obraz dopiero na żądanie. |

## Powtórzone kontrole

| Próba | Wynik |
|---|---|
| Vitest z pomiarem pokrycia | 244/244 w 64 plikach |
| Functions i Firestore | 22/22 |
| Playwright na lokalnym buildzie | 24/24 |
| Playwright z emulatorami Firebase | 8/8 w jednym przebiegu |
| Kompilacja frontend i Functions, lint, git diff --check | Bez zgłoszonych błędów |

Razem 298 testów projektu. Dodatkowe próby diagnostyczne są poza tą liczbą. Pokrycie linii frontendu wzrosło z 19,04% do 20,02%. GuestCheckIn ma teraz 53,94%, a arrivalService 65,38%. Testy potwierdziły m.in. blokadę zmniejszenia miejsc poniżej liczby obecnych, aktualizowanie listy na drugim stanowisku, zmianę okładki, reguły Storage w emulatorze, granicę ważności planu i metadane publicznych stron w Chromium.

Próby wykonano na Node 24, projekt deklaruje Node 22. Emulator nie uzyskał dostępu do SMS_CONFIG, więc potwierdzono działanie bez aktywnego SMS. Nie sprawdzano rzeczywistych dostawców, wdrożenia ani istniejących danych produkcyjnych. Nie powtarzano Lighthouse. Próby diagnostyczne były tymczasowe. Kod aplikacji pozostawiono bez zmian.
