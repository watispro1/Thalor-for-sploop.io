import { Hats, ItemType, RawEntityType } from "../constants.js";
import { isAlly, isEnemyInAllyTrap } from "../protocol.js";
import { predictTargetPosition } from "./aim.js";
import type { ActionLock } from "./context.js";
import {
  findFreePlacementAngle,
  findFreePlacementAngles,
  findSpikeAnglesAroundTarget,
  hasAllyTrapNear,
  isPlacementFree,
} from "./geometry.js";
import type { HatArbiter } from "./hats.js";
import type { CombatDeps, CombatTick, DestroyedEntityEvent } from "./types.js";

export interface PlacerServices {
  actionLock: ActionLock;
  hats: HatArbiter;
  isTrapped: () => boolean;
  isBullspamming: () => boolean;
}

/**
 * Priority 5 offensive placement (Auto Placer Dsync+ / Lovey Flank, Auto Turret)
 * plus reactive AutoReplacer when ally traps/spikes are destroyed.
 */
export class PlacerModule {
  private readonly deps: Pick<CombatDeps, "state" | "getSettings" | "protocol">;
  private readonly services: PlacerServices;

  constructor(deps: Pick<CombatDeps, "state" | "getSettings" | "protocol">, services: PlacerServices) {
    this.deps = deps;
    this.services = services;
  }

  /** Returns true if Auto Placer or Auto Turret acted on this tick. */
  tick(tick: CombatTick): boolean {
    const { state, protocol } = this.deps;
    const { now, settings, origin, enemy, hp, nearDist, nearAngle } = tick;
    const canBerserk =
      protocol.hatReady() &&
      !this.services.isBullspamming() &&
      !this.services.hats.isProtected(now) &&
      state.player.hat !== Hats.BERSERKER;

    if (
      settings.combat.autoPlacer &&
      enemy &&
      hp >= 60 &&
      nearDist <= 210 &&
      !state.flags.autoPlacerCooldown
    ) {
      const enemyInMyTrap = isEnemyInAllyTrap(state, enemy);
      const style = settings.combat.autoPlaceStyle || "dsync_plus";
      if (style === "lovey_flank") {
        const offsets = enemyInMyTrap ? [1.5, -1.5, 0] : [0.45, -0.45, 0];
        const freeOff = offsets.find((o) => isPlacementFree(state, origin, nearAngle + o));
        if (freeOff !== undefined) {
          state.flags.autoPlacerCooldown = true;
          this.services.actionLock.lock(120);
          if (enemyInMyTrap && canBerserk) {
            protocol.equipHat(Hats.BERSERKER, true, false);
            this.services.hats.markTempSource("sync");
          }
          protocol.place(enemyInMyTrap ? ItemType.SPIKE : ItemType.TRAP, nearAngle + freeOff);
          setTimeout(() => {
            state.flags.autoPlacerCooldown = false;
          }, Math.max(90, 1000 / settings.combat.placementCps));
          return true;
        }
      } else if (enemyInMyTrap) {
        const angles = findSpikeAnglesAroundTarget(state, origin, enemy, 3, 0.45);
        if (angles.length > 0) {
          state.flags.autoPlacerCooldown = true;
          this.services.actionLock.lock(150);
          if (canBerserk) {
            protocol.equipHat(Hats.BERSERKER, true, false);
            this.services.hats.markTempSource("sync");
          }
          angles.forEach((a, idx) => {
            if (idx === 0) {
              protocol.place(ItemType.SPIKE, a);
            } else {
              setTimeout(() => {
                if (state.player.alive && !this.services.isTrapped()) {
                  protocol.place(ItemType.SPIKE, a);
                }
              }, idx * 28);
            }
          });
          setTimeout(() => {
            state.flags.autoPlacerCooldown = false;
          }, Math.max(120, 1000 / settings.combat.placementCps));
          return true;
        }
      } else {
        const pred = predictTargetPosition(state.player, enemy, 24);
        if (!hasAllyTrapNear(state, pred.x, pred.y, 95)) {
          const angles = findFreePlacementAngles(state, origin, origin.angleTo(pred), 2, 0.95, 0.5);
          if (angles.length > 0) {
            state.flags.autoPlacerCooldown = true;
            this.services.actionLock.lock(130);
            protocol.place(ItemType.TRAP, angles[0]!);
            if (angles[1] !== undefined && settings.combat.placementMode !== "standard") {
              setTimeout(() => {
                if (state.player.alive && !this.services.isTrapped()) {
                  protocol.place(ItemType.TRAP, angles[1]!);
                }
              }, 30);
            }
            setTimeout(() => {
              state.flags.autoPlacerCooldown = false;
            }, Math.max(90, 1000 / settings.combat.placementCps));
            return true;
          }
        }
      }
    }

    if (
      settings.combat.autoTurret &&
      enemy &&
      hp >= 70 &&
      nearDist <= 300 &&
      !state.flags.autoTurretCooldown
    ) {
      const pred = predictTargetPosition(state.player, enemy, 26);
      const angle = findFreePlacementAngle(state, origin, origin.angleTo(pred), 0.9);
      if (angle !== null) {
        state.flags.autoTurretCooldown = true;
        this.services.actionLock.lock(150);
        protocol.place(ItemType.TURRET, angle);
        setTimeout(() => {
          state.flags.autoTurretCooldown = false;
        }, 1800);
        return true;
      }
    }

    return false;
  }

  /** Reactive AutoReplacer invoked when SploopProtocolAdapter removes a destroyed entity (flags & 2). */
  onEntityDestroyed(ev: DestroyedEntityEvent): void {
    const { state, getSettings, protocol } = this.deps;
    const settings = getSettings();
    const { entity: oldEntity, x, y, prevNearestEnemy } = ev;
    if (
      !state.player.alive ||
      !settings.combat.autoReplacer ||
      settings.combat.legitMode ||
      state.flags.breakingTrap ||
      this.services.isTrapped() ||
      oldEntity.type === RawEntityType.PLAYER ||
      oldEntity.type === RawEntityType.FIREBALL ||
      !isAlly(state, oldEntity) ||
      !prevNearestEnemy ||
      Math.hypot(prevNearestEnemy.x - state.player.x, prevNearestEnemy.y - state.player.y) >= 300
    ) {
      return;
    }

    const enemyTrapped = isEnemyInAllyTrap(state, prevNearestEnemy);
    const replaceItem =
      enemyTrapped && settings.combat.naginataSync
        ? ItemType.SPIKE
        : oldEntity.type === RawEntityType.SPIKE ||
            oldEntity.type === RawEntityType.HARD_SPIKE ||
            oldEntity.type === RawEntityType.WOOD_SPIKE
          ? ItemType.SPIKE
          : oldEntity.type === RawEntityType.TRAP
            ? ItemType.TRAP
            : null;
    if (replaceItem === null) return;

    const replaceDist = Math.hypot(x - state.player.x, y - state.player.y);
    if (replaceDist <= 155) {
      for (const ent of state.entities.values()) {
        if (ent.type === RawEntityType.PLAYER || ent.type === RawEntityType.FIREBALL) continue;
        if (Math.hypot(ent.x - x, ent.y - y) < 28) return;
      }
      const replaceAngle = Math.atan2(y - state.player.y, x - state.player.x);
      protocol.place(replaceItem, replaceAngle);
    }
  }
}
