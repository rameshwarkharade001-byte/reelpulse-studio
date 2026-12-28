/**
 * Viral Caption Engine:
 * - Smart auto-chunker (2–4 words per punchy block, sentence-aware, weighted timing)
 * - Robust SRT / VTT parser with automatic word-level timing distribution
 * - SRT exporter
 * - Fast active block & word-level pop-in lookup
 */

let blockCounter = 1;
const uid = () => `blk_${Date.now().toString(36)}_${(blockCounter++).toString(36)}`;

const PAUSE_PUNCT_END = /[.!?…—]+$/;
const MINOR_PUNCT_END = /[,;:]+$/;
const EMPHASIS_WORD = /([0-9]+|!|\b(STOP|ZERO|NOW|NEVER|SECRET|FREE|VIRAL|FAST|HD|PRO|BEST|HUGE|MISTAKE)\b)/i;

/**
 * Computes speaking weight for a word so longer words and punctuation pauses
 * feel naturally paced when auto-synced to voiceover duration.
 */
function wordWeight(token) {
  const clean = token.replace(/[^a-zA-Z0-9]/g, '');
  let weight = Math.max(2.2, clean.length * 0.72 + 1.4);
  if (PAUSE_PUNCT_END.test(token)) weight += 2.6;
  else if (MINOR_PUNCT_END.test(token)) weight += 1.25;
  return weight;
}

/**
 * Distribute exact start/end timestamps across words inside a block.
 */
export function buildTimedWords(text, start, end) {
  const tokens = String(text || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (!tokens.length) return [];

  const duration = Math.max(0.15, end - start);
  const weights = tokens.map(wordWeight);
  const totalWeight = weights.reduce((a, b) => a + b, 0) || tokens.length;

  let cursor = start;
  return tokens.map((token, idx) => {
    const share = (weights[idx] / totalWeight) * duration;
    const wStart = cursor;
    const wEnd = idx === tokens.length - 1 ? end : Math.min(end, cursor + share);
    cursor = wEnd;
    return {
      text: token,
      start: Number(wStart.toFixed(3)),
      end: Number(wEnd.toFixed(3)),
      emphasis: EMPHASIS_WORD.test(token)
    };
  });
}

/**
 * Rebuild word timings for an edited block in place.
 */
export function syncBlockWords(block) {
  const start = Math.max(0, Number(block.start) || 0);
  const end = Math.max(start + 0.25, Number(block.end) || start + 1);
  return {
    ...block,
    start: Number(start.toFixed(2)),
    end: Number(end.toFixed(2)),
    text: String(block.text || '').trim(),
    words: buildTimedWords(block.text, start, end)
  };
}

/**
 * Auto-chunk pasted script into punchy 2–4 word blocks synced to duration.
 */
export function autoChunkScript(rawScript, totalDuration, options = {}) {
  const wordsPerChunk = Math.max(1, Math.min(5, Number(options.wordsPerChunk) || 3));
  const leadIn = Math.max(0, Number(options.leadIn ?? 0.25));
  const tailOut = Math.max(0, Number(options.tailOut ?? 0.35));

  const cleaned = String(rawScript || '')
    .replace(/\r\n/g, '\n')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return [];

  const tokens = cleaned.split(' ').filter(Boolean);
  const chunks = [];
  let bucket = [];

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    bucket.push(tok);

    const isHardBreak = PAUSE_PUNCT_END.test(tok);
    const isSoftBreak = MINOR_PUNCT_END.test(tok) && bucket.length >= Math.max(2, wordsPerChunk - 1);
    const isFull = bucket.length >= wordsPerChunk;
    const isLast = i === tokens.length - 1;

    // Avoid orphan single word at the end if previous token didn't end a sentence
    const nextIsLast = i === tokens.length - 2;
    if (isFull && nextIsLast && !isHardBreak && !PAUSE_PUNCT_END.test(tokens[i + 1]) && bucket.length < 4) {
      continue;
    }

    if (isHardBreak || isSoftBreak || isFull || isLast) {
      chunks.push(bucket.join(' '));
      bucket = [];
    }
  }

  if (bucket.length) chunks.push(bucket.join(' '));

  const effectiveDuration = Math.max(chunks.length * 0.45, (Number(totalDuration) || 12) - leadIn - tailOut);
  const chunkWeights = chunks.map((chunk) =>
    chunk.split(/\s+/).reduce((sum, t) => sum + wordWeight(t), 0)
  );
  const totalWeight = chunkWeights.reduce((a, b) => a + b, 0) || chunks.length;

  let cursor = leadIn;
  return chunks.map((text, idx) => {
    const dur = (chunkWeights[idx] / totalWeight) * effectiveDuration;
    const start = cursor;
    const end = idx === chunks.length - 1 ? leadIn + effectiveDuration : start + dur;
    cursor = end;
    return {
      id: uid(),
      text,
      start: Number(start.toFixed(2)),
      end: Number(end.toFixed(2)),
      words: buildTimedWords(text, start, end)
    };
  });
}

function parseTimestamp(str) {
  const clean = String(str || '').trim().replace(',', '.');
  const parts = clean.split(':').map(Number);
  if (parts.some((n) => Number.isNaN(n))) return null;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return null;
}

/**
 * Parse SRT or WebVTT timestamped captions into timed blocks.
 */
export function parseSrtOrVtt(rawInput) {
  const normalized = String(rawInput || '')
    .replace(/^\uFEFF/, '')
    .replace(/^WEBVTT.*$/im, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();

  if (!normalized) return [];

  const blocks = [];
  const entries = normalized.split(/\n{2,}/);

  for (const entry of entries) {
    const lines = entry
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    const timeLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeLineIdx === -1) continue;

    const [startRaw, endRaw] = lines[timeLineIdx].split('-->');
    const start = parseTimestamp(startRaw);
    const end = parseTimestamp((endRaw || '').trim().split(/\s+/)[0]);
    if (start === null || end === null || end <= start) continue;

    const text = lines
      .slice(timeLineIdx + 1)
      .join(' ')
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (!text) continue;

    blocks.push({
      id: uid(),
      text,
      start: Number(start.toFixed(2)),
      end: Number(end.toFixed(2)),
      words: buildTimedWords(text, start, end)
    });
  }

  return blocks.sort((a, b) => a.start - b.start);
}

function formatSrtTime(sec) {
  const clamped = Math.max(0, Number(sec) || 0);
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = Math.floor(clamped % 60);
  const ms = Math.round((clamped - Math.floor(clamped)) * 1000);
  const pad = (n, d = 2) => String(n).padStart(d, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(Math.min(999, ms), 3)}`;
}

/**
 * Export caption blocks back to standard .srt format.
 */
export function exportToSrt(blocks, globalOffset = 0) {
  return (blocks || [])
    .map((b, i) => {
      const s = Math.max(0, b.start + globalOffset);
      const e = Math.max(s + 0.15, b.end + globalOffset);
      return `${i + 1}\n${formatSrtTime(s)} --> ${formatSrtTime(e)}\n${b.text}`;
    })
    .join('\n\n') + '\n';
}

/**
 * Split a caption block roughly in half at word boundary.
 */
export function splitCaptionBlock(block) {
  const words = String(block.text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return [block];
  const mid = Math.ceil(words.length / 2);
  const ratio = mid / words.length;
  const splitTime = Number((block.start + (block.end - block.start) * ratio).toFixed(2));
  const left = syncBlockWords({
    id: block.id,
    text: words.slice(0, mid).join(' '),
    start: block.start,
    end: splitTime
  });
  const right = syncBlockWords({
    id: uid(),
    text: words.slice(mid).join(' '),
    start: splitTime,
    end: block.end
  });
  return [left, right];
}

/**
 * Retrieve active caption block and word-level animation state for currentTime.
 */
export function getActiveCaption(blocks, currentTime, globalOffset = 0) {
  if (!blocks || !blocks.length) return null;
  const t = currentTime - globalOffset;

  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (t >= b.start && t <= b.end) {
      const blockDur = Math.max(0.05, b.end - b.start);
      const blockProgress = Math.max(0, Math.min(1, (t - b.start) / blockDur));
      const words = b.words?.length ? b.words : buildTimedWords(b.text, b.start, b.end);
      let activeWordIndex = words.length - 1;
      let wordProgress = 1;

      for (let w = 0; w < words.length; w++) {
        if (t >= words[w].start && t <= words[w].end) {
          activeWordIndex = w;
          const wDur = Math.max(0.04, words[w].end - words[w].start);
          wordProgress = Math.max(0, Math.min(1, (t - words[w].start) / wDur));
          break;
        }
        if (t < words[w].start) {
          activeWordIndex = Math.max(0, w - 1);
          wordProgress = 1;
          break;
        }
      }

      return {
        block: { ...b, words },
        index: i,
        blockProgress,
        activeWordIndex,
        wordProgress,
        timeInBlock: t - b.start
      };
    }
  }
  return null;
}

export function formatTimeDisplay(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const mins = Math.floor(s / 60);
  const rem = Math.floor(s % 60);
  const tenths = Math.floor((s - Math.floor(s)) * 10);
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}.${tenths}`;
}
