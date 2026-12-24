/** Human-readable label for a KeyboardEvent.code / "MouseN" binding. */
export function formatKey(code: string): string {
  if (!code) return "NONE";
  if (code.startsWith("Mouse")) {
    const idx = code.slice(5);
    const map: Record<string, string> = { "0": "LMB", "1": "MMB", "2": "RMB", "3": "MB4", "4": "MB5" };
    return map[idx] || `M${idx}`;
  }
  return code
    .replace(/^Key/, "")
    .replace(/^Digit/, "")
    .replace(/^Numpad/, "NUM ")
    .replace(/^Arrow/, "ARR ")
    .replace("ShiftLeft", "L-SHIFT")
    .replace("ShiftRight", "R-SHIFT")
    .replace("ControlLeft", "L-CTRL")
    .replace("ControlRight", "R-CTRL")
    .replace("AltLeft", "L-ALT")
    .replace("AltRight", "R-ALT")
    .replace("Escape", "ESC")
    .toUpperCase();
}
