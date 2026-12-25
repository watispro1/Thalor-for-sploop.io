import type { ThalorState } from "../protocol.js";
import { HIT_SPAM_WINDOW_MS, SHAME_DECAY_MS, SHAME_GAP_MS } from "./constants.js";

/** Tracks recent incoming damage timestamps (hit-spam detection) and estimated Sploop shame budget. */
export class DamageTracker {
  private readonly state: ThalorState;
  private shameEstimate = 0;
  private lastShameDecayAt = 0;
  private lastRecordedDmgAt = 0;
  private readonly recentDamageTimes: number[] = [];

  constructor(state: ThalorState) {
    this.state = state;
  }

  recordDamageIfNew(now: number): void {
    const dmgAt = this.state.flags.lastDamageAt;
    if (dmgAt > this.lastRecordedDmgAt) {
      this.lastRecordedDmgAt = dmgAt;
      this.recentDamageTimes.push(dmgAt);
    }
    const cutoff = now - HIT_SPAM_WINDOW_MS;
    while (this.recentDamageTimes.length && this.recentDamageTimes[0]! < cutoff) {
      this.recentDamageTimes.shift();
    }
  }

  isUnderHitSpam(now: number): boolean {
    this.recordDamageIfNew(now);
    return this.recentDamageTimes.length >= 2;
  }

  getShameEstimate(): number {
    return this.shameEstimate;
  }

  decayShame(now: number): void {
    if (this.shameEstimate > 0 && now - this.lastShameDecayAt > SHAME_DECAY_MS) {
      this.shameEstimate--;
      this.lastShameDecayAt = now;
    }
  }

  noteHeal(now: number): void {
    if (now - this.state.flags.lastDamageAt < SHAME_GAP_MS) {
      this.shameEstimate++;
      this.lastShameDecayAt = now;
    } else if (this.shameEstimate > 0) {
      this.shameEstimate--;
    }
  }

  reset(): void {
    this.shameEstimate = 0;
    this.lastShameDecayAt = 0;
    this.lastRecordedDmgAt = 0;
    this.recentDamageTimes.length = 0;
  }
}
