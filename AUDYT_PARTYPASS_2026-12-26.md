# Audyt PartyPass z 26 grudnia 2026

Przegląd obejmuje lokalną wersję roboczą na bazie `ba91a1a`, w tym niezacommitowane zmiany Planu i Ustawień. **Przed szerszym uruchomieniem sprzedaży zalecam zamknąć trzy problemy P1.** Najpierw należy przywrócić spójne działanie e-maili RSVP. Zwykła zmiana preferencji może spowodować utratę powiadomień bez widocznego błędu.

## P1 — wysoki priorytet

### 1. Zapis wyglądu może wyciszyć e-maile o odpowiedziach gości

**Odtworzone na atrapie Firestore.** Na nowym koncie [zapis wyglądu](src/services/firebase/userSettingsService.ts#L231) tworzy dokument zawierający tylko dane wyglądu i metadane. Podobny zapis wykonuje [zmiana języka](src/hooks/useLanguage.tsx#L90). [Panel](src/services/firebase/userSettingsService.ts#L130) uzupełnia brakujące powiadomienia wartościami domyślnymi. [Serwer](functions/src/rsvp.ts#L224) dopuszcza wysyłkę przy braku dokumentu, ale odrzuca ją przy braku sekcji e-mail w istniejącym dokumencie. [Obsługa RSVP](functions/src/rsvp.ts#L307) kończy wtedy wysyłkę. Problem dotyczy informacji dla organizatora, nie samego zapisu odpowiedzi.

| Stan dokumentu | Przełącznik w panelu według kodu | Decyzja serwera w próbie |
|---|---|---|
| Brak dokumentu | Włączony | Zezwala |
| Tylko wygląd | Włączony | Pomija |
| Jawnie włączony e-mail i odpowiedzi gości | Włączony | Zezwala |
| Jawnie wyłączony e-mail | Wyłączony | Pomija |

Ujednolicić wartości domyślne. Zachować każdą jawną odmowę w polach `enabled`, `guestResponses` i `rsvpUpdates`. Dodać test obejmujący zmianę wyglądu przed pierwszym zapisem ustawień powiadomień i po wyłączeniu e-maili. Sama zmiana wyglądu powinna pozostawić decyzję bez zmian.

### 2. Zakup Pro nie gwarantuje reklamowanych SMS-ów

[Strona oferty](src/i18n/locales/pl.json#L282) i [cennik](src/i18n/locales/pl.json#L327) przypisują SMS do Pro. [Wysyłka](functions/src/sms.ts#L35) wymaga osobnego wpisu konta na liście w konfiguracji. [Aktywacja planu](functions/src/billing.ts#L178) zmienia profil bez synchronizacji tej listy. [Panel wysyłki](src/components/dashboard/Events/InvitationManager/DeliveryPanel.tsx#L152) opisuje usługę przed sprawdzeniem dostępności. Nie weryfikowano listy kont w środowisku produkcyjnym.

Ustalić, czy SMS jest dodatkiem aktywowanym osobno, czy częścią Pro. Do tego czasu doprecyzować warunki w obu językach i pokazać dostępność przed wyborem odbiorców. Sprawdzić nowe konto Pro, wygaśnięcie planu i konto bez aktywacji SMS.

### 3. Konflikt dwóch opłaconych zamówień może wyglądać jak zwykłe oczekiwanie

[Utworzenie zamówienia](functions/src/billing.ts#L45) sprawdza aktualny plan. Jeśli klient otworzy dwa zakupy różnych planów przed potwierdzeniem pierwszego, obydwa mogą powstać. Przy potwierdzeniu drugiego [serwer oznacza konflikt](functions/src/billing.ts#L152) przez `requiresReview` i zachowuje dotychczasowy status. [Klient](src/services/autopayService.ts#L16) pomija tę flagę. Dla statusu pending [strona powrotu](src/pages/PaymentReturn/PaymentReturn.tsx#L48) zaleca ponowne sprawdzenie historii, która nadal pokaże „Oczekuje”. [Procedura operacyjna](WDROZENIE_NAPRAW.md#L26) przewiduje ręczne rozliczenie.

Pokazać „Wymaga weryfikacji” z numerem zamówienia i ścieżką kontaktu w obu widokach. Rozważyć ponowne wykorzystanie otwartego zamówienia z określonym czasem ważności. Test na emulatorze powinien obejmować dwa różne zakupy, obie kolejności potwierdzeń oraz ponowienie powiadomienia.

## P2 — spójność działania

| Problem i dowód | Zalecenie i kryterium odbioru |
|---|---|
| **Nieaktualna liczba kontaktów.** [Dodanie i usunięcie](src/components/dashboard/Contacts/Contacts.tsx#L345) zmieniają listę, a [import](src/components/dashboard/Contacts/ImportContacts/ImportContacts.tsx#L146) odświeża klucze contacts. [Plan](src/components/dashboard/Settings/PlanSettings/PlanUsage.tsx#L77) i [pulpit](src/hooks/useDashboardHomeData.ts#L17) używają osobnego licznika. W próbie z rzeczywistym [QueryClient](src/config/queryClient.ts#L12) lista miała 5 pozycji, a odczyt zwrócił 4. Przez 60 s wynik jest uznawany za świeży. Sam upływ tego czasu nie wymusza odczytu. | Po każdej zmianie liczebności unieważnić też klucz dashboardContactCount użytkownika. Sprawdzić natychmiastowy powrót do Planu po dodaniu, usunięciu i imporcie częściowym. |
| **Aktywny plan w otwartej sesji może się zdezaktualizować.** [Zadanie serwerowe](functions/src/billing.ts#L227) wygasza plany co 15 minut. [Profil](src/services/firebase/authService.ts#L393) jest pobierany przy zmianie logowania. [Plan](src/components/dashboard/Settings/PlanSettings/PlanSettings.tsx#L201) bierze typ z pamięci i wyświetla „Aktywny”. Dotyczy też późnego potwierdzenia po opuszczeniu strony powrotu. | Aktualizować profil po zmianie dokumentu lub ponownie pobierać go przy wejściu do Planu i po powrocie do karty. Sprawdzić wygaśnięcie oraz opóźnioną aktywację bez ponownego logowania. |
| **Test push daje mylne potwierdzenie.** [Ustawienia](src/components/dashboard/Settings/NotificationSettings/NotificationSettings.tsx#L144) tworzą lokalne powiadomienie przeglądarki. W ścieżce [RSVP](functions/src/rsvp.ts#L307) znalazłem obsługę e-maila, ale nie dostarczanie push według [zapisanych przełączników](src/components/dashboard/Settings/NotificationSettings/NotificationSettings.tsx#L256). | Opisać test jako lokalny i oznaczyć niedostępne opcje do czasu potwierdzenia dostarczania. Test odbioru powinien rozpocząć się odpowiedzią gościa w drugiej sesji. |
| **Dostępność i formaty działają głównie w podglądzie.** [Wygląd](src/components/dashboard/Settings/AppearanceSettings/AppearanceSettings.tsx#L407) zapisuje preferencje. Kontrast i odstępy trafiają do przykładowego wydarzenia. Nie znaleziono globalnego użycia zapisanego ograniczenia animacji. [Historia](src/components/dashboard/Settings/PlanSettings/PlanSettings.tsx#L80) wymusza polski format daty. | Zastosować preferencje w głównym widoku aplikacji i wspólnym formaterze dat, uwzględniając ustawienia systemowe. Sprawdzić Plan i Wydarzenia po przeładowaniu. |
| **Ograniczenie wyników nie ogranicza odczytów.** [Wyszukiwarka](src/services/searchService.ts#L40) pobiera wszystkie strony wydarzeń i kontakty, a limit stosuje po sortowaniu. Cache ogranicza powtórki przez minutę. [Katalog kontaktów](src/components/dashboard/Contacts/directory.ts#L27) oddzielnie buduje historię ze wszystkich wydarzeń. | Zmierzyć liczbę odczytów oraz czas pierwszego wyniku dla dużego konta testowego. Rozważyć pobieranie historii na żądanie i współdzielenie już pobranych danych. Nie mierzono kosztu produkcyjnego. |
| **Zielony etap wdrożenia nie potwierdza publikacji.** Kroki [staging](.github/workflows/ci-cd.yml#L176) i [production](.github/workflows/ci-cd.yml#L214) wypisują komunikat. [README](README.md#L203) opisuje ręczne wdrożenie. | Jeśli wydania są ręczne, nazwać kroki zgodnie z ich funkcją i odnotowywać faktycznie opublikowaną wersję. Przy automatyzacji dodać weryfikację wersji po publikacji. |

## Co już poprawiono od przeglądu z 19 grudnia

Rejestracja [e-mail](src/services/firebase/authService.ts#L85) i [Google](src/services/firebase/authService.ts#L190) rozdziela plan wybrany od aktywnego. Repozytorium zawiera serwerową obsługę płatności, [sprzątanie po usunięciu konta](functions/src/accountCleanup.ts#L66) oraz [harmonogram przypomnień dla gości](functions/src/reminders.ts#L207). Wcześniejsze problemy testów przycisku rejestracji i formularza kontaktowego nie wystąpiły w bieżącym przebiegu.

## Weryfikacja lokalna

| Sprawdzenie | Wynik |
|---|---|
| Node.js | 22.24.0 |
| ESLint dla src, TypeScript i kompilacja Vite | Przeszły |
| Vitest | 230/230 w 58 plikach |
| Kompilacja Functions | Przeszła |
| Testy Functions bez emulatora | 4/4 w plikach billing, invitations i sms |
| Playwright w Chromium, lokalna kompilacja demonstracyjna | 23/23, publiczne widoki, formularze i RSVP z atrapami |
| Dwie dodatkowe próby lokalne | Odtworzono różnicę w decyzji RSVP oraz nieaktualny licznik kontaktów |

Wnioski poza dwiema opisanymi próbami wynikają z przeglądu kodu i wymienionych testów. W tym przebiegu nie uruchomiono zestawów wymagających emulatorów Firebase. Nie sprawdzano konfiguracji produkcji, rzeczywistych transakcji, dostarczenia wiadomości ani procesów działających poza repozytorium. Przed wydaniem powtórzyć testy emulatorowe z [CI](.github/workflows/ci-cd.yml#L65) i scenariusze z [procedury wdrożenia](WDROZENIE_NAPRAW.md#L10).
