/**
 * Script-to-Scene & Voiceover-to-Scene Timeline Engine:
 * - Splits ANY length script (short Reel or multi-minute YouTube video) into timed visual scenes
 * - Syncs evenly/weight-proportionally across an uploaded voiceover audio duration
 * - Builds word-by-word AND phrase-level kinetic caption blocks per scene
 * - Supports editing, splitting, adding, deleting, reordering, and exporting .SRT subtitles
 */

import { AI_STYLES } from './styles.js';

let sceneSeq = 1;
export const makeSceneId = () => `scn_${Date.now().toString(36)}_${(sceneSeq++).toString(36)}`;
export const randomSeed = () => Math.floor(10000 + Math.random() * 899999);

const MOTIONS = ['zoom-in', 'pan-right', 'zoom-out', 'pan-left', 'pulse'];

function wordWeight(tok) {
  const clean = String(tok || '').replace(/[^a-zA-Z0-9]/g, '');
  let w = Math.max(2.0, clean.length * 0.65 + 1.45);
  if (/[.!?…—]+$/.test(tok)) w += 2.2;
  else if (/[,;:]+$/.test(tok)) w += 1.0;
  return w;
}

/**
 * Derive a clean descriptive visual prompt directly from scene narration + style enhancer.
 */
export function buildVisualPrompt(sceneText, styleId) {
  const style = AI_STYLES[styleId] || AI_STYLES.horror;
  const cleaned = String(sceneText || '')
    .replace(/["'“”‘’]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  // Trim extremely long paragraphs to core visual essence for crisp Pollinations image coherence
  const core = cleaned.length > 180 ? cleaned.slice(0, 180).replace(/\s+\S*$/, '') : cleaned;
  return core ? `${core}, ${style.promptSuffix}` : `dramatic cinematic scene, ${style.promptSuffix}`;
}

/**
 * Generate a short concise base prompt (without suffix) for user editing in Scene cards.
 */
export function extractBaseVisualPrompt(sceneText) {
  return String(sceneText || '')
    .replace(/["'“”‘’]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
}

/**
 * Split raw script of ANY length into sentence-aware visual scenes (1 scene per 1–2 sentences).
 */
export function splitScriptIntoScenes(rawScript, options = {}) {
  const styleId = options.styleId || 'horror';
  const targetTotalDuration = Number(options.totalDuration) || 0; // >0 when voiceover audio is attached
  const sentencesPerScene = Math.max(1, Math.min(2, Number(options.sentencesPerScene) || 1));

  const normalized = String(rawScript || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();

  if (!normalized) return [];

  // Preserve manual line breaks as intentional scene breaks, then split sentences safely
  const rawParagraphs = normalized.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  const sentences = [];

  for (const para of rawParagraphs) {
    // Protect common abbreviations from false sentence splits
    const protectedText = para.replace(/\b(Mr|Mrs|Ms|Dr|Prof|St|vs|etc|U\.S|U\.K|A\.M|P\.M)\./gi, '$1__DOT__');
    const parts = protectedText
      .split(/(?<=[.!?…])\s+/)
      .map((s) => s.replace(/__DOT__/g, '.').trim())
      .filter(Boolean);

    for (const part of parts) {
      // If a single sentence is huge (>32 words), break cleanly on comma/semicolon
      const words = part.split(/\s+/);
      if (words.length > 32) {
        const clauses = part.split(/(?<=[,;:])\s+/);
        let acc = [];
        for (const cl of clauses) {
          acc.push(cl);
          if (acc.join(' ').split(/\s+/).length >= 16) {
            sentences.push(acc.join(' ').trim());
            acc = [];
          }
        }
        if (acc.length) sentences.push(acc.join(' ').trim());
      } else {
        sentences.push(part);
      }
    }
  }

  // Group into 1–2 sentences per scene, merging tiny trailing fragments (< 4 words)
  const grouped = [];
  for (let i = 0; i < sentences.length; i += sentencesPerScene) {
    const chunk = sentences.slice(i, i + sentencesPerScene).join(' ').trim();
    if (!chunk) continue;
    const wc = chunk.split(/\s+/).length;
    if (grouped.length > 0 && wc < 4 && grouped[grouped.length - 1].split(/\s+/).length < 22) {
      grouped[grouped.length - 1] += ' ' + chunk;
    } else {
      grouped.push(chunk);
    }
  }

  const weights = grouped.map((txt) => txt.split(/\s+/).reduce((acc, t) => acc + wordWeight(t), 0));
  const totalWeight = weights.reduce((a, b) => a + b, 0) || grouped.length;

  // Estimate natural reading pace (~2.45 words/sec) if no voiceover duration provided
  const rawScenes = grouped.map((text, idx) => {
    const wc = text.split(/\s+/).filter(Boolean).length;
    const naturalDur = Math.max(3.0, Number((wc / 2.35 + 0.85).toFixed(2)));
    const syncedDur =
      targetTotalDuration > 0
        ? Math.max(1.2, (weights[idx] / totalWeight) * targetTotalDuration)
        : naturalDur;

    return {
      id: makeSceneId(),
      index: idx,
      text,
      visualPrompt: extractBaseVisualPrompt(text),
      styleId,
      seed: randomSeed(),
      motion: MOTIONS[idx % MOTIONS.length],
      duration: Number(syncedDur.toFixed(2)),
      start: 0,
      end: 0,
      imageUrl: null,
      imageStatus: 'idle', // 'idle' | 'loading' | 'ready' | 'fallback' | 'custom'
      imageEl: null,
      isCustomImage: false
    };
  });

  // Normalize start/end strictly to match targetTotalDuration if Voiceover Mode
  if (targetTotalDuration > 0 && rawScenes.length > 0) {
    const sum = rawScenes.reduce((s, x) => s + x.duration, 0) || 1;
    const scale = targetTotalDuration / sum;
    rawScenes.forEach((sc, i) => {
      sc.duration = i === rawScenes.length - 1
        ? Number(Math.max(0.8, targetTotalDuration - rawScenes.slice(0, i).reduce((a, b) => a + b.duration, 0)).toFixed(2))
        : Number(Math.max(0.8, sc.duration * scale).toFixed(2));
    });
  }

  return recomputeSceneTimings(rawScenes);
}

/**
 * Recompute contiguous start/end timestamps & internal word/phrase caption timings for all scenes.
 */
export function recomputeSceneTimings(scenes) {
  let cursor = 0;
  return scenes.map((sc, idx) => {
    const duration = Math.max(1.0, Number(sc.duration) || 3.5);
    const start = Number(cursor.toFixed(3));
    const end = Number((cursor + duration).toFixed(3));
    cursor += duration;

    const words = buildSceneWords(sc.text, start, end);
    const phrases = buildScenePhrases(words, 3);

    return {
      ...sc,
      index: idx,
      duration: Number(duration.toFixed(2)),
      start,
      end,
      words,
      phrases
    };
  });
}

/**
 * Re-distribute existing scenes cleanly across an exact voiceover audio duration.
 */
export function syncScenesToAudioDuration(scenes, totalDuration) {
  if (!scenes.length || !totalDuration || totalDuration <= 0) return scenes;
  const weights = scenes.map((sc) =>
    Math.max(1, String(sc.text || '').split(/\s+/).reduce((s, t) => s + wordWeight(t), 0))
  );
  const totalWeight = weights.reduce((a, b) => a + b, 0) || scenes.length;

  let used = 0;
  const scaled = scenes.map((sc, i) => {
    const dur =
      i === scenes.length - 1
        ? Math.max(0.8, totalDuration - used)
        : Math.max(0.8, (weights[i] / totalWeight) * totalDuration);
    used += Number(dur.toFixed(2));
    return { ...sc, duration: Number(dur.toFixed(2)) };
  });
  return recomputeSceneTimings(scaled);
}

export function getTotalDuration(scenes) {
  if (!scenes.length) return 0;
  return Number(scenes[scenes.length - 1].end.toFixed(2));
}

function buildSceneWords(text, start, end) {
  const tokens = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (!tokens.length) return [];
  const lead = Math.min(0.18, (end - start) * 0.05);
  const tail = Math.min(0.22, (end - start) * 0.06);
  const span = Math.max(0.4, end - start - lead - tail);
  const weights = tokens.map(wordWeight);
  const sum = weights.reduce((a, b) => a + b, 0) || tokens.length;

  let cursor = start + lead;
  return tokens.map((t, i) => {
    const wDur = (weights[i] / sum) * span;
    const wStart = cursor;
    const wEnd = i === tokens.length - 1 ? start + lead + span : wStart + wDur;
    cursor = wEnd;
    return {
      text: t,
      start: Number(wStart.toFixed(3)),
      end: Number(wEnd.toFixed(3))
    };
  });
}

function buildScenePhrases(words, wordsPerPhrase = 3) {
  if (!words.length) return [];
  const phrases = [];
  let bucket = [];
  for (let i = 0; i < words.length; i++) {
    bucket.push(words[i]);
    const punct = /[.!?,;:]+$/.test(words[i].text);
    const full = bucket.length >= wordsPerPhrase;
    const last = i === words.length - 1;
    if (punct || full || last) {
      phrases.push({
        start: bucket[0].start,
        end: bucket[bucket.length - 1].end,
        words: bucket
      });
      bucket = [];
    }
  }
  return phrases;
}

/**
 * Find active scene index, local scene progress, and optional crossfade blend state.
 */
export function getPlaybackSceneState(scenes, currentTime, crossfadeSec = 0.55) {
  if (!scenes.length) return null;
  const t = Math.max(0, currentTime);

  let idx = scenes.findIndex((s) => t >= s.start && t < s.end);
  if (idx === -1) idx = t >= scenes[scenes.length - 1].end ? scenes.length - 1 : 0;

  const scene = scenes[idx];
  const localTime = Math.max(0, t - scene.start);
  const localProgress = Math.max(0, Math.min(1, localTime / Math.max(0.1, scene.duration)));

  let prevScene = null;
  let fadeAlpha = 1; // 1 = fully showing current scene

  const cf = Math.max(0, Math.min(crossfadeSec, scene.duration * 0.4));
  if (idx > 0 && cf > 0.04 && localTime < cf) {
    prevScene = scenes[idx - 1];
    fadeAlpha = localTime / cf;
  }

  return { scene, index: idx, localTime, localProgress, prevScene, fadeAlpha };
}

/**
 * Find active caption phrase + active word index inside current scene.
 */
export function getActiveCaptionForScene(scene, currentTime, mode = 'word') {
  if (!scene || !scene.phrases?.length) return null;
  const phrases = scene.phrases;

  let p = phrases.find((item) => currentTime >= item.start && currentTime <= item.end + 0.08);
  if (!p) {
    if (currentTime < phrases[0].start) return null;
    if (currentTime > phrases[phrases.length - 1].end + 0.35) return null;
    p = phrases[phrases.length - 1];
  }

  let activeWordIndex = p.words.length - 1;
  let wordProgress = 1;
  if (mode === 'word') {
    for (let i = 0; i < p.words.length; i++) {
      const w = p.words[i];
      if (currentTime >= w.start && currentTime <= w.end + 0.05) {
        activeWordIndex = i;
        wordProgress = Math.max(0, Math.min(1, (currentTime - w.start) / Math.max(0.05, w.end - w.start)));
        break;
      }
      if (currentTime < w.start) {
        activeWordIndex = Math.max(0, i - 1);
        wordProgress = 1;
        break;
      }
    }
  } else {
    activeWordIndex = -1; // phrase mode highlights full phrase uniformly
  }

  return {
    phrase: p,
    activeWordIndex,
    wordProgress,
    timeInPhrase: Math.max(0, currentTime - p.start)
  };
}

export function splitSceneAtHalf(scene) {
  const words = String(scene.text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return [scene];
  const mid = Math.ceil(words.length / 2);
  const halfDur = Number(Math.max(1.2, scene.duration / 2).toFixed(2));
  const leftText = words.slice(0, mid).join(' ');
  const rightText = words.slice(mid).join(' ');
  return [
    { ...scene, text: leftText, visualPrompt: extractBaseVisualPrompt(leftText), duration: halfDur },
    {
      ...scene,
      id: makeSceneId(),
      text: rightText,
      visualPrompt: extractBaseVisualPrompt(rightText),
      seed: randomSeed(),
      duration: halfDur,
      imageUrl: null,
      imageEl: null,
      imageStatus: 'idle',
      isCustomImage: false
    }
  ];
}

function fmtSrt(sec) {
  const c = Math.max(0, Number(sec) || 0);
  const h = Math.floor(c / 3600);
  const m = Math.floor((c % 3600) / 60);
  const s = Math.floor(c % 60);
  const ms = Math.round((c - Math.floor(c)) * 1000);
  const pad = (n, d = 2) => String(n).padStart(d, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(Math.min(999, ms), 3)}`;
}

export function exportScenesToSrt(scenes) {
  const out = [];
  let idx = 1;
  for (const sc of scenes) {
    const cues = sc.phrases?.length ? sc.phrases : [{ start: sc.start, end: sc.end, words: [{ text: sc.text }] }];
    for (const cue of cues) {
      out.push(`${idx++}\n${fmtSrt(cue.start)} --> ${fmtSrt(cue.end)}\n${cue.words.map((w) => w.text).join(' ')}`);
    }
  }
  return out.join('\n\n') + '\n';
}

export function formatTime(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const m = Math.floor(s / 60);
  const rem = Math.floor(s % 60);
  const t = Math.floor((s - Math.floor(s)) * 10);
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}.${t}`;
}
