import { Hats, ItemType, RawEntityType } from "../constants.js";
import { isAlly } from "../protocol.js";
import { predictTargetPosition } from "./aim.js";
import type { ActionLock } from "./context.js";
import { findFreePlacementAngle } from "./geometry.js";
import type { CombatDeps, CombatTick } from "./types.js";

/** Priority 3 defensive counters: Anti-Fireball, Anti-Boost intercept, and Anti-Spike push guard. */
export class DefenseModule {
  private readonly deps: Pick<CombatDeps, "state" | "protocol">;
  private readonly actionLock: ActionLock;
  private fireballCooldownTimer: ReturnType<typeof setTimeout> | null = null;
  private boostCooldownTimer: ReturnType<typeof setTimeout> | null = null;
  private spikePushCooldownUntil = 0;

  constructor(deps: Pick<CombatDeps, "state" | "protocol">, actionLock: ActionLock) {
    this.deps = deps;
    this.actionLock = actionLock;
  }

  /** Returns true if a defensive counter acted on this tick. */
  tick(tick: CombatTick): boolean {
    const { state, protocol } = this.deps;
    const { now, settings, origin, enemy, nearDist, nearAngle } = tick;

    // 1. Anti-Fireball: place Platform (or fallback Wall) in front of incoming fireballs
    if (settings.combat.antiFireball && !state.flags.antiFireballCooldown) {
      for (const ent of state.entities.values()) {
        if (ent.type === RawEntityType.FIREBALL && this.isIncomingFireball(origin, ent)) {
          const fireballAngle = origin.angleTo(ent);
          const angle = findFreePlacementAngle(state, origin, fireballAngle, 0.85);
          if (angle === null) break;
          state.flags.antiFireballCooldown = true;
          this.actionLock.lock(115);
          protocol.place(ItemType.PLATFORM, angle);
          this.fireballCooldownTimer = setTimeout(() => {
            state.flags.antiFireballCooldown = false;
          }, 400);
          return true;
        }
      }
    }

    // 2. Anti-Boost / Rush Intercept: drop a Trap (or Spike fallback when very close) along predicted rush path
    if (
      settings.combat.antiBoost &&
      enemy &&
      nearDist <= 340 &&
      nearDist >= 75 &&
      !state.flags.antiBoostCooldown
    ) {
      const toMeX = (origin.x - enemy.x) / nearDist;
      const toMeY = (origin.y - enemy.y) / nearDist;
      const closingSpeed = (enemy.vx || 0) * toMeX + (enemy.vy || 0) * toMeY;
      const isBoostRushing =
        closingSpeed >= 12 ||
        (closingSpeed >= 10 && nearDist <= 260) ||
        (enemy.hat === Hats.BOOST && nearDist <= 280);

      if (isBoostRushing && !this.hasAllyTrapToward(origin, nearAngle)) {
        const pred = predictTargetPosition(state.player, enemy, 24);
        const interceptAngle = origin.angleTo(pred);
        const freeTrapAngle = findFreePlacementAngle(state, origin, interceptAngle, 0.9);
        if (freeTrapAngle !== null) {
          state.flags.antiBoostCooldown = true;
          this.actionLock.lock(125);
          protocol.place(ItemType.TRAP, freeTrapAngle);
          this.boostCooldownTimer = setTimeout(() => {
            state.flags.antiBoostCooldown = false;
          }, 500);
          return true;
        }
        // Fallback: if trap arc is blocked and rusher is very close, knock back with a Spike
        if (nearDist <= 165) {
          const spikeAngle = findFreePlacementAngle(state, origin, interceptAngle, 1.3);
          if (spikeAngle !== null) {
            state.flags.antiBoostCooldown = true;
            this.actionLock.lock(120);
            protocol.place(ItemType.SPIKE, spikeAngle);
            this.boostCooldownTimer = setTimeout(() => {
              state.flags.antiBoostCooldown = false;
            }, 500);
            return true;
          }
        }
      }
    }

    // 3. Anti-Spike Push: when an enemy spike is dangerously close (<= 115px) and an enemy is nearby,
    // drop a defensive trap between you and the enemy so they can't knock you into the spike.
    if (
      settings.combat.antiBoost &&
      enemy &&
      nearDist <= 220 &&
      nearDist >= 75 &&
      now >= this.spikePushCooldownUntil &&
      !this.hasAllyTrapToward(origin, nearAngle)
    ) {
      let dangerSpike = false;
      for (const ent of state.entities.values()) {
        if (
          ent.type !== RawEntityType.SPIKE &&
          ent.type !== RawEntityType.HARD_SPIKE &&
          ent.type !== RawEntityType.WOOD_SPIKE
        ) continue;
        if (isAlly(state, ent)) continue;
        if (origin.distanceTo(ent) <= 115) {
          dangerSpike = true;
          break;
        }
      }
      if (dangerSpike) {
        const coverAngle = findFreePlacementAngle(state, origin, nearAngle, 0.85);
        if (coverAngle !== null) {
          this.spikePushCooldownUntil = now + 550;
          this.actionLock.lock(115);
          protocol.place(ItemType.TRAP, coverAngle);
          return true;
        }
      }
    }

    return false;
  }

  private hasAllyTrapToward(origin: CombatTick["origin"], targetAngle: number): boolean {
    const { state } = this.deps;
    for (const ent of state.entities.values()) {
      if (ent.type !== RawEntityType.TRAP || !isAlly(state, ent)) continue;
      if (origin.distanceTo(ent) > 145) continue;
      const diff = Math.abs(
        Math.atan2(Math.sin(origin.angleTo(ent) - targetAngle), Math.cos(origin.angleTo(ent) - targetAngle)),
      );
      if (diff < 0.65) return true;
    }
    return false;
  }

  /** Only spend a platform on a nearby projectile that is actually closing on us. */
  private isIncomingFireball(origin: CombatTick["origin"], ent: { x: number; y: number; vx: number; vy: number }): boolean {
    const dx = origin.x - ent.x;
    const dy = origin.y - ent.y;
    const distance = Math.hypot(dx, dy);
    const speed = Math.hypot(ent.vx || 0, ent.vy || 0);
    const maxRange = speed > 5 ? 195 : 170;
    if (distance >= maxRange) return false;
    if (speed < 0.5) return distance < 105;
    return ((ent.vx || 0) * dx + (ent.vy || 0) * dy) / distance > 1;
  }

  reset(): void {
    if (this.fireballCooldownTimer) clearTimeout(this.fireballCooldownTimer);
    if (this.boostCooldownTimer) clearTimeout(this.boostCooldownTimer);
    this.fireballCooldownTimer = null;
    this.boostCooldownTimer = null;
    this.spikePushCooldownUntil = 0;
    this.deps.state.flags.antiFireballCooldown = false;
    this.deps.state.flags.antiBoostCooldown = false;
  }
}
