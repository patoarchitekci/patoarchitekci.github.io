# /ft: ankiety na żywo do prezentacji „Architektura na fast tracku”

Aplikacja na telefon dla sali. Bez budowania: Alpine.js 3.17.6 z pliku w repo.

## Pliki

| Ścieżka | Co to jest |
|---|---|
| `static/ft/index.html`, `app.js`, `app.css` | aplikacja uczestnika, adres `/ft/` |
| `static/ft/panel/` | panel prowadzącego, adres `/ft/panel/` |
| `functions/api/ft/state.js` | `GET`: aktywne pytanie i odpowiedź tej osoby |
| `functions/api/ft/answer.js` | `POST`: zapis odpowiedzi |
| `functions/api/ft/admin.js` | `GET`/`POST`: lista pytań i przełączanie (klucz) |
| `functions/api/ft/results.js` | `GET`: odpowiedzi do analizy (klucz) |
| `lib/ft/shared.js` | wspólny kod, schemat i pytania startowe |
| `migrations/ft/0001_init.sql` | schemat D1 (to samo robi akcja `init`) |

## Tożsamość uczestnika

- `ft_nick`: ksywa wpisana na wejściu, do 24 znaków.
- `ft_uid`: losowe 32 znaki szesnastkowe. Rozróżnia dwie osoby z tą samą ksywą.
- Na ekranie: `Kasia #a3f9` (pierwsze 4 znaki `ft_uid`).
- Ciasteczka żyją 7 dni. „Wyloguj” kasuje oba.
- Aplikacja nie zbiera maili ani danych o urządzeniu.

## Wymagania po stronie Cloudflare Pages

- Wiązanie D1 o nazwie `FT_DB`.
- Sekret `FT_ADMIN_KEY`: klucz prowadzącego, wysyłany w nagłówku `x-ft-key`.

## Uruchomienie lokalne

```sh
npx wrangler@latest pages dev static --binding FT_ADMIN_KEY=dev --port 8799
```

Potem: `http://localhost:8799/ft/panel/`, klucz `dev`, przycisk „Utwórz tabele i pytania”.

## Akcje panelu (`POST /api/ft/admin`)

`init`, `activate` (`id`), `next`, `open`, `close`, `off`, `finish`, `score`, `scores-clear`, `options` (`id`, `options`), `wipe` (`confirm: "WIPE"`).

Minutnik w aplikacji: `activate`, `next` i `open` zapisują czas otwarcia pytania (`ft_state.opened_at`). `GET /api/ft/state` zwraca `now` i `endsAt` (czas serwera w ms, `endsAt` = otwarcie + `seconds` pytania). Telefon liczy różnicę do własnego zegara i odlicza. Telefon dostaje czas pytania plus 15 sekund zapasu (`GRACE_SECONDS`), bo minutnik na slajdzie startuje ręcznie chwilę później. Po zerze pytanie zamyka się samo: `state` zwraca `open: false`, a `answer` odrzuca odpowiedź (2 s tolerancji na wolną sieć). `open` otwiera je ponownie z nowym czasem.

## Koniec i ranking

- `finish` włącza ekran „Koniec pytań” z rankingiem: 10 pierwszych miejsc i miejsce tej osoby.
- Włączenie dowolnego pytania wyłącza ekran końca.
- Punkty przydziela się przez API: `{"action":"score","scores":[{"uid":"<32 znaki>","questionId":"co-robicie","points":3,"note":"..."}]}`.
- Jedna ocena na osobę i pytanie. Ponowne wysłanie zastępuje poprzednią, więc ocenianie można powtarzać.
- `uid` każdej odpowiedzi zwraca `GET /api/ft/results?q=<id>`.
- `questionId` może być też własną etykietą, na przykład `bonus`.

## Zasady

- Jedna odpowiedź na osobę i pytanie. Nowa zastępuje starą, dopóki pytanie jest otwarte.
- Odpowiedź otwarta ma do 280 znaków.
- Telefon pyta o stan co 3 sekundy.
