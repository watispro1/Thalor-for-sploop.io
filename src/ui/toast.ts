import { h } from "./dom.js";

export type ToastType = "info" | "success" | "warning" | "error";

const GLYPH: Record<ToastType, string> = { info: "i", success: "✓", warning: "!", error: "×" };
const MAX_TOASTS = 5;

/** Stacked, themed toast notifications. Click a toast to dismiss it. */
export class Toasts {
  private readonly container: HTMLDivElement;

  constructor(root: ShadowRoot | HTMLElement) {
    this.container = h("div", { class: "th-toasts", "aria-live": "polite" });
    root.appendChild(this.container);
  }

  show(type: ToastType, title: string, desc: string, duration = 3000): void {
    while (this.container.childElementCount >= MAX_TOASTS) this.container.firstElementChild?.remove();
    const bar = h("div", { class: "th-toast-bar" });
    bar.style.animationDuration = `${duration}ms`;
    const card = h(
      "div",
      { class: `th-toast th-toast-${type}`, role: "status" },
      h("div", { class: "th-toast-icon", text: GLYPH[type] }),
      h("div", { class: "th-toast-body" }, h("div", { class: "th-toast-title", text: title }), h("div", { class: "th-toast-desc", text: desc })),
      bar,
    );
    const dismiss = () => {
      card.classList.remove("show");
      setTimeout(() => card.remove(), 220);
    };
    card.addEventListener("click", dismiss);
    this.container.appendChild(card);
    requestAnimationFrame(() => card.classList.add("show"));
    setTimeout(dismiss, duration);
  }
}
