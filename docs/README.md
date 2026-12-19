# Materiały robocze

Pliki przeniesione z artefaktów claude.ai. Nie są częścią aplikacji: Vite ich nie buduje i nie trafiają na GitHub Pages.

| Plik | Co to jest |
| --- | --- |
| [`plan-aplikacji.md`](plan-aplikacji.md) | Rozeznanie i plan aplikacji ze stanu na 6 grudnia 2026, sprzed budowy. Część decyzji zmieniła się w trakcie (np. hosting na GitHub Pages zamiast Cloudflare Pages). |
| [`mapa-brakujacych-tras/`](mapa-brakujacych-tras/) | Próbna mapa MapLibre: trasy i wyciąg, których brakowało w OSM dla Risoul i Vars (`missing.json`, przerywane na pomarańczowo), na tle ówczesnych danych (`ski.json`). |

Mapę trzeba otworzyć przez serwer, bo dane ładuje przez `fetch`:

```sh
cd docs/mapa-brakujacych-tras && python3 -m http.server 8000
# http://localhost:8000/
```
