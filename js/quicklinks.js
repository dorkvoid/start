/* ==========================================================================
   QUICKLINKS, GROUPS, DRAG-AND-DROP REORDERING, FAVICON CACHE,
   UNIVERSAL JSON IMPORT/EXPORT & STANDALONE BAKED HTML GENERATOR
   ========================================================================== */

import { GROUP_COLOR_PRESETS, PIXEL_X_SVG, DEFAULT_STATE } from './constants.js';
import {
  state,
  replaceState,
  saveState,
  saveStateDebounced,
  normalizeGroups,
  normalizeStickyNotes,
  normalizeUrl,
  deriveDomainTitle,
  escapeHtml,
  applyPreferencesToDOM,
  snapToGridVal,
  snapFloorToGridVal,
  copyTextToClipboard
} from './state.js';
import {
  bringWindowToFront,
  syncWindowHeightToGrid,
  getContainerMetrics,
  getVisibleCanvasHeight,
  reflowColumnOnHeightChange,
  restoreWindowPositions,
  cancelWindowSettle,
  triggerWindowOpenAnimation
} from './windows.js';
import { playUiClickSfx } from './audio.js';
import { MAC_ICONS } from './icons.js';

let editLinksMode = false;
let renamingGroupName = null;
let draggedQuicklinkId = null;
let draggedGroupName = null;
let quicklinksHooks = {};

const faviconTemplateCache = new Map();
const failedFaviconHosts = new Set();

export function setQuicklinksHooks(next) {
  quicklinksHooks = { ...quicklinksHooks, ...next };
}

export function isDraggingQuicklinkOrGroup() {
  return Boolean(draggedQuicklinkId || draggedGroupName);
}

function getFaviconNode(linkUrl) {
  try {
    const u = new URL(linkUrl);
    const host = u.hostname.toLowerCase();
    if (!host || failedFaviconHosts.has(host)) return null;

    const attachErrorHandler = (imgEl) => {
      imgEl.onerror = () => {
        failedFaviconHosts.add(host);
        faviconTemplateCache.delete(host);
        imgEl.remove();
      };
      return imgEl;
    };

    if (faviconTemplateCache.has(host)) {
      const cachedImg = faviconTemplateCache.get(host).cloneNode(false);
      cachedImg.setAttribute('draggable', 'false');
      return attachErrorHandler(cachedImg);
    }

    const img = document.createElement('img');
    img.src = `https://icons.duckduckgo.com/ip3/${encodeURIComponent(host)}.ico`;
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.setAttribute('draggable', 'false');
    img.className = 'quicklink-favicon';

    faviconTemplateCache.set(host, img);
    return attachErrorHandler(img.cloneNode(false));
  } catch {
    return null;
  }
}

function moveGroupByOffset(groupName, offset) {
  const idx = state.groups.findIndex((g) => g.toLowerCase() === groupName.toLowerCase());
  if (idx === -1) return;
  const targetIdx = idx + offset;
  if (targetIdx < 0 || targetIdx >= state.groups.length) return;
  const [moved] = state.groups.splice(idx, 1);
  state.groups.splice(targetIdx, 0, moved);
  saveState();
  renderQuicklinks();
}

function reorderGroupByDrop(sourceGroup, targetGroup) {
  if (!sourceGroup || !targetGroup || sourceGroup.toLowerCase() === targetGroup.toLowerCase()) return;
  const fromIdx = state.groups.findIndex((g) => g.toLowerCase() === sourceGroup.toLowerCase());
  const toIdx = state.groups.findIndex((g) => g.toLowerCase() === targetGroup.toLowerCase());
  if (fromIdx === -1 || toIdx === -1) return;
  const [moved] = state.groups.splice(fromIdx, 1);
  state.groups.splice(toIdx, 0, moved);
  saveState();
  renderQuicklinks();
}

function relocateQuicklinkByDrop(draggedId, targetLinkId, targetGroupName) {
  if (!draggedId || draggedId === targetLinkId) return;
  const fromIdx = state.quicklinks.findIndex((q) => q.id === draggedId);
  if (fromIdx === -1) return;

  const [movedItem] = state.quicklinks.splice(fromIdx, 1);
  if (typeof targetGroupName === 'string') {
    movedItem.category = targetGroupName;
  }

  if (targetLinkId) {
    const toIdx = state.quicklinks.findIndex((q) => q.id === targetLinkId);
    if (toIdx !== -1) {
      movedItem.category =
        typeof targetGroupName === 'string'
          ? targetGroupName
          : state.quicklinks[toIdx].category || '';
      state.quicklinks.splice(toIdx, 0, movedItem);
    } else {
      state.quicklinks.push(movedItem);
    }
  } else {
    state.quicklinks.push(movedItem);
  }

  saveState();
  renderQuicklinks();
}

export function openLinkEditor(editId, defaultGroup) {
  const win = document.getElementById('popup-link-editor');
  const titleEl = document.getElementById('link-editor-title');
  const idInput = document.getElementById('link-edit-id');
  const nameInput = document.getElementById('link-title-input');
  const urlInput = document.getElementById('link-url-input');
  const groupSelect = document.getElementById('link-group-select');
  const groupFieldWrapper = groupSelect ? groupSelect.parentElement : null;
  const delBtn = document.getElementById('delete-link-in-modal-btn');

  state.groups = normalizeGroups(state.groups, state.quicklinks);
  groupSelect.innerHTML = '';

  if (state.groups.length === 0) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = '(Ungrouped)';
    groupSelect.appendChild(opt);
    if (groupFieldWrapper) groupFieldWrapper.classList.add('hidden');
  } else {
    if (groupFieldWrapper) groupFieldWrapper.classList.remove('hidden');
    state.groups.forEach((g) => {
      const opt = document.createElement('option');
      opt.value = g;
      opt.textContent = g;
      groupSelect.appendChild(opt);
    });
  }

  const existing = editId ? state.quicklinks.find((q) => q.id === editId) : null;
  if (existing) {
    titleEl.textContent = 'EDIT LINK';
    idInput.value = existing.id;
    nameInput.value = existing.title;
    urlInput.value = existing.url;
    groupSelect.value = existing.category || state.groups[0] || '';
    delBtn.classList.remove('hidden');
  } else {
    titleEl.textContent = 'ADD LINK';
    idInput.value = '';
    nameInput.value = '';
    urlInput.value = '';
    groupSelect.value = defaultGroup !== undefined ? defaultGroup : state.groups[0] || '';
    delBtn.classList.add('hidden');
  }

  win.classList.remove('hidden');
  triggerWindowOpenAnimation(win);
  bringWindowToFront(win);
  setTimeout(() => nameInput.focus(), 20);
}

function createQuicklinkTileElement(item, groupName) {
  const tile = document.createElement(editLinksMode ? 'div' : 'a');
  tile.className = 'quicklink-tile';
  tile.setAttribute('data-link-id', item.id);
  let didDragLink = false;

  if (!editLinksMode) {
    tile.href = item.url;
    if (state.openInNewTab) {
      tile.target = '_blank';
      tile.rel = 'noopener noreferrer';
    }
    tile.addEventListener('click', (e) => {
      if (didDragLink) {
        e.preventDefault();
        didDragLink = false;
        return;
      }
      item.clicks = (Number(item.clicks) || 0) + 1;
      item.lastUsed = Date.now();
      saveStateDebounced();
    });
  }

  tile.setAttribute('draggable', 'true');

  tile.addEventListener('dragstart', (e) => {
    e.stopPropagation();
    didDragLink = true;
    draggedGroupName = null;
    draggedQuicklinkId = item.id;
    tile.classList.add('is-being-dragged');
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', item.id);
    }
  });

  tile.addEventListener('dragend', () => {
    draggedQuicklinkId = null;
    tile.classList.remove('is-being-dragged');
    setTimeout(() => { didDragLink = false; }, 80);
    document.querySelectorAll('.is-drop-target, .is-group-drop-target').forEach((el) => {
      el.classList.remove('is-drop-target', 'is-group-drop-target');
    });
  });

  tile.addEventListener('dragover', (e) => {
    if (!draggedQuicklinkId || draggedQuicklinkId === item.id) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    tile.classList.add('is-drop-target');
  });

  tile.addEventListener('dragleave', () => {
    tile.classList.remove('is-drop-target');
  });

  tile.addEventListener('drop', (e) => {
    if (!draggedQuicklinkId || draggedQuicklinkId === item.id) return;
    e.preventDefault();
    e.stopPropagation();
    tile.classList.remove('is-drop-target');
    document.querySelectorAll('.is-group-drop-target').forEach((el) => el.classList.remove('is-group-drop-target'));
    relocateQuicklinkByDrop(draggedQuicklinkId, item.id, groupName);
    draggedQuicklinkId = null;
  });

  const inner = document.createElement('div');
  inner.className = 'min-w-0 flex-1 flex items-center gap-1-5';

  if (editLinksMode) {
    const dragGrip = document.createElement('span');
    dragGrip.className = 'text-secondary shrink-0 cursor-grab';
    dragGrip.textContent = '::';
    inner.appendChild(dragGrip);
  } else if (state.showFavicons) {
    const favImg = getFaviconNode(item.url);
    if (favImg) inner.appendChild(favImg);
  }

  const labelSpan = document.createElement('span');
  labelSpan.className = editLinksMode ? 'flex-1 break-words text-primary' : 'truncate flex-1 text-primary';
  labelSpan.textContent =
    state.showFavicons || editLinksMode || state.compactQuicklinks ? item.title : `> ${item.title}`;
  inner.appendChild(labelSpan);

  tile.appendChild(inner);

  if (editLinksMode) {
    const actions = document.createElement('div');
    actions.className = 'flex items-center gap-1 shrink-0';

    const editItemBtn = document.createElement('button');
    editItemBtn.type = 'button';
    editItemBtn.className = 'win80-icon-btn';
    editItemBtn.innerHTML = MAC_ICONS.pencil;
    editItemBtn.addEventListener('click', () => openLinkEditor(item.id));

    const delItemBtn = document.createElement('button');
    delItemBtn.type = 'button';
    delItemBtn.className = 'win80-close-btn';
    delItemBtn.innerHTML = PIXEL_X_SVG;
    delItemBtn.addEventListener('click', () => {
      state.quicklinks = state.quicklinks.filter((q) => q.id !== item.id);
      saveState();
      renderQuicklinks();
    });

    actions.appendChild(editItemBtn);
    actions.appendChild(delItemBtn);
    tile.appendChild(actions);
  }

  return tile;
}

export function renderQuicklinks() {
  const container = document.getElementById('quicklinks-grid');
  const editBtn = document.getElementById('toggle-edit-mode-btn');
  const addGroupBtn = document.getElementById('header-add-group-btn');
  const newGroupForm = document.getElementById('new-group-form');
  const filterBar = document.getElementById('quicklinks-filter-bar');
  const groupTabsEl = document.getElementById('quicklinks-group-tabs');
  const toggleAllGroupsBtn = document.getElementById('toggle-all-groups-btn');
  const countLabel = document.getElementById('quicklinks-count-label');
  if (!container) return;

  state.groups = normalizeGroups(state.groups, state.quicklinks);
  if (!state.groupColors || typeof state.groupColors !== 'object') {
    state.groupColors = {};
  }

  if (!editLinksMode) {
    renamingGroupName = null;
    if (newGroupForm) newGroupForm.classList.add('hidden');
  }

  if (addGroupBtn) addGroupBtn.classList.toggle('hidden', !editLinksMode);

  if (editBtn) {
    editBtn.textContent = editLinksMode ? 'Done' : 'Edit';
    editBtn.classList.toggle('win80-btn-yellow', editLinksMode);
  }

  if (countLabel) {
    const totalLinks = state.quicklinks.length;
    const totalGroups = state.groups.length;
    countLabel.textContent =
      totalGroups > 0
        ? `${totalLinks} LINK${totalLinks === 1 ? '' : 'S'} IN ${totalGroups} GROUP${totalGroups === 1 ? '' : 'S'}`
        : `${totalLinks} LINK${totalLinks === 1 ? '' : 'S'} (UNGROUPED)`;
  }

  if (
    state.activeGroupFilter &&
    state.activeGroupFilter !== 'ALL' &&
    !state.groups.some((g) => g.toLowerCase() === state.activeGroupFilter.toLowerCase())
  ) {
    state.activeGroupFilter = 'ALL';
  }

  // Group Filter Bar (only when 2+ groups exist)
  if (filterBar && groupTabsEl) {
    if (state.groups.length > 1) {
      filterBar.classList.remove('hidden');
      groupTabsEl.innerHTML = '';

      const allTab = document.createElement('button');
      allTab.type = 'button';
      allTab.className = 'group-filter-tab' + ((state.activeGroupFilter || 'ALL') === 'ALL' ? ' is-active' : '');
      allTab.textContent = `ALL (${state.quicklinks.length})`;
      allTab.addEventListener('click', () => {
        state.activeGroupFilter = 'ALL';
        saveState();
        renderQuicklinks();
      });
      groupTabsEl.appendChild(allTab);

      state.groups.forEach((gName) => {
        const gCount = state.quicklinks.filter(
          (q) => (q.category || state.groups[0] || '').toLowerCase() === gName.toLowerCase()
        ).length;
        const tab = document.createElement('button');
        tab.type = 'button';
        const isAct = (state.activeGroupFilter || 'ALL').toLowerCase() === gName.toLowerCase();
        tab.className = 'group-filter-tab' + (isAct ? ' is-active' : '');
        tab.textContent = `${gName.toUpperCase()} (${gCount})`;
        tab.addEventListener('click', () => {
          state.activeGroupFilter = isAct ? 'ALL' : gName;
          saveState();
          renderQuicklinks();
        });
        groupTabsEl.appendChild(tab);
      });

      if (toggleAllGroupsBtn) {
        const allCollapsed = state.groups.every((g) => state.collapsedGroups && state.collapsedGroups[g]);
        toggleAllGroupsBtn.textContent = allCollapsed ? 'Expand All' : 'Collapse All';
        toggleAllGroupsBtn.classList.toggle('hidden', editLinksMode);
      }
    } else {
      filterBar.classList.add('hidden');
    }
  }

  const gridClass = editLinksMode
    ? 'quicklinks-tile-grid is-edit'
    : state.compactQuicklinks
    ? 'quicklinks-tile-grid is-compact'
    : 'quicklinks-tile-grid';

  const fragment = document.createDocumentFragment();

  // Flat Ungrouped Mode
  if (state.groups.length === 0) {
    const flatGrid = document.createElement('div');
    flatGrid.className = gridClass;
    state.quicklinks.forEach((item) => flatGrid.appendChild(createQuicklinkTileElement(item, '')));

    if (editLinksMode) {
      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'quicklink-add-tile';
      addBtn.innerHTML = '<span>[ + ]</span><span>Add</span>';
      addBtn.addEventListener('click', () => openLinkEditor(null, ''));
      flatGrid.appendChild(addBtn);
    }

    if (state.quicklinks.length === 0 && !editLinksMode) {
      const hint = document.createElement('div');
      hint.className = 'quicklinks-empty-hint';
      hint.innerHTML = `${MAC_ICONS.happyMac}<span>No links yet — click Edit, or paste/drop any URL onto the desktop.</span>`;
      fragment.appendChild(hint);
    } else {
      fragment.appendChild(flatGrid);
    }

    container.replaceChildren(fragment);
    syncWindowHeightToGrid(document.getElementById('win-quicklinks'));
    return;
  }

  state.groups.forEach((groupName, groupIdx) => {
    const groupLinks = state.quicklinks.filter(
      (q) => (q.category || state.groups[0]).toLowerCase() === groupName.toLowerCase()
    );

    if (
      !editLinksMode &&
      state.activeGroupFilter &&
      state.activeGroupFilter !== 'ALL' &&
      state.activeGroupFilter.toLowerCase() !== groupName.toLowerCase()
    ) {
      return;
    }

    const isCollapsed = !editLinksMode && !!(state.collapsedGroups && state.collapsedGroups[groupName]);
    const colorKey = state.groupColors[groupName] || 'default';
    const colorPreset = GROUP_COLOR_PRESETS[colorKey] || GROUP_COLOR_PRESETS.default;

    const box = document.createElement('div');
    box.className = 'group-box';
    if (colorPreset.dither) box.style.setProperty('--group-dither', colorPreset.dither);
    if (colorPreset.border) box.style.setProperty('--group-border', colorPreset.border);

    box.addEventListener('dragover', (e) => {
      if (!draggedQuicklinkId && !draggedGroupName) return;
      if (draggedGroupName && draggedGroupName.toLowerCase() === groupName.toLowerCase()) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      box.classList.add('is-group-drop-target');
    });
    box.addEventListener('dragleave', (e) => {
      if (!box.contains(e.relatedTarget)) box.classList.remove('is-group-drop-target');
    });
    box.addEventListener('drop', (e) => {
      box.classList.remove('is-group-drop-target');
      if (draggedGroupName) {
        e.preventDefault();
        e.stopPropagation();
        const sourceGroup = draggedGroupName;
        draggedGroupName = null;
        reorderGroupByDrop(sourceGroup, groupName);
        return;
      }
      if (!draggedQuicklinkId) return;
      e.preventDefault();
      if (e.target.closest('.quicklink-tile')) return;
      relocateQuicklinkByDrop(draggedQuicklinkId, null, groupName);
      draggedQuicklinkId = null;
    });

    const header = document.createElement('div');
    header.className = 'group-header' + (isCollapsed ? '' : ' is-open');

    if (editLinksMode && state.groups.length > 1 && renamingGroupName !== groupName) {
      header.setAttribute('draggable', 'true');
      header.classList.add('cursor-grab');
      header.addEventListener('dragstart', (e) => {
        if (e.target.closest('button, input')) return;
        draggedQuicklinkId = null;
        draggedGroupName = groupName;
        box.classList.add('opacity-60');
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', groupName);
        }
      });
      header.addEventListener('dragend', () => {
        draggedGroupName = null;
        box.classList.remove('opacity-60');
        document.querySelectorAll('.is-group-drop-target').forEach((el) => el.classList.remove('is-group-drop-target'));
      });
    }

    if (editLinksMode && renamingGroupName === groupName) {
      const renameForm = document.createElement('form');
      renameForm.className = 'flex items-center gap-1-5 w-full';

      const renameInput = document.createElement('input');
      renameInput.type = 'text';
      renameInput.maxLength = 24;
      renameInput.value = groupName;
      renameInput.className = 'win80-input flex-1';
      renameInput.style.padding = '3px 8px';

      const saveRenameBtn = document.createElement('button');
      saveRenameBtn.type = 'submit';
      saveRenameBtn.className = 'win80-bar-btn is-active';
      saveRenameBtn.textContent = 'Save';

      const cancelRenameBtn = document.createElement('button');
      cancelRenameBtn.type = 'button';
      cancelRenameBtn.className = 'win80-bar-btn';
      cancelRenameBtn.textContent = 'Cancel';
      cancelRenameBtn.addEventListener('click', () => {
        renamingGroupName = null;
        renderQuicklinks();
      });

      renameForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const nextName = renameInput.value.trim();
        if (!nextName) return;

        const duplicate = state.groups.some(
          (g) => g.toLowerCase() === nextName.toLowerCase() && g.toLowerCase() !== groupName.toLowerCase()
        );
        if (duplicate) {
          renameInput.style.borderColor = 'var(--danger-bg)';
          setTimeout(() => { renameInput.style.borderColor = ''; }, 700);
          return;
        }

        const wasFirstGroup = state.groups[0] && state.groups[0].toLowerCase() === groupName.toLowerCase();
        state.groups = state.groups.map((g) => (g.toLowerCase() === groupName.toLowerCase() ? nextName : g));

        if (state.groupColors && state.groupColors[groupName]) {
          state.groupColors[nextName] = state.groupColors[groupName];
          if (nextName !== groupName) delete state.groupColors[groupName];
        }
        if (state.collapsedGroups && state.collapsedGroups[groupName]) {
          state.collapsedGroups[nextName] = state.collapsedGroups[groupName];
          if (nextName !== groupName) delete state.collapsedGroups[groupName];
        }
        if (state.activeGroupFilter && state.activeGroupFilter.toLowerCase() === groupName.toLowerCase()) {
          state.activeGroupFilter = nextName;
        }

        state.quicklinks.forEach((item) => {
          const currentCat = String(item.category || '').trim();
          if (currentCat.toLowerCase() === groupName.toLowerCase() || (!currentCat && wasFirstGroup)) {
            item.category = nextName;
          }
        });

        renamingGroupName = null;
        saveState();
        renderQuicklinks();
      });

      renameForm.appendChild(renameInput);
      renameForm.appendChild(saveRenameBtn);
      renameForm.appendChild(cancelRenameBtn);
      header.appendChild(renameForm);
      setTimeout(() => {
        renameInput.focus();
        renameInput.select();
      }, 20);
    } else {
      const titleBtn = document.createElement('button');
      titleBtn.type = 'button';
      titleBtn.className = 'flex items-center gap-1-5 text-left hover-underline cursor-pointer min-w-0';
      const dotHtml =
        colorKey !== 'default'
          ? `<span class="group-color-dot" style="background-color:${colorPreset.swatch}"></span>`
          : '';
      const dragGripHtml =
        editLinksMode && state.groups.length > 1
          ? '<span class="text-secondary cursor-grab shrink-0">::</span>'
          : '';
      const editPencilHtml = editLinksMode ? `<span class="text-secondary shrink-0 inline-flex items-center">${MAC_ICONS.pencil}</span>` : '';
      titleBtn.innerHTML = `${dragGripHtml}<span>${isCollapsed ? '▸' : '▾'}</span>${dotHtml}<span class="truncate">${escapeHtml(groupName.toUpperCase())} (${groupLinks.length})</span>${editPencilHtml}`;
      titleBtn.addEventListener('click', () => {
        if (editLinksMode) {
          renamingGroupName = groupName;
          renderQuicklinks();
          return;
        }
        if (!state.collapsedGroups) state.collapsedGroups = {};
        state.collapsedGroups[groupName] = !state.collapsedGroups[groupName];
        saveState();
        renderQuicklinks();
      });
      header.appendChild(titleBtn);

      if (editLinksMode) {
        const groupActions = document.createElement('div');
        groupActions.className = 'flex flex-wrap items-center gap-1';

        if (state.groups.length > 1) {
          const moveUpBtn = document.createElement('button');
          moveUpBtn.type = 'button';
          moveUpBtn.className = 'win80-bar-btn' + (groupIdx === 0 ? ' opacity-40 pointer-events-none' : '');
          moveUpBtn.textContent = '↑';
          moveUpBtn.addEventListener('click', () => moveGroupByOffset(groupName, -1));
          groupActions.appendChild(moveUpBtn);

          const moveDownBtn = document.createElement('button');
          moveDownBtn.type = 'button';
          moveDownBtn.className =
            'win80-bar-btn' + (groupIdx === state.groups.length - 1 ? ' opacity-40 pointer-events-none' : '');
          moveDownBtn.textContent = '↓';
          moveDownBtn.addEventListener('click', () => moveGroupByOffset(groupName, 1));
          groupActions.appendChild(moveDownBtn);
        }

        const swatchBar = document.createElement('div');
        swatchBar.className = 'flex items-center gap-1';
        Object.entries(GROUP_COLOR_PRESETS).forEach(([key, preset]) => {
          const sw = document.createElement('button');
          sw.type = 'button';
          sw.className = 'group-color-swatch' + (colorKey === key ? ' is-selected' : '');
          sw.style.backgroundColor = preset.swatch;
          sw.addEventListener('click', () => {
            if (!state.groupColors) state.groupColors = {};
            if (key === 'default') delete state.groupColors[groupName];
            else state.groupColors[groupName] = key;
            saveState();
            renderQuicklinks();
          });
          swatchBar.appendChild(sw);
        });
        groupActions.appendChild(swatchBar);

        const delGrpBtn = document.createElement('button');
        delGrpBtn.type = 'button';
        delGrpBtn.className =
          state.groups.length === 1 ? 'win80-bar-btn win80-btn-danger-text' : 'win80-close-btn';
        if (state.groups.length === 1) {
          delGrpBtn.textContent = 'Ungroup';
        } else {
          delGrpBtn.innerHTML = PIXEL_X_SVG;
        }
        delGrpBtn.addEventListener('click', () => {
          state.groups = state.groups.filter((g) => g.toLowerCase() !== groupName.toLowerCase());
          if (state.groupColors) delete state.groupColors[groupName];
          if (state.collapsedGroups) delete state.collapsedGroups[groupName];
          const fallback = state.groups[0] || '';
          state.quicklinks.forEach((item) => {
            if ((item.category || '').toLowerCase() === groupName.toLowerCase() || !fallback) {
              item.category = fallback;
            }
          });
          saveState();
          renderQuicklinks();
        });
        groupActions.appendChild(delGrpBtn);

        header.appendChild(groupActions);
      }
    }

    box.appendChild(header);

    if (!isCollapsed) {
      if (groupLinks.length === 0 && !editLinksMode) {
        const hint = document.createElement('div');
        hint.className = 'quicklinks-empty-hint';
        hint.innerHTML = `${MAC_ICONS.happyMac}<span>No links yet — click Edit, or paste/drop a URL onto the desktop.</span>`;
        box.appendChild(hint);
      } else {
        const grid = document.createElement('div');
        grid.className = gridClass;
        groupLinks.forEach((item) => grid.appendChild(createQuicklinkTileElement(item, groupName)));

        if (editLinksMode) {
          const addBtn = document.createElement('button');
          addBtn.type = 'button';
          addBtn.className = 'quicklink-add-tile';
          addBtn.innerHTML = '<span>[ + ]</span><span>Add</span>';
          addBtn.addEventListener('click', () => openLinkEditor(null, groupName));
          grid.appendChild(addBtn);
        }

        box.appendChild(grid);
      }
    }

    fragment.appendChild(box);
  });

  container.replaceChildren(fragment);
  syncWindowHeightToGrid(document.getElementById('win-quicklinks'));
}

/* Universal Startpage Quicklinks JSON Extractor */
function extractQuicklinksFromAnyJSON(parsed) {
  const extractedLinks = [];
  const extractedGroups = [];

  const addGroup = (g) => {
    const clean = String(g || '').trim();
    if (clean && !extractedGroups.some((x) => x.toLowerCase() === clean.toLowerCase())) {
      extractedGroups.push(clean);
    }
  };

  const addLinkObj = (rawItem, fallbackGroup) => {
    if (!rawItem || typeof rawItem !== 'object') return;
    const rawUrl =
      rawItem.url ||
      rawItem.href ||
      rawItem.link ||
      rawItem.uri ||
      rawItem.address ||
      (rawItem.display && rawItem.display.url);
    if (!rawUrl || typeof rawUrl !== 'string') return;
    if (rawUrl.startsWith('place:') || rawUrl.startsWith('javascript:')) return;

    const url = normalizeUrl(rawUrl);
    if (!url) return;

    let title =
      rawItem.title ||
      rawItem.name ||
      rawItem.label ||
      (rawItem.display && (rawItem.display.name || rawItem.display.title)) ||
      '';
    title = String(title).trim();
    if (!title) {
      try {
        title = new URL(url).hostname.replace(/^www\./, '');
      } catch {
        title = url;
      }
    }

    const category =
      String(
        rawItem.category || rawItem.group || rawItem.folder || rawItem.section || fallbackGroup || 'General'
      ).trim() || 'General';

    addGroup(category);
    extractedLinks.push({
      id: 'ql_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      title,
      url,
      category
    });
  };

  const walkNode = (node, currentGroup) => {
    if (!node) return;
    if (Array.isArray(node)) {
      node.forEach((item) => walkNode(item, currentGroup));
      return;
    }
    if (typeof node === 'object') {
      if (node.url || node.href || node.link || node.uri || (node.display && node.display.url)) {
        addLinkObj(node, currentGroup);
      }
      const groupLabel = node.title || node.name || node.category || node.group || node.header || currentGroup;
      const childArrays = [
        node.quicklinks,
        node.links,
        node.bookmarks,
        node.items,
        node.children,
        node.shortcuts,
        node.tiles
      ];
      let foundChildArray = false;
      childArrays.forEach((arr) => {
        if (Array.isArray(arr)) {
          foundChildArray = true;
          walkNode(arr, groupLabel);
        }
      });

      if (!foundChildArray && !node.url && !node.href && !node.link && !node.uri) {
        Object.entries(node).forEach(([key, val]) => {
          if (
            key !== 'windowPositions' &&
            key !== 'visibleWindows' &&
            key !== 'stickyNotes' &&
            key !== 'calendarMarkers' &&
            key !== 'weather' &&
            Array.isArray(val)
          ) {
            walkNode(val, key === 'groups' ? currentGroup : key);
          }
        });
      }
    }
  };

  if (parsed && Array.isArray(parsed.groups)) {
    parsed.groups.forEach((g) => {
      if (typeof g === 'string') addGroup(g);
      else if (g && typeof g === 'object') {
        if (g.name || g.title) addGroup(g.name || g.title);
        walkNode(g, g.name || g.title || 'General');
      }
    });
  }

  walkNode(parsed, 'General');
  return { links: extractedLinks, groups: extractedGroups };
}

/* Self-Contained Standalone HTML Exporter (Inlines modular CSS & JS + baked user data!) */
function prepareCleanDocumentClone(docClone) {
  docClone.removeAttribute('data-booting');

  // Hide open popups, dropdowns, overlays & transient helpers
  [
    '#settings-dropdown-panel',
    '#popup-link-editor',
    '#popup-backup',
    '#search-suggestions',
    '#screensaver-overlay',
    '#grid-snap-ghost',
    '#desktop-marquee-box',
    '#cal-hover-tooltip',
    '#weather-inline-form',
    '#new-group-form',
    '#search-clear-btn'
  ].forEach((sel) => {
    const el = docClone.querySelector(sel);
    if (el) el.classList.add('hidden');
  });

  docClone.querySelector('#settings-dropdown-btn')?.classList.remove('is-open');
  docClone.querySelectorAll('.is-dragging, .is-settling, .is-multi-selected, .is-opening').forEach((el) => {
    el.classList.remove('is-dragging', 'is-settling', 'is-multi-selected', 'is-opening');
    el.style.transform = '';
  });

  // Clear dynamically-rendered containers so init() rebuilds live interactive widgets with listeners
  [
    '#stickies-container',
    '#quicklinks-grid',
    '#cal-days-grid',
    '#cal-day-markers-list',
    '#cal-highlight-swatches',
    '#search-suggestions'
  ].forEach((sel) => {
    const el = docClone.querySelector(sel);
    if (el) el.replaceChildren();
  });

  const searchInp = docClone.querySelector('#search-input');
  if (searchInp) searchInp.setAttribute('value', '');

  // Reset YouTube mount & strip dynamically injected JSONP/YouTube API scripts
  const ytHost = docClone.querySelector('#yt-audio-engine-host');
  if (ytHost) ytHost.innerHTML = '<div id="yt-ambient-stream-player"></div>';
  docClone.querySelectorAll('head script[src*="youtube.com"], head script[src*="suggestqueries"], head script[src*="duckduckgo.com"]').forEach((s) => s.remove());

  // Safely bake state JSON with '<' escaped so "</script>" inside notes/history can never break HTML
  const bakedEl = docClone.querySelector('#win87-baked-state');
  if (bakedEl) bakedEl.textContent = JSON.stringify(state).replace(/</g, '\\u003c');
}

export async function downloadBakedStandaloneHtml() {
  saveState();
  const cssFiles = ['styles/themes.css', 'styles/desktop.css', 'styles/widgets.css'];
  const jsFiles = [
    'js/constants.js',
    'js/icons.js',
    'js/state.js',
    'js/audio.js',
    'js/windows.js',
    'js/clock.js',
    'js/search.js',
    'js/quicklinks.js',
    'js/weather.js',
    'js/calendar.js',
    'js/tools.js',
    'js/screensaver.js',
    'js/main.js'
  ];

  const stripModuleSyntax = (src) =>
    src
      .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
      .replace(/^export\s+(?=(?:async\s+)?(?:function|const|let|var|class)\b)/gm, '');

  const triggerDownload = (htmlText) => {
    const blob = new Blob([htmlText], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'startpage-baked.html';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  try {
    const [cssParts, jsParts] = await Promise.all([
      Promise.all(
        cssFiles.map((f) =>
          fetch(f).then((r) => {
            if (!r.ok) throw new Error('Missing asset: ' + f);
            return r.text();
          })
        )
      ),
      Promise.all(
        jsFiles.map((f) =>
          fetch(f).then((r) => {
            if (!r.ok) throw new Error('Missing asset: ' + f);
            return r.text();
          })
        )
      )
    ]);

    const docClone = document.documentElement.cloneNode(true);
    docClone.querySelectorAll('link[rel="stylesheet"]').forEach((el) => el.remove());
    docClone.querySelectorAll('script[type="module"]').forEach((el) => el.remove());
    prepareCleanDocumentClone(docClone);

    const styleEl = document.createElement('style');
    styleEl.textContent = cssParts.join('\n\n').replace(/<\/style/gi, '<\\/style');
    docClone.querySelector('head').appendChild(styleEl);

    const bundleEl = document.createElement('script');
    const bundledJs = `(function(){\n'use strict';\n${jsParts.map(stripModuleSyntax).join('\n\n')}\n})();`;
    bundleEl.textContent = bundledJs.replace(/<\/script/gi, '<\\/script');
    docClone.querySelector('body').appendChild(bundleEl);

    triggerDownload('<!DOCTYPE html>\n' + docClone.outerHTML);
  } catch {
    // Fallback if already running as an inlined standalone file
    const docClone = document.documentElement.cloneNode(true);
    prepareCleanDocumentClone(docClone);
    triggerDownload('<!DOCTYPE html>\n' + docClone.outerHTML);
  }
}

export function quickAddUrlToStartpage(rawText) {
  const text = String(rawText || '').trim();
  if (!/^https?:\/\/[^\s]+$/i.test(text)) return false;
  const url = normalizeUrl(text);
  const title = deriveDomainTitle(url) || url;
  const category = state.groups[0] || '';
  if (!state.quicklinks.some((q) => q.url.toLowerCase() === url.toLowerCase())) {
    state.quicklinks.push({
      id: 'ql_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      title,
      url,
      category
    });
    saveState();
    renderQuicklinks();
    playUiClickSfx('drop');
  }
  return true;
}

export function bindQuicklinksEvents() {
  document.getElementById('toggle-compact-links-btn')?.addEventListener('click', () => {
    state.compactQuicklinks = !state.compactQuicklinks;
    applyPreferencesToDOM();
    renderQuicklinks();
    saveState();
  });

  document.getElementById('toggle-all-groups-btn')?.addEventListener('click', () => {
    if (!state.collapsedGroups) state.collapsedGroups = {};
    const allCollapsed = state.groups.every((g) => state.collapsedGroups[g]);
    state.groups.forEach((g) => {
      state.collapsedGroups[g] = !allCollapsed;
    });
    saveState();
    renderQuicklinks();
    syncWindowHeightToGrid(document.getElementById('win-quicklinks'), true);
  });

  // Resize Grip with Grid Snap Ghost
  const qlResizeGrip = document.getElementById('quicklinks-resize-grip');
  const qlWin = document.getElementById('win-quicklinks');
  if (qlResizeGrip && qlWin) {
    const ghost = document.getElementById('grid-snap-ghost');
    let resizing = false;
    let startX = 0;
    let startY = 0;
    let startW = 624;
    let startH = 240;
    let winLeft = 24;
    let winTop = 168;
    let maxAllowedW = 624;
    let maxAllowedH = 600;
    let resizeRaf = null;
    let rawW = 624;
    let rawH = 240;
    let nextW = 624;
    let nextH = 240;

    let activePointerId = null;

    qlResizeGrip.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      e.stopPropagation();
      resizing = true;
      activePointerId = e.pointerId;
      cancelWindowSettle(qlWin, true);
      qlWin.classList.add('is-dragging');
      bringWindowToFront(qlWin);

      startX = e.clientX;
      startY = e.clientY;
      startW = qlWin.offsetWidth || 624;
      startH = qlWin.offsetHeight || 240;
      winLeft = parseInt(qlWin.style.left, 10) || 24;
      winTop = parseInt(qlWin.style.top, 10) || 168;

      const metrics = getContainerMetrics();
      const viewportH = getVisibleCanvasHeight();
      maxAllowedW = Math.max(288, metrics.canvasW - winLeft - 16);
      maxAllowedH = Math.max(144, snapFloorToGridVal(viewportH - winTop - 16));

      rawW = startW;
      rawH = startH;
      nextW = snapToGridVal(startW);
      nextH = snapToGridVal(startH);

      qlWin.style.setProperty('--ql-max-h', 'none');
      qlWin.style.width = `${startW}px`;
      qlWin.style.height = `${startH}px`;

      if (ghost) {
        ghost.style.left = '0px';
        ghost.style.top = '0px';
        ghost.style.width = `${nextW}px`;
        ghost.style.height = `${nextH}px`;
        ghost.style.transform = `translate3d(${winLeft}px, ${winTop}px, 0)`;
        ghost.classList.remove('hidden');
      }

      try { qlResizeGrip.setPointerCapture(e.pointerId); } catch {}
    });

    qlResizeGrip.addEventListener('pointermove', (e) => {
      if (!resizing) return;
      rawW = Math.max(288, Math.min(maxAllowedW, startW + (e.clientX - startX)));
      rawH = Math.max(120, Math.min(maxAllowedH, startH + (e.clientY - startY)));

      if (state.snapToGrid && !e.shiftKey) {
        nextW = Math.max(288, Math.min(maxAllowedW, snapToGridVal(rawW)));
        nextH = Math.max(120, Math.min(maxAllowedH, snapToGridVal(rawH)));
      } else {
        nextW = Math.round(rawW);
        nextH = Math.round(rawH);
      }

      if (!resizeRaf) {
        resizeRaf = requestAnimationFrame(() => {
          resizeRaf = null;
          if (!resizing) return;
          qlWin.style.width = `${Math.round(rawW)}px`;
          qlWin.style.height = `${Math.round(rawH)}px`;
          if (ghost) {
            ghost.style.width = `${nextW}px`;
            ghost.style.height = `${nextH}px`;
          }
        });
      }
    });

    const endResize = () => {
      if (!resizing) return;
      resizing = false;
      if (activePointerId !== null) {
        try { qlResizeGrip.releasePointerCapture(activePointerId); } catch {}
        activePointerId = null;
      }
      qlWin.classList.remove('is-dragging');
      if (resizeRaf) {
        cancelAnimationFrame(resizeRaf);
        resizeRaf = null;
      }
      if (ghost) {
        ghost.classList.add('hidden');
        ghost.style.transform = '';
      }

      qlWin.classList.add('is-settling');
      qlWin.style.width = `${nextW}px`;
      qlWin.style.height = `${nextH}px`;
      qlWin._settleTimer = setTimeout(() => {
        qlWin.classList.remove('is-settling');
        qlWin._settleTimer = null;
      }, 180);

      if (nextH !== startH) {
        reflowColumnOnHeightChange(qlWin, startH, nextH, true);
      }

      state.quicklinksSize = { width: nextW, height: nextH, maxHeight: nextH };
      saveState();
    };

    qlResizeGrip.addEventListener('pointerup', endResize);
    qlResizeGrip.addEventListener('pointercancel', endResize);

    qlResizeGrip.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      cancelWindowSettle(qlWin, true);
      if (state.quicklinksSize) {
        delete state.quicklinksSize.height;
        state.quicklinksSize.maxHeight = 456;
      }
      qlWin.style.setProperty('--ql-max-h', '456px');
      syncWindowHeightToGrid(qlWin, true);
      saveState();
    });
  }

  // Group Creator & Edit Toggle
  const newGroupForm = document.getElementById('new-group-form');
  const newGroupInput = document.getElementById('new-group-name-input');

  document.getElementById('header-add-group-btn')?.addEventListener('click', () => {
    if (!newGroupForm) return;
    newGroupForm.classList.toggle('hidden');
    syncWindowHeightToGrid(document.getElementById('win-quicklinks'));
    if (!newGroupForm.classList.contains('hidden')) {
      newGroupForm.classList.add('animate-drawer');
      if (newGroupInput) {
        newGroupInput.value = '';
        newGroupInput.focus();
      }
    }
  });

  document.getElementById('cancel-new-group-btn')?.addEventListener('click', () => {
    if (newGroupForm) newGroupForm.classList.add('hidden');
    syncWindowHeightToGrid(document.getElementById('win-quicklinks'));
  });

  newGroupForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = newGroupInput ? newGroupInput.value.trim() : '';
    if (!name) {
      newGroupForm.classList.add('hidden');
      syncWindowHeightToGrid(document.getElementById('win-quicklinks'), true);
      return;
    }
    if (state.groups.some((g) => g.toLowerCase() === name.toLowerCase())) {
      if (newGroupInput) {
        newGroupInput.style.borderColor = 'var(--danger-bg)';
        setTimeout(() => { newGroupInput.style.borderColor = ''; }, 700);
      }
      return;
    }
    const wasUngrouped = state.groups.length === 0;
    state.groups.push(name);
    if (wasUngrouped) {
      state.quicklinks.forEach((item) => {
        if (!item.category) item.category = name;
      });
    }
    newGroupForm.classList.add('hidden');
    saveState();
    renderQuicklinks();
  });

  document.getElementById('toggle-edit-mode-btn')?.addEventListener('click', () => {
    editLinksMode = !editLinksMode;
    renderQuicklinks();
  });

  // Link Editor Popup
  const linkTitleInput = document.getElementById('link-title-input');
  const linkUrlInput = document.getElementById('link-url-input');
  const linkEditorForm = document.getElementById('link-editor-form');
  const deleteLinkModalBtn = document.getElementById('delete-link-in-modal-btn');

  linkUrlInput?.addEventListener('blur', () => {
    if (linkTitleInput && !linkTitleInput.value.trim() && linkUrlInput.value.trim()) {
      const derived = deriveDomainTitle(linkUrlInput.value);
      if (derived) linkTitleInput.value = derived;
    }
  });

  linkEditorForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const editId = document.getElementById('link-edit-id').value;
    const url = normalizeUrl(linkUrlInput.value);
    if (!url) {
      linkUrlInput.style.borderColor = 'var(--danger-bg)';
      setTimeout(() => { linkUrlInput.style.borderColor = ''; }, 700);
      return;
    }

    const title = linkTitleInput.value.trim() || deriveDomainTitle(url) || url;
    const category =
      state.groups.length > 0 ? document.getElementById('link-group-select').value || state.groups[0] : '';

    if (editId) {
      const idx = state.quicklinks.findIndex((q) => q.id === editId);
      if (idx !== -1) state.quicklinks[idx] = { ...state.quicklinks[idx], title, url, category };
    } else {
      state.quicklinks.push({
        id: 'ql_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        title,
        url,
        category
      });
    }

    document.getElementById('popup-link-editor').classList.add('hidden');
    saveState();
    renderQuicklinks();
  });

  deleteLinkModalBtn?.addEventListener('click', () => {
    const editId = document.getElementById('link-edit-id').value;
    if (!editId) return;
    state.quicklinks = state.quicklinks.filter((q) => q.id !== editId);
    document.getElementById('popup-link-editor').classList.add('hidden');
    saveState();
    renderQuicklinks();
  });

  // Universal JSON Import / Backup Popup
  const showImportMessage = (text) => {
    const msg = document.getElementById('backup-status-msg');
    if (msg) {
      msg.textContent = text;
      msg.classList.remove('hidden');
    }
  };

  const handleUniversalImport = (rawText, mode) => {
    try {
      const parsed = JSON.parse(rawText);
      const extracted = extractQuicklinksFromAnyJSON(parsed);

      if (
        mode === 'replace' &&
        parsed &&
        typeof parsed === 'object' &&
        !Array.isArray(parsed) &&
        (parsed.windowPositions || parsed.theme || parsed.stickyNotes)
      ) {
        const next = {
          ...JSON.parse(JSON.stringify(DEFAULT_STATE)),
          ...parsed,
          quicklinks: extracted.links.length ? extracted.links : parsed.quicklinks || [],
          groups: normalizeGroups(
            [...(parsed.groups || []), ...extracted.groups],
            extracted.links.length ? extracted.links : parsed.quicklinks || []
          ),
          stickyNotes: normalizeStickyNotes(parsed.stickyNotes)
        };
        replaceState(next);
        saveState();
        applyPreferencesToDOM();
        restoreWindowPositions();
        renderQuicklinks();
        if (quicklinksHooks.onFullRestore) quicklinksHooks.onFullRestore();
        showImportMessage(`Restored full workspace (${state.quicklinks.length} links).`);
        return;
      }

      if (!extracted.links.length) {
        showImportMessage('No quicklinks found in that JSON. Make sure it contains URLs.');
        return;
      }

      if (mode === 'replace') {
        state.quicklinks = extracted.links;
        state.groups = normalizeGroups(extracted.groups, extracted.links);
        saveState();
        renderQuicklinks();
        showImportMessage(`Loaded ${extracted.links.length} quicklinks!`);
        return;
      }

      let addedCount = 0;
      extracted.groups.forEach((g) => {
        if (!state.groups.some((x) => x.toLowerCase() === g.toLowerCase())) state.groups.push(g);
      });
      extracted.links.forEach((item) => {
        if (!state.quicklinks.some((q) => q.url.toLowerCase() === item.url.toLowerCase())) {
          state.quicklinks.push(item);
          addedCount++;
        }
      });
      state.groups = normalizeGroups(state.groups, state.quicklinks);
      saveState();
      renderQuicklinks();
      showImportMessage(`Imported ${addedCount} new quicklinks across ${extracted.groups.length || 1} group(s)!`);
    } catch {
      showImportMessage('Invalid JSON format. Please check your file or pasted text.');
    }
  };

  document.getElementById('import-json-file-input')?.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '');
      const ta = document.getElementById('backup-json-textarea');
      if (ta) ta.value = content;
      handleUniversalImport(content, 'merge');
    };
    reader.readAsText(file);
    e.target.value = '';
  });

  document.getElementById('import-merge-links-btn')?.addEventListener('click', () => {
    handleUniversalImport(document.getElementById('backup-json-textarea').value, 'merge');
  });

  document.getElementById('apply-import-btn')?.addEventListener('click', () => {
    handleUniversalImport(document.getElementById('backup-json-textarea').value, 'replace');
  });

  document.getElementById('export-json-btn')?.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'win87-backup.json';
    a.click();
    URL.revokeObjectURL(url);
  });

  document.getElementById('copy-json-btn')?.addEventListener('click', () => {
    const ta = document.getElementById('backup-json-textarea');
    ta.value = JSON.stringify(state, null, 2);
    copyTextToClipboard(ta.value, ta);
    showImportMessage('Current startpage JSON copied to clipboard.');
  });
}
