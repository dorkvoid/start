/* ==========================================================================
   CORE CONSTANTS, DEFAULTS, PRESETS & METADATA
   ========================================================================== */

export const STORAGE_KEY = 'win87_firefox_startpage_v2';
export const VAULT_BACKUP_KEY = 'win87_permanent_vault_v1';

export const VALID_FONTS = [
  'dos-vga',
  'pixelify',
  'pixel-sans',
  'pixel-sans-bold',
  'share-tech',
  'silkscreen'
];

export const SEARCH_ENGINES = {
  google: { code: 'GGL', name: 'Google', url: 'https://www.google.com/search?q=' },
  ddg: { code: 'DDG', name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=' },
  brave: { code: 'BRV', name: 'Brave', url: 'https://search.brave.com/search?q=' },
  startpage: { code: 'STP', name: 'Startpage', url: 'https://www.startpage.com/do/dsearch?query=' },
  wikipedia: { code: 'WIKI', name: 'Wikipedia', url: 'https://en.wikipedia.org/w/index.php?search=' }
};

export const ENGINE_ORDER = ['google', 'ddg', 'brave', 'startpage', 'wikipedia'];

export const BANG_SHORTCUTS = {
  '!g': { name: 'Google', url: 'https://www.google.com/search?q=' },
  '!ddg': { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=' },
  '!b': { name: 'Brave', url: 'https://search.brave.com/search?q=' },
  '!sp': { name: 'Startpage', url: 'https://www.startpage.com/do/dsearch?query=' },
  '!yt': { name: 'YouTube', url: 'https://www.youtube.com/results?search_query=' },
  '!w': { name: 'Wikipedia', url: 'https://en.wikipedia.org/w/index.php?search=' },
  '!r': { name: 'Reddit', url: 'https://www.reddit.com/search/?q=' },
  '!gh': { name: 'GitHub', url: 'https://github.com/search?q=' },
  '!hn': { name: 'Hacker News', url: 'https://hn.algolia.com/?q=' },
  '!maps': { name: 'Google Maps', url: 'https://www.google.com/maps/search/' },
  '!amz': { name: 'Amazon', url: 'https://www.amazon.com/s?k=' },
  '!tr': { name: 'Google Translate', url: 'https://translate.google.com/?sl=auto&tl=en&text=' },
  '!wa': { name: 'WolframAlpha', url: 'https://www.wolframalpha.com/input?i=' },
  '!so': { name: 'Stack Overflow', url: 'https://stackoverflow.com/search?q=' },
  '!mdn': { name: 'MDN Web Docs', url: 'https://developer.mozilla.org/en-US/search?q=' },
  '!imdb': { name: 'IMDb', url: 'https://www.imdb.com/find/?q=' }
};

export const CLOCK_FACES = [
  { id: 'digital', code: 'DIG', name: 'Digital' },
  { id: 'analog', code: 'ANA', name: 'Analog' },
  { id: 'flip', code: 'FLIP', name: 'Flip Clock' },
  { id: 'sundial', code: 'SUN', name: 'Sundial' },
  { id: 'horizon', code: 'SKY', name: 'Horizon Sky' }
];

export const CLOCK_FACE_GRID_SPECS = {
  digital: { width: 312, height: 120 }, // 13 x 5 grid units
  flip:    { width: 312, height: 120 }, // 13 x 5 grid units
  analog:  { width: 312, height: 192 }, // 13 x 8 grid units
  sundial: { width: 312, height: 192 }, // 13 x 8 grid units
  horizon: { width: 312, height: 192 }  // 13 x 8 grid units
};

export const FIXED_GRID_WINDOWS = {
  'win-search': { width: 624, height: 120 },
  'win-calc': { width: 240, height: 264 },
  'win-timer': { width: 240, height: 192 }
};

export const DEFAULT_WINDOW_LAYOUT = {
  'win-search': { left: 24, top: 24, zIndex: 25 },
  'win-clock': { left: 672, top: 24, zIndex: 19 },
  'win-quicklinks': { left: 24, top: 168, zIndex: 18 },
  'win-weather': { left: 672, top: 168, zIndex: 17 },
  'win-calendar': { left: 672, top: 384, zIndex: 16 },
  'win-sticky': { left: 24, top: 384, zIndex: 21 },
  'win-calc': { left: 288, top: 384, zIndex: 14 },
  'win-timer': { left: 288, top: 672, zIndex: 15 },
  'popup-link-editor': { left: 216, top: 120, zIndex: 605 },
  'popup-backup': { left: 240, top: 96, zIndex: 620 }
};

export const DEFAULT_STATE = {
  theme: 'classic',
  tealDimmed: false,
  fontStyle: 'dos-vga',
  searchEngine: 'google',
  clockFace: 'digital',
  clock24h: false,
  openInNewTab: false,
  showFavicons: false,
  slashFocusSearch: true,
  pcSpeakerSfx: false,
  ytChimeId: 'QDUv_8Dw-Mw',
  ytAmbientId: '-3hvY-f9iHM',
  radioPlaying: false,
  radioVolume: 75,
  timerCustomSec: 300,
  snapToGrid: true,
  gridSize: 24,
  compactQuicklinks: false,
  activeGroupFilter: 'ALL',
  quicklinksSize: { width: 624, maxHeight: 456 },
  groups: ['General'],
  groupColors: {},
  collapsedGroups: {},
  shadedWindows: {},
  quicklinks: [],
  searchHistory: [],
  weather: {
    city: 'Richardson, TX',
    lat: 32.9483,
    lon: -96.7299,
    unit: 'fahrenheit',
    cache: null
  },
  stickyNotes: [
    { id: 'sticky_1', text: '', left: 24, top: 384, zIndex: 21 }
  ],
  calendarMarkers: {},
  calendarHighlights: {},
  calendarMarkersOpen: false,
  visibleWindows: {
    'win-weather': true,
    'win-calendar': true,
    'win-sticky': true,
    'win-calc': true,
    'win-timer': false
  },
  windowPositions: JSON.parse(JSON.stringify(DEFAULT_WINDOW_LAYOUT))
};

export const CAL_HIGHLIGHT_COLORS = {
  yellow:   { key: 'yellow',   label: 'Yellow',   bg: '#fde047', dither: '#eab308' },
  coral:    { key: 'coral',    label: 'Coral',    bg: '#fca5a5', dither: '#f87171' },
  mint:     { key: 'mint',     label: 'Mint',     bg: '#86efac', dither: '#4ade80' },
  sky:      { key: 'sky',      label: 'Sky',      bg: '#93c5fd', dither: '#60a5fa' },
  lavender: { key: 'lavender', label: 'Lavender', bg: '#d8b4fe', dither: '#c084fc' }
};

export const GROUP_COLOR_PRESETS = {
  default: { label: 'Default',  swatch: '#8a94a6', dither: '', border: '' },
  blue:    { label: 'Cobalt',   swatch: '#3b82f6', dither: 'rgba(59, 130, 246, 0.28)', border: '#2e6fd9' },
  teal:    { label: 'Teal',     swatch: '#14b8a6', dither: 'rgba(20, 184, 166, 0.28)', border: '#118f80' },
  green:   { label: 'Phosphor', swatch: '#22c55e', dither: 'rgba(34, 197, 94, 0.28)',  border: '#1b9e4b' },
  amber:   { label: 'Amber',    swatch: '#f59e0b', dither: 'rgba(245, 158, 11, 0.30)', border: '#c97a10' },
  red:     { label: 'Crimson',  swatch: '#ef4444', dither: 'rgba(239, 68, 68, 0.28)',  border: '#c93434' },
  purple:  { label: 'Magenta',  swatch: '#a855f7', dither: 'rgba(168, 85, 247, 0.28)', border: '#873dd1' }
};

export const LEGACY_STATION_MAP = {
  chillsynth: 'UedTcufyrHc',
  nightride: 'gopYmb38DgM',
  vaporwaves: 'tLYL_3NcJck',
  groovesalad: '4xDzrJKXOOY',
  defcon: 'gopYmb38DgM',
  'pc-room': '-3hvY-f9iHM',
  'tape-drone': '5kDp0t8GhQY'
};

export const WMO_CODES = {
  0: 'CLEAR SKY',
  1: 'MAINLY CLEAR',
  2: 'PARTLY CLOUDY',
  3: 'OVERCAST',
  45: 'FOGGY',
  48: 'RIME FOG',
  51: 'LIGHT DRIZZLE',
  53: 'DRIZZLE',
  55: 'HEAVY DRIZZLE',
  61: 'LIGHT RAIN',
  63: 'MODERATE RAIN',
  65: 'HEAVY RAIN',
  71: 'LIGHT SNOW',
  73: 'MODERATE SNOW',
  75: 'HEAVY SNOW',
  77: 'SNOW GRAINS',
  80: 'RAIN SHOWERS',
  81: 'MOD SHOWERS',
  82: 'HEAVY SHOWERS',
  85: 'SNOW SHOWERS',
  86: 'HEAVY SNOW',
  95: 'THUNDERSTORM',
  96: 'STORM + HAIL',
  99: 'SEVERE STORM'
};

export const PIXEL_X_SVG =
  '<svg width="10" height="10" viewBox="0 0 5 5" shape-rendering="crispEdges" aria-hidden="true">' +
  '<path d="M0 0h1v1H0zM4 0h1v1H4zM1 1h1v1H1zM3 1h1v1H3zM2 2h1v1H2zM1 3h1v1H1zM3 3h1v1H3zM0 4h1v1H0zM4 4h1v1H4z" fill="#ffffff"/>' +
  '</svg>';
