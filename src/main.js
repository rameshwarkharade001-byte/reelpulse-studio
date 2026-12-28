import './styles/main.css';
import { icons } from './ui/icons.js';
import { AI_STYLES, CAPTION_STYLES, AMBIENT_TRACKS, SAMPLE_SCRIPTS } from './engine/styles.js';
import {
  splitScriptIntoScenes,
  recomputeSceneTimings,
  syncScenesToAudioDuration,
  getTotalDuration,
  getPlaybackSceneState,
  splitSceneAtHalf,
  exportScenesToSrt,
  makeSceneId,
  randomSeed,
  extractBaseVisualPrompt,
  formatTime
} from './engine/scenes.js';
import {
  generateSceneImage,
  generateAllSceneImages,
  createProceduralSceneArt,
  getGenerationSize
} from './engine/aiImages.js';
import { StudioAudioMixer, extractAudioPeaks } from './engine/ambientAudio.js';
import { renderVideoFrame } from './engine/renderer.js';
import {
  detectBestMimeType,
  getExportCapabilities,
  exportFullVideo,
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
  while (root.children.length >= 1) root.firstElementChild.remove();
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  const ic = type === 'ok' ? icons.check(14) : type === 'err' ? icons.warning(14) : icons.sparkles(14);
  el.innerHTML = `${ic}<span>${esc(msg)}</span>`;
  root.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.2s ease';
    setTimeout(() => el.remove(), 220);
  }, 2600);
}

/* =========================================================================
   APPLICATION STATE
   ========================================================================= */
const state = {
  view: 'landing', // 'landing' | 'studio'
  projectName: 'The Midnight Corridor',
  mode: 'script', // 'script' | 'voiceover'
  aspect: '9:16', // '9:16' | '16:9'
  styleId: 'horror',
  script: SAMPLE_SCRIPTS.horror.script,
  sentencesPerScene: 1,
  activeTab: 'script', // 'script' | 'scenes' | 'vfx' | 'captions'
  mobilePane: 'preview', // 'preview' | 'script' | 'scenes' | 'vfx' | 'captions' | 'export'

  scenes: [],

  voiceover: {
    url: null,
    name: '',
    duration: 0,
    volume: 1.0
  },

  audio: {
    ambientType: 'horror-drone',
    ambientVolume: 0.34,
    muted: false,
    previewingAmbient: false
  },

  vfx: {
    kenBurns: true,
    kenBurnsIntensity: 62,
    crossfadeSec: 0.55,
    cameraShake: 22,
    vignette: 70,
    filmGrainEnabled: true,
    filmGrainIntensity: 24,
    progressBar: 'bottom', // 'off' | 'top' | 'bottom' | 'both'
    progressColor: '#f97316'
  },

  captions: {
    enabled: true,
    mode: 'word', // 'word' | 'phrase'
    styleId: 'bold-pop',
    positionY: 70,
    fontScale: 100,
    uppercase: true,
    safeZone: false
  },

  gen: {
    active: false,
    completed: 0,
    total: 0,
    percent: 0
  },

  playback: {
    isPlaying: false,
    loop: true,
    currentTime: 0
  },

  exportCfg: {
    quality: '1080p', // '1080p' | '720p'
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

/* Runtime */
const audioMixer = new StudioAudioMixer();
let voiceoverEl = null;
let canvasEl = null;
let ctx = null;
let rafId = 0;
let lastWall = performance.now();
let lastActiveSceneId = null;
let genAbort = null;
let exportAbort = null;
let scrubbing = false;

function getExportDimensions() {
  if (state.aspect === '16:9') {
    return state.exportCfg.quality === '720p' ? { width: 1280, height: 720 } : { width: 1920, height: 1080 };
  }
  return state.exportCfg.quality === '720p' ? { width: 720, height: 1280 } : { width: 1080, height: 1920 };
}

function getPreviewDuration() {
  const sceneDur = getTotalDuration(state.scenes);
  if (state.mode === 'voiceover' && state.voiceover.duration > 0) return state.voiceover.duration;
  return Math.max(1, sceneDur);
}

/* =========================================================================
   SCENE & STYLE INITIALIZATION
   ========================================================================= */
function applyStyleDefaults(styleId, { applyToExistingScenes = false } = {}) {
  const st = AI_STYLES[styleId];
  if (!st) return;
  state.styleId = st.id;
  state.vfx.cameraShake = st.defaultShake;
  state.vfx.filmGrainIntensity = st.defaultGrain;
  state.vfx.vignette = st.defaultVignette;
  state.captions.styleId = st.defaultCaptionStyle;
  state.audio.ambientType = st.defaultAmbient;
  audioMixer.setAmbientType(st.defaultAmbient);
  if (applyToExistingScenes) {
    state.scenes = state.scenes.map((sc) => ({ ...sc, styleId: st.id }));
  }
}

function seedProceduralVisuals(scenes) {
  const { width, height } = getGenerationSize(state.aspect);
  return scenes.map((sc) => {
    if (sc.imageEl && sc.isCustomImage) return sc;
    const art = createProceduralSceneArt({ styleId: sc.styleId, width, height, seed: sc.seed });
    return { ...sc, imageUrl: art.imageUrl, imageEl: art.imageEl, imageStatus: 'idle' };
  });
}

function buildScenesFromScript({ generateAI = false } = {}) {
  const targetDur = state.mode === 'voiceover' && state.voiceover.duration > 0 ? state.voiceover.duration : 0;
  const fresh = splitScriptIntoScenes(state.script, {
    styleId: state.styleId,
    totalDuration: targetDur,
    sentencesPerScene: state.sentencesPerScene
  });
  if (!fresh.length) {
    showToast('Paste a script first to generate scenes.', 'err');
    return;
  }
  state.scenes = seedProceduralVisuals(fresh);
  state.playback.currentTime = 0;
  state.playback.isPlaying = false;
  if (voiceoverEl) voiceoverEl.pause();
  audioMixer.stopAmbient();

  renderTimeline();
  refreshExportSpecs();
  updateStageMetaDOM();

  if (generateAI) {
    runGenerateAllImages();
  } else {
    renderInspector();
  }
}

function loadSample(key, { autoGenerate = true } = {}) {
  const sample = SAMPLE_SCRIPTS[key] || SAMPLE_SCRIPTS.horror;
  if (genAbort) { genAbort.abort(); genAbort = null; }
  state.projectName = sample.title;
  state.script = sample.script;
  state.aspect = sample.aspect;
  state.captions.positionY = sample.aspect === '16:9' ? 81 : 70;
  applyStyleDefaults(sample.styleId);
  state.mode = 'script';
  state.activeTab = 'scenes';
  buildScenesFromScript({ generateAI: false });
  renderStudio();
  if (autoGenerate) {
    runGenerateAllImages();
  }
}

/* =========================================================================
   AI IMAGE GENERATION (POLLINATIONS.AI + ZERO-TAINT BLOB FETCH)
   ========================================================================= */
async function runGenerateAllImages() {
  if (!state.scenes.length) {
    buildScenesFromScript({ generateAI: false });
    if (!state.scenes.length) return;
  }
  if (genAbort) genAbort.abort();
  genAbort = new AbortController();

  state.gen = { active: true, completed: 0, total: state.scenes.filter((s) => !s.isCustomImage).length, percent: 0 };
  updateGenProgressDOM();

  try {
    await generateAllSceneImages(state.scenes, {
      aspect: state.aspect,
      signal: genAbort.signal,
      onSceneUpdate: (id, patch) => {
        const sc = state.scenes.find((x) => x.id === id);
        if (!sc) return;
        if (patch.imageUrl && sc.imageUrl && sc.imageUrl.startsWith('blob:') && patch.imageUrl !== sc.imageUrl) {
          URL.revokeObjectURL(sc.imageUrl);
        }
        Object.assign(sc, patch);
        updateSingleSceneCardDOM(sc);
        updateTimelineThumbDOM(sc);
        updateStageMetaDOM();
      },
      onProgress: ({ completed, total, percent }) => {
        state.gen = { active: true, completed, total, percent };
        updateGenProgressDOM();
      }
    });
    const fallbackCount = state.scenes.filter((s) => s.imageStatus === 'fallback').length;
    if (fallbackCount > 0) {
      showToast(`Scenes ready (${fallbackCount} used atmospheric fallback — click Regenerate to retry AI)`, 'info');
    } else {
      showToast(`Generated all ${state.scenes.length} AI scene visuals via Pollinations.ai`, 'ok');
    }
  } finally {
    state.gen.active = false;
    genAbort = null;
    updateGenProgressDOM();
    updateStageMetaDOM();
  }
}

async function regenerateSingleScene(sceneId) {
  const sc = state.scenes.find((x) => x.id === sceneId);
  if (!sc) return;
  sc.seed = randomSeed();
  sc.isCustomImage = false;
  sc.imageStatus = 'loading';
  updateSingleSceneCardDOM(sc);
  updateStageMetaDOM();

  try {
    const res = await generateSceneImage({
      prompt: sc.visualPrompt || sc.text,
      styleId: sc.styleId,
      aspect: state.aspect,
      seed: sc.seed
    });
    if (sc.imageUrl && sc.imageUrl.startsWith('blob:')) URL.revokeObjectURL(sc.imageUrl);
    sc.imageUrl = res.imageUrl;
    sc.imageEl = res.imageEl;
    sc.seed = res.seed;
    sc.imageStatus = res.status;
    showToast(res.status === 'ready' ? `Scene ${sc.index + 1} regenerated with AI` : `Scene ${sc.index + 1} used fallback art (retry later)`, res.status === 'ready' ? 'ok' : 'info');
  } catch {
    sc.imageStatus = 'fallback';
  }
  updateSingleSceneCardDOM(sc);
  updateTimelineThumbDOM(sc);
  updateStageMetaDOM();
}

function handleCustomSceneImage(sceneId, file) {
  if (!file || !file.type.startsWith('image/')) {
    showToast('Select a valid image (PNG, JPG, WebP).', 'err');
    return;
  }
  const sc = state.scenes.find((x) => x.id === sceneId);
  if (!sc) return;
  if (sc.imageUrl && sc.imageUrl.startsWith('blob:')) URL.revokeObjectURL(sc.imageUrl);
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    sc.imageUrl = url;
    sc.imageEl = img;
    sc.imageStatus = 'custom';
    sc.isCustomImage = true;
    updateSingleSceneCardDOM(sc);
    updateTimelineThumbDOM(sc);
    showToast(`Uploaded custom image for Scene ${sc.index + 1}`, 'ok');
  };
  img.src = url;
}

/* =========================================================================
   VOICEOVER UPLOAD
   ========================================================================= */
async function handleVoiceoverUpload(file) {
  if (!file || !file.type.startsWith('audio/')) {
    showToast('Please upload a valid MP3, WAV, M4A, or OGG audio file.', 'err');
    return;
  }
  if (state.voiceover.url) URL.revokeObjectURL(state.voiceover.url);
  const url = URL.createObjectURL(file);
  state.voiceover.url = url;
  state.voiceover.name = file.name;
  state.mode = 'voiceover';

  if (voiceoverEl) {
    voiceoverEl.pause();
    voiceoverEl.src = '';
  }
  const el = document.createElement('audio');
  el.src = url;
  el.crossOrigin = 'anonymous';
  el.preload = 'auto';
  el.addEventListener('loadedmetadata', () => {
    if (Number.isFinite(el.duration) && el.duration > 0) {
      state.voiceover.duration = Number(el.duration.toFixed(2));
      if (state.scenes.length) {
        state.scenes = syncScenesToAudioDuration(state.scenes, state.voiceover.duration);
        renderTimeline();
        refreshExportSpecs();
      }
      renderInspector();
    }
  });
  el.addEventListener('ended', () => {
    if (!state.exportState.active) {
      if (state.playback.loop) {
        el.currentTime = 0;
        el.play().catch(() => {});
      } else {
        state.playback.isPlaying = false;
        audioMixer.stopAmbient();
        updateTransportDOM();
      }
    }
  });
  voiceoverEl = el;

  const meta = await extractAudioPeaks(file, 64);
  if (meta?.duration) {
    state.voiceover.duration = Number(meta.duration.toFixed(2));
    if (state.scenes.length) {
      state.scenes = syncScenesToAudioDuration(state.scenes, state.voiceover.duration);
    }
  }
  showToast(`Voiceover loaded (${formatTime(state.voiceover.duration)}) — scenes synced`, 'ok');
  renderTimeline();
  refreshExportSpecs();
  renderInspector();
}

/* =========================================================================
   PLAYBACK LOOP
   ========================================================================= */
function togglePlay() {
  audioMixer.ensureContext();
  audioMixer.setAmbientType(state.audio.ambientType);
  audioMixer.setVolumes({
    voiceover: state.voiceover.volume,
    ambient: state.audio.ambientVolume,
    muted: state.audio.muted
  });
  if (voiceoverEl) audioMixer.connectVoiceover(voiceoverEl);

  const totalDur = getPreviewDuration();

  if (state.playback.isPlaying) {
    state.playback.isPlaying = false;
    if (voiceoverEl) voiceoverEl.pause();
    audioMixer.stopAmbient();
  } else {
    if (state.playback.currentTime >= totalDur - 0.1) {
      state.playback.currentTime = 0;
      if (voiceoverEl) voiceoverEl.currentTime = 0;
    }
    state.playback.isPlaying = true;
    state.audio.previewingAmbient = false;
    lastWall = performance.now();
    if (voiceoverEl && state.mode === 'voiceover') {
      voiceoverEl.currentTime = clamp(state.playback.currentTime, 0, Math.max(0, totalDur - 0.05));
      voiceoverEl.play().catch(() => {});
    }
    if (state.audio.ambientType !== 'none') audioMixer.startAmbient();
  }
  updateTransportDOM();
}

function seekTo(sec) {
  const totalDur = getPreviewDuration();
  state.playback.currentTime = clamp(Number(sec) || 0, 0, totalDur);
  if (voiceoverEl && state.mode === 'voiceover') {
    try { voiceoverEl.currentTime = Math.min(state.playback.currentTime, voiceoverEl.duration || totalDur); } catch {}
  }
  updatePlayheadDOM();
}

function jumpSceneDelta(delta) {
  if (!state.scenes.length) return;
  const ps = getPlaybackSceneState(state.scenes, state.playback.currentTime, state.vfx.crossfadeSec);
  const nextIdx = clamp((ps?.index ?? 0) + delta, 0, state.scenes.length - 1);
  seekTo(state.scenes[nextIdx].start + 0.05);
}

function startStudioLoop() {
  cancelAnimationFrame(rafId);
  lastWall = performance.now();

  const tick = (now) => {
    if (state.view !== 'studio') return;
    const dt = Math.min(0.1, (now - lastWall) / 1000);
    lastWall = now;

    if (!state.exportState.active) {
      const totalDur = getPreviewDuration();
      if (state.playback.isPlaying) {
        if (voiceoverEl && state.mode === 'voiceover' && !voiceoverEl.paused) {
          state.playback.currentTime = voiceoverEl.currentTime;
        } else {
          state.playback.currentTime += dt;
        }
        if (state.playback.currentTime >= totalDur) {
          if (state.playback.loop) {
            state.playback.currentTime = 0;
            if (voiceoverEl && state.mode === 'voiceover') voiceoverEl.currentTime = 0;
          } else {
            state.playback.currentTime = totalDur;
            state.playback.isPlaying = false;
            if (voiceoverEl) voiceoverEl.pause();
            audioMixer.stopAmbient();
            updateTransportDOM();
          }
        }
        updatePlayheadDOM();
      }

      if (ctx && canvasEl) {
        renderVideoFrame(ctx, canvasEl, state, {
          currentTime: state.playback.currentTime,
          totalDuration: totalDur,
          isExporting: false
        });
      }
    }

    rafId = requestAnimationFrame(tick);
  };
  rafId = requestAnimationFrame(tick);
}

/* =========================================================================
   SURGICAL DOM UPDATES
   ========================================================================= */
function updateTransportDOM() {
  const pb = document.getElementById('btnPlay');
  if (pb) pb.innerHTML = state.playback.isPlaying ? icons.pause(16) : icons.play(16);
  document.getElementById('btnLoop')?.classList.toggle('active', state.playback.loop);
  const mb = document.getElementById('btnMute');
  if (mb) mb.innerHTML = state.audio.muted ? icons.volumeOff(15) : icons.volume(15);
}

function updatePlayheadDOM() {
  const totalDur = getPreviewDuration();
  const tc = document.getElementById('timecode');
  if (tc) tc.innerHTML = `${formatTime(state.playback.currentTime)} <span>/ ${formatTime(totalDur)}</span>`;
  const pct = totalDur > 0 ? clamp((state.playback.currentTime / totalDur) * 100, 0, 100) : 0;
  const ph = document.getElementById('tlPlayhead');
  if (ph) ph.style.left = `${pct}%`;

  const ps = getPlaybackSceneState(state.scenes, state.playback.currentTime, state.vfx.crossfadeSec);
  const curId = ps?.scene?.id || null;
  if (curId !== lastActiveSceneId) {
    lastActiveSceneId = curId;
    document.querySelectorAll('.tl-scene-seg').forEach((el) => el.classList.toggle('active', el.dataset.sid === curId));
    document.querySelectorAll('.scene-card').forEach((el) => el.classList.toggle('active', el.dataset.sid === curId));
    updateStageMetaDOM();
  }
}

function updateStageMetaDOM() {
  const chip = document.getElementById('stageStatusChip');
  if (!chip) return;
  const ps = getPlaybackSceneState(state.scenes, state.playback.currentTime, state.vfx.crossfadeSec);
  if (!ps) {
    chip.textContent = 'No scenes yet';
    return;
  }
  const st = ps.scene.imageStatus;
  if (st === 'loading') {
    chip.innerHTML = `${icons.loader(12)} Generating Scene ${ps.index + 1}/${state.scenes.length}...`;
  } else {
    const label = st === 'ready' ? 'AI' : st === 'custom' ? 'Custom' : st === 'fallback' ? 'Fallback' : 'Preview';
    chip.textContent = `Scene ${ps.index + 1}/${state.scenes.length} · ${label}`;
  }
}

function updateGenProgressDOM() {
  const box = document.getElementById('genProgressBox');
  if (!box) return;
  if (!state.gen.active) {
    box.classList.add('hidden');
    return;
  }
  box.classList.remove('hidden');
  box.innerHTML = `
    <div class="row-between">
      <span style="font-size:0.75rem;font-weight:600;display:flex;align-items:center;gap:6px">${icons.loader(13)} Generating AI Scenes (${state.gen.completed}/${state.gen.total})</span>
      <span class="val-mono">${state.gen.percent}%</span>
    </div>
    <div class="gen-bar-track"><div class="gen-bar-fill" style="width:${state.gen.percent}%"></div></div>
    <button type="button" class="btn btn-ghost btn-sm" id="btnCancelGen" style="align-self:flex-end">Cancel</button>
  `;
  document.getElementById('btnCancelGen')?.addEventListener('click', () => {
    if (genAbort) genAbort.abort();
  });
}

function updateSingleSceneCardDOM(sc) {
  const card = document.querySelector(`.scene-card[data-sid="${sc.id}"]`);
  if (!card) return;
  const thumb = card.querySelector('.scene-thumb');
  if (thumb) {
    thumb.innerHTML = sc.imageStatus === 'loading'
      ? icons.loader(18)
      : sc.imageUrl
      ? `<img src="${sc.imageUrl}" alt="Scene ${sc.index + 1}" />`
      : icons.image(18);
  }
  const pill = card.querySelector('.scene-status-pill');
  if (pill) {
    const map = {
      ready: ['pill-emerald', 'AI Ready'],
      custom: ['pill-orange', 'Custom'],
      fallback: ['pill-amber', 'Fallback'],
      loading: ['pill-orange', 'Generating'],
      idle: ['', 'Pending']
    };
    const [cls, text] = map[sc.imageStatus] || ['', 'Idle'];
    pill.className = `pill scene-status-pill ${cls}`;
    pill.textContent = text;
  }
}

function updateTimelineThumbDOM(sc) {
  const seg = document.querySelector(`.tl-scene-seg[data-sid="${sc.id}"]`);
  if (!seg) return;
  let img = seg.querySelector('img');
  if (sc.imageUrl) {
    if (!img) {
      img = document.createElement('img');
      seg.prepend(img);
    }
    img.src = sc.imageUrl;
  }
}

function renderTimeline() {
  const track = document.getElementById('timelineTrack');
  if (!track) return;
  const totalDur = Math.max(0.1, getPreviewDuration());
  track.innerHTML =
    state.scenes
      .map((sc) => {
        const w = (sc.duration / totalDur) * 100;
        return `
          <div class="tl-scene-seg" data-sid="${sc.id}" data-seek="${sc.start}" style="width:${w.toFixed(2)}%" title="Scene ${sc.index + 1}: ${esc(sc.text)}">
            ${sc.imageUrl ? `<img src="${sc.imageUrl}" alt="" />` : ''}
            <span>S${sc.index + 1} · ${sc.duration.toFixed(1)}s</span>
          </div>
        `;
      })
      .join('') + `<div class="tl-playhead" id="tlPlayhead" style="left:0%"></div>`;

  updatePlayheadDOM();
}

function refreshExportSpecs() {
  const el = document.getElementById('exportSpecCard');
  if (!el) return;
  const dims = getExportDimensions();
  const totalDur = getPreviewDuration();
  const best = detectBestMimeType(state.exportCfg.format);
  const estMb = ((state.exportCfg.bitrateMbps * totalDur) / 8).toFixed(1);
  el.innerHTML = `
    <div class="spec-line"><span>Mode</span><strong>${state.mode === 'voiceover' ? 'Voiceover Sync' : 'Script-to-Video'}</strong></div>
    <div class="spec-line"><span>Aspect</span><strong>${state.aspect} (${dims.width}×${dims.height})</strong></div>
    <div class="spec-line"><span>Scenes</span><strong>${state.scenes.length} clips</strong></div>
    <div class="spec-line"><span>Duration</span><strong>${formatTime(totalDur)}</strong></div>
    <div class="spec-line"><span>Codec</span><strong>${esc(best.label)}</strong></div>
    <div class="spec-line"><span>Est. Size</span><strong>~${estMb} MB</strong></div>
  `;
  const pill = document.getElementById('topCodecPill');
  if (pill) pill.innerHTML = `<span class="dot"></span>${best.ext.toUpperCase()} Ready`;
}

function applyAspectFrame() {
  const frame = document.getElementById('canvasFrame');
  if (!frame || !canvasEl) return;
  if (state.aspect === '16:9') {
    frame.classList.remove('portrait');
    frame.classList.add('landscape');
    canvasEl.width = 1280;
    canvasEl.height = 720;
  } else {
    frame.classList.remove('landscape');
    frame.classList.add('portrait');
    canvasEl.width = 720;
    canvasEl.height = 1280;
  }
  document.querySelectorAll('[data-aspect]').forEach((b) => b.classList.toggle('active', b.dataset.aspect === state.aspect));
  refreshExportSpecs();
}

/* =========================================================================
   EXPORT MODAL & SRT
   ========================================================================= */
function downloadSrt() {
  if (!state.scenes.length) {
    showToast('No scenes to export.', 'err');
    return;
  }
  const blob = new Blob([exportScenesToSrt(state.scenes)], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${(state.projectName || 'reelpulse').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.srt`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
  showToast('Downloaded .SRT subtitles', 'ok');
}

async function startExport() {
  if (!canvasEl || !state.scenes.length || state.exportState.active) return;
  if (state.playback.isPlaying) togglePlay();
  audioMixer.stopAmbient();
  state.audio.previewingAmbient = false;

  if (state.exportState.resultUrl) {
    URL.revokeObjectURL(state.exportState.resultUrl);
    state.exportState.resultUrl = null;
  }

  const dims = getExportDimensions();
  const totalDur = getPreviewDuration();
  exportAbort = new AbortController();

  state.exportState = {
    active: true,
    phase: 'rendering',
    percent: 0,
    currentTime: 0,
    etaSec: totalDur,
    resultUrl: null,
    resultExt: 'webm',
    resultLabel: '',
    resultSize: 0,
    errorMsg: ''
  };
  renderExportModal();

  if (document.fonts?.ready) await document.fonts.ready.catch(() => {});

  try {
    audioMixer.setAmbientType(state.audio.ambientType);
    audioMixer.setVolumes({ voiceover: state.voiceover.volume, ambient: state.audio.ambientVolume, muted: false });

    const res = await exportFullVideo({
      canvas: canvasEl,
      voiceoverEl: state.mode === 'voiceover' ? voiceoverEl : null,
      audioMixer: state.exportCfg.includeAudio ? audioMixer : null,
      totalDuration: totalDur,
      width: dims.width,
      height: dims.height,
      fps: state.exportCfg.fps,
      bitrateMbps: state.exportCfg.bitrateMbps,
      preferredFormat: state.exportCfg.format,
      includeAudio: state.exportCfg.includeAudio,
      signal: exportAbort.signal,
      renderSingleFrame: (t) => {
        renderVideoFrame(ctx, canvasEl, state, {
          currentTime: t,
          totalDuration: totalDur,
          isExporting: true
        });
      },
      onProgress: ({ percent, currentTime, etaSec }) => {
        state.exportState.percent = percent;
        state.exportState.currentTime = currentTime;
        state.exportState.etaSec = etaSec;
        const pctEl = document.getElementById('expPct');
        if (pctEl) pctEl.textContent = `${percent}%`;
        const fill = document.getElementById('expFill');
        if (fill) fill.style.width = `${percent}%`;
        const arc = document.getElementById('expArc');
        if (arc) arc.style.strokeDashoffset = String(2 * Math.PI * 46 * (1 - percent / 100));
        const eta = document.getElementById('expEta');
        if (eta) eta.textContent = `${formatTime(currentTime)} / ${formatTime(totalDur)} · ~${Math.ceil(etaSec)}s remaining`;
      }
    });

    const url = URL.createObjectURL(res.blob);
    state.exportState = {
      active: false,
      phase: 'done',
      percent: 100,
      currentTime: totalDur,
      etaSec: 0,
      resultUrl: url,
      resultExt: res.ext,
      resultLabel: res.label,
      resultSize: res.sizeBytes,
      errorMsg: ''
    };
    renderExportModal();
    showToast(`Exported ${res.ext.toUpperCase()} (${formatFileSize(res.sizeBytes)})`, 'ok');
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
    state.exportState.errorMsg = err.message || 'Encoding failed.';
    renderExportModal();
  } finally {
    exportAbort = null;
    applyAspectFrame();
  }
}

function removeExportModal() {
  document.getElementById('exportModal')?.remove();
}

function renderExportModal() {
  removeExportModal();
  const es = state.exportState;
  if (es.phase === 'idle') return;

  const wrap = document.createElement('div');
  wrap.id = 'exportModal';
  wrap.className = 'modal-backdrop';

  if (es.phase === 'rendering') {
    const circ = 2 * Math.PI * 46;
    wrap.innerHTML = `
      <div class="modal-card" role="dialog" aria-modal="true">
        <div class="ring-wrap">
          <svg width="108" height="108" viewBox="0 0 108 108">
            <circle cx="54" cy="54" r="46" fill="none" stroke="rgba(255,255,255,0.1)" stroke-width="6"/>
            <circle id="expArc" cx="54" cy="54" r="46" fill="none" stroke="#f97316" stroke-width="6" stroke-linecap="round" stroke-dasharray="${circ}" stroke-dashoffset="${circ}"/>
          </svg>
          <span id="expPct" class="ring-pct">0%</span>
        </div>
        <div>
          <h3>Rendering Video Locally</h3>
          <p id="expEta">Encoding frames + audio mix...</p>
        </div>
        <div class="lin-prog"><div id="expFill" class="lin-prog-fill" style="width:0%"></div></div>
        <p style="font-size:0.73rem">Keep this tab visible during local MediaRecorder export. Zero server uploads.</p>
        <div class="modal-btns">
          <button type="button" class="btn btn-glass" id="btnCancelExp">${icons.x(14)} Cancel Export</button>
        </div>
      </div>
    `;
    document.body.appendChild(wrap);
    document.getElementById('btnCancelExp')?.addEventListener('click', () => exportAbort?.abort());
    return;
  }

  if (es.phase === 'done') {
    const slug = (state.projectName || 'reelpulse').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const dims = getExportDimensions();
    wrap.innerHTML = `
      <div class="modal-card" role="dialog" aria-modal="true">
        <div style="width:42px;height:42px;border-radius:50%;display:grid;place-items:center;background:var(--emerald-dim);color:var(--emerald);border:1px solid var(--emerald-bdr)">${icons.check(20)}</div>
        <div>
          <h3>Video Ready</h3>
          <p>${esc(es.resultLabel)} · ${dims.width}×${dims.height} · ${formatFileSize(es.resultSize)}</p>
        </div>
        <video class="export-vid" src="${es.resultUrl}" controls playsinline></video>
        <div class="modal-btns">
          <a class="btn btn-primary" href="${es.resultUrl}" download="${esc(slug)}.${es.resultExt}" style="text-decoration:none">${icons.download(15)} Download ${es.resultExt.toUpperCase()}</a>
          <button type="button" class="btn btn-glass" id="btnExpSrt">${icons.fileText(14)} Download .SRT Subtitles</button>
          <button type="button" class="btn btn-ghost" id="btnCloseExp">Back to Studio</button>
        </div>
      </div>
    `;
    document.body.appendChild(wrap);
    document.getElementById('btnExpSrt')?.addEventListener('click', downloadSrt);
    document.getElementById('btnCloseExp')?.addEventListener('click', () => { state.exportState.phase = 'idle'; removeExportModal(); });
    return;
  }

  wrap.innerHTML = `
    <div class="modal-card" role="dialog" aria-modal="true">
      <div style="width:42px;height:42px;border-radius:50%;display:grid;place-items:center;background:var(--danger-dim);color:var(--danger)">${icons.warning(20)}</div>
      <div><h3>Export Error</h3><p>${esc(es.errorMsg)}</p></div>
      <div class="modal-btns"><button type="button" class="btn btn-glass" id="btnCloseExp">Close</button></div>
    </div>
  `;
  document.body.appendChild(wrap);
  document.getElementById('btnCloseExp')?.addEventListener('click', () => { state.exportState.phase = 'idle'; removeExportModal(); });
}

/* =========================================================================
   INSPECTOR TABS
   ========================================================================= */
function renderScriptTab() {
  const wc = state.script.trim() ? state.script.trim().split(/\s+/).length : 0;
  const estSec = Math.max(0, Math.round(wc / 2.35 + 1));

  return `
    <div class="group">
      <span class="lbl">Generation Mode</span>
      <div class="seg">
        <button type="button" class="seg-btn ${state.mode === 'script' ? 'active' : ''}" data-mode="script">Script-to-Video</button>
        <button type="button" class="seg-btn ${state.mode === 'voiceover' ? 'active' : ''}" data-mode="voiceover">Voiceover-to-Video</button>
      </div>
      <div class="seg">
        <button type="button" class="seg-btn ${state.aspect === '9:16' ? 'active' : ''}" data-aspect="9:16">${icons.smartphone(12)} 9:16 Shorts</button>
        <button type="button" class="seg-btn ${state.aspect === '16:9' ? 'active' : ''}" data-aspect="16:9">${icons.monitor(12)} 16:9 YouTube</button>
      </div>
    </div>

    ${state.mode === 'voiceover' ? `
      <div class="group">
        <span class="lbl">Voiceover Audio Track</span>
        <label class="dropzone">
          <input type="file" id="inputVo" accept="audio/mpeg,audio/wav,audio/mp4,audio/ogg,audio/*" />
          <div class="dz-icon">${icons.mic(16)}</div>
          <div class="dz-meta">
            <strong>${state.voiceover.name ? esc(state.voiceover.name) : 'Upload MP3 / WAV / M4A'}</strong>
            <span>${state.voiceover.duration > 0 ? `Synced duration: ${formatTime(state.voiceover.duration)}` : 'Auto-syncs all scenes to audio length'}</span>
          </div>
        </label>
      </div>
    ` : ''}

    <div class="group">
      <div class="row-between">
        <span class="lbl">Script (Any Length)</span>
        <span class="val-mono">${wc} words · ~${estSec}s</span>
      </div>
      <div class="sample-chips">
        <button type="button" class="btn btn-glass btn-sm" data-sample="horror">Dark Horror</button>
        <button type="button" class="btn btn-glass btn-sm" data-sample="motivation">Motivation</button>
        <button type="button" class="btn btn-glass btn-sm" data-sample="cyberpunk">16:9 Sci-Fi</button>
      </div>
      <textarea class="textarea" id="scriptTextarea" placeholder="Paste a 30-second Reel hook or a multi-minute YouTube story script...">${esc(state.script)}</textarea>
      <div class="seg">
        <button type="button" class="seg-btn ${state.sentencesPerScene === 1 ? 'active' : ''}" data-sps="1">1 sentence / scene</button>
        <button type="button" class="seg-btn ${state.sentencesPerScene === 2 ? 'active' : ''}" data-sps="2">2 sentences / scene</button>
      </div>
    </div>

    <div class="group">
      <span class="lbl">AI Visual Style (Pollinations.ai)</span>
      <div class="ai-style-grid">
        ${Object.values(AI_STYLES).map((st) => `
          <button type="button" class="ai-style-btn ${state.styleId === st.id ? 'active' : ''}" data-aistyle="${st.id}">
            <div class="ai-style-bar" style="background:${st.swatch}"></div>
            <strong>${esc(st.name)}</strong>
          </button>
        `).join('')}
      </div>
    </div>

    <div class="group">
      <button type="button" class="btn btn-primary" id="btnSplitGenerate">${icons.wand(15)} Split &amp; Generate AI Scenes</button>
      <button type="button" class="btn btn-glass btn-sm" id="btnRegenAll">${icons.refresh(13)} Regenerate All Scene Images</button>
      <div id="genProgressBox" class="gen-progress-box ${state.gen.active ? '' : 'hidden'}"></div>
    </div>
  `;
}

function renderScenesTab() {
  const statusMap = {
    ready: ['pill-emerald', 'AI Ready'],
    custom: ['pill-orange', 'Custom'],
    fallback: ['pill-amber', 'Fallback'],
    loading: ['pill-orange', 'Generating'],
    idle: ['', 'Pending']
  };

  return `
    <div class="group">
      <div class="row-between">
        <span class="lbl">Storyboard (${state.scenes.length} Scenes)</span>
        <button type="button" class="btn btn-glass btn-sm" id="btnAddScene">${icons.plus(13)} Add</button>
      </div>
      <div id="genProgressBox" class="gen-progress-box ${state.gen.active ? '' : 'hidden'}"></div>
      <div class="scene-list">
        ${state.scenes.map((sc) => {
          const [cls, text] = statusMap[sc.imageStatus] || ['', 'Idle'];
          return `
            <div class="scene-card" data-sid="${sc.id}">
              <div class="scene-card-head">
                <div class="scene-thumb ${state.aspect === '16:9' ? 'wide' : ''}" data-jump="${sc.start}" title="Jump to Scene ${sc.index + 1}">
                  ${sc.imageStatus === 'loading' ? icons.loader(18) : sc.imageUrl ? `<img src="${sc.imageUrl}" alt="Scene ${sc.index + 1}" />` : icons.image(16)}
                </div>
                <div class="scene-head-meta">
                  <div class="scene-meta-top">
                    <button type="button" class="scene-num" data-jump="${sc.start}">Scene ${sc.index + 1} · ${sc.start.toFixed(1)}s–${sc.end.toFixed(1)}s</button>
                    <span class="pill scene-status-pill ${cls}">${text}</span>
                  </div>
                  <div class="scene-controls-row">
                    <input class="input" type="number" step="0.5" min="1" max="30" data-dur="${sc.id}" value="${sc.duration}" style="height:28px;padding:0 6px;font-family:var(--font-mono);font-size:0.74rem" title="Duration (seconds)" />
                    <select class="select" data-motion="${sc.id}" style="height:28px">
                      ${['zoom-in', 'zoom-out', 'pan-left', 'pan-right', 'pulse'].map((m) => `<option value="${m}" ${sc.motion === m ? 'selected' : ''}>${m}</option>`).join('')}
                    </select>
                  </div>
                </div>
              </div>
              <textarea class="textarea" data-stext="${sc.id}" style="min-height:46px;padding:6px 8px;font-size:0.77rem" placeholder="Scene narration text...">${esc(sc.text)}</textarea>
              <input class="input" type="text" data-sprompt="${sc.id}" value="${esc(sc.visualPrompt)}" style="height:30px;padding:0 8px;font-size:0.74rem" placeholder="AI image prompt..." />
              <div class="scene-actions">
                <button type="button" class="btn btn-glass btn-sm" style="height:26px;font-size:0.7rem" data-regen="${sc.id}">${icons.refresh(11)} Regenerate</button>
                <label class="scene-upload-lbl">${icons.upload(11)} Upload<input type="file" accept="image/*" data-upimg="${sc.id}" /></label>
                <button type="button" class="btn-icon" style="width:26px;height:26px" data-split="${sc.id}" title="Split scene">${icons.scissors(11)}</button>
                <button type="button" class="btn-icon btn-danger-ghost" style="width:26px;height:26px" data-del="${sc.id}" title="Delete scene">${icons.trash(11)}</button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

function renderVfxTab() {
  const v = state.vfx;
  return `
    <div class="group">
      <span class="lbl">Motion &amp; Transitions</span>
      <div class="switch-row">
        <div><strong>Ken Burns Motion</strong><span>Zoom &amp; pan per scene</span></div>
        <button type="button" class="switch ${v.kenBurns ? 'on' : ''}" id="togKb"></button>
      </div>
      <div class="slider-box">
        <div class="row-between"><span class="lbl">Motion Intensity</span><span class="val-mono" id="vKbInt">${v.kenBurnsIntensity}%</span></div>
        <input type="range" id="rKbInt" min="10" max="100" step="5" value="${v.kenBurnsIntensity}" />
      </div>
      <div class="slider-box">
        <div class="row-between"><span class="lbl">Scene Crossfade</span><span class="val-mono" id="vCf">${v.crossfadeSec.toFixed(2)}s</span></div>
        <input type="range" id="rCf" min="0" max="1.2" step="0.05" value="${v.crossfadeSec}" />
      </div>
      <div class="slider-box">
        <div class="row-between"><span class="lbl">Horror / Action Shake</span><span class="val-mono" id="vShake">${v.cameraShake}%</span></div>
        <input type="range" id="rShake" min="0" max="100" step="2" value="${v.cameraShake}" />
      </div>
    </div>

    <div class="group">
      <span class="lbl">Atmosphere &amp; Film Overlay</span>
      <div class="slider-box">
        <div class="row-between"><span class="lbl">Dark Vignette</span><span class="val-mono" id="vVig">${v.vignette}%</span></div>
        <input type="range" id="rVig" min="0" max="100" step="2" value="${v.vignette}" />
      </div>
      <div class="switch-row">
        <div><strong>Film Grain Overlay</strong><span>35mm subtle analog texture</span></div>
        <button type="button" class="switch ${v.filmGrainEnabled ? 'on' : ''}" id="togGrain"></button>
      </div>
      <div class="slider-box">
        <div class="row-between"><span class="lbl">Grain Strength</span><span class="val-mono" id="vGrain">${v.filmGrainIntensity}%</span></div>
        <input type="range" id="rGrain" min="0" max="70" step="2" value="${v.filmGrainIntensity}" />
      </div>
      <span class="lbl" style="margin-top:4px">Progress Bar</span>
      <div class="seg">
        ${['off', 'top', 'bottom', 'both'].map((p) => `<button type="button" class="seg-btn ${v.progressBar === p ? 'active' : ''}" data-pbar="${p}">${p}</button>`).join('')}
      </div>
    </div>

    <div class="group">
      <div class="row-between">
        <span class="lbl">Ambient Audio (Web Audio)</span>
        <button type="button" class="btn btn-glass btn-sm" style="height:25px;font-size:0.69rem" id="btnPrevAmb">${state.audio.previewingAmbient ? 'Stop' : 'Test'}</button>
      </div>
      <select class="select" id="selAmbient">
        ${AMBIENT_TRACKS.map((t) => `<option value="${t.id}" ${state.audio.ambientType === t.id ? 'selected' : ''}>${esc(t.name)} — ${esc(t.desc)}</option>`).join('')}
      </select>
      <div class="slider-box">
        <div class="row-between"><span class="lbl">Ambient Volume</span><span class="val-mono" id="vAmbVol">${Math.round(state.audio.ambientVolume * 100)}%</span></div>
        <input type="range" id="rAmbVol" min="0" max="1" step="0.02" value="${state.audio.ambientVolume}" />
      </div>
      <div class="slider-box">
        <div class="row-between"><span class="lbl">Voiceover Volume</span><span class="val-mono" id="vVoVol">${Math.round(state.voiceover.volume * 100)}%</span></div>
        <input type="range" id="rVoVol" min="0" max="1" step="0.02" value="${state.voiceover.volume}" />
      </div>
    </div>
  `;
}

function renderCaptionsTab() {
  const c = state.captions;
  return `
    <div class="group">
      <div class="switch-row">
        <div><strong>Kinetic Captions</strong><span>Synced directly to each scene</span></div>
        <button type="button" class="switch ${c.enabled ? 'on' : ''}" id="togCap"></button>
      </div>
      <span class="lbl">Display Rhythm</span>
      <div class="seg">
        <button type="button" class="seg-btn ${c.mode === 'word' ? 'active' : ''}" data-cmode="word">Word-by-Word</button>
        <button type="button" class="seg-btn ${c.mode === 'phrase' ? 'active' : ''}" data-cmode="phrase">Phrase</button>
      </div>
    </div>

    <div class="group">
      <span class="lbl">Caption Style</span>
      <div class="cap-style-grid">
        ${Object.values(CAPTION_STYLES).map((cs) => `
          <button type="button" class="cap-style-btn ${c.styleId === cs.id ? 'active' : ''}" data-cstyle="${cs.id}">
            <strong>${esc(cs.name)}</strong>
            <span style="font-size:0.68rem;color:var(--muted)">${cs.activeColor} accent</span>
          </button>
        `).join('')}
      </div>
    </div>

    <div class="group">
      <div class="slider-box">
        <div class="row-between"><span class="lbl">Vertical Position</span><span class="val-mono" id="vPosY">${c.positionY}%</span></div>
        <input type="range" id="rPosY" min="14" max="88" step="1" value="${c.positionY}" />
      </div>
      <div class="slider-box">
        <div class="row-between"><span class="lbl">Font Scale</span><span class="val-mono" id="vFscale">${c.fontScale}%</span></div>
        <input type="range" id="rFscale" min="60" max="140" step="2" value="${c.fontScale}" />
      </div>
      <div class="switch-row">
        <div><strong>Uppercase Text</strong><span>High-retention display styling</span></div>
        <button type="button" class="switch ${c.uppercase ? 'on' : ''}" id="togUpper"></button>
      </div>
      <div class="switch-row">
        <div><strong>Safe-Zone Overlay</strong><span>Preview-only platform margins</span></div>
        <button type="button" class="switch ${c.safeZone ? 'on' : ''}" id="togSafe"></button>
      </div>
    </div>
  `;
}

function renderInspector() {
  const el = document.getElementById('railScroll');
  if (!el) return;
  if (state.activeTab === 'script') el.innerHTML = renderScriptTab();
  else if (state.activeTab === 'scenes') el.innerHTML = renderScenesTab();
  else if (state.activeTab === 'vfx') el.innerHTML = renderVfxTab();
  else el.innerHTML = renderCaptionsTab();

  // Update Scenes count badge in tab
  const scLbl = document.getElementById('tabScenesLabel');
  if (scLbl) scLbl.textContent = `Scenes (${state.scenes.length})`;

  updateGenProgressDOM();
  bindInspectorEvents();
}

function bindInspectorEvents() {
  // Script tab
  document.querySelectorAll('[data-mode]').forEach((b) => {
    b.addEventListener('click', () => {
      state.mode = b.dataset.mode;
      document.querySelectorAll('[data-mode]').forEach((x) => x.classList.toggle('active', x.dataset.mode === state.mode));
      refreshExportSpecs();
      renderInspector();
    });
  });

  document.querySelectorAll('[data-aspect]').forEach((b) => {
    b.addEventListener('click', () => {
      state.aspect = b.dataset.aspect;
      state.captions.positionY = state.aspect === '16:9' ? 81 : 70;
      applyAspectFrame();
      renderInspector();
    });
  });

  document.getElementById('inputVo')?.addEventListener('change', (e) => handleVoiceoverUpload(e.target.files?.[0]));

  document.querySelectorAll('[data-sample]').forEach((b) => {
    b.addEventListener('click', () => loadSample(b.dataset.sample, { autoGenerate: true }));
  });

  document.getElementById('scriptTextarea')?.addEventListener('input', (e) => {
    state.script = e.target.value;
  });

  document.querySelectorAll('[data-sps]').forEach((b) => {
    b.addEventListener('click', () => {
      state.sentencesPerScene = Number(b.dataset.sps);
      renderInspector();
    });
  });

  document.querySelectorAll('[data-aistyle]').forEach((b) => {
    b.addEventListener('click', () => {
      applyStyleDefaults(b.dataset.aistyle, { applyToExistingScenes: true });
      showToast(`Style set to ${AI_STYLES[state.styleId].name}`, 'ok');
      renderInspector();
    });
  });

  document.getElementById('btnSplitGenerate')?.addEventListener('click', () => {
    state.activeTab = 'scenes';
    document.querySelectorAll('.rail-tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === 'scenes'));
    buildScenesFromScript({ generateAI: true });
    renderInspector();
  });

  document.getElementById('btnRegenAll')?.addEventListener('click', () => {
    state.scenes.forEach((s) => { if (!s.isCustomImage) s.seed = randomSeed(); });
    runGenerateAllImages();
  });

  // Scenes tab
  document.getElementById('btnAddScene')?.addEventListener('click', () => {
    const newScene = {
      id: makeSceneId(),
      index: state.scenes.length,
      text: 'A new dramatic moment unfolds across the frame.',
      visualPrompt: 'dramatic atmospheric cinematic wide shot',
      styleId: state.styleId,
      seed: randomSeed(),
      motion: 'zoom-in',
      duration: 4.0,
      start: 0,
      end: 0,
      imageUrl: null,
      imageStatus: 'idle',
      imageEl: null,
      isCustomImage: false
    };
    const [seeded] = seedProceduralVisuals([newScene]);
    state.scenes = recomputeSceneTimings([...state.scenes, seeded]);
    renderTimeline();
    refreshExportSpecs();
    renderInspector();
  });

  document.querySelectorAll('[data-jump]').forEach((b) => b.addEventListener('click', () => seekTo(Number(b.dataset.jump))));
  document.querySelectorAll('[data-regen]').forEach((b) => b.addEventListener('click', () => regenerateSingleScene(b.dataset.regen)));
  document.querySelectorAll('[data-upimg]').forEach((inp) => inp.addEventListener('change', (e) => handleCustomSceneImage(inp.dataset.upimg, e.target.files?.[0])));

  document.querySelectorAll('[data-split]').forEach((b) => {
    b.addEventListener('click', () => {
      const idx = state.scenes.findIndex((s) => s.id === b.dataset.split);
      if (idx === -1) return;
      const parts = seedProceduralVisuals(splitSceneAtHalf(state.scenes[idx]));
      state.scenes.splice(idx, 1, ...parts);
      state.scenes = recomputeSceneTimings(state.scenes);
      renderTimeline();
      refreshExportSpecs();
      renderInspector();
    });
  });

  document.querySelectorAll('[data-del]').forEach((b) => {
    b.addEventListener('click', () => {
      if (state.scenes.length <= 1) {
        showToast('At least one scene is required.', 'err');
        return;
      }
      state.scenes = recomputeSceneTimings(state.scenes.filter((s) => s.id !== b.dataset.del));
      renderTimeline();
      refreshExportSpecs();
      renderInspector();
    });
  });

  document.querySelectorAll('[data-stext]').forEach((ta) => {
    ta.addEventListener('input', () => {
      const sc = state.scenes.find((s) => s.id === ta.dataset.stext);
      if (!sc) return;
      sc.text = ta.value;
      state.scenes = recomputeSceneTimings(state.scenes);
    });
  });

  document.querySelectorAll('[data-sprompt]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const sc = state.scenes.find((s) => s.id === inp.dataset.sprompt);
      if (sc) sc.visualPrompt = inp.value;
    });
  });

  document.querySelectorAll('[data-dur]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const sc = state.scenes.find((s) => s.id === inp.dataset.dur);
      if (!sc) return;
      sc.duration = clamp(Number(inp.value) || 3, 1, 30);
      state.scenes = recomputeSceneTimings(state.scenes);
      renderTimeline();
      refreshExportSpecs();
    });
  });

  document.querySelectorAll('[data-motion]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const sc = state.scenes.find((s) => s.id === sel.dataset.motion);
      if (sc) sc.motion = sel.value;
    });
  });

  // VFX & Audio tab
  document.getElementById('togKb')?.addEventListener('click', () => { state.vfx.kenBurns = !state.vfx.kenBurns; renderInspector(); });
  document.getElementById('rKbInt')?.addEventListener('input', (e) => {
    state.vfx.kenBurnsIntensity = Number(e.target.value);
    document.getElementById('vKbInt').textContent = `${state.vfx.kenBurnsIntensity}%`;
  });
  document.getElementById('rCf')?.addEventListener('input', (e) => {
    state.vfx.crossfadeSec = Number(e.target.value);
    document.getElementById('vCf').textContent = `${state.vfx.crossfadeSec.toFixed(2)}s`;
  });
  document.getElementById('rShake')?.addEventListener('input', (e) => {
    state.vfx.cameraShake = Number(e.target.value);
    document.getElementById('vShake').textContent = `${state.vfx.cameraShake}%`;
  });
  document.getElementById('rVig')?.addEventListener('input', (e) => {
    state.vfx.vignette = Number(e.target.value);
    document.getElementById('vVig').textContent = `${state.vfx.vignette}%`;
  });
  document.getElementById('togGrain')?.addEventListener('click', () => { state.vfx.filmGrainEnabled = !state.vfx.filmGrainEnabled; renderInspector(); });
  document.getElementById('rGrain')?.addEventListener('input', (e) => {
    state.vfx.filmGrainIntensity = Number(e.target.value);
    document.getElementById('vGrain').textContent = `${state.vfx.filmGrainIntensity}%`;
  });
  document.querySelectorAll('[data-pbar]').forEach((b) => b.addEventListener('click', () => { state.vfx.progressBar = b.dataset.pbar; renderInspector(); }));

  document.getElementById('selAmbient')?.addEventListener('change', (e) => {
    state.audio.ambientType = e.target.value;
    audioMixer.setAmbientType(state.audio.ambientType);
  });
  document.getElementById('btnPrevAmb')?.addEventListener('click', () => {
    audioMixer.ensureContext();
    audioMixer.setAmbientType(state.audio.ambientType);
    audioMixer.setVolumes({ ambient: state.audio.ambientVolume, muted: false });
    if (state.audio.previewingAmbient) {
      audioMixer.stopAmbient();
      state.audio.previewingAmbient = false;
    } else {
      audioMixer.startAmbient();
      state.audio.previewingAmbient = true;
    }
    renderInspector();
  });
  document.getElementById('rAmbVol')?.addEventListener('input', (e) => {
    state.audio.ambientVolume = Number(e.target.value);
    audioMixer.setVolumes({ ambient: state.audio.ambientVolume });
    document.getElementById('vAmbVol').textContent = `${Math.round(state.audio.ambientVolume * 100)}%`;
  });
  document.getElementById('rVoVol')?.addEventListener('input', (e) => {
    state.voiceover.volume = Number(e.target.value);
    audioMixer.setVolumes({ voiceover: state.voiceover.volume });
    document.getElementById('vVoVol').textContent = `${Math.round(state.voiceover.volume * 100)}%`;
  });

  // Captions tab
  document.getElementById('togCap')?.addEventListener('click', () => { state.captions.enabled = !state.captions.enabled; renderInspector(); });
  document.querySelectorAll('[data-cmode]').forEach((b) => b.addEventListener('click', () => { state.captions.mode = b.dataset.cmode; renderInspector(); }));
  document.querySelectorAll('[data-cstyle]').forEach((b) => b.addEventListener('click', () => { state.captions.styleId = b.dataset.cstyle; renderInspector(); }));
  document.getElementById('rPosY')?.addEventListener('input', (e) => {
    state.captions.positionY = Number(e.target.value);
    document.getElementById('vPosY').textContent = `${state.captions.positionY}%`;
  });
  document.getElementById('rFscale')?.addEventListener('input', (e) => {
    state.captions.fontScale = Number(e.target.value);
    document.getElementById('vFscale').textContent = `${state.captions.fontScale}%`;
  });
  document.getElementById('togUpper')?.addEventListener('click', () => { state.captions.uppercase = !state.captions.uppercase; renderInspector(); });
  document.getElementById('togSafe')?.addEventListener('click', () => {
    state.captions.safeZone = !state.captions.safeZone;
    document.getElementById('btnTopSafe')?.classList.toggle('active', state.captions.safeZone);
    renderInspector();
  });
}

/* =========================================================================
   LANDING VIEW
   ========================================================================= */
function renderLanding() {
  state.view = 'landing';
  cancelAnimationFrame(rafId);
  audioMixer.stopAmbient();
  document.getElementById('app').innerHTML = `
    <div class="landing-shell">
      <header class="landing-nav">
        <a href="#top" class="brand-mark">
          <span class="brand-box">${icons.pulse(17)}</span>
          <span>ReelPulse</span>
          <span class="brand-tag">AI STUDIO</span>
        </a>
        <nav class="nav-links">
          <a href="#styles">AI Styles</a>
          <a href="#pipeline">Architecture</a>
          <button type="button" class="btn btn-primary btn-sm" id="navLaunch">Open Studio ${icons.arrowRight(13)}</button>
        </nav>
      </header>

      <main id="top">
        <section class="hero-wrap">
          <h1 class="hero-h1">Turn any script into a cinematic AI video.</h1>
          <p class="hero-lead">
            A 100% client-side AI Text-to-Video and Voiceover-to-Video studio. Generate real scene visuals via Pollinations.ai, mix procedural soundscapes, apply Ken Burns VFX and kinetic captions, and export HD video locally with zero paid APIs.
          </p>
          <div class="hero-cta-row">
            <button type="button" class="btn btn-primary btn-lg" id="heroHorror">${icons.play(15)} Try Dark Horror Demo</button>
            <button type="button" class="btn btn-glass btn-lg" id="heroCyber">${icons.monitor(15)} Try 16:9 Cyberpunk</button>
            <button type="button" class="btn btn-glass btn-lg" id="heroBlank">${icons.wand(15)} Start From Scratch</button>
          </div>
          <div class="hero-metrics">
            <div class="hero-metric"><strong>9:16 &amp; 16:9</strong><span>Shorts, Reels &amp; YouTube</span></div>
            <div class="hero-metric"><strong>6 AI Styles</strong><span>Free Pollinations.ai</span></div>
            <div class="hero-metric"><strong>Zero Keys</strong><span>100% Client-Side Render</span></div>
            <div class="hero-metric"><strong>MP4 / WebM</strong><span>MediaRecorder Export</span></div>
          </div>
        </section>

        <section class="land-section" id="styles">
          <div class="sec-head">
            <h2>Six one-click viral AI visual styles</h2>
            <p>Each preset enhances every scene prompt automatically and tunes matching motion, camera shake, film grain, and ambient audio.</p>
          </div>
          <div class="styles-grid">
            ${Object.values(AI_STYLES).map((st) => `
              <button type="button" class="style-showcase-card" data-open-style="${st.id}">
                <div class="style-swatch-box" style="background:${st.swatch}">
                  <span class="pill" style="background:rgba(0,0,0,0.55)">${st.id === 'horror' ? 'Shake + Drone' : st.id === 'cyberpunk' ? 'Neon + Pulse' : st.id === 'motivation' ? 'Gold + Grain' : 'Cinematic'}</span>
                </div>
                <h3>${esc(st.name)}</h3>
                <p>${esc(st.subtitle)}</p>
              </button>
            `).join('')}
          </div>
        </section>

        <section class="land-section" id="pipeline">
          <div class="arch-grid">
            <article class="arch-card">
              <div class="arch-icon">${icons.mic(16)}</div>
              <h3>Script &amp; Voiceover Sync</h3>
              <p>Paste a 30-second Reel or multi-minute YouTube script, or upload MP3/WAV voiceover audio to auto-distribute scenes evenly across the exact timeline.</p>
            </article>
            <article class="arch-card">
              <div class="arch-icon">${icons.sparkles(16)}</div>
              <h3>Zero-Taint AI Generation</h3>
              <p>Fetches unique scene images from Pollinations.ai into same-origin blobs with retry backoff and atmospheric procedural fallbacks so export never hits CORS errors.</p>
            </article>
            <article class="arch-card">
              <div class="arch-icon">${icons.sliders(16)}</div>
              <h3>Canvas VFX &amp; Web Audio</h3>
              <p>Real Ken Burns motion, crossfades, camera shake, vignette, film grain, kinetic captions, and procedural soundscapes mixed into a single downloadable video.</p>
            </article>
          </div>
        </section>
      </main>

      <footer class="land-footer">
        <span>ReelPulse AI Studio — Open-source browser video engine</span>
        <span>Zero backend · Zero watermarks · Deployable on Vercel free tier</span>
      </footer>
    </div>
  `;

  document.getElementById('navLaunch')?.addEventListener('click', () => loadSample('horror', { autoGenerate: false }));
  document.getElementById('heroHorror')?.addEventListener('click', () => loadSample('horror', { autoGenerate: true }));
  document.getElementById('heroCyber')?.addEventListener('click', () => loadSample('cyberpunk', { autoGenerate: true }));
  document.getElementById('heroBlank')?.addEventListener('click', () => {
    state.script = '';
    state.scenes = [];
    state.projectName = 'Untitled Video';
    state.activeTab = 'script';
    renderStudio();
  });
  document.querySelectorAll('[data-open-style]').forEach((card) => {
    card.addEventListener('click', () => {
      const id = card.dataset.openStyle;
      const sampleKey = id === 'cyberpunk' ? 'cyberpunk' : id === 'motivation' ? 'motivation' : 'horror';
      loadSample(sampleKey, { autoGenerate: false });
      applyStyleDefaults(id, { applyToExistingScenes: true });
      state.scenes = seedProceduralVisuals(state.scenes);
      state.activeTab = 'script';
      renderStudio();
      runGenerateAllImages();
    });
  });
}

/* =========================================================================
   STUDIO VIEW
   ========================================================================= */
function renderStudio() {
  state.view = 'studio';
  const best = detectBestMimeType(state.exportCfg.format);
  const cap = getExportCapabilities();

  document.getElementById('app').innerHTML = `
    <div class="studio-shell" id="studioShell" data-mpane="${state.mobilePane}">
      <header class="studio-topbar">
        <div class="top-left">
          <button type="button" class="btn-icon" id="btnHome" title="Back to Landing">${icons.arrowLeft(15)}</button>
          <span class="brand-mark" style="font-size:0.92rem">
            <span class="brand-box" style="width:28px;height:28px;border-radius:7px">${icons.pulse(15)}</span>
            <span>ReelPulse</span>
          </span>
          <input type="text" class="project-title" id="projTitle" value="${esc(state.projectName)}" aria-label="Project title" />
        </div>

        <div class="top-center">
          <div class="aspect-switch">
            <button type="button" class="aspect-btn ${state.aspect === '9:16' ? 'active' : ''}" data-aspect="9:16">${icons.smartphone(13)} 9:16</button>
            <button type="button" class="aspect-btn ${state.aspect === '16:9' ? 'active' : ''}" data-aspect="16:9">${icons.monitor(13)} 16:9</button>
          </div>
        </div>

        <div class="top-right">
          <button type="button" class="btn-icon ${state.captions.safeZone ? 'active' : ''}" id="btnTopSafe" title="Toggle Safe Zone (S)">${icons.shield(15)}</button>
          <span class="pill pill-emerald" id="topCodecPill"><span class="dot"></span>${best.ext.toUpperCase()} Ready</span>
          <button type="button" class="btn btn-primary btn-sm" id="btnTopExport">${icons.download(13)} Export Video</button>
        </div>
      </header>

      <div class="studio-body">
        <aside class="left-rail">
          <nav class="rail-tabs">
            <button type="button" class="rail-tab ${state.activeTab === 'script' ? 'active' : ''}" data-tab="script">${icons.wand(15)}<span>Script</span></button>
            <button type="button" class="rail-tab ${state.activeTab === 'scenes' ? 'active' : ''}" data-tab="scenes">${icons.layers(15)}<span id="tabScenesLabel">Scenes (${state.scenes.length})</span></button>
            <button type="button" class="rail-tab ${state.activeTab === 'vfx' ? 'active' : ''}" data-tab="vfx">${icons.sliders(15)}<span>VFX/Audio</span></button>
            <button type="button" class="rail-tab ${state.activeTab === 'captions' ? 'active' : ''}" data-tab="captions">${icons.captions(15)}<span>Captions</span></button>
          </nav>
          <div class="rail-scroll" id="railScroll"></div>
        </aside>

        <main class="stage-col">
          <div class="canvas-viewport">
            <div class="canvas-frame ${state.aspect === '16:9' ? 'landscape' : 'portrait'}" id="canvasFrame">
              <canvas id="previewCanvas" width="${state.aspect === '16:9' ? 1280 : 720}" height="${state.aspect === '16:9' ? 720 : 1280}"></canvas>
              <div class="stage-status-chip" id="stageStatusChip">Ready</div>
            </div>
          </div>

          <div class="transport">
            <div class="tr-group">
              <button type="button" class="btn-icon" id="btnRestart" title="Restart">${icons.skipBack(13)}</button>
              <button type="button" class="btn-icon" id="btnPrevSc" title="Prev scene ([)">${icons.prev(14)}</button>
              <button type="button" class="play-btn" id="btnPlay" aria-label="Play">${state.playback.isPlaying ? icons.pause(16) : icons.play(16)}</button>
              <button type="button" class="btn-icon" id="btnNextSc" title="Next scene (])">${icons.next(14)}</button>
              <button type="button" class="btn-icon ${state.playback.loop ? 'active' : ''}" id="btnLoop" title="Loop">${icons.loop(14)}</button>
              <div class="timecode" id="timecode">00:00.0 <span>/ ${formatTime(getPreviewDuration())}</span></div>
            </div>
            <div class="tr-group">
              <button type="button" class="btn-icon" id="btnMute" title="Mute">${state.audio.muted ? icons.volumeOff(15) : icons.volume(15)}</button>
              <button type="button" class="btn-icon" id="btnFullscreen" title="Fullscreen">${icons.maximize(14)}</button>
            </div>
          </div>

          <div class="timeline-dock">
            <div class="timeline-track" id="timelineTrack"></div>
          </div>
        </main>

        <aside class="right-rail">
          <div>
            <h3>Render &amp; Export</h3>
            <p class="sub">Local HD Canvas + Web Audio + MediaRecorder.</p>
          </div>

          <div class="group">
            <span class="lbl">Quality</span>
            <div class="seg">
              <button type="button" class="seg-btn ${state.exportCfg.quality === '1080p' ? 'active' : ''}" data-qual="1080p">1080p HD</button>
              <button type="button" class="seg-btn ${state.exportCfg.quality === '720p' ? 'active' : ''}" data-qual="720p">720p Fast</button>
            </div>
          </div>

          <div class="group">
            <span class="lbl">Frame Rate</span>
            <div class="seg">
              <button type="button" class="seg-btn ${state.exportCfg.fps === 30 ? 'active' : ''}" data-fps="30">30 fps</button>
              <button type="button" class="seg-btn ${state.exportCfg.fps === 60 ? 'active' : ''}" data-fps="60">60 fps</button>
            </div>
          </div>

          <div class="group">
            <span class="lbl">Container Format</span>
            <div class="seg">
              <button type="button" class="seg-btn ${state.exportCfg.format === 'auto' ? 'active' : ''}" data-fmt="auto">Auto</button>
              <button type="button" class="seg-btn ${state.exportCfg.format === 'mp4' ? 'active' : ''}" data-fmt="mp4">MP4</button>
              <button type="button" class="seg-btn ${state.exportCfg.format === 'webm' ? 'active' : ''}" data-fmt="webm">WebM</button>
            </div>
            <div class="slider-box">
              <div class="row-between"><span class="lbl">Bitrate</span><span class="val-mono" id="vBr">${state.exportCfg.bitrateMbps} Mbps</span></div>
              <input type="range" id="rBr" min="4" max="14" step="1" value="${state.exportCfg.bitrateMbps}" />
            </div>
            <div class="switch-row">
              <div><strong>Include Audio Mix</strong><span>Voiceover + Ambient</span></div>
              <button type="button" class="switch ${state.exportCfg.includeAudio ? 'on' : ''}" id="togExpAud"></button>
            </div>
          </div>

          <div class="spec-card" id="exportSpecCard"></div>

          <div style="display:flex;flex-direction:column;gap:7px">
            <button type="button" class="btn btn-primary" id="btnRailExport" style="width:100%">${icons.download(15)} Render &amp; Download</button>
            <button type="button" class="btn btn-glass btn-sm" id="btnRailSrt" style="width:100%">${icons.fileText(13)} Export .SRT Subtitles</button>
          </div>

          <div class="info-note">
            ${icons.shield(14)}
            <span>${cap.mp4Native ? 'Native MP4 (H.264) supported. Blob-fetched AI images prevent CORS taint.' : 'Exports WebM (VP9/VP8). Blob-fetched AI images prevent CORS taint.'}</span>
          </div>

          <div class="group">
            <span class="lbl">Shortcuts</span>
            <div class="shortcuts">
              <div class="sc-row"><span>Play / Pause</span><kbd>Space</kbd></div>
              <div class="sc-row"><span>Prev / Next Scene</span><kbd>[ / ]</kbd></div>
              <div class="sc-row"><span>Seek ±2s</span><kbd>← / →</kbd></div>
              <div class="sc-row"><span>Safe Zone</span><kbd>S</kbd></div>
            </div>
          </div>
        </aside>
      </div>

      <nav class="mobile-nav">
        <button type="button" class="mob-btn ${state.mobilePane === 'preview' ? 'active' : ''}" data-mp="preview">${icons.eye(15)}<span>Preview</span></button>
        <button type="button" class="mob-btn ${state.mobilePane === 'script' ? 'active' : ''}" data-mp="script">${icons.wand(15)}<span>Script</span></button>
        <button type="button" class="mob-btn ${state.mobilePane === 'scenes' ? 'active' : ''}" data-mp="scenes">${icons.layers(15)}<span>Scenes</span></button>
        <button type="button" class="mob-btn ${state.mobilePane === 'vfx' ? 'active' : ''}" data-mp="vfx">${icons.sliders(15)}<span>VFX</span></button>
        <button type="button" class="mob-btn ${state.mobilePane === 'captions' ? 'active' : ''}" data-mp="captions">${icons.captions(15)}<span>Text</span></button>
        <button type="button" class="mob-btn ${state.mobilePane === 'export' ? 'active' : ''}" data-mp="export">${icons.download(15)}<span>Export</span></button>
      </nav>
    </div>
  `;

  canvasEl = document.getElementById('previewCanvas');
  ctx = canvasEl ? canvasEl.getContext('2d') : null;

  renderInspector();
  renderTimeline();
  refreshExportSpecs();
  updateStageMetaDOM();
  bindStudioEvents();
  startStudioLoop();
}

function bindStudioEvents() {
  document.getElementById('btnHome')?.addEventListener('click', () => {
    if (state.playback.isPlaying) togglePlay();
    renderLanding();
  });
  document.getElementById('projTitle')?.addEventListener('input', (e) => { state.projectName = e.target.value; });
  document.getElementById('btnTopSafe')?.addEventListener('click', () => {
    state.captions.safeZone = !state.captions.safeZone;
    document.getElementById('btnTopSafe')?.classList.toggle('active', state.captions.safeZone);
    if (state.activeTab === 'captions') renderInspector();
  });
  document.getElementById('btnTopExport')?.addEventListener('click', startExport);
  document.getElementById('btnRailExport')?.addEventListener('click', startExport);
  document.getElementById('btnRailSrt')?.addEventListener('click', downloadSrt);

  document.querySelectorAll('.top-center [data-aspect]').forEach((b) => {
    b.addEventListener('click', () => {
      state.aspect = b.dataset.aspect;
      state.captions.positionY = state.aspect === '16:9' ? 81 : 70;
      applyAspectFrame();
      if (state.activeTab === 'script' || state.activeTab === 'scenes' || state.activeTab === 'captions') renderInspector();
    });
  });

  document.querySelectorAll('.rail-tab').forEach((b) => {
    b.addEventListener('click', () => {
      state.activeTab = b.dataset.tab;
      document.querySelectorAll('.rail-tab').forEach((x) => x.classList.toggle('active', x.dataset.tab === state.activeTab));
      renderInspector();
    });
  });

  document.querySelectorAll('.mob-btn').forEach((b) => {
    b.addEventListener('click', () => {
      const mp = b.dataset.mp;
      state.mobilePane = mp;
      document.getElementById('studioShell').dataset.mpane = mp;
      document.querySelectorAll('.mob-btn').forEach((x) => x.classList.toggle('active', x.dataset.mp === mp));
      if (['script', 'scenes', 'vfx', 'captions'].includes(mp)) {
        state.activeTab = mp;
        document.querySelectorAll('.rail-tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === mp));
        renderInspector();
      }
    });
  });

  document.getElementById('btnPlay')?.addEventListener('click', togglePlay);
  document.getElementById('btnRestart')?.addEventListener('click', () => seekTo(0));
  document.getElementById('btnPrevSc')?.addEventListener('click', () => jumpSceneDelta(-1));
  document.getElementById('btnNextSc')?.addEventListener('click', () => jumpSceneDelta(1));
  document.getElementById('btnLoop')?.addEventListener('click', () => { state.playback.loop = !state.playback.loop; updateTransportDOM(); });
  document.getElementById('btnMute')?.addEventListener('click', () => {
    state.audio.muted = !state.audio.muted;
    audioMixer.setVolumes({ muted: state.audio.muted });
    updateTransportDOM();
  });
  document.getElementById('btnFullscreen')?.addEventListener('click', () => {
    const f = document.getElementById('canvasFrame');
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else f?.requestFullscreen?.().catch(() => {});
  });
  canvasEl?.addEventListener('click', togglePlay);

  const track = document.getElementById('timelineTrack');
  if (track) {
    const scrub = (cx) => {
      const r = track.getBoundingClientRect();
      seekTo(clamp((cx - r.left) / Math.max(1, r.width), 0, 1) * getPreviewDuration());
    };
    track.addEventListener('pointerdown', (e) => { scrubbing = true; track.setPointerCapture(e.pointerId); scrub(e.clientX); });
    track.addEventListener('pointermove', (e) => { if (scrubbing) scrub(e.clientX); });
    track.addEventListener('pointerup', () => { scrubbing = false; });
    track.addEventListener('pointercancel', () => { scrubbing = false; });
  }

  document.querySelectorAll('[data-qual]').forEach((b) => {
    b.addEventListener('click', () => {
      state.exportCfg.quality = b.dataset.qual;
      document.querySelectorAll('[data-qual]').forEach((x) => x.classList.toggle('active', x.dataset.qual === state.exportCfg.quality));
      refreshExportSpecs();
    });
  });
  document.querySelectorAll('[data-fps]').forEach((b) => {
    b.addEventListener('click', () => {
      state.exportCfg.fps = Number(b.dataset.fps);
      document.querySelectorAll('[data-fps]').forEach((x) => x.classList.toggle('active', Number(x.dataset.fps) === state.exportCfg.fps));
      refreshExportSpecs();
    });
  });
  document.querySelectorAll('[data-fmt]').forEach((b) => {
    b.addEventListener('click', () => {
      state.exportCfg.format = b.dataset.fmt;
      document.querySelectorAll('[data-fmt]').forEach((x) => x.classList.toggle('active', x.dataset.fmt === state.exportCfg.format));
      refreshExportSpecs();
    });
  });
  document.getElementById('rBr')?.addEventListener('input', (e) => {
    state.exportCfg.bitrateMbps = Number(e.target.value);
    document.getElementById('vBr').textContent = `${state.exportCfg.bitrateMbps} Mbps`;
    refreshExportSpecs();
  });
  document.getElementById('togExpAud')?.addEventListener('click', (e) => {
    state.exportCfg.includeAudio = !state.exportCfg.includeAudio;
    e.currentTarget.classList.toggle('on', state.exportCfg.includeAudio);
  });
}

window.addEventListener('keydown', (e) => {
  if (state.view !== 'studio' || state.exportState.active) return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
  else if (e.code === 'ArrowLeft') { e.preventDefault(); seekTo(state.playback.currentTime - 2); }
  else if (e.code === 'ArrowRight') { e.preventDefault(); seekTo(state.playback.currentTime + 2); }
  else if (e.key === '[') jumpSceneDelta(-1);
  else if (e.key === ']') jumpSceneDelta(1);
  else if (e.key.toLowerCase() === 's') {
    state.captions.safeZone = !state.captions.safeZone;
    document.getElementById('btnTopSafe')?.classList.toggle('active', state.captions.safeZone);
    if (state.activeTab === 'captions') renderInspector();
  }
});

renderLanding();
