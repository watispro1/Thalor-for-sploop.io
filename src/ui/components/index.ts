import type { KeybindDef, SettingDef } from "../../settings/index.js";
import { keybindPath } from "../../settings/index.js";
import { createColor } from "./color.js";
import { createKeybind } from "./keybind.js";
import { createSelect } from "./select.js";
import { createSlider } from "./slider.js";
import { createText, createTextList } from "./text.js";
import { createToggle } from "./toggle.js";
import type { Control, ControlContext } from "./types.js";

export { KeyCapture } from "./keybind.js";
export type { Control, ControlContext } from "./types.js";

/** Renders any schema setting definition into a row control. */
export function createSettingControl(def: SettingDef, ctx: ControlContext): Control {
  const meta = { path: def.path, label: def.label, description: def.description, badge: def.badge, requires: def.requires };
  switch (def.kind) {
    case "toggle":
      return createToggle(meta, ctx);
    case "slider":
      return createSlider(meta, def, ctx);
    case "select":
      return createSelect(meta, def.options, ctx);
    case "color":
      return createColor(meta, ctx);
    case "text":
      return createText(meta, def.maxLength, ctx);
    case "textList":
      return createTextList(meta, def.maxLength, ctx);
  }
}

export function createKeybindControl(def: KeybindDef, ctx: ControlContext): Control {
  return createKeybind({ id: def.id, path: keybindPath(def.id), label: def.label, description: def.description }, ctx);
}
