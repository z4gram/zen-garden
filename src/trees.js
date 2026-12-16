import * as THREE from 'three';
import { Tree, TreePreset } from '@dgreenheck/ez-tree';

/**
 * Realistic trees made with ez-tree (free, MIT licence): real branching,
 * photo bark textures, and leaf cards. Cherry blossoms use a blossom
 * texture painted in code. Leaves sway with the shared wind values below.
 */
// glow: how much light leaves let through (lower at night, so trees don't shine in the dark)
export const wind = { time: { value: 0 }, strength: { value: 1 }, glow: { value: 1 } };

// ---------- Painted cherry blossom cluster (transparent background) ----------
function blossomTexture() {
  const s = 512;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  // twig from the bottom middle (where the card attaches to the branch)
  const twig = (x0, y0, x1, y1, w) => {
    g.strokeStyle = '#4b2e26';
    g.lineWidth = w;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x0, y0);
    g.quadraticCurveTo((x0 + x1) / 2 + (Math.random() - 0.5) * 40, (y0 + y1) / 2, x1, y1);
    g.stroke();
  };
  const tips = [];
  for (let i = 0; i < 7; i++) {
    const x1 = s * (0.15 + Math.random() * 0.7), y1 = s * (0.08 + Math.random() * 0.5);
    twig(s / 2, s, x1, y1, 5 - i * 0.4);
    tips.push([x1, y1]);
  }
  const flower = (x, y, r) => {
    const rot = Math.random() * Math.PI * 2;
    const tone = Math.random();
    for (let p = 0; p < 5; p++) {
      const a = rot + (p / 5) * Math.PI * 2;
      g.save();
      g.translate(x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55);
      g.rotate(a + Math.PI / 2);
      const grad = g.createRadialGradient(0, r * 0.3, 0, 0, 0, r * 0.75);
      grad.addColorStop(0, `hsl(338, ${70 + tone * 20}%, ${74 + tone * 6}%)`);
      grad.addColorStop(1, `hsl(345, ${45 + tone * 30}%, ${90 + tone * 5}%)`);
      g.fillStyle = grad;
      g.beginPath();
      g.ellipse(0, 0, r * 0.42, r * 0.58, 0, 0, Math.PI * 2);
      g.fill();
      // the little notch at the tip of each sakura petal
      g.globalCompositeOperation = 'destination-out';
      g.beginPath();
      g.moveTo(-r * 0.1, -r * 0.62);
      g.lineTo(0, -r * 0.45);
      g.lineTo(r * 0.1, -r * 0.62);
      g.fill();
      g.globalCompositeOperation = 'source-over';
      g.restore();
    }
    g.fillStyle = '#c4446b';
    g.beginPath();
    g.arc(x, y, r * 0.18, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#f5d76e';
    for (let k = 0; k < 7; k++) {
      const a = Math.random() * Math.PI * 2, d = r * (0.18 + Math.random() * 0.15);
      g.beginPath();
      g.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, r * 0.04, 0, Math.PI * 2);
      g.fill();
    }
  };
  // a few young bronze-green leaves
  for (let i = 0; i < 10; i++) {
    const [tx, ty] = tips[i % tips.length];
    g.save();
    g.translate(tx + (Math.random() - 0.5) * 60, ty + Math.random() * 60);
    g.rotate(Math.random() * Math.PI * 2);
    g.fillStyle = `hsl(${70 + Math.random() * 30}, 40%, ${30 + Math.random() * 10}%)`;
    g.beginPath();
    g.ellipse(0, 0, 9, 20, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
  // blossom clusters around the twig tips
  for (const [tx, ty] of tips) {
    for (let k = 0; k < 9; k++) flower(tx + (Math.random() - 0.5) * 90, ty + (Math.random() - 0.5) * 80, 16 + Math.random() * 10);
  }
  for (let k = 0; k < 18; k++) flower(s * (0.15 + Math.random() * 0.7), s * (0.08 + Math.random() * 0.55), 13 + Math.random() * 8);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

let blossomMap = null;
export function getBlossomMap() {
  return (blossomMap ||= blossomTexture());
}

// ---------- Materials ----------

/** Leaf/blossom cards: see-through edges, sway in the wind, soft volume lighting, glow when backlit. */
function leafMaterial(map, tint = 0xffffff, sway = 0.5) {
  const mat = new THREE.MeshStandardMaterial({ map, color: tint, side: THREE.DoubleSide, alphaTest: 0.5, roughness: 0.75 });
  // Uses the multisampling to soften leaf edges, and keeps far-away foliage full instead of thinning out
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
float ph = dot(position, vec3(0.071, 0.053, 0.089));
float gust = sin(uTime * 1.3 + ph) * 0.6 + sin(uTime * 2.7 + ph * 1.7) * 0.3;
transformed += vec3(gust, 0.2 * sin(uTime * 2.1 + ph), cos(uTime * 1.1 + ph * 1.3) * 0.5) * uv.y * ${sway.toFixed(2)} * uWind;`
      );
    shader.fragmentShader = 'uniform float uGlow;\n' + shader.fragmentShader
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
#ifdef USE_MAP
// Far away, the blurred texture makes leaves see-through and trees look bare.
// Boost their solidity with distance so forests stay full.
vec2 texels = fwidth(vMapUv) * vec2(textureSize(map, 0));
float mipLevel = max(0.0, log2(max(texels.x, texels.y)));
diffuseColor.a *= 1.0 + mipLevel * 0.35;
#endif`
      )
      .replace(
        '#include <normal_fragment_begin>',
        THREE.ShaderChunk.normal_fragment_begin.replace('float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', 'float faceDirection = 1.0;')
      )
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.14 * uGlow;')
      // leaves are matte: no shiny white sheen when looking towards the low sun
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor = vec3(0.0);\nmaterial.specularF90 = 0.0;');
  };
  return mat;
}

/** ez-tree makes Phong bark; switch to the standard (realistic lighting) material with the same photo maps. */
function barkMaterial(phong, tint) {
  const scale = (t) => t; // same repeat as ez-tree set
  return new THREE.MeshStandardMaterial({
    map: scale(phong.map),
    normalMap: phong.normalMap,
    aoMap: phong.aoMap,
    roughnessMap: phong.roughnessMap,
    color: new THREE.Color(tint),
    roughness: 1,
    metalness: 0,
  });
}

/** Leaf normals point out from the middle of the crown, so it shades like one soft, leafy volume. */
function volumeNormals(geo) {
  geo.computeBoundingBox();
  const c = geo.boundingBox.getCenter(new THREE.Vector3());
  c.y -= (geo.boundingBox.max.y - geo.boundingBox.min.y) * 0.25;
  const p = geo.attributes.position, n = new THREE.Vector3();
  const normals = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    n.set(p.getX(i) - c.x, p.getY(i) - c.y, p.getZ(i) - c.z).normalize();
    n.y += 0.35;
    n.normalize();
    normals.set([n.x, n.y, n.z], i * 3);
  }
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
}

/**
 * Grow a tree from a preset plus overrides. Returns a Group (branches + leaves)
 * scaled to world size, sitting with its base at the origin.
 */
export function growTree(preset, overrides, { scale = 0.15, leafMap = null, leafTint = 0xffffff, barkTint = 0xffffff, sway = 0.5 } = {}) {
  const t = new Tree();
  t.options.copy(structuredClone(TreePreset[preset]));
  const merge = (target, src) => {
    for (const [k, v] of Object.entries(src)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) merge(target[k], v);
      else target[k] = v;
    }
  };
  merge(t.options, overrides);
  t.generate();

  const branches = new THREE.Mesh(t.branchesMesh.geometry, barkMaterial(t.branchesMesh.material, barkTint));
  const leafGeo = t.leavesMesh.geometry;
  volumeNormals(leafGeo);
  const leaves = new THREE.Mesh(leafGeo, leafMaterial(leafMap || t.leavesMesh.material.map, leafTint, sway));
  branches.castShadow = branches.receiveShadow = true;
  leaves.castShadow = true;
  leaves.receiveShadow = true;
  leaves.userData.noAO = true;

  const g = new THREE.Group();
  g.add(branches, leaves);
  g.scale.setScalar(scale);
  g.userData.leaves = leaves;
  return g;
}

/** A Japanese cherry tree (sakura): wide, crooked, slightly drooping branches. */
export function growSakura(seed, scale = 0.16) {
  return growTree(
    'Oak Medium',
    {
      seed,
      bark: { type: 'birch', textureScale: { x: 1, y: 4 } },
      branch: {
        levels: 3,
        angle: { 1: 64, 2: 52, 3: 40 },
        children: { 0: 7, 1: 4, 2: 4 },
        force: { direction: { x: 0, y: 1, z: 0 }, strength: -0.014 },
        gnarliness: { 0: 0.08, 1: 0.24, 2: 0.26, 3: 0.12 },
        length: { 0: 19, 1: 17, 2: 9.5, 3: 5 },
        radius: { 0: 1.35, 1: 0.72, 2: 0.6, 3: 0.6 },
        start: { 1: 0.32, 2: 0.18, 3: 0.2 },
        twist: { 0: 0.25, 1: 0.1 },
      },
      leaves: { count: 15, size: 4.4, sizeVariance: 0.45, angle: 35, start: 0.15, alphaTest: 0.5 },
    },
    // birch bark tinted dark gives cherry bark's horizontal stripes
    { scale, leafMap: getBlossomMap(), barkTint: 0x4e332c, sway: 0.55 }
  );
}

/** A tall pine for the forest around the garden. */
export function growPine(seed, scale = 0.12) {
  return growTree(
    'Pine Medium',
    { seed, leaves: { count: 42, size: 2.3, alphaTest: 0.35 } },
    { scale, leafTint: 0xc9d6b4, barkTint: 0x5a4a40, sway: 0.25 }
  );
}

/** A lighter pine for whole forests (fewer branches, bigger needle sprays): fast enough to draw by the thousand. */
// far = a much lighter version for distant hillsides (fewer branches and bigger, fewer
// leaf cards): from that far away, in the haze, it looks the same and draws far faster.
export function growForestPine(seed, scale = 1, far = false) {
  return growTree(
    'Pine Medium',
    far
      ? { seed, branch: { children: { 0: 20 }, sections: { 0: 5, 1: 2 }, segments: { 0: 5, 1: 3 } }, leaves: { count: 8, size: 6.4, alphaTest: 0.35 } }
      : { seed, branch: { children: { 0: 44 }, sections: { 0: 8, 1: 4 }, segments: { 0: 6, 1: 3 } }, leaves: { count: 14, size: 4.2, alphaTest: 0.35 } },
    { scale, leafTint: 0xc2cfae, barkTint: 0x4a3d35, sway: 0.2 }
  );
}

/** A round leafy bush; `flowers` uses a pink azalea texture. */
export function growBush(seed, scale, leafMap = null, tint = 0xffffff) {
  return growTree('Bush 1', { seed }, { scale, leafMap, leafTint: tint, sway: 0.2 });
}
