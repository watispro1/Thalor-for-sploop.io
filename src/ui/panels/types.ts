import type { SploopAPI } from "sploop.io-api";
import type { MultiboxManager } from "../../multibox.js";
import type { SploopProtocolAdapter, ThalorState } from "../../protocol.js";
import type { ProfileStore, ThalorSettings } from "../../settings/index.js";
import type { UpdateCheckResult } from "../../updater.js";
import type { ToastType } from "../toast.js";

export interface PanelContext {
  api: SploopAPI;
  state: ThalorState;
  protocol: SploopProtocolAdapter;
  multibox: MultiboxManager;
  profiles: ProfileStore;
  getSettings(): ThalorSettings;
  setSetting(path: string, value: unknown): void;
  /** Persist + re-sync every control/HUD after a direct mutation of settings. */
  commit(): void;
  /** Swap in a whole new settings object (profile load, import, reset) and run all side effects. */
  applySettings(next: ThalorSettings): void;
  resetAllSettings(): ThalorSettings;
  notify(type: ToastType, title: string, desc: string, ms?: number): void;
  checkForUpdate(): Promise<UpdateCheckResult>;
  resetHudPositions(): void;
  openTab(id: string): void;
}

export interface Panel {
  el: HTMLElement;
  /** Live refresh (~7 Hz) while the panel's tab is visible. */
  update?(): void;
  /** Called after any settings change. */
  sync?(): void;
}

export type PanelFactory = (ctx: PanelContext) => Panel;
