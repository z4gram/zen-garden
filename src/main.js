import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { Sand } from './sand.js';
import { Stones } from './stones.js';
import { buildEnvironment } from './environment.js';
import { GardenAudio } from './audio.js';
import { Dust } from './effects.js';
import { Tools } from './tools.js';
import { Undo } from './undo.js';
import { saveGarden, loadGarden, clearSave } from './save.js';
import { MAX_STONES } from './config.js';
import { loadPhotoAssets } from './assets.js';
import { DayNight, timeName } from './daynight.js';
import { Quality } from './quality.js';

// ---------- Loading bar ----------
// The welcome screen shows a bar until everything is ready: photos and models downloaded,
// the world built, shaders prepared and the first frames drawn. Only then can you enter.
let loadShown = 0;
function loadProgress(amount, text) {
  loadShown = Math.max(loadShown, amount); // never jumps backwards
  document.getElementById('load-fill').style.transform = `scaleX(${Math.max(0.03, loadShown)})`;
  if (text) document.getElementById('load-text').textContent = text;
}
// every texture, sky and model loader reports here (the total grows as models find their textures)
THREE.DefaultLoadingManager.onProgress = (url, done, total) =>
  loadProgress(0.05 + 0.7 * (done / Math.max(total, 1)), 'Loading sky, stones and textures…');
const loadFailed = () => loadProgress(loadShown, 'Something went wrong while loading. Try reloading the page.');
window.addEventListener('error', loadFailed, { once: true });
window.addEventListener('unhandledrejection', loadFailed, { once: true });
loadProgress(0.05, 'Loading sky, stones and textures…');

const quality = new Quality(); // graphics level: Auto (default), High, Medium or Low

// ---------- Renderer ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 2000);
camera.position.set(0, 8.5, 15.5);

// The mouse moves an invisible "rig" camera freely. The real camera follows it,
// but slides in front of walls and roofs instead of passing through them
// (see updateCamera), so every angle stays clean - even from inside the house.
const rig = camera.clone();
const controls = new OrbitControls(rig, renderer.domElement);
controls.target.set(0, 0, -0.5);
controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE };
// touch screens: one finger is for the tools, two fingers turn and zoom the camera
controls.touches = { ONE: null, TWO: THREE.TOUCH.DOLLY_ROTATE };
const isTouch = window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 1;
if (isTouch) document.body.classList.add('touch');

/** Tall, narrow screens (phones held upright): widen the view so the whole garden fits. */
function fitView() {
  const a = window.innerWidth / window.innerHeight;
  const fov = a >= 1.25 ? 42 : Math.min(68, (2 * Math.atan((Math.tan((21 * Math.PI) / 180) * 1.25) / a) * 180) / Math.PI);
  camera.fov = rig.fov = fov;
  camera.aspect = rig.aspect = a;
  camera.updateProjectionMatrix();
  rig.updateProjectionMatrix();
}
fitView();
// held upright, start a little further back as well
if (window.innerWidth / window.innerHeight < 0.8) rig.position.set(0, 12.5, 20);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 1.5;
controls.maxDistance = 45;
controls.minPolarAngle = 0.05;
controls.maxPolarAngle = 1.55;

// ---------- Post-processing: the "camera lens" look ----------
// The render target uses 4x multisampling so edges stay smooth (no jaggies)
const composer = new EffectComposer(
  renderer,
  new THREE.WebGLRenderTarget(window.innerWidth * renderer.getPixelRatio(), window.innerHeight * renderer.getPixelRatio(), {
    type: THREE.HalfFloatType,
    samples: 4,
  })
);
composer.addPass(new RenderPass(scene, camera));

// Ambient occlusion: soft contact shadows where things meet (stones in sand, under bushes)
const gtao = new GTAOPass(scene, camera, window.innerWidth, window.innerHeight);
gtao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.5, thickness: 1.5, scale: 1.2, samples: 12, screenSpaceRadius: false });
gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
gtao.blendIntensity = 0.85;
// Leaves are flat cards with see-through edges; leave them out of the AO effect
// (it can't see the see-through parts and would draw dark boxes around them).
{
  const hide = gtao._overrideVisibility.bind(gtao);
  gtao._overrideVisibility = function () {
    hide();
    this.scene.traverse((o) => {
      if (o.userData.noAO && o.visible) {
        o.visible = false;
        this._visibilityCache.push(o);
      }
    });
  };
}
composer.addPass(gtao);

const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.14, 0.35, 2.0);
composer.addPass(bloom);
composer.addPass(new OutputPass());

// Colour grading: a little warmth, contrast, vignette and film grain
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uNight: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime; uniform float uNight; varying vec2 vUv;
    void main() {
      vec3 col = texture2D(tDiffuse, vUv).rgb;
      float l = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(vec3(l), col, 1.1);                       // saturation
      col = (col - 0.5) * 1.06 + 0.5;                     // contrast
      col *= mix(vec3(1.03, 1.0, 0.96), vec3(0.95, 0.99, 1.07), uNight); // warm by day, moonlit blue at night
      col = mix(col, col * vec3(0.92, 0.95, 1.06), smoothstep(0.35, 0.0, l)); // cool shadows
      float v = smoothstep(0.95, 0.3, length((vUv - 0.5) * vec2(1.1, 1.0)));
      col *= mix(0.7, 1.0, v);                            // vignette
      float g = fract(sin(dot(vUv * 1000.0 + fract(uTime) * 61.0, vec2(12.9898, 78.233))) * 43758.5453);
      col += (g - 0.5) * 0.02;                            // film grain
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }`,
});
composer.addPass(grade);

// ---------- World ----------
// phones and low quality load a smaller sky photo (the full 4K one is heavy on memory)
const photo = await loadPhotoAssets(renderer, { lightSky: isTouch || !quality.settings.post, rockDetail: quality.settings.rocks }); // null in the classic look
loadProgress(0.78, 'Growing the countryside…');
await nextPaint(); // let the bar show the new step before the heavy building work
const env = buildEnvironment(scene, renderer, photo, quality.settings);

/** Draws one frame: with the lens effects, or (lowest levels) straight to the screen. */
function draw() {
  if (quality.settings.post) composer.render();
  else renderer.render(scene, camera);
}

/** Puts the current graphics level into effect (most of it instantly). */
function applyQuality() {
  const s = quality.settings;
  const budget = Math.sqrt(s.pixels / (window.innerWidth * window.innerHeight));
  const pr = Math.min(window.devicePixelRatio, s.pixelRatio, budget);
  renderer.setPixelRatio(pr);
  composer.setPixelRatio(pr);
  composer.setSize(window.innerWidth, window.innerHeight);
  gtao.enabled = s.ao && s.post;
  bloom.enabled = s.bloom;
  env.setDetail(s);
}
applyQuality();
const audio = new GardenAudio();
const day = new DayNight({ env, renderer, bloom, grade, audio });
const sand = new Sand(scene, photo);
const inGarden = (x, z) => Math.abs(x) < 8 && Math.abs(z) < 5;
const dust = new Dust(
  scene,
  (x, z) => (inGarden(x, z) ? sand.heightAt(x, z) : -0.05),
  (x, z) => inGarden(x, z) && sand.deposit(x, z)
);

const saved = await loadGarden();
const hasSave = saved && sand.fromBytes(saved.sand);

const stones = new Stones(scene, sand, audio, dust, photo);
await stones.init();

function defaultGarden() {
  const layout = [
    { seed: 11, size: [1.25, 0.95, 1.0], p: [-3.4, 1, -1.2] },
    { seed: 27, size: [0.7, 0.6, 0.65], p: [-2.0, 1, 0.1] },
    { seed: 35, size: [0.45, 0.35, 0.5], p: [-4.4, 1, 0.3] },
    { seed: 48, size: [0.95, 0.55, 0.8], p: [3.8, 1, 1.4] },
    { seed: 52, size: [0.5, 0.45, 0.45], p: [4.9, 1, 0.5] },
  ];
  // Photo look: the same layout, made of real scanned rocks of matching size
  const scans = ['boulder_01/boulder_01', 'rock_moss_set_02/rock_moss_set_02_rock10', 'rock_moss_set_01/rock_moss_set_01_rock03', 'namaqualand_boulder_02/boulder_02', 'rock_moss_set_01/rock_moss_set_01_rock05'];
  layout.forEach((s, i) => {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, i * 1.7, 0));
    const rock = photo && photo.rockByKey.get(scans[i]);
    if (rock) {
      const b = rock.geometry.boundingBox;
      const biggest = Math.max(b.max.x - b.min.x, b.max.z - b.min.z) / 2;
      stones.add({ scan: scans[i], scale: Math.max(s.size[0], s.size[2]) / biggest, p: s.p, q: [q.x, q.y, q.z, q.w] });
    } else {
      stones.add({ ...s, q: [q.x, q.y, q.z, q.w] });
    }
  });
  stones.settle();
  rerakeAll();
}

/** Straight lines everywhere and rings around the stones (keeps mounds). */
function rerakeAll() {
  sand.blockers = stones.footprints();
  sand.fillLines();
  sand.ringAll(sand.blockers);
}

if (hasSave) {
  saved.stones.forEach((s) => stones.add(s));
  stones.settle(30);
} else {
  sand.clearAll();
  defaultGarden();
}
stones.changed = sand.changed = false;

// Prepare the shaders for everything in the world now, while the welcome screen is up,
// so nothing stutters the first time it comes into view (in parallel where the browser can)
// (tone mapping differs between drawing to the screen and into the post-processing
// buffer, so prepare the version that will actually be used)
loadProgress(0.86, 'Preparing the graphics…');
await nextPaint();
renderer.setRenderTarget(quality.settings.post ? composer.readBuffer : null);
const shadersReady = renderer.compileAsync(scene, camera).catch(() => {});
renderer.setRenderTarget(null);
// wait for the shaders, but never longer than 20 s (some browsers can't tell when they're done)
await Promise.race([shadersReady, new Promise((r) => setTimeout(r, 20000))]);
loadProgress(0.95, 'Almost ready…');

const undo = new Undo({ sand, stones, dust });
const tools = new Tools({ camera, dom: renderer.domElement, scene, sand, stones, audio, dust, undo });

// ---------- UI ----------
const $ = (id) => document.getElementById(id);

// In-game "are you sure?" box (browser pop-ups can be blocked)
function ask(message, yesLabel = 'Yes') {
  return new Promise((resolve) => {
    $('modal-text').textContent = message;
    $('modal-yes').textContent = yesLabel;
    $('modal').classList.remove('hidden');
    const done = (answer) => {
      $('modal').classList.add('hidden');
      $('modal-yes').onclick = $('modal-no').onclick = null;
      resolve(answer);
    };
    $('modal-yes').onclick = () => done(true);
    $('modal-no').onclick = () => done(false);
  });
}

const toolButtons = [...document.querySelectorAll('[data-tool]')];
// one line above the tools tells you what the chosen tool does
const TOOL_HINTS = {
  rake: 'Drag across the sand to rake lines',
  ripple: 'Drag to draw rippling rings',
  level: 'Drag to smooth the sand flat',
  pile: 'Hold to pour sand into a mound',
  dig: 'Hold to dig the sand away',
  stone: 'Drag a stone to lift it · scroll raises / lowers · Q / E turn · X remove',
};
if (isTouch) TOOL_HINTS.stone = 'Drag a stone · ▲ ▼ with another finger raise / lower it';
function selectTool(name) {
  tools.setTool(name);
  toolButtons.forEach((b) => b.classList.toggle('active', b.dataset.tool === name));
  $('size-wrap').style.display = name === 'stone' ? 'none' : '';
  $('add-stone').style.display = name === 'stone' ? '' : 'none';
  $('remove-stone').style.display = name === 'stone' && isTouch ? '' : 'none';
  $('lift-up').style.display = $('lift-down').style.display = name === 'stone' && isTouch ? '' : 'none';
  $('undo').classList.toggle('compact', name === 'stone' && isTouch); // that row is full on phones
  $('tool-hint').textContent = TOOL_HINTS[name];
}
selectTool('rake');

// panels in the top-right corner: one open at a time, closed by clicking anywhere else
const panels = { 'clock': 'time-panel', 'garden-btn': 'garden-panel', 'help-btn': 'help' };
function togglePanel(btnId, force) {
  for (const [b, p] of Object.entries(panels)) {
    const open = b === btnId ? (force ?? $(p).classList.contains('hidden')) : false;
    $(p).classList.toggle('hidden', !open);
    $(b).classList.toggle('open', open);
  }
}
for (const b of Object.keys(panels)) $(b).addEventListener('click', () => togglePanel(b));
// clicking the garden while a panel is open just closes the panel (it doesn't rake a line too)
renderer.domElement.addEventListener(
  'pointerdown',
  (e) => {
    if (!Object.values(panels).some((p) => !$(p).classList.contains('hidden'))) return;
    togglePanel(null);
    e.stopImmediatePropagation();
  },
  { capture: true }
);

// the time of day
const fmt = (h) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;
let shownMinute = -1;
day.onChange((d) => {
  const minute = Math.floor(d.hour * 60);
  if (minute === shownMinute) return;
  shownMinute = minute;
  $('clock-time').textContent = fmt(d.hour);
  $('clock-name').textContent = timeName(d.hour);
  $('clock-icon').firstElementChild.setAttribute('href', d.state.light > 0.35 ? '#i-sun' : '#i-moon');
  if (document.activeElement !== $('time-slider')) $('time-slider').value = d.hour;
  document.querySelectorAll('.presets button').forEach((b) => b.classList.toggle('on', Math.abs(+b.dataset.hour - d.hour) < 0.05));
});
$('time-slider').addEventListener('input', (e) => day.set(parseFloat(e.target.value)));
$('time-slider').addEventListener('change', () => day.save());
document.querySelectorAll('.presets button').forEach((b) =>
  b.addEventListener('click', () => {
    day.set(parseFloat(b.dataset.hour));
    day.save();
  })
);
// graphics quality
function showQuality() {
  document.querySelectorAll('#quality-seg button').forEach((b) => b.classList.toggle('on', b.dataset.q === quality.choice));
  $('quality-note').textContent =
    quality.choice === 'auto'
      ? `Auto: running on ${quality.settings.label}. It steps down by itself if the garden runs slowly.`
      : 'Lower settings run more smoothly on slower computers.';
}
document.querySelectorAll('#quality-seg button').forEach((b) => b.addEventListener('click', () => quality.set(b.dataset.q)));
quality.onChange(() => {
  applyQuality();
  showQuality();
});
showQuality();
$('time-flow').checked = day.flowing;
$('time-flow').addEventListener('change', (e) => day.setFlowing(e.target.checked));
toolButtons.forEach((b) => b.addEventListener('click', () => selectTool(b.dataset.tool)));
window.addEventListener('keydown', (e) => {
  if (!$('modal').classList.contains('hidden')) return;
  const map = { Digit1: 'rake', Digit2: 'ripple', Digit3: 'level', Digit4: 'pile', Digit5: 'dig', Digit6: 'stone' };
  if (map[e.code]) selectTool(map[e.code]);
  if (e.code === 'KeyH') togglePanel('help-btn');
  if (e.code === 'Escape') togglePanel(null);
  if (e.code === 'BracketLeft' || e.code === 'BracketRight') {
    const el = $('size');
    el.value = Math.min(2.2, Math.max(0.6, parseFloat(el.value) + (e.code === 'BracketRight' ? 0.22 : -0.22)));
    tools.setSize(parseFloat(el.value));
  }
});

$('size').addEventListener('input', (e) => tools.setSize(parseFloat(e.target.value)));

// touch screens have no X key: remove the stone you last moved
$('remove-stone').addEventListener('click', () => {
  const st = tools.lastStone;
  if (st && stones.list.includes(st)) {
    tools.removeStone(st);
    tools.lastStone = null;
    toast('Stone removed');
  } else toast('Move a stone first, then tap Remove');
});

// touch screens have no scroll wheel: hold a stone with one finger and press ▲ / ▼ with
// another to raise or lower it (keeps going while pressed, like scrolling)
for (const [id, dir] of [['lift-up', 1], ['lift-down', -1]]) {
  const btn = $(id);
  let pressing = false, last = 0;
  const tick = (now) => {
    if (!pressing) return;
    stones.liftHeld(dir * 1.6 * Math.min(0.05, Math.max(0, now - last) / 1000));
    last = now;
    requestAnimationFrame(tick);
  };
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (!stones.held) { toast('Hold a stone with one finger, then press this with another'); return; }
    stones.liftHeld(dir * 0.08); // a quick tap still nudges it
    pressing = true;
    last = performance.now();
    btn.classList.add('pressed');
    requestAnimationFrame(tick);
    try { btn.setPointerCapture(e.pointerId); } catch { /* keeps working without it */ }
  });
  const stop = () => { pressing = false; btn.classList.remove('pressed'); };
  btn.addEventListener('pointerup', stop);
  btn.addEventListener('pointercancel', stop);
  btn.addEventListener('lostpointercapture', stop);
}

$('add-stone').addEventListener('click', () => {
  if (stones.list.length >= MAX_STONES) { toast(`The garden holds up to ${MAX_STONES} stones`); return; }
  undo.remember('Stone taken away', tools.ripples);
  stones.addRandom();
});

// Undo: one step back, with the button or Ctrl+Z
undo.onChange = () => ($('undo').disabled = !undo.ready);
function undoLast() {
  const done = tools.undoLast();
  if (done) toast(done);
}
$('undo').addEventListener('click', undoLast);
window.addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() !== 'z' || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.repeat) return;
  if (!$('modal').classList.contains('hidden')) return;
  e.preventDefault();
  undoLast();
});

$('reset').addEventListener('click', async () => {
  togglePanel(null);
  if (await ask('Rake the whole garden fresh? Your patterns will be replaced (mounds and stones stay).', 'Rake it')) {
    undo.remember('Old pattern back', tools.ripples);
    tools.ripples = [];
    rerakeAll();
    audio.setRake(0.8);
    setTimeout(() => audio.setRake(0), 600);
    toast('Freshly raked');
  }
});

$('new-garden').addEventListener('click', async () => {
  togglePanel(null);
  if (await ask('Start a brand new garden? This removes your stones, mounds and patterns.', 'Start over')) {
    undo.remember('Old garden back', tools.ripples);
    tools.ripples = [];
    clearSave();
    stones.clear();
    sand.clearAll();
    defaultGarden();
    toast('A fresh new garden');
  }
});

if (!photo) console.warn('Photo assets missing: run "npm run fetch-assets" for the full look.');

$('sound').addEventListener('click', () => {
  audio.setEnabled(!audio.enabled);
  $('sound').querySelector('use').setAttribute('href', audio.enabled ? '#i-sound' : '#i-mute');
  $('sound').dataset.tip = audio.enabled ? 'Sound' : 'Sound off';
});

$('photo').addEventListener('click', () => {
  const ui = tools.visuals;
  const vis = ui.map((o) => o.visible);
  ui.forEach((o) => (o.visible = false));
  draw();
  const a = document.createElement('a');
  a.download = `zen-garden-${Date.now()}.png`;
  a.href = renderer.domElement.toDataURL('image/png');
  a.click();
  ui.forEach((o, i) => (o.visible = vis[i]));
  toast('Photo saved');
});

document.body.classList.add('intro-open');

/** Waits until the browser has had a chance to show the latest loading-bar change. */
function nextPaint() {
  return new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
}

/** Everything is loaded and drawn: swap the loading bar for the Enter button. */
function gardenReady() {
  loadProgress(1, 'Ready');
  setTimeout(() => {
    $('loading').classList.add('done');
    $('enter').disabled = false;
    $('enter').classList.remove('waiting');
  }, 400);
}

$('enter').addEventListener('click', () => {
  audio.start();
  $('intro').classList.add('hidden');
  document.body.classList.remove('intro-open');
  // a gentle reminder of the camera controls, which then fades away
  setTimeout(() => $('coach').classList.add('gone'), 12000);
});

let toastTimer;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 1600);
}

// ---------- Autosave ----------
let saveTimer = 0;
async function save(quiet = false) {
  if (!sand.changed && !stones.changed) return;
  if (stones.held || tools.down) return;
  sand.changed = stones.changed = false;
  if (await saveGarden(sand, stones)) {
    if (!quiet) toast('Garden saved');
  } else {
    sand.changed = true; // try again later
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) save(true);
});

/**
 * Camera that never clips through anything: we look from the point you orbit
 * around towards where the rig camera wants to be. If the house or garden wall
 * is in the way, the camera stops just in front of it (and eases back out once
 * the way is clear). Through the open screens it can drift into the tatami room
 * for a view out over the garden. It also never sinks below the ground.
 */
const camRay = new THREE.Raycaster();
let camDist = null;
function updateCamera(dt) {
  const t = controls.target;
  // keep the point you orbit around inside the garden walls (when panning)
  t.x = THREE.MathUtils.clamp(t.x, -21, 21);
  t.z = THREE.MathUtils.clamp(t.z, -18, 12);
  t.y = THREE.MathUtils.clamp(t.y, -0.5, 4);
  const dir = rig.position.clone().sub(t);
  const want = dir.length();
  dir.divideScalar(want);
  camRay.set(t, dir);
  camRay.far = want;
  const hit = camRay.intersectObjects(env.colliders, true)[0];
  const allowed = hit ? Math.max(0.5, hit.distance - 0.35) : want;
  if (camDist === null || allowed < camDist) camDist = allowed; // move in at once (never show the inside of a wall)
  else camDist += (allowed - camDist) * Math.min(1, dt * 5); // ease back out smoothly
  camera.position.copy(t).addScaledVector(dir, camDist);
  const floor = env.groundAt(camera.position.x, camera.position.z) + 0.35;
  if (camera.position.y < floor) camera.position.y = floor;
  camera.lookAt(t);
}

// ---------- Main loop ----------
const timer = new THREE.Timer();
const heightFn = (x, z) => sand.heightAt(x, z);
// ---------- Performance readout (press P) ----------
// Frames per second, the slowest recent frame, screen size, quality, and which graphics
// chip the browser is really using (gaming laptops often run browsers on the weak one).
const gpuName = (() => {
  const gl = renderer.getContext();
  const d = gl.getExtension('WEBGL_debug_renderer_info');
  const raw = d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : 'unknown';
  return raw.replace(/^ANGLE \(/, '').replace(/\s*\(0x[0-9a-f]+\)/i, '').replace(/\s*Direct3D.*$/i, '').replace(/^[^,]*,\s*/, '');
})();
const gpuHint = /swiftshader|llvmpipe|basic render|microsoft/i.test(gpuName)
  ? 'The browser is drawing without the graphics card. Turn on "Use graphics acceleration" in the browser settings.'
  : /intel|uhd|iris/i.test(gpuName)
    ? 'The browser is using built-in graphics. On a gaming laptop: Windows Settings > Display > Graphics > your browser > High performance, then restart the browser.'
    : '';
const perf = { frames: 0, time: 0, worst: 0 };
function perfTick(dt) {
  if (dt <= 0 || dt > 1) return;
  perf.frames++;
  perf.time += dt;
  perf.worst = Math.max(perf.worst, dt);
  if (perf.time < 0.5) return;
  const el = $('perf');
  if (!el.classList.contains('hidden')) {
    const pr = renderer.getPixelRatio();
    el.textContent =
      `${Math.round(perf.frames / perf.time)} fps · slowest frame ${Math.round(perf.worst * 1000)} ms\n` +
      `${window.innerWidth}×${window.innerHeight} drawn at ${pr.toFixed(2)}× (${Math.round(window.innerWidth * pr)}×${Math.round(window.innerHeight * pr)})\n` +
      `Quality: ${quality.settings.label}${quality.choice === 'auto' ? ' (Auto)' : ''}\n` +
      `Graphics: ${gpuName}`;
    if (gpuHint) {
      const w = document.createElement('div');
      w.className = 'warn';
      w.textContent = gpuHint;
      el.appendChild(w);
    }
  }
  perf.frames = perf.time = perf.worst = 0;
}
window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyP' && $('modal').classList.contains('hidden')) $('perf').classList.toggle('hidden');
});

// At most about 60 frames a second: smooth, but it doesn't make the graphics card
// work flat out on fast screens (120/144 Hz), which keeps computers cool and quiet.
let lastFrame = 0;
let framesDrawn = 0;
renderer.setAnimationLoop((now) => {
  if (now - lastFrame < 1000 / 60 - 3) return;
  quality.watch((now - lastFrame) / 1000);
  perfTick((now - lastFrame) / 1000);
  lastFrame = now;
  timer.update();
  const dt = Math.min(timer.getDelta(), 0.05);
  const t = timer.getElapsed();

  controls.update();
  updateCamera(dt);
  tools.update(dt, t);
  stones.step(dt, t);
  sand.update();
  dust.update(dt);
  env.update(t, dt, heightFn);
  day.update(dt);
  audio.setWater(Math.max(0, 1 - camera.position.distanceTo(env.basin) / 16) ** 2);
  audio.update();
  grade.uniforms.uTime.value = t;

  saveTimer += dt;
  if (saveTimer > 4) {
    saveTimer = 0;
    save();
  }

  draw();
  // the first few frames are the slowest (shadows, lights settle): open the gate after them
  if (++framesDrawn === 4) gardenReady();
});

window.addEventListener('resize', () => {
  fitView();
  renderer.setSize(window.innerWidth, window.innerHeight);
  applyQuality(); // keeps the pixel budget right for the new window size
});

// Handy for debugging in the browser console
window.garden = { undo, dust, quality, renderer, scene, camera, rig, controls, sand, stones, tools, audio, gtao, day, env, composer, bloom, grade };
