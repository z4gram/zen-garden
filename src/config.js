// Garden size in world units (1 unit ≈ 1 metre)
export const GARDEN_W = 16;
export const GARDEN_D = 10;

// Sand heightmap resolution (cells). Higher = sharper rake lines, slower.
export const RES_X = 800;
export const RES_Z = 500;

// Sand shape. The sand has two layers:
//  - "base": big shapes like mounds and hollows (Pile / Dig tools)
//  - "detail": small patterns like rake grooves, ripples and stone marks
export const BASE_MIN = -0.08;      // deepest you can dig
export const BASE_MAX = 1.4;        // highest a mound can be
export const DETAIL_MAX = 0.06;     // biggest groove/bump
export const GROOVE_DEPTH = 0.032;  // depth of a rake groove
export const SPACING = 0.22;        // distance between rake tines

// How strongly stones mess up the sand when they land, roll or get lifted.
// 0 = not at all, 1 = normal, 2 = very messy
export const STONE_DISTURBANCE = 1;

// How quickly raking flattens mounds (higher = flatter after fewer passes)
export const RAKE_LEVELING = 0.6;

// How far heavy stones sink into sand they rest on
export const STONE_SINK = 1;

export const MAX_STONES = 14;
