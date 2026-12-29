import type { SploopAPI } from "sploop.io-api";
import { VERSION } from "../constants.js";
import type { MultiboxManager } from "../multibox.js";
import type { SploopProtocolAdapter, ThalorState } from "../protocol.js";
import {
  DEFAULT_SETTINGS,
  formatKey,
  getByPath,
  KEYBIND_DEFS,
  type ProfileStore,
  setByPath,
  type ThalorSettings,
} from "../settings/index.js";
import type { UpdateCheckResult } from "../updater.js";
import { Atmosphere } from "./atmosphere.js";
import { KeyCapture, type ControlContext } from "./components/index.js";
import { HudManager } from "./hud/hud.js";
import { ThalorMenu } from "./menu.js";
import type { PanelContext } from "./panels/index.js";
import { STYLES } from "./styles.js";
import { applyThemeVars } from "./theme.js";
import { Toasts, type ToastType } from "./toast.js";
import { Tooltip } from "./tooltip.js";

export { buildBugReportMarkdown, buildGitHubIssueUrl, type BugReportInput } from "./panels/index.js";

export interface ThalorUIOptions {
  api: SploopAPI;
  state: ThalorState;
  getSettings: () => ThalorSettings;
  replaceSettings: (next: ThalorSettings) => void;
  persistSettings: () => void;
  resetAllSettings: () => ThalorSettings;
  protocol: SploopProtocolAdapter;
  multibox: MultiboxManager;
  profiles: ProfileStore;
  onCheckUpdate: () => Promise<UpdateCheckResult>;
}

/**
 * Facade over the shadow-DOM UI: menu, HUD, toasts, tooltip and page atmosphere.
 * index.ts only talks to this class.
 */
export class ThalorUI {
  private host: HTMLDivElement | null = null;
  private shadow: ShadowRoot | null = null;
  private menu: ThalorMenu | null = null;
  private hud: HudManager | null = null;
  private toasts: Toasts | null = null;
  private readonly atmosphere: Atmosphere;
  private readonly keys = new KeyCapture();
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private syncQueued = false;

  constructor(private readonly opts: ThalorUIOptions) {
    this.atmosphere = new Atmosphere(opts.getSettings);
  }

  private get settings(): ThalorSettings {
    return this.opts.getSettings();
  }

  init(): void {
    if (typeof document === "undefined") return;
    this.host = document.createElement("div");
    this.host.id = "thalor-shadow-host";
    this.host.style.cssText = "position:fixed;inset:0;width:0;height:0;z-index:99990;pointer-events:none;";
    document.body.appendChild(this.host);
    this.shadow = this.host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = STYLES;
    this.shadow.appendChild(style);

    this.applyTheme();
    this.atmosphere.mount();
    this.hud = new HudManager(this.shadow, {
      state: this.opts.state,
      protocol: this.opts.protocol,
      getSettings: this.opts.getSettings,
      persist: () => this.persistNow(),
    });
    this.toasts = new Toasts(this.shadow);
    this.menu = new ThalorMenu(this.shadow, this.panelContext(), this.controlContext(), {
      onOpenChange: (open) => {
        this.opts.state.menuOpen = open;
        this.hud?.setEditing(open);
      },
    });
    new Tooltip(this.shadow);
    window.addEventListener("keydown", (e) => {
      if (this.menu?.handleKey(e)) e.preventDefault();
    });

    this.syncAllUi();
    setInterval(() => this.tick(), 140);
    setTimeout(() => {
      const key = formatKey(this.settings.keybinds.toggleMenu || "Escape");
      this.notify("info", `Thalor v${VERSION}`, `New menu! Press ${key} to open it, / to search.`, 3600);
    }, 1100);
  }

  // ───────────────────────── contexts ─────────────────────────

  private controlContext(): ControlContext {
    return {
      get: (path) => getByPath(this.settings, path),
      set: (path, value, o) => this.setSetting(path, value, o?.transient ?? false),
      getDefault: (path) => getByPath(DEFAULT_SETTINGS, path),
      isFavorite: (path) => this.settings.ui.favorites.includes(path),
      toggleFavorite: (path) => {
        const favs = this.settings.ui.favorites;
        const i = favs.indexOf(path);
        if (i >= 0) favs.splice(i, 1);
        else favs.push(path);
        this.commit();
      },
      keybindConflicts: (id) => {
        const code = this.settings.keybinds[id];
        if (!code) return [];
        return KEYBIND_DEFS.filter((k) => k.id !== id && this.settings.keybinds[k.id] === code).map((k) => k.label);
      },
      keys: this.keys,
    };
  }

  private panelContext(): PanelContext {
    return {
      api: this.opts.api,
      state: this.opts.state,
      protocol: this.opts.protocol,
      multibox: this.opts.multibox,
      profiles: this.opts.profiles,
      getSettings: this.opts.getSettings,
      setSetting: (path, value) => this.setSetting(path, value, false),
      commit: () => this.commit(),
      applySettings: (next) => this.applySettings(next),
      resetAllSettings: this.opts.resetAllSettings,
      notify: (type, title, desc, ms) => this.notify(type, title, desc, ms),
      checkForUpdate: async () => {
        const res = await this.opts.onCheckUpdate();
        this.showUpdateStatus(res);
        return res;
      },
      resetHudPositions: () => this.hud?.resetPositions(),
      openTab: (id) => this.openTab(id),
    };
  }

  // ───────────────────────── settings plumbing ─────────────────────────

  private persistNow(): void {
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = null;
    this.opts.persistSettings();
  }

  private persistSoon(): void {
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => this.persistNow(), 250);
  }

  /** Writes one setting and runs its side effects. */
  setSetting(path: string, value: unknown, transient = false): void {
    setByPath(this.settings, path, value);
    if (path.startsWith("multibox.")) this.opts.multibox.syncChannel();
    if (path === "debug.logPackets") {
      if (value) this.opts.api.debugger.start();
      else this.opts.api.debugger.stop();
    }
    if (path === "visuals.theme") this.applyTheme();
    if (transient) {
      this.persistSoon();
      this.queueSync();
    } else {
      this.persistNow();
      this.syncAllUi();
    }
  }

  private commit(): void {
    this.persistNow();
    this.syncAllUi();
  }

  private queueSync(): void {
    if (this.syncQueued) return;
    this.syncQueued = true;
    requestAnimationFrame(() => {
      this.syncQueued = false;
      this.syncAllUi();
    });
  }

  /** Replaces the whole settings object (profile load, import, reset) and re-applies everything. */
  applySettings(next: ThalorSettings): void {
    this.opts.replaceSettings(next);
    this.persistNow();
    this.applyTheme();
    this.opts.multibox.syncChannel();
    if (next.debug.logPackets) this.opts.api.debugger.start();
    else this.opts.api.debugger.stop();
    this.syncAllUi();
  }

  // ───────────────────────── public API (index.ts) ─────────────────────────

  applyTheme(): void {
    const theme = this.host ? applyThemeVars(this.host, this.settings.visuals.theme) : null;
    if (theme) this.opts.api.theme.setCustomCrosshair("none", theme.hi, 12);
  }

  notify(type: ToastType, title: string, desc: string, duration = 3000): void {
    if (!this.settings.misc.notifications) return;
    this.toasts?.show(type, title, desc, duration);
  }

  showUpdateStatus(res: UpdateCheckResult): void {
    this.opts.state.updateStatus = res;
    this.menu?.showUpdate(res);
    if (res.updateAvailable && res.remoteVersion) {
      this.notify("info", `Update available: v${res.remoteVersion}`, "Open the Thalor menu to install it.", 5000);
    }
  }

  toggleMenu(): void {
    this.menu?.setOpen(!this.menu.isOpen);
  }

  /** The Toggle Menu key: closes an active search first, otherwise toggles the menu. */
  handleToggleMenuKey(): void {
    if (this.menu?.isOpen && this.menu.consumeEscape()) return;
    this.toggleMenu();
  }

  openTab(tab: string): void {
    this.menu?.setOpen(true);
    this.menu?.openTab(tab);
  }

  get isCapturingKey(): boolean {
    return this.keys.isActive;
  }

  /** Feed raw keydown codes; returns true when a keybind capture consumed it. */
  handleCaptureKey(code: string): boolean {
    return this.keys.handleKey(code);
  }

  /** Feed raw mousedown; returns true when a keybind capture consumed it. */
  handleCaptureMouse(button: number, path: ReadonlyArray<EventTarget>): boolean {
    return this.keys.handleMouse(button, path);
  }

  syncAllUi(): void {
    if (!this.host) return;
    const s = this.settings;
    this.host.classList.toggle("perf-mode", s.visuals.performanceMode);
    this.menu?.syncAll();
    this.hud?.layout();
    this.atmosphere.sync();
  }

  private tick(): void {
    if (typeof document !== "undefined" && document.hidden) return;
    this.hud?.update();
    this.menu?.update();
  }
}
