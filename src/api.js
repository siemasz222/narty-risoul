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
};

export class ApiError extends Error {
  constructor(code, msg) { super(msg); this.code = code; }
}

export const configured = () => Boolean(SUPABASE_URL && SUPABASE_KEY);
export const token = () => localStorage.getItem('token');
export const setToken = (t) => (t ? localStorage.setItem('token', t) : localStorage.removeItem('token'));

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
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const code = Object.keys(ERRORS).find((k) => (data?.message || '').includes(k));
    throw new ApiError(code || 'ERR', code ? ERRORS[code] : `Błąd serwera: ${data?.message || res.status}`);
  }
  return data;
}

// Kolejka wiadomości wysyłanych bez zasięgu
const QKEY = 'outbox';
export function queueMessage(args) {
  const q = JSON.parse(localStorage.getItem(QKEY) || '[]');
  q.push(args);
  localStorage.setItem(QKEY, JSON.stringify(q));
}
export async function flushQueue() {
  const q = JSON.parse(localStorage.getItem(QKEY) || '[]');
  while (q.length) {
    try { await rpc('post_message', q[0]); q.shift(); localStorage.setItem(QKEY, JSON.stringify(q)); }
    catch (e) { if (e.code === 'OFFLINE') break; q.shift(); localStorage.setItem(QKEY, JSON.stringify(q)); }
  }
  return q.length;
}
export const queued = () => JSON.parse(localStorage.getItem(QKEY) || '[]').length;
