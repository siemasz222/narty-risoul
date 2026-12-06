// Adres i klucz publiczny (anon / publishable) projektu Supabase.
// Oba są jawne z założenia: dostęp do danych pilnują funkcje w bazie.
export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || '';
export const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_KEY || '';

export const HOTEL = { name: 'MMV Le Silvana', lat: 44.622421, lon: 6.629002, phone: '+33 4 12 05 23 60' };
export const CENTER = [6.625, 44.605];
export const BBOX = [6.58, 44.54, 6.73, 44.66]; // Risoul + Vars
export const MAP_STYLE = 'https://tiles.openfreemap.org/styles/liberty';

export const WEBCAMS = [
  { name: 'Front de Neige 1850 m', url: 'https://m.webcam-hd.com/risoul/risoul_front' },
  { name: 'Homme de Pierre', url: 'https://m.webcam-hd.com/risoul/homme-de-pierre' },
  { name: 'Sommet de Razis 2571 m', url: 'https://app.webcam-hd.com/risoul/sommet-razis' },
  { name: 'TSD Pré du Bois 2245 m', url: 'https://m.webcam-hd.com/risoul/pre-du-bois' },
];
export const LINKS = [
  { name: 'Status na żywo (risoul.com)', url: 'https://www.risoul.com/en-direct.html' },
  { name: 'Interaktywny plan tras z otwarciami', url: 'https://risoul.labellemontagne.com/fr/ouverture-des-pistes/' },
  { name: 'Zagrożenie lawinowe (Météo-France)', url: 'https://meteofrance.com/meteo-montagne' },
  { name: 'Raport śniegowy (skipass.com)', url: 'https://www.skipass.com/neige/risoul.html' },
  { name: 'Prognoza snow-forecast', url: 'https://www.snow-forecast.com/resorts/Risoul/6day/mid' },
];
