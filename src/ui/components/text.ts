import { h, isFocused } from "../dom.js";
import { createRow } from "./row.js";
import type { Control, ControlContext, RowMeta } from "./types.js";

export function createText(meta: RowMeta, maxLength: number, ctx: ControlContext): Control {
  const input = h("input", { type: "text", class: "th-input", maxlength: maxLength, spellcheck: "false", "aria-label": meta.label, tabindex: "-1" });
  const r = createRow(meta, input, ctx);
  input.addEventListener("input", () => ctx.set(meta.path, input.value, { transient: true }));
  input.addEventListener("change", () => ctx.set(meta.path, input.value));
  return {
    path: meta.path,
    row: r.row,
    sync: () => {
      if (!isFocused(input)) input.value = String(ctx.get(meta.path) ?? "");
      r.syncState();
    },
    activate: () => input.focus(),
    adjust: () => {},
  };
}

/** A fixed-length list of short strings (e.g. Auto Chat messages). */
export function createTextList(meta: RowMeta, maxLength: number, ctx: ControlContext): Control {
  const list = () => (Array.isArray(ctx.get(meta.path)) ? [...(ctx.get(meta.path) as string[])] : []);
  const count = Math.max(1, list().length || 4);
  const inputs = Array.from({ length: count }, (_, i) =>
    h("input", { type: "text", class: "th-input", maxlength: maxLength, placeholder: `Message ${i + 1}`, spellcheck: "false", "aria-label": `${meta.label} ${i + 1}`, tabindex: "-1" }),
  );
  const wrap = h("div", { class: "th-textlist" }, ...inputs);
  const r = createRow(meta, wrap, ctx);
  r.row.classList.add("th-row-tall");
  inputs.forEach((input, i) => {
    const commit = (transient: boolean) => {
      const next = list();
      while (next.length < count) next.push("");
      next[i] = input.value;
      ctx.set(meta.path, next, { transient });
    };
    input.addEventListener("input", () => commit(true));
    input.addEventListener("change", () => commit(false));
  });
  return {
    path: meta.path,
    row: r.row,
    sync: () => {
      const values = list();
      inputs.forEach((input, i) => {
        if (!isFocused(input)) input.value = values[i] ?? "";
      });
      r.syncState();
    },
    activate: () => inputs[0]?.focus(),
    adjust: () => {},
  };
}
