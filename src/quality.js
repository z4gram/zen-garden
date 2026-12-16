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
  // post: false draws straight to the screen (no glow/colour-grade passes). Those extra
  // full-screen passes are what old phone and tablet graphics chips struggle with most.
  low: { label: 'Low', pixels: 0.9e6, pixelRatio: 1.25, ao: false, bloom: false, post: false, shadow: 1024, moss: 0.25, grass: 0.35, terraceGrid: 0.5 },
  lowest: { label: 'Lowest', pixels: 0.45e6, pixelRatio: 1, ao: false, bloom: false, post: false, shadow: 512, moss: 0.1, grass: 0.15, terraceGrid: 0.5 },
};
for (const l of Object.values(LEVELS)) l.post ??= true;
// forest: share of distant forest trees drawn; treeShadows: forest trees cast shadows;
// rocks: share of the scanned rocks' triangles kept (decided at load)
Object.assign(LEVELS.high, { forest: 1, treeShadows: true, rocks: 1 });
Object.assign(LEVELS.medium, { forest: 1, treeShadows: true, rocks: 0.5 });
Object.assign(LEVELS.low, { forest: 0.8, treeShadows: false, rocks: 0.2 });
Object.assign(LEVELS.lowest, { forest: 0.5, treeShadows: false, rocks: 0.08 });
const ORDER = ['high', 'medium', 'low', 'lowest'];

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
    const mobile = /mobile|android|iphone|ipad/i.test(navigator.userAgent) || /mali|adreno|powervr/.test(name);
    // old or budget phones/tablets: few processor cores or little memory
    const weak = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 2;
    if (/swiftshader|llvmpipe|basic render/.test(name) || (mobile && weak)) return 'lowest';
    if (mobile) return 'low';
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
    this.calm = this.judged = 0;
    this.save();
    for (const fn of this.listeners) fn(this);
  }

  /**
   * Auto mode: keeps an eye on how long frames take. If the game runs below
   * about 40 frames a second for a few seconds, it steps down one level
   * (two if it is very slow, under about 20).
   * dt is the real time since the last drawn frame, in seconds.
   */
  watch(dt) {
    if (this.choice !== 'auto') return;
    // Only judge while the game is the window in front: browsers draw background
    // windows slowly on purpose, which would look like a slow computer.
    if (dt <= 0 || dt > 0.5 || document.visibilityState !== 'visible' || !document.hasFocus()) {
      this.frames.length = 0;
      this.calm = this.judged = 0;
      return;
    }
    this.calm += dt;
    if (this.calm < 3) return; // let things settle after loading or a change
    this.frames.push(dt);
    this.judged = (this.judged || 0) + dt;
    // judge every 150 frames, or every 4 seconds on a slow device
    if (this.frames.length < 150 && this.judged < 4) return;
    this.judged = 0;
    // the typical frame (the middle one), so a few one-off hitches don't count
    const typical = this.frames.slice().sort((a, b) => a - b)[this.frames.length >> 1];
    this.frames.length = 0;
    const i = ORDER.indexOf(this.autoLevel);
    if (typical > 1 / 40 && i < ORDER.length - 1) {
      this.autoLevel = ORDER[Math.min(ORDER.length - 1, i + (typical > 1 / 20 ? 2 : 1))];
      this.calm = 0;
      this.save();
      for (const fn of this.listeners) fn(this);
    }
  }
}
