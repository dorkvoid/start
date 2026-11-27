# AGENTS.md — Retro Desktop Browser Startpage

This workspace contains a retro 1980s/1990s desktop-style browser startpage (`index.html`) inspired by early Windows and classic Macintosh System 6/7 desktops. It features grid-snapped draggable windows, marquee multi-selection, a smart omnibar, 5 pixel-art clock faces, grouped quicklinks, live weather, an interactive calendar, sticky notes, a calculator, a custom timer, a pixel starfield screensaver, and a YouTube-backed radio player.

---

## 1. Local Development & Testing Commands

Always serve the project over HTTP (never `file://`) so the YouTube IFrame API and Antigravity's browser verification tools work properly:

```bash
# Serve locally (pick either)
python3 -m http.server 8000
# or
npx serve .
```

Open `http://localhost:8000` in the browser to test changes.

### Security & Personal Data Hygiene
- Never commit personal backups (`win87-backup.json`) or exported baked-HTML files containing personal quicklinks, sticky notes, or calendar events.
- Keep `localStorage` strictly isolated to `win87_firefox_startpage_v2` and `win87_permanent_vault_v1`. Never scan wildcard keys or auto-import from `window.name` or other startpage files.

---

## 2. Hard Design & Aesthetic Rules (Do Not Break)

1. **Crisp 1-Bit Pixel Aesthetic**
   - Preserve `image-rendering: pixelated`, disabled font smoothing (`-webkit-font-smoothing: none`, `font-synthesis: none`), and stepped retro animations (`steps(...)`).
   - **Never add CRT scanline overlays.**
   - **No hover tooltips (`title` attributes)** on buttons, inputs, or UI controls anywhere—**except** the custom calendar day event hover tooltip (`#cal-hover-tooltip`).
   - Use clean, non-era-branded names for themes, fonts, clock faces, and sounds (e.g., `Teal`, `Monochrome`, `Digital`, `Analog`, `Tada Fanfare` — not "1987 Windows..." or "1990 Mac...").

2. **Classic Macintosh SE Top Menu Bar (`.top-menubar`)**
   - Slim, flat menu strip (`min-height: 28px`) with **no Apple icon**.
   - Keep stepped rounded CRT pixel screen corners (`.top-menubar::before` / `::after`) painted with dark bezel tokens (`var(--shadow-pixel)`) so they stay dark in Dimmed and Dark modes.
   - Closed windows appear dimmed on the menu bar (`.mac-menubar-item[data-toggle-win]:not(.win80-btn-primary)`). Hovering or opening an item inverts it full-height.
   - Right-side tray buttons (`.mac-menubar-tray-btn`): **`♫`** (music note only, no "Radio" text), Light/Dim switch (`#theme-dimmer-btn`), and **`Zz`** screensaver button.
   - **Settings Dropdown (`#settings-dropdown-panel`):**
     - Must scroll internally (`max-h-[calc(100vh-76px)] overflow-y-auto overflow-x-hidden`) and never stretch the page vertically.
     - All `<select>` and `<input type="text">` controls inside Settings must keep `min-width: 0; max-width: 100%; box-sizing: border-box;` so wide options never clip past the right border—especially when `Silkscreen` font is active.

3. **Window Titlebars, Grid & Desktop Interactions**
   - Window titlebars (`.win80-titlebar`) use the **4×4 pixel checkerboard dither strip** (`.titlebar-lines`) between the title and right-side buttons—**not** horizontal Macintosh pinstripes.
   - All workspace windows snap to the `24px` grid (`--grid-size: 24px`).
   - **Marquee Multi-Select:** Clicking and dragging on empty `#desktop-canvas` space draws `#desktop-marquee-box`, highlights touched `.workspace-window` elements with `.is-multi-selected`, and lets the user drag any selected window to move the entire group together. (`Shift + Click` toggles individual boxes; `Escape` or single empty click clears selection.)
   - **Prevent Off-Screen Pushing:** `reflowColumnOnHeightChange()` must keep 2D horizontal overlap checks (`getHorizontalOverlap`), remember `dataset.originTop` so displaced boxes return when upper boxes shrink, and clamp all windows inside `getVisibleCanvasHeight()` via `rescueOffscreenWindows()`. Never push windows off-screen when Quicklinks, Calendar, or Clock grow.

4. **Themes, Dimmer Switch & Monochrome Comfort**
   - `#theme-dimmer-btn` (`☀ Light` / `☾ Dim`) is **only** shown for `classic` (`classic-dark`), `warm-putty` (`warm-putty-dark`), and `mono-bw` (`mono-bw-dark`). It stays hidden on native dark themes (`ega-dark`, `borland-blue`, `dos-classic`, `amber-crt`).
   - **Monochrome (`mono-bw` & `mono-bw-dark`)** must remain **low-glare and easy on the eyes** (warm newsprint/charcoal in Light mode, soft graphite/silver in Dimmed mode—never blinding pure `#000000` / `#ffffff` contrast).
   - **Horizon (`SKY`) Clock in Dimmed Mode:** Keep dark pixel-art ink outlines (`pal.ink`) on the cottage, oak tree, sun, moon, and horizon line so dimmed scenes stay crisp.

5. **Widget-Specific Invariants**
   - **Search (`#win-search`):**
     - Default search engine is **Google (`google`)**.
     - `#search-suggestions` must never scroll horizontally (`overflow-x: hidden`, no overflowing `::after` pseudo-shadow).
     - History rows must have a crisp red `X` delete button (`.suggestion-mini-btn`) that deletes reliably without losing clicks to blur/re-render and purges the deleted term from `suggestionCache`.
     - Preserve `!bang` shortcuts, inline ghost autocomplete, frequency-boosted quicklink matching, live math/unit/timezone/date/generator answers, and workspace commands (`timer`, `note`, `event`, `add`, `play`, `dim`, `theme`).
   - **Clock (`#win-clock`):**
     - Digital face (`#clock-face-digital`) uses the recessed LED/LCD screen well (`.digital-lcd-well`) rendered in the **same active font (`var(--font-main)`)**, with generous bottom padding for the day-of-week + clickable date strip.
     - Cycling clock faces while the window is shutter-closed (`.is-shaded`) must keep its `24px` shaded height intact.
   - **Timer (`#win-timer`):**
     - Uses a direct custom time input (`#timer-custom-input`, accepting `MM:SS`, `HH:MM:SS`, or minutes) + `SET` button, plus stopwatch toggle (`TMR` / `STW`). **Do not add Pomodoro preset buttons.**
   - **Screensaver (`#screensaver-overlay`):**
     - Single 3D pixel warp starfield locked to a constant deep-space palette (`#04060c` sky with `#ffffff`, `#a8bed8`, `#536882` stars) regardless of active theme. No clock HUD. Wakes only on click or keydown (with a 350ms launch grace period).
   - **Sound & Radio:**
     - YouTube IFrame API (`YT.Player`) powers radio stations and pasted YouTube URLs/IDs. Keep playback persistent across station switches and new tabs (`state.radioPlaying`, `state.radioVolume`).
     - Square horizontal volume slider (`#radio-volume-slider`) lives inside **Settings → Sound & Radio** (not in the top bar).
     - Instant UI clicks and timer chimes use in-memory 16-bit PCM `.wav` audio (`buildWavDataUrl`). Do not prefix UI labels with `"YouTube"`.

---

## 3. Codebase Map (Modular Zero-Build Architecture)

The startpage uses clean, zero-build semantic HTML, local CSS stylesheets (zero Tailwind Play CDN), and native ES modules compatible with GitHub Pages and local HTTP servers:

| File | Contents |
| --- | --- |
| `index.html` | Lean semantic markup for the top menu bar, desktop canvas, 8 workspace windows, modals, screensaver overlay, and `#win87-baked-state` vault. |
| `styles/themes.css` | `@font-face` bitmap fonts (6 verified fonts), CSS variable blocks for all 7 themes + 3 dimmed modes, and `[data-font="..."]` overrides (including `silkscreen` compact metrics). |
| `styles/desktop.css` | Strict 1-bit pixel rendering rules, minimal layout utilities, Macintosh SE menu bar, 24px grid canvas, window frames, 4×4 titlebar dither, checkerboard drop shadows, buttons, inputs, and Settings pull-down styling. |
| `styles/widgets.css` | Search & ghost autocomplete layer, Digital LCD & 2-phase Split-Flap clocks, Quicklinks, Weather + pixel icons, Calendar + hover tooltip, Sticky notes, Calculator, Timer, and Screensaver styles. |
| `js/constants.js` | Isolated storage keys, search engines, `!bang` shortcuts, default layout/state, grid specs, highlight/group color presets, and WMO weather codes. |
| `js/icons.js` | Hand-crafted 1-bit Susan Kare-inspired classic Macintosh pixel SVG icon library (Happy Mac, Watch, Folder, Floppy Disk, Font Suitcase, Speaker, Palette, Pencil, Trash Can, etc.) with theme-adaptive `--icon-fill`. |
| `js/state.js` | `localStorage` persistence, state hydration/normalization, DOM preference sync, grid snap helpers, and clipboard utilities. |
| `js/audio.js` | 44.1kHz 16-bit PCM `.wav` synthesizer (pooled voices for tactile clicks, close clacks, calc pips, WindowShade zips, dimmer chirps, and 4 timer chimes) + YouTube IFrame API radio player with error recovery and focus guarding. |
| `js/windows.js` | 24px grid snapping, 2D horizontal-overlap column reflow with `originTop` memory and viewport clamping, z-index manager, leak-free window dragging, shading, and marquee multi-select. |
| `js/clock.js` | Astronomical sun/moon calculator, 10 theme palettes with dark `ink` outlines, crisp 3×5 & 4×6 pixel bitmap fonts, and all 5 clock faces (`Digital`, 2-phase `Flip Clock`, `Analog` + calendar sub-panel, `Sundial` / nocturnal moon-dial, and layered seasonal `Horizon Sky`). |
| `js/search.js` | Reliable startup/bfcache search focus & auto-unshading, deduped search history with Clear All and keyboard Delete, pixel-aligned ghost autocomplete, Google/DDG JSONP suggestions, instant math/unit/tz/date/generator answers, and smart workspace commands. |
| `js/quicklinks.js` | Quicklinks & groups CRUD, drag-and-drop links & groups, cached favicons, resize grip, universal JSON import/export, and self-contained standalone `.html` bundler. |
| `js/weather.js` | Open-Meteo live weather + geocoding, crisp 1-bit pixel SVG weather icons, 3 view modes, and Enter-to-save location input. |
| `js/calendar.js` | Interactive month calendar, single/multi-day range selection, clickable event drawer toggle, highlights, inline editing, and hover tooltip. |
| `js/tools.js` | Calculator state machine, wall-clock drift-free Timer/Stopwatch, and multi-Sticky Note manager. |
| `js/screensaver.js` | Deep-space 3D pixel warp starfield with live resize support and constant palette. |
| `js/main.js` | Module wiring, global keyboard shortcuts, Settings controls, cross-tab `storage` sync, and startup focus orchestration. |

### Key Window & State Identifiers
- **Workspace windows:** `win-search`, `win-clock`, `win-quicklinks`, `win-weather`, `win-calendar`, `win-calc`, `win-timer`, plus dynamic `.sticky-widget[data-sticky-id]` elements inside `#stickies-container`.
- **Fonts (`state.fontStyle`):** `dos-vga`, `pixelify`, `pixel-sans`, `pixel-sans-bold`, `share-tech`, `silkscreen`.
- **Themes (`state.theme`):** `classic`, `mono-bw`, `warm-putty`, `ega-dark`, `borland-blue`, `dos-classic`, `amber-crt`.
- **Clock faces (`state.clockFace`):** `digital`, `analog`, `flip`, `sundial`, `horizon`.

---

## 4. Verification Checklist After Edits

Before finishing any UI or JS change, verify in a live browser at `http://localhost:8000`:
1. **Console clean:** Zero syntax or runtime errors on load and during interactions.
2. **Settings menu fit:** Open Settings under both `dos-vga` and `silkscreen` fonts—verify internal scrolling works and no `<select>` or `<input>` clips past the right edge.
3. **Theme & Dimmer parity:** Check `Teal`, `Monochrome`, and `Warm Putty` in both `☀ Light` and `☾ Dim`, plus a native dark theme (`Midnight` or `Phosphor Green`). Confirm menu bar corners stay dark when dimmed and screensaver colors stay locked.
4. **Search dropdown:** Type a query, verify zero horizontal scrollbar in `#search-suggestions`, and click the red `X` on a history item to confirm it deletes immediately.
5. **Layout & Dragging:** Drag on empty desktop space to marquee-select multiple boxes and move them together; grow Quicklinks or open the Calendar drawer near the bottom of the screen and verify no window gets pushed off-screen; double-click Clock titlebar to shade it and click `DIG`/`ANA`/`FLIP`/`SUN`/`SKY` to verify shaded height stays `24px`.

---

## 5. Architecture Notes

- **Zero External CSS Runtime:** All styling lives in local `styles/themes.css`, `styles/desktop.css`, and `styles/widgets.css` with no Tailwind Play CDN dependency.
- **Zero-Build ES Modules:** JavaScript is split into native ES modules under `js/` for direct GitHub Pages and local HTTP serving, while `Save Standalone .HTML` bundles all local CSS and JS inline with `#win87-baked-state` for offline single-file snapshots.