import './styles/main.css';
import { icons } from './ui/icons.js';
import {
  CAPTION_PRESETS,
  GRADIENT_BACKGROUNDS,
  PROGRESS_COLORS,
  DEMO_SCRIPT,
  DEFAULT_DEMO_DURATION
} from './engine/presets.js';
import {
  autoChunkScript,
  parseSrtOrVtt,
  exportToSrt,
  syncBlockWords,
  splitCaptionBlock,
  getActiveCaption,
  formatTimeDisplay
} from './engine/captions.js';
import {
  AudioEngine,
  extractWaveformPeaks,
  generateDemoAudioWav
} from './engine/audio.js';
import { renderFrame, renderLandingPreview } from './engine/renderer.js';
import {
  detectBestMimeType,
  getExportCapabilities,
  exportVideo,
  formatFileSize
} from './engine/exporter.js';

/* =========================================================================
   HELPERS
   ========================================================================= */
const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

function showToast(msg, type = 'info') {
  const root = document.getElementById('toastRoot');
  if (!root) return;
  while (root.children.length >= 1) {
    root.firstElementChild.remove();
  }
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  const iconHtml = type === 'ok' ? icons.check(15) : type === 'err' ? icons.warning(15) : icons.sparkles(15);
  el.innerHTML = `${iconHtml}<span>${esc(msg)}</span>`;
  root.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.25s ease';
    setTimeout(() => el.remove(), 260);
  }, 2400);
}

/* =========================================================================
   APPLICATION STATE
   ========================================================================= */
const state = {
  view: 'landing', // 'landing' | 'studio'
  projectName: 'Untitled Reel',
  activeTab: 'media', // 'media' | 'captions' | 'style' | 'retention'
  captionsSubTab: 'auto', // 'auto' | 'srt' | 'blocks'
  mobilePane: 'preview', // 'preview' | 'media' | 'captions' | 'style' | 'retention' | 'export'
  landingPreset: 'hormozi',
  landingAutoCycle: true,

  media: {
    videoUrl: null,
    videoName: '',
    audioUrl: null,
    audioName: '',
    audioIsDemo: false,
    bgImageUrl: null,
    bgImageName: '',
    gradientId: 'obsidian-cyan',
    fitMode: 'cover', // 'cover' | 'contain-blur'
    volume: 1,
    muted: false,
    duration: DEFAULT_DEMO_DURATION,
    waveformPeaks: []
  },

  captions: {
    script: DEMO_SCRIPT,
    wordsPerChunk: 3,
    offset: 0,
    srtDraft: '',
    blocks: autoChunkScript(DEMO_SCRIPT, DEFAULT_DEMO_DURATION, { wordsPerChunk: 3 })
  },

  style: {
    presetId: 'hormozi',
    fontSize: CAPTION_PRESETS.hormozi.fontSize,
    positionY: 66,
    popIntensity: 85,
    uppercase: true,
    showBox: false,
    customTextColor: '',
    customActiveColor: ''
  },

  retention: {
    progressBar: 'bottom', // 'off' | 'top' | 'bottom' | 'both'
    progressColor: 'gold',
    progressHeight: 14,
    kenBurns: {
      enabled: true,
      mode: 'zoom-in', // 'zoom-in' | 'zoom-out' | 'pulse'
      intensity: 50
    },
    safeZone: false,
    safeZonePlatform: 'reels', // 'reels' | 'shorts' | 'tiktok'
    waveform: true,
    vignette: true,
    vignetteStrength: 0.48
  },

  playback: {
    isPlaying: false,
    loop: true,
    rate: 1,
    currentTime: 1.6
  },

  exportCfg: {
    resolution: '1080x1920', // '1080x1920' | '720x1280'
    fps: 30,
    format: 'auto', // 'auto' | 'mp4' | 'webm'
    bitrateMbps: 8,
    includeAudio: true
  },

  exportState: {
    active: false,
    phase: 'idle', // 'idle' | 'rendering' | 'done' | 'error'
    percent: 0,
    currentTime: 0,
    etaSec: 0,
    resultUrl: null,
    resultExt: 'webm',
    resultLabel: '',
    resultSize: 0,
    errorMsg: ''
  }
};

/* Runtime non-serializable objects */
const audioEngine = new AudioEngine();
let videoEl = null;
let audioEl = null;
let bgImageEl = null;
let studioCanvas = null;
let studioCtx = null;
let landingCanvas = null;
let landingCtx = null;
let previewRaf = 0;
let landingRaf = 0;
let lastFrameWall = performance.now();
let lastActiveBlockId = null;
let exportAbort = null;
let isScrubbing = false;

function getActiveMediaEl() {
  if (state.media.audioUrl && audioEl) return audioEl;
  if (state.media.videoUrl && videoEl) return videoEl;
  return null;
}

/* =========================================================================
   DEMO AUDIO INITIALIZATION
   ========================================================================= */
function loadDemoProject({ presetId = null, silent = false } = {}) {
  if (state.media.videoUrl) {
    URL.revokeObjectURL(state.media.videoUrl);
    state.media.videoUrl = null;
    state.media.videoName = '';
  }
  if (state.media.bgImageUrl) {
    URL.revokeObjectURL(state.media.bgImageUrl);
    state.media.bgImageUrl = null;
    state.media.bgImageName = '';
  }
  if (state.media.audioUrl) {
    URL.revokeObjectURL(state.media.audioUrl);
  }
  videoEl = null;
  bgImageEl = null;

  const demoBlob = generateDemoAudioWav(DEFAULT_DEMO_DURATION);
  const url = URL.createObjectURL(demoBlob);
  state.media.audioUrl = url;
  state.media.audioName = 'studio-pulse-demo.wav';
  state.media.audioIsDemo = true;
  state.media.duration = DEFAULT_DEMO_DURATION;
  state.captions.script = DEMO_SCRIPT;
  state.captions.offset = 0;
  state.captions.blocks = autoChunkScript(DEMO_SCRIPT, DEFAULT_DEMO_DURATION, {
    wordsPerChunk: state.captions.wordsPerChunk
  });
  state.projectName = 'Demo Viral Reel';
  state.playback.currentTime = 1.4;
  state.playback.isPlaying = false;

  if (presetId && CAPTION_PRESETS[presetId]) {
    applyPreset(presetId);
  }

  attachAudioElement(url);
  extractWaveformPeaks(demoBlob, 88).then((peaks) => {
    state.media.waveformPeaks = peaks;
    updateWaveformDOM();
  });

  if (!silent) showToast('Demo project loaded with synthesized audio & synced captions', 'ok');
  renderStudio();
}

function attachVideoElement(url) {
  if (videoEl) {
    videoEl.pause();
    videoEl.src = '';
  }
  const el = document.createElement('video');
  el.src = url;
  el.playsInline = true;
  el.crossOrigin = 'anonymous';
  el.preload = 'auto';
  el.loop = state.playback.loop;
  el.addEventListener('loadedmetadata', () => {
    if (Number.isFinite(el.duration) && el.duration > 0) {
      state.media.duration = Number(el.duration.toFixed(2));
      if (state.captions.script.trim()) {
        state.captions.blocks = autoChunkScript(state.captions.script, state.media.duration, {
          wordsPerChunk: state.captions.wordsPerChunk
        });
      }
      updateDurationDOM();
      renderTimelineBlocks();
      refreshExportSpecsDOM();
    }
    el.currentTime = 0;
    state.playback.currentTime = 0;
  });
  el.addEventListener('ended', () => {
    if (!state.playback.loop && !state.exportState.active) {
      state.playback.isPlaying = false;
      updateTransportButtonsDOM();
    }
  });
  videoEl = el;
}

function attachAudioElement(url) {
  if (audioEl) {
    audioEl.pause();
    audioEl.src = '';
  }
  const el = document.createElement('audio');
  el.src = url;
  el.crossOrigin = 'anonymous';
  el.preload = 'auto';
  el.loop = state.playback.loop;
  el.addEventListener('loadedmetadata', () => {
    if (!state.media.videoUrl && Number.isFinite(el.duration) && el.duration > 0) {
      state.media.duration = Number(el.duration.toFixed(2));
      updateDurationDOM();
      renderTimelineBlocks();
      refreshExportSpecsDOM();
    }
  });
  el.addEventListener('ended', () => {
    if (!state.playback.loop && !state.exportState.active) {
      state.playback.isPlaying = false;
      updateTransportButtonsDOM();
    }
  });
  audioEl = el;
}

/* =========================================================================
   PRESET & PLAYBACK ACTIONS
   ========================================================================= */
function applyPreset(presetId) {
  const p = CAPTION_PRESETS[presetId];
  if (!p) return;
  state.style.presetId = p.id;
  state.style.fontSize = p.fontSize;
  state.style.uppercase = p.uppercase;
  state.style.showBox = Boolean(p.containerBg);
  state.style.customActiveColor = '';
  state.style.customTextColor = '';
  if (p.id === 'hormozi') state.retention.progressColor = 'gold';
  else if (p.id === 'neon') state.retention.progressColor = 'cyan';
  else if (p.id === 'firered') state.retention.progressColor = 'red';
  else state.retention.progressColor = 'white';
}

function togglePlayback() {
  audioEngine.ensureContext();
  const activeMedia = getActiveMediaEl();
  if (activeMedia) {
    audioEngine.connectElement(activeMedia);
    audioEngine.setVolume(state.media.volume, state.media.muted);
    activeMedia.playbackRate = state.playback.rate;
    activeMedia.loop = state.playback.loop;
    // Keep silent companion video synced when separate voiceover audio is used
    if (state.media.audioUrl && videoEl) {
      videoEl.muted = true;
      videoEl.playbackRate = state.playback.rate;
      videoEl.loop = state.playback.loop;
    }
  }

  if (state.playback.isPlaying) {
    state.playback.isPlaying = false;
    if (videoEl) videoEl.pause();
    if (audioEl) audioEl.pause();
  } else {
    if (state.playback.currentTime >= state.media.duration - 0.08) {
      state.playback.currentTime = 0;
      if (videoEl) videoEl.currentTime = 0;
      if (audioEl) audioEl.currentTime = 0;
    }
    state.playback.isPlaying = true;
    lastFrameWall = performance.now();
    if (activeMedia) {
      activeMedia.currentTime = clamp(state.playback.currentTime, 0, Math.max(0, state.media.duration - 0.05));
      activeMedia.play().catch(() => {});
    }
    if (state.media.audioUrl && videoEl) {
      videoEl.currentTime = clamp(state.playback.currentTime % (videoEl.duration || state.media.duration), 0, Math.max(0, (videoEl.duration || state.media.duration) - 0.05));
      videoEl.play().catch(() => {});
    }
  }
  updateTransportButtonsDOM();
}

function seekTo(sec) {
  const target = clamp(Number(sec) || 0, 0, state.media.duration);
  state.playback.currentTime = target;
  if (audioEl) {
    try { audioEl.currentTime = Math.min(target, audioEl.duration || target); } catch {}
  }
  if (videoEl) {
    const vDur = videoEl.duration || state.media.duration;
    try { videoEl.currentTime = state.media.audioUrl ? target % vDur : Math.min(target, vDur); } catch {}
  }
  updatePlayheadDOM();
}

/* =========================================================================
   FILE UPLOAD HANDLERS
   ========================================================================= */
function handleVideoFile(file) {
  if (!file || !file.type.startsWith('video/')) {
    showToast('Please select a valid video file (MP4, WebM, MOV).', 'err');
    return;
  }
  if (state.media.videoUrl) URL.revokeObjectURL(state.media.videoUrl);
  const url = URL.createObjectURL(file);
  state.media.videoUrl = url;
  state.media.videoName = file.name;
  // Clear demo audio automatically when real video is dropped
  if (state.media.audioIsDemo && state.media.audioUrl) {
    URL.revokeObjectURL(state.media.audioUrl);
    state.media.audioUrl = null;
    state.media.audioName = '';
    state.media.audioIsDemo = false;
    audioEl = null;
  }
  state.playback.isPlaying = false;
  attachVideoElement(url);
  extractWaveformPeaks(file, 88).then((peaks) => {
    state.media.waveformPeaks = peaks;
    updateWaveformDOM();
  });
  showToast(`Loaded video: ${file.name}`, 'ok');
  renderInspectorBody();
  refreshExportSpecsDOM();
}

function handleAudioFile(file) {
  if (!file || !file.type.startsWith('audio/')) {
    showToast('Please select a valid audio file (MP3, WAV, M4A, OGG).', 'err');
    return;
  }
  if (state.media.audioUrl) URL.revokeObjectURL(state.media.audioUrl);
  const url = URL.createObjectURL(file);
  state.media.audioUrl = url;
  state.media.audioName = file.name;
  state.media.audioIsDemo = false;
  state.playback.isPlaying = false;
  attachAudioElement(url);
  extractWaveformPeaks(file, 88).then((peaks) => {
    state.media.waveformPeaks = peaks;
    updateWaveformDOM();
  });
  showToast(`Loaded audio: ${file.name}`, 'ok');
  renderInspectorBody();
}

function handleBgImageFile(file) {
  if (!file || !file.type.startsWith('image/')) {
    showToast('Please select a valid image file (PNG, JPG, WebP).', 'err');
    return;
  }
  if (state.media.bgImageUrl) URL.revokeObjectURL(state.media.bgImageUrl);
  const url = URL.createObjectURL(file);
  state.media.bgImageUrl = url;
  state.media.bgImageName = file.name;
  const img = new Image();
  img.onload = () => { bgImageEl = img; };
  img.src = url;
  showToast(`Loaded background: ${file.name}`, 'ok');
  renderInspectorBody();
}

/* =========================================================================
   ANIMATION LOOPS
   ========================================================================= */
function startLandingLoop() {
  cancelAnimationFrame(landingRaf);
  const startWall = performance.now();
  let lastSwitch = startWall;
  const order = ['hormozi', 'neon', 'glass', 'firered'];

  const loop = (now) => {
    if (state.view !== 'landing') return;
    if (state.landingAutoCycle && now - lastSwitch > 4200) {
      const nextIdx = (order.indexOf(state.landingPreset) + 1) % order.length;
      state.landingPreset = order[nextIdx];
      lastSwitch = now;
      document.querySelectorAll('.preset-chip[data-hero-preset]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.heroPreset === state.landingPreset);
      });
    }
    if (landingCtx && landingCanvas) {
      renderLandingPreview(landingCtx, landingCanvas, (now - startWall) / 1000, state.landingPreset);
    }
    landingRaf = requestAnimationFrame(loop);
  };
  landingRaf = requestAnimationFrame(loop);
}

function startStudioLoop() {
  cancelAnimationFrame(previewRaf);
  lastFrameWall = performance.now();

  const loop = (now) => {
    if (state.view !== 'studio') return;
    const dt = Math.min(0.1, (now - lastFrameWall) / 1000);
    lastFrameWall = now;

    if (!state.exportState.active) {
      if (state.playback.isPlaying) {
        const activeMedia = getActiveMediaEl();
        if (activeMedia && !activeMedia.paused) {
          state.playback.currentTime = activeMedia.currentTime;
        } else {
          state.playback.currentTime += dt * state.playback.rate;
        }
        if (state.playback.currentTime >= state.media.duration) {
          if (state.playback.loop) {
            state.playback.currentTime = 0;
            if (activeMedia) activeMedia.currentTime = 0;
            if (videoEl) videoEl.currentTime = 0;
          } else {
            state.playback.currentTime = state.media.duration;
            state.playback.isPlaying = false;
            if (activeMedia) activeMedia.pause();
            if (videoEl) videoEl.pause();
            updateTransportButtonsDOM();
          }
        }
        updatePlayheadDOM();
      }

      if (studioCtx && studioCanvas) {
        const freqLevels = state.playback.isPlaying ? audioEngine.getFrequencyLevels(32) : [];
        renderFrame(studioCtx, studioCanvas, state, {
          currentTime: state.playback.currentTime,
          duration: state.media.duration,
          videoEl,
          bgImage: bgImageEl,
          freqLevels,
          isPlaying: state.playback.isPlaying,
          isExporting: false
        });
      }
    }

    previewRaf = requestAnimationFrame(loop);
  };
  previewRaf = requestAnimationFrame(loop);
}

/* =========================================================================
   SURGICAL DOM UPDATES (keep 60fps smooth without re-rendering full DOM)
   ========================================================================= */
function updateTransportButtonsDOM() {
  const playBtn = document.getElementById('btnPlayPause');
  if (playBtn) {
    playBtn.innerHTML = state.playback.isPlaying ? icons.pause(18) : icons.play(18);
    playBtn.setAttribute('aria-label', state.playback.isPlaying ? 'Pause' : 'Play');
  }
  const loopBtn = document.getElementById('btnLoop');
  if (loopBtn) loopBtn.classList.toggle('active', state.playback.loop);
  const muteBtn = document.getElementById('btnMute');
  if (muteBtn) muteBtn.innerHTML = state.media.muted ? icons.volumeOff(16) : icons.volume(16);
}

function updateDurationDOM() {
  const tc = document.getElementById('timecodeDisplay');
  if (tc) {
    tc.innerHTML = `${formatTimeDisplay(state.playback.currentTime)} <span>/ ${formatTimeDisplay(state.media.duration)}</span>`;
  }
}

function updatePlayheadDOM() {
  updateDurationDOM();
  const pct = state.media.duration > 0 ? clamp((state.playback.currentTime / state.media.duration) * 100, 0, 100) : 0;
  const ph = document.getElementById('timelinePlayhead');
  if (ph) ph.style.left = `${pct}%`;

  // Highlight waveform bars played so far
  const bars = document.querySelectorAll('#waveformBars .wf-bar');
  const playedCount = Math.floor((pct / 100) * bars.length);
  bars.forEach((b, i) => b.classList.toggle('played', i <= playedCount));

  // Highlight active caption block pill
  const active = getActiveCaption(state.captions.blocks, state.playback.currentTime, state.captions.offset);
  const activeId = active?.block?.id || null;
  if (activeId !== lastActiveBlockId) {
    lastActiveBlockId = activeId;
    document.querySelectorAll('.tl-block-pill').forEach((el) => {
      el.classList.toggle('active', el.dataset.blkId === activeId);
    });
    document.querySelectorAll('.block-item').forEach((el) => {
      el.classList.toggle('active', el.dataset.blkId === activeId);
    });
  }
}

function updateWaveformDOM() {
  const container = document.getElementById('waveformBars');
  if (!container) return;
  const peaks = state.media.waveformPeaks.length
    ? state.media.waveformPeaks
    : Array.from({ length: 88 }, (_, i) => 0.16 + 0.42 * Math.abs(Math.sin(i * 0.34)));
  container.innerHTML = peaks
    .map((p) => `<div class="wf-bar" style="height:${Math.round(clamp(p, 0.08, 1) * 86)}%"></div>`)
    .join('');
  updatePlayheadDOM();
}

function renderTimelineBlocks() {
  const layer = document.getElementById('timelineBlocksLayer');
  if (!layer) return;
  const dur = Math.max(0.1, state.media.duration);
  layer.innerHTML = state.captions.blocks
    .map((b) => {
      const start = clamp(b.start + state.captions.offset, 0, dur);
      const end = clamp(b.end + state.captions.offset, start + 0.1, dur);
      const leftPct = (start / dur) * 100;
      const widthPct = Math.max(2, ((end - start) / dur) * 100);
      return `<button type="button" class="tl-block-pill" data-blk-id="${b.id}" data-seek="${start}" style="left:${leftPct.toFixed(2)}%;width:${widthPct.toFixed(2)}%" title="${esc(b.text)} (${start.toFixed(1)}s)">${esc(b.text)}</button>`;
    })
    .join('');

  layer.querySelectorAll('.tl-block-pill').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      seekTo(Number(btn.dataset.seek));
    });
  });
}

function refreshExportSpecsDOM() {
  const spec = document.getElementById('exportSpecCard');
  if (!spec) return;
  const best = detectBestMimeType(state.exportCfg.format);
  const estMb = ((state.exportCfg.bitrateMbps * state.media.duration) / 8).toFixed(1);
  spec.innerHTML = `
    <div class="spec-line"><span>Resolution</span><strong>${state.exportCfg.resolution.replace('x', ' × ')}</strong></div>
    <div class="spec-line"><span>Frame Rate</span><strong>${state.exportCfg.fps} fps</strong></div>
    <div class="spec-line"><span>Duration</span><strong>${formatTimeDisplay(state.media.duration)}</strong></div>
    <div class="spec-line"><span>Captions</span><strong>${state.captions.blocks.length} blocks</strong></div>
    <div class="spec-line"><span>Output Codec</span><strong>${esc(best.label)}</strong></div>
    <div class="spec-line"><span>Est. Size</span><strong>~${estMb} MB</strong></div>
  `;
  const badge = document.getElementById('topbarCodecBadge');
  if (badge) badge.innerHTML = `<span class="codec-dot"></span>${best.ext.toUpperCase()} Ready`;
}

/* =========================================================================
   EXPORT WORKFLOW
   ========================================================================= */
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function handleDownloadSrt() {
  if (!state.captions.blocks.length) {
    showToast('No caption blocks to export.', 'err');
    return;
  }
  const srt = exportToSrt(state.captions.blocks, state.captions.offset);
  const blob = new Blob([srt], { type: 'text/plain;charset=utf-8' });
  const slug = (state.projectName || 'reelpulse').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  downloadBlob(blob, `${slug}.srt`);
  showToast('Downloaded .SRT subtitle file', 'ok');
}

async function startExport() {
  if (!studioCanvas || state.exportState.active) return;

  // Pause preview cleanly first
  if (state.playback.isPlaying) togglePlayback();

  const [wStr, hStr] = state.exportCfg.resolution.split('x');
  const width = Number(wStr);
  const height = Number(hStr);

  // Clean up previous export preview URL
  if (state.exportState.resultUrl) {
    URL.revokeObjectURL(state.exportState.resultUrl);
    state.exportState.resultUrl = null;
  }

  exportAbort = new AbortController();
  state.exportState = {
    active: true,
    phase: 'rendering',
    percent: 0,
    currentTime: 0,
    etaSec: state.media.duration,
    resultUrl: null,
    resultExt: 'webm',
    resultLabel: '',
    resultSize: 0,
    errorMsg: ''
  };
  renderExportModal();

  // Wait briefly for web fonts so canvas renders crisp typography
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready.catch(() => {});
  }

  const activeMedia = getActiveMediaEl();
  const hasAudioTrack = Boolean(activeMedia) && state.exportCfg.includeAudio && !state.media.muted;

  try {
    const result = await exportVideo({
      canvas: studioCanvas,
      mediaEl: activeMedia,
      audioEngine: hasAudioTrack ? audioEngine : null,
      duration: state.media.duration,
      fps: state.exportCfg.fps,
      width,
      height,
      bitrateMbps: state.exportCfg.bitrateMbps,
      preferredFormat: state.exportCfg.format,
      muted: !hasAudioTrack,
      signal: exportAbort.signal,
      renderSingleFrame: (t) => {
        // Keep background video synced if separate audio track is primary
        if (state.media.audioUrl && videoEl && videoEl.readyState >= 2) {
          const vDur = videoEl.duration || state.media.duration;
          const desired = t % vDur;
          if (Math.abs(videoEl.currentTime - desired) > 0.25) {
            try { videoEl.currentTime = desired; } catch {}
          }
        }
        const freqLevels = hasAudioTrack ? audioEngine.getFrequencyLevels(32) : [];
        renderFrame(studioCtx, studioCanvas, state, {
          currentTime: t,
          duration: state.media.duration,
          videoEl,
          bgImage: bgImageEl,
          freqLevels,
          isPlaying: true,
          isExporting: true // Strictly strips Safe-Zone Overlay Guide
        });
      },
      onProgress: ({ percent, currentTime, etaSec }) => {
        state.exportState.percent = percent;
        state.exportState.currentTime = currentTime;
        state.exportState.etaSec = etaSec;
        updateExportModalProgressDOM();
      }
    });

    const url = URL.createObjectURL(result.blob);
    state.exportState = {
      active: false,
      phase: 'done',
      percent: 100,
      currentTime: state.media.duration,
      etaSec: 0,
      resultUrl: url,
      resultExt: result.ext,
      resultLabel: result.label,
      resultSize: result.sizeBytes,
      errorMsg: ''
    };
    renderExportModal();
    showToast(`Rendered ${result.ext.toUpperCase()} (${formatFileSize(result.sizeBytes)})`, 'ok');
  } catch (err) {
    if (err.name === 'AbortError') {
      state.exportState.active = false;
      state.exportState.phase = 'idle';
      removeExportModal();
      showToast('Export canceled', 'info');
      return;
    }
    state.exportState.active = false;
    state.exportState.phase = 'error';
    state.exportState.errorMsg = err.message || 'Unknown encoding error.';
    renderExportModal();
  } finally {
    exportAbort = null;
    // Re-restore canvas backing preview frame
    if (studioCtx && studioCanvas) {
      renderFrame(studioCtx, studioCanvas, state, {
        currentTime: state.playback.currentTime,
        duration: state.media.duration,
        videoEl,
        bgImage: bgImageEl,
        freqLevels: [],
        isPlaying: false,
        isExporting: false
      });
    }
  }
}

function updateExportModalProgressDOM() {
  const pct = state.exportState.percent;
  const pctEl = document.getElementById('exportPctText');
  if (pctEl) pctEl.textContent = `${pct}%`;
  const fillEl = document.getElementById('exportBarFill');
  if (fillEl) fillEl.style.width = `${pct}%`;
  const ring = document.getElementById('exportRingArc');
  if (ring) {
    const circ = 2 * Math.PI * 48;
    ring.style.strokeDashoffset = String(circ * (1 - pct / 100));
  }
  const eta = document.getElementById('exportEtaText');
  if (eta) {
    eta.textContent = `${formatTimeDisplay(state.exportState.currentTime)} / ${formatTimeDisplay(state.media.duration)} · ~${Math.ceil(state.exportState.etaSec)}s remaining`;
  }
}

function removeExportModal() {
  const existing = document.getElementById('exportModalBackdrop');
  if (existing) existing.remove();
}

function renderExportModal() {
  removeExportModal();
  const es = state.exportState;
  if (es.phase === 'idle') return;

  const backdrop = document.createElement('div');
  backdrop.id = 'exportModalBackdrop';
  backdrop.className = 'modal-backdrop';

  if (es.phase === 'rendering') {
    const circ = 2 * Math.PI * 48;
    backdrop.innerHTML = `
      <div class="modal-card" role="dialog" aria-modal="true" aria-label="Rendering video">
        <div class="progress-ring-wrap">
          <svg width="112" height="112" viewBox="0 0 112 112">
            <circle cx="56" cy="56" r="48" fill="none" stroke="rgba(255,255,255,0.1)" stroke-width="7"/>
            <circle id="exportRingArc" cx="56" cy="56" r="48" fill="none" stroke="#22d3ee" stroke-width="7" stroke-linecap="round" stroke-dasharray="${circ}" stroke-dashoffset="${circ}"/>
          </svg>
          <span id="exportPctText" class="progress-pct">${es.percent}%</span>
        </div>
        <div>
          <h3>Rendering Reel in Browser</h3>
          <p id="exportEtaText">Preparing encoder stream...</p>
        </div>
        <div class="linear-progress"><div id="exportBarFill" class="linear-progress-fill" style="width:${es.percent}%"></div></div>
        <p style="font-size:0.75rem">Keep this tab open while frames encode locally. Zero data leaves your device.</p>
        <div class="modal-actions">
          <button type="button" class="btn btn-glass" id="btnCancelExport">${icons.x(15)} Cancel Export</button>
        </div>
      </div>
    `;
    document.body.appendChild(backdrop);
    document.getElementById('btnCancelExport')?.addEventListener('click', () => {
      if (exportAbort) exportAbort.abort();
    });
    return;
  }

  if (es.phase === 'done') {
    const slug = (state.projectName || 'reelpulse').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const filename = `${slug}.${es.resultExt}`;
    backdrop.innerHTML = `
      <div class="modal-card" role="dialog" aria-modal="true" aria-label="Export complete">
        <div style="width:44px;height:44px;border-radius:50%;display:grid;place-items:center;background:var(--success-dim);color:var(--success);border:1px solid rgba(16,185,129,0.35)">${icons.check(22)}</div>
        <div>
          <h3>Export Ready</h3>
          <p>${esc(es.resultLabel)} · ${formatFileSize(es.resultSize)} · ${state.exportCfg.resolution.replace('x', '×')}</p>
        </div>
        <video class="export-preview-video" src="${es.resultUrl}" controls playsinline></video>
        <div class="modal-actions">
          <a class="btn btn-primary" href="${es.resultUrl}" download="${esc(filename)}" style="text-decoration:none">${icons.download(16)} Download ${es.resultExt.toUpperCase()} Video</a>
          <button type="button" class="btn btn-glass" id="btnModalDownloadSrt">${icons.fileText(15)} Download .SRT Subtitles</button>
          <button type="button" class="btn btn-ghost" id="btnCloseExportModal">Back to Editor</button>
        </div>
      </div>
    `;
    document.body.appendChild(backdrop);
    document.getElementById('btnModalDownloadSrt')?.addEventListener('click', handleDownloadSrt);
    document.getElementById('btnCloseExportModal')?.addEventListener('click', () => {
      state.exportState.phase = 'idle';
      removeExportModal();
    });
    return;
  }

  if (es.phase === 'error') {
    backdrop.innerHTML = `
      <div class="modal-card" role="dialog" aria-modal="true" aria-label="Export failed">
        <div style="width:44px;height:44px;border-radius:50%;display:grid;place-items:center;background:var(--danger-dim);color:var(--danger);border:1px solid rgba(244,63,94,0.35)">${icons.warning(22)}</div>
        <div>
          <h3>Export Failed</h3>
          <p>${esc(es.errorMsg)}</p>
        </div>
        <div class="modal-actions">
          <button type="button" class="btn btn-glass" id="btnCloseExportModal">Return to Editor</button>
        </div>
      </div>
    `;
    document.body.appendChild(backdrop);
    document.getElementById('btnCloseExportModal')?.addEventListener('click', () => {
      state.exportState.phase = 'idle';
      removeExportModal();
    });
  }
}

/* =========================================================================
   INSPECTOR TAB RENDERERS
   ========================================================================= */
function renderMediaTab() {
  const m = state.media;
  return `
    <div class="panel-group">
      <div class="panel-label-row">
        <span class="panel-label">Source Media</span>
        <button type="button" class="btn btn-ghost btn-sm" id="btnLoadDemoInline">${icons.sparkles(13)} Demo</button>
      </div>

      <label class="drop-zone" id="dropVideo">
        <input type="file" id="inputVideo" accept="video/mp4,video/webm,video/quicktime,video/*" />
        <div class="drop-icon">${icons.video(18)}</div>
        <div class="drop-copy">
          <strong>${m.videoName ? esc(m.videoName) : 'Upload Video Clip'}</strong>
          <span>MP4, WebM, or MOV · 100% local</span>
        </div>
      </label>

      <label class="drop-zone" id="dropAudio">
        <input type="file" id="inputAudio" accept="audio/mpeg,audio/wav,audio/mp4,audio/ogg,audio/*" />
        <div class="drop-icon">${icons.music(18)}</div>
        <div class="drop-copy">
          <strong>${m.audioName ? esc(m.audioName) : 'Upload Audio / Voiceover'}</strong>
          <span>MP3, WAV, M4A, or OGG</span>
        </div>
      </label>

      <label class="drop-zone" id="dropBgImg">
        <input type="file" id="inputBgImg" accept="image/png,image/jpeg,image/webp,image/*" />
        <div class="drop-icon">${icons.image(18)}</div>
        <div class="drop-copy">
          <strong>${m.bgImageName ? esc(m.bgImageName) : 'Background Image (Optional)'}</strong>
          <span>Replaces gradient on audio reels</span>
        </div>
      </label>

      ${m.bgImageUrl || m.videoUrl ? `
        <button type="button" class="btn btn-ghost btn-sm btn-danger-ghost" id="btnClearMedia">${icons.trash(13)} Clear Uploaded Media</button>
      ` : ''}
    </div>

    <div class="panel-group">
      <div class="panel-label-row"><span class="panel-label">Animated Gradient Backdrop</span></div>
      <div class="swatch-grid">
        ${GRADIENT_BACKGROUNDS.map((g) => `
          <button type="button" class="grad-swatch ${m.gradientId === g.id ? 'active' : ''}" data-grad="${g.id}" style="background:${g.preview}">
            <span>${esc(g.name.split(' ')[0])}</span>
          </button>
        `).join('')}
      </div>
    </div>

    <div class="panel-group">
      <div class="panel-label-row"><span class="panel-label">Framing &amp; Audio</span></div>
      <div class="seg-control">
        <button type="button" class="seg-btn ${m.fitMode === 'cover' ? 'active' : ''}" data-fit="cover">Cover Fill</button>
        <button type="button" class="seg-btn ${m.fitMode === 'contain-blur' ? 'active' : ''}" data-fit="contain-blur">Fit + Blur BG</button>
      </div>

      <div class="slider-row">
        <div class="panel-label-row">
          <span class="panel-label">Audio Volume</span>
          <span class="panel-value" id="valVol">${Math.round(m.volume * 100)}%</span>
        </div>
        <input type="range" id="rangeVolume" min="0" max="1" step="0.05" value="${m.volume}" />
      </div>

      ${!m.videoUrl ? `
        <div class="slider-row">
          <div class="panel-label-row">
            <span class="panel-label">Canvas Duration</span>
            <span class="panel-value" id="valDur">${m.duration.toFixed(1)}s</span>
          </div>
          <input type="range" id="rangeDuration" min="4" max="90" step="0.5" value="${m.duration}" />
        </div>
      ` : ''}
    </div>
  `;
}

function renderCaptionsTab() {
  const c = state.captions;
  const sub = state.captionsSubTab;

  let bodyHtml = '';
  if (sub === 'auto') {
    bodyHtml = `
      <div class="panel-group">
        <div class="panel-label-row">
          <span class="panel-label">Paste Script</span>
          <span class="panel-value">${c.blocks.length} blocks</span>
        </div>
        <textarea class="field-textarea" id="scriptInput" placeholder="Paste your voiceover script here... ReelPulse automatically splits it into punchy 2-4 word viral captions synced to your duration.">${esc(c.script)}</textarea>
        <div class="slider-row">
          <div class="panel-label-row">
            <span class="panel-label">Words per Block</span>
            <span class="panel-value" id="valWpc">${c.wordsPerChunk} words</span>
          </div>
          <input type="range" id="rangeWpc" min="1" max="5" step="1" value="${c.wordsPerChunk}" />
        </div>
        <button type="button" class="btn btn-primary" id="btnAutoSync">${icons.zap(15)} Auto-Chunk &amp; Sync Captions</button>
      </div>
    `;
  } else if (sub === 'srt') {
    bodyHtml = `
      <div class="panel-group">
        <span class="panel-label">Import .SRT or .VTT</span>
        <label class="drop-zone">
          <input type="file" id="inputSrtFile" accept=".srt,.vtt,text/plain" />
          <div class="drop-icon">${icons.fileText(18)}</div>
          <div class="drop-copy">
            <strong>Choose Subtitle File</strong>
            <span>Standard SRT or WebVTT timestamps</span>
          </div>
        </label>
        <textarea class="field-textarea" id="srtInput" placeholder="1&#10;00:00:00,200 --> 00:00:02,000&#10;Your viral hook here">${esc(c.srtDraft)}</textarea>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          <button type="button" class="btn btn-primary btn-sm" id="btnParseSrt">${icons.check(14)} Import Text</button>
          <button type="button" class="btn btn-glass btn-sm" id="btnExportSrtInline">${icons.download(14)} Export .SRT</button>
        </div>
      </div>
    `;
  } else {
    bodyHtml = `
      <div class="panel-group">
        <div class="panel-label-row">
          <span class="panel-label">Timed Blocks</span>
          <button type="button" class="btn btn-glass btn-sm" id="btnAddBlock">${icons.plus(13)} Add</button>
        </div>
        <div class="block-list">
          ${c.blocks.map((b, idx) => `
            <div class="block-item" data-blk-id="${b.id}">
              <div class="block-item-top">
                <button type="button" class="block-idx" data-jump="${b.start}">#${idx + 1} · ${b.start.toFixed(2)}s</button>
                <div class="block-actions">
                  <button type="button" class="btn-icon" style="width:26px;height:26px" data-split="${b.id}" title="Split block">${icons.scissors(12)}</button>
                  <button type="button" class="btn-icon btn-danger-ghost" style="width:26px;height:26px" data-del="${b.id}" title="Delete block">${icons.trash(12)}</button>
                </div>
              </div>
              <input class="field-input" type="text" data-edit-text="${b.id}" value="${esc(b.text)}" />
              <div class="block-time-row">
                <label class="block-time-input">In <input type="number" step="0.1" min="0" data-edit-start="${b.id}" value="${b.start.toFixed(2)}" /></label>
                <label class="block-time-input">Out <input type="number" step="0.1" min="0.1" data-edit-end="${b.id}" value="${b.end.toFixed(2)}" /></label>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  return `
    <div class="seg-control">
      <button type="button" class="seg-btn ${sub === 'auto' ? 'active' : ''}" data-csub="auto">Auto-Chunk</button>
      <button type="button" class="seg-btn ${sub === 'srt' ? 'active' : ''}" data-csub="srt">Import SRT</button>
      <button type="button" class="seg-btn ${sub === 'blocks' ? 'active' : ''}" data-csub="blocks">Blocks (${c.blocks.length})</button>
    </div>
    ${bodyHtml}
    <div class="panel-group">
      <div class="slider-row">
        <div class="panel-label-row">
          <span class="panel-label">Global Timing Offset</span>
          <span class="panel-value" id="valOffset">${c.offset >= 0 ? '+' : ''}${c.offset.toFixed(2)}s</span>
        </div>
        <input type="range" id="rangeOffset" min="-2.5" max="2.5" step="0.05" value="${c.offset}" />
      </div>
    </div>
  `;
}

function renderStyleTab() {
  const st = state.style;
  const activePreset = CAPTION_PRESETS[st.presetId] || CAPTION_PRESETS.hormozi;
  const presetSamples = {
    hormozi: '<span class="sample-hormozi" style="font-size:0.78rem">HOLD <span>ON</span></span>',
    neon: '<span class="sample-neon" style="font-size:0.74rem">NEON <span>GLOW</span></span>',
    glass: '<span class="sample-glass" style="font-size:0.68rem;padding:4px 9px">Clean <span>pill</span></span>',
    firered: '<span class="sample-firered" style="font-size:0.86rem">STOP <span>NOW</span></span>'
  };

  return `
    <div class="panel-group">
      <span class="panel-label">Viral Presets</span>
      <div class="preset-list">
        ${Object.values(CAPTION_PRESETS).map((p) => `
          <button type="button" class="preset-card ${st.presetId === p.id ? 'active' : ''}" data-preset="${p.id}">
            <div class="preset-card-preview" style="background:${p.id === 'firered' ? '#1c090b' : p.id === 'neon' ? '#05121d' : '#0b0f18'}">${presetSamples[p.id]}</div>
            <strong>${esc(p.name)}</strong>
          </button>
        `).join('')}
      </div>
    </div>

    <div class="panel-group">
      <div class="slider-row">
        <div class="panel-label-row">
          <span class="panel-label">Font Size</span>
          <span class="panel-value" id="valFontSize">${st.fontSize}px</span>
        </div>
        <input type="range" id="rangeFontSize" min="48" max="118" step="2" value="${st.fontSize}" />
      </div>

      <div class="slider-row">
        <div class="panel-label-row">
          <span class="panel-label">Vertical Position</span>
          <span class="panel-value" id="valPosY">${Math.round(st.positionY)}%</span>
        </div>
        <input type="range" id="rangePosY" min="14" max="86" step="1" value="${Math.round(st.positionY)}" />
      </div>

      <div class="slider-row">
        <div class="panel-label-row">
          <span class="panel-label">Pop-In Bounce</span>
          <span class="panel-value" id="valPop">${st.popIntensity}%</span>
        </div>
        <input type="range" id="rangePop" min="0" max="100" step="5" value="${st.popIntensity}" />
      </div>
    </div>

    <div class="panel-group">
      <div class="toggle-row">
        <div class="toggle-info"><strong>Uppercase Text</strong><span>Classic high-impact look</span></div>
        <button type="button" class="switch ${st.uppercase ? 'on' : ''}" id="togUpper" aria-pressed="${st.uppercase}"></button>
      </div>
      <div class="toggle-row">
        <div class="toggle-info"><strong>Frosted Pill Backdrop</strong><span>Wraps phrase in glass card</span></div>
        <button type="button" class="switch ${st.showBox ? 'on' : ''}" id="togBox" aria-pressed="${st.showBox}"></button>
      </div>
    </div>

    <div class="panel-group">
      <div class="panel-label-row">
        <span class="panel-label">Color Overrides</span>
        ${st.customActiveColor || st.customTextColor ? `<button type="button" class="btn btn-ghost btn-sm" id="btnResetColors">Reset</button>` : ''}
      </div>
      <div class="color-picker-row">
        <label class="color-chip-input">Active <input type="color" id="pickActiveColor" value="${st.customActiveColor || activePreset.activeColor}" /></label>
        <label class="color-chip-input">Base <input type="color" id="pickTextColor" value="${st.customTextColor || (activePreset.textColor.startsWith('#') ? activePreset.textColor : '#f8fafc')}" /></label>
      </div>
    </div>
  `;
}

function renderRetentionTab() {
  const r = state.retention;
  return `
    <div class="panel-group">
      <span class="panel-label">Retention Progress Bar</span>
      <div class="seg-control">
        <button type="button" class="seg-btn ${r.progressBar === 'off' ? 'active' : ''}" data-pbar="off">Off</button>
        <button type="button" class="seg-btn ${r.progressBar === 'top' ? 'active' : ''}" data-pbar="top">Top</button>
        <button type="button" class="seg-btn ${r.progressBar === 'bottom' ? 'active' : ''}" data-pbar="bottom">Bottom</button>
        <button type="button" class="seg-btn ${r.progressBar === 'both' ? 'active' : ''}" data-pbar="both">Both</button>
      </div>
      <div class="color-dots">
        ${PROGRESS_COLORS.map((c) => `
          <button type="button" class="color-dot ${r.progressColor === c.id ? 'active' : ''}" data-pcolor="${c.id}" style="background:linear-gradient(135deg,${c.colors[0]},${c.colors[1]})" title="${c.label}"></button>
        `).join('')}
      </div>
      <div class="slider-row">
        <div class="panel-label-row">
          <span class="panel-label">Bar Height</span>
          <span class="panel-value" id="valBarH">${r.progressHeight}px</span>
        </div>
        <input type="range" id="rangeBarH" min="6" max="28" step="2" value="${r.progressHeight}" />
      </div>
    </div>

    <div class="panel-group">
      <div class="toggle-row">
        <div class="toggle-info"><strong>Auto-Zoom / Ken Burns</strong><span>Subtle kinetic motion effect</span></div>
        <button type="button" class="switch ${r.kenBurns.enabled ? 'on' : ''}" id="togKb" aria-pressed="${r.kenBurns.enabled}"></button>
      </div>
      <div class="seg-control">
        <button type="button" class="seg-btn ${r.kenBurns.mode === 'zoom-in' ? 'active' : ''}" data-kb="zoom-in">Zoom In</button>
        <button type="button" class="seg-btn ${r.kenBurns.mode === 'zoom-out' ? 'active' : ''}" data-kb="zoom-out">Zoom Out</button>
        <button type="button" class="seg-btn ${r.kenBurns.mode === 'pulse' ? 'active' : ''}" data-kb="pulse">Pulse</button>
      </div>
      <div class="slider-row">
        <div class="panel-label-row">
          <span class="panel-label">Motion Intensity</span>
          <span class="panel-value" id="valKbInt">${r.kenBurns.intensity}%</span>
        </div>
        <input type="range" id="rangeKbInt" min="15" max="100" step="5" value="${r.kenBurns.intensity}" />
      </div>
    </div>

    <div class="panel-group">
      <div class="toggle-row">
        <div class="toggle-info"><strong>Safe-Zone Overlay</strong><span>Preview-only UI guides</span></div>
        <button type="button" class="switch ${r.safeZone ? 'on' : ''}" id="togSafe" aria-pressed="${r.safeZone}"></button>
      </div>
      <div class="seg-control">
        <button type="button" class="seg-btn ${r.safeZonePlatform === 'reels' ? 'active' : ''}" data-szp="reels">Reels</button>
        <button type="button" class="seg-btn ${r.safeZonePlatform === 'shorts' ? 'active' : ''}" data-szp="shorts">Shorts</button>
        <button type="button" class="seg-btn ${r.safeZonePlatform === 'tiktok' ? 'active' : ''}" data-szp="tiktok">TikTok</button>
      </div>
    </div>

    <div class="panel-group">
      <div class="toggle-row">
        <div class="toggle-info"><strong>Live Audio Waveform</strong><span>Equalizer synced to audio</span></div>
        <button type="button" class="switch ${r.waveform ? 'on' : ''}" id="togWave" aria-pressed="${r.waveform}"></button>
      </div>
      <div class="toggle-row">
        <div class="toggle-info"><strong>Contrast Vignette</strong><span>Improves text legibility</span></div>
        <button type="button" class="switch ${r.vignette ? 'on' : ''}" id="togVig" aria-pressed="${r.vignette}"></button>
      </div>
    </div>
  `;
}

function renderInspectorBody() {
  const el = document.getElementById('inspectorScroll');
  if (!el) return;
  if (state.activeTab === 'media') el.innerHTML = renderMediaTab();
  else if (state.activeTab === 'captions') el.innerHTML = renderCaptionsTab();
  else if (state.activeTab === 'style') el.innerHTML = renderStyleTab();
  else el.innerHTML = renderRetentionTab();

  bindInspectorEvents();
}

function bindInspectorEvents() {
  // Media tab
  document.getElementById('btnLoadDemoInline')?.addEventListener('click', () => loadDemoProject());
  document.getElementById('inputVideo')?.addEventListener('change', (e) => handleVideoFile(e.target.files?.[0]));
  document.getElementById('inputAudio')?.addEventListener('change', (e) => handleAudioFile(e.target.files?.[0]));
  document.getElementById('inputBgImg')?.addEventListener('change', (e) => handleBgImageFile(e.target.files?.[0]));

  // Drag & Drop support on drop zones
  [
    ['dropVideo', handleVideoFile],
    ['dropAudio', handleAudioFile],
    ['dropBgImg', handleBgImageFile]
  ].forEach(([id, handler]) => {
    const zone = document.getElementById(id);
    if (!zone) return;
    zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('drag-over'); });
    zone.addEventListener('dragleave', () => zone.classList.remove('drag-over'));
    zone.addEventListener('drop', (e) => {
      e.preventDefault();
      zone.classList.remove('drag-over');
      handler(e.dataTransfer?.files?.[0]);
    });
  });

  document.getElementById('btnClearMedia')?.addEventListener('click', () => {
    if (state.media.videoUrl) URL.revokeObjectURL(state.media.videoUrl);
    if (state.media.bgImageUrl) URL.revokeObjectURL(state.media.bgImageUrl);
    state.media.videoUrl = null;
    state.media.videoName = '';
    state.media.bgImageUrl = null;
    state.media.bgImageName = '';
    videoEl = null;
    bgImageEl = null;
    showToast('Uploaded media cleared', 'info');
    renderInspectorBody();
  });

  document.querySelectorAll('[data-grad]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.media.gradientId = btn.dataset.grad;
      if (state.media.bgImageUrl) {
        URL.revokeObjectURL(state.media.bgImageUrl);
        state.media.bgImageUrl = null;
        state.media.bgImageName = '';
        bgImageEl = null;
      }
      renderInspectorBody();
    });
  });

  document.querySelectorAll('[data-fit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.media.fitMode = btn.dataset.fit;
      renderInspectorBody();
    });
  });

  document.getElementById('rangeVolume')?.addEventListener('input', (e) => {
    state.media.volume = Number(e.target.value);
    state.media.muted = state.media.volume === 0;
    audioEngine.setVolume(state.media.volume, state.media.muted);
    const val = document.getElementById('valVol');
    if (val) val.textContent = `${Math.round(state.media.volume * 100)}%`;
    updateTransportButtonsDOM();
  });

  document.getElementById('rangeDuration')?.addEventListener('input', (e) => {
    state.media.duration = Number(e.target.value);
    const val = document.getElementById('valDur');
    if (val) val.textContent = `${state.media.duration.toFixed(1)}s`;
    updateDurationDOM();
    renderTimelineBlocks();
    refreshExportSpecsDOM();
  });

  // Captions tab
  document.querySelectorAll('[data-csub]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.captionsSubTab = btn.dataset.csub;
      renderInspectorBody();
    });
  });

  document.getElementById('scriptInput')?.addEventListener('input', (e) => {
    state.captions.script = e.target.value;
  });

  document.getElementById('rangeWpc')?.addEventListener('input', (e) => {
    state.captions.wordsPerChunk = Number(e.target.value);
    const el = document.getElementById('valWpc');
    if (el) el.textContent = `${state.captions.wordsPerChunk} words`;
  });

  document.getElementById('btnAutoSync')?.addEventListener('click', () => {
    if (!state.captions.script.trim()) {
      showToast('Paste a script first to auto-chunk captions.', 'err');
      return;
    }
    state.captions.blocks = autoChunkScript(state.captions.script, state.media.duration, {
      wordsPerChunk: state.captions.wordsPerChunk
    });
    renderTimelineBlocks();
    refreshExportSpecsDOM();
    renderInspectorBody();
    showToast(`Generated ${state.captions.blocks.length} timed caption blocks`, 'ok');
  });

  document.getElementById('inputSrtFile')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    state.captions.srtDraft = text;
    const parsed = parseSrtOrVtt(text);
    if (!parsed.length) {
      showToast('Could not parse any valid SRT/VTT cues from file.', 'err');
      return;
    }
    state.captions.blocks = parsed;
    const maxEnd = parsed[parsed.length - 1].end;
    if (!state.media.videoUrl && maxEnd > state.media.duration) {
      state.media.duration = Number((maxEnd + 0.5).toFixed(1));
    }
    renderTimelineBlocks();
    refreshExportSpecsDOM();
    renderInspectorBody();
    showToast(`Imported ${parsed.length} cues from ${file.name}`, 'ok');
  });

  document.getElementById('srtInput')?.addEventListener('input', (e) => {
    state.captions.srtDraft = e.target.value;
  });

  document.getElementById('btnParseSrt')?.addEventListener('click', () => {
    const parsed = parseSrtOrVtt(state.captions.srtDraft);
    if (!parsed.length) {
      showToast('Paste valid SRT/VTT timestamps first.', 'err');
      return;
    }
    state.captions.blocks = parsed;
    renderTimelineBlocks();
    refreshExportSpecsDOM();
    renderInspectorBody();
    showToast(`Imported ${parsed.length} timestamped cues`, 'ok');
  });

  document.getElementById('btnExportSrtInline')?.addEventListener('click', handleDownloadSrt);

  document.getElementById('rangeOffset')?.addEventListener('input', (e) => {
    state.captions.offset = Number(e.target.value);
    const val = document.getElementById('valOffset');
    if (val) val.textContent = `${state.captions.offset >= 0 ? '+' : ''}${state.captions.offset.toFixed(2)}s`;
    renderTimelineBlocks();
  });

  document.getElementById('btnAddBlock')?.addEventListener('click', () => {
    const lastEnd = state.captions.blocks.length ? state.captions.blocks[state.captions.blocks.length - 1].end : 0;
    const start = Number(lastEnd.toFixed(2));
    const end = Number((start + 2.0).toFixed(2));
    state.captions.blocks.push(syncBlockWords({ id: `blk_${Date.now()}`, text: 'New caption block', start, end }));
    renderTimelineBlocks();
    refreshExportSpecsDOM();
    renderInspectorBody();
  });

  document.querySelectorAll('[data-jump]').forEach((btn) => {
    btn.addEventListener('click', () => seekTo(Number(btn.dataset.jump)));
  });

  document.querySelectorAll('[data-split]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.split;
      const idx = state.captions.blocks.findIndex((b) => b.id === id);
      if (idx === -1) return;
      const parts = splitCaptionBlock(state.captions.blocks[idx]);
      state.captions.blocks.splice(idx, 1, ...parts);
      renderTimelineBlocks();
      refreshExportSpecsDOM();
      renderInspectorBody();
    });
  });

  document.querySelectorAll('[data-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.captions.blocks = state.captions.blocks.filter((b) => b.id !== btn.dataset.del);
      renderTimelineBlocks();
      refreshExportSpecsDOM();
      renderInspectorBody();
    });
  });

  document.querySelectorAll('[data-edit-text]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const b = state.captions.blocks.find((x) => x.id === inp.dataset.editText);
      if (!b) return;
      b.text = inp.value;
      Object.assign(b, syncBlockWords(b));
      renderTimelineBlocks();
    });
  });

  document.querySelectorAll('[data-edit-start]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const b = state.captions.blocks.find((x) => x.id === inp.dataset.editStart);
      if (!b) return;
      b.start = Math.max(0, Number(inp.value) || 0);
      Object.assign(b, syncBlockWords(b));
      renderTimelineBlocks();
    });
  });

  document.querySelectorAll('[data-edit-end]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const b = state.captions.blocks.find((x) => x.id === inp.dataset.editEnd);
      if (!b) return;
      b.end = Math.max(b.start + 0.25, Number(inp.value) || b.start + 1);
      Object.assign(b, syncBlockWords(b));
      renderTimelineBlocks();
    });
  });

  // Style tab
  document.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyPreset(btn.dataset.preset);
      renderInspectorBody();
      showToast(`Applied ${CAPTION_PRESETS[btn.dataset.preset].name}`, 'ok');
    });
  });

  document.getElementById('rangeFontSize')?.addEventListener('input', (e) => {
    state.style.fontSize = Number(e.target.value);
    const el = document.getElementById('valFontSize');
    if (el) el.textContent = `${state.style.fontSize}px`;
  });

  document.getElementById('rangePosY')?.addEventListener('input', (e) => {
    state.style.positionY = Number(e.target.value);
    const el = document.getElementById('valPosY');
    if (el) el.textContent = `${Math.round(state.style.positionY)}%`;
  });

  document.getElementById('rangePop')?.addEventListener('input', (e) => {
    state.style.popIntensity = Number(e.target.value);
    const el = document.getElementById('valPop');
    if (el) el.textContent = `${state.style.popIntensity}%`;
  });

  document.getElementById('togUpper')?.addEventListener('click', () => {
    state.style.uppercase = !state.style.uppercase;
    renderInspectorBody();
  });

  document.getElementById('togBox')?.addEventListener('click', () => {
    state.style.showBox = !state.style.showBox;
    renderInspectorBody();
  });

  document.getElementById('pickActiveColor')?.addEventListener('input', (e) => {
    state.style.customActiveColor = e.target.value;
    renderInspectorBody();
  });
  document.getElementById('pickTextColor')?.addEventListener('input', (e) => {
    state.style.customTextColor = e.target.value;
    renderInspectorBody();
  });
  document.getElementById('btnResetColors')?.addEventListener('click', () => {
    state.style.customActiveColor = '';
    state.style.customTextColor = '';
    renderInspectorBody();
  });

  // Retention tab
  document.querySelectorAll('[data-pbar]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.retention.progressBar = btn.dataset.pbar;
      renderInspectorBody();
    });
  });

  document.querySelectorAll('[data-pcolor]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.retention.progressColor = btn.dataset.pcolor;
      renderInspectorBody();
    });
  });

  document.getElementById('rangeBarH')?.addEventListener('input', (e) => {
    state.retention.progressHeight = Number(e.target.value);
    const el = document.getElementById('valBarH');
    if (el) el.textContent = `${state.retention.progressHeight}px`;
  });

  document.getElementById('togKb')?.addEventListener('click', () => {
    state.retention.kenBurns.enabled = !state.retention.kenBurns.enabled;
    renderInspectorBody();
  });

  document.querySelectorAll('[data-kb]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.retention.kenBurns.mode = btn.dataset.kb;
      renderInspectorBody();
    });
  });

  document.getElementById('rangeKbInt')?.addEventListener('input', (e) => {
    state.retention.kenBurns.intensity = Number(e.target.value);
    const el = document.getElementById('valKbInt');
    if (el) el.textContent = `${state.retention.kenBurns.intensity}%`;
  });

  document.getElementById('togSafe')?.addEventListener('click', () => {
    state.retention.safeZone = !state.retention.safeZone;
    document.getElementById('btnTopSafe')?.classList.toggle('active', state.retention.safeZone);
    renderInspectorBody();
  });

  document.querySelectorAll('[data-szp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.retention.safeZonePlatform = btn.dataset.szp;
      state.retention.safeZone = true;
      document.getElementById('btnTopSafe')?.classList.add('active');
      renderInspectorBody();
    });
  });

  document.getElementById('togWave')?.addEventListener('click', () => {
    state.retention.waveform = !state.retention.waveform;
    renderInspectorBody();
  });

  document.getElementById('togVig')?.addEventListener('click', () => {
    state.retention.vignette = !state.retention.vignette;
    renderInspectorBody();
  });
}

/* =========================================================================
   LANDING VIEW RENDER
   ========================================================================= */
function renderLanding() {
  state.view = 'landing';
  cancelAnimationFrame(previewRaf);
  const app = document.getElementById('app');

  app.innerHTML = `
    <div class="landing-shell">
      <header class="landing-nav">
        <a href="#top" class="brand-mark">
          <span class="brand-badge">${icons.pulse(18)}</span>
          <span>ReelPulse</span>
          <span class="brand-sub">Studio</span>
        </a>
        <nav class="landing-links" aria-label="Primary">
          <a href="#features">Features</a>
          <a href="#presets">Viral Presets</a>
          <a href="#workflow">Zero-Backend</a>
          <button type="button" class="btn btn-primary btn-sm" id="navOpenStudio">Open Studio ${icons.arrowRight(14)}</button>
        </nav>
      </header>

      <main id="top">
        <section class="hero-grid">
          <div>
            <h1 class="hero-title">Viral reels. Rendered right in your browser.</h1>
            <p class="hero-desc">
              Auto-chunk scripts into kinetic word-by-word captions, preview Instagram Reels and YouTube Shorts safe zones, and export full 1080×1920 HD videos locally using HTML5 Canvas and MediaRecorder.
            </p>
            <div class="hero-actions">
              <button type="button" class="btn btn-primary btn-lg" id="heroLaunchDemo">${icons.play(16)} Launch Demo Studio</button>
              <button type="button" class="btn btn-glass btn-lg" id="heroUploadOwn">${icons.upload(16)} Start Blank Project</button>
            </div>
            <div class="hero-specs">
              <div class="spec-item"><span class="spec-val">1080×1920</span><span class="spec-lbl">9:16 Vertical HD</span></div>
              <div class="spec-item"><span class="spec-val">Zero Uploads</span><span class="spec-lbl">100% Client-Side</span></div>
              <div class="spec-item"><span class="spec-val">MP4 / WebM</span><span class="spec-lbl">Native Browser Export</span></div>
            </div>
          </div>

          <div class="hero-preview-col">
            <div class="phone-bezel">
              <canvas id="landingPreviewCanvas" width="540" height="960"></canvas>
            </div>
            <div class="preset-switch-row" role="tablist" aria-label="Preview caption preset">
              ${Object.values(CAPTION_PRESETS).map((p) => `
                <button type="button" class="preset-chip ${state.landingPreset === p.id ? 'active' : ''}" data-hero-preset="${p.id}">${esc(p.name)}</button>
              `).join('')}
            </div>
          </div>
        </section>

        <section class="landing-section" id="features">
          <div class="section-head">
            <h2>Built for modern short-form creators</h2>
            <p>Every tool required to turn raw talking-head clips or voiceovers into high-retention vertical videos without watermarks or slow cloud queues.</p>
          </div>
          <div class="features-row">
            <article class="feature-card">
              <div class="feature-icon">${icons.cpu(18)}</div>
              <h3>Zero-Backend Rendering</h3>
              <p>Powered by native HTML5 Canvas, Web Audio API, and MediaRecorder. No FFmpeg.wasm SharedArrayBuffer crashes on mobile browsers.</p>
            </article>
            <article class="feature-card">
              <div class="feature-icon">${icons.captions(18)}</div>
              <h3>Kinetic Word-Level Timing</h3>
              <p>Paste a raw script to auto-chunk into punchy 2–4 word blocks with speech-weighted pacing, or import and edit standard SRT/VTT timestamps.</p>
            </article>
            <article class="feature-card">
              <div class="feature-icon">${icons.shield(18)}</div>
              <h3>Platform Safe-Zone Guides</h3>
              <p>Toggle preview-only exclusion guides for Instagram Reels, YouTube Shorts, and TikTok so your captions never sit behind UI buttons.</p>
            </article>
          </div>
        </section>

        <section class="landing-section" id="presets">
          <div class="section-head">
            <h2>Four one-click viral caption presets</h2>
            <p>Click any preset to launch the studio pre-configured with its typography, pop-in easing, outline stroke, and highlight palette.</p>
          </div>
          <div class="preset-gallery">
            <button type="button" class="gallery-card" data-launch-preset="hormozi">
              <div class="gallery-stage" style="background:linear-gradient(145deg,#181305,#090b10)"><span class="sample-hormozi">STOP <span>SCROLLING</span></span></div>
              <div class="gallery-meta"><h4>Hormozi Bold</h4><span>Yellow/white pop, heavy black stroke</span></div>
            </button>
            <button type="button" class="gallery-card" data-launch-preset="neon">
              <div class="gallery-stage" style="background:linear-gradient(145deg,#051624,#190914)"><span class="sample-neon">BUILT <span>FOR SPEED</span></span></div>
              <div class="gallery-meta"><h4>Neon Cyber</h4><span>Cyan and magenta kinetic glow</span></div>
            </button>
            <button type="button" class="gallery-card" data-launch-preset="glass">
              <div class="gallery-stage" style="background:linear-gradient(145deg,#131b2b,#0b0f18)"><span class="sample-glass">Clean <span>storytelling</span></span></div>
              <div class="gallery-meta"><h4>Minimal Glass</h4><span>Frosted pill card, modern editorial</span></div>
            </button>
            <button type="button" class="gallery-card" data-launch-preset="firered">
              <div class="gallery-stage" style="background:linear-gradient(145deg,#24090b,#0d0809)"><span class="sample-firered">WATCH <span>THIS</span></span></div>
              <div class="gallery-meta"><h4>Fire Red</h4><span>High-retention angled badge pop</span></div>
            </button>
          </div>
        </section>

        <section class="landing-section" id="workflow">
          <div class="features-row">
            <article class="feature-card">
              <div class="feature-icon">${icons.layers(18)}</div>
              <h3>1. Drop Media or Audio</h3>
              <p>Import MP4/WebM video clips (even 16:9 horizontal with blurred backdrop fill) or pair voiceover audio with animated studio gradients.</p>
            </article>
            <article class="feature-card">
              <div class="feature-icon">${icons.sliders(18)}</div>
              <h3>2. Style &amp; Boost Retention</h3>
              <p>Add an animated top/bottom progress bar, subtle Ken Burns auto-zoom, reactive audio waveform bars, and drag captions directly on the canvas.</p>
            </article>
            <article class="feature-card">
              <div class="feature-icon">${icons.download(18)}</div>
              <h3>3. Export Full HD Locally</h3>
              <p>Download MP4 (H.264/AAC where supported) or WebM (VP9/Opus) plus synchronized .SRT subtitles directly from your browser memory.</p>
            </article>
          </div>
        </section>
      </main>

      <footer class="landing-footer">
        <span>ReelPulse Studio — Open-source client-side video caption generator</span>
        <span>Zero tracking · Zero server storage · Runs locally in your browser</span>
      </footer>
    </div>
  `;

  landingCanvas = document.getElementById('landingPreviewCanvas');
  landingCtx = landingCanvas ? landingCanvas.getContext('2d') : null;

  document.querySelectorAll('[data-hero-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.landingPreset = btn.dataset.heroPreset;
      state.landingAutoCycle = false;
      document.querySelectorAll('[data-hero-preset]').forEach((b) =>
        b.classList.toggle('active', b.dataset.heroPreset === state.landingPreset)
      );
    });
  });

  document.getElementById('navOpenStudio')?.addEventListener('click', () => {
    if (!state.media.audioUrl && !state.media.videoUrl) loadDemoProject({ silent: true });
    renderStudio();
  });
  document.getElementById('heroLaunchDemo')?.addEventListener('click', () => {
    loadDemoProject({ presetId: state.landingPreset });
  });
  document.getElementById('heroUploadOwn')?.addEventListener('click', () => {
    if (!state.media.audioUrl && !state.media.videoUrl) {
      state.captions.blocks = [];
      state.captions.script = '';
      state.projectName = 'New Reel';
    }
    state.activeTab = 'media';
    renderStudio();
  });
  document.querySelectorAll('[data-launch-preset]').forEach((card) => {
    card.addEventListener('click', () => {
      loadDemoProject({ presetId: card.dataset.launchPreset });
    });
  });

  startLandingLoop();
}

/* =========================================================================
   STUDIO WORKSPACE RENDER
   ========================================================================= */
function renderStudio() {
  state.view = 'studio';
  cancelAnimationFrame(landingRaf);
  const app = document.getElementById('app');
  const cap = getExportCapabilities();
  const best = detectBestMimeType(state.exportCfg.format);

  app.innerHTML = `
    <div class="studio-shell" id="studioShell" data-mobile-pane="${state.mobilePane}">
      <header class="studio-topbar">
        <div class="topbar-left">
          <button type="button" class="btn-icon" id="btnBackHome" title="Back to Landing">${icons.arrowLeft(16)}</button>
          <span class="brand-mark" style="font-size:0.95rem">
            <span class="brand-badge" style="width:28px;height:28px;border-radius:8px">${icons.pulse(15)}</span>
            <span>ReelPulse</span>
          </span>
          <input type="text" class="project-name-input" id="projectNameInput" value="${esc(state.projectName)}" aria-label="Project name" />
        </div>
        <div class="topbar-right">
          <button type="button" class="btn-icon ${state.retention.safeZone ? 'active' : ''}" id="btnTopSafe" title="Toggle safe-zone guides (S)">${icons.shield(16)}</button>
          <span class="codec-badge" id="topbarCodecBadge"><span class="codec-dot"></span>${best.ext.toUpperCase()} Ready</span>
          <button type="button" class="btn btn-glass btn-sm" id="btnTopDemo">${icons.sparkles(13)} Demo Reel</button>
          <button type="button" class="btn btn-primary btn-sm" id="btnTopExport">${icons.download(14)} Export Video</button>
        </div>
      </header>

      <div class="studio-body">
        <!-- Left Inspector Rail -->
        <aside class="inspector-rail">
          <nav class="inspector-tabs" aria-label="Inspector sections">
            <button type="button" class="ins-tab ${state.activeTab === 'media' ? 'active' : ''}" data-tab="media">${icons.film(16)}<span>Media</span></button>
            <button type="button" class="ins-tab ${state.activeTab === 'captions' ? 'active' : ''}" data-tab="captions">${icons.captions(16)}<span>Captions</span></button>
            <button type="button" class="ins-tab ${state.activeTab === 'style' ? 'active' : ''}" data-tab="style">${icons.palette(16)}<span>Style</span></button>
            <button type="button" class="ins-tab ${state.activeTab === 'retention' ? 'active' : ''}" data-tab="retention">${icons.activity(16)}<span>Retention</span></button>
          </nav>
          <div class="inspector-scroll" id="inspectorScroll"></div>
        </aside>

        <!-- Center Stage: 9:16 Live Canvas Preview -->
        <main class="stage-col">
          <div class="canvas-viewport">
            <div class="canvas-frame" id="canvasFrame">
              <canvas id="studioCanvas" width="1080" height="1920"></canvas>
              <div class="canvas-drag-hint">Click to play · Drag vertically to move captions</div>
            </div>
          </div>

          <div class="transport-bar">
            <div class="transport-group">
              <button type="button" class="btn-icon" id="btnSkipStart" title="Jump to start (R)">${icons.skipBack(14)}</button>
              <button type="button" class="play-btn" id="btnPlayPause" aria-label="Play">${state.playback.isPlaying ? icons.pause(18) : icons.play(18)}</button>
              <button type="button" class="btn-icon ${state.playback.loop ? 'active' : ''}" id="btnLoop" title="Toggle loop">${icons.loop(15)}</button>
              <div class="timecode" id="timecodeDisplay">${formatTimeDisplay(state.playback.currentTime)} <span>/ ${formatTimeDisplay(state.media.duration)}</span></div>
            </div>
            <div class="transport-group">
              <select class="field-select" id="selectSpeed" style="width:72px;height:32px;font-size:0.75rem" aria-label="Playback speed">
                <option value="0.5" ${state.playback.rate === 0.5 ? 'selected' : ''}>0.5×</option>
                <option value="1" ${state.playback.rate === 1 ? 'selected' : ''}>1×</option>
                <option value="1.25" ${state.playback.rate === 1.25 ? 'selected' : ''}>1.25×</option>
                <option value="1.5" ${state.playback.rate === 1.5 ? 'selected' : ''}>1.5×</option>
              </select>
              <button type="button" class="btn-icon" id="btnMute" title="Toggle mute">${state.media.muted ? icons.volumeOff(16) : icons.volume(16)}</button>
              <button type="button" class="btn-icon" id="btnFullscreen" title="Fullscreen preview">${icons.maximize(15)}</button>
            </div>
          </div>

          <div class="timeline-dock">
            <div class="timeline-track" id="timelineTrack" role="slider" aria-label="Video timeline scrubber" aria-valuemin="0" aria-valuemax="${state.media.duration}" aria-valuenow="${state.playback.currentTime}">
              <div class="waveform-bars" id="waveformBars"></div>
              <div class="timeline-playhead" id="timelinePlayhead" style="left:0%"></div>
            </div>
            <div class="timeline-blocks-layer" id="timelineBlocksLayer"></div>
          </div>
        </main>

        <!-- Right Export Rail -->
        <aside class="export-rail">
          <div class="export-header">
            <h3>Render &amp; Export</h3>
            <p>Real-time local Canvas + MediaRecorder encoding.</p>
          </div>

          <div class="panel-group">
            <span class="panel-label">Resolution</span>
            <div class="seg-control">
              <button type="button" class="seg-btn ${state.exportCfg.resolution === '1080x1920' ? 'active' : ''}" data-res="1080x1920">1080p HD</button>
              <button type="button" class="seg-btn ${state.exportCfg.resolution === '720x1280' ? 'active' : ''}" data-res="720x1280">720p Fast</button>
            </div>
          </div>

          <div class="panel-group">
            <span class="panel-label">Frame Rate</span>
            <div class="seg-control">
              <button type="button" class="seg-btn ${state.exportCfg.fps === 30 ? 'active' : ''}" data-fps="30">30 fps</button>
              <button type="button" class="seg-btn ${state.exportCfg.fps === 60 ? 'active' : ''}" data-fps="60">60 fps</button>
            </div>
          </div>

          <div class="panel-group">
            <span class="panel-label">Container Format</span>
            <div class="seg-control">
              <button type="button" class="seg-btn ${state.exportCfg.format === 'auto' ? 'active' : ''}" data-fmt="auto">Auto</button>
              <button type="button" class="seg-btn ${state.exportCfg.format === 'mp4' ? 'active' : ''}" data-fmt="mp4">MP4</button>
              <button type="button" class="seg-btn ${state.exportCfg.format === 'webm' ? 'active' : ''}" data-fmt="webm">WebM</button>
            </div>
            <div class="slider-row">
              <div class="panel-label-row">
                <span class="panel-label">Video Bitrate</span>
                <span class="panel-value" id="valBitrate">${state.exportCfg.bitrateMbps} Mbps</span>
              </div>
              <input type="range" id="rangeBitrate" min="4" max="14" step="1" value="${state.exportCfg.bitrateMbps}" />
            </div>
            <div class="toggle-row">
              <div class="toggle-info"><strong>Include Audio</strong><span>Mixes synced audio track</span></div>
              <button type="button" class="switch ${state.exportCfg.includeAudio ? 'on' : ''}" id="togExportAudio" aria-pressed="${state.exportCfg.includeAudio}"></button>
            </div>
          </div>

          <div class="spec-card" id="exportSpecCard"></div>

          <div style="display:flex;flex-direction:column;gap:8px">
            <button type="button" class="btn btn-primary" id="btnRailExport" style="width:100%">${icons.download(16)} Render &amp; Download</button>
            <button type="button" class="btn btn-glass btn-sm" id="btnRailSrt" style="width:100%">${icons.fileText(14)} Export .SRT Subtitles</button>
          </div>

          <div class="notice-box">
            ${icons.shield(15)}
            <span>${cap.mp4Native ? 'Your browser supports native MP4 (H.264) export.' : 'Your browser exports WebM (VP9/VP8). Safe-zone guides are automatically hidden in output.'}</span>
          </div>

          <div class="panel-group">
            <span class="panel-label">Shortcuts</span>
            <div class="shortcuts-list">
              <div class="shortcut-row"><span>Play / Pause</span><kbd>Space</kbd></div>
              <div class="shortcut-row"><span>Seek ±1 second</span><kbd>← / →</kbd></div>
              <div class="shortcut-row"><span>Safe-Zone Guide</span><kbd>S</kbd></div>
              <div class="shortcut-row"><span>Jump to Start</span><kbd>R</kbd></div>
            </div>
          </div>
        </aside>
      </div>

      <!-- Mobile Bottom Navigation -->
      <nav class="mobile-tabbar" aria-label="Studio workspace sections">
        <button type="button" class="mob-tab ${state.mobilePane === 'preview' ? 'active' : ''}" data-mpane="preview">${icons.eye(16)}<span>Preview</span></button>
        <button type="button" class="mob-tab ${state.mobilePane === 'media' ? 'active' : ''}" data-mpane="media">${icons.film(16)}<span>Media</span></button>
        <button type="button" class="mob-tab ${state.mobilePane === 'captions' ? 'active' : ''}" data-mpane="captions">${icons.captions(16)}<span>Captions</span></button>
        <button type="button" class="mob-tab ${state.mobilePane === 'style' ? 'active' : ''}" data-mpane="style">${icons.palette(16)}<span>Style</span></button>
        <button type="button" class="mob-tab ${state.mobilePane === 'retention' ? 'active' : ''}" data-mpane="retention">${icons.activity(16)}<span>Boost</span></button>
        <button type="button" class="mob-tab ${state.mobilePane === 'export' ? 'active' : ''}" data-mpane="export">${icons.download(16)}<span>Export</span></button>
      </nav>
    </div>
  `;

  studioCanvas = document.getElementById('studioCanvas');
  studioCtx = studioCanvas ? studioCanvas.getContext('2d') : null;

  renderInspectorBody();
  updateWaveformDOM();
  renderTimelineBlocks();
  refreshExportSpecsDOM();
  bindStudioShellEvents();
  startStudioLoop();
}

function bindStudioShellEvents() {
  document.getElementById('btnBackHome')?.addEventListener('click', () => {
    if (state.playback.isPlaying) togglePlayback();
    renderLanding();
  });

  document.getElementById('projectNameInput')?.addEventListener('input', (e) => {
    state.projectName = e.target.value;
  });

  document.getElementById('btnTopDemo')?.addEventListener('click', () => loadDemoProject());

  document.getElementById('btnTopSafe')?.addEventListener('click', () => {
    state.retention.safeZone = !state.retention.safeZone;
    document.getElementById('btnTopSafe')?.classList.toggle('active', state.retention.safeZone);
    if (state.activeTab === 'retention') renderInspectorBody();
  });

  document.getElementById('btnTopExport')?.addEventListener('click', startExport);
  document.getElementById('btnRailExport')?.addEventListener('click', startExport);
  document.getElementById('btnRailSrt')?.addEventListener('click', handleDownloadSrt);

  // Inspector desktop tabs
  document.querySelectorAll('.ins-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeTab = btn.dataset.tab;
      document.querySelectorAll('.ins-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === state.activeTab));
      renderInspectorBody();
    });
  });

  // Mobile bottom tabs
  document.querySelectorAll('.mob-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pane = btn.dataset.mpane;
      state.mobilePane = pane;
      const shell = document.getElementById('studioShell');
      if (shell) shell.dataset.mobilePane = pane;
      document.querySelectorAll('.mob-tab').forEach((b) => b.classList.toggle('active', b.dataset.mpane === pane));
      if (['media', 'captions', 'style', 'retention'].includes(pane)) {
        state.activeTab = pane;
        document.querySelectorAll('.ins-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === pane));
        renderInspectorBody();
      }
    });
  });

  // Transport controls
  document.getElementById('btnPlayPause')?.addEventListener('click', togglePlayback);
  document.getElementById('btnSkipStart')?.addEventListener('click', () => seekTo(0));
  document.getElementById('btnLoop')?.addEventListener('click', () => {
    state.playback.loop = !state.playback.loop;
    if (videoEl) videoEl.loop = state.playback.loop;
    if (audioEl) audioEl.loop = state.playback.loop;
    updateTransportButtonsDOM();
  });
  document.getElementById('btnMute')?.addEventListener('click', () => {
    state.media.muted = !state.media.muted;
    audioEngine.setVolume(state.media.volume, state.media.muted);
    updateTransportButtonsDOM();
  });
  document.getElementById('selectSpeed')?.addEventListener('change', (e) => {
    state.playback.rate = Number(e.target.value);
    if (videoEl) videoEl.playbackRate = state.playback.rate;
    if (audioEl) audioEl.playbackRate = state.playback.rate;
  });
  document.getElementById('btnFullscreen')?.addEventListener('click', () => {
    const frame = document.getElementById('canvasFrame');
    if (!frame) return;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else frame.requestFullscreen?.().catch(() => {});
  });

  // Canvas interaction: click to play/pause, drag vertically to reposition captions
  if (studioCanvas) {
    let dragging = false;
    let moved = false;
    let startY = 0;
    let startPosY = 0;

    studioCanvas.addEventListener('pointerdown', (e) => {
      dragging = true;
      moved = false;
      startY = e.clientY;
      startPosY = state.style.positionY;
      studioCanvas.setPointerCapture(e.pointerId);
    });
    studioCanvas.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dy = e.clientY - startY;
      if (Math.abs(dy) > 4) {
        moved = true;
        const rect = studioCanvas.getBoundingClientRect();
        const deltaPct = (dy / Math.max(1, rect.height)) * 100;
        state.style.positionY = Math.round(clamp(startPosY + deltaPct, 14, 86));
        const slider = document.getElementById('rangePosY');
        if (slider) slider.value = String(state.style.positionY);
        const val = document.getElementById('valPosY');
        if (val) val.textContent = `${state.style.positionY}%`;
      }
    });
    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      if (!moved) togglePlayback();
    };
    studioCanvas.addEventListener('pointerup', endDrag);
    studioCanvas.addEventListener('pointercancel', endDrag);
  }

  // Timeline scrubbing
  const track = document.getElementById('timelineTrack');
  if (track) {
    const scrubFromClientX = (clientX) => {
      const rect = track.getBoundingClientRect();
      const ratio = clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1);
      seekTo(ratio * state.media.duration);
    };
    track.addEventListener('pointerdown', (e) => {
      isScrubbing = true;
      track.setPointerCapture(e.pointerId);
      scrubFromClientX(e.clientX);
    });
    track.addEventListener('pointermove', (e) => {
      if (isScrubbing) scrubFromClientX(e.clientX);
    });
    track.addEventListener('pointerup', () => { isScrubbing = false; });
    track.addEventListener('pointercancel', () => { isScrubbing = false; });
  }

  // Export panel controls
  document.querySelectorAll('[data-res]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.exportCfg.resolution = btn.dataset.res;
      document.querySelectorAll('[data-res]').forEach((b) => b.classList.toggle('active', b.dataset.res === state.exportCfg.resolution));
      refreshExportSpecsDOM();
    });
  });
  document.querySelectorAll('[data-fps]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.exportCfg.fps = Number(btn.dataset.fps);
      document.querySelectorAll('[data-fps]').forEach((b) => b.classList.toggle('active', Number(b.dataset.fps) === state.exportCfg.fps));
      refreshExportSpecsDOM();
    });
  });
  document.querySelectorAll('[data-fmt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.exportCfg.format = btn.dataset.fmt;
      document.querySelectorAll('[data-fmt]').forEach((b) => b.classList.toggle('active', b.dataset.fmt === state.exportCfg.format));
      refreshExportSpecsDOM();
    });
  });
  document.getElementById('rangeBitrate')?.addEventListener('input', (e) => {
    state.exportCfg.bitrateMbps = Number(e.target.value);
    const val = document.getElementById('valBitrate');
    if (val) val.textContent = `${state.exportCfg.bitrateMbps} Mbps`;
    refreshExportSpecsDOM();
  });
  document.getElementById('togExportAudio')?.addEventListener('click', (e) => {
    state.exportCfg.includeAudio = !state.exportCfg.includeAudio;
    e.currentTarget.classList.toggle('on', state.exportCfg.includeAudio);
  });
}

/* =========================================================================
   GLOBAL KEYBOARD SHORTCUTS
   ========================================================================= */
window.addEventListener('keydown', (e) => {
  if (state.view !== 'studio' || state.exportState.active) return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

  if (e.code === 'Space') {
    e.preventDefault();
    togglePlayback();
  } else if (e.code === 'ArrowLeft') {
    e.preventDefault();
    seekTo(state.playback.currentTime - 1);
  } else if (e.code === 'ArrowRight') {
    e.preventDefault();
    seekTo(state.playback.currentTime + 1);
  } else if (e.key.toLowerCase() === 's') {
    state.retention.safeZone = !state.retention.safeZone;
    document.getElementById('btnTopSafe')?.classList.toggle('active', state.retention.safeZone);
    if (state.activeTab === 'retention') renderInspectorBody();
  } else if (e.key.toLowerCase() === 'r') {
    seekTo(0);
  }
});

/* Boot */
renderLanding();
