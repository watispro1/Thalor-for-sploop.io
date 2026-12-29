import { HAT_COOLDOWN_MS, HAT_NAMES, WEAPON_NAMES } from "../../constants.js";
import { getBiomeName, isEnemyInAllyTrap, pruneTimestamps, type SploopProtocolAdapter, type ThalorState } from "../../protocol.js";
import type { HudElementId, HudPos, ThalorSettings } from "../../settings/index.js";
import { h } from "../dom.js";
import { clampToViewport, snapRect, type Rect } from "../geometry.js";
import { fightStatus, getActiveModules, hpColor } from "./modules.js";

interface HudItem {
  id: HudElementId;
  label: string;
  el: HTMLElement;
  defaultPos: (vp: { w: number; h: number }, size: { w: number; h: number }) => HudPos;
  visible: (s: ThalorSettings) => boolean;
}

export interface HudDeps {
  state: ThalorState;
  protocol: SploopProtocolAdapter;
  getSettings: () => ThalorSettings;
  persist: () => void;
}

const MARGIN = 14;

/**
 * Status HUD, Target HUD, ArrayList and Keystrokes. Panels are draggable while the menu is open
 * (layout edit mode), snap to edges/centre/each other, remember position and have their own scale.
 */
export class HudManager {
  private readonly layer: HTMLDivElement;
  private readonly guideX: HTMLDivElement;
  private readonly guideY: HTMLDivElement;
  private readonly items: HudItem[] = [];
  private editing = false;
  private lastArrayKey = "";
  private refs: Record<string, HTMLElement> = {};

  constructor(root: ShadowRoot | HTMLElement, private readonly deps: HudDeps) {
    this.layer = h("div", { class: "th-hud-layer" });
    this.guideX = h("div", { class: "th-guide th-guide-x" });
    this.guideY = h("div", { class: "th-guide th-guide-y" });
    this.layer.append(this.guideX, this.guideY);
    root.appendChild(this.layer);
    this.build();
    window.addEventListener("resize", () => this.layout());
  }

  private ref(id: string): HTMLElement {
    return this.refs[id]!;
  }

  private build(): void {
    const metric = (key: string, label: string) => {
      const v = h("span", { class: "th-metric-v", text: "–" });
      this.refs[key] = v;
      return h("div", { class: "th-metric" }, h("span", { class: "th-metric-k", text: label }), v);
    };
    const keep = <T extends HTMLElement>(key: string, el: T): T => {
      this.refs[key] = el;
      return el;
    };

    const status = h(
      "div",
      { class: "th-hud th-hud-status", "data-hud": "status" },
      h("div", { class: "th-hud-head" }, h("span", { class: "th-hud-brand" }, h("i", { class: "th-hud-dot" }), "THALOR"), keep("mode", h("span", { class: "th-hud-pill", text: "RAGE" }))),
      h("div", { class: "th-metrics" }, metric("fps", "FPS"), metric("ping", "PING"), metric("cps", "CPS"), metric("pps", "PPS"), metric("kills", "KILLS"), metric("hat", "HAT")),
      keep("coords", h("div", { class: "th-hud-coords", text: "spawn to track coords" })),
      h(
        "div",
        { class: "th-cd" },
        h("div", { class: "th-cd-lbl" }, h("span", { text: "Hat cooldown" }), keep("cdTxt", h("span", { text: "READY" }))),
        h("div", { class: "th-cd-bg" }, keep("cdBar", h("div", { class: "th-cd-fill" }))),
      ),
    );

    const arrayList = h("div", { class: "th-hud th-hud-arraylist", "data-hud": "arrayList" }, keep("arr", h("div", { class: "th-al" })));

    const target = h(
      "div",
      { class: "th-hud th-hud-target", "data-hud": "target" },
      h("div", { class: "th-target-head" }, keep("tName", h("span", { class: "th-target-name", text: "Target" })), keep("tStatus", h("span", { class: "th-hud-pill", text: "—" }))),
      h("div", { class: "th-target-bar" }, keep("tHp", h("div", { class: "th-target-fill" })), keep("tHpVal", h("span", { class: "th-target-hp", text: "100" }))),
      h("div", { class: "th-target-meta" }, keep("tSid", h("span", { class: "th-chip" })), keep("tDist", h("span", { class: "th-chip" })), keep("tWep", h("span", { class: "th-chip" })), keep("tHat", h("span", { class: "th-chip" }))),
    );

    const key = (id: string, label: string, wide = false) => keep(id, h("div", { class: `th-ks-key${wide ? " wide" : ""}`, text: label }));
    const keystrokes = h(
      "div",
      { class: "th-hud th-hud-keys", "data-hud": "keystrokes" },
      h("div", { class: "th-ks-row" }, key("ksW", "W")),
      h("div", { class: "th-ks-row" }, key("ksA", "A"), key("ksS", "S"), key("ksD", "D")),
      h("div", { class: "th-ks-row" }, key("ksLmb", "LMB", true), key("ksRmb", "RMB", true)),
    );

    const add = (item: HudItem) => {
      this.items.push(item);
      item.el.dataset.label = item.label;
      this.layer.append(item.el);
      this.makeDraggable(item);
    };
    add({ id: "status", label: "Status HUD", el: status, visible: (s) => s.visuals.statusHud, defaultPos: () => ({ x: MARGIN, y: MARGIN }) });
    add({
      id: "arrayList",
      label: "ArrayList",
      el: arrayList,
      visible: (s) => s.visuals.arrayList && !s.combat.legitMode,
      defaultPos: () => {
        const s = this.deps.getSettings();
        const st = this.get("status");
        if (s.visuals.statusHud && st && st.el.offsetHeight > 0) {
          const r = st.el.getBoundingClientRect();
          return { x: Math.round(r.left), y: Math.round(r.bottom + 8) };
        }
        return { x: MARGIN, y: MARGIN };
      },
    });
    add({
      id: "target",
      label: "Target HUD",
      el: target,
      visible: (s) => s.visuals.targetHud,
      defaultPos: (vp, size) => ({ x: Math.round(vp.w / 2 - size.w / 2), y: MARGIN }),
    });
    add({
      id: "keystrokes",
      label: "Keystrokes",
      el: keystrokes,
      visible: (s) => s.visuals.keystrokesHud,
      defaultPos: (vp, size) => ({ x: 210, y: Math.round(vp.h - size.h - 18) }),
    });
  }

  private get(id: HudElementId): HudItem | undefined {
    return this.items.find((i) => i.id === id);
  }

  private viewport() {
    return { w: window.innerWidth, h: window.innerHeight };
  }

  private scaledSize(item: HudItem): { w: number; h: number } {
    const scale = this.deps.getSettings().hud[item.id].scale;
    return { w: item.el.offsetWidth * scale, h: item.el.offsetHeight * scale };
  }

  /** Applies visibility, scale and position for every element. */
  layout(): void {
    const s = this.deps.getSettings();
    const vp = this.viewport();
    this.layer.classList.toggle("editing", this.editing);
    for (const item of this.items) {
      const prefs = s.hud[item.id];
      const show = item.visible(s);
      item.el.classList.toggle("hidden", !show);
      item.el.style.transform = `scale(${prefs.scale})`;
      const size = this.scaledSize(item);
      const pos = prefs.pos ?? item.defaultPos(vp, size);
      const c = clampToViewport({ x: pos.x, y: pos.y, w: size.w, h: size.h }, vp, 0);
      item.el.style.left = `${c.x}px`;
      item.el.style.top = `${c.y}px`;
      item.el.classList.toggle("align-right", c.x + size.w / 2 > vp.w / 2 && item.id === "arrayList");
    }
    this.ref("coords").style.display = s.visuals.coordsHud ? "" : "none";
  }

  setEditing(on: boolean): void {
    this.editing = on;
    this.layout();
  }

  resetPositions(): void {
    const s = this.deps.getSettings();
    for (const item of this.items) s.hud[item.id].pos = null;
    this.deps.persist();
    this.layout();
  }

  private makeDraggable(item: HudItem): void {
    let drag: { dx: number; dy: number } | null = null;
    item.el.addEventListener("pointerdown", (e) => {
      if (!this.editing || e.button !== 0) return;
      const r = item.el.getBoundingClientRect();
      drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
      item.el.setPointerCapture?.(e.pointerId);
      item.el.classList.add("dragging");
      e.preventDefault();
      e.stopPropagation();
    });
    item.el.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const s = this.deps.getSettings();
      const vp = this.viewport();
      const size = this.scaledSize(item);
      const raw: Rect = { x: e.clientX - drag.dx, y: e.clientY - drag.dy, w: size.w, h: size.h };
      let x = raw.x;
      let y = raw.y;
      let gx: number[] = [];
      let gy: number[] = [];
      if (s.hud.snapToEdges && !e.altKey) {
        const others = this.items
          .filter((o) => o !== item && !o.el.classList.contains("hidden") && o.el.offsetWidth > 0)
          .map((o) => {
            const r = o.el.getBoundingClientRect();
            return { x: r.left, y: r.top, w: r.width, h: r.height };
          });
        const snapped = snapRect(raw, vp, others);
        x = snapped.x;
        y = snapped.y;
        gx = snapped.guidesX;
        gy = snapped.guidesY;
      } else {
        const c = clampToViewport(raw, vp, 0);
        x = c.x;
        y = c.y;
      }
      item.el.style.left = `${x}px`;
      item.el.style.top = `${y}px`;
      this.showGuides(gx, gy);
    });
    const end = () => {
      if (!drag) return;
      drag = null;
      item.el.classList.remove("dragging");
      this.showGuides([], []);
      const r = item.el.getBoundingClientRect();
      this.deps.getSettings().hud[item.id].pos = { x: Math.round(r.left), y: Math.round(r.top) };
      this.deps.persist();
      this.layout();
    };
    item.el.addEventListener("pointerup", end);
    item.el.addEventListener("pointercancel", end);
    item.el.addEventListener("dblclick", () => {
      if (!this.editing) return;
      this.deps.getSettings().hud[item.id].pos = null;
      this.deps.persist();
      this.layout();
    });
  }

  private showGuides(xs: number[], ys: number[]): void {
    this.guideX.style.display = xs.length ? "block" : "none";
    this.guideY.style.display = ys.length ? "block" : "none";
    if (xs.length) this.guideX.style.left = `${xs[0]}px`;
    if (ys.length) this.guideY.style.top = `${ys[0]}px`;
  }

  /** Live values (called ~7 Hz). */
  update(): void {
    const { state, protocol } = this.deps;
    const s = this.deps.getSettings();
    const r = (k: string) => this.ref(k);

    if (s.visuals.statusHud) {
      const fps = state.stats.fps;
      const ping = state.stats.ping;
      r("fps").textContent = String(fps);
      r("fps").dataset.tone = fps >= 50 ? "good" : fps >= 30 ? "warn" : "bad";
      r("ping").textContent = `${ping}ms`;
      r("ping").dataset.tone = ping < 60 ? "good" : ping < 130 ? "warn" : "bad";
      state.stats.cps = pruneTimestamps(state.stats.cpsTimestamps);
      state.stats.pps = pruneTimestamps(state.stats.ppsTimestamps);
      r("cps").textContent = String(state.stats.cps);
      r("pps").textContent = String(state.stats.pps);
      r("kills").textContent = String(state.player.kills);
      r("hat").textContent = HAT_NAMES[state.player.currentHat] || "None";

      const mode = r("mode");
      if (s.multibox.enabled) {
        mode.textContent = s.multibox.role === "master" ? "MB · MASTER" : "MB · FOLLOW";
        mode.dataset.tone = "warn";
      } else {
        mode.textContent = s.combat.legitMode ? "LEGIT" : "RAGE";
        mode.dataset.tone = s.combat.legitMode ? "good" : "accent";
      }

      if (s.visuals.coordsHud) {
        if (!state.player.alive) r("coords").textContent = "spawn to track coords";
        else {
          const biome = getBiomeName(state.player.y);
          const sid = state.player.sid > 0 ? ` · SID ${state.player.sid}` : "";
          const zoom = s.visuals.smoothZoom ? ` · ${Math.round(state.zoom.current * 100)}%` : "";
          r("coords").textContent = s.misc.streamerMode
            ? `${biome}${sid}${zoom}`
            : `${Math.round(state.player.x)}, ${Math.round(state.player.y)} · ${biome}${sid}${zoom}`;
        }
      }

      const prog = protocol.hatCooldownProgress();
      r("cdBar").style.width = `${Math.round(prog * 100)}%`;
      r("cdBar").dataset.ready = String(prog >= 1);
      r("cdTxt").textContent = prog >= 1 ? "READY" : `${((1 - prog) * (HAT_COOLDOWN_MS / 1000)).toFixed(1)}s`;
    }

    if (s.visuals.keystrokesHud) {
      r("ksW").classList.toggle("active", state.keysDown.w);
      r("ksA").classList.toggle("active", state.keysDown.a);
      r("ksS").classList.toggle("active", state.keysDown.s);
      r("ksD").classList.toggle("active", state.keysDown.d);
      r("ksLmb").classList.toggle("active", state.keysDown.lmb);
      r("ksRmb").classList.toggle("active", state.keysDown.rmb);
    }

    if (s.visuals.arrayList && !s.combat.legitMode) {
      const active = getActiveModules(s);
      const key = active.join("|");
      if (key !== this.lastArrayKey) {
        const prev = new Set(this.lastArrayKey.split("|"));
        this.lastArrayKey = key;
        const list = r("arr");
        list.textContent = "";
        if (active.length === 0) list.append(h("div", { class: "th-al-empty", text: "No active modules" }));
        for (const name of active) list.append(h("div", { class: `th-al-item${prev.has(name) ? "" : " enter"}`, text: name }));
      }
    }

    const target = this.get("target")!.el;
    const enemy = state.nearestEnemy;
    const dist = enemy ? Math.hypot(enemy.x - state.player.x, enemy.y - state.player.y) : Infinity;
    if (s.visuals.targetHud && state.player.alive && enemy && dist <= 420) {
      target.classList.add("visible");
      const hp = Math.max(0, Math.min(100, Math.round(enemy.health || 0)));
      const st = fightStatus(Math.round(state.player.health || 0), hp, isEnemyInAllyTrap(state, enemy));
      r("tName").textContent = s.misc.streamerMode ? "Enemy" : enemy.name || `Enemy #${enemy.id}`;
      r("tStatus").textContent = st.toUpperCase();
      r("tStatus").dataset.tone = st === "Winning" ? "good" : st === "Losing" ? "bad" : "warn";
      r("tHp").style.width = `${hp}%`;
      r("tHp").style.background = hpColor(hp);
      r("tHpVal").textContent = `${hp} HP`;
      r("tSid").textContent = `SID ${enemy.sid}`;
      r("tDist").textContent = `${Math.round(dist)} px`;
      r("tWep").textContent = WEAPON_NAMES[enemy.weapon] || "Unknown";
      r("tHat").textContent = HAT_NAMES[enemy.hat] || "No hat";
    } else {
      target.classList.remove("visible");
      if (this.editing) {
        r("tName").textContent = "Target preview";
        r("tStatus").textContent = "DRAG ME";
        r("tStatus").dataset.tone = "accent";
        r("tHp").style.width = "72%";
        r("tHp").style.background = hpColor(72);
        r("tHpVal").textContent = "72 HP";
        r("tSid").textContent = "SID 12";
        r("tDist").textContent = "180 px";
        r("tWep").textContent = "Katana";
        r("tHat").textContent = "Berserker";
      }
    }
  }
}
