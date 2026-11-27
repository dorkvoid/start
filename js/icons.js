/* ==========================================================================
   CLASSIC 1980s MACINTOSH 1-BIT PIXEL SVG ICON LIBRARY (Susan Kare Inspired)
   Pure crisp pixel rectangles (shape-rendering="crispEdges"), theme-adaptive
   ========================================================================== */

function svgWrap(size, viewBox, body, cls = 'mac-px-icon') {
  return `<svg width="${size}" height="${size}" viewBox="${viewBox}" shape-rendering="crispEdges" aria-hidden="true" class="${cls}">${body}</svg>`;
}

export const MAC_ICONS = {
  // Iconic Happy Mac (for Settings header & empty desktop state)
  happyMac: svgWrap(
    14,
    '0 0 14 14',
    '<path d="M3 1h8v1h1v9h-1v2H3v-2H2V2h1V1z" fill="currentColor"/>' +
      '<path d="M3 2h8v8H3V2z" fill="var(--icon-fill, var(--win-surface))"/>' +
      '<path d="M4 3h6v5H4V3z" fill="currentColor"/>' +
      '<path d="M5 4h4v3H5V4z" fill="var(--icon-fill, var(--win-surface))"/>' +
      '<path d="M6 5h1v1H6zM8 5h1v1H8zM6 6h2v1H6zM4 9h1v1H4zM8 9h2v1H8zM4 11h6v1H4z" fill="currentColor"/>'
  ),

  // Crisp 1-bit Magnifying Glass (Search titlebar & search rows)
  search: svgWrap(
    12,
    '0 0 12 12',
    '<path d="M3 1h4v1h1v1h1v4H8v1H7v1H3V8H2V7H1V3h1V2h1V1z" fill="currentColor"/>' +
      '<path d="M3 2h4v1h1v4H7v1H3V7H2V3h1V2z" fill="var(--icon-fill, var(--win-surface))"/>' +
      '<path d="M4 3h1v1H4zM8 8h2v1h1v2H9v-1H8V8z" fill="currentColor"/>'
  ),

  // Susan Kare Wristwatch (Clock titlebar & History rows)
  watch: svgWrap(
    12,
    '0 0 12 12',
    '<path d="M4 0h4v2H4zM4 10h4v2H4z" fill="currentColor"/>' +
      '<path d="M3 2h6v1h1v6H9v1H3V9H2V3h1V2z" fill="currentColor"/>' +
      '<path d="M3 3h6v6H3V3z" fill="var(--icon-fill, var(--win-surface))"/>' +
      '<path d="M5 4h1v3h2v1H5V4zM10 5h1v2h-1z" fill="currentColor"/>'
  ),

  // Classic Macintosh Folder (Quicklinks titlebar & groups)
  folder: svgWrap(
    12,
    '0 0 12 12',
    '<path d="M1 2h4v1h1v1h5v6H1V2z" fill="currentColor"/>' +
      '<path d="M2 3h3v1H2zM2 5h8v4H2V5z" fill="var(--icon-fill, var(--win-surface))"/>'
  ),

  // Crisp 1-bit Sun + Cloud (Weather titlebar)
  weather: svgWrap(
    12,
    '0 0 12 12',
    '<path d="M7 1h2v1H7zM10 3h1v2h-1zM6 3h3v3H6z" fill="currentColor"/>' +
      '<path d="M3 5h4v1h2v1h1v3H1V7h1V6h1V5z" fill="currentColor"/>' +
      '<path d="M2 7h7v2H2V7z" fill="var(--icon-fill, var(--win-surface))"/>'
  ),

  // Classic Tear-off Calendar (Calendar titlebar & omnibar)
  calendar: svgWrap(
    12,
    '0 0 12 12',
    '<path d="M3 0h1v2H3zM8 0h1v2H8zM1 1h10v10H1V1z" fill="currentColor"/>' +
      '<path d="M2 4h8v6H2V4z" fill="var(--icon-fill, var(--win-surface))"/>' +
      '<path d="M3 5h2v1H3zM6 5h3v1H6zM3 7h2v2H3zM6 7h3v1H6z" fill="currentColor"/>'
  ),

  // Classic Desk Accessory Calculator (Calc titlebar)
  calc: svgWrap(
    12,
    '0 0 12 12',
    '<path d="M2 0h8v12H2V0z" fill="currentColor"/>' +
      '<path d="M3 1h6v3H3V1z" fill="var(--icon-fill, var(--win-surface))"/>' +
      '<path d="M3 5h2v2H3zM6 5h3v2H6zM3 8h2v2H3zM6 8h3v2H6z" fill="var(--icon-fill, var(--win-surface))"/>'
  ),

  // Hourglass / Stopwatch (Timer titlebar)
  timer: svgWrap(
    12,
    '0 0 12 12',
    '<path d="M2 0h8v2H9v2H8v1H7v2h1v1h1v2h1v2H2v-2h1V8h1V7h1V5H4V4H3V2H2V0z" fill="currentColor"/>' +
      '<path d="M4 2h4v2H7v1H5V4H4V2zM5 7h2v1h1v2H4V8h1V7z" fill="var(--icon-fill, var(--win-surface))"/>' +
      '<path d="M5 9h2v1H5z" fill="currentColor"/>'
  ),

  // MacWrite Note Page (Sticky titlebar & omnibar)
  note: svgWrap(
    12,
    '0 0 12 12',
    '<path d="M2 0h6v1h1v1h1v10H2V0z" fill="currentColor"/>' +
      '<path d="M3 1h4v2h2v8H3V1z" fill="var(--icon-fill, var(--win-surface))"/>' +
      '<path d="M4 4h4v1H4zM4 6h4v1H4zM4 8h3v1H4z" fill="currentColor"/>'
  ),

  // Susan Kare Font Suitcase ("A")
  fontCase: svgWrap(
    12,
    '0 0 12 12',
    '<path d="M4 1h4v1h1v1h2v8H1V3h2V2h1V1z" fill="currentColor"/>' +
      '<path d="M5 2h2v1H5zM2 4h8v6H2V4z" fill="var(--icon-fill, var(--win-surface))"/>' +
      '<path d="M5 5h2v1h1v3H7V8H5v1H4V6h1V5zm0 2h2V6H5v1z" fill="currentColor"/>'
  ),

  // Susan Kare 3.5" Floppy Disk (Save / Backup / Export)
  floppy: svgWrap(
    12,
    '0 0 12 12',
    '<path d="M1 1h9v1h1v9H1V1z" fill="currentColor"/>' +
      '<path d="M3 2h5v3H3V2zM3 7h6v3H3V7z" fill="var(--icon-fill, var(--win-surface))"/>' +
      '<path d="M6 2h1v2H6zM4 8h4v1H4z" fill="currentColor"/>'
  ),

  // Susan Kare Paint Bucket / Palette (Themes)
  palette: svgWrap(
    12,
    '0 0 12 12',
    '<path d="M4 1h4v1h2v2h1v4h-1v2H8v1H4v-1H2V8H1V4h1V2h2V1z" fill="currentColor"/>' +
      '<path d="M4 2h4v1h2v4H9v2H7V8H5v2H3V8H2V4h2V2z" fill="var(--icon-fill, var(--win-surface))"/>' +
      '<path d="M4 4h1v1H4zM7 4h1v1H7zM4 6h1v1H4z" fill="currentColor"/>'
  ),

  // Susan Kare Speaker with Sound Waves (Sound & Radio)
  speaker: svgWrap(
    12,
    '0 0 12 12',
    '<path d="M1 4h2v1h1V4h1V3h1V2h1v8H6V9H5V8H4V7H3v1H1V4z" fill="currentColor"/>' +
      '<path d="M8 4h1v4H8zM10 3h1v6h-1z" fill="currentColor"/>'
  ),

  // Susan Kare Pencil (Edit quicklinks / groups / events)
  pencil: svgWrap(
    12,
    '0 0 12 12',
    '<path d="M8 1h2v1h1v2h-1v1H9v1H8v1H7v1H6v1H5v1H2v-3h1V6h1V5h1V4h1V3h1V2h1V1z" fill="currentColor"/>' +
      '<path d="M8 2h1v1H8zM7 3h1v1H7zM6 4h1v1H6zM5 5h1v1H5zM4 6h1v1H4zM3 7h1v2H3V7z" fill="var(--icon-fill, var(--win-surface))"/>'
  ),

  // Susan Kare Trash Can (Clear / Delete)
  trash: svgWrap(
    12,
    '0 0 12 12',
    '<path d="M4 1h4v1h3v1H1V2h3V1zM2 4h8v7H2V4z" fill="currentColor"/>' +
      '<path d="M3 5h1v5H3zM5 5h2v5H5zM8 5h1v5H8z" fill="var(--icon-fill, var(--win-surface))"/>'
  ),

  // Crisp 1-bit Sun (Light mode tray button)
  sunMini: svgWrap(
    12,
    '0 0 12 12',
    '<path d="M5 1h2v1H5zM5 10h2v1H5zM1 5h1v2H1zM10 5h1v2h-1zM2 2h1v1H2zM9 2h1v1H9zM2 9h1v1H2zM9 9h1v1H9z" fill="currentColor"/>' +
      '<path d="M4 3h4v1h1v4H8v1H4V8H3V4h1V3z" fill="currentColor"/>' +
      '<path d="M5 4h2v1h1v2H7v1H5V7H4V5h1V4z" fill="var(--icon-fill, var(--win-surface))"/>'
  ),

  // Crisp 1-bit Crescent Moon (Dim mode tray button)
  moonMini: svgWrap(
    12,
    '0 0 12 12',
    '<path d="M5 1h3v1H7v1H6v4h1v1h2v1H8v1H4V9H3V8H2V4h1V3h1V2h1V1z" fill="currentColor"/>'
  ),

  // Crisp 1-bit Link / External Arrow (Quicklink matches & URLs)
  linkArrow: svgWrap(
    12,
    '0 0 12 12',
    '<path d="M5 2h5v5H9V4H8v1H7v1H6v1H5v1H4V7h1V6h1V5h1V4h1V3H5V2zM2 5h2v1H3v3h3V8h1v2H2V5z" fill="currentColor"/>'
  ),

  // Crisp 1-bit Equals / Math badge
  equals: svgWrap(
    12,
    '0 0 12 12',
    '<path d="M2 3h8v2H2zM2 7h8v2H2z" fill="currentColor"/>'
  ),

  // Crisp 1-bit Plus
  plus: svgWrap(
    12,
    '0 0 12 12',
    '<path d="M5 2h2v3h3v2H7v3H5V7H2V5h3V2z" fill="currentColor"/>'
  ),

  // Crisp 1-bit Refresh Arrows
  refresh: svgWrap(
    12,
    '0 0 12 12',
    '<path d="M3 2h5v1h1v1h1V2h1v4H7V5h2V4H8V3H4v2H2V3h1V2zM2 6h4v1H4v1h1v1h4V7h2v2h-1v1H5V9H4V8H3v2H2V6z" fill="currentColor"/>'
  ),

  // Crisp 1-bit Backspace Key
  backspace: svgWrap(
    14,
    '0 0 14 10',
    '<path d="M4 1h9v8H4V8H3V7H2V6H1V4h1V3h1V2h1V1z" fill="currentColor"/>' +
      '<path d="M4 2h8v6H4V7H3V6H2V4h1V3h1V2z" fill="var(--icon-fill, var(--win-surface))"/>' +
      '<path d="M6 3h1v1H6zM9 3h1v1H9zM7 4h2v2H7zM6 6h1v1H6zM9 6h1v1H9z" fill="currentColor"/>'
  ),

  // Crisp 1-bit Reset Window Grid icon
  resetGrid: svgWrap(
    12,
    '0 0 12 12',
    '<path d="M1 1h4v4H1zM7 1h4v4H7zM1 7h4v4H1zM7 7h4v4H7z" fill="currentColor"/>' +
      '<path d="M2 2h2v2H2zM8 2h2v2H8zM2 8h2v2H2zM8 8h2v2H8z" fill="var(--icon-fill, var(--win-surface))"/>'
  )
};
