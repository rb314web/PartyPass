# PartyPass — automatyczne zakończenie wydarzenia

30 grudnia 2026

## Ustalenia

- Zegar urządzenia decydował o zmianie statusu. Przesunięcie czasu do przodu mogło zakończyć wydarzenie przed terminem.
- Widok szczegółów sprawdzał datę po pobraniu danych, ale sam upływ terminu nie powodował kolejnego sprawdzenia. Po błędzie sieci również brakowało ponowienia.
- Zapis historii i powiadomienia następował po zmianie statusu. Przerwanie pracy w tym momencie mogło pozostawić niepełne dane.

## Zmiany

Funkcja eventCommand sprawdza właściciela, aktualny status i termin według zegara serwera. W jednej transakcji zmienia status oraz tworzy aktywność i powiązane powiadomienie. Ponowne żądanie po zatwierdzeniu transakcji nie powiela wpisów. Analityka pozostaje niezależna od transakcji.

Przy otwarciu aktywnego wydarzenia aplikacja pyta serwer o pozostały czas. Gdy termin nadejdzie, ponawia sprawdzenie. Przy błędach przejściowych ponawia próbę po 5 sekundach, następnie podwaja odstęp do maksymalnie 5 minut. Zdarzenie powrotu połączenia przyspiesza oczekującą próbę. Zamknięcie widoku usuwa licznik i obsługę powrotu połączenia.

## Ograniczenia

Weryfikację inicjuje widok szczegółów. Jeśli wszystkie karty są zamknięte lub przeglądarka usypia kartę, aktualizacja może nastąpić później. Otwarta karta bez nasłuchu zmian może też poznać wcześniejszy termin dopiero przy następnym sprawdzeniu. Obowiązuje dotychczasowe kryterium zakończenia według pola date. Wdrożenie wymaga aktualizacji funkcji i aplikacji. Bez migracji danych.
