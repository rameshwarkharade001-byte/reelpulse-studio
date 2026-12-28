/**
 * Viral Caption Presets, Animated Gradient Backgrounds, and Demo Project Defaults.
 */

export const CAPTION_PRESETS = {
  hormozi: {
    id: 'hormozi',
    name: 'Hormozi Bold',
    tagline: 'Yellow/white pop, heavy black stroke',
    fontFamily: '"Montserrat", "Arial Black", Impact, sans-serif',
    fontWeight: 900,
    uppercase: true,
    fontSize: 82,
    lineHeight: 1.16,
    letterSpacing: 1,
    textColor: '#ffffff',
    activeColor: '#facc15',
    altActiveColor: '#22c55e',
    strokeColor: '#000000',
    strokeWidth: 14,
    shadowColor: 'rgba(0, 0, 0, 0.85)',
    shadowBlur: 18,
    shadowOffsetY: 9,
    glowColor: null,
    glowBlur: 0,
    containerBg: null,
    containerBorder: null,
    containerRadius: 0,
    wordPillBg: null,
    wordPillActiveBg: null,
    skewDeg: 0,
    popScale: 1.18,
    sampleWords: ['STOP', 'SCROLLING', 'NOW']
  },
  neon: {
    id: 'neon',
    name: 'Neon Cyber',
    tagline: 'Cyan & magenta kinetic glow',
    fontFamily: '"Space Grotesk", "Montserrat", sans-serif',
    fontWeight: 700,
    uppercase: true,
    fontSize: 78,
    lineHeight: 1.18,
    letterSpacing: 2,
    textColor: '#e2f8ff',
    activeColor: '#22d3ee',
    altActiveColor: '#f43f5e',
    strokeColor: '#040812',
    strokeWidth: 10,
    shadowColor: 'rgba(34, 211, 238, 0.45)',
    shadowBlur: 24,
    shadowOffsetY: 0,
    glowColor: '#22d3ee',
    glowBlur: 32,
    altGlowColor: '#f43f5e',
    containerBg: null,
    containerBorder: null,
    containerRadius: 0,
    wordPillBg: null,
    wordPillActiveBg: 'rgba(244, 63, 94, 0.14)',
    skewDeg: 0,
    popScale: 1.16,
    sampleWords: ['BUILT', 'FOR', 'SPEED']
  },
  glass: {
    id: 'glass',
    name: 'Minimal Glass',
    tagline: 'Frosted pill card, clean editorial',
    fontFamily: '"Space Grotesk", "Inter", system-ui, sans-serif',
    fontWeight: 700,
    uppercase: false,
    fontSize: 68,
    lineHeight: 1.24,
    letterSpacing: 0,
    textColor: 'rgba(248, 250, 252, 0.88)',
    activeColor: '#ffffff',
    altActiveColor: '#38bdf8',
    strokeColor: 'rgba(0,0,0,0)',
    strokeWidth: 0,
    shadowColor: 'rgba(0, 0, 0, 0.42)',
    shadowBlur: 28,
    shadowOffsetY: 12,
    glowColor: null,
    glowBlur: 0,
    containerBg: 'rgba(10, 14, 23, 0.74)',
    containerBorder: 'rgba(255, 255, 255, 0.2)',
    containerRadius: 34,
    wordPillBg: null,
    wordPillActiveBg: 'rgba(34, 211, 238, 0.24)',
    skewDeg: 0,
    popScale: 1.09,
    sampleWords: ['Clean', 'modern', 'storytelling']
  },
  firered: {
    id: 'firered',
    name: 'Fire Red',
    tagline: 'High-retention angled badge pop',
    fontFamily: '"Anton", Impact, "Arial Black", sans-serif',
    fontWeight: 400,
    uppercase: true,
    fontSize: 90,
    lineHeight: 1.15,
    letterSpacing: 2,
    textColor: '#ffffff',
    activeColor: '#ffffff',
    altActiveColor: '#fef08a',
    strokeColor: '#09090b',
    strokeWidth: 13,
    shadowColor: 'rgba(0, 0, 0, 0.9)',
    shadowBlur: 20,
    shadowOffsetY: 10,
    glowColor: 'rgba(239, 68, 68, 0.65)',
    glowBlur: 22,
    containerBg: null,
    containerBorder: null,
    containerRadius: 0,
    wordPillBg: null,
    wordPillActiveBg: '#dc2626',
    skewDeg: -5,
    popScale: 1.19,
    sampleWords: ['WATCH', 'THIS', 'TRICK']
  }
};

export const GRADIENT_BACKGROUNDS = [
  {
    id: 'obsidian-cyan',
    name: 'Obsidian Cyan',
    base: ['#05080f', '#0a1628', '#060a14'],
    orb1: 'rgba(34, 211, 238, 0.36)',
    orb2: 'rgba(244, 63, 94, 0.24)',
    orb3: 'rgba(14, 165, 233, 0.18)',
    preview: 'linear-gradient(155deg, #061826 0%, #090d16 55%, #230c18 100%)'
  },
  {
    id: 'carbon-flame',
    name: 'Carbon Flame',
    base: ['#090606', '#1c0b0b', '#09070a'],
    orb1: 'rgba(239, 68, 68, 0.38)',
    orb2: 'rgba(245, 158, 11, 0.28)',
    orb3: 'rgba(220, 38, 38, 0.16)',
    preview: 'linear-gradient(155deg, #270b0b 0%, #0c090a 55%, #261606 100%)'
  },
  {
    id: 'gold-midnight',
    name: 'Gold Midnight',
    base: ['#06070a', '#11131a', '#090704'],
    orb1: 'rgba(250, 204, 21, 0.28)',
    orb2: 'rgba(245, 158, 11, 0.2)',
    orb3: 'rgba(56, 189, 248, 0.16)',
    preview: 'linear-gradient(155deg, #1b1606 0%, #090b12 52%, #0c1722 100%)'
  },
  {
    id: 'deep-emerald',
    name: 'Deep Emerald',
    base: ['#030807', '#071b18', '#05090d'],
    orb1: 'rgba(16, 185, 129, 0.32)',
    orb2: 'rgba(34, 211, 238, 0.24)',
    orb3: 'rgba(52, 211, 153, 0.14)',
    preview: 'linear-gradient(155deg, #07221c 0%, #060b0f 55%, #071e2b 100%)'
  },
  {
    id: 'slate-studio',
    name: 'Slate Studio',
    base: ['#07090e', '#141a26', '#0a0d14'],
    orb1: 'rgba(148, 163, 184, 0.24)',
    orb2: 'rgba(56, 189, 248, 0.2)',
    orb3: 'rgba(244, 244, 245, 0.08)',
    preview: 'linear-gradient(155deg, #192231 0%, #0b0e14 55%, #111827 100%)'
  },
  {
    id: 'sunset-noir',
    name: 'Sunset Noir',
    base: ['#0b0708', '#220f17', '#0b0812'],
    orb1: 'rgba(251, 113, 133, 0.35)',
    orb2: 'rgba(251, 146, 60, 0.28)',
    orb3: 'rgba(56, 189, 248, 0.16)',
    preview: 'linear-gradient(155deg, #2a1019 0%, #0d090e 52%, #29160a 100%)'
  }
];

export const PROGRESS_COLORS = [
  { id: 'cyan', label: 'Cyan', colors: ['#06b6d4', '#22d3ee'] },
  { id: 'gold', label: 'Amber', colors: ['#f59e0b', '#facc15'] },
  { id: 'red', label: 'Crimson', colors: ['#dc2626', '#fb7185'] },
  { id: 'emerald', label: 'Emerald', colors: ['#10b981', '#34d399'] },
  { id: 'white', label: 'Pure White', colors: ['#cbd5e1', '#ffffff'] }
];

export const DEMO_SCRIPT = `Most editors waste two hours syncing captions by hand.
With ReelPulse Studio, everything runs right inside your browser.
Zero cloud uploads. Zero watermarks. Zero server lag.
Drop your video, pick a viral preset, and export in full HD.`;

export const DEFAULT_DEMO_DURATION = 16.0;
