import {
  CHANGELOG,
  HAT_COOLDOWN_MS,
  HAT_NAMES,
  THEMES,
  VERSION,
  WEAPON_NAMES,
} from "./constants.js";
import {
  encodeAngle16,
  pruneTimestamps,
  type SploopProtocolAdapter,
  type ThalorState,
} from "./protocol.js";
import {
  applyPreset,
  cloneSettings,
  deepMerge,
  DEFAULT_SETTINGS,
  formatKey,
  type PresetName,
  type ThalorSettings,
} from "./settings.js";

function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function getByPath(obj: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((acc, part) => (acc && typeof acc === "object" ? (acc as Record<string, unknown>)[part] : undefined), obj);
}

function setByPath(obj: unknown, path: string, value: unknown): void {
  const parts = path.split(".");
  const last = parts.pop()!;
  const target = parts.reduce<Record<string, unknown>>((acc, part) => acc[part] as Record<string, unknown>, obj as Record<string, unknown>);
  target[last] = value;
}

export class ThalorUI {
  private host: HTMLDivElement | null = null;
  private shadow: ShadowRoot | null = null;
  private notifContainer: HTMLDivElement | null = null;
  private menuRoot: HTMLDivElement | null = null;
  private statusHud: HTMLDivElement | null = null;
  private targetHud: HTMLDivElement | null = null;
  private nightOverlay: HTMLDivElement | null = null;
  private packetFilter: "all" | "in" | "out" = "all";
  public rebindingButton: HTMLButtonElement | null = null;

  private readonly state: ThalorState;
  private readonly getSettings: () => ThalorSettings;
  private readonly replaceSettings: (next: ThalorSettings) => void;
  private readonly persistSettings: () => void;
  private readonly resetAllSettings: () => ThalorSettings;
  private readonly protocol: SploopProtocolAdapter;

  constructor(opts: {
    state: ThalorState;
    getSettings: () => ThalorSettings;
    replaceSettings: (next: ThalorSettings) => void;
    persistSettings: () => void;
    resetAllSettings: () => ThalorSettings;
    protocol: SploopProtocolAdapter;
  }) {
    this.state = opts.state;
    this.getSettings = opts.getSettings;
    this.replaceSettings = opts.replaceSettings;
    this.persistSettings = opts.persistSettings;
    this.resetAllSettings = opts.resetAllSettings;
    this.protocol = opts.protocol;
  }

  init(): void {
    if (typeof document === "undefined") return;
    this.createShadowHost();
    this.injectStyles();
    this.applyTheme();
    this.createNightModeLayer();
    this.createNotificationContainer();
    this.createStatusHud();
    this.createTargetHud();
    this.createMenu();
    this.applyCleanUi();
    this.syncAllUi();

    setInterval(() => this.updateDynamicHud(), 140);
    setTimeout(() => {
      const key = formatKey(this.getSettings().keybinds.toggleMenu || "Escape");
      this.notify("info", `Thalor v${VERSION}`, `Powered by sploop.io-api • Press ${key} for menu.`, 3600);
    }, 1200);
  }

  private $(sel: string): HTMLElement | null {
    return this.shadow ? (this.shadow.querySelector(sel) as HTMLElement | null) : null;
  }

  private createShadowHost(): void {
    this.host = document.createElement("div");
    this.host.id = "thalor-shadow-host";
    this.host.style.cssText = "position:fixed;inset:0;width:0;height:0;z-index:99990;pointer-events:none;";
    document.body.appendChild(this.host);
    this.shadow = this.host.attachShadow({ mode: "open" });
  }

  applyTheme(): void {
    const t = THEMES[this.getSettings().visuals.theme] || THEMES.violet!;
    if (this.host) {
      this.host.style.setProperty("--th-accent", t.accent);
      this.host.style.setProperty("--th-accent-hi", t.hi);
      this.host.style.setProperty("--th-border", t.border);
    }
  }

  notify(type: "info" | "warning" | "error", title: string, desc: string, duration = 3000): void {
    if (!this.getSettings().misc.notifications || !this.notifContainer) return;
    const card = document.createElement("div");
    card.className = `thalor-toast thalor-toast-${type}`;
    card.innerHTML = `<div class="thalor-toast-title">${escapeHtml(title)}</div><div class="thalor-toast-desc">${escapeHtml(desc)}</div>`;
    this.notifContainer.appendChild(card);

    requestAnimationFrame(() => card.classList.add("show"));
    setTimeout(() => {
      card.classList.remove("show");
      setTimeout(() => card.remove(), 260);
    }, duration);
  }

  toggleMenu(): void {
    if (!this.menuRoot) return;
    this.state.menuOpen = !this.state.menuOpen;
    this.menuRoot.classList.toggle("open", this.state.menuOpen);
    this.statusHud?.classList.toggle("draggable", this.state.menuOpen);
    this.targetHud?.classList.toggle("draggable", this.state.menuOpen);
  }

  private makeDraggable(el: HTMLElement, onSave: (x: number, y: number) => void): void {
    let dragging = false;
    let offsetX = 0;
    let offsetY = 0;
    el.addEventListener("mousedown", (e) => {
      if (!this.state.menuOpen) return;
      dragging = true;
      const rect = el.getBoundingClientRect();
      offsetX = e.clientX - rect.left;
      offsetY = e.clientY - rect.top;
      el.style.bottom = "auto";
      el.style.transform = "none";
      e.stopPropagation();
    });
    window.addEventListener("mousemove", (e) => {
      if (!dragging) return;
      const nx = Math.max(0, Math.min(window.innerWidth - 60, e.clientX - offsetX));
      const ny = Math.max(0, Math.min(window.innerHeight - 40, e.clientY - offsetY));
      el.style.left = `${nx}px`;
      el.style.top = `${ny}px`;
    });
    window.addEventListener("mouseup", () => {
      if (!dragging) return;
      dragging = false;
      const rect = el.getBoundingClientRect();
      onSave(Math.round(rect.left), Math.round(rect.top));
      this.persistSettings();
    });
  }

  private injectStyles(): void {
    const style = document.createElement("style");
    style.textContent = `
      :host {
        all: initial;
        --th-bg: #111118;
        --th-panel: #171722;
        --th-card: #1e1e2d;
        --th-border: rgba(167, 139, 250, 0.30);
        --th-accent: #8b5cf6;
        --th-accent-hi: #c4b5fd;
        --th-text: #f3f4f6;
        --th-muted: #9ca3af;
        --th-danger: #ef4444;
        --th-success: #4ade80;
        --th-warn: #f59e0b;
        font-family: "Inter", "Segoe UI", system-ui, -apple-system, sans-serif;
        color: var(--th-text);
        -webkit-font-smoothing: antialiased;
      }
      *, *::before, *::after { box-sizing: border-box; font-family: inherit; }

      #thalor-menu-backdrop {
        position: fixed; inset: 0; display: none; align-items: center; justify-content: center;
        z-index: 99990; background: rgba(6, 6, 12, 0.58); pointer-events: auto; user-select: none;
      }
      #thalor-menu-backdrop.open { display: flex; }

      #thalor-menu {
        width: 890px; max-width: 94vw; height: 600px; max-height: 88vh;
        background: var(--th-bg); border: 1px solid var(--th-border); border-radius: 14px;
        box-shadow: 0 24px 64px rgba(0, 0, 0, 0.72); display: flex; flex-direction: column;
        overflow: hidden; color: var(--th-text);
      }
      #thalor-menu.transparent { background: rgba(17, 17, 24, 0.74); backdrop-filter: blur(14px); }

      .th-header {
        display: flex; align-items: center; gap: 12px; padding: 13px 18px;
        background: var(--th-panel); border-bottom: 1px solid var(--th-border); flex-shrink: 0;
      }
      .th-brand { display: flex; align-items: center; gap: 10px; }
      .th-brand-name { font-size: 18px; font-weight: 900; letter-spacing: 1px; color: var(--th-accent-hi); }
      .th-brand-pill {
        font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 999px;
        background: rgba(255, 255, 255, 0.07); color: var(--th-muted); border: 1px solid rgba(255, 255, 255, 0.08);
      }
      .th-search {
        margin-left: auto; width: 220px; height: 32px; background: #101018;
        border: 1px solid var(--th-border); border-radius: 8px; color: #fff;
        padding: 0 12px; font-size: 12px; outline: none;
      }
      .th-search::placeholder { color: #6b7280; }
      .th-search:focus { border-color: var(--th-accent); }
      .th-close {
        width: 30px; height: 30px; display: flex; align-items: center; justify-content: center;
        background: transparent; border: none; color: var(--th-muted); font-size: 20px;
        cursor: pointer; border-radius: 7px; padding: 0;
      }
      .th-close:hover { background: rgba(255,255,255,0.08); color: #fff; }

      .th-body { display: flex; flex: 1; min-height: 0; }
      .th-nav {
        width: 162px; flex-shrink: 0; background: var(--th-panel);
        border-right: 1px solid var(--th-border); padding: 12px 10px;
        display: flex; flex-direction: column; gap: 4px;
      }
      .th-nav-btn {
        width: 100%; background: transparent; border: none; border-left: 3px solid transparent;
        color: var(--th-muted); font-size: 13px; font-weight: 700; text-align: left;
        padding: 9px 12px; border-radius: 8px; cursor: pointer; transition: 0.15s;
      }
      .th-nav-btn:hover { background: rgba(255,255,255,0.05); color: #fff; }
      .th-nav-btn.active { background: rgba(255,255,255,0.09); color: var(--th-accent-hi); border-left-color: var(--th-accent); }
      .th-nav-btn.bottom { margin-top: auto; }

      .th-content { flex: 1; overflow-y: auto; padding: 18px 20px; }
      .th-content::-webkit-scrollbar { width: 7px; }
      .th-content::-webkit-scrollbar-thumb { background: #313147; border-radius: 6px; }

      .th-page { display: none; }
      .th-page.active { display: block; }
      .th-page h2 { font-size: 17px; font-weight: 800; margin: 0 0 4px 0; color: #fff; }
      .th-page-sub { font-size: 12px; color: var(--th-muted); margin: 0 0 14px 0; line-height: 1.4; }

      .th-section {
        background: var(--th-card); border: 1px solid rgba(255,255,255,0.07);
        border-radius: 10px; padding: 13px 15px; margin-bottom: 12px;
      }
      .th-section-title {
        font-size: 11px; font-weight: 800; text-transform: uppercase;
        letter-spacing: 0.8px; color: var(--th-accent-hi); margin-bottom: 10px;
      }
      .th-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 20px; }
      .th-grid.one-col { grid-template-columns: 1fr; }

      .th-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 30px; }
      .th-row.hidden { display: none; }
      .th-label { font-size: 12.5px; font-weight: 600; color: #e5e7eb; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

      .th-keybtn {
        min-width: 82px; height: 28px; padding: 0 10px; border-radius: 6px;
        border: 1px solid var(--th-border); background: #12121c; color: var(--th-accent-hi);
        font-size: 11.5px; font-weight: 700; cursor: pointer; flex-shrink: 0;
      }
      .th-keybtn:hover { border-color: var(--th-accent); background: #231f38; }
      .th-keybtn.listening { background: var(--th-accent); color: #fff; border-color: #fff; }

      .th-switch { position: relative; width: 40px; height: 21px; display: inline-block; flex-shrink: 0; }
      .th-switch input { opacity: 0; width: 0; height: 0; margin: 0; }
      .th-slider { position: absolute; inset: 0; background: #333348; border-radius: 999px; cursor: pointer; transition: 0.16s; }
      .th-slider::before {
        content: ""; position: absolute; width: 15px; height: 15px; left: 3px; top: 3px;
        border-radius: 50%; background: #d1d5db; transition: 0.16s;
      }
      .th-switch input:checked + .th-slider { background: var(--th-accent); }
      .th-switch input:checked + .th-slider::before { transform: translateX(19px); background: #fff; }

      .th-range-wrap { display: flex; align-items: center; gap: 8px; }
      .th-range { accent-color: var(--th-accent); cursor: pointer; width: 120px; margin: 0; }
      .th-range-val { font-size: 12px; font-weight: 700; color: var(--th-accent-hi); min-width: 28px; text-align: right; }

      .th-input, .th-select {
        height: 30px; background: #12121c; border: 1px solid var(--th-border);
        border-radius: 6px; color: #fff; padding: 0 10px; font-size: 12px; outline: none;
      }
      .th-input { width: 210px; }
      .th-select { cursor: pointer; min-width: 155px; }
      .th-input:focus, .th-select:focus { border-color: var(--th-accent); }

      .th-color { width: 30px; height: 24px; padding: 0; border: 1px solid rgba(255,255,255,0.15); border-radius: 5px; background: transparent; cursor: pointer; }

      .th-btn {
        height: 30px; background: var(--th-accent); color: #fff; border: none;
        border-radius: 7px; padding: 0 13px; font-size: 12px; font-weight: 700; cursor: pointer;
      }
      .th-btn:hover { filter: brightness(1.12); }
      .th-btn.danger { background: var(--th-danger); }
      .th-btn.secondary { background: #2d2d42; color: #e5e7eb; }

      .th-changelog-list { margin: 0; padding-left: 18px; color: #d1d5db; font-size: 12px; line-height: 1.6; }
      .th-changelog-list li { margin-bottom: 4px; }

      /* Debug Inspector */
      .th-dbg-grid {
        display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px;
      }
      .th-dbg-stat {
        background: #12121c; border: 1px solid rgba(255,255,255,0.06); border-radius: 7px; padding: 7px 9px;
      }
      .th-dbg-stat-k { font-size: 10px; color: var(--th-muted); text-transform: uppercase; margin-bottom: 2px; }
      .th-dbg-stat-v { color: var(--th-accent-hi); font-weight: 700; word-break: break-all; }
      .th-pkt-log {
        height: 175px; overflow-y: auto; background: #0e0e16; border: 1px solid rgba(255,255,255,0.08);
        border-radius: 8px; padding: 8px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 11px; line-height: 1.5; color: #d1d5db;
      }
      .th-pkt-in { color: #38bdf8; }
      .th-pkt-out { color: #f59e0b; }

      /* Status HUD */
      #thalor-status-hud {
        position: fixed; top: 14px; left: 14px; width: 204px;
        background: rgba(15, 15, 22, 0.82); backdrop-filter: blur(10px);
        border: 1px solid var(--th-border); border-radius: 10px; padding: 10px 12px;
        color: #f3f4f6; font-size: 12px; z-index: 99995; pointer-events: none;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
      }
      #thalor-status-hud.draggable, #thalor-target-hud.draggable {
        pointer-events: auto; cursor: grab; box-shadow: 0 0 0 2px var(--th-accent), 0 8px 24px rgba(0, 0, 0, 0.5);
      }
      .th-hud-title { font-weight: 900; font-size: 13px; letter-spacing: 0.6px; color: var(--th-accent-hi); margin-bottom: 7px; display: flex; justify-content: space-between; }
      .th-hud-metrics { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 10px; font-weight: 600; font-size: 11.5px; color: #d1d5db; }
      .th-hat-cd-wrap { margin-top: 8px; }
      .th-hat-cd-lbl { display: flex; justify-content: space-between; font-size: 10.5px; color: var(--th-muted); margin-bottom: 3px; font-weight: 700; }
      .th-hat-cd-bg { width: 100%; height: 5px; background: #28283a; border-radius: 999px; overflow: hidden; }
      .th-hat-cd-fill { height: 100%; width: 100%; background: var(--th-accent); transition: width 0.08s linear; }
      .th-hud-divider { height: 1px; background: var(--th-border); margin: 8px 0; }
      #thalor-arraylist { display: flex; flex-direction: column; gap: 2px; font-size: 11.5px; font-weight: 700; }
      .th-mod-on { color: #4ade80; }
      .th-mod-off { color: #6b7280; }

      /* Target HUD */
      #thalor-target-hud {
        position: fixed; top: 14px; left: 50%; transform: translateX(-50%); width: 270px;
        background: rgba(15, 15, 22, 0.86); backdrop-filter: blur(10px);
        border: 1px solid var(--th-border); border-radius: 10px; padding: 9px 13px;
        color: #fff; z-index: 99995; pointer-events: none; opacity: 0; transition: opacity 0.18s ease;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
      }
      #thalor-target-hud.visible, #thalor-target-hud.draggable { opacity: 1; }
      .th-target-top { display: flex; justify-content: space-between; align-items: center; font-size: 12.5px; font-weight: 800; margin-bottom: 6px; }
      .th-target-bar-bg { width: 100%; height: 8px; background: #28283a; border-radius: 999px; overflow: hidden; margin-bottom: 6px; }
      .th-target-bar-fill { height: 100%; background: linear-gradient(90deg, #ef4444, #4ade80); width: 100%; transition: width 0.1s linear; }
      .th-target-meta { display: flex; justify-content: space-between; font-size: 11px; color: var(--th-muted); font-weight: 600; }

      /* Toasts */
      #thalor-toast-container {
        position: fixed; bottom: 162px; right: 16px; display: flex; flex-direction: column;
        gap: 8px; z-index: 99999; pointer-events: none;
      }
      .thalor-toast {
        width: 260px; padding: 9px 12px; border-radius: 9px; background: rgba(20, 20, 30, 0.94);
        border: 1px solid rgba(255,255,255,0.08); border-left: 4px solid var(--th-accent);
        color: #fff; box-shadow: 0 10px 24px rgba(0,0,0,0.45);
        opacity: 0; transform: translateX(20px); transition: 0.22s ease;
      }
      .thalor-toast.show { opacity: 1; transform: translateX(0); }
      .thalor-toast-warning { border-left-color: var(--th-warn); }
      .thalor-toast-error { border-left-color: var(--th-danger); }
      .thalor-toast-title { font-size: 12.5px; font-weight: 800; margin-bottom: 2px; }
      .thalor-toast-desc { font-size: 11.5px; color: #d1d5db; line-height: 1.35; }
    `;
    this.shadow!.appendChild(style);

    const nightStyle = document.createElement("style");
    nightStyle.id = "thalor-night-styles";
    nightStyle.textContent = `
      #thalor-night-overlay {
        position: fixed; inset: 0; background: rgba(10, 12, 42, 0.55);
        pointer-events: none; z-index: 1; opacity: 0; transition: opacity 0.35s ease;
      }
      #thalor-night-overlay.active { opacity: 1; }
      .thalor-star {
        position: fixed; top: -12px; width: 4px; height: 4px; border-radius: 50%;
        background: #c4b5fd; box-shadow: 0 0 10px #c4b5fd, 0 0 20px #8b5cf6;
        pointer-events: none; z-index: 2; animation: thalorFall 4.5s linear forwards;
      }
      @keyframes thalorFall {
        0% { transform: translateY(0); opacity: 0.95; }
        85% { opacity: 0.8; }
        100% { transform: translateY(105vh); opacity: 0; }
      }
    `;
    document.head.appendChild(nightStyle);
  }

  private createNotificationContainer(): void {
    this.notifContainer = document.createElement("div");
    this.notifContainer.id = "thalor-toast-container";
    this.shadow!.appendChild(this.notifContainer);
  }

  private createNightModeLayer(): void {
    this.nightOverlay = document.createElement("div");
    this.nightOverlay.id = "thalor-night-overlay";
    document.body.appendChild(this.nightOverlay);

    setInterval(() => {
      if (!this.getSettings().visuals.nightMode) return;
      const star = document.createElement("div");
      star.className = "thalor-star";
      star.style.left = `${Math.random() * 100}vw`;
      star.style.animationDuration = `${2.5 + Math.random() * 2.5}s`;
      document.body.appendChild(star);
      setTimeout(() => star.remove(), 5200);
    }, 320);
  }

  private createStatusHud(): void {
    const s = this.getSettings();
    this.statusHud = document.createElement("div");
    this.statusHud.id = "thalor-status-hud";
    if (s.visuals.hudPos) {
      this.statusHud.style.left = `${s.visuals.hudPos.x}px`;
      this.statusHud.style.top = `${s.visuals.hudPos.y}px`;
    }
    this.statusHud.innerHTML = `
      <div class="th-hud-title"><span>THALOR</span><span id="th-hud-mode">RAGE</span></div>
      <div class="th-hud-metrics">
        <span id="th-fps">FPS: 60</span>
        <span id="th-ping">Ping: 0ms</span>
        <span id="th-cps">CPS: 0</span>
        <span id="th-pps">PPS: 0</span>
        <span id="th-kills">Kills: 0</span>
        <span id="th-hat-cur">Hat: None</span>
      </div>
      <div class="th-hat-cd-wrap">
        <div class="th-hat-cd-lbl"><span>Hat Cooldown</span><span id="th-hat-cd-txt">READY</span></div>
        <div class="th-hat-cd-bg"><div class="th-hat-cd-fill" id="th-hat-cd-bar"></div></div>
      </div>
      <div class="th-hud-divider" id="th-arr-div"></div>
      <div id="thalor-arraylist"></div>
    `;
    this.shadow!.appendChild(this.statusHud);
    this.makeDraggable(this.statusHud, (x, y) => {
      this.getSettings().visuals.hudPos = { x, y };
    });
  }

  private createTargetHud(): void {
    const s = this.getSettings();
    this.targetHud = document.createElement("div");
    this.targetHud.id = "thalor-target-hud";
    if (s.visuals.targetPos && s.visuals.targetPos.x !== null && s.visuals.targetPos.y !== null) {
      this.targetHud.style.left = `${s.visuals.targetPos.x}px`;
      this.targetHud.style.top = `${s.visuals.targetPos.y}px`;
      this.targetHud.style.transform = "none";
    }
    this.targetHud.innerHTML = `
      <div class="th-target-top">
        <span id="th-t-name">Target</span>
        <span id="th-t-status">Winning</span>
      </div>
      <div class="th-target-bar-bg"><div class="th-target-bar-fill" id="th-t-hp"></div></div>
      <div class="th-target-meta">
        <span id="th-t-dist">Dist: 0</span>
        <span id="th-t-hat">Hat: None</span>
        <span id="th-t-hpval">100 HP</span>
      </div>
    `;
    this.shadow!.appendChild(this.targetHud);
    this.makeDraggable(this.targetHud, (x, y) => {
      this.getSettings().visuals.targetPos = { x, y };
    });
  }

  private createMenu(): void {
    const backdrop = document.createElement("div");
    backdrop.id = "thalor-menu-backdrop";
    backdrop.innerHTML = `
      <div id="thalor-menu">
        <div class="th-header">
          <div class="th-brand">
            <span class="th-brand-name">THALOR</span>
            <span class="th-brand-pill">v${VERSION} &bull; sploop.io-api</span>
          </div>
          <input type="text" id="th-search-input" class="th-search" placeholder="Search settings or keybinds...">
          <button class="th-close" id="th-close-btn" title="Close">&times;</button>
        </div>
        <div class="th-body">
          <nav class="th-nav">
            <button class="th-nav-btn active" data-tab="keybinds">Keybinds</button>
            <button class="th-nav-btn" data-tab="combat">Combat</button>
            <button class="th-nav-btn" data-tab="visuals">Visuals</button>
            <button class="th-nav-btn" data-tab="misc">Misc</button>
            <button class="th-nav-btn" data-tab="debug">Debug / Modder</button>
            <button class="th-nav-btn" data-tab="changelog">Changelog</button>
            <button class="th-nav-btn bottom" data-tab="credits">Credits</button>
          </nav>
          <div class="th-content">
            ${this.buildKeybindsTab()}
            ${this.buildCombatTab()}
            ${this.buildVisualsTab()}
            ${this.buildMiscTab()}
            ${this.buildDebugTab()}
            ${this.buildChangelogTab()}
            ${this.buildCreditsTab()}
          </div>
        </div>
      </div>
    `;
    this.shadow!.appendChild(backdrop);
    this.menuRoot = backdrop;
    this.bindMenuEvents();
  }

  private buildKeybindsTab(): string {
    const kb = this.getSettings().keybinds;
    const keyRow = (label: string, key: string) =>
      `<div class="th-row" data-search="${label.toLowerCase()}"><span class="th-label">${label}</span><button class="th-keybtn" data-keybind="${key}">${formatKey(kb[key] || "")}</button></div>`;

    return `
      <div class="th-page active" data-page="keybinds">
        <h2>Keybinds</h2>
        <div class="th-page-sub">Click any button and press a keyboard key or mouse button (RMB/MB4/MB5). Backspace unbinds.</div>
        <div class="th-section">
          <div class="th-section-title">Items &amp; Weapons</div>
          <div class="th-grid">
            ${keyRow("Primary Weapon", "primary")}
            ${keyRow("Secondary Weapon", "secondary")}
            ${keyRow("Heal (Food)", "heal")}
            ${keyRow("Wall", "wall")}
            ${keyRow("Spike", "spike")}
            ${keyRow("Windmill", "windmill")}
            ${keyRow("Trap / Boost", "trap")}
            ${keyRow("Platform", "platform")}
            ${keyRow("Turret", "turret")}
            ${keyRow("Cosy Bed", "spawn")}
          </div>
        </div>
        <div class="th-section">
          <div class="th-section-title">Combat &amp; Menu</div>
          <div class="th-grid">
            ${keyRow("Fast Break (Hold)", "fastBreak")}
            ${keyRow("Spike Insta", "spikeInsta")}
            ${keyRow("Toggle Auto Attack", "autoAttack")}
            ${keyRow("Toggle Thalor Menu", "toggleMenu")}
          </div>
        </div>
        <div class="th-section">
          <div class="th-section-title">Hats</div>
          <div class="th-grid">
            ${keyRow("Unequip Hat", "hatUnequip")}
            ${keyRow("Bush Hat", "hatBush")}
            ${keyRow("Berserker Gear", "hatBerserker")}
            ${keyRow("Jungle Gear", "hatJungle")}
            ${keyRow("Crystal Gear", "hatCrystal")}
            ${keyRow("Spike Gear", "hatSpike")}
            ${keyRow("Immunity Gear", "hatImmunity")}
            ${keyRow("Boost Hat", "hatBoost")}
            ${keyRow("Apple Hat", "hatApple")}
            ${keyRow("Scuba Gear", "hatScuba")}
            ${keyRow("Hood", "hatHood")}
            ${keyRow("Demolist", "hatDemolist")}
          </div>
        </div>
      </div>
    `;
  }

  private buildCombatTab(): string {
    const sw = (label: string, path: string) =>
      `<div class="th-row" data-search="${label.toLowerCase()}"><span class="th-label">${label}</span><label class="th-switch"><input type="checkbox" data-setting="${path}"><span class="th-slider"></span></label></div>`;

    return `
      <div class="th-page" data-page="combat">
        <h2>Combat</h2>
        <div class="th-page-sub">Healing, velocity-predicted syncs, hat automation, placement modes, and presets.</div>
        <div class="th-section">
          <div class="th-section-title">Quick Playstyle Presets</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="th-btn" data-preset="balanced">Balanced</button>
            <button class="th-btn danger" data-preset="rage">Full Rage PvP</button>
            <button class="th-btn secondary" data-preset="legit">Legit Mode</button>
          </div>
        </div>
        <div class="th-section">
          <div class="th-section-title">Core Automation</div>
          <div class="th-grid">
            ${sw("Auto Heal", "combat.autoHeal")}
            ${sw("Anti-Sync / Anti-Insta", "combat.antiSync")}
            ${sw("Auto Break Trap", "combat.autoBreakTrap")}
            ${sw("Anti-Trap Defense Ring", "combat.antiTrapRing")}
            ${sw("Auto Placer", "combat.autoPlacer")}
            ${sw("Auto Replacer", "combat.autoReplacer")}
            ${sw("Auto Break My Obj", "combat.autoBreakMyObj")}
            ${sw("Musket Sync", "combat.musketSync")}
            ${sw("Naginata Sync", "combat.naginataSync")}
            ${sw("Predictive Velocity Aim", "combat.predictiveAim")}
            ${sw("Auto Mill", "combat.autoMill")}
            ${sw("Auto Bed on Spawn", "combat.autoBed")}
            ${sw("Auto Scuba (River)", "combat.autoScuba")}
            ${sw("Equip Last Hat on Spawn", "combat.equipLastHat")}
          </div>
          <div class="th-row" style="margin-top:12px;" data-search="target priority">
            <span class="th-label">Target Priority</span>
            <select class="th-select" data-select="combat.targetPriority">
              <option value="nearest">Nearest Enemy</option>
              <option value="lowest-hp">Lowest HP</option>
              <option value="threat">Highest Threat (Berserker)</option>
            </select>
          </div>
          <div class="th-row" style="margin-top:8px;" data-search="placement speed cps">
            <span class="th-label">Placement Speed (CPS)</span>
            <div class="th-range-wrap">
              <input type="range" class="th-range" min="1" max="60" step="1" data-range="combat.placementCps">
              <span class="th-range-val" data-range-val="combat.placementCps"></span>
            </div>
          </div>
          <div class="th-row" style="margin-top:8px;" data-search="placement mode">
            <span class="th-label">Placement Mode</span>
            <select class="th-select" data-select="combat.placementMode">
              <option value="standard">Standard (Cursor)</option>
              <option value="double">Triple Spread (Fan)</option>
              <option value="enemy">Smart Enemy-Aimed</option>
            </select>
          </div>
        </div>
        <div class="th-section">
          <div class="th-section-title">Legit Mode</div>
          <div class="th-grid">
            ${sw("Enable Legit Mode", "combat.legitMode")}
            ${sw("Legit Auto Heal", "combat.legitAutoHeal")}
            ${sw("Place Assist (Humanized)", "combat.placeAssist")}
          </div>
        </div>
      </div>
    `;
  }

  private buildVisualsTab(): string {
    const sw = (label: string, path: string) =>
      `<div class="th-row" data-search="${label.toLowerCase()}"><span class="th-label">${label}</span><label class="th-switch"><input type="checkbox" data-setting="${path}"><span class="th-slider"></span></label></div>`;

    const themeOpts = Object.entries(THEMES)
      .map(([id, t]) => `<option value="${id}">${t.name}</option>`)
      .join("");

    return `
      <div class="th-page" data-page="visuals">
        <h2>Visuals</h2>
        <div class="th-page-sub">HUD panels (drag them while menu is open), Radar, Tracers, Themes, and Night Mode.</div>
        <div class="th-section">
          <div class="th-section-title">Theme &amp; HUD</div>
          <div class="th-grid">
            <div class="th-row" data-search="accent theme color">
              <span class="th-label">Accent Theme</span>
              <select class="th-select" data-select="visuals.theme">${themeOpts}</select>
            </div>
            ${sw("Menu Transparency", "visuals.menuTransparency")}
            ${sw("Status HUD", "visuals.statusHud")}
            ${sw("Active Module ArrayList", "visuals.arrayList")}
            ${sw("Target HUD", "visuals.targetHud")}
            ${sw("Corner Radar / Minimap", "visuals.radar")}
            ${sw("Visual Aim Line", "visuals.visualAim")}
            ${sw("Predictive Lead Dot", "visuals.leadIndicator")}
            ${sw("Custom Crosshair", "visuals.customCrosshair")}
          </div>
        </div>
        <div class="th-section">
          <div class="th-section-title">Tracers</div>
          <div class="th-grid">
            ${sw("Enemy Tracers", "visuals.enemyTracers")}
            <div class="th-row" data-search="enemy color"><span class="th-label">Enemy Color</span><input type="color" class="th-color" data-color="visuals.enemyColor"></div>
            ${sw("Teammate Tracers", "visuals.teammateTracers")}
            <div class="th-row" data-search="teammate color"><span class="th-label">Teammate Color</span><input type="color" class="th-color" data-color="visuals.teammateColor"></div>
            ${sw("Tracer Dist & HP Badges", "visuals.tracerInfo")}
            ${sw("Rainbow Mode", "visuals.rainbowTracers")}
          </div>
        </div>
        <div class="th-section">
          <div class="th-section-title">World &amp; Atmosphere</div>
          <div class="th-grid">
            ${sw("Spinning Spikes", "visuals.spinningSpikes")}
            <div class="th-row" data-search="spin speed">
              <span class="th-label">Spin Speed</span>
              <div class="th-range-wrap">
                <input type="range" class="th-range" min="0.5" max="8" step="0.5" data-range="visuals.spikeSpinSpeed">
                <span class="th-range-val" data-range-val="visuals.spikeSpinSpeed"></span>
              </div>
            </div>
            ${sw("Night Mode + Stars", "visuals.nightMode")}
            ${sw("Clean UI / Hide Ads", "visuals.cleanUi")}
          </div>
        </div>
      </div>
    `;
  }

  private buildMiscTab(): string {
    const sw = (label: string, path: string) =>
      `<div class="th-row" data-search="${label.toLowerCase()}"><span class="th-label">${label}</span><label class="th-switch"><input type="checkbox" data-setting="${path}"><span class="th-slider"></span></label></div>`;

    return `
      <div class="th-page" data-page="misc">
        <h2>Misc</h2>
        <div class="th-page-sub">Chat automation, chat commands (!preset, !theme, !debug, !help), clan helpers, and backup.</div>
        <div class="th-section">
          <div class="th-section-title">Chat</div>
          <div class="th-grid one-col">
            ${sw("Kill Chat ({KILL}, {NAME})", "misc.killChat")}
            <div class="th-row" data-search="kill message">
              <span class="th-label">Kill Message</span>
              <input type="text" class="th-input" maxlength="35" data-text="misc.killMessage">
            </div>
            ${sw("Auto Chat (Rotating)", "misc.autoChat")}
            <div class="th-row" data-search="auto chat 1">
              <span class="th-label">Auto Chat #1</span>
              <input type="text" class="th-input" maxlength="35" data-autochat="0">
            </div>
            <div class="th-row" data-search="auto chat 2">
              <span class="th-label">Auto Chat #2</span>
              <input type="text" class="th-input" maxlength="35" data-autochat="1">
            </div>
          </div>
        </div>
        <div class="th-section">
          <div class="th-section-title">Utility &amp; Safety</div>
          <div class="th-grid">
            ${sw("Auto Spawn", "misc.autoSpawn")}
            ${sw("Auto Accept Clan Requests", "misc.autoAcceptClan")}
            ${sw("PPS Kick Protection", "misc.ppsGuard")}
            ${sw("Toast Notifications", "misc.notifications")}
          </div>
        </div>
        <div class="th-section">
          <div class="th-section-title">Settings Profile</div>
          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            <button class="th-btn" id="th-export-btn">Export JSON</button>
            <button class="th-btn secondary" id="th-import-btn">Import JSON</button>
            <input type="file" id="th-import-file" accept=".json" style="display:none;">
            <button class="th-btn danger" id="th-reset-btn">Reset Defaults</button>
          </div>
        </div>
      </div>
    `;
  }

  private buildDebugTab(): string {
    const sw = (label: string, path: string) =>
      `<div class="th-row" data-search="${label.toLowerCase()}"><span class="th-label">${label}</span><label class="th-switch"><input type="checkbox" data-setting="${path}"><span class="th-slider"></span></label></div>`;

    return `
      <div class="th-page" data-page="debug">
        <h2>Debug &amp; Modder Tools</h2>
        <div class="th-page-sub">Live entity/weapon-bar inspector, WebSocket packet logger, canvas debug overlays, and window.Thalor API.</div>
        <div class="th-section">
          <div class="th-section-title">Debug Canvas Overlays (OverlayRenderer)</div>
          <div class="th-grid">
            ${sw("Enemy Hitboxes & HP Bars", "debug.showHitboxes")}
            ${sw("Range Rings (65 / 165 / 200)", "debug.showRangeRings")}
            ${sw("Entity ID & Velocity Labels", "debug.showEntityLabels")}
            ${sw("Enemy Velocity Vectors", "debug.showVelocityVectors")}
            ${sw("Capture Packet Log", "debug.logPackets")}
          </div>
        </div>
        <div class="th-section">
          <div class="th-section-title">Live State &amp; Weapon-Bar Inspector</div>
          <div class="th-dbg-grid">
            <div class="th-dbg-stat"><div class="th-dbg-stat-k">Player ID / Pos</div><div class="th-dbg-stat-v" id="th-dbg-pos">--</div></div>
            <div class="th-dbg-stat"><div class="th-dbg-stat-k">Active Weapon</div><div class="th-dbg-stat-v" id="th-dbg-wep">--</div></div>
            <div class="th-dbg-stat"><div class="th-dbg-stat-k">ItemBar (Pri / Sec)</div><div class="th-dbg-stat-v" id="th-dbg-bar">--</div></div>
            <div class="th-dbg-stat"><div class="th-dbg-stat-k">Entities / Enemies</div><div class="th-dbg-stat-v" id="th-dbg-ents">--</div></div>
            <div class="th-dbg-stat"><div class="th-dbg-stat-k">Nearest Enemy Vel</div><div class="th-dbg-stat-v" id="th-dbg-vel">--</div></div>
            <div class="th-dbg-stat"><div class="th-dbg-stat-k">DevTools Handle</div><div class="th-dbg-stat-v">window.Thalor</div></div>
          </div>
        </div>
        <div class="th-section">
          <div class="th-section-title" style="display:flex;justify-content:space-between;align-items:center;">
            <span>Live WebSocket Packet Logger</span>
            <div style="display:flex;gap:6px;">
              <button class="th-btn secondary" id="th-pkt-filter" style="height:24px;font-size:11px;">Filter: ALL</button>
              <button class="th-btn secondary" id="th-pkt-pause" style="height:24px;font-size:11px;">Pause</button>
              <button class="th-btn secondary" id="th-pkt-clear" style="height:24px;font-size:11px;">Clear</button>
              <button class="th-btn" id="th-selftest-btn" style="height:24px;font-size:11px;">Run Self-Test</button>
            </div>
          </div>
          <div class="th-pkt-log" id="th-pkt-log">Waiting for WebSocket traffic...</div>
        </div>
      </div>
    `;
  }

  private buildChangelogTab(): string {
    const blocks = CHANGELOG.map(
      (entry) => `
        <div class="th-section">
          <div class="th-section-title">v${escapeHtml(entry.version)} &mdash; ${escapeHtml(entry.date)}</div>
          <ul class="th-changelog-list">
            ${entry.changes.map((c) => `<li>${escapeHtml(c)}</li>`).join("")}
          </ul>
        </div>
      `,
    ).join("");

    return `
      <div class="th-page" data-page="changelog">
        <h2>Changelog</h2>
        <div class="th-page-sub">Release history for Thalor [Sploop.io].</div>
        ${blocks}
      </div>
    `;
  }

  private buildCreditsTab(): string {
    return `
      <div class="th-page" data-page="credits">
        <h2>Credits</h2>
        <div class="th-page-sub">Thalor for Sploop.io — Open-source MIT userscript powered by sploop.io-api.</div>
        <div class="th-section">
          <div class="th-section-title">Project</div>
          <div class="th-row"><span class="th-label">Mod Name</span><span class="th-label" style="color:var(--th-accent-hi);">Thalor [Sploop.io]</span></div>
          <div class="th-row"><span class="th-label">Version</span><span class="th-label">v${VERSION}</span></div>
          <div class="th-row"><span class="th-label">SDK</span><a href="https://github.com/watispro1/sploop.io-api" target="_blank" style="color:var(--th-accent-hi);font-size:12.5px;text-decoration:none;">watispro1/sploop.io-api</a></div>
          <div class="th-row"><span class="th-label">GitHub</span><a href="https://github.com/watispro1/Thalor-for-sploop.io" target="_blank" style="color:var(--th-accent-hi);font-size:12.5px;text-decoration:none;">watispro1/Thalor-for-sploop.io</a></div>
        </div>
        <div class="th-section">
          <div class="th-section-title">Inspirations &amp; Attribution</div>
          <div class="th-row"><span class="th-label">Dsync Client</span><span class="th-label" style="color:#9ca3af;">Murka007 (MIT)</span></div>
          <div class="th-row"><span class="th-label">Lovey Mod</span><span class="th-label" style="color:#9ca3af;">Ilyax, Bianos, Emre (MIT)</span></div>
        </div>
      </div>
    `;
  }

  private runSelfTest(): void {
    const [lo, hi] = encodeAngle16(Math.PI / 2);
    const decoded = (((hi << 8) | lo) / 65535) * Math.PI * 2 - Math.PI;
    const angleOk = Math.abs(decoded - Math.PI / 2) < 0.01;
    const shadowOk = Boolean(this.shadow && this.host?.shadowRoot);
    const results = [
      `Angle16 codec: ${angleOk ? "PASS" : "FAIL"}`,
      `Shadow DOM isolation: ${shadowOk ? "PASS" : "FAIL"}`,
      `ItemBar: pri=${this.state.itemBar.primary}, sec=${this.state.itemBar.secondary}`,
      `Tracked entities: ${this.state.entities.size}`,
    ];
    this.notify(angleOk && shadowOk ? "info" : "error", "Self-Test Complete", results.join(" | "), 4500);
  }

  private bindMenuEvents(): void {
    const root = this.menuRoot!;

    root.querySelector("#th-close-btn")?.addEventListener("click", () => this.toggleMenu());
    root.addEventListener("click", (e) => {
      if (e.target === root) this.toggleMenu();
    });

    root.querySelectorAll<HTMLButtonElement>(".th-nav-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        root.querySelectorAll(".th-nav-btn").forEach((b) => b.classList.remove("active"));
        root.querySelectorAll(".th-page").forEach((p) => p.classList.remove("active"));
        btn.classList.add("active");
        const page = root.querySelector(`.th-page[data-page="${btn.dataset.tab}"]`);
        page?.classList.add("active");
      });
    });

    const searchInput = root.querySelector<HTMLInputElement>("#th-search-input");
    searchInput?.addEventListener("input", () => {
      const q = searchInput.value.trim().toLowerCase();
      root.querySelectorAll<HTMLElement>(".th-row[data-search]").forEach((row) => {
        row.classList.toggle("hidden", Boolean(q && !row.dataset.search!.includes(q)));
      });
    });

    root.querySelectorAll<HTMLButtonElement>("button[data-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const preset = btn.dataset.preset as PresetName;
        applyPreset(this.getSettings(), preset);
        this.persistSettings();
        this.syncAllUi();
        this.notify("info", "Preset Applied", `Switched to ${btn.textContent} preset.`, 2200);
      });
    });

    root.querySelectorAll<HTMLButtonElement>(".th-keybtn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (this.rebindingButton) {
          this.rebindingButton.classList.remove("listening");
          this.rebindingButton.textContent = formatKey(this.getSettings().keybinds[this.rebindingButton.dataset.keybind!] || "");
        }
        this.rebindingButton = btn;
        btn.classList.add("listening");
        btn.textContent = "PRESS KEY...";
      });
    });

    root.querySelectorAll<HTMLInputElement>("input[data-setting]").forEach((input) => {
      input.addEventListener("change", () => {
        setByPath(this.getSettings(), input.dataset.setting!, input.checked);
        this.persistSettings();
        this.syncAllUi();
      });
    });

    root.querySelectorAll<HTMLSelectElement>("select[data-select]").forEach((sel) => {
      sel.addEventListener("change", () => {
        setByPath(this.getSettings(), sel.dataset.select!, sel.value);
        if (sel.dataset.select === "visuals.theme") this.applyTheme();
        this.persistSettings();
      });
    });

    root.querySelectorAll<HTMLInputElement>("input[data-range]").forEach((input) => {
      input.addEventListener("input", () => {
        const val = Number(input.value);
        setByPath(this.getSettings(), input.dataset.range!, val);
        const lbl = root.querySelector(`[data-range-val="${input.dataset.range}"]`);
        if (lbl) lbl.textContent = String(val);
        this.persistSettings();
      });
    });

    root.querySelectorAll<HTMLInputElement>("input[data-color]").forEach((input) => {
      input.addEventListener("input", () => {
        setByPath(this.getSettings(), input.dataset.color!, input.value);
        this.persistSettings();
      });
    });

    root.querySelectorAll<HTMLInputElement>("input[data-text]").forEach((input) => {
      input.addEventListener("input", () => {
        setByPath(this.getSettings(), input.dataset.text!, input.value);
        this.persistSettings();
      });
    });

    root.querySelectorAll<HTMLInputElement>("input[data-autochat]").forEach((input) => {
      input.addEventListener("input", () => {
        const idx = Number(input.dataset.autochat);
        this.getSettings().misc.autoChatMessages[idx] = input.value;
        this.persistSettings();
      });
    });

    // Debug tab buttons
    const filterBtn = root.querySelector<HTMLButtonElement>("#th-pkt-filter");
    filterBtn?.addEventListener("click", () => {
      const order: Array<"all" | "in" | "out"> = ["all", "in", "out"];
      this.packetFilter = order[(order.indexOf(this.packetFilter) + 1) % order.length]!;
      filterBtn.textContent = `Filter: ${this.packetFilter.toUpperCase()}`;
    });

    const pauseBtn = root.querySelector<HTMLButtonElement>("#th-pkt-pause");
    pauseBtn?.addEventListener("click", () => {
      this.state.packetLogPaused = !this.state.packetLogPaused;
      pauseBtn.textContent = this.state.packetLogPaused ? "Resume" : "Pause";
    });

    root.querySelector("#th-pkt-clear")?.addEventListener("click", () => {
      this.state.packetLog = [];
    });

    root.querySelector("#th-selftest-btn")?.addEventListener("click", () => this.runSelfTest());

    // Settings backup
    root.querySelector("#th-export-btn")?.addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(this.getSettings(), null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "thalor-settings.json";
      a.click();
      URL.revokeObjectURL(url);
      this.notify("info", "Exported", "Saved thalor-settings.json", 2200);
    });

    const fileInput = root.querySelector<HTMLInputElement>("#th-import-file");
    root.querySelector("#th-import-btn")?.addEventListener("click", () => fileInput?.click());
    fileInput?.addEventListener("change", (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const imported = JSON.parse(String(reader.result));
          const merged = deepMerge(
            cloneSettings(DEFAULT_SETTINGS) as unknown as Record<string, unknown>,
            imported,
          ) as unknown as ThalorSettings;
          this.replaceSettings(merged);
          this.persistSettings();
          this.applyTheme();
          this.syncAllUi();
          this.notify("info", "Imported", "Settings profile loaded!", 2500);
        } catch {
          this.notify("error", "Import Failed", "Invalid JSON settings file.", 3000);
        }
      };
      reader.readAsText(file);
      fileInput.value = "";
    });

    root.querySelector("#th-reset-btn")?.addEventListener("click", () => {
      this.replaceSettings(this.resetAllSettings());
      this.applyTheme();
      this.syncAllUi();
      this.notify("warning", "Settings Reset", "Restored all Thalor defaults.", 2500);
    });
  }

  syncAllUi(): void {
    if (!this.menuRoot) return;
    const root = this.menuRoot;
    const settings = this.getSettings();

    root.querySelector("#thalor-menu")?.classList.toggle("transparent", !!settings.visuals.menuTransparency);

    root.querySelectorAll<HTMLInputElement>("input[data-setting]").forEach((input) => {
      input.checked = Boolean(getByPath(settings, input.dataset.setting!));
    });
    root.querySelectorAll<HTMLSelectElement>("select[data-select]").forEach((sel) => {
      sel.value = String(getByPath(settings, sel.dataset.select!) ?? "");
    });
    root.querySelectorAll<HTMLInputElement>("input[data-range]").forEach((input) => {
      const val = getByPath(settings, input.dataset.range!);
      input.value = String(val ?? "");
      const lbl = root.querySelector(`[data-range-val="${input.dataset.range}"]`);
      if (lbl) lbl.textContent = String(val ?? "");
    });
    root.querySelectorAll<HTMLInputElement>("input[data-color]").forEach((input) => {
      input.value = String(getByPath(settings, input.dataset.color!) ?? "#ffffff");
    });
    root.querySelectorAll<HTMLInputElement>("input[data-text]").forEach((input) => {
      input.value = String(getByPath(settings, input.dataset.text!) ?? "");
    });
    root.querySelectorAll<HTMLInputElement>("input[data-autochat]").forEach((input) => {
      input.value = settings.misc.autoChatMessages[Number(input.dataset.autochat)] || "";
    });
    root.querySelectorAll<HTMLButtonElement>(".th-keybtn").forEach((btn) => {
      btn.textContent = formatKey(settings.keybinds[btn.dataset.keybind!] || "");
    });

    this.nightOverlay?.classList.toggle("active", !!settings.visuals.nightMode);
    if (this.statusHud) {
      this.statusHud.style.display = settings.visuals.statusHud ? "block" : "none";
    }
    const arrEl = this.$("#thalor-arraylist");
    const arrDiv = this.$("#th-arr-div");
    if (arrEl && arrDiv) {
      const showArr = settings.visuals.arrayList && !settings.combat.legitMode;
      arrEl.style.display = showArr ? "flex" : "none";
      arrDiv.style.display = showArr ? "block" : "none";
    }
  }

  private updateDynamicHud(): void {
    const settings = this.getSettings();
    const cps = pruneTimestamps(this.state.stats.cpsTimestamps);
    const pps = pruneTimestamps(this.state.stats.ppsTimestamps);

    const setText = (sel: string, txt: string) => {
      const el = this.$(sel);
      if (el) el.textContent = txt;
    };

    setText("#th-fps", `FPS: ${this.state.stats.fps}`);
    setText("#th-cps", `CPS: ${cps}`);
    setText("#th-pps", `PPS: ${pps}`);
    setText("#th-ping", `Ping: ${this.state.stats.ping}ms`);
    setText("#th-kills", `Kills: ${this.state.player.kills}`);
    setText("#th-hat-cur", `Hat: ${HAT_NAMES[this.state.player.currentHat] || "None"}`);

    const modeEl = this.$("#th-hud-mode");
    if (modeEl) {
      modeEl.textContent = settings.combat.legitMode ? "LEGIT" : "RAGE";
      modeEl.style.color = settings.combat.legitMode ? "#4ade80" : "var(--th-accent-hi)";
    }

    const prog = this.protocol.hatCooldownProgress();
    const cdBar = this.$("#th-hat-cd-bar");
    const cdTxt = this.$("#th-hat-cd-txt");
    if (cdBar && cdTxt) {
      cdBar.style.width = `${Math.round(prog * 100)}%`;
      cdTxt.textContent = prog >= 1 ? "READY" : `${((1 - prog) * (HAT_COOLDOWN_MS / 1000)).toFixed(1)}s`;
      cdTxt.style.color = prog >= 1 ? "#4ade80" : "#f59e0b";
    }

    const arrEl = this.$("#thalor-arraylist");
    if (arrEl && settings.visuals.arrayList && !settings.combat.legitMode) {
      const modules: Array<[string, boolean]> = [
        ["Auto Heal", settings.combat.autoHeal],
        ["Anti-Sync", settings.combat.antiSync],
        ["Auto Break Trap", settings.combat.autoBreakTrap],
        ["Auto Placer", settings.combat.autoPlacer],
        ["Auto Replacer", settings.combat.autoReplacer],
        ["Musket Sync", settings.combat.musketSync],
        ["Naginata Sync", settings.combat.naginataSync],
        ["Auto Mill", settings.combat.autoMill],
        ["Auto Scuba", settings.combat.autoScuba],
        ["Night Mode", settings.visuals.nightMode],
      ];
      arrEl.innerHTML =
        modules
          .filter(([, on]) => on)
          .map(([name]) => `<span class="th-mod-on">&bull; ${name}</span>`)
          .join("") || `<span class="th-mod-off">No active modules</span>`;
    }

    if (this.targetHud) {
      const enemy = this.state.nearestEnemy;
      const dist = enemy ? Math.hypot(enemy.x - this.state.player.x, enemy.y - this.state.player.y) : Infinity;
      if (settings.visuals.targetHud && this.state.player.alive && enemy && dist <= 420) {
        this.targetHud.classList.add("visible");
        const hp = Math.max(0, Math.min(100, Math.round(enemy.health || 0)));
        setText("#th-t-name", enemy.name || `Enemy #${enemy.id}`);
        const winning = this.state.player.health >= hp;
        const statusEl = this.$("#th-t-status");
        if (statusEl) {
          statusEl.textContent = winning ? "Winning" : "Losing";
          statusEl.style.color = winning ? "#4ade80" : "#ef4444";
        }
        const bar = this.$("#th-t-hp");
        if (bar) bar.style.width = `${hp}%`;
        setText("#th-t-dist", `Dist: ${Math.round(dist)}`);
        setText("#th-t-hat", `Hat: ${HAT_NAMES[enemy.hat] || "None"}`);
        setText("#th-t-hpval", `${hp} HP`);
      } else {
        this.targetHud.classList.remove("visible");
      }
    }

    // Update Debug Inspector when menu is open
    if (this.state.menuOpen) {
      setText("#th-dbg-pos", `#${this.state.player.id} (${Math.round(this.state.player.x)}, ${Math.round(this.state.player.y)})`);
      setText("#th-dbg-wep", `${WEAPON_NAMES[this.state.player.weapon] || this.state.player.weapon} (id=${this.state.player.weapon})`);
      const pName = WEAPON_NAMES[this.state.itemBar.primary] || String(this.state.itemBar.primary);
      const sName = this.state.itemBar.secondary === -1 ? "None" : WEAPON_NAMES[this.state.itemBar.secondary] || String(this.state.itemBar.secondary);
      setText("#th-dbg-bar", `${pName} / ${sName}`);
      setText("#th-dbg-ents", `${this.state.entities.size} total / ${this.state.enemiesList.length} enemies`);
      const ne = this.state.nearestEnemy;
      setText("#th-dbg-vel", ne ? `(${ne.vx.toFixed(1)}, ${ne.vy.toFixed(1)})` : "None");

      const logEl = this.$("#th-pkt-log");
      if (logEl) {
        const filtered =
          this.packetFilter === "all"
            ? this.state.packetLog
            : this.state.packetLog.filter((p) => p.direction === this.packetFilter);
        if (filtered.length > 0) {
          logEl.innerHTML = filtered
            .slice(-30)
            .reverse()
            .map(
              (p) =>
                `<div><span class="${p.direction === "in" ? "th-pkt-in" : "th-pkt-out"}">[${p.direction.toUpperCase()}]</span> op=${p.opcode} <b>${escapeHtml(p.name)}</b> (${p.size}B) <span style="color:#6b7280">${escapeHtml(p.hex)}</span></div>`,
            )
            .join("");
        }
      }
    }
  }

  private applyCleanUi(): void {
    if (!this.getSettings().visuals.cleanUi) return;
    setTimeout(() => {
      const clutterIds = [
        "da-left",
        "da-right",
        "lostworld-io_300x250_2",
        "lostworld-io_970x250",
        "game-bottom-content",
        "alsoTryImg",
        "cross-promo",
        "google_play",
        "policy",
      ];
      for (const id of clutterIds) {
        const el = document.getElementById(id);
        if (el) el.style.display = "none";
      }
    }, 600);
  }
}
