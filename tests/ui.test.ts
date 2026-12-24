import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSploopAPI } from "sploop.io-api";
import { MultiboxManager } from "../src/multibox.js";
import { createInitialState, SploopProtocolAdapter } from "../src/protocol.js";
import {
  cloneSettings,
  DEFAULT_SETTINGS,
  getByPath,
  KEYBIND_DEFS,
  ProfileStore,
  SETTING_DEFS,
  setByPath,
  type ThalorSettings,
} from "../src/settings/index.js";
import { createKeybindControl, createSettingControl, KeyCapture, type ControlContext } from "../src/ui/components/index.js";
import { snapToStep } from "../src/ui/components/slider.js";
import { formatNumber } from "../src/ui/dom.js";
import { clampToViewport, MENU_DEFAULT_W, MENU_MIN_W, resolveMenuRect, snapRect } from "../src/ui/geometry.js";
import { fightStatus, getActiveModules, hpColor } from "../src/ui/hud/modules.js";
import { ThalorUI } from "../src/ui/index.js";
import { describeMultiboxStatus, describeUpdate } from "../src/ui/panels/index.js";
import { highlightSegments, searchSettings, tokenize, type SearchEntry } from "../src/ui/search.js";
import { groupsForTab, stepTab, TABS } from "../src/ui/tabs.js";
import { hexToRgbTriplet, themeVars } from "../src/ui/theme.js";
import { memoryStorage } from "./helpers.js";

const fresh = (): ThalorSettings => cloneSettings(DEFAULT_SETTINGS) as ThalorSettings;

function fakeCtx(settings = fresh()): ControlContext & { settings: ThalorSettings; calls: Array<[string, unknown]> } {
  const calls: Array<[string, unknown]> = [];
  const keys = new KeyCapture();
  return {
    settings,
    calls,
    keys,
    get: (p) => getByPath(settings, p),
    set: (p, v) => {
      calls.push([p, v]);
      setByPath(settings, p, v);
    },
    getDefault: (p) => getByPath(DEFAULT_SETTINGS, p),
    isFavorite: (p) => settings.ui.favorites.includes(p),
    toggleFavorite: (p) => {
      const i = settings.ui.favorites.indexOf(p);
      if (i >= 0) settings.ui.favorites.splice(i, 1);
      else settings.ui.favorites.push(p);
    },
    keybindConflicts: (id) => KEYBIND_DEFS.filter((k) => k.id !== id && settings.keybinds[k.id] && settings.keybinds[k.id] === settings.keybinds[id]).map((k) => k.label),
  };
}

const entry = (label: string, extra: Partial<SearchEntry> = {}): SearchEntry => ({
  path: label,
  label,
  description: "",
  keywords: [],
  tab: "combat",
  tabLabel: "Combat",
  group: "G",
  ...extra,
});

describe("search", () => {
  const entries = [
    entry("Auto Heal"),
    entry("Heal Mode"),
    entry("Legit Auto Heal"),
    entry("Spike", { keywords: ["hotkey"] }),
    entry("Radar Size", { description: "Diameter of the minimap" }),
  ];

  it("tokenizes and requires every token to match", () => {
    expect(tokenize("  Auto   HEAL ")).toEqual(["auto", "heal"]);
    expect(searchSettings("auto heal", entries).map((h) => h.entry.label)).toEqual(["Auto Heal", "Legit Auto Heal"]);
    expect(searchSettings("", entries)).toEqual([]);
    expect(searchSettings("zzz", entries)).toEqual([]);
  });

  it("ranks label prefixes first and matches keywords and descriptions", () => {
    expect(searchSettings("heal", entries)[0]!.entry.label).toBe("Heal Mode");
    expect(searchSettings("hotkey", entries)[0]!.entry.label).toBe("Spike");
    expect(searchSettings("minimap", entries)[0]!.entry.label).toBe("Radar Size");
    expect(searchSettings("heal", entries, 2)).toHaveLength(2);
  });

  it("returns label match ranges and splits highlight segments", () => {
    const hit = searchSettings("auto heal", entries)[1]!;
    expect(hit.entry.label).toBe("Legit Auto Heal");
    expect(hit.ranges).toEqual([[6, 10], [11, 15]]);
    expect(highlightSegments("Legit Auto Heal", hit.ranges)).toEqual([
      { text: "Legit ", match: false },
      { text: "Auto", match: true },
      { text: " ", match: false },
      { text: "Heal", match: true },
    ]);
    expect(highlightSegments("abc", [[0, 2], [1, 3]])).toEqual([{ text: "abc", match: true }]);
  });
});

describe("geometry", () => {
  const vp = { w: 1000, h: 800 };

  it("clamps rects into the viewport", () => {
    expect(clampToViewport({ x: -20, y: 900, w: 100, h: 50 }, vp)).toEqual({ x: 0, y: 750, w: 100, h: 50 });
  });

  it("centres the menu by default and clamps saved rects to the scaled viewport", () => {
    const r = resolveMenuRect(null, { w: 1400, h: 900 }, 1);
    expect(r.w).toBe(MENU_DEFAULT_W);
    expect(r.x).toBe((1400 - MENU_DEFAULT_W) / 2);
    const small = resolveMenuRect({ x: 900, y: 900, w: 2000, h: 2000 }, { w: 800, h: 600 }, 1);
    expect(small.w).toBe(784);
    expect(resolveMenuRect({ x: 0, y: 0, w: 100, h: 100 }, { w: 1400, h: 900 }, 1).w).toBe(MENU_MIN_W);
    expect(small.x + small.w).toBeLessThanOrEqual(800);
    const scaled = resolveMenuRect(null, { w: 800, h: 600 }, 0.6);
    expect(scaled.w * 0.6).toBeLessThanOrEqual(800);
  });

  it("snaps to edges, centre and other panels, and reports guides", () => {
    const left = snapRect({ x: 13, y: 300, w: 100, h: 40 }, vp, []);
    expect(left.x).toBe(8);
    expect(left.guidesX).toEqual([8]);
    const centre = snapRect({ x: 446, y: 300, w: 100, h: 40 }, vp, []);
    expect(centre.x).toBe(450);
    const below = snapRect({ x: 205, y: 150, w: 100, h: 40 }, vp, [{ x: 200, y: 100, w: 120, h: 44 }]);
    expect(below.x).toBe(200);
    expect(below.y).toBe(150);
    const pastEdge = snapRect({ x: 980, y: 300, w: 100, h: 40 }, vp, []);
    expect(pastEdge.x).toBe(892);
    const far = snapRect({ x: 300, y: 300, w: 100, h: 40 }, vp, []);
    expect(far).toEqual({ x: 300, y: 300, guidesX: [], guidesY: [] });
  });
});

describe("controls", () => {
  it("snaps slider values to the step grid without float noise", () => {
    const spec = { min: 0.6, max: 1.6, step: 0.05 };
    expect(snapToStep(0.7000000001, spec)).toBe(0.7);
    expect(snapToStep(9, spec)).toBe(1.6);
    expect(formatNumber(1.05, 0.05, "×")).toBe("1.05×");
    expect(formatNumber(145, 5, "ms")).toBe("145 ms");
  });

  it("renders a row for every visible schema setting and every keybind", () => {
    const ctx = fakeCtx();
    for (const def of SETTING_DEFS.filter((d) => !d.hidden)) {
      const c = createSettingControl(def, ctx);
      c.sync();
      expect(c.row.dataset.path).toBe(def.path);
      expect(c.row.textContent).toContain(def.label);
    }
    for (const kb of KEYBIND_DEFS) expect(createKeybindControl(kb, ctx).row.dataset.path).toBe(`keybinds.${kb.id}`);
  });

  it("toggle: click, keyboard activate/adjust, reset, favorite and dependency dimming", () => {
    const ctx = fakeCtx();
    const autoHeal = createSettingControl(SETTING_DEFS.find((d) => d.path === "combat.autoHeal")!, ctx);
    const healMode = createSettingControl(SETTING_DEFS.find((d) => d.path === "combat.healMode")!, ctx);
    autoHeal.sync();
    const input = autoHeal.row.querySelector("input")!;
    expect(input.checked).toBe(true);
    input.checked = false;
    input.dispatchEvent(new Event("change"));
    expect(ctx.settings.combat.autoHeal).toBe(false);
    autoHeal.sync();
    healMode.sync();
    expect(autoHeal.row.classList.contains("modified")).toBe(true);
    expect(healMode.row.classList.contains("inactive")).toBe(true);
    (autoHeal.row.querySelector(".th-reset") as HTMLButtonElement).click();
    expect(ctx.settings.combat.autoHeal).toBe(true);
    autoHeal.activate();
    expect(ctx.settings.combat.autoHeal).toBe(false);
    autoHeal.adjust(1);
    expect(ctx.settings.combat.autoHeal).toBe(true);
    (autoHeal.row.querySelector(".th-fav") as HTMLButtonElement).click();
    autoHeal.sync();
    expect(ctx.settings.ui.favorites).toEqual(["combat.autoHeal"]);
    expect(autoHeal.row.querySelector(".th-fav")!.classList.contains("on")).toBe(true);
  });

  it("slider and select adjust with arrow semantics", () => {
    const ctx = fakeCtx();
    const cps = createSettingControl(SETTING_DEFS.find((d) => d.path === "combat.placementCps")!, ctx);
    cps.adjust(1);
    expect(ctx.settings.combat.placementCps).toBe(26);
    ctx.settings.combat.placementCps = 60;
    cps.adjust(1);
    expect(ctx.settings.combat.placementCps).toBe(60);
    const mode = createSettingControl(SETTING_DEFS.find((d) => d.path === "combat.healMode")!, ctx);
    mode.sync();
    mode.adjust(1);
    expect(ctx.settings.combat.healMode).toBe("lovey");
    mode.sync();
    mode.adjust(-1);
    mode.sync();
    mode.adjust(-1);
    expect(ctx.settings.combat.healMode).toBe("safe");
  });

  it("text list edits one entry of the array", () => {
    const ctx = fakeCtx();
    const list = createSettingControl(SETTING_DEFS.find((d) => d.path === "misc.autoChatMessages")!, ctx);
    list.sync();
    const inputs = list.row.querySelectorAll("input");
    expect(inputs).toHaveLength(4);
    inputs[2]!.value = "hello";
    inputs[2]!.dispatchEvent(new Event("change"));
    expect(ctx.settings.misc.autoChatMessages).toEqual(["Thalor Client", "GG", "hello", ""]);
  });
});

describe("KeyCapture & keybind control", () => {
  it("binds keys, clears with Backspace and binds non-left mouse buttons", () => {
    const ctx = fakeCtx();
    const c = createKeybindControl(KEYBIND_DEFS.find((k) => k.id === "spike")!, ctx);
    c.sync();
    const btn = c.row.querySelector(".th-keybtn") as HTMLButtonElement;
    expect(btn.textContent).toBe("V");
    btn.click();
    expect(ctx.keys.isActive).toBe(true);
    expect(btn.classList.contains("listening")).toBe(true);
    expect(ctx.keys.handleKey("KeyM")).toBe(true);
    expect(ctx.settings.keybinds.spike).toBe("KeyM");
    expect(ctx.keys.isActive).toBe(false);
    c.activate();
    ctx.keys.handleKey("Backspace");
    expect(ctx.settings.keybinds.spike).toBe("");
    c.activate();
    expect(ctx.keys.handleMouse(3, [])).toBe(true);
    expect(ctx.settings.keybinds.spike).toBe("Mouse3");
    expect(ctx.keys.handleKey("KeyA")).toBe(false);
  });

  it("left click cancels instead of binding; on the button it is consumed and doesn't restart", () => {
    const ctx = fakeCtx();
    const c = createKeybindControl(KEYBIND_DEFS.find((k) => k.id === "trap")!, ctx);
    c.sync();
    const btn = c.row.querySelector(".th-keybtn") as HTMLButtonElement;
    btn.click();
    expect(ctx.keys.handleMouse(0, [btn])).toBe(true);
    btn.click(); // the click that follows the cancelling mousedown
    expect(ctx.keys.isActive).toBe(false);
    expect(ctx.settings.keybinds.trap).toBe("KeyF");
    c.activate();
    expect(ctx.keys.handleMouse(0, [document.body])).toBe(false);
    expect(ctx.keys.isActive).toBe(false);
    expect(ctx.settings.keybinds.trap).toBe("KeyF");
  });

  it("flags conflicting bindings", () => {
    const ctx = fakeCtx();
    ctx.settings.keybinds.trap = "KeyV";
    const c = createKeybindControl(KEYBIND_DEFS.find((k) => k.id === "trap")!, ctx);
    c.sync();
    const btn = c.row.querySelector(".th-keybtn") as HTMLElement;
    expect(btn.classList.contains("conflict")).toBe(true);
    expect(btn.dataset.tip).toContain("Spike");
  });
});

describe("HUD helpers & panels", () => {
  it("lists active modules longest-first", () => {
    const s = fresh();
    expect(getActiveModules(s)).toEqual(["Anti-Sync", "Auto Heal"]);
    s.combat.aimbot = true;
    s.multibox.enabled = true;
    s.combat.autoHeal = false;
    expect(getActiveModules(s)).toEqual(["Anti-Sync", "Multibox", "Aimbot"]);
  });

  it("colours HP and computes fight status", () => {
    expect(hpColor(0)).toBe("hsl(0, 78%, 52%)");
    expect(hpColor(100)).toBe("hsl(125, 78%, 52%)");
    expect(hpColor(250)).toBe("hsl(125, 78%, 52%)");
    expect(fightStatus(80, 50, false)).toBe("Winning");
    expect(fightStatus(50, 80, false)).toBe("Losing");
    expect(fightStatus(50, 50, false)).toBe("Tie");
    expect(fightStatus(10, 90, true)).toBe("Trapped");
  });

  it("describes multibox status in plain words", () => {
    const base = { enabled: true, role: "master" as const, channel: " ", supported: true };
    expect(describeMultiboxStatus({ ...base, enabled: false, peers: [] }).level).toBe("off");
    expect(describeMultiboxStatus({ ...base, supported: false, peers: [] }).level).toBe("unsupported");
    const waiting = describeMultiboxStatus({ ...base, peers: [] });
    expect(waiting.level).toBe("waiting");
    expect(waiting.detail).toContain("default");
    expect(describeMultiboxStatus({ ...base, role: "slave", peers: [{ role: "slave" }] }).level).toBe("no-master");
    expect(describeMultiboxStatus({ ...base, role: "slave", peers: [{ role: "master" }, { role: "slave" }] }).title).toBe("Linked · 2 tabs");
  });

  it("describes update results", () => {
    expect(describeUpdate(null).tone).toBe("muted");
    expect(describeUpdate({ updateAvailable: true, remoteVersion: "9.0.0", currentVersion: "3.0.0", downloadUrl: "u" } as never).tone).toBe("new");
    expect(describeUpdate({ updateAvailable: false, currentVersion: "3.0.0", error: "offline" } as never).tone).toBe("warn");
  });

  it("builds theme variables", () => {
    expect(hexToRgbTriplet("#8b5cf6")).toBe("139, 92, 246");
    expect(hexToRgbTriplet("#fff")).toBe("255, 255, 255");
    expect(hexToRgbTriplet("nope")).toBe("139, 92, 246");
    expect(themeVars({ name: "x", accent: "#000000", hi: "#111111", border: "b" })["--th-accent-rgb"]).toBe("0, 0, 0");
  });

  it("tabs: every settings tab has groups and tab stepping wraps", () => {
    for (const t of ["combat", "visuals", "hud", "multibox", "misc", "debug", "interface"]) expect(groupsForTab(t).length).toBeGreaterThan(0);
    expect(stepTab(TABS[TABS.length - 1]!.id, 1)).toBe(TABS[0]!.id);
    expect(stepTab(TABS[0]!.id, -1)).toBe(TABS[TABS.length - 1]!.id);
  });
});

describe("ThalorUI (mounted)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = "";
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function mount() {
    const api = createSploopAPI({ autoMountUi: false });
    const state = createInitialState();
    let settings = fresh();
    const storage = memoryStorage();
    const persisted: ThalorSettings[] = [];
    const getSettings = () => settings;
    const protocol = new SploopProtocolAdapter({ api, state, getSettings, notify: () => {}, onCombatTick: () => {} });
    const multibox = new MultiboxManager({ state, getSettings, protocol, notify: () => {} });
    const profiles = new ProfileStore(storage);
    const ui = new ThalorUI({
      api,
      state,
      getSettings,
      replaceSettings: (next) => {
        settings = next;
      },
      persistSettings: () => persisted.push(cloneSettings(settings)),
      resetAllSettings: () => fresh(),
      protocol,
      multibox,
      profiles,
      onCheckUpdate: async () => ({ updateAvailable: false, currentVersion: "3.0.0", remoteVersion: "3.0.0", downloadUrl: "" }) as never,
    });
    ui.init();
    const root = document.getElementById("thalor-shadow-host")!.shadowRoot!;
    return { ui, root, state, get settings() { return settings; }, persisted, profiles };
  }

  it("mounts every tab, opens/closes with the toggle key and keeps HUD editing in sync", () => {
    const m = mount();
    const q = (sel: string) => m.root.querySelector(sel) as HTMLElement;
    for (const t of TABS) expect(q(`.th-page[data-page="${t.id}"]`)).not.toBeNull();
    expect(q(".th-menu-root").classList.contains("open")).toBe(false);
    m.ui.handleToggleMenuKey();
    expect(m.state.menuOpen).toBe(true);
    expect(q(".th-hud-layer").classList.contains("editing")).toBe(true);
    m.ui.handleToggleMenuKey();
    expect(m.state.menuOpen).toBe(false);
    expect(q(".th-hud-layer").classList.contains("editing")).toBe(false);
  });

  it("Esc clears an active search before closing", () => {
    const m = mount();
    m.ui.toggleMenu();
    const input = m.root.querySelector(".th-search-input") as HTMLInputElement;
    input.value = "radar";
    input.dispatchEvent(new Event("input"));
    expect(m.root.querySelectorAll(".th-sr").length).toBeGreaterThan(0);
    m.ui.handleToggleMenuKey();
    expect(input.value).toBe("");
    expect(m.state.menuOpen).toBe(true);
  });

  it("search Enter jumps to the setting's tab", () => {
    const m = mount();
    m.ui.toggleMenu();
    const input = m.root.querySelector(".th-search-input") as HTMLInputElement;
    input.value = "radar range";
    input.dispatchEvent(new Event("input"));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(m.root.querySelector(".th-page.active")!.getAttribute("data-page")).toBe("visuals");
    expect(m.settings.ui.lastTab).toBe("visuals");
  });

  it("menu changes write settings, persist, and populate Favorites", () => {
    const m = mount();
    m.ui.openTab("combat");
    const row = m.root.querySelector('.th-page[data-page="combat"] .th-row[data-path="combat.autoPlacer"]') as HTMLElement;
    const input = row.querySelector("input") as HTMLInputElement;
    input.checked = true;
    input.dispatchEvent(new Event("change"));
    expect(m.settings.combat.autoPlacer).toBe(true);
    expect(m.persisted.at(-1)?.combat.autoPlacer).toBe(true);
    (row.querySelector(".th-fav") as HTMLButtonElement).click();
    expect(m.settings.ui.favorites).toEqual(["combat.autoPlacer"]);
    expect(m.root.querySelector('.th-page[data-page="favorites"] .th-row[data-path="combat.autoPlacer"]')).not.toBeNull();
  });

  it("keyboard navigation moves focus, adjusts and pins", () => {
    const m = mount();
    m.ui.openTab("debug");
    const press = (key: string, init: KeyboardEventInit = {}) => window.dispatchEvent(new KeyboardEvent("keydown", { key, ...init }));
    press("ArrowDown");
    const focused = m.root.activeElement as HTMLElement;
    expect(focused.dataset.path).toBe("debug.showHitboxes");
    press("Enter");
    expect(m.settings.debug.showHitboxes).toBe(true);
    press("ArrowLeft");
    expect(m.settings.debug.showHitboxes).toBe(false);
    press("p");
    expect(m.settings.ui.favorites).toContain("debug.showHitboxes");
    press("PageDown");
    expect(m.root.querySelector(".th-page.active")!.getAttribute("data-page")).toBe("bugs");
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "2", code: "Digit2", altKey: true }));
    expect(m.root.querySelector(".th-page.active")!.getAttribute("data-page")).toBe("combat");
  });

  it("profiles panel creates and loads profiles; interface prefs survive", () => {
    const m = mount();
    m.ui.openTab("profiles");
    const nameInput = m.root.querySelector(".th-profile-create input") as HTMLInputElement;
    nameInput.value = "Ranked";
    (m.root.querySelector(".th-profile-create button") as HTMLButtonElement).click();
    expect(m.profiles.list().map((p) => p.name)).toEqual(["Ranked"]);
    m.ui.setSetting("combat.placementCps", 50);
    m.ui.setSetting("ui.compact", true);
    const loadBtn = m.root.querySelector(".th-profile .th-actions button") as HTMLButtonElement;
    loadBtn.click();
    expect(m.settings.combat.placementCps).toBe(25);
    expect(m.settings.ui.compact).toBe(true);
    expect(m.root.querySelector(".th-window")!.classList.contains("compact")).toBe(true);
  });

  it("hides HUD elements per setting and applies scale", () => {
    const m = mount();
    m.ui.setSetting("visuals.statusHud", false);
    m.ui.setSetting("hud.target.scale", 1.25);
    expect(m.root.querySelector(".th-hud-status")!.classList.contains("hidden")).toBe(true);
    expect((m.root.querySelector(".th-hud-target") as HTMLElement).style.transform).toBe("scale(1.25)");
    m.ui.setSetting("combat.legitMode", true);
    expect(m.root.querySelector(".th-hud-arraylist")!.classList.contains("hidden")).toBe(true);
  });

  it("keybind capture is routed through the UI facade", () => {
    const m = mount();
    m.ui.openTab("keybinds");
    const btn = m.root.querySelector('.th-row[data-path="keybinds.heal"] .th-keybtn') as HTMLButtonElement;
    btn.click();
    expect(m.ui.isCapturingKey).toBe(true);
    expect(m.ui.handleCaptureKey("KeyZ")).toBe(true);
    expect(m.settings.keybinds.heal).toBe("KeyZ");
    expect(btn.textContent).toBe("Z");
  });
});
