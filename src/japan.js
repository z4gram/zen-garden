import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { woodTexture } from './models.js';
import { PAGODA, TORII, FARMS, terraceFields, fieldOutline } from './layout.js';
import { repeated, photoMaterial } from './assets.js';
import { smoothstep } from './util.js';

/**
 * The world around the Zen garden: a traditional Japanese house (you sit on
 * its veranda), a plastered garden wall with a tiled top, and the countryside
 * beyond: flooded rice terraces, farmhouses, a pagoda on a hill, a torii gate
 * and a snow-capped mountain. Everything is built in code.
 */

// ---------- Painted textures ----------
function paint(w, h, draw, repeat = [1, 1]) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(...repeat);
  t.anisotropy = 8;
  return t;
}

/** Grey kawara roof tiles: rounded columns with overlapping rows. */
function tileTexture() {
  return paint(256, 256, (g, w, h) => {
    for (let x = 0; x < w; x++) {
      const t = (x % 64) / 64; // one tile column = 64px
      const round = Math.sin(t * Math.PI); // rounded top of the tile
      const l = 22 + round * 22 + (t < 0.08 || t > 0.92 ? -10 : 0);
      g.fillStyle = `hsl(215, 8%, ${l}%)`;
      g.fillRect(x, 0, 1, h);
    }
    for (let y = 0; y < h; y += 64) {
      const grad = g.createLinearGradient(0, y, 0, y + 14);
      grad.addColorStop(0, 'rgba(0,0,0,0.45)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad;
      g.fillRect(0, y, w, 14);
    }
    for (let i = 0; i < 1500; i++) {
      g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},0.04)`;
      g.fillRect(Math.random() * w, Math.random() * h, 3, 3);
    }
  });
}

/** Shoji screen: rice paper in a dark wooden lattice. */
function shojiTexture() {
  return paint(256, 512, (g, w, h) => {
    g.fillStyle = '#efe6d2';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 600; i++) {
      g.fillStyle = `rgba(150,120,80,${Math.random() * 0.05})`;
      g.fillRect(Math.random() * w, Math.random() * h, 1, 6);
    }
    g.fillStyle = '#5a3f2b';
    const kick = h * 0.16;
    g.fillRect(0, h - kick, w, kick); // wooden kick panel at the bottom
    for (let i = 0; i <= 4; i++) g.fillRect((i * (w - 10)) / 4, 0, 10, h);
    for (let j = 0; j <= 8; j++) g.fillRect(0, (j * (h - kick - 10)) / 8, w, 8);
  });
}

/** Cream plaster with faint weathering. */
function plasterTexture(repeat) {
  return paint(256, 256, (g, w, h) => {
    g.fillStyle = '#e8dfcc';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2500; i++) {
      const v = Math.random() < 0.5 ? 255 : 120;
      g.fillStyle = `rgba(${v},${v - 10},${v - 30},0.05)`;
      g.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 4, 2 + Math.random() * 4);
    }
    for (let i = 0; i < 6; i++) {
      const x = Math.random() * w;
      const grad = g.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, 'rgba(90,80,60,0.18)');
      grad.addColorStop(1, 'rgba(90,80,60,0)');
      g.fillStyle = grad;
      g.fillRect(x, 0, 6 + Math.random() * 14, h * (0.3 + Math.random() * 0.5));
    }
  }, repeat);
}

/** Thick straw thatch for farmhouse roofs. */
function thatchTexture() {
  return paint(256, 256, (g, w, h) => {
    g.fillStyle = '#7a5d36';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) {
      const l = 25 + Math.random() * 30;
      g.strokeStyle = `hsl(${35 + Math.random() * 10}, 40%, ${l}%)`;
      g.lineWidth = 1 + Math.random();
      const x = Math.random() * w, y = Math.random() * h;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (Math.random() - 0.5) * 3, y + 10 + Math.random() * 14);
      g.stroke();
    }
  }, [4, 2]);
}

function tatamiTexture() {
  return paint(256, 256, (g, w, h) => {
    g.fillStyle = '#b7b178';
    g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 3) {
      g.fillStyle = `rgba(90,85,40,${0.1 + Math.random() * 0.12})`;
      g.fillRect(0, y, w, 1);
    }
    g.fillStyle = '#2b2a24';
    g.fillRect(0, 0, 10, h);
    g.fillRect(w - 10, 0, 10, h);
  }, [6, 3]);
}

/** A hanging scroll with an ensō (Zen brush circle). */
function scrollTexture() {
  return paint(128, 320, (g, w, h) => {
    g.fillStyle = '#5b4a3a';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#efe7d6';
    g.fillRect(12, 30, w - 24, h - 60);
    g.strokeStyle = 'rgba(20,18,16,0.9)';
    g.lineCap = 'round';
    for (let k = 0; k < 3; k++) {
      g.lineWidth = 9 - k * 2;
      g.beginPath();
      g.arc(w / 2, h * 0.42, 34 + k, 0.4 + k * 0.05, Math.PI * 1.85 + k * 0.05);
      g.stroke();
    }
    g.fillStyle = '#8b1e1e';
    g.fillRect(w / 2 + 18, h * 0.68, 10, 10); // red seal
  });
}

/** Rows of young rice seedlings (transparent between them). */
function seedlingTexture() {
  return paint(128, 128, (g, w, h) => {
    for (let y = 8; y < h; y += 32) {
      for (let x = 8; x < w; x += 32) {
        for (let b = 0; b < 7; b++) {
          g.strokeStyle = `hsl(${85 + Math.random() * 20}, 55%, ${30 + Math.random() * 15}%)`;
          g.lineWidth = 2;
          g.beginPath();
          g.moveTo(x, y + 8);
          g.lineTo(x + (Math.random() - 0.5) * 12, y - 6 - Math.random() * 4);
          g.stroke();
        }
      }
    }
  });
}

// ---------- Shapes ----------

/**
 * A roof running along x with a gentle concave (Japanese) curve.
 * Eaves at y=0, ridge at y=rise, front/back eaves at z = ±depth/2.
 */
function curvedRoof(len, depth, rise, tileSize = 0.45) {
  const segs = 14, pos = [], uv = [], idx = [];
  const prof = [];
  let arc = 0, prev = null;
  for (let i = 0; i <= segs * 2; i++) {
    const side = i <= segs ? -1 : 1;
    const t = i <= segs ? i / segs : 2 - i / segs; // 0 at eave, 1 at ridge
    const z = side * (depth / 2) * (1 - t);
    const y = rise * Math.pow(t, 1.45) + rise * 0.06 * Math.pow(1 - t, 5); // slight upturn at the eave
    if (prev) arc += Math.hypot(z - prev[0], y - prev[1]);
    prev = [z, y];
    prof.push([z, y, arc]);
  }
  for (let j = 0; j <= 1; j++) {
    const x = (j - 0.5) * len;
    for (const [z, y, a] of prof) {
      pos.push(x, y, z);
      uv.push(x / tileSize / 4, a / tileSize / 4);
    }
  }
  const n = prof.length;
  for (let i = 0; i < n - 1; i++) idx.push(i, i + n, i + 1, i + 1, i + n, i + n + 1);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** A pyramid-like hip roof over a w x d rectangle (used for thatch and pagoda roofs). */
function hipRoof(w, d, h) {
  const geo = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1, false);
  geo.rotateY(Math.PI / 4);
  geo.scale(w, h, d);
  geo.translate(0, h / 2, 0);
  geo.computeVertexNormals();
  return geo;
}

/** A tube whose radius narrows from r0 to r1 along the curve (for the bonsai trunk). */
function taperedTube(curve, segs, radial, r0, r1) {
  const geo = new THREE.TubeGeometry(curve, segs, 1, radial, false);
  const p = geo.attributes.position, c = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    curve.getPointAt(i / segs, c);
    const r = r0 + (r1 - r0) * Math.pow(i / segs, 0.8);
    for (let k = 0; k <= radial; k++) {
      const idx = i * (radial + 1) + k;
      v.fromBufferAttribute(p, idx).sub(c).multiplyScalar(r).add(c);
      p.setXYZ(idx, v.x, v.y, v.z);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

const shadow = (o, cast = true, receive = true) => {
  o.traverse((m) => {
    if (m.isMesh) {
      m.castShadow = cast;
      m.receiveShadow = receive;
    }
  });
  return o;
};

// ---------- Materials ----------
// Real photo textures (Poly Haven) when available; painted ones otherwise.
function makeMaterials(T) {
  const photo = (set, rx, ry, extra = {}) => photoMaterial(repeated(set, rx, ry), extra);
  const M = {
    shoji: new THREE.MeshStandardMaterial({ map: shojiTexture(), roughness: 0.9, emissive: 0xffe2b0, emissiveIntensity: 0.06, side: THREE.DoubleSide }),
    tatami: new THREE.MeshStandardMaterial({ map: tatamiTexture(), roughness: 0.9 }),
    black: new THREE.MeshStandardMaterial({ color: 0x1d1b19, roughness: 0.6 }),
  };
  if (T && T.roofTiles) {
    M.tileSize = 0.9; // the tile photo covers about 3.6 m
    M.tile = photoMaterial(T.roofTiles, { side: THREE.DoubleSide, color: new THREE.Color(0.78, 0.82, 0.9) });
    M.darkWood = photo(T.darkWood, 1, 1, { color: new THREE.Color(0.42, 0.32, 0.26) });
    M.plaster = photo(T.plaster, 1, 1, { color: new THREE.Color(1.12, 1.08, 1.0) });
    M.stoneBase = photo(T.rockTile, 2, 1);
    M.vermilion = photo(T.darkWood, 1, 1, { color: new THREE.Color(1.9, 0.62, 0.42) });
    M.thatch = photoMaterial(T.thatch, { color: new THREE.Color(1.15, 1.05, 0.9) });
    M.levee = photo(T.grass, 1, 1, { color: new THREE.Color(0.62, 0.85, 0.45) });
    // plaster/wood sized for a particular face, so photos aren't stretched
    M.plasterFor = (w, h) => photo(T.plaster, Math.max(1, w / 2.5), Math.max(1, h / 2.5), { color: new THREE.Color(1.12, 1.08, 1.0) });
    M.woodFor = (len) => photo(T.darkWood, Math.max(1, len / 2), 1, { color: new THREE.Color(0.42, 0.32, 0.26) });
  } else {
    M.tileSize = 0.45;
    M.tile = new THREE.MeshStandardMaterial({ map: tileTexture(), roughness: 0.55, metalness: 0.15, side: THREE.DoubleSide });
    M.darkWood = new THREE.MeshStandardMaterial({ map: woodTexture('#4b3324', '#2a1b12', [1, 3]), roughness: 0.7 });
    M.plaster = new THREE.MeshStandardMaterial({ map: plasterTexture([3, 1]), roughness: 0.95 });
    M.stoneBase = new THREE.MeshStandardMaterial({ color: 0x6d6a64, roughness: 0.95 });
    M.vermilion = new THREE.MeshStandardMaterial({ color: 0xb8402a, roughness: 0.6 });
    M.thatch = new THREE.MeshStandardMaterial({ map: thatchTexture(), roughness: 1 });
    M.levee = new THREE.MeshStandardMaterial({ color: 0x55702f, roughness: 1 });
    M.plasterFor = (w) => {
      const m = M.plaster.clone();
      m.map = M.plaster.map.clone();
      m.map.repeat.set(Math.max(1, w / 4), 1);
      m.map.needsUpdate = true;
      return m;
    };
    M.woodFor = () => M.darkWood;
  }
  return M;
}

// ---------- The house (you sit on its veranda) ----------
function buildHouse(scene, M, z0, floorY) {
  const g = new THREE.Group();
  const W = 26, D = 8, wallTop = 2.75, roofDepth = D + 0.6, rise = 2.7;
  const box = (w, h, d, mat, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    g.add(m);
    return m;
  };
  // raised floor and stone foundation
  box(W, floorY + 0.4, D, M.stoneBase, 0, (floorY - 0.4) / 2, z0 + D / 2);
  // posts across the front, beams above and below the screens
  const bays = 13, bay = W / bays; // odd, so the middle of the house is an opening (not a post)
  for (let i = 0; i <= bays; i++) box(0.2, wallTop - floorY, 0.2, M.darkWood, -W / 2 + i * bay, (wallTop + floorY) / 2, z0 + 0.1);
  box(W + 0.2, 0.22, 0.24, M.woodFor(W), 0, wallTop - 0.1, z0 + 0.1);
  box(W + 0.2, 0.12, 0.2, M.woodFor(W), 0, 2.45, z0 + 0.12);
  box(W + 0.2, 0.1, 0.22, M.woodFor(W), 0, floorY + 0.05, z0 + 0.12);
  // shoji screens facing the garden; the middle three bays are slid open onto a tatami room
  const shojiH = 2.45 - floorY - 0.06;
  const shojiGeo = new THREE.PlaneGeometry(bay - 0.2, shojiH);
  shojiGeo.translate(0, shojiH / 2, 0);
  for (let i = 0; i < bays; i++) {
    const cx = -W / 2 + (i + 0.5) * bay;
    const open = Math.abs(cx) < bay * 1.6;
    const panel = new THREE.Mesh(shojiGeo, M.shoji);
    // open panels are slid sideways in front of their neighbours
    panel.position.set(open ? cx + Math.sign(cx || 1) * bay * 0.55 : cx, floorY + 0.06, z0 + (open ? 0.3 : 0.2));
    panel.rotation.y = Math.PI; // face the garden
    g.add(panel);
  }
  // plaster above the screens, side walls, back wall
  box(W, wallTop - 2.51, 0.12, M.plasterFor(W, 0.3), 0, (wallTop + 2.51) / 2, z0 + 0.2);
  for (const s of [-1, 1]) box(0.25, wallTop - floorY, D, M.plasterFor(D, wallTop), s * W / 2, (wallTop + floorY) / 2, z0 + D / 2);
  box(W, wallTop - floorY, 0.25, M.plasterFor(W, wallTop), 0, (wallTop + floorY) / 2, z0 + D);
  // the tatami room seen through the open screens
  const roomW = bay * 3.2;
  const room = new THREE.Mesh(new THREE.PlaneGeometry(roomW, 5).rotateX(-Math.PI / 2), M.tatami);
  room.position.set(0, floorY + 0.01, z0 + 2.9);
  g.add(room);
  box(roomW, wallTop - floorY, 0.1, M.plasterFor(roomW, wallTop), 0, (wallTop + floorY) / 2, z0 + 5.3);
  for (const s of [-1, 1]) box(0.1, wallTop - floorY, 5, M.plasterFor(5, wallTop), s * roomW / 2, (wallTop + floorY) / 2, z0 + 2.9);
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(roomW, 5.2).rotateX(Math.PI / 2), M.woodFor(roomW));
  ceiling.position.set(0, wallTop - 0.02, z0 + 2.8);
  g.add(ceiling);
  const scroll = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 1.5), new THREE.MeshStandardMaterial({ map: scrollTexture(), roughness: 0.9 }));
  scroll.position.set(0, floorY + 1.4, z0 + 5.24);
  scroll.rotation.y = Math.PI;
  g.add(scroll);
  const lamp = new THREE.PointLight(0xffc27a, 6, 7, 2);
  lamp.name = 'houseLamp';
  lamp.position.set(0, 2.2, z0 + 3);
  g.add(lamp);
  // the tiled roof (short front overhang so it never blocks your view of the garden)
  const roof = new THREE.Mesh(curvedRoof(W + 2, roofDepth, rise, M.tileSize), M.tile);
  roof.position.set(0, wallTop + 0.05, z0 + D / 2);
  g.add(roof);
  box(W + 2.2, 0.32, 0.4, M.black, 0, wallTop + 2.85, z0 + D / 2);
  // gable ends: shaped exactly to the curve of the roof, closed from both sides
  const roofY = (z) => {
    const t = 1 - Math.abs(z) / (roofDepth / 2);
    return rise * Math.pow(t, 1.45) + rise * 0.06 * Math.pow(1 - t, 5);
  };
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-D / 2, 0);
  for (let k = 0; k <= 40; k++) {
    const z = -D / 2 + (k / 40) * D;
    gableShape.lineTo(z, roofY(z) + 0.03);
  }
  gableShape.lineTo(D / 2, 0);
  const gableMat = M.plasterFor(D, rise);
  gableMat.side = THREE.DoubleSide;
  for (const s of [-1, 1]) {
    const oni = box(0.5, 0.7, 0.5, M.black, s * (W / 2 + 1.05), wallTop + 3.0, z0 + D / 2);
    oni.rotation.z = s * 0.25;
    const gable = new THREE.Mesh(new THREE.ShapeGeometry(gableShape, 40), gableMat);
    gable.rotation.y = Math.PI / 2;
    gable.position.set(s * (W / 2 - 0.05), wallTop + 0.05, z0 + D / 2);
    g.add(gable);
    // timber trim along the gable's bottom edge
    box(0.12, 0.14, D + 0.1, M.darkWood, s * (W / 2 - 0.02), wallTop + 0.07, z0 + D / 2);
  }
  // fascia boards along both eaves
  box(W + 2, 0.16, 0.08, M.woodFor(W), 0, wallTop + 0.08, z0 - 0.3);
  box(W + 2, 0.16, 0.08, M.woodFor(W), 0, wallTop + 0.08, z0 + D + 0.3);
  scene.add(shadow(g));
  return g;
}

// ---------- Garden wall (tsuiji-bei) ----------
function buildWall(scene, M, segments) {
  const g = new THREE.Group();
  for (const [x1, z1, x2, z2] of segments) {
    const len = Math.hypot(x2 - x1, z2 - z1);
    const seg = new THREE.Group();
    const add = (geo, mat, y) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.y = y;
      seg.add(m);
    };
    add(new THREE.BoxGeometry(len, 0.4, 0.55), M.stoneBase, 0.15);
    add(new THREE.BoxGeometry(len, 1.75, 0.42), M.plasterFor(len, 1.75), 0.35 + 0.875);
    add(new THREE.BoxGeometry(len, 0.12, 0.5), M.woodFor(len), 2.15);
    const cap = new THREE.Mesh(curvedRoof(len + 0.4, 1.0, 0.38, M.tileSize), M.tile);
    cap.position.y = 2.2;
    seg.add(cap);
    seg.position.set((x1 + x2) / 2, -0.05, (z1 + z2) / 2);
    seg.rotation.y = -Math.atan2(z2 - z1, x2 - x1);
    g.add(seg);
  }
  scene.add(shadow(g));
  return g;
}

// ---------- Countryside ----------
/**
 * A smooth roof over a w x d rectangle, with a ridge along the long side and
 * hips at the ends. style 'tile': concave Japanese curve with lifted corners;
 * style 'thatch': thick, rounded straw roof. Includes the visible thickness at the eaves.
 */
function roofSurface(w, d, h, { style = 'tile', thickness = 0.15, upturn = 0.35, tile = 0.5 } = {}) {
  const sx = 56, sz = 40;
  const top = new THREE.PlaneGeometry(w, d, sx, sz).rotateX(-Math.PI / 2);
  const p = top.attributes.position, uv = top.attributes.uv;
  const height = (x, z) => {
    const e = Math.min(w / 2 - Math.abs(x), d / 2 - Math.abs(z));
    const t = Math.min(1, Math.max(0, e / (d / 2)));
    let y = style === 'thatch' ? h * (1 - Math.pow(1 - t, 1.7)) : h * Math.pow(t, 1.45);
    if (style === 'tile') y += upturn * Math.pow(Math.abs(x) / (w / 2), 6) * Math.pow(Math.abs(z) / (d / 2), 6) * h * 0.6;
    return y;
  };
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    p.setY(i, height(x, z));
    uv.setXY(i, x / tile / 4, z / tile / 4);
  }
  top.computeVertexNormals();
  // the thick edge all the way round
  const ring = [];
  for (let i = 0; i <= sx; i++) ring.push(i);
  for (let j = 1; j <= sz; j++) ring.push(j * (sx + 1) + sx);
  for (let i = sx - 1; i >= 0; i--) ring.push(sz * (sx + 1) + i);
  for (let j = sz - 1; j >= 1; j--) ring.push(j * (sx + 1));
  ring.push(0);
  const ep = [], eu = [], ei = [];
  ring.forEach((vi, n) => {
    const x = p.getX(vi), y = p.getY(vi), z = p.getZ(vi);
    ep.push(x, y, z, x, y - thickness, z);
    eu.push(n * 0.1, 0, n * 0.1, 0.2);
    if (n > 0) {
      const a = (n - 1) * 2;
      ei.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  });
  const edge = new THREE.BufferGeometry();
  edge.setAttribute('position', new THREE.Float32BufferAttribute(ep, 3));
  edge.setAttribute('uv', new THREE.Float32BufferAttribute(eu, 2));
  edge.setIndex(ei);
  edge.computeVertexNormals();
  // the underside follows the roof's shape (a solid, even-thickness roof - not a flat lid)
  const under = top.clone();
  const up = under.attributes.position;
  for (let i = 0; i < up.count; i++) up.setY(i, up.getY(i) - thickness);
  under.setIndex([...under.index.array].reverse()); // face downwards
  under.computeVertexNormals();
  return mergeGeometries([top.toNonIndexed(), edge.toNonIndexed(), under.toNonIndexed()]);
}

/** A sloping bank going down and outwards from a line of points (terrace edges). */
function stripDown(points, depth, outX = 0, outZ = 0) {
  const pos = [], idx = [];
  points.forEach((pt, n) => {
    pos.push(pt.x, pt.y, pt.z, pt.x + outX * depth, pt.y - depth, pt.z + outZ * depth);
    if (n > 0) {
      const a = (n - 1) * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g.toNonIndexed();
}

/**
 * Rice terraces that follow the hillside in natural curves: flooded fields of
 * still water with rows of young rice, rounded grassy banks and earth steps.
 */
/** Soft ripples for still water: a small tiling normal map made from overlapping waves. */
function rippleNormalTexture() {
  const s = 256, c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  const img = g.createImageData(s, s);
  const waves = Array.from({ length: 7 }, (_, k) => {
    const a = k * 2.39996 + 0.3, f = (1 + (k % 4)) * 2; // whole-number frequencies tile seamlessly
    return [Math.round(Math.cos(a) * f), Math.round(Math.sin(a) * f), k * 1.7, 1 / (1 + k * 0.4)];
  });
  const height = (u, v) => waves.reduce((sum, [fx, fy, ph, amp]) => sum + amp * Math.sin(2 * Math.PI * (fx * u + fy * v) + ph), 0);
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const u = x / s, v = y / s, e = 1 / s;
      const dx = (height(u + e, v) - height(u - e, v)) * 0.35, dy = (height(u, v + e) - height(u, v - e)) * 0.35;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * s + x) * 4;
      img.data[i] = ((-dx / len) * 0.5 + 0.5) * 255;
      img.data[i + 1] = ((-dy / len) * 0.5 + 0.5) * 255;
      img.data[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** World-scaled texture coordinates (so textures don't stretch on big shapes). */
function worldUv(geo, metres) {
  const p = geo.attributes.position, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getX(i) / metres; uv[i * 2 + 1] = p.getZ(i) / metres; }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

/**
 * Flooded rice terraces. The fields touch each other with no gaps (see layout.js),
 * so the water of each field reaches right to its levee or to the bank of the
 * field above it.
 */
function buildPaddies(scene, M, envBoost) {
  const water = [], rice = [], levees = [];
  for (const f of terraceFields()) {
    const poly = fieldOutline(f, 0.0);
    if (poly.length < 6) continue;
    const shape = new THREE.Shape(poly.map(([x, z]) => new THREE.Vector2(x, -z)));
    const wg = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
    wg.translate(0, f.h + 0.03, 0);
    water.push(worldUv(wg, 7));
    // young rice in rows in most fields
    if ((f.j * 7 + f.row * 3) % 9 !== 0) {
      const rg = wg.clone();
      rg.translate(0, 0.05, 0);
      rice.push(worldUv(rg, 0.9));
    }
    // a low, rounded levee all the way round
    const pts = fieldOutline(f, 0.0, 0.9).map(([x, z]) => new THREE.Vector3(x, f.h + 0.04, z));
    if (pts.length < 4) continue;
    const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), pts.length * 3, 0.2, 8, true);
    const tp = tube.attributes.position;
    for (let i = 0; i < tp.count; i++) tp.setY(i, Math.max(f.h - 0.04, f.h + 0.04 + (tp.getY(i) - f.h - 0.04) * 0.5));
    tube.computeVertexNormals();
    levees.push(worldUv(tube, 2));
  }
  const add = (geos, mat, cast) => {
    if (!geos.length) return null;
    const list = geos.map((g) => (g.index ? g.toNonIndexed() : g));
    for (const g of list) for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    const m = new THREE.Mesh(mergeGeometries(list), mat);
    m.receiveShadow = true;
    m.castShadow = cast;
    scene.add(m);
    return m;
  };
  add(levees, M.levee, true);
  // Still paddy water: a little green-blue, softly reflecting the sky, gently rippled
  const waterMat = new THREE.MeshPhysicalMaterial({
    specularIntensity: 0.4, // a gentle shine, never a blinding glint
    color: 0x324a4c,
    roughness: 0.42,
    metalness: 0,
    envMapIntensity: envBoost,
    normalMap: rippleNormalTexture(),
    normalScale: new THREE.Vector2(0.35, 0.35),
  });
  add(water, waterMat, false);
  const riceMesh = add(rice, new THREE.MeshStandardMaterial({ map: seedlingTexture(), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.9 }), false);
  if (riceMesh) riceMesh.userData.noAO = true;
}

/** A traditional farmhouse (minka): timber frame, plaster, veranda and a thick thatched roof. */
function buildFarmhouse(scene, M, x, z, y, rot, size = 1, sink = 0.5) {
  const g = new THREE.Group();
  const w = 8 * size, d = 5.5 * size, base = 0.45, wallH = 2.3 * size;
  const add = (geo, mat, px, py, pz, ry = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(px, py, pz);
    m.rotation.y = ry;
    g.add(m);
    return m;
  };
  // stone foundation, deep enough to sit into sloping ground on every side
  add(new THREE.BoxGeometry(w + 0.5, base + sink, d + 0.5), M.stoneBase, 0, (base - sink) / 2, 0);
  // timber posts all round
  const postGeo = new THREE.BoxGeometry(0.18, wallH, 0.18);
  const nx = Math.round(w / 1.6), nz = Math.round(d / 1.6);
  for (let i = 0; i <= nx; i++) for (const s of [-1, 1]) add(postGeo, M.darkWood, -w / 2 + (i * w) / nx, base + wallH / 2, s * d / 2);
  for (let j = 1; j < nz; j++) for (const s of [-1, 1]) add(postGeo, M.darkWood, s * w / 2, base + wallH / 2, -d / 2 + (j * d) / nz);
  // walls: dark boards below, white plaster above; sliding paper doors on the front
  for (const [len, px, pz, ry] of [[w, 0, d / 2, 0], [w, 0, -d / 2, Math.PI], [d, w / 2, 0, Math.PI / 2], [d, -w / 2, 0, -Math.PI / 2]]) {
    const boards = new THREE.PlaneGeometry(len - 0.1, wallH * 0.45);
    const plaster = new THREE.PlaneGeometry(len - 0.1, wallH * 0.55);
    const off = 0.06;
    const ox = Math.sin(ry) * -off, oz = Math.cos(ry) * -off;
    add(boards, M.darkWood, px + ox, base + wallH * 0.225, pz + oz, ry);
    add(plaster, M.plaster, px + ox, base + wallH * 0.725, pz + oz, ry);
  }
  for (const s of [-1, 1]) {
    const door = add(new THREE.PlaneGeometry(1.5 * size, wallH * 0.85), M.shoji, s * 1.1 * size, base + wallH * 0.425, d / 2 + 0.01);
    door.renderOrder = 1;
  }
  // top plate and a small veranda along the front
  add(new THREE.BoxGeometry(w + 0.3, 0.2, d + 0.3), M.darkWood, 0, base + wallH, 0);
  add(new THREE.BoxGeometry(w, 0.12, 1.0 * size), M.darkWood, 0, base + 0.06, d / 2 + 0.6 * size);
  // thick thatched roof resting right on the walls (its eaves hang down past the wall top),
  // with a ridge cap and cross pieces
  const over = 1.1 * size; // how far the eaves reach past the walls
  const rw = w + over * 2, rd = d + over * 2, rh = 3.6 * size, thick = 0.6 * size;
  // place the roof so its underside meets the top of the walls exactly at the wall line
  const slopeAtWall = rh * (1 - Math.pow(1 - over / (rd / 2), 1.7));
  const roofY = base + wallH + 0.1 + thick - slopeAtWall;
  const roof = new THREE.Mesh(roofSurface(rw, rd, rh, { style: 'thatch', thickness: thick, tile: 1.5 }), M.thatch);
  roof.position.y = roofY;
  g.add(roof);
  const ridgeLen = rw - rd + 1.2;
  add(new THREE.BoxGeometry(ridgeLen, 0.45 * size, 0.9 * size), M.black, 0, roofY + rh + 0.05, 0);
  for (let k = 0; k < 7; k++) {
    add(new THREE.BoxGeometry(0.14, 0.5 * size, 1.4 * size), M.darkWood, -ridgeLen / 2 + 0.3 + (k * (ridgeLen - 0.6)) / 6, roofY + rh + 0.25, 0);
  }
  g.position.set(x, y, z);
  g.rotation.y = rot;
  scene.add(shadow(g));
}

/** Five-storey pagoda in vermilion, like the famous one below Mount Fuji. */
function buildPagoda(scene, M, x, z, y, sink = 1) {
  const g = new THREE.Group();
  let h = 0;
  // stone plinth (reaching down into the hillside) with a step all round
  const base = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.8 + sink, 6.5), M.stoneBase);
  base.position.y = (0.8 - sink) / 2;
  g.add(base);
  const step = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.35 + sink, 7.6), M.stoneBase);
  step.position.y = (0.35 - sink) / 2;
  g.add(step);
  h = 0.8;
  const ROOF_H = 0.95, THICK = 0.18;
  const roofYAt = (W, halfWidth) => ROOF_H * Math.pow(Math.max(0, (W / 2 - halfWidth) / (W / 2)), 1.45);
  for (let i = 0; i < 5; i++) {
    const w = 4.6 - i * 0.55, bh = 1.8 - i * 0.08;
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, bh, w), M.vermilion);
    body.position.y = h + bh / 2;
    g.add(body);
    // white-plastered panels and a balcony rail
    for (let k = 0; k < 4; k++) {
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.32, bh * 0.55), M.plaster);
      const a = (k * Math.PI) / 2;
      for (const s of [-1, 1]) {
        const pp = panel.clone();
        pp.position.set(Math.sin(a) * (w / 2 + 0.01) + Math.cos(a) * s * w * 0.26, h + bh * 0.5, Math.cos(a) * (w / 2 + 0.01) - Math.sin(a) * s * w * 0.26);
        pp.rotation.y = a;
        g.add(pp);
      }
    }
    const rail = new THREE.Mesh(new THREE.BoxGeometry(w + 0.5, 0.12, w + 0.5), M.darkWood);
    rail.position.y = h + 0.3;
    g.add(rail);
    h += bh;
    // three stepped layers of brackets carry the eaves outwards
    for (let b = 0; b < 3; b++) {
      const bw = w * (1.1 + b * 0.15);
      const br = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.16, bw), M.darkWood);
      br.position.y = h + 0.08 + b * 0.16;
      g.add(br);
    }
    const bracketTop = h + 0.48, bracketHalf = (w * 1.4) / 2;
    // the curved tiled roof (lifted corners) rests exactly on the outer brackets
    const W = w * 2.05;
    const roofY = bracketTop - (roofYAt(W, bracketHalf) - THICK);
    const roof = new THREE.Mesh(roofSurface(W, W, ROOF_H, { style: 'tile', thickness: THICK, upturn: 0.9, tile: M.tileSize * 0.55 }), M.tile);
    roof.position.y = roofY;
    g.add(roof);
    // the next storey rises straight out of this roof
    const wNext = 4.6 - (i + 1) * 0.55;
    h = roofY + roofYAt(W, wNext / 2) - 0.05;
  }
  const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 4.5, 12), M.black);
  spire.position.y = h + 2.25;
  g.add(spire);
  for (let r = 0; r < 9; r++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.28 - r * 0.012, 0.05, 8, 24).rotateX(Math.PI / 2), M.black);
    ring.position.y = h + 0.6 + r * 0.38;
    g.add(ring);
  }
  g.position.set(x, y, z);
  g.rotation.y = 0.3;
  scene.add(shadow(g));
}

function buildTorii(scene, M, x, z, y, rot, sink = 0.5) {
  const g = new THREE.Group();
  for (const s of [-1, 1]) {
    // posts and their black feet reach down into the slope, so neither side floats
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.27, 5 + sink, 20), M.vermilion);
    p.position.set(s * 2.3, (5 - sink) / 2, 0);
    p.rotation.z = -s * 0.03;
    g.add(p);
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 0.5 + sink, 20), M.black);
    foot.position.set(s * 2.3, (0.5 - sink) / 2, 0);
    g.add(foot);
  }
  const nuki = new THREE.Mesh(new THREE.BoxGeometry(6, 0.3, 0.25), M.vermilion);
  nuki.position.y = 3.9;
  g.add(nuki);
  // top beams curve upwards at the ends
  const bent = (len, hgt, dep, lift) => {
    const geo = new THREE.BoxGeometry(len, hgt, dep, 40, 1, 1);
    const pp = geo.attributes.position;
    for (let i = 0; i < pp.count; i++) {
      const t = pp.getX(i) / (len / 2);
      pp.setY(i, pp.getY(i) + lift * Math.pow(Math.abs(t), 3.5));
    }
    geo.computeVertexNormals();
    return geo;
  };
  const shimaki = new THREE.Mesh(bent(7, 0.35, 0.45, 0.2), M.vermilion);
  shimaki.position.y = 4.85;
  g.add(shimaki);
  const kasagi = new THREE.Mesh(bent(7.8, 0.3, 0.62, 0.42), M.black);
  kasagi.position.y = 5.18;
  g.add(kasagi);
  g.position.set(x, y, z);
  g.rotation.y = rot;
  scene.add(shadow(g));
}

/** A big snow-capped volcano on the horizon. */
function buildMountain(scene, hazeColor) {
  const pts = [];
  for (let i = 0; i <= 120; i++) {
    const t = i / 120;
    pts.push(new THREE.Vector2(16 + 300 * Math.pow(1 - t, 1.75), t * 235));
  }
  const geo = new THREE.LatheGeometry(pts, 256);
  // gullies running down the slopes
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), a = Math.atan2(z, x);
    const k = 1 + 0.025 * Math.sin(a * 23) * Math.sin(a * 7 + 1) * (1 - y / 235);
    pos.setX(i, x * k);
    pos.setZ(i, z * k);
  }
  geo.computeVertexNormals();
  // Lit softly from the side, and mostly blended into the haze like a real far-off mountain
  const nrm = geo.attributes.normal;
  const light = new THREE.Vector3(-0.6, 0.55, 0.35).normalize();
  const colors = new Float32Array(pos.count * 3);
  const rock = new THREE.Color(0x5c6a80), snow = new THREE.Color(0xf4f6f9), c = new THREE.Color(), n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i), a = Math.atan2(pos.getZ(i), pos.getX(i));
    const snowLine = 150 + 14 * Math.sin(a * 7) + 8 * Math.sin(a * 17 + 1);
    c.copy(rock).lerp(snow, THREE.MathUtils.smoothstep(y, snowLine - 3, snowLine + 3));
    n.fromBufferAttribute(nrm, i);
    c.multiplyScalar(0.7 + 0.35 * Math.max(0, n.dot(light)));
    c.lerp(hazeColor, 0.55 - (y / 235) * 0.25); // distant haze
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }));
  m.position.set(70, 0, -455);
  scene.add(m);
  return m;
}


// ---------- Put it all together ----------
export function buildJapan(scene, opts) {
  const { landHeight, forestMask, houseZ, floorY, property, envBoost, haze, rng, growForestPine, growSakura } = opts;
  const M = makeMaterials(opts.textures);

  const house = buildHouse(scene, M, houseZ, floorY);

  const { x: PX, zBack, zFront } = property;
  const wall = buildWall(scene, M, [
    [-PX, zBack, PX, zBack],
    [-PX, zBack, -PX, zFront],
    [PX, zBack, PX, zFront],
    [-PX, zFront, -13, zFront],
    [13, zFront, PX, zFront],
  ]);

  // Countryside layout: farmhouses, a pagoda hill and a torii
  const pagoda = PAGODA, farms = FARMS;
  buildPaddies(scene, M, envBoost);
  // Buildings sit at the HIGHEST ground under them (so nothing floats); their foundations
  // reach down to the LOWEST ground under them (so they sit into the slope).
  const ground = (cx, cz, hw, hd, rot) => {
    let lo = Infinity, hi = -Infinity;
    const c = Math.cos(rot), s = Math.sin(rot);
    for (let i = -2; i <= 2; i++) for (let k = -2; k <= 2; k++) {
      const lx = (i / 2) * hw, lz = (k / 2) * hd;
      const y = landHeight(cx + lx * c + lz * s, cz - lx * s + lz * c);
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
    }
    return { y: hi, sink: hi - lo + 0.4 };
  };
  for (const [fx, fz, rot] of farms) {
    const size = 0.9 + rng() * 0.3;
    const gr = ground(fx, fz, (8 * size) / 2 + 0.3, (5.5 * size) / 2 + 1.2, rot);
    buildFarmhouse(scene, M, fx, fz, gr.y, rot, size, gr.sink);
  }
  const pg = ground(pagoda[0], pagoda[1], 3.8, 3.8, 0.3);
  buildPagoda(scene, M, pagoda[0], pagoda[1], pg.y, pg.sink);
  const tg = ground(TORII[0], TORII[1], 2.5, 0.4, 0.25);
  buildTorii(scene, M, TORII[0], TORII[1], tg.y - 0.1, 0.25, tg.sink);
  const mountain = buildMountain(scene, haze);

  // ---------- Forests ----------
  // Trees grow in natural patches (forestMask) on the hills. Each tree shape is
  // drawn many times in one go ("instancing"), so thousands of trees stay fast.
  const pineShapes = [11, 22, 33, 44].map((s) => growForestPine(s, 1));
  const farPineShapes = [11, 22, 33, 44].map((s) => growForestPine(s, 1, true));
  const cherryShapes = [7, 8].map((s) => growSakura(s, 1));
  const spots = pineShapes.map(() => ({ near: [], far: [] }));
  const cherrySpots = cherryShapes.map(() => []);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  const STEP = 8.5;
  for (let gx = -290; gx <= 290; gx += STEP) {
    for (let gz = -290; gz <= 290; gz += STEP) {
      const x = gx + (rng() - 0.5) * STEP * 0.9, z = gz + (rng() - 0.5) * STEP * 0.9;
      const r = Math.hypot(x, z);
      if (r < 34 || r > 280) continue;
      if (Math.abs(x) < PX + 6 && z > zBack - 6 && z < 26) continue; // not in the garden
      if (Math.hypot(x - pagoda[0], z - pagoda[1]) < 10) continue;
      if (farms.some(([fx, fz]) => Math.hypot(x - fx, z - fz) < 10)) continue;
      // real forests or open land - no lone stray trees dotted about (from afar they look like specks)
      if (rng() > smoothstep(0.3, 0.6, forestMask(x, z))) continue;
      p.set(x, landHeight(x, z) - 0.3, z);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng() * Math.PI * 2);
      const cherry = r < 160 && rng() < 0.1;
      // further away the trees grow bigger, so their crowns meet and read as a forest canopy
      const grow = 1 + smoothstep(90, 260, r) * 1.3;
      const s = (cherry ? 0.1 + rng() * 0.04 : 0.11 + rng() * 0.08) * grow;
      m4.compose(p, q, sc.set(s, s * (0.9 + rng() * 0.3), s));
      if (cherry) cherrySpots[Math.floor(rng() * cherrySpots.length)].push(m4.clone());
      else spots[Math.floor(rng() * spots.length)][r < 95 ? 'near' : 'far'].push(m4.clone());
    }
  }
  // Graphics quality can draw fewer trees (InstancedMesh.count) or drop their shadows,
  // so the trees are put in a shuffled order: showing only the first part thins them evenly.
  const forests = [];
  let seed = 12345;
  const shuffle = (a) => {
    for (let i = a.length - 1; i > 0; i--) {
      seed = (seed * 1103515245 + 12345) >>> 0;
      const j = seed % (i + 1);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const instance = (shape, matrices, shadows) => {
    if (!matrices.length) return;
    shuffle(matrices);
    for (const child of shape.children) {
      const im = new THREE.InstancedMesh(child.geometry, child.material, matrices.length);
      matrices.forEach((mm, i) => im.setMatrixAt(i, mm));
      im.castShadow = shadows;
      forests.push({ mesh: im, full: matrices.length, shadows });
      im.receiveShadow = true;
      im.userData = child.userData;
      im.frustumCulled = false;
      scene.add(im);
    }
  };
  pineShapes.forEach((shape, i) => {
    instance(shape, spots[i].near, true);
    instance(farPineShapes[i], spots[i].far, false);
  });
  cherryShapes.forEach((shape, i) => instance(shape, cherrySpots[i], false));
  // paper screens glow from the lamps inside (the lattice stays dark)
  M.shoji.emissiveMap = M.shoji.map;
  const houseLamp = house.getObjectByName('houseLamp');
  return {
    M,
    colliders: [house, wall],
    /** Graphics quality: share of forest trees drawn (0..1), and whether the near ones cast shadows. */
    setForest(amount, shadows) {
      for (const f of forests) {
        f.mesh.count = Math.max(1, Math.round(f.full * amount));
        f.mesh.castShadow = f.shadows && shadows;
      }
    },
    /** night 0..1 (lamps and paper screens glow), light 0..1 (how bright the sky is) */
    setTime(night, light) {
      M.shoji.emissiveIntensity = 0.06 + night * 0.75;
      houseLamp.intensity = 6 + night * 10;
      mountain.material.color.setRGB(0.03 + 0.97 * light, 0.035 + 0.965 * light, 0.06 + 0.94 * light);
    },
  };
}
