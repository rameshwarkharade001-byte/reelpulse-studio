/**
 * Dual-Track Web Audio API Mixer:
 * - Connects uploaded Voiceover (<audio>) safely once via WeakMap
 * - Synthesizes 3 real-time procedural ambient soundscapes (Dark Horror Drone, Lo-Fi Ambient, Tech Pulse)
 * - Mixes Voiceover + Ambient smoothly into BOTH live speakers and MediaStreamAudioDestinationNode for export!
 */

export class StudioAudioMixer {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.voGain = null;
    this.ambGain = null;
    this.analyser = null;
    this.streamDest = null;
    this.voSources = new WeakMap();
    this.connectedVoEl = null;

    this.ambientType = 'horror-drone'; // 'none' | 'horror-drone' | 'lofi' | 'tech-pulse'
    this.ambientNodes = [];
    this.ambientInterval = null;
    this.ambientPlaying = false;
    this.voVolume = 1.0;
    this.ambVolume = 0.35;
    this.muted = false;
    this.freqData = null;
  }

  ensureContext() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();

      this.masterGain = this.ctx.createGain();
      this.voGain = this.ctx.createGain();
      this.ambGain = this.ctx.createGain();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 128;
      this.analyser.smoothingTimeConstant = 0.8;
      this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
      this.streamDest = this.ctx.createMediaStreamDestination();

      this.voGain.connect(this.masterGain);
      this.ambGain.connect(this.masterGain);
      this.masterGain.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
      this.masterGain.connect(this.streamDest);

      this.applyVolumes();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  connectVoiceover(audioEl) {
    if (!audioEl) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (this.connectedVoEl && this.connectedVoEl !== audioEl) {
      const prev = this.voSources.get(this.connectedVoEl);
      if (prev) {
        try { prev.disconnect(); } catch {}
      }
    }

    let src = this.voSources.get(audioEl);
    if (!src) {
      try {
        src = ctx.createMediaElementSource(audioEl);
        this.voSources.set(audioEl, src);
      } catch {
        return;
      }
    }
    try { src.connect(this.voGain); } catch {}
    this.connectedVoEl = audioEl;
  }

  applyVolumes() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 1, now, 0.03);
    this.voGain.gain.setTargetAtTime(this.voVolume, now, 0.03);
    this.ambGain.gain.setTargetAtTime(this.ambVolume, now, 0.05);
  }

  setVolumes({ voiceover, ambient, muted }) {
    if (voiceover !== undefined) this.voVolume = Math.max(0, Math.min(1, Number(voiceover)));
    if (ambient !== undefined) this.ambVolume = Math.max(0, Math.min(1, Number(ambient)));
    if (muted !== undefined) this.muted = Boolean(muted);
    this.applyVolumes();
  }

  setAmbientType(type) {
    this.ambientType = type;
    if (this.ambientPlaying) {
      this.stopAmbient();
      this.startAmbient();
    }
  }

  createNoiseBuffer(seconds = 4, color = 'brown') {
    const ctx = this.ctx;
    const len = ctx.sampleRate * seconds;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      if (color === 'brown') {
        last = (last + 0.02 * white) / 1.02;
        data[i] = last * 3.2;
      } else {
        data[i] = white * 0.45;
      }
    }
    return buf;
  }

  startAmbient() {
    if (this.ambientType === 'none') {
      this.stopAmbient();
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.stopAmbient();
    this.ambientPlaying = true;
    const now = ctx.currentTime;

    if (this.ambientType === 'horror-drone') {
      // Deep detuned E1 sub-drone + eerie dissonant harmonic + slow modulated wind
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(190, now);
      filter.connect(this.ambGain);

      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.frequency.value = 0.09;
      lfoGain.gain.value = 110;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
      lfo.start(now);

      const freqs = [41.2, 43.65, 61.74, 123.47];
      const oscNodes = freqs.map((f, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = idx < 2 ? 'sawtooth' : 'sine';
        osc.frequency.value = f;
        g.gain.value = idx < 2 ? 0.14 : idx === 2 ? 0.08 : 0.04;
        osc.connect(g);
        g.connect(filter);
        osc.start(now);
        return osc;
      });

      const noise = ctx.createBufferSource();
      noise.buffer = this.createNoiseBuffer(5, 'brown');
      noise.loop = true;
      const nFilter = ctx.createBiquadFilter();
      nFilter.type = 'bandpass';
      nFilter.frequency.value = 260;
      nFilter.Q.value = 1.6;
      const nGain = ctx.createGain();
      nGain.gain.value = 0.24;
      noise.connect(nFilter);
      nFilter.connect(nGain);
      nGain.connect(this.ambGain);
      noise.start(now);

      this.ambientNodes = [lfo, lfoGain, filter, noise, nFilter, nGain, ...oscNodes];
      return;
    }

    if (this.ambientType === 'lofi') {
      // Warm minor-9th chord pad progression (Am9 -> Fmaj7 -> Cmaj7 -> G6)
      const chords = [
        [110.0, 164.81, 196.0, 246.94],
        [87.31, 130.81, 164.81, 220.0],
        [130.81, 164.81, 196.0, 246.94],
        [98.0, 146.83, 196.0, 220.0]
      ];
      let step = 0;

      const padFilter = ctx.createBiquadFilter();
      padFilter.type = 'lowpass';
      padFilter.frequency.value = 540;
      padFilter.connect(this.ambGain);
      this.ambientNodes.push(padFilter);

      const triggerChord = () => {
        if (!this.ambientPlaying || !this.ctx) return;
        const t = this.ctx.currentTime;
        const chord = chords[step % chords.length];
        step++;
        for (const freq of chord) {
          const osc = this.ctx.createOscillator();
          const g = this.ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.value = freq;
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(0.09, t + 0.6);
          g.gain.exponentialRampToValueAtTime(0.001, t + 3.9);
          osc.connect(g);
          g.connect(padFilter);
          osc.start(t);
          osc.stop(t + 4.0);
        }
      };

      triggerChord();
      this.ambientInterval = setInterval(triggerChord, 3800);
      return;
    }

    if (this.ambientType === 'tech-pulse') {
      // Crisp 112 BPM cinematic synth pulse arpeggio
      const notes = [110, 130.81, 164.81, 146.83, 110, 164.81, 196.0, 146.83];
      let idx = 0;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 780;
      filter.connect(this.ambGain);
      this.ambientNodes.push(filter);

      const tick = () => {
        if (!this.ambientPlaying || !this.ctx) return;
        const t = this.ctx.currentTime;
        const freq = notes[idx % notes.length];
        const isKick = idx % 2 === 0;
        idx++;

        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.value = freq;
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.11, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
        osc.connect(g);
        g.connect(filter);
        osc.start(t);
        osc.stop(t + 0.28);

        if (isKick) {
          const kOsc = this.ctx.createOscillator();
          const kG = this.ctx.createGain();
          kOsc.frequency.setValueAtTime(105, t);
          kOsc.frequency.exponentialRampToValueAtTime(38, t + 0.14);
          kG.gain.setValueAtTime(0.24, t);
          kG.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
          kOsc.connect(kG);
          kG.connect(this.ambGain);
          kOsc.start(t);
          kOsc.stop(t + 0.2);
        }
      };

      tick();
      this.ambientInterval = setInterval(tick, 268);
    }
  }

  stopAmbient() {
    this.ambientPlaying = false;
    if (this.ambientInterval) {
      clearInterval(this.ambientInterval);
      this.ambientInterval = null;
    }
    for (const node of this.ambientNodes) {
      try { if (node.stop) node.stop(); } catch {}
      try { node.disconnect(); } catch {}
    }
    this.ambientNodes = [];
  }

  getFrequencyLevels(barCount = 24) {
    if (!this.analyser || !this.freqData) return new Array(barCount).fill(0);
    this.analyser.getByteFrequencyData(this.freqData);
    const out = new Array(barCount);
    const step = Math.floor(this.freqData.length * 0.7) / barCount;
    for (let i = 0; i < barCount; i++) {
      out[i] = (this.freqData[Math.min(this.freqData.length - 1, Math.floor(i * step))] || 0) / 255;
    }
    return out;
  }

  getExportAudioTracks() {
    if (!this.streamDest) return [];
    return this.streamDest.stream.getAudioTracks();
  }
}

/**
 * Decode an audio File into normalized peak bars for the timeline waveform preview.
 */
export async function extractAudioPeaks(file, bars = 96) {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    const ctx = new AC();
    const buf = await file.arrayBuffer();
    const decoded = await ctx.decodeAudioData(buf.slice(0));
    const data = decoded.getChannelData(0);
    const step = Math.max(1, Math.floor(data.length / bars));
    const peaks = [];
    let max = 0.01;
    for (let i = 0; i < bars; i++) {
      let peak = 0;
      const s = i * step;
      const e = Math.min(data.length, s + step);
      for (let j = s; j < e; j++) {
        const a = Math.abs(data[j]);
        if (a > peak) peak = a;
      }
      if (peak > max) max = peak;
      peaks.push(peak);
    }
    const duration = decoded.duration;
    ctx.close().catch(() => {});
    return { duration, peaks: peaks.map((p) => Math.max(0.08, p / max)) };
  } catch {
    return null;
  }
}
