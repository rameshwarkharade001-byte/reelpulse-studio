/**
 * Web Audio API Engine:
 * - Safely binds each HTMLMediaElement once via WeakMap
 * - Provides live playback gain, AnalyserNode frequency bars, and MediaStreamAudioDestinationNode for export
 * - Extracts normalized waveform peaks for the interactive timeline scrubber
 * - Synthesizes a clean studio ambient pulse WAV Blob so demo projects have real synced audio & waveform
 */

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.gainNode = null;
    this.analyser = null;
    this.streamDest = null;
    this.sources = new WeakMap();
    this.freqData = null;
    this.connectedElement = null;
  }

  ensureContext() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.gainNode = this.ctx.createGain();
      this.gainNode.gain.value = 1;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 128;
      this.analyser.smoothingTimeConstant = 0.78;
      this.freqData = new Uint8Array(this.analyser.frequencyBinCount);

      this.streamDest = this.ctx.createMediaStreamDestination();

      this.gainNode.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
      this.gainNode.connect(this.streamDest);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  /**
   * Connects an HTMLVideoElement or HTMLAudioElement to the shared audio graph.
   * Uses a WeakMap so createMediaElementSource is never called twice on the same element.
   */
  connectElement(el) {
    if (!el) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (this.connectedElement && this.connectedElement !== el) {
      const prev = this.sources.get(this.connectedElement);
      if (prev) {
        try {
          prev.disconnect();
        } catch {}
      }
    }

    let src = this.sources.get(el);
    if (!src) {
      try {
        src = ctx.createMediaElementSource(el);
        this.sources.set(el, src);
      } catch {
        return;
      }
    }

    try {
      src.connect(this.gainNode);
    } catch {}
    this.connectedElement = el;
  }

  setVolume(vol, muted = false) {
    if (!this.gainNode || !this.ctx) return;
    const target = muted ? 0 : Math.max(0, Math.min(1, Number(vol)));
    this.gainNode.gain.setTargetAtTime(target, this.ctx.currentTime, 0.02);
  }

  getFrequencyLevels(barCount = 32) {
    if (!this.analyser || !this.freqData) {
      return new Array(barCount).fill(0);
    }
    this.analyser.getByteFrequencyData(this.freqData);
    const out = new Array(barCount);
    const usable = Math.max(barCount, Math.floor(this.freqData.length * 0.72));
    const step = usable / barCount;
    for (let i = 0; i < barCount; i++) {
      const idx = Math.min(this.freqData.length - 1, Math.floor(i * step));
      out[i] = this.freqData[idx] / 255;
    }
    return out;
  }

  getExportAudioTracks() {
    if (!this.streamDest) return [];
    return this.streamDest.stream.getAudioTracks();
  }
}

/**
 * Decode an audio File/Blob URL into normalized peak bars for timeline display.
 */
export async function extractWaveformPeaks(fileOrBlob, barCount = 96) {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return fallbackPeaks(barCount);
    const tempCtx = new AC();
    const arrayBuffer = await fileOrBlob.arrayBuffer();
    const audioBuffer = await tempCtx.decodeAudioData(arrayBuffer.slice(0));
    const raw = audioBuffer.getChannelData(0);
    const blockSize = Math.max(1, Math.floor(raw.length / barCount));
    const peaks = [];
    let maxVal = 0.01;

    for (let i = 0; i < barCount; i++) {
      let sum = 0;
      const start = i * blockSize;
      const end = Math.min(raw.length, start + blockSize);
      for (let j = start; j < end; j++) {
        const abs = Math.abs(raw[j]);
        if (abs > sum) sum = abs;
      }
      if (sum > maxVal) maxVal = sum;
      peaks.push(sum);
    }

    tempCtx.close().catch(() => {});
    return peaks.map((p) => Math.max(0.08, p / maxVal));
  } catch {
    return fallbackPeaks(barCount);
  }
}

function fallbackPeaks(count) {
  const arr = [];
  for (let i = 0; i < count; i++) {
    arr.push(0.22 + 0.52 * Math.abs(Math.sin(i * 0.37) * Math.cos(i * 0.19)));
  }
  return arr;
}

/**
 * Synthesize a pleasant, subtle studio electronic pulse track as a real WAV Blob
 * so first-time users can experience full playback, live waveform, and video+audio export immediately.
 */
export function generateDemoAudioWav(durationSec = 16, sampleRate = 22050) {
  const numSamples = Math.floor(durationSec * sampleRate);
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  // Standard 16-bit mono PCM WAV header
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

  const bpm = 112;
  const beatDur = 60 / bpm;
  // Warm minor-9th studio chord progression (A minor -> F major -> C major -> G major)
  const chords = [
    [110.0, 164.81, 220.0, 261.63],
    [87.31, 130.81, 174.61, 220.0],
    [130.81, 164.81, 196.0, 246.94],
    [98.0, 146.83, 196.0, 246.94]
  ];

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const beatPos = (t % beatDur) / beatDur;
    const chordIdx = Math.floor(t / 4) % chords.length;
    const chord = chords[chordIdx];

    // Soft rhythmic kick pulse on every beat
    const kickEnv = Math.exp(-beatPos * 11.5);
    const kickFreq = 52 + 88 * Math.exp(-beatPos * 26);
    const kick = Math.sin(2 * Math.PI * kickFreq * (t % beatDur)) * kickEnv * 0.34;

    // Gentle filtered pad chord
    let pad = 0;
    for (let c = 0; c < chord.length; c++) {
      pad += Math.sin(2 * Math.PI * chord[c] * t + c * 0.4) * (c === 0 ? 0.14 : 0.06);
    }
    const barEnv = 0.55 + 0.45 * Math.sin(2 * Math.PI * (t / 4) - Math.PI / 2);

    // Subtle hi-hat shimmer on off-beats
    const halfBeat = ((t + beatDur * 0.5) % beatDur) / beatDur;
    const hatEnv = Math.exp(-halfBeat * 34);
    const noise = (Math.sin(i * 12.9898) * 43758.5453) % 1;
    const hat = noise * hatEnv * 0.055;

    // Master fade-in & fade-out
    const fadeIn = Math.min(1, t / 0.35);
    const fadeOut = Math.min(1, (durationSec - t) / 0.7);
    const sample = Math.max(-1, Math.min(1, (kick + pad * barEnv + hat) * fadeIn * fadeOut * 0.78));
    view.setInt16(44 + i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
  }

  return new Blob([buffer], { type: 'audio/wav' });
}
