import { formatKey } from "../../settings/index.js";
import { h } from "../dom.js";
import { ICONS } from "../icons.js";
import { createRow } from "./row.js";
import type { Control, ControlContext, RowMeta } from "./types.js";

/** Codes that clear a binding instead of assigning it while capturing. */
export const CLEAR_CODES: ReadonlySet<string> = new Set(["Backspace", "Delete"]);

interface ActiveCapture {
  id: string;
  button: HTMLElement;
  assign: (code: string) => void;
  cancel: () => void;
}

/**
 * Global "press a key to bind" state. index.ts feeds raw key/mouse events in through
 * handleKey/handleMouse before any game binding runs.
 */
export class KeyCapture {
  private active: ActiveCapture | null = null;
  private cancelledButton: { button: HTMLElement; at: number } | null = null;

  get isActive(): boolean {
    return this.active !== null;
  }

  get activeId(): string | null {
    return this.active?.id ?? null;
  }

  start(capture: ActiveCapture): void {
    this.cancel();
    this.active = capture;
  }

  cancel(): void {
    const a = this.active;
    this.active = null;
    a?.cancel();
  }

  /** Returns true when the key was consumed by an active capture. */
  handleKey(code: string): boolean {
    const a = this.active;
    if (!a) return false;
    this.active = null;
    a.assign(CLEAR_CODES.has(code) ? "" : code);
    return true;
  }

  /**
   * Returns true when the mouse press was consumed. Left click never binds (the game owns LMB):
   * it cancels the capture, and is consumed only when it landed on the capturing button.
   * Right/middle/side buttons are bound.
   */
  handleMouse(button: number, path: ReadonlyArray<EventTarget>): boolean {
    const a = this.active;
    if (!a) return false;
    if (button === 0) {
      const onButton = path.includes(a.button);
      if (onButton) this.cancelledButton = { button: a.button, at: Date.now() };
      this.cancel();
      return onButton;
    }
    this.active = null;
    a.assign(`Mouse${button}`);
    return true;
  }

  /** True right after a left click on this button cancelled its capture (so the click doesn't restart it). */
  wasJustCancelled(button: HTMLElement): boolean {
    const c = this.cancelledButton;
    return !!c && c.button === button && Date.now() - c.at < 500;
  }
}

export function createKeybind(meta: RowMeta & { id: string }, ctx: ControlContext): Control {
  const btn = h("button", { class: "th-keybtn", type: "button", "aria-label": `${meta.label} binding`, tabindex: "-1" });
  const clear = h("button", { class: "th-key-clear", type: "button", "data-tip": "Unbind", "aria-label": `Unbind ${meta.label}`, html: ICONS.close });
  const wrap = h("div", { class: "th-key-wrap" }, btn, clear);
  const r = createRow(meta, wrap, ctx);
  r.row.classList.add("th-row-key");

  const render = () => {
    const code = String(ctx.get(meta.path) ?? "");
    const listening = ctx.keys.activeId === meta.id;
    btn.classList.toggle("listening", listening);
    btn.textContent = listening ? "Press a key…" : formatKey(code);
    btn.classList.toggle("unbound", !code && !listening);
    clear.hidden = !code;
    const conflicts = code ? ctx.keybindConflicts(meta.id) : [];
    btn.classList.toggle("conflict", conflicts.length > 0);
    if (conflicts.length > 0) btn.dataset.tip = `Also bound to: ${conflicts.join(", ")}`;
    else btn.dataset.tip = listening ? "Backspace clears · click to cancel" : "Click to rebind (keyboard or mouse)";
  };

  const startCapture = () => {
    ctx.keys.start({
      id: meta.id,
      button: btn,
      assign: (code) => ctx.set(meta.path, code),
      cancel: render,
    });
    render();
  };

  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (ctx.keys.wasJustCancelled(btn)) return;
    if (ctx.keys.activeId === meta.id) {
      ctx.keys.cancel();
      return;
    }
    startCapture();
  });
  clear.addEventListener("click", (e) => {
    e.stopPropagation();
    ctx.set(meta.path, "");
  });

  return {
    path: meta.path,
    row: r.row,
    sync: () => {
      render();
      r.syncState();
    },
    activate: startCapture,
    adjust: () => {},
  };
}
