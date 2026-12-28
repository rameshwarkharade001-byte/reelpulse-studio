# ReelPulse Studio

**100% client-side Auto-Reels & Viral Caption Generator for YouTube Shorts, Instagram Reels, and video editors.**

ReelPulse Studio runs entirely inside your browser using HTML5 Canvas, Web Audio API, and MediaRecorder. There is no backend server, no paid API, no cloud upload queue, and no fragile FFmpeg.wasm `SharedArrayBuffer` requirement — making it fast and reliable on both desktop and mobile browsers and deployable directly on Vercel free tier.

---

## Key Features

- **Media Input & 9:16 Vertical Canvas Preview**
  - Upload MP4, WebM, or MOV video clips with `Cover Fill` or cinematic `Fit + Blur BG` framing for horizontal 16:9 clips.
  - Or upload voiceover/music audio paired with a custom background image or 6 animated canvas gradient backdrops.
  - Built-in **Demo Reel** generator synthesizes a real studio audio track (WAV PCM) so you can preview waveform sync, animations, and full export with zero file uploads.
  - Interactive scaled `1080×1920` canvas preview with play/pause, loop, speed controls, fullscreen, audio waveform scrubber, and vertical drag-to-reposition captions.

- **Viral Animated Captions Engine**
  - **Auto-Chunker**: Paste any script and automatically split it into punchy 1–5 word blocks (default 3) with speech-weighted, punctuation-aware timing synced to your media duration.
  - **SRT / VTT Import & Export**: Load standard `.srt`/`.vtt` timestamped files or paste cues directly, edit blocks inline (split, add, delete, adjust start/end timestamps), shift global timing offset (`-2.5s` to `+2.5s`), and export `.srt` subtitles anytime.
  - **4 One-Click Viral Presets**:
    - `Hormozi Bold` — Heavy black outline, uppercase display, yellow/white active pop-in highlight
    - `Neon Cyber` — Cyan and crimson-magenta dual-pass kinetic neon glow
    - `Minimal Glass` — Frosted translucent glass card with active highlight pill
    - `Fire Red` — Ultra-bold condensed impact type with skewed crimson active word badge

- **Retention Boosters**
  - Animated progress bar (`Off`, `Top`, `Bottom`, `Both`) with custom color and height controls.
  - Subtle Auto-Zoom / Ken Burns motion (`Zoom In`, `Zoom Out`, `Pulse & Pan`) with intensity slider.
  - Live Web Audio equalizer waveform overlay synced to playback audio.
  - Contrast vignette toggle for crisp caption readability over bright footage.
  - Preview-only **Safe-Zone Overlay Guides** (`Instagram Reels`, `YouTube Shorts`, `TikTok`) — automatically excluded during video export.

- **1-Click Local Render & Download**
  - Real-time local encoding via `canvas.captureStream()` + Web Audio `MediaStreamDestination` + `MediaRecorder`.
  - Automatically negotiates native **MP4 (H.264/AAC)** where supported (modern Chrome/Edge/Safari) or **WebM (VP9/VP8/Opus)**.
  - Selectable resolution (`1080×1920 HD` or `720×1280 Fast`), frame rate (`30` or `60 fps`), and bitrate (`4–14 Mbps`).
  - Live progress ring, ETA, cancel button, inline video preview player, and one-click download.

---

## Local Development

```bash
npm install
npm run dev
```

Build and preview the production bundle locally:

```bash
npm run build
npm run preview
```

---

## Deploy on Vercel (Free Tier)

1. Push this repository to GitHub.
2. Import the repository into Vercel.
3. Vercel automatically detects Vite via `vercel.json` (`npm run build` -> `dist/`).
4. Zero environment variables required.

---

## Project Structure

```text
reelpulse-studio/
├── index.html               # HTML shell, SEO meta tags, Google Fonts
├── vite.config.js           # Vite production build config
├── vercel.json              # Vercel static routing & security headers
├── package.json             # Zero runtime dependencies (Vite devDependency only)
└── src/
    ├── main.js              # Landing view, studio workspace, state & shortcuts
    ├── styles/
    │   └── main.css         # Dark glassmorphism design system & responsive layout
    ├── ui/
    │   └── icons.js         # Monochrome inline SVG icon library
    └── engine/
        ├── presets.js       # 4 viral caption presets & animated gradients
        ├── captions.js      # Auto-chunker, SRT/VTT parser & exporter
        ├── audio.js         # Web Audio graph, waveform peaks & WAV demo synth
        ├── renderer.js      # 1080x1920 HTML5 Canvas compositor
        └── exporter.js      # MediaRecorder + captureStream local video exporter
```

---

## Keyboard Shortcuts

| Key | Action |
| :--- | :--- |
| `Space` | Play / Pause |
| `←` / `→` | Seek ±1 second |
| `S` | Toggle Safe-Zone Overlay |
| `R` | Jump to Start |

---

## License

Licensed under the [MIT License](LICENSE).
