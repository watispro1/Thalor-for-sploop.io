import { Hats, ItemType } from "../constants.js";
import type { ThalorSettings } from "../settings/index.js";
import { SHAME_GAP_MS, TICK_SHAME_MS } from "./constants.js";
import type { ActionLock } from "./context.js";
import type { DamageTracker } from "./damage.js";
import type { HatArbiter } from "./hats.js";
import type { CombatDeps, CombatTick } from "./types.js";

/** Computes damage-scaled heal delay (ms). */
export function getLoveyHealDelay(hp: number): number {
  const dmgTaken = Math.max(0, 100 - hp);
  if (dmgTaken >= 70) return Math.max(20, 100 - dmgTaken);
  if (dmgTaken >= 40) return 77;
  return 110;
}

/** Trims scheduled heal wait slightly on moderate/high ping without crossing `minFloor` or increasing the delay. */
export function applyPingAdjustment(delayMs: number, ping: number, minFloor: number): number {
  if (!Number.isFinite(ping) || ping <= 40 || delayMs <= minFloor) return delayMs;
  const trim = Math.min(25, Math.round((ping - 40) * 0.35));
  return Math.max(minFloor, delayMs - trim);
}

export interface HealingServices {
  actionLock: ActionLock;
  damage: DamageTracker;
  hats: HatArbiter;
  isTrapped: () => boolean;
  hasLethalSpike?: () => boolean;
  onHealPlaced: () => void;
}

/**
 * Survival module: 2-tier Anti-Sync, big-hit burst heal,
 * and shame-safe AutoHeal loop (Hybrid, Lovey Fast, High-Ping, Safe, Legit).
 */
export class HealingModule {
  private readonly deps: CombatDeps;
  private readonly services: HealingServices;
  private healLoopActive = false;
  private healLoopTimer: ReturnType<typeof setTimeout> | null = null;
  private loopGeneration = 0;
  private lifeGeneration = 0;
  private readonly recentHealTimes: number[] = [];
  private lastHealAt = -Infinity;
  private lastTickHp = 100;

  constructor(deps: CombatDeps, services: HealingServices) {
    this.deps = deps;
    this.services = services;
  }

  /** ms until eating is safe (0 = safe now). */
  private msUntilSafeEat(now: number, settings: ThalorSettings): number {
    const mode = settings.combat.healMode || "hybrid";
    if (!settings.combat.antiClownHeal || mode === "lovey") return 0;

    this.services.damage.recordDamageIfNew(now);
    const cutoff = now - 1050;
    while (this.recentHealTimes.length && this.recentHealTimes[0]! < cutoff) {
      this.recentHealTimes.shift();
    }
    this.services.damage.decayShame(now);

    const baseCfg = Number(settings.combat.autoHealDelay) || 145;
    const minSpacing = mode === "hybrid" ? Math.max(70, Math.min(110, baseCfg - 45)) : Math.max(95, baseCfg - 25);
    let wait = Math.max(0, this.lastHealAt + minSpacing - now);

    // Cap to max 4 heals per ~1.05s
    if (this.recentHealTimes.length >= 4) {
      wait = Math.max(wait, this.recentHealTimes[0]! + 1050 - now);
    }

    // Never eat within 1 server tick (~115ms) of taking damage when Anti-Clown is ON.
    // Waived only at true 1-hit death range (HP <= 25) while shame budget allows.
    const sinceDmg = now - this.deps.state.flags.lastDamageAt;
    const hardFloor = mode === "hybrid" ? TICK_SHAME_MS : SHAME_GAP_MS;
    const criticalEmergency = this.deps.state.player.health <= 25 && this.services.damage.getShameEstimate() < 3;
    if (sinceDmg < hardFloor && !criticalEmergency) {
      wait = Math.max(wait, hardFloor - sinceDmg);
    }
    return wait;
  }

  private performSafeHeal(): boolean {
    const now = performance.now();
    const settings = this.deps.getSettings();
    if (this.msUntilSafeEat(now, settings) > 0) return false;

    this.services.damage.noteHeal(now);
    this.lastHealAt = now;
    this.recentHealTimes.push(now);
    this.services.actionLock.lock(85);
    this.services.onHealPlaced();
    this.deps.protocol.place(ItemType.FOOD, this.deps.state.mouse.angle);
    return true;
  }

  private startHealLoop(): void {
    if (this.healLoopActive) return;
    this.healLoopActive = true;
    const gen = ++this.loopGeneration;

    const settings0 = this.deps.getSettings();
    const hp0 = this.deps.state.player.health;
    const now0 = performance.now();
    const ping0 = this.deps.state.stats.ping;
    const mode0 = settings0.combat.healMode || "hybrid";
    const baseDelay = Math.max(95, Math.min(260, Number(settings0.combat.autoHealDelay) || 145));
    const urgentHitSpam = hp0 <= 42 && this.services.damage.isUnderHitSpam(now0) && !settings0.combat.legitMode;

    // Never eat at 0ms (same tick = instant shame!) when antiClownHeal is ON
    const rawInitial = settings0.combat.legitMode
      ? Math.floor(130 + Math.random() * 80)
      : mode0 === "lovey" && !settings0.combat.antiClownHeal
        ? getLoveyHealDelay(hp0)
        : mode0 === "high_ping"
          ? ping0 >= 80
            ? 195
            : Math.max(
                settings0.combat.antiClownHeal ? TICK_SHAME_MS : 65,
                getLoveyHealDelay(hp0) + Math.floor(Math.random() * 20),
              )
          : urgentHitSpam && !settings0.combat.antiClownHeal
            ? Math.floor(25 + Math.random() * 25)
            : mode0 === "hybrid"
              ? Math.max(TICK_SHAME_MS, getLoveyHealDelay(hp0) + Math.floor(Math.random() * 22))
              : settings0.combat.antiClownHeal
                ? Math.floor(
                    (hp0 < 40 ? Math.max(TICK_SHAME_MS, baseDelay - 25) : baseDelay - 15) + Math.random() * 28,
                  )
                : Math.floor(70 + Math.random() * 25);

    const initialFloor = settings0.combat.antiClownHeal && mode0 !== "lovey" ? TICK_SHAME_MS : 20;
    const initialDelay =
      !settings0.combat.legitMode && (mode0 === "hybrid" || mode0 === "lovey")
        ? applyPingAdjustment(rawInitial, ping0, initialFloor)
        : rawInitial;

    const step = () => {
      this.healLoopTimer = null;
      if (gen !== this.loopGeneration || !this.healLoopActive) return;
      try {
        const settings = this.deps.getSettings();
        const hp = this.deps.state.player.health;
        if (!this.deps.state.player.alive) {
          this.healLoopActive = false;
          return;
        }
        const isLegit = settings.combat.legitMode;
        const shouldHeal = isLegit ? settings.combat.legitAutoHeal && hp <= 65 : settings.combat.autoHeal && hp <= 95;
        if (!shouldHeal) {
          this.healLoopActive = false;
          return;
        }

        if (!this.performSafeHeal()) {
          const wait = this.msUntilSafeEat(performance.now(), settings);
          this.healLoopTimer = setTimeout(step, Math.max(15, wait + 4 + Math.floor(Math.random() * 12)));
          return;
        }

        const cfgDelay = Math.max(95, Math.min(260, Number(settings.combat.autoHealDelay) || 145));
        const healMode = settings.combat.healMode || "hybrid";
        const ping = this.deps.state.stats.ping;
        const jitter = Math.floor((Math.random() - 0.5) * 36);
        let nextDelay = cfgDelay + jitter;
        const nearest = this.deps.state.nearestEnemy;
        const nearClose =
          nearest &&
          Math.hypot(nearest.x - this.deps.state.player.x, nearest.y - this.deps.state.player.y) <= 165;
        const trappedWithSpike = this.services.isTrapped() && Boolean(this.services.hasLethalSpike?.()) && hp <= 75;

        if (isLegit) {
          nextDelay = Math.floor(150 + Math.random() * 90);
        } else if (healMode === "lovey") {
          nextDelay = applyPingAdjustment(getLoveyHealDelay(hp), ping, 20);
        } else if (healMode === "high_ping") {
          nextDelay =
            ping >= 80
              ? 195
              : Math.max(65, getLoveyHealDelay(hp) + Math.floor(Math.random() * 20));
        } else if (healMode === "hybrid") {
          const base = trappedWithSpike
            ? Math.min(getLoveyHealDelay(hp), 77)
            : getLoveyHealDelay(hp);
          nextDelay = applyPingAdjustment(
            Math.max(65, base + Math.floor(Math.random() * 20)),
            ping,
            settings.combat.antiClownHeal ? TICK_SHAME_MS : 65,
          );
        } else if (trappedWithSpike || (hp <= 35 && (this.services.isTrapped() || nearClose))) {
          nextDelay = Math.max(95, cfgDelay - 30) + Math.floor(Math.random() * 18);
        } else if (hp < 40) {
          nextDelay = Math.max(105, cfgDelay - 25) + Math.floor(Math.random() * 24);
        } else if (hp < 75) {
          nextDelay = Math.max(125, cfgDelay - 10) + Math.floor(Math.random() * 28);
        } else {
          nextDelay = Math.max(155, cfgDelay + 25) + Math.floor(Math.random() * 35);
        }
        this.healLoopTimer = setTimeout(step, Math.max(healMode === "lovey" ? 20 : 65, nextDelay));
      } catch {
        this.healLoopActive = false;
        this.healLoopTimer = null;
      }
    };

    this.healLoopTimer = setTimeout(step, initialDelay);
  }

  /** Returns true when Anti-Sync fired on this tick. */
  tick(tick: CombatTick): boolean {
    const { now, settings, enemy, nearDist, hp, isLegit } = tick;
    const { state, protocol, notify } = this.deps;

    const bigHit = this.lastTickHp - hp >= 30;
    this.lastTickHp = hp;
    let antiSyncFired = false;
    const isCrystal = state.player.hat === Hats.CRYSTAL;

    if (
      !isLegit &&
      settings.combat.antiSync &&
      enemy &&
      nearDist <= 185 &&
      (hp <= 65 || (hp <= 50 && isCrystal)) &&
      !state.flags.antiSyncCooldown
    ) {
      antiSyncFired = true;
      state.flags.antiSyncCooldown = true;
      const lifeGen = this.lifeGeneration;

      // Equip Crystal Gear to cut incoming burst damage; never fight Naginata finisher, manual lock, Scuba, or Immunity
      const finisherWindow = settings.combat.naginataSync && enemy.health <= 65 && hp >= 55;
      const hatSource = this.services.hats.getActiveSource();
      const hatBusy =
        this.services.hats.isManualLocked(now) || hatSource === "scuba" || hatSource === "immunity";
      if (!isCrystal && !finisherWindow && !hatBusy && protocol.hatReady() && !this.services.isTrapped()) {
        protocol.equipHat(Hats.CRYSTAL, true, false);
        this.services.hats.markTempSource("sync");
      }

      const isLoveyRaw = settings.combat.healMode === "lovey" || !settings.combat.antiClownHeal;
      if (isLoveyRaw && hp <= 50) {
        this.performSafeHeal();
        this.performSafeHeal();
      } else {
        const safeWait = isLoveyRaw ? 0 : this.msUntilSafeEat(now, settings);
        const firstDelay = isLoveyRaw
          ? 0
          : Math.max(safeWait > 0 ? safeWait + 4 : 0, Math.floor(20 + Math.random() * 20));
        setTimeout(() => {
          if (lifeGen !== this.lifeGeneration || !state.player.alive || state.player.health > 88) return;
          if (!this.performSafeHeal()) {
            const retryWait = this.msUntilSafeEat(performance.now(), this.deps.getSettings());
            setTimeout(() => {
              if (lifeGen === this.lifeGeneration && state.player.alive && state.player.health <= 88) {
                this.performSafeHeal();
              }
            }, Math.max(10, retryWait + 4));
          }
          if (hp <= 50 && state.player.alive && state.player.health <= 75) {
            const followDelay = isLoveyRaw
              ? 25
              : Math.max(95, this.msUntilSafeEat(performance.now(), this.deps.getSettings()) + 4);
            setTimeout(() => {
              if (lifeGen === this.lifeGeneration && state.player.alive && state.player.health <= 80) {
                this.performSafeHeal();
              }
            }, followDelay);
          }
        }, firstDelay);
      }
      this.startHealLoop();
      notify("warning", "Anti-Sync", "Blocked insta-kill burst!", 1600);
      setTimeout(() => {
        state.flags.antiSyncCooldown = false;
      }, 420);
    }

    // Never eat on the same tick (0ms) that damage appeared — schedule after >1 server tick to avoid shame
    const healMode = settings.combat.healMode || "hybrid";
    if (
      !antiSyncFired &&
      bigHit &&
      !isLegit &&
      settings.combat.autoHeal &&
      healMode !== "safe" &&
      !(healMode === "high_ping" && state.stats.ping >= 80)
    ) {
      const lifeGen = this.lifeGeneration;
      const waitMs =
        healMode === "lovey" && !settings.combat.antiClownHeal
          ? getLoveyHealDelay(hp)
          : Math.max(TICK_SHAME_MS + 5, getLoveyHealDelay(hp));
      setTimeout(() => {
        if (lifeGen === this.lifeGeneration && state.player.alive && state.player.health <= 95) {
          this.performSafeHeal();
        }
      }, waitMs);
    }

    if (isLegit) {
      if (settings.combat.legitAutoHeal && hp <= 65) {
        this.startHealLoop();
      }
    } else if (settings.combat.autoHeal && hp <= 95) {
      this.startHealLoop();
    } else if (hp >= 100) {
      state.flags.healthWarned = false;
    } else if (hp < 100 && !settings.combat.autoHeal && !state.flags.healthWarned) {
      state.flags.healthWarned = true;
      notify("warning", "Auto Heal Off", "Auto Heal is currently disabled.", 3200);
    }

    return antiSyncFired;
  }

  reset(): void {
    this.loopGeneration++;
    this.lifeGeneration++;
    this.healLoopActive = false;
    if (this.healLoopTimer !== null) {
      clearTimeout(this.healLoopTimer);
      this.healLoopTimer = null;
    }
    this.recentHealTimes.length = 0;
    this.lastHealAt = -Infinity;
    this.lastTickHp = 100;
  }
}
