import { ItemType, RawEntityType } from "../constants.js";
import { isAlly } from "../protocol.js";
import type { ActionLock } from "./context.js";
import { findFreePlacementAngle, getBreakSlot } from "./geometry.js";
import type { CombatDeps, CombatTick } from "./types.js";

/** Priority 6 out-of-combat passive tasks: Auto Mill, Auto Break My Obj, and rotating Auto Chat. */
export class PassiveModule {
  private readonly deps: Pick<CombatDeps, "state" | "protocol">;
  private readonly actionLock: ActionLock;

  constructor(deps: Pick<CombatDeps, "state" | "protocol">, actionLock: ActionLock) {
    this.deps = deps;
    this.actionLock = actionLock;
  }

  tick(tick: CombatTick): void {
    const { state, protocol } = this.deps;
    const { settings, origin, enemy, nearDist, hp } = tick;

    const isSafe = nearDist >= 360 && hp >= 85;
    if (isSafe && settings.combat.autoMill && !state.flags.autoMillCooldown) {
      if (state.flags.lastMoveX < 0 || state.flags.lastMoveY < 0) {
        state.flags.lastMoveX = state.player.x;
        state.flags.lastMoveY = state.player.y;
      } else {
        const moved = Math.hypot(
          state.player.x - state.flags.lastMoveX,
          state.player.y - state.flags.lastMoveY,
        );
        if (moved > 95) {
          const backAngle = Math.atan2(
            state.flags.lastMoveY - state.player.y,
            state.flags.lastMoveX - state.player.x,
          );
          const freeAngle = findFreePlacementAngle(state, origin, backAngle, 0.9);
          state.flags.lastMoveX = state.player.x;
          state.flags.lastMoveY = state.player.y;
          if (freeAngle !== null) {
            state.flags.autoMillCooldown = true;
            this.actionLock.lock(140);
            protocol.place(ItemType.WINDMILL, freeAngle);
            setTimeout(() => {
              state.flags.autoMillCooldown = false;
            }, 450);
            return;
          }
        }
      }
    }

    if (isSafe && settings.combat.autoBreakMyObj && nearDist >= 480) {
      for (const ent of state.entities.values()) {
        if (!isAlly(state, ent)) continue;
        const isTrapOrSpike =
          ent.type === RawEntityType.TRAP ||
          ent.type === RawEntityType.SPIKE ||
          ent.type === RawEntityType.HARD_SPIKE ||
          ent.type === RawEntityType.WOOD_SPIKE;
        if (isTrapOrSpike && origin.distanceTo(ent) <= 150) {
          // Never break our own trap if an enemy is near/inside it
          if (ent.type === RawEntityType.TRAP && enemy && Math.hypot(enemy.x - ent.x, enemy.y - ent.y) < 220) {
            continue;
          }
          this.actionLock.lock(200);
          protocol.selectSlot(getBreakSlot(state, settings), true);
          protocol.hit(origin.angleTo(ent));
          protocol.restoreWeapon(true);
          protocol.resumeHeldAttack();
          return;
        }
      }
    }

    // Passive Auto Chat (doesn't touch weapon/hat slots)
    if (settings.misc.autoChat && !state.flags.autoChatCooldown) {
      const msgs = settings.misc.autoChatMessages.filter((m) => m && m.trim().length > 0);
      if (msgs.length > 0) {
        state.flags.autoChatCooldown = true;
        protocol.chat(msgs[state.flags.autoChatIndex % msgs.length]!);
        state.flags.autoChatIndex++;
        setTimeout(() => {
          state.flags.autoChatCooldown = false;
        }, 2400);
      }
    }
  }
}
