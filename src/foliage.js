import * as THREE from 'three';

/**
 * Realistic-looking foliage without image files: leaves are painted onto
 * see-through textures in code, then placed on hundreds of small cards.
 * Each card's lighting direction points away from the middle of the tree,
 * so the whole canopy shades like one soft, leafy volume.
 */

function paint(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  draw(g, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function mapleLeafPath(g, r) {
  // 5 pointed lobes with little teeth
  g.beginPath();
  const lobes = 5;
  for (let i = 0; i <= lobes * 6; i++) {
    const a = (i / (lobes * 6)) * Math.PI * 2 - Math.PI / 2;
    const phase = (i % 6) / 6;
    const lobe = Math.pow(Math.abs(Math.sin(phase * Math.PI)), 0.6);
    const tooth = i % 2 ? 0.88 : 1;
    const rr = r * (0.42 + 0.58 * lobe) * tooth;
    const x = Math.cos(a) * rr, y = Math.sin(a) * rr;
    i === 0 ? g.moveTo(x, y) : g.lineTo(x, y);
  }
  g.closePath();
}

/** A cluster of Japanese maple leaves on a transparent background. */
export function mapleTexture(hues = [[0, 78, 42], [8, 85, 46], [18, 88, 50], [355, 70, 36], [28, 90, 52]]) {
  return paint(512, (g, s) => {
    // a few twigs underneath
    g.strokeStyle = 'rgba(60,35,25,0.9)';
    g.lineWidth = 3;
    for (let i = 0; i < 6; i++) {
      g.beginPath();
      g.moveTo(s / 2, s * 0.95);
      g.quadraticCurveTo(s / 2 + (Math.random() - 0.5) * s * 0.3, s * 0.6, Math.random() * s, Math.random() * s * 0.6);
      g.stroke();
    }
    for (let i = 0; i < 85; i++) {
      const x = s * (0.12 + Math.random() * 0.76), y = s * (0.12 + Math.random() * 0.76);
      if (Math.hypot(x - s / 2, y - s / 2) > s * 0.44) continue;
      const r = s * (0.045 + Math.random() * 0.05);
      const [h, sat, l] = hues[Math.floor(Math.random() * hues.length)];
      g.save();
      g.translate(x, y);
      g.rotate(Math.random() * Math.PI * 2);
      mapleLeafPath(g, r);
      const lum = l + (Math.random() - 0.5) * 14;
      g.fillStyle = `hsl(${h},${sat}%,${lum}%)`;
      g.fill();
      g.strokeStyle = `hsla(${h},${sat}%,${lum - 14}%,0.8)`;
      g.lineWidth = 1;
      g.stroke();
      // veins
      g.strokeStyle = `hsla(${h},${sat}%,${lum + 12}%,0.5)`;
      for (let v = 0; v < 5; v++) {
        const a = (v / 5) * Math.PI * 2 - Math.PI / 2;
        g.beginPath();
        g.moveTo(0, 0);
        g.lineTo(Math.cos(a) * r * 0.8, Math.sin(a) * r * 0.8);
        g.stroke();
      }
      g.restore();
    }
  });
}

/** Small oval leaves for bushes; optional pink flowers (azalea). */
export function bushTexture(flowers = false) {
  return paint(512, (g, s) => {
    for (let i = 0; i < 260; i++) {
      const x = s * (0.08 + Math.random() * 0.84), y = s * (0.08 + Math.random() * 0.84);
      if (Math.hypot(x - s / 2, y - s / 2) > s * 0.46) continue;
      g.save();
      g.translate(x, y);
      g.rotate(Math.random() * Math.PI * 2);
      const l = 18 + Math.random() * 22;
      g.fillStyle = `hsl(${95 + Math.random() * 30},${40 + Math.random() * 20}%,${l}%)`;
      g.beginPath();
      g.ellipse(0, 0, s * 0.028, s * 0.012, 0, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = `hsla(100,40%,${l + 15}%,0.6)`;
      g.beginPath();
      g.moveTo(-s * 0.025, 0);
      g.lineTo(s * 0.025, 0);
      g.stroke();
      g.restore();
    }
    if (flowers) {
      for (let i = 0; i < 70; i++) {
        const x = s * (0.12 + Math.random() * 0.76), y = s * (0.12 + Math.random() * 0.76);
        if (Math.hypot(x - s / 2, y - s / 2) > s * 0.42) continue;
        const r = s * (0.015 + Math.random() * 0.012);
        for (let p = 0; p < 5; p++) {
          const a = (p / 5) * Math.PI * 2;
          g.fillStyle = `hsl(${330 + Math.random() * 15},70%,${55 + Math.random() * 15}%)`;
          g.beginPath();
          g.ellipse(x + Math.cos(a) * r, y + Math.sin(a) * r, r * 0.9, r * 0.6, a, 0, Math.PI * 2);
          g.fill();
        }
        g.fillStyle = '#f5e08a';
        g.beginPath();
        g.arc(x, y, r * 0.35, 0, Math.PI * 2);
        g.fill();
      }
    }
  });
}

/** A pine branch spray: a stem along the card with needles sticking out. */
export function pineTexture() {
  return paint(512, (g, s) => {
    const twigs = [[0.5, 0.98, 0.5, 0.04, 6]];
    for (let i = 0; i < 16; i++) {
      const y = 0.9 - i * 0.052;
      const side = i % 2 ? 1 : -1;
      const reach = (0.18 + Math.random() * 0.2) * (1 - i * 0.03);
      twigs.push([0.5, y, 0.5 + side * reach, y - 0.1, 3]);
    }
    for (const [x0, y0, x1, y1, w] of twigs) {
      g.strokeStyle = '#4a3423';
      g.lineWidth = w;
      g.beginPath();
      g.moveTo(x0 * s, y0 * s);
      g.lineTo(x1 * s, y1 * s);
      g.stroke();
      const len = Math.hypot(x1 - x0, y1 - y0) * s;
      const steps = Math.floor(len / 3);
      for (let k = 0; k < steps; k++) {
        const t = k / steps;
        const x = (x0 + (x1 - x0) * t) * s, y = (y0 + (y1 - y0) * t) * s;
        const taper = 1 - t * 0.6;
        for (const side of [-1, 1]) {
          const a = Math.atan2(y1 - y0, x1 - x0) + side * (0.9 + Math.random() * 0.4);
          const n = s * 0.075 * taper * (0.7 + Math.random() * 0.5);
          g.strokeStyle = `hsl(${115 + Math.random() * 30},${30 + Math.random() * 20}%,${16 + Math.random() * 16}%)`;
          g.lineWidth = 2.5;
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x + Math.cos(a) * n, y + Math.sin(a) * n);
          g.stroke();
        }
      }
    }
  });
}

/** Leaf material: see-through edges, soft volumetric lighting, a touch of glow when backlit. */
export function leafMaterial(map, { glow = 0.12, roughness = 0.75 } = {}) {
  const mat = new THREE.MeshStandardMaterial({ map, alphaTest: 0.45, side: THREE.DoubleSide, roughness, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <normal_fragment_begin>',
        THREE.ShaderChunk.normal_fragment_begin.replace('float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', 'float faceDirection = 1.0;')
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
totalEmissiveRadiance += diffuseColor.rgb * ${glow.toFixed(3)};`
      );
  };
  return mat;
}

/**
 * Builds one mesh of many leaf cards.
 * clusters: [{ center: Vector3, radius: Vector3 (ellipsoid), count, size }]
 * volumeCenter: the point the lighting normals point away from.
 */
export function cardCloud(clusters, volumeCenter, rng = Math.random) {
  const pos = [], nrm = [], uv = [], idx = [];
  const q = new THREE.Quaternion(), e = new THREE.Euler(), n = new THREE.Vector3(), c = new THREE.Vector3();
  const corners = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]];
  const v = new THREE.Vector3();
  for (const cl of clusters) {
    for (let i = 0; i < cl.count; i++) {
      // random point inside the cluster's ellipsoid (more towards the outside)
      const dir = new THREE.Vector3(rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1).normalize();
      const r = Math.pow(rng(), 0.4);
      c.set(cl.center.x + dir.x * cl.radius.x * r, cl.center.y + dir.y * cl.radius.y * r, cl.center.z + dir.z * cl.radius.z * r);
      e.set(rng() * Math.PI, rng() * Math.PI * 2, rng() * Math.PI);
      q.setFromEuler(e);
      const s = cl.size * (0.75 + rng() * 0.5);
      n.copy(c).sub(volumeCenter).normalize();
      n.y += 0.35;
      n.normalize();
      const base = pos.length / 3;
      for (const [x, y] of corners) {
        v.set(x * s, y * s, 0).applyQuaternion(q).add(c);
        pos.push(v.x, v.y, v.z);
        nrm.push(n.x, n.y, n.z);
        uv.push(x + 0.5, y + 0.5);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

/** A conifer made of drooping branch cards around a trunk (origin at the base). */
export function pineGeometry(rng = Math.random) {
  const pos = [], nrm = [], uv = [], idx = [];
  const levels = 16, height = 7.5;
  const v = new THREE.Vector3(), n = new THREE.Vector3();
  for (let l = 0; l < levels; l++) {
    const t = l / (levels - 1);
    const y = 1.4 + t * (height - 1.6);
    const len = 2.2 * (1 - t) + 0.4;
    const branches = Math.max(6, Math.round(13 - t * 6));
    for (let b = 0; b < branches; b++) {
      const a = (b / branches) * Math.PI * 2 + l * 0.7 + rng() * 0.4;
      const dx = Math.cos(a), dz = Math.sin(a);
      const droop = 0.3 + rng() * 0.25;
      const w = len * 0.95;
      // card from the trunk outwards, tilted down; texture runs base(v=1) → tip(v=0)
      const px = -dz, pz = dx;
      const tipX = dx * len, tipY = -len * droop, tipZ = dz * len;
      const quad = [
        [-px * w * 0.3, 0.05, -pz * w * 0.3, 0, 1],
        [px * w * 0.3, 0.05, pz * w * 0.3, 1, 1],
        [tipX + px * w * 0.5, tipY, tipZ + pz * w * 0.5, 1, 0],
        [tipX - px * w * 0.5, tipY, tipZ - pz * w * 0.5, 0, 0],
      ];
      n.set(dx, 0.8, dz).normalize();
      const base = pos.length / 3;
      for (const [x, yy, z, u, vv] of quad) {
        v.set(x, y + yy, z);
        pos.push(v.x, v.y, v.z);
        nrm.push(n.x, n.y, n.z);
        uv.push(u, vv);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  // top tuft
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI;
    const dx = Math.cos(a) * 0.35, dz = Math.sin(a) * 0.35;
    const base = pos.length / 3;
    for (const [x, y, z, u, vv] of [[-dx, height - 0.4, -dz, 0, 1], [dx, height - 0.4, dz, 1, 1], [dx, height + 0.5, dz, 1, 0], [-dx, height + 0.5, -dz, 0, 0]]) {
      pos.push(x, y, z);
      nrm.push(0, 1, 0);
      uv.push(u, vv);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}
