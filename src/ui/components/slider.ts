import { clamp, formatNumber, h } from "../dom.js";
import { createRow } from "./row.js";
import type { Control, ControlContext, RowMeta } from "./types.js";

export interface SliderSpec {
  min: number;
  max: number;
  step: number;
  unit?: string;
}

/** Snaps to the slider's step grid and avoids float noise (0.1 + 0.2). */
export function snapToStep(value: number, spec: SliderSpec): number {
  const steps = Math.round((value - spec.min) / spec.step);
  const v = spec.min + steps * spec.step;
  const decimals = (String(spec.step).split(".")[1] || "").length;
  return Number(clamp(v, spec.min, spec.max).toFixed(decimals));
}

export function createSlider(meta: RowMeta, spec: SliderSpec, ctx: ControlContext): Control {
  const input = h("input", {
    type: "range",
    class: "th-range",
    min: spec.min,
    max: spec.max,
    step: spec.step,
    "aria-label": meta.label,
    tabindex: "-1",
  });
  const out = h("output", { class: "th-range-val" });
  const wrap = h("div", { class: "th-range-wrap" }, input, out);
  const r = createRow(meta, wrap, ctx);

  const paint = (v: number) => {
    const pct = ((clamp(v, spec.min, spec.max) - spec.min) / (spec.max - spec.min || 1)) * 100;
    input.style.setProperty("--fill", `${pct}%`);
    out.textContent = formatNumber(v, spec.step, spec.unit);
  };
  input.addEventListener("input", () => {
    const v = snapToStep(Number(input.value), spec);
    paint(v);
    ctx.set(meta.path, v, { transient: true });
  });
  input.addEventListener("change", () => ctx.set(meta.path, snapToStep(Number(input.value), spec)));

  const current = () => Number(ctx.get(meta.path));
  return {
    path: meta.path,
    row: r.row,
    sync: () => {
      const v = current();
      input.value = String(v);
      paint(v);
      r.syncState();
    },
    activate: () => input.focus(),
    adjust: (dir) => ctx.set(meta.path, snapToStep(current() + dir * spec.step, spec)),
  };
}
