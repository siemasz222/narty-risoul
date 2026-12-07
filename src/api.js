import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const ERRORS = {
  ZLY_KOD: 'Nieprawidłowy kod zaproszenia. Poproś admina o nowy link.',
  ZLA_KSYWA: 'Ksywa musi mieć od 2 do 24 znaków.',
  KSYWA_ZAJETA: 'Ta ksywa jest już zajęta.',
  NIEZATWIERDZONY: 'Admin jeszcze Cię nie zatwierdził.',
  NIEZNANY_CZLONEK: 'Twoje konto zostało usunięte z grupy.',
  BRAK_UPRAWNIEN: 'Tylko admin może to zrobić.',
  NIE_MOZNA_USUNAC_SIEBIE: 'Nie możesz usunąć samego siebie.',
  NIE_MOZNA_ODEBRAC_SOBIE: 'Nie możesz odebrać sobie roli admina.',
  ZAPROSZENIE_UZYTE: 'To zaproszenie zostało już wykorzystane. Poproś admina o nowe.',
  ZAPROSZENIE_STARE: 'To zaproszenie straciło ważność (7 dni). Poproś admina o nowe.',
  ZLY_LINK: 'Ten link logowania jest już zużyty albo stracił ważność (24 h). Poproś o nowy.',
};

export class ApiError extends Error {
  constructor(code, msg) { super(msg); this.code = code; }
}

export const configured = () => Boolean(SUPABASE_URL && SUPABASE_KEY);
// Token trzymamy w localStorage i dodatkowo w ciasteczku: iPhone (iOS 17.2+) przy dodawaniu ikony
// na ekran kopiuje ciasteczka z Safari do aplikacji, ale localStorage nie, więc z ciasteczka
// ikona od razu wie, kto jest zalogowany.
const COOKIE = 'sdt_token';
const cookiePath = () => location.pathname.replace(/[^/]*$/, '') || '/';
function readCookie() {
  const m = document.cookie.match(new RegExp('(?:^|; )' + COOKIE + '=([A-Za-z0-9]+)'));
  return m ? m[1] : null;
}
function writeCookie(t) {
  const secure = location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = t
    ? `${COOKIE}=${t}; Max-Age=${400 * 86400}; Path=${cookiePath()}; SameSite=Lax${secure}`
    : `${COOKIE}=; Max-Age=0; Path=${cookiePath()}; SameSite=Lax${secure}`;
}
export function token() {
  const t = localStorage.getItem('token');
  if (t) return t;
  const c = readCookie();
  if (c) localStorage.setItem('token', c);
  return c;
}
export function setToken(t) {
  if (t) localStorage.setItem('token', t); else localStorage.removeItem('token');
  try { writeCookie(t); } catch { /* bez ciasteczek też działa */ }
}
// odśwież ciasteczko (np. konta założone przed tą zmianą miały token tylko w localStorage)
export function syncTokenCookie() {
  const t = localStorage.getItem('token');
  if (t && readCookie() !== t) try { writeCookie(t); } catch {}
}

export async function rpc(name, args = {}, withToken = true) {
  if (!configured()) throw new ApiError('CONFIG', 'Aplikacja nie jest jeszcze połączona z bazą.');
  const body = withToken ? { p_token: token(), ...args } : args;
  const headers = { 'content-type': 'application/json', apikey: SUPABASE_KEY };
  if (SUPABASE_KEY.startsWith('eyJ')) headers.authorization = `Bearer ${SUPABASE_KEY}`;
  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, { method: 'POST', headers, body: JSON.stringify(body) });
  } catch {
    throw new ApiError('OFFLINE', 'Brak połączenia z internetem.');
  }
  const text = await res.text();
  let data = null;
  // HTML zamiast JSON-a = strona logowania Wi-Fi (hotel, bar) albo brak sieci
  try { data = text ? JSON.parse(text) : null; } catch { throw new ApiError('OFFLINE', 'Brak połączenia z internetem.'); }
  if (!res.ok) {
    const code = Object.keys(ERRORS).find((k) => (data?.message || '').includes(k));
    throw new ApiError(code || 'ERR', code ? ERRORS[code] : `Błąd serwera: ${data?.message || res.status}`);
  }
  return data;
}
