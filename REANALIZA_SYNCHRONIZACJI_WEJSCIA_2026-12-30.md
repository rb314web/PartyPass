# PartyPass — synchronizacja stanowiska wejścia

30 grudnia 2026

## Zakres zmian

- Stanowisko reaguje na anulowanie wydarzenia. Dotychczas zapis odrzucała transakcja, ale operator nadal widział aktywne przyciski. Teraz panel zatrzymuje skanowanie, ukrywa listę i wyjaśnia przerwę. Po wznowieniu wydarzenia można wrócić do pracy. Usunięcie dokumentu lub błąd nasłuchu blokuje obsługę do ponownego otwarcia.
- Wcześniej zmiany liczby miejsc lub osobnych linków bez modyfikacji dokumentów gości nie uruchamiały przeliczenia listy. Teraz stanowisko śledzi dokument wydarzenia i przy starszych wpisach także linki tego wydarzenia. Wykorzystuje otrzymane dane do dopasowania zaproszeń. Przy zamknięciu panelu odłącza nasłuchy.
- Wybór z kodu QR uwzględnia wersję składu zaproszenia. Zmiana składu podczas rozpoznawania kodu lub po wyborze wymaga ponownego skanowania. Kod służy do wyszukiwania. Samo skanowanie nie zapisuje obecności.

## Wdrożenie

Zmiany obejmują panel organizatora. Nie wymagają migracji dokumentów ani zmian reguł Firestore. Nasłuch wydarzenia i linków może zwiększyć liczbę odczytów. Weryfikacja obejmuje pracę na lokalnych emulatorach, bez pomiarów kosztów produkcyjnych.
