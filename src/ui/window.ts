import type { MenuRect } from "../settings/index.js";
import { h } from "./dom.js";
import { clampToViewport, MENU_DEFAULT_H, MENU_DEFAULT_W, MENU_MIN_H, MENU_MIN_W, resolveMenuRect } from "./geometry.js";
import { ICONS } from "./icons.js";

export interface MenuWindowOptions {
  getRect: () => MenuRect | null;
  saveRect: (rect: MenuRect) => void;
  getScale: () => number;
  onRequestClose: () => void;
}

/**
 * The floating menu window: backdrop, open/close animation, drag by the header, resize from the
 * corner, scale, and a remembered position/size.
 */
export class MenuWindow {
  readonly root: HTMLDivElement;
  readonly win: HTMLDivElement;
  readonly panel: HTMLDivElement;
  private readonly backdrop: HTMLDivElement;
  private readonly grip: HTMLDivElement;
  private rect: MenuRect = { x: 0, y: 0, w: 0, h: 0 };

  constructor(parent: ShadowRoot | HTMLElement, private readonly opts: MenuWindowOptions) {
    this.backdrop = h("div", { class: "th-backdrop" });
    this.panel = h("div", { class: "th-panel", role: "dialog", "aria-label": "Thalor menu", "aria-modal": "true" });
    this.grip = h("div", { class: "th-grip", "data-tip": "Drag to resize · double-click to reset size", html: ICONS.grip });
    this.win = h("div", { class: "th-window" }, this.panel, this.grip);
    this.root = h("div", { class: "th-menu-root", "aria-hidden": "true" }, this.backdrop, this.win);
    parent.appendChild(this.root);

    this.backdrop.addEventListener("pointerdown", () => opts.onRequestClose());
    this.bindResize();
    window.addEventListener("resize", () => this.applyGeometry());
  }

  get isOpen(): boolean {
    return this.root.classList.contains("open");
  }

  setOpen(open: boolean): void {
    if (open) this.applyGeometry();
    this.root.classList.toggle("open", open);
    this.root.setAttribute("aria-hidden", String(!open));
  }

  /** Re-reads saved rect + scale and positions the window. */
  applyGeometry(): void {
    const scale = this.opts.getScale();
    this.rect = resolveMenuRect(this.opts.getRect(), { w: window.innerWidth, h: window.innerHeight }, scale);
    this.paint();
  }

  private paint(): void {
    const scale = this.opts.getScale();
    const s = this.win.style;
    s.left = `${this.rect.x}px`;
    s.top = `${this.rect.y}px`;
    s.width = `${this.rect.w}px`;
    s.height = `${this.rect.h}px`;
    s.transform = scale === 1 ? "" : `scale(${scale})`;
  }

  private save(): void {
    this.opts.saveRect({ ...this.rect });
  }

  /** Makes `handle` drag the window (ignores presses on buttons/inputs inside it). */
  setDragHandle(handle: HTMLElement): void {
    let drag: { dx: number; dy: number } | null = null;
    handle.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      const t = e.target as HTMLElement;
      if (t.closest("button, input, select, textarea, a, .th-search")) return;
      drag = { dx: e.clientX - this.rect.x, dy: e.clientY - this.rect.y };
      handle.setPointerCapture?.(e.pointerId);
      this.win.classList.add("moving");
      e.preventDefault();
    });
    handle.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const scale = this.opts.getScale();
      const c = clampToViewport(
        { x: e.clientX - drag.dx, y: e.clientY - drag.dy, w: this.rect.w * scale, h: this.rect.h * scale },
        { w: window.innerWidth, h: window.innerHeight },
        0,
      );
      this.rect.x = c.x;
      this.rect.y = c.y;
      this.paint();
    });
    const end = () => {
      if (!drag) return;
      drag = null;
      this.win.classList.remove("moving");
      this.save();
    };
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
    handle.addEventListener("dblclick", (e) => {
      if ((e.target as HTMLElement).closest("button, input, select, textarea, a, .th-search")) return;
      // Re-centre, keep size.
      this.opts.saveRect({ ...this.rect, x: (window.innerWidth - this.rect.w * this.opts.getScale()) / 2, y: (window.innerHeight - this.rect.h * this.opts.getScale()) / 2 });
      this.applyGeometry();
      this.save();
    });
  }

  private bindResize(): void {
    let start: { x: number; y: number; w: number; h: number } | null = null;
    this.grip.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      start = { x: e.clientX, y: e.clientY, w: this.rect.w, h: this.rect.h };
      this.grip.setPointerCapture?.(e.pointerId);
      this.win.classList.add("resizing");
      e.preventDefault();
      e.stopPropagation();
    });
    this.grip.addEventListener("pointermove", (e) => {
      if (!start) return;
      const scale = this.opts.getScale();
      const maxW = (window.innerWidth - this.rect.x) / scale;
      const maxH = (window.innerHeight - this.rect.y) / scale;
      this.rect.w = Math.round(Math.max(MENU_MIN_W, Math.min(maxW, start.w + (e.clientX - start.x) / scale)));
      this.rect.h = Math.round(Math.max(MENU_MIN_H, Math.min(maxH, start.h + (e.clientY - start.y) / scale)));
      this.paint();
    });
    const end = () => {
      if (!start) return;
      start = null;
      this.win.classList.remove("resizing");
      this.save();
    };
    this.grip.addEventListener("pointerup", end);
    this.grip.addEventListener("pointercancel", end);
    this.grip.addEventListener("dblclick", () => {
      this.opts.saveRect({ ...this.rect, w: MENU_DEFAULT_W, h: MENU_DEFAULT_H });
      this.applyGeometry();
      this.save();
    });
  }
}
