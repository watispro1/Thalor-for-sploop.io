/**
 * Versioned config migrations. Every stored config (live settings, profiles, imported files) is
 * tagged with `configVersion`. Untagged data comes from Thalor v2.x and is treated as version 2.
 * Each migration takes the raw object of version N and returns version N+1; they run in order.
 */

export const CONFIG_VERSION = 3;
/** Version assumed for configs saved before versioning existed (Thalor ≤ 2.12). */
export const LEGACY_CONFIG_VERSION = 2;

type RawConfig = Record<string, unknown>;

export interface Migration {
  from: number;
  description: string;
  migrate: (raw: RawConfig) => RawConfig;
}

function obj(v: unknown): RawConfig | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as RawConfig) : null;
}

export const MIGRATIONS: readonly Migration[] = [
  {
    from: 2,
    description: "v3.0.0: HUD positions move from visuals.hudPos/targetPos into the new hud section",
    migrate: (raw) => {
      const visuals = obj(raw.visuals);
      const hud = obj(raw.hud) ?? {};
      if (visuals) {
        const hudPos = obj(visuals.hudPos);
        if (hudPos && typeof hudPos.x === "number" && typeof hudPos.y === "number") {
          // Old default {14,14} becomes "auto" so the new default layout applies.
          const isOldDefault = hudPos.x === 14 && hudPos.y === 14;
          hud.status = { ...(obj(hud.status) ?? {}), pos: isOldDefault ? null : { x: hudPos.x, y: hudPos.y } };
        }
        const targetPos = obj(visuals.targetPos);
        if (targetPos && typeof targetPos.x === "number" && typeof targetPos.y === "number") {
          hud.target = { ...(obj(hud.target) ?? {}), pos: { x: targetPos.x, y: targetPos.y } };
        }
        delete visuals.hudPos;
        delete visuals.targetPos;
      }
      raw.hud = hud;
      return raw;
    },
  },
];

export function getConfigVersion(raw: unknown): number {
  const v = obj(raw)?.configVersion;
  return typeof v === "number" && Number.isInteger(v) && v > 0 ? v : LEGACY_CONFIG_VERSION;
}

export interface MigrationResult {
  data: RawConfig;
  fromVersion: number;
  applied: string[];
}

/**
 * Upgrades a raw stored config to CONFIG_VERSION. Never mutates the input. Configs from a newer
 * Thalor (higher version) are passed through untouched; sanitizing drops what this build doesn't know.
 */
export function migrateConfig(raw: unknown): MigrationResult {
  const fromVersion = getConfigVersion(raw);
  let data: RawConfig = obj(raw) ? (JSON.parse(JSON.stringify(raw)) as RawConfig) : {};
  const applied: string[] = [];
  for (const m of MIGRATIONS) {
    if (m.from >= fromVersion && m.from < CONFIG_VERSION) {
      data = m.migrate(data);
      applied.push(m.description);
    }
  }
  delete data.configVersion;
  return { data, fromVersion, applied };
}
