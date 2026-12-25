import type { Vec2 } from "sploop.io-api";
import type { SploopProtocolAdapter, ThalorState, TrackedEntity } from "../protocol.js";
import type { ThalorSettings } from "../settings/index.js";

export type NotifyFn = (
  type: "info" | "warning" | "error",
  title: string,
  desc: string,
  ms?: number,
) => void;

export type HatSource = "none" | "trap" | "scuba" | "immunity" | "jungle" | "boost" | "sync";

export interface CombatDeps {
  state: ThalorState;
  getSettings: () => ThalorSettings;
  protocol: SploopProtocolAdapter;
  notify: NotifyFn;
}

export interface DestroyedEntityEvent {
  entity: TrackedEntity;
  x: number;
  y: number;
  prevNearestEnemy: TrackedEntity | null;
}

export interface CombatTick {
  now: number;
  settings: ThalorSettings;
  origin: Vec2;
  enemy: TrackedEntity | null;
  nearDist: number;
  nearAngle: number;
  hp: number;
  isLegit: boolean;
}
