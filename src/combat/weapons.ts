export interface WeaponSpec {
  reloadMs: number;
  range: number;
  heavy?: boolean;
}

export const WEAPON_STATS: Record<number, WeaponSpec> = {
  0: { reloadMs: 350, range: 100 }, // Tool Hammer
  1: { reloadMs: 300, range: 120 }, // Stone Sword
  2: { reloadMs: 380, range: 145 }, // Stone Spear
  3: { reloadMs: 340, range: 115 }, // Stone Axe
  4: { reloadMs: 1250, range: 950, heavy: true }, // Musket
  11: { reloadMs: 400, range: 90 }, // Shield
  13: { reloadMs: 240, range: 115 }, // Stick
  15: { reloadMs: 350, range: 110 }, // Hammer
  17: { reloadMs: 300, range: 130, heavy: true }, // Katana
  26: { reloadMs: 600, range: 700 }, // Bow
  27: { reloadMs: 700, range: 800 }, // Crossbow
  28: { reloadMs: 400, range: 165, heavy: true }, // Naginata
  30: { reloadMs: 360, range: 120, heavy: true }, // Great Axe
  31: { reloadMs: 320, range: 115 }, // Bat
  50: { reloadMs: 500, range: 500 }, // Pearl
  57: { reloadMs: 350, range: 135, heavy: true }, // Scythe
};

export function getWeaponReloadMs(weaponId: number): number {
  return WEAPON_STATS[weaponId]?.reloadMs ?? 320;
}

export function isHeavyWeapon(weaponId: number): boolean {
  return Boolean(WEAPON_STATS[weaponId]?.heavy);
}

/** True for ranged secondary weapons (Musket, Bow, Crossbow) that can fire at distance. */
export function isRangedSecondary(weaponId: number): boolean {
  return weaponId === 4 || weaponId === 26 || weaponId === 27;
}

/** Tracks local weapon swing cooldowns and recent enemy swing timestamps from ATTACK_ANIMATION. */
export class WeaponTracker {
  private readonly lastLocalSwingBySlot = new Map<number, number>();
  private readonly lastEnemySwingById = new Map<number, number>();

  recordLocalSwing(slot: number, now = performance.now()): void {
    this.lastLocalSwingBySlot.set(slot, now);
  }

  /** Uses an 85% reload threshold so high-ping players don't stall waiting for the exact ms. */
  isSlotReady(slot: number, weaponId: number, now = performance.now()): boolean {
    const last = this.lastLocalSwingBySlot.get(slot);
    if (last === undefined) return true;
    return now - last >= getWeaponReloadMs(weaponId) * 0.85;
  }

  recordEnemySwing(entityId: number, now = performance.now()): void {
    this.lastEnemySwingById.set(entityId, now);
    if (this.lastEnemySwingById.size > 64) {
      for (const [id, ts] of this.lastEnemySwingById) {
        if (now - ts > 1500) this.lastEnemySwingById.delete(id);
      }
    }
  }

  isEnemySwinging(entityId: number, now = performance.now(), windowMs = 280): boolean {
    const last = this.lastEnemySwingById.get(entityId);
    return last !== undefined && now - last <= windowMs;
  }

  reset(): void {
    this.lastLocalSwingBySlot.clear();
    this.lastEnemySwingById.clear();
  }
}
