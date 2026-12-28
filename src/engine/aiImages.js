/**
 * Pollinations.ai Free Real AI Image Generator + Zero-Taint Canvas Pipeline.
 *
 * Strategy:
 * 1. Fetches https://image.pollinations.ai/prompt/{encoded}?width={w}&height={h}&nologo=true&seed={seed}
 *    via CORS fetch -> Blob -> same-origin blob: URL so canvas NEVER taints on export.
 * 2. Retries cleanly on HTTP 429 (honoring Retry-After) or transient failures with backoff.
 * 3. Falls back to <img crossOrigin="anonymous"> if fetch fails, and finally to a unique
 *    style-matched procedural atmospheric illustration rendered locally so no scene is ever broken.
 */

import { AI_STYLES } from './styles.js';

export function getGenerationSize(aspect = '9:16') {
  return aspect === '16:9' ? { width: 1024, height: 576 } : { width: 576, height: 1024 };
}

export function buildPollinationsUrl(prompt, aspect = '9:16', seed = 42) {
  const { width, height } = getGenerationSize(aspect);
  const encoded = encodeURIComponent(String(prompt || 'dramatic cinematic scene').trim().slice(0, 420));
  return `https://image.pollinations.ai/prompt/${encoded}?width=${width}&height=${height}&nologo=true&seed=${seed}`;
}

function loadImageFromSrc(src, { crossOrigin = false, timeoutMs = 20000 } = {}) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (crossOrigin) img.crossOrigin = 'anonymous';
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      reject(new Error('Image decode timed out'));
    }, timeoutMs);

    img.onload = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      reject(new Error('Image decode failed'));
    };
    img.src = src;
  });
}

const wait = (ms, signal) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    if (signal) {
      signal.addEventListener('abort', () => {
        clearTimeout(t);
        reject(new DOMException('Aborted', 'AbortError'));
      }, { once: true });
    }
  });

/**
 * Fetch an AI scene image cleanly via Pollinations.ai with zero CORS canvas tainting.
 */
export async function generateSceneImage({ prompt, styleId, aspect = '9:16', seed = 42, signal = null, maxRetries = 2 }) {
  const style = AI_STYLES[styleId] || AI_STYLES.horror;
  const fullPrompt = `${String(prompt || 'atmospheric cinematic scene').trim()}, ${style.promptSuffix}`;
  const { width, height } = getGenerationSize(aspect);

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const attemptSeed = attempt === 0 ? seed : seed + attempt * 7919;
    const url = buildPollinationsUrl(fullPrompt, aspect, attemptSeed);

    const reqCtrl = new AbortController();
    const timeout = setTimeout(() => reqCtrl.abort(), 24000);
    const onOuterAbort = () => reqCtrl.abort();
    signal?.addEventListener('abort', onOuterAbort, { once: true });

    try {
      const resp = await fetch(url, { mode: 'cors', cache: 'no-store', referrerPolicy: 'no-referrer', signal: reqCtrl.signal });
      clearTimeout(timeout);
      signal?.removeEventListener('abort', onOuterAbort);

      if (resp.status === 429 || resp.status === 503) {
        const ra = Number(resp.headers.get('Retry-After')) || 3;
        if (attempt < maxRetries) {
          await wait(Math.min(8000, ra * 1000), signal);
          continue;
        }
        throw new Error(`Pollinations busy (${resp.status})`);
      }

      if (resp.status === 402 || resp.status === 403) {
        // Skip redundant retries when unauthenticated API requires a key or rejects origin
        const fb = createProceduralSceneArt({ styleId, width, height, seed: attemptSeed });
        return { ...fb, seed: attemptSeed, status: 'fallback', source: 'procedural', reason: `HTTP ${resp.status}` };
      }

      if (!resp.ok) {
        if (attempt < maxRetries) {
          await wait(1200 * (attempt + 1), signal);
          continue;
        }
        throw new Error(`HTTP ${resp.status}`);
      }

      const ct = resp.headers.get('content-type') || '';
      if (!ct.startsWith('image/')) {
        throw new Error('Unexpected non-image response');
      }

      const blob = await resp.blob();
      if (!blob || blob.size < 1024) throw new Error('Empty image payload');

      const blobUrl = URL.createObjectURL(blob);
      const imageEl = await loadImageFromSrc(blobUrl, { crossOrigin: false });
      return { imageUrl: blobUrl, imageEl, seed: attemptSeed, status: 'ready', source: 'pollinations' };
    } catch (err) {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', onOuterAbort);
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

      if (attempt === maxRetries) {
        const fb = createProceduralSceneArt({ styleId, width, height, seed: attemptSeed });
        return { ...fb, seed: attemptSeed, status: 'fallback', source: 'procedural' };
      }
      await wait(1100 * (attempt + 1), signal);
    }
  }

  const fb = createProceduralSceneArt({ styleId, width, height, seed });
  return { ...fb, seed, status: 'fallback', source: 'procedural' };
}

/**
 * Deterministic seeded PRNG for procedural atmospheric scene illustrations.
 */
function mulberry32(a) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Render a rich, unique, style-matched offscreen illustration as a same-origin blob: URL.
 * Guarantees crisp visuals and zero canvas tainting even offline or under strict rate limits.
 */
export function createProceduralSceneArt({ styleId = 'horror', width = 576, height = 1024, seed = 42 }) {
  const style = AI_STYLES[styleId] || AI_STYLES.horror;
  const rng = mulberry32(seed + 1337);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  // 1. Base sky/atmosphere gradient
  const grad = ctx.createLinearGradient(0, 0, width * 0.25, height);
  grad.addColorStop(0, style.palette[0]);
  grad.addColorStop(0.55, style.palette[1]);
  grad.addColorStop(1, style.palette[2]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // 2. Volumetric light orb / moon / sun
  const lx = width * (0.25 + rng() * 0.5);
  const ly = height * (0.2 + rng() * 0.28);
  const lr = Math.min(width, height) * (0.42 + rng() * 0.25);
  const orb = ctx.createRadialGradient(lx, ly, 0, lx, ly, lr);
  orb.addColorStop(0, style.glow);
  orb.addColorStop(0.45, style.glow.replace(/0\.\d+\)/, '0.1)'));
  orb.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = orb;
  ctx.fillRect(0, 0, width, height);

  // Crisp glowing disc for horror moon / anime sun / motivation spotlight
  if (['horror', 'anime', 'motivation'].includes(styleId)) {
    const dr = Math.min(width, height) * (styleId === 'horror' ? 0.1 : 0.14);
    ctx.save();
    ctx.globalAlpha = styleId === 'horror' ? 0.35 : 0.25;
    ctx.fillStyle = styleId === 'motivation' ? '#f59e0b' : styleId === 'anime' ? '#bae6fd' : '#e2e8f0';
    ctx.beginPath();
    ctx.arc(lx, ly, dr, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 3. Style-specific midground silhouettes
  if (styleId === 'cyberpunk') {
    // Distant neon skyscrapers
    ctx.save();
    const bCount = Math.floor(width / 36);
    for (let i = 0; i < bCount; i++) {
      const bw = 24 + rng() * 44;
      const bx = (i / bCount) * width - 10;
      const bh = height * (0.28 + rng() * 0.42);
      const by = height - bh;
      ctx.fillStyle = `rgba(6, 10, 16, ${0.72 + rng() * 0.25})`;
      ctx.fillRect(bx, by, bw, bh);
      // Glowing accent window stripes
      for (let wy = by + 18; wy < height - 24; wy += 22) {
        if (rng() > 0.55) {
          ctx.fillStyle = rng() > 0.45 ? 'rgba(16, 185, 129, 0.55)' : 'rgba(249, 115, 22, 0.5)';
          ctx.fillRect(bx + 4, wy, bw * (0.3 + rng() * 0.4), 3);
        }
      }
    }
    // Rain streaks
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.16)';
    ctx.lineWidth = 1.2;
    for (let r = 0; r < 65; r++) {
      const rx = rng() * width;
      const ry = rng() * height;
      const rlen = 25 + rng() * 45;
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 8, ry + rlen);
      ctx.stroke();
    }
    ctx.restore();
  } else {
    // Layered atmospheric ridge silhouettes & fog bands
    for (let layer = 0; layer < 3; layer++) {
      const baseY = height * (0.58 + layer * 0.11);
      ctx.beginPath();
      ctx.moveTo(0, height);
      const steps = 12;
      for (let s = 0; s <= steps; s++) {
        const px = (s / steps) * width;
        const py = baseY + (rng() - 0.5) * height * (0.12 - layer * 0.025);
        ctx.lineTo(px, py);
      }
      ctx.lineTo(width, height);
      ctx.closePath();
      ctx.fillStyle = layer === 0 ? 'rgba(8,10,15,0.45)' : layer === 1 ? 'rgba(6,8,12,0.68)' : 'rgba(4,5,8,0.88)';
      ctx.fill();
    }
    // Subtle vertical mist/trees for horror
    if (styleId === 'horror') {
      ctx.fillStyle = 'rgba(3,4,7,0.85)';
      for (let t = 0; t < 14; t++) {
        const tx = rng() * width;
        const tw = 6 + rng() * 14;
        ctx.fillRect(tx, height * (0.3 + rng() * 0.35), tw, height);
      }
    }
  }

  // 4. Atmospheric floating dust / ember / light motes
  for (let m = 0; m < 45; m++) {
    ctx.fillStyle = style.accent;
    ctx.globalAlpha = 0.08 + rng() * 0.24;
    ctx.beginPath();
    ctx.arc(rng() * width, rng() * height, 1 + rng() * (styleId === 'cartoon3d' ? 5 : 2.6), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // 5. Lower readability fog gradient
  const lowFog = ctx.createLinearGradient(0, height * 0.52, 0, height);
  lowFog.addColorStop(0, 'rgba(0,0,0,0)');
  lowFog.addColorStop(1, 'rgba(0,0,0,0.62)');
  ctx.fillStyle = lowFog;
  ctx.fillRect(0, 0, width, height);

  const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
  const img = new Image();
  img.src = dataUrl;
  return { imageUrl: dataUrl, imageEl: img };
}

/**
 * Generate images across multiple scenes with controlled concurrency (max 2 parallel)
 * and live progress callback so Pollinations never gets flooded.
 */
export async function generateAllSceneImages(scenes, { aspect = '9:16', onSceneUpdate, onProgress, signal = null }) {
  const targets = scenes.filter((s) => !s.isCustomImage);
  const total = targets.length;
  let completed = 0;

  const concurrency = 2;
  let cursor = 0;

  const worker = async () => {
    while (cursor < targets.length) {
      if (signal?.aborted) return;
      const sc = targets[cursor++];
      onSceneUpdate?.(sc.id, { imageStatus: 'loading' });

      try {
        const res = await generateSceneImage({
          prompt: sc.visualPrompt || sc.text,
          styleId: sc.styleId,
          aspect,
          seed: sc.seed,
          signal
        });
        onSceneUpdate?.(sc.id, {
          imageUrl: res.imageUrl,
          imageEl: res.imageEl,
          seed: res.seed,
          imageStatus: res.status
        });
      } catch (err) {
        if (err.name === 'AbortError') return;
        const { width, height } = getGenerationSize(aspect);
        const fb = createProceduralSceneArt({ styleId: sc.styleId, width, height, seed: sc.seed });
        onSceneUpdate?.(sc.id, {
          imageUrl: fb.imageUrl,
          imageEl: fb.imageEl,
          imageStatus: 'fallback'
        });
      }

      completed++;
      onProgress?.({ completed, total, percent: Math.round((completed / Math.max(1, total)) * 100) });
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, worker));
}
