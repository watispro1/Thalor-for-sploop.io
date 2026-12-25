/** Exact Sploop.io river Y-band (matches Dsync Client). */
export const RIVER_Y_MIN = 8050;
export const RIVER_Y_MAX = 8950;

/** Trap detection radius on entry (matches Dsync) and the looser radius used to stay "trapped". */
export const TRAP_ENTER_DIST = 60;
export const TRAP_EXIT_DIST = 95;
export const TRAP_SPIKE_DIST = 100;
export const TRAP_SWING_MS = 200;
export const TRAP_RING_MAX = 3;

/** Distance from player center to where a placed object lands, and min clearance to other entities. */
export const PLACE_OFFSET = 85;
export const PLACE_BLOCK_DIST = 72;
export const PLACE_PLAYER_BLOCK_DIST = 62;
export const MAP_MARGIN = 30;
export const MAP_SIZE = 10000;

/**
 * Sploop shame rule: eating within 1 server tick (~100-115ms) of taking damage triggers a shame point.
 * Keep SHAME_GAP_MS = 140ms (safe) and TICK_SHAME_MS = 115ms (hard 1-tick floor when antiClownHeal is ON).
 */
export const SHAME_GAP_MS = 140;
export const TICK_SHAME_MS = 115;
export const HIT_SPAM_WINDOW_MS = 900;
export const SHAME_DECAY_MS = 3000;
