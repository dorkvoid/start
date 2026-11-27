/* ==========================================================================
   DESKTOP TOOLS: CALCULATOR, WALL-CLOCK TIMER / STOPWATCH & STICKY NOTES
   ========================================================================== */

import { PIXEL_X_SVG } from './constants.js';
import {
  state,
  saveState,
  saveStateDebounced,
  normalizeStickyNotes,
  applyPreferencesToDOM,
  snapToGridVal,
  copyTextToClipboard
} from './state.js';
import {
  bringWindowToFront,
  getNextTopZIndex,
  bumpTopZIndex,
  syncWindowHeightToGrid,
  attachDragBehavior
} from './windows.js';
import { playUiClickSfx, playCalcSfx, playTimerDoneChime } from './audio.js';
import { MAC_ICONS } from './icons.js';

/* ==========================================================================
   1. CALCULATOR (Clean State Machine: Post-Equals Reset, Safe Operators)
   ========================================================================== */
let calcExpr = '0';
let calcJustEvaluated = false;

export function handleCalcInput(val) {
  const display = document.getElementById('calc-display');
  if (!display) return;
  playCalcSfx(val === '=');

  const isOp = /^[+\-*/]$/.test(val);

  if (val === 'C') {
    calcExpr = '0';
    calcJustEvaluated = false;
  } else if (val === 'BACK') {
    if (calcJustEvaluated || calcExpr === 'ERR') {
      calcExpr = '0';
      calcJustEvaluated = false;
    } else {
      calcExpr = calcExpr.length > 1 ? calcExpr.slice(0, -1) : '0';
    }
  } else if (val === '=') {
    try {
      const cleaned = calcExpr.replace(/[+\-*/.]+$/, '').replace(/\b0+(\d)/g, '$1');
      if (cleaned && /^[0-9+\-*/().\seE]+$/.test(cleaned)) {
        const out = Function('"use strict"; return (' + cleaned + ')')();
        calcExpr = Number.isFinite(out) ? String(Math.round(out * 1e8) / 1e8) : 'ERR';
      } else {
        calcExpr = 'ERR';
      }
    } catch {
      calcExpr = 'ERR';
    }
    calcJustEvaluated = true;
  } else if (isOp) {
    if (calcExpr === 'ERR') {
      calcExpr = '0' + val;
    } else if (/[+\-*/]$/.test(calcExpr)) {
      calcExpr = calcExpr.slice(0, -1) + val;
    } else {
      calcExpr += val;
    }
    calcJustEvaluated = false;
  } else if (val === '.') {
    if (calcJustEvaluated || calcExpr === 'ERR') {
      calcExpr = '0.';
      calcJustEvaluated = false;
    } else {
      // Only allow one decimal point in the current number segment
      const lastSeg = calcExpr.split(/[+\-*/]/).pop() || '';
      if (!lastSeg.includes('.')) {
        calcExpr += lastSeg === '' ? '0.' : '.';
      }
    }
  } else if (/^[0-9]$/.test(val)) {
    if (calcExpr === '0' || calcExpr === 'ERR' || calcJustEvaluated) {
      calcExpr = val;
      calcJustEvaluated = false;
    } else {
      // Prevent octal-like leading zeros after operators (e.g. 5+03 -> 5+3)
      const lastSeg = calcExpr.split(/[+\-*/]/).pop() || '';
      if (lastSeg === '0') {
        calcExpr = calcExpr.slice(0, -1) + val;
      } else {
        calcExpr += val;
      }
    }
  }

  display.value = calcExpr;
}

/* ==========================================================================
   2. WALL-CLOCK ACCURATE TIMER & STOPWATCH (Drift-Free Even in Background Tabs)
   ========================================================================== */
let timerMode = 'countdown'; // 'countdown' | 'stopwatch'
let timerTotalSec = Math.max(1, Number(state.timerCustomSec) || 300);
let timerRemainingSec = timerTotalSec;
let stopwatchSec = 0;
let timerRunning = false;
let timerIntervalId = null;
let timerTargetEndMs = 0;
let stopwatchOriginMs = 0;

function formatTimerClock(secVal) {
  const s = Math.max(0, Math.floor(secVal));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function parseCustomTimeInput(rawStr) {
  const clean = String(rawStr || '').trim();
  if (!clean) return null;
  if (clean.includes(':')) {
    const parts = clean.split(':').map((p) => parseInt(p.trim() || '0', 10));
    if (parts.some((n) => isNaN(n) || n < 0)) return null;
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
  }
  const mMatch = clean.match(/^(\d+(?:\.\d+)?)\s*(h|hr|hrs|m|min|mins|s|sec|secs)?$/i);
  if (mMatch) {
    const val = parseFloat(mMatch[1]);
    const unit = (mMatch[2] || 'm').toLowerCase();
    if (unit.startsWith('h')) return Math.round(val * 3600);
    if (unit.startsWith('s')) return Math.round(val);
    return Math.round(val * 60);
  }
  return null;
}

export function renderTimerUI() {
  const disp = document.getElementById('timer-display');
  const bar = document.getElementById('timer-progress-bar');
  const badge = document.getElementById('timer-mode-badge');
  const startBtn = document.getElementById('timer-start-btn');
  const customForm = document.getElementById('timer-custom-form');
  const topTimerBtn = document.querySelector('[data-toggle-win="win-timer"]');
  if (!disp) return;

  if (badge) badge.textContent = timerMode === 'countdown' ? 'TMR' : 'STW';
  if (startBtn) startBtn.textContent = timerRunning ? 'PAUSE' : 'START';
  if (customForm) customForm.classList.toggle('opacity-40', timerMode === 'stopwatch');

  if (timerMode === 'countdown') {
    const formatted = formatTimerClock(timerRemainingSec);
    disp.textContent = formatted;
    disp.classList.toggle('is-long', formatted.length > 5);
    const pct = timerTotalSec > 0 ? Math.max(0, Math.min(100, (timerRemainingSec / timerTotalSec) * 100)) : 0;
    if (bar) bar.style.width = `${pct}%`;
    if (topTimerBtn) topTimerBtn.textContent = timerRunning ? `Timer (${formatted})` : 'Timer';
  } else {
    const formatted = formatTimerClock(stopwatchSec);
    disp.textContent = formatted;
    disp.classList.toggle('is-long', formatted.length > 5);
    const pct = ((stopwatchSec % 60) / 60) * 100;
    if (bar) bar.style.width = `${pct}%`;
    if (topTimerBtn) topTimerBtn.textContent = timerRunning ? `Timer (${formatted})` : 'Timer';
  }
}

function stopTimerInterval() {
  if (timerIntervalId) {
    clearInterval(timerIntervalId);
    timerIntervalId = null;
  }
}

function tickTimerWallClock() {
  if (!timerRunning) return;
  if (timerMode === 'countdown') {
    const rem = Math.max(0, Math.ceil((timerTargetEndMs - Date.now()) / 1000));
    if (rem !== timerRemainingSec) {
      timerRemainingSec = rem;
      renderTimerUI();
    }
    if (timerRemainingSec <= 0) {
      timerRunning = false;
      stopTimerInterval();
      renderTimerUI();
      const well = document.querySelector('#win-timer .timer-lcd-well');
      if (well) {
        well.classList.remove('is-done');
        void well.offsetWidth;
        well.classList.add('is-done');
      }
      playTimerDoneChime();
    }
  } else {
    const elapsed = Math.max(0, Math.floor((Date.now() - stopwatchOriginMs) / 1000));
    if (elapsed !== stopwatchSec) {
      stopwatchSec = elapsed;
      renderTimerUI();
    }
  }
}

export function toggleTimerRun() {
  playUiClickSfx('click');
  const well = document.querySelector('#win-timer .timer-lcd-well');
  if (well) well.classList.remove('is-done');

  if (timerRunning) {
    tickTimerWallClock();
    timerRunning = false;
    stopTimerInterval();
    renderTimerUI();
    return;
  }

  if (timerMode === 'countdown') {
    const customInput = document.getElementById('timer-custom-input');
    if (customInput && customInput.value.trim()) {
      const parsed = parseCustomTimeInput(customInput.value);
      if (parsed && parsed > 0 && timerRemainingSec === timerTotalSec) {
        timerTotalSec = parsed;
        timerRemainingSec = parsed;
        state.timerCustomSec = parsed;
        saveStateDebounced();
      }
    }
    if (timerRemainingSec <= 0) timerRemainingSec = timerTotalSec || 300;
    timerTargetEndMs = Date.now() + timerRemainingSec * 1000;
  } else {
    stopwatchOriginMs = Date.now() - stopwatchSec * 1000;
  }

  timerRunning = true;
  renderTimerUI();
  stopTimerInterval();
  timerIntervalId = setInterval(tickTimerWallClock, 250);
}

export function startTimerFromOmnibar(seconds) {
  state.visibleWindows['win-timer'] = true;
  applyPreferencesToDOM();
  timerMode = 'countdown';
  timerTotalSec = Math.max(1, seconds);
  timerRemainingSec = timerTotalSec;
  state.timerCustomSec = timerTotalSec;
  const customInput = document.getElementById('timer-custom-input');
  if (customInput) customInput.value = formatTimerClock(timerTotalSec);
  saveStateDebounced();
  if (timerRunning) {
    timerRunning = false;
    stopTimerInterval();
  }
  toggleTimerRun();
  bringWindowToFront(document.getElementById('win-timer'));
}

function resetTimerState() {
  playUiClickSfx('click');
  timerRunning = false;
  stopTimerInterval();
  const well = document.querySelector('#win-timer .timer-lcd-well');
  if (well) well.classList.remove('is-done');
  if (timerMode === 'countdown') {
    timerRemainingSec = timerTotalSec;
    const customInput = document.getElementById('timer-custom-input');
    if (customInput) customInput.value = formatTimerClock(timerTotalSec);
  } else {
    stopwatchSec = 0;
  }
  renderTimerUI();
}

/* ==========================================================================
   3. MULTI-STICKY NOTES WIDGETS
   ========================================================================== */
export function addStickyWidget(referenceNote) {
  if (!state.visibleWindows) state.visibleWindows = {};
  state.visibleWindows['win-sticky'] = true;

  if (referenceNote) referenceNote.zIndex = getNextTopZIndex();

  const step = Number(state.gridSize) || 24;
  const count = state.stickyNotes.length;
  const baseLeft = referenceNote ? referenceNote.left + step * 2 : 24 + ((count * step * 2) % 240);
  const baseTop = referenceNote ? referenceNote.top + step : 408 + ((count * step) % 144);

  const left = Math.min(Math.max(24, snapToGridVal(baseLeft)), Math.max(24, window.innerWidth - 264));
  const top = Math.min(Math.max(24, snapToGridVal(baseTop)), Math.max(24, window.innerHeight - 240));
  const nextZ = getNextTopZIndex();

  const newNote = {
    id: 'sticky_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
    text: '',
    left,
    top,
    zIndex: nextZ
  };

  state.stickyNotes.push(newNote);
  applyPreferencesToDOM();
  renderStickyNotes(newNote.id, newNote.id);
  saveState();
}

export function appendStickyNoteFromOmnibar(noteText) {
  state.visibleWindows['win-sticky'] = true;
  if (!state.stickyNotes || state.stickyNotes.length === 0) {
    state.stickyNotes = [
      { id: 'sticky_' + Date.now(), text: '', left: 24, top: 384, zIndex: getNextTopZIndex() }
    ];
  }
  const target = state.stickyNotes[state.stickyNotes.length - 1];
  target.text = (target.text ? target.text.trimEnd() + '\n' : '') + '• ' + noteText;
  saveState();
  applyPreferencesToDOM();
  renderStickyNotes(target.id);
}

function createStickyWidgetElement(note, animateIn) {
  const widget = document.createElement('section');
  widget.id = `sticky-widget-${note.id}`;
  widget.setAttribute('data-sticky-id', note.id);
  widget.className = 'sticky-widget workspace-window absolute' + (animateIn ? ' is-entering' : '');

  if (animateIn) {
    widget.addEventListener('animationend', () => widget.classList.remove('is-entering'), { once: true });
  }

  const pinbar = document.createElement('div');
  pinbar.className = 'sticky-pinbar';
  pinbar.innerHTML =
    `<span class="titlebar-title-group">${MAC_ICONS.note}<span>STICKY</span></span>` +
    '<div class="flex items-center gap-1">' +
    '<button type="button" class="sticky-note-btn" data-action="add">+</button>' +
    `<button type="button" class="win80-close-btn" data-action="delete">${PIXEL_X_SVG}</button>` +
    '</div>';

  const textarea = document.createElement('textarea');
  textarea.className = 'sticky-paper-input';
  textarea.placeholder = 'Write a note...';
  textarea.value = note.text || '';

  textarea.addEventListener('input', () => {
    const targetNote = state.stickyNotes.find((n) => n.id === note.id);
    if (targetNote) targetNote.text = textarea.value;
    saveStateDebounced();
  });

  pinbar.querySelector('[data-action="add"]').addEventListener('click', (e) => {
    e.stopPropagation();
    const currentNote = state.stickyNotes.find((n) => n.id === note.id) || note;
    addStickyWidget(currentNote);
  });

  pinbar.querySelector('[data-action="delete"]').addEventListener('click', (e) => {
    e.stopPropagation();
    if (widget.classList.contains('is-closing')) return;
    widget.classList.add('is-closing');

    // Update state immediately so rapid clicks during close animation stay consistent
    state.stickyNotes = state.stickyNotes.filter((n) => n.id !== note.id);
    const becameEmpty = state.stickyNotes.length === 0;
    if (becameEmpty) state.visibleWindows['win-sticky'] = false;
    saveState();

    setTimeout(() => {
      widget.remove();
      if (becameEmpty && state.stickyNotes.length === 0) {
        applyPreferencesToDOM();
      }
    }, 130);
  });

  widget.appendChild(pinbar);
  widget.appendChild(textarea);

  attachDragBehavior(widget, pinbar, (left, top, zIndex) => {
    const targetNote = state.stickyNotes.find((n) => n.id === note.id);
    if (targetNote) {
      targetNote.left = left;
      targetNote.top = top;
      targetNote.zIndex = zIndex;
    }
  });

  return widget;
}

export function renderStickyNotes(focusId, animateNewId) {
  const container = document.getElementById('stickies-container');
  if (!container) return;

  state.stickyNotes = normalizeStickyNotes(state.stickyNotes);

  const validIds = new Set(state.stickyNotes.map((n) => n.id));
  const existingWidgets = new Map();
  container.querySelectorAll('.sticky-widget').forEach((el) => {
    const id = el.getAttribute('data-sticky-id');
    if (!validIds.has(id) && !el.classList.contains('is-closing')) {
      el.remove();
    } else if (id && !el.classList.contains('is-closing')) {
      existingWidgets.set(id, el);
    }
  });

  let widgetToFocus = null;
  let textareaToFocus = null;

  state.stickyNotes.forEach((note) => {
    let widget = existingWidgets.get(note.id);
    if (!widget) {
      widget = createStickyWidgetElement(note, animateNewId === note.id);
      container.appendChild(widget);
    }

    const rawLeft = Math.max(8, Number(note.left) || 24);
    const rawTop = Math.max(8, Number(note.top) || 408);
    const safeLeft = state.snapToGrid ? Math.max(24, snapToGridVal(rawLeft)) : rawLeft;
    const safeTop = state.snapToGrid ? Math.max(24, snapToGridVal(rawTop)) : rawTop;
    note.left = safeLeft;
    note.top = safeTop;
    widget.style.left = `${safeLeft}px`;
    widget.style.top = `${safeTop}px`;
    widget.style.zIndex = String(note.zIndex || 21);
    syncWindowHeightToGrid(widget);
    bumpTopZIndex(Number(note.zIndex) || 21);

    const textarea = widget.querySelector('.sticky-paper-input');
    if (textarea && document.activeElement !== textarea && textarea.value !== (note.text || '')) {
      textarea.value = note.text || '';
    }

    if (focusId && note.id === focusId) {
      widgetToFocus = widget;
      textareaToFocus = textarea;
    }
  });

  if (widgetToFocus) {
    bringWindowToFront(widgetToFocus);
    if (textareaToFocus) textareaToFocus.focus({ preventScroll: true });
  }
}

export function bindToolsEvents() {
  // Calculator keypad (prevent button focus holding Enter so keyboard Enter doesn't double-fire!)
  document.querySelectorAll('[data-calc]').forEach((btn) => {
    btn.addEventListener('mousedown', (e) => e.preventDefault());
    btn.addEventListener('click', () => handleCalcInput(btn.getAttribute('data-calc')));
  });

  const calcCopyBtn = document.getElementById('calc-copy-btn');
  calcCopyBtn?.addEventListener('click', async () => {
    const disp = document.getElementById('calc-display');
    if (!disp) return;
    await copyTextToClipboard(disp.value, disp);
    const orig = calcCopyBtn.textContent;
    calcCopyBtn.textContent = 'OK!';
    setTimeout(() => { calcCopyBtn.textContent = orig; }, 700);
  });

  // Timer controls
  document.getElementById('timer-mode-badge')?.addEventListener('click', () => {
    playUiClickSfx('click');
    timerRunning = false;
    stopTimerInterval();
    timerMode = timerMode === 'countdown' ? 'stopwatch' : 'countdown';
    renderTimerUI();
  });

  document.getElementById('timer-start-btn')?.addEventListener('click', toggleTimerRun);
  document.getElementById('timer-reset-btn')?.addEventListener('click', resetTimerState);

  const timerCustomForm = document.getElementById('timer-custom-form');
  const timerCustomInput = document.getElementById('timer-custom-input');
  if (timerCustomInput) timerCustomInput.value = formatTimerClock(timerTotalSec);

  timerCustomForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    playUiClickSfx('click');
    const parsedSec = parseCustomTimeInput(timerCustomInput.value);
    if (!parsedSec || parsedSec <= 0) {
      timerCustomInput.style.borderColor = 'var(--danger-bg)';
      setTimeout(() => { timerCustomInput.style.borderColor = ''; }, 700);
      return;
    }
    timerMode = 'countdown';
    timerRunning = false;
    stopTimerInterval();
    timerTotalSec = parsedSec;
    timerRemainingSec = parsedSec;
    state.timerCustomSec = parsedSec;
    timerCustomInput.value = formatTimerClock(parsedSec);
    saveState();
    renderTimerUI();
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && timerRunning) tickTimerWallClock();
  });
}
