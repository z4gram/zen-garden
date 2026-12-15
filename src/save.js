// Saves the garden in the browser's local storage, so it's there next time you open it.
// The sand data is compressed (gzip) so it fits comfortably.
const KEY = 'zen-garden-save-v1';

function bytesToBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function base64ToBytes(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

async function transform(bytes, stream) {
  const out = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

let saving = false;

export async function saveGarden(sand, stones) {
  if (saving) return false;
  saving = true;
  try {
    const packed = await transform(sand.toBytes(), new CompressionStream('gzip'));
    const data = { v: 2, time: Date.now(), sand: bytesToBase64(packed), stones: stones.serialize() };
    localStorage.setItem(KEY, JSON.stringify(data));
    return true;
  } catch (e) {
    console.warn('Could not save garden', e);
    return false;
  } finally {
    saving = false;
  }
}

export async function loadGarden() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    let sand = base64ToBytes(data.sand);
    if (data.v >= 2) sand = await transform(sand, new DecompressionStream('gzip'));
    return { sand, stones: data.stones || [] };
  } catch (e) {
    console.warn('Could not load garden', e);
    return null;
  }
}

export function clearSave() {
  localStorage.removeItem(KEY);
}
