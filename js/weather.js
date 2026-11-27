/* ==========================================================================
   LIVE WEATHER WIDGET (Open-Meteo API + Crisp 1-Bit Pixel Weather Icons)
   ========================================================================== */

import { DEFAULT_STATE, WMO_CODES } from './constants.js';
import { state, saveState, saveStateDebounced } from './state.js';
import { syncWindowHeightToGrid } from './windows.js';
import { updateClock } from './clock.js';

let weatherViewMode = 0; // 0 = Current, 1 = Tomorrow Forecast, 2 = Feels Like & Humidity
let weatherReqSeq = 0;
let cityReqSeq = 0;

function convertCachedWeatherUnit(cache, targetUnit) {
  if (!cache || typeof cache.currentTemp !== 'number' || cache.unit === targetUnit) return null;
  const toC = targetUnit === 'celsius';
  const convT = (v) => (typeof v === 'number' ? Math.round(toC ? ((v - 32) * 5) / 9 : (v * 9) / 5 + 32) : v);
  const convW = (v) => (typeof v === 'number' ? Math.round(toC ? v * 1.60934 : v * 0.621371) : v);
  return {
    ...cache,
    currentTemp: convT(cache.currentTemp),
    feelsLike: convT(cache.feelsLike),
    hi: convT(cache.hi),
    lo: convT(cache.lo),
    tmrwHi: convT(cache.tmrwHi),
    tmrwLo: convT(cache.tmrwLo),
    wind: convW(cache.wind),
    unit: targetUnit
  };
}

/* Crisp 14x14 1-Bit Pixel Weather SVG Sprites (shape-rendering="crispEdges") */
function getPixelWeatherIconSvg(code) {
  const c = Number(code);
  // Clear / Mainly Clear -> Pixel Sun
  if (c === 0 || c === 1) {
    return (
      '<svg width="28" height="28" viewBox="0 0 14 14" shape-rendering="crispEdges" aria-hidden="true">' +
      '<path d="M6 1h2v2H6zM6 11h2v2H6zM1 6h2v2H1zM11 6h2v2h-2zM2 2h2v2H2zM10 2h2v2h-2zM2 10h2v2H2zM10 10h2v2h-2z" fill="currentColor" opacity="0.65"/>' +
      '<path d="M5 4h4v1h1v4H9v1H5V9H4V5h1V4z" fill="currentColor"/>' +
      '</svg>'
    );
  }
  // Partly Cloudy -> Sun peeking behind pixel cloud
  if (c === 2) {
    return (
      '<svg width="28" height="28" viewBox="0 0 14 14" shape-rendering="crispEdges" aria-hidden="true">' +
      '<path d="M8 1h2v1H8zM12 4h1v2h-1zM7 3h3v3H7z" fill="currentColor" opacity="0.7"/>' +
      '<path d="M4 6h4v1h2v1h1v3H2V8h1V7h1V6z" fill="currentColor"/>' +
      '<path d="M3 8h7v2H3z" fill="var(--win-surface)"/>' +
      '</svg>'
    );
  }
  // Fog -> Layered horizontal mist bars
  if (c === 45 || c === 48) {
    return (
      '<svg width="28" height="28" viewBox="0 0 14 14" shape-rendering="crispEdges" aria-hidden="true">' +
      '<path d="M2 3h10v2H2zM1 6h12v2H1zM3 9h9v2H3zM2 12h8v1H2z" fill="currentColor" opacity="0.8"/>' +
      '</svg>'
    );
  }
  // Thunderstorm -> Storm cloud + jagged lightning bolt
  if (c >= 95) {
    return (
      '<svg width="28" height="28" viewBox="0 0 14 14" shape-rendering="crispEdges" aria-hidden="true">' +
      '<path d="M4 2h5v1h2v1h1v4H2V4h1V3h1V2z" fill="currentColor"/>' +
      '<path d="M7 8h2l-2 3h2l-3 3 1-3H5l2-3z" fill="var(--text-primary)"/>' +
      '</svg>'
    );
  }
  // Snow -> Cloud + crisp pixel snowflakes
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) {
    return (
      '<svg width="28" height="28" viewBox="0 0 14 14" shape-rendering="crispEdges" aria-hidden="true">' +
      '<path d="M4 2h5v1h2v1h1v4H2V4h1V3h1V2z" fill="currentColor"/>' +
      '<path d="M3 9h2v2H3zM6 11h2v2H6zM9 9h2v2H9z" fill="currentColor"/>' +
      '</svg>'
    );
  }
  // Rain / Drizzle / Showers -> Cloud + pixel rain streaks
  if ((c >= 51 && c <= 67) || (c >= 80 && c <= 82)) {
    return (
      '<svg width="28" height="28" viewBox="0 0 14 14" shape-rendering="crispEdges" aria-hidden="true">' +
      '<path d="M4 2h5v1h2v1h1v4H2V4h1V3h1V2z" fill="currentColor"/>' +
      '<path d="M4 9h1v2H4zM3 11h1v2H3zM7 9h1v2H7zM6 11h1v2H6zM10 9h1v2h-1zM9 11h1v2H9z" fill="currentColor"/>' +
      '</svg>'
    );
  }
  // Overcast -> Solid pixel cloud
  return (
    '<svg width="28" height="28" viewBox="0 0 14 14" shape-rendering="crispEdges" aria-hidden="true">' +
    '<path d="M4 4h5v1h2v1h1v4H2V6h1V5h1V4z" fill="currentColor"/>' +
    '<path d="M3 7h8v2H3z" fill="var(--win-surface)"/>' +
    '</svg>'
  );
}

function renderWeatherData(currentTemp, code, wind, hi, lo, unit, extra = null) {
  const tempEl = document.getElementById('weather-temp');
  const descEl = document.getElementById('weather-desc');
  const hiLowEl = document.getElementById('weather-hilow');
  const windEl = document.getElementById('weather-wind');
  const iconEl = document.getElementById('weather-icon');
  if (!tempEl) return;

  const unitSymbol = unit === 'celsius' ? '°C' : '°F';
  const windUnit = unit === 'celsius' ? 'km/h' : 'mph';

  tempEl.textContent = `${currentTemp}${unitSymbol}`;
  const baseDesc = WMO_CODES[code] || 'FAIR';
  const displayCode = weatherViewMode === 1 && extra && typeof extra.tmrwCode === 'number' ? extra.tmrwCode : code;
  if (iconEl) iconEl.innerHTML = getPixelWeatherIconSvg(displayCode);

  if (weatherViewMode === 1 && extra && typeof extra.tmrwHi === 'number') {
    const tmrwDesc = WMO_CODES[extra.tmrwCode] || 'FAIR';
    descEl.textContent = `TMRW: ${tmrwDesc}`;
    hiLowEl.textContent = `TMRW: ${extra.tmrwHi}°/${extra.tmrwLo}°`;
    windEl.textContent = `RAIN: ${extra.precipProb ?? 0}%`;
  } else if (weatherViewMode === 2 && extra && typeof extra.feelsLike === 'number') {
    descEl.textContent = `FEELS ${extra.feelsLike}${unitSymbol}`;
    hiLowEl.textContent = `HUMIDITY: ${extra.humidity ?? '--'}%`;
    windEl.textContent = `WIND: ${wind} ${windUnit}`;
  } else {
    descEl.textContent = baseDesc;
    hiLowEl.textContent = `H: ${hi}°  L: ${lo}°`;
    windEl.textContent = `WIND: ${wind} ${windUnit}`;
  }
}

export async function fetchWeather(forceRefresh = false) {
  const locLabel = document.getElementById('weather-location-label');
  const tempEl = document.getElementById('weather-temp');
  const descEl = document.getElementById('weather-desc');
  if (!tempEl) return;

  const w = state.weather || DEFAULT_STATE.weather;
  if (locLabel) locLabel.textContent = (w.city || 'RICHARDSON, TX').toUpperCase();

  const cache = w.cache;
  const CACHE_TTL_MS = 15 * 60 * 1000;
  if (
    cache &&
    cache.unit === w.unit &&
    cache.lat === w.lat &&
    cache.lon === w.lon &&
    typeof cache.currentTemp === 'number'
  ) {
    renderWeatherData(cache.currentTemp, cache.code, cache.wind, cache.hi, cache.lo, w.unit, cache);
    if (!forceRefresh && Date.now() - (cache.ts || 0) < CACHE_TTL_MS) {
      return;
    }
  } else if (cache && cache.lat === w.lat && cache.lon === w.lon && typeof cache.currentTemp === 'number') {
    // Instantly show unit-converted cached reading while fresh data loads
    const converted = convertCachedWeatherUnit(cache, w.unit);
    if (converted) {
      renderWeatherData(converted.currentTemp, converted.code, converted.wind, converted.hi, converted.lo, w.unit, converted);
    }
  }

  const reqId = ++weatherReqSeq;
  const reqLat = w.lat;
  const reqLon = w.lon;
  const reqUnit = w.unit;

  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(
      reqLat
    )}&longitude=${encodeURIComponent(
      reqLon
    )}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&temperature_unit=${
      reqUnit === 'celsius' ? 'celsius' : 'fahrenheit'
    }&wind_speed_unit=${reqUnit === 'celsius' ? 'kmh' : 'mph'}&timezone=auto`;

    const res = await fetch(url);
    if (!res.ok) throw new Error('Weather fetch failed');
    const data = await res.json();
    if (reqId !== weatherReqSeq) return;

    const currentTemp = Math.round(data.current?.temperature_2m ?? 0);
    const feelsLike = Math.round(data.current?.apparent_temperature ?? currentTemp);
    const humidity = Math.round(data.current?.relative_humidity_2m ?? 50);
    const code = data.current?.weather_code ?? 0;
    const wind = Math.round(data.current?.wind_speed_10m ?? 0);
    const hi = Math.round(data.daily?.temperature_2m_max?.[0] ?? currentTemp);
    const lo = Math.round(data.daily?.temperature_2m_min?.[0] ?? currentTemp);
    const tmrwHi = Math.round(data.daily?.temperature_2m_max?.[1] ?? hi);
    const tmrwLo = Math.round(data.daily?.temperature_2m_min?.[1] ?? lo);
    const tmrwCode = data.daily?.weather_code?.[1] ?? code;
    const precipProb = Math.round(data.daily?.precipitation_probability_max?.[0] ?? 0);

    const extra = { feelsLike, humidity, tmrwHi, tmrwLo, tmrwCode, precipProb };
    renderWeatherData(currentTemp, code, wind, hi, lo, reqUnit, extra);
    state.weather.cache = {
      currentTemp,
      feelsLike,
      humidity,
      code,
      wind,
      hi,
      lo,
      tmrwHi,
      tmrwLo,
      tmrwCode,
      precipProb,
      unit: reqUnit,
      lat: reqLat,
      lon: reqLon,
      ts: Date.now()
    };
    saveStateDebounced();
    updateClock();
  } catch {
    if (reqId !== weatherReqSeq) return;
    if (!state.weather?.cache && descEl) descEl.textContent = 'OFFLINE';
  }
}

export async function updateWeatherCity(cityQuery) {
  const clean = String(cityQuery || '').trim();
  if (!clean) return;
  const descEl = document.getElementById('weather-desc');
  if (descEl) descEl.textContent = 'SEARCHING...';
  const reqId = ++cityReqSeq;

  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
      clean
    )}&count=1&language=en&format=json`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('Geocoding fetch failed');
    const data = await res.json();
    if (reqId !== cityReqSeq) return;
    const hit = data.results && data.results[0];
    if (!hit) {
      if (descEl) descEl.textContent = 'CITY NOT FOUND';
      return;
    }

    const region = hit.admin1 ? `, ${hit.admin1}` : hit.country_code ? `, ${hit.country_code}` : '';
    state.weather.city = `${hit.name}${region}`;
    state.weather.lat = hit.latitude;
    state.weather.lon = hit.longitude;
    state.weather.cache = null;
    const cityInp = document.getElementById('weather-city-input');
    if (cityInp) cityInp.value = state.weather.city;
    saveState();
    fetchWeather(true);
  } catch {
    if (reqId !== cityReqSeq) return;
    if (descEl) descEl.textContent = 'OFFLINE';
  }
}

export function bindWeatherEvents() {
  const cityInput = document.getElementById('weather-city-input');
  document.getElementById('weather-city-save-btn')?.addEventListener('click', () => {
    updateWeatherCity(cityInput?.value || '');
  });
  cityInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      updateWeatherCity(cityInput.value);
    }
  });

  document.getElementById('weather-unit-select')?.addEventListener('change', (e) => {
    const nextUnit = e.target.value;
    state.weather.unit = nextUnit;
    if (state.weather.cache) {
      state.weather.cache = convertCachedWeatherUnit(state.weather.cache, nextUnit);
    }
    saveState();
    fetchWeather(true);
  });

  document.getElementById('weather-temp')?.addEventListener('click', () => {
    const nextUnit = state.weather.unit === 'celsius' ? 'fahrenheit' : 'celsius';
    state.weather.unit = nextUnit;
    if (state.weather.cache) {
      state.weather.cache = convertCachedWeatherUnit(state.weather.cache, nextUnit);
    }
    const sel = document.getElementById('weather-unit-select');
    if (sel) sel.value = state.weather.unit;
    saveState();
    fetchWeather(true);
  });

  document.getElementById('weather-desc')?.addEventListener('click', () => {
    weatherViewMode = (weatherViewMode + 1) % 3;
    fetchWeather(false);
  });

  document.getElementById('weather-refresh-btn')?.addEventListener('click', () => {
    fetchWeather(true);
  });

  const inlineWeatherForm = document.getElementById('weather-inline-form');
  const inlineWeatherInput = document.getElementById('weather-inline-input');

  document.getElementById('weather-change-city-toggle')?.addEventListener('click', () => {
    if (!inlineWeatherForm) return;
    inlineWeatherForm.classList.toggle('hidden');
    syncWindowHeightToGrid(document.getElementById('win-weather'), true);
    if (!inlineWeatherForm.classList.contains('hidden')) {
      inlineWeatherForm.classList.add('animate-drawer');
      if (inlineWeatherInput) {
        inlineWeatherInput.value = state.weather?.city || '';
        inlineWeatherInput.focus();
        inlineWeatherInput.select();
      }
    }
  });

  inlineWeatherForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    updateWeatherCity(inlineWeatherInput?.value || '');
    inlineWeatherForm.classList.add('hidden');
    syncWindowHeightToGrid(document.getElementById('win-weather'), true);
  });
}
