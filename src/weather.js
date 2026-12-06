const URL_ = 'https://api.open-meteo.com/v1/forecast?latitude=44.6224,44.6050&longitude=6.6290,6.6130&elevation=1850,2570'
  + '&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_gusts_10m,cloud_cover,snowfall,visibility'
  + '&hourly=temperature_2m,weather_code,wind_speed_10m,wind_gusts_10m,snowfall,precipitation_probability,freezing_level_height,snow_depth,visibility'
  + '&daily=weather_code,temperature_2m_max,temperature_2m_min,snowfall_sum,wind_gusts_10m_max,sunrise,sunset'
  + '&timezone=Europe%2FParis&forecast_days=7&past_days=1&timeformat=unixtime';

export async function loadWeather() {
  try {
    const res = await fetch(URL_);
    if (!res.ok) throw new Error(res.status);
    const data = await res.json();
    const out = { t: new Date().toISOString(), low: data[0], high: data[1] };
    localStorage.setItem('weather', JSON.stringify(out));
    return out;
  } catch {
    const c = localStorage.getItem('weather');
    return c ? { ...JSON.parse(c), stale: true } : null;
  }
}

export const WMO = {
  0: ['☀️', 'bezchmurnie'], 1: ['🌤️', 'prawie bezchmurnie'], 2: ['⛅', 'częściowe zachmurzenie'], 3: ['☁️', 'pochmurno'],
  45: ['🌫️', 'mgła'], 48: ['🌫️', 'mgła szronowa'], 51: ['🌦️', 'mżawka'], 53: ['🌦️', 'mżawka'], 55: ['🌧️', 'gęsta mżawka'],
  56: ['🌧️', 'marznąca mżawka'], 57: ['🌧️', 'marznąca mżawka'], 61: ['🌧️', 'słaby deszcz'], 63: ['🌧️', 'deszcz'], 65: ['🌧️', 'ulewa'],
  66: ['🌧️', 'marznący deszcz'], 67: ['🌧️', 'marznący deszcz'], 71: ['🌨️', 'słaby śnieg'], 73: ['🌨️', 'śnieg'], 75: ['❄️', 'intensywny śnieg'],
  77: ['🌨️', 'ziarna śniegu'], 80: ['🌦️', 'przelotny deszcz'], 81: ['🌧️', 'przelotny deszcz'], 82: ['⛈️', 'gwałtowny deszcz'],
  85: ['🌨️', 'przelotny śnieg'], 86: ['❄️', 'intensywny przelotny śnieg'], 95: ['⛈️', 'burza'], 96: ['⛈️', 'burza z gradem'], 99: ['⛈️', 'burza z gradem'],
};
export const wmo = (c) => WMO[c] || ['❔', ''];

// suma opadu śniegu z ostatnich / najbliższych godzin
export function snowSum(loc, fromH, toH) {
  const now = Date.now();
  let s = 0;
  loc.hourly.time.forEach((t, i) => {
    const dh = (t * 1000 - now) / 3.6e6;
    if (dh >= fromH && dh < toH) s += loc.hourly.snowfall[i] || 0;
  });
  return Math.round(s);
}
export function hourIndex(loc) {
  const now = Date.now();
  let best = 0;
  loc.hourly.time.forEach((t, i) => { if (t * 1000 <= now) best = i; });
  return best;
}
