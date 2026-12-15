import { mulberry32 } from './util.js';

/**
 * Where things are in the countryside, shared by the terrain and the buildings
 * so the land and the objects on it always agree.
 */
export const PAGODA = [-55, -128];
export const TORII = [-48, -104];
export const FARMS = [
  [38, -52, 0.4],
  [-30, -70, -0.3],
  [62, -86, 0.9],
  [-74, -40, 0.2],
  [18, -98, -0.6],
];

// ---------- Rice terraces ----------
// Rows of fields run across the slope behind the garden. Fields touch each other
// with no gaps: their edges curve gently, every field is flat at its own height,
// and where a neighbour is higher, a short grassy bank rises on this side - so the
// water of each field runs right up to the bank or levee, like real terraces.
const ROWS = 8;
const X_START = -86, X_END = 88;
export const edgeZ = (i, x) => -27 - i * 9.5 + 2.4 * Math.sin(x * 0.045 + i * 1.7) + 1.1 * Math.sin(x * 0.11 + i * 2.3);

let rows = null;
let base = null; // natural land height (set by initTerraces) // rows[i] = { cuts: [x...], fields: [{ row, j, h, skip }] }

/** The curved side edge between fields j-1 and j of a row, at depth z. */
export function sideX(row, j, z) {
  const c = rows[row].cuts[j];
  if (j === 0 || j === rows[row].cuts.length - 1) return c; // the ends of the terraced area stay straight
  return c + 1.6 * Math.sin(z * 0.3 + row * 2.1 + j * 1.7) + 0.6 * Math.sin(z * 0.73 + j);
}

const blocked = (x, z, r) =>
  Math.hypot(x - PAGODA[0], z - PAGODA[1]) < 32 + r || FARMS.some(([fx, fz]) => Math.hypot(x - fx, z - fz) < 8 + r);

/** Build the field layout once, using the natural land height (before terracing). */
export function initTerraces(baseHeight) {
  if (rows) return;
  base = baseHeight;
  const rng = mulberry32(77);
  rows = [];
  for (let row = 0; row < ROWS; row++) {
    // every row starts and ends on the same lines, so the ends of the terraces line up
    const cuts = [X_START];
    while (X_END - cuts[cuts.length - 1] > 16) cuts.push(cuts[cuts.length - 1] + 10 + rng() * 6);
    cuts.push(X_END);
    const fields = [];
    for (let j = 0; j < cuts.length - 1; j++) {
      const cx = (cuts[j] + cuts[j + 1]) / 2, cz = (edgeZ(row, cx) + edgeZ(row + 1, cx)) / 2;
      fields.push({ row, j, h: baseHeight(cx, cz) + 0.05, skip: blocked(cx, cz, (cuts[j + 1] - cuts[j]) / 2 + 2) });
    }
    rows.push({ cuts, fields });
  }
}

export function terraceFields() {
  return rows ? rows.flatMap((r) => r.fields.filter((f) => !f.skip)) : [];
}

function rowAt(x, z) {
  for (let i = 0; i < ROWS; i++) if (z < edgeZ(i, x) && z >= edgeZ(i + 1, x)) return i;
  return -1;
}

function fieldAt(x, z) {
  if (!rows) return null;
  const i = rowAt(x, z);
  if (i < 0) return null;
  const n = rows[i].cuts.length;
  for (let j = 0; j < n - 1; j++) {
    if (x >= sideX(i, j, z) && x < sideX(i, j + 1, z)) {
      const f = rows[i].fields[j];
      return f.skip ? null : f;
    }
  }
  return null;
}

/** Distances from a point in field f to its four edges, with a point just across each edge. */
function edges(x, z, f) {
  const { row: i, j } = f;
  const zn = edgeZ(i, x), zf = edgeZ(i + 1, x), xl = sideX(i, j, z), xr = sideX(i, j + 1, z);
  return [
    [zn - z, x, zn + 0.05],
    [z - zf, x, zf - 0.05],
    [x - xl, xl - 0.05, z],
    [xr - x, xr + 0.05, z],
  ];
}

/** The rectangle that holds all the terraces (for the fine-detail ground). */
export const TERRACE_BOUNDS = { x0: -94, x1: 94, z0: -114, z1: -19 };

// ---------- The terraced land surface ----------
// 1) A map (every 25 cm) of the exact level: each field's flat height, or the
//    natural land outside the fields.
// 2) Softened with a small blur. A blurred surface can't have sudden jumps
//    anywhere (corners included), and the blur only reaches BANK metres, so each
//    field stays perfectly flat further than that from its edges - which is
//    exactly where its water stops.
const CELL = 0.25;
const PASSES = 3; // 3 passes of a 3-wide box blur, each reaching one cell
const REACH = PASSES * CELL; // how far a field's edge can affect the land (along the grid)
/** How far in from a field's edge the land is guaranteed flat (allowing for diagonal edges). */
export const FLAT_INSET = REACH * Math.SQRT2 + 0.04;

let grid = null, gw = 0, gh = 0;

function buildGrid() {
  const TB = TERRACE_BOUNDS;
  gw = Math.round((TB.x1 - TB.x0) / CELL) + 1;
  gh = Math.round((TB.z1 - TB.z0) / CELL) + 1;
  let a = new Float32Array(gw * gh), b = new Float32Array(gw * gh);
  for (let r = 0; r < gh; r++) {
    const z = TB.z0 + r * CELL;
    for (let c = 0; c < gw; c++) {
      const x = TB.x0 + c * CELL;
      const f = fieldAt(x, z);
      a[r * gw + c] = f ? f.h : base(x, z);
    }
  }
  for (let p = 0; p < PASSES; p++) {
    for (let r = 0; r < gh; r++) {
      for (let c = 0; c < gw; c++) {
        const k = r * gw + c;
        b[k] = (a[c > 0 ? k - 1 : k] + a[k] + a[c < gw - 1 ? k + 1 : k]) / 3;
      }
    }
    for (let r = 0; r < gh; r++) {
      for (let c = 0; c < gw; c++) {
        const k = r * gw + c;
        a[k] = (b[r > 0 ? k - gw : k] + b[k] + b[r < gh - 1 ? k + gw : k]) / 3;
      }
    }
  }
  grid = a;
}

/** Terraced height at (x, z), or null outside the terraced area. */
export function terraceHeight(x, z) {
  if (!rows) return null;
  const TB = TERRACE_BOUNDS;
  if (x <= TB.x0 || x >= TB.x1 || z <= TB.z0 || z >= TB.z1) return null;
  if (!grid) buildGrid();
  const fx = (x - TB.x0) / CELL, fz = (z - TB.z0) / CELL;
  const c = Math.min(gw - 2, Math.floor(fx)), r = Math.min(gh - 2, Math.floor(fz));
  const tx = fx - c, tz = fz - r, k = r * gw + c;
  const top = grid[k] * (1 - tx) + grid[k + 1] * tx;
  const bot = grid[k + gw] * (1 - tx) + grid[k + gw + 1] * tx;
  return top * (1 - tz) + bot * tz;
}

/**
 * Outline of a field's water (list of [x, z]), FLAT_INSET in from every edge,
 * following the layout's exact curves (sampled finely, so the shoreline is smooth).
 */
export function fieldOutline(f, extra = 0, step = 0.35) {
  const { row: i, j } = f;
  const inset = FLAT_INSET + extra;
  const near = (x) => edgeZ(i, x) - inset, far = (x) => edgeZ(i + 1, x) + inset;
  const left = (z) => sideX(i, j, z) + inset, right = (z) => sideX(i, j + 1, z) - inset;
  const corner = (xf, zf) => {
    let x = xf(zf((rows[i].cuts[j] + rows[i].cuts[j + 1]) / 2));
    let z = zf(x);
    for (let k = 0; k < 6; k++) { x = xf(z); z = zf(x); }
    return [x, z];
  };
  const nl = corner(left, near), nr = corner(right, near), fr = corner(right, far), fl = corner(left, far);
  if (nr[0] - nl[0] < 1 || nl[1] - fl[1] < 1) return [];
  const pts = [];
  for (let x = nl[0]; x < nr[0]; x += step) pts.push([x, near(x)]);
  for (let z = nr[1]; z > fr[1]; z -= step) pts.push([right(z), z]);
  for (let x = fr[0]; x > fl[0]; x -= step) pts.push([x, far(x)]);
  for (let z = fl[1]; z < nl[1]; z += step) pts.push([left(z), z]);
  return pts;
}
