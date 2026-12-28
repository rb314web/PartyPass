# PartyPass — kilka par w jednym wydarzeniu i diety w panelu

28 grudnia 2026 · lokalne zmiany na bazie aa0b771 · Node.js 22.24.0

## Stan po poprawkach lokalnych

Wszystkie 11 scenariuszy przeszło na emulatorze. Przy kolizji imion partnerów niedostępny link pozostał nieaktywny, a panel i kopia pokazały cztery miejsca. W wydarzeniu mieszanym panel, baza i kopia miały po pięć miejsc. Osobny link drugiego gościa pozostał aktywny także po usunięciu drugiej pary. Duplikat pierwszego partnera nie pojawia się już na liście, więc próby zapisu statusu i wejścia wykonano z poprzednim wyborem. Obie operacje zostały odrzucone.

Diety wyświetlane w szczegółach i historii kontaktu zgadzają się z RSVP we wszystkich czterech wariantach. Testy projektu obejmują również udział samego partnera i potwierdzenie jednej osoby bez wskazania nazwiska.

Poniższe wyniki opisują stan przed naprawą. Zasady rozstrzygania i ograniczenia są w [instrukcji wdrożenia](WDROZENIE_NAPRAW.md).

## P1 — dodanie drugiego partnera przywraca wcześniej niedostępny link RSVP

Przygotowałem parę z partnerem Jan Test, dodatkowy starszy dokument Jana z osobnym tokenem i pojedyncze zaproszenie dla drugiego kontaktu. Wszystkie wpisy miały tę samą datę zaproszenia. Starszy dokument był oczekujący, bez danych kontaktowych, składu i jawnej liczby miejsc. Początkowo panel i baza wskazywały trzy miejsca. Podgląd dodatkowego linku zwracał null. Dokument nie miał jeszcze trwałego oznaczenia legacyCompanionOf.

Po dodaniu partnera Jan Test do drugiego kontaktu przez organizatora lub przez RSVP licznik wzrósł do czterech. Panel oraz kopia miały po pięć miejsc. Dodatkowy link zaczął zwracać dane i przyjął odpowiedź accepted. Przy innym imieniu drugiego partnera pozostał niedostępny i wszystkie trzy liczniki wskazały cztery.

[Symulacja zmiany](functions/src/legacyLinks.ts#L97) pomija kandydata już dopasowanego do pierwszej pary. Zbiór wpisów do utrwalenia obejmuje tylko zmieniane zaproszenia i ich dotychczasowe dopasowania. Po zapisie [dwa dopasowania](functions/src/legacyInvitations.ts#L101) wystarczają do ponownego pokazania wpisu. [Podgląd](functions/src/rsvp.ts#L771) i [odpowiedź](functions/src/rsvp.ts#L689) korzystają z wyniku ponownej klasyfikacji.

Przed zmianą sprawdzić także dopasowania należące do innych par, których wynik zmieni nowy skład. Zachować wcześniejsze jednoznaczne powiązanie i wycofać jego tokeny. W przypadkach nierozstrzygniętych wymagać weryfikacji przed przyjęciem odpowiedzi.

## P1 — zmiana przy jednej parze ukrywa osobne zaproszenie przy drugiej

Wydarzenie ma limit pięciu miejsc, dwie pary i po jednym starszym wpisie pasującym do każdego partnera. Pierwszy dodatkowy wpis jest kopią partnera bez tokenu. Drugi to osobne, policzone zaproszenie z własnym tokenem. Oba wpisy są oczekujące i poza tokenem mają taki format jak w poprzedniej próbie. W bazie jest pięć miejsc.

Panel na początku pokazał sześć miejsc. Próba skopiowania listy zakończyła się błędem resource-exhausted. Link drugiego wpisu działał. W trzech niezależnych próbach wystarczyło zarejestrować wejście pierwszego dodatkowego wpisu, potwierdzić jego status lub wymienić partnera pierwszej pary. W każdej próbie drugi wpis znikał z panelu i jego link przestawał działać. Po usunięciu drugiej pary ten wpis otrzymał trwałe oznaczenie legacyCompanionOf.

[Porównanie z licznikiem wydarzenia](functions/src/legacyInvitations.ts#L128) przy jednym brakującym miejscu odrzuca wszystkie powiązania. Gdy pierwszy wpis staje się widoczny z innego powodu, kontrola przestaje chronić drugi. [Kopiowanie](functions/src/events.ts#L182) sumuje wszystkie widoczne wpisy. [Utrwalenie](functions/src/legacyLinks.ts#L130) może następnie zapisać przypadkowe przypisanie.

Rozstrzygać oddzielnie każdą grupę. Globalny licznik nie określa, którego gościa dotyczy dodatkowe miejsce. Jeśli danych nie wystarcza do ustalenia tożsamości, wyświetlić konflikt do rozstrzygnięcia i nie zatwierdzać automatycznie powiązania kosztem osobnego zaproszenia.

## P2 — szczegóły wydarzenia i historia kontaktu pomijają diety starszej pary

Ustawiłem dietę kontaktu „bez jaj” oraz dietę partnera „stara”. Po ręcznym potwierdzeniu obojga przez updateGuestStatus porównałem readInvitation, wynik funkcji wyświetlającej dietę w szczegółach i dane historii kontaktu.

| Dane zaproszenia | RSVP | Szczegóły i historia |
| --- | --- | --- |
| Brak partyMembers, partner w plusOneDetails | Obie diety | Puste pole |
| Brak pola diety pierwszej osoby | Obie diety | Tylko dieta partnera |
| Pełny skład | Obie diety | Obie diety |
| Jawnie wyczyszczona dieta pierwszej osoby | Tylko dieta partnera | Tylko dieta partnera |

[RSVP](functions/src/rsvp.ts#L825) odtwarza uczestników z kontaktu i danych partnera. [Szczegóły](src/components/dashboard/Events/EventDetails/EventDetails.tsx#L703) i [historia](src/services/firebase/eventGuestService.ts#L528) przekazują niepełny skład do [formatowania diety](functions/src/invitationDiet.ts#L33). Ujednolicić odtwarzanie składu przed formatowaniem. Zachować różnicę między brakiem pola i pustym tekstem oraz uwzględnić, kto przychodzi.

## Zakres

Jedenaście różnych scenariuszy, osiem rozbieżności i trzy zgodne kontrole. Cztery warianty diet sprawdziłem najpierw na przygotowanym statusie, następnie przez ręczne potwierdzenie w usłudze panelu. Obie serie dały ten sam wynik dla szczegółów. Powtórzeń nie wliczam osobno.

Użyłem tymczasowych testów na syntetycznych danych w emulatorze Firestore, funkcji projektu, usług klienta z uprawnieniami organizatora i atrapy wysyłki. Sprawdziłem dane i funkcję formatującą używaną przez widok. Nie uruchamiałem przeglądarki ani pełnego zestawu regresji. Kompilacja funkcji i git diff --check przeszły. Nie badano danych produkcyjnych.
