import { Vec2 } from "sploop.io-api";
import type { ThalorState } from "../protocol.js";
import type { ThalorSettings } from "../settings/index.js";
import type { CombatTick } from "./types.js";

/** Shared mutual-exclusion timer preventing conflicting combat actions in the same window. */
export class ActionLock {
  private busyUntil = 0;

  isLocked(now: number): boolean {
    return now < this.busyUntil;
  }

  lock(ms: number): void {
    this.busyUntil = Math.max(this.busyUntil, performance.now() + ms);
  }

  reset(): void {
    this.busyUntil = 0;
  }
}

export function buildCombatTick(
  state: ThalorState,
  settings: ThalorSettings,
  now = performance.now(),
): CombatTick {
  // A world update can briefly retain a despawned/dead entity. Never feed that
  // stale target into aim, finishers, or automated placement.
  const candidate = state.nearestEnemy;
  const enemy =
    candidate &&
    candidate.alive !== false &&
    candidate.health > 0 &&
    Number.isFinite(candidate.x) &&
    Number.isFinite(candidate.y)
      ? candidate
      : null;
  const origin = new Vec2(state.player.x, state.player.y);
  const nearDist = enemy ? origin.distanceTo(enemy) : Infinity;
  const nearAngle = enemy ? origin.angleTo(enemy) : state.mouse.angle;
  return {
    now,
    settings,
    origin,
    enemy,
    nearDist,
    nearAngle,
    hp: state.player.health,
    isLegit: settings.combat.legitMode,
  };
}
