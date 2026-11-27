/* ==========================================================================
   INTERACTIVE CALENDAR, MULTI-DAY RANGE SELECTION, HIGHLIGHTS & TOOLTIP
   ========================================================================== */

import { CAL_HIGHLIGHT_COLORS, PIXEL_X_SVG } from './constants.js';
import { state, saveState, saveStateDebounced, formatDateKey, escapeHtml, applyPreferencesToDOM } from './state.js';
import { bringWindowToFront, syncWindowHeightToGrid } from './windows.js';
import { MAC_ICONS } from './icons.js';

let calendarViewDate = new Date();
let selectedCalDateKey = formatDateKey(new Date());
let selectedCalDates = [selectedCalDateKey];
let calDragAnchorKey = null;
let isDraggingCalRange = false;
let activeCalHighlightColor = 'yellow';
let editingCalMarkerId = null;

function getMarkersForDate(dateKey) {
  if (!state.calendarMarkers || typeof state.calendarMarkers !== 'object') {
    state.calendarMarkers = {};
  }
  const list = state.calendarMarkers[dateKey];
  return Array.isArray(list) ? list : [];
}

function getHighlightForDate(dateKey) {
  if (!state.calendarHighlights || typeof state.calendarHighlights !== 'object') {
    state.calendarHighlights = {};
  }
  const hlKey = state.calendarHighlights[dateKey];
  if (hlKey === 'none') return null;
  if (hlKey && CAL_HIGHLIGHT_COLORS[hlKey]) return hlKey;
  const markers = getMarkersForDate(dateKey);
  if (markers.length > 0) {
    const mColor = markers[0].color;
    return mColor && CAL_HIGHLIGHT_COLORS[mColor] ? mColor : 'yellow';
  }
  return null;
}

function getActiveSelectedDateKeys() {
  if (Array.isArray(selectedCalDates) && selectedCalDates.length > 0) {
    return selectedCalDates;
  }
  return [selectedCalDateKey];
}

function buildDateRangeKeys(keyA, keyB) {
  const [y1, m1, d1] = keyA.split('-').map(Number);
  const [y2, m2, d2] = keyB.split('-').map(Number);
  // Use local noon to stay 100% immune to DST 23h/25h midnight shifts
  const t1 = new Date(y1, m1 - 1, d1, 12, 0, 0).getTime();
  const t2 = new Date(y2, m2 - 1, d2, 12, 0, 0).getTime();
  const startT = Math.min(t1, t2);
  const endT = Math.max(t1, t2);
  const keys = [];
  const cur = new Date(startT);
  while (cur.getTime() <= endT && keys.length < 62) {
    keys.push(formatDateKey(cur));
    cur.setDate(cur.getDate() + 1);
  }
  return keys;
}

function setHighlightColorOnSelectedDates(colorKey) {
  if (!state.calendarHighlights || typeof state.calendarHighlights !== 'object') {
    state.calendarHighlights = {};
  }
  const targets = getActiveSelectedDateKeys();
  if (!colorKey || colorKey === 'none') {
    targets.forEach((dk) => {
      if (getMarkersForDate(dk).length > 0) {
        state.calendarHighlights[dk] = 'none';
      } else {
        delete state.calendarHighlights[dk];
      }
    });
  } else if (CAL_HIGHLIGHT_COLORS[colorKey]) {
    activeCalHighlightColor = colorKey;
    targets.forEach((dk) => {
      state.calendarHighlights[dk] = colorKey;
      getMarkersForDate(dk).forEach((m) => { m.color = colorKey; });
    });
  }
  saveState();
  renderCalendar();
}

function hideCalHoverTooltip() {
  const tooltip = document.getElementById('cal-hover-tooltip');
  if (tooltip) tooltip.classList.add('hidden');
}

function showCalHoverTooltip(cellEl, dateKey, markers) {
  const tooltip = document.getElementById('cal-hover-tooltip');
  if (!tooltip || !markers || markers.length === 0) {
    hideCalHoverTooltip();
    return;
  }

  const [yStr, mStr, dStr] = dateKey.split('-');
  const dateObj = new Date(Number(yStr), Number(mStr) - 1, Number(dStr));
  const headerStr = dateObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }).toUpperCase();

  const linesHtml = markers
    .map((m) => `<div class="truncate">• ${escapeHtml(m.text || 'Event')}</div>`)
    .join('');

  tooltip.innerHTML = `<div class="cal-tooltip-head">${escapeHtml(headerStr)}</div><div>${linesHtml}</div>`;
  tooltip.classList.remove('hidden');

  const rect = cellEl.getBoundingClientRect();
  const tipW = tooltip.offsetWidth || 160;
  const tipH = tooltip.offsetHeight || 60;

  let left = Math.round(rect.left + rect.width / 2 - tipW / 2);
  let top = Math.round(rect.top - tipH - 6);
  if (left < 8) left = 8;
  if (left + tipW > window.innerWidth - 8) left = window.innerWidth - tipW - 8;
  if (top < 8) top = Math.round(rect.bottom + 6);

  tooltip.style.left = `${left}px`;
  tooltip.style.top = `${top}px`;
}

export function addCustomMarkerToSelectedDate(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return;
  const targets = getActiveSelectedDateKeys();
  if (!state.calendarHighlights || typeof state.calendarHighlights !== 'object') {
    state.calendarHighlights = {};
  }

  targets.forEach((dk, idx) => {
    const list = getMarkersForDate(dk);
    list.push({
      id: 'mk_' + Date.now() + '_' + idx + '_' + Math.random().toString(36).slice(2, 6),
      type: 'event',
      color: activeCalHighlightColor || 'yellow',
      text,
      customText: true
    });
    state.calendarMarkers[dk] = list;
    if (!state.calendarHighlights[dk] || state.calendarHighlights[dk] === 'none') {
      state.calendarHighlights[dk] = activeCalHighlightColor || 'yellow';
    }
  });

  state.calendarMarkersOpen = true;
  editingCalMarkerId = null;
  saveState();
  renderCalendar();
}

export function addCalendarEventFromOmnibar(dateKey, evText) {
  state.visibleWindows['win-calendar'] = true;
  selectedCalDateKey = dateKey;
  selectedCalDates = [dateKey];
  const [y, m] = dateKey.split('-').map(Number);
  if (y && m) calendarViewDate = new Date(y, m - 1, 1);
  addCustomMarkerToSelectedDate(evText);
  applyPreferencesToDOM();
  bringWindowToFront(document.getElementById('win-calendar'));
}

export function jumpCalendarToToday() {
  const now = new Date();
  calendarViewDate = new Date(now.getFullYear(), now.getMonth(), 1);
  selectedCalDateKey = formatDateKey(now);
  selectedCalDates = [selectedCalDateKey];
  if (!state.visibleWindows['win-calendar']) {
    state.visibleWindows['win-calendar'] = true;
    applyPreferencesToDOM();
  }
  renderCalendar();
  bringWindowToFront(document.getElementById('win-calendar'));
}

function updateMarkerOnDate(dateKey, markerId, newText) {
  const clean = String(newText || '').trim();
  if (!clean) {
    removeMarkerFromDate(dateKey, markerId);
    return;
  }
  const list = getMarkersForDate(dateKey);
  const target = list.find((m) => m.id === markerId);
  if (target) {
    target.text = clean;
    target.customText = true;
    state.calendarMarkers[dateKey] = list;
    editingCalMarkerId = null;
    saveState();
    renderCalendar();
  }
}

function removeMarkerFromDate(dateKey, markerId) {
  if (editingCalMarkerId === markerId) editingCalMarkerId = null;
  const list = getMarkersForDate(dateKey).filter((m) => m.id !== markerId);
  if (list.length > 0) {
    state.calendarMarkers[dateKey] = list;
  } else {
    delete state.calendarMarkers[dateKey];
    if (state.calendarHighlights) delete state.calendarHighlights[dateKey];
  }
  saveState();
  renderCalendar();
}

function renderCalendarSelectedDayTray() {
  const dateLabel = document.getElementById('cal-selected-date-label');
  const caretEl = document.getElementById('cal-drawer-caret');
  const clearBtn = document.getElementById('cal-clear-day-btn');
  const listEl = document.getElementById('cal-day-markers-list');
  const drawerEl = document.getElementById('cal-markers-drawer');
  const swatchContainer = document.getElementById('cal-highlight-swatches');
  const calWin = document.getElementById('win-calendar');
  if (!dateLabel || !listEl) return;

  const isOpen = !!state.calendarMarkersOpen;
  if (drawerEl) drawerEl.classList.toggle('hidden', !isOpen);
  if (caretEl) caretEl.textContent = isOpen ? '▾' : '▸';

  const targets = getActiveSelectedDateKeys();
  const todayKey = formatDateKey(new Date());

  let totalMarkers = 0;
  let anyHighlighted = false;
  targets.forEach((dk) => {
    totalMarkers += getMarkersForDate(dk).length;
    if (getHighlightForDate(dk)) anyHighlighted = true;
  });

  if (targets.length > 1) {
    const sorted = targets.slice().sort();
    const [y1, m1, d1] = sorted[0].split('-').map(Number);
    const [y2, m2, d2] = sorted[sorted.length - 1].split('-').map(Number);
    const s1 = new Date(y1, m1 - 1, d1).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }).toUpperCase();
    const s2 = new Date(y2, m2 - 1, d2).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }).toUpperCase();
    const countBadge = totalMarkers > 0 ? ` (${totalMarkers})` : '';
    dateLabel.textContent = `${s1}–${s2} [${targets.length}D]${countBadge}`;
  } else {
    const [yStr, mStr, dStr] = selectedCalDateKey.split('-');
    const selDateObj = new Date(Number(yStr), Number(mStr) - 1, Number(dStr));
    const formatted = selDateObj
      .toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
      .toUpperCase();
    const countBadge = totalMarkers > 0 ? ` (${totalMarkers})` : '';
    dateLabel.textContent = (selectedCalDateKey === todayKey ? `${formatted} [TODAY]` : formatted) + countBadge;
  }

  if (swatchContainer && isOpen) {
    swatchContainer.innerHTML = '';
    const currentHl = getHighlightForDate(selectedCalDateKey);
    if (currentHl) activeCalHighlightColor = currentHl;

    Object.values(CAL_HIGHLIGHT_COLORS).forEach((preset) => {
      const sw = document.createElement('button');
      sw.type = 'button';
      sw.className = 'cal-hl-swatch' + (currentHl === preset.key ? ' is-active' : '');
      sw.style.backgroundColor = preset.bg;
      sw.addEventListener('click', () => setHighlightColorOnSelectedDates(preset.key));
      swatchContainer.appendChild(sw);
    });

    if (anyHighlighted) {
      const offBtn = document.createElement('button');
      offBtn.type = 'button';
      offBtn.className = 'win80-icon-btn';
      offBtn.style.width = '18px';
      offBtn.style.height = '18px';
      offBtn.style.fontSize = '12px';
      offBtn.textContent = '×';
      offBtn.addEventListener('click', () => setHighlightColorOnSelectedDates('none'));
      swatchContainer.appendChild(offBtn);
    }
  }

  if (clearBtn) {
    clearBtn.classList.toggle('hidden', !isOpen || (totalMarkers === 0 && !anyHighlighted));
  }

  listEl.innerHTML = '';
  const allEntries = [];
  targets.forEach((dk) => {
    getMarkersForDate(dk).forEach((m) => allEntries.push({ dateKey: dk, item: m }));
  });

  if (allEntries.length === 0) {
    syncWindowHeightToGrid(calWin, true);
    return;
  }

  allEntries.forEach(({ dateKey, item }) => {
    const row = document.createElement('div');
    row.className = 'cal-event-row';

    if (editingCalMarkerId === item.id) {
      const editForm = document.createElement('form');
      editForm.className = 'flex items-center gap-1 flex-1 min-w-0';

      const editInput = document.createElement('input');
      editInput.type = 'text';
      editInput.maxLength = 48;
      editInput.value = item.text || '';
      editInput.className = 'win80-input flex-1 min-w-0';
      editInput.style.padding = '2px 6px';

      const saveBtn = document.createElement('button');
      saveBtn.type = 'submit';
      saveBtn.className = 'win80-icon-btn';
      saveBtn.textContent = '✓';

      let committed = false;
      const commitEdit = () => {
        if (committed) return;
        committed = true;
        updateMarkerOnDate(dateKey, item.id, editInput.value);
      };

      editForm.addEventListener('submit', (e) => {
        e.preventDefault();
        commitEdit();
      });

      editInput.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          committed = true;
          editingCalMarkerId = null;
          renderCalendarSelectedDayTray();
        }
      });

      editInput.addEventListener('blur', () => {
        setTimeout(() => {
          if (!committed && editingCalMarkerId === item.id) commitEdit();
        }, 120);
      });

      editForm.appendChild(editInput);
      editForm.appendChild(saveBtn);
      row.appendChild(editForm);

      setTimeout(() => {
        editInput.focus();
        editInput.select();
      }, 15);
    } else {
      const textBtn = document.createElement('button');
      textBtn.type = 'button';
      textBtn.className = 'flex items-center gap-1-5 truncate flex-1 text-left hover-underline cursor-pointer min-w-0';
      const dayPrefix =
        targets.length > 1 ? `<span class="text-secondary shrink-0">${escapeHtml(dateKey.slice(8))}:</span>` : '';
      textBtn.innerHTML = `${dayPrefix}<span class="truncate flex-1">${escapeHtml(item.text || 'Event')}</span>`;
      textBtn.addEventListener('click', () => {
        editingCalMarkerId = item.id;
        renderCalendarSelectedDayTray();
      });

      const actions = document.createElement('div');
      actions.className = 'flex items-center gap-1 shrink-0';

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'win80-icon-btn';
      editBtn.innerHTML = MAC_ICONS.pencil;
      editBtn.addEventListener('click', () => {
        editingCalMarkerId = item.id;
        renderCalendarSelectedDayTray();
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'win80-close-btn';
      delBtn.innerHTML = PIXEL_X_SVG;
      delBtn.addEventListener('click', () => removeMarkerFromDate(dateKey, item.id));

      actions.appendChild(editBtn);
      actions.appendChild(delBtn);

      row.appendChild(textBtn);
      row.appendChild(actions);
    }

    listEl.appendChild(row);
  });

  syncWindowHeightToGrid(calWin, true);
}

function syncCalendarSelectionClasses() {
  const grid = document.getElementById('cal-days-grid');
  if (!grid) return;
  const selectedSet = new Set(getActiveSelectedDateKeys());
  grid.querySelectorAll('.cal-cell').forEach((cell) => {
    const dk = cell.getAttribute('data-date-key');
    const inSel = selectedSet.has(dk);
    cell.classList.toggle('is-selected', dk === selectedCalDateKey);
    cell.classList.toggle('is-in-range', inSel && dk !== selectedCalDateKey);
  });
}

export function renderCalendar() {
  const grid = document.getElementById('cal-days-grid');
  const label = document.getElementById('cal-month-label');
  if (!grid || !label) return;

  hideCalHoverTooltip();

  const year = calendarViewDate.getFullYear();
  const month = calendarViewDate.getMonth();
  const todayKey = formatDateKey(new Date());
  const selectedSet = new Set(getActiveSelectedDateKeys());

  label.textContent = calendarViewDate
    .toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
    .toUpperCase();

  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const fragment = document.createDocumentFragment();

  for (let i = 0; i < firstDay; i++) {
    const empty = document.createElement('div');
    empty.className = 'cal-cell-empty';
    fragment.appendChild(empty);
  }

  for (let d = 1; d <= daysInMonth; d++) {
    const cellDate = new Date(year, month, d);
    const dateKey = formatDateKey(cellDate);
    const isToday = dateKey === todayKey;
    const isPrimarySelected = dateKey === selectedCalDateKey;
    const isInRange = selectedSet.has(dateKey);
    const dayMarkers = getMarkersForDate(dateKey);
    const hlKey = getHighlightForDate(dateKey);
    const hasHighlight = Boolean(hlKey);
    const hasUnlitEvent = dayMarkers.length > 0 && !hasHighlight;

    const cell = document.createElement('button');
    cell.type = 'button';
    cell.setAttribute('data-date-key', dateKey);
    cell.className =
      'cal-cell' +
      (hasHighlight ? ' has-marker' : '') +
      (hasUnlitEvent ? ' has-event-only' : '') +
      (isToday && !hasHighlight ? ' is-today' : '') +
      (isPrimarySelected ? ' is-selected' : '') +
      (isInRange && !isPrimarySelected ? ' is-in-range' : '');

    if (hasHighlight) {
      const preset = CAL_HIGHLIGHT_COLORS[hlKey] || CAL_HIGHLIGHT_COLORS.yellow;
      cell.style.setProperty('--cal-hl-bg', preset.bg);
      cell.style.setProperty('--cal-hl-dither', preset.dither);
    }

    if (hasHighlight && isToday) {
      cell.style.boxShadow = 'inset 0 0 0 2px var(--accent)';
    }

    const numSpan = document.createElement('span');
    numSpan.textContent = String(d);
    cell.appendChild(numSpan);

    cell.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      e.preventDefault();
      hideCalHoverTooltip();

      if (e.shiftKey && selectedCalDateKey) {
        selectedCalDates = buildDateRangeKeys(selectedCalDateKey, dateKey);
        editingCalMarkerId = null;
        syncCalendarSelectionClasses();
        renderCalendarSelectedDayTray();
        return;
      }

      if (e.ctrlKey || e.metaKey) {
        const exists = selectedCalDates.includes(dateKey);
        if (exists && selectedCalDates.length > 1) {
          selectedCalDates = selectedCalDates.filter((k) => k !== dateKey);
          selectedCalDateKey = selectedCalDates[selectedCalDates.length - 1];
        } else if (!exists) {
          selectedCalDates = [...selectedCalDates, dateKey];
          selectedCalDateKey = dateKey;
        }
        editingCalMarkerId = null;
        syncCalendarSelectionClasses();
        renderCalendarSelectedDayTray();
        return;
      }

      calDragAnchorKey = dateKey;
      isDraggingCalRange = true;
      startCalRangeDragListeners();

      // Cleanly collapse range to clicked day (double-click on a multi-range can use the header tray toggle!)
      const isDifferentDay = selectedCalDateKey !== dateKey || selectedCalDates.length > 1;
      selectedCalDateKey = dateKey;
      selectedCalDates = [dateKey];
      editingCalMarkerId = null;
      if (isDifferentDay && state.calendarMarkersOpen) {
        state.calendarMarkersOpen = false;
        saveStateDebounced();
      }
      syncCalendarSelectionClasses();
      renderCalendarSelectedDayTray();
    });

    cell.addEventListener('pointerenter', () => {
      if (isDraggingCalRange && calDragAnchorKey) {
        hideCalHoverTooltip();
        selectedCalDateKey = dateKey;
        selectedCalDates = buildDateRangeKeys(calDragAnchorKey, dateKey);
        syncCalendarSelectionClasses();
        renderCalendarSelectedDayTray();
        return;
      }
      if (dayMarkers.length > 0) showCalHoverTooltip(cell, dateKey, dayMarkers);
    });

    cell.addEventListener('pointerleave', () => {
      if (!isDraggingCalRange) hideCalHoverTooltip();
    });

    cell.addEventListener('dblclick', () => {
      hideCalHoverTooltip();
      isDraggingCalRange = false;
      if (!selectedCalDates.includes(dateKey)) {
        selectedCalDateKey = dateKey;
        selectedCalDates = [dateKey];
      }
      editingCalMarkerId = null;
      state.calendarMarkersOpen = !state.calendarMarkersOpen;
      saveStateDebounced();
      syncCalendarSelectionClasses();
      renderCalendarSelectedDayTray();
      if (state.calendarMarkersOpen) {
        const input = document.getElementById('cal-marker-input');
        if (input) input.focus();
      }
    });

    fragment.appendChild(cell);
  }

  grid.replaceChildren(fragment);
  renderCalendarSelectedDayTray();
}

function onCalRangePointerMove(e) {
  if (!isDraggingCalRange || !calDragAnchorKey) return;
  const targetEl = document.elementFromPoint(e.clientX, e.clientY);
  const cell = targetEl && targetEl.closest ? targetEl.closest('.cal-cell[data-date-key]') : null;
  if (!cell) return;
  const dateKey = cell.getAttribute('data-date-key');
  if (!dateKey || dateKey === selectedCalDateKey) return;
  hideCalHoverTooltip();
  selectedCalDateKey = dateKey;
  selectedCalDates = buildDateRangeKeys(calDragAnchorKey, dateKey);
  syncCalendarSelectionClasses();
  renderCalendarSelectedDayTray();
}

function stopCalRangeDragListeners() {
  isDraggingCalRange = false;
  document.removeEventListener('pointermove', onCalRangePointerMove);
  document.removeEventListener('pointerup', stopCalRangeDragListeners);
  document.removeEventListener('pointercancel', stopCalRangeDragListeners);
}

function startCalRangeDragListeners() {
  document.addEventListener('pointermove', onCalRangePointerMove, { passive: true });
  document.addEventListener('pointerup', stopCalRangeDragListeners);
  document.addEventListener('pointercancel', stopCalRangeDragListeners);
}

export function bindCalendarEvents() {
  document.getElementById('win-calendar')?.addEventListener('pointerdown', hideCalHoverTooltip, { passive: true });
  window.addEventListener('scroll', hideCalHoverTooltip, { passive: true, capture: true });

  document.getElementById('cal-prev-btn')?.addEventListener('click', () => {
    calendarViewDate = new Date(calendarViewDate.getFullYear(), calendarViewDate.getMonth() - 1, 1);
    renderCalendar();
  });

  document.getElementById('cal-next-btn')?.addEventListener('click', () => {
    calendarViewDate = new Date(calendarViewDate.getFullYear(), calendarViewDate.getMonth() + 1, 1);
    renderCalendar();
  });

  document.getElementById('cal-month-label')?.addEventListener('click', () => {
    const now = new Date();
    calendarViewDate = new Date(now.getFullYear(), now.getMonth(), 1);
    selectedCalDateKey = formatDateKey(now);
    selectedCalDates = [selectedCalDateKey];
    renderCalendar();
  });

  // Make the date header tray directly clickable to toggle event drawer (works for multi-day ranges too!)
  document.getElementById('cal-markers-collapse-btn')?.addEventListener('click', () => {
    state.calendarMarkersOpen = !state.calendarMarkersOpen;
    editingCalMarkerId = null;
    saveStateDebounced();
    renderCalendarSelectedDayTray();
    if (state.calendarMarkersOpen) {
      const input = document.getElementById('cal-marker-input');
      if (input) input.focus();
    }
  });

  document.getElementById('cal-marker-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('cal-marker-input');
    addCustomMarkerToSelectedDate(input.value);
    input.value = '';
  });

  document.getElementById('cal-clear-day-btn')?.addEventListener('click', () => {
    editingCalMarkerId = null;
    getActiveSelectedDateKeys().forEach((dk) => {
      delete state.calendarMarkers[dk];
      if (state.calendarHighlights) delete state.calendarHighlights[dk];
    });
    saveState();
    renderCalendar();
  });
}
