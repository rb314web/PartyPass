# PartyPass — zmiana terminu i wznowienie wydarzenia

31 grudnia 2026

## Ustalenia

Zapis przyszłej daty zakończonego wydarzenia pozostawiał status zakończenia bez możliwości ponownego otwarcia w edytorze. W efekcie organizator widział nowy termin, ale nie mógł wystawiać linków RSVP. Ponadto formularz zapisywał wartości odczytane przy otwarciu, nawet gdy inna karta zmieniła już termin lub status.

## Zmiany

- W edytorze zakończonego wydarzenia z przyszłą datą można świadomie wybrać wznowienie. Domyślnie opcja pozostaje wyłączona. Zmiana daty lub godziny wymaga ponownego zaznaczenia. Wydarzenia anulowane nie otrzymują tej opcji.
- Data i status zapisują się w jednej transakcji. Reguła Firestore sprawdza przyszły termin przy przejściu z completed na active według czasu serwera.
- Edytor i ustawienia w szczegółach porównują dane odczytane przy otwarciu z aktualnymi wartościami zapisywanych pól oraz statusem. Konflikt wstrzymuje zapis. Przed odświeżeniem strony warto skopiować własne zmiany z formularza. Zmiany samych liczników gości nie unieważniają formularza.
- Wznowienie zachowuje gości, odpowiedzi i odnotowane wejścia. Nie wysyła automatycznie nowych linków ani nie przedłuża starych. Nadal ważne linki mogą ponownie przyjmować odpowiedzi. Jeśli termin RSVP minął, edytor wyświetla ostrzeżenie.

## Wdrożenie

Kolejność i scenariusz kontroli opisuje punkt 39 w WDROZENIE_NAPRAW.md. Nie ma migracji ani automatycznego wznowienia starszych wydarzeń. Dostępność opcji w formularzu zależy od czasu urządzenia, a decyzję o dopuszczeniu zapisu podejmuje Firestore.
