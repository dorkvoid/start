/* ==========================================================================
   WINDOW MANAGER: 24PX GRID SNAPPING, 2D COLUMN REFLOW, Z-ORDER,
   DRAG & DROP, SHADING, AND DESKTOP MARQUEE MULTI-SELECT
   ========================================================================== */

import { CLOCK_FACE_GRID_SPECS, FIXED_GRID_WINDOWS } from './constants.js';
import { state, saveState, saveStateDebounced, snapToGridVal, snapFloorToGridVal } from './state.js';
import { playWindowShadeSfx } from './audio.js';

let topZIndex = 30;
let popupZIndex = 1000;
let activeWindowEl = null;
export const multiSelectedWindows = new Set();

export function getActiveWindowEl() {
  return activeWindowEl;
}

export function setActiveWindowEl(el) {
  activeWindowEl = el;
}

export function clearMultiSelection() {
  multiSelectedWindows.forEach((el) => {
    if (el && el.classList) el.classList.remove('is-multi-selected');
  });
  multiSelectedWindows.clear();
}

export function setWindowMultiSelected(winEl, selected) {
  if (!winEl) return;
  if (selected) {
    multiSelectedWindows.add(winEl);
    winEl.classList.add('is-multi-selected');
  } else {
    multiSelectedWindows.delete(winEl);
    winEl.classList.remove('is-multi-selected');
  }
}

export function isWindowHidden(winEl) {
  return !winEl || winEl.classList.contains('hidden') || Boolean(winEl.closest('.hidden'));
}

export function cancelWindowSettle(winEl, flushPending = true) {
  if (!winEl) return;
  if (winEl._settleTimer) {
    clearTimeout(winEl._settleTimer);
    winEl._settleTimer = null;
  }
  if (flushPending && winEl._pendingPos) {
    winEl.style.transform = '';
    winEl.style.left = `${winEl._pendingPos.left}px`;
    winEl.style.top = `${winEl._pendingPos.top}px`;
  }
  winEl._pendingPos = null;
  winEl.classList.remove('is-settling');
}

function scheduleSettleClear(winEl, durationMs = 180) {
  if (!winEl) return;
  if (winEl._settleTimer) {
    clearTimeout(winEl._settleTimer);
  }
  winEl.classList.add('is-settling');
  winEl._settleTimer = setTimeout(() => {
    winEl.classList.remove('is-settling');
    winEl._settleTimer = null;
  }, durationMs);
}

export function triggerWindowOpenAnimation(winEl) {
  if (!winEl) return;
  winEl.classList.remove('is-opening');
  void winEl.offsetWidth;
  winEl.classList.add('is-opening');
  winEl.addEventListener('animationend', () => winEl.classList.remove('is-opening'), { once: true });
}

export function getClockWindowSpec() {
  return CLOCK_FACE_GRID_SPECS[state.clockFace || 'digital'] || CLOCK_FACE_GRID_SPECS.digital;
}

export function getVisibleCanvasHeight() {
  const canvas = document.getElementById('desktop-canvas');
  const topBarH = canvas ? canvas.offsetTop || 28 : 28;
  return Math.max(360, window.innerHeight - topBarH);
}

export function getHorizontalOverlap(leftA, widthA, leftB, widthB) {
  return Math.min(leftA + widthA, leftB + widthB) - Math.max(leftA, leftB);
}

export function persistWindowTop(winEl, left, top) {
  const stickyId = winEl.getAttribute('data-sticky-id');
  if (stickyId) {
    const note = state.stickyNotes.find((n) => n.id === stickyId);
    if (note) {
      note.left = left;
      note.top = top;
    }
  } else if (winEl.id && state.windowPositions) {
    const prevPos = state.windowPositions[winEl.id] || {};
    state.windowPositions[winEl.id] = {
      ...prevPos,
      left,
      top,
      zIndex: parseInt(winEl.style.zIndex, 10) || prevPos.zIndex || 16
    };
  }
}

/* Pulls any window or sticky note that is off-screen back into the visible viewport.
   CRITICAL: Never runs when minimized/hidden or at tiny viewports, and by default
   only clamps VISUALLY (persist = false) so minimizing or half-screening the browser
   NEVER overwrites the user's saved home positions! */
export function rescueOffscreenWindows(animate = false, persist = false) {
  if (document.hidden || document.visibilityState === 'hidden') return;
  const viewportW = document.documentElement.clientWidth || window.innerWidth;
  const rawWinH = window.innerHeight || document.documentElement.clientHeight || 0;
  if (viewportW < 360 || rawWinH < 240) return;

  const viewportH = getVisibleCanvasHeight();
  const margin = 24;
  let changed = false;

  document.querySelectorAll('.workspace-window').forEach((winEl) => {
    if (isWindowHidden(winEl)) return;
    cancelWindowSettle(winEl, true);
    const wWidth = winEl.offsetWidth || parseInt(winEl.style.width, 10) || 240;
    const wHeight = winEl.offsetHeight || parseInt(winEl.style.height, 10) || 120;
    const curLeft = parseInt(winEl.style.left, 10) || 24;
    const curTop = parseInt(winEl.style.top, 10) || 24;

    const maxLeft = Math.max(margin, snapFloorToGridVal(viewportW - wWidth - 12));
    const maxTop = Math.max(margin, snapFloorToGridVal(viewportH - Math.min(wHeight, viewportH - 36) - 12));

    let nextLeft = Math.min(maxLeft, Math.max(margin, curLeft));
    let nextTop = Math.min(maxTop, Math.max(margin, curTop));

    if (state.snapToGrid) {
      nextLeft = Math.min(maxLeft, Math.max(margin, snapToGridVal(nextLeft)));
      nextTop = Math.min(maxTop, Math.max(margin, snapToGridVal(nextTop)));
    }

    if (winEl.dataset.originTop) {
      const origT = parseInt(winEl.dataset.originTop, 10);
      if (Number.isFinite(origT) && origT > maxTop) {
        winEl.dataset.originTop = String(maxTop);
      }
    }

    if (nextLeft !== curLeft || nextTop !== curTop) {
      if (animate) scheduleSettleClear(winEl, 180);
      winEl.style.left = `${nextLeft}px`;
      winEl.style.top = `${nextTop}px`;
      if (persist) {
        persistWindowTop(winEl, nextLeft, nextTop);
        changed = true;
      }
    }
  });

  if (persist && changed) saveStateDebounced();
}

/* True 2D Column Reflow with Origin-Top Memory & Overlap Prevention:
   - Side-by-side windows below a wide box only collide against boxes overlapping them horizontally.
   - Remembers `dataset.originTop` so displaced boxes return when upper boxes shrink.
   - Prevents upper boxes from crushing lower boxes' titlebars when constrained by viewport height
     by compressing vertical gaps gracefully when tight, while still keeping all windows on-screen. */
export function reflowColumnOnHeightChange(sourceWin, prevH, nextH, animate = false) {
  if (!sourceWin || prevH === nextH) return;
  if (document.hidden || document.visibilityState === 'hidden') return;
  const viewportW = document.documentElement.clientWidth || window.innerWidth;
  const rawWinH = window.innerHeight || document.documentElement.clientHeight || 0;
  if (viewportW < 360 || rawWinH < 240) return;

  const step = Number(state.gridSize) || 24;
  const defaultGap = step;
  const viewportH = getVisibleCanvasHeight();
  const bottomMargin = 12;

  const srcLeft = parseInt(sourceWin.style.left, 10) || 0;
  const srcTop = parseInt(sourceWin.style.top, 10) || 0;
  const srcWidth = sourceWin.offsetWidth || parseInt(sourceWin.style.width, 10) || 312;

  const belowWindows = [];
  document.querySelectorAll('.workspace-window').forEach((winEl) => {
    if (winEl === sourceWin || isWindowHidden(winEl)) return;
    cancelWindowSettle(winEl, true);
    const wLeft = parseInt(winEl.style.left, 10) || 0;
    const wTop = parseInt(winEl.style.top, 10) || 0;
    const wWidth = winEl.offsetWidth || parseInt(winEl.style.width, 10) || 240;
    const wHeight = winEl.offsetHeight || parseInt(winEl.style.height, 10) || 120;

    if (getHorizontalOverlap(srcLeft, srcWidth, wLeft, wWidth) >= 24 && wTop > srcTop) {
      const originTop = winEl.dataset.originTop
        ? parseInt(winEl.dataset.originTop, 10)
        : wTop;
      belowWindows.push({
        winEl,
        wLeft,
        wTop,
        originTop: Number.isFinite(originTop) ? originTop : wTop,
        wWidth,
        wHeight
      });
    }
  });

  if (belowWindows.length === 0) return;

  belowWindows.sort((a, b) => a.originTop - b.originTop || a.wTop - b.wTop);

  // Determine whether standard 24px gaps fit cleanly in viewport; if very tight, compress gap to 0px
  // so lower windows stay on-screen WITHOUT their titlebars getting covered by the window above!
  const calcPlacement = (gapSize) => {
    const obstacles = [{ wLeft: srcLeft, wTop: srcTop, wWidth: srcWidth, wHeight: nextH }];
    let overflowPx = 0;
    const planned = belowWindows.map((item) => {
      let desiredTop = item.originTop;
      obstacles.forEach((obs) => {
        if (getHorizontalOverlap(item.wLeft, item.wWidth, obs.wLeft, obs.wWidth) >= 24) {
          const minTopBelowObs = obs.wTop + obs.wHeight + gapSize;
          if (desiredTop < minTopBelowObs) desiredTop = minTopBelowObs;
        }
      });
      const snapped = state.snapToGrid ? snapToGridVal(desiredTop) : desiredTop;
      const bottom = snapped + item.wHeight;
      if (bottom > viewportH - bottomMargin) {
        overflowPx = Math.max(overflowPx, bottom - (viewportH - bottomMargin));
      }
      obstacles.push({ wLeft: item.wLeft, wTop: snapped, wWidth: item.wWidth, wHeight: item.wHeight });
      return { item, desiredTop: snapped };
    });
    return { planned, overflowPx };
  };

  let chosen = calcPlacement(defaultGap);
  if (chosen.overflowPx > 0) {
    // Try zero gap (flush 24px grid packing) so boxes never overlap each other AND stay inside viewport
    const compact = calcPlacement(0);
    if (compact.overflowPx < chosen.overflowPx) {
      chosen = compact;
    }
  }

  chosen.planned.forEach(({ item, desiredTop }) => {
    const maxAllowedTop = Math.max(
      24,
      state.snapToGrid
        ? snapFloorToGridVal(viewportH - Math.min(item.wHeight, viewportH - 36) - bottomMargin)
        : viewportH - Math.min(item.wHeight, viewportH - 36) - bottomMargin
    );

    const finalTop = Math.max(24, Math.min(desiredTop, maxAllowedTop));

    if (finalTop > item.originTop) {
      item.winEl.dataset.originTop = String(item.originTop);
    } else {
      delete item.winEl.dataset.originTop;
    }

    if (finalTop !== item.wTop) {
      if (animate) scheduleSettleClear(item.winEl, 180);
      item.winEl.style.top = `${finalTop}px`;
      item.wTop = finalTop;
      // Keep user's true saved home position intact in state.windowPositions!
      // Temporary reflow displacement is remembered via originTop and re-resolved cleanly on load/resize.
    }
  });
}

export function resolveColumnOverlaps() {
  if (document.hidden || document.visibilityState === 'hidden') return;
  const visible = Array.from(document.querySelectorAll('.workspace-window')).filter(
    (el) => !isWindowHidden(el)
  );
  visible.sort(
    (a, b) => (parseInt(a.style.top, 10) || 0) - (parseInt(b.style.top, 10) || 0)
  );

  visible.forEach((srcWin) => {
    const srcLeft = parseInt(srcWin.style.left, 10) || 0;
    const srcTop = parseInt(srcWin.style.top, 10) || 0;
    const srcWidth = srcWin.offsetWidth || parseInt(srcWin.style.width, 10) || 240;
    const srcHeight = srcWin.offsetHeight || parseInt(srcWin.style.height, 10) || 120;

    const hasActualOverlap = visible.some((other) => {
      if (other === srcWin) return false;
      const oLeft = parseInt(other.style.left, 10) || 0;
      const oTop = parseInt(other.style.top, 10) || 0;
      const oWidth = other.offsetWidth || parseInt(other.style.width, 10) || 240;
      return (
        getHorizontalOverlap(srcLeft, srcWidth, oLeft, oWidth) >= 24 &&
        oTop > srcTop &&
        oTop < srcTop + srcHeight
      );
    });

    if (hasActualOverlap) {
      reflowColumnOnHeightChange(srcWin, 0, srcHeight, false);
    }
  });
}

export function syncClockWindowSizeAndReflow(animate = false) {
  const clockWin = document.getElementById('win-clock');
  if (!clockWin) return;
  if (clockWin.classList.contains('is-shaded')) {
    clockWin.style.height = '24px';
    return;
  }

  const spec = getClockWindowSpec();
  const prevH = parseInt(clockWin.style.height, 10) || clockWin.offsetHeight || 120;
  const nextH = spec.height;

  if (animate && prevH !== nextH) {
    scheduleSettleClear(clockWin, 180);
  }

  clockWin.style.width = `${spec.width}px`;
  clockWin.style.height = `${nextH}px`;

  if (prevH !== nextH) {
    reflowColumnOnHeightChange(clockWin, prevH, nextH, animate);
  }
}

export function syncWindowHeightToGrid(winEl, animateReflow = false, skipReflow = false) {
  if (isWindowHidden(winEl)) return;
  const prevH = parseInt(winEl.style.height, 10) || winEl.offsetHeight || 0;

  if (winEl.classList.contains('is-shaded')) {
    winEl.style.height = '24px';
    if (!skipReflow && prevH > 24) reflowColumnOnHeightChange(winEl, prevH, 24, animateReflow);
    return;
  }

  if (winEl.id === 'win-clock') {
    const spec = getClockWindowSpec();
    winEl.style.width = `${spec.width}px`;
    winEl.style.height = `${spec.height}px`;
    if (!skipReflow && prevH && prevH !== spec.height) {
      reflowColumnOnHeightChange(winEl, prevH, spec.height, animateReflow);
    }
    return;
  }

  const fixedSpec = FIXED_GRID_WINDOWS[winEl.id];
  if (fixedSpec) {
    winEl.style.width = `${fixedSpec.width}px`;
    winEl.style.height = `${fixedSpec.height}px`;
    return;
  }

  if (winEl.id === 'win-weather') {
    const inlineForm = document.getElementById('weather-inline-form');
    const isFormOpen = inlineForm && !inlineForm.classList.contains('hidden');
    const nextH = isFormOpen ? 216 : 192;
    winEl.style.width = '312px';
    winEl.style.height = `${nextH}px`;
    if (!skipReflow && prevH && prevH !== nextH) {
      reflowColumnOnHeightChange(winEl, prevH, nextH, animateReflow);
    }
    return;
  }

  if (winEl.classList.contains('sticky-widget')) {
    winEl.style.width = '240px';
    winEl.style.height = '216px';
    return;
  }

  const viewportH = getVisibleCanvasHeight();
  const winTop = parseInt(winEl.style.top, 10) || 24;
  const maxFitH = Math.max(144, snapFloorToGridVal(viewportH - winTop - 12));

  if (
    winEl.id === 'win-quicklinks' &&
    state.quicklinksSize &&
    Number.isFinite(Number(state.quicklinksSize.height)) &&
    Number(state.quicklinksSize.height) >= 120
  ) {
    const targetW = snapToGridVal(Math.max(288, Number(state.quicklinksSize.width) || 624));
    const targetH = Math.min(maxFitH, snapToGridVal(Math.max(120, Number(state.quicklinksSize.height))));
    winEl.style.width = `${targetW}px`;
    winEl.style.height = `${targetH}px`;
    winEl.style.setProperty('--ql-max-h', 'none');
    if (!skipReflow && prevH && prevH !== targetH) {
      reflowColumnOnHeightChange(winEl, prevH, targetH, animateReflow);
    }
    return;
  }

  const step = Number(state.gridSize) || 24;
  if (winEl.id === 'win-quicklinks') {
    winEl.style.setProperty('--ql-max-h', `${Math.max(120, maxFitH - 56)}px`);
  }
  winEl.style.height = 'auto';
  const naturalH = winEl.offsetHeight;
  const rem = naturalH % step;
  let snappedH =
    rem === 0
      ? naturalH
      : rem <= 2
      ? Math.max(step * 4, naturalH - rem)
      : naturalH + (step - rem);

  if (winEl.id === 'win-quicklinks' && snappedH > maxFitH) {
    snappedH = maxFitH;
  }

  winEl.style.height = `${snappedH}px`;

  // Lift expanding Calendar up if its open drawer overflows viewport bottom; restore when it closes
  if (winEl.id === 'win-calendar') {
    if (winTop + snappedH > viewportH - 8) {
      if (!winEl.dataset.preLiftTop) {
        winEl.dataset.preLiftTop = String(winTop);
      }
      const liftedTop = Math.max(24, snapFloorToGridVal(viewportH - snappedH - 12));
      winEl.style.top = `${liftedTop}px`;
    } else if (winEl.dataset.preLiftTop && snappedH < prevH) {
      const origTop = parseInt(winEl.dataset.preLiftTop, 10);
      delete winEl.dataset.preLiftTop;
      if (Number.isFinite(origTop) && origTop + snappedH <= viewportH - 8) {
        winEl.style.top = `${origTop}px`;
      }
    }
  }

  if (!skipReflow && prevH && prevH !== snappedH) {
    reflowColumnOnHeightChange(winEl, prevH, snappedH, animateReflow);
  }
}

export function syncAllWindowsToGrid() {
  if (document.hidden || document.visibilityState === 'hidden') return;
  const viewportW = document.documentElement.clientWidth || window.innerWidth;
  const rawWinH = window.innerHeight || document.documentElement.clientHeight || 0;
  if (viewportW < 360 || rawWinH < 240) return;

  document.querySelectorAll('.workspace-window').forEach((winEl) => {
    syncWindowHeightToGrid(winEl, false, true);
  });
  resolveColumnOverlaps();
  rescueOffscreenWindows(false, false);
}

/* Re-applies the user's saved home positions after a viewport resize/unminimize,
   resolves tall-widget overlaps, then visually clamps only if current viewport is smaller. */
export function restoreLayoutForCurrentViewport() {
  if (document.hidden || document.visibilityState === 'hidden') return;
  const viewportW = document.documentElement.clientWidth || window.innerWidth;
  const rawWinH = window.innerHeight || document.documentElement.clientHeight || 0;
  if (viewportW < 360 || rawWinH < 240) return;

  document.querySelectorAll('.workspace-window').forEach((el) => {
    cancelWindowSettle(el, false);
    delete el.dataset.originTop;
    delete el.dataset.preLiftTop;
  });

  restoreWindowPositions(false);

  const stickyWidgets = new Map();
  document.querySelectorAll('.sticky-widget').forEach((el) => {
    const sid = el.getAttribute('data-sticky-id');
    if (sid) stickyWidgets.set(sid, el);
  });
  (state.stickyNotes || []).forEach((note) => {
    const widget = stickyWidgets.get(note.id);
    if (!widget) return;
    const rawLeft = Math.max(8, Number(note.left) || 24);
    const rawTop = Math.max(8, Number(note.top) || 384);
    const safeLeft = state.snapToGrid ? Math.max(24, snapToGridVal(rawLeft)) : rawLeft;
    const safeTop = state.snapToGrid ? Math.max(24, snapToGridVal(rawTop)) : rawTop;
    widget.style.left = `${safeLeft}px`;
    widget.style.top = `${safeTop}px`;
  });

  syncAllWindowsToGrid();
}

export function getContainerMetrics() {
  const canvas = document.getElementById('desktop-canvas');
  const topBarH = canvas ? canvas.offsetTop || 28 : 28;
  const canvasW = document.documentElement.clientWidth || window.innerWidth;
  const canvasH = Math.max(360, window.innerHeight - topBarH);
  return { winW: window.innerWidth, winH: window.innerHeight, canvasW, canvasH };
}

export function getWindowClampBounds(winEl, cachedMetrics) {
  const isFixedPopup = winEl.classList.contains('fixed') || (winEl.id && winEl.id.startsWith('popup-'));
  const margin = 8;
  const m = cachedMetrics || getContainerMetrics();

  const containerW = isFixedPopup ? m.winW : m.canvasW;
  const containerH = isFixedPopup ? m.winH : m.canvasH;
  const elW = winEl.offsetWidth || 260;
  const elH = winEl.offsetHeight || 120;

  const minLeft = margin;
  const minTop = margin;
  const maxLeft = Math.max(minLeft, containerW - elW - margin);
  const maxTop = Math.max(minTop, containerH - Math.min(elH, containerH - margin * 2) - margin);

  return { minLeft, minTop, maxLeft, maxTop };
}

export function clampCoordsWithBounds(left, top, bounds, useGrid = false) {
  const { minLeft, minTop, maxLeft, maxTop } = bounds;
  const step = Number(state.gridSize) || 24;

  let nextLeft = Math.min(Math.max(minLeft, left), maxLeft);
  let nextTop = Math.min(Math.max(minTop, top), maxTop);

  if (useGrid) {
    nextLeft = Math.round(nextLeft / step) * step;
    nextTop = Math.round(nextTop / step) * step;
    if (nextLeft > maxLeft) nextLeft = Math.max(minLeft, Math.floor(maxLeft / step) * step);
    if (nextTop > maxTop) nextTop = Math.max(minTop, Math.floor(maxTop / step) * step);
    nextLeft = Math.min(Math.max(minLeft, nextLeft), maxLeft);
    nextTop = Math.min(Math.max(minTop, nextTop), maxTop);
  }

  return { left: nextLeft, top: nextTop };
}

export function getNextTopZIndex() {
  document.querySelectorAll('.workspace-window').forEach((el) => {
    const z = parseInt(el.style.zIndex, 10);
    if (Number.isFinite(z) && z < 600 && z > topZIndex) {
      topZIndex = z;
    }
  });
  topZIndex += 1;
  return topZIndex;
}

export function bumpTopZIndex(val) {
  if (Number.isFinite(val) && val < 600 && val > topZIndex) {
    topZIndex = val;
  }
}

export function bringWindowToFront(winEl) {
  if (!winEl) return;
  const isPopup = winEl.id && winEl.id.startsWith('popup-');
  const currentZ = parseInt(winEl.style.zIndex, 10) || 0;

  let maxOtherZ = 0;
  if (!isPopup) {
    document.querySelectorAll('.workspace-window').forEach((w) => {
      if (w !== winEl) {
        const wz = parseInt(w.style.zIndex, 10) || 0;
        if (wz < 600 && wz > maxOtherZ) maxOtherZ = wz;
      }
    });
  }

  if (activeWindowEl === winEl && (isPopup || currentZ > maxOtherZ)) {
    return;
  }

  document.querySelectorAll('.win80-window.is-active, .sticky-widget.is-active').forEach((w) => {
    if (w !== winEl) w.classList.remove('is-active');
  });

  winEl.classList.add('is-active');
  activeWindowEl = winEl;

  let appliedZ;
  if (isPopup) {
    popupZIndex += 1;
    appliedZ = popupZIndex;
  } else {
    appliedZ = getNextTopZIndex();
  }
  winEl.style.zIndex = String(appliedZ);

  const stickyId = winEl.getAttribute('data-sticky-id');
  if (stickyId) {
    const targetNote = state.stickyNotes.find((n) => n.id === stickyId);
    if (targetNote) {
      targetNote.zIndex = appliedZ;
      saveStateDebounced();
    }
  } else if (!isPopup && winEl.id && state.windowPositions) {
    const prevPos = state.windowPositions[winEl.id] || {};
    const savedLeft = Number.isFinite(Number(prevPos.left))
      ? Number(prevPos.left)
      : parseInt(winEl.style.left, 10) || 24;
    const savedTop = Number.isFinite(Number(prevPos.top))
      ? Number(prevPos.top)
      : parseInt(winEl.style.top, 10) || 24;
    state.windowPositions[winEl.id] = {
      left: savedLeft,
      top: savedTop,
      zIndex: appliedZ
    };
    saveStateDebounced();
  }
}

export function restoreWindowPositions(animate = false) {
  Object.entries(state.windowPositions || {}).forEach(([id, pos]) => {
    const el = document.getElementById(id);
    if (!el || !pos) return;
    cancelWindowSettle(el, false);
    const rawLeft = Math.max(8, Number(pos.left) || 24);
    const rawTop = Math.max(8, Number(pos.top) || 24);
    const isPopup = el.id && el.id.startsWith('popup-');
    const safeLeft = state.snapToGrid && !isPopup ? Math.max(24, snapToGridVal(rawLeft)) : rawLeft;
    const safeTop = state.snapToGrid && !isPopup ? Math.max(24, snapToGridVal(rawTop)) : rawTop;

    if (animate) scheduleSettleClear(el, 260);
    el.style.left = `${safeLeft}px`;
    el.style.top = `${safeTop}px`;
    el.style.transform = '';
    if (pos.zIndex) {
      el.style.zIndex = String(pos.zIndex);
      if (!isPopup) {
        bumpTopZIndex(Number(pos.zIndex) || 20);
      }
    }
  });
}

/* Leak-free drag handler: attaches window move/up listeners ONLY while dragging */
export function attachDragBehavior(targetWin, handle, onSavePosition) {
  const ghost = document.getElementById('grid-snap-ghost');
  let dragging = false;
  let moved = false;
  let startX = 0;
  let startY = 0;
  let startLeft = 0;
  let startTop = 0;
  let cachedBounds = { minLeft: 8, minTop: 8, maxLeft: 0, maxTop: 0 };
  let isWorkspaceWin = false;
  let ghostVisible = false;
  let rafId = null;
  let rawLeft = 0;
  let rawTop = 0;
  let pendingLeft = 0;
  let pendingTop = 0;
  let groupDragItems = null;
  let groupDeltaBounds = null;

  targetWin.addEventListener('pointerdown', () => bringWindowToFront(targetWin), { passive: true });

  // Double-click titlebar to shade/unshade standard workspace windows
  if (targetWin.id && targetWin.classList.contains('win80-window') && targetWin.classList.contains('workspace-window')) {
    handle.addEventListener('dblclick', (e) => {
      if (e.target.closest('button')) return;
      if (!state.shadedWindows) state.shadedWindows = {};
      const nextShaded = !targetWin.classList.contains('is-shaded');
      targetWin.classList.toggle('is-shaded', nextShaded);
      state.shadedWindows[targetWin.id] = nextShaded;
      playWindowShadeSfx(nextShaded);
      syncWindowHeightToGrid(targetWin, true);
      if (!nextShaded) {
        rescueOffscreenWindows(true);
        targetWin.dispatchEvent(new CustomEvent('win-unshaded'));
      }
      saveState();
    });
  }

  const onWindowDragMove = (e) => {
    if (!dragging) return;
    if (!moved && Math.hypot(e.clientX - startX, e.clientY - startY) >= 3) {
      moved = true;
    }
    const shouldSnap = state.snapToGrid && !e.shiftKey;

    if (groupDragItems && groupDeltaBounds) {
      const clampedDx = Math.max(groupDeltaBounds.minDx, Math.min(groupDeltaBounds.maxDx, e.clientX - startX));
      const clampedDy = Math.max(groupDeltaBounds.minDy, Math.min(groupDeltaBounds.maxDy, e.clientY - startY));
      rawLeft = startLeft + clampedDx;
      rawTop = startTop + clampedDy;

      const snapped = clampCoordsWithBounds(rawLeft, rawTop, cachedBounds, shouldSnap);
      const snapDx = Math.max(groupDeltaBounds.minDx, Math.min(groupDeltaBounds.maxDx, snapped.left - startLeft));
      const snapDy = Math.max(groupDeltaBounds.minDy, Math.min(groupDeltaBounds.maxDy, snapped.top - startTop));
      pendingLeft = startLeft + snapDx;
      pendingTop = startTop + snapDy;
    } else {
      rawLeft = Math.max(cachedBounds.minLeft, Math.min(cachedBounds.maxLeft, startLeft + (e.clientX - startX)));
      rawTop = Math.max(cachedBounds.minTop, Math.min(cachedBounds.maxTop, startTop + (e.clientY - startY)));
      const clamped = clampCoordsWithBounds(rawLeft, rawTop, cachedBounds, shouldSnap);
      pendingLeft = clamped.left;
      pendingTop = clamped.top;
    }

    if (!rafId) {
      rafId = requestAnimationFrame(() => {
        rafId = null;
        if (!dragging) return;
        const dx = rawLeft - startLeft;
        const dy = rawTop - startTop;

        if (groupDragItems) {
          groupDragItems.forEach((item) => {
            item.el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
          });
        } else {
          targetWin.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
        }

        if (ghost && state.snapToGrid && isWorkspaceWin) {
          if (!ghostVisible) {
            ghost.classList.remove('hidden');
            ghostVisible = true;
          }
          ghost.style.transform = `translate3d(${pendingLeft}px, ${pendingTop}px, 0)`;
        }
      });
    }
  };

  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    window.removeEventListener('pointermove', onWindowDragMove);
    window.removeEventListener('pointerup', endDrag);
    window.removeEventListener('pointercancel', endDrag);

    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }

    if (ghost && ghostVisible) {
      ghost.classList.add('hidden');
      ghost.style.transform = '';
      ghostVisible = false;
    }

    const settleDx = pendingLeft - startLeft;
    const settleDy = pendingTop - startTop;
    const needsGlide = Math.abs(rawLeft - pendingLeft) > 1 || Math.abs(rawTop - pendingTop) > 1;

    if (groupDragItems && groupDragItems.length > 1) {
      const itemsToSettle = groupDragItems.slice();
      groupDragItems = null;
      groupDeltaBounds = null;

      itemsToSettle.forEach((item) => {
        item.el.classList.remove('is-dragging');
        const finalL = item.startLeft + settleDx;
        const finalT = item.startTop + settleDy;

        if (needsGlide) {
          cancelWindowSettle(item.el, false);
          item.el._pendingPos = { left: finalL, top: finalT };
          item.el.classList.add('is-settling');
          item.el.style.transform = `translate3d(${settleDx}px, ${settleDy}px, 0)`;
          item.el._settleTimer = setTimeout(() => {
            item.el.classList.remove('is-settling');
            item.el.style.transform = '';
            item.el.style.left = `${finalL}px`;
            item.el.style.top = `${finalT}px`;
            item.el._pendingPos = null;
            item.el._settleTimer = null;
          }, 185);
        } else {
          cancelWindowSettle(item.el, false);
          item.el.style.transform = '';
          item.el.style.left = `${finalL}px`;
          item.el.style.top = `${finalT}px`;
        }
        persistWindowTop(item.el, finalL, finalT);
      });

      if (moved) saveState();
      return;
    }

    targetWin.classList.remove('is-dragging');

    if (needsGlide) {
      cancelWindowSettle(targetWin, false);
      targetWin._pendingPos = { left: pendingLeft, top: pendingTop };
      targetWin.classList.add('is-settling');
      targetWin.style.transform = `translate3d(${settleDx}px, ${settleDy}px, 0)`;
      targetWin._settleTimer = setTimeout(() => {
        targetWin.classList.remove('is-settling');
        targetWin.style.transform = '';
        targetWin.style.left = `${pendingLeft}px`;
        targetWin.style.top = `${pendingTop}px`;
        targetWin._pendingPos = null;
        targetWin._settleTimer = null;
      }, 185);
    } else {
      cancelWindowSettle(targetWin, false);
      targetWin.style.transform = '';
      targetWin.style.left = `${pendingLeft}px`;
      targetWin.style.top = `${pendingTop}px`;
    }

    // If user simply clicked empty area inside Search window body, focus the search input!
    if (!moved && targetWin.id === 'win-search' && !targetWin.classList.contains('is-shaded')) {
      const searchInput = document.getElementById('search-input');
      if (searchInput) searchInput.focus({ preventScroll: true });
    }

    if (moved) {
      const finalZ = parseInt(targetWin.style.zIndex, 10) || 20;
      onSavePosition(pendingLeft, pendingTop, finalZ);
      saveState();
    }
  };

  const startWindowDrag = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    if (
      e.target.closest(
        'button, input, textarea, select, a, label, canvas, .win80-resize-grip, .cal-cell, .suggestion-row, .suggestion-footer-row, .quicklink-tile, .quicklink-add-tile'
      )
    ) {
      return;
    }
    e.preventDefault();
    isWorkspaceWin = targetWin.classList.contains('workspace-window');

    if (e.shiftKey && isWorkspaceWin) {
      if (
        multiSelectedWindows.size === 0 &&
        activeWindowEl &&
        activeWindowEl !== targetWin &&
        activeWindowEl.classList.contains('workspace-window')
      ) {
        setWindowMultiSelected(activeWindowEl, true);
      }
      const nextSelected = !multiSelectedWindows.has(targetWin);
      setWindowMultiSelected(targetWin, nextSelected);
      if (!nextSelected) return;
    } else if (!multiSelectedWindows.has(targetWin)) {
      clearMultiSelection();
    }

    cancelWindowSettle(targetWin, true);

    dragging = true;
    moved = false;
    ghostVisible = false;
    bringWindowToFront(targetWin);
    startX = e.clientX;
    startY = e.clientY;
    startLeft = parseInt(targetWin.style.left, 10) || targetWin.offsetLeft || 0;
    startTop = parseInt(targetWin.style.top, 10) || targetWin.offsetTop || 0;
    const winWidth = targetWin.offsetWidth;
    const winHeight = targetWin.offsetHeight;
    delete targetWin.dataset.originTop;
    delete targetWin.dataset.preLiftTop;

    const metrics = getContainerMetrics();
    cachedBounds = getWindowClampBounds(targetWin, metrics);

    const activeMultiList = Array.from(multiSelectedWindows).filter(
      (el) => el && el.isConnected && !isWindowHidden(el)
    );

    if (isWorkspaceWin && activeMultiList.length > 1 && multiSelectedWindows.has(targetWin)) {
      let minDx = -Infinity;
      let maxDx = Infinity;
      let minDy = -Infinity;
      let maxDy = Infinity;

      groupDragItems = activeMultiList.map((el) => {
        cancelWindowSettle(el, true);
        el.classList.add('is-dragging');
        delete el.dataset.originTop;
        delete el.dataset.preLiftTop;
        const sL = parseInt(el.style.left, 10) || el.offsetLeft || 0;
        const sT = parseInt(el.style.top, 10) || el.offsetTop || 0;
        const b = getWindowClampBounds(el, metrics);
        minDx = Math.max(minDx, b.minLeft - sL);
        maxDx = Math.min(maxDx, b.maxLeft - sL);
        minDy = Math.max(minDy, b.minTop - sT);
        maxDy = Math.min(maxDy, b.maxTop - sT);
        return { el, startLeft: sL, startTop: sT, bounds: b };
      });

      if (minDx > maxDx) { minDx = 0; maxDx = 0; }
      if (minDy > maxDy) { minDy = 0; maxDy = 0; }
      groupDeltaBounds = { minDx, maxDx, minDy, maxDy };
    } else {
      groupDragItems = null;
      groupDeltaBounds = null;
      targetWin.classList.add('is-dragging');
    }

    rawLeft = Math.min(Math.max(cachedBounds.minLeft, startLeft), cachedBounds.maxLeft);
    rawTop = Math.min(Math.max(cachedBounds.minTop, startTop), cachedBounds.maxTop);
    pendingLeft = rawLeft;
    pendingTop = rawTop;

    if (ghost && state.snapToGrid && isWorkspaceWin) {
      ghost.style.left = '0px';
      ghost.style.top = '0px';
      ghost.style.width = `${winWidth}px`;
      ghost.style.height = `${winHeight}px`;
      ghost.style.transform = `translate3d(${pendingLeft}px, ${pendingTop}px, 0)`;
    }

    window.addEventListener('pointermove', onWindowDragMove, { passive: true });
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
  };

  handle.addEventListener('pointerdown', startWindowDrag);
  targetWin.addEventListener('pointerdown', (e) => {
    if (e.target === handle || handle.contains(e.target)) return;
    startWindowDrag(e);
  });
}

export function initDraggableWindows() {
  activeWindowEl = document.getElementById('win-search');

  document.querySelectorAll('[data-close-win]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const el = document.getElementById(btn.getAttribute('data-close-win'));
      if (el) el.classList.add('hidden');
    });
  });

  document.querySelectorAll('[data-drag-handle]').forEach((handle) => {
    const targetWin = document.getElementById(handle.getAttribute('data-drag-handle'));
    if (!targetWin) return;
    attachDragBehavior(targetWin, handle, (left, top, zIndex) => {
      state.windowPositions[targetWin.id] = { left, top, zIndex };
    });
  });
}

export function initDesktopMarquee() {
  const desktopCanvasEl = document.getElementById('desktop-canvas');
  const marqueeBoxEl = document.getElementById('desktop-marquee-box');
  if (!desktopCanvasEl) return;

  let isMarqueeSelecting = false;
  let marqueeMoved = false;
  let marqueeStartClientX = 0;
  let marqueeStartClientY = 0;
  let marqueeOriginX = 0;
  let marqueeOriginY = 0;

  const onMarqueeMove = (e) => {
    if (!isMarqueeSelecting) return;
    const dist = Math.hypot(e.clientX - marqueeStartClientX, e.clientY - marqueeStartClientY);
    if (!marqueeMoved && dist < 4) return;
    marqueeMoved = true;

    const rect = desktopCanvasEl.getBoundingClientRect();
    const curX = e.clientX - rect.left + desktopCanvasEl.scrollLeft;
    const curY = e.clientY - rect.top + desktopCanvasEl.scrollTop;

    const left = Math.min(marqueeOriginX, curX);
    const top = Math.min(marqueeOriginY, curY);
    const width = Math.abs(curX - marqueeOriginX);
    const height = Math.abs(curY - marqueeOriginY);

    if (marqueeBoxEl) {
      marqueeBoxEl.classList.remove('hidden');
      marqueeBoxEl.style.left = `${Math.round(left)}px`;
      marqueeBoxEl.style.top = `${Math.round(top)}px`;
      marqueeBoxEl.style.width = `${Math.round(width)}px`;
      marqueeBoxEl.style.height = `${Math.round(height)}px`;
    }

    const mRight = left + width;
    const mBottom = top + height;

    document.querySelectorAll('.workspace-window').forEach((winEl) => {
      if (isWindowHidden(winEl)) return;
      const wLeft = parseInt(winEl.style.left, 10) || winEl.offsetLeft || 0;
      const wTop = parseInt(winEl.style.top, 10) || winEl.offsetTop || 0;
      const wRight = wLeft + (winEl.offsetWidth || 240);
      const wBottom = wTop + (winEl.offsetHeight || 120);

      const intersects = wLeft < mRight && wRight > left && wTop < mBottom && wBottom > top;
      setWindowMultiSelected(winEl, intersects);
    });
  };

  const finishMarqueeSelect = () => {
    if (!isMarqueeSelecting) return;
    isMarqueeSelecting = false;
    window.removeEventListener('pointermove', onMarqueeMove);
    window.removeEventListener('pointerup', finishMarqueeSelect);
    window.removeEventListener('pointercancel', finishMarqueeSelect);
    if (marqueeBoxEl) marqueeBoxEl.classList.add('hidden');
    if (!marqueeMoved) {
      clearMultiSelection();
      bringWindowToFront(document.getElementById('win-search'));
    }
  };

  desktopCanvasEl.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    if (e.target !== desktopCanvasEl) return;

    if (document.activeElement && document.activeElement !== document.body) {
      document.activeElement.blur();
    }

    if (!e.shiftKey) {
      clearMultiSelection();
    }

    const rect = desktopCanvasEl.getBoundingClientRect();
    isMarqueeSelecting = true;
    marqueeMoved = false;
    marqueeStartClientX = e.clientX;
    marqueeStartClientY = e.clientY;
    marqueeOriginX = e.clientX - rect.left + desktopCanvasEl.scrollLeft;
    marqueeOriginY = e.clientY - rect.top + desktopCanvasEl.scrollTop;

    if (marqueeBoxEl) {
      marqueeBoxEl.style.left = `${marqueeOriginX}px`;
      marqueeBoxEl.style.top = `${marqueeOriginY}px`;
      marqueeBoxEl.style.width = '0px';
      marqueeBoxEl.style.height = '0px';
    }

    window.addEventListener('pointermove', onMarqueeMove, { passive: true });
    window.addEventListener('pointerup', finishMarqueeSelect);
    window.addEventListener('pointercancel', finishMarqueeSelect);
  });
}
