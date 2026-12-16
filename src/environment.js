import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GARDEN_W, GARDEN_D } from './config.js';
import { mulberry32, smoothstep, fbm, ridged } from './util.js';
import { initTerraces, terraceHeight, TERRACE_BOUNDS, PAGODA, TORII, FARMS } from './layout.js';
import { mapleTexture, bushTexture, pineTexture, leafMaterial, cardCloud, pineGeometry } from './foliage.js';
import { repeated, photoMaterial } from './assets.js';
import { growSakura, growPine, growBush, growForestPine, wind } from './trees.js';
import { buildJapan } from './japan.js';
import { buildBonsai } from './bonsai.js';
import { woodTexture } from './models.js';

const HW = GARDEN_W / 2, HD = GARDEN_D / 2;
const FRAME = 0.35;            // wooden frame thickness
const DECK_Z0 = HD + FRAME + 0.6;
const DECK_DEPTH = 5.2; // a wide veranda (engawa) between the house and the garden
const DECK_TOP = 0.45;
const PATH_X = HW + 2.6;       // stepping-stone path from the deck to the lantern
const BASIN = [-HW - 3.2, 1.8]; // stone water basin (tsukubai) beside the sand, on the left

/** Paints vertex colours onto a geometry (used to colour merged shapes). */
function tint(geo, color) {
  const c = new THREE.Color(color);
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

// The walled back garden of the house
const PROPERTY = { x: 24, zBack: -20, zFront: 12 };
const HOUSE_Z = DECK_Z0 + DECK_DEPTH; // the house starts right behind the veranda deck

/**
 * Height of the land: flat inside the garden walls; outside, gentle land that
 * rises away from the garden (the rice terraces climb it), a hill for the
 * pagoda, and forested hills further out.
 */
/** The finished land: natural shape, with the rice terraces cut into the slope. */
function landHeight(x, z) {
  initTerraces(baseHeight);
  const t = terraceHeight(x, z, baseHeight);
  return t === null ? baseHeight(x, z) : t;
}

/**
 * The land before terraces: natural shape, with a level pad dug where each
 * building stands (pagoda, torii, farmhouses), blending smoothly into the slope.
 */
const SITES = [
  [PAGODA[0], PAGODA[1], 6.5],
  [TORII[0], TORII[1], 3.8],
  ...FARMS.map(([x, z]) => [x, z, 6.5]),
];
const siteLevels = SITES.map(([x, z]) => naturalHeight(x, z));
function baseHeight(x, z) {
  let y = naturalHeight(x, z);
  SITES.forEach(([sx, sz, r], i) => {
    const w = smoothstep(r + 5, r, Math.hypot(x - sx, z - sz));
    if (w > 0) y += (siteLevels[i] - y) * w;
  });
  return y;
}

/** The natural shape of the land. */
function naturalHeight(x, z) {
  const inside = Math.abs(x) < PROPERTY.x + 0.6 && z > PROPERTY.zBack - 0.6 && z < 22;
  if (inside) return -0.05;
  const dx = Math.max(0, Math.abs(x) - PROPERTY.x - 0.6), dz = Math.max(0, PROPERTY.zBack - 0.6 - z, z - 22);
  const d = Math.hypot(dx, dz);
  const edge = smoothstep(0, 8, d); // blend in smoothly from the garden wall
  const r = Math.hypot(x, z);
  let y = -0.05 + edge * fbm(x * 0.05, z * 0.05, 3) * 0.5; // small natural bumps
  y += Math.max(0, -z - 24) * 0.045 * edge; // gentle rise beyond the back wall (rice terraces)
  // the valley floor where the rice terraces are is kept gentle (farmers level it)
  const valley = smoothstep(96, 80, Math.abs(x)) * smoothstep(-22, -28, z) * smoothstep(-118, -104, z);
  y += smoothstep(55, 150, r) * (9 + fbm(x * 0.012, z * 0.012, 5) * 14) * (1 - 0.6 * valley); // rolling hills around the valley
  y += smoothstep(32, 80, Math.abs(x)) * edge * (2 + fbm(x * 0.03 + 5, z * 0.03, 4) * 3) * (1 - valley); // hills either side
  y += smoothstep(175, 340, r) * (20 + ridged(x * 0.0035, z * 0.0035, 6) * 175); // mountain ranges
  y += 11 * Math.exp(-((x + 55) ** 2 + (z + 128) ** 2) / (2 * 18 * 18)); // the pagoda's hill
  return y;
}

/** Where forests grow (0 = open grass, 1 = woodland): patches on the hills, not in the valley. */
export function forestMask(x, z) {
  const r = Math.hypot(x, z);
  const patches = smoothstep(-0.05, 0.2, fbm(x * 0.018 + 40, z * 0.018 - 13, 4));
  const valley = Math.abs(x) < 85 && z < -24 && z > -112 ? 0.15 : 1; // keep the rice fields open
  return patches * smoothstep(38, 70, r) * (1 - smoothstep(330, 380, r)) * valley;
}

export function buildEnvironment(scene, renderer, photo = null, quality = { terraceGrid: 0.25 }) {
  const detail = {}; // things the graphics quality can thin out (see setDetail)
  const rng = mulberry32(2024);
  const updaters = [];
  const windUniform = { value: 0 };
  const T = photo && photo.textures;

  // ---------- Sky + golden hour sun ----------
  // We want the sun behind the garden, to the left (long shadows towards you).
  const wanted = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - 21), THREE.MathUtils.degToRad(-122));
  let sunDir = wanted.clone();
  let sunColor = new THREE.Color(0xffc68a);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const ang = (v) => Math.atan2(-v.z, v.x);
  let photoSunAng = 0, dayHaze = null, classicSky = null;

  if (photo) {
    // Real photographed sky. Spin it so its sun sits where we want our sun.
    const s = photo.sun.dir;
    photoSunAng = ang(s);
    const spin = ang(s) - ang(wanted);
    scene.background = photo.sky;
    scene.backgroundRotation.set(0, spin, 0);
    scene.environment = pmrem.fromEquirectangular(photo.sky).texture;
    scene.environmentRotation.set(0, spin, 0);
    scene.environmentIntensity = 0.45;
    scene.backgroundIntensity = 0.55; // the photo sky is very bright: dim it so it reads nicely
    // Same height in the sky as the photo's sun (but not so low the garden is all shadow)
    const elev = Math.max(THREE.MathUtils.degToRad(14), Math.asin(THREE.MathUtils.clamp(s.y, -1, 1)));
    sunDir = new THREE.Vector3().setFromSphericalCoords(1, Math.PI / 2 - elev, THREE.MathUtils.degToRad(-122));
    sunColor = photo.sun.color.clone().lerp(new THREE.Color(1, 1, 1), 0.25);
    const haze = photo.sun.haze.clone();
    haze.multiplyScalar(0.8 / Math.max(haze.r, haze.g, haze.b, 0.001));
    haze.lerp(new THREE.Color(0xa7b3bf), 0.8); // a cool, natural haze (not orange-brown)
    scene.fog = new THREE.FogExp2(haze, 0.0034);
    dayHaze = haze.clone();
  } else {
    const sky = new Sky();
    sky.scale.setScalar(1000);
    const su = sky.material.uniforms;
    su.turbidity.value = 4.5;
    su.rayleigh.value = 1.6;
    su.mieCoefficient.value = 0.0032; // smaller glowing halo around the sun
    su.mieDirectionalG.value = 0.8;
    su.sunPosition.value.copy(sunDir);
    if (su.cloudCoverage) {
      su.cloudCoverage.value = 0.38;
      su.cloudDensity.value = 0.55;
    }
    // Sky brightness control (the sky shader is very bright on its own)
    su.skyBrightness = { value: 0.48 };
    sky.material.fragmentShader = sky.material.fragmentShader
      .replace('void main() {', 'uniform float skyBrightness;\nvoid main() {')
      .replace('gl_FragColor = vec4( texColor, 1.0 );', 'gl_FragColor = vec4( texColor * skyBrightness, 1.0 );');
    if (su.time) updaters.push((t) => (su.time.value = t));
    // Use the sky as soft image-based lighting for everything
    const envScene = new THREE.Scene();
    envScene.add(sky);
    scene.environment = pmrem.fromScene(envScene).texture;
    // The sky is very bright (HDR), so only a little of it is used as fill light
    scene.environmentIntensity = 0.05;
    scene.add(sky);
    scene.fog = new THREE.FogExp2(0xb9b5ab, 0.0042);
    dayHaze = scene.fog.color.clone();
    classicSky = su;
  }
  const goldenSun = sunColor.clone();

  const sun = new THREE.DirectionalLight(sunColor, photo ? 3.4 : 4.2);
  sun.position.copy(sunDir).multiplyScalar(40);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  Object.assign(sun.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20, near: 1, far: 90 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 3;
  scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0xbcd2ff, 0x6b5a3a, photo ? 0.25 : 0.7);
  const hemiDay = hemi.intensity;
  scene.add(hemi);

  // ---------- Sky layer for dawn, dusk and night ----------
  // Painted over the photo sky: a clear blue at midday, a warm glow around sunrise
  // and sunset, and a deep night sky with twinkling stars and the moon.
  const skyLayer = {
    uNight: { value: 0 }, uTwilight: { value: 0 }, uNoon: { value: 0 }, uTime: { value: 0 },
    uSun: { value: new THREE.Vector3(0, 1, 0) }, uMoon: { value: new THREE.Vector3(0, 1, 0) }, uSunUp: { value: 0 },
  };
  {
    const mat = new THREE.ShaderMaterial({
      uniforms: skyLayer,
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
      side: THREE.BackSide,
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = position;
          vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_Position = vec4(p.xy, p.w * 0.99995, p.w); // always at the very back (just inside the far limit)
        }`,
      fragmentShader: `
        uniform float uNight, uTwilight, uNoon, uTime, uSunUp;
        uniform vec3 uSun, uMoon;
        varying vec3 vDir;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        void main() {
          vec3 d = normalize(vDir);
          float h = max(d.y, 0.0);
          vec3 col = vec3(0.0); float a = 0.0;
          // midday: a clear blue sky
          vec3 day = mix(vec3(0.62, 0.72, 0.84), vec3(0.20, 0.36, 0.66), pow(h, 0.6));
          float aDay = uNoon * 0.6;
          col = col * (1.0 - aDay) + day * aDay; a = a * (1.0 - aDay) + aDay;
          // twilight: warm glow on the horizon towards the sun, fading up into blue
          vec3 flatD = normalize(vec3(d.x, 0.0, d.z) + 1e-4), flatS = normalize(vec3(uSun.x, 0.0, uSun.z) + 1e-4);
          float toSun = max(dot(flatD, flatS), 0.0);
          float hor = exp(-h * 6.0);
          vec3 tw = mix(vec3(0.10, 0.11, 0.24), vec3(0.95, 0.48, 0.26), hor * (0.25 + 0.75 * toSun * toSun));
          tw = mix(tw, vec3(0.03, 0.05, 0.13), smoothstep(0.15, 0.9, h));
          float aTw = uTwilight * 0.85;
          col = col * (1.0 - aTw) + tw * aTw; a = a * (1.0 - aTw) + aTw;
          // night: deep blue, stars and the moon
          vec3 night = mix(vec3(0.030, 0.045, 0.085), vec3(0.004, 0.008, 0.022), pow(h, 0.5));
          vec2 g = vec2(atan(d.z, d.x), asin(clamp(d.y, -1.0, 1.0))) * 420.0;
          vec2 cell = floor(g), fr = fract(g) - 0.5;
          float r = hash(cell);
          float star = step(0.9962, r) * smoothstep(0.5, 0.0, length(fr));
          star *= (0.55 + 0.45 * sin(uTime * (0.7 + r * 2.5) + r * 80.0)) * (0.3 + 1.6 * hash(cell + 3.1));
          night += vec3(0.85, 0.9, 1.0) * star * smoothstep(0.03, 0.3, d.y);
          float md = max(dot(d, normalize(uMoon)), 0.0);
          night += vec3(0.95, 0.97, 1.0) * smoothstep(0.99955, 0.99975, md) * 1.4;   // the moon
          night += vec3(0.10, 0.13, 0.22) * (pow(md, 600.0) * 2.0 + pow(md, 30.0) * 0.35); // its glow
          float aN = uNight;
          col = col * (1.0 - aN) + night * aN; a = a * (1.0 - aN) + aN;
          // the sun itself, when it is high (the photo sky only has a low sun)
          float sd = max(dot(d, normalize(uSun)), 0.0);
          col += vec3(1.0, 0.93, 0.8) * (smoothstep(0.99965, 0.9999, sd) * 40.0 + pow(sd, 300.0) * 1.2) * uSunUp;
          gl_FragColor = vec4(col, a);
        }`,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), mat);
    dome.frustumCulled = false;
    dome.renderOrder = -10;
    dome.userData.noAO = true; // not a real surface: keep it out of the shading passes
    dome.onBeforeRender = (r, sc, cam) => dome.position.copy(cam.position);
    scene.add(dome);
  }

  // ---------- (old painted sprite clouds: replaced by the sky's own clouds) ----------
  if (false) {
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 128;
    const g = cv.getContext('2d');
    for (let i = 0; i < 18; i++) {
      const x = 40 + rng() * 176, y = 50 + rng() * 40, r = 18 + rng() * 34;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, 'rgba(255,255,255,0.55)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 256, 128);
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const clouds = [];
    for (let i = 0; i < 16; i++) {
      const a = (-122 + (rng() - 0.5) * 220) * (Math.PI / 180);
      const d = 330 + rng() * 120;
      const toSun = Math.cos(a - THREE.MathUtils.degToRad(-122));
      const mat = new THREE.SpriteMaterial({
        map: tex,
        color: new THREE.Color().setHSL(0.07, 0.6 + toSun * 0.3, 0.75 + toSun * 0.1),
        transparent: true,
        opacity: 0.55 + rng() * 0.35,
        fog: false,
        depthWrite: false,
      });
      const s = new THREE.Sprite(mat);
      s.position.set(Math.sin(a) * d, 55 + rng() * 90, Math.cos(a) * d);
      s.scale.set(160 + rng() * 140, 50 + rng() * 40, 1);
      scene.add(s);
      clouds.push({ s, a, d, speed: 0.0015 + rng() * 0.002 });
    }
    updaters.push((t) => {
      for (const c of clouds) {
        const a = c.a + t * c.speed * 0.1;
        c.s.position.x = Math.sin(a) * c.d;
        c.s.position.z = Math.cos(a) * c.d;
      }
    });
  }

  // ---------- Land: lawn inside the walls, hills, forests and mountains beyond ----------
  // Three smooth, detailed pieces that fit together: the garden lawn (with a hole
  // exactly where the sand is), the valley and hills around it, and a ring of
  // mountains in the distance. Colours come from height, slope and forest areas.
  {
    // inside the walls: a soft moss lawn (bright yellow-green, with darker mottled patches)
    const lawnA = new THREE.Color(0x3a661c), lawnB = new THREE.Color(0x5a8c26), mossDark = new THREE.Color(0x2a4a18);
    const grassA = new THREE.Color(0x5b7a33), grassB = new THREE.Color(0x789143), forestC = new THREE.Color(0x2a4120);
    const rockC = new THREE.Color(0x4f5242), snowC = new THREE.Color(0xeef1f4);
    const c = new THREE.Color();
    const colorAt = (x, z, y, ny) => {
      const n = fbm(x * 0.03, z * 0.03, 4);
      const inside = Math.abs(x) < PROPERTY.x && z > PROPERTY.zBack && z < 22;
      if (inside) {
        c.copy(lawnA).lerp(lawnB, 0.5 + 0.5 * n);
        return c.lerp(mossDark, smoothstep(0.05, 0.45, fbm(x * 0.32 + 7, z * 0.32 - 3, 3)) * 0.55);
      }
      c.copy(grassA).lerp(grassB, 0.5 + 0.5 * n);
      c.lerp(forestC, forestMask(x, z) * 0.8);
      // bare rock only on really steep faces, and a soft mossy grey (pale rock under the
      // low sun showed up as bright stripes across the hills)
      c.lerp(rockC, smoothstep(0.4, 0.7, 1 - ny) * 0.85);
      const snowLine = 150 + fbm(x * 0.01, z * 0.01, 3) * 25;
      c.lerp(snowC, smoothstep(snowLine - 6, snowLine + 6, y) * smoothstep(0.35, 0.65, ny));
      return c;
    };
    const paint = (geo) => {
      geo.computeVertexNormals();
      const pos = geo.attributes.position, nrm = geo.attributes.normal;
      const colors = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const col = colorAt(pos.getX(i), pos.getZ(i), pos.getY(i), nrm.getY(i));
        colors.set([col.r, col.g, col.b], i * 3);
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    };
    const keep = (geo, drop) => {
      const pos = geo.attributes.position, idx = geo.index.array, out = [];
      for (let t = 0; t < idx.length; t += 3) if (!drop(pos, idx[t], idx[t + 1], idx[t + 2])) out.push(idx[t], idx[t + 1], idx[t + 2]);
      geo.setIndex(out);
    };
    // Materials: photo textures in the Photo look (tinted by the colours above), plain colours in Classic
    const groundMat = (set, metres, size) => {
      if (!T || !set) return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
      return photoMaterial(repeated(set, size / metres, size / metres), { vertexColors: true, color: new THREE.Color(1.9, 1.9, 1.9) });
    };
    const addMesh = (geo, mat) => {
      const m = new THREE.Mesh(geo, mat);
      m.receiveShadow = true;
      scene.add(m);
      return m;
    };

    // 1) Lawn patch around the garden (hole cut out under the sand)
    const PATCH = 30;
    const patch = new THREE.PlaneGeometry(PATCH * 2, PATCH * 2, 200, 200).rotateX(-Math.PI / 2);
    { const p = patch.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, landHeight(p.getX(i), p.getZ(i))); }
    keep(patch, (pos, a, b, d) => {
      const x = (pos.getX(a) + pos.getX(b) + pos.getX(d)) / 3, z = (pos.getZ(a) + pos.getZ(b) + pos.getZ(d)) / 3;
      return Math.abs(x) < HW + 0.1 && Math.abs(z) < HD + 0.1;
    });
    paint(patch);
    addMesh(patch, groundMat(T && T.grass, 1.7, PATCH * 2));

    // 2) The valley and hills (hole where the lawn patch is, trimmed to a circle for the mountains)
    const MID = 190;
    const mid = new THREE.PlaneGeometry(MID * 2, MID * 2, 480, 480).rotateX(-Math.PI / 2);
    { const p = mid.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setY(i, Math.abs(x) < PATCH && Math.abs(z) < PATCH ? -0.07 : landHeight(x, z)); } }
    const inPatch = (pos, i) => Math.abs(pos.getX(i)) < PATCH - 0.01 && Math.abs(pos.getZ(i)) < PATCH - 0.01;
    const beyond = (pos, i) => Math.hypot(pos.getX(i), pos.getZ(i)) > 186;
    const TB = TERRACE_BOUNDS;
    const inTerraces = (pos, i) => pos.getX(i) > TB.x0 + 0.6 && pos.getX(i) < TB.x1 - 0.6 && pos.getZ(i) > TB.z0 + 0.6 && pos.getZ(i) < TB.z1 - 0.6;
    keep(mid, (pos, a, b, d) =>
      (inPatch(pos, a) && inPatch(pos, b) && inPatch(pos, d)) ||
      (beyond(pos, a) && beyond(pos, b) && beyond(pos, d)) ||
      (inTerraces(pos, a) && inTerraces(pos, b) && inTerraces(pos, d)));
    paint(mid);
    // where this coarser ground overlaps the fine terrace ground at its edges, it
    // steps back so the fine one (and the water on it) always shows
    const midMat = groundMat(T && T.grass, 4, MID * 2);
    midMat.polygonOffset = true;
    midMat.polygonOffsetFactor = 1;
    midMat.polygonOffsetUnits = 1;
    addMesh(mid, midMat);

    // 2b) Fine-detail ground under the rice terraces (a point every 25 cm) so the
    //     banks between fields are smooth curves, not zigzags
    {
      const W = TB.x1 - TB.x0, D = TB.z1 - TB.z0;
      const grid = quality.terraceGrid || 0.25; // finer on high quality
      const fine = new THREE.PlaneGeometry(W, D, Math.round(W / grid), Math.round(D / grid)).rotateX(-Math.PI / 2);
      fine.translate((TB.x0 + TB.x1) / 2, 0, (TB.z0 + TB.z1) / 2);
      const p = fine.attributes.position;
      for (let i = 0; i < p.count; i++) p.setY(i, landHeight(p.getX(i), p.getZ(i)));
      // the lawn patch already covers the bit nearest the garden
      keep(fine, (pos, a, b, d) => inPatch(pos, a) && inPatch(pos, b) && inPatch(pos, d));
      paint(fine);
      const mat = T
        ? photoMaterial(repeated(T.grass, W / 4, D / 4), { vertexColors: true, color: new THREE.Color(1.9, 1.9, 1.9) })
        : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
      addMesh(fine, mat);
    }

    // 3) Mountains all around, fading into the haze
    const ANG = 480, RAD = 90, R0 = 180, R1 = 490;
    const pos = [], index = [];
    for (let j = 0; j <= RAD; j++) {
      const r = R0 + (R1 - R0) * Math.pow(j / RAD, 1.4);
      for (let i = 0; i <= ANG; i++) {
        const a = (i / ANG) * Math.PI * 2;
        const x = Math.sin(a) * r, z = Math.cos(a) * r;
        pos.push(x, landHeight(x, z), z);
      }
    }
    for (let j = 0; j < RAD; j++) for (let i = 0; i < ANG; i++) {
      const a = j * (ANG + 1) + i, b = a + ANG + 1;
      index.push(a, b, a + 1, b, b + 1, a + 1); // (this winding faces upwards, so the mountains are visible)
    }
    const ring = new THREE.BufferGeometry();
    ring.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    ring.setIndex(index);
    const ringUv = new Float32Array((pos.length / 3) * 2);
    for (let i = 0; i < pos.length / 3; i++) { ringUv[i * 2] = pos[i * 3] / 60; ringUv[i * 2 + 1] = pos[i * 3 + 2] / 60; }
    ring.setAttribute('uv', new THREE.BufferAttribute(ringUv, 2));
    paint(ring);
    const ringMat = T
      ? photoMaterial(T.terrain, { vertexColors: true, color: new THREE.Color(1.9, 1.9, 1.9) })
      : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
    addMesh(ring, ringMat);
  }

  // ---------- Wooden frame around the sand ----------
  const darkWood = T
    ? photoMaterial(repeated(T.planks, 1, 1), { color: new THREE.Color(0.75, 0.68, 0.62) })
    : new THREE.MeshStandardMaterial({ color: 0x3f2c20, roughness: 0.7 });
  {
    const h = 0.6, y = h / 2 - 0.4; // reaches well below the sand so dug holes never show gaps
    const beams = [
      [GARDEN_W + FRAME * 2, h, FRAME, 0, y, -HD - FRAME / 2],
      [GARDEN_W + FRAME * 2, h, FRAME, 0, y, HD + FRAME / 2],
      [FRAME, h, GARDEN_D, -HW - FRAME / 2, y, 0],
      [FRAME, h, GARDEN_D, HW + FRAME / 2, y, 0],
    ];
    for (const [w, hh, d, x, yy, z] of beams) {
      const len = Math.max(w, d);
      const mat = T
        ? photoMaterial(repeated(T.planks, w > d ? len / 2 : 0.3, w > d ? 0.3 : len / 2, 0), { color: new THREE.Color(0.75, 0.68, 0.62) })
        : darkWood;
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), mat);
      m.position.set(x, yy, z);
      m.castShadow = m.receiveShadow = true;
      scene.add(m);
    }
  }

  // ---------- Pebble border ----------
  {
    const count = 1600;
    const mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.07, 1), new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }), count);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
    for (let n = 0; n < count; n++) {
      const side = Math.floor(rng() * 3); // back, left, right (the deck covers the front)
      const off = HD + FRAME + 0.05 + rng() * 0.5;
      const offX = HW + FRAME + 0.05 + rng() * 0.5;
      if (side === 0) p.set((rng() - 0.5) * (GARDEN_W + 2), -0.04, -off);
      else p.set((side === 1 ? -1 : 1) * offX, -0.04, (rng() - 0.5) * (GARDEN_D + 1.6) + 0.3);
      q.setFromEuler(new THREE.Euler(rng() * 3, rng() * 3, rng() * 3));
      const sc = 0.6 + rng() * 0.9;
      s.set(sc * (1 + rng() * 0.4), sc * 0.6, sc);
      mesh.setMatrixAt(n, m.compose(p, q, s));
      mesh.setColorAt(n, c.setHSL(0.08, 0.05, 0.35 + rng() * 0.35));
    }
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
  }

  // ---------- Wooden deck (engawa) where you "sit" ----------
  {
    const planks = 10, pd = DECK_DEPTH / planks;
    const width = GARDEN_W + 3;
    if (T) {
      // Photo look: one deck board surface with a real wooden-deck photo
      const deck = new THREE.Mesh(
        new THREE.BoxGeometry(width, 0.08, DECK_DEPTH),
        photoMaterial(repeated(T.deck, width / 2, DECK_DEPTH / 2))
      );
      deck.position.set(0, DECK_TOP - 0.04, DECK_Z0 + DECK_DEPTH / 2);
      deck.castShadow = deck.receiveShadow = true;
      scene.add(deck);
    } else {
      const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(width, 0.08, pd - 0.025), new THREE.MeshStandardMaterial({ roughness: 0.6 }), planks);
      const m = new THREE.Matrix4(), c = new THREE.Color();
      for (let i = 0; i < planks; i++) {
        m.makeTranslation(0, DECK_TOP - 0.04, DECK_Z0 + pd * (i + 0.5));
        mesh.setMatrixAt(i, m);
        mesh.setColorAt(i, c.setHSL(0.07, 0.45, 0.3 + rng() * 0.08));
      }
      mesh.castShadow = mesh.receiveShadow = true;
      scene.add(mesh);
    }
    for (const x of [-width / 2 + 0.2, -width / 6, width / 6, width / 2 - 0.2]) {
      for (const z of [DECK_Z0 + 0.15, DECK_Z0 + DECK_DEPTH - 0.15]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, DECK_TOP, 0.16), darkWood);
        post.position.set(x, DECK_TOP / 2 - 0.05, z);
        post.castShadow = true;
        scene.add(post);
      }
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(width, 0.12, 0.12), darkWood);
    beam.position.set(0, DECK_TOP - 0.14, DECK_Z0 + 0.06);
    scene.add(beam);
  }

  // ---------- Stepping stones from the deck to the lantern ----------
  {
    const stoneMat = T
      ? photoMaterial(repeated(T.rockTile, 0.5, 0.5))
      : new THREE.MeshStandardMaterial({ color: 0x8c877c, roughness: 0.95, flatShading: true });
    const steps = 9;
    for (let i = 0; i < steps; i++) {
      const t = i / (steps - 1);
      const z = DECK_Z0 + 0.2 - t * (DECK_Z0 + HD - 1.4);
      const x = PATH_X + Math.sin(t * 5) * 0.35;
      const geo = new THREE.CylinderGeometry(0.36, 0.4, 0.12, 9);
      const p = geo.attributes.position;
      for (let k = 0; k < p.count; k++) p.setX(k, p.getX(k) * (0.9 + rng() * 0.25));
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, stoneMat);
      m.position.set(x, -0.01, z);
      m.rotation.y = rng() * 3;
      m.scale.set(1 + rng() * 0.3, 1, 0.8 + rng() * 0.3);
      m.castShadow = m.receiveShadow = true;
      scene.add(m);
    }
  }

  let nightLevel = 0; // 0 by day, 1 at night (set by setTime)
  // ---------- Stone lantern (tōrō) ----------
  {
    const g = new THREE.Group();
    const stone = T
      ? photoMaterial(repeated(T.mossTile, 0.6, 0.6), { color: new THREE.Color(1.1, 1.1, 1.1) })
      : new THREE.MeshStandardMaterial({ color: 0x8a867d, roughness: 0.95, flatShading: true });
    const add = (geo, y) => {
      const m = new THREE.Mesh(geo, stone);
      m.position.y = y;
      m.castShadow = m.receiveShadow = true;
      g.add(m);
      return m;
    };
    add(new THREE.CylinderGeometry(0.45, 0.55, 0.2, 6), 0.1);
    add(new THREE.CylinderGeometry(0.14, 0.19, 1.0, 6), 0.7);
    add(new THREE.CylinderGeometry(0.42, 0.34, 0.15, 6), 1.27);
    add(new THREE.BoxGeometry(0.48, 0.42, 0.48), 1.55);
    add(new THREE.ConeGeometry(0.66, 0.38, 6), 1.95);
    add(new THREE.SphereGeometry(0.09, 8, 6), 2.18);
    const glow = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffa94d, emissiveIntensity: 4 });
    for (let k = 0; k < 4; k++) {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.22), glow);
      const a = (k * Math.PI) / 2;
      w.position.set(Math.sin(a) * 0.245, 1.55, Math.cos(a) * 0.245);
      w.rotation.y = a;
      g.add(w);
    }
    const light = new THREE.PointLight(0xffa04a, 4, 7, 2);
    light.position.y = 1.55;
    g.add(light);
    g.position.set(PATH_X - 0.4, -0.05, -HD + 0.4);
    scene.add(g);
    updaters.push((t) => {
      const f = 0.85 + 0.1 * Math.sin(t * 7.3) * Math.sin(t * 3.1) + 0.05 * Math.sin(t * 17);
      light.intensity = (4 + 10 * nightLevel) * f;
      light.distance = 7 + 7 * nightLevel;
      glow.emissiveIntensity = (4 + 4 * nightLevel) * f;
    });
  }

  // ---------- Stone water basin (tsukubai) with a bamboo spout ----------
  // Water trickles from the bamboo pipe into a mossy stone bowl, sending out little
  // rings; a bamboo ladle rests on the rim and dark pebbles surround it.
  const basinPos = new THREE.Vector3(BASIN[0], 0, BASIN[1]);
  {
    const g = new THREE.Group();
    const rock = T
      ? photoMaterial(repeated(T.mossTile, 0.5, 0.5), { color: new THREE.Color(1.1, 1.1, 1.1), side: THREE.DoubleSide })
      : new THREE.MeshStandardMaterial({ color: 0x8a867d, roughness: 0.95, side: THREE.DoubleSide });
    // the bowl: a rounded stone turned on a lathe, then roughened so it looks natural
    const profile = [[0.33, -0.08], [0.38, 0.03], [0.42, 0.16], [0.43, 0.3], [0.41, 0.4], [0.36, 0.455], [0.27, 0.47], [0.22, 0.45],
      [0.2, 0.4], [0.17, 0.34], [0.1, 0.31], [0.001, 0.3]].map(([r, y]) => new THREE.Vector2(r, y));
    const bowl = new THREE.LatheGeometry(profile, 48);
    {
      const p = bowl.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i), r = Math.hypot(x, z);
        if (r < 0.215 && y < 0.455) continue; // keep the inside of the bowl smooth
        const a = Math.atan2(z, x);
        const k = 1 + 0.07 * Math.sin(a * 3 + 1) + 0.04 * Math.sin(a * 7 + y * 9) + 0.03 * Math.sin(a * 13);
        p.setX(i, x * k);
        p.setZ(i, z * k);
      }
      bowl.computeVertexNormals();
    }
    const bowlMesh = new THREE.Mesh(bowl, rock);
    bowlMesh.castShadow = bowlMesh.receiveShadow = true;
    g.add(bowlMesh);
    // the water, with rings spreading out from where the stream lands
    const ripple = { value: 0 };
    const waterMat = new THREE.MeshPhysicalMaterial({ color: 0x1c2824, roughness: 0.06, specularIntensity: 0.5, envMapIntensity: 0.8 });
    waterMat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = ripple;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vLoc;\nvarying vec3 vAx;\nvarying vec3 vAy;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
vLoc = position.xy;
vAx = normalize((modelViewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
vAy = normalize((modelViewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec2 vLoc;\nvarying vec3 vAx;\nvarying vec3 vAy;')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
vec2 dd = vLoc - vec2(0.0, 0.1);
float rr = length(dd);
float wv = sin(rr * 120.0 - uTime * 10.0) * exp(-rr * 12.0) * 0.45 + sin(rr * 60.0 - uTime * 5.0 + 1.3) * exp(-rr * 5.0) * 0.12;
vec2 pr = normalize(dd + 1e-5) * wv;
normal = normalize(normal + vAx * pr.x + vAy * pr.y);`);
    };
    const water = new THREE.Mesh(new THREE.CircleGeometry(0.215, 48), waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.y = 0.415;
    water.receiveShadow = true;
    g.add(water);
    // bamboo: aged yellow-green, with a ring at every joint
    const bamboo = new THREE.MeshStandardMaterial({ color: 0x9c9550, roughness: 0.45 });
    const tube = (r, from, to) => {
      const len = from.distanceTo(to);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 14), bamboo);
      m.position.copy(from).add(to).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
      m.castShadow = true;
      g.add(m);
      for (let k = 0.22; k < len - 0.05; k += 0.3) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 1.02, r * 0.18, 6, 16).rotateX(Math.PI / 2), bamboo);
        ring.position.copy(from).lerp(to, k / len);
        ring.quaternion.copy(m.quaternion);
        g.add(ring);
      }
    };
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    tube(0.045, V(0, -0.1, -0.95), V(0, 0.86, -0.95)); // upright post
    tube(0.03, V(0, 0.8, -1.02), V(0, 0.64, -0.1)); // the spout, sloping down over the bowl
    const stream = new THREE.Mesh(
      new THREE.CylinderGeometry(0.006, 0.009, 0.23, 8),
      new THREE.MeshStandardMaterial({ color: 0xdfeef0, transparent: true, opacity: 0.55, roughness: 0.1, depthWrite: false })
    );
    stream.position.set(0, 0.52, -0.1);
    g.add(stream);
    // a bamboo ladle resting across the rim
    const ladleMat = new THREE.MeshStandardMaterial({ color: 0xc4ad78, roughness: 0.6, side: THREE.DoubleSide });
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.62, 8).rotateZ(Math.PI / 2), ladleMat);
    handle.position.set(0.06, 0.475, 0.12);
    handle.rotation.y = 0.35;
    handle.castShadow = true;
    g.add(handle);
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.042, 0.07, 18, 1, true), ladleMat);
    cup.position.set(0.33, 0.5, 0.02);
    cup.castShadow = true;
    g.add(cup);
    // flat stones around: one in front to crouch on, two at the sides
    const stoneMat = T ? photoMaterial(repeated(T.rockTile, 0.5, 0.5)) : new THREE.MeshStandardMaterial({ color: 0x8c877c, roughness: 0.95 });
    const slab = (x, z, w, h, d, rot) => {
      const geo = new THREE.IcosahedronGeometry(1, 3);
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const k = 1 + 0.12 * Math.sin(p.getX(i) * 5 + p.getZ(i) * 3) + 0.06 * Math.sin(p.getY(i) * 7 + p.getX(i) * 4);
        p.setXYZ(i, p.getX(i) * k, Math.max(p.getY(i), -0.2) * k, p.getZ(i) * k);
      }
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, stoneMat);
      m.scale.set(w, h, d);
      m.position.set(x, h * 0.25, z);
      m.rotation.y = rot;
      m.castShadow = m.receiveShadow = true;
      g.add(m);
    };
    slab(0.05, 0.85, 0.36, 0.14, 0.28, 0.3);
    slab(-0.78, 0.2, 0.26, 0.22, 0.22, 1.1);
    slab(0.8, 0.05, 0.24, 0.18, 0.21, 2.0);
    // the "sea": dark river pebbles all around
    const pebbles = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 1),
      new THREE.MeshStandardMaterial({ color: 0x3b3c3a, roughness: 0.55 }),
      220
    );
    const pm = new THREE.Matrix4(), pq = new THREE.Quaternion(), ps = new THREE.Vector3(), pp = new THREE.Vector3(), pc = new THREE.Color();
    for (let i = 0; i < 220; i++) {
      const a = rng() * Math.PI * 2, r = 0.42 + Math.sqrt(rng()) * 0.5;
      const sz = 0.025 + rng() * 0.03;
      pp.set(Math.cos(a) * r, sz * 0.3, Math.sin(a) * r);
      pq.setFromEuler(new THREE.Euler(rng() * 3, rng() * 3, rng() * 3));
      ps.set(sz * (1 + rng() * 0.5), sz * 0.6, sz);
      pebbles.setMatrixAt(i, pm.compose(pp, pq, ps));
      pebbles.setColorAt(i, pc.setScalar(0.7 + rng() * 0.6));
    }
    pebbles.receiveShadow = true;
    g.add(pebbles);
    g.position.set(basinPos.x, landHeight(basinPos.x, basinPos.z) - 0.02, basinPos.z);
    g.rotation.y = 0.5;
    scene.add(g);
    updaters.push((t) => {
      ripple.value = t;
      stream.scale.x = stream.scale.z = 1 + 0.15 * Math.sin(t * 23) * Math.sin(t * 9);
    });
  }

  // ---------- Paper lanterns (andon) on the veranda: they glow after dark ----------
  const andonMat = new THREE.MeshStandardMaterial({ color: 0xf2e8d4, roughness: 0.9, emissive: 0xffc27a, emissiveIntensity: 0.05 });
  const andonLights = [];
  {
    const frame = new THREE.MeshStandardMaterial({ color: 0x241a12, roughness: 0.6 });
    for (const sx of [-1, 1]) {
      const g = new THREE.Group();
      const paper = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.46, 0.3), andonMat);
      paper.position.y = 0.42;
      g.add(paper);
      for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.68, 0.03), frame);
        leg.position.set(px * 0.155, 0.34, pz * 0.155);
        g.add(leg);
      }
      for (const y of [0.19, 0.655]) {
        const ring = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.025, 0.34), frame);
        ring.position.y = y;
        g.add(ring);
      }
      const light = new THREE.PointLight(0xffb866, 0, 6, 2);
      light.position.y = 0.42;
      g.add(light);
      andonLights.push(light);
      g.traverse((o) => (o.castShadow = o.isMesh));
      g.position.set(sx * (GARDEN_W / 2 + 1.1), DECK_TOP, DECK_Z0 + 0.45);
      scene.add(g);
    }
  }

  // ---------- Cherry blossom trees (sakura) ----------
  const canopies = [];
  const plantTree = (tree, x, z, rotY = 0) => {
    tree.position.set(x, landHeight(x, z) - 0.05, z);
    tree.rotation.y = rotY;
    scene.add(tree);
    tree.updateMatrixWorld(true);
    return tree;
  };
  const sakuraSpots = [
    [-HW - 2.2, -HD - 1.4, 0.1, 11],
    [HW + 4.2, -HD - 2.2, 0.115, 23],
    [-HW - 6, 3.5, 0.12, 37],
    [-3.5, -HD - 6.5, 0.13, 51],
    [5.5, -HD - 8, 0.12, 64],
    [HW + 8, 2.5, 0.125, 78],
  ];
  for (const [x, z, s, seed] of sakuraSpots) {
    const tree = plantTree(growSakura(seed, s), x, z, rng() * Math.PI * 2);
    // where the blossoms are, so petals can fall from there
    const box = new THREE.Box3().setFromObject(tree.userData.leaves);
    const center = box.getCenter(new THREE.Vector3());
    const spread = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) * 0.4;
    center.y = box.min.y + (box.max.y - box.min.y) * 0.45;
    canopies.push({ center, spread });
  }
  // Falling cherry blossom petals
  let petalMat;
  {
    const count = 260;
    // a sakura petal: rounded, with a little notch at the tip
    const shape = new THREE.Shape();
    shape.moveTo(0, -0.035);
    shape.bezierCurveTo(0.032, -0.02, 0.034, 0.025, 0.012, 0.035);
    shape.lineTo(0, 0.026);
    shape.lineTo(-0.012, 0.035);
    shape.bezierCurveTo(-0.034, 0.025, -0.032, -0.02, 0, -0.035);
    // petals are thin and let light through: a soft pink glow keeps them from turning
    // into dark specks when the sun is behind them
    petalMat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.6, emissive: 0x8a5562 });
    const mesh = new THREE.InstancedMesh(new THREE.ShapeGeometry(shape, 4), petalMat, count);
    mesh.castShadow = false;
    mesh.frustumCulled = false;
    const leaves = [];
    const col = new THREE.Color();
    const spawn = (L, anywhere) => {
      // mostly from the trees right next to the garden, so petals land on the sand
      const cp = canopies[Math.random() < 0.7 ? Math.floor(Math.random() * 2) : Math.floor(Math.random() * canopies.length)];
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * cp.spread;
      L.p.set(cp.center.x + Math.cos(a) * r, cp.center.y - 0.3, cp.center.z + Math.sin(a) * r);
      if (anywhere) L.p.y = Math.random() * cp.center.y;
      L.speed = 0.2 + Math.random() * 0.2;
      L.phase = Math.random() * 10;
      L.rest = 0;
      L.scale = 1;
      L.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    };
    for (let i = 0; i < count; i++) {
      const L = { p: new THREE.Vector3(), rot: new THREE.Euler(), speed: 0, phase: 0, rest: 0, scale: 1 };
      spawn(L, true);
      leaves.push(L);
      mesh.setColorAt(i, col.setHSL(0.94 + Math.random() * 0.04, 0.6 + Math.random() * 0.3, 0.8 + Math.random() * 0.12));
    }
    scene.add(mesh);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    updaters.push((t, dt, sandHeight) => {
      leaves.forEach((L, i) => {
        if (L.rest > 0) {
          L.rest -= dt;
          if (L.rest < 1) L.scale = Math.max(0, L.rest);
          if (L.rest <= 0) spawn(L, false);
        } else {
          L.p.y -= L.speed * dt;
          L.p.x += (Math.sin(t * 1.4 + L.phase) * 0.45 + 0.18 * windUniform.value) * dt;
          L.p.z += Math.cos(t * 1.1 + L.phase) * 0.3 * dt;
          L.rot.x += dt * 2.1;
          L.rot.z += dt * 1.3;
          const inGarden = Math.abs(L.p.x) < HW && Math.abs(L.p.z) < HD;
          const floor = inGarden ? sandHeight(L.p.x, L.p.z) + 0.012 : landHeight(L.p.x, L.p.z) + 0.01;
          if (L.p.y <= floor) {
            L.p.y = floor;
            L.rot.set(-Math.PI / 2, 0, L.phase);
            L.rest = 8 + Math.random() * 14;
          }
        }
        q.setFromEuler(L.rot);
        s.setScalar(L.scale);
        mesh.setMatrixAt(i, m.compose(L.p, q, s));
      });
      mesh.instanceMatrix.needsUpdate = true;
    });
  }

  // ---------- The house, garden wall and countryside ----------
  const world = buildJapan(scene, {
    landHeight,
    textures: T,
    houseZ: HOUSE_Z,
    floorY: DECK_TOP,
    property: PROPERTY,
    // how strongly the paddy water reflects the sky (the photo sky is far brighter, so much less)
    envBoost: photo ? 0.22 : 3.5,
    haze: scene.fog.color.clone(),
    rng,
    forestMask,
    growForestPine,
    growSakura,
  });

  // A few pines inside the garden walls, like a real Japanese garden
  {
    const spots = [[-20, -16, 0.13], [19, -16.5, 0.15], [-21, 6, 0.12], [21, -2, 0.14], [12, -17.5, 0.11]];
    spots.forEach(([x, z, s], i) => plantTree(growPine(900 + i * 13, s), x, z, rng() * Math.PI * 2));
  }

  // A bonsai on its stand at the back middle of the garden
  const bonsaiBark = T
    ? photoMaterial(repeated(T.bark, 0.6, 2), { color: new THREE.Color(0.75, 0.66, 0.6) })
    : new THREE.MeshStandardMaterial({ map: woodTexture('#5a4636', '#2c2018', [1, 2]), roughness: 0.9 });
  buildBonsai(scene, 0, -HD - 2.4, -0.05, bonsaiBark);
  // ---------- Bushes and azaleas ----------
  {
    const spots = [
      [HW + 1.3, -HD - 0.7, 0.9], [HW + 4.4, -HD + 2.2, 1.1], [HW + 1.25, 1.8, 0.6], [HW + 4.4, 3.6, 1.0],
      [-HW - 1.3, 0.5, 0.9], [-HW - 4.6, 4.6, 1.1], [-HW - 1.2, -2.2, 0.7], [-3, -HD - 1.6, 0.9], [4, -HD - 1.4, 1.0],
      [-HW - 3.5, -1, 1.3], [HW + 3.6, 6.8, 0.9], [-6.5, -HD - 2.8, 1.0],
      // along the garden walls
      [-15, -18.6, 1.3], [-8, -18.7, 1.1], [8, -18.6, 1.2], [15.5, -18.5, 1.3], [22.5, -9, 1.2], [-22.5, -11, 1.2], [22.6, 5, 1.0], [-22.6, 9, 1.1],
    ];
    const azaleaMap = bushTexture(true);
    spots.forEach(([x, z, s], i) => {
      const azalea = i === 2 || i === 5 || i === 10 || i % 3 === 0 && i > 11;
      const bush = growBush(500 + i * 17, s * 0.045, azalea ? azaleaMap : null, azalea ? 0xffffff : 0xc8d8b0);
      plantTree(bush, x, z, rng() * Math.PI * 2);
    });
  }

  // ---------- Moss and grass that wave in the wind ----------
  // Inside the walls: a soft, dense moss lawn (very short tufts). Taller grass grows
  // only along the walls and out in the fields beyond.
  {
    const makeTuft = (blades, hMin, hVar, width, lean) => {
      const parts = [];
      for (let k = 0; k < blades; k++) {
        const h = hMin + ((k * 7) % blades / blades) * hVar;
        const b = new THREE.PlaneGeometry(width, h, 1, 2);
        b.translate(0, h / 2, 0);
        const p = b.attributes.position;
        const col = new Float32Array(p.count * 3);
        for (let v = 0; v < p.count; v++) {
          const t = p.getY(v) / h;
          p.setX(v, p.getX(v) * (1 - t * 0.85));
          const shade = 0.42 + t * 0.8;
          col.set([shade, shade, shade], v * 3);
        }
        b.setAttribute('color', new THREE.BufferAttribute(col, 3));
        b.rotateZ((k / (blades - 1) - 0.5) * lean);
        b.rotateY(k * 2.39);
        b.translate(Math.cos(k * 2.39) * width * 0.8, 0, Math.sin(k * 2.39) * width * 0.8);
        parts.push(b);
      }
      return mergeGeometries(parts);
    };
    const swayMaterial = (amount) => {
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.85 });
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = windUniform.timeUniform;
        shader.uniforms.uWind = windUniform;
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uWind;')
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
vec4 wp = vec4(position, 1.0);
#ifdef USE_INSTANCING
wp = instanceMatrix * wp;
#endif
float bend = position.y * position.y * 5.0;
float w = sin(uTime * 1.8 + wp.x * 0.7 + wp.z * 0.5) * 0.6 + sin(uTime * 3.1 + wp.x * 1.9 - wp.z * 1.3) * 0.25;
transformed.x += (w + 0.6) * bend * ${(0.06 * amount).toFixed(3)} * uWind;
transformed.z += w * bend * ${(0.03 * amount).toFixed(3)} * uWind;`
          );
      };
      return mat;
    };
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
    const up = new THREE.Vector3(0, 1, 0);
    // places where nothing grows: the sand, the deck and house, stepping stones, lantern, basin, bonsai
    const bare = (x, z) => {
      if (Math.abs(x) < HW + 1.0 && z > -HD - 0.9 && z < DECK_Z0 + DECK_DEPTH + 0.2) return true;
      if (Math.abs(x) < 13.6 && z > DECK_Z0 - 0.3 && z < HOUSE_Z + 8.6) return true;
      if (Math.abs(x - PATH_X) < 0.75 && z > -HD + 0.8 && z < DECK_Z0 + 0.5) return true;
      if (Math.hypot(x - (PATH_X - 0.4), z + HD - 0.4) < 0.75) return true;
      if (Math.hypot(x - BASIN[0], z - BASIN[1]) < 1.15) return true;
      if (Math.hypot(x, z + HD + 2.4) < 0.95) return true;
      return false;
    };
    const insideWalls = (x, z) => Math.abs(x) < PROPERTY.x - 0.3 && z > PROPERTY.zBack + 0.3 && z < PROPERTY.zFront;
    const nearWall = (x, z) => PROPERTY.x - Math.abs(x) < 2.2 || z - PROPERTY.zBack < 2.2;

    // 1) moss: many tiny, soft tufts, densest around the sand where you look most
    {
      const count = 26000;
      const mesh = (detail.moss = new THREE.InstancedMesh(makeTuft(7, 0.05, 0.06, 0.028, 1.6), swayMaterial(0.25), count));
      let n = 0, tries = 0;
      while (n < count && tries++ < count * 20) {
        p.set((rng() * 2 - 1) * PROPERTY.x, 0, PROPERTY.zBack + rng() * (PROPERTY.zFront - PROPERTY.zBack));
        if (!insideWalls(p.x, p.z) || bare(p.x, p.z)) continue;
        const d = Math.hypot(p.x / 1.3, p.z + 1);
        if (rng() > 1.15 - smoothstep(9, 22, d) * 0.7) continue; // thinner far from the sand
        p.y = landHeight(p.x, p.z) - 0.005;
        q.setFromAxisAngle(up, rng() * 6.28);
        sc.set(1, 0.7 + rng() * 0.7, 1).multiplyScalar(0.8 + rng() * 0.6);
        mesh.setMatrixAt(n, m.compose(p, q, sc));
        // moss greens, with some patches a little more golden
        const patch = fbm(p.x * 0.3 + 7, p.z * 0.3 - 3, 3);
        mesh.setColorAt(n, c.setHSL(0.24 + rng() * 0.05 - patch * 0.02, 0.6 + rng() * 0.15, 0.19 + rng() * 0.09 - Math.max(0, patch) * 0.06));
        n++;
      }
      mesh.count = n;
      mesh.receiveShadow = true;
      scene.add(mesh);
    }

    // 2) taller grass: along the inside of the walls and in the fields outside
    {
      const count = 7000;
      const mesh = (detail.grass = new THREE.InstancedMesh(makeTuft(6, 0.3, 0.16, 0.045, 1.0), swayMaterial(1), count));
      let n = 0, tries = 0;
      while (n < count && tries++ < count * 30) {
        const a = rng() * Math.PI * 2, d = 6 + Math.pow(rng(), 1.4) * 44;
        p.set(Math.sin(a) * d * 1.2, 0, Math.cos(a) * d - 2);
        if (bare(p.x, p.z)) continue;
        if (insideWalls(p.x, p.z) && !nearWall(p.x, p.z)) continue;
        p.y = landHeight(p.x, p.z);
        q.setFromAxisAngle(up, rng() * 6.28);
        sc.setScalar(0.5 + rng() * 0.9);
        mesh.setMatrixAt(n, m.compose(p, q, sc));
        mesh.setColorAt(n, c.setHSL(0.23 + rng() * 0.07, 0.45, 0.2 + rng() * 0.12));
        n++;
      }
      mesh.count = n;
      mesh.receiveShadow = true;
      scene.add(mesh);
    }
  }

  // ---------- Dust motes floating in the sunlight ----------
  {
    const count = 400;
    const base = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) base.set([(rng() - 0.5) * 22, 0.2 + rng() * 4.5, (rng() - 0.5) * 16], i * 3);
    const pos = new Float32Array(base);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const glowCol = new Float32Array(count * 3).fill(1);
    geo.setAttribute('color', new THREE.BufferAttribute(glowCol, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xffd9a0, size: 0.035, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true,
    });
    const dustCol = new THREE.Color(0xffd9a0), flyCol = new THREE.Color(0xd4ff70);
    // a soft round glow (points are square without it)
    {
      const cv = document.createElement('canvas');
      cv.width = cv.height = 64;
      const g = cv.getContext('2d');
      const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.25, 'rgba(255,255,255,0.6)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
      mat.map = new THREE.CanvasTexture(cv);
    }
    const motes = new THREE.Points(geo, mat);
    motes.frustumCulled = false;
    scene.add(motes);
    updaters.push((t) => {
      for (let i = 0; i < count; i++) {
        const o = i * 3;
        pos[o] = base[o] + Math.sin(t * 0.13 + i) * 0.6 + ((t * 0.05 * windUniform.value + i * 0.37) % 4) - 2;
        pos[o + 1] = base[o + 1] + Math.sin(t * 0.21 + i * 1.7) * 0.35;
        pos[o + 2] = base[o + 2] + Math.cos(t * 0.17 + i * 0.9) * 0.5;
      }
      geo.attributes.position.needsUpdate = true;
      const n = nightLevel;
      // by day: soft dust in the sunlight; at night: a few fireflies slowly blinking
      for (let i = 0; i < count; i++) {
        const blink = Math.max(0, Math.sin(t * (0.5 + (i % 7) * 0.09) + i * 2.4)) ** 6 * (i % 3 === 0 ? 1 : 0);
        const v = (1 - n) * 1 + n * blink * 3.5;
        glowCol[i * 3] = glowCol[i * 3 + 1] = glowCol[i * 3 + 2] = v;
      }
      geo.attributes.color.needsUpdate = true;
      mat.color.copy(dustCol).lerp(flyCol, n);
      mat.size = 0.035 + n * 0.05;
      mat.opacity = (0.45 + 0.25 * Math.sin(t * 0.5)) * (1 - n) + n * 0.9;
    });
  }

  // Wind: slow gusts shared by grass, bamboo, leaves and dust
  windUniform.timeUniform = { value: 0 };
  const sunLight = sun;
  const moonCol = new THREE.Color(0x8ea6e8), nightFog = new THREE.Color(0x111826), duskFog = new THREE.Color(0x6a5a70);
  const nightHemiSky = new THREE.Color(0x56658a), dayHemiSky = hemi.color.clone();
  const dir = new THREE.Vector3();
  /**
   * Sets the time of day. st (from daynight.js): sun / moon directions, sun height,
   * and how much it is day (light), twilight, golden hour, midday (noon) and night.
   */
  function setTime(st) {
    nightLevel = st.night;
    // the one shadow-casting light is the sun by day and the moon by night
    const sunI = (photo ? 3.4 : 4.2) * smoothstep(-1, 10, st.sunElev);
    const moonI = 0.65 * smoothstep(-2, 10, st.moonElev) * smoothstep(1, -4, st.sunElev);
    if (sunI >= moonI) {
      dir.copy(st.sunDir);
      sunLight.intensity = sunI;
      // deep orange near the horizon, the golden photo colour in the evening, near white at midday
      sunLight.color.set(0xff7a36).lerp(goldenSun, smoothstep(1, 16, st.sunElev)).lerp(new THREE.Color(0xfff4e6), smoothstep(26, 50, st.sunElev));
    } else {
      dir.copy(st.moonDir);
      sunLight.intensity = moonI;
      sunLight.color.copy(moonCol);
    }
    sunLight.position.copy(dir).multiplyScalar(40);
    hemi.intensity = hemiDay * (0.15 + 0.85 * st.light) + 0.14 * st.night;
    hemi.color.copy(dayHemiSky).lerp(nightHemiSky, st.night);
    // the sky: the photo sky follows the sun round (and steps aside at midday, when its
    // low sun would be in the wrong place), dimmed at night under the night sky layer
    const sunAng = ang(st.sunDir) + st.noon * Math.PI;
    if (photo) {
      const spin = photoSunAng - sunAng;
      scene.backgroundRotation.set(0, spin, 0);
      scene.environmentRotation.set(0, spin, 0);
      scene.backgroundIntensity = 0.03 + 0.52 * st.light;
      scene.environmentIntensity = 0.04 + 0.41 * st.light;
    } else if (classicSky) {
      classicSky.sunPosition.value.copy(st.sunDir);
      classicSky.skyBrightness.value = 0.03 + 0.45 * st.light;
      scene.environmentIntensity = 0.01 + 0.04 * st.light;
    }
    skyLayer.uNight.value = st.night;
    skyLayer.uTwilight.value = st.twilight;
    skyLayer.uNoon.value = st.noon;
    skyLayer.uSunUp.value = smoothstep(14, 30, st.sunElev);
    skyLayer.uSun.value.copy(st.sunDir);
    skyLayer.uMoon.value.copy(st.moonDir);
    // haze: daytime haze, rosy at dusk, deep blue at night
    scene.fog.color.copy(dayHaze).lerp(duskFog, st.twilight * 0.7).lerp(nightFog, 1 - smoothstep(-7, 4, st.sunElev));
    scene.fog.density = (photo ? 0.0034 : 0.0042) * (1 - 0.25 * st.night);
    // things that glow
    if (petalMat) petalMat.emissiveIntensity = 0.15 + 0.85 * st.light;
    wind.glow.value = 0.08 + 0.92 * st.light;
    world.setTime(st.night, st.light);
    andonMat.emissiveIntensity = 0.05 + 1.4 * st.night;
    for (const l of andonLights) l.intensity = 3.2 * st.night;
  }

  // the moss and grass were placed in random order, so showing only the first part
  // of them thins them out evenly
  detail.mossFull = detail.moss.count;
  detail.grassFull = detail.grass.count;
  /** Graphics quality: how much moss and grass to draw, and how sharp the shadows are. */
  function setDetail(s) {
    detail.moss.count = Math.floor(detail.mossFull * s.moss);
    detail.grass.count = Math.floor(detail.grassFull * s.grass);
    world.setForest(s.forest, s.treeShadows);
    if (sun.shadow.mapSize.x !== s.shadow) {
      sun.shadow.mapSize.set(s.shadow, s.shadow);
      if (sun.shadow.map) {
        sun.shadow.map.dispose();
        sun.shadow.map = null;
      }
    }
  }

  return {
    sun,
    setTime,
    setDetail,
    basin: basinPos, // where the water trickles (for its sound)
    colliders: world.colliders, // things the camera must not pass through
    // ground height for the camera: the deck and house floor count as ground
    groundAt: (x, z) => (Math.abs(x) < 13 && z > DECK_Z0 - 0.2 && z < HOUSE_Z + 8 ? DECK_TOP : landHeight(x, z)),
    update(t, dt, sandHeight) {
      skyLayer.uTime.value = t;
      windUniform.time = t;
      windUniform.timeUniform.value = t;
      windUniform.value = 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(t * 0.21) * Math.sin(t * 0.073 + 2));
      wind.time.value = t;
      wind.strength.value = windUniform.value;
      for (const u of updaters) u(t, dt, sandHeight);
    },
  };
}
