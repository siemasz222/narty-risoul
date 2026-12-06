# Ski Dream Team Risoul

Prywatna aplikacja webowa (PWA) dla naszej ekipy na wyjazd narciarski do Risoul (La Forêt Blanche), 12–20.12.2026.

- Mapa tras i wyciągów z OpenStreetMap (jaskrawe kolory, liczba miejsc na kanapach, kierunek jazdy wyciągów), działa offline
- Śnieg na górze i na dole (pomiar ośrodka ze skipass.com), pogoda i prognoza (Open-Meteo), status wyciągów i tras, kamery
- Ekipa z adminem zatwierdzającym osoby, widoczność po ksywach
- Lokalizacja znajomych za zgodą, „przy którym wyciągu” i o której ostatnio
- Trasa na mapie ze strzałkami kierunku, kolejnymi wyciągami i czasem dojazdu, powrót do hotelu MMV Le Silvana

## Jak to działa

- Hosting: GitHub Pages, budowane przez GitHub Actions (`.github/workflows/deploy.yml`) co 30 min w ciągu dnia, żeby odświeżać status ośrodka.
- Baza: Supabase. Schemat w `supabase/schema.sql`. Tabele są zamknięte, aplikacja korzysta tylko z funkcji, które sprawdzają token członka.
- Ikony: `scripts/make-icons.mjs` (rysunek SVG → PNG, gotowe pliki są w repo).
- Dane tras: `scripts/fetch-osm.mjs` (Overpass API) i `scripts/build-graph.mjs` (graf do nawigacji). Odświeżane workflow `osm.yml`.

Konfiguracja (zmienne repozytorium w GitHub → Settings → Secrets and variables → Actions → Variables):
`SUPABASE_URL` i `SUPABASE_KEY` (klucz anon/publishable, jawny z założenia).

## Licencje danych

Mapa: © OpenStreetMap contributors (ODbL), kafelki OpenFreeMap. Prognoza: Open-Meteo.com (CC BY 4.0), użytek niekomercyjny.
