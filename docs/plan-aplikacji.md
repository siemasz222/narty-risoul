# Aplikacja narciarska Risoul – rozeznanie i plan

Stan z 6 grudnia 2026. Przeniesione z dokumentu na claude.ai.

## Podsumowanie

Rekomendacja: prywatna aplikacja webowa (PWA) instalowana na ekranie telefonu, z mapą tras z OpenStreetMap/OpenSkiMap, pogodą z Open-Meteo, statusem wyciągów pobieranym ze strony ośrodka i lokalizacją znajomych przez Supabase. Wyjazd trwa od 12 do 20 grudnia 2026, w grupie jest do 10 osób, a całość kosztuje 0 zł: darmowe plany bez karty płatniczej, darmowy adres typu nazwa.pages.dev i żadnych sklepów z aplikacjami.

- Sezon 2026/2027 w Risoul trwa od 5 grudnia 2026 do 11 kwietnia 2027. Domena La Forêt Blanche (Risoul + Vars) ma 185 km tras i 51 wyciągów.
- Najtrudniejsza część to status poszczególnych wyciągów: ośrodek nie udostępnia publicznego API, więc trzeba go czytać ze strony i liczyć się z tym, że strona może się zmienić.
- Najważniejsze ograniczenie techniczne: aplikacja w przeglądarce nie może wysyłać lokalizacji, gdy telefon jest zablokowany. Lokalizacja znajomych będzie więc „ostatnio widziany o 11:42 przy wyciągu X”, a nie ciągłe śledzenie. To dobre dla baterii i prywatności.
- Hotel MMV Le Silvana stoi w centrum Risoul 1850 (współrzędne 44.6224, 6.6290), więc trasa „powrót do hotelu” kończy się na zjeździe do frontu śniegu 1850.

## Źródła danych

Pogoda, mapa i lawiny mają otwarte źródła z jasną licencją; status wyciągów i kamery są tylko na stronach ośrodka, bez API.

| Dane | Źródło | Dostęp | Licencja / warunki | Ocena |
| --- | --- | --- | --- | --- |
| Prognoza pogody (temp., wiatr, opad, zachmurzenie, izoterma 0°C) na 1850 m i 2570 m | [Open-Meteo](https://open-meteo.com/) | Darmowe API bez klucza, JSON | Darmowe tylko do użytku niekomercyjnego, do 10 000 zapytań dziennie, dane CC BY 4.0 ([warunki](https://open-meteo.com/en/terms)) | Bardzo dobre, prywatna aplikacja się mieści |
| Śnieg: prognoza opadu i grubość pokrywy z modelu | Open-Meteo | Jak wyżej | Jak wyżej | Model, nie pomiar; uzupełnić danymi ośrodka |
| Śnieg: oficjalne grubości i jakość | [skipass.com](https://www.skipass.com/neige/risoul.html), [bergfex](https://www.bergfex.com/risoul/kommentare/), [snow-forecast](https://www.snow-forecast.com/resorts/Risoul/snow-report) | Tylko strony WWW | Brak API, prawa autorskie serwisów | Pokazywać jako linki, nie kopiować |
| Zagrożenie lawinowe (BRA) | Météo-France ([data.gouv.fr](https://data.gouv.fr/en/datasets/bulletin-destimation-du-risque-davalanche)) | XML/PDF, API na portalu Météo-France (darmowy klucz) | Licence Ouverte 2.0 | Dobre; ważne poza trasami |
| Status ośrodka i liczba otwartych tras/wyciągów | [risoul.com „En direct”](https://www.risoul.com/en-direct.html) | Strona HTML, brak publicznego API | Treść ośrodka | Odczyt co 10–15 min przez serwer (scraping) |
| Status poszczególnych wyciągów | [risoul.labellemontagne.com](https://risoul.labellemontagne.com) (operator La Belle Montagne) | Strona HTML | Treść operatora | Najbardziej kruche źródło; zapytać operatora o zgodę lub feed |
| Kamery na żywo | [risoul.com/webcams](https://www.risoul.com/webcams.html), dostawca webcam-hd.com: Front de Neige 1850, Homme de Pierre, Sommet de Razis 2571 m, TSD Pré du Bois 2245 m | Linki do stron kamer | Brak informacji o osadzaniu | Linki lub miniatury otwierające stronę kamery |
| Mapa tras i wyciągów (geometria, nazwy, trudność, kierunek) | [OpenStreetMap](https://www.openstreetmap.org/copyright) przez [OpenSkiMap](https://openskimap.org) | Pobranie GeoJSON lub zapytanie Overpass API | ODbL, wymagany podpis „© OpenStreetMap contributors” | Podstawa mapy i nawigacji |
| Podkład mapy (teren, poziomice) | OpenFreeMap: bez klucza, rejestracji i limitów ([openfreemap.org](https://openfreemap.org)) | Kafelki | Atrybucja; darmowe limity | Wystarczy, kafelki zapisać offline |
| Oficjalny plan tras | [risoul.com, domena](https://en.risoul.com/la-foret-blanche-ski-area.html) | PDF/obraz | Treść ośrodka | Link „oficjalny plan” jako punkt odniesienia |

Dane OSM dla Risoul trzeba przed wyjazdem sprawdzić: czy każdy wyciąg ma nazwę i dolną/górną stację oraz czy trasy łączą się w sieć. Braki można uzupełnić samemu w OpenStreetMap, co przy okazji pomaga innym. Podgląd brakujących tras jest w [`docs/mapa-brakujacych-tras/`](mapa-brakujacych-tras/).

## Architektura aplikacji

Aplikacja to PWA: zwykła strona WWW, którą każdy dodaje do ekranu telefonu z Safari (iPhone) lub Chrome (Android). Nie trzeba sklepu Apple ani Google, a aktualizacje dochodzą same.

```mermaid
flowchart LR
  subgraph Telefon["Telefon (PWA, działa offline)"]
    M[Mapa MapLibre + kafelki offline]
    G[Graf tras + nawigacja A*]
    C[Cache: Service Worker + IndexedDB]
  end
  subgraph SB["Supabase (UE)"]
    A[Anonimowe konta + zatwierdzanie]
    L[Ostatnie pozycje + czat, realtime]
    F[Edge Function co 15 min]
  end
  H[Cloudflare Pages: pliki aplikacji + graf tras]
  F --> OM[Open-Meteo]
  F --> RS[risoul.com / La Belle Montagne]
  Telefon <--> SB
  H --> Telefon
```

Telefon sam rysuje mapę i liczy trasy, więc to działa bez zasięgu. Serwer (Supabase) przechowuje tylko konta, ostatnie pozycje i czat, a co 15 minut pobiera pogodę i status ośrodka, żeby telefony nie odpytywały wielu stron naraz. Pliki aplikacji i przygotowany graf tras leżą na darmowym hostingu (np. Cloudflare Pages).

## Prywatna grupa i lokalizacja znajomych

Administrator zatwierdza każdego: nikt nie zobaczy danych grupy, dopóki nie zostanie zatwierdzony.

**Dołączanie do grupy**

1. Admin wysyła znajomemu link z zaproszeniem (jednorazowy kod, ważny np. 48 h).
2. Znajomy otwiera link i wpisuje swoje imię. Nie podaje e-maila ani hasła: aplikacja tworzy mu anonimowe konto zapamiętane w telefonie. To omija darmowy limit wysyłki e-maili w Supabase.
3. Konto trafia na listę „oczekujący”. Admin zatwierdza je jednym kliknięciem; może też kogoś usunąć albo nadać drugiej osobie rolę admina na wypadek braku zasięgu.
4. Uprawnienia pilnuje baza danych (reguły Row Level Security), a nie tylko ekran aplikacji, więc niezatwierdzona osoba nie odczyta lokalizacji nawet „obchodząc” aplikację.

**Udostępnianie lokalizacji**

- Domyślnie wyłączone. Każdy włącza je sam przyciskiem „Udostępniaj” i wybiera czas: 1 h, do końca dnia, do odwołania.
- Tryb „duch”: jedno kliknięcie ukrywa pozycję od razu.
- Telefon wysyła pozycję co 30–60 s, gdy aplikacja jest otwarta, oraz przy każdym otwarciu. Gdy ekran jest zablokowany, przeglądarka nie wysyła nic. Na mapie widać więc „ostatnio: 11:42”, a starsze pozycje są wyszarzone.
- Pozycja jest dokładna tylko na mapie; na liście grupy pokazujemy ją opisowo (np. „przy górnej stacji TSD Pré du Bois”).

**Kto przy którym wyciągu**

Serwer porównuje pozycję z punktami stacji wyciągów z OpenStreetMap i wybiera najbliższą w promieniu ok. 150 m, z uwzględnieniem wysokości. Gdy nikt nie jest blisko stacji, opis brzmi „na trasie X między A i B”. Ekran „Grupa” pokazuje listę: imię, miejsce, godzinę i przycisk „Jak tam dojechać”, który uruchamia nawigację z sekcji poniżej.

## Nawigacja po wyciągach i trasach

Nawigację da się zrobić w całości w telefonie, bez internetu: sieć tras i wyciągów z OpenStreetMap to graf, a najkrótszą drogę liczy się algorytmem Dijkstry lub A*.

**Jak to działa**

- Węzły grafu to stacje dolne i górne wyciągów oraz skrzyżowania tras. Krawędzie to zjazdy (tylko w dół, zgodnie z kierunkiem trasy), wyciągi (tylko w górę) i krótkie dojścia piesze.
- Czas krawędzi: wyciąg = długość ÷ prędkość z OSM (albo typowa: krzesełko odczepiane ok. 5 m/s, orczyk ok. 3 m/s) + kolejka, np. 3 min. Zjazd = długość ÷ prędkość zależna od koloru trasy i poziomu narciarza (np. zielona wolniej, czarna dla zaawansowanych szybciej).
- Filtry: „unikaj czarnych/czerwonych”, „tylko otwarte wyciągi” (gdy znamy status), „bez orczyków”.
- Wynik to lista kroków: „Wjedź TSD Pré du Bois → zjedź niebieską X → wjedź wyciągiem Y → zjedź do frontu śniegu 1850”, z szacowanym czasem, np. 25–35 min.

**Gotowe cele**

- „Do hotelu MMV Le Silvana”: cel to front śniegu Risoul 1850 i krótki odcinek pieszy do hotelu.
- „Do znajomego”: cel to wyciąg, przy którym jest dana osoba.
- „Na obiad”: wybrana restauracja lub miejsce zbiórki zaznaczone przez admina.
- „Ostatni wyciąg”: ostrzeżenie, jeśli powrót do hotelu przez Vars może się nie zmieścić przed zamknięciem wyciągów (godziny zamknięcia trzeba wpisać ręcznie na sezon).

To jest szacunek, nie GPS-owa nawigacja jak w samochodzie. Dokładność zależy od jakości danych OSM dla Risoul i Vars, więc przed wyjazdem warto przejechać testowo kilka tras na mapie.

## Dodatkowe funkcje

Najwięcej wartości za mało pracy dają tryb offline, punkt zbiórki i SOS; resztę można dokładać po MVP.

| Funkcja | Po co | Nakład |
| --- | --- | --- |
| Tryb offline | Mapa, trasy, nawigacja i ostatnia prognoza działają bez zasięgu | Średni |
| Punkt zbiórki | Admin wbija pinezkę „obiad 12:30 w restauracji X”, każdy widzi czas dojazdu | Mały |
| Przycisk SOS | Wysyła grupie pozycję, wysokość i najbliższy wyciąg; obok numery 112 i ratownictwa stoku | Mały |
| Czat grupy | Krótkie wiadomości i „jestem przy...” jednym kliknięciem; wysyłka ponawiana po odzyskaniu zasięgu | Średni |
| Powiadomienia push | „Zbiórka za 15 min”, „Ktoś użył SOS”, „Wyciąg X zamknięty (wiatr)” | Średni |
| Licznik dnia | Liczba wjazdów, kilometry, przewyższenie, maks. prędkość; ranking grupy dla zabawy | Średni |
| Zagrożenie lawinowe i wiatr | Stopień 1–5 z biuletynu Météo-France i ostrzeżenie o silnym wietrze na górze | Mały |
| Plan dnia i ankiety | „Gdzie jutro: Vars czy Risoul?”, „Która godzina wyjścia?” | Mały |
| Wspólne zdjęcia na mapie | Zdjęcie przypięte do miejsca; album wyjazdu na koniec | Średni |
| Ostatni wyciąg | Przypomnienie, że trzeba wracać, zależnie od odległości od hotelu | Mały |
| Wydatki grupy | Kto za co zapłacił i rozliczenie na koniec | Średni |
| Informacje praktyczne | Skipassy, apteka, wypożyczalnia, godziny wyciągów, numer hotelu (04 12 05 23 60) | Mały |

## Prywatność, bateria, zasięg i koszty

**Prywatność (RODO)**

Lokalizacja to dane osobowe, więc aplikacja zbiera jej minimum i kasuje szybko. Dla prywatnej grupy znajomych RODO może w ogóle nie mieć zastosowania (wyjątek dla działalności czysto osobistej), ale warto i tak trzymać się jego zasad.

- Zgoda: osobny, świadomy przycisk włączenia lokalizacji, z możliwością cofnięcia w każdej chwili.
- Przechowujemy tylko ostatnią pozycję każdej osoby, bez historii. Licznik dnia liczy się na telefonie.
- Automatyczne usunięcie wszystkich danych lokalizacji i czatu np. 7 dni po wyjeździe.
- Serwer w UE (Supabase pozwala wybrać region, np. Frankfurt).
- Krótka informacja na jednym ekranie: co zbieramy, kto widzi, kiedy usuwamy.

**Bateria**

- GPS tylko przy otwartej aplikacji, wysyłka co 30–60 s, a nie ciągle.
- Ciemny motyw mapy (mniej energii na ekranach OLED) i brak ciężkich animacji.
- Warto mieć powerbank: mróz skraca życie baterii niezależnie od aplikacji.

**Słaby zasięg w górach**

- Cała aplikacja, mapa i graf tras zapisują się w telefonie przy pierwszym uruchomieniu (Service Worker + IndexedDB), około 20–60 MB.
- Wiadomości i pozycje czekają w kolejce i wysyłają się po odzyskaniu zasięgu.
- Pakiety danych są małe (pozycja to kilkadziesiąt bajtów), więc działają nawet przy słabym 3G/EDGE.
- Każda informacja ma znacznik „stan z godziny...”, żeby nie mylić starych danych z aktualnymi.

**Ograniczenia iPhone'a**

Na iOS powiadomienia push działają tylko po dodaniu aplikacji do ekranu początkowego (od iOS 16.4, [źródło](https://firt.dev/notes/pwa-ios/)). Lokalizacja w tle nie działa ani na iOS, ani na Androidzie. Jeśli kiedyś będzie potrzebne ciągłe śledzenie, trzeba by opakować PWA w natywną aplikację z opłatą 99 USD/rok za konto Apple Developer. Na 8 dni wyjazdu to się nie opłaca, więc zostajemy przy PWA.

**Koszty**

| Element | Usługa (darmowa, bez karty) | Koszt dla 10 osób na 8 dni |
| --- | --- | --- |
| Hosting aplikacji i adres | Cloudflare Pages, adres np. narty-risoul.pages.dev | 0 zł |
| Baza, logowanie, czas rzeczywisty | Supabase Free: 500 MB bazy, 200 połączeń realtime ([cennik](https://supabase.com/pricing.md)); 10 osób to ułamek limitu | 0 zł |
| Pobieranie statusu ośrodka co 15 min | Supabase Edge Function z harmonogramem | 0 zł |
| Pogoda | Open-Meteo, użytek niekomercyjny | 0 zł |
| Kafelki mapy | OpenFreeMap; pobranie offline do 50 MB, co wystarcza na Risoul i Vars | 0 zł |
| Logowanie | Anonimowe konta + zatwierdzanie przez admina, bez wysyłki e-maili | 0 zł |
| Domena | Niepotrzebna | 0 zł |

Darmowy projekt Supabase usypia się dopiero po tygodniu bez użycia, a podczas wyjazdu będzie używany codziennie. Po powrocie projekt można po prostu usunąć razem ze wszystkimi danymi.

## Etapy

Na budowę było 5 dni (6–11 grudnia), więc MVP jest okrojone do tego, co przyda się od pierwszego dnia na stoku. PWA aktualizuje się sama, więc kolejne funkcje mogą dochodzić już w trakcie wyjazdu.

1. **6–7 grudnia: przygotowanie**
    - Sprawdzenie danych OSM dla Risoul i Vars: nazwy wyciągów, ciągłość tras.
    - Darmowe konta GitHub, Cloudflare i Supabase.
2. **7–9 grudnia: MVP**
    - PWA na ekranie telefonu, wejście przez link z kodem i zatwierdzanie osób przez admina.
    - Mapa tras i wyciągów działająca offline.
    - Pogoda na 1850 m i 2570 m, liczba otwartych tras i wyciągów, linki do kamer.
    - Lokalizacja znajomych za zgodą i lista „kto przy którym wyciągu”.
    - Punkt zbiórki i przycisk SOS.
3. **10 grudnia: test z grupą**
    - Każdy instaluje aplikację w domu, na Wi-Fi, żeby mapa zapisała się offline.
4. **11 grudnia: poprawki i nawigacja do hotelu**
    - Najprostsza wersja: trasa i czas powrotu do MMV Le Silvana.
5. **W trakcie wyjazdu (12–20 grudnia)**
    - Nawigacja do znajomego i dowolnego wyciągu, status każdego wyciągu, czat; tylko jeśli MVP działa stabilnie.
6. **Po powrocie**
    - Usunięcie projektu Supabase i wszystkich danych.

**Proponowane technologie**: React lub Svelte + Vite, MapLibre GL (mapa, działa offline), Supabase (logowanie, baza Postgres z PostGIS, realtime), Workbox (offline), Cloudflare Pages (hosting).

## Otwarte pytania

- [ ] Ile osób ma iPhone'a, a ile Androida?
- [ ] Czy jeździcie też w Vars, czy głównie w Risoul?
- [ ] Jaki jest poziom narciarski grupy? Od tego zależą szacowane czasy zjazdów.
- [ ] Czy lokalizacja ma być widoczna dla wszystkich w grupie, czy każdy wybiera, komu ją pokazuje?
- [ ] Które funkcje dodatkowe są najważniejsze?

## Źródła

- [Risoul: En direct](https://www.risoul.com/en-direct.html), [kamery](https://www.risoul.com/webcams.html), [domena La Forêt Blanche](https://en.risoul.com/la-foret-blanche-ski-area.html), [operator La Belle Montagne](https://risoul.labellemontagne.com)
- [Otwarcie sezonu 2026/2027](https://www.envie-de-queyras.com/agenda/ouverture-risoul-hiver-2026-2027/)
- [MMV Le Silvana: adres i współrzędne](https://provence-alpes-cotedazur.com/en/plan-your-stay/accommodation/all-accommodation/mmv-le-silvana-risoul-en-4196319/)
- [Open-Meteo: warunki](https://open-meteo.com/en/terms)
- [OpenSkiMap](https://openskimap.github.io/openskimap-docs/index.html), [OpenSkiMap w wiki OSM](https://wiki.openstreetmap.org/wiki/OpenSkiMap)
- [Biuletyn lawinowy Météo-France](https://data.gouv.fr/en/datasets/bulletin-destimation-du-risque-davalanche)
- [Supabase: cennik](https://supabase.com/pricing.md)
- [PWA na iOS: zgodność](https://firt.dev/notes/pwa-ios/)
