import { THEMES, type ThemePreset } from "../constants.js";

export function getTheme(id: string): ThemePreset {
  return THEMES[id] ?? THEMES.violet!;
}

/** "#8b5cf6" → "139, 92, 246" (falls back to violet for anything unparsable). */
export function hexToRgbTriplet(hex: string): string {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return "139, 92, 246";
  let v = m[1]!;
  if (v.length === 3) v = v.split("").map((c) => c + c).join("");
  const n = parseInt(v, 16);
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
}

/** CSS custom properties shared by the menu, HUD and toasts. */
export function themeVars(theme: ThemePreset): Record<string, string> {
  return {
    "--th-accent": theme.accent,
    "--th-accent-hi": theme.hi,
    "--th-border": theme.border,
    "--th-accent-rgb": hexToRgbTriplet(theme.accent),
  };
}

export function applyThemeVars(el: HTMLElement, themeId: string): ThemePreset {
  const theme = getTheme(themeId);
  for (const [k, v] of Object.entries(themeVars(theme))) el.style.setProperty(k, v);
  return theme;
}
