export { CombatEngine } from "./engine.js";
export { AimbotModule, computeAimAngle, predictTargetPosition } from "./aim.js";
export { ActionLock, buildCombatTick } from "./context.js";
export { DamageTracker } from "./damage.js";
export { DefenseModule } from "./defense.js";
export { FinishersModule } from "./finishers.js";
export {
  findFreePlacementAngle,
  findFreePlacementAngles,
  findSpikeAnglesAroundTarget,
  getBreakSlot,
  hasAllyTrapNear,
  isInRiver,
  isPlacementFree,
} from "./geometry.js";
export { HatArbiter } from "./hats.js";
export { applyPingAdjustment, getLoveyHealDelay, HealingModule } from "./healing.js";
export { MacroManager } from "./macros.js";
export { PassiveModule } from "./passive.js";
export { PlacerModule } from "./placer.js";
export { TrapEscapeModule } from "./trapEscape.js";
export { getWeaponReloadMs, isHeavyWeapon, isRangedSecondary, WEAPON_STATS, WeaponTracker } from "./weapons.js";
export type { WeaponSpec } from "./weapons.js";
export type { CombatDeps, CombatTick, DestroyedEntityEvent, HatSource, NotifyFn } from "./types.js";
