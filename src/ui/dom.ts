/** Tiny DOM helpers shared by every UI module (no framework, no dependencies). */

export function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

type Attrs = Record<string, string | number | boolean | null | undefined>;
type Child = Node | string | null | undefined | false;

/**
 * Creates an element. `attrs` keys starting with "on" are ignored (attach listeners explicitly);
 * `class` sets className, `html` sets trusted innerHTML (icons only), booleans toggle attributes.
 */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === "class") el.className = String(value);
    else if (key === "html") el.innerHTML = String(value);
    else if (key === "text") el.textContent = String(value);
    else if (value === true) el.setAttribute(key, "");
    else el.setAttribute(key, String(value));
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child);
  }
  return el;
}

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/** Formats a slider value using the step's precision. */
export function formatNumber(value: number, step: number, unit?: string): string {
  const decimals = step < 1 ? Math.min(3, (String(step).split(".")[1] || "").length) : 0;
  const txt = value.toFixed(decimals);
  if (!unit) return txt;
  return unit === "×" ? `${txt}×` : `${txt} ${unit}`;
}

export function downloadJson(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function readJsonFile(file: File): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        resolve(JSON.parse(String(reader.result)));
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

/** True when `el` is the focused element of its (shadow) root. */
export function isFocused(el: HTMLElement): boolean {
  return activeElementOf(el.getRootNode() as ShadowRoot | Document) === el;
}

/** The focused element inside a (shadow) root, or null. Never throws. */
export function activeElementOf(root: ShadowRoot | Document): Element | null {
  try {
    return root.activeElement ?? null;
  } catch {
    return null;
  }
}
