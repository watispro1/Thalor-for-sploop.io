import { Hats, ItemType, RawEntityType } from "../constants.js";
import { predictTargetPosition } from "./aim.js";
import type { ActionLock } from "./context.js";
import { findFreePlacementAngle } from "./geometry.js";
import type { CombatDeps, CombatTick } from "./types.js";

/** Priority 3 defensive counters: Anti-Fireball platform and Anti-Boost intercept trap. */
export class DefenseModule {
  private readonly deps: Pick<CombatDeps, "state" | "protocol">;
  private readonly actionLock: ActionLock;
  private fireballCooldownTimer: ReturnType<typeof setTimeout> | null = null;
  private boostCooldownTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(deps: Pick<CombatDeps, "state" | "protocol">, actionLock: ActionLock) {
    this.deps = deps;
    this.actionLock = actionLock;
  }

  /** Returns true if a defensive counter acted on this tick. */
  tick(tick: CombatTick): boolean {
    const { state, protocol } = this.deps;
    const { settings, origin, enemy, nearDist } = tick;

    if (settings.combat.antiFireball && !state.flags.antiFireballCooldown) {
      for (const ent of state.entities.values()) {
        if (ent.type === RawEntityType.FIREBALL && this.isIncomingFireball(origin, ent, settings.combat.antiFireballRange)) {
          const angle = findFreePlacementAngle(state, origin, origin.angleTo(ent), 0.8);
          if (angle === null) break;
          state.flags.antiFireballCooldown = true;
          this.actionLock.lock(120);
          protocol.place(ItemType.PLATFORM, angle);
          this.fireballCooldownTimer = setTimeout(() => {
            state.flags.antiFireballCooldown = false;
          }, 420);
          return true;
        }
      }
    }

    if (
      settings.combat.antiBoost &&
      enemy &&
      nearDist <= settings.combat.antiBoostRange &&
      nearDist >= 75 &&
      !state.flags.antiBoostCooldown
    ) {
      const toMeX = (origin.x - enemy.x) / nearDist;
      const toMeY = (origin.y - enemy.y) / nearDist;
      const closingSpeed = (enemy.vx || 0) * toMeX + (enemy.vy || 0) * toMeY;
      const isBoostRushing = closingSpeed >= 12 || (enemy.hat === Hats.BOOST && nearDist <= 240);
      if (isBoostRushing) {
        const pred = predictTargetPosition(state.player, enemy, 24);
        const interceptAngle = origin.angleTo(pred);
        const freeAngle = findFreePlacementAngle(state, origin, interceptAngle, 0.85);
        if (freeAngle !== null) {
          state.flags.antiBoostCooldown = true;
          this.actionLock.lock(130);
          protocol.place(ItemType.TRAP, freeAngle);
          this.boostCooldownTimer = setTimeout(() => {
            state.flags.antiBoostCooldown = false;
          }, 520);
          return true;
        }
      }
    }

    return false;
  }

  /** Only spend a platform on a nearby projectile that is actually closing on us. */
  private isIncomingFireball(origin: CombatTick["origin"], ent: { x: number; y: number; vx: number; vy: number }, range: number): boolean {
    const dx = origin.x - ent.x;
    const dy = origin.y - ent.y;
    const distance = Math.hypot(dx, dy);
    if (distance >= range) return false;
    const speed = Math.hypot(ent.vx || 0, ent.vy || 0);
    if (speed < 0.5) return distance < 105;
    return ((ent.vx || 0) * dx + (ent.vy || 0) * dy) / distance > 1;
  }

  reset(): void {
    if (this.fireballCooldownTimer) clearTimeout(this.fireballCooldownTimer);
    if (this.boostCooldownTimer) clearTimeout(this.boostCooldownTimer);
    this.fireballCooldownTimer = null;
    this.boostCooldownTimer = null;
    this.deps.state.flags.antiFireballCooldown = false;
    this.deps.state.flags.antiBoostCooldown = false;
  }
}
