import * as THREE from 'three';
import { SPACING } from './config.js';

// ---------- Painted textures (drawn in code, no image files needed) ----------

function canvasTexture(w, h, draw, repeat = [1, 1]) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(...repeat);
  tex.anisotropy = 8;
  return tex;
}

/** Wood grain: long wavy streaks in two tones. */
export function woodTexture(light = '#a87a4c', dark = '#6e4a2c', repeat = [1, 1]) {
  return canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = light;
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) {
      const x = Math.random() * w, width = 0.5 + Math.random() * 2.5;
      g.strokeStyle = dark;
      g.globalAlpha = 0.15 + Math.random() * 0.35;
      g.lineWidth = width;
      g.beginPath();
      g.moveTo(x, 0);
      for (let y = 0; y <= h; y += 16) g.lineTo(x + Math.sin(y * 0.03 + i) * 4, y);
      g.stroke();
    }
    g.globalAlpha = 1;
  }, repeat);
}

/** Bamboo: pale green-gold with fine vertical fibres. */
function bambooTexture() {
  return canvasTexture(128, 256, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, '#b59a55');
    grad.addColorStop(0.5, '#d8c07a');
    grad.addColorStop(1, '#b0954f');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 40; i++) {
      g.strokeStyle = 'rgba(90,70,30,0.15)';
      g.beginPath();
      const x = Math.random() * w;
      g.moveTo(x, 0);
      g.lineTo(x, h);
      g.stroke();
    }
    g.fillStyle = 'rgba(80,60,25,0.55)';
    g.fillRect(0, h * 0.5 - 3, w, 6);
  }, [1, 3]);
}

const mats = {};
function materials() {
  if (mats.wood) return mats;
  mats.wood = new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.6 });
  mats.darkWood = new THREE.MeshStandardMaterial({ map: woodTexture('#7a5232', '#4a2e1a'), roughness: 0.65 });
  mats.bamboo = new THREE.MeshStandardMaterial({ map: bambooTexture(), roughness: 0.45 });
  mats.metal = new THREE.MeshStandardMaterial({ color: 0x8d9094, metalness: 0.85, roughness: 0.35 });
  mats.rusty = new THREE.MeshStandardMaterial({ color: 0x5c5450, metalness: 0.6, roughness: 0.55 });
  mats.sand = new THREE.MeshStandardMaterial({ color: 0xe9d9b8, roughness: 1 });
  return mats;
}

function shadowed(obj) {
  obj.traverse((m) => {
    if (m.isMesh) m.castShadow = true;
  });
  return obj;
}

// ---------- Tools ----------

/** Wooden rake with a bamboo handle. Origin = middle of the tine tips. */
export function makeRake(width) {
  const m = materials();
  const g = new THREE.Group();
  const tines = Math.max(2, Math.round(width / SPACING));
  const w = tines * SPACING;
  const head = new THREE.Mesh(new THREE.BoxGeometry(w + 0.14, 0.07, 0.09), m.wood);
  head.position.y = 0.15;
  g.add(head);
  const tineGeo = new THREE.CylinderGeometry(0.016, 0.009, 0.13, 6);
  for (let k = 0; k <= tines; k++) {
    const t = new THREE.Mesh(tineGeo, m.wood);
    t.position.set(-w / 2 + k * SPACING, 0.065, 0);
    g.add(t);
  }
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.03, 2.3, 10), m.bamboo);
  const tilt = Math.atan2(1.7, 1.1);
  handle.rotation.x = tilt;
  handle.position.set(0, 0.17 + Math.cos(tilt) * 1.15, Math.sin(tilt) * 1.15);
  g.add(handle);
  // two little braces between handle and head
  for (const s of [-1, 1]) {
    const brace = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.32, 6), m.bamboo);
    brace.position.set(s * 0.12, 0.26, 0.1);
    brace.rotation.set(tilt * 0.6, 0, s * 0.7);
    g.add(brace);
  }
  return shadowed(g);
}

/** Level board: a long flat plank on its edge with a handle. Origin = middle of the bottom edge. */
export function makeLeveler(width) {
  const m = materials();
  const g = new THREE.Group();
  const w = width + 0.2;
  const plank = new THREE.Mesh(new THREE.BoxGeometry(w, 0.13, 0.035), m.wood);
  plank.position.y = 0.065;
  g.add(plank);
  const cap = new THREE.Mesh(new THREE.BoxGeometry(w, 0.025, 0.07), m.darkWood);
  cap.position.y = 0.14;
  g.add(cap);
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.03, 2.3, 10), m.bamboo);
  const tilt = Math.atan2(1.7, 1.1);
  handle.rotation.x = tilt;
  handle.position.set(0, 0.15 + Math.cos(tilt) * 1.15, Math.sin(tilt) * 1.15);
  g.add(handle);
  for (const s of [-1, 1]) {
    const brace = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.45, 6), m.bamboo);
    brace.position.set(s * 0.17, 0.25, 0.1);
    brace.rotation.set(tilt * 0.6, 0, s * 0.9);
    g.add(brace);
  }
  return shadowed(g);
}

/** Ring rake: a stake in the middle and an arm that sweeps round, drawing circles. */
export function makeRingRake() {
  const m = materials();
  const g = new THREE.Group();
  const stake = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.02, 0.7, 8), m.bamboo);
  stake.position.y = 0.3;
  g.add(stake);
  const arm = new THREE.Group(); // scaled along x to the ring radius
  const bar = new THREE.Mesh(new THREE.BoxGeometry(1, 0.035, 0.035), m.wood);
  bar.position.set(0.5, 0.55, 0);
  arm.add(bar);
  g.add(arm);
  const tip = new THREE.Group(); // the little rake head at the end of the arm
  const headBar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, SPACING * 2 + 0.08), m.wood);
  headBar.position.y = 0.13;
  tip.add(headBar);
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.42, 6), m.wood);
  post.position.y = 0.36;
  tip.add(post);
  for (let k = -1; k <= 1; k++) {
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.008, 0.12, 6), m.wood);
    t.position.set(0, 0.06, k * SPACING);
    tip.add(t);
  }
  g.add(tip);
  g.userData = { arm, tip };
  return shadowed(g);
}

/** Flat wooden float for smoothing sand. Origin = centre of the board's underside. */
export function makeFloat() {
  const m = materials();
  const g = new THREE.Group();
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.035, 0.34), m.wood);
  board.position.y = 0.02;
  g.add(board);
  for (const x of [-0.22, 0.22]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.12, 8), m.darkWood);
    post.position.set(x, 0.09, 0);
    g.add(post);
  }
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.56, 10), m.darkWood);
  grip.rotation.z = Math.PI / 2;
  grip.position.y = 0.16;
  g.add(grip);
  return shadowed(g);
}

/** Wooden bucket full of sand. Origin = bottom centre. userData.lip = pouring point (local). */
export function makeBucket() {
  const m = materials();
  const g = new THREE.Group();
  const h = 0.42;
  const staves = new THREE.MeshStandardMaterial({ map: woodTexture('#9c6e42', '#5e3d22', [3, 1]), roughness: 0.7, side: THREE.DoubleSide });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.21, h, 24, 1, true), staves);
  body.position.y = h / 2;
  g.add(body);
  const bottom = new THREE.Mesh(new THREE.CircleGeometry(0.21, 24).rotateX(-Math.PI / 2), m.darkWood);
  bottom.position.y = 0.01;
  g.add(bottom);
  for (const [y, r] of [[0.07, 0.222], [h - 0.07, 0.262]]) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(r, 0.012, 6, 32).rotateX(Math.PI / 2), m.rusty);
    band.position.y = y;
    g.add(band);
  }
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.01, 6, 24, Math.PI), m.rusty);
  handle.position.y = h;
  handle.rotation.y = Math.PI / 2;
  g.add(handle);
  const fill = new THREE.Mesh(new THREE.CircleGeometry(0.255, 24).rotateX(-Math.PI / 2), m.sand);
  fill.position.y = h - 0.04;
  g.add(fill);
  g.userData.lip = new THREE.Vector3(0, h, 0.27);
  return shadowed(g);
}

/** Garden shovel. Origin = tip of the blade. */
export function makeShovel() {
  const m = materials();
  const g = new THREE.Group();
  // Blade: a slightly scooped plate
  const blade = new THREE.PlaneGeometry(0.26, 0.32, 8, 8);
  const p = blade.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    p.setZ(i, -(x * x) * 1.4); // curved sides
    p.setX(i, x * (1 - Math.max(0, -y - 0.08) * 1.6)); // pointed tip
  }
  blade.computeVertexNormals();
  blade.translate(0, 0.16, 0);
  const bladeMat = m.metal.clone();
  bladeMat.side = THREE.DoubleSide;
  g.add(new THREE.Mesh(blade, bladeMat));
  const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.12, 10), m.metal);
  socket.position.y = 0.36;
  g.add(socket);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.026, 1.1, 10), m.wood);
  shaft.position.y = 0.95;
  g.add(shaft);
  const grip = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.016, 8, 20), m.darkWood);
  grip.position.y = 1.56;
  g.add(grip);
  return shadowed(g);
}
