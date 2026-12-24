import type { SploopAPI } from "sploop.io-api";
import {
  CHANGELOG,
  HAT_COOLDOWN_MS,
  HAT_NAMES,
  THEMES,
  VERSION,
  WEAPON_NAMES,
} from "./constants.js";
import type { MultiboxManager } from "./multibox.js";
import {
  encodeAngle16,
  formatHexPreview,
  getBiomeName,
  isEnemyInAllyTrap,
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
  loadProfile,
  saveProfile,
  sanitizeSettings,
  type PresetName,
  type ThalorSettings,
} from "./settings.js";
import type { UpdateCheckResult } from "./updater.js";

function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export interface BugReportInput {
  title: string;
  category: string;
  description: string;
  includeDiagnostics: boolean;
  state: ThalorState;
  settings: ThalorSettings;
}

export function buildBugReportMarkdown(input: BugReportInput): string {
  const lines: string[] = [
    `### Category`,
    input.category || "Other",
    "",
    `### Description`,
    input.description.trim() || "_No description provided._",
  ];
  if (input.includeDiagnostics) {
    const s = input.settings.combat;
    const enabledCombat = Object.entries(s)
      .filter(([, v]) => v === true)
      .map(([k]) => k)
      .join(", ");
    const recentPackets = input.state.packetLog
      .slice(-15)
      .map((p) => `${p.direction.toUpperCase()} op=${p.opcode} (${p.name}) len=${p.size}`)
      .join("\n");
    lines.push(
      "",
      `### Diagnostics`,
      `- **Version:** Thalor v${VERSION}`,
      `- **Alive / HP:** ${input.state.player.alive} / ${Math.round(input.state.player.health)}`,
      `- **Weapons:** primary=${input.state.itemBar.primary}, secondary=${input.state.itemBar.secondary}, mainSlot=${input.state.mainWeapon}, hat=${input.state.player.hat}`,
      `- **Stats:** FPS=${input.state.stats.fps}, Ping=${input.state.stats.ping}ms, CPS=${input.state.stats.cps}, PPS=${input.state.stats.pps}`,
      `- **Trapped:** ${input.state.flags.breakingTrap} (trapId=${input.state.flags.trapId ?? "none"})`,
      `- **Enabled Combat Flags:** ${enabledCombat || "none"}`,
      `- **Browser:** ${typeof navigator !== "undefined" ? navigator.userAgent : "unknown"}`,
    );
    if (recentPackets) {
      lines.push("", "```text", recentPackets, "```");
    }
  }
  return lines.join("\n");
}

export function buildGitHubIssueUrl(input: BugReportInput): string {
  const cleanTitle = `[${input.category}] ${input.title.trim() || "Bug report"}`.slice(0, 120);
  const rawBody = buildBugReportMarkdown(input);
  const body = rawBody.length > 3500 ? `${rawBody.slice(0, 3500)}\n\n_(truncated)_` : rawBody;
  return `https://github.com/watispro1/Thalor-for-sploop.io/issues/new?title=${encodeURIComponent(cleanTitle)}&body=${encodeURIComponent(body)}`;
}

function getByPath(obj: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>(
    (acc, part) => (acc && typeof acc === "object" ? (acc as Record<string, unknown>)[part] : undefined),
    obj,
  );
}

function setByPath(obj: unknown, path: string, value: unknown): void {
  const parts = path.split(".");
  const last = parts.pop()!;
  const target = parts.reduce<Record<string, unknown>>(
    (acc, part) => acc[part] as Record<string, unknown>,
    obj as Record<string, unknown>,
  );
  target[last] = value;
}

const ICONS: Record<string, string> = {
  keybinds: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M8 13h8"/></svg>`,
  combat: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M14.5 17.5L3 6V3h3l11.5 11.5"/><path d="M13 19l6-6"/><path d="M16 16l4 4"/><path d="M19 21l2-2"/></svg>`,
  visuals: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>`,
  multibox: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="8" rx="1.5"/><rect x="8" y="13" width="8" height="8" rx="1.5"/></svg>`,
  misc: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg>`,
  debug: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>`,
  changelog: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>`,
  credits: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`,
};

interface CachedHudRefs {
  fps: HTMLElement | null;
  ping: HTMLElement | null;
  cps: HTMLElement | null;
  pps: HTMLElement | null;
  kills: HTMLElement | null;
  hatCur: HTMLElement | null;
  coords: HTMLElement | null;
  mode: HTMLElement | null;
  cdBar: HTMLElement | null;
  cdTxt: HTMLElement | null;
  arrList: HTMLElement | null;
  arrDiv: HTMLElement | null;
  tName: HTMLElement | null;
  tStatus: HTMLElement | null;
  tHp: HTMLElement | null;
  tDist: HTMLElement | null;
  tHat: HTMLElement | null;
  tHpVal: HTMLElement | null;
  ksW: HTMLElement | null;
  ksA: HTMLElement | null;
  ksS: HTMLElement | null;
  ksD: HTMLElement | null;
  ksLmb: HTMLElement | null;
  ksRmb: HTMLElement | null;
  headerKd: HTMLElement | null;
  headerWs: HTMLElement | null;
}

export class ThalorUI {
  private host: HTMLDivElement | null = null;
  private shadow: ShadowRoot | null = null;
  private notifContainer: HTMLDivElement | null = null;
  private menuRoot: HTMLDivElement | null = null;
  private statusHud: HTMLDivElement | null = null;
  private targetHud: HTMLDivElement | null = null;
  private keystrokesHud: HTMLDivElement | null = null;
  private nightOverlay: HTMLDivElement | null = null;
  private hudRefs: CachedHudRefs | null = null;
  private packetFilter: "all" | "in" | "out" = "all";
  private lastArrayKey = "";
  private lastPacketKey = "";
  private lastChatKey = "";
  private activeStars = 0;
  public rebindingButton: HTMLButtonElement | null = null;

  private readonly api: SploopAPI;
  private readonly state: ThalorState;
  private readonly getSettings: () => ThalorSettings;
  private readonly replaceSettings: (next: ThalorSettings) => void;
  private readonly persistSettings: () => void;
  private readonly resetAllSettings: () => ThalorSettings;
  private readonly protocol: SploopProtocolAdapter;
  private readonly multibox: MultiboxManager;
  private readonly onCheckUpdate: () => Promise<UpdateCheckResult>;

  constructor(opts: {
    api: SploopAPI;
    state: ThalorState;
    getSettings: () => ThalorSettings;
    replaceSettings: (next: ThalorSettings) => void;
    persistSettings: () => void;
    resetAllSettings: () => ThalorSettings;
    protocol: SploopProtocolAdapter;
    multibox: MultiboxManager;
    onCheckUpdate: () => Promise<UpdateCheckResult>;
  }) {
    this.api = opts.api;
    this.state = opts.state;
    this.getSettings = opts.getSettings;
    this.replaceSettings = opts.replaceSettings;
    this.persistSettings = opts.persistSettings;
    this.resetAllSettings = opts.resetAllSettings;
    this.protocol = opts.protocol;
    this.multibox = opts.multibox;
    this.onCheckUpdate = opts.onCheckUpdate;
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
    this.createKeystrokesHud();
    this.createMenu();
    this.cacheHudRefs();
    this.applyCleanUi();
    this.syncAllUi();

    setInterval(() => this.updateDynamicHud(), 140);
    setTimeout(() => {
      const key = formatKey(this.getSettings().keybinds.toggleMenu || "Escape");
      this.notify("info", `Thalor v${VERSION}`, `sploop.io-api v2 • Press ${key} for menu.`, 3400);
    }, 1100);
  }

  private $(sel: string): HTMLElement | null {
    return this.shadow ? (this.shadow.querySelector(sel) as HTMLElement | null) : null;
  }

  private cacheHudRefs(): void {
    this.hudRefs = {
      fps: this.$("#th-fps"),
      ping: this.$("#th-ping"),
      cps: this.$("#th-cps"),
      pps: this.$("#th-pps"),
      kills: this.$("#th-kills"),
      hatCur: this.$("#th-hat-cur"),
      coords: this.$("#th-coords"),
      mode: this.$("#th-hud-mode"),
      cdBar: this.$("#th-hat-cd-bar"),
      cdTxt: this.$("#th-hat-cd-txt"),
      arrList: this.$("#thalor-arraylist"),
      arrDiv: this.$("#th-arr-div"),
      tName: this.$("#th-t-name"),
      tStatus: this.$("#th-t-status"),
      tHp: this.$("#th-t-hp"),
      tDist: this.$("#th-t-dist"),
      tHat: this.$("#th-t-hat"),
      tHpVal: this.$("#th-t-hpval"),
      ksW: this.$("#th-ks-w"),
      ksA: this.$("#th-ks-a"),
      ksS: this.$("#th-ks-s"),
      ksD: this.$("#th-ks-d"),
      ksLmb: this.$("#th-ks-lmb"),
      ksRmb: this.$("#th-ks-rmb"),
      headerKd: this.$("#th-hdr-kd"),
      headerWs: this.$("#th-hdr-ws"),
    };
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
    this.api.theme.setCustomCrosshair("none", t.hi, 12);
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
      setTimeout(() => card.remove(), 240);
    }, duration);
  }

  showUpdateStatus(res: UpdateCheckResult): void {
    this.state.updateStatus = res;
    const banner = this.$("#th-update-banner");
    const bannerTxt = this.$("#th-update-banner-txt");
    const bannerLink = this.$("#th-update-banner-link") as HTMLAnchorElement | null;
    const miscTxt = this.$("#th-update-status-txt");

    if (res.updateAvailable && res.remoteVersion) {
      if (banner && bannerTxt && bannerLink) {
        banner.style.display = "flex";
        bannerTxt.textContent = `Update available: v${res.remoteVersion} (current v${res.currentVersion})`;
        bannerLink.href = res.downloadUrl;
      }
      if (miscTxt) {
        miscTxt.textContent = `v${res.remoteVersion} available!`;
        miscTxt.style.color = "#4ade80";
      }
      this.notify("info", `Update Available: v${res.remoteVersion}`, "Open Thalor menu and click Install Update.", 5000);
    } else if (res.error) {
      if (miscTxt) {
        miscTxt.textContent = `Check failed (${res.error})`;
        miscTxt.style.color = "#f59e0b";
      }
    } else {
      if (banner) banner.style.display = "none";
      if (miscTxt) {
        miscTxt.textContent = `Up to date (v${res.currentVersion})`;
        miscTxt.style.color = "#9ca3af";
      }
    }
  }

  toggleMenu(): void {
    if (!this.menuRoot) return;
    this.state.menuOpen = !this.state.menuOpen;
    this.menuRoot.classList.toggle("open", this.state.menuOpen);
    this.statusHud?.classList.toggle("draggable", this.state.menuOpen);
    this.targetHud?.classList.toggle("draggable", this.state.menuOpen);
  }

  openTab(tabName: string): void {
    if (!this.menuRoot) return;
    if (!this.state.menuOpen) this.toggleMenu();
    this.menuRoot.querySelectorAll<HTMLButtonElement>(".th-nav-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === tabName);
    });
    this.menuRoot.querySelectorAll<HTMLElement>(".th-page").forEach((p) => {
      p.classList.toggle("active", p.dataset.page === tabName);
    });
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
        --th-bg: #0c0c13;
        --th-panel: #12121d;
        --th-card: #181826;
        --th-card-hi: #1f1f31;
        --th-border: rgba(167, 139, 250, 0.30);
        --th-accent: #8b5cf6;
        --th-accent-hi: #c4b5fd;
        --th-text: #f3f4f6;
        --th-muted: #94a3b8;
        --th-danger: #ef4444;
        --th-success: #4ade80;
        --th-warn: #f59e0b;
        font-family: "Inter", "Segoe UI", system-ui, -apple-system, sans-serif;
        color: var(--th-text);
        -webkit-font-smoothing: antialiased;
      }
      *, *::before, *::after { box-sizing: border-box; font-family: inherit; }

      /* Redesigned Tactical-Glass Menu */
      #thalor-menu-backdrop {
        position: fixed; inset: 0; display: flex; align-items: center; justify-content: center;
        z-index: 99990; background: rgba(5, 6, 12, 0.62);
        opacity: 0; pointer-events: none; transition: opacity 0.16s ease; user-select: none;
      }
      #thalor-menu-backdrop.open { opacity: 1; pointer-events: auto; }

      #thalor-menu {
        width: 940px; max-width: 95vw; height: 630px; max-height: 90vh;
        background: linear-gradient(165deg, rgba(16, 16, 26, 0.98), rgba(10, 10, 16, 0.99));
        border: 1px solid var(--th-border); border-radius: 16px;
        box-shadow: 0 28px 80px rgba(0, 0, 0, 0.78), 0 0 0 1px rgba(255,255,255,0.04) inset;
        display: flex; flex-direction: column; overflow: hidden; color: var(--th-text);
        transform: scale(0.97) translateY(6px); transition: transform 0.16s ease;
      }
      #thalor-menu-backdrop.open #thalor-menu { transform: scale(1) translateY(0); }
      #thalor-menu.transparent { background: rgba(13, 13, 21, 0.76); backdrop-filter: blur(16px); }
      :host(.perf-mode) #thalor-menu.transparent,
      :host(.perf-mode) #thalor-status-hud,
      :host(.perf-mode) #thalor-target-hud { backdrop-filter: none !important; }

      .th-header {
        display: flex; align-items: center; gap: 12px; padding: 12px 18px;
        background: rgba(20, 20, 32, 0.92); border-bottom: 1px solid rgba(255,255,255,0.07); flex-shrink: 0;
      }
      .th-brand { display: flex; align-items: center; gap: 10px; }
      .th-logo {
        width: 28px; height: 28px; border-radius: 8px;
        background: linear-gradient(135deg, var(--th-accent), rgba(255,255,255,0.12));
        display: flex; align-items: center; justify-content: center; color: #fff;
        box-shadow: 0 0 16px var(--th-border);
      }
      .th-brand-name { font-size: 16px; font-weight: 900; letter-spacing: 1.4px; color: #fff; }
      .th-brand-pill {
        font-size: 10.5px; font-weight: 700; padding: 2px 8px; border-radius: 999px;
        background: rgba(255, 255, 255, 0.06); color: var(--th-accent-hi);
        border: 1px solid var(--th-border);
      }
      .th-hdr-stat {
        font-size: 11px; font-weight: 700; padding: 3px 10px; border-radius: 999px;
        background: rgba(255,255,255,0.04); color: var(--th-muted);
        border: 1px solid rgba(255,255,255,0.07); font-family: ui-monospace, monospace;
      }
      .th-beta-pill {
        font-size: 9px; font-weight: 800; padding: 1px 5px; border-radius: 999px;
        background: rgba(245, 158, 11, 0.18); color: #fcd34d; border: 1px solid rgba(245, 158, 11, 0.45);
      }
      #th-update-banner {
        display: none; align-items: center; justify-content: space-between; gap: 10px;
        padding: 8px 18px; background: rgba(74, 222, 128, 0.12); border-bottom: 1px solid rgba(74, 222, 128, 0.35);
        font-size: 12px; font-weight: 700; color: #bbf7d0; flex-shrink: 0;
      }
      .th-search-wrap {
        margin-left: auto; position: relative; display: flex; align-items: center;
      }
      .th-search {
        width: 230px; height: 32px; background: #0b0b12;
        border: 1px solid rgba(255,255,255,0.10); border-radius: 999px; color: #fff;
        padding: 0 14px; font-size: 12px; outline: none; transition: border-color 0.15s, width 0.15s;
      }
      .th-search::placeholder { color: #64748b; }
      .th-search:focus { border-color: var(--th-accent); width: 255px; }
      .th-close {
        width: 30px; height: 30px; display: flex; align-items: center; justify-content: center;
        background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.07);
        color: var(--th-muted); font-size: 18px; cursor: pointer; border-radius: 8px; padding: 0;
      }
      .th-close:hover { background: rgba(239,68,68,0.2); border-color: rgba(239,68,68,0.4); color: #fff; }

      .th-body { display: flex; flex: 1; min-height: 0; }
      .th-nav {
        width: 192px; flex-shrink: 0; background: var(--th-panel);
        border-right: 1px solid rgba(255,255,255,0.06); padding: 12px 10px;
        display: flex; flex-direction: column; gap: 3px;
      }
      .th-nav-btn {
        width: 100%; background: transparent; border: 1px solid transparent;
        color: var(--th-muted); font-size: 12.5px; font-weight: 700; text-align: left;
        padding: 9px 11px; border-radius: 9px; cursor: pointer; transition: 0.14s;
        display: flex; align-items: center; gap: 9px;
      }
      .th-nav-btn:hover { background: rgba(255,255,255,0.045); color: #fff; }
      .th-nav-btn.active {
        background: linear-gradient(90deg, rgba(255,255,255,0.09), rgba(255,255,255,0.03));
        color: #fff; border-color: var(--th-border);
        box-shadow: 0 0 12px rgba(0,0,0,0.25);
      }
      .th-nav-btn.active svg { color: var(--th-accent-hi); }
      .th-nav-btn .th-nav-right { margin-left: auto; }
      .th-nav-footer {
        margin-top: auto; padding-top: 10px; border-top: 1px solid rgba(255,255,255,0.07);
        display: flex; flex-direction: column; gap: 6px;
      }
      .th-quick-row { display: flex; gap: 6px; }
      .th-pill-toggle {
        flex: 1; height: 28px; border-radius: 7px; border: 1px solid rgba(255,255,255,0.08);
        background: #0e0e17; color: var(--th-muted); font-size: 11px; font-weight: 800;
        cursor: pointer; transition: 0.14s;
      }
      .th-pill-toggle.on { background: var(--th-accent); color: #fff; border-color: var(--th-accent-hi); }

      .th-content { flex: 1; overflow-y: auto; padding: 18px 22px; }
      .th-content::-webkit-scrollbar { width: 6px; }
      .th-content::-webkit-scrollbar-thumb { background: #2d2d44; border-radius: 6px; }

      .th-page { display: none; }
      .th-page.active, .th-page.search-match { display: block; }
      .th-page h2 { font-size: 18px; font-weight: 800; margin: 0 0 3px 0; color: #fff; display: flex; align-items: center; gap: 8px; }
      .th-page-sub { font-size: 12px; color: var(--th-muted); margin: 0 0 14px 0; line-height: 1.45; }

      .th-section {
        background: var(--th-card); border: 1px solid rgba(255,255,255,0.065);
        border-radius: 12px; padding: 14px 16px; margin-bottom: 12px;
        transition: border-color 0.15s;
      }
      .th-section:hover { border-color: rgba(255,255,255,0.11); }
      .th-section-title {
        font-size: 10.5px; font-weight: 800; text-transform: uppercase;
        letter-spacing: 0.9px; color: var(--th-accent-hi); margin-bottom: 11px;
        display: flex; align-items: center; justify-content: space-between;
      }
      .th-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px 22px; }
      .th-grid.one-col { grid-template-columns: 1fr; }

      .th-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 30px; }
      .th-row.hidden { display: none; }
      .th-label { font-size: 12.5px; font-weight: 600; color: #e2e8f0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

      .th-keybtn {
        min-width: 84px; height: 28px; padding: 0 10px; border-radius: 7px;
        border: 1px solid var(--th-border); background: #101019; color: var(--th-accent-hi);
        font-size: 11px; font-weight: 800; cursor: pointer; flex-shrink: 0; transition: 0.12s;
      }
      .th-keybtn:hover { border-color: var(--th-accent); background: #1d1a31; }
      .th-keybtn.listening { background: var(--th-accent); color: #fff; border-color: #fff; }

      .th-switch { position: relative; width: 38px; height: 20px; display: inline-block; flex-shrink: 0; }
      .th-switch input { opacity: 0; width: 0; height: 0; margin: 0; }
      .th-slider { position: absolute; inset: 0; background: #2c2c42; border-radius: 999px; cursor: pointer; transition: 0.15s; }
      .th-slider::before {
        content: ""; position: absolute; width: 14px; height: 14px; left: 3px; top: 3px;
        border-radius: 50%; background: #cbd5e1; transition: 0.15s;
      }
      .th-switch input:checked + .th-slider { background: var(--th-accent); }
      .th-switch input:checked + .th-slider::before { transform: translateX(18px); background: #fff; }

      .th-range-wrap { display: flex; align-items: center; gap: 8px; }
      .th-range { accent-color: var(--th-accent); cursor: pointer; width: 120px; margin: 0; }
      .th-range-val { font-size: 11.5px; font-weight: 700; color: var(--th-accent-hi); min-width: 34px; text-align: right; font-family: ui-monospace, monospace; }

      .th-input, .th-select {
        height: 30px; background: #101019; border: 1px solid rgba(255,255,255,0.12);
        border-radius: 7px; color: #fff; padding: 0 10px; font-size: 12px; outline: none;
      }
      .th-input { width: 205px; }
      .th-select { cursor: pointer; min-width: 158px; }
      .th-input:focus, .th-select:focus { border-color: var(--th-accent); }

      .th-color { width: 30px; height: 24px; padding: 0; border: 1px solid rgba(255,255,255,0.15); border-radius: 6px; background: transparent; cursor: pointer; }

      .th-btn {
        height: 30px; background: var(--th-accent); color: #fff; border: none;
        border-radius: 7px; padding: 0 13px; font-size: 12px; font-weight: 700; cursor: pointer;
        text-decoration: none; display: inline-flex; align-items: center; justify-content: center; transition: 0.12s;
      }
      .th-btn:hover { filter: brightness(1.12); }
      .th-btn.danger { background: var(--th-danger); }
      .th-btn.secondary { background: #26263a; color: #e2e8f0; border: 1px solid rgba(255,255,255,0.08); }
      .th-btn.success { background: #16a34a; color: #fff; }

      .th-changelog-list { margin: 0; padding-left: 18px; color: #cbd5e1; font-size: 12px; line-height: 1.6; }
      .th-changelog-list li { margin-bottom: 4px; }

      .th-beta-notice {
        background: rgba(245, 158, 11, 0.10); border: 1px solid rgba(245, 158, 11, 0.35);
        border-radius: 10px; padding: 10px 13px; font-size: 12px; color: #fde68a; margin-bottom: 12px; line-height: 1.45;
      }

      /* Bento Stat Cards */
      .th-dbg-grid {
        display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px;
      }
      .th-dbg-grid.four { grid-template-columns: repeat(4, minmax(0, 1fr)); }
      .th-dbg-stat { background: #101019; border: 1px solid rgba(255,255,255,0.06); border-radius: 8px; padding: 8px 10px; }
      .th-dbg-stat-k { font-size: 9.5px; color: var(--th-muted); text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 3px; }
      .th-dbg-stat-v { color: var(--th-accent-hi); font-weight: 800; word-break: break-all; font-size: 12.5px; }
      .th-pkt-log {
        height: 170px; overflow-y: auto; background: #0a0a12; border: 1px solid rgba(255,255,255,0.08);
        border-radius: 8px; padding: 8px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 11px; line-height: 1.5; color: #cbd5e1;
      }
      .th-pkt-in { color: #38bdf8; }
      .th-pkt-out { color: #f59e0b; }

      /* Status HUD */
      #thalor-status-hud {
        position: fixed; top: 14px; left: 14px; width: 216px;
        background: rgba(12, 12, 19, 0.84); backdrop-filter: blur(10px);
        border: 1px solid var(--th-border); border-radius: 11px; padding: 10px 12px;
        color: #f3f4f6; font-size: 12px; z-index: 99995; pointer-events: none;
        box-shadow: 0 10px 28px rgba(0, 0, 0, 0.48);
      }
      #thalor-status-hud.draggable, #thalor-target-hud.draggable {
        pointer-events: auto; cursor: grab; box-shadow: 0 0 0 2px var(--th-accent), 0 8px 24px rgba(0, 0, 0, 0.5);
      }
      .th-hud-title { font-weight: 900; font-size: 12.5px; letter-spacing: 0.8px; color: var(--th-accent-hi); margin-bottom: 7px; display: flex; justify-content: space-between; }
      .th-hud-metrics { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 10px; font-weight: 600; font-size: 11.5px; color: #d1d5db; }
      .th-hud-coords { margin-top: 6px; font-size: 11px; color: var(--th-muted); font-family: ui-monospace, monospace; font-weight: 600; }
      .th-hat-cd-wrap { margin-top: 7px; }
      .th-hat-cd-lbl { display: flex; justify-content: space-between; font-size: 10px; color: var(--th-muted); margin-bottom: 3px; font-weight: 700; }
      .th-hat-cd-bg { width: 100%; height: 5px; background: #262638; border-radius: 999px; overflow: hidden; }
      .th-hat-cd-fill { height: 100%; width: 100%; background: var(--th-accent); transition: width 0.08s linear; }
      .th-hud-divider { height: 1px; background: var(--th-border); margin: 8px 0; }
      #thalor-arraylist { display: flex; flex-direction: column; gap: 2px; font-size: 11.5px; font-weight: 700; }
      .th-mod-on { color: #4ade80; }
      .th-mod-off { color: #64748b; }

      /* Target HUD */
      #thalor-target-hud {
        position: fixed; top: 14px; left: 50%; transform: translateX(-50%); width: 274px;
        background: rgba(12, 12, 19, 0.86); backdrop-filter: blur(10px);
        border: 1px solid var(--th-border); border-radius: 11px; padding: 9px 13px;
        color: #fff; z-index: 99995; pointer-events: none; opacity: 0; transition: opacity 0.16s ease;
        box-shadow: 0 10px 28px rgba(0, 0, 0, 0.48);
      }
      #thalor-target-hud.visible, #thalor-target-hud.draggable { opacity: 1; }
      .th-target-top { display: flex; justify-content: space-between; align-items: center; font-size: 12.5px; font-weight: 800; margin-bottom: 6px; }
      .th-target-bar-bg { width: 100%; height: 8px; background: #262638; border-radius: 999px; overflow: hidden; margin-bottom: 6px; }
      .th-target-bar-fill { height: 100%; background: linear-gradient(90deg, #ef4444, #4ade80); width: 100%; transition: width 0.1s linear; }
      .th-target-meta { display: flex; justify-content: space-between; font-size: 11px; color: var(--th-muted); font-weight: 600; }

      /* Keystrokes HUD */
      #thalor-keystrokes {
        position: fixed; bottom: 18px; left: 210px; display: none; flex-direction: column; gap: 4px;
        z-index: 99994; pointer-events: none; user-select: none;
      }
      .th-ks-row { display: flex; gap: 4px; justify-content: center; }
      .th-ks-key {
        width: 36px; height: 32px; display: flex; align-items: center; justify-content: center;
        border-radius: 7px; background: rgba(12, 12, 19, 0.80); border: 1px solid var(--th-border);
        color: #d1d5db; font-size: 11.5px; font-weight: 800; transition: 0.07s;
      }
      .th-ks-key.wide { width: 56px; font-size: 10.5px; }
      .th-ks-key.active { background: var(--th-accent); color: #fff; border-color: #fff; }

      /* Toasts */
      #thalor-toast-container {
        position: fixed; bottom: 166px; right: 16px; display: flex; flex-direction: column;
        gap: 8px; z-index: 99999; pointer-events: none;
      }
      .thalor-toast {
        width: 268px; padding: 9px 13px; border-radius: 10px; background: rgba(16, 16, 26, 0.95);
        border: 1px solid rgba(255,255,255,0.08); border-left: 4px solid var(--th-accent);
        color: #fff; box-shadow: 0 12px 28px rgba(0,0,0,0.48);
        opacity: 0; transform: translateX(20px); transition: 0.2s ease;
      }
      .thalor-toast.show { opacity: 1; transform: translateX(0); }
      .thalor-toast-warning { border-left-color: var(--th-warn); }
      .thalor-toast-error { border-left-color: var(--th-danger); }
      .thalor-toast-title { font-size: 12.5px; font-weight: 800; margin-bottom: 2px; }
      .thalor-toast-desc { font-size: 11.5px; color: #cbd5e1; line-height: 1.35; }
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
      const v = this.getSettings().visuals;
      if (!v.nightMode || v.performanceMode || document.hidden || this.activeStars >= 14) return;
      this.activeStars++;
      const star = document.createElement("div");
      star.className = "thalor-star";
      star.style.left = `${Math.random() * 100}vw`;
      star.style.animationDuration = `${2.5 + Math.random() * 2.5}s`;
      document.body.appendChild(star);
      setTimeout(() => {
        star.remove();
        this.activeStars = Math.max(0, this.activeStars - 1);
      }, 5100);
    }, 360);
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
      <div class="th-hud-coords" id="th-coords">spawn to track coords</div>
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

  private createKeystrokesHud(): void {
    this.keystrokesHud = document.createElement("div");
    this.keystrokesHud.id = "thalor-keystrokes";
    this.keystrokesHud.innerHTML = `
      <div class="th-ks-row"><div class="th-ks-key" id="th-ks-w">W</div></div>
      <div class="th-ks-row">
        <div class="th-ks-key" id="th-ks-a">A</div>
        <div class="th-ks-key" id="th-ks-s">S</div>
        <div class="th-ks-key" id="th-ks-d">D</div>
      </div>
      <div class="th-ks-row">
        <div class="th-ks-key wide" id="th-ks-lmb">LMB</div>
        <div class="th-ks-key wide" id="th-ks-rmb">RMB</div>
      </div>
    `;
    this.shadow!.appendChild(this.keystrokesHud);
  }

  private createMenu(): void {
    const backdrop = document.createElement("div");
    backdrop.id = "thalor-menu-backdrop";
    backdrop.innerHTML = `
      <div id="thalor-menu">
        <div class="th-header">
          <div class="th-brand">
            <div class="th-logo">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4">
                <polygon points="12 2 21 7 21 17 12 22 3 17 3 7 12 2"/>
              </svg>
            </div>
            <span class="th-brand-name">THALOR</span>
            <span class="th-brand-pill">v${VERSION} &bull; api v2</span>
            <span class="th-hdr-stat" id="th-hdr-ws">WS: WAITING</span>
            <span class="th-hdr-stat" id="th-hdr-kd">K/D 0.0 &bull; Streak 0</span>
          </div>
          <div class="th-search-wrap">
            <input type="text" id="th-search-input" class="th-search" placeholder="Search all settings & keybinds...">
          </div>
          <button class="th-close" id="th-close-btn" title="Close">&times;</button>
        </div>
        <div id="th-update-banner">
          <span id="th-update-banner-txt">Update available!</span>
          <a id="th-update-banner-link" class="th-btn success" href="#" target="_blank" style="height:24px;font-size:11px;">Install Update</a>
        </div>
        <div class="th-body">
          <nav class="th-nav">
            <button class="th-nav-btn active" data-tab="keybinds">${ICONS.keybinds}<span>Keybinds</span></button>
            <button class="th-nav-btn" data-tab="combat">${ICONS.combat}<span>Combat</span></button>
            <button class="th-nav-btn" data-tab="visuals">${ICONS.visuals}<span>Visuals</span></button>
            <button class="th-nav-btn" data-tab="multibox">${ICONS.multibox}<span>Multibox</span><span class="th-beta-pill th-nav-right">BETA</span></button>
            <button class="th-nav-btn" data-tab="misc">${ICONS.misc}<span>Misc</span></button>
            <button class="th-nav-btn" data-tab="debug">${ICONS.debug}<span>Debug</span></button>
            <button class="th-nav-btn" data-tab="changelog">${ICONS.changelog}<span>Changelog</span></button>
            <button class="th-nav-btn" data-tab="bugs">${ICONS.debug}<span>Bug Report</span></button>
            <button class="th-nav-btn" data-tab="credits">${ICONS.credits}<span>Credits</span></button>
            <div class="th-nav-footer">
              <div class="th-quick-row">
                <button class="th-pill-toggle" id="th-quick-legit" title="Toggle Legit Mode">LEGIT</button>
                <button class="th-pill-toggle" id="th-quick-perf" title="Toggle Performance Mode">PERF</button>
              </div>
            </div>
          </nav>
          <div class="th-content">
            ${this.buildKeybindsTab()}
            ${this.buildCombatTab()}
            ${this.buildVisualsTab()}
            ${this.buildMultiboxTab()}
            ${this.buildMiscTab()}
            ${this.buildDebugTab()}
            ${this.buildChangelogTab()}
            ${this.buildBugReportTab()}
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
            ${keyRow("Spike Circle (360°)", "spikeCircle")}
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
            ${keyRow("Pumpkin Hat", "hatPumpkin")}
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
        <div class="th-page-sub">Session stats via sploop.io-api v2 StatsTracker, predictive syncs, hat automation, and presets.</div>
        <div class="th-section">
          <div class="th-section-title">
            <span>Session Stats (StatsTracker)</span>
            <button class="th-btn secondary" id="th-reset-stats-btn" style="height:22px;font-size:10.5px;">Reset Session</button>
          </div>
          <div class="th-dbg-grid four">
            <div class="th-dbg-stat"><div class="th-dbg-stat-k">Kills / Deaths</div><div class="th-dbg-stat-v" id="th-st-kd">0 / 0</div></div>
            <div class="th-dbg-stat"><div class="th-dbg-stat-k">K/D Ratio</div><div class="th-dbg-stat-v" id="th-st-ratio">0.00</div></div>
            <div class="th-dbg-stat"><div class="th-dbg-stat-k">Streak / Best</div><div class="th-dbg-stat-v" id="th-st-streak">0 / 0</div></div>
            <div class="th-dbg-stat"><div class="th-dbg-stat-k">All-Time Kills</div><div class="th-dbg-stat-v" id="th-st-alltime">0</div></div>
          </div>
        </div>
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
            <div class="th-row" data-search="heal mode lovey hybrid safe">
              <span class="th-label">Heal Mode</span>
              <select class="th-select" data-select="combat.healMode">
                <option value="hybrid">Hybrid (Lovey + Anti-Clown)</option>
                <option value="lovey">Lovey Fast (Max Speed)</option>
                <option value="high_ping">High-Ping (200ms @ >=80ms)</option>
                <option value="safe">Safe (Strict Anti-Shame)</option>
              </select>
            </div>
            ${sw("Anti-Clown Heal Guard", "combat.antiClownHeal")}
            ${sw("Anti-Sync / Anti-Insta", "combat.antiSync")}
            ${sw("Auto Break Trap", "combat.autoBreakTrap")}
            ${sw("Auto Break Spike First", "combat.autoBreakSpike")}
            ${sw("Trap After Break", "combat.trapAfterBreak")}
            <div class="th-row" data-search="auto break weapon primary secondary hammer">
              <span class="th-label">Auto Break Weapon</span>
              <select class="th-select" data-select="combat.autoBreakWeapon">
                <option value="auto">Auto (Hammer or Primary)</option>
                <option value="primary">Primary Only</option>
                <option value="secondary">Secondary</option>
              </select>
            </div>
            ${sw("Anti-Trap Defense Ring", "combat.antiTrapRing")}
            ${sw("Auto Placer", "combat.autoPlacer")}
            <div class="th-row" data-search="auto place style dsync lovey flank">
              <span class="th-label">Auto Place Style</span>
              <select class="th-select" data-select="combat.autoPlaceStyle">
                <option value="dsync_plus">Dsync+ (3-Spike Kill + Lead)</option>
                <option value="lovey_flank">Lovey v0.4 (±1.5 Spike / ±0.45 Trap)</option>
              </select>
            </div>
            ${sw("Auto Replacer", "combat.autoReplacer")}
            ${sw("Auto Break My Obj", "combat.autoBreakMyObj")}
            ${sw("Auto Turret", "combat.autoTurret")}
            ${sw("Anti-Fireball Platform", "combat.antiFireball")}
            ${sw("Anti-Boost Trap", "combat.antiBoost")}
            ${sw("Musket Sync", "combat.musketSync")}
            ${sw("Double Musket Sync (<=70 HP)", "combat.doubleMusketSync")}
            ${sw("Naginata Sync", "combat.naginataSync")}
            ${sw("Aimbot (Auto Aim)", "combat.aimbot")}
            ${sw("Predictive Velocity Aim", "combat.predictiveAim")}
            ${sw("Auto Mill", "combat.autoMill")}
            ${sw("Auto Bed on Spawn", "combat.autoBed")}
            ${sw("Auto Scuba (River)", "combat.autoScuba")}
            ${sw("Auto Immunity (PvP)", "combat.autoImmunity")}
            ${sw("Auto Jungle (Low HP)", "combat.autoJungle")}
            ${sw("Auto Boost Chase", "combat.autoBoostChase")}
            ${sw("Bullspam / Hitspam (No Hat Swap)", "combat.bullspam")}
            <div class="th-row" data-search="bullspam hitspam trigger space left click">
              <span class="th-label">Bullspam Trigger</span>
              <select class="th-select" data-select="combat.bullspamTrigger">
                <option value="space">Hold Space</option>
                <option value="lmb">Hold Left Click</option>
                <option value="both">Both (Space + LMB)</option>
              </select>
            </div>
            ${sw("Equip Last Hat on Spawn", "combat.equipLastHat")}
          </div>
          <div class="th-row" style="margin-top:12px;" data-search="auto heal delay clown speed">
            <span class="th-label">AutoHeal Delay (ms)</span>
            <div class="th-range-wrap">
              <input type="range" class="th-range" min="95" max="260" step="5" data-range="combat.autoHealDelay">
              <span class="th-range-val" data-range-val="combat.autoHealDelay"></span>
            </div>
          </div>
          <div class="th-row" style="margin-top:8px;" data-search="target priority">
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
        <div class="th-page-sub">HUD panels (drag while menu is open), Performance Mode, Keystrokes, Zoom, Radar, and 7 Themes.</div>
        <div class="th-section">
          <div class="th-section-title">Theme, Performance &amp; HUD</div>
          <div class="th-grid">
            <div class="th-row" data-search="accent theme color">
              <span class="th-label">Accent Theme</span>
              <select class="th-select" data-select="visuals.theme">${themeOpts}</select>
            </div>
            ${sw("Performance Mode (Low CPU)", "visuals.performanceMode")}
            ${sw("Menu Transparency", "visuals.menuTransparency")}
            ${sw("Status HUD", "visuals.statusHud")}
            ${sw("Active Module ArrayList", "visuals.arrayList")}
            ${sw("Coordinates & Biome", "visuals.coordsHud")}
            ${sw("Target HUD", "visuals.targetHud")}
            ${sw("Keystrokes HUD (WASD)", "visuals.keystrokesHud")}
            ${sw("Damage Vignette Flash", "visuals.damageVignette")}
            ${sw("Visual Aim Line", "visuals.visualAim")}
            ${sw("Predictive Lead Dot", "visuals.leadIndicator")}
            ${sw("Custom Crosshair", "visuals.customCrosshair")}
          </div>
          <div style="margin-top:10px;">
            <button class="th-btn secondary" id="th-reset-hud-btn">Reset HUD Positions</button>
          </div>
        </div>
        <div class="th-section">
          <div class="th-section-title">Camera &amp; Radar</div>
          <div class="th-grid">
            ${sw("Smooth Wheel Zoom", "visuals.smoothZoom")}
            ${sw("Reverse Zoom Direction", "visuals.reverseZoom")}
            ${sw("Corner Radar / Minimap", "visuals.radar")}
            <div class="th-row" data-search="radar size">
              <span class="th-label">Radar Size (px)</span>
              <div class="th-range-wrap">
                <input type="range" class="th-range" min="96" max="200" step="4" data-range="visuals.radarSize">
                <span class="th-range-val" data-range-val="visuals.radarSize"></span>
              </div>
            </div>
            <div class="th-row" data-search="radar range">
              <span class="th-label">Radar Range</span>
              <div class="th-range-wrap">
                <input type="range" class="th-range" min="500" max="2400" step="100" data-range="visuals.radarRange">
                <span class="th-range-val" data-range-val="visuals.radarRange"></span>
              </div>
            </div>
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
            ${sw("Winter Snow (Canvas)", "visuals.winterSnow")}
            ${sw("Kill Border Effect", "visuals.killEffect")}
            ${sw("Clean UI / Hide Ads", "visuals.cleanUi")}
          </div>
        </div>
      </div>
    `;
  }

  private buildMultiboxTab(): string {
    const sw = (label: string, path: string) =>
      `<div class="th-row" data-search="multibox ${label.toLowerCase()}"><span class="th-label">${label}</span><label class="th-switch"><input type="checkbox" data-setting="${path}"><span class="th-slider"></span></label></div>`;

    return `
      <div class="th-page" data-page="multibox">
        <h2>Multibox <span class="th-beta-pill" style="font-size:11px;">BETA</span></h2>
        <div class="th-page-sub">Synchronize multiple Sploop.io browser tabs locally via BroadcastChannel (no external server required).</div>
        <div class="th-beta-notice">
          <b>BETA Notice:</b> Open 2+ Sploop.io tabs in the same browser profile, join the same server, set one tab to <b>Master</b> and the others to <b>Slave</b> on the same channel name.
        </div>
        <div class="th-section">
          <div class="th-section-title">Live Multibox Status</div>
          <div class="th-dbg-grid" style="margin-bottom:10px;">
            <div class="th-dbg-stat"><div class="th-dbg-stat-k">This Tab ID</div><div class="th-dbg-stat-v">${escapeHtml(this.multibox.tabId)}</div></div>
            <div class="th-dbg-stat"><div class="th-dbg-stat-k">Active Role</div><div class="th-dbg-stat-v" id="th-mb-role">OFF</div></div>
            <div class="th-dbg-stat"><div class="th-dbg-stat-k">Connected Peers</div><div class="th-dbg-stat-v" id="th-mb-peers">0</div></div>
          </div>
          <button class="th-btn secondary" id="th-mb-ping-btn">Send Test Sync Ping</button>
        </div>
        <div class="th-section">
          <div class="th-section-title">Connection &amp; Role</div>
          <div class="th-grid">
            ${sw("Enable Multibox (BETA)", "multibox.enabled")}
            <div class="th-row" data-search="multibox role">
              <span class="th-label">Tab Role</span>
              <select class="th-select" data-select="multibox.role">
                <option value="master">Master (Controller)</option>
                <option value="slave">Slave (Follower)</option>
              </select>
            </div>
            <div class="th-row" data-search="multibox channel">
              <span class="th-label">Channel Name</span>
              <input type="text" class="th-input" style="width:155px;" maxlength="24" data-text="multibox.channel">
            </div>
            <div class="th-row" data-search="multibox follow distance">
              <span class="th-label">Follow Distance</span>
              <div class="th-range-wrap">
                <input type="range" class="th-range" min="40" max="350" step="10" data-range="multibox.followDistance">
                <span class="th-range-val" data-range-val="multibox.followDistance"></span>
              </div>
            </div>
          </div>
        </div>
        <div class="th-section">
          <div class="th-section-title">Sync Modules</div>
          <div class="th-grid">
            ${sw("Follow Master Position", "multibox.followMaster")}
            ${sw("Sync Raw Movement", "multibox.syncMove")}
            ${sw("Sync Aim & Attack", "multibox.syncAttack")}
            ${sw("Sync Place & Heal", "multibox.syncPlace")}
            ${sw("Sync Hats", "multibox.syncHats")}
            ${sw("Sync Chat", "multibox.syncChat")}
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
        <div class="th-page-sub">Auto Updater, Auto Upgrade Path, lowercase // commands, and settings backup.</div>
        <div class="th-section">
          <div class="th-section-title">Auto Updater</div>
          <div class="th-grid">
            ${sw("Auto Check Updates on Start", "misc.autoCheckUpdates")}
            <div class="th-row">
              <span class="th-label" id="th-update-status-txt" style="color:var(--th-muted);">Current: v${VERSION}</span>
              <button class="th-btn" id="th-check-update-btn">Check Now</button>
            </div>
          </div>
        </div>
        <div class="th-section">
          <div class="th-section-title">Automation &amp; Privacy</div>
          <div class="th-grid">
            <div class="th-row" data-search="auto upgrade path">
              <span class="th-label">Auto Upgrade Path</span>
              <select class="th-select" data-select="misc.autoUpgradePath">
                <option value="none">Disabled</option>
                <option value="katana_musket">Katana + Musket</option>
                <option value="katana_hammer">Katana + Hammer</option>
                <option value="naginata_musket">Naginata + Musket</option>
                <option value="stick_shield">Stick + Shield</option>
              </select>
            </div>
            ${sw("Auto Spawn", "misc.autoSpawn")}
            <div class="th-row" data-search="auto spawn delay">
              <span class="th-label">Auto Spawn Delay (ms)</span>
              <div class="th-range-wrap">
                <input type="range" class="th-range" min="100" max="2000" step="50" data-range="misc.autoSpawnDelay">
                <span class="th-range-val" data-range-val="misc.autoSpawnDelay"></span>
              </div>
            </div>
            ${sw("Auto Accept Clan Requests", "misc.autoAcceptClan")}
            ${sw("Anti-AFK Nudge", "misc.antiAfk")}
            ${sw("Streamer / Privacy Mode", "misc.streamerMode")}
            ${sw("Hide Game Chat Box", "misc.hideGameChat")}
            ${sw("PPS Kick Protection", "misc.ppsGuard")}
            ${sw("Toast Notifications", "misc.notifications")}
          </div>
        </div>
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
          <div style="display:flex;justify-content:space-between;align-items:center;margin:12px 0 6px;">
            <span class="th-label" style="font-weight:700;">Live Chat Log</span>
            <div style="display:flex;gap:6px;">
              <button class="th-btn secondary" id="th-chat-copy" style="height:24px;font-size:11px;">Copy Log</button>
              <button class="th-btn secondary" id="th-chat-clear" style="height:24px;font-size:11px;">Clear</button>
            </div>
          </div>
          <div class="th-pkt-log" id="th-chat-log" style="max-height:140px;">No chat messages yet...</div>
        </div>
        <div class="th-section">
          <div class="th-section-title">Settings Profile</div>
          <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
            <button class="th-btn" id="th-export-btn">Export JSON</button>
            <button class="th-btn secondary" id="th-import-btn">Import JSON</button>
            <input type="file" id="th-import-file" accept=".json" style="display:none;">
            <button class="th-btn danger" id="th-reset-btn">Reset Defaults</button>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="th-btn secondary" data-prof-save="1" style="height:28px;font-size:11px;">Save Slot 1</button>
            <button class="th-btn secondary" data-prof-load="1" style="height:28px;font-size:11px;">Load Slot 1</button>
            <button class="th-btn secondary" data-prof-save="2" style="height:28px;font-size:11px;">Save Slot 2</button>
            <button class="th-btn secondary" data-prof-load="2" style="height:28px;font-size:11px;">Load Slot 2</button>
            <button class="th-btn secondary" data-prof-save="3" style="height:28px;font-size:11px;">Save Slot 3</button>
            <button class="th-btn secondary" data-prof-load="3" style="height:28px;font-size:11px;">Load Slot 3</button>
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
        <div class="th-page-sub">Powered by sploop.io-api v2 PacketDebugger &amp; OverlayRenderer. Console handle: window.Thalor</div>
        <div class="th-section">
          <div class="th-section-title">Debug Canvas Overlays</div>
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
            <div class="th-dbg-stat"><div class="th-dbg-stat-k">PacketDebugger I/O</div><div class="th-dbg-stat-v" id="th-dbg-pkts">0 / 0</div></div>
          </div>
        </div>
        <div class="th-section">
          <div class="th-section-title">
            <span>Live WebSocket Packet Logger</span>
            <div style="display:flex;gap:6px;">
              <button class="th-btn secondary" id="th-pkt-filter" style="height:24px;font-size:11px;">Filter: ALL</button>
              <button class="th-btn secondary" id="th-pkt-pause" style="height:24px;font-size:11px;">Pause</button>
              <button class="th-btn secondary" id="th-pkt-clear" style="height:24px;font-size:11px;">Clear</button>
              <button class="th-btn secondary" id="th-pkt-export" style="height:24px;font-size:11px;">Export Dump</button>
              <button class="th-btn" id="th-selftest-btn" style="height:24px;font-size:11px;">Self-Test</button>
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

  private buildBugReportTab(): string {
    return `
      <div class="th-page" data-page="bugs">
        <h2>Bug Report</h2>
        <div class="th-page-sub">Report a bug on GitHub with optional diagnostic info (no tokens or private chat included).</div>
        <div class="th-section">
          <div class="th-section-title">Report Details</div>
          <div class="th-grid one-col">
            <div class="th-row" data-search="bug report title">
              <span class="th-label">Short Title</span>
              <input type="text" class="th-input" id="th-bug-title" maxlength="100" placeholder="e.g. AutoBreak shot an arrow in trap">
            </div>
            <div class="th-row" data-search="bug report category">
              <span class="th-label">Category</span>
              <select class="th-select" id="th-bug-category">
                <option value="Combat / Trap">Combat / Trap</option>
                <option value="AutoHeal / Shame">AutoHeal / Shame</option>
                <option value="Weapons / Keybinds">Weapons / Keybinds</option>
                <option value="Visuals / UI">Visuals / UI</option>
                <option value="Performance">Performance</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div style="display:flex;flex-direction:column;gap:6px;padding:6px 0;">
              <span class="th-label">What happened &amp; steps to reproduce</span>
              <textarea id="th-bug-desc" rows="5" placeholder="Describe what happened, what you were holding, and what you expected..." style="width:100%;box-sizing:border-box;background:rgba(255,255,255,0.04);color:var(--th-text);border:1px solid var(--th-border);border-radius:8px;padding:10px;font-family:inherit;font-size:12.5px;resize:vertical;"></textarea>
            </div>
            <div class="th-row" data-search="attach diagnostics">
              <span class="th-label">Attach Diagnostic Snapshot (version, flags, weapons, last 15 packet headers)</span>
              <label class="th-switch"><input type="checkbox" id="th-bug-diag" checked><span class="th-slider"></span></label>
            </div>
          </div>
          <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:12px;">
            <button class="th-btn" id="th-bug-github-btn">Open GitHub Issue</button>
            <button class="th-btn secondary" id="th-bug-copy-btn">Copy Markdown Report</button>
          </div>
        </div>
      </div>
    `;
  }

  private buildCreditsTab(): string {
    return `
      <div class="th-page" data-page="credits">
        <h2>Credits</h2>
        <div class="th-page-sub">Thalor for Sploop.io — Open-source MIT userscript powered by sploop.io-api v2.</div>
        <div class="th-section">
          <div class="th-section-title">Project</div>
          <div class="th-row"><span class="th-label">Mod Name</span><span class="th-label" style="color:var(--th-accent-hi);">Thalor [Sploop.io]</span></div>
          <div class="th-row"><span class="th-label">Version</span><span class="th-label">v${VERSION}</span></div>
          <div class="th-row"><span class="th-label">SDK</span><a href="https://github.com/watispro1/sploop.io-api" target="_blank" style="color:var(--th-accent-hi);font-size:12.5px;text-decoration:none;">watispro1/sploop.io-api (v2.0.0)</a></div>
          <div class="th-row"><span class="th-label">GitHub</span><a href="https://github.com/watispro1/Thalor-for-sploop.io" target="_blank" style="color:var(--th-accent-hi);font-size:12.5px;text-decoration:none;">watispro1/Thalor-for-sploop.io</a></div>
        </div>
        <div class="th-section">
          <div class="th-section-title">Inspirations &amp; Attribution</div>
          <div class="th-row"><span class="th-label">Dsync Client</span><span class="th-label" style="color:#94a3b8;">Murka007 (MIT)</span></div>
          <div class="th-row"><span class="th-label">Lovey Mod</span><span class="th-label" style="color:#94a3b8;">Ilyax, Bianos, Emre (MIT)</span></div>
        </div>
      </div>
    `;
  }

  private runSelfTest(): void {
    const [lo, hi] = encodeAngle16(Math.PI / 2);
    const decoded = (((hi << 8) | lo) / 65535) * Math.PI * 2 - Math.PI;
    const angleOk = Math.abs(decoded - Math.PI / 2) < 0.01;
    const shadowOk = Boolean(this.shadow && this.host?.shadowRoot);
    const apiV2Ok = Boolean(this.api.stats && this.api.debugger && this.api.theme);
    const results = [
      `Angle16: ${angleOk ? "PASS" : "FAIL"}`,
      `ShadowDOM: ${shadowOk ? "PASS" : "FAIL"}`,
      `WS: ${this.protocol.isConnected() ? "CONNECTED" : "WAITING"}`,
      `ItemBar: ${this.state.itemBar.primary}/${this.state.itemBar.secondary}`,
    ];
    this.notify(angleOk && shadowOk && apiV2Ok ? "info" : "error", "Self-Test Complete", results.join(" | "), 4500);
  }

  private bindMenuEvents(): void {
    const root = this.menuRoot!;

    root.querySelector("#th-close-btn")?.addEventListener("click", () => this.toggleMenu());
    root.addEventListener("click", (e) => {
      if (e.target === root) this.toggleMenu();
    });

    root.querySelectorAll<HTMLButtonElement>(".th-nav-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const searchEl = root.querySelector<HTMLInputElement>("#th-search-input");
        if (searchEl && searchEl.value) {
          searchEl.value = "";
          root.querySelectorAll(".th-row[data-search]").forEach((r) => r.classList.remove("hidden"));
          root.querySelectorAll(".th-page").forEach((p) => p.classList.remove("search-match"));
        }
        root.querySelectorAll(".th-nav-btn").forEach((b) => b.classList.remove("active"));
        root.querySelectorAll(".th-page").forEach((p) => p.classList.remove("active"));
        btn.classList.add("active");
        const page = root.querySelector(`.th-page[data-page="${btn.dataset.tab}"]`);
        page?.classList.add("active");
      });
    });

    // Global cross-tab search
    const searchInput = root.querySelector<HTMLInputElement>("#th-search-input");
    searchInput?.addEventListener("input", () => {
      const q = searchInput.value.trim().toLowerCase();
      if (!q) {
        root.querySelectorAll(".th-row[data-search]").forEach((row) => row.classList.remove("hidden"));
        root.querySelectorAll(".th-page").forEach((p) => p.classList.remove("search-match"));
        return;
      }
      root.querySelectorAll<HTMLElement>(".th-page").forEach((page) => {
        let hasMatch = false;
        page.querySelectorAll<HTMLElement>(".th-row[data-search]").forEach((row) => {
          const match = row.dataset.search!.includes(q);
          row.classList.toggle("hidden", !match);
          if (match) hasMatch = true;
        });
        page.classList.toggle("search-match", hasMatch);
      });
    });

    // Sidebar quick toggles
    root.querySelector("#th-quick-legit")?.addEventListener("click", () => {
      const s = this.getSettings();
      s.combat.legitMode = !s.combat.legitMode;
      this.persistSettings();
      this.syncAllUi();
    });
    root.querySelector("#th-quick-perf")?.addEventListener("click", () => {
      const s = this.getSettings();
      s.visuals.performanceMode = !s.visuals.performanceMode;
      this.persistSettings();
      this.syncAllUi();
    });

    root.querySelector("#th-reset-stats-btn")?.addEventListener("click", () => {
      this.api.stats.resetSession();
      this.notify("info", "Session Stats", "Reset session kills, deaths, and streaks.", 2000);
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
        const path = input.dataset.setting!;
        setByPath(this.getSettings(), path, input.checked);
        this.persistSettings();
        if (path.startsWith("multibox.")) this.multibox.syncChannel();
        if (path === "debug.logPackets") {
          if (input.checked) this.api.debugger.start();
          else this.api.debugger.stop();
        }
        this.syncAllUi();
      });
    });

    root.querySelectorAll<HTMLSelectElement>("select[data-select]").forEach((sel) => {
      sel.addEventListener("change", () => {
        setByPath(this.getSettings(), sel.dataset.select!, sel.value);
        if (sel.dataset.select === "visuals.theme") this.applyTheme();
        if (sel.dataset.select!.startsWith("multibox.")) this.multibox.syncChannel();
        this.persistSettings();
      });
    });

    root.querySelectorAll<HTMLInputElement>("input[data-range]").forEach((input) => {
      input.addEventListener("input", () => {
        const val = Number(input.value);
        const path = input.dataset.range!;
        setByPath(this.getSettings(), path, val);
        const lbl = root.querySelector(`[data-range-val="${path}"]`);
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
        if (input.dataset.text === "multibox.channel") this.multibox.syncChannel();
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

    root.querySelectorAll<HTMLButtonElement>("button[data-prof-save]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const slot = Number(btn.dataset.profSave) as 1 | 2 | 3;
        saveProfile(this.api.storage, slot, this.getSettings());
        this.notify("info", "Profile Saved", `Saved current config to Slot ${slot}.`, 2000);
      });
    });
    root.querySelectorAll<HTMLButtonElement>("button[data-prof-load]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const slot = Number(btn.dataset.profLoad) as 1 | 2 | 3;
        const loaded = loadProfile(this.api.storage, slot);
        if (!loaded) {
          this.notify("warning", "Profile Empty", `No config saved in Slot ${slot} yet.`, 2000);
          return;
        }
        this.replaceSettings(loaded);
        this.notify("info", "Profile Loaded", `Loaded config from Slot ${slot}.`, 2000);
      });
    });

    root.querySelector("#th-reset-hud-btn")?.addEventListener("click", () => {
      const s = this.getSettings();
      s.visuals.hudPos = { x: 14, y: 14 };
      s.visuals.targetPos = { x: null, y: null };
      if (this.statusHud) {
        this.statusHud.style.left = "14px";
        this.statusHud.style.top = "14px";
      }
      if (this.targetHud) {
        this.targetHud.style.left = "50%";
        this.targetHud.style.top = "14px";
        this.targetHud.style.transform = "translateX(-50%)";
      }
      this.persistSettings();
      this.notify("info", "HUD Reset", "Restored default HUD positions.", 2000);
    });

    root.querySelector("#th-mb-ping-btn")?.addEventListener("click", () => this.multibox.sendTestPing());

    root.querySelector("#th-check-update-btn")?.addEventListener("click", async () => {
      const txt = this.$("#th-update-status-txt");
      if (txt) txt.textContent = "Checking GitHub...";
      const res = await this.onCheckUpdate();
      this.showUpdateStatus(res);
    });

    const filterBtn = root.querySelector<HTMLButtonElement>("#th-pkt-filter");
    filterBtn?.addEventListener("click", () => {
      const order: Array<"all" | "in" | "out"> = ["all", "in", "out"];
      this.packetFilter = order[(order.indexOf(this.packetFilter) + 1) % order.length]!;
      filterBtn.textContent = `Filter: ${this.packetFilter.toUpperCase()}`;
      this.lastPacketKey = "";
    });

    const pauseBtn = root.querySelector<HTMLButtonElement>("#th-pkt-pause");
    pauseBtn?.addEventListener("click", () => {
      this.state.packetLogPaused = !this.state.packetLogPaused;
      pauseBtn.textContent = this.state.packetLogPaused ? "Resume" : "Pause";
    });

    root.querySelector("#th-pkt-clear")?.addEventListener("click", () => {
      this.state.packetLog = [];
      this.api.debugger.clear();
      this.lastPacketKey = "";
      const logEl = this.$("#th-pkt-log");
      if (logEl) logEl.textContent = "Log cleared.";
    });

    root.querySelector("#th-chat-clear")?.addEventListener("click", () => {
      this.state.chatLog = [];
      this.lastChatKey = "";
      const chatEl = this.$("#th-chat-log");
      if (chatEl) chatEl.textContent = "Chat log cleared.";
    });

    root.querySelector("#th-chat-copy")?.addEventListener("click", async () => {
      if (this.state.chatLog.length === 0) {
        this.notify("warning", "Chat Log", "No messages to copy yet.", 1800);
        return;
      }
      const lines = this.state.chatLog
        .map((m) => `[${new Date(m.time).toLocaleTimeString()}] ${m.senderName}: ${m.text}`)
        .join("\n");
      try {
        await navigator.clipboard.writeText(lines);
        this.notify("info", "Chat Log", `Copied ${this.state.chatLog.length} messages.`, 2000);
      } catch {
        this.notify("warning", "Clipboard Blocked", "Could not copy chat log.", 2200);
      }
    });

    root.querySelector("#th-pkt-export")?.addEventListener("click", () => {
      const json = this.api.debugger.exportJSON();
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "thalor-packet-dump.json";
      a.click();
      URL.revokeObjectURL(url);
      this.notify("info", "Packet Dump", "Exported thalor-packet-dump.json", 2200);
    });

    const readBugInput = (): BugReportInput => ({
      title: root.querySelector<HTMLInputElement>("#th-bug-title")?.value || "",
      category: root.querySelector<HTMLSelectElement>("#th-bug-category")?.value || "Other",
      description: root.querySelector<HTMLTextAreaElement>("#th-bug-desc")?.value || "",
      includeDiagnostics: Boolean(root.querySelector<HTMLInputElement>("#th-bug-diag")?.checked),
      state: this.state,
      settings: this.getSettings(),
    });

    root.querySelector("#th-bug-github-btn")?.addEventListener("click", () => {
      const url = buildGitHubIssueUrl(readBugInput());
      window.open(url, "_blank", "noopener,noreferrer");
      this.notify("info", "Bug Report", "Opened pre-filled GitHub issue in a new tab.", 2500);
    });

    root.querySelector("#th-bug-copy-btn")?.addEventListener("click", async () => {
      const md = buildBugReportMarkdown(readBugInput());
      try {
        await navigator.clipboard.writeText(md);
        this.notify("info", "Copied", "Bug report Markdown copied to clipboard.", 2200);
      } catch {
        this.notify("warning", "Clipboard Blocked", "Copy failed — use Open GitHub Issue instead.", 2600);
      }
    });

    root.querySelector("#th-selftest-btn")?.addEventListener("click", () => this.runSelfTest());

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
          const merged = sanitizeSettings(
            deepMerge(
              cloneSettings(DEFAULT_SETTINGS) as unknown as Record<string, unknown>,
              imported,
            ) as unknown as ThalorSettings,
          );
          this.replaceSettings(merged);
          this.persistSettings();
          this.applyTheme();
          this.multibox.syncChannel();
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
      this.multibox.syncChannel();
      this.syncAllUi();
      this.notify("warning", "Settings Reset", "Restored all Thalor defaults.", 2500);
    });
  }

  syncAllUi(): void {
    if (!this.menuRoot) return;
    const root = this.menuRoot;
    const settings = this.getSettings();

    this.host?.classList.toggle("perf-mode", !!settings.visuals.performanceMode);
    root.querySelector("#thalor-menu")?.classList.toggle("transparent", !!settings.visuals.menuTransparency);

    root.querySelector("#th-quick-legit")?.classList.toggle("on", !!settings.combat.legitMode);
    root.querySelector("#th-quick-perf")?.classList.toggle("on", !!settings.visuals.performanceMode);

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
    if (this.keystrokesHud) {
      this.keystrokesHud.style.display = settings.visuals.keystrokesHud ? "flex" : "none";
    }
    if (this.hudRefs?.coords) {
      this.hudRefs.coords.style.display = settings.visuals.coordsHud ? "block" : "none";
    }
    if (this.hudRefs?.arrList && this.hudRefs?.arrDiv) {
      const showArr = settings.visuals.arrayList && !settings.combat.legitMode;
      this.hudRefs.arrList.style.display = showArr ? "flex" : "none";
      this.hudRefs.arrDiv.style.display = showArr ? "block" : "none";
    }

    const chatWrap = document.getElementById("chat-wrapper");
    if (chatWrap) {
      chatWrap.style.visibility = settings.misc.hideGameChat ? "hidden" : "";
    }
  }

  private updateDynamicHud(): void {
    const refs = this.hudRefs;
    if (!refs) return;
    const settings = this.getSettings();
    const cps = pruneTimestamps(this.state.stats.cpsTimestamps);
    const pps = pruneTimestamps(this.state.stats.ppsTimestamps);

    if (refs.fps) {
      refs.fps.textContent = `FPS: ${this.state.stats.fps}`;
      refs.fps.style.color = this.state.stats.fps >= 50 ? "#4ade80" : this.state.stats.fps >= 30 ? "#f59e0b" : "#ef4444";
    }
    if (refs.ping) {
      refs.ping.textContent = `Ping: ${this.state.stats.ping}ms`;
      refs.ping.style.color = this.state.stats.ping < 60 ? "#4ade80" : this.state.stats.ping < 130 ? "#f59e0b" : "#ef4444";
    }
    if (refs.cps) refs.cps.textContent = `CPS: ${cps}`;
    if (refs.pps) refs.pps.textContent = `PPS: ${pps}`;
    if (refs.kills) refs.kills.textContent = `Kills: ${this.state.player.kills}`;
    if (refs.hatCur) refs.hatCur.textContent = `Hat: ${HAT_NAMES[this.state.player.currentHat] || "None"}`;

    if (settings.visuals.coordsHud && refs.coords) {
      if (!this.state.player.alive) {
        refs.coords.textContent = "spawn to track coords";
      } else {
        const biome = getBiomeName(this.state.player.y);
        const zoomStr = settings.visuals.smoothZoom ? ` • ${Math.round(this.state.zoom.current * 100)}%` : "";
        refs.coords.textContent = settings.misc.streamerMode
          ? `biome: ${biome}${zoomStr}`
          : `x: ${Math.round(this.state.player.x)}  y: ${Math.round(this.state.player.y)} • ${biome}${zoomStr}`;
      }
    }

    if (refs.mode) {
      if (settings.multibox.enabled) {
        refs.mode.textContent = `MB:${settings.multibox.role.toUpperCase()}`;
        refs.mode.style.color = "#fcd34d";
      } else {
        refs.mode.textContent = settings.combat.legitMode ? "LEGIT" : "RAGE";
        refs.mode.style.color = settings.combat.legitMode ? "#4ade80" : "var(--th-accent-hi)";
      }
    }

    if (refs.cdBar && refs.cdTxt) {
      const prog = this.protocol.hatCooldownProgress();
      refs.cdBar.style.width = `${Math.round(prog * 100)}%`;
      refs.cdTxt.textContent = prog >= 1 ? "READY" : `${((1 - prog) * (HAT_COOLDOWN_MS / 1000)).toFixed(1)}s`;
      refs.cdTxt.style.color = prog >= 1 ? "#4ade80" : "#f59e0b";
    }

    if (settings.visuals.keystrokesHud) {
      refs.ksW?.classList.toggle("active", this.state.keysDown.w);
      refs.ksA?.classList.toggle("active", this.state.keysDown.a);
      refs.ksS?.classList.toggle("active", this.state.keysDown.s);
      refs.ksD?.classList.toggle("active", this.state.keysDown.d);
      refs.ksLmb?.classList.toggle("active", this.state.keysDown.lmb);
      refs.ksRmb?.classList.toggle("active", this.state.keysDown.rmb);
    }

    // Dirty-checked ArrayList (zero innerHTML thrashing)
    if (refs.arrList && settings.visuals.arrayList && !settings.combat.legitMode) {
      const active: string[] = [];
      if (settings.combat.autoHeal) active.push("Auto Heal");
      if (settings.combat.antiSync) active.push("Anti-Sync");
      if (settings.combat.autoBreakTrap) active.push("Auto Break Trap");
      if (settings.combat.autoPlacer) active.push("Auto Placer");
      if (settings.combat.autoReplacer) active.push("Auto Replacer");
      if (settings.combat.autoTurret) active.push("Auto Turret");
    if (settings.combat.antiBoost) active.push("Anti-Boost");
      if (settings.combat.musketSync) active.push("Musket Sync");
      if (settings.combat.naginataSync) active.push("Naginata Sync");
      if (settings.combat.autoJungle) active.push("Auto Jungle");
      if (settings.combat.autoBoostChase) active.push("Auto Boost");
      if (settings.combat.autoScuba) active.push("Auto Scuba");
      if (settings.combat.autoImmunity) active.push("Auto Immunity");
      if (settings.combat.bullspam) active.push("Bullspam");
      if (settings.combat.aimbot) active.push("Aimbot");
      if (settings.multibox.enabled) active.push("Multibox (BETA)");
      if (settings.visuals.nightMode) active.push("Night Mode");
      const key = active.join("|");
      if (key !== this.lastArrayKey) {
        this.lastArrayKey = key;
        refs.arrList.innerHTML =
          active.length > 0
            ? active.map((name) => `<span class="th-mod-on">&bull; ${name}</span>`).join("")
            : `<span class="th-mod-off">No active modules</span>`;
      }
    }

    // Target HUD
    if (this.targetHud) {
      const enemy = this.state.nearestEnemy;
      const dist = enemy ? Math.hypot(enemy.x - this.state.player.x, enemy.y - this.state.player.y) : Infinity;
      if (settings.visuals.targetHud && this.state.player.alive && enemy && dist <= 420) {
        this.targetHud.classList.add("visible");
        const hp = Math.max(0, Math.min(100, Math.round(enemy.health || 0)));
        if (refs.tName) refs.tName.textContent = settings.misc.streamerMode ? "Enemy" : enemy.name || `Enemy #${enemy.id}`;
        const trappedEnemy = isEnemyInAllyTrap(this.state, enemy);
        const myHp = Math.round(this.state.player.health || 0);
        const tied = myHp === hp;
        const winning = myHp > hp;
        if (refs.tStatus) {
          refs.tStatus.textContent = trappedEnemy ? "TRAPPED" : tied ? "Tie" : winning ? "Winning" : "Losing";
          refs.tStatus.style.color = trappedEnemy || tied ? "#fbbf24" : winning ? "#4ade80" : "#ef4444";
        }
        if (refs.tHp) refs.tHp.style.width = `${hp}%`;
        if (refs.tDist) refs.tDist.textContent = `Dist: ${Math.round(dist)} • ${WEAPON_NAMES[enemy.weapon] || "Unknown"}`;
        if (refs.tHat) refs.tHat.textContent = `Hat: ${HAT_NAMES[enemy.hat] || "None"}`;
        if (refs.tHpVal) refs.tHpVal.textContent = `${hp} HP`;
      } else {
        this.targetHud.classList.remove("visible");
      }
    }

    // Menu live panels (only computed while menu is open)
    if (this.state.menuOpen) {
      if (refs.headerWs) {
        const connected = this.protocol.isConnected();
        refs.headerWs.textContent = connected ? "WS: CONNECTED" : "WS: WAITING";
        refs.headerWs.style.color = connected ? "#4ade80" : "#f59e0b";
      }
      const snap = this.api.stats.getSnapshot();
      if (refs.headerKd) {
        refs.headerKd.textContent = `K/D ${snap.kdRatio} • Streak ${snap.currentStreak}`;
      }
      const setM = (sel: string, val: string) => {
        const el = this.$(sel);
        if (el) el.textContent = val;
      };
      setM("#th-st-kd", `${snap.kills} / ${snap.deaths}`);
      setM("#th-st-ratio", snap.kdRatio.toFixed(2));
      setM("#th-st-streak", `${snap.currentStreak} / ${snap.bestStreak}`);
      setM("#th-st-alltime", String(snap.allTimeKills));

      setM("#th-mb-role", settings.multibox.enabled ? settings.multibox.role.toUpperCase() : "OFF");
      setM("#th-mb-peers", String(this.multibox.getPeers().length));

      setM("#th-dbg-pos", `#${this.state.player.id} (${Math.round(this.state.player.x)}, ${Math.round(this.state.player.y)})`);
      setM("#th-dbg-wep", `${WEAPON_NAMES[this.state.player.weapon] || this.state.player.weapon} (id=${this.state.player.weapon})`);
      const pName = WEAPON_NAMES[this.state.itemBar.primary] || String(this.state.itemBar.primary);
      const sName = this.state.itemBar.secondary === -1 ? "None" : WEAPON_NAMES[this.state.itemBar.secondary] || String(this.state.itemBar.secondary);
      setM("#th-dbg-bar", `${pName} / ${sName}`);
      setM("#th-dbg-ents", `${this.state.entities.size} total / ${this.state.enemiesList.length} enemies`);
      const ne = this.state.nearestEnemy;
      setM("#th-dbg-vel", ne ? `(${ne.vx.toFixed(1)}, ${ne.vy.toFixed(1)})` : "None");

      const dbgStats = this.api.debugger.getStats();
      setM("#th-dbg-pkts", `${dbgStats.totalIn} in / ${dbgStats.totalOut} out`);

      const logEl = this.$("#th-pkt-log");
      if (logEl) {
        const filtered =
          this.packetFilter === "all"
            ? this.state.packetLog
            : this.state.packetLog.filter((p) => p.direction === this.packetFilter);
        const last = filtered[filtered.length - 1];
        const pktKey = `${this.packetFilter}:${filtered.length}:${last?.time ?? 0}`;
        if (filtered.length > 0 && pktKey !== this.lastPacketKey) {
          this.lastPacketKey = pktKey;
          logEl.innerHTML = filtered
            .slice(-30)
            .reverse()
            .map(
              (p) =>
                `<div><span class="${p.direction === "in" ? "th-pkt-in" : "th-pkt-out"}">[${p.direction.toUpperCase()}]</span> op=${p.opcode} <b>${escapeHtml(p.name)}</b> (${p.size}B) <span style="color:#64748b">${escapeHtml(formatHexPreview(p.raw))}</span></div>`,
            )
            .join("");
        }
      }

      const chatEl = this.$("#th-chat-log");
      if (chatEl && this.state.chatLog.length > 0) {
        const lastMsg = this.state.chatLog[this.state.chatLog.length - 1]!;
        const chatKey = `${this.state.chatLog.length}:${lastMsg.time}`;
        if (chatKey !== this.lastChatKey) {
          this.lastChatKey = chatKey;
          chatEl.innerHTML = this.state.chatLog
            .slice(-50)
            .reverse()
            .map((m) => {
              const t = new Date(m.time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
              const nameColor = m.isSelf ? "#4ade80" : "var(--th-accent-hi)";
              return `<div><span style="color:#64748b">[${escapeHtml(t)}]</span> <b style="color:${nameColor}">${escapeHtml(m.senderName)}:</b> ${escapeHtml(m.text)}</div>`;
            })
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
