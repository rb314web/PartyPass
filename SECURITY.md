# Bezpieczeństwo PartyPass

## Zgłaszanie luk

Jeśli znajdziesz lukę, nie publikuj jej i nie zakładaj publicznego zgłoszenia na GitHubie. Napisz na **kontakt@partypass.pl** z tematem „Bezpieczeństwo” i podaj:

- czego dotyczy problem i jaki ma wpływ,
- kroki, które pozwalają go odtworzyć,
- adres strony, przeglądarkę i system, jeśli mają znaczenie.

Testuj tylko na własnych kontach i danych. Nie prowadzimy programu nagród.

## Jak chronimy dane

- **Logowanie:** Firebase Authentication, hasłem albo przez Google. PartyPass nie przechowuje haseł.
- **Dostęp do danych:** organizator widzi tylko swoje wydarzenia, gości i kontakty. Pilnują tego `firestore.rules` i `storage.rules`, a zapisy wydarzeń, kontaktów i gości przechodzą przez funkcje serwerowe.
- **Goście:** otwierają zaproszenie losowym linkiem. Kto ma link, może odczytać zaproszenie i odpowiedzieć, więc nie należy go udostępniać.
- **Panel administratora:** dostęp mają adresy z `ADMIN_EMAILS`, sprawdzane na serwerze. Zmiany zapisują się w `adminLogs`.
- **Klucze:** klucz Brevo i sekrety płatności są w Google Secret Manager. Konfiguracja Firebase w kodzie strony jest publiczna z założenia.
- **Strona:** tylko HTTPS, nagłówki ochronne są w `firebase.json`.

## Dla osób rozwijających projekt

- Nie commituj plików `.env` ani kluczy.
- Po zmianie reguł lub funkcji uruchom testy na emulatorze (`functions/*.test.cjs`).
