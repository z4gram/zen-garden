import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptSimplifier } from 'meshoptimizer';

/**
 * "Photo" look: real photographed sky, scanned rocks and photo textures from
 * Poly Haven (CC0). Download them with `npm run fetch-assets`.
 * The "Classic" look is the code-drawn version. The choice is remembered.
 */
// relative to wherever the game is hosted (works at the root or in a sub-folder, e.g. GitHub Pages)
const BASE = `${import.meta.env.BASE_URL}assets/polyhaven`;
// The photo look is now the only look; the painted one is only a fallback if the files are missing.
export const LOOK = 'photo';

export function setLook(look) {
  localStorage.setItem('zen-look', look);
  location.reload();
}

const texLoader = new THREE.TextureLoader();
function tex(path, srgb, anisotropy) {
  return new Promise((resolve, reject) =>
    texLoader.load(`${BASE}/textures/${path}`, (t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = anisotropy;
      resolve(t);
    }, undefined, reject)
  );
}

/** A photo texture set: colour, surface bumps (normal) and roughness (inside "arm"). */
async function textureSet(id, anisotropy) {
  const [map, normalMap, arm] = await Promise.all([
    tex(`${id}/diff.jpg`, true, anisotropy),
    tex(`${id}/nor.jpg`, false, anisotropy),
    tex(`${id}/arm.jpg`, false, anisotropy),
  ]);
  return { map, normalMap, arm };
}

/** Repeat a texture set n times (returns copies so each object can repeat differently). */
export function repeated(set, rx, ry, rotation = 0) {
  const out = {};
  for (const [k, t] of Object.entries(set)) {
    const c = t.clone();
    c.repeat.set(rx, ry);
    c.rotation = rotation;
    c.needsUpdate = true;
    out[k] = c;
  }
  return out;
}

/** Standard material from a texture set. */
export function photoMaterial(set, extra = {}) {
  return new THREE.MeshStandardMaterial({
    map: set.map,
    normalMap: set.normalMap,
    roughnessMap: set.arm, // green channel = roughness
    aoMap: set.arm, // red channel = ambient occlusion
    roughness: 1,
    metalness: 0,
    ...extra,
  });
}

/** Find the sun in the sky photo: the brightest spot. Returns direction + colour. */
function findSun(hdr) {
  const { data, width, height } = hdr.image;
  const half = data instanceof Uint16Array;
  const read = (i) => (half ? THREE.DataUtils.fromHalfFloat(data[i]) : data[i]);
  let best = -1, bx = 0, by = 0;
  for (let y = 0; y < height / 2; y += 2) {
    for (let x = 0; x < width; x += 2) {
      const i = (y * width + x) * 4;
      const l = read(i) * 0.2126 + read(i + 1) * 0.7152 + read(i + 2) * 0.0722;
      if (l > best) { best = l; bx = x; by = y; }
    }
  }
  // Same mapping three.js uses to look up a direction in a panorama
  const u = (bx + 0.5) / width, v = 1 - (by + 0.5) / height;
  const phi = (u - 0.5) * Math.PI * 2, theta = (v - 0.5) * Math.PI;
  const dir = new THREE.Vector3(Math.cos(theta) * Math.cos(phi), Math.sin(theta), Math.cos(theta) * Math.sin(phi));
  const i = (by * width + bx) * 4;
  const color = new THREE.Color(read(i), read(i + 1), read(i + 2));
  color.multiplyScalar(1 / Math.max(color.r, color.g, color.b));
  // Horizon colour (for the haze)
  const haze = new THREE.Color();
  let n = 0;
  const hy = Math.floor(height * 0.49);
  for (let x = 0; x < width; x += 16) {
    const k = (hy * width + x) * 4;
    haze.r += read(k); haze.g += read(k + 1); haze.b += read(k + 2);
    n++;
  }
  haze.multiplyScalar(1 / n);
  return { dir, color, haze };
}

/**
 * Scanned rocks have ~100,000 triangles each: lovely up close, but far too many for
 * weak graphics chips. On lower quality we keep only a share of them (detail 0..1),
 * merging the smallest bumps away. The photo texture hides the difference.
 */
function simplifyRock(geo, detail) {
  const pos = geo.attributes.position;
  if (detail >= 1 || !geo.index || !MeshoptSimplifier.supported || !(pos.array instanceof Float32Array) || pos.itemSize !== 3) return geo;
  const positions = pos.array;
  const indices = new Uint32Array(geo.index.array);
  const target = Math.max(3, Math.floor((indices.length * detail) / 3) * 3);
  const [out] = MeshoptSimplifier.simplify(indices, positions, 3, target, 0.02, ['Prune']);
  geo.setIndex(new THREE.BufferAttribute(out, 1));
  return geo;
}

/** Load one scanned rock model; returns one entry per separate rock inside it. */
function loadRocks(gltfLoader, id, detail = 1) {
  return new Promise((resolve, reject) =>
    gltfLoader.load(`${BASE}/models/${id}/${id}.gltf`, (g) => {
      const rocks = [];
      g.scene.updateMatrixWorld(true);
      g.scene.traverse((o) => {
        if (!o.isMesh) return;
        const geo = simplifyRock(o.geometry.clone(), detail);
        geo.applyMatrix4(o.matrixWorld);
        geo.computeBoundingBox();
        const c = geo.boundingBox.getCenter(new THREE.Vector3());
        geo.translate(-c.x, -c.y, -c.z);
        geo.computeBoundingBox();
        const mat = o.material;
        if (mat.map) mat.map.anisotropy = 8;
        rocks.push({ key: `${id}/${o.name}`, geometry: geo, material: mat });
      });
      resolve(rocks);
    }, undefined, reject)
  );
}

/** lightSky: use the small 1K sky (phones, low quality), falling back to the full one if it's missing. */
export async function loadPhotoAssets(renderer, { lightSky = false, rockDetail = 1 } = {}) {
  if (LOOK !== 'photo') return null;
  try {
    if (rockDetail < 1) await MeshoptSimplifier.ready;
    const aniso = renderer.capabilities.getMaxAnisotropy();
    const gltf = new GLTFLoader();
    const [sky, rockLists, sand, ground, deck, planks, bark, rockTile, mossTile, grass, terrain, roofTiles, thatch, plaster, darkWood] = await Promise.all([
      lightSky
        ? new HDRLoader().loadAsync(`${BASE}/sky_1k.hdr`).catch(() => new HDRLoader().loadAsync(`${BASE}/sky.hdr`))
        : new HDRLoader().loadAsync(`${BASE}/sky.hdr`),
      Promise.all(['boulder_01', 'namaqualand_boulder_02', 'rock_moss_set_01', 'rock_moss_set_02'].map((id) => loadRocks(gltf, id, rockDetail))),
      textureSet('sand_01', aniso),
      textureSet('forest_ground_04', aniso),
      textureSet('wood_floor_deck', aniso),
      textureSet('weathered_brown_planks', aniso),
      textureSet('bark_brown_02', aniso),
      textureSet('rock_boulder_dry', aniso),
      textureSet('mossy_rock', aniso),
      textureSet('leafy_grass', aniso),
      textureSet('aerial_grass_rock', aniso),
      textureSet('grey_roof_tiles', aniso),
      textureSet('thatch_roof_angled', aniso),
      textureSet('white_plaster_02', aniso),
      textureSet('dark_wood', aniso),
    ]);
    sky.mapping = THREE.EquirectangularReflectionMapping;
    const rocks = rockLists.flat();
    return {
      sky,
      sun: findSun(sky),
      rocks,
      rockByKey: new Map(rocks.map((r) => [r.key, r])),
      textures: { sand, ground, deck, planks, bark, rockTile, mossTile, grass, terrain, roofTiles, thatch, plaster, darkWood },
    };
  } catch (e) {
    console.warn('Photo assets not found, using the classic look. Run "npm run fetch-assets".', e);
    return null;
  }
}
