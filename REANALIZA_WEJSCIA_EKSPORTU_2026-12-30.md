# PartyPass — lista wejściowa i eksport zaproszeń

30 grudnia 2026

## Ustalenia i poprawki

- Przy jednej parze i dwóch kandydatach do jednego dodatkowego miejsca panel wejścia pokazywał dwa miejsca. Teraz korzysta z tego samego licznika co szczegóły wydarzenia. Pokazuje trzy miejsca, wskazuje jedno sporne i pozwala oznaczyć obecność wyłącznie dla rozpoznanych zaproszeń.
- Panel wejścia i CSV podawały wspólny status zaproszenia bez wskazania, kto z pary zgłosił udział. Oba widoki uwzględniają identyfikatory uczestników. Przy niejednoznacznej odpowiedzi jednej osoby pokazują informację o braku wskazania. Status „Może” pozostaje widoczny oddzielnie od liczby zgłoszonych osób.
- Eksport wykrywał konflikt na świeżo pobranej liście, ale panel nadal wyświetlał poprzednią listę. Teraz wynik odczytu aktualizuje listę oraz liczniki także wtedy, gdy pobranie pliku zostaje wstrzymane.
- Po zakończeniu odczytu kodu QR panel sprawdza zaproszenie na ostatniej liście odebranej przez stanowisko. Wpisy sporne są wyłączone z wyboru.

## Zgodność

CSV nadal zawiera jeden wiersz na zaproszenie. Pomiędzy datą zaproszenia i obecnością pojawiły się liczba miejsc, osoba towarzysząca, liczba osób według RSVP i uczestnicy według RSVP. Brak odpowiedzi pozostawia liczbę osób według RSVP pustą, a odmowa daje zero. Kolumna „Na miejscu” nadal opisuje faktyczne wejścia. Zmiany dotyczą panelu i nie wymagają migracji danych.
