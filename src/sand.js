import * as THREE from 'three';
import {
  GARDEN_W, GARDEN_D, RES_X, RES_Z, BASE_MIN, BASE_MAX, DETAIL_MAX, GROOVE_DEPTH, SPACING, STONE_DISTURBANCE, RAKE_LEVELING,
} from './config.js';

const N = RES_X * RES_Z;
const CELL_X = GARDEN_W / RES_X;
const CELL_Z = GARDEN_D / RES_Z;
const SEG_X = 400, SEG_Z = 250; // mesh resolution
const TAU = Math.PI * 2;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// Cheap repeatable "random" value for a position (used for messy sand)
function hash(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function rough(x, z) {
  return 0.6 * Math.sin(x * 31 + z * 7) * Math.sin(z * 27 - x * 5) + 0.8 * (hash(x, z) - 0.5);
}

/**
 * The sand is a big grid of heights (a "heightmap") in two layers:
 * base (mounds, hollows) + detail (grooves, ripples, stone marks).
 * Tools change the numbers; the GPU turns them into a shaded surface.
 */
export class Sand {
  constructor(scene, photo = null) {
    const sandPhoto = photo && photo.textures.sand;
    this.base = new Float32Array(N);
    this.detail = new Float32Array(N);
    this.texData = new Float32Array(N * 2); // R = total height, G = detail only
    this.blockers = []; // stones the tools must go around: [{ x, z, r }]
    this.changed = false; // needs saving
    this.baseVersion = 0; // bumps whenever mounds change (physics rebuilds the ground)
    this.box = null; // region changed since last frame

    const tex = new THREE.DataTexture(this.texData, RES_X, RES_Z, THREE.RGFormat, THREE.FloatType);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter; // blurred copies for far-away sand (no shimmering)
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
    this.tex = tex;

    const geo = new THREE.PlaneGeometry(GARDEN_W, GARDEN_D, SEG_X, SEG_Z);
    const mat = new THREE.MeshStandardMaterial({ color: 0xf2e3c6, roughness: 0.95, metalness: 0 });
    if (sandPhoto) mat.defines = { SAND_PHOTO: '' };

    // Customise three.js's standard material: compute crisp per-pixel normals
    // from the heightmap so every groove catches the light, plus sand colouring.
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.heightTex = { value: tex };
      shader.uniforms.texel = { value: new THREE.Vector2(1 / RES_X, 1 / RES_Z) };
      shader.uniforms.worldTexel = { value: new THREE.Vector2(CELL_X, CELL_Z) };
      if (sandPhoto) {
        shader.uniforms.sandPhoto = { value: sandPhoto.map };
        shader.uniforms.sandPhotoN = { value: sandPhoto.normalMap };
      }

      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vHUv;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHUv = uv;');

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
uniform sampler2D heightTex;
uniform vec2 texel;
uniform vec2 worldTexel;
varying vec2 vHUv;
#ifdef SAND_PHOTO
uniform sampler2D sandPhoto;
uniform sampler2D sandPhotoN;
#endif
float sandHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float sandNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(sandHash(i), sandHash(i + vec2(1, 0)), f.x), mix(sandHash(i + vec2(0, 1)), sandHash(i + vec2(1, 1)), f.x), f.y);
}`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
// How many sand cells fit in one screen pixel here: far away = many = use blurrier data
vec2 cellPos = vHUv * vec2(${RES_X}.0, ${RES_Z}.0);
float cellsPerPixel = max(length(dFdx(cellPos)), length(dFdy(cellPos)));
float sandLod = max(0.0, log2(cellsPerPixel) + 0.5);
float sandStep = exp2(sandLod);
vec2 hs = textureLod(heightTex, vHUv, sandLod).rg;
float grain = mix(sandHash(floor(vHUv * vec2(${RES_X * 2}.0, ${RES_Z * 2}.0))), 0.5, clamp(cellsPerPixel - 0.5, 0.0, 1.0));
float cavity = smoothstep(${(-GROOVE_DEPTH).toFixed(4)}, ${GROOVE_DEPTH.toFixed(4)}, hs.g);
float tone = sandNoise(vHUv * vec2(24.0, 15.0)) * 0.6 + sandNoise(vHUv * vec2(90.0, 56.0)) * 0.4;
diffuseColor.rgb *= mix(0.80, 1.04, cavity) * (0.94 + 0.12 * grain);
diffuseColor.rgb *= mix(vec3(0.96, 0.95, 0.97), vec3(1.03, 1.0, 0.95), tone);
#ifdef SAND_PHOTO
// Real sand photo (repeated every 1.2 m) for grain and colour
vec2 photoUv = vHUv * vec2(${GARDEN_W.toFixed(1)}, ${GARDEN_D.toFixed(1)}) / 1.2;
vec3 grainPhoto = texture2D(sandPhoto, photoUv).rgb;
float photoLum = dot(grainPhoto, vec3(0.333));
diffuseColor.rgb *= mix(vec3(1.0), grainPhoto / max(photoLum, 0.05) * (0.55 + 0.45 * photoLum / 0.45), 0.85);
#endif`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `vec2 o = texel * sandStep;
float hL = textureLod(heightTex, vHUv - vec2(o.x, 0.0), sandLod).r;
float hR = textureLod(heightTex, vHUv + vec2(o.x, 0.0), sandLod).r;
float hD = textureLod(heightTex, vHUv - vec2(0.0, o.y), sandLod).r;
float hU = textureLod(heightTex, vHUv + vec2(0.0, o.y), sandLod).r;
vec3 nW = normalize(vec3(-(hR - hL) / (2.0 * worldTexel.x * sandStep), 1.0, (hU - hD) / (2.0 * worldTexel.y * sandStep)));
#ifdef SAND_PHOTO
// tiny grain bumps from the photo (fade out in the distance)
vec2 pn = texture2D(sandPhotoN, photoUv).xy * 2.0 - 1.0;
nW = normalize(nW + vec3(pn.x, 0.0, -pn.y) * 0.35 * clamp(1.5 - cellsPerPixel, 0.0, 1.0));
#endif
normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);`
        );
    };

    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = true; // mounds cast shadows
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  // ---------- Coordinate helpers ----------
  toGrid(x, z) {
    return [(x / GARDEN_W + 0.5) * RES_X - 0.5, (0.5 - z / GARDEN_D) * RES_Z - 0.5];
  }

  /** Smooth (bilinear) total height at a world position. */
  heightAt(x, z) {
    const [gi, gj] = this.toGrid(x, z);
    const fi = clamp(gi, 0, RES_X - 1.001), fj = clamp(gj, 0, RES_Z - 1.001);
    const i = Math.floor(fi), j = Math.floor(fj), tx = fi - i, tz = fj - j;
    const k = j * RES_X + i;
    const h = (n) => this.base[n] + this.detail[n];
    const top = h(k) * (1 - tx) + h(k + 1) * tx;
    const bot = h(k + RES_X) * (1 - tx) + h(k + RES_X + 1) * tx;
    return top * (1 - tz) + bot * tz;
  }

  baseAt(x, z) {
    const [gi, gj] = this.toGrid(x, z);
    const i = clamp(Math.round(gi), 0, RES_X - 1), j = clamp(Math.round(gj), 0, RES_Z - 1);
    return this.base[j * RES_X + i];
  }

  /**
   * Run cb(index, dx, dz) for every cell within `radius` of (cx, cz).
   * Cells under stones are skipped unless ignoreStones is true.
   */
  each(cx, cz, radius, cb, ignoreStones = false) {
    const [gi, gj] = this.toGrid(cx, cz);
    const ri = radius / CELL_X + 1, rj = radius / CELL_Z + 1;
    const i0 = Math.max(0, Math.floor(gi - ri)), i1 = Math.min(RES_X - 1, Math.ceil(gi + ri));
    const j0 = Math.max(0, Math.floor(gj - rj)), j1 = Math.min(RES_Z - 1, Math.ceil(gj + rj));
    if (i0 > i1 || j0 > j1) return;
    const blockers = ignoreStones ? [] : this.blockers.filter((b) => Math.hypot(b.x - cx, b.z - cz) < b.r + radius + 0.1);

    for (let j = j0; j <= j1; j++) {
      const wz = (0.5 - (j + 0.5) / RES_Z) * GARDEN_D;
      for (let i = i0; i <= i1; i++) {
        const wx = ((i + 0.5) / RES_X - 0.5) * GARDEN_W;
        let blocked = false;
        for (const b of blockers) {
          const bx = wx - b.x, bz = wz - b.z;
          if (bx * bx + bz * bz < b.r * b.r) { blocked = true; break; }
        }
        if (!blocked) cb(j * RES_X + i, wx - cx, wz - cz, wx, wz);
      }
    }
    this.touch(i0, i1, j0, j1);
  }

  touch(i0, i1, j0, j1) {
    const b = this.box;
    this.box = b ? [Math.min(b[0], i0), Math.max(b[1], i1), Math.min(b[2], j0), Math.max(b[3], j1)] : [i0, i1, j0, j1];
    this.changed = true;
  }

  setDetail(k, v) {
    this.detail[k] = clamp(v, -DETAIL_MAX, DETAIL_MAX);
  }

  // ---------- Pattern tools (detail layer) ----------

  // ---------- Raking ----------
  // Each tine of the rake carves its own groove along the exact path it travels.
  // For every sand cell we remember the distance to the nearest tine path in this
  // stroke, so curves and tight turns stay clean instead of smearing.

  beginStroke() {
    if (!this.strokeDist) {
      this.strokeDist = new Float32Array(N).fill(Infinity);
      this.strokeOrig = new Float32Array(N);
      this.strokeTouched = [];
    }
    this.endStroke();
  }

  endStroke() {
    if (!this.strokeTouched) return;
    for (const k of this.strokeTouched) this.strokeDist[k] = Infinity;
    this.strokeTouched.length = 0;
  }

  /**
   * Move the rake head from (ax, az) facing angle ha to (bx, bz) facing hb.
   * Heading = direction of travel; tines sit across it, `width` wide.
   */
  rakeMove(ax, az, ha, bx, bz, hb, width) {
    if (!this.strokeDist) this.beginStroke();
    const tines = Math.max(2, Math.round(width / SPACING));
    const half = (tines * SPACING) / 2;
    const pax = Math.cos(ha), paz = -Math.sin(ha); // sideways (perpendicular to travel)
    const pbx = Math.cos(hb), pbz = -Math.sin(hb);
    const T = []; // tine segments [x0, z0, x1, z1]
    for (let t = 0; t <= tines; t++) {
      const lat = -half + t * SPACING;
      T.push([ax + pax * lat, az + paz * lat, bx + pbx * lat, bz + pbz * lat]);
    }
    const reach = SPACING * 0.5;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const s of T) {
      minX = Math.min(minX, s[0], s[2]); maxX = Math.max(maxX, s[0], s[2]);
      minZ = Math.min(minZ, s[1], s[3]); maxZ = Math.max(maxZ, s[1], s[3]);
    }
    const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
    const radius = Math.hypot(maxX - minX, maxZ - minZ) / 2 + reach;
    const mx = bx - ax, mz = bz - az, mlen2 = mx * mx + mz * mz;
    const band = []; // every cell under the rake this step

    this.each(cx, cz, radius, (k, ox, oz, wx, wz) => {
      // nearest tine path
      let d = Infinity;
      for (const s of T) {
        const sx = s[2] - s[0], sz = s[3] - s[1];
        const l2 = sx * sx + sz * sz;
        let u = l2 > 0 ? ((wx - s[0]) * sx + (wz - s[1]) * sz) / l2 : 0;
        u = u < 0 ? 0 : u > 1 ? 1 : u;
        const dx = wx - s[0] - sx * u, dz = wz - s[1] - sz * u;
        const dd = dx * dx + dz * dz;
        if (dd < d) d = dd;
      }
      d = Math.sqrt(d);
      if (d > reach) return;
      // how far sideways from the rake's centre line (to soften the outer edges)
      let u = mlen2 > 0 ? ((wx - ax) * mx + (wz - az) * mz) / mlen2 : 0;
      u = u < 0 ? 0 : u > 1 ? 1 : u;
      const px = pax + (pbx - pax) * u, pz = paz + (pbz - paz) * u;
      const lat = Math.abs((wx - (ax + mx * u)) * px + (wz - (az + mz * u)) * pz);
      const w = lat <= half ? 1 : Math.max(0, 1 - (lat - half) / reach);
      if (w <= 0) return;
      band.push(k);
      if (d >= this.strokeDist[k]) return;
      if (this.strokeDist[k] === Infinity) {
        this.strokeOrig[k] = this.detail[k];
        this.strokeTouched.push(k);
      }
      this.strokeDist[k] = d;
      const target = -GROOVE_DEPTH * Math.cos((TAU * d) / SPACING);
      const ws = w * w * (3 - 2 * w);
      this.setDetail(k, this.strokeOrig[k] + (target - this.strokeOrig[k]) * ws);
    });

    // The tines also drag sand from high spots into low spots, so mounds get
    // a little lower and wider every time you rake over them (no sand is lost).
    if (band.length > 1 && mlen2 > 0) {
      let mean = 0;
      for (const k of band) mean += this.base[k];
      mean /= band.length;
      const f = Math.min(0.06, Math.sqrt(mlen2) * RAKE_LEVELING);
      let moved = 0;
      for (const k of band) {
        const dlt = (mean - this.base[k]) * f;
        this.base[k] += dlt;
        moved += Math.abs(dlt);
      }
      if (moved > 1e-5) {
        this.baseVersion++;
        this.slump((ax + bx) / 2, (az + bz) / 2, half + 0.3, 1);
      }
    }
  }

  // ---------- Level board ----------
  // A flat board dragged across the sand. Under the board, the sand is eased
  // towards the average height under the board: bumps go down, dips fill up.
  // Because it moves sand towards the average, no sand is ever lost or made.
  // The ends of the board fade out softly, so it never cuts walls or trenches.

  /** Move the board from (ax, az) to (bx, bz) facing angle hb. Returns the board's height. */
  levelMove(ax, az, ha, bx, bz, hb, width, strength = 0.45) {
    const half = width / 2;
    const dx = Math.sin(hb), dz = Math.cos(hb); // travel direction
    const px = Math.cos(hb), pz = -Math.sin(hb); // along the board
    const move = Math.hypot(bx - ax, bz - az);
    const depth = 0.22; // how much sand the board's edge works at once (front to back)
    const behind = move + depth;
    const cells = [], weights = [];
    let sumW = 0, sumWH = 0;
    this.each(bx, bz, Math.hypot(half, behind) + 0.05, (k, ox, oz) => {
      const along = ox * dx + oz * dz;
      const lat = Math.abs(ox * px + oz * pz);
      if (lat > half || along > 0.06 || along < -behind) return;
      // soft ends (last 30% of each half) and soft front/back edges
      const tl = Math.min(1, (half - lat) / (half * 0.3));
      const ta = Math.min(1, (0.06 - along) / 0.06, (along + behind) / 0.08);
      const w = tl * tl * (3 - 2 * tl) * Math.max(0, ta);
      if (w <= 0) return;
      cells.push(k);
      weights.push(w);
      sumW += w;
      sumWH += w * this.base[k];
    });
    if (sumW <= 0) return null;
    const target = sumWH / sumW;
    // Move every cell part of the way to the average (weighted, so the total is unchanged)
    for (let n = 0; n < cells.length; n++) {
      const k = cells[n], w = weights[n];
      this.base[k] += (target - this.base[k]) * strength * w;
      this.detail[k] *= 1 - 0.75 * w; // leaves a smooth, freshly-levelled surface
    }
    // A gentle smoothing pass between neighbours (also keeps the total the same)
    const inSet = new Map(cells.map((k, n) => [k, weights[n]]));
    for (const [k, w] of inSet) {
      for (const nb of [k + 1, k + RES_X]) {
        const wn = inSet.get(nb);
        if (wn === undefined) continue;
        const flux = (this.base[k] - this.base[nb]) * 0.24 * Math.min(w, wn);
        this.base[k] -= flux;
        this.base[nb] += flux;
      }
    }
    this.baseVersion++;
    return target;
  }

  /** Concentric rings around (cx, cz), drawn only between radii rIn and rOut. */
  ring(cx, cz, r0, rIn, rOut, rMax) {
    this.each(cx, cz, rOut, (k, ox, oz) => {
      const d = Math.hypot(ox, oz);
      if (d < rIn || d >= rOut) return;
      const target = -GROOVE_DEPTH * Math.cos((TAU * (d - r0)) / SPACING);
      const fade = Math.min(1, (rMax - d) / 0.35);
      this.setDetail(k, this.detail[k] + (target - this.detail[k]) * fade);
    });
  }

  /** Smooth tool: flattens patterns and softens mounds. */
  smooth(cx, cz, radius, strength) {
    const b = this.base;
    this.each(cx, cz, radius, (k, ox, oz) => {
      const d = Math.hypot(ox, oz);
      if (d > radius) return;
      const f = Math.min(1, strength * (1 - d / radius) ** 2);
      this.detail[k] *= 1 - f;
      const avg = (b[k - 1] + b[k + 1] + b[k - RES_X] + b[k + RES_X]) * 0.25;
      if (avg === avg) b[k] += (avg - b[k]) * f; // (avg === avg) skips edge cells
    });
    this.baseVersion++;
  }

  // ---------- Shape tools (base layer) ----------

  /** Pour sand: raises a soft mound and buries the patterns under it. */
  pile(cx, cz, radius, amount) {
    const s = radius * 0.5;
    this.each(cx, cz, radius, (k, ox, oz, wx, wz) => {
      const g = Math.exp(-(ox * ox + oz * oz) / (s * s));
      if (g < 0.01) return;
      this.base[k] = clamp(this.base[k] + amount * g, BASE_MIN, BASE_MAX);
      const cover = Math.min(1, g * amount * 30);
      this.setDetail(k, this.detail[k] * (1 - cover) + rough(wx, wz) * 0.003 * cover);
    }, true); // also under stones: they get lifted by the new sand
    this.baseVersion++;
  }

  /**
   * Real sand can't stand too steep: it slides down until the slope is gentle
   * enough (the "angle of repose"). This lets sand trickle down in an area.
   */
  slump(cx, cz, radius, iterations = 3) {
    const maxStep = Math.tan((32 * Math.PI) / 180) * CELL_X;
    const [gi, gj] = this.toGrid(cx, cz);
    const ri = radius / CELL_X + 2, rj = radius / CELL_Z + 2;
    const i0 = Math.max(1, Math.floor(gi - ri)), i1 = Math.min(RES_X - 2, Math.ceil(gi + ri));
    const j0 = Math.max(1, Math.floor(gj - rj)), j1 = Math.min(RES_Z - 2, Math.ceil(gj + rj));
    if (i0 > i1 || j0 > j1) return;
    const b = this.base;
    for (let it = 0; it < iterations; it++) {
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const k = j * RES_X + i;
          for (const n of [k + 1, k + RES_X]) {
            const diff = b[k] - b[n];
            if (diff > maxStep) {
              const move = (diff - maxStep) * 0.5;
              b[k] -= move;
              b[n] += move;
            } else if (diff < -maxStep) {
              const move = (-diff - maxStep) * 0.5;
              b[k] += move;
              b[n] -= move;
            }
          }
        }
      }
    }
    this.touch(i0, i1 + 1, j0, j1 + 1);
    this.baseVersion++;
  }

  /** Dig sand away to make a hollow. */
  dig(cx, cz, radius, amount) {
    const s = radius * 0.5;
    this.each(cx, cz, radius, (k, ox, oz, wx, wz) => {
      const g = Math.exp(-(ox * ox + oz * oz) / (s * s));
      if (g < 0.01) return;
      this.base[k] = clamp(this.base[k] - amount * g, BASE_MIN, BASE_MAX);
      const cover = Math.min(1, g * amount * 30);
      this.setDetail(k, this.detail[k] * (1 - cover) + rough(wx, wz) * 0.004 * cover);
    }, true); // also under stones: they sink into the hollow
    this.baseVersion++;
  }

  // ---------- Stone effects ----------

  /** Messes up the pattern, like a stone rolling or sliding through it. */
  disturb(cx, cz, r, strength) {
    strength *= STONE_DISTURBANCE;
    if (strength <= 0) return;
    this.each(cx, cz, r, (k, ox, oz, wx, wz) => {
      const d = Math.hypot(ox, oz);
      if (d > r) return;
      const f = Math.min(1, strength * (1 - d / r) ** 1.5);
      this.setDetail(k, this.detail[k] + (rough(wx, wz) * 0.01 - this.detail[k]) * f);
    });
  }

  /**
   * A stone thumping into the sand. Sand is moved, not created: what's pushed
   * out of the crater piles up in a rim, more of it on the side the stone was
   * travelling towards. Slopes then slump, so hitting a mound knocks it in.
   */
  impactBase(cx, cz, r, strength, dirX = 0, dirZ = 0) {
    strength = Math.min(1.5, strength * STONE_DISTURBANCE);
    if (strength <= 0.05) return;
    const depth = 0.05 * strength;
    const rimOut = r * (1.7 + strength * 0.8);
    const cells = [];
    let removed = 0, rimWeight = 0;
    this.each(cx, cz, rimOut, (k, ox, oz) => {
      const d = Math.hypot(ox, oz);
      if (d > rimOut) return;
      if (d < r) {
        const dig = depth * (1 - (d / r) ** 2);
        this.base[k] = Math.max(BASE_MIN, this.base[k] - dig);
        removed += dig;
      } else {
        const t = (d - r) / (rimOut - r);
        const toward = d > 0 ? (ox * dirX + oz * dirZ) / d : 0;
        const wgt = Math.sin(Math.PI * Math.pow(t, 0.7)) * (1 + 1.2 * Math.max(0, toward));
        cells.push(k, wgt);
        rimWeight += wgt;
      }
    }, true);
    if (rimWeight > 0) {
      for (let n = 0; n < cells.length; n += 2) {
        const k = cells[n];
        this.base[k] = Math.min(BASE_MAX, this.base[k] + (removed * cells[n + 1]) / rimWeight);
      }
    }
    this.baseVersion++;
    this.slump(cx, cz, rimOut + 0.4, 4);
  }

  /**
   * A resting stone pushes the sand under it aside: sand higher than the
   * stone's bottom (plus a little sink for its weight) moves out into a rim.
   * Returns true if any sand moved.
   */
  press(cx, cz, r, bottomY, halfH, sink) {
    const inner = r, outer = r * 1.7;
    let removed = 0;
    const rim = [];
    let rimW = 0;
    this.each(cx, cz, outer, (k, ox, oz) => {
      const d = Math.hypot(ox, oz);
      if (d > outer) return;
      if (d < inner) {
        // follow the stone's rounded underside: deepest in the middle
        const t = d / inner;
        const target = bottomY - sink + halfH * (1 - Math.sqrt(Math.max(0, 1 - t * t)));
        if (this.base[k] > target) {
          removed += this.base[k] - target;
          this.base[k] = Math.max(BASE_MIN, target);
        }
      } else {
        const w = Math.sin((Math.PI * (d - inner)) / (outer - inner));
        rim.push(k, w);
        rimW += w;
      }
    }, true);
    if (removed < 1e-4 || rimW <= 0) return false;
    for (let n = 0; n < rim.length; n += 2) {
      const k = rim[n];
      this.base[k] = Math.min(BASE_MAX, this.base[k] + (removed * rim[n + 1]) / rimW);
      this.detail[k] *= 0.6; // pushed-up sand loses some of its pattern
    }
    this.baseVersion++;
    this.slump(cx, cz, outer + 0.4, 3);
    return true;
  }

  /** A grain-sized lump where flying sand lands (also breaks the pattern there). */
  deposit(x, z, amount = 0.006) {
    const r = 0.07;
    this.each(x, z, r, (k, ox, oz, wx, wz) => {
      const g = 1 - Math.hypot(ox, oz) / r;
      if (g <= 0) return;
      this.setDetail(k, this.detail[k] * (1 - g * 0.6) + amount * g * (0.6 + rough(wx, wz)));
    });
  }

  /** A stone sliding or rolling pushes sand ahead of it and to the sides. */
  plough(cx, cz, r, dirX, dirZ, amount) {
    amount *= STONE_DISTURBANCE;
    if (amount <= 0) return;
    const reach = r * 1.4;
    this.each(cx, cz, reach, (k, ox, oz) => {
      const d = Math.hypot(ox, oz);
      if (d > reach || d < r * 0.8) return;
      const ahead = (ox * dirX + oz * dirZ) / d;
      const t = 1 - (d - r * 0.8) / (reach - r * 0.8);
      this.base[k] = Math.min(BASE_MAX, this.base[k] + amount * t * (0.4 + Math.max(0, ahead)));
    }, true);
    this.baseVersion++;
  }

  /** The pattern-level mess of an impact (scattered grooves, flicked grains). */
  impact(cx, cz, r, strength) {
    strength = Math.min(1.5, strength * STONE_DISTURBANCE);
    if (strength <= 0) return;
    const reach = r * (1.6 + strength * 1.4);
    this.each(cx, cz, reach, (k, ox, oz, wx, wz) => {
      const d = Math.hypot(ox, oz);
      if (d > reach) return;
      let v = this.detail[k];
      if (d < r * 0.95) {
        v += (-0.022 * strength - v) * 0.8; // crater (mostly under the stone)
      } else if (d < r * 1.5) {
        const t = (d - r * 0.95) / (r * 0.55);
        const mess = Math.min(1, strength * 1.2);
        v += (rough(wx, wz) * 0.01 - v) * mess; // pattern destroyed
        v += 0.03 * strength * Math.sin(Math.PI * t) * (0.7 + 0.6 * hash(wx, wz)); // rim
      } else {
        const t = 1 - (d - r * 1.5) / (reach - r * 1.5);
        const spray = hash(wx * 3.1, wz * 2.7);
        const mess = t * t * strength * 0.8;
        v += (rough(wx, wz) * 0.008 - v) * mess;
        if (spray > 0.985 - t * 0.04) v += 0.012 * strength; // flicked grains
      }
      this.setDetail(k, v);
    }, true); // also under the landing stone itself (it already counts as resting)
  }

  /**
   * Sand under a stone that has come to rest: its weight presses the raked
   * pattern flat, so no groove ridges poke up through the stone.
   */
  bed(cx, cz, r) {
    const reach = r * 1.1;
    this.each(cx, cz, reach, (k, ox, oz, wx, wz) => {
      const d = Math.hypot(ox, oz);
      if (d > reach) return;
      const f = d < r * 0.85 ? 1 : 1 - (d - r * 0.85) / (reach - r * 0.85);
      this.setDetail(k, this.detail[k] + (-0.014 + rough(wx, wz) * 0.002 - this.detail[k]) * f);
    }, true);
  }

  /** The dent a stone leaves behind when you pick it up. */
  print(cx, cz, r) {
    if (STONE_DISTURBANCE <= 0) return;
    const reach = r * 1.3;
    this.each(cx, cz, reach, (k, ox, oz, wx, wz) => {
      const d = Math.hypot(ox, oz);
      if (d > reach) return;
      let v = this.detail[k];
      if (d < r) v += (-0.014 + rough(wx, wz) * 0.002 - v) * 0.9;
      else v += 0.012 * Math.sin((Math.PI * (d - r)) / (reach - r)) + (rough(wx, wz) * 0.006 - v) * 0.4;
      this.setDetail(k, v);
    }, true);
  }

  /** Little rim when a stone settles. */
  imprint(cx, cz, r) {
    const w = 0.2 + r * 0.1;
    this.each(cx, cz, r + w, (k, ox, oz) => {
      const d = Math.hypot(ox, oz);
      if (d < r * 0.95 || d > r + w) return;
      this.setDetail(k, this.detail[k] + 0.01 * Math.sin((Math.PI * (d - r * 0.95)) / (w + r * 0.05)));
    });
  }

  // ---------- Whole-garden patterns ----------

  /** Classic straight raked lines across the whole garden (keeps mounds). */
  fillLines() {
    for (let j = 0; j < RES_Z; j++) {
      const z = (0.5 - (j + 0.5) / RES_Z) * GARDEN_D;
      const v = -GROOVE_DEPTH * Math.cos((TAU * z) / SPACING);
      this.detail.fill(v, j * RES_X, (j + 1) * RES_X);
    }
    this.touch(0, RES_X - 1, 0, RES_Z - 1);
  }

  /** Rings around every stone, the traditional pattern. */
  ringAll(footprints) {
    for (const f of footprints) {
      const rMax = f.r + 1.1;
      this.ring(f.x, f.z, f.r, f.r, rMax, rMax);
    }
  }

  clearAll() {
    this.base.fill(0);
    this.detail.fill(0);
    this.baseVersion++;
    this.touch(0, RES_X - 1, 0, RES_Z - 1);
  }

  /** Put back an earlier copy of the sand (undo). */
  restore(base, detail) {
    this.endStroke();
    this.base.set(base);
    this.detail.set(detail);
    this.baseVersion++;
    this.touch(0, RES_X - 1, 0, RES_Z - 1);
  }

  /** Ground shape for the physics engine (rows along z, columns along x). */
  heightfield(nx, nz) {
    const out = new Float32Array((nx + 1) * (nz + 1));
    for (let col = 0; col <= nx; col++) {
      const x = -GARDEN_W / 2 + (col / nx) * GARDEN_W;
      for (let row = 0; row <= nz; row++) {
        const z = -GARDEN_D / 2 + (row / nz) * GARDEN_D;
        out[row + col * (nz + 1)] = this.baseAt(x, z);
      }
    }
    return out;
  }

  // ---------- Saving ----------
  toBytes() {
    const out = new Uint8Array(N * 3);
    const base16 = new Uint16Array(out.buffer, 0, N);
    const det8 = new Int8Array(out.buffer, N * 2, N);
    const bs = 65535 / (BASE_MAX - BASE_MIN), ds = 127 / DETAIL_MAX;
    for (let i = 0; i < N; i++) {
      base16[i] = Math.round((this.base[i] - BASE_MIN) * bs);
      det8[i] = Math.round(this.detail[i] * ds);
    }
    return out;
  }

  fromBytes(bytes) {
    const copy = new Uint8Array(bytes); // aligned copy
    if (copy.length === N) {
      // Old save format: patterns only
      const det8 = new Int8Array(copy.buffer);
      this.base.fill(0);
      for (let i = 0; i < N; i++) this.detail[i] = det8[i] * (DETAIL_MAX / 127);
    } else if (copy.length === N * 3) {
      const base16 = new Uint16Array(copy.buffer, 0, N);
      const det8 = new Int8Array(copy.buffer, N * 2, N);
      const bs = (BASE_MAX - BASE_MIN) / 65535, ds = DETAIL_MAX / 127;
      for (let i = 0; i < N; i++) {
        this.base[i] = base16[i] * bs + BASE_MIN;
        this.detail[i] = det8[i] * ds;
      }
    } else {
      return false;
    }
    this.baseVersion++;
    this.touch(0, RES_X - 1, 0, RES_Z - 1);
    return true;
  }

  /** Push changed cells to the GPU texture and reshape the mesh. */
  update() {
    if (!this.box) return;
    const [i0, i1, j0, j1] = this.box;
    this.box = null;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const k = j * RES_X + i;
        this.texData[k * 2] = this.base[k] + this.detail[k];
        this.texData[k * 2 + 1] = this.detail[k];
      }
    }
    this.tex.needsUpdate = true;

    // Move mesh vertices in the changed area to the new height
    // (normals matter for the ambient-occlusion effect; the look comes from the texture)
    const pos = this.mesh.geometry.attributes.position;
    const nrm = this.mesh.geometry.attributes.normal;
    const a0 = Math.max(0, Math.floor((i0 / RES_X) * SEG_X) - 1), a1 = Math.min(SEG_X, Math.ceil(((i1 + 1) / RES_X) * SEG_X) + 1);
    const b0 = Math.max(0, Math.floor((1 - (j1 + 1) / RES_Z) * SEG_Z) - 1), b1 = Math.min(SEG_Z, Math.ceil((1 - j0 / RES_Z) * SEG_Z) + 1);
    const e = 0.05;
    for (let b = b0; b <= b1; b++) {
      const z = -GARDEN_D / 2 + (b / SEG_Z) * GARDEN_D;
      for (let a = a0; a <= a1; a++) {
        const x = -GARDEN_W / 2 + (a / SEG_X) * GARDEN_W;
        const v = b * (SEG_X + 1) + a;
        pos.setZ(v, this.heightAt(x, z));
        const dhdx = (this.baseAt(x + e, z) - this.baseAt(x - e, z)) / (2 * e);
        const dhdz = (this.baseAt(x, z + e) - this.baseAt(x, z - e)) / (2 * e);
        const inv = 1 / Math.hypot(dhdx, dhdz, 1);
        nrm.setXYZ(v, -dhdx * inv, dhdz * inv, inv);
      }
    }
    pos.needsUpdate = true;
    nrm.needsUpdate = true;
  }
}
