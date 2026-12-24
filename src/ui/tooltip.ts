import { h } from "./dom.js";

/**
 * One shared tooltip for the whole shadow root. Any element with `data-tip` shows it on hover
 * or keyboard focus after a short delay.
 */
export class Tooltip {
  private readonly el: HTMLDivElement;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private current: HTMLElement | null = null;

  constructor(private readonly root: ShadowRoot | HTMLElement) {
    this.el = h("div", { class: "th-tooltip", role: "tooltip" });
    root.appendChild(this.el);
    root.addEventListener("pointerover", (e) => this.onOver(e as PointerEvent));
    root.addEventListener("pointerout", (e) => this.onOut(e as PointerEvent));
    root.addEventListener("focusin", (e) => this.onOver(e as FocusEvent));
    root.addEventListener("focusout", () => this.hide());
    root.addEventListener("pointerdown", () => this.hide());
  }

  private findTarget(e: Event): HTMLElement | null {
    const path = e.composedPath();
    for (const n of path) {
      if (n instanceof HTMLElement && n.dataset.tip) return n;
      if (n === this.root) break;
    }
    return null;
  }

  private onOver(e: Event): void {
    const target = this.findTarget(e);
    if (!target || target === this.current) return;
    this.current = target;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.show(target), 380);
  }

  private onOut(e: PointerEvent): void {
    const to = e.relatedTarget as Node | null;
    if (this.current && to && this.current.contains(to)) return;
    this.hide();
  }

  private show(target: HTMLElement): void {
    const text = target.dataset.tip;
    if (!text || !target.isConnected) return;
    this.el.textContent = text;
    this.el.classList.add("show");
    const r = target.getBoundingClientRect();
    const tw = this.el.offsetWidth;
    const th = this.el.offsetHeight;
    let x = r.left + r.width / 2 - tw / 2;
    let y = r.top - th - 8;
    if (y < 6) y = r.bottom + 8;
    x = Math.max(6, Math.min(window.innerWidth - tw - 6, x));
    this.el.style.left = `${Math.round(x)}px`;
    this.el.style.top = `${Math.round(y)}px`;
  }

  hide(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.current = null;
    this.el.classList.remove("show");
  }
}
