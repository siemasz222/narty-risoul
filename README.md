# Narty Risoul

Prywatna aplikacja webowa (PWA) dla grupy znajomych na wyjazd narciarski do Risoul (La Forêt Blanche).

- Mapa tras i wyciągów z OpenStreetMap, działa offline
- Pogoda i prognoza na 1850 m i 2570 m (Open-Meteo), status ośrodka, kamery
- Grupa z adminem zatwierdzającym osoby, widoczność po ksywach
- Lokalizacja znajomych za zgodą i opis „przy którym wyciągu”
- Nawigacja po wyciągach i trasach z czasem dojazdu, powrót do hotelu MMV Le Silvana
- SOS z pozycją dla całej grupy

## Jak to działa

- Hosting: GitHub Pages, budowane przez GitHub Actions (`.github/workflows/deploy.yml`) co 30 min w ciągu dnia, żeby odświeżać status ośrodka.
- Baza: Supabase. Schemat w `supabase/schema.sql`. Tabele są zamknięte, aplikacja korzysta tylko z funkcji, które sprawdzają token członka.
- Dane tras: `scripts/fetch-osm.mjs` (Overpass API) i `scripts/build-graph.mjs` (graf do nawigacji). Odświeżane workflow `osm.yml`.

Konfiguracja (zmienne repozytorium w GitHub → Settings → Secrets and variables → Actions → Variables):
`SUPABASE_URL` i `SUPABASE_KEY` (klucz anon/publishable, jawny z założenia).

## Licencje danych

Mapa: © OpenStreetMap contributors (ODbL), kafelki OpenFreeMap. Prognoza: Open-Meteo.com (CC BY 4.0), użytek niekomercyjny.
