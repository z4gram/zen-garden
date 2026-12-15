import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from './util.js';
import { woodTexture } from './models.js';
import { wind } from './trees.js';

/**
 * A Japanese black pine bonsai in the classic "informal upright" style:
 * a gnarled, tapering trunk with flared surface roots, branches that reach out
 * and droop a little, and layered cloud-shaped pads of pine needles, in an
 * unglazed clay pot with a mossy top, on a wooden display stand.
 * Everything is grown from one seed, so it always looks the same.
 */
export function buildBonsai(scene, x, z, y, barkMat, seed = 7) {
  const rng = mulberry32(seed);
  const g = new THREE.Group();

  // ---------- Display stand ----------
  const standWood = new THREE.MeshStandardMaterial({ map: woodTexture('#33241a', '#160e08'), roughness: 0.42 });
  const roundedRect = (w, d, r) => {
    const s = new THREE.Shape();
    s.moveTo(-w / 2 + r, -d / 2);
    s.lineTo(w / 2 - r, -d / 2);
    s.quadraticCurveTo(w / 2, -d / 2, w / 2, -d / 2 + r);
    s.lineTo(w / 2, d / 2 - r);
    s.quadraticCurveTo(w / 2, d / 2, w / 2 - r, d / 2);
    s.lineTo(-w / 2 + r, d / 2);
    s.quadraticCurveTo(-w / 2, d / 2, -w / 2, d / 2 - r);
    s.lineTo(-w / 2, -d / 2 + r);
    s.quadraticCurveTo(-w / 2, -d / 2, -w / 2 + r, -d / 2);
    return s;
  };
  // a flat slab with softly rounded edges, from y0 up to y0 + h
  const slab = (w, d, r, h, bevel = 0.012) => {
    const geo = new THREE.ExtrudeGeometry(roundedRect(w - bevel * 2, d - bevel * 2, r), {
      depth: h - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 8,
    });
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, bevel, 0);
    return geo;
  };
  const add = (geo, mat, px = 0, py = 0, pz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(px, py, pz);
    g.add(m);
    return m;
  };
  add(slab(1.46, 0.9, 0.05, 0.065), standWood, 0, 0.585, 0);
  // apron under the top, legs, and low rails between the legs
  for (const s of [-1, 1]) {
    add(new THREE.BoxGeometry(1.24, 0.07, 0.03), standWood, 0, 0.55, s * 0.355);
    add(new THREE.BoxGeometry(0.03, 0.07, 0.66), standWood, s * 0.6, 0.55, 0);
    add(new THREE.BoxGeometry(0.03, 0.035, 0.62), standWood, s * 0.6, 0.12, 0);
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const leg = add(new THREE.CylinderGeometry(0.032, 0.026, 0.55, 10), standWood, sx * 0.6, 0.31, sz * 0.355);
    leg.scale.set(1.25, 1, 1.25);
    add(new THREE.CylinderGeometry(0.04, 0.045, 0.035, 10), standWood, sx * 0.6, 0.0175, sz * 0.355);
  }

  // ---------- Pot: unglazed brown clay, slightly tapered, with a rim and little feet ----------
  const clay = new THREE.MeshStandardMaterial({ map: clayTexture(), roughness: 0.78, color: 0xb39886 });
  const potY = 0.69;
  const body = slab(1.0, 0.66, 0.07, 0.17);
  {
    const p = body.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const k = 0.9 + 0.1 * (p.getY(i) / 0.17); // narrower at the bottom
      p.setX(i, p.getX(i) * k);
      p.setZ(i, p.getZ(i) * k);
    }
    body.computeVertexNormals();
  }
  add(body, clay, 0, potY, 0);
  {
    // rim band: a ring around the top edge (open in the middle, where the soil is)
    const ring = roundedRect(1.05, 0.71, 0.08);
    ring.holes.push(roundedRect(0.97, 0.63, 0.06));
    const rim = new THREE.ExtrudeGeometry(ring, { depth: 0.04, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2, curveSegments: 8 });
    rim.rotateX(-Math.PI / 2);
    add(rim, clay, 0, potY + 0.155, 0);
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(slab(0.13, 0.09, 0.03, 0.05, 0.01), clay, sx * 0.36, potY - 0.04, sz * 0.21);
  // soil top: moss with a little soil and grit showing through
  const soilY = potY + 0.182; // just below the top of the rim
  const soil = add(new THREE.ShapeGeometry(roundedRect(0.975, 0.635, 0.06), 8).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: mossSoilTexture(), roughness: 1 }), 0, soilY, 0);
  soil.receiveShadow = true;
  // soft moss mounds and a small accent stone on the soil
  const mossMat = new THREE.MeshStandardMaterial({ map: mossSoilTexture(true), roughness: 1 });
  for (let i = 0; i < 6; i++) {
    const m = add(new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), mossMat, -0.12 + (rng() - 0.5) * 0.7, soilY - 0.005, (rng() - 0.5) * 0.4);
    const s = 0.04 + rng() * 0.05;
    m.scale.set(s, s * 0.5, s * (0.7 + rng() * 0.5));
  }
  {
    const geo = new THREE.DodecahedronGeometry(1, 1);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) * (p.getY(i) > 0 ? 0.55 : 0.2));
    geo.computeVertexNormals();
    const stone = add(geo, new THREE.MeshStandardMaterial({ color: 0x5d5a55, roughness: 0.6 }), 0.3, soilY, 0.12);
    stone.scale.set(0.07, 0.06, 0.05);
    stone.rotation.y = 0.6;
  }

  // ---------- Trunk ----------
  const base = new THREE.Vector3(-0.12, soilY - 0.03, 0.02);
  const T = (px, py, pz) => new THREE.Vector3(base.x + px, base.y + py, base.z + pz);
  const trunk = new THREE.CatmullRomCurve3([
    T(0, 0, 0), T(0.09, 0.16, 0.03), T(0.0, 0.36, 0.07), T(-0.13, 0.55, 0.0), T(-0.06, 0.74, -0.07),
    T(0.09, 0.9, -0.03), T(0.13, 1.05, 0.03), T(0.06, 1.19, 0.02), T(0.03, 1.27, 0.0),
  ]);
  // thick at the base with a flare where it meets the roots, then a strong taper
  const trunkR = (t) => 0.024 + 0.085 * Math.pow(1 - t, 1.6) + 0.04 * Math.exp(-t * 22);
  const bark = [];
  bark.push(organicTube(trunk, 90, 18, trunkR, 0.09, rng));
  // surface roots (nebari) spreading out and down into the moss
  for (let r = 0; r < 7; r++) {
    const a = (r / 7) * Math.PI * 2 + rng() * 0.5;
    const len = 0.2 + rng() * 0.16;
    const c = new THREE.CatmullRomCurve3([
      T(Math.cos(a) * 0.04, 0.05, Math.sin(a) * 0.04),
      T(Math.cos(a) * len * 0.45, 0.012, Math.sin(a) * len * 0.4),
      T(Math.cos(a) * len, -0.025, Math.sin(a) * len * 0.8),
    ]);
    bark.push(organicTube(c, 14, 8, (t) => 0.045 * (1 - t) + 0.008, 0.08, rng));
  }

  // ---------- Branches and foliage pads ----------
  // [height along trunk, compass direction, length, droop]: low branches long, top ones short
  const branches = [
    [0.33, 0.15, 0.62, 0.1],
    [0.45, Math.PI + 0.25, 0.55, 0.08],
    [0.52, -Math.PI / 2 - 0.4, 0.4, 0.06],
    [0.62, 0.6, 0.42, 0.06],
    [0.7, Math.PI - 0.5, 0.36, 0.05],
    [0.78, Math.PI / 2 + 0.3, 0.3, 0.04],
    [0.86, -0.4, 0.26, 0.03],
  ];
  const pads = []; // { center, rx, ry, rz, rot }
  const tmp = new THREE.Vector3();
  for (const [t, az, len, droop] of branches) {
    const start = trunk.getPointAt(t);
    const dir = new THREE.Vector3(Math.cos(az), 0, -Math.sin(az));
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    const P = (f, dy, ds = 0) => start.clone().addScaledVector(dir, len * f).addScaledVector(side, ds).add(tmp.set(0, dy, 0));
    // out and slightly down, then the tip lifts up towards the light
    const c = new THREE.CatmullRomCurve3([P(0, 0), P(0.3, 0.02, (rng() - 0.5) * 0.05), P(0.62, -droop, (rng() - 0.5) * 0.06), P(1, -droop * 0.6 + 0.03, 0)]);
    const r0 = trunkR(t) * 0.5;
    bark.push(organicTube(c, 30, 10, (u) => r0 * (1 - u) + 0.008, 0.08, rng));
    // twigs fanning out sideways along the outer part of the branch
    for (const f of [0.5, 0.72, 0.92]) {
      for (const s of [-1, 1]) {
        if (rng() < 0.25) continue;
        const from = c.getPointAt(f);
        const tl = len * (0.22 + rng() * 0.12);
        const to = from.clone().addScaledVector(side, s * tl).addScaledVector(dir, tl * 0.5).add(tmp.set(0, 0.015, 0));
        const mid = from.clone().lerp(to, 0.5).add(tmp.set(0, -0.012, 0));
        bark.push(organicTube(new THREE.CatmullRomCurve3([from, mid, to]), 8, 6, (u) => 0.011 * (1 - u) + 0.005, 0.05, rng));
      }
    }
    // the foliage pad: a wide, flat cloud over the outer two-thirds of the branch
    const center = c.getPointAt(0.72).add(tmp.set(0, 0.045, 0));
    pads.push({ center, rx: len * 0.48 + 0.06, ry: 0.07 + len * 0.05, rz: len * 0.4 + 0.06, rot: az });
    // and a smaller cloud near the tip
    pads.push({ center: c.getPointAt(1).add(tmp.set(0, 0.04, 0)), rx: 0.11 + len * 0.1, ry: 0.06, rz: 0.1 + len * 0.08, rot: az + 0.5 });
  }
  // the crown (apex)
  const apex = trunk.getPointAt(1);
  pads.push({ center: apex.clone().add(tmp.set(0, 0.03, 0)), rx: 0.2, ry: 0.11, rz: 0.17, rot: 0.3 });
  pads.push({ center: trunk.getPointAt(0.93).add(tmp.set(-0.08, 0.0, 0.05)), rx: 0.14, ry: 0.07, rz: 0.12, rot: 1.2 });

  const barkGeo = mergeGeometries(bark.map((b) => b.toNonIndexed()));
  barkGeo.computeVertexNormals();
  add(barkGeo, barkMat);

  const needles = add(needlePads(pads, rng), needleMaterial());
  needles.userData.noAO = true;

  g.traverse((o) => {
    if (o.isMesh) o.castShadow = o.receiveShadow = true;
  });
  g.scale.setScalar(1.5);
  g.position.set(x, y, z);
  scene.add(g);
  return g;
}

/**
 * A tube along a curve with a changing radius and natural, knobbly bark
 * (the surface bulges a little, in ridges that twist along the trunk).
 */
function organicTube(curve, segs, radial, radiusAt, bump, rng) {
  const geo = new THREE.TubeGeometry(curve, segs, 1, radial, false);
  const p = geo.attributes.position, c = new THREE.Vector3(), v = new THREE.Vector3();
  const ph = rng() * 10;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, c);
    const r = radiusAt(t);
    for (let k = 0; k <= radial; k++) {
      const a = (k / radial) * Math.PI * 2;
      const n = 1 + bump * (Math.sin(a * 3 + t * 14 + ph) * 0.6 + Math.sin(a * 7 - t * 31 + ph * 2) * 0.4);
      const idx = i * (radial + 1) + k;
      v.fromBufferAttribute(p, idx).sub(c).multiplyScalar(r * n).add(c);
      p.setXYZ(idx, v.x, v.y, v.z);
    }
  }
  // close the thin end so it doesn't look hollow
  geo.computeVertexNormals();
  return geo;
}

/**
 * Cloud-shaped pads of pine needles: many small needle-tuft cards on the surface
 * of a flattened dome (flat underneath, rounded on top). The undersides are
 * shaded darker and the tops catch the light, like a real, well-kept bonsai.
 */
function needlePads(pads, rng) {
  const pos = [], nrm = [], uv = [], col = [], idx = [];
  const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), n = new THREE.Vector3(), c = new THREE.Vector3(), v = new THREE.Vector3();
  const tangent = new THREE.Vector3(), bi = new THREE.Vector3();
  const corners = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]];
  for (const pad of pads) {
    const area = Math.PI * pad.rx * pad.rz;
    const count = Math.round(area * 4200) + 30;
    const cs = Math.cos(pad.rot), sn = Math.sin(pad.rot);
    for (let i = 0; i < count; i++) {
      // a point in the pad's ellipse, then up onto its dome (some fill the inside too)
      const a = rng() * Math.PI * 2, r = Math.sqrt(rng());
      const lx = Math.cos(a) * r * pad.rx, lz = Math.sin(a) * r * pad.rz;
      const top = Math.sqrt(Math.max(0, 1 - r * r));
      const shell = rng() < 0.78;
      const ly = shell ? pad.ry * (top * 0.85 - 0.15) : pad.ry * (rng() * top * 0.7 - 0.25);
      c.set(pad.center.x + lx * cs + lz * sn, pad.center.y + ly, pad.center.z - lx * sn + lz * cs);
      // lighting normal: outwards from the dome, mostly upwards
      n.set((lx / pad.rx) * cs + (lz / pad.rz) * sn, 1.2 * top + 0.2, -(lx / pad.rx) * sn + (lz / pad.rz) * cs).normalize();
      // the card faces roughly along that normal, spun randomly
      tangent.set(rng() - 0.5, rng() * 0.6, rng() - 0.5).cross(n).normalize();
      bi.crossVectors(n, tangent);
      q.setFromAxisAngle(n, rng() * Math.PI * 2);
      const s = 0.075 + rng() * 0.06;
      // darker underneath and inside, lighter and fresher on top
      const height = THREE.MathUtils.clamp((ly / pad.ry + 0.25) / 1.1, 0, 1);
      const shade = (0.45 + 0.6 * height) * (shell ? 1 : 0.7);
      const hue = rng();
      const base = pos.length / 3;
      for (const [x, y] of corners) {
        v.copy(tangent).multiplyScalar(x * s).addScaledVector(bi, y * s * 0.8).applyQuaternion(q).add(c);
        pos.push(v.x, v.y, v.z);
        nrm.push(n.x, n.y, n.z);
        uv.push(x + 0.5, y + 0.5);
        col.push(shade * (0.88 + hue * 0.12), shade * (0.95 + hue * 0.05), shade * 0.85);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  return geo;
}

/** Needle cards: see-through edges, a gentle sway, no shiny sheen, a little light through them. */
function needleMaterial() {
  const mat = new THREE.MeshStandardMaterial({
    map: needleTexture(), vertexColors: true, color: 0x9cb873, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.8,
  });
  mat.alphaToCoverage = true;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = wind.time;
    shader.uniforms.uWind = wind.strength;
    shader.uniforms.uGlow = wind.glow;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uWind;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
float ph = dot(position, vec3(3.1, 1.7, 2.3));
transformed += vec3(sin(uTime * 1.7 + ph), 0.0, cos(uTime * 1.3 + ph)) * 0.004 * uWind;`
      );
    shader.fragmentShader = 'uniform float uGlow;\n' + shader.fragmentShader
      .replace(
        '#include <normal_fragment_begin>',
        THREE.ShaderChunk.normal_fragment_begin.replace('float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', 'float faceDirection = 1.0;')
      )
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.1 * uGlow;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor = vec3(0.0);\nmaterial.specularF90 = 0.0;');
  };
  return mat;
}

// ---------- Painted textures ----------
function canvas(size, draw) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  draw(ctx, size);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; // tiles cleanly (no smeared edges)
  return tex;
}

/** A few tufts of pine needles fanning out from their twigs (transparent background). */
function needleTexture() {
  return canvas(256, (g, s) => {
    const tuft = (cx, cy, len, spread, count, dir) => {
      for (let i = 0; i < count; i++) {
        const a = dir + (Math.random() - 0.5) * spread;
        const l = len * (0.65 + Math.random() * 0.35);
        const ex = cx + Math.cos(a) * l, ey = cy + Math.sin(a) * l;
        const grad = g.createLinearGradient(cx, cy, ex, ey);
        const light = 28 + Math.random() * 18;
        grad.addColorStop(0, `hsl(105, 45%, ${light - 12}%)`);
        grad.addColorStop(1, `hsl(${85 + Math.random() * 15}, 50%, ${light + 10}%)`);
        g.strokeStyle = grad;
        g.lineWidth = 2.2 + Math.random() * 1.2;
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(cx, cy);
        g.quadraticCurveTo((cx + ex) / 2 + (Math.random() - 0.5) * 6, (cy + ey) / 2 + (Math.random() - 0.5) * 6, ex, ey);
        g.stroke();
      }
    };
    // tufts point upwards and outwards, like pine candles
    tuft(s * 0.5, s * 0.78, s * 0.42, 2.2, 70, -Math.PI / 2);
    tuft(s * 0.3, s * 0.82, s * 0.32, 1.8, 40, -Math.PI / 2 - 0.5);
    tuft(s * 0.7, s * 0.82, s * 0.32, 1.8, 40, -Math.PI / 2 + 0.5);
    tuft(s * 0.5, s * 0.55, s * 0.3, 2.6, 40, -Math.PI / 2);
  });
}

/** Moss with patches of dark soil and a little grit. */
function mossSoilTexture(allMoss = false) {
  return canvas(512, (g, s) => {
    g.fillStyle = allMoss ? '#3d5a1f' : '#3a2d22';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 2600; i++) {
      const x = Math.random() * s, y = Math.random() * s, r = 3 + Math.random() * 12;
      g.fillStyle = `hsl(${78 + Math.random() * 22}, ${30 + Math.random() * 20}%, ${13 + Math.random() * 13}%)`;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    for (let i = 0; i < 500; i++) {
      g.fillStyle = `hsl(30, 10%, ${35 + Math.random() * 30}%)`;
      g.fillRect(Math.random() * s, Math.random() * s, 2, 2);
    }
  });
}

/** Unglazed clay: warm brown with fine speckles and faint streaks. */
function clayTexture() {
  return canvas(256, (g, s) => {
    g.fillStyle = '#6e5546';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 4000; i++) {
      const l = 22 + Math.random() * 22;
      g.fillStyle = `hsla(22, 22%, ${l}%, 0.5)`;
      g.fillRect(Math.random() * s, Math.random() * s, 1 + Math.random() * 2, 1 + Math.random() * 2);
    }
    for (let i = 0; i < 30; i++) {
      g.fillStyle = `hsla(25, 20%, ${20 + Math.random() * 15}%, 0.12)`;
      g.fillRect(0, Math.random() * s, s, 2 + Math.random() * 6);
    }
  });
}
