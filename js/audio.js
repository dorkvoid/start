/* ==========================================================================
   RETRO 16-BIT PCM SOUND ENGINE & YOUTUBE RADIO PLAYER
   - 44.1kHz in-memory 16-bit PCM .WAV synthesis (pooled <audio> for 0 latency)
   - Distinct 1980s Mac/IBM tactile clicks, close clacks, calc pips,
     WindowShade zips, dimmer chirps, and authentic retro timer chimes
   - Persistent YouTube IFrame API radio player with error recovery & focus guard
   ========================================================================== */

import { state, saveStateDebounced, extractYouTubeId } from './state.js';

let ytApiReady = false;
let ytApiLoading = false;
let ytAmbientPlayer = null;
let ytAmbientReady = false;
let ytAmbientPlaying = false;
let loadedAmbientVideoId = null;
let pendingAmbientVideoId = null;
let radioErrorFlashTimer = null;

// Pooled <audio> voices per sound kind (avoids Firefox cloneNode re-decoding lag)
const wavPoolCache = new Map();

export function getRadioVolume() {
  const v = Number(state.radioVolume);
  return Math.max(0, Math.min(100, Number.isFinite(v) ? Math.round(v) : 75));
}

export function getRadioVolumeFraction() {
  return getRadioVolume() / 100;
}

/* Build uncompressed 16-bit PCM .WAV Blob URL in memory */
export function buildWavDataUrl(sampleRate, durationSec, generatorFn) {
  const numSamples = Math.floor(sampleRate * durationSec);
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);
  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const raw = generatorFn(t, durationSec);
    // Soft-clip limiter so harmonics never harsh-clip
    const limited = Math.tanh(raw * 1.05);
    const s = Math.max(-1, Math.min(1, limited));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const blob = new Blob([buffer], { type: 'audio/wav' });
  return URL.createObjectURL(blob);
}

function buildSoundUrl(kind) {
  const sr = 44100;
  const PI2 = Math.PI * 2;

  switch (kind) {
    // Crisp 1980s Mac/IBM tactile micro-switch click
    case 'click':
      return buildWavDataUrl(sr, 0.028, (t) => {
        const env = Math.exp(-t * 195);
        const snap = t < 0.0022 ? Math.sin(PI2 * 2400 * t) * Math.exp(-t * 600) * 0.68 : 0;
        const wood = Math.sin(PI2 * 440 * t) * 0.42 + Math.sin(PI2 * 880 * t) * 0.16;
        return (snap + wood) * env;
      });

    // Lower mechanical close / delete release clack
    case 'close':
      return buildWavDataUrl(sr, 0.036, (t) => {
        const env = Math.exp(-t * 145);
        const freq = 340 - 110 * Math.min(1, t / 0.03);
        const snap = t < 0.002 ? Math.sin(PI2 * 1650 * t) * 0.45 : 0;
        const body = Math.sin(PI2 * freq * t) * 0.52 + Math.sin(PI2 * freq * 1.5 * t) * 0.14;
        return (snap + body) * env;
      });

    // Pocket calculator tactile key pip
    case 'calc':
      return buildWavDataUrl(sr, 0.022, (t) => {
        const env = Math.min(1, t / 0.0015) * Math.exp(-t * 210);
        const freq = 920 - 240 * Math.min(1, t / 0.02);
        return (Math.sin(PI2 * freq * t) * 0.55 + Math.sin(PI2 * freq * 2 * t) * 0.12) * env;
      });

    // Calculator "=" confirmation double-pip
    case 'calcEq':
      return buildWavDataUrl(sr, 0.075, (t) => {
        const isSecond = t >= 0.032;
        const lt = isSecond ? t - 0.032 : t;
        const env = Math.min(1, lt / 0.002) * Math.exp(-lt * 85);
        const f = isSecond ? 1046.5 : 784.0;
        return (Math.sin(PI2 * f * lt) * 0.45 + Math.sin(PI2 * f * 2 * lt) * 0.1) * env;
      });

    // Dimmer switch -> Light (ascending crisp 2-tone chime)
    case 'chirpUp':
      return buildWavDataUrl(sr, 0.095, (t) => {
        const isSecond = t >= 0.04;
        const lt = isSecond ? t - 0.04 : t;
        const env = Math.min(1, lt / 0.003) * Math.exp(-lt * 65);
        const f = isSecond ? 880 : 587.33;
        return (Math.sin(PI2 * f * lt) * 0.48 + Math.sin(PI2 * f * 2 * lt) * 0.12) * env;
      });

    // Dimmer switch -> Dim (descending warm 2-tone chime)
    case 'chirpDown':
      return buildWavDataUrl(sr, 0.095, (t) => {
        const isSecond = t >= 0.04;
        const lt = isSecond ? t - 0.04 : t;
        const env = Math.min(1, lt / 0.003) * Math.exp(-lt * 65);
        const f = isSecond ? 440 : 659.25;
        return (Math.sin(PI2 * f * lt) * 0.48 + Math.sin(PI2 * f * 2 * lt) * 0.1) * env;
      });

    // Classic Mac WindowShade roll-up mechanical zip
    case 'shade':
      return buildWavDataUrl(sr, 0.085, (t) => {
        const step = Math.floor(t / 0.02);
        const lt = t - step * 0.02;
        const freqs = [420, 560, 740, 960];
        const f = freqs[Math.min(3, step)];
        const env = Math.min(1, lt / 0.002) * Math.exp(-lt * 130);
        return Math.sin(PI2 * f * lt) * 0.42 * env;
      });

    // Classic Mac WindowShade expand zip
    case 'unshade':
      return buildWavDataUrl(sr, 0.085, (t) => {
        const step = Math.floor(t / 0.02);
        const lt = t - step * 0.02;
        const freqs = [920, 720, 540, 400];
        const f = freqs[Math.min(3, step)];
        const env = Math.min(1, lt / 0.002) * Math.exp(-lt * 130);
        return Math.sin(PI2 * f * lt) * 0.42 * env;
      });

    // Drop / Paste URL confirmation
    case 'drop':
      return buildWavDataUrl(sr, 0.11, (t) => {
        const isSecond = t >= 0.045;
        const lt = isSecond ? t - 0.045 : t;
        const env = Math.min(1, lt / 0.003) * Math.exp(-lt * 55);
        const f = isSecond ? 1174.66 : 880.0;
        return (Math.sin(PI2 * f * lt) * 0.44 + Math.sin(PI2 * f * 2 * lt) * 0.12) * env;
      });

    // CHIME 1: Tada Fanfare (Lush warm retro FM/brass 2-chord major fanfare)
    case 'QDUv_8Dw-Mw':
      return buildWavDataUrl(sr, 1.35, (t) => {
        // Quick grace chord Bb major (0..0.15s) -> triumphant F major resolution (0.15..1.35s)
        const isSecond = t >= 0.15;
        const lt = isSecond ? t - 0.15 : t;
        const attack = isSecond ? Math.min(1, lt / 0.022) : Math.min(1, lt / 0.012);
        const decay = isSecond ? Math.exp(-lt * 2.3) : Math.exp(-lt * 6.5);
        const env = attack * decay;
        const freqs = isSecond
          ? [261.63, 349.23, 440.0, 523.25, 698.46, 880.0]
          : [233.08, 293.66, 349.23, 466.16];
        let sum = 0;
        for (let i = 0; i < freqs.length; i++) {
          const f = freqs[i];
          // Subtle brass detune + warm harmonic rolloff
          const det = 1 + (i % 2 === 0 ? 0.0018 : -0.0016);
          const bright = Math.exp(-lt * 3.5);
          sum +=
            Math.sin(PI2 * f * lt) * 0.48 +
            Math.sin(PI2 * f * det * lt) * 0.22 +
            Math.sin(PI2 * f * 2 * lt) * 0.18 * (0.4 + 0.6 * bright) +
            Math.sin(PI2 * f * 3 * lt) * 0.07 * bright;
        }
        return (sum / freqs.length) * env * 1.15;
      });

    // CHIME 2: Twin Bell Alarm (Authentic vintage mechanical hammer strikes + metallic bell partials)
    case 'nsw8H9V3D54':
      return buildWavDataUrl(sr, 1.35, (t) => {
        const ringWindow = t < 0.92;
        const strikeRate = 18; // 18 mechanical hammer strikes/sec
        const strikePhase = (t * strikeRate) % 1;
        const strikeIdx = Math.floor(t * strikeRate);
        const strikeEnv = ringWindow ? Math.exp(-strikePhase * 12) : 0;
        const tailEnv = Math.exp(-Math.max(0, t - 0.85) * 4.5);

        // Two slightly mismatched brass dome bells (left/right alternating strikes)
        const base = strikeIdx % 2 === 0 ? 1520 : 1615;
        const partials =
          Math.sin(PI2 * base * t) * 0.42 +
          Math.sin(PI2 * (base * 1.98) * t) * 0.28 +
          Math.sin(PI2 * (base * 2.74) * t) * 0.18 +
          Math.sin(PI2 * (base * 3.89) * t) * 0.09;
        const hammerClick =
          ringWindow && strikePhase < 0.08 ? Math.sin(PI2 * 4800 * t) * (1 - strikePhase / 0.08) * 0.22 : 0;
        const body = partials * (ringWindow ? 0.45 + 0.55 * strikeEnv : 0.48 * tailEnv);
        const masterFade = Math.min(1, t / 0.008) * (t > 1.2 ? Math.max(0, (1.35 - t) / 0.15) : 1);
        return (body + hammerClick) * masterFade * 0.92;
      });

    // CHIME 3: Soft Chime (Classic Macintosh celesta/marimba shimmering chord)
    case 'cvd8TCCITmM':
      return buildWavDataUrl(sr, 1.8, (t) => {
        const notes = [
          { f: 311.13, start: 0.0, amp: 0.34 },
          { f: 415.30, start: 0.14, amp: 0.34 },
          { f: 466.16, start: 0.28, amp: 0.32 },
          { f: 622.25, start: 0.42, amp: 0.36 },
          { f: 783.99, start: 0.56, amp: 0.28 }
        ];
        let sum = 0;
        for (let i = 0; i < notes.length; i++) {
          const n = notes[i];
          if (t >= n.start) {
            const lt = t - n.start;
            const env = Math.min(1, lt / 0.015) * Math.exp(-lt * 2.15);
            const shimmer = Math.exp(-lt * 5.2);
            sum +=
              (Math.sin(PI2 * n.f * lt) * 0.68 +
                Math.sin(PI2 * n.f * 2 * lt) * 0.22 * shimmer +
                Math.sin(PI2 * n.f * 3 * lt) * 0.08 * shimmer) *
              env *
              n.amp;
          }
        }
        return sum * 1.05;
      });

    // CHIME 4: Digital Beep (Iconic 1980s Casio quartz double-pulse alarm: beep-beep ... beep-beep)
    default:
      return buildWavDataUrl(sr, 0.88, (t) => {
        const pulses = [
          [0.0, 0.085],
          [0.14, 0.225],
          [0.44, 0.525],
          [0.58, 0.665]
        ];
        let env = 0;
        for (let i = 0; i < pulses.length; i++) {
          const [s, e] = pulses[i];
          if (t >= s && t <= e) {
            const fadeIn = Math.min(1, (t - s) / 0.004);
            const fadeOut = Math.min(1, (e - t) / 0.006);
            env = fadeIn * fadeOut;
            break;
          }
        }
        if (env <= 0) return 0;
        // Classic 2048Hz quartz piezo fundamental with gentle odd harmonics (zero harsh aliasing)
        const f = 2048;
        const tone =
          Math.sin(PI2 * f * t) * 0.62 +
          Math.sin(PI2 * f * 3 * t) * 0.14 +
          Math.sin(PI2 * f * 5 * t) * 0.05;
        return tone * env * 0.72;
      });
  }
}

function getPooledAudio(kind, poolSize = 3) {
  let entry = wavPoolCache.get(kind);
  if (!entry) {
    const url = buildSoundUrl(kind);
    const voices = [];
    for (let i = 0; i < poolSize; i++) {
      const a = new Audio(url);
      a.preload = 'auto';
      voices.push(a);
    }
    entry = { url, voices, idx: 0 };
    wavPoolCache.set(kind, entry);
  }
  const voice = entry.voices[entry.idx];
  entry.idx = (entry.idx + 1) % entry.voices.length;
  return voice;
}

function playPooledSound(kind, gainMultiplier = 1.0, poolSize = 3) {
  const volFrac = getRadioVolumeFraction();
  if (volFrac <= 0) return;
  try {
    const audio = getPooledAudio(kind, poolSize);
    audio.pause();
    audio.currentTime = 0;
    audio.volume = Math.max(0.05, Math.min(1, (0.1 + 0.9 * volFrac) * gainMultiplier));
    const p = audio.play();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch {}
}

export function playUiClickSfx(variant = 'click') {
  if (!state.pcSpeakerSfx) return;
  const kind = typeof variant === 'string' ? variant : variant < 600 ? 'close' : variant > 800 ? 'drop' : 'click';
  playPooledSound(kind, 0.72, 4);
}

export function playUiChirpSfx(isUp = true) {
  if (!state.pcSpeakerSfx) return;
  playPooledSound(isUp ? 'chirpUp' : 'chirpDown', 0.78, 2);
}

export function playWindowShadeSfx(isShaded) {
  if (!state.pcSpeakerSfx) return;
  playPooledSound(isShaded ? 'shade' : 'unshade', 0.7, 2);
}

export function playCalcSfx(isEquals = false) {
  if (!state.pcSpeakerSfx) return;
  playPooledSound(isEquals ? 'calcEq' : 'calc', 0.68, 4);
}

export function playTimerDoneChime() {
  const targetId = state.ytChimeId || 'QDUv_8Dw-Mw';
  const volFrac = getRadioVolumeFraction();
  if (volFrac <= 0) return;
  playPooledSound(targetId, 0.95, 1);
}

/* ==========================================================================
   YOUTUBE IFRAME API RADIO PLAYER (Lazy-Loaded Only When Radio Is Used)
   ========================================================================== */
export function ensureYouTubeAudioEngine() {
  if (ytApiReady || ytApiLoading) return;
  if (window.YT && window.YT.Player) {
    initYouTubePlayers();
    return;
  }
  ytApiLoading = true;
  const prevCb = window.onYouTubeIframeAPIReady;
  window.onYouTubeIframeAPIReady = function () {
    if (typeof prevCb === 'function') prevCb();
    initYouTubePlayers();
  };
  const tag = document.createElement('script');
  tag.src = 'https://www.youtube.com/iframe_api';
  tag.async = true;
  tag.onerror = () => {
    ytApiLoading = false;
  };
  document.head.appendChild(tag);
}

function guardHiddenIframeFocus(iframe) {
  if (!iframe) return;
  iframe.setAttribute('tabindex', '-1');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.setAttribute('allow', 'autoplay; encrypted-media');
  // If the hidden YT iframe ever steals focus on load, return focus to search input cleanly
  if (document.activeElement === iframe) {
    const searchInput = document.getElementById('search-input');
    if (searchInput) searchInput.focus({ preventScroll: true });
  }
}

function flashRadioError() {
  const btn = document.getElementById('yt-ambient-toggle-btn');
  if (!btn) return;
  btn.classList.add('is-error');
  if (radioErrorFlashTimer) clearTimeout(radioErrorFlashTimer);
  radioErrorFlashTimer = setTimeout(() => {
    btn.classList.remove('is-error');
    radioErrorFlashTimer = null;
  }, 900);
}

function initYouTubePlayers() {
  if (!window.YT || !window.YT.Player) return;
  ytApiLoading = false;

  const initialId = extractYouTubeId(pendingAmbientVideoId || state.ytAmbientId) || '-3hvY-f9iHM';
  loadedAmbientVideoId = initialId;
  const playerVars = {
    autoplay: ytAmbientPlaying ? 1 : 0,
    controls: 0,
    disablekb: 1,
    fs: 0,
    modestbranding: 1,
    rel: 0,
    playsinline: 1
  };
  if (window.location.protocol === 'http:' || window.location.protocol === 'https:') {
    playerVars.origin = window.location.origin;
  }

  try {
    ytAmbientPlayer = new window.YT.Player('yt-ambient-stream-player', {
      width: '200',
      height: '200',
      videoId: initialId,
      playerVars,
      events: {
        onReady: (e) => {
          ytAmbientReady = true;
          try {
            const iframe = e.target.getIframe && e.target.getIframe();
            guardHiddenIframeFocus(iframe);
            e.target.unMute();
            e.target.setVolume(getRadioVolume());
            if (pendingAmbientVideoId || ytAmbientPlaying) {
              const vid = extractYouTubeId(pendingAmbientVideoId || state.ytAmbientId) || '-3hvY-f9iHM';
              pendingAmbientVideoId = null;
              if (vid !== loadedAmbientVideoId) {
                loadedAmbientVideoId = vid;
                e.target.loadVideoById(vid);
              }
              e.target.playVideo();
            }
          } catch {}
        },
        onStateChange: (e) => {
          if (e.data === window.YT.PlayerState.PLAYING) {
            if (!state.radioPlaying) {
              try {
                e.target.pauseVideo();
              } catch {}
              ytAmbientPlaying = false;
              updateYouTubeAmbientButtonUI();
              return;
            }
            ytAmbientPlaying = true;
            try {
              e.target.unMute();
              e.target.setVolume(getRadioVolume());
            } catch {}
            updateYouTubeAmbientButtonUI();
          } else if (e.data === window.YT.PlayerState.CUED && ytAmbientPlaying) {
            try {
              e.target.unMute();
              e.target.setVolume(getRadioVolume());
              e.target.playVideo();
            } catch {}
          } else if (e.data === window.YT.PlayerState.ENDED && ytAmbientPlaying) {
            try {
              e.target.seekTo(0, true);
              e.target.playVideo();
            } catch {}
          }
        },
        onError: () => {
          ytAmbientPlaying = false;
          state.radioPlaying = false;
          updateYouTubeAmbientButtonUI();
          flashRadioError();
          saveStateDebounced();
        }
      }
    });
    ytApiReady = true;
  } catch {
    ytApiReady = false;
  }
}

export function setRadioVolume(newVol) {
  const clamped = Math.max(0, Math.min(100, Math.round(Number(newVol) || 0)));
  state.radioVolume = clamped;
  if (ytAmbientReady && ytAmbientPlayer && typeof ytAmbientPlayer.setVolume === 'function') {
    try {
      if (clamped > 0 && typeof ytAmbientPlayer.unMute === 'function') {
        ytAmbientPlayer.unMute();
      }
      ytAmbientPlayer.setVolume(clamped);
    } catch {}
  }
  const slider = document.getElementById('radio-volume-slider');
  if (slider && Number(slider.value) !== clamped) {
    slider.value = String(clamped);
  }
  saveStateDebounced();
}

export function updateYouTubeAmbientButtonUI() {
  const btn = document.getElementById('yt-ambient-toggle-btn');
  const label = document.getElementById('yt-ambient-btn-label');
  if (!btn || !label) return;
  btn.classList.toggle('win80-btn-primary', !!ytAmbientPlaying);
  label.textContent = '♫';
}

export function playSelectedRadioStation(stationIdOrUrl) {
  const targetId = extractYouTubeId(stationIdOrUrl || state.ytAmbientId) || '-3hvY-f9iHM';
  state.ytAmbientId = targetId;
  state.radioPlaying = true;
  ytAmbientPlaying = true;

  const sel = document.getElementById('yt-ambient-select');
  if (sel && Array.from(sel.options).some((o) => o.value === targetId)) {
    sel.value = targetId;
  }

  ensureYouTubeAudioEngine();

  if (ytAmbientReady && ytAmbientPlayer && typeof ytAmbientPlayer.playVideo === 'function') {
    try {
      ytAmbientPlayer.unMute();
      ytAmbientPlayer.setVolume(getRadioVolume());
      if (loadedAmbientVideoId !== targetId && typeof ytAmbientPlayer.loadVideoById === 'function') {
        loadedAmbientVideoId = targetId;
        ytAmbientPlayer.loadVideoById(targetId);
      }
      ytAmbientPlayer.playVideo();
    } catch {}
  } else {
    pendingAmbientVideoId = targetId;
  }

  updateYouTubeAmbientButtonUI();
  saveStateDebounced();
}

export function stopRadioPlayback(persist = true) {
  pendingAmbientVideoId = null;
  ytAmbientPlaying = false;
  if (persist) {
    state.radioPlaying = false;
    saveStateDebounced();
  }
  if (ytAmbientReady && ytAmbientPlayer && typeof ytAmbientPlayer.pauseVideo === 'function') {
    try {
      ytAmbientPlayer.pauseVideo();
    } catch {}
  }
  updateYouTubeAmbientButtonUI();
}

export function toggleYouTubeAmbient(forceVideoId) {
  if (forceVideoId) {
    playSelectedRadioStation(forceVideoId);
    return;
  }
  if (ytAmbientPlaying) {
    stopRadioPlayback(true);
  } else {
    playSelectedRadioStation(state.ytAmbientId || '-3hvY-f9iHM');
  }
}

export function resumeRadioIfBlocked() {
  if (
    state.radioPlaying &&
    ytAmbientReady &&
    ytAmbientPlayer &&
    typeof ytAmbientPlayer.getPlayerState === 'function'
  ) {
    const st = ytAmbientPlayer.getPlayerState();
    if (st !== 1 && st !== 3) {
      try {
        ytAmbientPlayer.unMute();
        ytAmbientPlayer.setVolume(getRadioVolume());
        ytAmbientPlayer.playVideo();
      } catch {}
    }
  }
}
