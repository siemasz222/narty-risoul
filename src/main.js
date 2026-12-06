import './style.css';
import { registerSW } from 'virtual:pwa-register';
import { rpc, token, setToken, configured, queueMessage, flushQueue, queued } from './api.js';
import { createMap, addSkiLayers, setRoute, Markers, downloadOffline, esc } from './map.js';
import { Router, typePl } from './routing.js';
import { describePlace, ago, hhmm, fmtMin, fmtDist, dist, DIFF_COLOR } from './geo.js';
import { loadWeather, wmo, snowSum, hourIndex } from './weather.js';
import { HOTEL, WEBCAMS, LINKS } from './config.js';

registerSW({ immediate: true });

const $ = (s, el = document) => el.querySelector(s);
const S = {
  graph: null, ski: null, router: null, map: null, markers: null,
  me: null, group: null, pos: null, weather: null, status: null,
  tab: 'map', pick: null, lastSent: 0, lastSentPos: null, watchId: null, route: null,
  routeForm: { from: 'me', to: 'hotel', level: 'srednio', avoid: 'none', noDrag: false },
};

// ---------------- start ----------------
const hashJoin = new URLSearchParams(location.hash.slice(1)).get('join');
if (hashJoin) { localStorage.setItem('invite', hashJoin); history.replaceState(null, '', location.pathname); }

boot();
async function boot() {
  renderShell();
  if (!configured()) return renderGate('config');
  if (!token()) return renderGate('join');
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
      <button id="btn-locate" title="Moja pozycja">◎</button>
      <button id="btn-offline" title="Pobierz mapę offline">⤓</button>
    </div>
    <div id="pickbar" hidden><span>Dotknij mapy, aby wybrać miejsce zbiórki</span><button id="pick-cancel">Anuluj</button></div>
    <section id="view" hidden></section>
    <nav id="tabs">
      <button data-tab="map">🗺️<span>Mapa</span></button>
      <button data-tab="cond">❄️<span>Warunki</span></button>
      <button data-tab="group">👥<span>Grupa</span><em id="badge" hidden></em></button>
      <button data-tab="route">🧭<span>Trasa</span></button>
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

// ---------------- dołączanie ----------------
function renderGate(kind) {
  const g = $('#gate');
  g.hidden = false;
  const inv = localStorage.getItem('invite') || '';
  if (kind === 'config') {
    g.innerHTML = `<div class="card"><h1>Narty Risoul</h1><p>Aplikacja nie jest jeszcze połączona z bazą danych.</p></div>`;
  } else if (kind === 'join') {
    g.innerHTML = `<div class="card">
      <h1>🎿 Narty Risoul</h1>
      <p>Prywatna aplikacja naszej grupy. Wpisz swoją ksywę. Admin zatwierdzi Cię, zanim zobaczysz grupę.</p>
      <label>Ksywa<input id="j-nick" maxlength="24" autocomplete="nickname" placeholder="np. Bigos"></label>
      <label ${inv ? 'hidden' : ''}>Kod zaproszenia<input id="j-code" value="${esc(inv)}" autocapitalize="off"></label>
      <button class="primary" id="j-go">Dołącz</button>
      <p class="err" id="j-err"></p>
      ${installHint()}
    </div>`;
    $('#j-go').onclick = async () => {
      const nick = $('#j-nick').value.trim(), code = $('#j-code').value.trim();
      $('#j-err').textContent = '';
      if (!code) return ($('#j-err').textContent = 'Brak kodu zaproszenia. Otwórz link od admina.');
      try {
        const r = await rpc('join_group', { p_invite: code, p_nick: nick }, false);
        setToken(r.token);
        localStorage.removeItem('invite');
        location.reload();
      } catch (e) { $('#j-err').textContent = e.message; }
    };
  } else if (kind === 'pending') {
    g.innerHTML = `<div class="card"><h1>Prawie gotowe</h1>
      <p>Cześć <b>${esc(S.me.nick)}</b>! Czekasz na zatwierdzenie przez admina. Ta strona odświeży się sama.</p>${installHint()}</div>`;
    setTimeout(() => location.reload(), 15000);
  } else if (kind === 'rejected') {
    g.innerHTML = `<div class="card"><h1>Brak dostępu</h1><p>Admin nie zatwierdził tego konta.</p>
      <button id="g-reset">Zacznij od nowa</button></div>`;
    $('#g-reset').onclick = () => { setToken(null); location.reload(); };
  } else {
    g.innerHTML = `<div class="card"><h1>Brak zasięgu</h1><p>Otwórz aplikację ponownie, gdy złapiesz internet.</p></div>`;
  }
}

function installHint() {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (standalone) return '';
  return ios
    ? `<p class="hint">📲 Na iPhonie otwórz tę stronę w Safari, stuknij <b>Udostępnij</b> i wybierz <b>Do ekranu początkowego</b>. Tylko wtedy działają powiadomienia i tryb offline.</p>`
    : `<p class="hint">📲 W Chrome stuknij menu ⋮ i wybierz <b>Zainstaluj aplikację</b> (lub „Dodaj do ekranu głównego”).</p>`;
}

// ---------------- aplikacja ----------------
async function startApp() {
  $('#gate').hidden = true;
  document.querySelectorAll('#tabs button').forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));
  S.map = createMap($('#map'));
  S.markers = new Markers(S.map);
  const [graph, ski] = await Promise.all([fetchJson('data/graph.json'), fetchJson('data/ski.geojson')]);
  S.graph = graph; S.ski = ski;
  if (graph) S.router = new Router(graph);
  const onLoad = () => { if (ski) addSkiLayers(S.map, ski); if (S.route) setRoute(S.map, S.route.coords); };
  if (S.map.loaded()) onLoad(); else S.map.once('load', onLoad);
  S.map.on('click', (e) => {
    if (!S.pick) return;
    const cb = S.pick; S.pick = null; $('#pickbar').hidden = true;
    cb({ lat: e.lngLat.lat, lon: e.lngLat.lng });
  });
  $('#pick-cancel').onclick = () => { S.pick = null; $('#pickbar').hidden = true; showTab('group'); };
  $('#btn-locate').onclick = () => { startGeo(true); if (S.pos) S.map.flyTo({ center: [S.pos.lon, S.pos.lat], zoom: 15 }); };
  $('#btn-offline').onclick = offlineDialog;

  if (localStorage.getItem('geo') === '1') startGeo(false);
  showTab('map');
  poll();
  setInterval(() => { if (!document.hidden) poll(); }, 20000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { poll(); refreshCond(); } });
  addEventListener('online', () => { flushQueue(); poll(); });
  refreshCond();
  setInterval(() => { if (!document.hidden) refreshCond(); }, 15 * 60 * 1000);
  if (!localStorage.getItem('offlineAt')) setTimeout(() => toast('Wskazówka: przycisk ⤓ zapisuje mapę na telefonie na wypadek braku zasięgu.', 6000), 4000);
}

async function fetchJson(u) {
  try { const r = await fetch(u, { cache: 'no-cache' }); if (r.ok) return r.json(); } catch {}
  return null;
}

async function poll() {
  try {
    const st = await rpc('group_state', { p_since: new Date(Date.now() - 2 * 86400e3).toISOString() });
    S.group = st;
    localStorage.setItem('group', JSON.stringify(st));
  } catch (e) {
    if (e.code === 'NIEZNANY_CZLONEK' || e.code === 'NIEZATWIERDZONY') { setToken(null); location.reload(); return; }
    if (!S.group) S.group = JSON.parse(localStorage.getItem('group') || 'null');
    if (S.group) S.group.offline = true;
  }
  if (queued()) flushQueue();
  if (!S.group) return;
  S.markers.setPeople(S.group.members, S.group.me.id);
  S.markers.setMeet(S.group.meetpoint);
  checkSos();
  const pend = S.group.pending?.length || 0;
  $('#badge').hidden = !pend; $('#badge').textContent = pend;
  if (S.tab === 'group') renderGroup(true);
}

function sharing() {
  const u = S.group?.me?.share_until;
  return u && new Date(u) > new Date();
}

// ---------------- GPS ----------------
function startGeo(user) {
  if (!('geolocation' in navigator)) return toast('Ten telefon nie udostępnia lokalizacji.');
  if (S.watchId !== null) return;
  S.watchId = navigator.geolocation.watchPosition((p) => {
    localStorage.setItem('geo', '1');
    S.pos = { lat: p.coords.latitude, lon: p.coords.longitude, alt: p.coords.altitude, acc: p.coords.accuracy, t: Date.now() };
    S.markers?.setMe(S.pos);
    maybeSend();
  }, (err) => {
    S.watchId = null;
    if (user) toast(err.code === 1 ? 'Brak zgody na lokalizację. Włącz ją w ustawieniach przeglądarki.' : 'Nie udało się ustalić pozycji.');
  }, { enableHighAccuracy: true, maximumAge: 15000, timeout: 30000 });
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
  S.tab = t;
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
  const v = $('#view');
  v.hidden = t === 'map';
  $('#mapbar').hidden = t !== 'map';
  if (t === 'map') setTimeout(() => S.map?.resize(), 50);
  if (t === 'cond') renderCond();
  if (t === 'group') renderGroup();
  if (t === 'route') renderRoute();
  v.scrollTop = 0;
}

// ---------------- warunki ----------------
async function refreshCond() {
  const [w, st] = await Promise.all([loadWeather(), fetchJson('data/status.json')]);
  if (w) S.weather = w;
  if (st) { S.status = st; localStorage.setItem('status', JSON.stringify(st)); }
  else S.status = S.status || JSON.parse(localStorage.getItem('status') || 'null');
  if (S.tab === 'cond') renderCond();
}

function renderCond() {
  const w = S.weather, st = S.status;
  const loc = (l, name) => {
    if (!l) return '';
    const c = l.current, i = hourIndex(l);
    const [ic, txt] = wmo(c.weather_code);
    const depth = l.hourly.snow_depth?.[i];
    return `<div class="wcard">
      <div class="wtop"><span class="wic">${ic}</span><div><b>${name}</b><div class="muted">${txt}</div></div>
      <div class="wtemp">${Math.round(c.temperature_2m)}°<small>odczuw. ${Math.round(c.apparent_temperature)}°</small></div></div>
      <div class="wgrid">
        <div><small>Wiatr</small>${Math.round(c.wind_speed_10m)} km/h<br><small>porywy ${Math.round(c.wind_gusts_10m)}</small></div>
        <div><small>Śnieg 24 h</small>${snowSum(l, -24, 0)} cm<br><small>następne 24 h: ${snowSum(l, 0, 24)} cm</small></div>
        <div><small>Pokrywa (model)</small>${depth != null ? Math.round(depth * 100) + ' cm' : '–'}</div>
        <div><small>Izoterma 0°C</small>${Math.round(l.hourly.freezing_level_height[i])} m</div>
      </div></div>`;
  };
  const hours = (l) => {
    if (!l) return '';
    const i0 = hourIndex(l);
    let h = '';
    for (let i = i0; i < Math.min(i0 + 12, l.hourly.time.length); i++) {
      const t = new Date(l.hourly.time[i] * 1000);
      h += `<div><small>${t.getHours()}:00</small><span>${wmo(l.hourly.weather_code[i])[0]}</span><b>${Math.round(l.hourly.temperature_2m[i])}°</b><small>${Math.round(l.hourly.wind_gusts_10m[i])} km/h</small>${l.hourly.snowfall[i] ? `<small class="snow">${l.hourly.snowfall[i].toFixed(1)} cm</small>` : ''}</div>`;
    }
    return `<div class="hours">${h}</div>`;
  };
  const days = (l) => {
    if (!l) return '';
    const d = l.daily;
    return `<table class="days">${d.time.map((t, i) => {
      const dt = new Date(t * 1000);
      if (dt < new Date(new Date().toDateString())) return '';
      return `<tr><td>${dt.toLocaleDateString('pl-PL', { weekday: 'short', day: 'numeric' })}</td><td>${wmo(d.weather_code[i])[0]}</td>
        <td>${Math.round(d.temperature_2m_min[i])}° / ${Math.round(d.temperature_2m_max[i])}°</td>
        <td>${d.snowfall_sum[i] ? '❄️ ' + Math.round(d.snowfall_sum[i]) + ' cm' : ''}</td><td class="muted">${Math.round(d.wind_gusts_10m_max[i])} km/h</td></tr>`;
    }).join('')}</table>`;
  };
  const status = st?.ok
    ? `<div class="stat"><div><b>${st.lifts ? `${st.lifts.open}/${st.lifts.total}` : '–'}</b><small>wyciągi otwarte</small></div>
       <div><b>${st.pistes ? `${st.pistes.open}/${st.pistes.total}` : '–'}</b><small>trasy otwarte</small></div></div>
       ${st.byColor ? `<p class="muted">${st.byColor.map((c) => `<span class="dot" style="background:${DIFF_COLOR[c.diff]}"></span>${c.open}/${c.total}`).join(' &nbsp; ')}</p>` : ''}
       <p class="muted">Stan z ${new Date(st.fetched).toLocaleString('pl-PL', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })}, źródło: risoul.com</p>`
    : `<p class="muted">Brak aktualnego statusu ośrodka. Sprawdź link „Status na żywo” poniżej.</p>`;
  $('#view').innerHTML = `
    <h2>Warunki w Risoul</h2>
    ${w?.stale ? `<p class="warn">Brak zasięgu: pokazuję prognozę z ${ago(w.t)}.</p>` : ''}
    ${w ? loc(w.low, 'Risoul 1850 m') + loc(w.high, 'Szczyty ok. 2570 m') : '<p class="muted">Wczytuję prognozę…</p>'}
    <h3>Najbliższe godziny (2570 m)</h3>${hours(w?.high)}
    <h3>Prognoza (1850 m)</h3>${days(w?.low)}
    <h3>Ośrodek</h3>${status}
    <h3>Kamery na żywo</h3>
    <div class="links">${WEBCAMS.map((c) => `<a href="${c.url}" target="_blank" rel="noopener">📷 ${esc(c.name)}</a>`).join('')}</div>
    <h3>Przydatne linki</h3>
    <div class="links">${LINKS.map((c) => `<a href="${c.url}" target="_blank" rel="noopener">${esc(c.name)} ↗</a>`).join('')}</div>
    <h3>Telefony</h3>
    <div class="links"><a href="tel:112">🚑 Numer alarmowy 112</a><a href="tel:${HOTEL.phone.replace(/ /g, '')}">🏨 Hotel MMV Le Silvana ${HOTEL.phone}</a></div>
    <p class="foot">Prognoza: Open-Meteo.com (CC BY 4.0). Mapa: © OpenStreetMap contributors, OpenFreeMap.</p>`;
}

// ---------------- grupa ----------------
function renderGroup(soft) {
  const g = S.group;
  if (!g) { $('#view').innerHTML = '<p class="muted">Wczytuję grupę…</p>'; return; }
  const v = $('#view');
  const focused = document.activeElement?.id;
  if (soft && (focused === 'chat-in' || focused === 'mp-title' || $('#modal').hidden === false)) {
    // nie przerywaj pisania – odśwież tylko listę osób
    const ml = $('#members'); if (ml) ml.innerHTML = membersHtml();
    const ch = $('#chat'); if (ch) ch.innerHTML = chatHtml();
    bindMemberButtons();
    return;
  }
  const until = g.me.share_until && new Date(g.me.share_until) > new Date() ? new Date(g.me.share_until) : null;
  const mp = g.meetpoint;
  v.innerHTML = `
    ${g.offline ? `<p class="warn">Brak zasięgu – dane z ${ago(g.now)}.</p>` : ''}
    <button class="sos" id="sos">🆘 SOS – potrzebuję pomocy</button>
    <div class="card share ${until ? 'on' : ''}">
      <div><b>${until ? '📡 Udostępniasz lokalizację' : '🙈 Lokalizacja ukryta'}</b>
      <div class="muted">${until ? (until.getFullYear() > 2100 ? 'do odwołania' : 'do ' + hhmm(until.toISOString())) + '. Wysyłana tylko, gdy aplikacja jest otwarta.' : 'Inni nie widzą, gdzie jesteś.'}</div></div>
      <div class="row">${until ? '<button id="sh-off">Ukryj mnie</button>' : `
        <button data-sh="1">1 h</button><button data-sh="eod">Do końca dnia</button><button data-sh="inf">Do odwołania</button>`}</div>
    </div>
    <h3>Zbiórka</h3>
    <div class="card">${mp ? `<b>📍 ${esc(mp.title)}</b>${mp.meet_at ? ` o <b>${hhmm(mp.meet_at)}</b>` : ''}
        <div class="muted">${esc(placeOf(mp))} · ustawił(a) ${esc(mp.by || '?')} ${ago(mp.t)}</div>
        <div class="row"><button id="mp-route">🧭 Trasa na zbiórkę</button><button id="mp-show">Pokaż na mapie</button></div>` : '<p class="muted">Brak zbiórki.</p>'}
      <details ${mp ? '' : 'open'}><summary>Ustaw nową zbiórkę</summary>
        <label>Opis<input id="mp-title" maxlength="80" placeholder="np. Obiad w restauracji, kawa na górze"></label>
        <label>Godzina<input id="mp-time" type="time"></label>
        <label>Miejsce<select id="mp-where">
          <option value="pick">Wskażę na mapie</option>
          <option value="me">Moja pozycja</option>
          ${liftOptions('lift:')}
        </select></label>
        <button class="primary" id="mp-save">Ustaw zbiórkę</button>
      </details>
    </div>
    <h3>Grupa (${g.members.length})</h3>
    <div id="members">${membersHtml()}</div>
    <h3>Czat</h3>
    <div id="chat">${chatHtml()}</div>
    <div class="row chatbar"><input id="chat-in" maxlength="500" placeholder="Napisz do grupy…"><button id="chat-send">Wyślij</button></div>
    <div class="row quick">${['Jestem na dole', 'Jadę na górę', 'Idę na obiad', 'Wracam do hotelu', 'Poczekajcie!'].map((q) => `<button data-q="${q}">${q}</button>`).join('')}</div>
    <h3>Moje konto</h3>
    <div class="card"><label>Ksywa<input id="nick" value="${esc(g.me.nick)}" maxlength="24"></label><button id="nick-save">Zmień ksywę</button></div>
    ${g.me.is_admin ? adminHtml() : ''}
    <p class="foot">Wersja ${__BUILD__}</p>`;

  v.querySelectorAll('[data-sh]').forEach((b) => (b.onclick = () => setSharing(b.dataset.sh)));
  $('#sh-off') && ($('#sh-off').onclick = () => setSharing(null));
  $('#sos').onclick = sosDialog;
  $('#mp-save').onclick = saveMeet;
  if (mp) {
    $('#mp-route').onclick = () => goRoute({ to: 'meet' });
    $('#mp-show').onclick = () => { showTab('map'); S.map.flyTo({ center: [mp.lon, mp.lat], zoom: 15 }); };
  }
  $('#chat-send').onclick = () => sendChat($('#chat-in').value);
  $('#chat-in').onkeydown = (e) => { if (e.key === 'Enter') sendChat($('#chat-in').value); };
  v.querySelectorAll('[data-q]').forEach((b) => (b.onclick = () => sendChat(b.dataset.q + (S.pos && S.graph ? ` (${describePlace(S.pos, S.graph, S.ski)})` : ''))));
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
    const stale = pos && Date.now() - new Date(pos.t).getTime() > 10 * 60 * 1000;
    let where = 'nie udostępnia lokalizacji';
    if (pos) where = `${placeOf(pos)} · ${ago(pos.t)}`;
    let eta = '';
    if (pos && !me && S.pos && S.router) {
      const r = S.router.route({ coord: [S.pos.lon, S.pos.lat] }, { coord: [pos.lon, pos.lat] }, S.routeForm);
      if (!r.error) eta = ` · do Ciebie ok. ${fmtMin(r.secs)}`;
    }
    return `<div class="member ${stale ? 'stale' : ''}">
      <div class="av">${esc(m.nick.slice(0, 2).toUpperCase())}</div>
      <div class="mi"><b>${esc(m.nick)}${me ? ' (Ty)' : ''}${m.is_admin ? ' ⭐' : ''}</b><div class="muted">${esc(where)}${eta}</div></div>
      ${pos && !me ? `<div class="mb"><button data-show="${m.id}">🗺️</button><button data-route="${m.id}">🧭</button></div>` : ''}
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

function chatHtml() {
  const msgs = (S.group.messages || []).slice(-40);
  if (!msgs.length) return '<p class="muted">Brak wiadomości.</p>';
  return msgs.map((m) => `<div class="msg ${m.kind}"><b>${esc(m.nick || 'system')}</b> <small>${hhmm(m.t)}</small>
    <div>${esc(m.body)}${m.lat ? ` <a href="#" data-goto="${m.lat},${m.lon}">📍</a>` : ''}</div></div>`).join('')
    + (queued() ? `<p class="warn">${queued()} wiadomość czeka na zasięg.</p>` : '');
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-goto]');
  if (!a) return;
  e.preventDefault();
  const [lat, lon] = a.dataset.goto.split(',').map(Number);
  showTab('map'); S.map.flyTo({ center: [lon, lat], zoom: 15.5 });
});

async function sendChat(text, kind = 'chat') {
  text = (text || '').trim();
  if (!text) return;
  const args = { p_body: text, p_kind: kind, p_lat: S.pos?.lat ?? null, p_lon: S.pos?.lon ?? null };
  if (kind === 'chat') { args.p_lat = null; args.p_lon = null; }
  try { await rpc('post_message', args); }
  catch (e) {
    if (e.code !== 'OFFLINE') return toast(e.message);
    queueMessage(args);
    toast('Brak zasięgu. Wyślę, gdy telefon złapie internet.');
  }
  const ci = $('#chat-in'); if (ci) ci.value = '';
  poll();
}

async function setSharing(mode) {
  let until = null;
  if (mode === '1') until = new Date(Date.now() + 3600e3);
  if (mode === 'eod') { until = new Date(); until.setHours(23, 59, 0, 0); }
  if (mode === 'inf') until = new Date('2999-01-01');
  try {
    await rpc('set_sharing', { p_until: until?.toISOString() ?? null });
    if (until) { startGeo(true); }
    await poll();
    if (until) maybeSend(true);
    toast(until ? 'Udostępniasz lokalizację grupie.' : 'Lokalizacja ukryta.');
  } catch (e) { toast(e.message); }
}

function liftOptions(prefix, selected) {
  if (!S.graph) return '';
  return [...S.graph.lifts].sort((a, b) => a.name.localeCompare(b.name, 'fr'))
    .map((l, i) => `<option value="${prefix}${S.graph.lifts.indexOf(l)}" ${selected === prefix + S.graph.lifts.indexOf(l) ? 'selected' : ''}>${esc(l.name)} (${typePl(l.type)})</option>`).join('');
}

async function saveMeet() {
  const title = $('#mp-title').value.trim() || 'Zbiórka';
  const tv = $('#mp-time').value;
  let at = null;
  if (tv) { at = new Date(); const [h, m] = tv.split(':'); at.setHours(+h, +m, 0, 0); }
  const where = $('#mp-where').value;
  const save = async (p) => {
    try { await rpc('set_meetpoint', { p_title: title, p_lat: p.lat, p_lon: p.lon, p_meet_at: at?.toISOString() ?? null }); toast('Zbiórka ustawiona.'); await poll(); showTab('group'); }
    catch (e) { toast(e.message); }
  };
  if (where === 'me') { if (!S.pos) { startGeo(true); return toast('Czekam na Twoją pozycję GPS, spróbuj za chwilę.'); } return save(S.pos); }
  if (where.startsWith('lift:')) { const l = S.graph.lifts[+where.slice(5)]; const [lon, lat] = S.graph.nodes[l.bottom]; return save({ lat, lon }); }
  showTab('map'); $('#pickbar').hidden = false; S.pick = save;
}

// ---------------- SOS ----------------
function sosDialog() {
  const m = $('#modal');
  m.hidden = false;
  m.innerHTML = `<div class="card"><h2>🆘 Wysłać SOS do grupy?</h2>
    <p>Wszyscy w grupie zobaczą alarm z Twoją pozycją. W nagłym wypadku dzwoń też pod <b>112</b>.</p>
    <label>Co się stało? (opcjonalnie)<input id="sos-txt" maxlength="200" placeholder="np. skręcona noga przy wyciągu"></label>
    <div class="row"><button class="sos" id="sos-go">Wyślij SOS</button><button id="sos-x">Anuluj</button></div>
    <a class="call" href="tel:112">📞 Zadzwoń 112</a></div>`;
  $('#sos-x').onclick = () => (m.hidden = true);
  $('#sos-go').onclick = async () => {
    startGeo(true);
    const fresh = await new Promise((res) => {
      if (!navigator.geolocation) return res(null);
      navigator.geolocation.getCurrentPosition((p) => res({ lat: p.coords.latitude, lon: p.coords.longitude }),
        () => res(null), { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 });
    });
    const p = fresh || S.pos;
    const place = p && S.graph ? describePlace(p, S.graph, S.ski) : 'pozycja nieznana';
    const body = `SOS! ${$('#sos-txt').value.trim()} (${place})`.replace('  ', ' ');
    m.hidden = true;
    await sendChat(body, 'sos');
    toast('SOS wysłany do grupy.');
  };
}

function checkSos() {
  const seen = +localStorage.getItem('sosSeen') || 0;
  const recent = (S.group.messages || []).filter((m) => m.kind === 'sos' && m.id > seen && Date.now() - new Date(m.t) < 6 * 3600e3 && m.nick !== S.group.me.nick);
  if (!recent.length) return;
  const s = recent[recent.length - 1];
  navigator.vibrate?.([400, 200, 400, 200, 400]);
  const m = $('#modal');
  m.hidden = false;
  m.innerHTML = `<div class="card alarm"><h2>🆘 ${esc(s.nick)} potrzebuje pomocy</h2>
    <p>${esc(s.body)}</p><p class="muted">${hhmm(s.t)}</p>
    <div class="row">${s.lat ? '<button id="sos-map">Pokaż na mapie</button><button id="sos-route">🧭 Trasa</button>' : ''}<button id="sos-ok">OK</button></div>
    <a class="call" href="tel:112">📞 Zadzwoń 112</a></div>`;
  const close = () => { localStorage.setItem('sosSeen', s.id); m.hidden = true; };
  $('#sos-ok').onclick = close;
  if (s.lat) {
    $('#sos-map').onclick = () => { close(); showTab('map'); S.map.flyTo({ center: [s.lon, s.lat], zoom: 16 }); };
    $('#sos-route').onclick = () => { close(); goRoute({ to: `c:${s.lat},${s.lon}` }); };
  }
}

// ---------------- admin ----------------
function adminHtml() {
  const g = S.group;
  const link = `${location.origin}${location.pathname}#join=${g.invite}`;
  return `<h3>Panel admina</h3>
    <div class="card">
      <b>Oczekują na zatwierdzenie (${g.pending.length})</b>
      ${g.pending.map((p) => `<div class="member"><div class="mi"><b>${esc(p.nick)}</b><div class="muted">${ago(p.t)}</div></div>
        <div class="mb"><button data-ok="${p.id}">✅</button><button data-no="${p.id}">❌</button></div></div>`).join('') || '<p class="muted">Nikt nie czeka.</p>'}
    </div>
    <div class="card"><b>Link z zaproszeniem</b><p class="muted break">${esc(link)}</p>
      <div class="row"><button id="inv-share">Udostępnij link</button><button id="inv-new">Nowy kod</button></div>
      <p class="muted">Nowy kod unieważnia stary link (osoby już w grupie zostają).</p></div>
    <div class="card"><b>Członkowie</b>
      ${g.members.filter((m) => m.id !== g.me.id).map((m) => `<div class="member"><div class="mi"><b>${esc(m.nick)}</b>${m.is_admin ? ' ⭐ admin' : ''}</div>
        <div class="mb"><button data-adm="${m.id}" data-v="${m.is_admin ? 0 : 1}">${m.is_admin ? 'Odbierz ⭐' : 'Daj ⭐'}</button><button data-rm="${m.id}">Usuń</button></div></div>`).join('') || '<p class="muted">Brak innych osób.</p>'}
    </div>
    <div class="card"><b>Porządki</b>
      <div class="row"><button id="adm-clear">Wyczyść czat i zbiórki</button><button id="adm-wipe" class="danger">Usuń wszystkie dane grupy</button></div></div>`;
}
function bindAdmin() {
  const g = S.group;
  const act = async (fn, args, msg) => { try { await rpc(fn, args); toast(msg); poll(); } catch (e) { toast(e.message); } };
  document.querySelectorAll('[data-ok]').forEach((b) => (b.onclick = () => act('admin_decide', { p_member: b.dataset.ok, p_approve: true }, 'Zatwierdzono.')));
  document.querySelectorAll('[data-no]').forEach((b) => (b.onclick = () => act('admin_decide', { p_member: b.dataset.no, p_approve: false }, 'Odrzucono.')));
  document.querySelectorAll('[data-adm]').forEach((b) => (b.onclick = () => act('admin_set_admin', { p_member: b.dataset.adm, p_is_admin: b.dataset.v === '1' }, 'Zmieniono uprawnienia.')));
  document.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = () => confirmDo('Usunąć tę osobę z grupy?', () => act('admin_remove', { p_member: b.dataset.rm }, 'Usunięto.'))));
  $('#inv-share').onclick = async () => {
    const link = `${location.origin}${location.pathname}#join=${g.invite}`;
    const text = 'Dołącz do naszej aplikacji na narty w Risoul:';
    if (navigator.share) { try { await navigator.share({ title: 'Narty Risoul', text, url: link }); } catch {} }
    else { await navigator.clipboard?.writeText(link); toast('Skopiowano link.'); }
  };
  $('#inv-new').onclick = () => confirmDo('Utworzyć nowy kod? Stary link przestanie działać.', () => act('admin_new_invite', {}, 'Nowy kod gotowy.'));
  $('#adm-clear').onclick = () => confirmDo('Usunąć wszystkie wiadomości i zbiórki?', () => act('admin_clear_chat', {}, 'Wyczyszczono.'));
  $('#adm-wipe').onclick = () => confirmDo('Usunąć WSZYSTKIE dane grupy: osoby, pozycje, czat? Zostaje tylko Twoje konto.', () => act('admin_wipe', {}, 'Dane usunięte.'));
}
function confirmDo(q, fn) {
  const m = $('#modal');
  m.hidden = false;
  m.innerHTML = `<div class="card"><p>${esc(q)}</p><div class="row"><button class="primary" id="c-yes">Tak</button><button id="c-no">Nie</button></div></div>`;
  $('#c-no').onclick = () => (m.hidden = true);
  $('#c-yes').onclick = () => { m.hidden = true; fn(); };
}

// ---------------- trasa ----------------
function goRoute(pre) {
  Object.assign(S.routeForm, pre);
  showTab('route');
  computeRoute();
}

function renderRoute() {
  const f = S.routeForm, g = S.group;
  if (!S.router) { $('#view').innerHTML = '<h2>Trasa</h2><p class="muted">Brak danych tras. Odśwież aplikację, gdy będzie internet.</p>'; return; }
  const people = (g?.members || []).filter((m) => m.pos && m.id !== g.me.id);
  $('#view').innerHTML = `<h2>Jak dojechać</h2>
    <div class="card">
      <label>Skąd<select id="r-from"><option value="me">📍 Moja pozycja (GPS)</option>
        <optgroup label="Górna stacja wyciągu">${liftOptions('top:', f.from)}</optgroup>
        <optgroup label="Dolna stacja wyciągu">${liftOptions('bot:', f.from)}</optgroup></select></label>
      <label>Dokąd<select id="r-to">
        <option value="hotel">🏨 Hotel MMV Le Silvana</option>
        ${g?.meetpoint ? `<option value="meet">📍 Zbiórka: ${esc(g.meetpoint.title)}</option>` : ''}
        ${people.length ? `<optgroup label="Do znajomego">${people.map((m) => `<option value="m:${m.id}">👤 ${esc(m.nick)}</option>`).join('')}</optgroup>` : ''}
        <optgroup label="Dolna stacja wyciągu">${liftOptions('bot:', f.to)}</optgroup>
        ${f.to?.startsWith('c:') ? `<option value="${f.to}">🆘 Miejsce SOS</option>` : ''}
      </select></label>
      <div class="row2">
        <label>Tempo<select id="r-level"><option value="wolno">Spokojnie</option><option value="srednio">Średnio</option><option value="szybko">Szybko</option></select></label>
        <label>Trasy<select id="r-avoid"><option value="none">Wszystkie</option><option value="hard">Bez czarnych</option><option value="redblack">Tylko zielone i niebieskie</option></select></label>
      </div>
      <label class="chk"><input type="checkbox" id="r-drag" ${f.noDrag ? 'checked' : ''}> Unikaj orczyków</label>
      <button class="primary" id="r-go">Wyznacz trasę</button>
    </div>
    <div id="r-out"></div>`;
  $('#r-from').value = f.from; $('#r-to').value = f.to; $('#r-level').value = f.level; $('#r-avoid').value = f.avoid;
  $('#r-go').onclick = () => {
    Object.assign(f, { from: $('#r-from').value, to: $('#r-to').value, level: $('#r-level').value, avoid: $('#r-avoid').value, noDrag: $('#r-drag').checked });
    computeRoute();
  };
  if (S.route) showRouteResult(S.route);
}

function endpoint(v, isFrom) {
  const g = S.graph;
  if (v === 'me') { if (!S.pos) return { error: 'Brak pozycji GPS. Stuknij ◎ na mapie albo wybierz wyciąg jako start.' }; return { coord: [S.pos.lon, S.pos.lat] }; }
  if (v === 'hotel') return { node: g.hotel };
  if (v === 'meet') { const mp = S.group?.meetpoint; return mp ? { coord: [mp.lon, mp.lat] } : { error: 'Brak zbiórki.' }; }
  if (v.startsWith('m:')) { const m = S.group?.members.find((x) => x.id === v.slice(2)); return m?.pos ? { coord: [m.pos.lon, m.pos.lat] } : { error: 'Ta osoba nie udostępnia lokalizacji.' }; }
  if (v.startsWith('c:')) { const [lat, lon] = v.slice(2).split(',').map(Number); return { coord: [lon, lat] }; }
  if (v.startsWith('top:')) return { node: g.lifts[+v.slice(4)].top };
  if (v.startsWith('bot:')) return { node: g.lifts[+v.slice(4)].bottom };
  return { error: 'Wybierz start i cel.' };
}

function computeRoute() {
  if (!S.router) return;
  const f = S.routeForm;
  if (f.from === 'me' && !S.pos) startGeo(true);
  const a = endpoint(f.from, true), b = endpoint(f.to, false);
  const res = a.error || b.error ? { error: a.error || b.error } : S.router.route(a, b, f);
  S.route = res;
  showRouteResult(res);
  if (!res.error && S.map?.getSource('route')) setRoute(S.map, res.coords);
}

function showRouteResult(r) {
  const out = $('#r-out');
  if (!out) return;
  if (r.error) { out.innerHTML = `<p class="warn">${esc(r.error)}</p>`; return; }
  const icon = { lift: '🚡', ski: '⛷️', walk: '🚶', up: '⬆️' };
  const arrive = new Date(Date.now() + r.secs * 1000);
  out.innerHTML = `<div class="card"><div class="eta"><b>ok. ${fmtMin(r.secs)}</b><span>na miejscu ok. ${arrive.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })} · wyciągi: ${r.lifts}</span></div>
    <ol class="steps">${r.steps.map((s) => `<li class="${s.warn ? 'w' : ''}"><span>${icon[s.icon]}</span><div><b ${s.diff ? `style="color:${DIFF_COLOR[s.diff]}"` : ''}>${esc(s.text)}</b><small>${esc(s.sub)}</small></div></li>`).join('')}</ol>
    <div class="row"><button class="primary" id="r-map">Pokaż na mapie</button><button id="r-clear">Wyczyść</button></div>
    <p class="muted">Czas jest szacunkiem: zależy od kolejek, warunków i otwartych wyciągów. Sprawdź, czy wyciągi na trasie działają.</p></div>`;
  $('#r-map').onclick = () => { showTab('map'); setRoute(S.map, r.coords); };
  $('#r-clear').onclick = () => { S.route = null; setRoute(S.map, null); out.innerHTML = ''; };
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
    } catch { $('#off-prog').textContent = 'Nie udało się. Sprawdź połączenie.'; }
    $('#off-go').disabled = false;
  };
}
