/**
 * ReelPulse Studio HTML5 Canvas Renderer (9:16 Vertical HD — 1080x1920 logical coordinate space).
 * Scales cleanly to 720x1280 draft export via proportional scale factor.
 */

import { CAPTION_PRESETS, GRADIENT_BACKGROUNDS, PROGRESS_COLORS } from './presets.js';
import { getActiveCaption } from './captions.js';

/** Smooth spring overshoot for kinetic word pop-in */
function easeOutBack(x) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

/** Draw rounded rectangle path */
function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/**
 * Draw media element (video or image) using cover or contain-blur layout
 * with optional subtle Ken Burns zoom/pan transform.
 */
function drawMediaLayer(ctx, media, W, H, fitMode, kenBurns, currentTime, duration) {
  const srcW = media.videoWidth || media.naturalWidth || media.width || W;
  const srcH = media.videoHeight || media.naturalHeight || media.height || H;
  if (!srcW || !srcH) return;

  // Calculate Ken Burns transform
  let kbScale = 1;
  let kbX = 0;
  let kbY = 0;
  if (kenBurns.enabled) {
    const intensity = (kenBurns.intensity ?? 55) / 100; // 0..1
    const maxZoom = 0.06 + intensity * 0.14;
    const progress = duration > 0 ? (currentTime % duration) / duration : 0;

    if (kenBurns.mode === 'zoom-out') {
      kbScale = 1 + maxZoom * (1 - progress);
    } else if (kenBurns.mode === 'pulse') {
      kbScale = 1 + maxZoom * 0.55 + Math.sin(currentTime * 1.15) * maxZoom * 0.45;
      kbX = Math.sin(currentTime * 0.45) * W * 0.018 * intensity;
      kbY = Math.cos(currentTime * 0.35) * H * 0.012 * intensity;
    } else {
      // slow zoom-in (default)
      kbScale = 1 + maxZoom * progress;
      kbY = -H * 0.012 * progress * intensity;
    }
  }

  if (fitMode === 'contain-blur') {
    // Blurred dark zoomed backdrop so horizontal 16:9 videos look cinematic inside 9:16
    ctx.save();
    const bgScale = Math.max(W / srcW, H / srcH) * 1.12;
    const bw = srcW * bgScale;
    const bh = srcH * bgScale;
    ctx.filter = 'blur(28px) brightness(0.42) saturate(1.15)';
    ctx.drawImage(media, (W - bw) / 2, (H - bh) / 2, bw, bh);
    ctx.restore();

    // Crisp centered foreground with subtle shadow
    ctx.save();
    ctx.translate(W / 2 + kbX, H / 2 + kbY);
    ctx.scale(kbScale, kbScale);
    const fgScale = Math.min(W / srcW, H / srcH);
    const fw = srcW * fgScale;
    const fh = srcH * fgScale;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 40;
    ctx.drawImage(media, -fw / 2, -fh / 2, fw, fh);
    ctx.restore();
    return;
  }

  // Cover (edge-to-edge fill)
  ctx.save();
  ctx.translate(W / 2 + kbX, H / 2 + kbY);
  ctx.scale(kbScale, kbScale);
  const scale = Math.max(W / srcW, H / srcH);
  const dw = srcW * scale;
  const dh = srcH * scale;
  ctx.drawImage(media, -dw / 2, -dh / 2, dw, dh);
  ctx.restore();
}

/**
 * Draw animated cinematic gradient background when no video/image is loaded.
 */
function drawAnimatedGradient(ctx, W, H, gradientId, t, kenBurns) {
  const g = GRADIENT_BACKGROUNDS.find((item) => item.id === gradientId) || GRADIENT_BACKGROUNDS[0];
  const lin = ctx.createLinearGradient(0, 0, W * 0.4, H);
  lin.addColorStop(0, g.base[0]);
  lin.addColorStop(0.5, g.base[1]);
  lin.addColorStop(1, g.base[2]);
  ctx.fillStyle = lin;
  ctx.fillRect(0, 0, W, H);

  const motionSpeed = kenBurns.enabled ? 0.55 : 0.25;
  const orbDefs = [
    { color: g.orb1, x: W * (0.28 + Math.sin(t * motionSpeed) * 0.16), y: H * (0.24 + Math.cos(t * motionSpeed * 0.8) * 0.08), r: W * 0.72 },
    { color: g.orb2, x: W * (0.76 + Math.cos(t * motionSpeed * 0.9) * 0.14), y: H * (0.68 + Math.sin(t * motionSpeed * 0.7) * 0.09), r: W * 0.68 },
    { color: g.orb3, x: W * (0.5 + Math.sin(t * motionSpeed * 0.5) * 0.18), y: H * (0.48 + Math.cos(t * motionSpeed * 0.6) * 0.1), r: W * 0.55 }
  ];

  for (const orb of orbDefs) {
    const rad = ctx.createRadialGradient(orb.x, orb.y, 0, orb.x, orb.y, orb.r);
    rad.addColorStop(0, orb.color);
    rad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, W, H);
  }

  // Subtle geometric horizon glow rings for studio depth
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)';
  ctx.lineWidth = 2;
  const pulseR = W * (0.34 + 0.03 * Math.sin(t * 1.4));
  ctx.beginPath();
  ctx.arc(W / 2, H * 0.44, pulseR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(W / 2, H * 0.44, pulseR * 1.42, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/**
 * Draw subtle edge vignette to boost caption contrast over bright footage.
 */
function drawVignette(ctx, W, H, strength = 0.5) {
  if (strength <= 0) return;
  const grad = ctx.createRadialGradient(W / 2, H * 0.48, W * 0.25, W / 2, H / 2, H * 0.72);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, `rgba(0,0,0,${(0.68 * strength).toFixed(3)})`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
}

/**
 * Draw reactive audio waveform equalizer bars synced to Web Audio AnalyserNode.
 */
function drawWaveformBars(ctx, W, H, s, levels, yPercent, colorId, currentTime, isPlaying) {
  const palette = PROGRESS_COLORS.find((p) => p.id === colorId) || PROGRESS_COLORS[0];
  const barCount = Math.min(34, levels.length || 28);
  const totalWidth = W * 0.68;
  const gap = 8 * s;
  const barW = (totalWidth - gap * (barCount - 1)) / barCount;
  const maxBarH = 110 * s;
  const centerY = H * (yPercent / 100);
  const startX = (W - totalWidth) / 2;

  const grad = ctx.createLinearGradient(startX, centerY - maxBarH / 2, startX + totalWidth, centerY + maxBarH / 2);
  grad.addColorStop(0, palette.colors[0]);
  grad.addColorStop(1, palette.colors[1]);

  ctx.save();
  ctx.fillStyle = grad;
  for (let i = 0; i < barCount; i++) {
    const raw = isPlaying ? (levels[i] || 0) : 0.14 + 0.28 * Math.abs(Math.sin(i * 0.45 + currentTime * 2.2));
    // Gentle center-weighted arch shape
    const arch = 0.55 + 0.45 * Math.sin((i / (barCount - 1)) * Math.PI);
    const amp = Math.max(0.08, Math.min(1, (raw * 1.15 + 0.06) * arch));
    const bh = Math.max(8 * s, amp * maxBarH);
    const x = startX + i * (barW + gap);
    roundRect(ctx, x, centerY - bh / 2, barW, bh, barW / 2);
    ctx.globalAlpha = 0.48 + amp * 0.44;
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Draw animated retention progress bar (top, bottom, or both).
 */
function drawProgressBar(ctx, W, H, s, progress, config) {
  if (!config || config.position === 'off') return;
  const p = Math.max(0, Math.min(1, progress));
  const palette = PROGRESS_COLORS.find((c) => c.id === config.color) || PROGRESS_COLORS[0];
  const barH = Math.max(6 * s, (config.height || 14) * s);
  const marginX = 0;
  const positions = config.position === 'both' ? ['top', 'bottom'] : [config.position];

  for (const pos of positions) {
    const y = pos === 'top' ? 0 : H - barH;
    // Translucent track
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.fillRect(marginX, y, W - marginX * 2, barH);

    // Filled gradient bar
    const fw = (W - marginX * 2) * p;
    if (fw > 0) {
      const grad = ctx.createLinearGradient(0, y, fw, y);
      grad.addColorStop(0, palette.colors[0]);
      grad.addColorStop(1, palette.colors[1]);
      ctx.save();
      ctx.fillStyle = grad;
      ctx.shadowColor = palette.colors[1];
      ctx.shadowBlur = 16 * s;
      ctx.fillRect(marginX, y, fw, barH);
      ctx.restore();

      // Leading glowing tip dot
      ctx.save();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(Math.min(W - barH / 2, fw), y + barH / 2, barH * 0.55, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
}

/**
 * Wrap caption words cleanly into max 2–3 balanced lines within safe horizontal width.
 */
function layoutCaptionLines(ctx, words, maxLineWidth, spaceWidth) {
  const lines = [];
  let current = [];
  let currentW = 0;

  for (let i = 0; i < words.length; i++) {
    const wObj = words[i];
    const measured = ctx.measureText(wObj.display).width;
    const item = { ...wObj, width: measured, index: i };

    if (current.length > 0 && currentW + spaceWidth + measured > maxLineWidth) {
      lines.push({ items: current, width: currentW });
      current = [item];
      currentW = measured;
    } else {
      if (current.length > 0) currentW += spaceWidth;
      current.push(item);
      currentW += measured;
    }
  }
  if (current.length) lines.push({ items: current, width: currentW });
  return lines;
}

/**
 * Draw active viral animated caption block with word-by-word spring pop-in highlight.
 */
function drawCaptionBlock(ctx, W, H, s, active, styleState) {
  if (!active || !active.block) return;
  const preset = CAPTION_PRESETS[styleState.presetId] || CAPTION_PRESETS.hormozi;
  const uppercase = styleState.uppercase ?? preset.uppercase;
  const fontSize = (styleState.fontSize || preset.fontSize) * s;
  const centerY = H * ((styleState.positionY ?? 68) / 100);
  const popIntensity = (styleState.popIntensity ?? 80) / 100;
  const textColor = styleState.customTextColor || preset.textColor;
  const activeColor = styleState.customActiveColor || preset.activeColor;
  const useBox = styleState.showBox ?? Boolean(preset.containerBg);

  const words = active.block.words.map((w) => ({
    ...w,
    display: uppercase ? w.text.toUpperCase() : w.text
  }));

  // Block entrance animation (subtle spring scale & slide up over first 0.16s)
  const enterT = Math.min(1, active.timeInBlock / 0.16);
  const enterEase = enterT < 1 ? easeOutBack(enterT) : 1;
  const blockScale = 0.9 + 0.1 * enterEase;
  const blockOffsetY = (1 - enterEase) * 20 * s;

  ctx.save();
  ctx.font = `${preset.fontWeight} ${fontSize}px ${preset.fontFamily}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  const spaceWidth = ctx.measureText(' ').width * 1.38;
  const maxLineWidth = W * 0.84;
  const lines = layoutCaptionLines(ctx, words, maxLineWidth, spaceWidth);
  const lineH = fontSize * preset.lineHeight;
  const totalH = lines.length * lineH;
  const widest = Math.max(...lines.map((l) => l.width), 120 * s);

  ctx.translate(W / 2, centerY + blockOffsetY);
  ctx.scale(blockScale, blockScale);

  // Frosted Glass / Container Pill (Minimal Glass or user-enabled container box)
  if (useBox) {
    const padX = 46 * s;
    const padY = 28 * s;
    const boxW = Math.min(W * 0.92, widest + padX * 2);
    const boxH = totalH + padY * 2;
    ctx.save();
    ctx.fillStyle = preset.containerBg || 'rgba(8, 12, 22, 0.72)';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
    ctx.shadowBlur = 32 * s;
    ctx.shadowOffsetY = 12 * s;
    roundRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH, (preset.containerRadius || 30) * s);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.strokeStyle = preset.containerBorder || 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth = 2.5 * s;
    ctx.stroke();
    ctx.restore();
  }

  // Render each line word by word
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    const lineY = -totalH / 2 + li * lineH + lineH / 2;
    let cursorX = -line.width / 2;

    for (const item of line.items) {
      const wordCenterX = cursorX + item.width / 2;
      const isActive = item.index === active.activeWordIndex;
      const isPast = item.index < active.activeWordIndex;

      // Active word spring pop-in curve
      let wScale = 1;
      if (isActive) {
        const wPopT = Math.min(1, active.wordProgress / 0.34);
        const overshoot = easeOutBack(wPopT);
        const maxPop = 1 + (preset.popScale - 1) * popIntensity;
        wScale = 1 + (maxPop - 1) * Math.min(1.12, overshoot);
      }

      ctx.save();
      ctx.translate(wordCenterX, lineY);
      if (isActive && preset.skewDeg) {
        ctx.transform(1, 0, Math.tan((preset.skewDeg * Math.PI) / 180), 1, 0, 0);
      }
      ctx.scale(wScale, wScale);

      // Active word highlight pill/badge (Fire Red skewed pill, Minimal Glass pill, Neon subtle wash)
      if (isActive && preset.wordPillActiveBg) {
        const pillPadX = 18 * s;
        const pillPadY = 10 * s;
        ctx.save();
        ctx.fillStyle = preset.wordPillActiveBg;
        if (preset.id === 'firered') {
          ctx.shadowColor = 'rgba(239, 68, 68, 0.65)';
          ctx.shadowBlur = 24 * s;
          ctx.shadowOffsetY = 6 * s;
        }
        roundRect(
          ctx,
          -item.width / 2 - pillPadX,
          -fontSize * 0.56 - pillPadY * 0.35,
          item.width + pillPadX * 2,
          fontSize * 1.12 + pillPadY * 0.7,
          (preset.id === 'firered' ? 14 : 18) * s
        );
        ctx.fill();
        ctx.restore();
      }

      // Compute word fill color
      let fill = textColor;
      if (isActive) {
        if (preset.id === 'hormozi' && item.emphasis && !styleState.customActiveColor) {
          fill = preset.altActiveColor;
        } else if (preset.id === 'neon' && item.emphasis && !styleState.customActiveColor) {
          fill = preset.altActiveColor;
        } else {
          fill = activeColor;
        }
      } else if (preset.id === 'glass' && !isPast) {
        fill = 'rgba(241, 245, 249, 0.72)';
      }

      // Drop shadow pass
      if (preset.shadowBlur > 0) {
        ctx.shadowColor = preset.shadowColor;
        ctx.shadowBlur = preset.shadowBlur * s;
        ctx.shadowOffsetY = preset.shadowOffsetY * s;
      }

      // Neon dual-pass outer glow
      if (isActive && preset.glowColor && preset.glowBlur > 0) {
        ctx.save();
        const gc = item.emphasis && preset.altGlowColor ? preset.altGlowColor : preset.glowColor;
        ctx.shadowColor = gc;
        ctx.shadowBlur = preset.glowBlur * s;
        ctx.shadowOffsetY = 0;
        ctx.fillStyle = fill;
        ctx.fillText(item.display, 0, 0);
        ctx.restore();
      }

      // Thick outline stroke pass
      if (preset.strokeWidth > 0) {
        ctx.strokeStyle = preset.strokeColor;
        ctx.lineWidth = preset.strokeWidth * s;
        ctx.strokeText(item.display, 0, 0);
      }

      // Reset shadow for crisp top glyph fill
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.fillStyle = fill;
      ctx.fillText(item.display, 0, 0);

      ctx.restore();
      cursorX += item.width + spaceWidth;
    }
  }

  ctx.restore();
}

/**
 * Draw Instagram Reels / YouTube Shorts / TikTok UI Safe-Zone Guides.
 * Strictly preview-only: never drawn during export!
 */
function drawSafeZoneOverlay(ctx, W, H, s, platform = 'reels') {
  ctx.save();
  const topSafe = H * 0.11;
  const bottomSafe = H * 0.22;
  const rightSafe = W * 0.17;

  // Shaded danger regions
  ctx.fillStyle = 'rgba(244, 63, 94, 0.13)';
  ctx.fillRect(0, 0, W, topSafe);
  ctx.fillRect(0, H - bottomSafe, W, bottomSafe);
  ctx.fillRect(W - rightSafe, topSafe, rightSafe, H - topSafe - bottomSafe);

  // Crisp dashed safe-area frame
  ctx.strokeStyle = 'rgba(34, 211, 238, 0.8)';
  ctx.lineWidth = 3 * s;
  ctx.setLineDash([16 * s, 10 * s]);
  ctx.strokeRect(24 * s, topSafe, W - rightSafe - 24 * s, H - topSafe - bottomSafe);
  ctx.setLineDash([]);

  // Labels
  ctx.font = `600 ${24 * s}px "Inter", system-ui, sans-serif`;
  ctx.fillStyle = 'rgba(34, 211, 238, 0.92)';
  ctx.textAlign = 'left';
  ctx.fillText(`SAFE ZONE  ·  ${platform.toUpperCase()}`, 44 * s, topSafe + 42 * s);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
  ctx.font = `500 ${20 * s}px "Inter", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText('TOP UI MARGIN (EXCLUSION)', W / 2, topSafe / 2 + 6 * s);

  // Simulated right-side action buttons rail
  const railX = W - rightSafe / 2;
  const railYs = [H * 0.46, H * 0.545, H * 0.63, H * 0.715];
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 2.5 * s;
  for (const ry of railYs) {
    ctx.beginPath();
    ctx.arc(railX, ry, 28 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Simulated bottom creator caption/audio UI bars
  ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
  roundRect(ctx, 42 * s, H - bottomSafe + 54 * s, W * 0.34, 26 * s, 13 * s);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  roundRect(ctx, 42 * s, H - bottomSafe + 98 * s, W * 0.66, 22 * s, 11 * s);
  ctx.fill();
  roundRect(ctx, 42 * s, H - bottomSafe + 136 * s, W * 0.52, 22 * s, 11 * s);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.68)';
  ctx.textAlign = 'left';
  ctx.fillText('CAPTION / AUDIO OVERLAY ZONE', 42 * s, H - 48 * s);

  ctx.restore();
}

/**
 * Main frame composer invoked on every animation frame (preview & export).
 */
export function renderFrame(ctx, canvas, state, runtime) {
  const W = canvas.width;
  const H = canvas.height;
  const s = W / 1080; // proportional scale factor for 1080p or 720p export
  const t = runtime.currentTime || 0;
  const duration = Math.max(0.1, runtime.duration || 16);

  ctx.clearRect(0, 0, W, H);

  // Layer 1: Background / Video / Image
  if (runtime.videoEl && runtime.videoEl.readyState >= 2) {
    drawMediaLayer(ctx, runtime.videoEl, W, H, state.media.fitMode, state.retention.kenBurns, t, duration);
  } else if (runtime.bgImage) {
    drawMediaLayer(ctx, runtime.bgImage, W, H, state.media.fitMode, state.retention.kenBurns, t, duration);
  } else {
    drawAnimatedGradient(ctx, W, H, state.media.gradientId, t, state.retention.kenBurns);
  }

  // Layer 2: Optional contrast vignette
  if (state.retention.vignette) {
    drawVignette(ctx, W, H, state.retention.vignetteStrength ?? 0.52);
  }

  // Layer 3: Optional live audio waveform visualizer
  if (state.retention.waveform) {
    const waveY = state.style.positionY > 62 ? 40 : 78;
    drawWaveformBars(
      ctx,
      W,
      H,
      s,
      runtime.freqLevels || [],
      waveY,
      state.retention.progressColor,
      t,
      runtime.isPlaying
    );
  }

  // Layer 4: Viral Animated Captions
  const active = getActiveCaption(state.captions.blocks, t, state.captions.offset || 0);
  if (active) {
    drawCaptionBlock(ctx, W, H, s, active, state.style);
  }

  // Layer 5: Animated Retention Progress Bar
  drawProgressBar(ctx, W, H, s, t / duration, {
    position: state.retention.progressBar,
    color: state.retention.progressColor,
    height: state.retention.progressHeight
  });

  // Layer 6: Preview-only Safe-Zone Overlay Guide (NEVER rendered into exported video)
  if (!runtime.isExporting && state.retention.safeZone) {
    drawSafeZoneOverlay(ctx, W, H, s, state.retention.safeZonePlatform || 'reels');
  }
}

/**
 * Draw compact animated mini-preview canvas on the landing hero card.
 */
export function renderLandingPreview(ctx, canvas, timeSec, presetId) {
  const demoState = {
    media: {
      fitMode: 'cover',
      gradientId: presetId === 'firered' ? 'carbon-flame' : presetId === 'neon' ? 'obsidian-cyan' : presetId === 'glass' ? 'slate-studio' : 'gold-midnight'
    },
    captions: {
      offset: 0,
      blocks: [
        {
          id: 'p1',
          text: 'Make every reel impossible to scroll',
          start: 0,
          end: 2.6,
          words: [
            { text: 'Make', start: 0, end: 0.42, emphasis: false },
            { text: 'every', start: 0.42, end: 0.85, emphasis: false },
            { text: 'reel', start: 0.85, end: 1.28, emphasis: false },
            { text: 'viral', start: 1.28, end: 1.9, emphasis: true },
            { text: 'now', start: 1.9, end: 2.6, emphasis: true }
          ]
        },
        {
          id: 'p2',
          text: '100% browser rendered',
          start: 2.6,
          end: 5.0,
          words: [
            { text: '100%', start: 2.6, end: 3.3, emphasis: true },
            { text: 'browser', start: 3.3, end: 4.1, emphasis: false },
            { text: 'rendered', start: 4.1, end: 5.0, emphasis: true }
          ]
        }
      ]
    },
    style: {
      presetId,
      fontSize: CAPTION_PRESETS[presetId]?.fontSize || 80,
      positionY: 56,
      popIntensity: 90,
      showBox: presetId === 'glass'
    },
    retention: {
      vignette: true,
      vignetteStrength: 0.45,
      waveform: true,
      progressBar: 'bottom',
      progressColor: presetId === 'firered' ? 'red' : presetId === 'neon' ? 'cyan' : presetId === 'glass' ? 'white' : 'gold',
      progressHeight: 14,
      safeZone: false,
      kenBurns: { enabled: true, mode: 'pulse', intensity: 40 }
    }
  };

  renderFrame(ctx, canvas, demoState, {
    currentTime: timeSec % 5.0,
    duration: 5.0,
    isPlaying: false,
    isExporting: true,
    freqLevels: []
  });
}
