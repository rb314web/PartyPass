# PartyPass — zakończenie wydarzenia bez otwartej karty i spójność RSVP

31 grudnia 2026

## Wykryte problemy

1. Aktualizacja statusu wymagała otwarcia szczegółów. Organizator przeglądający wyłącznie listę mógł nadal widzieć minione wydarzenie wśród aktywnych.
2. Przy statusie completed i przyszłej dacie wysyłka zaproszeń była wyłączona, ale odczyt linku ujawniał szczegóły, a otwarty formularz nadal mógł zapisać odpowiedź. Panel pozwalał również pobierać linki.
3. Na granicy terminu odczyt i zapis RSVP traktowały chwilę wygaśnięcia inaczej niż wysyłka zaproszeń.

## Zmiany

Funkcja completeScheduledEvents sprawdza co pięć minut wydarzenia active i starsze wpisy draft z terminem nie późniejszym niż czas serwera. Korzysta z dotychczasowego pola date. Wczytuje po 50 wpisów, zaczynając od najnowszych terminów, i wykonuje do pięciu transakcji równolegle. Przed zapisem ponownie odczytuje dokument i sprawdza profil właściciela. Wspólna logika z eventCommand zapisuje status, historię i powiadomienie w jednej transakcji.

Panel odmawia wydania linku do zakończonego wydarzenia. Publiczny podgląd pokazuje wygaśnięcie bez danych gościa i wydarzenia, a zapis odpowiedzi sprawdza status w transakcji. Odpowiedzi są zamknięte już w chwili osiągnięcia terminu. Wyszukiwanie zaproszenia przez organizatora przy wejściu nadal działa niezależnie od terminu RSVP.

## Ograniczenia i uruchomienie

Przy zaległościach lub awarii aktualizacja może potrwać dłużej niż jeden cykl. Kolejne przebiegi obejmują pozostałe aktywne wpisy. Wydarzenia bez profilu właściciela, poprawnej daty lub tytułu wymagają osobnej weryfikacji. Pierwsze uruchomienie może wygenerować powiadomienia dla starszych wydarzeń. Harmonogram nie wysyła wiadomości e-mail ani SMS.

Test lokalny wywołuje procedurę harmonogramu bezpośrednio na emulatorze Firestore. Nie potwierdza gotowości produkcyjnego indeksu ani uruchomienia Cloud Scheduler. Kolejność wdrożenia opisuje punkt 38 w WDROZENIE_NAPRAW.md.
