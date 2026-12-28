# ReelPulse Studio — AI Text-to-Video & Voiceover-to-Video Studio

A 100% client-side, zero-backend **AI Text-to-Video & Voiceover-to-Video Studio** for YouTube Shorts, Instagram Reels, and long-form YouTube creators. Runs entirely in the browser with **zero paid API keys**, **zero server queues**, and **one-click Vercel free-tier deployment**.

---

## Core Capabilities

### 1. Two Video Generation Modes + Dual Aspect Ratios
- **Script-to-Video (Any Length):** Paste a 30-second Reel hook or a multi-minute YouTube story script. The engine splits it into sentence-aware timed visual scenes (1–2 sentences per scene) with editable narration, duration, visual prompts, and motion direction.
- **Voiceover-to-Video:** Upload an audio voiceover (`MP3`, `WAV`, `M4A`, `OGG`) alongside your script. ReelPulse decodes the exact audio duration and automatically syncs every generated scene and caption block across the full timeline.
- **Aspect Ratio Toggle:** Instant switching between **`9:16` (`1080×1920` Shorts/Reels)** and **`16:9` (`1920×1080` YouTube Long-Form)** (plus fast `720p` draft export options).

### 2. Free Real AI Visuals (Pollinations.ai) + Zero-Taint Pipeline
Generates unique scene imagery directly from **`https://image.pollinations.ai/prompt/{encodedPrompt}?width={w}&height={h}&nologo=true&seed={seed}`** using CORS-safe `fetch` → `Blob` → `blob:` object URLs so HTML5 Canvas export **never** hits CORS tainting errors.
- Includes automatic retry backoff (honoring `Retry-After` on HTTP `429`), per-scene concurrency throttling, and unique style-matched procedural atmospheric fallback art if offline or throttled.
- Per-scene **Regenerate Scene** (new random seed) and **Upload Custom Image** controls.

**6 One-Click Viral Style Presets:**
1. **Dark Horror** — Eerie volumetric fog, cold moonlight, subtle camera shake & drone audio
2. **3D Storytime / Cartoon** — Expressive stylized 3D animated scene lighting
3. **Anime** — High-detail anime key visual with dramatic rim light
4. **Cyberpunk / Tech** — Rain-slicked neon reflections and futuristic pulse audio
5. **Dark Motivation** — Moody luxury monochrome & gold rim lighting
6. **Cinematic Documentary** — Photorealistic 8K 35mm film still aesthetic

### 3. Real Motion, VFX & Dual-Track Web Audio Engine
- **Motion & Transitions:** Smooth per-scene Ken Burns (`zoom-in`, `zoom-out`, `pan-left`, `pan-right`, `pulse`), configurable crossfade transitions (`0.0s–1.2s`), optional Horror/Action camera shake, dark vignette, animated tiled 35mm film grain overlay, and sharp progress bar.
- **Kinetic Captions:** Toggleable on/off, `Word-by-Word` or `Phrase` mode, 4 caption styles (`Bold Pop`, `Gold Authority`, `Neon Edge`, `Glass Subtitle`), vertical position & font scale sliders, and preview-only safe-zone guides.
- **Procedural Ambient Audio (Web Audio API):** Optional synthesized background soundscapes (`Dark Horror Drone`, `Lo-Fi Ambient`, `Tech Pulse`, or `None`) mixed cleanly with uploaded voiceover audio with independent volume sliders.

### 4. Local Full-Length Export (`MediaRecorder`)
- Real-time canvas playback preview with click-to-play, prev/next scene navigation, and multi-scene thumbnail timeline scrubbing.
- 1-click **Render & Download Video** (`MP4` H.264/AAC where supported natively, else `WebM` VP9/VP8/Opus) with circular/linear progress, ETA, cancel button, inline video preview, and `.SRT` subtitle download.

---

## Local Development

```bash
npm install
npm run dev
```

Build and preview the production bundle:

```bash
npm run build
npm run preview
```

---

## Deploy on Vercel (Free Tier)

1. Push to GitHub.
2. Import the repository into Vercel.
3. `vercel.json` configures Vite static output (`npm run build` → `dist/`) with zero environment variables required.

---

## Project Structure

```text
reelpulse-studio/
├── index.html                   # Obsidian shell, metadata & Google Fonts
├── vite.config.js               # Static Vite build configuration
├── vercel.json                  # Vercel SPA routing & security headers
├── package.json                 # Zero runtime dependencies (Vite dev only)
└── src/
    ├── main.js                  # Landing view, studio workspace & state
    ├── styles/
    │   └── main.css             # Veltrix-inspired obsidian design system
    ├── ui/
    │   └── icons.js             # Monochrome inline SVG icon library
    └── engine/
        ├── styles.js            # 6 AI style presets, caption styles & samples
        ├── scenes.js            # Script splitter, voiceover sync & SRT export
        ├── aiImages.js          # Pollinations.ai blob fetcher + fallback art
        ├── ambientAudio.js      # Dual-track Web Audio voiceover + soundscapes
        ├── renderer.js          # 9:16/16:9 Canvas VFX & caption compositor
        └── exporter.js          # Zero-taint MediaRecorder video exporter
```

---

## Keyboard Shortcuts

| Key | Action |
| :--- | :--- |
| `Space` | Play / Pause |
| `[` / `]` | Previous / Next Scene |
| `←` / `→` | Seek ±2 seconds |
| `S` | Toggle Safe-Zone Guide |

---

## License

Licensed under the [MIT License](LICENSE).
