/* ==========================================================================
   3D PIXEL WARP STARFIELD SCREENSAVER
   - Locked constant deep-space palette (#04060c sky; #ffffff/#a8bed8/#536882 stars)
   - No clock HUD; wakes only on click or keydown (with 350ms launch grace period)
   - Live viewport resize support
   ========================================================================== */

import { drawPixelLine } from './clock.js';

let screensaverRaf = null;
let screensaverActive = false;
let screensaverStartedAt = 0;
let starPool = [];
let ssWidth = 0;
let ssHeight = 0;

export function isScreensaverActive() {
  return screensaverActive;
}

function initStarfieldDimensions(canvas) {
  ssWidth = Math.max(240, Math.floor(window.innerWidth / 2));
  ssHeight = Math.max(160, Math.floor(window.innerHeight / 2));
  canvas.width = ssWidth;
  canvas.height = ssHeight;

  starPool = [];
  for (let i = 0; i < 130; i++) {
    starPool.push({
      x: (Math.random() - 0.5) * ssWidth * 1.8,
      y: (Math.random() - 0.5) * ssHeight * 1.8,
      z: Math.random() * ssWidth + 1,
      sparkle: i % 7 === 0
    });
  }
}

function onScreensaverResize() {
  if (!screensaverActive) return;
  const canvas = document.getElementById('screensaver-canvas');
  if (canvas) initStarfieldDimensions(canvas);
}

export function startScreensaver() {
  if (screensaverActive) return;
  const overlay = document.getElementById('screensaver-overlay');
  const canvas = document.getElementById('screensaver-canvas');
  if (!overlay || !canvas) return;

  screensaverActive = true;
  screensaverStartedAt = Date.now();
  overlay.classList.remove('hidden');
  initStarfieldDimensions(canvas);
  window.addEventListener('resize', onScreensaverResize);

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const stepFrame = () => {
    if (!screensaverActive) return;
    if (document.hidden) {
      screensaverRaf = requestAnimationFrame(stepFrame);
      return;
    }
    const w = ssWidth;
    const h = ssHeight;

    ctx.fillStyle = '#04060c';
    ctx.fillRect(0, 0, w, h);

    const cx = w >> 1;
    const cy = h >> 1;

    for (let i = 0; i < starPool.length; i++) {
      const st = starPool[i];
      const prevZ = st.z;
      st.z -= 2.8;
      if (st.z <= 1) {
        st.x = (Math.random() - 0.5) * w * 1.8;
        st.y = (Math.random() - 0.5) * h * 1.8;
        st.z = w;
        continue;
      }

      const sx = Math.round(cx + (st.x / st.z) * (w * 0.55));
      const sy = Math.round(cy + (st.y / st.z) * (w * 0.55));
      const px = Math.round(cx + (st.x / prevZ) * (w * 0.55));
      const py = Math.round(cy + (st.y / prevZ) * (w * 0.55));

      if (sx >= 0 && sx < w && sy >= 0 && sy < h) {
        const near = st.z < w * 0.35;
        const mid = st.z < w * 0.65;
        const color = near ? '#ffffff' : mid ? '#a8bed8' : '#536882';
        ctx.fillStyle = color;

        if (near && st.sparkle) {
          ctx.fillRect(sx, sy - 1, 1, 3);
          ctx.fillRect(sx - 1, sy, 3, 1);
        } else if (near) {
          drawPixelLine(ctx, px, py, sx, sy, color, 2);
        } else {
          ctx.fillRect(sx, sy, mid ? 2 : 1, mid ? 2 : 1);
        }
      }
    }

    screensaverRaf = requestAnimationFrame(stepFrame);
  };

  stepFrame();
}

export function stopScreensaver() {
  if (!screensaverActive) return;
  if (Date.now() - screensaverStartedAt < 350) return;
  screensaverActive = false;
  window.removeEventListener('resize', onScreensaverResize);
  if (screensaverRaf) {
    cancelAnimationFrame(screensaverRaf);
    screensaverRaf = null;
  }
  const overlay = document.getElementById('screensaver-overlay');
  if (overlay) overlay.classList.add('hidden');
}

export function bindScreensaverEvents() {
  document.getElementById('trigger-screensaver-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    startScreensaver();
  });

  document.getElementById('screensaver-overlay')?.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    stopScreensaver();
  });
}
