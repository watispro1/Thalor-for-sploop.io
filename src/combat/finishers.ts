import { Hats, ItemType } from "../constants.js";
import { hasSecondaryWeapon } from "../protocol.js";
import { computeAimAngle } from "./aim.js";
import type { ActionLock } from "./context.js";
import type { HatArbiter } from "./hats.js";
import type { CombatDeps, CombatTick } from "./types.js";

export interface FinishersServices {
  actionLock: ActionLock;
  hats: HatArbiter;
  isBullspamming: () => boolean;
}

/** Priority 4 finishers: Naginata Sync and Musket / Double Musket Sync (at most one per tick). */
export class FinishersModule {
  private readonly deps: Pick<CombatDeps, "state" | "protocol">;
  private readonly services: FinishersServices;

  constructor(deps: Pick<CombatDeps, "state" | "protocol">, services: FinishersServices) {
    this.deps = deps;
    this.services = services;
  }

  /** Returns true if a finisher fired on this tick. */
  tick(tick: CombatTick): boolean {
    const { state, protocol } = this.deps;
    const { settings, enemy, hp, nearDist, nearAngle } = tick;

    if (
      settings.combat.naginataSync &&
      enemy &&
      hp >= 55 &&
      enemy.health <= 65 &&
      nearDist <= 165 &&
      !state.flags.hitSyncCooldown
    ) {
      state.flags.hitSyncCooldown = true;
      this.services.actionLock.lock(180);
      protocol.selectSlot(ItemType.PRIMARY, true);
      if (protocol.hatReady() && !this.services.isBullspamming() && state.player.hat !== Hats.BERSERKER) {
        protocol.equipHat(Hats.BERSERKER, true, false);
        this.services.hats.markTempSource("sync");
      }
      protocol.hit(nearAngle);
      protocol.resumeHeldAttack();
      setTimeout(() => {
        state.flags.hitSyncCooldown = false;
      }, 750);
      return true;
    }

    if (
      settings.combat.musketSync &&
      hasSecondaryWeapon(state) &&
      enemy &&
      hp >= 55 &&
      enemy.health <= (settings.combat.doubleMusketSync ? 70 : 49) &&
      nearDist <= 950 &&
      !state.flags.shotSyncCooldown
    ) {
      state.flags.shotSyncCooldown = true;
      this.services.actionLock.lock(160);
      const aimDir = computeAimAngle(state, settings, enemy, 28);
      protocol.selectSlot(ItemType.SECONDARY, true);
      protocol.hit(aimDir);
      protocol.restoreWeapon(true);
      protocol.resumeHeldAttack();
      setTimeout(() => {
        state.flags.shotSyncCooldown = false;
      }, 1400);
      return true;
    }

    return false;
  }
}
