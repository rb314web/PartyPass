# PartyPass — przegląd aplikacji z 19 grudnia 2026

**Rekomendacja** — przed uruchomieniem sprzedaży należy domknąć rozliczenia i nadawanie uprawnień. Przed udostępnieniem usuwania konta trzeba zweryfikować pełny cykl usunięcia danych. Najpierw należy naprawić te ścieżki, później rozszerzać interfejs.

Przegląd dotyczy lokalnej wersji roboczej, włącznie z niezacommitowanymi zmianami. Obejmuje kod React, usługi Firebase, funkcje serwerowe, reguły danych, testy i konfigurację wdrożeniową. Nie wykonywałem operacji na kontach produkcyjnych, faktycznych płatności ani wysyłek. Ustalenia na temat integracji wynikają z kodu repozytorium. Zewnętrzny serwer lub dodatkowe procesy wdrożone poza nim mogą zmieniać ocenę.

## P0 — przed uruchomieniem produkcyjnym

| Obszar | Ustalenie | Kryterium odbioru |
|---|---|---|
| Autopay | Konfiguracja klienta odwołuje się do sekretu sprzedawcy. Vite włącza zmienne z tym prefiksem do kodu przeglądarki. Nie potwierdzono publikacji rzeczywistego klucza. W repozytorium nie widać serwerowego odbioru potwierdzeń Autopay. [Klient](src/services/autopayService.ts#L5), [Vite](vite.config.ts#L7), [funkcje](functions/src/index.ts#L6) | Sekret znajduje się tylko na serwerze. Serwer wyznacza cenę, potwierdza transakcję i obsługuje powtórne powiadomienia bez powielania operacji. Jeżeli klucz kiedykolwiek trafił do opublikowanego pakietu, należy go wymienić. |
| Plany | Rejestracja e-mail i Google zapisuje wybrany plan jako bieżący. Aplikacja używa go do obliczania limitów. Widok powrotu z płatności odczytuje status i zmienia komunikat. [Rejestracja](src/services/firebase/authService.ts#L83), [Google](src/services/firebase/authService.ts#L186), [limity](src/components/dashboard/Settings/PlanSettings/PlanSettings.tsx#L57), [powrót](src/pages/PaymentReturn/PaymentReturn.tsx#L29) | Oddzielić wybrany plan od aktywnych uprawnień. Sprawdzić nową rejestrację, anulowanie, odmowę, sukces i odświeżenie po płatności. Ewentualny okres próbny powinien mieć jawną datę zakończenia. |
| Usuwanie konta | Profil jest kasowany przed zakończeniem pozostałych operacji. Procedura pomija kontakty, ustawienia, tokeny RSVP i historię wysyłek. Przerwanie sekwencji może zostawić niepełne konto. [Procedura](src/services/firebase/authService.ts#L366), [komunikat](src/components/dashboard/Settings/SecuritySettings/SecuritySettings.tsx#L290) | Ujednolicić ścieżki Profil i Bezpieczeństwo. Wprowadzić wznawialne zadanie serwerowe i potwierdzenie wyniku. Na emulatorze sprawdzić każdą kolekcję, pliki oraz przerwanie i ponowienie operacji. |

## P1 — poprawność działania

| Obszar | Ustalenie i zalecenie |
|---|---|
| Faktury | [PlanSettings](src/components/dashboard/Settings/PlanSettings/PlanSettings.tsx#L394) wstawia trzy przykładowe opłacone faktury przy braku danych, a niżej pokazuje „Brak faktur”. Przyciski pobierania nie mają obsługi. Rozdzielić stany pusty, ładowanie i błąd. Wyświetlać wyłącznie dokumenty przypisane do konta. |
| Nawigacja po płatności | [PaymentReturn](src/pages/PaymentReturn/PaymentReturn.tsx#L67) wysyła na Ustawienia z parametrem stanu plan. [Router](src/pages/Dashboard/Dashboard.tsx#L79) ma osobną trasę /dashboard/plan. Przekierować tam i odświeżyć profil. Dla statusu oczekującego ograniczyć czas odpytywania i zatrzymywać je po opuszczeniu strony. |
| Wydarzenia | [Błąd subskrypcji](src/services/firebase/eventService.ts#L1110) jest przekazywany jako pusta lista. Użytkownik może uznać, że wydarzenia zniknęły. Zachować ostatni poprawny wynik, pokazać błąd i możliwość ponowienia. |
| Powiadomienia | [Harmonogram](src/services/notificationTriggers.ts#L125) jedynie zapisuje komunikat w konsoli. [Preferencje SMS](src/components/dashboard/Settings/NotificationSettings/NotificationSettings.tsx#L180) można zapisywać, choć test informuje o braku wysyłki. Oznaczyć niedostępne opcje przed zapisem. Osobna funkcja wysyłania zaproszeń SMS istnieje. |
| Analityka RSVP | [Widżet](src/services/firebase/analyticsService.ts#L298) zlicza metrykę guest_responded. [Publiczna obsługa RSVP](functions/src/rsvp.ts#L445) aktualizuje zaproszenie i aktywność, ale nie znalazłem tam zapisu tej metryki. Sprawdzić zgodność widżetu z odpowiedziami z publicznego linku, w tym zmianą odpowiedzi. |
| Aktywności | [Usunięcie wydarzenia](src/services/firebase/eventService.ts#L492) zostawia wpis z identyfikatorem usuniętego obiektu. [Kliknięcie wpisu](src/components/dashboard/Activities/Activities.tsx#L70) prowadzi do jego szczegółów. Dla takich wpisów wyświetlić zachowaną nazwę i wyłączyć odsyłacz. |
| Wyszukiwarka | [Wyszukiwanie](src/services/searchService.ts#L102) przechodzi wszystkie strony wydarzeń, a [kontakty](src/services/firebase/contactService.ts#L193) są pobierane w całości. Limit dotyczy wyniku, nie liczby odczytów. Usunąć logowanie danych kontaktowych, ograniczyć powtarzane pobieranie i zmierzyć odczyty na dużym koncie. |
| Prywatność wyszukiwania | [Pole](src/pages/Search/Search.tsx#L216) aktualizuje URL przy wpisywaniu, a [historia](src/services/searchService.ts#L245) używa wspólnego klucza przeglądarki. Nie znaleziono widocznej listy korzystającej z tej historii. Usunąć zbędny zapis lub oddzielić konta i czyścić historię przy wylogowaniu. |

## P2 — jakość i wdrożenie

- W [teście rejestracji](e2e/landing.spec.ts#L22) ograniczyć wybór przycisku do sekcji hero. Nagłówek prowadzi do /register, hero dodaje plan=starter. Obie ścieżki domyślnie wybierają Starter. Osobna próba w Chromium potwierdziła poprawny adres przycisku w hero.
- [Test kontaktu](e2e/landing.spec.ts#L38) może trafić na element wymieniany podczas ładowania sekcji. Poczekać na właściwy formularz i dopiero wtedy sprawdzać walidację.
- Uzupełnić testy przeglądarkowe o panel po zalogowaniu, obsługę błędu subskrypcji, RSVP grupowe, płatności na środowisku testowym oraz usuwanie konta na emulatorze. Obecne testy Playwright obejmują stronę publiczną.
- ESLint wskazał dwie zależności hooków do sprawdzenia w [Analytics](src/components/dashboard/Analytics/Analytics.tsx#L373) i [EditEvent](src/components/dashboard/Events/EditEvent/EditEvent.tsx#L246).
- Funkcje deklarują Node 22. Lokalny test wykonano na Node 24.21.0. Przed wydaniem powtórzyć na wersji docelowej.

## Wyniki sprawdzeń

| Sprawdzenie | Wynik |
|---|---|
| Vitest | 172/172 w 42 plikach |
| TypeScript aplikacji i kompilacja Functions | Przeszły |
| Testy SMS z atrapami usług | 2/2 |
| Lokalny emulator Firestore | 3/3, w tym cykl życia kontaktu, limity, reguły dostępu i równoległe operacje |
| ESLint | 0 błędów, 2 ostrzeżenia |
| Playwright na serwerze deweloperskim | 5/6. Test kontaktu przerwany podczas wymiany elementu DOM |
| Playwright na pakiecie testowym | 5/6. Niejednoznaczny wybór przycisku rejestracji. Kontakt przeszedł |
| Standardowe npm run build | Przerwane przez brak konfiguracji FIREBASE_API_KEY w lokalnym środowisku. Vite wymaga też PROJECT_ID i APP_ID |
| Kompilacja z testowymi identyfikatorami Firebase | Przeszła w oddzielnym katalogu tymczasowym. Około 4,5 MB całego katalogu, nie jest to rozmiar pierwszego pobrania |

Nie zweryfikowano działania produkcyjnych usług zewnętrznych. Wyniki nie potwierdzają gotowości do obsługi prawdziwych płatności.
