import type { ThalorSettings } from "../../settings/index.js";

/** Labels shown in the ArrayList, in display order. Read-only view of settings. */
const MODULES: Array<[label: string, on: (s: ThalorSettings) => boolean]> = [
  ["Auto Heal", (s) => s.combat.autoHeal],
  ["Anti-Sync", (s) => s.combat.antiSync],
  ["Auto Break Trap", (s) => s.combat.autoBreakTrap],
  ["Auto Placer", (s) => s.combat.autoPlacer],
  ["Auto Replacer", (s) => s.combat.autoReplacer],
  ["Auto Turret", (s) => s.combat.autoTurret],
  ["Anti-Boost", (s) => s.combat.antiBoost],
  ["Musket Sync", (s) => s.combat.musketSync],
  ["Naginata Sync", (s) => s.combat.naginataSync],
  ["Auto Jungle", (s) => s.combat.autoJungle],
  ["Auto Boost", (s) => s.combat.autoBoostChase],
  ["Auto Scuba", (s) => s.combat.autoScuba],
  ["Auto Immunity", (s) => s.combat.autoImmunity],
  ["Bullspam", (s) => s.combat.bullspam],
  ["Aimbot", (s) => s.combat.aimbot],
  ["Multibox", (s) => s.multibox.enabled],
  ["Night Mode", (s) => s.visuals.nightMode],
];

/** Enabled module labels, longest first (classic ArrayList staircase). */
export function getActiveModules(settings: ThalorSettings): string[] {
  return MODULES.filter(([, on]) => on(settings))
    .map(([label]) => label)
    .sort((a, b) => b.length - a.length || a.localeCompare(b));
}

/** HP colour from red (0) through amber to green (100). */
export function hpColor(hp: number): string {
  const t = Math.max(0, Math.min(100, hp)) / 100;
  return `hsl(${Math.round(t * 125)}, 78%, 52%)`;
}

export type FightStatus = "Trapped" | "Tie" | "Winning" | "Losing";

export function fightStatus(myHp: number, enemyHp: number, enemyTrapped: boolean): FightStatus {
  if (enemyTrapped) return "Trapped";
  if (myHp === enemyHp) return "Tie";
  return myHp > enemyHp ? "Winning" : "Losing";
}
