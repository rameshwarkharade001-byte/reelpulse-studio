/**
 * Full-Length Local Video Exporter (Canvas captureStream + Mixed Web Audio + MediaRecorder).
 * Supports both 9:16 (1080x1920 / 720x1280) and 16:9 (1920x1080 / 1280x720).
 */

const MP4_CANDIDATES = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4;codecs=avc1,mp4a.40.2',
  'video/mp4'
];

const WEBM_CANDIDATES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm'
];

export function detectBestMimeType(preferred = 'auto') {
  if (typeof MediaRecorder === 'undefined') {
    return { supported: false, mimeType: '', ext: 'webm', label: 'Unsupported' };
  }
  const ordered =
    preferred === 'mp4'
      ? [...MP4_CANDIDATES, ...WEBM_CANDIDATES]
      : preferred === 'webm'
      ? [...WEBM_CANDIDATES, ...MP4_CANDIDATES]
      : [...MP4_CANDIDATES, ...WEBM_CANDIDATES];

  for (const mime of ordered) {
    if (MediaRecorder.isTypeSupported(mime)) {
      const isMp4 = mime.startsWith('video/mp4');
      return {
        supported: true,
        mimeType: mime,
        ext: isMp4 ? 'mp4' : 'webm',
        label: isMp4 ? 'MP4 (H.264 / AAC)' : mime.includes('vp9') ? 'WebM (VP9 / Opus)' : 'WebM (VP8)'
      };
    }
  }
  return { supported: true, mimeType: '', ext: 'webm', label: 'WebM (Default)' };
}

export function getExportCapabilities() {
  const hasRecorder = typeof MediaRecorder !== 'undefined';
  const c = document.createElement('canvas');
  const hasCapture = typeof c.captureStream === 'function';
  const mp4Native = hasRecorder && MP4_CANDIDATES.some((m) => MediaRecorder.isTypeSupported(m));
  return { hasRecorder, hasCapture, mp4Native };
}

export async function exportFullVideo({
  canvas,
  voiceoverEl,
  audioMixer,
  totalDuration,
  width = 1080,
  height = 1920,
  fps = 30,
  bitrateMbps = 8,
  preferredFormat = 'auto',
  includeAudio = true,
  renderSingleFrame,
  onProgress,
  signal
}) {
  const cap = getExportCapabilities();
  if (!cap.hasRecorder || !cap.hasCapture) {
    throw new Error('This browser does not support Canvas MediaRecorder video export. Try Chrome, Edge, Safari 16+, or Firefox.');
  }

  // Proactive CORS taint sanity check before recording starts
  try {
    canvas.getContext('2d').getImageData(0, 0, 1, 1);
  } catch {
    throw new Error('One or more images triggered a browser CORS restriction. Regenerate that scene or upload a local image.');
  }

  const format = detectBestMimeType(preferredFormat);
  const prevW = canvas.width;
  const prevH = canvas.height;
  const prevLoop = voiceoverEl ? voiceoverEl.loop : false;

  canvas.width = width;
  canvas.height = height;

  const canvasStream = canvas.captureStream(fps);
  const tracks = [...canvasStream.getVideoTracks()];

  const shouldMixAudio = includeAudio && audioMixer && (voiceoverEl || audioMixer.ambientType !== 'none');
  if (shouldMixAudio) {
    audioMixer.ensureContext();
    if (voiceoverEl) audioMixer.connectVoiceover(voiceoverEl);
    audioMixer.setVolumes({ muted: false });
    if (audioMixer.ambientType !== 'none') audioMixer.startAmbient();
    const audioTracks = audioMixer.getExportAudioTracks();
    for (const at of audioTracks) tracks.push(at);
  }

  const stream = new MediaStream(tracks);
  const opts = { videoBitsPerSecond: Math.round(bitrateMbps * 1_000_000) };
  if (format.mimeType) opts.mimeType = format.mimeType;

  let recorder;
  try {
    recorder = new MediaRecorder(stream, opts);
  } catch {
    recorder = new MediaRecorder(stream);
  }

  const chunks = [];
  let finished = false;
  let rafId = 0;
  let timerId = 0;
  let startWall = performance.now();

  const cleanup = () => {
    cancelAnimationFrame(rafId);
    clearInterval(timerId);
    canvas.width = prevW;
    canvas.height = prevH;
    if (voiceoverEl) {
      voiceoverEl.loop = prevLoop;
      voiceoverEl.pause();
    }
    if (shouldMixAudio) audioMixer.stopAmbient();
    canvasStream.getTracks().forEach((t) => {
      try { t.stop(); } catch {}
    });
  };

  return new Promise(async (resolve, reject) => {
    const abortHandler = () => {
      if (finished) return;
      finished = true;
      if (recorder.state !== 'inactive') {
        try { recorder.stop(); } catch {}
      }
      cleanup();
      reject(new DOMException('Export canceled.', 'AbortError'));
    };

    if (signal) {
      if (signal.aborted) return abortHandler();
      signal.addEventListener('abort', abortHandler, { once: true });
    }

    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    recorder.onerror = (e) => {
      if (finished) return;
      finished = true;
      cleanup();
      reject(e.error || new Error('MediaRecorder encoding error.'));
    };

    recorder.onstop = () => {
      if (signal) signal.removeEventListener('abort', abortHandler);
      if (finished) return;
      finished = true;
      cleanup();
      const mime = format.mimeType || recorder.mimeType || 'video/webm';
      const blob = new Blob(chunks, { type: mime });
      const ext = mime.includes('mp4') ? 'mp4' : 'webm';
      resolve({
        blob,
        mimeType: mime,
        ext,
        label: format.label,
        sizeBytes: blob.size,
        duration: totalDuration
      });
    };

    try {
      if (voiceoverEl) {
        voiceoverEl.loop = false;
        voiceoverEl.playbackRate = 1;
        voiceoverEl.pause();
        await new Promise((res) => {
          if (Math.abs(voiceoverEl.currentTime) < 0.03) return res();
          voiceoverEl.addEventListener('seeked', res, { once: true });
          voiceoverEl.currentTime = 0;
          setTimeout(res, 300);
        });
      }

      renderSingleFrame(0);
      recorder.start(120);
      startWall = performance.now();

      if (voiceoverEl) {
        await voiceoverEl.play().catch(() => {});
      }

      const tick = () => {
        if (finished) return;
        const elapsed = (performance.now() - startWall) / 1000;
        const cur = voiceoverEl && !voiceoverEl.paused ? Math.max(voiceoverEl.currentTime, elapsed * 0.995) : elapsed;
        const clamped = Math.min(totalDuration, cur);

        renderSingleFrame(clamped);

        const percent = Math.min(100, Math.round((clamped / Math.max(0.1, totalDuration)) * 100));
        onProgress?.({ percent, currentTime: clamped, duration: totalDuration, etaSec: Math.max(0, totalDuration - clamped) });

        const ended = voiceoverEl
          ? voiceoverEl.ended || clamped >= totalDuration - 0.04 || elapsed >= totalDuration + 1.4
          : elapsed >= totalDuration;

        if (ended) {
          if (recorder.state === 'recording') {
            renderSingleFrame(totalDuration);
            setTimeout(() => {
              if (!finished && recorder.state === 'recording') recorder.stop();
            }, 180);
          }
          return;
        }
        rafId = requestAnimationFrame(tick);
      };

      timerId = setInterval(() => {
        if (finished) return;
        const elapsed = (performance.now() - startWall) / 1000;
        const cur = voiceoverEl ? voiceoverEl.currentTime : elapsed;
        if (cur >= totalDuration - 0.04 || elapsed >= totalDuration + 1.5) {
          if (recorder.state === 'recording') {
            renderSingleFrame(totalDuration);
            recorder.stop();
          }
        }
      }, 220);

      rafId = requestAnimationFrame(tick);
    } catch (err) {
      if (!finished) {
        finished = true;
        cleanup();
        reject(err);
      }
    }
  });
}

export function formatFileSize(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
