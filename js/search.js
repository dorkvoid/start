/* ==========================================================================
   SMART OMNIBAR, SEARCH HISTORY, PREDICTIVE SUGGESTIONS & FOCUS MANAGEMENT
   - Bulletproof startup / Firefox New Tab / bfcache focus & unshading
   - Clean, bug-free search history (deduped, instant delete + backfill,
     Clear All button, Shift+Delete support, smart prefix matching)
   - Pixel-aligned inline ghost autocomplete, !bang shortcuts, instant math,
     unit/timezone/date/generator answers, and workspace commands
   ========================================================================== */

import { SEARCH_ENGINES, ENGINE_ORDER, BANG_SHORTCUTS, PIXEL_X_SVG } from './constants.js';
import {
  state,
  saveState,
  applyPreferencesToDOM,
  escapeHtml,
  normalizeUrl,
  getCachedHostname,
  deriveDomainTitle,
  formatDateKey,
  copyTextToClipboard
} from './state.js';
import { bringWindowToFront, syncWindowHeightToGrid } from './windows.js';
import { playUiClickSfx, stopRadioPlayback, toggleYouTubeAmbient } from './audio.js';
import { MAC_ICONS } from './icons.js';

const suggestionCache = new Map();
const dismissedHistorySet = new Set();

let debounceTimer = null;
let predictionReqSeq = 0;
let lastHistoryDeleteTs = 0;
let currentSuggestions = [];
let selectedIdx = -1;
let originalTypedQuery = '';
let currentGhostCompletion = '';
let jsonpSeq = 0;
let lastNetworkFetchTs = 0;
let hooks = {};

// Hydrate session prediction cache
try {
  const cachedRaw = sessionStorage.getItem('win87_pred_cache_v2');
  if (cachedRaw) {
    const parsedCache = JSON.parse(cachedRaw);
    if (Array.isArray(parsedCache)) {
      parsedCache.forEach(([k, v]) => {
        if (typeof k === 'string' && Array.isArray(v)) suggestionCache.set(k, v);
      });
    }
  }
} catch {}

function persistPredictionCache() {
  try {
    const entries = Array.from(suggestionCache.entries()).slice(-100);
    sessionStorage.setItem('win87_pred_cache_v2', JSON.stringify(entries));
  } catch {}
}

export function setSearchActionHooks(nextHooks) {
  hooks = { ...hooks, ...nextHooks };
}

/* Bulletproof Search Input Focus (unshades Search window if shaded, raises to front) */
export function focusSearchInput({ select = false, preventScroll = true } = {}) {
  const searchWin = document.getElementById('win-search');
  const searchInput = document.getElementById('search-input');
  if (!searchInput) return false;

  if (searchWin && searchWin.classList.contains('is-shaded')) {
    searchWin.classList.remove('is-shaded');
    if (state.shadedWindows) state.shadedWindows['win-search'] = false;
    syncWindowHeightToGrid(searchWin, false);
    saveState();
  }

  if (searchWin) bringWindowToFront(searchWin);
  try {
    searchInput.focus({ preventScroll });
    if (select && searchInput.value.length > 0) searchInput.select();
    return document.activeElement === searchInput;
  } catch {
    return false;
  }
}

export function hideSearchSuggestions() {
  const box = document.getElementById('search-suggestions');
  if (box) {
    box.classList.add('hidden');
    box.replaceChildren();
  }
  currentSuggestions = [];
  selectedIdx = -1;
  updateGhostText('', '');
}

export function getLastHistoryDeleteTs() {
  return lastHistoryDeleteTs;
}

export function isSuggestionsOpen() {
  const box = document.getElementById('search-suggestions');
  return Boolean(box && !box.classList.contains('hidden'));
}

export function handleSearchEscape() {
  const searchInput = document.getElementById('search-input');
  const box = document.getElementById('search-suggestions');
  if (!searchInput || document.activeElement !== searchInput) return false;

  if (box && !box.classList.contains('hidden')) {
    if (selectedIdx !== -1 && originalTypedQuery) {
      searchInput.value = originalTypedQuery;
    }
    hideSearchSuggestions();
    return true;
  }
  if (searchInput.value.length > 0) {
    if (debounceTimer) clearTimeout(debounceTimer);
    predictionReqSeq += 1;
    searchInput.value = '';
    originalTypedQuery = '';
    syncSearchClearBtn();
    hideSearchSuggestions();
    return true;
  }
  return false;
}

export function updateGhostText(typedValue, fullSuggestion) {
  const typedEl = document.getElementById('search-ghost-typed');
  const restEl = document.getElementById('search-ghost-rest');
  if (!typedEl || !restEl) return;

  if (
    !typedValue ||
    !fullSuggestion ||
    typedValue.length >= fullSuggestion.length ||
    !fullSuggestion.toLowerCase().startsWith(typedValue.toLowerCase())
  ) {
    typedEl.textContent = '';
    restEl.textContent = '';
    currentGhostCompletion = '';
    return;
  }

  const remainder = fullSuggestion.slice(typedValue.length);
  typedEl.textContent = typedValue;
  restEl.textContent = remainder;
  currentGhostCompletion = typedValue + remainder;
}

function syncSearchClearBtn() {
  const searchInput = document.getElementById('search-input');
  const clearBtn = document.getElementById('search-clear-btn');
  if (clearBtn && searchInput) {
    clearBtn.classList.toggle('hidden', !searchInput.value.length);
  }
}

export function recordSearchHistory(query) {
  const clean = String(query || '').trim();
  if (!clean || clean.length < 2) return;
  dismissedHistorySet.delete(clean.toLowerCase());
  if (!Array.isArray(state.searchHistory)) state.searchHistory = [];
  state.searchHistory = [
    clean,
    ...state.searchHistory.filter((item) => String(item || '').trim().toLowerCase() !== clean.toLowerCase())
  ].slice(0, 30);
  saveState();
}

export function removeSearchHistoryItem(queryText) {
  const targetLower = String(queryText || '').trim().toLowerCase();
  if (!targetLower) return;
  dismissedHistorySet.add(targetLower);

  if (Array.isArray(state.searchHistory)) {
    state.searchHistory = state.searchHistory.filter(
      (item) => String(item || '').trim().toLowerCase() !== targetLower
    );
  }

  // Purge from cached predictions so remote/cached autocomplete doesn't re-surface the deleted term
  suggestionCache.forEach((list, key) => {
    if (Array.isArray(list)) {
      suggestionCache.set(
        key,
        list.filter((entry) => String(entry?.text || '').trim().toLowerCase() !== targetLower)
      );
    }
  });
  persistPredictionCache();
  saveState();
}

export function clearAllSearchHistory() {
  if (Array.isArray(state.searchHistory)) {
    state.searchHistory.forEach((h) => {
      const lower = String(h || '').trim().toLowerCase();
      if (lower) dismissedHistorySet.add(lower);
    });
  }
  state.searchHistory = [];
  saveState();
  hideSearchSuggestions();
}

function scoreFuzzyMatch(query, target, strictShort = false) {
  const q = String(query || '').toLowerCase().trim();
  const t = String(target || '').toLowerCase().trim();
  if (!q || !t) return 0;
  if (t === q) return 100;
  if (t.startsWith(q)) return 92;

  const words = t.split(/[\s\-_./]+/).filter(Boolean);
  if (words.some((w) => w.startsWith(q))) return 80;

  const initials = words.map((w) => w[0]).join('');
  if (q.length >= 2 && initials.length > 1 && initials.startsWith(q)) return 75;

  // Prevent single/two-letter queries from matching random mid-word characters in history
  if (strictShort && q.length < 3) return 0;

  const subIdx = t.indexOf(q);
  if (subIdx !== -1) return Math.max(50, 70 - subIdx);

  return 0;
}

export function tryEvaluateMathOrUnit(expr) {
  const trimmed = String(expr || '').trim();
  if (!trimmed) return null;
  const round4 = (n) => Math.round(n * 10000) / 10000;

  // 1. Percentage & Tip Calculator
  const tipMatch = trimmed.match(/^(\d+(?:\.\d+)?)\s*%\s*tip\s+(?:on\s+)?\$?(\d+(?:\.\d+)?)$/i);
  if (tipMatch) {
    const pct = parseFloat(tipMatch[1]);
    const bill = parseFloat(tipMatch[2]);
    const tip = round4((pct / 100) * bill);
    const total = round4(bill + tip);
    return `Tip: $${tip.toFixed(2)} | Total: $${total.toFixed(2)}`;
  }

  const offMatch = trimmed.match(/^(\d+(?:\.\d+)?)\s*%\s*off\s+\$?(\d+(?:\.\d+)?)$/i);
  if (offMatch) {
    const pct = parseFloat(offMatch[1]);
    const price = parseFloat(offMatch[2]);
    const finalPrice = round4(price * (1 - pct / 100));
    return `$${finalPrice.toFixed(2)} (saved $${(price - finalPrice).toFixed(2)})`;
  }

  const pctOfMatch = trimmed.match(/^(-?\d+(?:\.\d+)?)\s*%\s*of\s*(-?\d+(?:\.\d+)?)$/i);
  if (pctOfMatch) {
    return String(round4((parseFloat(pctOfMatch[1]) / 100) * parseFloat(pctOfMatch[2])));
  }

  // 2. World Timezone Queries
  const tzMatch =
    trimmed.match(/^(?:time\s+in\s+|current\s+time\s+in\s+)([a-z\s]+)$/i) ||
    (trimmed.toLowerCase() === 'utc time' || trimmed.toLowerCase() === 'utc' ? [null, 'utc'] : null);
  if (tzMatch) {
    const cityKey = tzMatch[1].trim().toLowerCase();
    const tzMap = {
      utc: 'UTC', gmt: 'UTC',
      tokyo: 'Asia/Tokyo', japan: 'Asia/Tokyo',
      seoul: 'Asia/Seoul', korea: 'Asia/Seoul',
      london: 'Europe/London', uk: 'Europe/London',
      paris: 'Europe/Paris', berlin: 'Europe/Berlin', cet: 'Europe/Paris',
      new_york: 'America/New_York', nyc: 'America/New_York', est: 'America/New_York',
      chicago: 'America/Chicago', cst: 'America/Chicago', dallas: 'America/Chicago', texas: 'America/Chicago',
      denver: 'America/Denver', mst: 'America/Denver',
      los_angeles: 'America/Los_Angeles', la: 'America/Los_Angeles', pst: 'America/Los_Angeles', sf: 'America/Los_Angeles',
      sydney: 'Australia/Sydney', melbourne: 'Australia/Melbourne',
      dubai: 'Asia/Dubai', india: 'Asia/Kolkata', mumbai: 'Asia/Kolkata',
      singapore: 'Asia/Singapore', hong_kong: 'Asia/Hong_Kong', beijing: 'Asia/Shanghai',
      toronto: 'America/Toronto', vancouver: 'America/Vancouver',
      sao_paulo: 'America/Sao_Paulo', brazil: 'America/Sao_Paulo'
    };
    const iana = tzMap[cityKey.replace(/\s+/g, '_')];
    if (iana) {
      try {
        const formatted = new Intl.DateTimeFormat('en-US', {
          timeZone: iana,
          weekday: 'short',
          hour: 'numeric',
          minute: '2-digit',
          hour12: !state.clock24h
        }).format(new Date());
        return `${cityKey.toUpperCase()}: ${formatted}`;
      } catch {}
    }
  }

  // 3. Date Math & Countdown
  if (/^(?:unix|epoch|timestamp|unix\s+time)$/i.test(trimmed)) {
    return `${Math.floor(Date.now() / 1000)} sec`;
  }
  if (/^(?:week|week\s+number|current\s+week)$/i.test(trimmed)) {
    const now = new Date();
    const start = new Date(now.getFullYear(), 0, 1);
    const wk = Math.ceil(((now - start) / 86400000 + start.getDay() + 1) / 7);
    return `Week ${wk} of ${now.getFullYear()}`;
  }
  const untilMatch = trimmed.match(/^days\s+(?:until|to|till)\s+(.+)$/i);
  if (untilMatch) {
    let targetStr = untilMatch[1].trim();
    const now = new Date();
    const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (/^christmas$/i.test(targetStr)) targetStr = `Dec 25, ${now.getFullYear()}`;
    if (/^new\s*year(?:s)?$/i.test(targetStr)) targetStr = `Jan 1, ${now.getFullYear() + 1}`;
    if (/^halloween$/i.test(targetStr)) targetStr = `Oct 31, ${now.getFullYear()}`;
    const isoDateMatch = targetStr.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    const parsedDate = isoDateMatch
      ? new Date(Number(isoDateMatch[1]), Number(isoDateMatch[2]) - 1, Number(isoDateMatch[3]))
      : new Date(targetStr);
    if (!isNaN(parsedDate.getTime())) {
      if (parsedDate < todayMidnight && !/\d{4}/.test(targetStr)) {
        parsedDate.setFullYear(now.getFullYear() + 1);
      }
      const diffDays = Math.round((parsedDate - todayMidnight) / 86400000);
      return `${diffDays} day${Math.abs(diffDays) === 1 ? '' : 's'} (${parsedDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })})`;
    }
  }

  // 4. Color Hex <-> RGB & Instant Generators
  const hexToRgbMatch = trimmed.match(/^#?([0-9a-f]{6})\s+(?:to|in)\s+rgb$/i);
  if (hexToRgbMatch) {
    const hex = hexToRgbMatch[1];
    return `rgb(${parseInt(hex.slice(0, 2), 16)}, ${parseInt(hex.slice(2, 4), 16)}, ${parseInt(hex.slice(4, 6), 16)})`;
  }
  const rgbToHexMatch = trimmed.match(/^rgb\s*\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)(?:\s+(?:to|in)\s+hex)?$/i);
  if (rgbToHexMatch) {
    const toH = (n) => Math.max(0, Math.min(255, parseInt(n, 10))).toString(16).padStart(2, '0');
    return `#${toH(rgbToHexMatch[1])}${toH(rgbToHexMatch[2])}${toH(rgbToHexMatch[3])}`.toUpperCase();
  }
  if (/^(?:flip\s+coin|coin\s+flip|heads\s+or\s+tails)$/i.test(trimmed)) {
    return Math.random() < 0.5 ? 'HEADS' : 'TAILS';
  }
  const diceMatch = trimmed.match(/^roll\s+(\d*)d(\d+)$/i);
  if (diceMatch) {
    const count = Math.min(20, Math.max(1, parseInt(diceMatch[1] || '1', 10)));
    const sides = Math.min(1000, Math.max(2, parseInt(diceMatch[2], 10)));
    const rolls = [];
    for (let i = 0; i < count; i++) rolls.push(1 + Math.floor(Math.random() * sides));
    const sum = rolls.reduce((a, b) => a + b, 0);
    return count > 1 ? `${sum} [${rolls.join(', ')}]` : String(sum);
  }
  if (/^uuid$/i.test(trimmed)) {
    return crypto.randomUUID
      ? crypto.randomUUID()
      : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
          const r = (Math.random() * 16) | 0;
          return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
        });
  }
  const passMatch = trimmed.match(/^(?:pass|password|pw)(?:\s+(\d{1,2}))?$/i);
  if (passMatch) {
    const len = Math.min(48, Math.max(8, parseInt(passMatch[1] || '16', 10)));
    const chars = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%&*';
    let out = '';
    for (let i = 0; i < len; i++) out += chars[Math.floor(Math.random() * chars.length)];
    return out;
  }

  const baseMatch = trimmed.match(/^(0x[0-9a-f]+|0b[01]+|\d+)\s+(?:to|in)\s+(hex|dec|bin|binary|decimal)$/i);
  if (baseMatch) {
    const rawVal = baseMatch[1].toLowerCase();
    const target = baseMatch[2].toLowerCase();
    const num = rawVal.startsWith('0x')
      ? parseInt(rawVal.slice(2), 16)
      : rawVal.startsWith('0b')
      ? parseInt(rawVal.slice(2), 2)
      : parseInt(rawVal, 10);
    if (Number.isFinite(num)) {
      if (target === 'hex') return '0x' + num.toString(16).toUpperCase();
      if (target === 'bin' || target === 'binary') return '0b' + num.toString(2);
      return String(num);
    }
  }

  const unitMatch = trimmed.match(/^(-?\d+(?:\.\d+)?)\s*([a-zA-Z°]+)\s+(?:to|in)\s+([a-zA-Z°]+)$/i);
  if (unitMatch) {
    const val = parseFloat(unitMatch[1]);
    const from = unitMatch[2].toLowerCase().replace('°', '');
    const to = unitMatch[3].toLowerCase().replace('°', '');
    const round2 = (n) => Math.round(n * 100) / 100;

    if ((from === 'f' || from === 'fahrenheit') && (to === 'c' || to === 'celsius')) return `${round2(((val - 32) * 5) / 9)} °C`;
    if ((from === 'c' || from === 'celsius') && (to === 'f' || to === 'fahrenheit')) return `${round2((val * 9) / 5 + 32)} °F`;
    if ((from === 'km' || from === 'kilometers') && (to === 'mi' || to === 'miles')) return `${round2(val * 0.621371)} mi`;
    if ((from === 'mi' || from === 'miles') && (to === 'km' || to === 'kilometers')) return `${round2(val * 1.60934)} km`;
    if ((from === 'lb' || from === 'lbs') && (to === 'kg' || to === 'kilograms')) return `${round2(val * 0.453592)} kg`;
    if ((from === 'kg' || from === 'kilograms') && (to === 'lb' || to === 'lbs')) return `${round2(val * 2.20462)} lbs`;
    if ((from === 'oz' || from === 'ounces') && (to === 'g' || to === 'grams')) return `${round2(val * 28.3495)} g`;
    if ((from === 'g' || from === 'grams') && (to === 'oz' || to === 'ounces')) return `${round2(val / 28.3495)} oz`;
    if ((from === 'in' || from === 'inch' || from === 'inches') && to === 'cm') return `${round2(val * 2.54)} cm`;
    if (from === 'cm' && (to === 'in' || to === 'inch' || to === 'inches')) return `${round2(val / 2.54)} in`;
    if ((from === 'ft' || from === 'feet') && (to === 'm' || to === 'meters')) return `${round2(val * 0.3048)} m`;
    if ((from === 'm' || from === 'meters') && (to === 'ft' || from === 'feet')) return `${round2(val / 0.3048)} ft`;
    if (from === 'gb' && to === 'mb') return `${round2(val * 1024)} MB`;
    if (from === 'mb' && to === 'gb') return `${round2(val / 1024)} GB`;
    if (from === 'tb' && to === 'gb') return `${round2(val * 1024)} GB`;
    if ((from === 'cup' || from === 'cups') && to === 'ml') return `${round2(val * 236.588)} ml`;
    if (from === 'ml' && (to === 'cup' || to === 'cups')) return `${round2(val / 236.588)} cups`;
  }

  if (
    trimmed.length > 80 ||
    !/^[0-9+\-*/().\s%^]+$/.test(trimmed) ||
    !/[+\-*/%^]/.test(trimmed) ||
    /^-?\d+(?:\.\d+)?$/.test(trimmed) ||
    /^\d{4}-\d{1,2}-\d{1,2}$/.test(trimmed) ||
    /^\d{3}-\d{4}$/.test(trimmed) ||
    /^\d{3}-\d{3}-\d{4}$/.test(trimmed) ||
    (trimmed.match(/\^/g) || []).length > 2
  ) {
    return null;
  }
  try {
    const jsExpr = trimmed.replace(/\^/g, '**').replace(/\b0+(\d)/g, '$1');
    const res = Function('"use strict"; return (' + jsExpr + ')')();
    if (typeof res === 'number' && Number.isFinite(res)) {
      return String(Math.round(res * 1e8) / 1e8);
    }
  } catch {}
  return null;
}

function buildSmartOmnibarCommands(rawQuery) {
  const q = String(rawQuery || '').trim().replace(/^>\s*/, '');
  if (!q) return [];
  const cmds = [];

  // 1. Timer command: "timer 15m", "timer 45s", "countdown 10m"
  const timerMatch = q.match(/^(?:timer|countdown)\s+(\d+)\s*(m|min|mins|s|sec|secs)?$/i);
  if (timerMatch) {
    const num = parseInt(timerMatch[1], 10);
    const unit = (timerMatch[2] || 'm').toLowerCase();
    const sec = unit.startsWith('s') ? num : num * 60;
    if (sec > 0) {
      cmds.push({
        label: `Start ${unit.startsWith('s') ? num + 's' : num + 'm'} Timer`,
        sublabel: 'Smart Command',
        icon: '◷',
        value: rawQuery,
        runCommand: () => hooks.startTimerSeconds && hooks.startTimerSeconds(sec)
      });
    }
  }

  // 2. Quick Sticky Note append
  const noteMatch = q.match(/^(?:note|sticky|todo|memo)\s+(.+)$/i);
  if (noteMatch) {
    const noteText = noteMatch[1].trim();
    cmds.push({
      label: `Add to Sticky: "${noteText}"`,
      sublabel: 'Smart Command',
      icon: '✎',
      value: rawQuery,
      runCommand: () => hooks.appendStickyNote && hooks.appendStickyNote(noteText)
    });
  }

  // 3. Quick Calendar Event
  const calMatch = q.match(/^(?:event|cal|calendar)\s+(today|tomorrow|\d{4}-\d{2}-\d{2})?\s*(.+)$/i);
  if (calMatch && calMatch[2]) {
    const whenStr = (calMatch[1] || 'today').toLowerCase();
    const evText = calMatch[2].trim();
    const dObj = new Date();
    if (whenStr === 'tomorrow') dObj.setDate(dObj.getDate() + 1);
    let dateKey = formatDateKey(dObj);
    let validDate = true;
    if (/^\d{4}-\d{2}-\d{2}$/.test(whenStr)) {
      const [yy, mm, dd] = whenStr.split('-').map(Number);
      const checkDate = new Date(yy, mm - 1, dd);
      validDate =
        checkDate.getFullYear() === yy &&
        checkDate.getMonth() === mm - 1 &&
        checkDate.getDate() === dd;
      dateKey = whenStr;
    }
    if (validDate) {
      cmds.push({
        label: `Calendar (${whenStr.toUpperCase()}): "${evText}"`,
        sublabel: dateKey,
        icon: '◰',
        value: rawQuery,
        runCommand: () => hooks.addCalendarEvent && hooks.addCalendarEvent(dateKey, evText)
      });
    }
  }

  // 4. Quick Add Link
  const addLinkMatch = q.match(/^(?:add|bookmark|link)\s+([a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+(?:\/[^\s]*)?)(?:\s+(.+))?$/i);
  if (addLinkMatch) {
    const url = normalizeUrl(addLinkMatch[1]);
    const title = (addLinkMatch[2] || '').trim() || deriveDomainTitle(url) || url;
    cmds.push({
      label: `Add Quicklink: ${title}`,
      sublabel: url,
      icon: '+',
      value: rawQuery,
      runCommand: () => {
        const category = state.groups[0] || '';
        state.quicklinks.push({
          id: 'ql_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
          title,
          url,
          category
        });
        saveState();
        if (hooks.renderQuicklinks) hooks.renderQuicklinks();
      }
    });
  }

  // 5. Appearance / Dimmer / Theme / Radio
  if (/^(?:dim|dark|light|toggle\s+dim)$/i.test(q)) {
    cmds.push({
      label: 'Toggle Light / Dim Mode',
      sublabel: 'Appearance',
      icon: '◐',
      value: rawQuery,
      runCommand: () => {
        state.tealDimmed = !state.tealDimmed;
        saveState();
        applyPreferencesToDOM();
        if (hooks.updateClock) hooks.updateClock();
      }
    });
  }

  const themeCmdMatch = q.match(/^theme\s+(teal|classic|mono|bw|1bit|putty|ega|midnight|borland|cobalt|dos|green|amber)$/i);
  if (themeCmdMatch) {
    const map = {
      teal: 'classic', classic: 'classic',
      mono: 'mono-bw', bw: 'mono-bw', '1bit': 'mono-bw',
      putty: 'warm-putty',
      ega: 'ega-dark', midnight: 'ega-dark',
      borland: 'borland-blue', cobalt: 'borland-blue',
      dos: 'dos-classic', green: 'dos-classic',
      amber: 'amber-crt'
    };
    const targetTheme = map[themeCmdMatch[1].toLowerCase()] || 'classic';
    cmds.push({
      label: `Switch Theme → ${targetTheme.toUpperCase()}`,
      sublabel: 'Appearance',
      icon: '◐',
      value: rawQuery,
      runCommand: () => {
        state.theme = targetTheme;
        saveState();
        applyPreferencesToDOM();
        if (hooks.updateClock) hooks.updateClock();
      }
    });
  }

  const playMatch = q.match(/^(?:play|radio|ambience)\s*(ibm|defrag|hdd|synth|synthwave|lofi|chillsynth|room|vhs|stop|pause)?$/i);
  if (playMatch) {
    const station = (playMatch[1] || '').toLowerCase();
    const stationMap = {
      ibm: '-3hvY-f9iHM',
      defrag: 'KR3TbL3Tl6M',
      hdd: 'KR3TbL3Tl6M',
      room: '5kDp0t8GhQY',
      synth: 'gopYmb38DgM',
      synthwave: 'gopYmb38DgM',
      lofi: '4xDzrJKXOOY',
      chillsynth: 'UedTcufyrHc',
      vhs: 'tLYL_3NcJck'
    };
    cmds.push({
      label: station === 'stop' || station === 'pause'
        ? 'Pause Radio'
        : `Play Radio: ${(station || 'Current Station').toUpperCase()}`,
      sublabel: 'Radio',
      icon: '♫',
      value: rawQuery,
      runCommand: () => {
        if (station === 'stop' || station === 'pause') {
          stopRadioPlayback(true);
        } else if (stationMap[station]) {
          toggleYouTubeAmbient(stationMap[station]);
        } else {
          toggleYouTubeAmbient();
        }
      }
    });
  }

  return cmds;
}

/* Google Suggest JSONP */
function fetchGoogleSuggestJSONP(query) {
  return new Promise((resolve) => {
    const cbName = `__win87_ggl_cb_${++jsonpSeq}_${Date.now()}`;
    const script = document.createElement('script');
    let settled = false;

    const cleanup = () => {
      try { delete window[cbName]; } catch { window[cbName] = undefined; }
      if (script.parentNode) script.parentNode.removeChild(script);
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve([]);
    }, 1100);

    window[cbName] = (data) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      if (Array.isArray(data) && Array.isArray(data[1])) {
        resolve(data[1].map((entry) => (typeof entry === 'string' ? entry : entry?.[0])).filter(Boolean));
      } else {
        resolve([]);
      }
    };

    script.onerror = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      resolve([]);
    };

    script.src = `https://suggestqueries.google.com/complete/search?client=firefox&q=${encodeURIComponent(query)}&jsonp=${cbName}`;
    document.head.appendChild(script);
  });
}

/* DuckDuckGo JSONP Autocomplete fallback */
function fetchDDGAutocompleteJSONP(query) {
  return new Promise((resolve) => {
    const cbName = `__win87_ddg_cb_${++jsonpSeq}_${Date.now()}`;
    const script = document.createElement('script');
    let settled = false;

    const cleanup = () => {
      try { delete window[cbName]; } catch { window[cbName] = undefined; }
      if (script.parentNode) script.parentNode.removeChild(script);
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve([]);
    }, 1200);

    window[cbName] = (data) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      if (Array.isArray(data)) {
        resolve(data.map((entry) => (typeof entry === 'string' ? entry : entry?.phrase)).filter(Boolean));
      } else {
        resolve([]);
      }
    };

    script.onerror = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      resolve([]);
    };

    script.src = `https://duckduckgo.com/ac/?q=${encodeURIComponent(query)}&callback=${cbName}`;
    document.head.appendChild(script);
  });
}

async function fetchPredictions(query) {
  const key = query.toLowerCase().trim();
  if (suggestionCache.has(key)) return suggestionCache.get(key);

  const now = Date.now();
  if (now - lastNetworkFetchTs < 180) {
    await new Promise((r) => setTimeout(r, 180 - (now - lastNetworkFetchTs)));
  }
  lastNetworkFetchTs = Date.now();

  try {
    const [googleList, ddgList] = await Promise.all([
      fetchGoogleSuggestJSONP(query),
      fetchDDGAutocompleteJSONP(query)
    ]);

    const seen = new Set([key]);
    const merged = [];

    const pushUnique = (text) => {
      const clean = String(text || '').trim();
      if (!clean || /^=\s*-?\d/.test(clean)) return;
      const lower = clean.toLowerCase();
      if (seen.has(lower) || dismissedHistorySet.has(lower)) return;
      seen.add(lower);
      merged.push({ text: clean, icon: '⌕' });
    };

    googleList.forEach(pushUnique);
    ddgList.forEach(pushUnique);

    const finalItems = merged.slice(0, 8);
    if (finalItems.length > 0) {
      if (suggestionCache.size > 150) {
        const oldestKey = suggestionCache.keys().next().value;
        suggestionCache.delete(oldestKey);
      }
      suggestionCache.set(key, finalItems);
      persistPredictionCache();
    }
    return finalItems;
  } catch {
    return [];
  }
}

/* Completion highlighting without underlining leading spaces */
function formatGoogleStyleLabel(label, query) {
  const safeLabel = String(label || '');
  const cleanQ = String(query || '').trim();
  if (!cleanQ || cleanQ.startsWith('!')) return escapeHtml(safeLabel);

  const lowerLabel = safeLabel.toLowerCase();
  const lowerQ = cleanQ.toLowerCase();

  if (lowerLabel.startsWith(lowerQ)) {
    const typedPart = safeLabel.slice(0, cleanQ.length);
    const tail = safeLabel.slice(cleanQ.length);
    const leadSpaceMatch = tail.match(/^(\s+)(.*)$/);
    if (leadSpaceMatch) {
      return `${escapeHtml(typedPart)}${escapeHtml(leadSpaceMatch[1])}<span class="suggestion-completion">${escapeHtml(leadSpaceMatch[2])}</span>`;
    }
    return `${escapeHtml(typedPart)}<span class="suggestion-completion">${escapeHtml(tail)}</span>`;
  }

  return escapeHtml(safeLabel);
}

function buildLocalImmediateSuggestions(rawQuery) {
  const q = String(rawQuery || '').trim();
  const items = [];
  const seenValues = new Set();

  if (!q) {
    if (Array.isArray(state.searchHistory) && state.searchHistory.length > 0) {
      state.searchHistory.slice(0, 6).forEach((hist) => {
        items.push({
          label: hist,
          icon: '◷',
          value: hist,
          historyValue: hist
        });
      });
    }
    return items;
  }

  // 0. Smart Omnibar Workspace Commands
  buildSmartOmnibarCommands(q).forEach((cmd) => items.push(cmd));

  // 1. Instant Calculator / Unit / Timezone / Date / Generator
  const mathResult = tryEvaluateMathOrUnit(q);
  if (mathResult !== null) {
    items.push({
      label: `= ${mathResult}`,
      sublabel: 'Copy result',
      icon: '=',
      copyValue: mathResult,
      value: mathResult
    });
  }

  // 2. Direct URL / Domain detection (matches both apex domains like github.com & subdomains)
  if (/^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,}(:\d+)?(\/.*)?$/.test(q) && !q.includes(' ')) {
    const directUrl = normalizeUrl(q);
    if (directUrl) {
      items.push({
        label: q,
        sublabel: 'Open site',
        icon: '↗',
        url: directUrl,
        value: q
      });
    }
  }

  // 3. Direct Subreddit shortcut
  const subMatch = q.match(/^\/?r\/([a-zA-Z0-9_]+)(?:\/(.*))?$/i);
  if (subMatch) {
    const subName = subMatch[1];
    const subRest = subMatch[2] ? `/${subMatch[2]}` : '';
    items.push({
      label: `r/${subName}${subRest}`,
      sublabel: 'reddit.com',
      icon: '↗',
      url: `https://www.reddit.com/r/${subName}${subRest}`,
      value: q
    });
  }

  // 4. Bang Shortcut Autocomplete
  const firstWord = q.split(/\s+/)[0].toLowerCase();
  if (BANG_SHORTCUTS[firstWord]) {
    const rest = q.slice(firstWord.length).trim();
    items.push({
      label: rest ? `${BANG_SHORTCUTS[firstWord].name}: ${rest}` : `Open ${BANG_SHORTCUTS[firstWord].name}`,
      sublabel: firstWord,
      icon: '⌕',
      value: q
    });
  } else if (q.startsWith('!') && !q.includes(' ')) {
    Object.entries(BANG_SHORTCUTS)
      .filter(
        ([code, meta]) => code.startsWith(firstWord) || meta.name.toLowerCase().includes(firstWord.slice(1))
      )
      .slice(0, 5)
      .forEach(([code, meta]) => {
        items.push({
          label: `${code}  ${meta.name}`,
          icon: '⌕',
          fillPrefix: `${code} `,
          value: `${code} `
        });
      });
  }

  // 5. Recent Search History Matches (prefix & word-start prioritized; strict for short 1-2 char inputs!)
  if (Array.isArray(state.searchHistory) && !q.startsWith('!')) {
    state.searchHistory
      .map((h, idx) => ({ text: h, score: scoreFuzzyMatch(q, h, true), recency: idx }))
      .filter((entry) => entry.score >= 70 && !seenValues.has(entry.text.toLowerCase()))
      .sort((a, b) => b.score - a.score || a.recency - b.recency)
      .slice(0, 4)
      .forEach(({ text }) => {
        seenValues.add(text.toLowerCase());
        items.push({
          label: text,
          icon: '◷',
          value: text,
          historyValue: text
        });
      });
  }

  // 6. Saved Quicklinks Matches (frequency-boosted)
  const scoredLinks = state.quicklinks
    .map((item) => {
      const host = getCachedHostname(item.url);
      const sTitle = scoreFuzzyMatch(q, item.title, true);
      const sHost = scoreFuzzyMatch(q, host, true) * 0.95;
      const freqBonus = Math.min(12, (Number(item.clicks) || 0) * 1.5);
      const baseScore = Math.max(sTitle, sHost);
      return { item, host, score: baseScore > 0 ? baseScore + freqBonus : 0 };
    })
    .filter((entry) => entry.score >= 65)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  scoredLinks.forEach(({ item, host }) => {
    items.push({
      label: item.title,
      sublabel: host || item.url,
      icon: '↗',
      url: item.url,
      quicklinkId: item.id,
      value: item.title
    });
    seenValues.add(item.title.toLowerCase());
  });

  return items;
}

function mergeLocalAndRemoteSuggestions(immediateList, remoteList, q) {
  const existingLower = new Set(immediateList.map((i) => (i.value || i.label).toLowerCase()));
  const historyMap = new Map(
    (Array.isArray(state.searchHistory) ? state.searchHistory : []).map((h) => [h.toLowerCase(), h])
  );
  const remoteItems = remoteList
    .filter((r) => {
      const lowerText = String(r.text || '').trim().toLowerCase();
      return (
        lowerText &&
        !/^=\s*-?\d/.test(lowerText) &&
        !existingLower.has(lowerText) &&
        !dismissedHistorySet.has(lowerText)
      );
    })
    .map((r) => {
      const lowerText = String(r.text || '').trim().toLowerCase();
      const matchedHist = historyMap.get(lowerText);
      return matchedHist
        ? { label: matchedHist, icon: '◷', value: matchedHist, historyValue: matchedHist }
        : { label: r.text, icon: r.icon || '⌕', value: r.text };
    });

  const lowerQ = q.toLowerCase();
  remoteItems.sort((a, b) => {
    const aStarts = a.value.toLowerCase().startsWith(lowerQ) ? 1 : 0;
    const bStarts = b.value.toLowerCase().startsWith(lowerQ) ? 1 : 0;
    return bStarts - aStarts;
  });

  return [...immediateList, ...remoteItems].slice(0, 8);
}

const SUGGESTION_ICON_MAP = {
  '⌕': MAC_ICONS.search,
  '◷': MAC_ICONS.watch,
  '↗': MAC_ICONS.linkArrow,
  '✎': MAC_ICONS.note,
  '◰': MAC_ICONS.calendar,
  '♫': MAC_ICONS.speaker,
  '◐': MAC_ICONS.palette,
  '=': MAC_ICONS.equals,
  '+': MAC_ICONS.plus
};

function renderSuggestions(items, highlightQuery = '') {
  const box = document.getElementById('search-suggestions');
  const searchInput = document.getElementById('search-input');
  currentSuggestions = items;
  selectedIdx = -1;

  if (!box || !items.length) {
    hideSearchSuggestions();
    return;
  }

  // Inline ghost completion from the first prefix-matching suggestion
  const rawTyped = searchInput ? searchInput.value : '';
  if (rawTyped && !rawTyped.startsWith('!')) {
    const prefixCandidate = items.find(
      (it) =>
        it.value &&
        !it.copyValue &&
        !it.runCommand &&
        it.value.toLowerCase().startsWith(rawTyped.toLowerCase()) &&
        it.value.length > rawTyped.length
    );
    updateGhostText(rawTyped, prefixCandidate ? prefixCandidate.value : '');
  } else {
    updateGhostText('', '');
  }

  const fragment = document.createDocumentFragment();
  items.forEach((item, idx) => {
    const row = document.createElement('div');
    row.setAttribute('data-sug-idx', String(idx));
    row.className = 'suggestion-row';

    const leftWrap = document.createElement('div');
    leftWrap.className = 'suggestion-left';

    const iconSpan = document.createElement('span');
    iconSpan.className = 'suggestion-icon inline-flex items-center justify-center';
    iconSpan.innerHTML = SUGGESTION_ICON_MAP[item.icon] || MAC_ICONS.search;
    leftWrap.appendChild(iconSpan);

    const labelSpan = document.createElement('span');
    labelSpan.className = 'truncate min-w-0 flex-1';
    labelSpan.innerHTML = formatGoogleStyleLabel(item.label, highlightQuery);
    leftWrap.appendChild(labelSpan);

    row.appendChild(leftWrap);

    const rightWrap = document.createElement('div');
    rightWrap.className = 'suggestion-right';

    if (item.sublabel) {
      const subSpan = document.createElement('span');
      subSpan.className = 'suggestion-sublabel';
      subSpan.textContent = item.sublabel;
      rightWrap.appendChild(subSpan);
    }

    if (item.historyValue) {
      const delHistBtn = document.createElement('button');
      delHistBtn.type = 'button';
      delHistBtn.className = 'suggestion-mini-btn';
      delHistBtn.innerHTML = PIXEL_X_SVG;

      // Prevent input blur on mousedown without blocking the click event
      delHistBtn.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        lastHistoryDeleteTs = Date.now();
      });

      delHistBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        deleteHistoryEntryFromDropdown(item.historyValue, highlightQuery);
      });

      rightWrap.appendChild(delHistBtn);
    }

    if (rightWrap.childNodes.length > 0) {
      row.appendChild(rightWrap);
    }

    row.addEventListener('mousedown', (e) => {
      if (e.target.closest('.suggestion-mini-btn')) return;
      e.preventDefault();
    });

    row.addEventListener('click', (e) => {
      if (e.target.closest('.suggestion-mini-btn') || Date.now() - lastHistoryDeleteTs < 250) return;
      const forceNewTab = e.ctrlKey || e.metaKey || e.altKey;
      executeSuggestionItem(item, forceNewTab);
    });
    fragment.appendChild(row);
  });

  // When showing empty-input Recent History, include a clean footer with "Clear all"
  if (!highlightQuery && items.every((i) => Boolean(i.historyValue))) {
    const footer = document.createElement('div');
    footer.className = 'suggestion-footer-row';
    const label = document.createElement('span');
    label.textContent = `RECENT (${state.searchHistory.length})`;
    const clearAllBtn = document.createElement('button');
    clearAllBtn.type = 'button';
    clearAllBtn.className = 'suggestion-clear-all-btn inline-flex items-center gap-1';
    clearAllBtn.innerHTML = `${MAC_ICONS.trash}<span>Clear history</span>`;
    clearAllBtn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      lastHistoryDeleteTs = Date.now();
    });
    clearAllBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      lastHistoryDeleteTs = Date.now();
      playUiClickSfx('close');
      clearAllSearchHistory();
      if (searchInput) searchInput.focus({ preventScroll: true });
    });
    footer.appendChild(label);
    footer.appendChild(clearAllBtn);
    fragment.appendChild(footer);
  }

  box.replaceChildren(fragment);
  box.classList.remove('hidden');
}

function deleteHistoryEntryFromDropdown(historyValue, highlightQuery) {
  const searchInput = document.getElementById('search-input');
  lastHistoryDeleteTs = Date.now();
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  predictionReqSeq += 1;
  playUiClickSfx('close');

  const targetLower = String(historyValue || '').trim().toLowerCase();
  removeSearchHistoryItem(historyValue);

  if (
    searchInput &&
    searchInput.value.trim().toLowerCase() === targetLower &&
    selectedIdx !== -1
  ) {
    searchInput.value = originalTypedQuery || '';
    syncSearchClearBtn();
  }

  // If empty query, backfill up to 6 recent items cleanly from remaining state.searchHistory
  if (!highlightQuery) {
    const refreshed = buildLocalImmediateSuggestions('');
    renderSuggestions(refreshed, '');
  } else {
    // Only strip matching history/prediction entries (never accidentally remove a Quicklink)
    const nextItems = currentSuggestions.filter(
      (cand) =>
        cand.url ||
        cand.runCommand ||
        cand.copyValue ||
        ((cand.historyValue || '').toLowerCase() !== targetLower &&
          (cand.value || '').toLowerCase() !== targetLower)
    );
    renderSuggestions(nextItems, highlightQuery);
  }

  if (searchInput) searchInput.focus({ preventScroll: true });
}

function highlightSuggestionRow(index) {
  const box = document.getElementById('search-suggestions');
  if (!box) return;
  box.querySelectorAll('.suggestion-row').forEach((row, i) => {
    const active = i === index;
    row.classList.toggle('is-highlighted', active);
    if (active) row.scrollIntoView({ block: 'nearest' });
  });
}

export function navigateTo(url, forceNewTab = false) {
  if (state.openInNewTab || forceNewTab) {
    window.open(url, '_blank', 'noopener,noreferrer');
  } else {
    window.location.href = url;
  }
}

function executeSuggestionItem(item, forceNewTab = false) {
  const searchInput = document.getElementById('search-input');
  if (!item) return;

  if (typeof item.runCommand === 'function') {
    item.runCommand();
    if (searchInput) searchInput.value = '';
    originalTypedQuery = '';
    syncSearchClearBtn();
    hideSearchSuggestions();
  } else if (item.copyValue) {
    if (searchInput) searchInput.value = item.copyValue;
    copyTextToClipboard(item.copyValue, searchInput);
    hideSearchSuggestions();
  } else if (item.fillPrefix) {
    if (searchInput) {
      searchInput.value = item.fillPrefix;
      originalTypedQuery = searchInput.value;
      searchInput.focus();
      searchInput.dispatchEvent(new Event('input'));
    }
  } else if (item.url) {
    if (item.quicklinkId && Array.isArray(state.quicklinks)) {
      const ql = state.quicklinks.find((q) => q.id === item.quicklinkId);
      if (ql) {
        ql.clicks = (Number(ql.clicks) || 0) + 1;
        ql.lastUsed = Date.now();
        saveState();
      }
    }
    navigateTo(item.url, forceNewTab);
  } else {
    runSearch(item.value, forceNewTab);
  }
}

export function runSearch(raw, forceNewTab = false) {
  const q = (raw || '').trim();
  if (!q) return;

  // Direct subreddit shortcut: r/subreddit
  const subMatch = q.match(/^\/?r\/([a-zA-Z0-9_]+)(?:\/(.*))?$/i);
  if (subMatch) {
    const subRest = subMatch[2] ? `/${subMatch[2]}` : '';
    navigateTo(`https://www.reddit.com/r/${subMatch[1]}${subRest}`, forceNewTab);
    return;
  }

  // !bang shortcuts
  const parts = q.split(/\s+/);
  const bangKey = parts[0].toLowerCase();
  if (BANG_SHORTCUTS[bangKey]) {
    const rest = parts.slice(1).join(' ');
    if (!rest) {
      navigateTo(new URL(BANG_SHORTCUTS[bangKey].url).origin, forceNewTab);
    } else {
      recordSearchHistory(q);
      navigateTo(BANG_SHORTCUTS[bangKey].url + encodeURIComponent(rest), forceNewTab);
    }
    return;
  }

  // Direct protocol / localhost / IP / domain detection
  if (/^(https?:\/\/)/i.test(q)) {
    navigateTo(q, forceNewTab);
    return;
  }
  if (/^(localhost(:\d+)?(\/.*)?|\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/.*)?)$/i.test(q)) {
    navigateTo(`http://${q}`, forceNewTab);
    return;
  }
  if (/^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,}(:\d+)?(\/.*)?$/.test(q) && !q.includes(' ')) {
    navigateTo(`https://${q}`, forceNewTab);
    return;
  }

  recordSearchHistory(q);
  const engine = SEARCH_ENGINES[state.searchEngine] || SEARCH_ENGINES.google;
  navigateTo(engine.url + encodeURIComponent(q), forceNewTab);
}

export function cycleSearchEngine(direction = 1) {
  const curIdx = ENGINE_ORDER.indexOf(state.searchEngine);
  const nextIdx = (curIdx + direction + ENGINE_ORDER.length) % ENGINE_ORDER.length;
  state.searchEngine = ENGINE_ORDER[nextIdx];
  saveState();
  applyPreferencesToDOM();
}

export function bindSearchEvents() {
  const searchInput = document.getElementById('search-input');
  const searchClearBtn = document.getElementById('search-clear-btn');
  const searchForm = document.getElementById('search-form');
  const engineBadge = document.getElementById('search-engine-badge');
  if (!searchInput || !searchForm) return;

  if (engineBadge) {
    engineBadge.addEventListener('click', () => cycleSearchEngine(1));
  }

  if (searchClearBtn) {
    searchClearBtn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    searchClearBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (debounceTimer) clearTimeout(debounceTimer);
      predictionReqSeq += 1;
      searchInput.value = '';
      originalTypedQuery = '';
      syncSearchClearBtn();
      hideSearchSuggestions();
      searchInput.focus({ preventScroll: true });
    });
  }

  const updateSearchSuggestions = ({ showEmptyHistory = false } = {}) => {
    if (debounceTimer) clearTimeout(debounceTimer);
    const reqId = ++predictionReqSeq;
    bringWindowToFront(document.getElementById('win-search'));
    syncSearchClearBtn();
    const q = searchInput.value.trim();
    originalTypedQuery = searchInput.value;

    if (!q) {
      updateGhostText('', '');
      if (showEmptyHistory) {
        const recentList = buildLocalImmediateSuggestions('');
        renderSuggestions(recentList, '');
      } else {
        hideSearchSuggestions();
      }
      return;
    }

    const immediateList = buildLocalImmediateSuggestions(q);
    const cacheKey = q.toLowerCase();

    if (suggestionCache.has(cacheKey) && !q.startsWith('!')) {
      const cachedRemote = suggestionCache.get(cacheKey);
      renderSuggestions(mergeLocalAndRemoteSuggestions(immediateList, cachedRemote, q), q);
      return;
    }

    let fallbackRemote = [];
    if (!q.startsWith('!') && cacheKey.length >= 2) {
      for (let len = cacheKey.length - 1; len >= 1; len--) {
        const subKey = cacheKey.slice(0, len);
        if (suggestionCache.has(subKey)) {
          fallbackRemote = suggestionCache
            .get(subKey)
            .filter((r) => r.text.toLowerCase().startsWith(cacheKey));
          if (fallbackRemote.length) break;
        }
      }
    }

    renderSuggestions(mergeLocalAndRemoteSuggestions(immediateList, fallbackRemote, q), q);

    if (q.length >= 1 && !q.startsWith('!') && tryEvaluateMathOrUnit(q) === null) {
      debounceTimer = setTimeout(async () => {
        const remote = await fetchPredictions(q);
        if (reqId !== predictionReqSeq || searchInput.value.trim() !== q || selectedIdx !== -1) return;
        const freshImmediateList = buildLocalImmediateSuggestions(q);
        renderSuggestions(mergeLocalAndRemoteSuggestions(freshImmediateList, remote, q), q);
      }, 150);
    }
  };

  searchInput.addEventListener('input', () => {
    // Backspacing to empty hides dropdown cleanly rather than popping history unexpectedly
    updateSearchSuggestions({ showEmptyHistory: false });
  });

  searchInput.addEventListener('focus', () => {
    bringWindowToFront(document.getElementById('win-search'));
    syncSearchClearBtn();
    if (searchInput.value.trim().length > 0) {
      updateSearchSuggestions({ showEmptyHistory: false });
    }
  });

  searchInput.addEventListener('click', () => {
    if (!isSuggestionsOpen()) {
      updateSearchSuggestions({ showEmptyHistory: true });
    }
  });

  searchInput.addEventListener('keydown', (e) => {
    const box = document.getElementById('search-suggestions');
    const isHidden = !box || box.classList.contains('hidden');

    // Keyboard Shift+Delete (or Delete when a history row is highlighted) deletes selected history item
    if (
      (e.key === 'Delete' || (e.shiftKey && e.key === 'Backspace')) &&
      !isHidden &&
      selectedIdx >= 0 &&
      currentSuggestions[selectedIdx]?.historyValue
    ) {
      e.preventDefault();
      deleteHistoryEntryFromDropdown(currentSuggestions[selectedIdx].historyValue, originalTypedQuery.trim());
      return;
    }

    // Pressing ArrowDown on focused empty search bar opens recent search history
    if (e.key === 'ArrowDown' && isHidden && !searchInput.value.trim()) {
      const recentList = buildLocalImmediateSuggestions('');
      if (recentList.length > 0) {
        e.preventDefault();
        renderSuggestions(recentList, '');
        selectedIdx = 0;
        highlightSuggestionRow(0);
        searchInput.value = recentList[0].value;
        syncSearchClearBtn();
      }
      return;
    }

    // Tab or Right Arrow at end of input accepts inline ghost completion
    if (
      (e.key === 'Tab' || (e.key === 'ArrowRight' && searchInput.selectionStart === searchInput.value.length)) &&
      !e.altKey &&
      !e.ctrlKey &&
      !e.metaKey
    ) {
      if (e.key === 'ArrowRight' && currentGhostCompletion && selectedIdx === -1) {
        e.preventDefault();
        searchInput.value = currentGhostCompletion;
        originalTypedQuery = searchInput.value;
        updateGhostText('', '');
        syncSearchClearBtn();
        updateSearchSuggestions({ showEmptyHistory: false });
        return;
      }

      if (e.key === 'Tab' && !isHidden && currentSuggestions.length > 0) {
        e.preventDefault();
        if (selectedIdx === -1 && currentGhostCompletion && !e.shiftKey) {
          searchInput.value = currentGhostCompletion;
          originalTypedQuery = searchInput.value;
          updateGhostText('', '');
          syncSearchClearBtn();
          updateSearchSuggestions({ showEmptyHistory: false });
          return;
        }
        if (selectedIdx === -1) {
          originalTypedQuery = searchInput.value;
          selectedIdx = e.shiftKey ? currentSuggestions.length - 1 : 0;
        } else {
          selectedIdx = (selectedIdx + (e.shiftKey ? -1 : 1) + currentSuggestions.length) % currentSuggestions.length;
        }
        highlightSuggestionRow(selectedIdx);
        const chosen = currentSuggestions[selectedIdx];
        if (chosen) {
          const fillText = chosen.fillPrefix || chosen.copyValue || chosen.value || '';
          if (fillText) {
            updateGhostText('', '');
            searchInput.value = fillText;
            syncSearchClearBtn();
          }
        }
        return;
      }
    }

    // Alt+Enter or Ctrl/Cmd+Enter opens in new tab
    if (e.key === 'Enter' && (e.altKey || e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      const chosen = !isHidden && selectedIdx >= 0 ? currentSuggestions[selectedIdx] : null;
      if (chosen?.url) {
        navigateTo(chosen.url, true);
      } else {
        runSearch(searchInput.value, true);
      }
      return;
    }

    if (isHidden || !currentSuggestions.length) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (selectedIdx === -1) originalTypedQuery = searchInput.value;
      selectedIdx += 1;
      if (selectedIdx >= currentSuggestions.length) {
        selectedIdx = -1;
        highlightSuggestionRow(-1);
        searchInput.value = originalTypedQuery;
        syncSearchClearBtn();
        return;
      }
      highlightSuggestionRow(selectedIdx);
      const cur = currentSuggestions[selectedIdx];
      if (!cur.copyValue && !cur.url && !cur.runCommand) {
        updateGhostText('', '');
        searchInput.value = cur.value;
        syncSearchClearBtn();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (selectedIdx === -1) {
        originalTypedQuery = searchInput.value;
        selectedIdx = currentSuggestions.length - 1;
      } else {
        selectedIdx -= 1;
      }
      if (selectedIdx === -1) {
        highlightSuggestionRow(-1);
        searchInput.value = originalTypedQuery;
        syncSearchClearBtn();
        return;
      }
      highlightSuggestionRow(selectedIdx);
      const cur = currentSuggestions[selectedIdx];
      if (!cur.copyValue && !cur.url && !cur.runCommand) {
        updateGhostText('', '');
        searchInput.value = cur.value;
        syncSearchClearBtn();
      }
    }
  });

  searchForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const open = isSuggestionsOpen();
    const chosen =
      open && selectedIdx >= 0
        ? currentSuggestions[selectedIdx]
        : open && (currentSuggestions[0]?.runCommand || currentSuggestions[0]?.copyValue)
        ? currentSuggestions[0]
        : null;

    if (chosen) {
      executeSuggestionItem(chosen, false);
      return;
    }

    // Even if suggestions were closed, still evaluate explicit direct commands or run search cleanly
    const directCmds = buildSmartOmnibarCommands(searchInput.value);
    if (directCmds.length > 0 && searchInput.value.trim().startsWith('>')) {
      executeSuggestionItem(directCmds[0], false);
      return;
    }

    runSearch(searchInput.value, false);
  });
}
