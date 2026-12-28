/**
 * Multi-Scene HTML5 Canvas Renderer (Supports 9:16 Portrait 1080x1920 & 16:9 Landscape 1920x1080).
 * Renders:
 * - Ken Burns zoom-in / zoom-out / pan-left / pan-right / pulse per scene
 * - Smooth crossfade transitions between consecutive scenes
 * - Subtle Horror/Action camera shake (guaranteed edge-safe zoom margin)
 * - Style atmosphere color wash, dark cinematic vignette, and fast animated tiled film grain
 * - Optional sharp progress bar
 * - Kinetic word-by-word OR phrase-by-phrase animated captions
 * - Preview-only Safe-Zone overlay guides (strictly skipped on export)
 */

import { AI_STYLES, CAPTION_STYLES } from './styles.js';
import { getPlaybackSceneState, getActiveCaptionForScene } from './scenes.js';

let grainCanvas = null;
function getGrainTile() {
  if (grainCanvas) return grainCanvas;
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 160;
  const gctx = c.getContext('2d');
  const img = gctx.createImageData(160, 160);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = Math.floor(Math.random() * 255);
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
    d[i + 3] = 28;
  }
  gctx.putImageData(img, 0, 0);
  grainCanvas = c;
  return c;
}

function easeOutBack(x) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

function roundRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

/**
 * Compute smooth cover-fit image transform with Ken Burns motion and subtle camera shake.
 */
function drawSceneBackground(ctx, scene, W, H, progress, globalTime, vfx, alpha = 1) {
  if (alpha <= 0.005) return;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));

  const style = AI_STYLES[scene.styleId] || AI_STYLES.horror;
  const kbOn = vfx.kenBurns !== false;
  const kbInt = (vfx.kenBurnsIntensity ?? 60) / 100;
  const shakeInt = (vfx.cameraShake ?? 0) / 100;

  let scale = 1.02 + shakeInt * 0.06; // subtle edge margin for shake
  let tx = 0;
  let ty = 0;

  if (kbOn) {
    const p = Math.max(0, Math.min(1, progress));
    // Smooth ease-in-out
    const ep = p * p * (3 - 2 * p);
    const maxZ = 0.07 + kbInt * 0.14;
    const motion = scene.motion || 'zoom-in';

    if (motion === 'zoom-out') {
      scale += maxZ * (1 - ep);
    } else if (motion === 'pan-left') {
      scale += maxZ * 0.85;
      tx = W * (0.032 * kbInt) * (1 - 2 * ep);
    } else if (motion === 'pan-right') {
      scale += maxZ * 0.85;
      tx = W * (0.032 * kbInt) * (2 * ep - 1);
    } else if (motion === 'pulse') {
      scale += maxZ * 0.55 + Math.sin(globalTime * 1.15) * maxZ * 0.35;
      ty = Math.cos(globalTime * 0.55) * H * 0.01 * kbInt;
    } else {
      scale += maxZ * ep;
      ty = -H * 0.012 * ep * kbInt;
    }
  }

  // Subtle Horror / Action dual-harmonic camera shake
  if (shakeInt > 0.01) {
    const sx = (Math.sin(globalTime * 21.3) * 0.6 + Math.sin(globalTime * 47.7) * 0.4) * W * 0.012 * shakeInt;
    const sy = (Math.cos(globalTime * 18.9) * 0.6 + Math.cos(globalTime * 39.2) * 0.4) * H * 0.012 * shakeInt;
    tx += sx;
    ty += sy;
  }

  const img = scene.imageEl;
  if (img && img.complete && img.naturalWidth > 0) {
    ctx.save();
    ctx.translate(W / 2 + tx, H / 2 + ty);
    ctx.scale(scale, scale);
    const coverScale = Math.max(W / img.naturalWidth, H / img.naturalHeight);
    const dw = img.naturalWidth * coverScale;
    const dh = img.naturalHeight * coverScale;
    ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
    ctx.restore();
  } else {
    // Rich style-matched ambient canvas while AI image loads
    const g = ctx.createLinearGradient(0, 0, W * 0.3, H);
    g.addColorStop(0, style.palette[0]);
    g.addColorStop(0.55, style.palette[1]);
    g.addColorStop(1, style.palette[2]);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    const orbX = W * (0.5 + Math.sin(globalTime * 0.5 + scene.index) * 0.16);
    const orbY = H * (0.38 + Math.cos(globalTime * 0.4 + scene.index) * 0.08);
    const orbR = Math.min(W, H) * 0.65;
    const rad = ctx.createRadialGradient(orbX, orbY, 0, orbX, orbY, orbR);
    rad.addColorStop(0, style.glow);
    rad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, W, H);
  }

  // Subtle style atmosphere color grade tint
  if (style.tint) {
    ctx.fillStyle = style.tint;
    ctx.fillRect(0, 0, W, H);
  }

  ctx.restore();
}

function drawVignette(ctx, W, H, strengthPct = 55) {
  const s = Math.max(0, Math.min(1, strengthPct / 100));
  if (s <= 0.02) return;
  const rInner = Math.min(W, H) * 0.24;
  const rOuter = Math.hypot(W, H) * 0.58;
  const grad = ctx.createRadialGradient(W / 2, H * 0.46, rInner, W / 2, H / 2, rOuter);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, `rgba(0,0,0,${(0.84 * s).toFixed(3)})`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Subtle bottom readability scrim for captions
  const scrim = ctx.createLinearGradient(0, H * 0.55, 0, H);
  scrim.addColorStop(0, 'rgba(0,0,0,0)');
  scrim.addColorStop(1, `rgba(0,0,0,${(0.45 * s).toFixed(3)})`);
  ctx.fillStyle = scrim;
  ctx.fillRect(0, 0, W, H);
}

function drawFilmGrain(ctx, W, H, intensityPct = 18, globalTime = 0) {
  const amt = Math.max(0, Math.min(1, intensityPct / 100));
  if (amt <= 0.02) return;
  const tile = getGrainTile();
  const ox = Math.floor((globalTime * 420) % 160);
  const oy = Math.floor((globalTime * 310) % 160);
  ctx.save();
  ctx.globalAlpha = amt * 0.85;
  for (let y = -oy; y < H; y += 160) {
    for (let x = -ox; x < W; x += 160) {
      ctx.drawImage(tile, x, y);
    }
  }
  ctx.restore();
}

function drawProgressBar(ctx, W, H, s, progress, pos = 'bottom', accent = '#f97316') {
  if (!pos || pos === 'off') return;
  const p = Math.max(0, Math.min(1, progress));
  const barH = Math.max(5 * s, 9 * s);
  const places = pos === 'both' ? ['top', 'bottom'] : [pos];

  for (const pl of places) {
    const y = pl === 'top' ? 0 : H - barH;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.fillRect(0, y, W, barH);
    const fw = W * p;
    if (fw > 0) {
      ctx.save();
      ctx.fillStyle = accent;
      ctx.shadowColor = accent;
      ctx.shadowBlur = 12 * s;
      ctx.fillRect(0, y, fw, barH);
      ctx.restore();
    }
  }
}

function wrapLines(ctx, words, maxLineW, spaceW) {
  const lines = [];
  let cur = [];
  let curW = 0;
  for (let i = 0; i < words.length; i++) {
    const mw = ctx.measureText(words[i].display).width;
    const item = { ...words[i], width: mw, index: i };
    if (cur.length > 0 && curW + spaceW + mw > maxLineW) {
      lines.push({ items: cur, width: curW });
      cur = [item];
      curW = mw;
    } else {
      if (cur.length > 0) curW += spaceW;
      cur.push(item);
      curW += mw;
    }
  }
  if (cur.length) lines.push({ items: cur, width: curW });
  return lines;
}

function drawKineticCaptions(ctx, W, H, s, aspect, captionState, capCfg) {
  if (!capCfg.enabled || !captionState || !captionState.phrase) return;
  const style = CAPTION_STYLES[capCfg.styleId] || CAPTION_STYLES['bold-pop'];
  const isPortrait = aspect !== '16:9';
  const basePx = isPortrait ? style.baseSize916 : style.baseSize169;
  const scalePct = (capCfg.fontScale ?? 100) / 100;
  const fontSize = basePx * scalePct * s;
  const uppercase = capCfg.uppercase ?? style.uppercase;
  const centerY = H * ((capCfg.positionY ?? (isPortrait ? 70 : 81)) / 100);

  const words = captionState.phrase.words.map((w) => ({
    ...w,
    display: uppercase ? w.text.toUpperCase() : w.text
  }));

  const enterT = Math.min(1, captionState.timeInPhrase / 0.14);
  const enterEase = enterT < 1 ? easeOutBack(enterT) : 1;
  const phraseScale = 0.92 + 0.08 * enterEase;
  const phraseShiftY = (1 - enterEase) * 14 * s;

  ctx.save();
  ctx.font = `${style.fontWeight} ${fontSize}px ${style.fontFamily}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  const spaceW = ctx.measureText(' ').width * 1.32;
  const maxLineW = W * (isPortrait ? 0.84 : 0.72);
  const lines = wrapLines(ctx, words, maxLineW, spaceW);
  const lineH = fontSize * 1.2;
  const totalH = lines.length * lineH;
  const widest = Math.max(...lines.map((l) => l.width), 80 * s);

  ctx.translate(W / 2, centerY + phraseShiftY);
  ctx.scale(phraseScale, phraseScale);

  // Glass subtitle container box
  if (style.boxBg) {
    const padX = 36 * s;
    const padY = 20 * s;
    const bw = Math.min(W * 0.9, widest + padX * 2);
    const bh = totalH + padY * 2;
    ctx.save();
    ctx.fillStyle = style.boxBg;
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 24 * s;
    roundRect(ctx, -bw / 2, -bh / 2, bw, bh, 22 * s);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = style.boxBorder || 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 2 * s;
    ctx.stroke();
    ctx.restore();
  }

  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    const ly = -totalH / 2 + li * lineH + lineH / 2;
    let cx = -line.width / 2;

    for (const item of line.items) {
      const wx = cx + item.width / 2;
      const isActive = item.index === captionState.activeWordIndex;
      let wScale = 1;
      if (isActive) {
        const popT = Math.min(1, captionState.wordProgress / 0.32);
        wScale = 1 + (style.popScale - 1) * Math.min(1.1, easeOutBack(popT));
      }

      ctx.save();
      ctx.translate(wx, ly);
      ctx.scale(wScale, wScale);

      if (isActive && style.activePillBg) {
        ctx.save();
        ctx.fillStyle = style.activePillBg;
        roundRect(ctx, -item.width / 2 - 14 * s, -fontSize * 0.54, item.width + 28 * s, fontSize * 1.08, 12 * s);
        ctx.fill();
        ctx.restore();
      }

      const fill = isActive ? style.activeColor : style.textColor;

      if (style.shadowBlur > 0) {
        ctx.shadowColor = style.shadowColor;
        ctx.shadowBlur = style.shadowBlur * s;
        ctx.shadowOffsetY = 6 * s;
      }

      if (isActive && style.glowColor) {
        ctx.save();
        ctx.shadowColor = style.glowColor;
        ctx.shadowBlur = 24 * s;
        ctx.shadowOffsetY = 0;
        ctx.fillStyle = fill;
        ctx.fillText(item.display, 0, 0);
        ctx.restore();
      }

      if (style.strokeWidth > 0) {
        ctx.strokeStyle = style.strokeColor;
        ctx.lineWidth = style.strokeWidth * s;
        ctx.strokeText(item.display, 0, 0);
      }

      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.fillStyle = fill;
      ctx.fillText(item.display, 0, 0);
      ctx.restore();

      cx += item.width + spaceW;
    }
  }

  ctx.restore();
}

function drawSafeZoneGuide(ctx, W, H, s, aspect) {
  ctx.save();
  if (aspect === '16:9') {
    const padX = W * 0.06;
    const padY = H * 0.08;
    const bot = H * 0.14;
    ctx.strokeStyle = 'rgba(16, 185, 129, 0.72)';
    ctx.lineWidth = 3 * s;
    ctx.setLineDash([16 * s, 10 * s]);
    ctx.strokeRect(padX, padY, W - padX * 2, H - padY - bot);
    ctx.setLineDash([]);
    ctx.font = `600 ${22 * s}px "Inter", system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(16, 185, 129, 0.9)';
    ctx.fillText('16:9 YOUTUBE SAFE ZONE', padX + 16 * s, padY + 34 * s);
  } else {
    const top = H * 0.1;
    const bot = H * 0.22;
    const right = W * 0.17;
    ctx.fillStyle = 'rgba(249, 115, 22, 0.11)';
    ctx.fillRect(0, 0, W, top);
    ctx.fillRect(0, H - bot, W, bot);
    ctx.fillRect(W - right, top, right, H - top - bot);
    ctx.strokeStyle = 'rgba(16, 185, 129, 0.75)';
    ctx.lineWidth = 3 * s;
    ctx.setLineDash([16 * s, 10 * s]);
    ctx.strokeRect(24 * s, top, W - right - 24 * s, H - top - bot);
    ctx.setLineDash([]);
    ctx.font = `600 ${24 * s}px "Inter", system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(16, 185, 129, 0.92)';
    ctx.fillText('SAFE ZONE  ·  9:16 REELS / SHORTS', 40 * s, top + 40 * s);
  }
  ctx.restore();
}

/**
 * Main frame composer invoked for preview and video export.
 */
export function renderVideoFrame(ctx, canvas, state, runtime) {
  const W = canvas.width;
  const H = canvas.height;
  const s = state.aspect === '16:9' ? W / 1920 : W / 1080;
  const t = Math.max(0, runtime.currentTime || 0);
  const totalDur = Math.max(0.1, runtime.totalDuration || 1);

  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#09090b';
  ctx.fillRect(0, 0, W, H);

  const ps = getPlaybackSceneState(state.scenes, t, state.vfx.crossfadeSec);
  if (!ps) return;

  // Layer 1: Outgoing scene (for smooth crossfade)
  if (ps.prevScene && ps.fadeAlpha < 1) {
    drawSceneBackground(ctx, ps.prevScene, W, H, 1, t, state.vfx, 1);
  }
  // Current scene layered with fadeAlpha
  drawSceneBackground(ctx, ps.scene, W, H, ps.localProgress, t, state.vfx, ps.fadeAlpha);

  // Layer 2: Cinematic vignette & lower caption scrim
  drawVignette(ctx, W, H, state.vfx.vignette ?? 55);

  // Layer 3: Film grain overlay
  if (state.vfx.filmGrainEnabled) {
    drawFilmGrain(ctx, W, H, state.vfx.filmGrainIntensity ?? 18, t);
  }

  // Layer 4: Kinetic Captions
  const capState = getActiveCaptionForScene(ps.scene, t, state.captions.mode);
  drawKineticCaptions(ctx, W, H, s, state.aspect, capState, state.captions);

  // Layer 5: Sharp progress bar
  drawProgressBar(ctx, W, H, s, t / totalDur, state.vfx.progressBar, state.vfx.progressColor || '#f97316');

  // Layer 6: Preview-only Safe-Zone Guide
  if (!runtime.isExporting && state.captions.safeZone) {
    drawSafeZoneGuide(ctx, W, H, s, state.aspect);
  }
}
