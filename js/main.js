/* ==========================================================================
   MAIN ENTRY POINT — STARTPAGE INITIALIZATION, SETTINGS, GLOBAL SHORTCUTS,
   AND BULLETPROOF FIREFOX / NEW-TAB SEARCH FOCUS MANAGEMENT
   ========================================================================== */

import { STORAGE_KEY, DEFAULT_WINDOW_LAYOUT, DEFAULT_STATE } from './constants.js';
import {
  state,
  replaceState,
  loadState,
  saveState,
  applyPreferencesToDOM,
  extractYouTubeId
} from './state.js';
import {
  playUiClickSfx,
  playUiChirpSfx,
  playTimerDoneChime,
  setRadioVolume,
  playSelectedRadioStation,
  toggleYouTubeAmbient,
  resumeRadioIfBlocked
} from './audio.js';
import {
  getActiveWindowEl,
  clearMultiSelection,
  bringWindowToFront,
  getNextTopZIndex,
  restoreWindowPositions,
  syncClockWindowSizeAndReflow,
  syncWindowHeightToGrid,
  syncAllWindowsToGrid,
  restoreLayoutForCurrentViewport,
  cancelWindowSettle,
  triggerWindowOpenAnimation,
  initDraggableWindows,
  initDesktopMarquee
} from './windows.js';
import { MAC_ICONS } from './icons.js';
import { updateClock, cycleClockFace, resetClockRenderCache } from './clock.js';
import {
  setSearchActionHooks,
  focusSearchInput,
  hideSearchSuggestions,
  handleSearchEscape,
  getLastHistoryDeleteTs,
  bindSearchEvents
} from './search.js';
import {
  setQuicklinksHooks,
  isDraggingQuicklinkOrGroup,
  renderQuicklinks,
  downloadBakedStandaloneHtml,
  quickAddUrlToStartpage,
  bindQuicklinksEvents
} from './quicklinks.js';
import { fetchWeather, bindWeatherEvents } from './weather.js';
import {
  renderCalendar,
  addCalendarEventFromOmnibar,
  jumpCalendarToToday,
  bindCalendarEvents
} from './calendar.js';
import {
  handleCalcInput,
  renderTimerUI,
  startTimerFromOmnibar,
  appendStickyNoteFromOmnibar,
  renderStickyNotes,
  bindToolsEvents
} from './tools.js';
import {
  isScreensaverActive,
  startScreensaver,
  stopScreensaver,
  bindScreensaverEvents
} from './screensaver.js';

let resizeClampTimer = null;
let userInteractedWithPage = false;

function isEditableElement(el) {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable) return true;
  if (tag === 'INPUT' && !el.readOnly && !el.disabled) {
    const t = (el.type || 'text').toLowerCase();
    return !['button', 'checkbox', 'radio', 'submit', 'reset', 'file', 'range'].includes(t);
  }
  return false;
}

function arePopupsOrSettingsOpen() {
  const linkOpen = !document.getElementById('popup-link-editor')?.classList.contains('hidden');
  const backupOpen = !document.getElementById('popup-backup')?.classList.contains('hidden');
  const settingsOpen = !document.getElementById('settings-dropdown-panel')?.classList.contains('hidden');
  return linkOpen || backupOpen || settingsOpen;
}

function tryInitialSearchFocus() {
  if (userInteractedWithPage || arePopupsOrSettingsOpen()) return;
  if (isEditableElement(document.activeElement) && document.activeElement.id !== 'search-input') return;
  focusSearchInput({ select: false, preventScroll: true });
}

function bindGlobalAndSettingsEvents() {
  const settingsBtn = document.getElementById('settings-dropdown-btn');
  const settingsPanel = document.getElementById('settings-dropdown-panel');

  // Track deliberate pointer interaction so delayed window.focus never steals user's click
  document.addEventListener(
    'pointerdown',
    (e) => {
      userInteractedWithPage = true;
      resumeRadioIfBlocked();

      if (!state.pcSpeakerSfx) return;
      if (e.button !== undefined && e.button !== 0) return;
      const btn = e.target.closest(
        '.win80-btn, .win80-bar-btn, .win80-icon-btn, .win80-close-btn, .sticky-note-btn, .group-filter-tab, .cal-cell, .quicklink-tile, .mac-menubar-item, .mac-menubar-tray-btn'
      );
      if (!btn) return;
      if (btn.closest('#calc-keypad, #timer-mode-badge, #timer-start-btn, #timer-reset-btn, #timer-custom-form')) return;
      if (btn.classList.contains('win80-close-btn')) {
        playUiClickSfx('close');
      } else {
        playUiClickSfx('click');
      }
    },
    { passive: true }
  );

  // Global Keyboard Shortcuts & Bulletproof Instinctive Type-to-Search
  document.addEventListener('keydown', (e) => {
    resumeRadioIfBlocked();

    if (isScreensaverActive()) {
      e.preventDefault();
      stopScreensaver();
      return;
    }

    if (e.altKey && e.key.toLowerCase() === 's') {
      e.preventDefault();
      startScreensaver();
      return;
    }

    const activeEl = document.activeElement;
    const editableFocused = isEditableElement(activeEl);

    if (e.key === 'Escape') {
      if (handleSearchEscape()) {
        e.preventDefault();
        return;
      }
      settingsPanel?.classList.add('hidden');
      settingsBtn?.classList.remove('is-open');
      hideSearchSuggestions();
      document.getElementById('popup-link-editor')?.classList.add('hidden');
      document.getElementById('popup-backup')?.classList.add('hidden');
      clearMultiSelection();
      if (editableFocused && activeEl) activeEl.blur();
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      focusSearchInput({ select: true });
      return;
    }

    // Never hijack typing if the user is inside an editable input/textarea/select or IME composition
    if (e.isComposing || editableFocused) return;
    if (arePopupsOrSettingsOpen()) return;

    // If Calculator is the active window, route calculator keys to Calculator
    const activeWin = getActiveWindowEl();
    if (activeWin && activeWin.id === 'win-calc') {
      if (/^[0-9.+\-*/]$/.test(e.key)) {
        e.preventDefault();
        handleCalcInput(e.key);
        return;
      }
      if (e.key === 'Enter' || e.key === '=') {
        e.preventDefault();
        handleCalcInput('=');
        return;
      }
      if (e.key === 'Backspace') {
        e.preventDefault();
        handleCalcInput('BACK');
        return;
      }
      if (e.key.toLowerCase() === 'c') {
        e.preventDefault();
        handleCalcInput('C');
        return;
      }
    }

    const searchInputEl = document.getElementById('search-input');
    if (!searchInputEl) return;

    if (e.key === '/' && state.slashFocusSearch !== false && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      focusSearchInput({ select: true });
      return;
    }

    // Do not steal Space when activating a focused button/link/checkbox/slider or on an empty search bar
    if (e.key === ' ') {
      const interactiveFocused =
        activeEl && ['BUTTON', 'A', 'INPUT', 'SUMMARY'].includes(activeEl.tagName);
      if (interactiveFocused || !searchInputEl.value) return;
    }

    // Instinctive type-to-search: any printable character focuses the search bar & appends cleanly
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      focusSearchInput({ select: false });
      const start = searchInputEl.selectionStart ?? searchInputEl.value.length;
      const end = searchInputEl.selectionEnd ?? searchInputEl.value.length;
      searchInputEl.value = searchInputEl.value.slice(0, start) + e.key + searchInputEl.value.slice(end);
      const nextPos = start + e.key.length;
      searchInputEl.setSelectionRange(nextPos, nextPos);
      searchInputEl.dispatchEvent(new Event('input'));
    } else if (e.key === 'Backspace' && searchInputEl.value.length > 0 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      focusSearchInput({ select: false });
      searchInputEl.value = searchInputEl.value.slice(0, -1);
      searchInputEl.setSelectionRange(searchInputEl.value.length, searchInputEl.value.length);
      searchInputEl.dispatchEvent(new Event('input'));
    }
  });

  // Cross-tab synchronization
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY && e.newValue) {
      replaceState(loadState());
      applyPreferencesToDOM();
      restoreWindowPositions();
      renderQuicklinks();
      renderCalendar();
      renderStickyNotes();
      renderTimerUI();
      resetClockRenderCache();
      syncAllWindowsToGrid();
      updateClock();
      fetchWeather(false);
    }
  });

  // Settings pull-down toggle & outside-click dismissal
  settingsBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const isNowHidden = settingsPanel.classList.toggle('hidden');
    settingsBtn.classList.toggle('is-open', !isNowHidden);
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('#settings-menu-container')) {
      settingsPanel?.classList.add('hidden');
      settingsBtn?.classList.remove('is-open');
    }
    if (!e.target.closest('#search-form') && Date.now() - getLastHistoryDeleteTs() >= 300) {
      hideSearchSuggestions();
    }
  });

  // Appearance, Font, Search Engine & Clock Face Preferences
  document.getElementById('quick-theme-select')?.addEventListener('change', (e) => {
    state.theme = e.target.value;
    saveState();
    applyPreferencesToDOM();
    updateClock();
  });

  document.getElementById('theme-dimmer-btn')?.addEventListener('click', () => {
    const baseTheme = state.theme || 'classic';
    if (baseTheme !== 'classic' && baseTheme !== 'warm-putty' && baseTheme !== 'mono-bw') return;
    state.tealDimmed = !state.tealDimmed;
    playUiChirpSfx(!state.tealDimmed);
    saveState();
    applyPreferencesToDOM();
    updateClock();
  });

  document.getElementById('quick-font-select')?.addEventListener('change', (e) => {
    state.fontStyle = e.target.value;
    saveState();
    applyPreferencesToDOM();
  });

  document.getElementById('quick-engine-select')?.addEventListener('change', (e) => {
    state.searchEngine = e.target.value;
    saveState();
    applyPreferencesToDOM();
  });

  document.getElementById('quick-clockface-select')?.addEventListener('change', (e) => {
    state.clockFace = e.target.value;
    resetClockRenderCache();
    syncClockWindowSizeAndReflow(true);
    saveState();
    updateClock();
  });

  document.getElementById('clock-face-badge')?.addEventListener('click', () => cycleClockFace(1));
  document.getElementById('win-clock')?.addEventListener('win-unshaded', () => updateClock());

  const toggleClockFormat = () => {
    state.clock24h = !state.clock24h;
    const chk = document.getElementById('toggle-24h');
    if (chk) chk.checked = state.clock24h;
    saveState();
    updateClock();
  };

  document.getElementById('toggle-24h')?.addEventListener('change', (e) => {
    state.clock24h = e.target.checked;
    saveState();
    updateClock();
  });

  document.getElementById('clock-time-toggle-btn')?.addEventListener('click', toggleClockFormat);
  document.getElementById('clock-flip-toggle-btn')?.addEventListener('click', toggleClockFormat);
  document.getElementById('clock-mac-canvas')?.addEventListener('click', toggleClockFormat);
  document.getElementById('clock-date')?.addEventListener('click', jumpCalendarToToday);

  document.getElementById('toggle-newtab')?.addEventListener('change', (e) => {
    state.openInNewTab = e.target.checked;
    saveState();
    renderQuicklinks();
  });

  document.getElementById('toggle-favicons')?.addEventListener('change', (e) => {
    state.showFavicons = e.target.checked;
    saveState();
    renderQuicklinks();
  });

  document.getElementById('toggle-slash-search')?.addEventListener('change', (e) => {
    state.slashFocusSearch = e.target.checked;
    saveState();
    applyPreferencesToDOM();
  });

  document.getElementById('toggle-pc-sfx')?.addEventListener('change', (e) => {
    state.pcSpeakerSfx = e.target.checked;
    if (state.pcSpeakerSfx) playUiClickSfx('click');
    saveState();
  });

  // Sound & Radio Controls
  document.getElementById('yt-chime-select')?.addEventListener('change', (e) => {
    state.ytChimeId = e.target.value;
    saveState();
    playTimerDoneChime();
  });

  document.getElementById('yt-ambient-select')?.addEventListener('change', (e) => {
    state.ytAmbientId = e.target.value;
    playSelectedRadioStation(state.ytAmbientId);
  });

  const ytCustomPlayBtn = document.getElementById('yt-custom-play-btn');
  const ytCustomUrlInput = document.getElementById('yt-custom-url-input');
  if (ytCustomPlayBtn && ytCustomUrlInput) {
    const triggerCustomYtPlay = () => {
      const vid = extractYouTubeId(ytCustomUrlInput.value);
      if (!vid) {
        ytCustomUrlInput.style.borderColor = 'var(--danger-bg)';
        setTimeout(() => { ytCustomUrlInput.style.borderColor = ''; }, 700);
        return;
      }
      playSelectedRadioStation(vid);
      ytCustomUrlInput.value = '';
    };
    ytCustomPlayBtn.addEventListener('click', triggerCustomYtPlay);
    ytCustomUrlInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        triggerCustomYtPlay();
      }
    });
  }

  document.getElementById('yt-ambient-toggle-btn')?.addEventListener('click', () => {
    toggleYouTubeAmbient();
  });

  document.getElementById('radio-volume-slider')?.addEventListener('input', (e) => {
    setRadioVolume(e.target.value);
  });

  // Desktop Paste & Drag-Drop URL Quick-Add
  document.addEventListener('paste', (e) => {
    if (isEditableElement(document.activeElement)) return;
    const pasted = e.clipboardData ? e.clipboardData.getData('text/plain') : '';
    if (quickAddUrlToStartpage(pasted)) e.preventDefault();
  });

  const desktopCanvas = document.getElementById('desktop-canvas');
  desktopCanvas?.addEventListener('dragover', (e) => {
    if (isDraggingQuicklinkOrGroup()) return;
    if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('text/uri-list')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  });
  desktopCanvas?.addEventListener('drop', (e) => {
    if (isDraggingQuicklinkOrGroup()) return;
    const uri = e.dataTransfer
      ? e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain')
      : '';
    if (uri && quickAddUrlToStartpage(uri.split('\n')[0])) e.preventDefault();
  });

  // Topbar Window Visibility Toggles & Window Close Buttons
  const toggleWindowVisibility = (winId, forceState) => {
    if (!state.visibleWindows) state.visibleWindows = {};
    const next = typeof forceState === 'boolean' ? forceState : !state.visibleWindows[winId];
    state.visibleWindows[winId] = next;
    applyPreferencesToDOM();

    if (winId === 'win-sticky' && next) {
      if (!state.stickyNotes || state.stickyNotes.length === 0) {
        const firstId = 'sticky_' + Date.now();
        state.stickyNotes = [
          { id: firstId, text: '', left: 24, top: 408, zIndex: getNextTopZIndex() }
        ];
        renderStickyNotes(firstId, firstId);
      } else {
        state.stickyNotes.forEach((n) => { n.zIndex = getNextTopZIndex(); });
        const lastNote = state.stickyNotes[state.stickyNotes.length - 1];
        renderStickyNotes(lastNote.id);
      }
    } else if (next && winId !== 'win-sticky') {
      const el = document.getElementById(winId);
      if (el) {
        triggerWindowOpenAnimation(el);
        syncWindowHeightToGrid(el);
        bringWindowToFront(el);
      }
    }
    saveState();
  };

  document.querySelectorAll('[data-toggle-win]').forEach((btn) => {
    btn.addEventListener('click', () => toggleWindowVisibility(btn.getAttribute('data-toggle-win')));
  });
  document.querySelectorAll('[data-hide-win]').forEach((btn) => {
    btn.addEventListener('click', () => toggleWindowVisibility(btn.getAttribute('data-hide-win'), false));
  });

  // Reset Layout, Backup Modal & Baked HTML Export
  document.getElementById('reset-layout-btn')?.addEventListener('click', () => {
    state.windowPositions = JSON.parse(JSON.stringify(DEFAULT_WINDOW_LAYOUT));
    state.quicklinksSize = JSON.parse(JSON.stringify(DEFAULT_STATE.quicklinksSize));
    state.shadedWindows = {};
    state.stickyNotes.forEach((n, idx) => {
      n.left = 24 + ((idx * 48) % 240);
      n.top = 384 + ((idx * 24) % 144);
      n.zIndex = 21 + idx;
    });
    document.querySelectorAll('.workspace-window').forEach((el) => {
      cancelWindowSettle(el, false);
      delete el.dataset.originTop;
      delete el.dataset.preLiftTop;
    });
    const qlWinEl = document.getElementById('win-quicklinks');
    if (qlWinEl) {
      qlWinEl.style.height = '';
      qlWinEl.style.setProperty('--ql-max-h', '456px');
    }
    applyPreferencesToDOM();
    restoreWindowPositions(true);
    renderStickyNotes();
    syncAllWindowsToGrid();
    saveState();
    settingsPanel?.classList.add('hidden');
    settingsBtn?.classList.remove('is-open');
  });

  document.getElementById('open-backup-win-btn')?.addEventListener('click', () => {
    settingsPanel?.classList.add('hidden');
    settingsBtn?.classList.remove('is-open');
    const win = document.getElementById('popup-backup');
    const ta = document.getElementById('backup-json-textarea');
    const msg = document.getElementById('backup-status-msg');
    if (ta) ta.value = JSON.stringify(state, null, 2);
    if (msg) msg.classList.add('hidden');
    win?.classList.remove('hidden');
    triggerWindowOpenAnimation(win);
    bringWindowToFront(win);
  });

  document.getElementById('download-baked-html-btn')?.addEventListener('click', () => {
    downloadBakedStandaloneHtml();
    settingsPanel?.classList.add('hidden');
    settingsBtn?.classList.remove('is-open');
  });
}

function hydrateStaticMacIcons() {
  document.querySelectorAll('[data-mac-icon]').forEach((slot) => {
    const key = slot.getAttribute('data-mac-icon');
    if (key && MAC_ICONS[key]) {
      slot.innerHTML = MAC_ICONS[key];
    }
  });
}

function init() {
  hydrateStaticMacIcons();

  // Connect cross-module command hooks cleanly
  setSearchActionHooks({
    startTimerSeconds: startTimerFromOmnibar,
    appendStickyNote: appendStickyNoteFromOmnibar,
    addCalendarEvent: addCalendarEventFromOmnibar,
    renderQuicklinks,
    updateClock
  });

  setQuicklinksHooks({
    onFullRestore: () => {
      renderStickyNotes();
      renderCalendar();
      resetClockRenderCache();
      updateClock();
      fetchWeather();
    }
  });

  applyPreferencesToDOM();
  restoreWindowPositions();
  initDraggableWindows();
  initDesktopMarquee();
  renderQuicklinks();
  renderCalendar();
  renderStickyNotes();
  renderTimerUI();
  syncAllWindowsToGrid();
  fetchWeather();
  updateClock();

  // Reveal desktop immediately now that exact saved theme, layout, and widgets are hydrated
  document.documentElement.removeAttribute('data-booting');

  setInterval(updateClock, 1000);

  bindSearchEvents();
  bindQuicklinksEvents();
  bindWeatherEvents();
  bindCalendarEvents();
  bindToolsEvents();
  bindScreensaverEvents();
  bindGlobalAndSettingsEvents();

  // Restore saved home positions cleanly on resize or unminimize (never scrambles layout!)
  window.addEventListener('resize', () => {
    if (document.hidden || window.innerWidth < 360 || window.innerHeight < 240) return;
    if (resizeClampTimer) clearTimeout(resizeClampTimer);
    resizeClampTimer = setTimeout(() => restoreLayoutForCurrentViewport(), 120);
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      if (resizeClampTimer) clearTimeout(resizeClampTimer);
      resizeClampTimer = setTimeout(() => {
        restoreLayoutForCurrentViewport();
        updateClock();
      }, 60);
    }
  });

  if (state.radioPlaying) {
    playSelectedRadioStation(state.ytAmbientId || '-3hvY-f9iHM');
  }

  // Reliable Search Bar Focus on Initial Load, Next Paint, Back/Forward Cache, & Tab Focus
  tryInitialSearchFocus();
  requestAnimationFrame(() => tryInitialSearchFocus());
  window.addEventListener('pageshow', () => {
    userInteractedWithPage = false;
    tryInitialSearchFocus();
  });
  window.addEventListener('focus', () => {
    if (!userInteractedWithPage) tryInitialSearchFocus();
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
