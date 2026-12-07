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
  ZLY_LINK: 'Ten link logowania jest już zużyty albo stracił ważność (24 h). Poproś o nowy.',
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
  let data = null;
  // HTML zamiast JSON-a = strona logowania Wi-Fi (hotel, bar) albo brak sieci
  try { data = text ? JSON.parse(text) : null; } catch { throw new ApiError('OFFLINE', 'Brak połączenia z internetem.'); }
  if (!res.ok) {
    const code = Object.keys(ERRORS).find((k) => (data?.message || '').includes(k));
    throw new ApiError(code || 'ERR', code ? ERRORS[code] : `Błąd serwera: ${data?.message || res.status}`);
  }
  return data;
}
