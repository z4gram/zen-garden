// Downloads the free (CC0) Poly Haven assets this garden uses into public/assets/polyhaven.
// Run with:  npm run fetch-assets
// Files already downloaded are skipped. Source: https://polyhaven.com (CC0, free for any use).
import { mkdir, writeFile, access } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const OUT = join(import.meta.dirname, '..', 'public', 'assets', 'polyhaven');
const API = 'https://api.polyhaven.com/files/';
const HEADERS = { 'User-Agent': 'zen-garden-asset-fetch' };

const SKY = { id: 'belfast_sunset_puresky', res: '4k' };
const MODELS = ['rock_moss_set_01', 'rock_moss_set_02', 'boulder_01', 'namaqualand_boulder_02'];
const TEXTURES = [
  { id: 'sand_01', res: '2k' },
  { id: 'forest_ground_04', res: '2k' },
  { id: 'wood_floor_deck', res: '1k' },
  { id: 'weathered_brown_planks', res: '1k' },
  { id: 'bark_brown_02', res: '1k' },
  { id: 'rock_boulder_dry', res: '1k' },
  { id: 'mossy_rock', res: '1k' },
  { id: 'leafy_grass', res: '1k' },
  { id: 'aerial_grass_rock', res: '1k' },
  { id: 'grey_roof_tiles', res: '1k' },
  { id: 'thatch_roof_angled', res: '1k' },
  { id: 'white_plaster_02', res: '1k' },
  { id: 'dark_wood', res: '1k' },
  { id: 'bamboo_wall', res: '1k' },
];
const MAPS = { Diffuse: 'diff', nor_gl: 'nor', arm: 'arm' };

const exists = (p) => access(p).then(() => true, () => false);

async function download(url, path) {
  if (await exists(path)) return console.log('  have', path.slice(OUT.length + 1));
  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) throw new Error(`${res.status} for ${url}`);
  await mkdir(dirname(path), { recursive: true });
  const buf = Buffer.from(await res.arrayBuffer());
  await writeFile(path, buf);
  console.log('  got ', path.slice(OUT.length + 1), `(${(buf.length / 1e6).toFixed(1)} MB)`);
}

async function files(id) {
  const res = await fetch(API + id, { headers: HEADERS });
  if (!res.ok) throw new Error(`${res.status} looking up ${id}`);
  return res.json();
}

console.log('Sky:', SKY.id);
{
  const f = await files(SKY.id);
  await download(f.hdri[SKY.res].hdr.url, join(OUT, 'sky.hdr'));
  // a small copy of the same sky for phones and low quality (far less memory)
  await download(f.hdri['1k'].hdr.url, join(OUT, 'sky_1k.hdr'));
}

for (const id of MODELS) {
  console.log('Model:', id);
  const g = (await files(id)).gltf['1k'].gltf;
  await download(g.url, join(OUT, 'models', id, `${id}.gltf`));
  for (const [rel, info] of Object.entries(g.include)) await download(info.url, join(OUT, 'models', id, rel));
}

for (const { id, res } of TEXTURES) {
  console.log('Texture:', id);
  const f = await files(id);
  for (const [key, name] of Object.entries(MAPS)) {
    const entry = f[key]?.[res]?.jpg;
    if (entry) await download(entry.url, join(OUT, 'textures', id, `${name}.jpg`));
  }
}
console.log('Done.');
