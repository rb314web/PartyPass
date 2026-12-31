# PartyPass — status wydarzenia i obecność gości

30 grudnia 2026

## Ustalenia i zmiany

1. Po skanowaniu kodu informacja o wcześniejszym wejściu odzwierciedlała moment skanowania. Również komunikat po zapisie mógł pokazywać inną liczbę osób niż aktualny wiersz. Panel odczytuje teraz liczbę z bieżącej listy i sprawdza wersję składu zaproszenia.
2. Nasłuch wydarzenia zmieniał blokadę w oknie wejścia, ale po jego zamknięciu szczegóły mogły nadal wskazywać aktywne wydarzenie. Panel przekazuje teraz dokument wydarzenia do widoku szczegółów. Usunięcie dokumentu wykryte przez nasłuch usuwa z widoku także listę gości.
3. Automatyczne zakończenie bazowało na wcześniej pobranym terminie i statusie. Transakcja Firestore odczytuje bieżący dokument, sprawdza właściciela, status i termin, a następnie aktualizuje tylko status i czas zmiany. Przy ponowieniu transakcji po zmianie dokumentu ponawia również sprawdzenia. Tylko karta, która zapisała zmianę, uruchamia rejestrację aktywności.

## Zakres działania

Synchronizacja szczegółów działa podczas otwarcia panelu wejścia. Po zamknięciu pozostają ostatnie odebrane dane. Automatyczne zakończenie uruchamia widok szczegółów i korzysta z zegara urządzenia. Rejestracja aktywności odbywa się po transakcji, więc awaria po zapisie może pozostawić zmianę bez wpisu w historii. Wdrożenie dotyczy aplikacji organizatora i nie wymaga migracji bazy.
