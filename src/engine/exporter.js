/**
 * In-Browser Video Export Engine (Canvas captureStream + Web Audio + MediaRecorder).
 * Zero FFmpeg.wasm / SharedArrayBuffer requirements — runs reliably on desktop and mobile browsers.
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

/**
 * Negotiate best natively supported MediaRecorder MIME type in the current browser.
 */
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

  return {
    supported: true,
    mimeType: '',
    ext: 'webm',
    label: 'WebM (Browser Default)'
  };
}

export function getExportCapabilities() {
  const hasRecorder = typeof MediaRecorder !== 'undefined';
  const testCanvas = document.createElement('canvas');
  const hasCapture = typeof testCanvas.captureStream === 'function';
  const mp4Native = hasRecorder && MP4_CANDIDATES.some((m) => MediaRecorder.isTypeSupported(m));
  const webmNative = hasRecorder && WEBM_CANDIDATES.some((m) => MediaRecorder.isTypeSupported(m));
  return { hasRecorder, hasCapture, mp4Native, webmNative };
}

/**
 * Render and record the reel canvas + synced audio into a downloadable Blob.
 */
export async function exportVideo({
  canvas,
  mediaEl,
  audioEngine,
  duration,
  fps = 30,
  width = 1080,
  height = 1920,
  bitrateMbps = 8,
  preferredFormat = 'auto',
  muted = false,
  renderSingleFrame,
  onProgress,
  signal
}) {
  const cap = getExportCapabilities();
  if (!cap.hasRecorder || !cap.hasCapture) {
    throw new Error('Your browser does not support Canvas MediaRecorder video export. Please try Chrome, Edge, Safari 16+, or Firefox.');
  }

  const format = detectBestMimeType(preferredFormat);
  const prevWidth = canvas.width;
  const prevHeight = canvas.height;
  const prevLoop = mediaEl ? mediaEl.loop : false;
  const prevRate = mediaEl ? mediaEl.playbackRate : 1;

  // Resize canvas to target export resolution
  canvas.width = width;
  canvas.height = height;

  const canvasStream = canvas.captureStream(fps);
  const tracks = [...canvasStream.getVideoTracks()];

  // Bind audio stream if media exists and isn't muted
  if (mediaEl && !muted && audioEngine) {
    audioEngine.ensureContext();
    audioEngine.connectElement(mediaEl);
    audioEngine.setVolume(1, false);
    const audioTracks = audioEngine.getExportAudioTracks();
    for (const at of audioTracks) {
      tracks.push(at);
    }
  }

  const combinedStream = new MediaStream(tracks);
  const options = {
    videoBitsPerSecond: Math.round(bitrateMbps * 1_000_000)
  };
  if (format.mimeType) options.mimeType = format.mimeType;

  let recorder;
  try {
    recorder = new MediaRecorder(combinedStream, options);
  } catch {
    recorder = new MediaRecorder(combinedStream);
  }

  const chunks = [];
  let finished = false;
  let rafId = 0;
  let timerId = 0;
  let exportStartWall = performance.now();
  let syntheticTime = 0;

  const safeCleanup = () => {
    cancelAnimationFrame(rafId);
    clearInterval(timerId);
    canvas.width = prevWidth;
    canvas.height = prevHeight;
    if (mediaEl) {
      mediaEl.loop = prevLoop;
      mediaEl.playbackRate = prevRate;
      mediaEl.pause();
    }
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
      safeCleanup();
      reject(new DOMException('Export canceled by user.', 'AbortError'));
    };

    if (signal) {
      if (signal.aborted) return abortHandler();
      signal.addEventListener('abort', abortHandler, { once: true });
    }

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    recorder.onerror = (ev) => {
      if (finished) return;
      finished = true;
      safeCleanup();
      reject(ev.error || new Error('MediaRecorder encountered an encoding error.'));
    };

    recorder.onstop = () => {
      if (signal) signal.removeEventListener('abort', abortHandler);
      if (finished) return;
      finished = true;
      safeCleanup();
      const mime = format.mimeType || recorder.mimeType || 'video/webm';
      const blob = new Blob(chunks, { type: mime });
      const ext = mime.includes('mp4') ? 'mp4' : 'webm';
      resolve({
        blob,
        mimeType: mime,
        ext,
        label: format.label,
        sizeBytes: blob.size,
        duration
      });
    };

    try {
      // Seek media cleanly to 0 before starting recorder
      if (mediaEl) {
        mediaEl.loop = false;
        mediaEl.playbackRate = 1;
        mediaEl.pause();
        await new Promise((res) => {
          if (Math.abs(mediaEl.currentTime) < 0.03) return res();
          const onSeeked = () => res();
          mediaEl.addEventListener('seeked', onSeeked, { once: true });
          mediaEl.currentTime = 0;
          setTimeout(res, 350);
        });
      }

      // Draw initial frame before recording begins
      renderSingleFrame(0, true);
      recorder.start(100);
      exportStartWall = performance.now();

      if (mediaEl) {
        await mediaEl.play().catch(() => {});
      }

      const tick = () => {
        if (finished) return;

        const elapsedWall = (performance.now() - exportStartWall) / 1000;
        if (mediaEl) {
          syntheticTime = mediaEl.currentTime || elapsedWall;
        } else {
          syntheticTime = elapsedWall;
        }

        const clampedT = Math.min(duration, syntheticTime);
        renderSingleFrame(clampedT, true);

        const pct = Math.min(100, Math.round((clampedT / duration) * 100));
        const remaining = Math.max(0, duration - clampedT);
        if (onProgress) onProgress({ percent: pct, currentTime: clampedT, duration, etaSec: remaining });

        const reachedEnd = mediaEl
          ? mediaEl.ended || clampedT >= duration - 0.04 || elapsedWall >= duration + 1.2
          : elapsedWall >= duration;

        if (reachedEnd) {
          if (recorder.state === 'recording') {
            renderSingleFrame(duration, true);
            setTimeout(() => {
              if (!finished && recorder.state === 'recording') {
                recorder.stop();
              }
            }, 160);
          }
          return;
        }
        rafId = requestAnimationFrame(tick);
      };

      // Heartbeat guard in case tab backgrounding throttles rAF
      timerId = setInterval(() => {
        if (finished) return;
        const elapsedWall = (performance.now() - exportStartWall) / 1000;
        const cur = mediaEl ? mediaEl.currentTime : elapsedWall;
        if (cur >= duration - 0.04 || elapsedWall >= duration + 1.5) {
          if (recorder.state === 'recording') {
            renderSingleFrame(duration, true);
            recorder.stop();
          }
        }
      }, 200);

      rafId = requestAnimationFrame(tick);
    } catch (err) {
      if (!finished) {
        finished = true;
        safeCleanup();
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
