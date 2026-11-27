/* ==========================================================================
   3D PIXEL WARP STARFIELD SCREENSAVER
   - Locked constant deep-space palette (#04060c sky; #ffffff/#a8bed8/#536882 stars
     plus deep-space Bayer-dithered cosmic tones strictly between #04060c & #536882)
   - Delta-time physics, smooth hyperspace ramp-in, gentle orbital camera drift,
     tapered 3-tone pixel warp streaks, Bayer-dithered Milky Way dust band,
     distant 1-bit pixel ringed planet, twinkling deep stars & grazing meteors
   - No clock HUD; wakes only on click or keydown (with 350ms launch grace period)
   - Live viewport resize support & prefers-reduced-motion comfort
   ========================================================================== */

import { drawPixelLine } from './clock.js';

const SS_BG_HEX = '#04060c';
const SS_STAR_BRIGHT = '#ffffff';
const SS_STAR_MID = '#a8bed8';
const SS_STAR_FAR = '#536882';
const SS_TAIL_DEEP = '#2c3d57';
const SS_NEBULA_STEPS = ['#04060c', '#080e1b', '#0e172c', '#162440', '#213354'];

// Classic 4x4 ordered Bayer matrix (values 0..15) for authentic 1980s pixel dithering
const SS_BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5]
];

let screensaverRaf = null;
let screensaverActive = false;
let screensaverStartedAt = 0;
let ssLastFrameMs = 0;
let ssElapsedSec = 0;
let ssWidth = 0;
let ssHeight = 0;
let ssMaxZ = 640;
let ssBackdropCanvas = null;
let ssBackdropPad = 12;
let ssStarPool = [];
let ssTwinklePool = [];
let ssMeteor = null;
let ssNextMeteorAt = 4.5;
let ssReducedMotion = false;

export function isScreensaverActive() {
  return screensaverActive;
}

function ssHash2D(x, y) {
  let n = (x * 374761393 + y * 668265263) ^ 0x5bf03635;
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

function ssValueNoise(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = ssHash2D(ix, iy);
  const b = ssHash2D(ix + 1, iy);
  const c = ssHash2D(ix, iy + 1);
  const d = ssHash2D(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function ssFbm(x, y) {
  return (
    ssValueNoise(x, y) * 0.56 +
    ssValueNoise(x * 2.1 + 17.3, y * 2.1 + 9.1) * 0.29 +
    ssValueNoise(x * 4.3 + 41.7, y * 4.3 + 27.4) * 0.15
  );
}

/* Draw a subtle, iconic 1-bit pixel-art ringed planet & tiny moon into the distant backdrop */
function ssDrawDistantRingedPlanet(ctx, cx, cy, r) {
  // Back arc of pixel planetary rings (behind planet sphere)
  const rxOut = Math.round(r * 2.45);
  const ryOut = Math.round(r * 0.62);
  const rxIn = Math.round(r * 1.48);
  const ryIn = Math.round(r * 0.35);
  const tilt = -0.34;
  const cosT = Math.cos(tilt);
  const sinT = Math.sin(tilt);

  const drawRingHalf = (drawFront) => {
    for (let dy = -ryOut - 6; dy <= ryOut + 6; dy++) {
      for (let dx = -rxOut - 2; dx <= rxOut + 2; dx++) {
        // Un-rotate into ring plane
        const ux = dx * cosT + dy * sinT;
        const uy = -dx * sinT + dy * cosT;
        const isFront = uy >= 0;
        if (isFront !== drawFront) continue;

        const outD = (ux * ux) / (rxOut * rxOut) + (uy * uy) / (ryOut * ryOut);
        const inD = (ux * ux) / (rxIn * rxIn) + (uy * uy) / (ryIn * ryIn);
        if (outD <= 1.0 && inD >= 1.0) {
          // Cassini division gap
          const ringFrac = (Math.sqrt(outD) - rxIn / rxOut) / (1 - rxIn / rxOut);
          if (ringFrac > 0.54 && ringFrac < 0.64) continue;

          // Subtle planet shadow cast across back-right ring
          if (!drawFront && ux > r * 0.15 && uy < 0 && ux < r * 1.9) {
            if (((cx + dx + cy + dy) & 1) === 0) continue;
            ctx.fillStyle = '#0c1322';
          } else {
            const litEdge = ringFrac > 0.72 || ringFrac < 0.25;
            const check = ((cx + dx + cy + dy) & 1) === 0;
            ctx.fillStyle = litEdge ? (check ? SS_STAR_MID : SS_STAR_FAR) : check ? SS_STAR_FAR : '#243248';
          }
          ctx.fillRect(cx + dx, cy + dy, 1, 1);
        }
      }
    }
  };

  drawRingHalf(false);

  // Planet body with crisp pixel terminator, atmospheric bands & Bayer shading
  const lightX = -0.58;
  const lightY = -0.42;
  const lightZ = 0.70;

  for (let y = -r; y <= r; y++) {
    for (let x = -r; x <= r; x++) {
      const d2 = x * x + y * y;
      if (d2 > r * r) continue;
      const nx = x / r;
      const ny = y / r;
      const nz = Math.sqrt(Math.max(0, 1 - d2 / (r * r)));

      // Subtle latitude band modulation
      const bandCoord = (ny * cosT - nx * sinT) * 6.5;
      const bandMod = Math.sin(bandCoord) * 0.11;
      const shade = Math.max(0, Math.min(1, nx * lightX + ny * lightY + nz * lightZ + bandMod));

      // Crisp 1px dark space silhouette rim on shadow side, faint crescent rim on lit side
      const isEdge = d2 >= (r - 1.15) * (r - 1.15);
      const bayer = SS_BAYER_4X4[(cy + y) & 3][(cx + x) & 3] / 16;

      let col = SS_BG_HEX;
      if (isEdge && shade > 0.45) {
        col = SS_STAR_MID;
      } else if (shade > 0.80 + bayer * 0.14) {
        col = SS_STAR_BRIGHT;
      } else if (shade > 0.56 + bayer * 0.18) {
        col = SS_STAR_MID;
      } else if (shade > 0.30 + bayer * 0.18) {
        col = SS_STAR_FAR;
      } else if (shade > 0.14 + bayer * 0.14) {
        col = '#1e2c44';
      } else {
        col = '#0a101d';
      }

      ctx.fillStyle = col;
      ctx.fillRect(cx + x, cy + y, 1, 1);
    }
  }

  drawRingHalf(true);

  // Tiny crescent satellite moon nearby
  const mx = cx + Math.round(r * 2.75);
  const my = cy - Math.round(r * 1.15);
  const mr = Math.max(3, Math.round(r * 0.24));
  for (let y = -mr; y <= mr; y++) {
    for (let x = -mr; x <= mr; x++) {
      const d2 = x * x + y * y;
      if (d2 > mr * mr) continue;
      const nx = x / mr;
      const ny = y / mr;
      const nz = Math.sqrt(Math.max(0, 1 - d2 / (mr * mr)));
      const s = nx * lightX + ny * lightY + nz * lightZ;
      ctx.fillStyle = s > 0.55 ? SS_STAR_BRIGHT : s > 0.22 ? SS_STAR_FAR : '#0a101d';
      ctx.fillRect(mx + x, my + y, 1, 1);
    }
  }
}

/* Draw a delicate distant tilted 1-bit pixel spiral galaxy in the lower-left cosmos */
function ssDrawDistantSpiralGalaxy(ctx, cx, cy, radius) {
  const tilt = -0.42;
  const cosT = Math.cos(tilt);
  const sinT = Math.sin(tilt);
  const squashY = 0.42;

  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const rx = dx * cosT + dy * sinT;
      const ry = (-dx * sinT + dy * cosT) / squashY;
      const dist = Math.hypot(rx, ry);
      if (dist > radius) continue;

      const normR = dist / radius;
      const ang = Math.atan2(ry, rx);
      // Two logarithmic-style trailing spiral arms
      const armWave = 0.5 + 0.5 * Math.cos(2 * ang - normR * 5.8);
      const coreGlow = Math.exp(-normR * normR * 9.5);
      const diskEnv = Math.exp(-normR * normR * 2.6);
      const val = Math.min(1, coreGlow * 1.15 + diskEnv * (0.25 + 0.65 * Math.pow(armWave, 2.2)));
      const bayer = SS_BAYER_4X4[(cy + dy) & 3][(cx + dx) & 3] / 16;

      if (val > 0.86 + bayer * 0.14) {
        ctx.fillStyle = SS_STAR_BRIGHT;
      } else if (val > 0.54 + bayer * 0.22) {
        ctx.fillStyle = SS_STAR_MID;
      } else if (val > 0.28 + bayer * 0.22) {
        ctx.fillStyle = SS_STAR_FAR;
      } else if (val > 0.13 + bayer * 0.16) {
        ctx.fillStyle = '#192742';
      } else {
        continue;
      }
      ctx.fillRect(cx + dx, cy + dy, 1, 1);
    }
  }
}

/* Pre-render crisp 1px Bayer-dithered Milky Way dust rift, distant stars, ringed planet & spiral galaxy */
function ssBuildBackdrop(w, h) {
  const pad = ssBackdropPad;
  const bw = w + pad * 2;
  const bh = h + pad * 2;

  if (!ssBackdropCanvas) {
    ssBackdropCanvas = document.createElement('canvas');
  }
  ssBackdropCanvas.width = bw;
  ssBackdropCanvas.height = bh;

  const bctx = ssBackdropCanvas.getContext('2d');
  if (!bctx) return;
  bctx.imageSmoothingEnabled = false;

  bctx.fillStyle = SS_BG_HEX;
  bctx.fillRect(0, 0, bw, bh);

  // 1. Diagonal 1px Bayer-dithered Milky Way dust band (sample noise at 2px grid, dither crisp 1px pixels!)
  for (let py = 0; py < bh; py += 2) {
    const ny = py / bh;
    for (let px = 0; px < bw; px += 2) {
      const nx = px / bw;
      const bandCenter = 0.74 - nx * 0.48 + Math.sin(nx * Math.PI * 1.7 + 0.5) * 0.08;
      const bandDist = Math.abs(ny - bandCenter);
      const bandEnv = Math.exp(-bandDist * bandDist * 22.0);
      if (bandEnv < 0.05) continue;

      const cloud = ssFbm(nx * 5.2 + 2.1, ny * 5.2 + 1.4);
      const rift = Math.exp(-Math.pow((bandDist - 0.016 * Math.sin(nx * 9.0)) * 27.0, 2));
      const intensity = Math.max(0, bandEnv * (cloud * 1.24 - 0.20) * (1 - rift * 0.46));
      if (intensity <= 0.03) continue;

      const scaled = Math.min(0.999, intensity * 1.32) * (SS_NEBULA_STEPS.length - 1);
      const lo = Math.floor(scaled);
      const frac = scaled - lo;

      for (let oy = 0; oy < 2; oy++) {
        const y = py + oy;
        if (y >= bh) break;
        const bRow = SS_BAYER_4X4[y & 3];
        for (let ox = 0; ox < 2; ox++) {
          const x = px + ox;
          if (x >= bw) break;
          const idx = Math.min(SS_NEBULA_STEPS.length - 1, lo + (frac > bRow[x & 3] / 16 ? 1 : 0));
          if (idx > 0) {
            bctx.fillStyle = SS_NEBULA_STEPS[idx];
            bctx.fillRect(x, y, 1, 1);
          }
        }
      }
    }
  }

  // 2. Crisp deep-space distant pinprick starfield (richer star clusters along the galactic band)
  const bgCount = Math.min(340, Math.max(170, Math.floor((bw * bh) / 920)));
  for (let i = 0; i < bgCount; i++) {
    const rx = ssHash2D(i * 13 + 7, 31);
    let ry = ssHash2D(i * 29 + 11, 67);
    const bandCenter = 0.74 - rx * 0.48 + Math.sin(rx * Math.PI * 1.7 + 0.5) * 0.08;
    // Gently pull ~35% of distant pinpricks into the Milky Way star clouds
    if (i % 3 === 0) {
      ry = Math.max(0.01, Math.min(0.99, bandCenter + (ry - 0.5) * 0.28));
    }
    const sx = Math.floor(rx * bw);
    const sy = Math.floor(ry * bh);
    const inBand = Math.abs(ry - bandCenter) < 0.16;
    const brightRoll = ssHash2D(i * 47 + 3, 97);

    if (brightRoll > 0.90 && inBand) {
      bctx.fillStyle = SS_STAR_MID;
    } else if (brightRoll > 0.54 || inBand) {
      bctx.fillStyle = SS_STAR_FAR;
    } else {
      bctx.fillStyle = '#26364d';
    }
    bctx.fillRect(sx, sy, 1, 1);
  }

  // 3. Distant 1-bit pixel ringed planet & crescent moon (upper-right) + spiral galaxy (lower-left)
  const planetR = Math.max(10, Math.min(17, Math.round(Math.min(w, h) * 0.044)));
  ssDrawDistantRingedPlanet(bctx, Math.round(bw * 0.80), Math.round(bh * 0.23), planetR);

  const galaxyR = Math.max(11, Math.min(18, Math.round(Math.min(w, h) * 0.046)));
  ssDrawDistantSpiralGalaxy(bctx, Math.round(bw * 0.17), Math.round(bh * 0.77), galaxyR);
}

/* Spawn a 3D warp star safely away from the dead-center singularity */
function ssResetStar(st, w, h, randomDepth) {
  const angle = Math.random() * Math.PI * 2;
  // Tight inner exclusion ring so center tunnel feels infinitely deep without frozen dots
  const minR = Math.min(w, h) * 0.022;
  const maxR = Math.hypot(w, h) * 0.78;
  const radius = minR + Math.pow(Math.random(), 0.82) * (maxR - minR);

  st.x = Math.cos(angle) * radius;
  st.y = Math.sin(angle) * radius * (h / w) * 1.12;
  st.z = randomDepth ? 12 + Math.random() * (ssMaxZ - 12) : ssMaxZ * (0.82 + Math.random() * 0.18);
  st.speed = 0.78 + Math.random() * 0.52;
  st.sparkle = Math.random() < 0.16;
  st.bright = Math.random() < 0.30;
}

function ssSpawnMeteor(w, h) {
  const fromLeft = Math.random() < 0.65;
  const startX = fromLeft ? w * (0.08 + Math.random() * 0.45) : w * (0.48 + Math.random() * 0.44);
  const startY = h * (0.04 + Math.random() * 0.34);
  const speed = 155 + Math.random() * 95;
  const angle = fromLeft ? 0.36 + Math.random() * 0.32 : Math.PI - (0.36 + Math.random() * 0.32);

  ssMeteor = {
    x: startX,
    y: startY,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    age: 0,
    life: 0.75 + Math.random() * 0.55
  };
}

function initStarfieldDimensions(canvas) {
  ssWidth = Math.max(280, Math.floor(window.innerWidth / 2));
  ssHeight = Math.max(180, Math.floor(window.innerHeight / 2));
  ssMaxZ = Math.max(ssWidth, ssHeight) * 1.15;
  canvas.width = ssWidth;
  canvas.height = ssHeight;

  ssBuildBackdrop(ssWidth, ssHeight);

  // Rich 340-star active 3D warp field scaled gracefully for screen size
  const targetStars = Math.min(380, Math.max(220, Math.floor((ssWidth * ssHeight) / 760)));
  ssStarPool = [];
  for (let i = 0; i < targetStars; i++) {
    const st = { x: 0, y: 0, z: ssMaxZ, speed: 1, sparkle: false, bright: false };
    ssResetStar(st, ssWidth, ssHeight, true);
    ssStarPool.push(st);
  }

  // Dedicated twinkling distant cross/diamond stars in the deep sky
  ssTwinklePool = [];
  for (let i = 0; i < 32; i++) {
    ssTwinklePool.push({
      x: Math.floor(ssHash2D(i * 19 + 5, 113) * ssWidth),
      y: Math.floor(ssHash2D(i * 37 + 9, 151) * ssHeight),
      phase: Math.random() * Math.PI * 2,
      rate: 1.4 + Math.random() * 2.2,
      big: i % 5 === 0
    });
  }

  ssMeteor = null;
}

function onScreensaverResize() {
  if (!screensaverActive) return;
  const canvas = document.getElementById('screensaver-canvas');
  if (canvas) initStarfieldDimensions(canvas);
}

function ssDrawPixelSparkle(ctx, x, y, large, isBrightCore) {
  ctx.fillStyle = SS_STAR_FAR;
  if (large) {
    ctx.fillRect(x, y - 3, 1, 7);
    ctx.fillRect(x - 3, y, 7, 1);
  }
  ctx.fillStyle = SS_STAR_MID;
  ctx.fillRect(x, y - 2, 1, 5);
  ctx.fillRect(x - 2, y, 5, 1);
  ctx.fillStyle = isBrightCore ? SS_STAR_BRIGHT : SS_STAR_MID;
  ctx.fillRect(x, y - 1, 1, 3);
  ctx.fillRect(x - 1, y, 3, 1);
  if (large) {
    ctx.fillStyle = SS_STAR_BRIGHT;
    ctx.fillRect(x, y, 1, 1);
  }
}

export function startScreensaver() {
  if (screensaverActive) return;
  const overlay = document.getElementById('screensaver-overlay');
  const canvas = document.getElementById('screensaver-canvas');
  if (!overlay || !canvas) return;

  screensaverActive = true;
  screensaverStartedAt = Date.now();
  ssElapsedSec = 0;
  ssLastFrameMs = performance.now();
  ssNextMeteorAt = 3.2 + Math.random() * 3.5;
  ssReducedMotion = Boolean(
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  overlay.classList.remove('hidden');
  initStarfieldDimensions(canvas);
  window.addEventListener('resize', onScreensaverResize);

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.imageSmoothingEnabled = false;

  const stepFrame = (nowMs) => {
    if (!screensaverActive) return;
    if (document.hidden) {
      ssLastFrameMs = nowMs;
      screensaverRaf = requestAnimationFrame(stepFrame);
      return;
    }

    const dt = Math.min(0.05, Math.max(0.001, (nowMs - ssLastFrameMs) / 1000));
    ssLastFrameMs = nowMs;
    ssElapsedSec += dt;

    const w = ssWidth;
    const h = ssHeight;
    const focal = Math.min(w, h) * 0.88;

    // Gentle orbital figure-8 camera steering drift (disabled under reduced motion)
    const driftX = ssReducedMotion ? 0 : Math.sin(ssElapsedSec * 0.23) * (w * 0.11);
    const driftY = ssReducedMotion ? 0 : Math.sin(ssElapsedSec * 0.37 + 0.8) * (h * 0.085);
    const cx = w * 0.5 + driftX;
    const cy = h * 0.5 + driftY;

    // 1. Blit pre-rendered Bayer-dithered Milky Way + ringed planet with subtle inverse parallax
    if (ssBackdropCanvas) {
      const paraX = Math.round(-ssBackdropPad - (driftX / Math.max(1, w)) * ssBackdropPad * 1.4);
      const paraY = Math.round(-ssBackdropPad - (driftY / Math.max(1, h)) * ssBackdropPad * 1.4);
      ctx.drawImage(ssBackdropCanvas, paraX, paraY);
    } else {
      ctx.fillStyle = SS_BG_HEX;
      ctx.fillRect(0, 0, w, h);
    }

    // 2. Twinkling distant deep-space pixel stars (shift gently with background parallax)
    const bgShiftX = Math.round(-(driftX / Math.max(1, w)) * ssBackdropPad * 1.4);
    const bgShiftY = Math.round(-(driftY / Math.max(1, h)) * ssBackdropPad * 1.4);
    for (let i = 0; i < ssTwinklePool.length; i++) {
      const tw = ssTwinklePool[i];
      const pulse = 0.5 + 0.5 * Math.sin(ssElapsedSec * tw.rate + tw.phase);
      const tx = tw.x + bgShiftX;
      const ty = tw.y + bgShiftY;
      if (tx < 2 || tx >= w - 2 || ty < 2 || ty >= h - 2) continue;

      if (tw.big && pulse > 0.72) {
        ssDrawPixelSparkle(ctx, tx, ty, false, pulse > 0.88);
      } else if (pulse > 0.55) {
        ctx.fillStyle = pulse > 0.85 ? SS_STAR_BRIGHT : SS_STAR_MID;
        ctx.fillRect(tx, ty, 1, 1);
      } else {
        ctx.fillStyle = SS_STAR_FAR;
        ctx.fillRect(tx, ty, 1, 1);
      }
    }

    // 3. Occasional distant pixel meteor gliding cleanly across deep space
    if (!ssReducedMotion) {
      if (!ssMeteor && ssElapsedSec >= ssNextMeteorAt) {
        ssSpawnMeteor(w, h);
      }
      if (ssMeteor) {
        ssMeteor.age += dt;
        ssMeteor.x += ssMeteor.vx * dt;
        ssMeteor.y += ssMeteor.vy * dt;
        const lifeT = ssMeteor.age / ssMeteor.life;
        if (lifeT >= 1 || ssMeteor.x < -40 || ssMeteor.x > w + 40 || ssMeteor.y > h + 40) {
          ssMeteor = null;
          ssNextMeteorAt = ssElapsedSec + 5.5 + Math.random() * 6.5;
        } else {
          const env = lifeT < 0.2 ? lifeT / 0.2 : Math.max(0, (1 - lifeT) / 0.8);
          const trailSec = 0.16 * env;
          const hx = ssMeteor.x;
          const hy = ssMeteor.y;
          const mx = hx - ssMeteor.vx * trailSec * 0.45;
          const my = hy - ssMeteor.vy * trailSec * 0.45;
          const tx = hx - ssMeteor.vx * trailSec;
          const ty = hy - ssMeteor.vy * trailSec;

          drawPixelLine(ctx, tx, ty, mx, my, SS_STAR_FAR, 1);
          drawPixelLine(ctx, mx, my, hx, hy, SS_STAR_MID, 1);
          ctx.fillStyle = SS_STAR_BRIGHT;
          ctx.fillRect(Math.round(hx), Math.round(hy), 2, 2);
          // Occasional 1px trailing meteor spark
          if (Math.floor(ssElapsedSec * 24) % 2 === 0) {
            ctx.fillStyle = SS_STAR_FAR;
            ctx.fillRect(Math.round(mx) + 1, Math.round(my) - 1, 1, 1);
          }
        }
      }
    }

    // 4. Smooth hyperspace ramp-in + gentle breathing cruise velocity
    const launchRamp = Math.min(1, 0.28 + ssElapsedSec * 0.65);
    const warpBreath = ssReducedMotion ? 0.35 : 1.0 + 0.14 * Math.sin(ssElapsedSec * 0.42);
    const baseSpeed = ssMaxZ * 0.34 * launchRamp * warpBreath;

    // 5. Render 3D pixel warp starfield with tapered 3-tone velocity streaks
    for (let i = 0; i < ssStarPool.length; i++) {
      const st = ssStarPool[i];
      const dz = baseSpeed * st.speed * dt;
      st.z -= dz;

      if (st.z <= 6) {
        ssResetStar(st, w, h, false);
        continue;
      }

      const invZ = focal / st.z;
      const sx = cx + st.x * invZ;
      const sy = cy + st.y * invZ;

      // Recycle immediately once fully off-screen so 100% of stars remain active in view
      if (sx < -24 || sx >= w + 24 || sy < -24 || sy >= h + 24) {
        ssResetStar(st, w, h, false);
        continue;
      }

      const zNorm = st.z / ssMaxZ; // 1.0 = far horizon, 0.0 = right in front of viewport
      const rx = Math.round(sx);
      const ry = Math.round(sy);

      // Far depth tier: gentle emergence from deep navy into crisp slate-blue pinpricks
      if (zNorm > 0.74) {
        ctx.fillStyle = zNorm > 0.88 ? SS_TAIL_DEEP : SS_STAR_FAR;
        ctx.fillRect(rx, ry, 1, 1);
        continue;
      }

      // Compute velocity-scaled trail length in 3D Z-space for authentic warp perspective streaks
      const streakDepth = ssReducedMotion
        ? 0
        : (1 - zNorm) * (1 - zNorm) * ssMaxZ * 0.095 * st.speed * warpBreath + dz * 1.4;
      const tailZ = Math.min(ssMaxZ, st.z + streakDepth);
      const tailInvZ = focal / tailZ;
      const tx = cx + st.x * tailInvZ;
      const ty = cy + st.y * tailInvZ;
      const segLen = Math.hypot(sx - tx, sy - ty);

      if (zNorm > 0.46) {
        // Mid-far tier: crisp slate-blue / ice-blue points with subtle 1px motion tail
        if (segLen >= 2.2) {
          drawPixelLine(ctx, tx, ty, sx, sy, SS_STAR_FAR, 1);
        }
        ctx.fillStyle = st.bright ? SS_STAR_MID : SS_STAR_FAR;
        ctx.fillRect(rx, ry, 1, 1);
      } else if (zNorm > 0.21) {
        // Mid-near tier: crisp 2-tone pixel streak (#536882 tail -> #a8bed8 / #ffffff head)
        if (segLen >= 2.0) {
          const midX = tx + (sx - tx) * 0.52;
          const midY = ty + (sy - ty) * 0.52;
          drawPixelLine(ctx, tx, ty, midX, midY, SS_STAR_FAR, 1);
          drawPixelLine(ctx, midX, midY, sx, sy, SS_STAR_MID, 1);
        }
        ctx.fillStyle = st.bright ? SS_STAR_BRIGHT : SS_STAR_MID;
        ctx.fillRect(rx, ry, 1, 1);
        if (st.bright && zNorm < 0.30) {
          ctx.fillStyle = SS_STAR_MID;
          ctx.fillRect(rx + 1, ry, 1, 1);
        }
      } else {
        // Hero foreground tier: sleek tapered 3-tone warp streak + crisp pixel star glints!
        if (segLen >= 2.5) {
          const p1x = tx + (sx - tx) * 0.36;
          const p1y = ty + (sy - ty) * 0.36;
          const p2x = tx + (sx - tx) * 0.72;
          const p2y = ty + (sy - ty) * 0.72;
          drawPixelLine(ctx, tx, ty, p1x, p1y, SS_STAR_FAR, 1);
          drawPixelLine(ctx, p1x, p1y, p2x, p2y, SS_STAR_MID, 1);
          drawPixelLine(ctx, p2x, p2y, sx, sy, SS_STAR_BRIGHT, zNorm < 0.11 ? 2 : 1);
        }

        if (st.sparkle) {
          ssDrawPixelSparkle(ctx, rx, ry, zNorm < 0.13, true);
        } else {
          ctx.fillStyle = SS_STAR_BRIGHT;
          ctx.fillRect(rx, ry, 2, 2);
        }
      }
    }

    screensaverRaf = requestAnimationFrame(stepFrame);
  };

  screensaverRaf = requestAnimationFrame(stepFrame);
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
