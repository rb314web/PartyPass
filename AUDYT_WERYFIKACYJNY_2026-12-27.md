# PartyPass — ponowna analiza z 27 grudnia 2026

Analiza obejmuje lokalny stan projektu na bazie 39c915c z 62 zmienionymi lub nowymi ścieżkami. Priorytety wynikają z ryzyka dla odbiorców. Przed włączeniem obu trybów przypomnień równocześnie zalecam zamknięcie P1.

## P1 — dwa przypomnienia dla jednego gościa

Na emulatorze Firestore ustawiłem wydarzenie za 23 godziny i 59 minut oraz przypomnienie dzień wcześniej. Gość otrzymał wcześniej zaproszenie i jeszcze nie odpowiedział. Zatrzymałem odpowiedź atrapy EmailJS na ręczne przypomnienie, uruchomiłem harmonogram i dopiero potem zwolniłem odpowiedź. Obie ścieżki zgłosiły po jednym sukcesie. Atrapa zarejestrowała dwa żądania na ten sam adres.

[Wysyłka ręczna](functions/src/invitations.ts#L287) rezerwuje operację w manualEmail.reminder i emailDispatches. [Zapis historii](functions/src/invitations.ts#L463) następuje po żądaniu do dostawcy. [Harmonogram](functions/src/reminders.ts#L99) używa osobnego klucza w invitationLogs i w transakcji pomija trwającą wysyłkę ręczną.

Obie ścieżki powinny w transakcji rezerwować ten sam termin przypomnienia dla wydarzenia i gościa przed kontaktem z dostawcą. Test regresji powinien wymuszać obie kolejności startu oraz brak odpowiedzi dostawcy. Oczekiwane jest jedno żądanie. Celową ponowną wysyłkę należy obsłużyć oddzielnie.

## P2 — wznowienie rozszerza listę odbiorców

W teście hooka wybrałem 25 z 26 osób. Zasymulowałem [wynik usługi](src/services/firebase/invitationService.ts#L141) dla 10 sukcesów, 10 nieznanych wyników i 5 nierozpoczętych wysyłek. Przed zamknięciem panel wskazywał 5 osób do ponowienia. [Hook usuwa zapis postępu](src/components/dashboard/Events/InvitationManager/useInvitationManager.ts#L412) również po częściowym wyniku.

Gdy serwer zapisał tylko pierwsze 10 sukcesów, [po ponownym otwarciu](src/components/dashboard/Events/InvitationManager/useInvitationManager.ts#L128) panel zaznaczył 16 osób, w tym 10 z nieznanym wynikiem i jedną celowo pominiętą. Wysłanie wymaga kolejnego kliknięcia. Test potwierdza błędny wybór, bez dowodu na doręczenie.

Zachować pierwotne identyfikatory i wynik każdej partii do rozliczenia operacji. Po otwarciu automatycznie zaznaczyć tylko 5 nierozpoczętych wysyłek. Wyniki nieznane sprawdzić po stronie serwera.

## P2 — jeden oczekujący odbiorca blokuje całą grupę

W teście hooka jeden gość był gotowy, drugi miał manualEmail.invitation.status równy pending. [Zaznacz widocznych](src/components/dashboard/Events/InvitationManager/useInvitationManager.ts#L210) wybrało obu. Przycisk pozostawał aktywny, a [kontrola przed wysłaniem](src/components/dashboard/Events/InvitationManager/useInvitationManager.ts#L307) zatrzymała całą grupę. Usługa otrzymała zero wywołań.

Ujednolicić regułę dostępności dla pól wyboru, zaznaczania grupowego i przycisku. Pokazać przyczynę pominięcia. Test powinien potwierdzić wysyłkę tylko do gotowej osoby i zachowanie blokady przy nieznanym wyniku.

## P3 — zmiana wysokości formularza kontaktowego na małym ekranie

[Test formularza](e2e/landing.spec.ts#L75) dwukrotnie wykazał wzrost wysokości z 437,953125 do 457,453125 px po walidacji pustego formularza przy szerokości ekranu 320 px. Sprawdzić zawijanie komunikatów i zarezerwować miejsce na błędy. Przy 1440 px pierwszy przebieg wykazał różnicę szerokości około 0,000061 px. Warto zastosować tolerancję poniżej 1 px, która nadal wykryje zmianę o 19,5 px.

## Weryfikacja

Publiczne testy Chromium przeszły w 22/24 przypadkach przy dwóch procesach i w 23/24 przy jednym. W drugim przebiegu pozostał błąd przy 320 px.

Lint, kompilacje aplikacji i funkcji oraz git diff --check zakończyły się powodzeniem. Przeszło 249/249 testów frontendu, 22/22 testów funkcji i 8/8 scenariuszy RSVP. Pokrycie linii frontendu wyniosło 20,22%. Dodatkowe próby diagnostyczne były tymczasowe. Po zmianie adresu serwer pominął wysyłkę. Po przekroczeniu czasu odpowiedzi ponowna próba nie wywołała dostawcy drugi raz.

Środowisko lokalne używało Node 24, konfiguracji demonstracyjnej, Chromium i emulatorów Firebase. CI używa Node 22. Brak konfiguracji SMS. Bez testów produkcji i rzeczywistych doręczeń.
