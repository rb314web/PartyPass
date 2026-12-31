# PartyPass — powtórzone wpisy jednej pary i podgląd RSVP

30 grudnia 2026 · lokalne zmiany względem 954219b · Node.js 22.24.0

## P1 — dwa linki na jedno dodatkowe miejsce przy tej samej parze

Para zajmuje dwa miejsca. Dwa dodatkowe oczekujące dokumenty mają imię, nazwisko i czas zaproszenia partnera, każdy ma własny link. Licznik wydarzenia obejmuje trzy miejsca. Przed poprawką podgląd zwracał zaproszenie mimo braku rozstrzygnięcia. Panel oznaczał oba wpisy ostrzeżeniem, ale nie proponował wyboru.

[Klasyfikacja](functions/src/legacyInvitations.ts) uwzględnia teraz także kilka oczekujących wpisów pasujących do tej samej pary. Przy konflikcie panel liczy tylko dostępne miejsca. Oba sporne linki czekają na wybór organizatora. Jeżeli w wydarzeniu są cztery policzone miejsca, obie dodatkowe osoby pozostają widoczne.

W oknie [Sprawdź zaproszenia](src/components/dashboard/Events/EventDetails/InvitationConflict.tsx) organizator widzi identyfikatory wpisów. [Transakcja](functions/src/legacyLinks.ts) nie pozwala ukryć dwóch wpisów jako jednej osoby towarzyszącej. Po rozstrzygnięciu pozostaje aktywny wybrany link. Licznik miejsc nie zmienia się. Testy obejmują również drugi przypadek z dwiema parami i trzema dodatkowymi dokumentami.

## P1 — podgląd pokazuje dane poprzedniego partnera

W teście bieżący skład wskazywał Adama z wyczyszczoną dietą, a starsze pole plusOneDetails zawierało Jana z wcześniejszą dietą. Podgląd zwracał obie wersje. [Odczyt RSVP](functions/src/rsvp.ts) i [panel](src/services/firebase/eventGuestService.ts) tworzą teraz dane partnera z tego samego aktualnego składu.

## P1 — dane osoby towarzyszącej po wyłączeniu dodatkowego miejsca

W starszym zaproszeniu bez invitedSeatCount, z plusOneType ustawionym na none i jedną osobą w składzie, odpowiedź zawierała stare dane partnera. Podgląd i panel pomijają teraz te dane również wtedy, gdy liczbę osób ustalono z pozostałych pól zaproszenia.

## Ograniczenia

Weryfikacja dotyczyła syntetycznych danych w emulatorze Firestore. Nie ustalano liczby takich dokumentów na produkcji. Przy niespójnym liczniku, którego nie można wyjaśnić jednym powtórzeniem na parę, albo przy wpisach z istniejącą odpowiedzią lub wejściem, potrzebna jest ręczna weryfikacja. Identyfikator dokumentu pomaga odróżnić wpisy, ale sam nie potwierdza tożsamości gościa. Nie przeprowadzono migracji ani wdrożenia.

## Wyniki kontroli

Przeszło 284 testów frontendu, 93 testy backendu, 8 testów formularza RSVP i 12 testów integracyjnych Chromium. Wśród nich był test wyboru osobnego zaproszenia dla dwóch wpisów o tych samych danych z weryfikacją stanu linków w emulatorze. TypeScript, ESLint, kompilacja produkcyjna i git diff --check zakończyły się poprawnie.
