import { Vec2 } from "sploop.io-api";
import type { ThalorState } from "../protocol.js";
import type { ThalorSettings } from "../settings/index.js";
import type { CombatTick } from "./types.js";
import { Hats } from "../constants.js";
import { isHeavyWeapon } from "./weapons.js";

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

function isUsableTarget(candidate: ThalorState["nearestEnemy"]): candidate is NonNullable<ThalorState["nearestEnemy"]> {
  return Boolean(
    candidate &&
      candidate.alive !== false &&
      candidate.health > 0 &&
      Number.isFinite(candidate.x) &&
      Number.isFinite(candidate.y),
  );
}

/**
 * Selects one safe automation target from the current world snapshot. Target
 * priority now drives aim, finishers and placement consistently instead of
 * being a menu-only preference.
 */
export function selectCombatTarget(state: ThalorState, settings: ThalorSettings): ThalorState["nearestEnemy"] {
  const origin = new Vec2(state.player.x, state.player.y);
  const candidates = state.enemiesList.filter((candidate) =>
    isUsableTarget(candidate) && origin.distanceTo(candidate) <= settings.combat.targetMaxRange,
  );
  if (isUsableTarget(state.nearestEnemy) && origin.distanceTo(state.nearestEnemy) <= settings.combat.targetMaxRange) {
    if (!candidates.some((candidate) => candidate.id === state.nearestEnemy!.id)) candidates.push(state.nearestEnemy);
  }
  if (!candidates.length) return null;

  if (settings.combat.targetPriority === "lowest-hp") {
    return candidates.reduce((best, candidate) =>
      candidate.health < best.health || (candidate.health === best.health && origin.distanceTo(candidate) < origin.distanceTo(best))
        ? candidate
        : best,
    );
  }
  if (settings.combat.targetPriority === "threat") {
    return candidates.reduce((best, candidate) => {
      const score = (target: typeof candidate) => {
        const pressure = Math.max(0, 900 - origin.distanceTo(target));
        const berserker = target.hat === Hats.BERSERKER ? 300 : 0;
        const heavy = isHeavyWeapon(target.weapon) ? 160 : 0;
        const weakBonus = Math.max(0, 100 - target.health) * 1.5;
        return pressure + berserker + heavy + weakBonus;
      };
      return score(candidate) > score(best) ? candidate : best;
    });
  }
  return candidates.reduce((best, candidate) => origin.distanceTo(candidate) < origin.distanceTo(best) ? candidate : best);
}

export function buildCombatTick(
  state: ThalorState,
  settings: ThalorSettings,
  now = performance.now(),
): CombatTick {
  // A world update can briefly retain a despawned/dead entity. Never feed that
  // stale target into aim, finishers, or automated placement.
  const enemy = selectCombatTarget(state, settings);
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
