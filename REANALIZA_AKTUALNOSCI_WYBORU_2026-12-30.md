# PartyPass — aktualność wyboru organizatora podczas weryfikacji zaproszeń

30 grudnia 2026 · lokalna analiza i naprawy

## Co wykazały próby

Przed zmianami trzy próby na emulatorze zakończyły się nieoczekiwanym przyjęciem wyboru. W każdej próbie organizator miał do rozstrzygnięcia dwa wpisy tej samej pary i jedno osobne miejsce.

- Po zmianie imienia głównego gościa stara karta mogła nadal zatwierdzić powiązanie.
- Po wydaniu dodatkowego linku do wpisu stara karta mogła go unieważnić, choć organizator otworzył okno przed jego wydaniem.
- Dwukrotne przesłanie tego samego identyfikatora przy jednym miejscu było akceptowane, ponieważ serwer usuwał powtórzenia przed sprawdzeniem liczby wpisów.

## Zmiany

[Wspólna funkcja](functions/src/legacyInvitations.ts) wylicza wersję wyboru na podstawie spornych wpisów, składu pasujących zaproszeń, liczby miejsc i dokumentów ich linków. Kolejność wyników Firestore nie wpływa na wersję. Do polecenia trafia skrót danych. Formularz nie przekazuje w nim samych wartości tokenów.

[Transakcja](functions/src/legacyLinks.ts) porównuje wersję przed zapisem. Odrzuca też brak wersji i zduplikowane identyfikatory. Po odrzuceniu [panel](src/components/dashboard/Events/EventDetails/InvitationConflict.tsx) odświeża listę i wymaga ponownego wyboru.

## Zakres kontroli

Testy obejmują zmianę imienia, dodanie linku w starszym formacie, wymianę tokenu w tym samym dokumencie, brak wersji oraz powtórzone identyfikatory. Po odrzuceniu zapisu sprawdzane jest ponowne rozstrzygnięcie po odświeżeniu. Dane są syntetyczne. Kontrola dotyczy wyboru spornych wpisów i nie naprawia wcześniejszych zmian w danych historycznych.

## Wyniki po poprawkach

Przeszły wszystkie 402 testy, w tym 284 testy frontendu, 98 backendu i 20 w Chromium. Test integracyjny potwierdził, że po wydaniu dodatkowego linku stary wybór nie usuwa linków, panel prosi o ponowną decyzję, a świeży wybór zapisuje się poprawnie. TypeScript, ESLint, kompilacja produkcyjna i git diff --check zakończyły się poprawnie.
