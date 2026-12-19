# PartyPass po audycie z 19 grudnia 2026

[Audytem objęto stan sprzed napraw](AUDYT_PARTYPASS_2026-12-19.md). Poniższe kroki dotyczą wdrożenia zmian lokalnych.

## Kolejność wdrożenia

1. Na oddzielnym projekcie testowym Firebase przygotuj Functions, Firestore, Storage i Cloud Scheduler. Zostaw wyłączone przyjmowanie płatności w interfejsie. Jeśli poprzedni klucz trafił do przeglądarki, wymień go przed wdrożeniem.
2. Ustaw sekret poleceniem `firebase functions:secrets:set AUTOPAY_SHARED_KEY` dla właściwego projektu. W konfiguracji Functions ustaw `AUTOPAY_SERVICE_ID` i pełny `AUTOPAY_GATE_URL` z przypisaną ścieżką usługi. Użyj osobnych danych dla testów i produkcji. Flaga interfejsu nie blokuje wywołań funkcji na serwerze.
3. Wdróż Functions i reguły Firestore przed aplikacją. Sprawdź logi funkcji i harmonogram wygaszania planów co 15 minut. Na koncie testowym zweryfikuj usuwanie profilu, wydarzeń i plików po usunięciu użytkownika Firebase Auth. Zachowane zamówienia tracą powiązanie przez userId. Starsze wpisy SMS bez identyfikatora właściciela wymagają osobnego przeglądu.
4. W Autopay ustaw adres HTTPS funkcji `paymentNotification` jako odbiorcę ITN oraz adres powrotu w domenie aplikacji pod `/payment/return`. Integracja obsługuje pojedynczą transakcję w PLN, standardowy zestaw pól bez rozszerzeń i SHA-256 z separatorem pionowej kreski. Porównaj konfigurację usługi z [dokumentacją Autopay](https://developers.autopay.pl/pdf?documentId=663).
5. W testowej wersji frontendu ustaw `VITE_PAYMENTS_ENABLED=true`. Sprawdź zakup, odmowę, opóźnione i powtórzone ITN, odświeżenie strony powrotu i stan planu po ponownym logowaniu. Dopiero po tych próbach powtórz wdrożenie dla właściwego projektu z produkcyjną bramką i włącz sprzedaż w kompilacji produkcyjnej.

## Obsługa zamówień

Zakup jest jednorazowy. Pro kosztuje 29 zł za miesiąc lub 290 zł za rok, Enterprise odpowiednio 99 zł lub 990 zł. Potwierdź cennik przed startem. Wybór przy rejestracji zapisuje preferencję. Dopiero potwierdzenie serwerowe aktywuje plan. Dotychczasowe płatne konta bez paidUntil wymagają osobnej decyzji o migracji.

Monitoruj zamówienia z requiresReview równym true. Jeśli klient opłaci dwa różne plany, drugi wymaga ręcznego rozliczenia z operatorem. Sprawdź obie wpłaty przed przyznaniem dostępu lub zwrotem. Ponowienie powiadomienia po wygaśnięciu pierwszego planu nie rozwiąże konfliktu.
