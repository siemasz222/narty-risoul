import '@fontsource-variable/nunito';
import './style.css';
import { registerSW } from 'virtual:pwa-register';
import { rpc, token, setToken, configured, syncTokenCookie } from './api.js';
import { createMap, addSkiLayers, setMissing, setRoute, setPicking, setPickMark, setClosed, Markers, Bars, downloadOffline, esc } from './map.js';
import { BARS, barByN } from './bars.js';
import { LUMI_API, RESORTS, parsePois, matchStatus, missingState } from './lumi.js';
import { Router, typePl } from './routing.js';
import { describePlace, ago, hhmm, fmtMin, fmtDist, dist, DIFF_COLOR, personColor } from './geo.js';
import { loadWeather, wmo, snowSum, hourIndex } from './weather.js';
import { WEBCAMS } from './config.js';

registerSW({ immediate: true });

const APP = 'Ski Dream Team';
const $ = (s, el = document) => el.querySelector(s);
const S = {
  graph: null, ski: null, router: null, map: null, markers: null,
  me: null, group: null, pos: null, weather: null, status: null,
  lumi: JSON.parse(localStorage.getItem('lumi') || 'null'), closed: null, liftsOpen: false,
  tab: 'map', geoErr: null, lastSent: 0, lastSentPos: null, watchId: null, route: null, stepsOpen: false, sheetMin: false,
  routeForm: { from: 'me', to: 'hotel', level: 'srednio', avoid: 'none', noDrag: false },
  barsOpen: { from: false, to: false }, // zwijane listy barów w zakładce Trasa
};

// ---------------- ikony ----------------
const I = {
  map: '<svg viewBox="0 0 24 24"><path d="M9 4 3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5L9 4Z"/><path d="M9 4v13.5M15 6.5V20"/></svg>',
  snow: '<svg viewBox="0 0 24 24"><path d="M12 2v20M4.2 6.5l15.6 11M19.8 6.5 4.2 17.5"/><path d="m9 3.5 3 2.5 3-2.5M9 20.5l3-2.5 3 2.5M3.5 10l3.6-1.2L6.4 5M20.5 14l-3.6 1.2.7 3.8M3.5 14l3.6 1.2-.7 3.8M20.5 10l-3.6-1.2.7-3.8"/></svg>',
  team: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.4 2.7-6 6-6s6 2.6 6 6"/><circle cx="17" cy="9" r="2.6"/><path d="M15.5 14.3c3 .1 5.5 2.4 5.5 5.7"/></svg>',
  route: '<svg viewBox="0 0 24 24"><circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M8.5 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.5"/></svg>',
  refresh: '<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/></svg>',
  locate: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="8"/></svg>',
};
const MOUNTAINS = `<svg class="peaks" viewBox="0 0 400 90" preserveAspectRatio="none" aria-hidden="true">
  <path d="M0 90 L0 60 L55 22 L95 52 L150 8 L205 55 L250 30 L300 62 L345 18 L400 50 L400 90 Z" fill="rgba(255,255,255,.22)"/>
  <path d="M0 90 L0 74 L70 40 L120 68 L175 34 L235 72 L290 46 L340 70 L400 52 L400 90 Z" fill="rgba(255,255,255,.35)"/></svg>`;

// ---------------- start ----------------
// Instalacja na ekranie telefonu: Android (Chrome) daje własne okno, iPhone tylko przez Safari
let installEvt = null;
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; });
addEventListener('appinstalled', () => { installEvt = null; document.querySelector('#btn-install')?.remove(); toast('Gotowe! Ikona Ski Dream Team jest na ekranie telefonu.', 5000); });
const hashJoin = new URLSearchParams(location.hash.slice(1)).get('join');
if (hashJoin) { localStorage.setItem('invite', hashJoin); history.replaceState(null, '', location.pathname); }
// link logowania na kolejnym telefonie: #login=<jednorazowy kod>
const hashLogin = new URLSearchParams(location.hash.slice(1)).get('login');
if (hashLogin) history.replaceState(null, '', location.pathname);

boot();
async function boot() {
  renderShell();
  if (!configured()) return renderGate('config');
  if (hashLogin) {
    try {
      const r = await rpc('device_login', { p_code: hashLogin }, false);
      setToken(r.token);
    } catch (e) {
      if (!token()) { renderGate('join'); $('#j-err').textContent = e.message; return; }
      toast(e.message, 6000);
    }
  }
  if (!token()) return renderGate('join');
  syncTokenCookie();
  try {
    S.me = await rpc('whoami');
    localStorage.setItem('me', JSON.stringify(S.me));
  } catch (e) {
    if (e.code === 'NIEZNANY_CZLONEK') { setToken(null); return renderGate('join'); }
    S.me = JSON.parse(localStorage.getItem('me') || 'null'); // offline
    if (!S.me) return renderGate('offline');
  }
  if (S.me.status === 'pending') return renderGate('pending');
  if (S.me.status === 'rejected') return renderGate('rejected');
  startApp();
}

function renderShell() {
  document.body.innerHTML = `
    <div id="map"></div>
    <div id="mapbar">
      <button id="btn-locate" class="glass" title="Pokaż moją pozycję">${I.locate}</button>
      <button id="btn-refresh" class="glass wide small refresh-btn" title="Odśwież pozycje ekipy i stan wyciągów i tras">${I.refresh}<span>Odśwież</span></button>
      <button id="btn-pick" class="glass wide small" title="Wskaż cel na mapie">🎯 Dokąd?</button>
      <button id="btn-bars" class="glass wide small bars-btn" title="Pokaż lub ukryj bary i restauracje">🍴 Bary</button>
      ${isStandalone() ? '' : '<button id="btn-install" class="glass wide" title="Dodaj ikonę aplikacji na ekran telefonu">📲 Dodaj ikonę</button>'}
      ${localStorage.getItem('offlineAt') ? '' : '<button id="btn-offline" class="glass wide" title="Zapisz mapę na telefonie">⤓ Zapisz mapę</button>'}
    </div>
    <div id="pickbar" class="glass" hidden><span>👆 Dotknij mapy tam, dokąd chcesz dojechać</span><button id="pick-x">Anuluj</button></div>
    <div id="sheet" hidden></div>
    <section id="view" hidden></section>
    <nav id="tabs" class="glass">
      <button data-tab="map">${I.map}<span>Mapa</span></button>
      <button data-tab="cond">${I.snow}<span>Śnieg</span></button>
      <button data-tab="group">${I.team}<span>Ekipa</span><em id="badge" hidden></em></button>
      <button data-tab="route">${I.route}<span>Trasa</span></button>
    </nav>
    <div id="toast" hidden></div>
    <div id="modal" hidden></div>
    <div id="gate" hidden></div>`;
}

function toast(msg, ms = 3500) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.h); toast.h = setTimeout(() => (t.hidden = true), ms);
}

const hero = (title, sub, extra = '') => `<header class="hero"><div class="hero-in"><img class="hero-logo" src="icons/logo-sdt.png" alt="SDT"><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}${extra}</div>${MOUNTAINS}</header>`;

// ---------------- dołączanie ----------------
function renderGate(kind) {
  const g = $('#gate');
  g.hidden = false;
  const inv = localStorage.getItem('invite') || '';
  const logo = `<div class="logo"><img src="icons/icon-192.png" alt=""><div><b>Ski Dream Team</b><span>Risoul · 12–20 grudnia 2026</span></div></div>`;
  let body;
  if (kind === 'config') body = `<p>Aplikacja nie jest jeszcze połączona z bazą danych.</p>`;
  else if (kind === 'join') {
    // Ikona na ekranie (zwłaszcza iPhone) ma osobne logowanie niż przeglądarka: tu najpierw „mam już konto”
    const app = isStandalone();
    const canPaste = Boolean(navigator.clipboard?.readText);
    const has = `<details class="small ${app ? 'has-first' : ''}" id="j-has" ${app ? 'open' : ''}><summary>${app ? 'Masz już konto w przeglądarce?' : 'Masz już konto na innym telefonie?'}</summary>
        <p class="muted">${app
          ? 'Ikona na ekranie loguje się osobno. Otwórz aplikację w przeglądarce (Safari / Chrome), wejdź w <b>Ekipa → „📱 Zaloguj się na innym telefonie”</b>, stuknij <b>Kopiuj</b>, wróć tutaj i stuknij <b>Wklej</b>.'
          : 'Tam, gdzie aplikacja działa, wejdź w Ekipa → „📱 Zaloguj się na innym telefonie”, skopiuj link i wklej go tutaj (albo poproś admina o link).'}</p>
        ${canPaste ? '<button id="j-paste" class="primary">📋 Wklej link i zaloguj</button>' : ''}
        <label>Link logowania<input id="j-link" autocapitalize="off" placeholder="https://…#login=…"></label>
        <button id="j-login" ${canPaste ? '' : 'class="primary"'}>Zaloguj</button>
        <p class="err" id="j-lerr"></p>
      </details>`;
    body = `<h2>${app ? 'Cześć! 🎿' : 'Wskakuj do ekipy! 🎿'}</h2>
      ${app ? has + '<p class="muted or">Jesteś tu pierwszy raz? Dołącz poniżej.</p>' : ''}
      <p class="muted">Wpisz ksywę, pod którą zobaczą Cię znajomi. Admin wpuści Cię do grupy.</p>
      <label>Twoja ksywa<input id="j-nick" maxlength="24" autocomplete="nickname" placeholder="np. Bigos"></label>
      <label ${inv ? 'hidden' : ''}>Kod zaproszenia<input id="j-code" value="${esc(inv)}" autocapitalize="off"></label>
      <button class="primary big" id="j-go">Dołączam</button>
      <p class="err" id="j-err"></p>
      ${app ? '' : has}
      ${installHint()}`;
  } else if (kind === 'pending') {
    body = `<h2>Prawie gotowe! ⏳</h2><p>Cześć <b>${esc(S.me.nick)}</b>! Admin musi Cię jeszcze wpuścić. Ta strona odświeży się sama.</p>${installHint()}`;
    setTimeout(() => location.reload(), 15000);
  } else if (kind === 'rejected') {
    body = `<h2>Brak dostępu</h2><p>Admin nie zatwierdził tego konta.</p><button id="g-reset">Zacznij od nowa</button>`;
  } else body = `<h2>Brak zasięgu 📵</h2><p>Otwórz aplikację ponownie, gdy złapiesz internet.</p>`;
  g.innerHTML = `<div class="gate-sky">${MOUNTAINS}</div><div class="card gate-card">${logo}${body}</div>`;
  if (kind === 'join') {
    const loginWith = async (raw) => {
      const code = (/login=([A-Za-z0-9]+)/.exec(raw) || [, /^[A-Za-z0-9]{10,}$/.test(raw) ? raw : ''])[1];
      $('#j-lerr').textContent = '';
      if (!code) { $('#j-lerr').textContent = 'To nie wygląda na link logowania. Skopiuj go jeszcze raz.'; return; }
      try { const r = await rpc('device_login', { p_code: code }, false); setToken(r.token); location.reload(); }
      catch (e) { $('#j-lerr').textContent = e.message; }
    };
    $('#j-login').onclick = () => loginWith($('#j-link').value.trim());
    if ($('#j-paste')) $('#j-paste').onclick = async () => {
      let raw = '';
      try { raw = (await navigator.clipboard.readText()).trim(); } catch {}
      if (!raw) { $('#j-lerr').textContent = 'Nie udało się wkleić. Przytrzymaj pole „Link logowania”, wybierz Wklej i stuknij Zaloguj.'; return; }
      $('#j-link').value = raw;
      loginWith(raw);
    };
    $('#j-go').onclick = async () => {
      const nick = $('#j-nick').value.trim(), code = $('#j-code').value.trim();
      $('#j-err').textContent = '';
      if (!code) return ($('#j-err').textContent = 'Brak kodu zaproszenia. Otwórz link od admina.');
      try {
        const r = await rpc('join_group', { p_invite: code, p_nick: nick }, false);
        setToken(r.token);
        localStorage.removeItem('invite');
        location.reload();
      } catch (e) {
        $('#j-err').innerHTML = e.code === 'KSYWA_ZAJETA'
          ? `Ksywa <b>${esc(nick)}</b> jest już w ekipie. Jeśli to Ty na nowym telefonie lub w innej przeglądarce, otwórz aplikację tam, gdzie już działa, i w zakładce <b>Ekipa</b> stuknij <b>„Zaloguj się na innym telefonie”</b>, a link wklej poniżej. Możesz też poprosić admina o link logowania.`
          : esc(e.message);
        if (e.code === 'KSYWA_ZAJETA') $('#j-has').open = true;
      }
    };
  }
  if (kind === 'rejected') $('#g-reset').onclick = () => { setToken(null); location.reload(); };
}

async function installApp() {
  if (installEvt) {
    installEvt.prompt();
    const { outcome } = await installEvt.userChoice;
    installEvt = null;
    if (outcome === 'accepted') return;
  }
  const ua = navigator.userAgent;
  const ios = /iphone|ipad|ipod/i.test(ua);
  const notSafari = ios && /crios|fxios|edgios|fban|fbav|instagram|line\/|whatsapp/i.test(ua);
  const inApp = /fban|fbav|instagram|whatsapp|; wv\)/i.test(ua);
  // iPhone: ikona ma osobne logowanie. Ciasteczko zwykle wystarcza (iOS 17.2+), a na wszelki wypadek
  // od razu kopiujemy jednorazowy link logowania, który w ikonie wkleja się jednym przyciskiem.
  const copied = ios && S.me && token() && copyLater(rpc('device_link').then((c) => `${location.origin}${location.pathname}#login=${c}`));
  const steps = ios
    ? `${notSafari ? '<li>Skopiuj link i otwórz go w <b>Safari</b> (na iPhonie ikonę dodaje tylko Safari).</li>' : ''}
       <li>Stuknij <b>Udostępnij</b> (kwadrat ze strzałką w górę, na dole ekranu).</li>
       <li>Przewiń i wybierz <b>Do ekranu początkowego</b>.</li><li>Stuknij <b>Dodaj</b>.</li>`
    : `${inApp ? '<li>Ta strona jest otwarta w komunikatorze. Stuknij ⋮ i wybierz <b>Otwórz w Chrome</b>.</li>' : ''}
       <li>W Chrome stuknij menu <b>⋮</b> (prawy górny róg).</li>
       <li>Wybierz <b>Zainstaluj aplikację</b> albo <b>Dodaj do ekranu głównego</b>.</li><li>Potwierdź <b>Zainstaluj</b>.</li>`;
  const m = $('#modal');
  m.hidden = false;
  m.innerHTML = `<div class="card"><h2>📲 Ikona na ekranie telefonu</h2>
    <ol class="howto">${steps}</ol>
    <p class="muted">Potem uruchamiaj aplikację z ikony „Ski Dream Team”: otworzy się na pełnym ekranie.</p>
    ${copied ? '<p class="hint">🔑 Skopiowałem też Twój link logowania. Gdyby ikona po otwarciu nie wiedziała, kim jesteś, stuknij w niej <b>„📋 Wklej link i zaloguj”</b>.</p>' : ''}
    <div class="row"><button class="primary" id="in-x">Rozumiem</button></div></div>`;
  $('#in-x').onclick = () => (m.hidden = true);
}

// Schowek z tekstem, który dopiero powstaje (Safari wymaga, by zapis zaczął się w chwili stuknięcia)
function copyLater(textPromise) {
  try {
    if (window.ClipboardItem && navigator.clipboard?.write) {
      navigator.clipboard.write([new ClipboardItem({ 'text/plain': textPromise.then((t) => new Blob([t], { type: 'text/plain' })) })]).catch(() => {});
      return true;
    }
    if (navigator.clipboard?.writeText) { textPromise.then((t) => navigator.clipboard.writeText(t)).catch(() => {}); return true; }
  } catch {}
  return false;
}

function installHint() {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (standalone) return '';
  return ios
    ? `<p class="hint">📲 Otwórz w Safari, stuknij <b>Udostępnij</b> i wybierz <b>Do ekranu początkowego</b>. Aplikacja będzie jak prawdziwa, na pełnym ekranie.</p>`
    : `<p class="hint">📲 W Chrome stuknij menu ⋮ i wybierz <b>Zainstaluj aplikację</b> (lub „Dodaj do ekranu głównego”).</p>`;
}

// ---------------- aplikacja ----------------
async function startApp() {
  $('#gate').hidden = true;
  document.querySelectorAll('#tabs button').forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));
  S.map = createMap($('#map'));
  S.markers = new Markers(S.map, {
    onTap: () => { if (S.picking) stopPick(); },
    info: (id) => personInfo(S.group?.members.find((x) => x.id === id)),
    onRoute: (id) => {
      const nick = S.group?.members.find((x) => x.id === id)?.nick;
      if (nick) toast(`Trasa do: ${nick}`, 2500);
      goRoute({ from: 'me', to: 'm:' + id });
    },
  });
  S.bars = new Bars(S.map, (n) => { if (S.picking) stopPick(); toast(`Trasa do: ${barByN(n).name}`, 2500); goRoute({ from: 'me', to: 'bar:' + n }); },
    { isPicking: () => S.picking, onPick: pickBar });
  const barsOn = () => localStorage.getItem('bars') !== '0';
  const showBars = () => { S.bars.setVisible(barsOn()); $('#btn-bars').classList.toggle('off', !barsOn()); };
  $('#btn-bars').onclick = () => { localStorage.setItem('bars', barsOn() ? '0' : '1'); showBars(); toast(barsOn() ? 'Bary widoczne na mapie' : 'Bary ukryte', 1800); };
  showBars();
  S.map.on('click', (e) => { if (S.picking) pickAt([e.lngLat.lng, e.lngLat.lat]); });
  // ruszenie mapą przy rozwiniętych krokach zwija listę, żeby było widać mapę (trasa zostaje)
  S.map.on('dragstart', () => { if (S.route && S.stepsOpen) { S.stepsOpen = false; renderSheet(); } });
  if (import.meta.env.DEV || localStorage.getItem('sdt-debug')) window.__S = S; // podgląd stanu przy testach
  const [graph, ski, missing] = await Promise.all([fetchJson('data/graph.json'), fetchJson('data/ski.geojson'), fetchJson('data/missing.geojson')]);
  S.graph = graph; S.ski = ski; S.missing = missing;
  if (graph) S.router = new Router(graph);
  applyClosed();
  const onLoad = () => { if (ski) addSkiLayers(S.map, ski); showMissing(); if (S.route) setRoute(S.map, S.route, { fit: false }); };
  if (S.map.loaded()) onLoad(); else S.map.once('load', onLoad);
  $('#btn-locate').onclick = () => { startGeo(true); if (S.pos) S.map.flyTo({ center: [S.pos.lon, S.pos.lat], zoom: 15 }); };
  if ($('#btn-offline')) $('#btn-offline').onclick = offlineDialog;
  if ($('#btn-install')) $('#btn-install').onclick = installApp;
  // „Dokąd?” na mapie: zawsze z mojej pozycji
  $('#btn-pick').onclick = () => { if (S.picking) return stopPick(); S.routeForm.from = 'me'; startPick('to'); };
  $('#pick-x').onclick = stopPick;
  $('#btn-refresh').onclick = refreshAll;

  if (localStorage.getItem('geo') === '1') startGeo(false);
  showTab('map');
  poll();
  setInterval(() => { if (!document.hidden) poll(); }, 20000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { poll(); refreshCond(); } });
  addEventListener('online', () => { poll(); refreshCond(); });
  refreshCond();
  setInterval(() => { if (!document.hidden) refreshCond(); }, 15 * 60 * 1000);
  if (!localStorage.getItem('offlineAt')) setTimeout(() => toast('Wskazówka: „Zapisz mapę” zapisuje mapę na telefonie na wypadek braku zasięgu.', 6000), 4000);
}

async function fetchJson(u) {
  // await w środku try: strona logowania hotelowego Wi-Fi zwraca HTML zamiast JSON-a
  try { const r = await fetch(u, { cache: 'no-cache' }); if (r.ok) return await r.json(); } catch {}
  return null;
}

async function poll() {
  try {
    const st = await rpc('group_state', { p_since: new Date(Date.now() - 3600e3).toISOString() });
    S.group = st;
    localStorage.setItem('group', JSON.stringify(st));
  } catch (e) {
    if (e.code === 'NIEZNANY_CZLONEK' || e.code === 'NIEZATWIERDZONY') { setToken(null); location.reload(); return; }
    if (!S.group) S.group = JSON.parse(localStorage.getItem('group') || 'null');
    if (S.group) S.group.offline = true;
  }
  if (!S.group) return false;
  // GPS mógł odpowiedzieć, zanim przyszedł stan grupy (np. po ponownym otwarciu aplikacji):
  // wtedy pozycja nie poszła, bo nie było jeszcze wiadomo, że udostępniamy. Wyślij ją teraz.
  if (!S.group.offline) maybeSend();
  S.markers.setPeople(S.group.members, S.group.me.id);
  const pend = S.group.pending?.length || 0;
  $('#badge').hidden = !pend; $('#badge').textContent = pend;
  if (S.tab === 'group') renderGroup(true);
  return !S.group.offline;
}

// ---------------- przycisk „Odśwież” na mapie ----------------
// Jednym stuknięciem: moja pozycja (świeży odczyt GPS i wysłanie), pozycje całej ekipy z serwera
// oraz stan wszystkich wyciągów i tras prosto z ośrodka. Mapa przerysowuje się od razu.
async function refreshAll() {
  const btn = $('#btn-refresh');
  if (S.refreshing) return;
  S.refreshing = true;
  btn.classList.add('busy'); btn.disabled = true;
  btn.querySelector('span').textContent = 'Odświeżam…';
  await freshFix();
  if (S.pos) await maybeSend(true);
  const [teamOk, cond] = await Promise.all([poll(), refreshCond()]);
  S.refreshing = false;
  btn.classList.remove('busy'); btn.disabled = false;
  if (teamOk && cond.lumiOk) S.refreshedAt = Date.now();
  refreshLabel();
  const seen = (S.group?.members || []).filter((m) => m.pos && m.id !== S.group.me.id);
  const fresh = seen.filter((m) => Date.now() - new Date(m.pos.t).getTime() < 10 * 60 * 1000).length;
  const team = teamOk ? `Ekipa: ${seen.length ? `${seen.length} na mapie${fresh < seen.length ? ` (${fresh} aktualnych)` : ''}` : 'nikt nie udostępnia pozycji'}` : 'Ekipa: brak połączenia';
  const l = S.closed?.list || [];
  const open = (k) => l.filter((i) => i.k === k && !i.closed && S.closed.running[i.rs]).length;
  const lifts = !cond.lumiOk ? 'stanu wyciągów nie udało się pobrać' + (S.lumi ? ` (pokazuję z ${hhmm(S.lumi.fetched)})` : '')
    : l.length ? `wyciągi ${open('l')}/${l.filter((i) => i.k === 'l').length}, trasy ${open('p')}/${l.filter((i) => i.k === 'p').length} otwarte`
    : 'stan wyciągów i tras zaktualizowany';
  toast(`${team}. ${lifts[0].toUpperCase() + lifts.slice(1)}.`, 5000);
}

// jednorazowy, świeży odczyt GPS (gdy lokalizacja jest włączona); max 8 s, żeby nie blokować odświeżania
function freshFix() {
  if (localStorage.getItem('geo') !== '1' || !('geolocation' in navigator)) return Promise.resolve();
  return new Promise((done) => {
    const t = setTimeout(done, 8000);
    navigator.geolocation.getCurrentPosition((p) => {
      clearTimeout(t);
      S.pos = { lat: p.coords.latitude, lon: p.coords.longitude, alt: p.coords.altitude, acc: p.coords.accuracy, t: Date.now() };
      S.markers?.setMe(S.pos);
      done();
    }, () => { clearTimeout(t); done(); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 8000 });
  });
}

function refreshLabel() {
  const span = $('#btn-refresh span');
  if (!span || S.refreshing) return;
  span.textContent = S.refreshedAt ? `Odśwież · ${hhmm(S.refreshedAt)}` : 'Odśwież';
}

function sharing() {
  const u = S.group?.me?.share_until;
  return u && new Date(u) > new Date();
}

// ---------------- GPS ----------------
// Prośba o lokalizację musi paść od razu w kliknięciu (bez czekania na serwer),
// inaczej Samsung Internet i inne przeglądarki na Chromium potrafią ją od razu odrzucić.
// Błędy mówią prawdziwą przyczynę: zablokowana strona, zablokowana przeglądarka/aplikacja w Androidzie,
// wyłączony GPS albo po prostu brak sygnału.
function startGeo(user) {
  if (!('geolocation' in navigator)) { S.geoErr = 'Ta przeglądarka nie udostępnia lokalizacji.'; return user && toast(S.geoErr, 6000); }
  if (!window.isSecureContext) { S.geoErr = 'Lokalizacja działa tylko na stronie https.'; return user && toast(S.geoErr, 6000); }
  if (S.watchId !== null) { if (user && !S.pos) toast('Szukam Twojej pozycji…'); return; }
  const ok = (p) => {
    localStorage.setItem('geo', '1');
    S.geoErr = null;
    S.pos = { lat: p.coords.latitude, lon: p.coords.longitude, alt: p.coords.altitude, acc: p.coords.accuracy, t: Date.now() };
    S.markers?.setMe(S.pos);
    maybeSend();
  };
  let precise = true;
  const fail = async (err) => {
    stopGeo();
    // brak sygnału / za długo przy dokładnym GPS: spróbuj jeszcze raz zwykłą dokładnością (Wi-Fi, sieć)
    if (err.code !== 1 && precise) { precise = false; watch(); return; }
    S.geoErr = await geoErrorText(err);
    if (S.tab === 'group') renderGroup(true);
    if (user) S.tab === 'group' ? toast('Lokalizacja nie działa – instrukcja jest w karcie powyżej.') : toast(S.geoErr, 12000);
  };
  const watch = () => {
    S.watchId = navigator.geolocation.watchPosition(ok, fail,
      { enableHighAccuracy: precise, maximumAge: 15000, timeout: precise ? 20000 : 30000 });
  };
  watch();
}

function stopGeo() {
  if (S.watchId !== null) navigator.geolocation.clearWatch(S.watchId);
  S.watchId = null;
}

// instrukcje pod konkretną przeglądarkę (strona nie może sama nadać zgody ani otworzyć ustawień telefonu)
function geoBrowser() {
  const ua = navigator.userAgent;
  const icon = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (/SamsungBrowser/i.test(ua)) return { app: 'Samsung Internet', icon,
    site: 'w Samsung Internet: ☰ Menu (na dole) → Ustawienia → Witryny i pobieranie → Uprawnienia witryn → Lokalizacja → siemasz222.github.io → Zezwalaj' };
  if (/iPhone|iPad|iPod/i.test(ua)) return { app: 'Safari', icon, ios: true,
    site: 'na iPhonie: Ustawienia → Prywatność i ochrona → Usługi lokalizacji → włącz, a niżej „Witryny Safari” → „Podczas używania aplikacji”. W Safari: „aA” przy adresie → Ustawienia witryny → Lokalizacja → Pozwól' };
  if (/Firefox/i.test(ua)) return { app: 'Firefox', icon, site: 'w Firefoksie: kłódka przy adresie → Uprawnienia → Lokalizacja → Zezwól' };
  if (/EdgA|Edg\//i.test(ua)) return { app: 'Edge', icon, site: 'w Edge: kłódka przy adresie → Uprawnienia → Lokalizacja → Zezwalaj' };
  if (/OPR\/|Opera/i.test(ua)) return { app: 'Opera', icon, site: 'w Operze: kłódka przy adresie → Ustawienia witryny → Lokalizacja → Zezwalaj' };
  return { app: /Chrome/i.test(ua) ? 'Chrome' : 'przeglądarka', icon, site: 'w Chrome: kłódka/ikonka przy adresie → Uprawnienia → Lokalizacja → Zezwalaj (albo ⋮ → Ustawienia → Ustawienia witryn → Lokalizacja)' };
}

async function geoErrorText(err) {
  const tech = ` (kod ${err.code}${err.message ? ': ' + err.message : ''})`;
  if (err.code === 2) return 'Telefon nie zna teraz Twojej pozycji. Sprawdź, czy lokalizacja w telefonie jest włączona, i spróbuj za chwilę.' + tech;
  if (err.code === 3) return 'GPS długo nie odpowiada (słaby sygnał). Wyjdź na zewnątrz albo spróbuj za chwilę.' + tech;
  let perm = null;
  try { perm = (await navigator.permissions?.query({ name: 'geolocation' }))?.state ?? null; } catch {}
  const b = geoBrowser();
  const android = `Ustawienia telefonu → Aplikacje → ${b.app}${b.icon ? ' (a jeśli otwierasz z ikony na ekranie, także „Ski Dream Team”)' : ''} → Uprawnienia → Lokalizacja → „Zezwalaj tylko podczas używania aplikacji” i włącz „Używaj dokładnej lokalizacji”. Sprawdź też, czy lokalizacja w telefonie jest włączona (szybkie ustawienia).`;
  const where = ` Aplikacja działa teraz w: ${b.app}${b.icon ? ' (otwarta z ikony)' : ''} – ustawienia zmieniaj właśnie tam.`;
  if (b.ios) return 'Brak zgody na lokalizację. Włącz ją ' + b.site + '.' + where + tech;
  if (perm === 'denied') return 'Ta strona ma zablokowaną lokalizację. Włącz ją ' + b.site + '.' + where + tech;
  if (perm === 'granted') return `${b.app} pozwala tej stronie, ale telefon nie pozwala przeglądarce. ${android}` + where + tech;
  return 'Lokalizacja nie została dopuszczona. Kliknij „Spróbuj jeszcze raz” i w okienku wybierz „Zezwól”. Jeśli okienko się nie pokazuje: ' + android + where + tech;
}

async function maybeSend(force) {
  if (!S.pos || !sharing()) return;
  const now = Date.now();
  const moved = S.lastSentPos ? dist([S.lastSentPos.lon, S.lastSentPos.lat], [S.pos.lon, S.pos.lat]) : Infinity;
  if (!force && now - S.lastSent < 30000 && moved < 80) return;
  if (!force && now - S.lastSent < 10000) return;
  S.lastSent = now;
  try {
    await rpc('update_position', { p_lat: S.pos.lat, p_lon: S.pos.lon, p_alt: S.pos.alt, p_acc: S.pos.acc });
    S.lastSentPos = S.pos;
  } catch {}
}

// ---------------- zakładki ----------------
function showTab(t) {
  if (t !== 'map' && S.picking) stopPick();
  S.tab = t;
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
  const v = $('#view');
  v.hidden = t === 'map';
  document.body.classList.toggle('on-map', t === 'map');
  if (t === 'map') setTimeout(() => S.map?.resize(), 50);
  renderSheet();
  if (t === 'cond') renderCond();
  if (t === 'group') renderGroup();
  if (t === 'route') renderRoute();
  v.scrollTop = 0;
}

// ---------------- śnieg i pogoda ----------------
async function refreshCond() {
  const [w, st, lumi] = await Promise.all([loadWeather(), fetchJson('data/status.json'), fetchLumi()]);
  if (w) S.weather = w;
  S.weatherFailed = !w && !S.weather;
  if (st) { S.status = st; localStorage.setItem('status', JSON.stringify(st)); }
  else S.status = S.status || JSON.parse(localStorage.getItem('status') || 'null');
  // stan wyciągów: prosto z ośrodka, a gdy się nie da – kopia z serwera aplikacji (status.json) lub z telefonu
  const best = [lumi, S.status?.lumi, S.lumi].filter((x) => x?.items?.length).sort((a, b) => (b.fetched > a.fetched ? 1 : -1))[0];
  if (best && best !== S.lumi) { S.lumi = best; localStorage.setItem('lumi', JSON.stringify(best)); }
  applyClosed();
  if (S.tab === 'cond') { const sc = $('#view').scrollTop; renderCond(); $('#view').scrollTop = sc; } // bez skoku na górę
  return { lumiOk: Boolean(lumi) };
}

// Stan każdego wyciągu i trasy z systemu ośrodka (Risoul i Vars), co 15 minut razem z pogodą
async function fetchLumi() {
  try {
    const parts = await Promise.all(Object.entries(RESORTS).map(async ([rs, id]) => {
      const r = await fetch(LUMI_API + id, { signal: AbortSignal.timeout(10000) });
      if (!r.ok) throw new Error(r.status);
      return parsePois(await r.json(), rs);
    }));
    const items = parts.flat();
    return items.length ? { fetched: new Date().toISOString(), items } : null;
  } catch { return null; }
}
function applyClosed() {
  if (!S.graph || !S.lumi?.items) return;
  S.closed = matchStatus(S.graph, S.lumi.items);
  setClosed(S.map, S.closed.closed);
  showMissing();
}
// trasy, których nie ma w OSM (przebieg przybliżony), z aktualnym stanem z ośrodka
function showMissing() {
  if (S.missing) setMissing(S.map, missingState(S.missing, S.graph, S.closed?.list));
}
const isShut = (lift) => Boolean(S.closed?.closed.has(lift.ref));

// Krótki, wesoły tekst o śniegu
function snowSlogan(top, fresh, next) {
  if (fresh >= 15) return 'Świeży puch! Lecimy! ❄️';
  if (next >= 10) return 'Sypie! Jutro puch 🤩';
  if (top == null) return 'Sprawdzamy śnieg…';
  if (top >= 120) return 'Śniegu po pachy! 🤘';
  if (top >= 60) return 'Baza jak marzenie 😎';
  if (top >= 30) return 'Jest na czym szusować ⛷️';
  return 'Skromnie, ale jedziemy 💪';
}

function renderCond() {
  const w = S.weather, st = S.status;
  const modelDepth = (l) => { if (!l) return null; const d = l.hourly.snow_depth?.[hourIndex(l)]; return d != null ? Math.round(d * 100) : null; };
  const snow = st?.snow;
  const top = snow?.top ?? modelDepth(w?.high), bottom = snow?.bottom ?? modelDepth(w?.low);
  const fresh = w?.high ? snowSum(w.high, -24, 0) : 0, next = w?.high ? snowSum(w.high, 0, 24) : 0;
  const lastFall = snow?.lastFall ? snow.lastFall.split('/').slice(0, 2).map(Number).join('.') : null;

  const snowCard = `<div class="snow-hero">
      <div class="slogan">${snowSlogan(top, fresh, next)}</div>
      <div class="depths">
        <div><small>⛰️ Na górze</small><b>${top ?? '–'}<em>cm</em></b></div>
        <div><small>🏡 Na dole</small><b>${bottom ?? '–'}<em>cm</em></b></div>
      </div>
      <div class="chips">
        ${fresh ? `<span>❄️ +${fresh} cm w 24 h</span>` : ''}
        ${next ? `<span>🌨️ +${next} cm do jutra</span>` : ''}
        ${lastFall ? `<span>Ostatni opad ${lastFall}${snow.lastFallCm ? ` · ${snow.lastFallCm} cm` : ''}</span>` : ''}
      </div>
    </div>`;

  const bar = (o, label) => o ? `<div class="meter"><div class="mtop"><b>${o.open}<small>/${o.total}</small></b><span>${label}</span></div>
      <div class="track"><i style="width:${Math.round((o.open / o.total) * 100)}%"></i></div></div>` : '';
  const status = S.closed ? liftStatusHtml(bar) : st?.ok ? `<div class="card status">
      ${bar(st.lifts, 'wyciągów otwartych')}${bar(st.pistes, 'tras otwartych')}
      ${st.byColor ? `<div class="colors">${st.byColor.map((c) => `<span><i style="background:${DIFF_COLOR[c.diff]}"></i>${c.open}/${c.total}</span>`).join('')}</div>` : ''}
      <p class="muted">Stan z ${new Date(st.fetched).toLocaleString('pl-PL', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })}</p>
    </div>` : '';

  const now = (l, name) => {
    if (!l) return '';
    const c = l.current;
    const [ic, txt] = wmo(c.weather_code);
    return `<div class="wnow"><span class="wic">${ic}</span><div class="wt"><small>${name}</small><b>${Math.round(c.temperature_2m)}°</b><span>${txt}</span></div>
      <div class="wx"><span>💨 ${Math.round(c.wind_speed_10m)} km/h</span><span>odczuw. ${Math.round(c.apparent_temperature)}°</span></div></div>`;
  };
  const hours = (l) => {
    if (!l) return '';
    const i0 = hourIndex(l);
    let h = '';
    for (let i = i0; i < Math.min(i0 + 12, l.hourly.time.length); i++) {
      const t = new Date(l.hourly.time[i] * 1000);
      h += `<div><small>${t.getHours()}:00</small><span>${wmo(l.hourly.weather_code[i])[0]}</span><b>${Math.round(l.hourly.temperature_2m[i])}°</b>${l.hourly.snowfall[i] ? `<small class="snow">${l.hourly.snowfall[i].toFixed(1)} cm</small>` : ''}</div>`;
    }
    return `<div class="hours">${h}</div>`;
  };
  const days = (l) => {
    if (!l) return '';
    const d = l.daily;
    return `<div class="days">${d.time.map((t, i) => {
      const dt = new Date(t * 1000);
      if (dt < new Date(new Date().toDateString())) return '';
      return `<div><span class="dn">${dt.toLocaleDateString('pl-PL', { weekday: 'short', day: 'numeric' })}</span><span class="di">${wmo(d.weather_code[i])[0]}</span>
        <span class="dt">${Math.round(d.temperature_2m_min[i])}° / <b>${Math.round(d.temperature_2m_max[i])}°</b></span><span class="ds">${d.snowfall_sum[i] >= 1 ? '❄️ ' + Math.round(d.snowfall_sum[i]) + ' cm' : ''}</span></div>`;
    }).join('')}</div>`;
  };

  $('#view').innerHTML = `
    ${hero('Śnieg i pogoda', 'Risoul 1850 · La Forêt Blanche')}
    <div class="content">
      ${w?.stale ? `<p class="warn">Brak zasięgu: prognoza z ${ago(w.t)}.</p>` : ''}
      ${snowCard}
      ${status}
      <div class="wrow">${w ? now(w.low, 'Dół 1850 m') + now(w.high, 'Góra 2570 m') : `<p class="muted">${S.weatherFailed ? 'Nie udało się pobrać prognozy. Spróbuję ponownie, gdy wróci internet.' : 'Wczytuję pogodę…'}</p>`}</div>
      <h3>Najbliższe godziny na górze</h3>${hours(w?.high)}
      <h3>Prognoza</h3>${days(w?.low)}
      <button class="toggle" id="cams-btn">📷 Kamery na żywo <span>${WEBCAMS.length} ${S.camsOpen ? '▴' : '▾'}</span></button>
      <div id="cams" class="cams" ${S.camsOpen ? '' : 'hidden'}>${WEBCAMS.map((c) => `<a href="${c.url}" target="_blank" rel="noopener">${esc(c.name)} <span>↗</span></a>`).join('')}</div>
      <p class="foot">Śnieg: ${snow ? 'pomiar ośrodka (skipass.com)' : 'model Open-Meteo'}. Prognoza: Open-Meteo.com (CC BY 4.0). Mapa: © OpenStreetMap contributors, OpenFreeMap.</p>
    </div>`;
  if ($('#lifts-btn')) $('#lifts-btn').onclick = () => { const c = $('#lifts-list'); c.hidden = !c.hidden; S.liftsOpen = !c.hidden; $('#lifts-btn span').textContent = c.hidden ? '▾' : '▴'; };
  $('#cams-btn').onclick = () => { const c = $('#cams'); c.hidden = !c.hidden; S.camsOpen = !c.hidden; $('#cams-btn span').textContent = `${WEBCAMS.length} ${c.hidden ? '▾' : '▴'}`; };
}

// Karta „Wyciągi i trasy dziś”: liczniki, godzina aktualizacji i rozwijana lista ze znaczkiem „zamknięty” / „otwarty”
const DIFF_ORDER = ['novice', 'easy', 'intermediate', 'advanced'];
function liftStatusHtml(bar) {
  const { list, running, updated } = S.closed;
  const shut = (i) => i.closed || !running[i.rs];
  const count = (k) => { const l = list.filter((i) => i.k === k); return l.length ? { open: l.filter((i) => !shut(i)).length, total: l.length } : null; };
  const byColor = DIFF_ORDER.map((d) => { const l = list.filter((i) => i.k === 'p' && i.diff === d); return { diff: d, open: l.filter((i) => !shut(i)).length, total: l.length }; }).filter((c) => c.total);
  const fmt = (iso) => new Date(iso).toLocaleString('pl-PL', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' });
  const old = Date.now() - new Date(S.lumi.fetched).getTime() > 3 * 3600 * 1000;
  const row = (i) => `<li class="${shut(i) ? 'shut' : ''}"><i class="${i.k === 'l' ? 'lift' : ''}" ${i.k === 'p' ? `style="background:${DIFF_COLOR[i.diff] || DIFF_COLOR.unknown}"` : ''}></i><span>${esc(i.name)}</span>${shut(i) ? `<em class="closed-badge">${i.k === 'p' ? 'zamknięta' : 'zamknięty'}</em>` : `<em class="closed-badge open-badge">${i.k === 'p' ? 'otwarta' : 'otwarty'}</em>`}</li>`;
  const sorted = (rs, k) => list.filter((i) => i.rs === rs && i.k === k)
    .sort((a, b) => shut(a) - shut(b) || (k === 'p' ? DIFF_ORDER.indexOf(a.diff) - DIFF_ORDER.indexOf(b.diff) : 0) || a.name.localeCompare(b.name, 'fr'));
  const resort = (rs, name) => `<h4>${name}</h4>${running[rs] ? '' : '<p class="muted">Dziś żaden wyciąg tu nie kursuje.</p>'}
    <b class="sub">🚡 Wyciągi</b><ul class="stlist">${sorted(rs, 'l').map(row).join('')}</ul>
    <b class="sub">⛷️ Trasy</b><ul class="stlist">${sorted(rs, 'p').map(row).join('')}</ul>`;
  return `<div class="card status">
      ${bar(count('l'), 'wyciągów czynnych')}${bar(count('p'), 'tras czynnych')}
      <div class="colors">${byColor.map((c) => `<span><i style="background:${DIFF_COLOR[c.diff]}"></i>${c.open}/${c.total}</span>`).join('')}</div>
      <p class="muted">Risoul i Vars, dane ośrodka. Sprawdzono ${fmt(S.lumi.fetched)}${updated ? `, ostatnia zmiana w ośrodku ${fmt(updated)}` : ''}.</p>
      ${old ? `<p class="warn">Brak świeżych danych (ostatnio ${ago(S.lumi.fetched)}). Stan mógł się zmienić.</p>` : ''}
      <button class="toggle inner" id="lifts-btn">Lista wyciągów i tras <span>${S.liftsOpen ? '▴' : '▾'}</span></button>
      <div id="lifts-list" ${S.liftsOpen ? '' : 'hidden'}>${resort('R', 'Risoul')}${resort('V', 'Vars')}</div>
    </div>`;
}

// ---------------- ekipa ----------------
function renderGroup(soft) {
  const g = S.group;
  const v = $('#view');
  if (!g) { v.innerHTML = `${hero('Ekipa', 'Wczytuję…')}`; return; }
  const focused = document.activeElement?.id;
  if (soft && (focused === 'nick' || $('#modal').hidden === false)) {
    const ml = $('#members'); if (ml) ml.innerHTML = membersHtml();
    bindMemberButtons();
    return;
  }
  // odświeżanie co 20 s nie może zamykać tego, co ktoś właśnie rozwinął ani przewijać ekranu
  const openIds = soft ? [...v.querySelectorAll('details[open][id]')].map((d) => d.id) : [];
  const scroll = v.scrollTop, nickTyped = soft ? $('#nick')?.value : null;
  const openAdmin = openIds.includes('adm');
  const until = g.me.share_until && new Date(g.me.share_until) > new Date() ? new Date(g.me.share_until) : null;
  const onSlope = g.members.filter((m) => m.pos && Date.now() - new Date(m.pos.t) < 15 * 60e3).length;
  v.innerHTML = `
    ${hero('Ekipa', `${g.members.length} ${g.members.length === 1 ? 'osoba' : g.members.length < 5 ? 'osoby' : 'osób'} · ${onSlope} na mapie teraz`)}
    <div class="content">
      ${g.offline ? `<p class="warn">Brak zasięgu – dane z ${ago(g.now)}.</p>` : ''}
      ${g.me.is_admin && g.pending?.length ? pendingHtml() : ''}
      <div class="card share ${until ? 'on' : ''}">
        <div class="share-top"><span class="share-ic">${until ? '📡' : '🙈'}</span>
          <div class="share-txt"><b>Udostępniaj moją lokalizację</b>
            <small>${until ? 'Ekipa widzi, gdzie jesteś, gdy masz otwartą aplikację.' : 'Ekipa nie widzi, gdzie jesteś.'}</small></div>
          <button id="sh-toggle" class="switch ${until ? 'on' : ''}" role="switch" aria-checked="${until ? 'true' : 'false'}" aria-label="Udostępniaj moją lokalizację"><span>${until ? 'TAK' : 'NIE'}</span><i></i></button>
        </div>
        ${S.geoErr ? `<p class="warn geo-err">⚠️ ${esc(S.geoErr)}<br><button id="geo-retry" class="primary">Spróbuj jeszcze raz</button></p>` : until && !S.pos ? '<p class="muted">Szukam Twojej pozycji GPS…</p>' : ''}
      </div>
      <div id="members">${membersHtml()}</div>
      ${g.me.is_admin ? adminHtml(openAdmin) : ''}
      <details class="small" id="g-dev"><summary>📱 Zaloguj się na innym telefonie</summary>
        <div class="card"><p class="muted">Utworzysz jednorazowy link (ważny 24 h). Otwórz go na drugim telefonie lub w innej przeglądarce, a będziesz tam zalogowany jako <b>${esc(g.me.nick)}</b>. Tutaj też zostajesz zalogowany.</p>
          <button id="dev-link" class="primary">Utwórz link logowania</button></div>
      </details>
      <details class="small" id="g-nick"><summary>Zmień swoją ksywę</summary>
        <div class="card"><label>Ksywa<input id="nick" value="${esc(g.me.nick)}" maxlength="24"></label><button id="nick-save" class="primary">Zapisz</button></div>
      </details>
      <p class="foot">${APP} · wersja ${__VERSION__} <small>(${__BUILD__})</small><br><small>Działa w: <b>${geoBrowser().app}</b>${geoBrowser().icon ? ' · otwarta z ikony na ekranie' : ' · otwarta jako strona'}</small></p>
    </div>`;
  if (soft) {
    openIds.forEach((id) => { const d = v.querySelector('#' + id); if (d) d.open = true; });
    if (nickTyped != null) $('#nick').value = nickTyped;
    v.scrollTop = scroll;
  }

  $('#sh-toggle').onclick = () => setSharing(until ? null : 'on');
  if ($('#geo-retry')) $('#geo-retry').onclick = () => { S.geoErr = null; renderGroup(true); startGeo(true); };
  $('#dev-link').onclick = async () => { try { loginLinkDialog(await rpc('device_link'), g.me.nick); } catch (e) { toast(e.message); } };
  $('#nick-save').onclick = async () => { try { await rpc('set_nick', { p_nick: $('#nick').value }); toast('Zmieniono ksywę.'); poll(); } catch (e) { toast(e.message); } };
  bindMemberButtons();
  if (g.me.is_admin) bindAdmin();
}

function placeOf(p) { return S.graph ? describePlace(p, S.graph, S.ski) : ''; }

function membersHtml() {
  const g = S.group;
  return g.members.map((m) => {
    const me = m.id === g.me.id;
    const pos = me ? (sharing() && S.pos ? { ...S.pos, t: new Date(S.pos.t).toISOString() } : null) : m.pos;
    const fresh = pos && Date.now() - new Date(pos.t).getTime() <= 10 * 60 * 1000;
    let where;
    if (pos) where = me ? placeOf(pos) : `${placeOf(pos)}<span class="when">${seenAt(pos.t)}</span>`;
    else if (me) where = 'nie udostępniasz lokalizacji';
    else where = `ukrywa lokalizację<span class="when">w aplikacji ${seenAt(m.last_seen)}</span>`;
    let eta = '';
    if (pos && !me && S.pos && S.router) {
      const r = S.router.route({ coord: [S.pos.lon, S.pos.lat] }, { coord: [pos.lon, pos.lat] }, S.routeForm);
      if (!r.error && r.snapFrom < 500) eta = `<span class="eta-chip">🧭 ${fmtMin(r.secs)}</span>`;
    }
    return `<div class="member ${me ? 'me' : ''} ${pos && !fresh && !me ? 'stale' : ''} ${!pos && !me ? 'hidden-loc' : ''}">
      <div class="av" style="--pc:${personColor(m.nick)}">${esc(m.nick.slice(0, 2).toUpperCase())}${pos ? `<i class="${fresh || me ? 'live' : 'old'}"></i>` : ''}</div>
      <div class="mi"><b>${esc(m.nick)}${me ? ' <small>(Ty)</small>' : ''}${m.is_admin ? ' ⭐' : ''}</b><div class="where">${where}</div>${eta}</div>
      ${pos && !me ? `<div class="mb"><button data-show="${m.id}" title="Pokaż na mapie">${I.map}</button><button data-route="${m.id}" class="primary" title="Trasa do tej osoby">${I.route}</button></div>` : ''}
    </div>`;
  }).join('');
}

function bindMemberButtons() {
  document.querySelectorAll('[data-show]').forEach((b) => (b.onclick = () => {
    const m = S.group.members.find((x) => x.id === b.dataset.show);
    showTab('map'); S.map.flyTo({ center: [m.pos.lon, m.pos.lat], zoom: 15.5 });
  }));
  document.querySelectorAll('[data-route]').forEach((b) => (b.onclick = () => goRoute({ to: 'm:' + b.dataset.route })));
}

// „o 14:32 (5 min temu)”, a dla starszych dni „6 gru o 14:32”
function seenAt(iso) {
  if (!iso) return 'jeszcze nie';
  const d = new Date(iso);
  const day = (x) => x.toLocaleDateString('pl-PL', { timeZone: 'Europe/Paris' });
  if (day(d) !== day(new Date())) return `${d.toLocaleDateString('pl-PL', { day: 'numeric', month: 'short', timeZone: 'Europe/Paris' })} o ${hhmm(iso)}`;
  return `o ${hhmm(iso)} (${ago(iso)})`;
}

// Pełny czas pozycji do dymku na mapie: „dziś o 14:32 (5 min temu)”, „wczoraj o 9:10”, „12 gru o 16:05”
function posWhen(iso) {
  const d = new Date(iso);
  const day = (x) => x.toLocaleDateString('pl-PL', { timeZone: 'Europe/Paris' });
  if (day(d) === day(new Date())) return `dziś o ${hhmm(iso)} (${ago(iso)})`;
  if (day(d) === day(new Date(Date.now() - 86400e3))) return `wczoraj o ${hhmm(iso)}`;
  return `${d.toLocaleDateString('pl-PL', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/Paris' })} o ${hhmm(iso)}`;
}
function personInfo(m) {
  if (!m?.pos) return {};
  let eta = '';
  if (S.pos && S.router) {
    const r = S.router.route({ coord: [S.pos.lon, S.pos.lat] }, { coord: [m.pos.lon, m.pos.lat] }, S.routeForm);
    if (!r.error && r.snapFrom < 500) eta = fmtMin(r.secs);
  }
  return { when: posWhen(m.pos.t), place: placeOf(m.pos), eta };
}

async function setSharing(mode) {
  // jeden przełącznik: włączone = do odwołania (pozycja i tak idzie tylko przy otwartej aplikacji)
  const until = mode ? new Date('2999-01-01') : null;
  if (until) startGeo(true); // od razu, jeszcze w kliknięciu
  try {
    await rpc('set_sharing', { p_until: until?.toISOString() ?? null });
    await poll();
    if (until) maybeSend(true);
    toast(until ? 'Ekipa widzi teraz, gdzie jesteś.' : 'Ekipa już nie widzi, gdzie jesteś.');
  } catch (e) { toast(e.message); }
}

// zamknięte wyciągi na końcu listy, z dopiskiem
function liftOptions(prefix, selected) {
  if (!S.graph) return '';
  return [...S.graph.lifts].sort((a, b) => isShut(a) - isShut(b) || a.name.localeCompare(b.name, 'fr'))
    .map((l) => { const v = prefix + S.graph.lifts.indexOf(l); return `<option value="${v}" ${selected === v ? 'selected' : ''}>${esc(l.name)} (${liftKind(l)})${isShut(l) ? ' ❌ zamknięty' : ''}</option>`; }).join('');
}
const liftKind = (l) => (l.type === 'chair_lift' ? 'kanapa' : typePl(l.type)) + (l.seats > 1 ? ` ${l.seats}-os.` : '');

// ---------------- admin ----------------
function pendingHtml() {
  const g = S.group;
  return `<div class="card pending"><b>🙋 Chcą dołączyć (${g.pending.length})</b>
      ${g.pending.map((p) => `<div class="member"><div class="av" style="--pc:${personColor(p.nick)}">${esc(p.nick.slice(0, 2).toUpperCase())}</div><div class="mi"><b>${esc(p.nick)}</b><div class="where">${ago(p.t)}</div></div>
        <div class="mb"><button data-ok="${p.id}" class="primary">Wpuść</button><button data-no="${p.id}">✕</button></div></div>`).join('')}
    </div>`;
}
function adminHtml(open) {
  const g = S.group;
  return `<details class="admin" id="adm" ${open ? 'open' : ''}><summary>⚙️ Panel admina</summary>
    <div class="card"><b>Zaproś kogoś do ekipy</b>
      <p class="muted">Każde stuknięcie tworzy <b>nowy link dla jednej osoby</b> (ważny 7 dni). Dla kolejnej osoby stuknij jeszcze raz.</p>
      <button id="inv-create" class="primary big">➕ Zaproś osobę</button>
      <p class="muted small-gap">Wysłałeś kiedyś wspólny link (ten sam dla wszystkich)? <button id="inv-new" class="link">Unieważnij go</button></p></div>
    <p class="muted">„📱 Link” przy osobie tworzy jej link logowania, gdy zmieni telefon albo przeglądarkę i nie może wejść.</p>
    <div class="card"><b>Członkowie</b>
      ${g.members.filter((m) => m.id !== g.me.id).map((m) => `<div class="member"><div class="mi"><b>${esc(m.nick)}</b>${m.is_admin ? ' ⭐ admin' : ''}</div>
        <div class="mb"><button data-adm="${m.id}" data-v="${m.is_admin ? 0 : 1}">${m.is_admin ? 'Odbierz ⭐' : 'Daj ⭐'}</button><button data-dl="${m.id}" title="Link logowania na nowym telefonie">📱 Link</button><button data-rm="${m.id}">Usuń</button></div></div>`).join('') || '<p class="muted">Brak innych osób.</p>'}
    </div>
    <div class="card"><b>Po wyjeździe</b>
      <div class="row"><button id="adm-wipe" class="danger">Usuń wszystkie dane ekipy</button></div></div>
  </details>`;
}
function bindAdmin() {
  const g = S.group;
  const act = async (fn, args, msg) => { try { await rpc(fn, args); toast(msg); poll(); } catch (e) { toast(e.message); } };
  document.querySelectorAll('[data-ok]').forEach((b) => (b.onclick = () => act('admin_decide', { p_member: b.dataset.ok, p_approve: true }, 'Wpuszczono do ekipy.')));
  document.querySelectorAll('[data-no]').forEach((b) => (b.onclick = () => act('admin_decide', { p_member: b.dataset.no, p_approve: false }, 'Odrzucono.')));
  document.querySelectorAll('[data-adm]').forEach((b) => (b.onclick = () => act('admin_set_admin', { p_member: b.dataset.adm, p_is_admin: b.dataset.v === '1' }, 'Zmieniono uprawnienia.')));
  document.querySelectorAll('[data-dl]').forEach((b) => (b.onclick = async () => {
    try { loginLinkDialog(await rpc('admin_device_link', { p_member: b.dataset.dl }), g.members.find((x) => x.id === b.dataset.dl)?.nick); } catch (e) { toast(e.message); }
  }));
  document.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = () => confirmDo('Usunąć tę osobę z ekipy?', () => act('admin_remove', { p_member: b.dataset.rm }, 'Usunięto.'))));
  $('#inv-create').onclick = async () => {
    try { inviteDialog(await rpc('admin_create_invite')); } catch (e) { toast(e.message); }
  };
  $('#inv-new').onclick = () => confirmDo('Unieważnić wspólny link wysłany wcześniej? Osoby już w ekipie zostają, a nowe zaprosisz przyciskiem „Zaproś osobę”.', () => act('admin_new_invite', {}, 'Stary wspólny link już nie działa.'));
  // dwa kroki: pytanie, a potem wpisanie słowa USUŃ (przypadkowe stuknięcie nic nie skasuje)
  $('#adm-wipe').onclick = () => confirmDo('Usunąć WSZYSTKIE dane ekipy: osoby, pozycje, czat i miejsca spotkań? Zostaje tylko Twoje konto. Tego nie da się cofnąć.',
    () => confirmTyped('To ostatnie potwierdzenie. Wpisz USUŃ, żeby skasować wszystkie dane ekipy.', 'USUŃ', () => act('admin_wipe', {}, 'Dane usunięte.')));
}
// okno z nowym zaproszeniem dla jednej osoby
function inviteDialog(code) {
  const link = `${location.origin}${location.pathname}#join=${code}`;
  const m = $('#modal');
  m.hidden = false;
  m.innerHTML = `<div class="card"><h2>➕ Nowe zaproszenie</h2>
    <p>Wyślij ten link <b>jednej osobie</b>. Działa raz, przez 7 dni. Dla kolejnej osoby utwórz nowy.</p>
    <p class="muted break">${esc(link)}</p>
    <div class="row">${navigator.share ? '<button class="primary" id="iv-share">Wyślij</button>' : ''}<button ${navigator.share ? '' : 'class="primary"'} id="iv-copy">Kopiuj</button><button id="iv-x">Zamknij</button></div></div>`;
  $('#iv-x').onclick = () => (m.hidden = true);
  $('#iv-copy').onclick = async () => {
    try { await navigator.clipboard.writeText(link); toast('Skopiowano zaproszenie.'); }
    catch { toast('Nie udało się skopiować. Przytrzymaj link powyżej i wybierz Kopiuj.', 5000); }
  };
  if ($('#iv-share')) $('#iv-share').onclick = async () => {
    try { await navigator.share({ title: APP, text: 'Dołącz do Ski Dream Team – naszej aplikacji na Risoul:', url: link }); m.hidden = true; } catch {}
  };
}

// okno z jednorazowym linkiem logowania (do wysłania sobie lub znajomemu)
function loginLinkDialog(code, nick) {
  const link = `${location.origin}${location.pathname}#login=${code}`;
  const m = $('#modal');
  m.hidden = false;
  m.innerHTML = `<div class="card"><h2>📱 Link logowania</h2>
    <p>Otwórz go na nowym telefonie, a zalogujesz się jako <b>${esc(nick || '')}</b>. Działa <b>jeden raz</b> przez 24 h, więc nie wysyłaj go nikomu innemu.</p>
    <p class="muted break">${esc(link)}</p>
    <p class="muted">Ikona na ekranie iPhone'a loguje się osobno: stuknij <b>Kopiuj</b>, otwórz ikonę i stuknij tam <b>„📋 Wklej link i zaloguj”</b>.</p>
    <div class="row"><button class="primary" id="dl-copy">Kopiuj</button>${navigator.share ? '<button id="dl-share">Wyślij</button>' : ''}<button id="dl-x">Zamknij</button></div></div>`;
  $('#dl-x').onclick = () => (m.hidden = true);
  $('#dl-copy').onclick = async () => {
    try { await navigator.clipboard.writeText(link); toast('Skopiowano link logowania.'); }
    catch { toast('Nie udało się skopiować. Przytrzymaj link powyżej i wybierz Kopiuj.', 5000); }
  };
  if ($('#dl-share')) $('#dl-share').onclick = async () => { try { await navigator.share({ title: APP, text: 'Link logowania do Ski Dream Team:', url: link }); } catch {} };
}
function confirmDo(q, fn) {
  const m = $('#modal');
  m.hidden = false;
  m.innerHTML = `<div class="card"><p>${esc(q)}</p><div class="row"><button class="primary" id="c-yes">Tak</button><button id="c-no">Nie</button></div></div>`;
  $('#c-no').onclick = () => (m.hidden = true);
  $('#c-yes').onclick = () => { m.hidden = true; fn(); };
}

// potwierdzenie wpisaniem słowa: przycisk działa dopiero, gdy wpisane słowo się zgadza
function confirmTyped(q, word, fn) {
  const m = $('#modal');
  const norm = (x) => x.trim().toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/Ł/g, 'L');
  m.hidden = false;
  m.innerHTML = `<div class="card"><p>${esc(q)}</p><input id="c-word" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="${esc(word)}"><div class="row"><button class="danger" id="c-yes" disabled>Usuń na zawsze</button><button id="c-no">Anuluj</button></div></div>`;
  const inp = $('#c-word'), yes = $('#c-yes');
  inp.oninput = () => (yes.disabled = norm(inp.value) !== norm(word));
  inp.focus();
  $('#c-no').onclick = () => (m.hidden = true);
  yes.onclick = () => { if (norm(inp.value) !== norm(word)) return; m.hidden = true; fn(); };
}

// ---------------- trasa ----------------
function goRoute(pre) {
  Object.assign(S.routeForm, pre);
  computeRoute();
}

function renderRoute() {
  const f = S.routeForm, g = S.group;
  const v = $('#view');
  if (!S.router) { v.innerHTML = `${hero('Dokąd jedziemy?', '')}<div class="content"><p class="warn">Brak danych tras. Odśwież aplikację, gdy będzie internet.</p></div>`; return; }
  const people = (g?.members || []).filter((m) => m.pos && m.id !== g.me.id);
  v.innerHTML = `${hero('Dokąd jedziemy?', 'Trasa z czasem dojazdu i przesiadkami')}
    <div class="content">
      <button class="primary big hotel-btn" id="r-hotel">🏨 Wracam do hotelu</button>
      <div class="pick-row"><button class="big pick-btn" id="r-pick">🎯 Cel na mapie</button><button class="big pick-btn" id="r-ab">📐 Z punktu A do B</button></div>
      ${people.length ? `<div class="quick">${people.map((m) => `<button data-to="m:${m.id}"><span class="dot" style="background:${personColor(m.nick)}"></span>Do: ${esc(m.nick)}</button>`).join('')}</div>` : ''}
      <div class="card">
        <label>Skąd<select id="r-from"><option value="me">📍 Moja pozycja (GPS)</option><option value="hotel">🏨 Hotel MMV Le Silvana</option>
          <option value="__pickfrom">🎯 Wskaż start na mapie…</option>
          ${S.pickFrom ? '<option value="pickfrom">📍 Start wskazany na mapie (A)</option>' : ''}
          ${barOption(f.from)}
          <optgroup label="Górna stacja wyciągu">${liftOptions('top:', f.from)}</optgroup>
          <optgroup label="Dolna stacja wyciągu">${liftOptions('bot:', f.from)}</optgroup></select></label>
        ${barPicker('from')}
        <label>Dokąd<select id="r-to">
          <option value="hotel">🏨 Hotel MMV Le Silvana</option>
          <option value="__pick">🎯 Pokaż na mapie…</option>
          ${S.pick ? '<option value="pick">📍 Miejsce wskazane na mapie</option>' : ''}
          ${people.length ? `<optgroup label="Do znajomego">${people.map((m) => `<option value="m:${m.id}">👤 ${esc(m.nick)}</option>`).join('')}</optgroup>` : ''}
          ${barOption(f.to)}
          <optgroup label="Dolna stacja wyciągu">${liftOptions('bot:', f.to)}</optgroup>
        </select></label>
        ${barPicker('to')}
        <details class="opts" ${f.level !== 'srednio' || f.avoid !== 'none' || f.noDrag ? 'open' : ''}><summary>Opcje: tempo, trudność tras, orczyki</summary>
          <div class="row2">
            <label>Tempo<select id="r-level"><option value="wolno">Spokojnie</option><option value="srednio">Średnio</option><option value="szybko">Szybko</option></select></label>
            <label>Trasy<select id="r-avoid"><option value="none">Wszystkie</option><option value="hard">Bez czarnych</option><option value="redblack">Tylko zielone i niebieskie</option></select></label>
          </div>
          <label class="chk"><input type="checkbox" id="r-drag" ${f.noDrag ? 'checked' : ''}> Unikaj orczyków i talerzyków</label>
        </details>
        <button class="primary big" id="r-go">Pokaż trasę na mapie</button>
        <p class="err" id="r-err"></p>
      </div>
    </div>`;
  $('#r-from').value = f.from; $('#r-to').value = f.to; $('#r-level').value = f.level; $('#r-avoid').value = f.avoid;
  const readForm = () => Object.assign(f, { from: $('#r-from').value, to: $('#r-to').value, level: $('#r-level').value, avoid: $('#r-avoid').value, noDrag: $('#r-drag').checked });
  v.querySelectorAll('.barpick').forEach((d) => {
    d.ontoggle = () => { S.barsOpen[d.dataset.for] = d.open; };
    d.querySelectorAll('[data-pickbar]').forEach((b) => (b.onclick = () => {
      readForm();
      f[d.dataset.for] = 'bar:' + b.dataset.pickbar;
      S.barsOpen[d.dataset.for] = false; // wybrany: lista się zwija, bar widać w polu wyżej
      renderRoute();
    }));
  });
  $('#r-go').onclick = () => {
    readForm();
    if (f.from === '__pickfrom') { f.from = 'me'; startPick('from'); return; }
    if (f.to === '__pick') { f.to = 'hotel'; startPick(); } else computeRoute();
  };
  $('#r-from').onchange = () => { if ($('#r-from').value === '__pickfrom') { readForm(); f.from = 'me'; startPick('from'); } };
  $('#r-ab').onclick = () => { readForm(); if (f.to === '__pick') f.to = 'hotel'; startPick('from', true); };
  $('#r-pick').onclick = () => { readForm(); if (f.to === '__pick') f.to = 'hotel'; startPick(); };
  $('#r-to').onchange = () => { if ($('#r-to').value === '__pick') { readForm(); f.to = 'hotel'; startPick(); } };
  $('#r-hotel').onclick = () => { readForm(); Object.assign(f, { from: 'me', to: 'hotel' }); computeRoute(); };
  v.querySelectorAll('[data-to]').forEach((b) => (b.onclick = () => { readForm(); Object.assign(f, { from: 'me', to: b.dataset.to }); computeRoute(); }));
}

// Bary: na liście tylko wybrany bar, a cała lista w zwijanym panelu pod polem (rzadziej używana)
const barOption = (v) => { const b = v?.startsWith('bar:') && barByN(v.slice(4)); return b ? `<option value="bar:${b.n}">🍴 ${b.n}. ${esc(b.name)}</option>` : ''; };
const barPicker = (which) => `<details class="barpick" data-for="${which}" ${S.barsOpen[which] ? 'open' : ''}>
    <summary><span class="bar-ico">🍴</span>Bary</summary>
    <div class="bar-grid">${BARS.map((b) => `<button type="button" data-pickbar="${b.n}" class="${S.routeForm[which] === 'bar:' + b.n ? 'on' : ''}"><i>${b.n}</i>${esc(b.name)}</button>`).join('')}</div>
  </details>`;

function endpoint(v) {
  const g = S.graph;
  if (v === 'me') { if (!S.pos) return { error: S.geoErr || 'Czekam na Twoją pozycję GPS. Spróbuj za chwilę albo wybierz wyciąg jako start.' }; return { coord: [S.pos.lon, S.pos.lat] }; }
  if (v === 'hotel') return { node: g.hotel };
  if (v.startsWith('m:')) {
    const m = S.group?.members.find((x) => x.id === v.slice(2));
    if (!m?.pos) return { error: 'Ta osoba nie udostępnia lokalizacji.' };
    const [node, d] = S.router.nearestNode([m.pos.lon, m.pos.lat]); // osoba poza trasą: najbliższy punkt na trasie
    return { node, snap: d };
  }
  if (v.startsWith('bar:')) {
    const b = barByN(v.slice(4));
    if (!b) return { error: 'Nie ma takiego baru.' };
    const [node, d] = S.router.nearestNode([b.lon, b.lat]);
    return { node, snap: d };
  }
  if (v === 'pick') return S.pick ? { node: S.pick.node, snap: S.pick.d } : { error: 'Wskaż cel na mapie.' };
  if (v === 'pickfrom') return S.pickFrom ? { node: S.pickFrom.node, snap: S.pickFrom.d } : { error: 'Wskaż start na mapie.' };
  if (v.startsWith('top:')) return { node: g.lifts[+v.slice(4)].top };
  if (v.startsWith('bot:')) return { node: g.lifts[+v.slice(4)].bottom };
  return { error: 'Wybierz start i cel.' };
}

function destName(v) {
  if (v === 'hotel') return 'Hotel';
  if (v.startsWith('m:')) return S.group?.members.find((x) => x.id === v.slice(2))?.nick || 'znajomy';
  if (v === 'pick') return 'wskazane miejsce';
  if (v.startsWith('bar:')) { const b = barByN(v.slice(4)); return b ? `${b.n}. ${b.name}` : 'bar'; }
  if (v.startsWith('bot:')) return S.graph.lifts[+v.slice(4)].name;
  return 'cel';
}
// skąd (pokazywane w panelu trasy, gdy start nie jest Twoją pozycją)
function fromName(v) {
  if (v === 'me') return '';
  if (v === 'hotel') return 'Hotel';
  if (v === 'pickfrom') return 'punkt A';
  if (v.startsWith('bar:')) { const b = barByN(v.slice(4)); return b ? `${b.n}. ${b.name}` : ''; }
  if (v.startsWith('top:')) return S.graph.lifts[+v.slice(4)].name + ' (góra)';
  if (v.startsWith('bot:')) return S.graph.lifts[+v.slice(4)].name + ' (dół)';
  return '';
}

// Liczy trasę i od razu pokazuje ją na mapie (kroki są w panelu na dole, zwinięte)
function computeRoute() {
  if (!S.router) return;
  const f = S.routeForm;
  if (f.from === 'me' && !S.pos) startGeo(true);
  const a = endpoint(f.from), b = endpoint(f.to);
  const res = a.error || b.error ? { error: a.error || b.error } : S.router.route(a, b, { ...f, closedRefs: S.closed?.closed });
  if (res.error) {
    if (S.tab !== 'route') showTab('route');
    const e = $('#r-err'); if (e) e.textContent = res.error;
    toast(res.error, 5000);
    return;
  }
  res.dest = f.to === 'pick' && f.from === 'pickfrom' ? 'punkt B' : destName(f.to);
  res.from = fromName(f.from);
  if (a.snap > 30 && f.from.startsWith('bar:')) toast(`${res.from} jest ok. ${Math.round(a.snap)} m od trasy – start od najbliższego punktu na trasie.`, 4500);
  else if (a.snap > 30) toast(`Start poza trasą – zaczynam od najbliższego punktu na trasie (${Math.round(a.snap)} m od wskazanego miejsca).`, 4500);
  else if (b.snap > 30 && f.to.startsWith('bar:')) toast(`${res.dest} jest ok. ${Math.round(b.snap)} m od trasy – resztę dojdziesz pieszo.`, 4500);
  else if (b.snap > 30) toast(`Cel poza trasą – prowadzę do najbliższego punktu na trasie (${Math.round(b.snap)} m od celu).`, 4500);
  else if (res.snapFrom > 1000) toast(`Jesteś ${fmtDist(res.snapFrom)} od najbliższej trasy – czas liczę od najbliższego punktu na stoku.`, 5000);
  else if (res.snapFrom > 30) toast(`Jesteś ${Math.round(res.snapFrom)} m od trasy – trasa zaczyna się w najbliższym punkcie na stoku.`, 4500);
  if (res.closedUsed?.length) toast(`Uwaga: nie ma drogi bez zamkniętych odcinków (${res.closedUsed.join(', ')}).`, 6000);
  S.route = res; S.stepsOpen = false; S.sheetMin = false;
  showTab('map');
  // trasa ma się zmieścić nad panelem z czasem i pasek zakładek
  const below = ($('#sheet').offsetHeight || 220) + 100;
  if (S.map?.getSource('route')) setRoute(S.map, res, { bottom: Math.min(below, innerHeight * 0.6) });
}

// Trasa znika tylko po wyznaczeniu nowej albo po świadomym „Usuń trasę”
function clearRoute() {
  S.route = null; S.stepsOpen = false; S.sheetMin = false;
  if (S.map) setRoute(S.map, null);
  renderSheet();
  toast('Trasa usunięta', 2000);
}

function setSheet(min, steps = S.stepsOpen) { S.sheetMin = min; S.stepsOpen = !min && steps; renderSheet(); }

function renderSheet() {
  const sh = $('#sheet');
  const r = S.route;
  const show = Boolean(r && S.tab === 'map');
  sh.hidden = !show;
  document.body.classList.toggle('has-route', show);
  if (!show) return;
  const arrive = new Date(Date.now() + r.secs * 1000).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
  sh.classList.toggle('min', S.sheetMin);
  sh.classList.toggle('open', S.stepsOpen);
  if (S.sheetMin) {
    // zwinięty panel: jedna linijka, mapa prawie cała widoczna, trasa dalej na mapie
    sh.innerHTML = `<button id="r-expand" class="sh-mini" title="Pokaż szczegóły trasy">
      <b>${fmtMin(r.secs)}</b><span>do: <b>${esc(r.dest)}</b> · ok. ${arrive}</span><i>▴</i></button>`;
    $('#r-expand').onclick = () => setSheet(false, false);
    swipe($('#r-expand'));
    return;
  }
  const icon = { lift: '🚡', ski: '⛷️', walk: '🚶', up: '⬆️' };
  sh.innerHTML = `<div class="sh-head">
    <div class="grab" title="Zwiń"></div>
    <div class="sh-top">
      <div class="sh-eta"><b>${fmtMin(r.secs)}</b><span>${r.from ? `z: <b>${esc(r.from)}</b> · ` : ''}do: <b>${esc(r.dest)}</b> · na miejscu ok. ${arrive}</span></div>
      <button id="r-min" class="round" title="Zwiń panel (trasa zostaje na mapie)">▾</button>
    </div>
    ${r.closedUsed?.length ? `<p class="warn closed-warn">⚠️ Nie ma drogi omijającej zamknięte: <b>${r.closedUsed.map(esc).join(', ')}</b>. Sprawdź na miejscu, czy da się przejechać.</p>` : ''}
    <div class="chain">${r.liftList.length ? r.liftList.map((l, i) => `<span class="lchip ${l.closed ? 'shut' : ''}"><i>${i + 1}</i><b>${esc(l.name)}</b><small>${l.closed ? '❌ zamknięty' : esc(l.desc)}</small></span>`).join('<span class="arr">→</span>') : '<span class="lchip"><b>Bez wyciągów – tylko zjazd</b></span>'}</div>
    <button class="toggle" id="r-steps">${S.stepsOpen ? 'Zwiń kroki trasy' : `Kroki trasy (${r.steps.length})`} <span>${S.stepsOpen ? '▴' : '▾'}</span></button>
    </div>
    <div class="steps-wrap" ${S.stepsOpen ? '' : 'hidden'}>
      <ol class="steps">${r.steps.map((s) => `<li class="${s.icon} ${s.warn ? 'w' : ''}" ${s.diff ? `style="border-left-color:${DIFF_COLOR[s.diff]}"` : ''}><span>${icon[s.icon]}</span><div><b ${s.diff ? `style="color:${DIFF_COLOR[s.diff]}"` : ''}>${esc(s.text)}</b><small>${esc(s.sub)}</small></div></li>`).join('')}</ol>
      <p class="muted">Czas to szacunek: zależy od kolejek. ${S.closed ? 'Trasa omija zamknięte wyciągi i trasy.' : ''}</p>
      ${S.stepsOpen ? '<button id="r-clear" class="link-danger">Usuń trasę z mapy</button>' : ''}
    </div>
    ${S.stepsOpen ? '' : '<button id="r-clear" class="link-danger">Usuń trasę z mapy</button>'}`;
  $('#r-min').onclick = () => setSheet(true);
  sh.querySelector('.grab').onclick = () => setSheet(true);
  $('#r-steps').onclick = () => { S.stepsOpen = !S.stepsOpen; renderSheet(); };
  $('#r-clear').onclick = clearRoute;
  swipe(sh.querySelector('.sh-head'));
}

// przesunięcie palcem w dół zwija panel trasy, w górę rozwija
function swipe(el) {
  let y0 = null;
  el.addEventListener('touchstart', (e) => { y0 = e.touches[0].clientY; }, { passive: true });
  el.addEventListener('touchend', (e) => {
    if (y0 == null) return;
    const dy = e.changedTouches[0].clientY - y0; y0 = null;
    if (dy > 40) { if (S.stepsOpen) setSheet(false, false); else setSheet(true); }
    else if (dy < -40 && S.sheetMin) setSheet(false, false);
  }, { passive: true });
}

// ---------------- cel wskazany palcem ----------------
// what: 'to' (cel) albo 'from' (start); ab: po starcie od razu pytamy o cel i liczymy trasę A → B
function startPick(what = 'to', ab = false) {
  if (!S.router) return;
  S.picking = true; S.pickFor = what; S.pickAB = ab;
  // nowa trasa A→B: poprzednia znika od razu, nie dopiero po wskazaniu punktu
  if (ab && what === 'from' && S.route) { S.route = null; S.stepsOpen = false; setRoute(S.map, null); }
  showTab('map');
  setPicking(S.map, true);
  $('#pickbar span').textContent = what === 'from'
    ? `👆 Dotknij mapy albo baru tam, skąd startujesz${ab ? ' (punkt A)' : ''}`
    : ab ? '👆 Teraz dotknij celu albo baru (punkt B)' : '👆 Dotknij mapy albo baru tam, dokąd chcesz dojechać';
  $('#pickbar').hidden = false;
  document.body.classList.add('picking');
}
function stopPick() {
  S.picking = false;
  setPicking(S.map, false);
  setPickMark(S.map, null);
  $('#pickbar').hidden = true;
  document.body.classList.remove('picking');
}
function pickAt(coord) {
  const [node, d] = S.router.nearestNode(coord);
  if (node < 0) return;
  if (S.pickFor === 'from') {
    S.pickFrom = { node, d };
    S.routeForm.from = 'pickfrom';
    if (S.pickAB) { startPick('to', true); setPickMark(S.map, S.graph.nodes[node]); return; }
    stopPick();
    showTab('route'); // start ustawiony: wybierz cel w formularzu
    toast('Start ustawiony. Wybierz, dokąd jedziesz, i stuknij „Pokaż trasę na mapie”.', 4500);
    return;
  }
  S.pick = { node, d };
  stopPick();
  goRoute({ to: 'pick' });
}

// Bar stuknięty w trybie wskazywania: staje się startem (A) albo celem (B) pod własną nazwą
function pickBar(n) {
  const b = barByN(n);
  if (!b) return;
  if (S.pickFor === 'from') {
    S.routeForm.from = 'bar:' + n;
    if (S.pickAB) { startPick('to', true); setPickMark(S.map, [b.lon, b.lat]); toast(`Start (A): ${b.n}. ${b.name}`, 2500); return; }
    stopPick();
    showTab('route');
    toast(`Start: ${b.n}. ${b.name}. Wybierz, dokąd jedziesz, i stuknij „Pokaż trasę na mapie”.`, 4500);
    return;
  }
  stopPick();
  goRoute({ to: 'bar:' + n });
}

// ---------------- offline ----------------
function offlineDialog() {
  const m = $('#modal');
  const at = localStorage.getItem('offlineAt');
  m.hidden = false;
  m.innerHTML = `<div class="card"><h2>Mapa bez zasięgu</h2>
    <p>Zapisze mapę Risoul i Vars na telefonie (kilka MB). Najlepiej zrobić to na Wi-Fi w hotelu.</p>
    ${at ? `<p class="muted">Ostatnio zapisano ${ago(at)}.</p>` : ''}
    <div id="off-prog"></div>
    <div class="row"><button class="primary" id="off-go">Zapisz mapę</button><button id="off-x">Zamknij</button></div></div>`;
  $('#off-x').onclick = () => (m.hidden = true);
  $('#off-go').onclick = async () => {
    $('#off-go').disabled = true;
    try {
      const r = await downloadOffline(S.map, (d, t) => ($('#off-prog').textContent = `Pobrano ${d} z ${t}…`));
      $('#off-prog').textContent = r.failed ? `Gotowe, ale ${r.failed} elementów się nie pobrało. Spróbuj ponownie.` : 'Gotowe. Mapa działa teraz bez internetu.';
      if (!r.failed) $('#btn-offline')?.remove(); // zapisane: przycisk już niepotrzebny
    } catch { $('#off-prog').textContent = 'Nie udało się. Sprawdź połączenie.'; }
    $('#off-go').disabled = false;
  };
}
