import { h } from "../dom.js";

/** Standard card chrome used by settings groups and custom panels. */
export function card(title: string, ...body: Array<Node | null | false>): { el: HTMLElement; head: HTMLElement; body: HTMLElement } {
  const head = h("div", { class: "th-card-head" }, h("span", { class: "th-card-title", text: title }));
  const bodyEl = h("div", { class: "th-card-body" }, ...body);
  const el = h("section", { class: "th-card" }, head, bodyEl);
  return { el, head, body: bodyEl };
}

export function button(label: string, variant: "primary" | "secondary" | "danger" | "success" | "ghost" = "primary", extra: Record<string, string> = {}): HTMLButtonElement {
  return h("button", { class: `th-btn th-btn-${variant}`, type: "button", text: label, ...extra });
}

export function stat(label: string): { el: HTMLElement; value: HTMLElement } {
  const value = h("div", { class: "th-stat-v", text: "–" });
  return { el: h("div", { class: "th-stat" }, h("div", { class: "th-stat-k", text: label }), value), value };
}

/**
 * Two-step confirm for destructive buttons: first click arms ("Confirm?"), second click within
 * 3 s runs the action.
 */
export function confirmButton(label: string, confirmLabel: string, onConfirm: () => void, variant: "danger" | "secondary" = "danger"): HTMLButtonElement {
  const btn = button(label, variant);
  let armedTimer: ReturnType<typeof setTimeout> | null = null;
  btn.addEventListener("click", () => {
    if (armedTimer) {
      clearTimeout(armedTimer);
      armedTimer = null;
      btn.textContent = label;
      btn.classList.remove("armed");
      onConfirm();
      return;
    }
    btn.textContent = confirmLabel;
    btn.classList.add("armed");
    armedTimer = setTimeout(() => {
      armedTimer = null;
      btn.textContent = label;
      btn.classList.remove("armed");
    }, 3000);
  });
  return btn;
}
