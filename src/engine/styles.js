/**
 * 6 Trending AI Visual Styles (Pollinations.ai prompt enhancers),
 * 4 Kinetic Caption Styles, Ambient Audio Presets, and Sample Story Scripts.
 */

export const AI_STYLES = {
  horror: {
    id: 'horror',
    name: 'Dark Horror',
    subtitle: 'Eerie fog, haunted cinematic lighting',
    promptSuffix: 'dark horror cinematic film still, eerie volumetric fog, moody cold moonlight, unsettling shadows, photorealistic, high contrast, 35mm grain, atmospheric dread, no text, no watermark',
    accent: '#ef4444',
    palette: ['#050608', '#11151d', '#230d10'],
    glow: 'rgba(239, 68, 68, 0.25)',
    tint: 'rgba(8, 12, 18, 0.28)',
    defaultAmbient: 'horror-drone',
    defaultShake: 24,
    defaultGrain: 28,
    defaultVignette: 72,
    defaultCaptionStyle: 'bold-pop',
    swatch: 'linear-gradient(145deg, #0b0d13 0%, #1c1117 60%, #3a0f14 100%)'
  },
  cartoon3d: {
    id: 'cartoon3d',
    name: '3D Storytime / Cartoon',
    subtitle: 'Expressive stylized 3D animated art',
    promptSuffix: 'expressive 3d animated movie still, vibrant stylized cartoon render, Pixar-inspired cinematic lighting, rich subsurface scattering, crisp depth of field, detailed textures, dramatic composition, no text, no watermark',
    accent: '#f97316',
    palette: ['#0e1320', '#1d243b', '#331c10'],
    glow: 'rgba(249, 115, 22, 0.35)',
    tint: 'rgba(0, 0, 0, 0.08)',
    defaultAmbient: 'lofi',
    defaultShake: 0,
    defaultGrain: 6,
    defaultVignette: 32,
    defaultCaptionStyle: 'bold-pop',
    swatch: 'linear-gradient(145deg, #1b2442 0%, #2e1d36 55%, #5e2a0f 100%)'
  },
  anime: {
    id: 'anime',
    name: 'Anime',
    subtitle: 'High-detail anime key visual',
    promptSuffix: 'high-detail anime key visual illustration, dramatic rim lighting, expressive atmospheric sky, crisp cel shading, cinematic composition, Makoto Shinkai quality background art, no text, no watermark',
    accent: '#38bdf8',
    palette: ['#07101f', '#12213d', '#241428'],
    glow: 'rgba(56, 189, 248, 0.32)',
    tint: 'rgba(6, 12, 24, 0.14)',
    defaultAmbient: 'lofi',
    defaultShake: 8,
    defaultGrain: 10,
    defaultVignette: 42,
    defaultCaptionStyle: 'neon-edge',
    swatch: 'linear-gradient(145deg, #0a1f3d 0%, #143252 55%, #3d1d34 100%)'
  },
  cyberpunk: {
    id: 'cyberpunk',
    name: 'Cyberpunk / Tech',
    subtitle: 'Neon futuristic, dark moody rain',
    promptSuffix: 'cyberpunk futuristic sci-fi scene, rain-slicked neon reflections, dark moody atmosphere, glowing cyan and orange holographic accents, anamorphic lens flare, ultra detailed cinematic render, no text, no watermark',
    accent: '#10b981',
    palette: ['#050b10', '#0a1d24', '#1f100a'],
    glow: 'rgba(16, 185, 129, 0.32)',
    tint: 'rgba(4, 14, 18, 0.18)',
    defaultAmbient: 'tech-pulse',
    defaultShake: 6,
    defaultGrain: 14,
    defaultVignette: 52,
    defaultCaptionStyle: 'neon-edge',
    swatch: 'linear-gradient(145deg, #071f24 0%, #0b2c2a 55%, #33190a 100%)'
  },
  motivation: {
    id: 'motivation',
    name: 'Dark Motivation',
    subtitle: 'Luxury moody monochrome & gold',
    promptSuffix: 'dark luxury motivational photography, moody high-contrast monochrome with subtle warm gold rim lighting, stoic cinematic silhouette, dramatic chiaroscuro shadows, sharp focus, ultra clean editorial composition, no text, no watermark',
    accent: '#f59e0b',
    palette: ['#09090b', '#181512', '#261d0e'],
    glow: 'rgba(245, 158, 11, 0.3)',
    tint: 'rgba(10, 8, 6, 0.24)',
    defaultAmbient: 'lofi',
    defaultShake: 0,
    defaultGrain: 18,
    defaultVignette: 64,
    defaultCaptionStyle: 'gold-authority',
    swatch: 'linear-gradient(145deg, #0d0d10 0%, #1c1914 55%, #4a350e 100%)'
  },
  documentary: {
    id: 'documentary',
    name: 'Cinematic Documentary',
    subtitle: 'Photorealistic 8k film still',
    promptSuffix: 'photorealistic 8k cinematic documentary film still, natural dramatic golden-hour lighting, authentic textures, Leica 35mm photography, shallow depth of field, rich dynamic range, no text, no watermark',
    accent: '#10b981',
    palette: ['#0b0d0f', '#1a2126', '#211c17'],
    glow: 'rgba(148, 163, 184, 0.26)',
    tint: 'rgba(0, 0, 0, 0.16)',
    defaultAmbient: 'none',
    defaultShake: 0,
    defaultGrain: 16,
    defaultVignette: 48,
    defaultCaptionStyle: 'glass-subtitle',
    swatch: 'linear-gradient(145deg, #161d24 0%, #24292e 55%, #2b241c 100%)'
  }
};

export const CAPTION_STYLES = {
  'bold-pop': {
    id: 'bold-pop',
    name: 'Bold Pop',
    fontFamily: '"Montserrat", "Arial Black", Impact, sans-serif',
    fontWeight: 900,
    uppercase: true,
    baseSize916: 78,
    baseSize169: 68,
    textColor: '#ffffff',
    activeColor: '#f97316',
    strokeColor: '#000000',
    strokeWidth: 13,
    shadowColor: 'rgba(0, 0, 0, 0.9)',
    shadowBlur: 20,
    boxBg: null,
    boxBorder: null,
    activePillBg: null,
    glowColor: null,
    popScale: 1.16
  },
  'gold-authority': {
    id: 'gold-authority',
    name: 'Gold Authority',
    fontFamily: '"Anton", Impact, "Arial Black", sans-serif',
    fontWeight: 400,
    uppercase: true,
    baseSize916: 86,
    baseSize169: 74,
    textColor: '#f4f4f5',
    activeColor: '#facc15',
    strokeColor: '#09090b',
    strokeWidth: 12,
    shadowColor: 'rgba(0, 0, 0, 0.92)',
    shadowBlur: 22,
    boxBg: null,
    boxBorder: null,
    activePillBg: null,
    glowColor: 'rgba(250, 204, 21, 0.35)',
    popScale: 1.14
  },
  'neon-edge': {
    id: 'neon-edge',
    name: 'Neon Edge',
    fontFamily: '"Space Grotesk", "Montserrat", sans-serif',
    fontWeight: 700,
    uppercase: true,
    baseSize916: 74,
    baseSize169: 64,
    textColor: '#f4f4f5',
    activeColor: '#10b981',
    strokeColor: '#05070a',
    strokeWidth: 9,
    shadowColor: 'rgba(16, 185, 129, 0.5)',
    shadowBlur: 22,
    boxBg: null,
    boxBorder: null,
    activePillBg: 'rgba(16, 185, 129, 0.16)',
    glowColor: '#10b981',
    popScale: 1.14
  },
  'glass-subtitle': {
    id: 'glass-subtitle',
    name: 'Glass Subtitle',
    fontFamily: '"Inter", system-ui, sans-serif',
    fontWeight: 700,
    uppercase: false,
    baseSize916: 54,
    baseSize169: 46,
    textColor: 'rgba(244, 244, 245, 0.92)',
    activeColor: '#f97316',
    strokeColor: 'rgba(0,0,0,0)',
    strokeWidth: 0,
    shadowColor: 'rgba(0, 0, 0, 0.55)',
    shadowBlur: 24,
    boxBg: 'rgba(9, 9, 11, 0.78)',
    boxBorder: 'rgba(255, 255, 255, 0.16)',
    activePillBg: 'rgba(249, 115, 22, 0.2)',
    glowColor: null,
    popScale: 1.07
  }
};

export const AMBIENT_TRACKS = [
  { id: 'none', name: 'None', desc: 'Voiceover only (silence)' },
  { id: 'horror-drone', name: 'Dark Horror Drone', desc: 'Deep sub-bass & eerie wind swells' },
  { id: 'lofi', name: 'Lo-Fi Ambient', desc: 'Warm minor chords & soft pulse' },
  { id: 'tech-pulse', name: 'Tech Pulse', desc: 'Subtle rhythmic synth pulse' }
];

export const SAMPLE_SCRIPTS = {
  horror: {
    title: 'The Midnight Corridor',
    styleId: 'horror',
    aspect: '9:16',
    script: `At 3:14 AM, the hallway lights blinked out one by one.
Every door on the fourth floor stood slightly ajar, breathing cold air into the dark.
A slow rhythmic knock echoed from the end of the corridor, closer with every breath.
When I raised my flashlight, the reflection in the glass wasn't standing behind me.
It was already waiting at the door.`
  },
  motivation: {
    title: 'Built In Silence',
    styleId: 'motivation',
    aspect: '9:16',
    script: `Nobody claps while you are building in the dark.
They only see the trophy after ten thousand quiet mornings.
Cut the noise, protect your focus, and stop announcing every move.
Mastery is not loud. It is relentless, disciplined, and impossible to ignore.`
  },
  cyberpunk: {
    title: 'Cities After Rain',
    styleId: 'cyberpunk',
    aspect: '16:9',
    script: `In the year 2089, neon replaced the stars above the lower sectors.
Every skyscraper pulsed with encrypted traffic, humming softly beneath an endless silver rain.
Inside a basement workshop glowing amber and emerald, engineers wired neural glass directly to human memory.
One clean signal was all it took to wake the sleeping grid across the bay.`
  }
};
