# PartyPass — usuwanie i kopiowanie starszych zaproszeń

28 grudnia 2026 · stan lokalny na bazie aa0b771 · Node.js 22.24.0

## Stan po poprawkach lokalnych

Wszystkie pięć prób kontrolnych przeszło w emulatorze Firestore. Po usunięciu pary podgląd osobnego linku nie zwrócił danych, zapis RSVP został odrzucony, a liczba miejsc i potwierdzeń pozostała równa zero. Po usunięciu jednego z dwóch kandydatów panel i dokument wydarzenia wskazywały trzy miejsca. Kopia zachowała dwa ostrzeżenia i cztery miejsca. W osobnej próbie dieta głównej osoby w kopii brzmiała „bez jaj”. Wymiana adresata zachowała oba ostrzeżenia.

Opis poniżej dokumentuje stan sprzed naprawy. Zasady rozstrzygania wpisów i ograniczenia opisuje [instrukcja wdrożenia](WDROZENIE_NAPRAW.md).

## P1 — osobny link ukrytego partnera działa po usunięciu pary

W emulatorze para miała dwa miejsca. Dodatkowy dokument partnera miał własny link w kolekcji rsvpTokens, bez pola rsvpToken w dokumencie gościa. Po usunięciu pary panel wskazał zero miejsc. Podgląd linku partnera nadal zwrócił dane, a zapis odpowiedzi zakończył się sukcesem. W wydarzeniu pozostało zero gości i jedno potwierdzenie.

[Rozpoznawanie wpisów](functions/src/legacyInvitations.ts#L65) sprawdza pole w dokumencie gościa. [Usunięcie zaproszenia](functions/src/events.ts#L347) wycofuje linki głównego dokumentu. [Podgląd](functions/src/rsvp.ts#L742) i [zapis](functions/src/rsvp.ts#L458) nie rozpoznają oznaczenia legacyCompanionOf.

Zalecam sprawdzać niezależne linki przed utrwaleniem powiązania. Wpis z własnym zaproszeniem wymaga rozstrzygnięcia. Dla potwierdzonych dodatkowych dokumentów zablokować publiczny odczyt i zapis oraz wycofać powiązane linki. Sprawdzić również starsze pole guestId, zmianę partnera i wymianę adresata.

## P1 — usunięcie jednego wpisu ukrywa drugi

Przygotowałem parę i dwa samodzielne, oczekujące wpisy o imieniu i nazwisku partnera z taką samą datą zaproszenia. Początkowo panel i wydarzenie miały po cztery miejsca. Po usunięciu jednego dodatkowego wpisu dokument wydarzenia wskazywał trzy miejsca, a panel dwa. Drugi wpis nadal istniał w bazie.

[Utrwalanie niejednoznacznych dopasowań](functions/src/legacyLinks.ts#L9) rozpoczyna się od zaproszeń z kontaktem i dwoma miejscami. Usuwany pojedynczy wpis nie spełnia tego warunku. Po usunięciu [panel](src/services/firebase/eventGuestService.ts#L275) ponownie klasyfikuje ostatni pasujący wpis i go ukrywa.

Zalecam zachować informację o niejednoznaczności pozostałych kandydatów w transakcji usuwania. Przetestować także sytuację, w której jeden kandydat otrzymuje odpowiedź lub rejestruje wejście.

## P2 — kopia wydarzenia traci ostrzeżenia o możliwych duplikatach

W oryginale panel oznaczał dwa wpisy do weryfikacji. Kopia z listą gości miała cztery miejsca i zero ostrzeżeń. [Kopiowanie](functions/src/events.ts#L145) uwzględnia zbiór jednoznacznych powiązań, a pozostałe wpisy przekształca w zwykłe zaproszenia.

Zalecam przenosić oznaczenie do weryfikacji lub umożliwić organizatorowi rozstrzygnięcie dopasowań przed kopiowaniem i wysyłką.

## P2 — kopia starszej pary pomija dietę głównego kontaktu

W parze bez partyMembers główny kontakt miał dietę „bez jaj”. Podgląd oryginału pokazywał ją poprawnie. W kopii dieta pierwszej osoby była pusta, a dieta partnera pozostała. [Tworzenie kopii](functions/src/events.ts#L60) opiera się na dokumencie zaproszenia, w którym dane głównego kontaktu mogą być nieobecne. Pusta wartość przejmuje pierwszeństwo przed danymi kontaktu w [odczycie uczestnika](functions/src/primaryMember.ts).

Zalecam zachować rozróżnienie między brakiem danych a świadomym wyczyszczeniem diety. Sprawdzić oba warianty po skopiowaniu i w powiadomieniu po RSVP.

## Zakres

Dodatkowe próby uruchomiono tymczasowo poza repozytorium na syntetycznych danych w emulatorze Firestore. Użyto funkcji projektu, odczytu listy przez EventGuestService i atrapy wysyłki. Kontrola wymiany głównego adresata przy dwóch podobnych wpisach przeszła. Oba ostrzeżenia pozostały widoczne. Nie ustalano liczby takich danych na produkcji.
