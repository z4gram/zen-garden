/**
 * Graphics quality. "Auto" (the default) starts from a guess based on the
 * graphics card, then watches how smoothly the game runs and steps down if it
 * struggles. Players can also pick High, Medium or Low themselves.
 *
 * Most settings change instantly; the ground detail under the rice terraces is
 * decided when the game loads (it uses the level remembered from last time).
 */
const KEY = 'zen-garden-quality-v1';

export const LEVELS = {
  // pixels: the most pixels drawn per frame, so big and high-resolution (1440p/4K) screens
  // don't cost many times more than a normal one (the picture is scaled up smoothly)
  high: { label: 'High', pixels: 2.4e6, pixelRatio: 2, ao: true, bloom: true, shadow: 4096, moss: 1, grass: 1, terraceGrid: 0.25 },
  medium: { label: 'Medium', pixels: 1.6e6, pixelRatio: 1.5, ao: false, bloom: true, shadow: 2048, moss: 0.55, grass: 0.6, terraceGrid: 0.5 },
  low: { label: 'Low', pixels: 0.9e6, pixelRatio: 1.25, ao: false, bloom: false, shadow: 1024, moss: 0.25, grass: 0.35, terraceGrid: 0.5 },
};
const ORDER = ['high', 'medium', 'low'];

function load() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {
    return {};
  }
}

/** A first guess from the graphics card's name: phones and built-in laptop graphics start lower. */
function guessLevel() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    const dbg = gl && gl.getExtension('WEBGL_debug_renderer_info');
    const name = (dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : '').toLowerCase();
    gl && gl.getExtension('WEBGL_lose_context')?.loseContext(); // only needed for the name
    if (/mobile|android|iphone|ipad/i.test(navigator.userAgent) || /mali|adreno|powervr|swiftshader|llvmpipe|basic render/.test(name)) return 'low';
    if (/intel|uhd|iris|radeon\(tm\) graphics|vega \d+ graphics/.test(name)) return 'medium';
    return 'high';
  } catch {
    return 'medium';
  }
}

export class Quality {
  constructor() {
    const saved = load();
    this.choice = saved.choice || 'auto'; // 'auto' or a level name
    // Auto starts one level above where it settled last time (never above the first guess),
    // so a one-off slow moment doesn't keep the garden on a lower setting forever
    const guess = guessLevel();
    const last = ORDER.indexOf(saved.autoLevel);
    this.autoLevel = last < 0 ? guess : ORDER[Math.max(ORDER.indexOf(guess), last - 1)];
    this.listeners = [];
    this.frames = [];
    this.calm = 0;
  }

  /** The level in use right now. */
  get level() {
    return this.choice === 'auto' ? this.autoLevel : this.choice;
  }

  get settings() {
    return LEVELS[this.level];
  }

  save() {
    localStorage.setItem(KEY, JSON.stringify({ choice: this.choice, autoLevel: this.autoLevel }));
  }

  /** Called whenever the level changes (the game applies the new settings). */
  onChange(fn) {
    this.listeners.push(fn);
  }

  set(choice) {
    this.choice = choice;
    this.frames.length = 0;
    this.calm = 0;
    this.save();
    for (const fn of this.listeners) fn(this);
  }

  /**
   * Auto mode: keeps an eye on how long frames take. If the game runs below
   * about 40 frames a second for a few seconds, it steps down one level.
   * dt is the real time since the last drawn frame, in seconds.
   */
  watch(dt) {
    if (this.choice !== 'auto') return;
    // Only judge while the game is the window in front: browsers draw background
    // windows slowly on purpose, which would look like a slow computer.
    if (dt <= 0 || dt > 0.5 || document.visibilityState !== 'visible' || !document.hasFocus()) {
      this.frames.length = 0;
      this.calm = 0;
      return;
    }
    this.calm += dt;
    if (this.calm < 3) return; // let things settle after loading or a change
    this.frames.push(dt);
    if (this.frames.length < 150) return;
    // the typical frame (the middle one), so a few one-off hitches don't count
    const typical = this.frames.slice().sort((a, b) => a - b)[this.frames.length >> 1];
    this.frames.length = 0;
    const i = ORDER.indexOf(this.autoLevel);
    if (typical > 1 / 40 && i < ORDER.length - 1) {
      this.autoLevel = ORDER[i + 1];
      this.calm = 0;
      this.save();
      for (const fn of this.listeners) fn(this);
    }
  }
}
