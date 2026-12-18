import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { GARDEN_W, GARDEN_D, MAX_STONES, STONE_SINK } from './config.js';

const HOLD_LIFT = 1.1, LIFT_MIN = 0.004, LIFT_MAX = 4.5;
// Top vertical speeds of a held stone (m/s): slow enough that stones resting on it are carried, not flung
const HOLD_UP_SPEED = 2, HOLD_DOWN_SPEED = 3;
import { mulberry32, smoothstep } from './util.js';

const STEP = 1 / 60;
const HF_X = 160, HF_Z = 100; // physics ground resolution

/** Build a unique, natural-looking rock shape from a seed number. */
function makeStoneGeometry(seed, sx, sy, sz) {
  const rng = mulberry32(seed);
  let geo = new THREE.IcosahedronGeometry(1, 5);
  geo.deleteAttribute('normal');
  geo.deleteAttribute('uv');
  geo = mergeVertices(geo);

  const bumps = Array.from({ length: 10 }, () => ({
    dir: new THREE.Vector3(rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1).normalize(),
    amp: rng() * 0.38 - 0.14,
    sharp: 2 + rng() * 8,
  }));
  const ph = [rng() * 10, rng() * 10, rng() * 10];

  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  const bulge = new Float32Array(pos.count);
  const floorY = -sy * 0.6;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    let d = 1;
    for (const b of bumps) d += b.amp * Math.pow(Math.max(0, v.dot(b.dir)), b.sharp);
    d += 0.05 * Math.sin(v.x * 5 + ph[0]) * Math.sin(v.y * 6 + ph[1]) * Math.sin(v.z * 4 + ph[2]);
    d += 0.02 * Math.sin(v.x * 17 + ph[1]) * Math.sin(v.y * 19 + ph[2]) * Math.sin(v.z * 15 + ph[0]);
    d = Math.max(0.65, d);
    bulge[i] = d;
    let y = v.y * d * sy;
    if (y < floorY) y = floorY + (y - floorY) * 0.25; // flatter bottom so stones sit nicely
    pos.setXYZ(i, v.x * d * sx, y, v.z * d * sz);
  }
  geo.computeVertexNormals();

  // Colour: granite-to-slate tones, darker in hollows, moss on top of some stones
  const base = new THREE.Color().setHSL(0.07 + rng() * 0.06, 0.04 + rng() * 0.07, 0.28 + rng() * 0.22);
  const moss = new THREE.Color(0x5a6a2c);
  const mossy = rng() < 0.5;
  const nrm = geo.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    c.copy(base).multiplyScalar(0.8 + (bulge[i] - 1) * 1.3 + (rng() - 0.5) * 0.08);
    if (mossy) c.lerp(moss, smoothstep(0.55, 0.95, nrm.getY(i)) * 0.75);
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/**
 * Photo look for the code-built stones: wraps a real rock photo around them
 * from three sides ("triplanar"), with moss photo where the stone is mossy.
 */
function makePhotoStoneMaterial(photo) {
  const { rockTile, mossTile } = photo.textures;
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.rockMap = { value: rockTile.map };
    shader.uniforms.mossMap = { value: mossTile.map };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObj;\nvarying vec3 vObjN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position;\nvObjN = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D rockMap;
uniform sampler2D mossMap;
varying vec3 vObj;
varying vec3 vObjN;
vec3 tri(sampler2D t, vec3 p, vec3 n) {
  vec3 w = pow(abs(n), vec3(4.0)); w /= (w.x + w.y + w.z);
  return texture2D(t, p.zy).rgb * w.x + texture2D(t, p.xz).rgb * w.y + texture2D(t, p.xy).rgb * w.z;
}`
      )
      .replace(
        '#include <color_fragment>',
        `vec3 p = vObj * 1.3;
vec3 rockC = tri(rockMap, p, vObjN);
#ifdef USE_COLOR
vec3 vc = vec3(vColor.r, vColor.g, vColor.b);
float mossW = clamp((vc.g - max(vc.r, vc.b)) * 12.0, 0.0, 1.0);
float tone = clamp(dot(vc, vec3(0.333)) * 2.6, 0.65, 1.3);
#else
float mossW = 0.0; float tone = 1.0;
#endif
vec3 mossC = tri(mossMap, p * 0.8, vObjN);
diffuseColor.rgb = mix(rockC, mossC, mossW) * tone;`
      );
  };
  return mat;
}

/** Stone material with fine granite speckles and a rough, pitted surface. */
function makeStoneMaterial() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObj;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vObj;
float sh(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float sn(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(sh(i), sh(i + vec3(1,0,0)), f.x), mix(sh(i + vec3(0,1,0)), sh(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(sh(i + vec3(0,0,1)), sh(i + vec3(1,0,1)), f.x), mix(sh(i + vec3(0,1,1)), sh(i + vec3(1,1,1)), f.x), f.y), f.z);
}`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float speck = sh(floor(vObj * 90.0));
float blotch = sn(vObj * 6.0) * 0.6 + sn(vObj * 17.0) * 0.4;
diffuseColor.rgb *= 0.82 + 0.3 * blotch;
diffuseColor.rgb *= speck > 0.97 ? 1.15 : (speck < 0.05 ? 0.7 : 1.0);`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
vec3 q = vObj * 22.0;
float e = 0.08;
float n0 = sn(q);
vec3 bump = vec3(sn(q + vec3(e,0,0)) - n0, sn(q + vec3(0,e,0)) - n0, sn(q + vec3(0,0,e)) - n0) / e;
normal = normalize(normal - (viewMatrix * vec4(bump * 0.035, 0.0)).xyz);`
      );
  };
  return mat;
}

/**
 * The few points a stone's physics shape is built from: for each of `n` directions
 * spread evenly over a sphere, the vertex that sticks out furthest that way. A hull of
 * thousands of scanned points has hundreds of tiny faces, and two such stones resting
 * on each other jitter forever (the contact keeps flipping between faces). This keeps
 * the outline but only ~100 points, so stacks settle and sleep.
 */
function hullPoints(pos, n = 120) {
  const count = pos.length / 3;
  if (count <= n) return pos;
  const picked = new Set();
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let k = 0; k < n; k++) {
    const y = 1 - (2 * (k + 0.5)) / n, rr = Math.sqrt(1 - y * y), a = k * golden;
    const dx = Math.cos(a) * rr, dz = Math.sin(a) * rr;
    let best = 0, bestDot = -Infinity;
    for (let i = 0; i < count; i++) {
      const d = pos[i * 3] * dx + pos[i * 3 + 1] * y + pos[i * 3 + 2] * dz;
      if (d > bestDot) { bestDot = d; best = i; }
    }
    picked.add(best);
  }
  const out = new Float32Array(picked.size * 3);
  let o = 0;
  for (const i of picked) { out[o++] = pos[i * 3]; out[o++] = pos[i * 3 + 1]; out[o++] = pos[i * 3 + 2]; }
  return out;
}

/** Stones with real physics: they tumble, collide, clack and settle into the sand. */
export class Stones {
  constructor(scene, sand, audio, dust, photo = null) {
    this.photo = photo;
    this.scene = scene;
    this.sand = sand;
    this.audio = audio;
    this.dust = dust;
    this.list = [];
    this.byCollider = new Map();
    this.held = null;
    this.holdTarget = new THREE.Vector3();
    this.holdYaw = 0;
    this.riders = new Set();
    this.holdLift = HOLD_LIFT; // gap under a held stone (scroll wheel changes it)
    this.holdVel = new THREE.Vector3();
    this.acc = 0;
    this.changed = false;
    this.hf = null;
    this.hfVersion = -1;
    this.hfTime = 0;
    this.material = photo ? makePhotoStoneMaterial(photo) : makeStoneMaterial();
  }

  async init() {
    await RAPIER.init();
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.events = new RAPIER.EventQueue(true);

    // Safety floor under the sand, plus invisible walls so stones stay inside the frame
    const fixed = (hx, hy, hz, x, y, z) =>
      this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setFriction(1));
    // (thick and tall, so a fast stone can't skip through or fly over them)
    fixed(GARDEN_W / 2 + 2, 1, GARDEN_D / 2 + 2, 0, -1.1, 0);
    fixed(GARDEN_W / 2 + 2, 6, 1, 0, 5, -GARDEN_D / 2 - 1);
    fixed(GARDEN_W / 2 + 2, 6, 1, 0, 5, GARDEN_D / 2 + 1);
    fixed(1, 6, GARDEN_D / 2 + 2, -GARDEN_W / 2 - 1, 5, 0);
    fixed(1, 6, GARDEN_D / 2 + 2, GARDEN_W / 2 + 1, 5, 0);
    this.rebuildGround();
  }

  /** Give the physics engine the current shape of the sand (mounds and hollows). */
  rebuildGround() {
    if (this.hf) this.world.removeCollider(this.hf, false);
    const heights = this.sand.heightfield(HF_X, HF_Z);
    const desc = RAPIER.ColliderDesc.heightfield(HF_Z, HF_X, heights, { x: GARDEN_W, y: 1, z: GARDEN_D }).setFriction(1);
    this.hf = this.world.createCollider(desc);
    this.hfVersion = this.sand.baseVersion;
    for (const s of this.list) if (s !== this.held) s.body.wakeUp();
  }

  /** Physics ground height at a point (for testing that physics matches the visible sand). */
  probe(x, z) {
    const ray = new RAPIER.Ray({ x, y: 5, z }, { x: 0, y: -1, z: 0 });
    const hit = this.world.castRay(ray, 10, true, undefined, undefined, undefined, undefined, (c) => c.handle === this.hf.handle);
    return hit ? 5 - hit.timeOfImpact : null;
  }

  groundAt(x, z) {
    return this.sand.heightAt(x, z);
  }

  /**
   * Add a stone. Either a code-built one ({ seed, size }) or a scanned rock
   * ({ scan: 'model/part', scale }). Scanned rocks fall back to a code-built
   * stone of the same size in the classic look.
   */
  add({ seed, size, p, q, scan, scale }) {
    const rock = scan && this.photo && this.photo.rockByKey.get(scan);
    let geo, material = this.material;
    if (rock) {
      geo = rock.geometry.clone().scale(scale, scale, scale);
      geo.computeBoundingBox();
      const b = geo.boundingBox;
      size = [(b.max.x - b.min.x) / 2, (b.max.y - b.min.y) / 2, (b.max.z - b.min.z) / 2];
      material = rock.material;
    } else {
      if (seed === undefined) seed = [...(scan || 'x')].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
      geo = makeStoneGeometry(seed, size[0], size[1], size[2]);
    }
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = mesh.receiveShadow = true;

    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(p[0], p[1], p[2])
        .setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] })
        .setLinearDamping(0.15)
        .setAngularDamping(0.5)
        .setCcdEnabled(true) // fast throws can't tunnel through walls or the ground
    );
    const hull = RAPIER.ColliderDesc.convexHull(hullPoints(geo.attributes.position.array))
      .setDensity(2.4)
      .setFriction(0.9)
      .setRestitution(0.08)
      .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS);
    const collider = this.world.createCollider(hull, body);
    const mass = body.mass() || 5;
    collider.setContactForceEventThreshold(mass * 9.81 * 5);

    geo.computeBoundingBox();
    const bb = geo.boundingBox;
    const r = Math.max(bb.max.x, -bb.min.x, bb.max.z, -bb.min.z) * 0.85;

    const stone = { seed, size, scan, scale, mesh, body, collider, r, mass, moving: true, lastClack: -1, prevSpeed: 0, airborne: true };
    mesh.userData.stone = stone;
    this.byCollider.set(collider.handle, stone);
    this.list.push(stone);
    this.scene.add(mesh);
    this.sync(stone);
    this.changed = true;
    return stone;
  }

  addRandom(x = (Math.random() - 0.5) * (GARDEN_W - 3), z = (Math.random() - 0.5) * (GARDEN_D - 3)) {
    if (this.list.length >= MAX_STONES) return null;
    const s = 0.35 + Math.random() * 0.75;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.random() * Math.PI * 2, 0));
    if (this.photo) {
      // A random real scanned rock, scaled to a garden-friendly size
      const rock = this.photo.rocks[Math.floor(Math.random() * this.photo.rocks.length)];
      const b = rock.geometry.boundingBox;
      const biggest = Math.max(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z) / 2;
      return this.add({ scan: rock.key, scale: (s * 1.1) / biggest, p: [x, this.groundAt(x, z) + 3.5, z], q: [q.x, q.y, q.z, q.w] });
    }
    return this.add({
      seed: Math.floor(Math.random() * 1e9),
      size: [s * (0.8 + Math.random() * 0.5), s * (0.5 + Math.random() * 0.45), s * (0.7 + Math.random() * 0.5)],
      p: [x, this.groundAt(x, z) + 3.5, z],
      q: [q.x, q.y, q.z, q.w],
    });
  }

  /**
   * Did this stone get out of the garden (through a wall, over it, or under
   * the sand)? Then drop it back in at the nearest spot inside, so it can be
   * seen, moved and removed again. Returns true if it was brought back.
   */
  rescue(s) {
    if (s === this.held) return false;
    const t = s.body.translation();
    const out = Math.abs(t.x) > GARDEN_W / 2 + 0.1 || Math.abs(t.z) > GARDEN_D / 2 + 0.1;
    const below = t.y < this.groundAt(THREE.MathUtils.clamp(t.x, -GARDEN_W / 2, GARDEN_W / 2), THREE.MathUtils.clamp(t.z, -GARDEN_D / 2, GARDEN_D / 2)) - s.size[1] - 0.3;
    if (!out && !below && t.y < 30 && Number.isFinite(t.x + t.y + t.z)) return false;
    const m = s.r + 0.2;
    const x = THREE.MathUtils.clamp(Number.isFinite(t.x) ? t.x : 0, -GARDEN_W / 2 + m, GARDEN_W / 2 - m);
    const z = THREE.MathUtils.clamp(Number.isFinite(t.z) ? t.z : 0, -GARDEN_D / 2 + m, GARDEN_D / 2 - m);
    s.body.setTranslation({ x, y: this.groundAt(x, z) + Math.max(...s.size) + 1.5, z }, true);
    s.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    s.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    s.pressedAt = null;
    s.moving = true;
    this.changed = true;
    return true;
  }

  remove(stone) {
    if (this.held === stone) this.held = null;
    this.world.removeRigidBody(stone.body);
    this.byCollider.delete(stone.collider.handle);
    this.scene.remove(stone.mesh);
    stone.mesh.geometry.dispose();
    this.list.splice(this.list.indexOf(stone), 1);
    this.changed = true;
  }

  clear() {
    [...this.list].forEach((s) => this.remove(s));
  }

  isResting(s) {
    const t = s.body.translation();
    return t.y - this.groundAt(t.x, t.z) < s.size[1] * 1.3;
  }

  /** A stone resting on sand settles into it, pushing the sand underneath aside. */
  sinkIn(s) {
    if (STONE_SINK <= 0) return;
    const t = s.body.translation();
    // Press once per placement (settling again in the same spot doesn't dig deeper)
    if (s.pressedAt && Math.hypot(t.x - s.pressedAt[0], t.z - s.pressedAt[1]) < 0.2) return;
    const box = new THREE.Box3().setFromObject(s.mesh, true);
    // Only when it's sitting on sand (not on top of another stone)
    if (this.groundAt(t.x, t.z) < box.min.y - 0.12) return;
    s.pressedAt = [t.x, t.z];
    const footprint = (Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2) * 0.95;
    const halfH = (box.max.y - box.min.y) / 2;
    const sink = STONE_SINK * Math.min(0.09, 0.02 + s.mass * 0.004);
    if (this.sand.press(box.getCenter(new THREE.Vector3()).x, box.getCenter(new THREE.Vector3()).z, footprint, box.min.y + 0.01, halfH, sink)) {
      this.rebuildGround();
      s.body.wakeUp();
    }
  }

  // ----- Picking up and dropping -----
  grab(stone) {
    const t = stone.body.translation();
    if (this.isResting(stone)) {
      this.sand.print(t.x, t.z, stone.r); // leave its dent behind
      this.dust.puff(t.x, this.groundAt(t.x, t.z) + 0.03, t.z, 14, 0.4, stone.r);
    }
    this.held = stone;
    stone.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
    this.holdLift = HOLD_LIFT;
    this.riders = this.findRiders();
    this.holdTarget.set(t.x, this.holdHeight(t.x, t.z), t.z);
    this.holdVel.set(0, 0, 0);
    this.holdYaw = 0;
    this.audio.lift();
  }

  moveHeld(point) {
    if (!this.held) return;
    const m = this.held.r + 0.05;
    const x = THREE.MathUtils.clamp(point.x, -GARDEN_W / 2 + m, GARDEN_W / 2 - m);
    const z = THREE.MathUtils.clamp(point.z, -GARDEN_D / 2 + m, GARDEN_D / 2 - m);
    this.holdTarget.set(x, this.holdHeight(x, z), z);
  }

  /** Scroll wheel: raise (+) or lower (-) the held stone. */
  liftHeld(amount) {
    if (!this.held) return;
    this.holdLift = THREE.MathUtils.clamp(this.holdLift + amount, LIFT_MIN, LIFT_MAX);
  }

  /**
   * Where the held stone's centre should be over (x, z): its underside floats
   * `holdLift` above the highest thing beneath it, sand or another stone, so
   * you can set it down gently or put it on top of other stones. The stone's
   * real shape (as it's turned right now) is slid straight down from high up
   * until it would first touch something: exact, whatever the rocks look like.
   */
  holdHeight(x, z) {
    return this.restHeight(x, z) + this.holdLift;
  }

  /**
   * Stones sitting on the held stone, and the ones sitting on those (a pile).
   * They're ignored when measuring what's beneath: otherwise lifting a stone from
   * the bottom of a pile would chase the stones it carries ever upward and fling them.
   */
  findRiders(prev = new Set()) {
    const out = new Set();
    const queue = [this.held];
    // A rider bounces a little while carried, so it stays a rider (even without touching
    // for a moment) until it has slid off: no longer above the held stone.
    const h = this.held, ht = h.body.translation();
    for (const o of this.list) {
      if (o === h || !prev.has(o.collider.handle)) continue;
      const t = o.body.translation();
      if (t.y > ht.y && Math.hypot(t.x - ht.x, t.z - ht.z) < (h.r + o.r) * 1.1) { out.add(o.collider.handle); queue.push(o); }
    }
    while (queue.length) {
      const a = queue.pop();
      const ay = a.body.translation().y;
      this.world.contactPairsWith(a.collider, (c) => {
        const o = this.byCollider.get(c.handle);
        if (!o || o === this.held || out.has(c.handle) || o.body.translation().y <= ay + 0.05) return;
        let touching = false;
        this.world.contactPair(a.collider, c, (m) => { if (m.numContacts() > 0) touching = true; });
        if (touching) { out.add(c.handle); queue.push(o); }
      });
    }
    return out;
  }

  /** Centre height at which the held stone would just touch what's beneath (x, z). */
  restHeight(x, z) {
    const s = this.held;
    const FROM = 25;
    const riders = this.riders;
    const hit = this.world.castShape(
      { x, y: FROM, z }, s.body.rotation(), { x: 0, y: -1, z: 0 }, s.collider.shape,
      0, FROM + 5, false, undefined, undefined, undefined, s.body,
      (c) => c.handle === this.hf.handle || (this.byCollider.has(c.handle) && !riders.has(c.handle)),
    );
    return hit ? FROM - hit.time_of_impact : this.groundAt(x, z) + s.size[1];
  }

  rotateHeld(amount) {
    this.holdYaw += amount;
  }

  release() {
    const s = this.held;
    if (!s) return;
    this.held = null;
    s.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    this.holdVel.clampLength(0, 6);
    s.body.setLinvel({ x: this.holdVel.x, y: 0, z: this.holdVel.z }, true);
    s.body.wakeUp();
    s.moving = true;
  }

  footprints() {
    return this.list
      .filter((s) => s !== this.held && this.isResting(s))
      .map((s) => {
        const t = s.body.translation();
        return { x: t.x, z: t.z, r: s.r };
      });
  }

  /** Let physics run with no sounds or sand effects, e.g. when loading a garden. */
  settle(steps = 240) {
    if (this.sand.baseVersion !== this.hfVersion) this.rebuildGround();
    // stones lost in an older garden come back in
    if (this.list.some((s) => this.rescue(s))) steps = Math.max(steps, 240);
    for (let i = 0; i < steps; i++) this.world.step(this.events);
    this.events.drainContactForceEvents(() => {});
    this.list.forEach((s) => { this.sync(s); s.moving = false; s.airborne = false; });
  }

  sync(s) {
    const t = s.body.translation(), r = s.body.rotation();
    s.mesh.position.set(t.x, t.y, t.z);
    s.mesh.quaternion.set(r.x, r.y, r.z, r.w);
  }

  step(dt, time) {
    // Mounds changed? Rebuild the physics ground (a few times a second at most)
    if (this.sand.baseVersion !== this.hfVersion && time - this.hfTime > 0.25) {
      this.hfTime = time;
      this.rebuildGround();
    }

    for (const s of this.list) {
      const v = s.body.linvel();
      s.prevSpeed = Math.hypot(v.x, v.y, v.z);
      s.prevVel = [v.x, v.y, v.z];
    }

    // keep the held stone at its lift above what's beneath (scrolling changes it without moving the mouse)
    // Also look along the way: if the stone is too low to clear what's ahead, it climbs
    // first and only then moves across (otherwise it would bulldoze the stone in its path).
    let blocked = false;
    if (this.held) {
      this.riders = this.findRiders(this.riders);
      const t = this.held.body.translation(), g = this.holdTarget;
      const ahead = Math.max(this.restHeight((t.x + g.x) / 2, (t.z + g.z) / 2), this.restHeight(g.x, g.z));
      g.y = Math.max(this.restHeight(t.x, t.z), ahead) + this.holdLift;
      blocked = t.y < ahead + Math.min(this.holdLift, 0.02) - 0.01;
    }

    this.acc = Math.min(this.acc + dt, STEP * 4);
    const yawQ = new THREE.Quaternion();
    while (this.acc >= STEP) {
      this.acc -= STEP;
      if (this.held) {
        const b = this.held.body;
        const t = b.translation();
        const next = new THREE.Vector3(t.x, t.y, t.z).lerp(this.holdTarget, 0.2);
        if (blocked) { next.x = t.x + (next.x - t.x) * 0.05; next.z = t.z + (next.z - t.z) * 0.05; }
        // rise and sink at a gentle pace: a stone that shoots up launches anything stacked on it
        next.y = THREE.MathUtils.clamp(next.y, t.y - HOLD_DOWN_SPEED * STEP, t.y + HOLD_UP_SPEED * STEP);
        this.holdVel.set((next.x - t.x) / STEP, 0, (next.z - t.z) / STEP);
        b.setNextKinematicTranslation(next);
        const r = b.rotation();
        const q = new THREE.Quaternion(r.x, r.y, r.z, r.w);
        yawQ.setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.holdYaw * 0.2);
        this.holdYaw *= 0.8;
        q.premultiply(yawQ);
        b.setNextKinematicRotation(q);
      }
      this.world.step(this.events);
    }

    // Collisions: sounds, sand puffs and craters
    this.events.drainContactForceEvents((e) => {
      const s1 = this.byCollider.get(e.collider1()), s2 = this.byCollider.get(e.collider2());
      const s = s1 || s2;
      if (!s || time - s.lastClack < 0.15) return;
      const speed = s.prevSpeed;
      if (speed < 0.4 && s !== this.held) return;
      s.lastClack = time;
      const bothStones = !!(s1 && s2);
      const strength = THREE.MathUtils.clamp((speed - 0.3) / 5, 0.12, 1);
      this.audio.clack(strength, bothStones, !bothStones);
      if (!bothStones) {
        const t = s.body.translation();
        const g = this.groundAt(t.x, t.z);
        const [vx, , vz] = s.prevVel || [0, 0, 0];
        const hv = Math.hypot(vx, vz);
        const dx = hv > 0.2 ? vx / hv : 0, dz = hv > 0.2 ? vz / hv : 0;
        // Energy of the hit (heavier and faster = bigger crater)
        const energy = THREE.MathUtils.clamp((0.5 * s.mass * speed * speed) / 120, 0.1, 1.5);
        this.sand.impactBase(t.x + dx * s.r * 0.3, t.z + dz * s.r * 0.3, s.r * 0.9, energy, dx, dz);
        this.sand.impact(t.x, t.z, s.r, strength);
        this.dust.spray(t.x, g + 0.05, t.z, Math.round(20 + energy * 90), 0.5 + energy * 0.8, s.r, dx, dz);
        this.dust.puff(t.x, g + 0.04, t.z, Math.round(10 + strength * 30), 0.4 + strength, s.r);
      }
    });

    for (const s of this.list) {
      this.rescue(s);
      this.sync(s);
      if (s === this.held) continue;
      const sleeping = s.body.isSleeping();
      const t = s.body.translation();
      if (!sleeping) {
        const v = s.body.linvel();
        const speed = Math.hypot(v.x, v.y, v.z);
        if (speed > 0.3) s.moving = true;
        // Rolling or sliding through the sand ploughs up the pattern
        const touching = t.y - this.groundAt(t.x, t.z) < s.size[1] * 0.9;
        if (speed > 0.25 && touching) {
          this.sand.disturb(t.x, t.z, s.r * 1.35, Math.min(0.6, speed * 0.12));
          const hv = Math.hypot(v.x, v.z);
          if (hv > 0.3) this.sand.plough(t.x, t.z, s.r, v.x / hv, v.z / hv, Math.min(0.004, hv * 0.0008) * dt * 60);
        }
      }
      if (s.moving && sleeping) {
        s.moving = false;
        if (this.isResting(s)) {
          this.sand.bed(t.x, t.z, s.r);
          this.sand.imprint(t.x, t.z, s.r);
          this.sinkIn(s);
        }
        this.changed = true;
      }
    }
    this.sand.blockers = this.footprints();
  }

  /** Where every stone is right now, for undo. */
  snapshot() {
    const saved = this.serialize();
    return this.list.map((stone, i) => ({
      stone, data: saved[i], moving: stone.moving, pressedAt: stone.pressedAt,
    }));
  }

  /** Put the stones back as they were in a snapshot: moved, added and removed ones alike. */
  restore(snap) {
    const keep = new Set(snap.map((e) => e.stone));
    [...this.list].forEach((s) => { if (!keep.has(s)) this.remove(s); });
    const placed = snap.map((e) => (this.list.includes(e.stone) ? e.stone : this.add(e.data)));
    const putBack = () => placed.forEach((s, i) => {
      const { data, moving, pressedAt } = snap[i];
      const [x, y, z] = data.p, [qx, qy, qz, qw] = data.q;
      s.body.setTranslation({ x, y, z }, true);
      s.body.setRotation({ x: qx, y: qy, z: qz, w: qw }, true);
      s.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      s.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      Object.assign(s, { moving, pressedAt });
      this.sync(s);
    });
    putBack();
    this.rebuildGround(); // at once, so no stone falls onto the old ground
    // A stone that was just re-created gets a little shove in its first physics step.
    // Take that step now, silently, and put everything back in place again after it.
    this.world.step(this.events);
    this.events.drainContactForceEvents(() => {});
    putBack();
    // resting stones stay asleep: waking them would let them shift and mark the sand again
    placed.forEach((s) => { if (!s.moving) s.body.sleep(); });
    this.list = placed; // same order as before
    this.changed = true;
  }

  serialize() {
    return this.list.map((s) => {
      const t = s.body.translation(), r = s.body.rotation();
      const out = { seed: s.seed, size: s.size, p: [t.x, t.y, t.z], q: [r.x, r.y, r.z, r.w] };
      if (s.scan) Object.assign(out, { scan: s.scan, scale: s.scale });
      return out;
    });
  }
}
