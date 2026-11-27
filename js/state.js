/* ==========================================================================
   STATE MANAGEMENT, PERSISTENCE & SHARED UTILITIES
   Strictly isolated to win87_firefox_startpage_v2 & win87_permanent_vault_v1
   ========================================================================== */

import {
  STORAGE_KEY,
  VAULT_BACKUP_KEY,
  VALID_FONTS,
  SEARCH_ENGINES,
  DEFAULT_WINDOW_LAYOUT,
  DEFAULT_STATE,
  LEGACY_STATION_MAP
} from './constants.js';
import { MAC_ICONS } from './icons.js';

let deferredSaveTimer = null;
const hostCache = new Map();

export function formatDateKey(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function normalizeUrl(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  // Reject executable or non-navigable schemes cleanly
  const compactScheme = trimmed.replace(/[\u0000-\u001F\s]+/g, '').toLowerCase();
  if (/^(?:javascript|vbscript|data):/.test(compactScheme)) return '';
  if (/^(?:https?|mailto|about):/i.test(trimmed)) return trimmed;
  if (/^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(trimmed)) {
    return /^(?:https?|moz-extension|chrome):\/\//i.test(trimmed) ? trimmed : '';
  }
  return `https://${trimmed}`;
}

export function getCachedHostname(rawUrl) {
  if (!rawUrl) return '';
  if (hostCache.has(rawUrl)) return hostCache.get(rawUrl);
  try {
    const host = new URL(normalizeUrl(rawUrl)).hostname.replace(/^www\./i, '').toLowerCase();
    if (hostCache.size > 400) hostCache.clear();
    hostCache.set(rawUrl, host);
    return host;
  } catch {
    return '';
  }
}

export function deriveDomainTitle(rawUrl) {
  const host = getCachedHostname(rawUrl);
  if (!host) return '';
  const base = host.split('.')[0] || host;
  return base.charAt(0).toUpperCase() + base.slice(1);
}

export function extractYouTubeId(input) {
  const str = String(input || '').trim();
  if (!str) return null;
  if (LEGACY_STATION_MAP[str]) return LEGACY_STATION_MAP[str];
  if (/^[a-zA-Z0-9_-]{11}$/.test(str)) return str;
  const m = str.match(/(?:v=|youtu\.be\/|embed\/|shorts\/|live\/)([a-zA-Z0-9_-]{11})/);
  return m ? m[1] : null;
}

export async function copyTextToClipboard(text, fallbackInputEl = null) {
  const str = String(text ?? '');
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(str);
      return true;
    }
  } catch {}
  try {
    if (fallbackInputEl) {
      fallbackInputEl.select();
      document.execCommand('copy');
      return true;
    }
    const ta = document.createElement('textarea');
    ta.value = str;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    return true;
  } catch {
    return false;
  }
}

export function normalizeStickyNotes(notes) {
  if (!Array.isArray(notes) || notes.length === 0) {
    return JSON.parse(JSON.stringify(DEFAULT_STATE.stickyNotes));
  }
  return notes.map((n, idx) => ({
    id: n.id || 'sticky_' + (Date.now() + idx),
    text: typeof n.text === 'string' ? n.text : '',
    left: Number.isFinite(n.left) ? n.left : 24 + ((idx * 48) % 240),
    top: Number.isFinite(n.top) ? n.top : 384 + ((idx * 24) % 144),
    zIndex: Number.isFinite(n.zIndex) ? n.zIndex : 21 + idx
  }));
}

export function normalizeWorkspaceZIndices(windowPositions, stickyNotes) {
  const entries = [];
  Object.entries(windowPositions || {}).forEach(([id, pos]) => {
    if (!id.startsWith('popup-') && pos && typeof pos === 'object') {
      entries.push({ type: 'win', ref: pos, z: Number(pos.zIndex) || 20 });
    }
  });
  (stickyNotes || []).forEach((note) => {
    if (note && typeof note === 'object') {
      entries.push({ type: 'sticky', ref: note, z: Number(note.zIndex) || 21 });
    }
  });
  entries.sort((a, b) => a.z - b.z);
  entries.forEach((entry, idx) => {
    entry.ref.zIndex = 15 + idx;
  });
}

export function normalizeGroups(groups, quicklinks) {
  const list = [];
  if (Array.isArray(groups)) {
    groups.forEach((g) => {
      const clean = String(g || '').trim();
      if (clean && !list.some((x) => x.toLowerCase() === clean.toLowerCase())) {
        list.push(clean);
      }
    });
  }
  if (Array.isArray(quicklinks)) {
    quicklinks.forEach((item) => {
      const cat = String(item.category || '').trim();
      if (cat && !list.some((x) => x.toLowerCase() === cat.toLowerCase())) {
        list.push(cat);
      }
    });
  }
  return list;
}

function hasUserContent(obj) {
  if (!obj || typeof obj !== 'object') return false;
  const hasLinks = Array.isArray(obj.quicklinks) && obj.quicklinks.length > 0;
  const hasCal =
    (obj.calendarMarkers && Object.keys(obj.calendarMarkers).length > 0) ||
    (obj.calendarHighlights && Object.keys(obj.calendarHighlights).length > 0);
  const hasNotes =
    Array.isArray(obj.stickyNotes) &&
    obj.stickyNotes.some((n) => n && typeof n.text === 'string' && n.text.trim().length > 0);
  return hasLinks || hasCal || hasNotes;
}

function findBestStoredRawJSON() {
  const parseSafe = (rawStr) => {
    if (!rawStr || typeof rawStr !== 'string') return null;
    try {
      const p = JSON.parse(rawStr);
      return p && typeof p === 'object' ? p : null;
    } catch {
      return null;
    }
  };

  try {
    const primary = parseSafe(localStorage.getItem(STORAGE_KEY));
    const vault = parseSafe(localStorage.getItem(VAULT_BACKUP_KEY));
    if (primary && hasUserContent(primary)) return primary;
    if (vault && hasUserContent(vault)) return vault;
    if (primary) return primary;
  } catch {}

  try {
    const bakedEl = document.getElementById('win87-baked-state');
    if (bakedEl && bakedEl.textContent && bakedEl.textContent.trim()) {
      const baked = parseSafe(bakedEl.textContent.trim());
      if (baked) return baked;
    }
  } catch {}

  return null;
}

export function hydrateParsedState(parsed) {
  if (!parsed || typeof parsed !== 'object') {
    return JSON.parse(JSON.stringify(DEFAULT_STATE));
  }
  const quicklinks = Array.isArray(parsed.quicklinks) ? parsed.quicklinks : [];
  const stickyNotes = normalizeStickyNotes(parsed.stickyNotes);
  const windowPositions = {
    ...JSON.parse(JSON.stringify(DEFAULT_WINDOW_LAYOUT)),
    ...(parsed.windowPositions || {})
  };
  normalizeWorkspaceZIndices(windowPositions, stickyNotes);
  const hasExplicitGroupsArray = Array.isArray(parsed.groups);

  // Deduplicate search history cleanly on load
  const seenHist = new Set();
  const cleanHistory = [];
  if (Array.isArray(parsed.searchHistory)) {
    parsed.searchHistory.forEach((raw) => {
      if (typeof raw !== 'string') return;
      const clean = raw.trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (seenHist.has(key)) return;
      seenHist.add(key);
      cleanHistory.push(clean);
    });
  }

  return {
    ...JSON.parse(JSON.stringify(DEFAULT_STATE)),
    ...parsed,
    snapToGrid: true,
    groups: hasExplicitGroupsArray
      ? normalizeGroups(parsed.groups, quicklinks)
      : DEFAULT_STATE.groups.slice(),
    quicklinksSize: {
      ...DEFAULT_STATE.quicklinksSize,
      ...(parsed.quicklinksSize || {})
    },
    groupColors:
      parsed.groupColors && typeof parsed.groupColors === 'object' ? parsed.groupColors : {},
    collapsedGroups:
      parsed.collapsedGroups && typeof parsed.collapsedGroups === 'object'
        ? parsed.collapsedGroups
        : {},
    shadedWindows:
      parsed.shadedWindows && typeof parsed.shadedWindows === 'object' ? parsed.shadedWindows : {},
    quicklinks,
    searchHistory: cleanHistory.slice(0, 30),
    weather: {
      ...DEFAULT_STATE.weather,
      ...(parsed.weather || {})
    },
    stickyNotes,
    calendarMarkers:
      parsed.calendarMarkers && typeof parsed.calendarMarkers === 'object'
        ? parsed.calendarMarkers
        : {},
    calendarHighlights:
      parsed.calendarHighlights && typeof parsed.calendarHighlights === 'object'
        ? parsed.calendarHighlights
        : {},
    visibleWindows: {
      ...DEFAULT_STATE.visibleWindows,
      ...(parsed.visibleWindows || {})
    },
    windowPositions
  };
}

export function loadState() {
  try {
    const parsed = findBestStoredRawJSON();
    if (!parsed) return JSON.parse(JSON.stringify(DEFAULT_STATE));
    return hydrateParsedState(parsed);
  } catch {
    return JSON.parse(JSON.stringify(DEFAULT_STATE));
  }
}

export let state = loadState();

export function replaceState(nextState) {
  state = hydrateParsedState(nextState);
  return state;
}

export function saveState() {
  try {
    state.groups = normalizeGroups(state.groups, state.quicklinks);
    state._savedAt = Date.now();
    const serialized = JSON.stringify(state);
    localStorage.setItem(STORAGE_KEY, serialized);
    localStorage.setItem(VAULT_BACKUP_KEY, serialized);
  } catch {}
}

export function saveStateDebounced() {
  if (deferredSaveTimer) clearTimeout(deferredSaveTimer);
  deferredSaveTimer = setTimeout(() => {
    deferredSaveTimer = null;
    saveState();
  }, 180);
}

export function getEffectiveTheme() {
  const baseTheme = state.theme || 'classic';
  if (state.tealDimmed) {
    if (baseTheme === 'classic') return 'classic-dark';
    if (baseTheme === 'warm-putty') return 'warm-putty-dark';
    if (baseTheme === 'mono-bw') return 'mono-bw-dark';
  }
  return baseTheme;
}

export function snapToGridVal(val) {
  const step = Number(state.gridSize) || 24;
  return Math.round(val / step) * step;
}

export function snapFloorToGridVal(val) {
  const step = Number(state.gridSize) || 24;
  return Math.floor(val / step) * step;
}

export function applyPreferencesToDOM() {
  const baseTheme = state.theme || 'classic';
  const effectiveTheme = getEffectiveTheme();
  if (effectiveTheme === 'classic') {
    document.documentElement.removeAttribute('data-theme');
  } else {
    document.documentElement.setAttribute('data-theme', effectiveTheme);
  }

  const dimmerBtn = document.getElementById('theme-dimmer-btn');
  const dimmerLabel = document.getElementById('theme-dimmer-label');
  if (dimmerBtn && dimmerLabel) {
    const supportsDimmer =
      baseTheme === 'classic' || baseTheme === 'warm-putty' || baseTheme === 'mono-bw';
    dimmerBtn.classList.toggle('hidden', !supportsDimmer);
    const isDim = supportsDimmer && !!state.tealDimmed;
    dimmerBtn.classList.toggle('win80-btn-primary', isDim);
    dimmerLabel.innerHTML = isDim
      ? `${MAC_ICONS.moonMini}<span>Dim</span>`
      : `${MAC_ICONS.sunMini}<span>Light</span>`;
  }

  if (state.fontStyle === 'courier-bios') {
    state.fontStyle = 'pixelify';
  }
  const chosenFont = VALID_FONTS.includes(state.fontStyle) ? state.fontStyle : 'dos-vga';
  document.documentElement.setAttribute('data-font', chosenFont);

  state.snapToGrid = true;
  const step = Number(state.gridSize) || 24;
  document.documentElement.style.setProperty('--grid-size', `${step}px`);

  const canvas = document.getElementById('desktop-canvas');
  if (canvas) {
    canvas.classList.add('snap-grid-overlay');
  }

  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.value = val;
  };
  const setChecked = (id, checked) => {
    const el = document.getElementById(id);
    if (el) el.checked = !!checked;
  };

  setVal('quick-theme-select', state.theme);
  setVal('quick-font-select', chosenFont);
  setVal('quick-engine-select', state.searchEngine);
  setVal('quick-clockface-select', state.clockFace || 'digital');
  setChecked('toggle-24h', state.clock24h);
  setChecked('toggle-newtab', state.openInNewTab);
  setChecked('toggle-favicons', state.showFavicons);
  setChecked('toggle-slash-search', state.slashFocusSearch !== false);
  setChecked('toggle-pc-sfx', state.pcSpeakerSfx);

  if (state.ytChimeId) setVal('yt-chime-select', state.ytChimeId);

  const ytAmbSel = document.getElementById('yt-ambient-select');
  if (ytAmbSel) {
    const mappedId = extractYouTubeId(state.ytAmbientId) || '-3hvY-f9iHM';
    state.ytAmbientId = mappedId;
    if (Array.from(ytAmbSel.options).some((o) => o.value === mappedId)) {
      ytAmbSel.value = mappedId;
    }
  }

  const vol = Number.isFinite(Number(state.radioVolume)) ? Number(state.radioVolume) : 75;
  setVal('radio-volume-slider', String(Math.max(0, Math.min(100, Math.round(vol)))));
  setVal('weather-city-input', state.weather?.city || '');
  setVal('weather-unit-select', state.weather?.unit || 'fahrenheit');

  Object.entries(state.visibleWindows || {}).forEach(([winId, isVisible]) => {
    if (winId === 'win-sticky') {
      const stickyContainer = document.getElementById('stickies-container');
      if (stickyContainer) stickyContainer.classList.toggle('hidden', !isVisible);
    } else {
      const el = document.getElementById(winId);
      if (el) el.classList.toggle('hidden', !isVisible);
    }
    const btn = document.querySelector(`[data-toggle-win="${winId}"]`);
    if (btn) btn.classList.toggle('win80-btn-primary', !!isVisible);
  });

  document.querySelectorAll('.workspace-window').forEach((winEl) => {
    if (winEl.id) {
      winEl.classList.toggle('is-shaded', !!(state.shadedWindows && state.shadedWindows[winEl.id]));
    }
  });

  // Apply Quicklinks Compact Mode & Saved Window Width/Height
  const qlWin = document.getElementById('win-quicklinks');
  const qlBody = document.getElementById('quicklinks-body');
  const compactBtn = document.getElementById('toggle-compact-links-btn');
  if (qlWin && state.quicklinksSize) {
    const rawW = Math.max(288, Number(state.quicklinksSize.width) || 624);
    const w = snapToGridVal(rawW);
    qlWin.style.width = `${w}px`;

    if (Number.isFinite(Number(state.quicklinksSize.height)) && Number(state.quicklinksSize.height) >= 120) {
      const h = snapToGridVal(Math.max(120, Number(state.quicklinksSize.height)));
      qlWin.style.height = `${h}px`;
      qlWin.style.setProperty('--ql-max-h', 'none');
    } else {
      const mh = snapToGridVal(Math.max(120, Number(state.quicklinksSize.maxHeight) || 456));
      qlWin.style.setProperty('--ql-max-h', `${mh}px`);
    }
  }
  if (qlBody) {
    qlBody.classList.toggle('quicklinks-compact', !!state.compactQuicklinks);
  }
  if (compactBtn) {
    compactBtn.classList.toggle('is-active', !!state.compactQuicklinks);
    compactBtn.textContent = 'Compact';
  }

  const engine = SEARCH_ENGINES[state.searchEngine] || SEARCH_ENGINES.google;
  const engineBadge = document.getElementById('search-engine-badge');
  if (engineBadge) engineBadge.textContent = engine.code;
  const searchInput = document.getElementById('search-input');
  if (searchInput) {
    const slashHint = state.slashFocusSearch !== false ? ' or press [/]' : '';
    searchInput.placeholder = `Search ${engine.name} or type a URL${slashHint}...`;
  }
}
