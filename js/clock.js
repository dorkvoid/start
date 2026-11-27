/* ==========================================================================
   FIVE FINELY CRAFTED RETRO PIXEL CLOCK FACES
   1. Digital Recessed LCD (active page font)
   2. True 2-Phase Mechanical Split-Flap (Solari / Braun inspired)
   3. 1987 Macintosh / Braun Analog Desk Clock + Calendar/Digital Sub-Panel
   4. Antique Horizontal Sundial / Nocturnal Moon-Dial (filled dithered shadow)
   5. Layered Seasonal Horizon Sky Diorama (live celestial + weather + scenery)
   ========================================================================== */

import { CLOCK_FACES } from './constants.js';
import { state, saveState, getEffectiveTheme } from './state.js';
import { syncClockWindowSizeAndReflow, syncWindowHeightToGrid } from './windows.js';

let clockDom = null;
let lastClockH = '';
let lastClockM = '';
let lastClockSec = '';
let lastClockAmPm = '';
let lastClock24h = null;
let lastClockDate = '';
let lastClockDow = -1;
let lastFlipH = '';
let lastFlipM = '';
let lastFlipS = '';
let lastClockFaceRendered = '';
let cachedCelestial = { ts: 0, lat: null, lon: null, data: null };

export function resetClockRenderCache() {
  lastClockFaceRendered = '';
}

export function cycleClockFace(dir = 1) {
  const current = state.clockFace || 'digital';
  const idx = CLOCK_FACES.findIndex((f) => f.id === current);
  const nextIdx = (idx + dir + CLOCK_FACES.length) % CLOCK_FACES.length;
  state.clockFace = CLOCK_FACES[nextIdx].id;
  const sel = document.getElementById('quick-clockface-select');
  if (sel) sel.value = state.clockFace;
  const badge = document.getElementById('clock-face-badge');
  if (badge) badge.textContent = CLOCK_FACES[nextIdx].code;
  syncClockWindowSizeAndReflow(true);
  saveState();
  lastClockFaceRendered = '';
  updateClock();
}

/* ==========================================================================
   CRISP 1-BIT PIXEL BITMAP FONTS (Zero blurry browser canvas text)
   ========================================================================== */
const PIXEL_FONT_3X5 = {
  '0': [7, 5, 5, 5, 7], '1': [2, 6, 2, 2, 7], '2': [7, 1, 7, 4, 7], '3': [7, 1, 7, 1, 7],
  '4': [5, 5, 7, 1, 1], '5': [7, 4, 7, 1, 7], '6': [7, 4, 7, 5, 7], '7': [7, 1, 1, 2, 2],
  '8': [7, 5, 7, 5, 7], '9': [7, 5, 7, 1, 7],
  'A': [2, 5, 7, 5, 5], 'B': [6, 5, 6, 5, 6], 'C': [3, 4, 4, 4, 3], 'D': [6, 5, 5, 5, 6],
  'E': [7, 4, 6, 4, 7], 'F': [7, 4, 6, 4, 4], 'G': [3, 4, 5, 5, 3], 'H': [5, 5, 7, 5, 5],
  'I': [7, 2, 2, 2, 7], 'J': [1, 1, 1, 5, 2], 'K': [5, 5, 6, 5, 5], 'L': [4, 4, 4, 4, 7],
  'M': [5, 7, 7, 5, 5], 'N': [5, 7, 7, 7, 5], 'O': [2, 5, 5, 5, 2], 'P': [6, 5, 6, 4, 4],
  'Q': [2, 5, 5, 7, 3], 'R': [6, 5, 6, 5, 5], 'S': [3, 4, 2, 1, 6], 'T': [7, 2, 2, 2, 2],
  'U': [5, 5, 5, 5, 7], 'V': [5, 5, 5, 5, 2], 'W': [5, 5, 7, 7, 5], 'X': [5, 5, 2, 5, 5],
  'Y': [5, 5, 2, 2, 2], 'Z': [7, 1, 2, 4, 7],
  ':': [0, 2, 0, 2, 0], '+': [0, 2, 7, 2, 0], '-': [0, 0, 7, 0, 0], '.': [0, 0, 0, 0, 2],
  '/': [1, 1, 2, 4, 4], '°': [2, 5, 2, 0, 0], ' ': [0, 0, 0, 0, 0]
};

// Refined 4x6 Mac/Chicago-inspired numerals & clock characters for crisp plaques & dial numbers
const PIXEL_FONT_4X6 = {
  '0': [6, 9, 9, 9, 9, 6],
  '1': [2, 6, 2, 2, 2, 7],
  '2': [6, 9, 1, 6, 8, 15],
  '3': [14, 1, 6, 1, 9, 6],
  '4': [2, 6, 10, 15, 2, 2],
  '5': [15, 8, 14, 1, 9, 6],
  '6': [6, 8, 14, 9, 9, 6],
  '7': [15, 1, 2, 4, 4, 4],
  '8': [6, 9, 6, 9, 9, 6],
  '9': [6, 9, 7, 1, 2, 12],
  'A': [6, 9, 9, 15, 9, 9],
  'P': [14, 9, 14, 8, 8, 8],
  'M': [9, 15, 15, 9, 9, 9],
  'H': [9, 9, 15, 9, 9, 9],
  ':': [0, 6, 6, 0, 6, 6],
  ' ': [0, 0, 0, 0, 0, 0]
};

function drawBitmapText(ctx, text, cx, cy, color, haloColor = null, scale = 1, alignCenter = true) {
  const str = String(text || '').toUpperCase();
  const charW = 3 * scale;
  const gap = 1 * scale;
  const totalW = str.length * charW + Math.max(0, str.length - 1) * gap;
  const totalH = 5 * scale;
  const startX = alignCenter ? Math.round(cx - totalW / 2) : Math.round(cx);
  const startY = alignCenter ? Math.round(cy - totalH / 2) : Math.round(cy);

  if (haloColor) {
    ctx.fillStyle = haloColor;
    ctx.fillRect(startX - scale, startY - scale, totalW + scale * 2, totalH + scale * 2);
  }

  ctx.fillStyle = color;
  for (let i = 0; i < str.length; i++) {
    const rows = PIXEL_FONT_3X5[str[i]];
    if (!rows) continue;
    const ox = startX + i * (charW + gap);
    for (let r = 0; r < 5; r++) {
      const bits = rows[r];
      for (let c = 0; c < 3; c++) {
        if ((bits >> (2 - c)) & 1) {
          ctx.fillRect(ox + c * scale, startY + r * scale, scale, scale);
        }
      }
    }
  }
}

function drawBitmapText4x6(ctx, text, cx, cy, color, scale = 1, alignCenter = true) {
  const str = String(text || '').toUpperCase();
  const charW = 4 * scale;
  const gap = 1 * scale;
  const totalW = str.length * charW + Math.max(0, str.length - 1) * gap;
  const totalH = 6 * scale;
  const startX = alignCenter ? Math.round(cx - totalW / 2) : Math.round(cx);
  const startY = alignCenter ? Math.round(cy - totalH / 2) : Math.round(cy);

  ctx.fillStyle = color;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    const rows = PIXEL_FONT_4X6[ch];
    const ox = startX + i * (charW + gap);
    if (rows) {
      for (let r = 0; r < 6; r++) {
        const bits = rows[r];
        for (let c = 0; c < 4; c++) {
          if ((bits >> (3 - c)) & 1) {
            ctx.fillRect(ox + c * scale, startY + r * scale, scale, scale);
          }
        }
      }
    } else if (PIXEL_FONT_3X5[ch]) {
      const r3 = PIXEL_FONT_3X5[ch];
      for (let r = 0; r < 5; r++) {
        const bits = r3[r];
        for (let c = 0; c < 3; c++) {
          if ((bits >> (2 - c)) & 1) {
            ctx.fillRect(ox + c * scale, startY + r * scale, scale, scale);
          }
        }
      }
    }
  }
}

/* ==========================================================================
   REAL-TIME SOLAR & LUNAR ASTRONOMICAL CALCULATOR
   ========================================================================== */
function computeCelestialState(dateObj, latDeg, lonDeg) {
  const rad = Math.PI / 180;
  const deg = 180 / Math.PI;
  const lat = (Number.isFinite(latDeg) ? latDeg : 32.9483) * rad;
  const lon = Number.isFinite(lonDeg) ? lonDeg : -96.7299;

  const jd = dateObj.getTime() / 86400000 + 2440587.5;
  const d = jd - 2451545.0;

  // Sun position & true local solar time
  const g = (357.5291 + 0.98560028 * d) % 360;
  const gRad = g * rad;
  const q = (280.459 + 0.98564736 * d) % 360;
  const L = (q + 1.915 * Math.sin(gRad) + 0.020 * Math.sin(2 * gRad)) % 360;
  const LRad = L * rad;
  const e = (23.439 - 0.00000036 * d) * rad;

  const sinDec = Math.sin(e) * Math.sin(LRad);
  const sunDec = Math.asin(sinDec);
  const sunRA = Math.atan2(Math.cos(e) * Math.sin(LRad), Math.cos(LRad)) * deg;

  let raDiff = q - sunRA;
  while (raDiff > 180) raDiff -= 360;
  while (raDiff < -180) raDiff += 360;
  const eotMinutes = 4 * raDiff;

  const utcHours =
    dateObj.getUTCHours() + dateObj.getUTCMinutes() / 60 + dateObj.getUTCSeconds() / 3600;
  let solarHours = (utcHours + lon / 15 + eotMinutes / 60) % 24;
  if (solarHours < 0) solarHours += 24;

  const hourAngleDeg = (solarHours - 12) * 15;
  const H = hourAngleDeg * rad;

  const sinAlt = Math.sin(lat) * Math.sin(sunDec) + Math.cos(lat) * Math.cos(sunDec) * Math.cos(H);
  const sunAltDeg = Math.asin(Math.max(-1, Math.min(1, sinAlt))) * deg;

  const cosH0 =
    (Math.sin(-0.833 * rad) - Math.sin(lat) * Math.sin(sunDec)) /
    (Math.cos(lat) * Math.cos(sunDec) + 1e-6);
  const halfDayHours = cosH0 <= -1 ? 12 : cosH0 >= 1 ? 0 : (Math.acos(cosH0) * deg) / 15;

  // Moon position & phase
  const Lm = (218.316 + 13.176396 * d) % 360;
  const Mm = (134.963 + 13.064993 * d) % 360;
  const Fm = (93.272 + 13.229350 * d) % 360;

  const moonLon = (Lm + 6.289 * Math.sin(Mm * rad)) * rad;
  const moonLat = 5.128 * Math.sin(Fm * rad) * rad;

  const sinMoonDec =
    Math.sin(moonLat) * Math.cos(e) + Math.cos(moonLat) * Math.sin(e) * Math.sin(moonLon);
  const moonDec = Math.asin(Math.max(-1, Math.min(1, sinMoonDec)));
  const moonRA =
    Math.atan2(
      Math.sin(moonLon) * Math.cos(e) - Math.tan(moonLat) * Math.sin(e),
      Math.cos(moonLon)
    ) * deg;

  const gmst = (280.46061837 + 360.98564736629 * d) % 360;
  const lmst = (gmst + lon + 360) % 360;
  const moonHADeg = ((lmst - moonRA + 540) % 360) - 180;
  const moonHA = moonHADeg * rad;

  const sinMoonAlt =
    Math.sin(lat) * Math.sin(moonDec) + Math.cos(lat) * Math.cos(moonDec) * Math.cos(moonHA);
  const moonAltDeg = Math.asin(Math.max(-1, Math.min(1, sinMoonAlt))) * deg;

  let elongation = (moonLon * deg - L + 360) % 360;
  if (elongation < 0) elongation += 360;
  const phaseCycle = elongation / 360;
  const illumination = 0.5 * (1 - Math.cos(elongation * rad));

  let phaseName = 'NEW MOON';
  if (phaseCycle < 0.04 || phaseCycle >= 0.96) phaseName = 'NEW MOON';
  else if (phaseCycle < 0.21) phaseName = 'WAX CRES';
  else if (phaseCycle < 0.29) phaseName = '1ST QTR';
  else if (phaseCycle < 0.46) phaseName = 'WAX GIBB';
  else if (phaseCycle < 0.54) phaseName = 'FULL MOON';
  else if (phaseCycle < 0.71) phaseName = 'WAN GIBB';
  else if (phaseCycle < 0.79) phaseName = 'LAST QTR';
  else phaseName = 'WAN CRES';

  const lunarHours = (12 + moonHADeg / 15 + 24) % 24;

  return {
    solarHours,
    sunAltDeg,
    halfDayHours,
    lunarHours,
    moonAltDeg,
    phaseCycle,
    illumination,
    phaseName
  };
}

function getCachedCelestialState(now, lat, lon) {
  const ms = now.getTime();
  if (
    cachedCelestial.data &&
    cachedCelestial.lat === lat &&
    cachedCelestial.lon === lon &&
    Math.abs(ms - cachedCelestial.ts) < 30000
  ) {
    return cachedCelestial.data;
  }
  const data = computeCelestialState(now, lat, lon);
  cachedCelestial = { ts: ms, lat, lon, data };
  return data;
}

/* ==========================================================================
   CURATED PER-THEME CLOCK PALETTES (ALL 10 VARIANTS WITH CRISP DARK INK)
   ========================================================================== */
const CLOCK_THEME_PALETTES = {
  classic: {
    surface: '#fbf9f3', muted: '#ddd6c5', border: '#121c22', ink: '#121c22',
    primary: '#121c22', secondary: '#485b66', accent: '#16608a', accentText: '#ffffff', dither: '#c9c0ae',
    dialFace: '#fbf9f3', plaqueBg: '#fbf9f3', plaqueText: '#121c22',
    sunFill: '#ffe46b', sunRay: '#e09119', moonLit: '#fbf9f3', moonShadow: '#234454',
    skyDayTop: '#6cb8e0', skyDayBot: '#d7f0fc',
    skyGoldTop: '#c96f4b', skyGoldBot: '#fce29c',
    skyTwilTop: '#102c3d', skyTwilMid: '#21546b', skyTwilBot: '#e3a868',
    skyNight: '#091b26', skyNightGlow: '#15364a', starColor: '#f8e97d',
    hillFar: '#8fb2a8', hillNear: '#5c9169', horizonDeck: '#ddd6c5',
    trunk: '#5c3a21', houseWall: '#f7f1e3', houseRoof: '#943928',
    windowLit: '#f8e97d', windowDark: '#204252',
    springLeaf: '#4ca856', springBloom: '#f28b9c',
    summerLeaf: '#297a40', summerShade: '#1b542b',
    autumnLeaf: '#d96b27', autumnGold: '#eba834', winterSnow: '#ffffff'
  },
  'classic-dark': {
    surface: '#1a3742', muted: '#0d1f26', border: '#5a8fa3', ink: '#040c10',
    primary: '#e8f4f8', secondary: '#8db8c9', accent: '#3ca2d6', accentText: '#ffffff', dither: '#284c5c',
    dialFace: '#132a33', plaqueBg: '#16313c', plaqueText: '#eef7fa',
    sunFill: '#ffe066', sunRay: '#f59e0b', moonLit: '#eef7fa', moonShadow: '#152f3b',
    skyDayTop: '#1b5c78', skyDayBot: '#3688a8',
    skyGoldTop: '#223b52', skyGoldBot: '#c47447',
    skyTwilTop: '#091c29', skyTwilMid: '#184259', skyTwilBot: '#8f5c3d',
    skyNight: '#06151f', skyNightGlow: '#123145', starColor: '#ffe875',
    hillFar: '#1c424d', hillNear: '#1c5240', horizonDeck: '#10252e',
    trunk: '#6e472b', houseWall: '#d7e8f0', houseRoof: '#b34236',
    windowLit: '#ffe066', windowDark: '#193542',
    springLeaf: '#4ebf73', springBloom: '#f28599',
    summerLeaf: '#329658', summerShade: '#1f6338',
    autumnLeaf: '#e07038', autumnGold: '#f0b243', winterSnow: '#e8f4f8'
  },
  'warm-putty': {
    surface: '#faf6ee', muted: '#dfd5c3', border: '#261d18', ink: '#261d18',
    primary: '#211914', secondary: '#63554c', accent: '#a8422d', accentText: '#ffffff', dither: '#cfc2af',
    dialFace: '#faf6ee', plaqueBg: '#faf6ee', plaqueText: '#211914',
    sunFill: '#f6e47e', sunRay: '#cc6d29', moonLit: '#faf6ee', moonShadow: '#4a3a30',
    skyDayTop: '#deceb6', skyDayBot: '#faf6ee',
    skyGoldTop: '#c47447', skyGoldBot: '#f5df9d',
    skyTwilTop: '#2e2019', skyTwilMid: '#593d2f', skyTwilBot: '#de9e5b',
    skyNight: '#19110d', skyNightGlow: '#36261e', starColor: '#f6e47e',
    hillFar: '#b5a691', hillNear: '#7a8a60', horizonDeck: '#dfd5c3',
    trunk: '#52341e', houseWall: '#f5ece0', houseRoof: '#943928',
    windowLit: '#f6e47e', windowDark: '#3d2d24',
    springLeaf: '#5c9949', springBloom: '#e87a82',
    summerLeaf: '#3b7334', summerShade: '#264d21',
    autumnLeaf: '#c45525', autumnGold: '#df9c32', winterSnow: '#faf6ee'
  },
  'warm-putty-dark': {
    surface: '#342923', muted: '#1b1411', border: '#8c7668', ink: '#0d0806',
    primary: '#f2eadc', secondary: '#bfa99b', accent: '#de664d', accentText: '#ffffff', dither: '#4d3d34',
    dialFace: '#29201b', plaqueBg: '#2e241f', plaqueText: '#f2eadc',
    sunFill: '#f6e47e', sunRay: '#e07b39', moonLit: '#f2eadc', moonShadow: '#2e241f',
    skyDayTop: '#4d372c', skyDayBot: '#785747',
    skyGoldTop: '#3d261e', skyGoldBot: '#a36440',
    skyTwilTop: '#1a110d', skyTwilMid: '#3b281f', skyTwilBot: '#7a5038',
    skyNight: '#120b08', skyNightGlow: '#2b1d17', starColor: '#f6e47e',
    hillFar: '#403028', hillNear: '#3d4d32', horizonDeck: '#1e1613',
    trunk: '#755236', houseWall: '#e0d4c3', houseRoof: '#ad4434',
    windowLit: '#f6e47e', windowDark: '#211915',
    springLeaf: '#5c9949', springBloom: '#e87a82',
    summerLeaf: '#3b7334', summerShade: '#264d21',
    autumnLeaf: '#d9622b', autumnGold: '#eba834', winterSnow: '#f2eadc'
  },
  'ega-dark': {
    surface: '#1e2a42', muted: '#101726', border: '#5f7aa6', ink: '#060a12',
    primary: '#eaf1fa', secondary: '#92a9cc', accent: '#5aa8eb', accentText: '#ffffff', dither: '#324669',
    dialFace: '#161f32', plaqueBg: '#101726', plaqueText: '#eaf1fa',
    sunFill: '#f2d05c', sunRay: '#eb9834', moonLit: '#eaf1fa', moonShadow: '#152036',
    skyDayTop: '#264a7a', skyDayBot: '#3a6ba6',
    skyGoldTop: '#292b54', skyGoldBot: '#8f6338',
    skyTwilTop: '#0e1526', skyTwilMid: '#1d2d4d', skyTwilBot: '#614b34',
    skyNight: '#070b14', skyNightGlow: '#131e33', starColor: '#f2d05c',
    hillFar: '#223654', hillNear: '#214d47', horizonDeck: '#101726',
    trunk: '#6e4c30', houseWall: '#c9d8f0', houseRoof: '#a34040',
    windowLit: '#f2d05c', windowDark: '#192640',
    springLeaf: '#4ebf73', springBloom: '#f28599',
    summerLeaf: '#329658', summerShade: '#1f6338',
    autumnLeaf: '#e07038', autumnGold: '#f0b243', winterSnow: '#eaf1fa'
  },
  'borland-blue': {
    surface: '#143782', muted: '#081d4a', border: '#5fa8f5', ink: '#030b1f',
    primary: '#f3f8ff', secondary: '#94bff0', accent: '#ffd954', accentText: '#061638', dither: '#2454ad',
    dialFace: '#0d2966', plaqueBg: '#07173b', plaqueText: '#ffd954',
    sunFill: '#ffd954', sunRay: '#f59e0b', moonLit: '#f3f8ff', moonShadow: '#0c2459',
    skyDayTop: '#1b52a6', skyDayBot: '#2b70d6',
    skyGoldTop: '#153a78', skyGoldBot: '#a37e22',
    skyTwilTop: '#07183b', skyTwilMid: '#13336e', skyTwilBot: '#7d5f18',
    skyNight: '#040d24', skyNightGlow: '#0b2252', starColor: '#ffd954',
    hillFar: '#164085', hillNear: '#175957', horizonDeck: '#07173b',
    trunk: '#7d5736', houseWall: '#dcedff', houseRoof: '#c7443a',
    windowLit: '#ffd954', windowDark: '#0b2459',
    springLeaf: '#5cd685', springBloom: '#ff94a8',
    summerLeaf: '#3aa862', summerShade: '#21703e',
    autumnLeaf: '#f07b3f', autumnGold: '#ffd954', winterSnow: '#f3f8ff'
  },
  'dos-classic': {
    surface: '#102418', muted: '#060f09', border: '#2a9c57', ink: '#020704',
    primary: '#57fa99', secondary: '#31bf6b', accent: '#57fa99', accentText: '#040b06', dither: '#1c422b',
    dialFace: '#0a160e', plaqueBg: '#050d08', plaqueText: '#57fa99',
    sunFill: '#57fa99', sunRay: '#2eb865', moonLit: '#57fa99', moonShadow: '#0b1c12',
    skyDayTop: '#153622', skyDayBot: '#1f4d31',
    skyGoldTop: '#0f2618', skyGoldBot: '#245939',
    skyTwilTop: '#06120b', skyTwilMid: '#0e2618', skyTwilBot: '#194028',
    skyNight: '#030805', skyNightGlow: '#0a1c11', starColor: '#57fa99',
    hillFar: '#112e1d', hillNear: '#19452a', horizonDeck: '#050d08',
    trunk: '#279954', houseWall: '#31bf6b', houseRoof: '#1b6e3c',
    windowLit: '#57fa99', windowDark: '#06120b',
    springLeaf: '#57fa99', springBloom: '#85ffb5',
    summerLeaf: '#2eb865', summerShade: '#1a6638',
    autumnLeaf: '#3cd178', autumnGold: '#57fa99', winterSnow: '#57fa99'
  },
  'amber-crt': {
    surface: '#26190b', muted: '#120b04', border: '#ad721a', ink: '#080502',
    primary: '#ffc14d', secondary: '#c4882b', accent: '#ffc14d', accentText: '#120b03', dither: '#473014',
    dialFace: '#1a1107', plaqueBg: '#100a04', plaqueText: '#ffc14d',
    sunFill: '#ffc14d', sunRay: '#e09119', moonLit: '#ffc14d', moonShadow: '#24170a',
    skyDayTop: '#38240e', skyDayBot: '#523415',
    skyGoldTop: '#2b1b0a', skyGoldBot: '#5e3c18',
    skyTwilTop: '#140c04', skyTwilMid: '#291a0a', skyTwilBot: '#472d12',
    skyNight: '#0a0602', skyNightGlow: '#1f1307', starColor: '#ffc14d',
    hillFar: '#301f0b', hillNear: '#4a2f12', horizonDeck: '#100a04',
    trunk: '#ad721a', houseWall: '#e09119', houseRoof: '#85520e',
    windowLit: '#ffc14d', windowDark: '#140c04',
    springLeaf: '#ffc14d', springBloom: '#ffd685',
    summerLeaf: '#e09119', summerShade: '#7d4e0c',
    autumnLeaf: '#f09e1a', autumnGold: '#ffc14d', winterSnow: '#ffc14d'
  },
  'mono-bw': {
    surface: '#efece4', muted: '#d3d0c7', border: '#28292c', ink: '#232428',
    primary: '#232428', secondary: '#595a60', accent: '#3f4147', accentText: '#efece4', dither: '#c2bfb7',
    dialFace: '#efece4', plaqueBg: '#efece4', plaqueText: '#232428',
    sunFill: '#efece4', sunRay: '#4a4b50', moonLit: '#efece4', moonShadow: '#4a4b50',
    skyDayTop: '#c2bfb7', skyDayBot: '#e5e2da',
    skyGoldTop: '#8c8b85', skyGoldBot: '#d3d0c7',
    skyTwilTop: '#28292c', skyTwilMid: '#595a60', skyTwilBot: '#b6b3ab',
    skyNight: '#1e2024', skyNightGlow: '#36383d', starColor: '#efece4',
    hillFar: '#aeaba4', hillNear: '#8a8983', horizonDeck: '#d3d0c7',
    trunk: '#3f4147', houseWall: '#e5e2da', houseRoof: '#4a4b50',
    windowLit: '#efece4', windowDark: '#3f4147',
    springLeaf: '#595a60', springBloom: '#d3d0c7',
    summerLeaf: '#4a4b50', summerShade: '#28292c',
    autumnLeaf: '#686762', autumnGold: '#b6b3ab', winterSnow: '#efece4'
  },
  'mono-bw-dark': {
    surface: '#272a2f', muted: '#17191c', border: '#6f747e', ink: '#0c0d0f',
    primary: '#e2e0d8', secondary: '#9ca0aa', accent: '#bcc0c9', accentText: '#151618', dither: '#383c45',
    dialFace: '#1e2024', plaqueBg: '#272a2f', plaqueText: '#e2e0d8',
    sunFill: '#e2e0d8', sunRay: '#9ca0aa', moonLit: '#e2e0d8', moonShadow: '#272a2f',
    skyDayTop: '#2e3138', skyDayBot: '#464a54',
    skyGoldTop: '#272a2f', skyGoldBot: '#5c606b',
    skyTwilTop: '#151618', skyTwilMid: '#272a2f', skyTwilBot: '#464a54',
    skyNight: '#111215', skyNightGlow: '#22252b', starColor: '#e2e0d8',
    hillFar: '#2c3038', hillNear: '#3c404a', horizonDeck: '#17191c',
    trunk: '#6f747e', houseWall: '#cac9c2', houseRoof: '#525763',
    windowLit: '#e2e0d8', windowDark: '#1e2024',
    springLeaf: '#8a8e99', springBloom: '#cac9c2',
    summerLeaf: '#6f747e', summerShade: '#383c45',
    autumnLeaf: '#797f8f', autumnGold: '#bcc0c9', winterSnow: '#e2e0d8'
  }
};

function getThemePalette() {
  return CLOCK_THEME_PALETTES[getEffectiveTheme()] || CLOCK_THEME_PALETTES.classic;
}

/* Centered pixel-perfect Bresenham line renderer (thickness centered around line axis!) */
export function drawPixelLine(ctx, x0, y0, x1, y1, color, thickness = 1) {
  x0 = Math.round(x0);
  y0 = Math.round(y0);
  x1 = Math.round(x1);
  y1 = Math.round(y1);
  ctx.fillStyle = color;
  const off = Math.floor((thickness - 1) / 2);
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;

  while (true) {
    ctx.fillRect(x0 - off, y0 - off, thickness, thickness);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      x0 += sx;
    }
    if (e2 < dx) {
      err += dx;
      y0 += sy;
    }
  }
}

function fillDitherRect(ctx, x, y, w, h, colorA, colorB, density = 0.5) {
  const xEnd = Math.round(x + w);
  const yEnd = Math.round(y + h);
  const xStart = Math.round(x);
  const yStart = Math.round(y);
  for (let py = yStart; py < yEnd; py += 2) {
    const bh = Math.min(2, yEnd - py);
    for (let px = xStart; px < xEnd; px += 2) {
      const bw = Math.min(2, xEnd - px);
      if (density === 0.25) {
        const isSparse = ((px >> 1) & 1) === 0 && ((py >> 1) & 1) === 0;
        ctx.fillStyle = isSparse ? colorA : colorB;
      } else {
        const isCheck = (((px >> 1) + (py >> 1)) & 1) === 0;
        ctx.fillStyle = isCheck ? colorA : colorB;
      }
      ctx.fillRect(px, py, bw, bh);
    }
  }
}

/* Fill a triangle with authentic 1-bit pixel checkerboard dithering (for real sundial shadows!) */
function fillDitherTriangle(ctx, x0, y0, x1, y1, x2, y2, colorA, colorB = null) {
  const minX = Math.max(2, Math.floor(Math.min(x0, x1, x2)));
  const maxX = Math.min(ctx.canvas.width - 3, Math.ceil(Math.max(x0, x1, x2)));
  const minY = Math.max(2, Math.floor(Math.min(y0, y1, y2)));
  const maxY = Math.min(ctx.canvas.height - 3, Math.ceil(Math.max(y0, y1, y2)));

  const edge = (ax, ay, bx, by, px, py) => (px - ax) * (by - ay) - (py - ay) * (bx - ax);
  const area = edge(x0, y0, x1, y1, x2, y2);
  if (Math.abs(area) < 0.5) return;
  const sign = area > 0 ? 1 : -1;

  for (let py = minY; py <= maxY; py++) {
    for (let px = minX; px <= maxX; px++) {
      const w0 = edge(x1, y1, x2, y2, px, py) * sign;
      const w1 = edge(x2, y2, x0, y0, px, py) * sign;
      const w2 = edge(x0, y0, x1, y1, px, py) * sign;
      if (w0 >= 0 && w1 >= 0 && w2 >= 0) {
        if (((px + py) & 1) === 0) {
          ctx.fillStyle = colorA;
          ctx.fillRect(px, py, 1, 1);
        } else if (colorB) {
          ctx.fillStyle = colorB;
          ctx.fillRect(px, py, 1, 1);
        }
      }
    }
  }
}

function drawMacFrame(ctx, w, h, pal) {
  ctx.fillStyle = pal.surface;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = pal.border;
  ctx.fillRect(0, 0, w, 2);
  ctx.fillRect(0, h - 2, w, 2);
  ctx.fillRect(0, 0, 2, h);
  ctx.fillRect(w - 2, 0, 2, h);
}

function formatCanvasTimeLabel(now) {
  const h24 = now.getHours();
  const h12 = h24 % 12 || 12;
  const mins = String(now.getMinutes()).padStart(2, '0');
  return state.clock24h
    ? `${String(h24).padStart(2, '0')}:${mins}`
    : `${h12}:${mins} ${h24 >= 12 ? 'PM' : 'AM'}`;
}

function drawMacTimePlaque(ctx, cx, cy, text, pal) {
  const str = String(text || '').toUpperCase();
  const scale = 2;
  const charW = 4 * scale;
  const gap = 1 * scale;
  const textW = str.length * charW + Math.max(0, str.length - 1) * gap;
  const padX = 7;
  const padY = 4;
  const boxW = textW + padX * 2;
  const boxH = 6 * scale + padY * 2;
  const bx = Math.round(cx - boxW / 2);
  const by = Math.round(cy - boxH / 2);
  const outline = pal.ink || pal.border;

  ctx.fillStyle = outline;
  ctx.fillRect(bx + 2, by + 2, boxW, boxH);
  ctx.fillStyle = pal.plaqueBg || pal.surface;
  ctx.fillRect(bx, by, boxW, boxH);
  ctx.fillStyle = pal.border;
  ctx.fillRect(bx, by, boxW, 1);
  ctx.fillRect(bx, by + boxH - 1, boxW, 1);
  ctx.fillRect(bx, by, 1, boxH);
  ctx.fillRect(bx + boxW - 1, by, 1, boxH);

  drawBitmapText4x6(ctx, str, cx, cy, pal.plaqueText || pal.primary, scale, true);
}

/* ==========================================================================
   FACE 3: 1987 BRAUN / MACINTOSH ANALOG DESK CLOCK (284x136)
   Left: Precision Double-Bezel Analog Dial with 60 ticks & centered hands
   Right: Mounted Mac Calendar + Digital Sub-Readout Panel
   ========================================================================== */
function renderMacAnalogCanvas(ctx, now, pal) {
  const w = ctx.canvas.width;   // 284
  const h = ctx.canvas.height;  // 136
  const ink = pal.ink || pal.border;

  drawMacFrame(ctx, w, h, pal);
  fillDitherRect(ctx, 2, 2, w - 4, h - 4, pal.dither, pal.surface, 0.5);

  // Subtle corner chassis screws (classic 1980s desktop instrument detail)
  const screws = [[7, 7], [w - 9, 7], [7, h - 9], [w - 9, h - 9]];
  screws.forEach(([sx, sy]) => {
    ctx.fillStyle = pal.border;
    ctx.fillRect(sx, sy, 3, 3);
    ctx.fillStyle = pal.surface;
    ctx.fillRect(sx, sy, 1, 1);
  });

  // Left Analog Dial (cx = 76, cy = 68, outer bezel r = 56)
  const cx = 76;
  const cy = 68;
  const outerR = 56;
  const innerR = 52;

  // Crisp pixel drop shadow behind circular case
  ctx.fillStyle = ink;
  for (let y = -outerR; y <= outerR; y++) {
    const span = Math.floor(Math.sqrt(outerR * outerR - y * y));
    ctx.fillRect(cx - span + 3, cy + y + 3, span * 2 + 1, 1);
  }

  // Outer bezel + crisp inner ring + dial face
  for (let y = -outerR; y <= outerR; y++) {
    const span = Math.floor(Math.sqrt(outerR * outerR - y * y));
    for (let x = -span; x <= span; x++) {
      const d2 = x * x + y * y;
      if (d2 >= (outerR - 2) * (outerR - 2)) {
        ctx.fillStyle = ink;
      } else if (d2 >= innerR * innerR) {
        // Subtle bevel sheen on top-left vs muted bottom-right
        ctx.fillStyle = x + y < 0 ? pal.surface : pal.muted;
      } else if (d2 >= (innerR - 1.2) * (innerR - 1.2)) {
        ctx.fillStyle = pal.border;
      } else {
        ctx.fillStyle = pal.dialFace || pal.surface;
      }
      ctx.fillRect(cx + x, cy + y, 1, 1);
    }
  }

  // 60 minute ticks + 12 bold hour batons
  for (let m = 0; m < 60; m++) {
    const ang = (m * 6 - 90) * (Math.PI / 180);
    const cos = Math.cos(ang);
    const sin = Math.sin(ang);
    if (m % 5 === 0) {
      const isCardinal = m % 15 === 0;
      const rIn = innerR - (isCardinal ? 8 : 5);
      const rOut = innerR - 2;
      drawPixelLine(
        ctx,
        cx + cos * rIn,
        cy + sin * rIn,
        cx + cos * rOut,
        cy + sin * rOut,
        isCardinal ? pal.primary : pal.secondary,
        isCardinal ? 2 : 1
      );
    } else {
      const px = Math.round(cx + cos * (innerR - 3));
      const py = Math.round(cy + sin * (innerR - 3));
      ctx.fillStyle = pal.secondary;
      ctx.fillRect(px, py, 1, 1);
    }
  }

  // Crisp 4x6 cardinal numerals (12, 3, 6, 9) with clean breathing room
  const cardinals = [
    { text: '12', x: cx, y: cy - 35 },
    { text: '3',  x: cx + 36, y: cy },
    { text: '6',  x: cx, y: cy + 36 },
    { text: '9',  x: cx - 36, y: cy }
  ];
  cardinals.forEach((c) => {
    drawBitmapText4x6(ctx, c.text, c.x, c.y, pal.primary, 1, true);
  });

  // Centered pixel-perfect hands
  const secs = now.getSeconds();
  const mins = now.getMinutes() + secs / 60;
  const hrs = (now.getHours() % 12) + mins / 60;

  const hrAng = (hrs * 30 - 90) * (Math.PI / 180);
  const minAng = (mins * 6 - 90) * (Math.PI / 180);
  const secAng = (secs * 6 - 90) * (Math.PI / 180);

  // Subtle hand shadows (1px offset)
  drawPixelLine(ctx, cx + 1, cy + 1, cx + 1 + Math.cos(hrAng) * 26, cy + 1 + Math.sin(hrAng) * 26, pal.dither, 3);
  drawPixelLine(ctx, cx + 1, cy + 1, cx + 1 + Math.cos(minAng) * 39, cy + 1 + Math.sin(minAng) * 39, pal.dither, 2);

  // Hour hand (3px centered + tail)
  drawPixelLine(
    ctx,
    cx - Math.cos(hrAng) * 6,
    cy - Math.sin(hrAng) * 6,
    cx + Math.cos(hrAng) * 26,
    cy + Math.sin(hrAng) * 26,
    pal.primary,
    3
  );
  // Minute hand (2px centered + tail)
  drawPixelLine(
    ctx,
    cx - Math.cos(minAng) * 7,
    cy - Math.sin(minAng) * 7,
    cx + Math.cos(minAng) * 39,
    cy + Math.sin(minAng) * 39,
    pal.primary,
    2
  );
  // Second hand (1px accent sweep + counterweight tail)
  drawPixelLine(
    ctx,
    cx - Math.cos(secAng) * 11,
    cy - Math.sin(secAng) * 11,
    cx + Math.cos(secAng) * 43,
    cy + Math.sin(secAng) * 43,
    pal.accent,
    1
  );

  // Layered center cap
  ctx.fillStyle = ink;
  ctx.fillRect(cx - 3, cy - 3, 7, 7);
  ctx.fillStyle = pal.accent;
  ctx.fillRect(cx - 2, cy - 2, 5, 5);
  ctx.fillStyle = pal.surface;
  ctx.fillRect(cx - 1, cy - 1, 2, 2);

  // Right Side: Mounted Mac Desk Calendar + Digital Readout Panel (x=148..270)
  const px = 148;
  const pw = 122;

  // Upper Calendar Tear-Off Card (y=14..70)
  const calY = 14;
  const calH = 56;
  ctx.fillStyle = ink;
  ctx.fillRect(px + 2, calY + 2, pw, calH);
  ctx.fillStyle = pal.plaqueBg || pal.surface;
  ctx.fillRect(px, calY, pw, calH);
  ctx.fillStyle = pal.accent;
  ctx.fillRect(px + 1, calY + 1, pw - 2, 16);
  ctx.fillStyle = pal.border;
  ctx.fillRect(px, calY, pw, 1);
  ctx.fillRect(px, calY + calH - 1, pw, 1);
  ctx.fillRect(px, calY, 1, calH);
  ctx.fillRect(px + pw - 1, calY, 1, calH);
  ctx.fillRect(px, calY + 17, pw, 1);

  const dowStr = now.toLocaleDateString('en-US', { weekday: 'long' }).toUpperCase();
  const monStr = now.toLocaleDateString('en-US', { month: 'short' }).toUpperCase();
  const dayStr = String(now.getDate());
  const yrStr = String(now.getFullYear());

  // Header weekday label (guaranteed high contrast against accent on all 10 palettes)
  drawBitmapText(ctx, dowStr.slice(0, 9), px + pw / 2, calY + 9, pal.accentText || '#ffffff', null, 1, true);
  // Big Month + Day + Year inside calendar card
  drawBitmapText(ctx, monStr, px + 26, calY + 37, pal.secondary, null, 2, true);
  drawBitmapText4x6(ctx, dayStr, px + 70, calY + 36, pal.primary, 2, true);
  drawBitmapText(ctx, yrStr, px + 104, calY + 37, pal.secondary, null, 1, true);

  // Lower Digital Time + Seconds Progress Card (y=80..122)
  const digY = 80;
  const digH = 42;
  ctx.fillStyle = ink;
  ctx.fillRect(px + 2, digY + 2, pw, digH);
  ctx.fillStyle = pal.plaqueBg || pal.surface;
  ctx.fillRect(px, digY, pw, digH);
  ctx.fillStyle = pal.border;
  ctx.fillRect(px, digY, pw, 1);
  ctx.fillRect(px, digY + digH - 1, pw, 1);
  ctx.fillRect(px, digY, 1, digH);
  ctx.fillRect(px + pw - 1, digY, 1, digH);

  drawBitmapText4x6(ctx, formatCanvasTimeLabel(now), px + pw / 2, digY + 16, pal.plaqueText || pal.primary, 2, true);

  // 1-bit pixel seconds progress bar along bottom of readout card
  const barX = px + 8;
  const barY = digY + 31;
  const barW = pw - 16;
  ctx.fillStyle = pal.muted;
  ctx.fillRect(barX, barY, barW, 5);
  ctx.fillStyle = pal.border;
  ctx.fillRect(barX - 1, barY - 1, barW + 2, 1);
  ctx.fillRect(barX - 1, barY + 5, barW + 2, 1);
  ctx.fillRect(barX - 1, barY, 1, 5);
  ctx.fillRect(barX + barW, barY, 1, 5);
  const fillW = Math.round(((secs + 1) / 60) * barW);
  ctx.fillStyle = pal.accent;
  ctx.fillRect(barX, barY, fillW, 5);
}

/* ==========================================================================
   CELESTIAL SPRITES (SUN & MOON PHASE WITH CRISP DARK INK OUTLINES)
   ========================================================================== */
function drawPixelSun(ctx, cx, cy, pal, isAboveHorizon, r = 9, shimmerTick = 0) {
  cx = Math.round(cx);
  cy = Math.round(cy);
  const outline = pal.ink || pal.border;

  for (let y = -r; y <= r; y++) {
    for (let x = -r; x <= r; x++) {
      const d2 = x * x + y * y;
      if (d2 <= r * r) {
        const isEdge = d2 >= (r - 1.45) * (r - 1.45);
        const isHighlight = isAboveHorizon && x < -1 && y < -1 && d2 < (r - 2.5) * (r - 2.5);
        if (isAboveHorizon) {
          ctx.fillStyle = isEdge ? outline : isHighlight ? '#fff9d6' : pal.sunFill;
        } else {
          const check = ((x + y) & 1) === 0;
          ctx.fillStyle = isEdge ? pal.secondary : check ? pal.dither : pal.surface;
        }
        ctx.fillRect(cx + x, cy + y, 1, 1);
      }
    }
  }

  for (let i = 0; i < 8; i++) {
    const a = i * 45 * (Math.PI / 180);
    const isLong = (i + shimmerTick) % 2 === 0;
    const rayInner = r + 2.5;
    const rayOuter = r + (isLong ? 6 : 4.5);
    const x0 = cx + Math.cos(a) * rayInner;
    const y0 = cy + Math.sin(a) * rayInner;
    const x1 = cx + Math.cos(a) * rayOuter;
    const y1 = cy + Math.sin(a) * rayOuter;
    drawPixelLine(ctx, x0, y0, x1, y1, isAboveHorizon ? (pal.sunRay || outline) : pal.secondary, isLong ? 2 : 1);
  }
}

function drawPixelMoonPhase(ctx, cx, cy, phaseCycle, pal, r = 10) {
  cx = Math.round(cx);
  cy = Math.round(cy);
  const phaseAngle = phaseCycle * 2 * Math.PI;
  const cosPhase = Math.cos(phaseAngle);
  const isWaxing = phaseCycle <= 0.5;
  const outline = pal.ink || pal.border;

  for (let y = -r; y <= r; y++) {
    const halfW = Math.sqrt(Math.max(0, r * r - y * y));
    const termX = cosPhase * halfW;

    for (let x = -r; x <= r; x++) {
      const d2 = x * x + y * y;
      if (d2 > r * r) continue;

      const isBorder = d2 >= (r - 1.35) * (r - 1.35);
      if (isBorder) {
        ctx.fillStyle = outline;
        ctx.fillRect(cx + x, cy + y, 1, 1);
        continue;
      }

      const isLit = isWaxing ? x >= termX : x <= -termX;
      if (isLit) {
        // Subtle 1-bit pixel lunar craters on the lit side
        const inCrater =
          ((x + 2) * (x + 2) + (y + 2) * (y + 2) <= 4) ||
          ((x - 3) * (x - 3) + (y - 3) * (y - 3) <= 2.5);
        ctx.fillStyle = inCrater && ((x + y) & 1) === 0 ? pal.dither : pal.moonLit;
      } else {
        const check = ((cx + x + cy + y) & 1) === 0;
        ctx.fillStyle = check ? pal.moonShadow : outline;
      }
      ctx.fillRect(cx + x, cy + y, 1, 1);
    }
  }
}

/* ==========================================================================
   FACE 4: ANTIQUE HORIZONTAL SUNDIAL / NOCTURNAL MOON-DIAL (284x136)
   Zero clipping! Real filled dithered shadow wedge + 3D brass gnomon + Roman numerals
   ========================================================================== */
function renderMacSundialCanvas(ctx, now, celestial, pal) {
  const w = ctx.canvas.width;   // 284
  const h = ctx.canvas.height;  // 136
  const ink = pal.ink || pal.border;
  const isDay = celestial.sunAltDeg > 0;

  drawMacFrame(ctx, w, h, pal);

  // 1. Upper Atmosphere Backdrop (y = 2..98)
  if (isDay) {
    ctx.fillStyle = pal.skyDayBot || pal.surface;
    ctx.fillRect(2, 2, w - 4, 96);
    fillDitherRect(ctx, 2, 2, w - 4, 28, pal.skyDayTop || pal.dither, pal.skyDayBot || pal.surface, 0.5);
  } else {
    ctx.fillStyle = pal.skyNight;
    ctx.fillRect(2, 2, w - 4, 96);
    fillDitherRect(ctx, 2, 74, w - 4, 24, pal.skyNight, pal.skyNightGlow || pal.muted, 0.5);
    // Crisp night stars
    const stars = [
      [18, 12], [44, 22], [72, 10], [214, 12], [242, 20], [266, 11], [28, 42], [258, 38]
    ];
    ctx.fillStyle = pal.starColor;
    stars.forEach(([sx, sy], idx) => {
      if ((now.getSeconds() + idx) % 4 === 0) {
        ctx.fillRect(sx, sy - 1, 1, 3);
        ctx.fillRect(sx - 1, sy, 3, 1);
      } else {
        ctx.fillRect(sx, sy, 2, 2);
      }
    });
  }

  // 2. Lower Stone Plinth Base (y = 98..134)
  ctx.fillStyle = pal.horizonDeck || pal.muted;
  ctx.fillRect(2, 98, w - 4, h - 100);
  fillDitherRect(ctx, 2, 98, w - 4, 6, pal.dither, pal.horizonDeck || pal.muted, 0.25);
  ctx.fillStyle = ink;
  ctx.fillRect(2, 98, w - 4, 2);

  // 3. Semi-Elliptical Engraved Stone/Brass Horizontal Dial Plate (strictly inside y=24..102!)
  const cx = Math.floor(w / 2); // 142
  const cy = 96;
  const rx = 108;
  const ry = 66;

  // Stone plate thickness pedestal underneath the dial edge (y = 96..103)
  ctx.fillStyle = ink;
  ctx.fillRect(cx - rx - 1, cy, rx * 2 + 3, 7);
  ctx.fillStyle = pal.dither;
  ctx.fillRect(cx - rx + 1, cy + 1, rx * 2 - 1, 4);

  // Dial dome & double concentric rim
  for (let y = -ry; y <= 0; y++) {
    for (let x = -rx; x <= rx; x++) {
      const norm = (x * x) / (rx * rx) + (y * y) / (ry * ry);
      if (norm <= 1.0) {
        if (norm >= 0.93) {
          ctx.fillStyle = ink;
        } else if (norm >= 0.87) {
          ctx.fillStyle = pal.muted;
        } else if (norm >= 0.84) {
          ctx.fillStyle = pal.border;
        } else {
          ctx.fillStyle = pal.dialFace || pal.surface;
        }
        ctx.fillRect(cx + x, cy + y, 1, 1);
      }
    }
  }

  // Baseline rim of dial plate
  ctx.fillStyle = ink;
  ctx.fillRect(cx - rx, cy - 1, rx * 2 + 1, 2);

  // 4. Etched Radial Hour Lines & Classic Roman Numerals (6 AM..6 PM -> angle -80..+80 deg so ZERO edge collision!)
  const hours = [
    { h: 6, label: 'VI' },
    { h: 7, label: '' },
    { h: 8, label: 'VIII' },
    { h: 9, label: '' },
    { h: 10, label: 'X' },
    { h: 11, label: '' },
    { h: 12, label: 'XII' },
    { h: 13, label: '' },
    { h: 14, label: 'II' },
    { h: 15, label: '' },
    { h: 16, label: 'IV' },
    { h: 17, label: '' },
    { h: 18, label: 'VI' }
  ];

  hours.forEach((item) => {
    const tNorm = (item.h - 12) / 6; // -1..+1
    const angle = (tNorm * 78 - 90) * (Math.PI / 180);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const isMajor = Boolean(item.label);

    // Subtle etched radial hour line from inner dial hub to outer tick ring
    if (isMajor) {
      drawPixelLine(
        ctx,
        cx + cos * 18,
        cy + sin * 12,
        cx + cos * (rx - 22),
        cy + sin * (ry - 15),
        pal.dither,
        1
      );
    }

    // Outer engraved tick mark
    drawPixelLine(
      ctx,
      cx + cos * (rx - 14),
      cy + sin * (ry - 9),
      cx + cos * (rx - 7),
      cy + sin * (ry - 5),
      isMajor ? pal.primary : pal.secondary,
      isMajor ? 2 : 1
    );

    // Crisp Roman numeral safely tucked inside dial ring
    if (item.label) {
      const lx = cx + cos * (rx - 24);
      const ly = cy + sin * (ry - 16);
      drawBitmapText(
        ctx,
        item.label,
        lx,
        ly,
        item.h === 12 ? pal.primary : pal.secondary,
        pal.dialFace || pal.surface,
        1,
        true
      );
    }
  });

  // 5. Real Filled Dithered Shadow Wedge (Day) or Nocturnal Lunar Ray (Night)
  if (isDay) {
    const clampedSolarH = Math.max(6.0, Math.min(18.0, celestial.solarHours));
    const tNorm = (clampedSolarH - 12) / 6;
    const shadowAng = (tNorm * 78 - 90) * (Math.PI / 180);
    const altLen = Math.max(0.56, Math.min(0.95, 1.0 - celestial.sunAltDeg / 120));
    const sx = cx + Math.cos(shadowAng) * (rx - 18) * altLen;
    const sy = cy + Math.sin(shadowAng) * (ry - 12) * altLen;

    // Filled 50% checkerboard shadow wedge cast by the triangular gnomon
    fillDitherTriangle(ctx, cx - 7, cy - 2, cx + 7, cy - 2, sx, sy, pal.primary, null);
    // Crisp dark shadow reading edge
    drawPixelLine(ctx, cx, cy - 2, sx, sy, pal.primary, 2);
    // Accent pip marking the exact solar reading point
    ctx.fillStyle = ink;
    ctx.fillRect(Math.round(sx) - 2, Math.round(sy) - 2, 5, 5);
    ctx.fillStyle = pal.accent;
    ctx.fillRect(Math.round(sx) - 1, Math.round(sy) - 1, 3, 3);
  } else {
    // Nocturnal moon-dial beam using real lunar hour angle
    const lunarDt = ((celestial.lunarHours - 12 + 36) % 24) - 12;
    const clampedLunar = Math.max(-6, Math.min(6, lunarDt));
    const moonAng = ((clampedLunar / 6) * 78 - 90) * (Math.PI / 180);
    const mx = cx + Math.cos(moonAng) * (rx - 22) * 0.8;
    const my = cy + Math.sin(moonAng) * (ry - 15) * 0.8;

    fillDitherTriangle(ctx, cx - 4, cy - 2, cx + 4, cy - 2, mx, my, pal.accent, null);
    drawPixelLine(ctx, cx, cy - 2, mx, my, pal.starColor, 1);
    ctx.fillStyle = pal.starColor;
    ctx.fillRect(Math.round(mx) - 1, Math.round(my) - 1, 3, 3);
  }

  // 6. 3D Shaded Triangular Brass/Ink Gnomon
  const gnomonH = 26;
  // Shaded right wing of gnomon
  for (let gy = 0; gy <= gnomonH; gy++) {
    const wingW = Math.round((gy / gnomonH) * 9);
    ctx.fillStyle = ink;
    ctx.fillRect(cx, cy - gnomonH + gy, wingW + 1, 1);
    if (wingW >= 3) {
      ctx.fillStyle = pal.secondary;
      ctx.fillRect(cx + 1, cy - gnomonH + gy, wingW - 2, 1);
    }
  }
  // Sunlit left bevel of gnomon
  drawPixelLine(ctx, cx - 1, cy - gnomonH, cx - 1, cy - 1, isDay ? pal.sunFill : pal.moonLit, 1);
  drawPixelLine(ctx, cx, cy - gnomonH, cx, cy - 1, ink, 2);

  // 7. Upper Corner Badges: Live Sun/Moon Sprite (Left) + Solar Altitude / Phase (Right)
  if (isDay) {
    drawPixelSun(ctx, 24, 20, pal, true, 7, now.getSeconds() % 2);
    const altStr = `ALT ${Math.round(celestial.sunAltDeg)}°`;
    drawBitmapText(ctx, altStr, w - 10 - altStr.length * 4, 14, pal.primary, null, 1, false);
    const solH = Math.floor(celestial.solarHours);
    const solM = Math.floor((celestial.solarHours - solH) * 60);
    const solStr = `SOL ${String(solH).padStart(2, '0')}:${String(solM).padStart(2, '0')}`;
    drawBitmapText(ctx, solStr, w - 10 - solStr.length * 4, 24, pal.secondary, null, 1, false);
  } else {
    drawPixelMoonPhase(ctx, 24, 20, celestial.phaseCycle, pal, 8);
    const phaseText = celestial.phaseName;
    drawBitmapText(ctx, phaseText, w - 10 - phaseText.length * 4, 14, pal.starColor, null, 1, false);
    const illumStr = `${Math.round(celestial.illumination * 100)} PCT`;
    drawBitmapText(ctx, illumStr, w - 10 - illumStr.length * 4, 24, pal.secondary, null, 1, false);
  }

  // 8. Centered Time Plaque neatly seated on the lower stone plinth (cy = 117, safely inside h=136)
  drawMacTimePlaque(ctx, cx, 117, formatCanvasTimeLabel(now), pal);
}

/* ==========================================================================
   FACE 5: LAYERED SEASONAL HORIZON SKY DIORAMA (284x136)
   Rolling hills, seasonal cottage & oak, live weather, true sunrise/sunset arc
   ========================================================================== */
function getCurrentSeason(dateObj, latDeg) {
  const md = (dateObj.getMonth() + 1) * 100 + dateObj.getDate();
  const isSouth = (Number.isFinite(latDeg) ? latDeg : 32.9483) < 0;
  let season;
  if (md >= 320 && md < 621) season = 'spring';
  else if (md >= 621 && md < 922) season = 'summer';
  else if (md >= 922 && md < 1221) season = 'autumn';
  else season = 'winter';

  if (isSouth) {
    const flip = { spring: 'autumn', summer: 'winter', autumn: 'spring', winter: 'summer' };
    season = flip[season];
  }
  return season;
}

function drawHorizonRollingHills(ctx, skyX, skyW, horizonY, season, isNight, pal) {
  const ink = pal.ink || pal.border;
  const farColor = season === 'winter'
    ? (isNight ? pal.dither : pal.muted)
    : (pal.hillFar || pal.dither);
  const nearColor = season === 'winter'
    ? (isNight ? pal.secondary : pal.winterSnow)
    : season === 'autumn'
    ? (pal.autumnGold || pal.hillNear)
    : (pal.hillNear || pal.summerLeaf);

  // Far gentle rolling hills (left & right wings)
  for (let px = skyX; px < skyX + skyW; px++) {
    const t = (px - skyX) / skyW;
    const farH = Math.round(7 + Math.sin(t * Math.PI * 2.4 + 0.4) * 5 + Math.cos(t * Math.PI * 5.2) * 2);
    const yTop = horizonY - Math.max(3, farH);
    ctx.fillStyle = ink;
    ctx.fillRect(px, yTop - 1, 1, 1);
    for (let py = yTop; py < horizonY; py++) {
      ctx.fillStyle = ((px + py) & 1) === 0 ? farColor : (isNight ? pal.skyNightGlow : pal.surface);
      ctx.fillRect(px, py, 1, 1);
    }
  }

  // Closer foreground meadow ridge
  for (let px = skyX; px < skyX + skyW; px++) {
    const t = (px - skyX) / skyW;
    const nearH = Math.round(4 + Math.cos((t - 0.5) * Math.PI * 2.0) * 3);
    const yTop = horizonY - Math.max(2, nearH);
    ctx.fillStyle = ink;
    ctx.fillRect(px, yTop - 1, 1, 1);
    for (let py = yTop; py < horizonY; py++) {
      const shade = py > horizonY - 3 && ((px + py) & 1) === 0;
      ctx.fillStyle = shade ? pal.dither : nearColor;
      ctx.fillRect(px, py, 1, 1);
    }
  }
}

function drawSeasonalHorizonScenery(ctx, cx, horizonY, now, celestial, pal) {
  const lat = state.weather?.lat ?? 32.9483;
  const season = getCurrentSeason(now, lat);
  const isNightOrDusk = celestial.sunAltDeg < 6;
  const sec = now.getSeconds();
  const ink = pal.ink || pal.border;

  drawHorizonRollingHills(ctx, 2, ctx.canvas.width - 4, horizonY, season, celestial.sunAltDeg <= 0, pal);

  const drawCluster = (x0, y0, r, fillA, fillB) => {
    x0 = Math.round(x0);
    y0 = Math.round(y0);
    for (let y = -r - 1; y <= r + 1; y++) {
      for (let x = -r - 1; x <= r + 1; x++) {
        const d2 = x * x + y * y;
        if (d2 <= (r + 1) * (r + 1)) {
          if (d2 > r * r) {
            ctx.fillStyle = ink;
          } else {
            const check = ((x0 + x + y0 + y) & 1) === 0;
            ctx.fillStyle = check ? fillA : (fillB || fillA);
          }
          ctx.fillRect(x0 + x, y0 + y, 1, 1);
        }
      }
    }
  };

  // Distant tiny pine tree silhouettes on far hills
  const pines = [cx - 86, cx - 76, cx + 74, cx + 84];
  pines.forEach((px, idx) => {
    const ph = idx % 2 === 0 ? 11 : 8;
    const base = horizonY - 5;
    for (let row = 0; row < ph; row++) {
      const half = Math.floor(row / 2);
      ctx.fillStyle = ink;
      ctx.fillRect(px - half - 1, base - ph + row, half * 2 + 3, 1);
      ctx.fillStyle = season === 'winter' && row < 3 ? pal.winterSnow : (pal.summerShade || pal.secondary);
      ctx.fillRect(px - half, base - ph + row, half * 2 + 1, 1);
    }
  });

  // --- COTTAGE (right of center) ---
  const hx = cx + 10;
  const hy = horizonY;
  const wallW = 24;
  const wallH = 14;

  // Chimney
  ctx.fillStyle = ink;
  ctx.fillRect(hx + 18, hy - wallH - 11, 5, 8);
  ctx.fillStyle = pal.houseRoof || pal.accent;
  ctx.fillRect(hx + 19, hy - wallH - 10, 3, 6);

  // Gently curling pixel chimney smoke in cold seasons or dusk/night
  if (season === 'winter' || season === 'autumn' || isNightOrDusk) {
    const puff = sec % 3;
    ctx.fillStyle = isNightOrDusk ? pal.starColor : pal.surface;
    ctx.fillRect(hx + 19 + (puff === 1 ? 1 : 0), hy - wallH - 14, 2, 2);
    ctx.fillRect(hx + 21 - (puff === 2 ? 1 : 0), hy - wallH - 18, 2, 2);
    ctx.fillRect(hx + 22 + (puff === 0 ? 1 : 0), hy - wallH - 22, 1, 1);
  }

  // Walls
  ctx.fillStyle = ink;
  ctx.fillRect(hx, hy - wallH, wallW, wallH);
  ctx.fillStyle = pal.houseWall || pal.surface;
  ctx.fillRect(hx + 1, hy - wallH + 1, wallW - 2, wallH - 1);

  // Shingled Pitched Roof
  const roofPeakY = hy - wallH - 8;
  for (let row = 0; row <= 8; row++) {
    const halfSpan = row + 4;
    const ry = roofPeakY + row;
    const rxStart = hx + Math.floor(wallW / 2) - halfSpan;
    const rWidth = halfSpan * 2;
    ctx.fillStyle = ink;
    ctx.fillRect(rxStart - 1, ry, rWidth + 2, 1);
    const isSnowCap = season === 'winter' && row <= 3;
    ctx.fillStyle = isSnowCap ? (pal.winterSnow || '#ffffff') : (pal.houseRoof || pal.accent);
    ctx.fillRect(rxStart, ry, rWidth, 1);
    // Subtle pixel shingle texture
    if (!isSnowCap && row % 2 === 1) {
      ctx.fillStyle = ink;
      for (let sx = rxStart + 2; sx < rxStart + rWidth - 2; sx += 4) {
        ctx.fillRect(sx, ry, 1, 1);
      }
    }
  }

  // Wooden Door
  ctx.fillStyle = ink;
  ctx.fillRect(hx + 4, hy - 9, 6, 9);
  ctx.fillStyle = pal.trunk || pal.secondary;
  ctx.fillRect(hx + 5, hy - 8, 4, 8);
  ctx.fillStyle = pal.sunFill;
  ctx.fillRect(hx + 8, hy - 4, 1, 1);

  // Paned Window (+ warm evening ground light spill)
  ctx.fillStyle = ink;
  ctx.fillRect(hx + 13, hy - 10, 7, 7);
  ctx.fillStyle = isNightOrDusk ? (pal.windowLit || pal.sunFill) : (pal.windowDark || pal.secondary);
  ctx.fillRect(hx + 14, hy - 9, 5, 5);
  ctx.fillStyle = ink;
  ctx.fillRect(hx + 16, hy - 10, 1, 7);
  ctx.fillRect(hx + 13, hy - 7, 7, 1);

  if (isNightOrDusk) {
    ctx.fillStyle = pal.windowLit || pal.sunFill;
    ctx.fillRect(hx + 14, hy - 2, 5, 1);
  }

  // Tiny picket fence beside the cottage
  ctx.fillStyle = ink;
  ctx.fillRect(hx + wallW, hy - 4, 14, 1);
  for (let fx = hx + wallW + 2; fx <= hx + wallW + 12; fx += 3) {
    ctx.fillStyle = ink;
    ctx.fillRect(fx, hy - 6, 2, 6);
    ctx.fillStyle = pal.houseWall || pal.surface;
    ctx.fillRect(fx, hy - 5, 1, 4);
  }

  // --- OAK TREE (left of center) ---
  const tx = cx - 16;
  const ty = horizonY;

  ctx.fillStyle = ink;
  ctx.fillRect(tx - 3, ty - 15, 6, 15);
  ctx.fillStyle = pal.trunk || pal.secondary;
  ctx.fillRect(tx - 2, ty - 15, 4, 15);
  ctx.fillStyle = ink;
  ctx.fillRect(tx - 5, ty - 2, 10, 2);

  if (season === 'spring') {
    drawCluster(tx - 6, ty - 18, 6, pal.springLeaf, pal.summerLeaf);
    drawCluster(tx + 6, ty - 18, 6, pal.springLeaf, pal.summerLeaf);
    drawCluster(tx, ty - 23, 7, pal.springLeaf, pal.springLeaf);

    ctx.fillStyle = pal.springBloom || pal.sunFill;
    ctx.fillRect(tx - 5, ty - 23, 2, 2);
    ctx.fillRect(tx + 3, ty - 20, 2, 2);
    ctx.fillRect(tx - 1, ty - 27, 2, 2);
    ctx.fillRect(tx - 8, ty - 16, 2, 2);

    [cx - 35, cx - 28, cx - 4, cx + 44, cx + 52].forEach((fx, idx) => {
      ctx.fillStyle = pal.springLeaf || pal.primary;
      ctx.fillRect(fx, hy - 4, 1, 4);
      ctx.fillStyle = idx % 2 === 0 ? (pal.springBloom || pal.accent) : pal.sunFill;
      ctx.fillRect(fx - 1, hy - 6, 3, 2);
    });
  } else if (season === 'summer') {
    drawCluster(tx - 7, ty - 18, 7, pal.summerLeaf, pal.summerShade);
    drawCluster(tx + 7, ty - 18, 7, pal.summerLeaf, pal.summerShade);
    drawCluster(tx, ty - 24, 8, pal.summerLeaf, pal.springLeaf);

    [cx - 34, cx - 4, cx + 46].forEach((fx) => {
      ctx.fillStyle = pal.summerLeaf || pal.primary;
      ctx.fillRect(fx, hy - 6, 1, 6);
      ctx.fillStyle = pal.sunFill;
      ctx.fillRect(fx - 1, hy - 9, 3, 3);
      ctx.fillStyle = ink;
      ctx.fillRect(fx, hy - 8, 1, 1);
    });

    // Subtle firefly glints in summer evenings
    if (isNightOrDusk) {
      ctx.fillStyle = pal.starColor;
      const fx = cx - 32 + ((sec * 3) % 16);
      const fy = hy - 10 - (sec % 3);
      ctx.fillRect(fx, fy, 1, 1);
      ctx.fillRect(cx + 42 - (sec % 5), hy - 8 - ((sec + 1) % 3), 1, 1);
    }
  } else if (season === 'autumn') {
    drawCluster(tx - 6, ty - 18, 6, pal.autumnLeaf, pal.autumnGold);
    drawCluster(tx + 6, ty - 18, 6, pal.autumnGold, pal.autumnLeaf);
    drawCluster(tx, ty - 23, 7, pal.autumnLeaf, pal.autumnGold);

    const drift = sec % 4;
    ctx.fillStyle = pal.autumnLeaf || pal.accent;
    ctx.fillRect(tx - 13 + drift, ty - 10 + drift, 2, 1);
    ctx.fillStyle = pal.autumnGold || pal.sunFill;
    ctx.fillRect(tx + 10 - drift, ty - 6 + (drift >> 1), 2, 1);

    // Fallen leaves + porch pumpkin
    ctx.fillStyle = pal.autumnLeaf || pal.accent;
    ctx.fillRect(tx - 9, hy - 2, 2, 1);
    ctx.fillRect(tx + 7, hy - 2, 2, 1);
    ctx.fillStyle = pal.autumnGold || pal.sunFill;
    ctx.fillRect(tx - 5, hy - 2, 2, 1);

    ctx.fillStyle = ink;
    ctx.fillRect(hx - 6, hy - 5, 5, 5);
    ctx.fillStyle = pal.autumnLeaf || pal.sunRay;
    ctx.fillRect(hx - 5, hy - 4, 3, 3);
    ctx.fillStyle = pal.summerLeaf || pal.primary;
    ctx.fillRect(hx - 4, hy - 6, 1, 1);
  } else {
    // Winter bare oak with crisp snow-lined branches + snowman with hat & scarf
    drawPixelLine(ctx, tx, ty - 14, tx - 9, ty - 23, ink, 2);
    drawPixelLine(ctx, tx - 5, ty - 19, tx - 11, ty - 19, ink, 1);
    drawPixelLine(ctx, tx, ty - 15, tx + 9, ty - 24, ink, 2);
    drawPixelLine(ctx, tx + 5, ty - 20, tx + 11, ty - 20, ink, 1);
    drawPixelLine(ctx, tx, ty - 15, tx, ty - 26, ink, 2);

    ctx.fillStyle = pal.winterSnow || '#ffffff';
    ctx.fillRect(tx - 10, ty - 24, 4, 1);
    ctx.fillRect(tx + 7, ty - 25, 4, 1);
    ctx.fillRect(tx - 1, ty - 27, 3, 1);

    // Snowman with top hat & scarf
    const sx = cx - 33;
    ctx.fillStyle = ink;
    ctx.fillRect(sx - 3, hy - 6, 7, 6);
    ctx.fillRect(sx - 2, hy - 11, 5, 5);
    ctx.fillStyle = pal.winterSnow || '#ffffff';
    ctx.fillRect(sx - 2, hy - 5, 5, 4);
    ctx.fillRect(sx - 1, hy - 10, 3, 3);
    ctx.fillStyle = pal.houseRoof || pal.accent;
    ctx.fillRect(sx - 2, hy - 7, 5, 1); // scarf
    ctx.fillStyle = ink;
    ctx.fillRect(sx - 2, hy - 12, 5, 1); // hat brim
    ctx.fillRect(sx - 1, hy - 14, 3, 2); // hat crown
  }
}

/* Real-Time Weather Overlay in Horizon Sky (all clouds outlined with dark pal.ink!) */
function drawHorizonWeatherOverlay(ctx, skyX, skyY, skyW, horizonY, now, celestial, pal) {
  const wCode = state.weather?.cache?.code;
  if (wCode === undefined || wCode === null || wCode === 0) return;

  const isNight = celestial.sunAltDeg <= 0;
  const sec = now.getSeconds();
  const drift = (Math.floor(now.getTime() / 2000) % 24) - 12;
  const ink = pal.ink || pal.border;

  const drawPixelCloud = (cx, cy, wSpan, hSpan, isStorm = false) => {
    cx = Math.round(cx);
    cy = Math.round(cy);
    const fillMain = isStorm
      ? (isNight ? pal.skyTwilTop || pal.muted : pal.secondary)
      : (isNight ? pal.dither : pal.surface);
    const fillUnder = isStorm ? ink : pal.dither;

    const lobes = [
      { dx: -Math.round(wSpan * 0.28), dy: 2, r: Math.round(hSpan * 0.48) },
      { dx: 0, dy: -2, r: Math.round(hSpan * 0.62) },
      { dx: Math.round(wSpan * 0.28), dy: 2, r: Math.round(hSpan * 0.46) }
    ];

    // Crisp 1px dark ink outline (stays dark even in Dimmed themes!)
    ctx.fillStyle = ink;
    lobes.forEach((lb) => {
      for (let y = -lb.r - 1; y <= lb.r + 1; y++) {
        for (let x = -lb.r - 1; x <= lb.r + 1; x++) {
          if (x * x + y * y <= (lb.r + 1) * (lb.r + 1)) {
            ctx.fillRect(cx + lb.dx + x, cy + lb.dy + y, 1, 1);
          }
        }
      }
    });
    ctx.fillRect(cx - Math.round(wSpan * 0.42), cy + 1, Math.round(wSpan * 0.84), Math.round(hSpan * 0.48) + 2);

    lobes.forEach((lb) => {
      for (let y = -lb.r; y <= lb.r; y++) {
        for (let x = -lb.r; x <= lb.r; x++) {
          if (x * x + y * y <= lb.r * lb.r) {
            const isBottom = y > lb.r * 0.28;
            ctx.fillStyle = isBottom && ((cx + x + cy + y) & 1) === 0 ? fillUnder : fillMain;
            ctx.fillRect(cx + lb.dx + x, cy + lb.dy + y, 1, 1);
          }
        }
      }
    });
    ctx.fillStyle = fillMain;
    ctx.fillRect(cx - Math.round(wSpan * 0.40), cy + 2, Math.round(wSpan * 0.80), Math.round(hSpan * 0.42));
  };

  const isPartlyCloudy = wCode === 1 || wCode === 2;
  const isOvercast = wCode === 3;
  const isFog = wCode === 45 || wCode === 48;
  const isRain = (wCode >= 51 && wCode <= 67) || (wCode >= 80 && wCode <= 82);
  const isSnow = (wCode >= 71 && wCode <= 77) || wCode === 85 || wCode === 86;
  const isStorm = wCode >= 95;

  if (isPartlyCloudy) {
    drawPixelCloud(74 + Math.round(drift * 0.5), 24, 34, 13, false);
    if (wCode === 2) {
      drawPixelCloud(208 - Math.round(drift * 0.4), 30, 38, 14, false);
    }
  } else if (isOvercast || isRain || isSnow || isStorm) {
    drawPixelCloud(56 + Math.round(drift * 0.3), 22, 44, 15, isStorm);
    drawPixelCloud(142, 18, 52, 16, isStorm);
    drawPixelCloud(226 - Math.round(drift * 0.3), 23, 44, 15, isStorm);
  }

  if (isFog) {
    fillDitherRect(ctx, skyX + 6, horizonY - 22, skyW - 12, 6, pal.surface, pal.dither, 0.5);
    fillDitherRect(ctx, skyX + 14, horizonY - 12, skyW - 28, 6, pal.surface, pal.dither, 0.5);
  }

  if (isRain || isStorm) {
    const phase = sec % 4;
    for (let rx = 28; rx <= skyW - 20; rx += 18) {
      for (let row = 0; row < 3; row++) {
        const dropY = 34 + row * 18 + ((phase * 5 + (rx % 7)) % 16);
        const dropX = rx - ((dropY - 34) >> 2);
        if (dropY < horizonY - 3) {
          drawPixelLine(ctx, dropX, dropY, dropX - 1, dropY + 4, isNight ? pal.moonLit : pal.accent, 1);
        }
      }
    }
  }

  if (isSnow) {
    ctx.fillStyle = pal.winterSnow || '#ffffff';
    const phase = sec % 6;
    for (let sx = 24; sx <= skyW - 18; sx += 20) {
      for (let row = 0; row < 3; row++) {
        const fy = 34 + row * 17 + ((phase * 3 + (sx % 5)) % 15);
        const fx = sx + ((sec + row) % 2 === 0 ? 1 : -1);
        if (fy < horizonY - 2) {
          ctx.fillRect(fx, fy, 2, 2);
        }
      }
    }
  }

  if (isStorm && sec % 3 === 0) {
    const lx = 148;
    drawPixelLine(ctx, lx, 28, lx - 6, 46, pal.sunFill, 2);
    drawPixelLine(ctx, lx - 6, 46, lx + 2, 46, pal.sunFill, 2);
    drawPixelLine(ctx, lx + 2, 46, lx - 8, 72, pal.sunFill, 2);
  }
}

function renderMacHorizonCanvas(ctx, now, celestial, pal) {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  const ink = pal.ink || pal.border;
  drawMacFrame(ctx, w, h, pal);

  const horizonY = 92;
  const skyX = 2;
  const skyY = 2;
  const skyW = w - 4;
  const skyH = horizonY - skyY;

  // 1. Dynamic Theme-Aware Sky Bands (Day -> Golden Hour -> Twilight -> Night)
  const alt = celestial.sunAltDeg;
  if (alt > 10) {
    ctx.fillStyle = pal.skyDayBot || pal.surface;
    ctx.fillRect(skyX, skyY, skyW, skyH);
    fillDitherRect(ctx, skyX, skyY, skyW, 24, pal.skyDayTop || pal.dither, pal.skyDayBot || pal.surface, 0.5);
    fillDitherRect(ctx, skyX, skyY + 24, skyW, 14, pal.skyDayTop || pal.dither, pal.skyDayBot || pal.surface, 0.25);
  } else if (alt > 0) {
    fillDitherRect(ctx, skyX, skyY, skyW, 26, pal.skyGoldTop || pal.dither, pal.skyDayTop || pal.surface, 0.5);
    fillDitherRect(ctx, skyX, skyY + 26, skyW, 30, pal.skyGoldTop || pal.dither, pal.skyGoldBot || pal.surface, 0.5);
    ctx.fillStyle = pal.skyGoldBot || pal.surface;
    ctx.fillRect(skyX, skyY + 56, skyW, skyH - 56);
  } else if (alt > -8) {
    ctx.fillStyle = pal.skyTwilTop || pal.skyNight;
    ctx.fillRect(skyX, skyY, skyW, 24);
    fillDitherRect(ctx, skyX, skyY + 24, skyW, 34, pal.skyTwilTop || pal.skyNight, pal.skyTwilMid || pal.dither, 0.5);
    fillDitherRect(ctx, skyX, skyY + 58, skyW, skyH - 58, pal.skyTwilMid || pal.dither, pal.skyTwilBot || pal.surface, 0.5);
  } else {
    ctx.fillStyle = pal.skyNight;
    ctx.fillRect(skyX, skyY, skyW, skyH);
    fillDitherRect(ctx, skyX, horizonY - 18, skyW, 18, pal.skyNight, pal.skyNightGlow || pal.muted, 0.5);
  }

  // Twinkling pixel stars during twilight & night
  if (alt <= 2) {
    const stars = [
      { x: 24, y: 14, sparkle: true },
      { x: 52, y: 28, sparkle: false },
      { x: 78, y: 12, sparkle: false },
      { x: 112, y: 20, sparkle: true },
      { x: 142, y: 10, sparkle: false },
      { x: 174, y: 22, sparkle: false },
      { x: 206, y: 13, sparkle: true },
      { x: 238, y: 24, sparkle: false },
      { x: 262, y: 15, sparkle: false },
      { x: 36, y: 46, sparkle: false },
      { x: 92, y: 40, sparkle: false },
      { x: 192, y: 42, sparkle: false },
      { x: 248, y: 48, sparkle: true }
    ];
    const secTick = now.getSeconds();
    const maxStars = alt > -4 ? 5 : stars.length;
    ctx.fillStyle = pal.starColor;

    for (let i = 0; i < maxStars; i++) {
      const st = stars[i];
      if (st.sparkle && (secTick + i) % 3 === 0) {
        ctx.fillRect(st.x, st.y - 1, 1, 3);
        ctx.fillRect(st.x - 1, st.y, 3, 1);
      } else {
        ctx.fillRect(st.x, st.y, 2, 2);
      }
    }
  }

  // 2. Clipped Celestial Arc + Weather + Layered Horizon Scenery
  const cx = Math.floor(w / 2);
  const rx = 102;
  const ry = 62;

  ctx.save();
  ctx.beginPath();
  ctx.rect(skyX, skyY, skyW, skyH);
  ctx.clip();

  // Subtle dotted sky arc path
  for (let deg = -86; deg <= 86; deg += 6) {
    const rad = (deg * Math.PI) / 180;
    const ax = Math.round(cx + Math.sin(rad) * rx);
    const ay = Math.round(horizonY - Math.cos(rad) * ry);
    ctx.fillStyle = alt <= -6 ? pal.starColor : pal.secondary;
    ctx.fillRect(ax, ay, 1, 1);
  }

  // Opposing Sun & Moon along the local seasonal day-length half-span
  const sunHours = celestial.solarHours;
  const moonHours = (sunHours + 12) % 24;
  const halfSpan = Math.max(5.5, Math.min(7.5, celestial.halfDayHours || 6.2));

  const getHorizonArcPos = (bodyHours) => {
    const dt = ((bodyHours - 12 + 36) % 24) - 12;
    const norm = dt / halfSpan;
    if (Math.abs(norm) > 1.32) return null;
    const theta = norm * (Math.PI / 2);
    return {
      x: cx + Math.sin(theta) * rx,
      y: horizonY - Math.cos(theta) * ry
    };
  };

  const sunPos = getHorizonArcPos(sunHours);
  const moonPos = getHorizonArcPos(moonHours);

  if (moonPos) {
    drawPixelMoonPhase(ctx, moonPos.x, moonPos.y, celestial.phaseCycle, pal, 11);
  }
  if (sunPos) {
    drawPixelSun(ctx, sunPos.x, sunPos.y, pal, true, 10, now.getSeconds() % 2);
  }

  drawHorizonWeatherOverlay(ctx, skyX, skyY, skyW, horizonY, now, celestial, pal);
  drawSeasonalHorizonScenery(ctx, cx, horizonY, now, celestial, pal);

  ctx.restore();

  // 3. Lower Horizon Deck + Crisp 2px Ink Horizon Line + Centered Time Plaque
  ctx.fillStyle = pal.horizonDeck || pal.muted;
  ctx.fillRect(2, horizonY, w - 4, h - horizonY - 2);
  fillDitherRect(ctx, 2, horizonY + 1, w - 4, 4, pal.dither, pal.horizonDeck || pal.muted, 0.25);

  ctx.fillStyle = ink;
  ctx.fillRect(6, horizonY - 1, w - 12, 2);

  // Subtle celestial phase indicator in left/right deck wings
  const skyTag = alt > 10 ? 'DAY' : alt > 0 ? 'GOLD' : alt > -8 ? 'DUSK' : 'NIGHT';
  drawBitmapText(ctx, skyTag, 26, horizonY + 21, pal.secondary, null, 1, true);
  const seasonLabel = getCurrentSeason(now, state.weather?.lat ?? 32.9483).slice(0, 3).toUpperCase();
  drawBitmapText(ctx, seasonLabel, w - 26, horizonY + 21, pal.secondary, null, 1, true);

  drawMacTimePlaque(ctx, cx, horizonY + 21, formatCanvasTimeLabel(now), pal);
}

/* ==========================================================================
   FACE 2: TRUE 2-PHASE MECHANICAL SPLIT-FLAP ANIMATOR
   No spurious 12->05 flip on first view! Real upper-fold then lower-unfold!
   ========================================================================== */
function updateFlipCard(cardEl, newText, allowAnimate) {
  if (!cardEl) return;
  const topDigit = cardEl.querySelector('.mac90-flip-top .mac90-flip-digit');
  const bottomDigit = cardEl.querySelector('.mac90-flip-bottom .mac90-flip-digit');
  const leafTopDigit = cardEl.querySelector('.mac90-flip-leaf-top .mac90-flip-digit');
  const leafBotDigit = cardEl.querySelector('.mac90-flip-leaf-bottom .mac90-flip-digit');

  const initialized = cardEl.dataset.initialized === '1';
  const prevText = cardEl.getAttribute('data-val') || newText;

  if (cardEl._flipCommitTimer) {
    clearTimeout(cardEl._flipCommitTimer);
    cardEl._flipCommitTimer = null;
  }

  if (!initialized || !allowAnimate) {
    cardEl.dataset.initialized = '1';
    cardEl.setAttribute('data-val', newText);
    cardEl.classList.remove('is-flipping');
    if (topDigit) topDigit.textContent = newText;
    if (bottomDigit) bottomDigit.textContent = newText;
    if (leafTopDigit) leafTopDigit.textContent = newText;
    if (leafBotDigit) leafBotDigit.textContent = newText;
    return;
  }

  if (prevText === newText) return;

  cardEl.setAttribute('data-val', newText);

  // Real mechanical split-flap sequence:
  // Static Top = NEW (revealed as upper leaf folds away)
  // Static Bottom = OLD (stays visible until lower leaf unfolds over it)
  // Leaf Top = OLD (folds down 0..95ms)
  // Leaf Bottom = NEW (unfolds down 95..190ms)
  if (topDigit) topDigit.textContent = newText;
  if (bottomDigit) bottomDigit.textContent = prevText;
  if (leafTopDigit) leafTopDigit.textContent = prevText;
  if (leafBotDigit) leafBotDigit.textContent = newText;

  cardEl.classList.remove('is-flipping');
  void cardEl.offsetWidth;
  cardEl.classList.add('is-flipping');

  cardEl._flipCommitTimer = setTimeout(() => {
    if (bottomDigit) bottomDigit.textContent = newText;
    cardEl.classList.remove('is-flipping');
    cardEl._flipCommitTimer = null;
  }, 195);
}

/* ==========================================================================
   MASTER CLOCK TICK UPDATER
   ========================================================================== */
export function updateClock() {
  if (document.hidden) return;
  if (!clockDom) {
    clockDom = {
      win: document.getElementById('win-clock'),
      badge: document.getElementById('clock-face-badge'),
      digitalWrap: document.getElementById('clock-face-digital'),
      flipWrap: document.getElementById('clock-face-flip'),
      canvasWrap: document.getElementById('clock-face-canvas-wrap'),
      h: document.getElementById('clock-h'),
      m: document.getElementById('clock-m'),
      colon: document.getElementById('clock-colon'),
      sec: document.getElementById('clock-sec'),
      ampm: document.getElementById('clock-ampm'),
      dowStrip: document.getElementById('clock-dow-strip'),
      date: document.getElementById('clock-date'),
      flipH: document.getElementById('flip-card-h'),
      flipM: document.getElementById('flip-card-m'),
      flipS: document.getElementById('flip-card-s'),
      flipAmPm: document.getElementById('flip-ampm'),
      canvas: document.getElementById('clock-mac-canvas')
    };
  }

  const activeFace = state.clockFace || 'digital';
  const faceMeta = CLOCK_FACES.find((f) => f.id === activeFace) || CLOCK_FACES[0];
  let justSwitchedFace = false;

  if (lastClockFaceRendered !== activeFace) {
    justSwitchedFace = true;
    lastClockFaceRendered = activeFace;
    if (clockDom.badge) clockDom.badge.textContent = faceMeta.code;
    if (clockDom.digitalWrap) clockDom.digitalWrap.classList.toggle('hidden', activeFace !== 'digital');
    if (clockDom.flipWrap) clockDom.flipWrap.classList.toggle('hidden', activeFace !== 'flip');
    if (clockDom.canvasWrap) {
      clockDom.canvasWrap.classList.toggle('hidden', !['analog', 'sundial', 'horizon'].includes(activeFace));
    }
    syncWindowHeightToGrid(clockDom.win);
  }

  if (clockDom.win && clockDom.win.classList.contains('is-shaded')) return;

  const now = new Date();
  const h24 = now.getHours();
  const h12 = h24 % 12 || 12;
  const hStr = String(state.clock24h ? h24 : h12).padStart(2, '0');
  const mins = String(now.getMinutes()).padStart(2, '0');
  const secsRaw = String(now.getSeconds()).padStart(2, '0');
  const ampmStr = h24 >= 12 ? 'PM' : 'AM';
  const dowIndex = now.getDay();

  const dateStr = now
    .toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    .toUpperCase();

  // 1. DIGITAL CLOCK FACE
  if (activeFace === 'digital') {
    if (clockDom.h && hStr !== lastClockH) {
      clockDom.h.textContent = hStr;
      lastClockH = hStr;
    }
    if (clockDom.m && mins !== lastClockM) {
      clockDom.m.textContent = mins;
      lastClockM = mins;
    }
    if (clockDom.colon) {
      clockDom.colon.classList.toggle('is-dim', now.getSeconds() % 2 === 1);
    }
    const modeBadgeStr = state.clock24h ? '24H' : ampmStr;
    if (modeBadgeStr !== lastClockAmPm || state.clock24h !== lastClock24h) {
      if (clockDom.ampm) clockDom.ampm.textContent = modeBadgeStr;
      lastClockAmPm = modeBadgeStr;
      lastClock24h = !!state.clock24h;
    }
    if (secsRaw !== lastClockSec) {
      if (clockDom.sec) clockDom.sec.textContent = secsRaw;
      lastClockSec = secsRaw;
    }
    if (dowIndex !== lastClockDow && clockDom.dowStrip) {
      lastClockDow = dowIndex;
      clockDom.dowStrip.querySelectorAll('[data-dow]').forEach((el) => {
        el.classList.toggle('is-today', Number(el.getAttribute('data-dow')) === dowIndex);
      });
    }
    if (dateStr !== lastClockDate) {
      if (clockDom.date) clockDom.date.textContent = dateStr;
      lastClockDate = dateStr;
    }
    return;
  }

  // 2. MECHANICAL SPLIT-FLAP CLOCK FACE
  if (activeFace === 'flip') {
    const canAnimate = !justSwitchedFace;
    if (justSwitchedFace || hStr !== lastFlipH) {
      updateFlipCard(clockDom.flipH, hStr, canAnimate);
      lastFlipH = hStr;
    }
    if (justSwitchedFace || mins !== lastFlipM) {
      updateFlipCard(clockDom.flipM, mins, canAnimate);
      lastFlipM = mins;
    }
    if (justSwitchedFace || secsRaw !== lastFlipS) {
      updateFlipCard(clockDom.flipS, secsRaw, canAnimate);
      lastFlipS = secsRaw;
    }
    if (clockDom.flipAmPm) {
      clockDom.flipAmPm.textContent = state.clock24h ? '24H' : ampmStr;
    }
    return;
  }

  // 3. PIXEL CANVAS CLOCK FACES (ANALOG, SUNDIAL, HORIZON)
  if (!clockDom.canvas) return;
  const ctx = clockDom.canvas.getContext('2d');
  if (!ctx) return;

  const pal = getThemePalette();
  if (activeFace === 'analog') {
    renderMacAnalogCanvas(ctx, now, pal);
  } else {
    const lat = state.weather?.lat ?? 32.9483;
    const lon = state.weather?.lon ?? -96.7299;
    const celestial = getCachedCelestialState(now, lat, lon);
    if (activeFace === 'sundial') {
      renderMacSundialCanvas(ctx, now, celestial, pal);
    } else if (activeFace === 'horizon') {
      renderMacHorizonCanvas(ctx, now, celestial, pal);
    }
  }
}
