# PartyPass — konflikty linków RSVP i niepełne dane uczestników

28 grudnia 2026 · analiza i poprawki lokalne

W czterech próbach na syntetycznych danych w emulatorze Firestore odtworzono następujące błędy. Wszystkie cztery próby przeszły po poprawkach.

## P1 — dwa linki na jedno dodatkowe miejsce

Dwie pary miały po jednym dodatkowym wpisie pasującym do partnera. Oba wpisy miały własny link. Panel wyliczał sześć miejsc, chociaż wydarzenie miało pięć. Oba linki zwracały dane zaproszenia.

[Klasyfikacja](functions/src/legacyInvitations.ts) wykrywa sytuację, w której więcej równorzędnych wpisów pasuje do mniejszej liczby miejsc. Panel liczy tylko dostępne miejsca. Linki spornych wpisów są tymczasowo nieaktywne. W szczegółach wydarzenia organizator wybiera osobne zaproszenia przez [Sprawdź zaproszenia](src/components/dashboard/Events/EventDetails/InvitationConflict.tsx). [Transakcja](functions/src/legacyLinks.ts) sprawdza aktualne powiązania i liczbę wybranych wpisów. Zachowuje wybrane zaproszenia, ukrywa pozostałe i wycofuje ich linki. Nie usuwa dokumentów gości. Kopiowanie listy i eksport wymagają wcześniejszego rozstrzygnięcia.

Po wyborze panel i kopia miały po pięć miejsc. Wybrany link działał. Ponowienie starego wyboru zostało odrzucone. Jeżeli liczba miejsc w danych historycznych jest błędna, przed zatwierdzeniem należy ją zweryfikować. Procedura dotyczy osobnych, jednoznacznych dopasowań do różnych par. Przy wielu kandydatach do tej samej pary pozostaje dotychczasowe ostrzeżenie.

## P1 — brak identyfikatora partnera

Przy zapisanym składzie bez identyfikatorów druga osoba nie miała identyfikatora w RSVP. Ręczne potwierdzenie kończyło się błędem Firestore przy próbie zapisu wartości undefined. [Wspólny odczyt uczestników](functions/src/primaryMember.ts) odtwarza brakujące identyfikatory i uzupełnia brakującą dietę partnera ze zgodnych danych plusOneDetails. Jawnie wyczyszczona dieta pozostaje pusta. Próby objęły ręczne potwierdzenie i RSVP tylko dla partnera.

## P1 — dane poprzedniego partnera w zaproszeniu jednoosobowym

Przy jawnym limicie jednego miejsca i nieaktualnej tablicy dwóch osób podgląd zwracał obie osoby i dane partnera. [RSVP](functions/src/rsvp.ts) i panel respektują limit jednego miejsca. Sprawdzono także treść powiadomienia po potwierdzeniu.

## P2 — dieta w historii pojedynczego kontaktu

Po ręcznym potwierdzeniu RSVP pokazywało dietę kontaktu „bez jaj”, a historia była pusta. [Historia](src/services/firebase/eventGuestService.ts) używa preferencji kontaktu, gdy brak odpowiedzi dietetycznej. Własna odpowiedź gościa, również pusty tekst, ma pierwszeństwo.

## Weryfikacja

Uruchomiono 27 prób z obecnego i poprzednich audytów oraz 89 testów backendu. Wszystkie przeszły. Nowa ścieżka rozstrzygania została sprawdzona w teście komponentu i w emulatorze. Próby używały lokalnej bazy i atrapy wysyłki. Nie wykonano migracji ani wdrożenia.
