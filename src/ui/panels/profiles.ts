import { MAX_PROFILE_NAME, parseSettingsImport, ProfileError, serializeSettings, type ProfileMeta } from "../../settings/index.js";
import { downloadJson, h, readJsonFile } from "../dom.js";
import { button, card, confirmButton } from "./card.js";
import type { PanelContext, PanelFactory } from "./types.js";

function slug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "profile";
}

function relTime(ts: number): string {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(ts).toLocaleDateString();
}

function guard(ctx: PanelContext, fn: () => void): void {
  try {
    fn();
  } catch (err) {
    ctx.notify("error", "Profiles", err instanceof ProfileError ? err.message : "Something went wrong.", 2600);
  }
}

export const profilesPanel: PanelFactory = (ctx) => {
  const nameInput = h("input", { type: "text", class: "th-input", maxlength: MAX_PROFILE_NAME, placeholder: "New profile name", spellcheck: "false" });
  const create = button("Save current as new", "primary");
  const list = h("div", { class: "th-profiles" });
  const c = card("Profiles", h("div", { class: "th-profile-create" }, nameInput, create), list);
  c.el.classList.add("th-card-wide");

  let renaming: string | null = null;

  const render = () => {
    const profiles = ctx.profiles.list();
    list.textContent = "";
    if (profiles.length === 0) {
      list.append(h("div", { class: "th-empty", text: "No profiles yet. Name one above to save your current setup." }));
      return;
    }
    for (const p of profiles) list.append(renderItem(p));
  };

  const renderItem = (p: ProfileMeta): HTMLElement => {
    const active = ctx.profiles.activeId === p.id;
    const item = h("div", { class: `th-profile${active ? " active" : ""}`, "data-profile": p.id });
    if (renaming === p.id) {
      const input = h("input", { type: "text", class: "th-input", maxlength: MAX_PROFILE_NAME, value: p.name, spellcheck: "false", "aria-label": "Profile name" });
      const ok = button("Save", "primary");
      const cancel = button("Cancel", "ghost");
      const commit = () =>
        guard(ctx, () => {
          const name = ctx.profiles.rename(p.id, input.value);
          renaming = null;
          render();
          ctx.notify("success", "Profile Renamed", `Renamed to “${name}”.`, 1800);
        });
      ok.addEventListener("click", commit);
      cancel.addEventListener("click", () => {
        renaming = null;
        render();
      });
      input.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter") commit();
        if (e.key === "Escape") {
          renaming = null;
          render();
        }
      });
      item.append(h("div", { class: "th-profile-main" }, input), h("div", { class: "th-actions" }, ok, cancel));
      setTimeout(() => {
        input.focus();
        input.select();
      }, 0);
      return item;
    }

    const load = button(active ? "Reload" : "Load", active ? "secondary" : "primary");
    const overwrite = confirmButton("Overwrite", "Confirm?", () =>
      guard(ctx, () => {
        ctx.profiles.save(p.id, ctx.getSettings());
        render();
        ctx.notify("success", "Profile Saved", `Saved current settings to “${p.name}”.`, 2000);
      }), "secondary");
    const rename = button("Rename", "ghost");
    const dup = button("Duplicate", "ghost");
    const exp = button("Export", "ghost");
    const del = confirmButton("Delete", "Delete?", () =>
      guard(ctx, () => {
        ctx.profiles.delete(p.id);
        render();
        ctx.notify("warning", "Profile Deleted", `Deleted “${p.name}”.`, 2000);
      }));

    load.addEventListener("click", () =>
      guard(ctx, () => {
        ctx.applySettings(ctx.profiles.load(p.id, ctx.getSettings()));
        render();
        ctx.notify("success", "Profile Loaded", `Loaded “${p.name}”.`, 2000);
      }));
    rename.addEventListener("click", () => {
      renaming = p.id;
      render();
    });
    dup.addEventListener("click", () =>
      guard(ctx, () => {
        const copy = ctx.profiles.duplicate(p.id);
        render();
        ctx.notify("success", "Profile Duplicated", `Created “${copy.name}”.`, 2000);
      }));
    exp.addEventListener("click", () =>
      guard(ctx, () => downloadJson(`thalor-profile-${slug(p.name)}.json`, ctx.profiles.exportProfile(p.id))));

    item.append(
      h(
        "div",
        { class: "th-profile-main" },
        h("div", { class: "th-profile-name" }, h("span", { text: p.name }), active ? h("span", { class: "th-chip th-chip-active", text: "Active" }) : null),
        h("div", { class: "th-profile-meta", text: `Updated ${relTime(p.updatedAt)}` }),
      ),
      h("div", { class: "th-actions" }, load, overwrite, rename, dup, exp, del),
    );
    return item;
  };

  const doCreate = () =>
    guard(ctx, () => {
      const p = ctx.profiles.create(nameInput.value || `Profile ${ctx.profiles.list().length + 1}`, ctx.getSettings());
      nameInput.value = "";
      render();
      ctx.notify("success", "Profile Created", `Saved current settings as “${p.name}”.`, 2000);
    });
  create.addEventListener("click", doCreate);
  nameInput.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") doCreate();
  });

  const listKey = () => `${ctx.profiles.activeId}|${ctx.profiles.list().map((p) => `${p.id}:${p.name}:${p.updatedAt}`).join(",")}`;
  let lastKey = "";
  const renderIfChanged = () => {
    const key = listKey();
    if (key === lastKey || renaming) return;
    lastKey = key;
    render();
  };
  renderIfChanged();
  return { el: c.el, sync: renderIfChanged, update: renderIfChanged };
};

export const backupPanel: PanelFactory = (ctx) => {
  const file = h("input", { type: "file", accept: ".json,application/json", hidden: true });
  let mode: "apply" | "profile" = "apply";
  const exportBtn = button("Export current", "primary");
  const importApply = button("Import & apply", "secondary");
  const importProfile = button("Import as profile", "secondary");
  const reset = confirmButton("Reset to defaults", "Really reset?", () => {
    ctx.applySettings(ctx.resetAllSettings());
    ctx.notify("warning", "Settings Reset", "Restored all Thalor defaults.", 2500);
  });

  exportBtn.addEventListener("click", () => {
    downloadJson("thalor-settings.json", serializeSettings(ctx.getSettings()));
    ctx.notify("success", "Exported", "Saved thalor-settings.json", 2000);
  });
  importApply.addEventListener("click", () => {
    mode = "apply";
    file.click();
  });
  importProfile.addEventListener("click", () => {
    mode = "profile";
    file.click();
  });
  file.addEventListener("change", async () => {
    const f = file.files?.[0];
    file.value = "";
    if (!f) return;
    try {
      const json = await readJsonFile(f);
      const fallback = f.name.replace(/\.json$/i, "").replace(/^thalor-(profile-|settings)?/, "") || "Imported";
      if (mode === "profile") {
        const p = ctx.profiles.importProfile(json, fallback);
        ctx.commit();
        ctx.notify("success", "Imported", `Added profile “${p.name}”.`, 2400);
      } else {
        const { settings } = parseSettingsImport(json, fallback);
        settings.ui = ctx.getSettings().ui;
        ctx.applySettings(settings);
        ctx.notify("success", "Imported", "Settings imported and applied (older versions are upgraded automatically).", 2800);
      }
    } catch (err) {
      ctx.notify("error", "Import Failed", err instanceof ProfileError ? err.message : "That file is not valid Thalor JSON.", 3000);
    }
  });

  const c = card(
    "Backup & Reset",
    h("p", { class: "th-card-note", text: "Files from any Thalor version can be imported; they are migrated to the current format." }),
    h("div", { class: "th-actions" }, exportBtn, importApply, importProfile, reset),
    file,
  );
  c.el.classList.add("th-card-wide");
  return { el: c.el };
};
