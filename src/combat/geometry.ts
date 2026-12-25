import type { Vec2 } from "sploop.io-api";
import { ItemType, RawEntityType } from "../constants.js";
import type { ThalorState } from "../protocol.js";
import { hasSecondaryWeapon, isAlly } from "../protocol.js";
import type { ThalorSettings } from "../settings/index.js";
import {
  MAP_MARGIN,
  MAP_SIZE,
  PLACE_BLOCK_DIST,
  PLACE_OFFSET,
  PLACE_PLAYER_BLOCK_DIST,
  RIVER_Y_MAX,
  RIVER_Y_MIN,
} from "./constants.js";

export function isInRiver(y: number): boolean {
  return y > RIVER_Y_MIN && y < RIVER_Y_MAX;
}

/**
 * Can an object be placed at `angle`? Sploop rejects placements that overlap anything, so we check
 * the spot in front of the player against every known entity (buildings + players).
 */
export function isPlacementFree(state: ThalorState, origin: Vec2, angle: number): boolean {
  const tx = origin.x + Math.cos(angle) * PLACE_OFFSET;
  const ty = origin.y + Math.sin(angle) * PLACE_OFFSET;
  if (tx < MAP_MARGIN || ty < MAP_MARGIN || tx > MAP_SIZE - MAP_MARGIN || ty > MAP_SIZE - MAP_MARGIN) {
    return false;
  }
  for (const ent of state.entities.values()) {
    if (ent.id === state.player.id) continue;
    if (ent.type === RawEntityType.FIREBALL) continue;
    const block = ent.type === RawEntityType.PLAYER ? PLACE_PLAYER_BLOCK_DIST : PLACE_BLOCK_DIST;
    if (Math.hypot(ent.x - tx, ent.y - ty) < block) return false;
  }
  return true;
}

/** Nearest free placement angle to `base` within +/-maxSpread radians, or null if fully blocked. */
export function findFreePlacementAngle(
  state: ThalorState,
  origin: Vec2,
  base: number,
  maxSpread = Math.PI,
): number | null {
  const steps = [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.4, -1.4, 1.9, -1.9, 2.5, -2.5, Math.PI];
  for (const off of steps) {
    if (Math.abs(off) > maxSpread) continue;
    if (isPlacementFree(state, origin, base + off)) return base + off;
  }
  return null;
}

/** Returns up to `count` distinct free placement angles around `base`, spaced >= minSep rad apart. */
export function findFreePlacementAngles(
  state: ThalorState,
  origin: Vec2,
  base: number,
  count: number,
  maxSpread = 1.4,
  minSep = 0.45,
): number[] {
  const steps = [0, 0.48, -0.48, 0.96, -0.96, 1.38, -1.38, 1.85, -1.85, Math.PI];
  const picked: number[] = [];
  for (const off of steps) {
    if (picked.length >= count) break;
    if (Math.abs(off) > maxSpread) continue;
    const cand = base + off;
    if (!isPlacementFree(state, origin, cand)) continue;
    const tooClose = picked.some((p) => {
      const d = Math.abs(Math.atan2(Math.sin(cand - p), Math.cos(cand - p)));
      return d < minSep;
    });
    if (!tooClose) picked.push(cand);
  }
  return picked;
}

/**
 * Picks up to `count` free spike angles from `origin` that land closest to `target`
 * so trap-kill spikes hug the enemy's hitbox instead of fanning blindly around the player.
 */
export function findSpikeAnglesAroundTarget(
  state: ThalorState,
  origin: Vec2,
  target: { x: number; y: number },
  count: number,
  minSep = 0.45,
): number[] {
  const base = Math.atan2(target.y - origin.y, target.x - origin.x);
  const candidates: Array<{ angle: number; distToTarget: number }> = [];
  const samples = 16;
  for (let i = 0; i < samples; i++) {
    const angle = base + (i * Math.PI * 2) / samples;
    if (!isPlacementFree(state, origin, angle)) continue;
    const sx = origin.x + Math.cos(angle) * PLACE_OFFSET;
    const sy = origin.y + Math.sin(angle) * PLACE_OFFSET;
    const distToTarget = Math.hypot(sx - target.x, sy - target.y);
    if (distToTarget <= 155) {
      candidates.push({ angle, distToTarget });
    }
  }
  candidates.sort((a, b) => a.distToTarget - b.distToTarget);

  const picked: number[] = [];
  for (const c of candidates) {
    if (picked.length >= count) break;
    const tooClose = picked.some((p) => {
      const d = Math.abs(Math.atan2(Math.sin(c.angle - p), Math.cos(c.angle - p)));
      return d < minSep;
    });
    if (!tooClose) picked.push(c.angle);
  }
  return picked;
}

/** True if an ally trap already exists within `radius` px of `(x, y)`. */
export function hasAllyTrapNear(state: ThalorState, x: number, y: number, radius = 95): boolean {
  for (const ent of state.entities.values()) {
    if (ent.type === RawEntityType.TRAP && isAlly(state, ent) && Math.hypot(ent.x - x, ent.y - y) <= radius) {
      return true;
    }
  }
  return false;
}

/** Best weapon slot for breaking structures (respects autoBreakWeapon; 'auto' uses Hammer 15 only, never Bow/Musket). */
export function getBreakSlot(state: ThalorState, settings: ThalorSettings): number {
  const pref = settings.combat.autoBreakWeapon || "auto";
  if (pref === "primary") return ItemType.PRIMARY;
  if (pref === "secondary" && hasSecondaryWeapon(state)) return ItemType.SECONDARY;
  const sec = state.itemBar.secondary;
  return sec === 15 ? ItemType.SECONDARY : ItemType.PRIMARY;
}
