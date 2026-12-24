/** Pure layout math for the draggable menu window and HUD panels (unit-tested). */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Viewport {
  w: number;
  h: number;
}

export const MENU_MIN_W = 640;
export const MENU_MIN_H = 420;
export const MENU_DEFAULT_W = 980;
export const MENU_DEFAULT_H = 660;

/** Keeps a (scaled) rect fully on screen where possible, always keeping the top-left grabbable. */
export function clampToViewport(rect: Rect, vp: Viewport, margin = 0): Rect {
  const maxX = Math.max(margin, vp.w - rect.w - margin);
  const maxY = Math.max(margin, vp.h - rect.h - margin);
  return {
    ...rect,
    x: Math.round(Math.min(maxX, Math.max(margin, rect.x))),
    y: Math.round(Math.min(maxY, Math.max(margin, rect.y))),
  };
}

/**
 * The menu window rect in unscaled CSS px. A saved rect is clamped to fit; without one the window
 * is centred. `scale` is the menu scale (the window is drawn at w*scale × h*scale).
 */
export function resolveMenuRect(saved: Rect | null, vp: Viewport, scale: number): Rect {
  const maxW = Math.max(MENU_MIN_W, (vp.w - 16) / scale);
  const maxH = Math.max(MENU_MIN_H, (vp.h - 16) / scale);
  const w = Math.round(Math.min(maxW, Math.max(MENU_MIN_W, saved?.w ?? MENU_DEFAULT_W)));
  const h = Math.round(Math.min(maxH, Math.max(MENU_MIN_H, saved?.h ?? MENU_DEFAULT_H)));
  const x = saved ? saved.x : (vp.w - w * scale) / 2;
  const y = saved ? saved.y : (vp.h - h * scale) / 2;
  const clamped = clampToViewport({ x, y, w: w * scale, h: h * scale }, vp, 0);
  return { x: clamped.x, y: clamped.y, w, h };
}

export interface SnapResult {
  x: number;
  y: number;
  /** Guide lines to draw: vertical lines at these x values, horizontal at these y values. */
  guidesX: number[];
  guidesY: number[];
}

/**
 * Snaps a dragged rect (already scaled to on-screen size) to viewport edges (with a margin),
 * the viewport centre lines, and the edges of other HUD rects. Each axis snaps independently to
 * the closest candidate within `threshold` px.
 */
export function snapRect(rect: Rect, vp: Viewport, others: Rect[], threshold = 10, margin = 8, gap = 6): SnapResult {
  const xs: Array<{ value: number; guide: number }> = [
    { value: margin, guide: margin },
    { value: vp.w - rect.w - margin, guide: vp.w - margin },
    { value: vp.w / 2 - rect.w / 2, guide: vp.w / 2 },
  ];
  const ys: Array<{ value: number; guide: number }> = [
    { value: margin, guide: margin },
    { value: vp.h - rect.h - margin, guide: vp.h - margin },
    { value: vp.h / 2 - rect.h / 2, guide: vp.h / 2 },
  ];
  for (const o of others) {
    xs.push(
      { value: o.x, guide: o.x },
      { value: o.x + o.w - rect.w, guide: o.x + o.w },
      { value: o.x + o.w + gap, guide: o.x + o.w + gap / 2 },
      { value: o.x - rect.w - gap, guide: o.x - gap / 2 },
    );
    ys.push(
      { value: o.y, guide: o.y },
      { value: o.y + o.h - rect.h, guide: o.y + o.h },
      { value: o.y + o.h + gap, guide: o.y + o.h + gap / 2 },
      { value: o.y - rect.h - gap, guide: o.y - gap / 2 },
    );
  }
  const pick = (current: number, list: Array<{ value: number; guide: number }>) => {
    let best: { value: number; guide: number } | null = null;
    let bestDist = threshold + 0.001;
    for (const c of list) {
      const d = Math.abs(c.value - current);
      if (d < bestDist) {
        best = c;
        bestDist = d;
      }
    }
    return best;
  };
  // Clamp first so dragging past an edge still snaps to the margin.
  const inside = clampToViewport(rect, vp, 0);
  const sx = pick(inside.x, xs);
  const sy = pick(inside.y, ys);
  const snapped = clampToViewport({ ...rect, x: sx ? sx.value : inside.x, y: sy ? sy.value : inside.y }, vp, 0);
  return {
    x: snapped.x,
    y: snapped.y,
    guidesX: sx ? [Math.round(sx.guide)] : [],
    guidesY: sy ? [Math.round(sy.guide)] : [],
  };
}
