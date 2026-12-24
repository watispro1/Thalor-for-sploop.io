import { VERSION } from "../constants.js";
import {
  findDef,
  formatKey,
  getByPath,
  KEYBIND_DEFS,
  keybindPath,
  SETTING_DEFS,
  type ThalorSettings,
} from "../settings/index.js";
import type { UpdateCheckResult } from "../updater.js";
import { createKeybindControl, createSettingControl, type Control, type ControlContext } from "./components/index.js";
import { activeElementOf, formatNumber, h, isFocused } from "./dom.js";
import { ICONS } from "./icons.js";
import { PANELS, type Panel, type PanelContext } from "./panels/index.js";
import { card } from "./panels/card.js";
import type { SearchEntry } from "./search.js";
import { SearchBox } from "./searchBox.js";
import { getTab, groupsForTab, isTabId, stepTab, TABS, type TabId } from "./tabs.js";
import { MenuWindow } from "./window.js";

interface Page {
  el: HTMLElement;
  controls: Control[];
  panels: Panel[];
}

const TEXT_INPUT_TYPES = new Set(["text", "search", "number", "email", "url", "password"]);

function isTypingTarget(el: Element | null): boolean {
  if (!el) return false;
  if (el.tagName === "TEXTAREA" || el.tagName === "SELECT") return true;
  return el.tagName === "INPUT" && TEXT_INPUT_TYPES.has((el as HTMLInputElement).type);
}

/** The in-game settings menu: window shell, sidebar tabs, schema-rendered pages, search, favorites. */
export class ThalorMenu {
  readonly window: MenuWindow;
  private readonly nav: HTMLElement;
  private readonly content: HTMLElement;
  private readonly pageTitle: HTMLElement;
  private readonly pageDesc: HTMLElement;
  private readonly pagesEl: HTMLElement;
  private readonly search: SearchBox;
  private readonly banner: HTMLElement;
  private readonly wsPill: HTMLElement;
  private readonly kdPill: HTMLElement;
  private readonly favCount: HTMLElement;
  private readonly quickLegit: HTMLButtonElement;
  private readonly quickPerf: HTMLButtonElement;
  private readonly profileLabel: HTMLElement;
  private readonly compactBtn: HTMLButtonElement;
  private readonly pages = new Map<TabId, Page>();
  private readonly rowControls = new WeakMap<HTMLElement, Control>();
  private activeTab: TabId = "combat";
  private searchEntries: SearchEntry[] = [];
  private favoritesKey = "";

  constructor(
    private readonly shadow: ShadowRoot,
    private readonly ctx: PanelContext,
    private readonly controlCtx: ControlContext,
    private readonly hooks: { onOpenChange: (open: boolean) => void },
  ) {
    const s = ctx.getSettings();
    this.window = new MenuWindow(shadow, {
      getRect: () => this.ctx.getSettings().ui.window,
      saveRect: (rect) => {
        this.ctx.getSettings().ui.window = rect;
        this.ctx.commit();
      },
      getScale: () => this.ctx.getSettings().ui.scale,
      onRequestClose: () => this.setOpen(false),
    });

    // Header
    this.search = new SearchBox({
      entries: () => this.searchEntries,
      describeValue: (path) => this.describeValue(path),
      onPick: (entry) => this.jumpTo(entry.path),
    });
    this.wsPill = h("span", { class: "th-pill", text: "WS · WAITING" });
    this.kdPill = h("span", { class: "th-pill th-hide-sm", text: "K/D 0.00" });
    this.compactBtn = h("button", { class: "th-icon-btn", type: "button", "data-tip": "Compact mode", "aria-label": "Toggle compact mode", html: ICONS.compact });
    const close = h("button", { class: "th-icon-btn th-close", type: "button", "data-tip": "Close (Esc)", "aria-label": "Close menu", html: ICONS.close });
    const header = h(
      "header",
      { class: "th-header" },
      h(
        "div",
        { class: "th-brand" },
        h("div", { class: "th-logo", html: ICONS.logo }),
        h("div", { class: "th-brand-text" }, h("span", { class: "th-brand-name", text: "THALOR" }), h("span", { class: "th-brand-ver", text: `v${VERSION}` })),
      ),
      h("div", { class: "th-header-pills" }, this.wsPill, this.kdPill),
      this.search.el,
      h("div", { class: "th-header-actions" }, this.compactBtn, close),
    );
    close.addEventListener("click", () => this.setOpen(false));
    this.compactBtn.addEventListener("click", () => this.ctx.setSetting("ui.compact", !this.ctx.getSettings().ui.compact));

    this.banner = h("div", { class: "th-banner", hidden: true });

    // Sidebar
    this.favCount = h("span", { class: "th-nav-count" });
    this.nav = h("nav", { class: "th-nav", "aria-label": "Menu sections" });
    let section = "";
    TABS.forEach((tab, i) => {
      if (tab.section !== section) {
        section = tab.section;
        this.nav.append(h("div", { class: "th-nav-section", text: section }));
      }
      const btn = h(
        "button",
        { class: "th-nav-btn", type: "button", "data-tab": tab.id, "data-tip": `${tab.label}${i < 9 ? ` (Alt+${i + 1})` : ""}`, "aria-label": tab.label },
        h("span", { class: "th-nav-icon", html: tab.icon }),
        h("span", { class: "th-nav-label", text: tab.label }),
        tab.id === "favorites" ? this.favCount : null,
        tab.badge ? h("span", { class: "th-badge th-badge-beta", text: "BETA" }) : null,
      );
      btn.addEventListener("click", () => this.openTab(tab.id));
      this.nav.append(btn);
    });
    this.quickLegit = h("button", { class: "th-quick", type: "button", text: "LEGIT", "data-tip": "Toggle Legit Mode" });
    this.quickPerf = h("button", { class: "th-quick", type: "button", text: "PERF", "data-tip": "Toggle Performance Mode" });
    this.quickLegit.addEventListener("click", () => this.ctx.setSetting("combat.legitMode", !this.ctx.getSettings().combat.legitMode));
    this.quickPerf.addEventListener("click", () => this.ctx.setSetting("visuals.performanceMode", !this.ctx.getSettings().visuals.performanceMode));
    this.profileLabel = h("button", { class: "th-nav-profile", type: "button", "data-tip": "Manage profiles" });
    this.profileLabel.addEventListener("click", () => this.openTab("profiles"));
    this.nav.append(h("div", { class: "th-nav-footer" }, this.profileLabel, h("div", { class: "th-quick-row" }, this.quickLegit, this.quickPerf)));

    // Content
    this.pageTitle = h("h2", { class: "th-page-title" });
    this.pageDesc = h("p", { class: "th-page-desc" });
    this.pagesEl = h("div", { class: "th-pages" });
    this.content = h("main", { class: "th-content" }, h("div", { class: "th-page-head" }, this.pageTitle, this.pageDesc), this.pagesEl);

    this.window.panel.append(header, this.banner, h("div", { class: "th-body" }, this.nav, this.content));
    this.window.setDragHandle(header);

    this.buildSearchEntries();
    for (const tab of TABS) this.buildPage(tab.id);
    this.openTab(isTabId(s.ui.lastTab) ? s.ui.lastTab : "combat", { silent: true });
  }

  // ───────────────────────── Pages ─────────────────────────

  private buildSearchEntries(): void {
    const entries: SearchEntry[] = [];
    for (const def of SETTING_DEFS) {
      if (def.hidden) continue;
      const tab = getTab(def.tab)!;
      entries.push({ path: def.path, label: def.label, description: def.description, keywords: def.keywords ?? [], tab: def.tab, tabLabel: tab.label, group: def.group });
    }
    for (const kb of KEYBIND_DEFS) {
      entries.push({ path: keybindPath(kb.id), label: kb.label, description: kb.description, keywords: ["keybind", "hotkey", "key"], tab: "keybinds", tabLabel: "Keybinds", group: kb.group });
    }
    this.searchEntries = entries;
  }

  private buildPage(id: TabId): void {
    const tab = getTab(id)!;
    const page: Page = { el: h("div", { class: "th-page", "data-page": id }), controls: [], panels: [] };
    const addPanels = (ids: typeof tab.before) => {
      for (const pid of ids ?? []) {
        const panel = PANELS[pid](this.ctx);
        page.panels.push(panel);
        page.el.append(panel.el);
      }
    };
    addPanels(tab.before);

    const grid = h("div", { class: "th-grid" });
    if (id === "keybinds") {
      const groups = new Map<string, HTMLElement>();
      for (const kb of KEYBIND_DEFS) {
        let body = groups.get(kb.group);
        if (!body) {
          const c = card(kb.group);
          body = c.body;
          groups.set(kb.group, body);
          grid.append(c.el);
        }
        body.append(this.addControl(page, createKeybindControl(kb, this.controlCtx)).row);
      }
    } else if (id === "favorites") {
      // Filled by renderFavorites()
    } else {
      for (const g of groupsForTab(id)) {
        const c = card(g.name);
        for (const def of g.defs) c.body.append(this.addControl(page, createSettingControl(def, this.controlCtx)).row);
        grid.append(c.el);
      }
    }
    if (grid.childElementCount > 0 || id === "favorites") page.el.append(grid);
    addPanels(tab.after);
    this.pages.set(id, page);
    this.pagesEl.append(page.el);
    if (id === "favorites") this.renderFavorites();
  }

  private addControl(page: Page, control: Control): Control {
    page.controls.push(control);
    this.rowControls.set(control.row, control);
    control.sync();
    return control;
  }

  private renderFavorites(): void {
    const page = this.pages.get("favorites");
    if (!page) return;
    const favs = this.ctx.getSettings().ui.favorites;
    this.favoritesKey = favs.join("|");
    this.favCount.textContent = favs.length ? String(favs.length) : "";
    const grid = page.el.querySelector(".th-grid")!;
    grid.textContent = "";
    page.controls = [];
    if (favs.length === 0) {
      grid.append(
        h(
          "div",
          { class: "th-empty th-empty-big" },
          h("div", { class: "th-empty-icon", html: ICONS.star }),
          h("strong", { text: "Nothing pinned yet" }),
          h("span", { text: "Hover any setting and click its star, or focus it and press P." }),
        ),
      );
      return;
    }
    const byTab = new Map<string, HTMLElement>();
    for (const path of favs) {
      let control: Control | null = null;
      let tabLabel = "";
      if (path.startsWith("keybinds.")) {
        const kb = KEYBIND_DEFS.find((k) => keybindPath(k.id) === path);
        if (kb) {
          control = createKeybindControl(kb, this.controlCtx);
          tabLabel = "Keybinds";
        }
      } else {
        const def = findDef(path);
        if (def && !def.hidden) {
          control = createSettingControl(def, this.controlCtx);
          tabLabel = getTab(def.tab)!.label;
        }
      }
      if (!control) continue;
      let body = byTab.get(tabLabel);
      if (!body) {
        const c = card(tabLabel);
        body = c.body;
        byTab.set(tabLabel, body);
        grid.append(c.el);
      }
      body.append(this.addControl(page, control).row);
    }
  }

  // ───────────────────────── Navigation ─────────────────────────

  get isOpen(): boolean {
    return this.window.isOpen;
  }

  get currentTab(): TabId {
    return this.activeTab;
  }

  setOpen(open: boolean): void {
    if (open === this.isOpen) return;
    if (!open) {
      this.search.clear();
      this.controlCtx.keys.cancel();
    }
    this.window.setOpen(open);
    this.hooks.onOpenChange(open);
    if (open) {
      this.syncAll();
      this.update();
    }
  }

  openTab(id: string, opts: { silent?: boolean } = {}): void {
    if (!isTabId(id)) return;
    const tab = getTab(id)!;
    const changed = id !== this.activeTab;
    this.activeTab = id;
    this.nav.querySelectorAll<HTMLButtonElement>(".th-nav-btn").forEach((b) => {
      const on = b.dataset.tab === id;
      b.classList.toggle("active", on);
      b.setAttribute("aria-current", on ? "page" : "false");
    });
    for (const [pid, page] of this.pages) {
      const on = pid === id;
      page.el.classList.toggle("active", on);
      if (on && changed) {
        page.el.classList.remove("enter");
        void page.el.offsetWidth;
        page.el.classList.add("enter");
      }
    }
    this.pageTitle.textContent = tab.label;
    this.pageDesc.textContent = tab.description;
    if (changed) this.content.scrollTop = 0;
    if (!opts.silent) {
      const s = this.ctx.getSettings();
      if (s.ui.lastTab !== id) {
        s.ui.lastTab = id;
        this.ctx.commit();
      }
    }
    this.updatePanels();
  }

  /** Opens the setting's tab, scrolls it into view, flashes and focuses it. */
  jumpTo(path: string): void {
    const tab: TabId = path.startsWith("keybinds.") ? "keybinds" : (findDef(path)?.tab ?? "combat");
    if (!this.isOpen) this.setOpen(true);
    this.openTab(tab);
    const row = this.pages.get(tab)?.el.querySelector<HTMLElement>(`.th-row[data-path="${CSS.escape(path)}"]`);
    if (!row) return;
    const smooth = this.ctx.getSettings().ui.animations;
    row.scrollIntoView?.({ block: "center", behavior: smooth ? "smooth" : "auto" });
    row.classList.remove("flash");
    void row.offsetWidth;
    row.classList.add("flash");
    row.focus({ preventScroll: true });
    setTimeout(() => row.classList.remove("flash"), 1600);
  }

  focusSearch(): void {
    if (!this.isOpen) this.setOpen(true);
    this.search.focus();
  }

  /** Esc pressed: clears an active search first; returns true when it did. */
  consumeEscape(): boolean {
    if (this.search.hasQuery || isFocused(this.search.input)) {
      this.search.clear();
      this.search.input.blur();
      return true;
    }
    return false;
  }

  private describeValue(path: string): string {
    if (path.startsWith("keybinds.")) return formatKey(String(getByPath(this.ctx.getSettings(), path) ?? ""));
    const def = findDef(path);
    const v = getByPath(this.ctx.getSettings(), path);
    if (!def) return "";
    switch (def.kind) {
      case "toggle":
        return v ? "On" : "Off";
      case "slider":
        return formatNumber(Number(v), def.step, def.unit);
      case "select":
        return def.options.find((o) => o.value === v)?.label ?? String(v);
      case "color":
        return String(v);
      default:
        return "";
    }
  }

  // ───────────────────────── Keyboard ─────────────────────────

  /** Menu keyboard navigation. Returns true when the key was handled. */
  handleKey(e: KeyboardEvent): boolean {
    if (!this.isOpen || this.controlCtx.keys.isActive) return false;
    const active = activeElementOf(this.shadow);
    if ((e.ctrlKey || e.metaKey) && e.code === "KeyF") {
      this.focusSearch();
      return true;
    }
    if (isTypingTarget(active)) return false;
    if (e.key === "/") {
      this.focusSearch();
      return true;
    }
    if (e.key === "PageDown" || e.key === "PageUp") {
      this.openTab(stepTab(this.activeTab, e.key === "PageDown" ? 1 : -1));
      return true;
    }
    if (e.altKey && /^Digit[1-9]$/.test(e.code)) {
      const tab = TABS[Number(e.code.slice(5)) - 1];
      if (tab) this.openTab(tab.id);
      return true;
    }
    const navBtn = active instanceof HTMLElement && active.classList.contains("th-nav-btn") ? active : null;
    if (navBtn && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      const next = stepTab(navBtn.dataset.tab!, e.key === "ArrowDown" ? 1 : -1);
      this.openTab(next);
      this.nav.querySelector<HTMLElement>(`.th-nav-btn[data-tab="${next}"]`)?.focus();
      return true;
    }
    const row = active instanceof HTMLElement ? (active.closest(".th-row") as HTMLElement | null) : null;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      this.moveRowFocus(row, e.key === "ArrowDown" ? 1 : -1);
      return true;
    }
    if (!row || row !== active) return false;
    const control = this.rowControls.get(row);
    if (!control) return false;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      control.adjust(e.key === "ArrowRight" ? 1 : -1);
      return true;
    }
    if (e.key === "Enter" || e.key === " ") {
      control.activate();
      return true;
    }
    if (e.key === "p" || e.key === "P") {
      this.controlCtx.toggleFavorite(control.path);
      return true;
    }
    return false;
  }

  private moveRowFocus(current: HTMLElement | null, dir: 1 | -1): void {
    const page = this.pages.get(this.activeTab);
    if (!page) return;
    const rows = Array.from(page.el.querySelectorAll<HTMLElement>(".th-row")).filter((r) => r.offsetParent !== null || r.isConnected);
    if (rows.length === 0) return;
    const idx = current ? rows.indexOf(current) : -1;
    const next = idx < 0 ? rows[dir > 0 ? 0 : rows.length - 1]! : rows[Math.max(0, Math.min(rows.length - 1, idx + dir))]!;
    next.focus({ preventScroll: true });
    next.scrollIntoView?.({ block: "nearest" });
  }

  // ───────────────────────── Sync / live ─────────────────────────

  /** Re-reads every control and window option from settings. */
  syncAll(): void {
    const s: ThalorSettings = this.ctx.getSettings();
    if (s.ui.favorites.join("|") !== this.favoritesKey) this.renderFavorites();
    for (const page of this.pages.values()) {
      for (const c of page.controls) c.sync();
      for (const p of page.panels) p.sync?.();
    }
    const panel = this.window.panel;
    const win = this.window.win;
    win.classList.toggle("compact", s.ui.compact);
    win.classList.toggle("no-desc", !s.ui.showDescriptions);
    win.classList.toggle("transparent", s.visuals.menuTransparency);
    this.window.root.classList.toggle("no-anim", !s.ui.animations);
    panel.classList.toggle("perf", s.visuals.performanceMode);
    this.compactBtn.classList.toggle("on", s.ui.compact);
    this.quickLegit.classList.toggle("on", s.combat.legitMode);
    this.quickPerf.classList.toggle("on", s.visuals.performanceMode);
    const activeId = this.ctx.profiles.activeId;
    const active = activeId ? this.ctx.profiles.list().find((p) => p.id === activeId) : undefined;
    this.profileLabel.textContent = active ? `Profile · ${active.name}` : "No profile loaded";
    if (this.isOpen) this.window.applyGeometry();
  }

  private updatePanels(): void {
    const page = this.pages.get(this.activeTab);
    for (const p of page?.panels ?? []) p.update?.();
  }

  /** Live values (~7 Hz) while open. */
  update(): void {
    if (!this.isOpen) return;
    const connected = this.ctx.protocol.isConnected();
    this.wsPill.textContent = connected ? "WS · LIVE" : "WS · WAITING";
    this.wsPill.dataset.tone = connected ? "good" : "warn";
    const snap = this.ctx.api.stats.getSnapshot();
    this.kdPill.textContent = `K/D ${snap.kdRatio.toFixed(2)} · ${snap.currentStreak} streak`;
    this.updatePanels();
  }

  showUpdate(res: UpdateCheckResult): void {
    if (res.updateAvailable && res.remoteVersion) {
      this.banner.hidden = false;
      this.banner.textContent = "";
      const link = h("a", { class: "th-btn th-btn-success", href: res.downloadUrl, target: "_blank", rel: "noopener", text: "Install update" });
      this.banner.append(h("span", { text: `Thalor v${res.remoteVersion} is available (you have v${res.currentVersion}).` }), link);
    } else {
      this.banner.hidden = true;
    }
    this.updatePanels();
  }
}
