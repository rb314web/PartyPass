# PartyPass — odpowiedzi RSVP po zmianach składu

28 grudnia 2026 · lokalny emulator Firestore · Node.js 22.24.0

## Stan po naprawie

Naprawiono lokalnie wszystkie cztery problemy. [Serwer](functions/src/rsvp.ts#L673) sprawdza wersję odpowiedzi po rozpoznaniu identycznego ponowienia. [Formularz](src/pages/RSVP/RSVP.tsx) pozwala odświeżyć odpowiedź po konflikcie. Przy usunięciu lub wymianie partnera [edycja składu](functions/src/events.ts) usuwa wspólne uwagi i notatkę, zachowując indywidualną dietę pierwszej osoby. W starszych parach bez zapisanych uczestników wspólne uwagi nie są kopiowane do diety głównego kontaktu.

[Wspólna walidacja](functions/src/rsvpLimits.ts) odrzuca zbyt długi tekst przed zapisem. Limit dla diety uczestnika pary i osoby towarzyszącej wynosi 500 znaków. Dla diety na pojedynczym zaproszeniu, uwag grupowych i notatki wynosi 2000 znaków.

Przeszły 53 testy backendu na emulatorze Firestore, 264 testy Vitest i 5 scenariuszy RSVP w Chromium z atrapami wywołań Firebase. Pierwsza próba nowego scenariusza przeglądarkowego sprawdzała szerokość 360 px na domyślnym ekranie komputera. Po ustawieniu mobilnego rozmiaru okna cały zestaw RSVP przeszedł. Sprawdzono TypeScript, ESLint, kompilację funkcji i kompilację Vite z demonstracyjną konfiguracją Firebase. Nie wdrażano zmian ani nie migrowano istniejących danych.

## Wyniki audytu sprzed naprawy

Kompilacja funkcji i 48 testów backendu przeszły, w tym [pięć testów ostatnich poprawek](functions/party-rsvp.test.cjs#L611). Cztery dodatkowe próby zakończyły się rozbieżnością między oczekiwanym i zapisanym wynikiem. Każda korzystała z osobnego wydarzenia, pomocnika invite i atrapy EmailJS. Próby uruchomiono poza repozytorium. Przejrzano kod formularza bez uruchamiania przeglądarki. Nie zmieniano kodu aplikacji ani produkcji.

## P1 — starsza odpowiedź nadpisuje nowszą

Dwa odczyty tego samego zaproszenia pojedynczego. Najpierw wysłano potwierdzenie, później odmowę z notatką, następnie ponowiono pierwsze żądanie. Wynik to accepted, pusta notatka, licznik potwierdzonych równy 1 i trzy powiadomienia. Zmiana składu nie była potrzebna.

[Formularz](src/pages/RSVP/RSVP.tsx#L267) wysyła partyVersion. [Transakcja](functions/src/rsvp.ts#L473) sprawdza skład, ale jedynie zwiększa replyVersion. [Porównanie treści](functions/src/rsvp.ts#L657) eliminuje identyczne ponowienie tylko wtedy, gdy dane nadal są takie same.

Zalecam zwracać wersję odpowiedzi w podglądzie i sprawdzać ją w transakcji. Przy identycznym bieżącym stanie potwierdzić sukces bez powiadomienia. Przy konflikcie pokazać aktualną odpowiedź i umożliwić świadomy ponowny zapis.

## P1 — uwagi o poprzednim partnerze trafiają do kolejnego zgłoszenia

Jan jako jedyny potwierdził obecność. Uwagi grupowe zawierały „Jan bez mleka”, a notatka „Jan prosi o transport”. Po wymianie Jana na Adama [zmiana składu](functions/src/events.ts#L481) ustawiła pending i zachowała oba teksty. Po potwierdzeniu samego Adama z wartościami [wstępnie wypełnionymi przez formularz](src/pages/RSVP/RSVP.tsx#L211) atrapa odebrała „Adam Test” z dietą „Jan bez mleka”.

Przy wymianie drugiej osoby wymagać ponownego potwierdzenia wspólnych uwag i notatki. Zachować indywidualną dietę pierwszej osoby. Sprawdzić również usunięcie drugiego miejsca i ponowne dodanie partnera.

## P2 — starsze zaproszenie przypisuje wspólną uwagę pierwszej osobie

Dla pary bez partyMembers wpisano „uwaga dla grupy” w rsvpDietaryRestrictions przy pustej diecie kontaktu. Podgląd zwrócił ten sam tekst jako grupowy i indywidualny. Po wyczyszczeniu pola grupowego i potwierdzeniu tylko Ali wiadomość nadal zawierała „Ala Test — uwaga dla grupy”.

[Odtwarzanie uczestników](functions/src/rsvp.ts#L197) i [rozpoznawanie uwag grupowych](functions/src/invitationDiet.ts#L17) niezależnie interpretują ten sam wpis. Zalecam klasyfikować go raz dla podglądu i zapisu oraz sprawdzić wynik po ponownym odczycie.

## P2 — zapis obcina końcówkę diety bez ostrzeżenia

Wysłano 500 znaków oraz „ bez mleka”. Zapisano 500 z 510 znaków. Powiadomienie nie zawierało końcowej informacji. [Pole formularza](src/pages/RSVP/RSVPPartyAttendance.tsx#L54) nie wskazuje limitu. [Serwer](functions/src/rsvp.ts#L561) stosuje slice bez sygnalizowania utraty treści.

Zalecam wspólny limit i jawny błąd przed zapisem. Sprawdzić wartości graniczne oraz pola osoby towarzyszącej i uwag grupowych.
