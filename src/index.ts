import { createSploopAPI, type SploopAPI } from "sploop.io-api";
import { CombatEngine } from "./combat.js";
import { Hats, ItemType, STORAGE_NAMESPACE, THEMES, VERSION } from "./constants.js";
import { installSpinningSpikesHook, ThalorOverlay } from "./overlay.js";
import { createInitialState, hasSecondaryWeapon, SploopProtocolAdapter, type ThalorState } from "./protocol.js";
import {
  applyPreset,
  formatKey,
  loadSettings,
  resetSettings,
  saveSettings,
  type PresetName,
  type ThalorSettings,
} from "./settings.js";
import { ThalorUI } from "./ui.js";

function isTyping(): boolean {
  const el = document.activeElement;
  if (el) {
    if (el.id === "thalor-shadow-host") {
      const shadowActive = el.shadowRoot?.activeElement;
      if (shadowActive && (shadowActive.tagName === "INPUT" || shadowActive.tagName === "TEXTAREA")) {
        return true;
      }
    }
    const tag = el.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || (el as HTMLElement).isContentEditable) return true;
  }
  const chatWrap = document.getElementById("chat-wrapper");
  return Boolean(chatWrap && chatWrap.style.display === "block");
}

function bootstrap(): void {
  // 1. Initialize sploop.io-api (autoMountUi: false so Thalor's isolated Shadow UI owns the UI)
  const api: SploopAPI = createSploopAPI({
    namespace: STORAGE_NAMESPACE,
    packetFormat: "binary",
    commandPrefix: "!",
    autoMountUi: false,
  });

  const state: ThalorState = createInitialState();
  let settings: ThalorSettings = loadSettings(api.storage);
  const getSettings = () => settings;
  const persist = () => saveSettings(api.storage, settings);

  // Lazy-bound UI reference so protocol/combat can dispatch toasts safely
  let ui!: ThalorUI;
  let combat!: CombatEngine;

  const notify = (type: "info" | "warning" | "error", title: string, desc: string, ms?: number) => {
    ui?.notify(type, title, desc, ms);
  };

  // 2. Wire Sploop.io binary protocol adapter on top of sploop.io-api
  const protocol = new SploopProtocolAdapter({
    api,
    state,
    getSettings,
    notify,
    onCombatTick: () => combat?.tick(),
  });
  protocol.install();

  // 3. Create Combat Engine, Overlay Renderer, and Shadow-DOM UI
  combat = new CombatEngine({ state, getSettings, protocol, notify });
  const overlay = new ThalorOverlay(state, getSettings);
  ui = new ThalorUI({
    state,
    getSettings,
    replaceSettings: (next) => {
      settings = next;
    },
    persistSettings: persist,
    resetAllSettings: () => resetSettings(api.storage),
    protocol,
  });

  // 4. Register Thalor as a first-class mod inside sploop.io-api's ModManager
  api.mods.register({
    id: "thalor-core",
    name: "Thalor",
    version: VERSION,
    onTick() {
      state.stats.fps = api.loop.getFps();
    },
    onRender() {
      try {
        overlay.render();
      } catch (err) {
        console.warn("[Thalor] Overlay render error:", err);
      }
    },
  });

  // 5. Register Chat Commands via sploop.io-api's CommandRouter
  api.commands.register({
    name: "preset",
    permission: "self",
    description: "Switch preset (balanced | rage | legit)",
    handler: ([name]) => {
      if (name === "balanced" || name === "rage" || name === "legit") {
        applyPreset(settings, name as PresetName);
        persist();
        ui.syncAllUi();
        notify("info", "Preset", `Switched to ${name} via chat command.`, 2500);
      }
    },
  });

  api.commands.register({
    name: "theme",
    permission: "self",
    description: "Switch theme (violet | crimson | cyan | emerald | gold)",
    handler: ([name]) => {
      if (name && name in THEMES) {
        settings.visuals.theme = name;
        persist();
        ui.applyTheme();
        ui.syncAllUi();
        notify("info", "Theme", `Theme changed to ${THEMES[name]!.name}.`, 2500);
      }
    },
  });

  api.commands.register({
    name: "debug",
    permission: "self",
    description: "Toggle modder debug overlays",
    handler: () => {
      const next = !settings.debug.showHitboxes;
      settings.debug.showHitboxes = next;
      settings.debug.showRangeRings = next;
      settings.debug.showEntityLabels = next;
      settings.debug.showVelocityVectors = next;
      persist();
      ui.syncAllUi();
      notify("info", "Debug Overlays", next ? "Enabled all debug overlays." : "Disabled debug overlays.", 2200);
    },
  });

  api.commands.register({
    name: "help",
    permission: "self",
    description: "List Thalor chat commands",
    handler: () => {
      notify("info", "Thalor Commands", "!preset <balanced|rage|legit> | !theme <name> | !debug", 4500);
    },
  });

  // 6. Start sploop.io-api at document-start so WebSocket hook captures the game socket immediately
  api.start();
  installSpinningSpikesHook(getSettings);

  // 7. Unified Keyboard & Mouse Input Dispatch
  const triggerBindDown = (code: string, isRepeat: boolean) => {
    const kb = settings.keybinds;
    if (code === kb.toggleMenu && !isRepeat) {
      ui.toggleMenu();
      return;
    }
    if (state.menuOpen || isTyping()) return;

    if (code === kb.primary) {
      state.mainWeapon = ItemType.PRIMARY;
      return;
    }
    if (code === kb.secondary && hasSecondaryWeapon(state)) {
      state.mainWeapon = ItemType.SECONDARY;
      return;
    }

    if (code === kb.spike) combat.startMacro("spike", () => protocol.place(ItemType.SPIKE), () => combat.getPlacementInterval());
    if (code === kb.trap) combat.startMacro("trap", () => protocol.place(ItemType.TRAP), () => combat.getPlacementInterval());
    if (code === kb.windmill) combat.startMacro("windmill", () => protocol.place(ItemType.WINDMILL), () => combat.getPlacementInterval());
    if (code === kb.wall) combat.startMacro("wall", () => protocol.place(ItemType.WALL), () => combat.getPlacementInterval());
    if (code === kb.platform) combat.startMacro("platform", () => protocol.place(ItemType.PLATFORM), () => 80);
    if (code === kb.turret) combat.startMacro("turret", () => protocol.place(ItemType.TURRET), () => 120);
    if (code === kb.spawn) combat.startMacro("spawn", () => protocol.place(ItemType.SPAWN), () => 150);
    if (code === kb.heal) combat.startMacro("heal", () => protocol.place(ItemType.FOOD), () => 80);

    if (isRepeat) return;

    if (code === kb.fastBreak && !state.flags.fastBreaking) {
      state.flags.fastBreaking = true;
      protocol.equipHat(Hats.DEMOLIST, true);
      protocol.selectSlot(hasSecondaryWeapon(state) ? ItemType.SECONDARY : ItemType.PRIMARY);
      protocol.attack(state.mouse.angle);
    }

    if (code === kb.spikeInsta) {
      combat.executeSpikeInsta();
    }

    if (code === kb.autoAttack) {
      state.flags.autoAttackOn = !state.flags.autoAttackOn;
      protocol.autoAttack(state.flags.autoAttackOn);
    }

    const hatMap: Array<[string | undefined, number]> = [
      [kb.hatUnequip, Hats.UNEQUIP],
      [kb.hatBush, Hats.BUSH],
      [kb.hatBerserker, Hats.BERSERKER],
      [kb.hatJungle, Hats.JUNGLE],
      [kb.hatCrystal, Hats.CRYSTAL],
      [kb.hatSpike, Hats.SPIKE_GEAR],
      [kb.hatImmunity, Hats.IMMUNITY],
      [kb.hatBoost, Hats.BOOST],
      [kb.hatApple, Hats.APPLE],
      [kb.hatScuba, Hats.SCUBA],
      [kb.hatHood, Hats.HOOD],
      [kb.hatDemolist, Hats.DEMOLIST],
    ];
    for (const [bind, hatId] of hatMap) {
      if (bind && code === bind) {
        protocol.equipHat(hatId, true);
        break;
      }
    }
  };

  const triggerBindUp = (code: string) => {
    const kb = settings.keybinds;
    if (code === kb.spike) combat.stopMacro("spike");
    if (code === kb.trap) combat.stopMacro("trap");
    if (code === kb.windmill) combat.stopMacro("windmill");
    if (code === kb.wall) combat.stopMacro("wall");
    if (code === kb.platform) combat.stopMacro("platform");
    if (code === kb.turret) combat.stopMacro("turret");
    if (code === kb.spawn) combat.stopMacro("spawn");
    if (code === kb.heal) combat.stopMacro("heal");

    if (code === kb.fastBreak && state.flags.fastBreaking) {
      state.flags.fastBreaking = false;
      protocol.stopAttack();
      protocol.restoreWeapon();
      protocol.equipHat(state.player.previousHat || Hats.CRYSTAL, true);
    }
  };

  const attachInputs = () => {
    window.addEventListener("mousemove", (e) => {
      state.mouse.x = e.clientX;
      state.mouse.y = e.clientY;
      state.mouse.angle = Math.atan2(e.clientY - window.innerHeight / 2, e.clientX - window.innerWidth / 2);
    });

    window.addEventListener("blur", () => combat.stopAllMacros());

    window.addEventListener("keydown", (e) => {
      if (ui.rebindingButton) {
        e.preventDefault();
        e.stopPropagation();
        const keyName = ui.rebindingButton.dataset.keybind!;
        const newCode = e.code === "Backspace" ? "" : e.code;
        settings.keybinds[keyName] = newCode;
        persist();
        ui.rebindingButton.classList.remove("listening");
        ui.rebindingButton.textContent = formatKey(newCode);
        ui.rebindingButton = null;
        return;
      }
      triggerBindDown(e.code, e.repeat);
    });

    window.addEventListener("keyup", (e) => triggerBindUp(e.code));

    window.addEventListener("mousedown", (e) => {
      if (ui.rebindingButton) {
        const path = e.composedPath ? e.composedPath() : [];
        if (e.button === 0 && path.includes(ui.rebindingButton)) return;
        e.preventDefault();
        e.stopPropagation();
        const keyName = ui.rebindingButton.dataset.keybind!;
        const newCode = `Mouse${e.button}`;
        settings.keybinds[keyName] = newCode;
        persist();
        ui.rebindingButton.classList.remove("listening");
        ui.rebindingButton.textContent = formatKey(newCode);
        ui.rebindingButton = null;
        return;
      }
      if (e.button !== 0) {
        triggerBindDown(`Mouse${e.button}`, false);
      }
    });

    window.addEventListener("mouseup", (e) => {
      if (e.button !== 0) {
        triggerBindUp(`Mouse${e.button}`);
      }
    });
  };

  // 8. Expose DevTools handle for modders to inspect/test live
  (window as unknown as Record<string, unknown>).Thalor = {
    version: VERSION,
    api,
    state,
    getSettings,
    protocol,
    combat,
    overlay,
    ui,
  };

  const mountDom = () => {
    ui.init();
    overlay.mount();
    attachInputs();
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountDom);
  } else {
    mountDom();
  }
}

bootstrap();
