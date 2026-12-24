import type { HealMode, PlacementMode, PresetName, ThalorSettings } from "./types.js";

/** Quick playstyle presets (values unchanged since v2.x). */
export function applyPreset(settings: ThalorSettings, preset: PresetName): void {
  if (preset === "balanced") {
    Object.assign(settings.combat, {
      legitMode: false,
      autoHeal: true,
      healMode: "hybrid" as HealMode,
      antiSync: true,
      autoBreakTrap: true,
      antiTrapRing: true,
      autoPlacer: false,
      autoReplacer: false,
      autoTurret: false,
      musketSync: false,
      doubleMusketSync: false,
      naginataSync: false,
      aimbot: false,
      autoScuba: true,
      autoJungle: true,
      equipLastHat: true,
      placementCps: 25,
      placementMode: "standard" as PlacementMode,
    });
  } else if (preset === "rage") {
    Object.assign(settings.combat, {
      legitMode: false,
      autoHeal: true,
      healMode: "hybrid" as HealMode,
      antiSync: true,
      autoBreakTrap: true,
      antiTrapRing: true,
      autoPlacer: true,
      autoReplacer: true,
      autoTurret: true,
      antiFireball: true,
      antiBoost: true,
      musketSync: true,
      doubleMusketSync: false,
      naginataSync: true,
      aimbot: false,
      predictiveAim: true,
      autoScuba: true,
      autoImmunity: true,
      autoJungle: true,
      autoBoostChase: true,
      bullspam: true,
      equipLastHat: true,
      placementCps: 45,
      placementMode: "enemy" as PlacementMode,
    });
  } else if (preset === "legit") {
    Object.assign(settings.combat, {
      legitMode: true,
      legitAutoHeal: true,
      healMode: "safe" as HealMode,
      placeAssist: true,
      autoHeal: false,
      antiSync: false,
      autoBreakTrap: false,
      autoPlacer: false,
      autoReplacer: false,
      autoTurret: false,
      antiFireball: false,
      antiBoost: false,
      musketSync: false,
      doubleMusketSync: false,
      naginataSync: false,
      aimbot: false,
      autoImmunity: false,
      autoBoostChase: false,
      bullspam: false,
    });
  }
}
