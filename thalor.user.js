// ==UserScript==
// @name         Thalor [Sploop.io]
// @namespace    https://github.com/watispro1/Thalor-for-sploop.io
// @version      2.12.1
// @description  Thalor — Modular Sploop.io utility, combat & modder-debug client powered by sploop.io-api v2
// @author       watispro1
// @match        *://sploop.io/*
// @icon         https://sploop.io/img/ui/favicon.png
// @run-at       document-start
// @grant        none
// @license      MIT
// @downloadURL  https://raw.githubusercontent.com/watispro1/Thalor-for-sploop.io/main/thalor.user.js
// @updateURL    https://raw.githubusercontent.com/watispro1/Thalor-for-sploop.io/main/thalor.user.js
// ==/UserScript==

"use strict";
(() => {
  // node_modules/sploop.io-api/dist/chunk-RH3EGHFD.mjs
  var EventBus = class {
    constructor() {
      this.listeners = /* @__PURE__ */ new Map();
    }
    on(event, listener) {
      let set = this.listeners.get(event);
      if (!set) {
        set = /* @__PURE__ */ new Set();
        this.listeners.set(event, set);
      }
      const wrapped = listener;
      set.add(wrapped);
      return () => this.off(event, listener);
    }
    once(event, listener) {
      const off = this.on(event, (payload) => {
        off();
        listener(payload);
      });
      return off;
    }
    off(event, listener) {
      const set = this.listeners.get(event);
      if (!set) return;
      set.delete(listener);
      if (set.size === 0) {
        this.listeners.delete(event);
      }
    }
    emit(event, payload) {
      const set = this.listeners.get(event);
      if (!set) return;
      for (const listener of [...set]) {
        listener(payload);
      }
    }
    listenerCount(event) {
      return this.listeners.get(event)?.size ?? 0;
    }
    clear(event) {
      if (event !== void 0) {
        this.listeners.delete(event);
      } else {
        this.listeners.clear();
      }
    }
  };
  var MemoryStorageBackend = class {
    constructor() {
      this.map = /* @__PURE__ */ new Map();
    }
    get length() {
      return this.map.size;
    }
    getItem(key) {
      return this.map.has(key) ? this.map.get(key) : null;
    }
    setItem(key, value) {
      this.map.set(key, value);
    }
    removeItem(key) {
      this.map.delete(key);
    }
    key(index) {
      return Array.from(this.map.keys())[index] ?? null;
    }
  };
  function resolveDefaultBackend() {
    try {
      if (typeof globalThis !== "undefined" && "localStorage" in globalThis && globalThis.localStorage) {
        const probe = "__sploop_api_probe__";
        globalThis.localStorage.setItem(probe, "1");
        globalThis.localStorage.removeItem(probe);
        return globalThis.localStorage;
      }
    } catch {
    }
    return new MemoryStorageBackend();
  }
  var StorageManager = class {
    constructor(namespace = "sploop-api", backend) {
      this.listeners = /* @__PURE__ */ new Map();
      this.prefix = `${namespace}:`;
      this.backend = backend ?? resolveDefaultBackend();
    }
    fullKey(key) {
      return `${this.prefix}${key}`;
    }
    get(key, fallback) {
      const raw = this.backend.getItem(this.fullKey(key));
      if (raw === null) return fallback;
      try {
        return JSON.parse(raw);
      } catch {
        return fallback;
      }
    }
    set(key, value) {
      this.backend.setItem(this.fullKey(key), JSON.stringify(value));
      const set = this.listeners.get(key);
      if (set) {
        for (const cb of [...set]) {
          cb(value, key);
        }
      }
    }
    remove(key) {
      this.backend.removeItem(this.fullKey(key));
    }
    keys() {
      const result = [];
      for (let i = 0; i < this.backend.length; i++) {
        const k = this.backend.key(i);
        if (k && k.startsWith(this.prefix)) {
          result.push(k.slice(this.prefix.length));
        }
      }
      return result;
    }
    reset() {
      for (const k of this.keys()) {
        this.backend.removeItem(this.fullKey(k));
      }
    }
    onChange(key, listener) {
      let set = this.listeners.get(key);
      if (!set) {
        set = /* @__PURE__ */ new Set();
        this.listeners.set(key, set);
      }
      const wrapped = listener;
      set.add(wrapped);
      return () => {
        set?.delete(wrapped);
        if (set && set.size === 0) {
          this.listeners.delete(key);
        }
      };
    }
    exportJSON() {
      const data = {};
      for (const k of this.keys()) {
        const raw = this.backend.getItem(this.fullKey(k));
        if (raw !== null) {
          try {
            data[k] = JSON.parse(raw);
          } catch {
            data[k] = raw;
          }
        }
      }
      return JSON.stringify(data, null, 2);
    }
    importJSON(json) {
      const parsed = JSON.parse(json);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Invalid storage JSON snapshot");
      }
      for (const [k, v] of Object.entries(parsed)) {
        this.set(k, v);
      }
    }
  };
  var LoopManager = class {
    constructor() {
      this.running = false;
      this.paused = false;
      this.rafId = null;
      this.timerId = null;
      this.lastTime = 0;
      this.fps = 0;
      this.frameTimestamps = [];
      this.tickCallbacks = /* @__PURE__ */ new Set();
      this.renderCallbacks = /* @__PURE__ */ new Set();
    }
    now() {
      return typeof performance !== "undefined" ? performance.now() : Date.now();
    }
    start() {
      if (this.running) return;
      this.running = true;
      this.paused = false;
      this.lastTime = this.now();
      this.scheduleNext();
    }
    stop() {
      this.running = false;
      this.paused = false;
      if (this.rafId !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      if (this.timerId !== null) {
        clearTimeout(this.timerId);
        this.timerId = null;
      }
    }
    pause() {
      this.paused = true;
    }
    resume() {
      if (!this.running) return;
      this.paused = false;
      this.lastTime = this.now();
    }
    isRunning() {
      return this.running;
    }
    isPaused() {
      return this.paused;
    }
    getFps() {
      return this.fps;
    }
    onTick(cb) {
      this.tickCallbacks.add(cb);
      return () => this.tickCallbacks.delete(cb);
    }
    onRender(cb) {
      this.renderCallbacks.add(cb);
      return () => this.renderCallbacks.delete(cb);
    }
    scheduleNext() {
      if (!this.running) return;
      if (typeof requestAnimationFrame === "function") {
        this.rafId = requestAnimationFrame(() => this.step());
      } else {
        this.timerId = setTimeout(() => this.step(), 16);
      }
    }
    step() {
      if (!this.running) return;
      const current = this.now();
      const dt = Math.max(0, current - this.lastTime);
      this.lastTime = current;
      this.frameTimestamps.push(current);
      const cutoff = current - 1e3;
      while (this.frameTimestamps.length > 0 && this.frameTimestamps[0] < cutoff) {
        this.frameTimestamps.shift();
      }
      this.fps = this.frameTimestamps.length;
      if (!this.paused) {
        for (const cb of [...this.tickCallbacks]) {
          cb(dt, current);
        }
        for (const cb of [...this.renderCallbacks]) {
          cb(dt, current);
        }
      }
      this.scheduleNext();
    }
  };
  var ModManager = class {
    constructor(options) {
      this.mods = /* @__PURE__ */ new Map();
      this.events = options.events;
      this.storage = options.storage;
    }
    register(definition) {
      if (this.mods.has(definition.id)) {
        throw new Error(`Mod "${definition.id}" is already registered`);
      }
      const defaults = definition.defaultSettings ?? {};
      const prefix = `mod:${definition.id}:`;
      const settings = {
        get: (key) => this.storage.get(`${prefix}${String(key)}`, defaults[key]),
        set: (key, value) => {
          this.storage.set(`${prefix}${String(key)}`, value);
        },
        getAll: () => {
          const result = { ...defaults };
          for (const key of Object.keys(defaults)) {
            result[key] = this.storage.get(`${prefix}${String(key)}`, defaults[key]);
          }
          return result;
        },
        reset: () => {
          for (const key of Object.keys(defaults)) {
            this.storage.remove(`${prefix}${key}`);
          }
        }
      };
      const context = {
        id: definition.id,
        events: this.events,
        settings
      };
      const entry = {
        definition,
        context,
        enabled: false
      };
      this.mods.set(definition.id, entry);
      this.safeCall(entry, "onInit", () => entry.definition.onInit?.(entry.context));
      this.events.emit("mod:registered", { id: definition.id });
      if (definition.enabledByDefault !== false) {
        this.enable(definition.id);
      }
    }
    unregister(id) {
      const entry = this.mods.get(id);
      if (!entry) return;
      if (entry.enabled) {
        this.disable(id);
      }
      this.safeCall(entry, "onDestroy", () => entry.definition.onDestroy?.(entry.context));
      this.mods.delete(id);
      this.events.emit("mod:unregistered", { id });
    }
    enable(id) {
      const entry = this.mods.get(id);
      if (!entry || entry.enabled) return;
      entry.enabled = true;
      this.safeCall(entry, "onEnable", () => entry.definition.onEnable?.(entry.context));
      this.events.emit("mod:enabled", { id });
    }
    disable(id) {
      const entry = this.mods.get(id);
      if (!entry || !entry.enabled) return;
      entry.enabled = false;
      this.safeCall(entry, "onDisable", () => entry.definition.onDisable?.(entry.context));
      this.events.emit("mod:disabled", { id });
    }
    isEnabled(id) {
      return this.mods.get(id)?.enabled ?? false;
    }
    getMod(id) {
      return this.mods.get(id)?.definition;
    }
    listMods() {
      return Array.from(this.mods.values()).map(({ definition, enabled }) => ({
        id: definition.id,
        name: definition.name,
        version: definition.version,
        description: definition.description,
        enabled
      }));
    }
    tick(dt) {
      for (const entry of this.mods.values()) {
        if (!entry.enabled || !entry.definition.onTick) continue;
        this.safeCall(entry, "onTick", () => entry.definition.onTick?.(dt, entry.context));
      }
    }
    render(dt) {
      for (const entry of this.mods.values()) {
        if (!entry.enabled || !entry.definition.onRender) continue;
        this.safeCall(entry, "onRender", () => entry.definition.onRender?.(dt, entry.context));
      }
    }
    destroyAll() {
      for (const id of [...this.mods.keys()]) {
        this.unregister(id);
      }
    }
    safeCall(entry, hook, fn) {
      try {
        fn();
      } catch (error) {
        this.events.emit("mod:error", { id: entry.definition.id, hook, error });
      }
    }
  };
  var StatsTracker = class {
    constructor(options) {
      this.kills = 0;
      this.deaths = 0;
      this.currentStreak = 0;
      this.bestStreak = 0;
      this.damageDealt = 0;
      this.damageTaken = 0;
      this.peakGold = 0;
      this.sessionStartedAt = Date.now();
      this.unsubs = [];
      this.events = options.events;
      this.storage = options.storage;
      this.attach();
    }
    attach() {
      if (this.unsubs.length > 0) return;
      this.unsubs.push(
        this.events.on("player:death", () => {
          this.recordDeath();
        }),
        this.events.on("player:damage", (payload) => {
          const delta = payload?.delta;
          if (typeof delta === "number" && delta > 0) {
            this.damageTaken += delta;
          }
        }),
        this.events.on("player:resources", (payload) => {
          const gold = payload?.gold;
          if (typeof gold === "number" && gold > this.peakGold) {
            this.peakGold = gold;
            const prevBest = this.storage.get("stats:allTimePeakGold", 0);
            if (gold > prevBest) {
              this.storage.set("stats:allTimePeakGold", gold);
            }
          }
        }),
        this.events.on("stats:kill", () => {
          this.recordKill();
        })
      );
    }
    destroy() {
      for (const off of this.unsubs) off();
      this.unsubs = [];
    }
    recordKill() {
      this.kills++;
      this.currentStreak++;
      if (this.currentStreak > this.bestStreak) {
        this.bestStreak = this.currentStreak;
      }
      const allTimeKills = this.storage.get("stats:allTimeKills", 0) + 1;
      this.storage.set("stats:allTimeKills", allTimeKills);
      const allTimeBest = this.storage.get("stats:allTimeBestStreak", 0);
      if (this.currentStreak > allTimeBest) {
        this.storage.set("stats:allTimeBestStreak", this.currentStreak);
      }
      this.events.emit("stats:update", this.getSnapshot());
    }
    recordDeath() {
      this.deaths++;
      this.currentStreak = 0;
      this.events.emit("stats:update", this.getSnapshot());
    }
    recordDamageDealt(amount) {
      if (amount > 0) {
        this.damageDealt += amount;
      }
    }
    getSnapshot() {
      const kdRatio = this.deaths === 0 ? this.kills : Number((this.kills / this.deaths).toFixed(2));
      return {
        kills: this.kills,
        deaths: this.deaths,
        kdRatio,
        currentStreak: this.currentStreak,
        bestStreak: this.bestStreak,
        damageDealt: this.damageDealt,
        damageTaken: this.damageTaken,
        peakGold: this.peakGold,
        sessionStartedAt: this.sessionStartedAt,
        sessionDurationMs: Date.now() - this.sessionStartedAt,
        allTimeKills: this.storage.get("stats:allTimeKills", 0),
        allTimeBestStreak: this.storage.get("stats:allTimeBestStreak", 0),
        allTimePeakGold: this.storage.get("stats:allTimePeakGold", 0)
      };
    }
    resetSession() {
      this.kills = 0;
      this.deaths = 0;
      this.currentStreak = 0;
      this.bestStreak = 0;
      this.damageDealt = 0;
      this.damageTaken = 0;
      this.peakGold = 0;
      this.sessionStartedAt = Date.now();
    }
    resetAllTime() {
      this.storage.remove("stats:allTimeKills");
      this.storage.remove("stats:allTimeBestStreak");
      this.storage.remove("stats:allTimePeakGold");
    }
  };
  var ModBuilder = class {
    constructor(host, id, name, version = "1.0.0") {
      this.enabledByDefault = true;
      this.defaultSettings = {};
      this.menuControls = [];
      this.keybinds = [];
      this.macros = [];
      this.hudWidgets = [];
      this.commands = [];
      this.host = host;
      this.id = id;
      this.name = name;
      this.version = version;
    }
    description(text) {
      this.desc = text;
      return this;
    }
    startDisabled() {
      this.enabledByDefault = false;
      return this;
    }
    withSetting(key, defaultValue, menuControl) {
      this.defaultSettings[key] = defaultValue;
      if (menuControl) {
        this.menuControls.push(menuControl);
      }
      return this;
    }
    withKeybind(id, combo, onTrigger, options = {}) {
      this.keybinds.push({ id: `${this.id}:${id}`, combo, onTrigger, ...options });
      return this;
    }
    withMacro(name, buildFn, options) {
      this.macros.push({ name, fn: buildFn, options });
      return this;
    }
    withHud(...widgets) {
      this.hudWidgets.push(...widgets);
      return this;
    }
    withCommand(def) {
      this.commands.push(def);
      return this;
    }
    onInit(cb) {
      this.initCb = cb;
      return this;
    }
    onEnable(cb) {
      this.enableCb = cb;
      return this;
    }
    onDisable(cb) {
      this.disableCb = cb;
      return this;
    }
    onTick(cb) {
      this.tickCb = cb;
      return this;
    }
    onRender(cb) {
      this.renderCb = cb;
      return this;
    }
    onDestroy(cb) {
      this.destroyCb = cb;
      return this;
    }
    register() {
      if (this.menuControls.length > 0) {
        this.host.menu.addSection({
          id: this.id,
          title: this.name,
          controls: [...this.menuControls]
        });
      }
      const definition = {
        id: this.id,
        name: this.name,
        version: this.version,
        description: this.desc,
        enabledByDefault: this.enabledByDefault,
        defaultSettings: { ...this.defaultSettings },
        onInit: (ctx) => {
          for (const m of this.macros) {
            this.host.macros.define(m.name, m.fn, m.options);
          }
          this.initCb?.(ctx);
        },
        onEnable: (ctx) => {
          for (const kb of this.keybinds) {
            this.host.keybinds.register(kb);
          }
          for (const w of this.hudWidgets) {
            this.host.hud.enableWidget(w);
          }
          for (const cmd of this.commands) {
            this.host.commands.register(cmd);
          }
          this.enableCb?.(ctx);
        },
        onDisable: (ctx) => {
          for (const kb of this.keybinds) {
            this.host.keybinds.unregister(kb.id);
          }
          for (const w of this.hudWidgets) {
            this.host.hud.disableWidget(w);
          }
          for (const cmd of this.commands) {
            this.host.commands.unregister(cmd.name);
          }
          this.disableCb?.(ctx);
        },
        onTick: this.tickCb,
        onRender: this.renderCb,
        onDestroy: (ctx) => {
          for (const m of this.macros) {
            this.host.macros.undefine(m.name);
          }
          this.destroyCb?.(ctx);
        }
      };
      this.host.mods.register(definition);
      return {
        id: this.id,
        unregister: () => this.host.mods.unregister(this.id)
      };
    }
  };

  // node_modules/sploop.io-api/dist/chunk-6V4SFQLX.mjs
  var DEFAULT_ITEMS = [
    // Weapons
    { id: 0, name: "Tool Hammer", category: "weapon", damage: 25, range: 65, speed: 300, slot: 0 },
    { id: 1, name: "Sword", category: "weapon", damage: 35, range: 95, speed: 300, slot: 0 },
    { id: 2, name: "Spear", category: "weapon", damage: 44, range: 135, speed: 420, slot: 0 },
    { id: 3, name: "Katana", category: "weapon", damage: 40, range: 115, speed: 280, slot: 0 },
    { id: 4, name: "Great Axe", category: "weapon", damage: 35, range: 85, speed: 340, slot: 0 },
    { id: 5, name: "Stick", category: "weapon", damage: 10, range: 70, speed: 300, slot: 0 },
    { id: 6, name: "Bow", category: "weapon", damage: 25, range: 450, speed: 500, slot: 1, cost: { wood: 4 } },
    { id: 7, name: "Crossbow", category: "weapon", damage: 35, range: 520, speed: 650, slot: 1, cost: { wood: 5 } },
    { id: 8, name: "Musket", category: "weapon", damage: 50, range: 600, speed: 1200, slot: 1, cost: { stone: 10 } },
    { id: 9, name: "Shield", category: "utility", damage: 0, range: 60, speed: 200, slot: 1 },
    // Food
    { id: 10, name: "Apple", category: "food", heal: 20, slot: 2, cost: { food: 10 } },
    { id: 11, name: "Cookie", category: "food", heal: 40, slot: 2, cost: { food: 15 } },
    // Buildings
    { id: 12, name: "Wood Wall", category: "building", slot: 3, cost: { wood: 10 } },
    { id: 13, name: "Castle Wall", category: "building", slot: 3, cost: { stone: 25 } },
    { id: 14, name: "Spike", category: "building", damage: 20, slot: 4, cost: { wood: 20, stone: 5 } },
    { id: 15, name: "Hard Spike", category: "building", damage: 35, slot: 4, cost: { wood: 30, stone: 10 } },
    { id: 16, name: "Windmill", category: "building", slot: 5, cost: { wood: 50, stone: 10 } },
    { id: 17, name: "Power Mill", category: "building", slot: 5, cost: { wood: 100, stone: 20 } },
    { id: 18, name: "Trap", category: "building", slot: 6, cost: { wood: 30, stone: 30 } },
    { id: 19, name: "Boost Pad", category: "building", slot: 6, cost: { wood: 5, stone: 20 } },
    { id: 20, name: "Turret", category: "building", damage: 25, slot: 7, cost: { wood: 200, stone: 150 } },
    { id: 21, name: "Platform", category: "building", slot: 7, cost: { wood: 20 } },
    { id: 22, name: "Teleporter", category: "building", slot: 7, cost: { wood: 60, stone: 60 } }
  ];
  var DEFAULT_HATS = [
    { id: 0, name: "None", cost: 0, effects: [] },
    { id: 1, name: "Bush Hat", cost: 1e3, effects: ["camouflage"] },
    { id: 2, name: "Berserker", cost: 5e3, effects: ["damage_boost", "self_damage"] },
    { id: 3, name: "Jungle Gear", cost: 3e3, effects: ["water_speed", "regen"] },
    { id: 4, name: "Crystal Gear", cost: 8e3, effects: ["armor", "damage_reduction"] },
    { id: 5, name: "Spike Gear", cost: 4e3, effects: ["reflect_damage"] },
    { id: 6, name: "Immunity Gear", cost: 6e3, effects: ["poison_immune", "trap_resist"] },
    { id: 7, name: "Boost Hat", cost: 4500, effects: ["move_speed"] },
    { id: 8, name: "Apple Hat", cost: 2e3, effects: ["passive_heal"] },
    { id: 9, name: "Demolist", cost: 7e3, effects: ["building_damage"] },
    { id: 10, name: "Shadow Hat", cost: 6500, effects: ["stealth", "speed"] }
  ];
  var DEFAULT_MOBS = [
    { id: 0, name: "Cow", health: 120, damage: 0, hostile: false, goldReward: 50 },
    { id: 1, name: "Duck", health: 80, damage: 0, hostile: false, goldReward: 40 },
    { id: 2, name: "Wolf", health: 160, damage: 20, hostile: true, goldReward: 120 },
    { id: 3, name: "Shark", health: 260, damage: 30, hostile: true, goldReward: 250 },
    { id: 4, name: "Mammoth", health: 1200, damage: 45, hostile: true, boss: true, goldReward: 2e3 },
    { id: 5, name: "Dragon", health: 2e3, damage: 55, hostile: true, boss: true, goldReward: 4e3 }
  ];
  var DEFAULT_BIOMES = [
    { id: "grass", name: "Grassland", color: "#788f57", speedMultiplier: 1 },
    { id: "snow", name: "Snow", color: "#ece5db", speedMultiplier: 0.85 },
    { id: "desert", name: "Desert", color: "#b38354", speedMultiplier: 0.95 },
    { id: "river", name: "River", color: "#2a8b9b", speedMultiplier: 0.7 },
    { id: "beach", name: "Beach", color: "#fcefbb", speedMultiplier: 0.95 }
  ];
  var DEFAULT_RANKS = [
    { name: "Bronze", minGold: 0, color: "#cd7f32" },
    { name: "Silver", minGold: 1e3, color: "#c0c0c0" },
    { name: "Gold", minGold: 5e3, color: "#ffd700" },
    { name: "Platinum", minGold: 15e3, color: "#66e0ff" },
    { name: "Diamond", minGold: 35e3, color: "#4da6ff" },
    { name: "Master", minGold: 75e3, color: "#c066ff" },
    { name: "Legend", minGold: 15e4, color: "#ff4d6d" }
  ];
  var GameData = class {
    constructor() {
      this.items = /* @__PURE__ */ new Map();
      this.hats = /* @__PURE__ */ new Map();
      this.mobs = /* @__PURE__ */ new Map();
      this.biomes = /* @__PURE__ */ new Map();
      for (const item of DEFAULT_ITEMS) this.items.set(item.id, { ...item });
      for (const hat of DEFAULT_HATS) this.hats.set(hat.id, { ...hat, effects: [...hat.effects] });
      for (const mob of DEFAULT_MOBS) this.mobs.set(mob.id, { ...mob });
      for (const biome of DEFAULT_BIOMES) this.biomes.set(biome.id, { ...biome });
      this.ranks = DEFAULT_RANKS.map((r) => ({ ...r })).sort((a, b) => a.minGold - b.minGold);
    }
    getItemById(id) {
      return this.items.get(id);
    }
    getItemByName(name) {
      const needle = name.trim().toLowerCase();
      for (const item of this.items.values()) {
        if (item.name.toLowerCase() === needle) return item;
      }
      return void 0;
    }
    getItemsByCategory(category) {
      return Array.from(this.items.values()).filter((i) => i.category === category);
    }
    registerItem(item) {
      this.items.set(item.id, { ...item });
    }
    listItems() {
      return Array.from(this.items.values());
    }
    getHatById(id) {
      return this.hats.get(id);
    }
    getHatByName(name) {
      const needle = name.trim().toLowerCase();
      for (const hat of this.hats.values()) {
        if (hat.name.toLowerCase() === needle) return hat;
      }
      return void 0;
    }
    registerHat(hat) {
      this.hats.set(hat.id, { ...hat, effects: [...hat.effects] });
    }
    listHats() {
      return Array.from(this.hats.values());
    }
    getMobById(id) {
      return this.mobs.get(id);
    }
    listMobs() {
      return Array.from(this.mobs.values());
    }
    getBiomeById(id) {
      return this.biomes.get(id);
    }
    listBiomes() {
      return Array.from(this.biomes.values());
    }
    getRankForGold(gold) {
      let matched = this.ranks[0];
      for (const rank of this.ranks) {
        if (gold >= rank.minGold) {
          matched = rank;
        }
      }
      return matched;
    }
    listRanks() {
      return this.ranks.map((r) => ({ ...r }));
    }
  };
  var DEFAULT_OUTGOING_OPCODES = {
    SELECT_ITEM: 0,
    MOVE_ANGLE: 1,
    SELECT_BY_ID: 2,
    EQUIP_HAT: 5,
    BUY_HAT: 5,
    MOVE: 6,
    CHAT: 7,
    SPAWN: 10,
    ANGLE: 13,
    UPGRADE: 14,
    PING: 15,
    ACCEPT_DECLINE: 17,
    STOP_ATTACK: 18,
    ATTACK: 19,
    PLACE: 19,
    SCYTHE: 20,
    CLAN_JOIN: 21,
    CLAN_CREATE: 22,
    AUTO_ATTACK: 23,
    CLAN_LEAVE: 24,
    KICK: 25
  };
  var DEFAULT_INCOMING_OPCODES = {
    LEADERBOARD: 3,
    UPDATE_HEALTH: 6,
    PLAYER_STATS: 8,
    CONNECT: 12,
    UPGRADE_OFFER: 14,
    PONG: 15,
    CLAN_UPDATE: 16,
    CLAN_REQUEST: 17,
    DEATH: 19,
    UPDATE_ENTITIES: 20,
    KILL_UPDATE: 22,
    CLAN_JOIN_CREATE: 24,
    CLAN_DELETE: 27,
    KILLED: 28,
    ATTACK_ANIMATION: 29,
    CHAT_BROADCAST: 30,
    PLAYER_SPAWNED: 32,
    UPDATE_RESOURCES: 33,
    SPAWN_ACK: 35,
    REMOVE_ENTITY: 104
  };
  var OUTGOING_KEYS = new Set(Object.keys(DEFAULT_OUTGOING_OPCODES));
  var PacketRegistry = class {
    constructor(initialOverrides) {
      this.outMap = /* @__PURE__ */ new Map();
      this.inMap = /* @__PURE__ */ new Map();
      this.reset();
      if (initialOverrides) {
        this.override(initialOverrides);
      }
    }
    reset() {
      this.outMap.clear();
      this.inMap.clear();
      for (const [k, v] of Object.entries(DEFAULT_OUTGOING_OPCODES)) {
        this.outMap.set(k, v);
      }
      for (const [k, v] of Object.entries(DEFAULT_INCOMING_OPCODES)) {
        this.inMap.set(k, v);
      }
    }
    override(overrides) {
      for (const [k, v] of Object.entries(overrides)) {
        if (typeof v !== "number") continue;
        if (OUTGOING_KEYS.has(k)) {
          this.outMap.set(k, v);
        } else {
          this.inMap.set(k, v);
        }
      }
    }
    getOpcode(type) {
      if (OUTGOING_KEYS.has(type)) {
        const op2 = this.outMap.get(type);
        if (op2 === void 0) throw new Error(`Unknown outgoing packet type: ${type}`);
        return op2;
      }
      const op = this.inMap.get(type);
      if (op === void 0) throw new Error(`Unknown incoming packet type: ${type}`);
      return op;
    }
    getType(opcode, direction) {
      if (!direction || direction === "out") {
        for (const [type, op] of this.outMap.entries()) {
          if (op === opcode) return type;
        }
      }
      if (!direction || direction === "in") {
        for (const [type, op] of this.inMap.entries()) {
          if (op === opcode) return type;
        }
      }
      return void 0;
    }
    entries() {
      const out = {};
      for (const [k, v] of this.outMap.entries()) out[k] = v;
      for (const [k, v] of this.inMap.entries()) out[k] = v;
      return out;
    }
  };

  // node_modules/sploop.io-api/dist/chunk-ZFEL3JJL.mjs
  function encodeAngle16(rad) {
    const norm = (rad + Math.PI) * 65535 / (Math.PI * 2);
    const val = Math.round(norm) & 65535;
    return [val & 255, val >> 8 & 255];
  }
  function decodeAngle16(lo, hi) {
    const val = lo & 255 | (hi & 255) << 8;
    return val / 65535 * (Math.PI * 2) - Math.PI;
  }
  function decodeAngle8(byte) {
    return (byte & 255) / 255 * (Math.PI * 2) - Math.PI;
  }
  function mapRawEntityType(rawType) {
    if (rawType === 0) return "player";
    if (rawType === 29) return "projectile";
    return "building";
  }
  var PacketCodec = class {
    constructor(packets) {
      this.encoders = /* @__PURE__ */ new Map();
      this.decoders = /* @__PURE__ */ new Map();
      this.textEncoder = new TextEncoder();
      this.textDecoder = new TextDecoder();
      this.packets = packets;
    }
    registerEncoder(type, encoder) {
      this.encoders.set(type, encoder);
    }
    registerDecoder(type, decoder) {
      this.decoders.set(type, decoder);
    }
    encode(type, payload = {}, format = "binary") {
      const opcode = this.packets.getOpcode(type);
      const custom = this.encoders.get(type);
      if (custom) {
        return custom(opcode, payload);
      }
      if (format === "json") {
        return JSON.stringify([opcode, payload]);
      }
      return this.encodeBinaryDefault(type, opcode, payload);
    }
    decode(raw, direction) {
      if (typeof raw === "string") {
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && typeof parsed[0] === "number") {
            const opcode2 = parsed[0];
            const type2 = this.packets.getType(opcode2, direction) ?? "UNKNOWN";
            const custom2 = type2 !== "UNKNOWN" ? this.decoders.get(type2) : void 0;
            const payload = custom2 ? custom2(raw, opcode2) : parsed.length > 2 ? parsed.slice(1) : parsed[1];
            return { type: type2, opcode: opcode2, direction, payload, raw };
          }
        } catch {
        }
        return { type: "UNKNOWN", opcode: -1, direction, payload: raw, raw };
      }
      const bytes = this.toUint8Array(raw);
      if (!bytes || bytes.byteLength === 0) {
        return { type: "UNKNOWN", opcode: -1, direction, payload: raw, raw: new Uint8Array(0) };
      }
      const opcode = bytes[0];
      const type = this.packets.getType(opcode, direction) ?? "UNKNOWN";
      const custom = type !== "UNKNOWN" ? this.decoders.get(type) : void 0;
      try {
        const payload = custom ? custom(bytes, opcode) : direction === "out" ? this.decodeBinaryOutgoing(type, bytes) : this.decodeBinaryIncoming(type, bytes);
        return { type, opcode, direction, payload, raw: bytes };
      } catch {
        return { type: "UNKNOWN", opcode, direction, payload: bytes, raw: bytes };
      }
    }
    encodeBinaryDefault(type, opcode, payload) {
      const p = payload && typeof payload === "object" ? payload : {};
      switch (type) {
        case "ANGLE":
        case "ATTACK":
        case "PLACE":
        case "MOVE_ANGLE": {
          const angle = Number(p.angle ?? p.direction) || 0;
          const [lo, hi] = encodeAngle16(angle);
          return new Uint8Array([opcode & 255, lo, hi]);
        }
        case "STOP_ATTACK":
        case "CLAN_LEAVE":
          return new Uint8Array([opcode & 255]);
        case "SELECT_ITEM":
        case "SELECT_BY_ID":
        case "UPGRADE": {
          const id = Number(p.itemId ?? p.slot ?? 0) || 0;
          return new Uint8Array([opcode & 255, id & 255]);
        }
        case "EQUIP_HAT":
        case "BUY_HAT": {
          const id = Number(p.hatId ?? 0) || 0;
          return new Uint8Array([opcode & 255, id & 255]);
        }
        case "MOVE": {
          const dir = p.direction === null || p.direction === void 0 ? 0 : Number(p.direction) || 0;
          return new Uint8Array([opcode & 255, dir & 255]);
        }
        case "AUTO_ATTACK":
        case "ACCEPT_DECLINE": {
          const flag = Boolean(p.active ?? p.enable ?? p.accept) ? 1 : 0;
          return new Uint8Array([opcode & 255, flag]);
        }
        case "KICK": {
          const id = Number(p.id ?? p.playerId ?? 0) || 0;
          return new Uint8Array([opcode & 255, id & 255]);
        }
        case "CHAT": {
          const msg = String(p.message ?? "").slice(0, 35);
          const encoded = this.textEncoder.encode(msg);
          const out = new Uint8Array(1 + encoded.byteLength);
          out[0] = opcode & 255;
          out.set(encoded, 1);
          return out;
        }
        case "CLAN_CREATE":
        case "CLAN_JOIN": {
          const text = String(p.name ?? p.clanId ?? "");
          const encoded = this.textEncoder.encode(text);
          const out = new Uint8Array(1 + encoded.byteLength);
          out[0] = opcode & 255;
          out.set(encoded, 1);
          return out;
        }
        default: {
          const jsonBytes = this.textEncoder.encode(JSON.stringify(payload ?? {}));
          const out = new Uint8Array(1 + jsonBytes.byteLength);
          out[0] = opcode & 255;
          out.set(jsonBytes, 1);
          return out;
        }
      }
    }
    decodeBinaryOutgoing(type, bytes) {
      switch (type) {
        case "ANGLE":
        case "ATTACK":
        case "PLACE":
        case "MOVE_ANGLE":
          return bytes.byteLength >= 3 ? { angle: decodeAngle16(bytes[1], bytes[2]) } : { angle: 0 };
        case "STOP_ATTACK":
        case "CLAN_LEAVE":
          return {};
        case "SELECT_ITEM":
        case "SELECT_BY_ID":
        case "UPGRADE":
          return { itemId: bytes[1] ?? 0 };
        case "EQUIP_HAT":
        case "BUY_HAT":
          return { hatId: bytes[1] ?? 0 };
        case "MOVE":
          return { direction: bytes[1] ?? 0 };
        case "AUTO_ATTACK":
          return { active: (bytes[1] ?? 0) !== 0 };
        case "ACCEPT_DECLINE":
          return { accept: (bytes[1] ?? 0) !== 0 };
        case "KICK":
          return { id: bytes[1] ?? 0 };
        case "CHAT": {
          const message = this.textDecoder.decode(bytes.subarray(1)).replace(/\0+$/g, "");
          return { message };
        }
        case "CLAN_CREATE":
          return { name: this.textDecoder.decode(bytes.subarray(1)).replace(/\0+$/g, "") };
        case "CLAN_JOIN":
          return { clanId: this.textDecoder.decode(bytes.subarray(1)).replace(/\0+$/g, "") };
        default:
          return this.decodeFallbackBinary(bytes);
      }
    }
    decodeBinaryIncoming(type, bytes) {
      switch (type) {
        case "UPDATE_ENTITIES": {
          const entities = [];
          for (let i = 1; i + 18 < bytes.byteLength; i += 19) {
            const rawType = bytes[i];
            const sid = bytes[i + 1];
            const id = bytes[i + 2] | bytes[i + 3] << 8;
            const x = bytes[i + 4] | bytes[i + 5] << 8;
            const y = bytes[i + 6] | bytes[i + 7] << 8;
            const flags = bytes[i + 8];
            const angle = decodeAngle8(bytes[i + 9]);
            const itemId = bytes[i + 10];
            const hatId = bytes[i + 11];
            const team = bytes[i + 12];
            const health = bytes[i + 13] / 255 * 100;
            entities.push({
              id,
              sid,
              rawType,
              type: mapRawEntityType(rawType),
              x,
              y,
              flags,
              removed: (flags & 2) !== 0,
              angle,
              itemId,
              hatId,
              team,
              clanId: team ? String(team) : null,
              health,
              maxHealth: 100
            });
          }
          return entities;
        }
        case "PONG": {
          if (bytes.byteLength >= 3) {
            return { rtt: bytes[1] | bytes[2] << 8 };
          }
          if (bytes.byteLength >= 2) {
            return { rtt: bytes[1] };
          }
          return {};
        }
        case "DEATH":
          return {};
        case "SPAWN_ACK": {
          if (bytes.byteLength >= 2) {
            return { id: bytes[1] };
          }
          return {};
        }
        case "PLAYER_STATS": {
          if (bytes.byteLength >= 5) {
            const xp = Math.max(
              0,
              (bytes[1] | bytes[2] << 8 | bytes[3] << 16 | bytes[4] << 24) >>> 0
            );
            const age = Math.floor(Math.pow(Math.log(1 + xp), 2.4) / 13);
            return { xp, age };
          }
          return {};
        }
        case "CHAT_BROADCAST": {
          if (bytes.byteLength >= 3) {
            const b2 = bytes[2];
            const is16BitId = bytes.byteLength >= 4 && b2 < 32;
            const senderId = is16BitId ? bytes[1] | b2 << 8 : bytes[1];
            const text = this.textDecoder.decode(bytes.subarray(is16BitId ? 3 : 2)).replace(/\0+$/g, "");
            return { senderId, text };
          }
          return { senderId: -1, text: "" };
        }
        case "CLAN_UPDATE":
        case "CLAN_JOIN_CREATE": {
          const clanId = bytes.byteLength >= 2 ? String(bytes[1]) : null;
          const members = [];
          for (let i = 2; i < bytes.byteLength; i++) {
            members.push(bytes[i]);
          }
          return { clanId, members };
        }
        case "CLAN_DELETE":
          return { clanId: null, members: [] };
        case "UPGRADE_OFFER": {
          const items = [];
          for (let i = 1; i < bytes.byteLength; i++) {
            items.push(bytes[i]);
          }
          return { items };
        }
        case "UPDATE_HEALTH": {
          if (bytes.byteLength >= 4) {
            const id = bytes[1] | bytes[2] << 8;
            const health = bytes[3] / 255 * 100;
            return { id, health, maxHealth: 100 };
          }
          if (bytes.byteLength >= 2) {
            return { health: bytes[1] / 255 * 100, maxHealth: 100 };
          }
          return {};
        }
        default:
          return this.decodeFallbackBinary(bytes);
      }
    }
    decodeFallbackBinary(bytes) {
      if (bytes.byteLength <= 1) return {};
      try {
        const text = this.textDecoder.decode(bytes.subarray(1));
        return JSON.parse(text);
      } catch {
        return bytes.subarray(1);
      }
    }
    toUint8Array(raw) {
      if (raw instanceof Uint8Array) return raw;
      if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
      if (ArrayBuffer.isView(raw)) {
        return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
      }
      return null;
    }
  };
  var SocketHook = class {
    constructor(options) {
      this.incomingInterceptors = /* @__PURE__ */ new Set();
      this.outgoingInterceptors = /* @__PURE__ */ new Set();
      this.originalWebSocket = null;
      this.activeSocket = null;
      this.detachActiveSocket = null;
      this.hooked = false;
      this.lastPingSentAt = 0;
      this.events = options.events;
      this.codec = options.codec;
      this.globalObject = options.globalObject ?? globalThis;
      this.defaultFormat = options.defaultFormat ?? "binary";
    }
    hook() {
      if (this.hooked) return;
      const NativeWS = this.globalObject.WebSocket;
      if (typeof NativeWS !== "function") return;
      this.originalWebSocket = NativeWS;
      const self = this;
      const ProxiedWebSocket = new Proxy(NativeWS, {
        construct(target, args, newTarget) {
          const instance = Reflect.construct(target, args, newTarget);
          self.attachSocket(instance);
          return instance;
        }
      });
      this.globalObject.WebSocket = ProxiedWebSocket;
      this.hooked = true;
    }
    unhook() {
      if (!this.hooked) return;
      this.detachActiveSocket?.();
      this.detachActiveSocket = null;
      if (this.originalWebSocket) {
        this.globalObject.WebSocket = this.originalWebSocket;
        this.originalWebSocket = null;
      }
      this.activeSocket = null;
      this.hooked = false;
    }
    isHooked() {
      return this.hooked;
    }
    isConnected() {
      return this.activeSocket !== null && this.activeSocket.readyState === 1;
    }
    getServerUrl() {
      return this.activeSocket?.url ?? null;
    }
    getActiveSocket() {
      return this.activeSocket;
    }
    addIncomingInterceptor(interceptor) {
      this.incomingInterceptors.add(interceptor);
      return () => this.incomingInterceptors.delete(interceptor);
    }
    addOutgoingInterceptor(interceptor) {
      this.outgoingInterceptors.add(interceptor);
      return () => this.outgoingInterceptors.delete(interceptor);
    }
    sendPacket(type, payload = {}, format = this.defaultFormat) {
      if (!this.activeSocket || this.activeSocket.readyState !== 1) return false;
      if (type === "PING") {
        this.lastPingSentAt = Date.now();
      }
      const raw = this.codec.encode(type, payload, format);
      this.activeSocket.send(raw);
      return true;
    }
    sendRaw(data) {
      if (!this.activeSocket || this.activeSocket.readyState !== 1) return false;
      this.activeSocket.send(data);
      return true;
    }
    getLastPingSentAt() {
      return this.lastPingSentAt;
    }
    attachSocket(socket) {
      this.detachActiveSocket?.();
      this.activeSocket = socket;
      const originalSend = socket.send;
      const nativeSend = originalSend.bind(socket);
      socket.send = (data) => {
        let modified = false;
        let decoded = this.codec.decode(data, "out");
        try {
          for (const interceptor of [...this.outgoingInterceptors]) {
            const result = interceptor(decoded);
            if (result === null) {
              return;
            }
            if (result !== void 0 && result !== decoded) {
              decoded = result;
              modified = true;
            }
          }
          this.events.emit("packet:out", decoded);
        } catch {
        }
        const outData = modified && decoded.type !== "UNKNOWN" ? this.codec.encode(
          decoded.type,
          decoded.payload,
          typeof data === "string" ? "json" : "binary"
        ) : data;
        nativeSend(outData);
      };
      const onOpen = () => {
        this.events.emit("socket:open", { url: socket.url });
      };
      const onClose = (ev) => {
        if (this.activeSocket === socket) {
          this.activeSocket = null;
        }
        this.events.emit("socket:close", { url: socket.url, event: ev });
      };
      const onMessage = (ev) => {
        try {
          const data = ev?.data;
          let decoded = this.codec.decode(data, "in");
          for (const interceptor of [...this.incomingInterceptors]) {
            const result = interceptor(decoded);
            if (result === null) {
              return;
            }
            if (result !== void 0) {
              decoded = result;
            }
          }
          this.events.emit("packet:in", decoded);
        } catch {
        }
      };
      socket.addEventListener("open", onOpen);
      socket.addEventListener("close", onClose);
      socket.addEventListener("message", onMessage);
      this.detachActiveSocket = () => {
        socket.send = originalSend;
        socket.removeEventListener?.("open", onOpen);
        socket.removeEventListener?.("close", onClose);
        socket.removeEventListener?.("message", onMessage);
      };
    }
  };
  function createInitialPlayer() {
    return {
      id: null,
      name: "",
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      angle: 0,
      health: 100,
      maxHealth: 100,
      alive: false,
      resources: { food: 0, wood: 0, stone: 0, gold: 0 },
      activeItemId: 0,
      activeHatId: 0,
      clanId: null,
      kills: 0
    };
  }
  var WorldState = class {
    constructor(events, optionsOrMaxChat = 100) {
      this.entities = /* @__PURE__ */ new Map();
      this.localPlayer = createInitialPlayer();
      this.leaderboard = [];
      this.chatHistory = [];
      this.ping = 0;
      this.connected = false;
      this.serverUrl = null;
      this.unsubs = [];
      this.events = events;
      if (typeof optionsOrMaxChat === "number") {
        this.maxChatHistory = optionsOrMaxChat;
      } else {
        this.maxChatHistory = optionsOrMaxChat.maxChatHistory ?? 100;
        this.getLastPingSentAt = optionsOrMaxChat.getLastPingSentAt;
      }
      this.attach();
    }
    attach() {
      if (this.unsubs.length > 0) return;
      this.unsubs.push(
        this.events.on("packet:in", (pkt) => {
          if (pkt && typeof pkt === "object" && "type" in pkt) {
            this.applyPacket(pkt);
          }
        }),
        this.events.on("socket:open", (info) => {
          this.connected = true;
          this.serverUrl = info?.url ?? null;
        }),
        this.events.on("socket:close", () => {
          this.connected = false;
        })
      );
    }
    destroy() {
      for (const off of this.unsubs) off();
      this.unsubs = [];
    }
    reset() {
      this.entities.clear();
      this.localPlayer = createInitialPlayer();
      this.leaderboard = [];
      this.chatHistory = [];
      this.ping = 0;
    }
    isConnected() {
      return this.connected;
    }
    getServerUrl() {
      return this.serverUrl;
    }
    getPing() {
      return this.ping;
    }
    setPing(ms) {
      this.ping = Math.max(0, Math.round(ms));
    }
    getLocalPlayer() {
      return {
        ...this.localPlayer,
        resources: { ...this.localPlayer.resources }
      };
    }
    setLocalPlayer(patch) {
      this.localPlayer = {
        ...this.localPlayer,
        ...patch,
        resources: patch.resources ? { ...this.localPlayer.resources, ...patch.resources } : this.localPlayer.resources
      };
    }
    upsertEntity(entity) {
      const isNew = !this.entities.has(entity.id);
      const prev = this.entities.get(entity.id);
      const cleaned = {};
      for (const [k, v] of Object.entries(entity)) {
        if (v !== void 0) {
          cleaned[k] = v;
        }
      }
      const merged = prev ? { ...prev, ...cleaned, id: entity.id, x: entity.x, y: entity.y } : { ...cleaned, id: entity.id, type: entity.type ?? "unknown", x: entity.x, y: entity.y };
      this.entities.set(entity.id, merged);
      if (this.localPlayer.id !== null && entity.id === this.localPlayer.id) {
        const prevHp = this.localPlayer.health;
        this.localPlayer.x = merged.x;
        this.localPlayer.y = merged.y;
        if (merged.vx !== void 0) this.localPlayer.vx = merged.vx;
        if (merged.vy !== void 0) this.localPlayer.vy = merged.vy;
        if (merged.angle !== void 0) this.localPlayer.angle = merged.angle;
        if (merged.health !== void 0) {
          this.localPlayer.health = merged.health;
          if (this.localPlayer.alive && merged.health < prevHp - 0.5) {
            this.events.emit("player:damage", {
              previous: prevHp,
              current: merged.health,
              delta: prevHp - merged.health
            });
          }
        }
        if (merged.maxHealth !== void 0) this.localPlayer.maxHealth = merged.maxHealth;
        if (merged.clanId !== void 0) this.localPlayer.clanId = merged.clanId;
        if (merged.itemId !== void 0) this.localPlayer.activeItemId = merged.itemId;
        if (merged.hatId !== void 0) this.localPlayer.activeHatId = merged.hatId;
      }
      if (isNew) {
        this.events.emit("entity:add", merged);
      }
    }
    removeEntity(id) {
      const existing = this.entities.get(id);
      if (!existing) return;
      this.entities.delete(id);
      this.events.emit("entity:remove", existing);
    }
    getEntity(id) {
      return this.entities.get(id);
    }
    getEntities() {
      return Array.from(this.entities.values());
    }
    getPlayers() {
      return this.getEntities().filter((e) => e.type === "player");
    }
    getEnemies() {
      return this.getPlayers().filter((e) => {
        if (this.localPlayer.id !== null && e.id === this.localPlayer.id) return false;
        if (this.localPlayer.clanId && e.clanId && e.clanId === this.localPlayer.clanId) return false;
        return true;
      });
    }
    getBuildings() {
      return this.getEntities().filter((e) => e.type === "building");
    }
    getTeammates() {
      if (!this.localPlayer.clanId) return [];
      return this.getPlayers().filter(
        (e) => e.id !== this.localPlayer.id && e.clanId === this.localPlayer.clanId
      );
    }
    getMobs() {
      return this.getEntities().filter((e) => e.type === "mob");
    }
    getProjectiles() {
      return this.getEntities().filter((e) => e.type === "projectile");
    }
    getDistanceTo(target) {
      return Math.hypot(target.x - this.localPlayer.x, target.y - this.localPlayer.y);
    }
    getAngleTo(target) {
      return Math.atan2(target.y - this.localPlayer.y, target.x - this.localPlayer.x);
    }
    getNearestEntity(filter) {
      let best;
      let bestDistSq = Infinity;
      for (const entity of this.entities.values()) {
        if (filter && !filter(entity)) continue;
        const dx = entity.x - this.localPlayer.x;
        const dy = entity.y - this.localPlayer.y;
        const dSq = dx * dx + dy * dy;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          best = entity;
        }
      }
      return best;
    }
    getLeaderboard() {
      return this.leaderboard.map((e) => ({ ...e }));
    }
    getChatHistory() {
      return this.chatHistory.map((m) => ({ ...m }));
    }
    applyPacket(packet) {
      const payload = packet.payload;
      switch (packet.type) {
        case "SPAWN_ACK": {
          if (Array.isArray(payload)) {
            const id = Number(payload[0]);
            if (!Number.isNaN(id)) this.localPlayer.id = id;
            if (typeof payload[1] === "string") this.localPlayer.name = payload[1];
            this.localPlayer.health = 100;
            this.localPlayer.maxHealth = 100;
            this.localPlayer.alive = true;
            this.events.emit("player:spawn", this.getLocalPlayer());
            break;
          }
          if (!payload || typeof payload !== "object") return;
          const p = payload;
          this.localPlayer.id = typeof p.id === "number" ? p.id : this.localPlayer.id;
          this.localPlayer.name = typeof p.name === "string" ? p.name : this.localPlayer.name;
          this.localPlayer.x = typeof p.x === "number" ? p.x : this.localPlayer.x;
          this.localPlayer.y = typeof p.y === "number" ? p.y : this.localPlayer.y;
          this.localPlayer.health = 100;
          this.localPlayer.alive = true;
          this.events.emit("player:spawn", this.getLocalPlayer());
          break;
        }
        case "DEATH": {
          this.localPlayer.alive = false;
          this.localPlayer.health = 0;
          this.events.emit("player:death", this.getLocalPlayer());
          break;
        }
        case "UPDATE_ENTITIES": {
          if (!Array.isArray(payload)) return;
          for (const raw of payload) {
            if (!raw || typeof raw !== "object") continue;
            const e = raw;
            if (typeof e.id !== "number") continue;
            if (e.removed === true) {
              this.removeEntity(e.id);
              continue;
            }
            if (typeof e.x !== "number" || typeof e.y !== "number") continue;
            const existing = this.entities.get(e.id);
            this.upsertEntity({
              id: e.id,
              type: typeof e.type === "string" ? e.type : existing?.type ?? "unknown",
              name: typeof e.name === "string" ? e.name : void 0,
              x: e.x,
              y: e.y,
              vx: typeof e.vx === "number" ? e.vx : void 0,
              vy: typeof e.vy === "number" ? e.vy : void 0,
              angle: typeof e.angle === "number" ? e.angle : void 0,
              radius: typeof e.radius === "number" ? e.radius : void 0,
              health: typeof e.health === "number" ? e.health : void 0,
              maxHealth: typeof e.maxHealth === "number" ? e.maxHealth : void 0,
              clanId: typeof e.clanId === "string" || e.clanId === null ? e.clanId : void 0,
              itemId: typeof e.itemId === "number" ? e.itemId : void 0,
              hatId: typeof e.hatId === "number" ? e.hatId : void 0,
              ownerId: typeof e.ownerId === "number" ? e.ownerId : void 0
            });
          }
          break;
        }
        case "REMOVE_ENTITY": {
          const id = typeof payload === "number" ? payload : payload && typeof payload === "object" && typeof payload.id === "number" ? payload.id : null;
          if (id !== null) this.removeEntity(id);
          break;
        }
        case "UPDATE_HEALTH": {
          if (!payload || typeof payload !== "object") return;
          const p = payload;
          const targetId = typeof p.id === "number" ? p.id : this.localPlayer.id;
          const nextHp = typeof p.health === "number" ? p.health : null;
          if (nextHp === null) return;
          if (targetId === this.localPlayer.id) {
            const prevHp = this.localPlayer.health;
            this.localPlayer.health = nextHp;
            if (typeof p.maxHealth === "number") this.localPlayer.maxHealth = p.maxHealth;
            if (nextHp < prevHp) {
              this.events.emit("player:damage", {
                previous: prevHp,
                current: nextHp,
                delta: prevHp - nextHp
              });
            }
          }
          if (targetId !== null && this.entities.has(targetId)) {
            this.entities.get(targetId).health = nextHp;
          }
          break;
        }
        case "UPDATE_RESOURCES": {
          if (!payload || typeof payload !== "object") return;
          const r = payload;
          if (typeof r.food === "number") this.localPlayer.resources.food = r.food;
          if (typeof r.wood === "number") this.localPlayer.resources.wood = r.wood;
          if (typeof r.stone === "number") this.localPlayer.resources.stone = r.stone;
          if (typeof r.gold === "number") this.localPlayer.resources.gold = r.gold;
          this.events.emit("player:resources", { ...this.localPlayer.resources });
          break;
        }
        case "LEADERBOARD": {
          if (!Array.isArray(payload)) return;
          this.leaderboard = payload.filter((item) => Boolean(item && typeof item === "object")).map((item, idx) => ({
            id: typeof item.id === "number" ? item.id : idx,
            name: typeof item.name === "string" ? item.name : "Unknown",
            score: typeof item.score === "number" ? item.score : 0,
            rank: typeof item.rank === "number" ? item.rank : idx + 1
          }));
          this.events.emit("leaderboard:update", this.getLeaderboard());
          break;
        }
        case "CHAT_BROADCAST": {
          let senderId = -1;
          let senderName;
          let text;
          let timestamp = Date.now();
          if (Array.isArray(payload)) {
            if (typeof payload[1] === "string") {
              senderId = Number(payload[0]) || -1;
              text = payload[1];
            } else if (Array.isArray(payload[0]) && typeof payload[0][1] === "string") {
              senderId = Number(payload[0][0]) || -1;
              text = String(payload[0][1]);
            } else if (typeof payload[0] === "string") {
              text = payload[0];
            }
          } else if (typeof payload === "string") {
            text = payload;
          } else if (payload && typeof payload === "object") {
            const m = payload;
            if (typeof m.text === "string") text = m.text;
            if (typeof m.senderId === "number") senderId = m.senderId;
            if (typeof m.senderName === "string") senderName = m.senderName;
            if (typeof m.timestamp === "number") timestamp = m.timestamp;
          }
          if (!text) return;
          const resolvedName = senderName ?? (senderId === this.localPlayer.id && this.localPlayer.name ? this.localPlayer.name : this.entities.get(senderId)?.name ?? "Unknown");
          const msg = { senderId, senderName: resolvedName, text, timestamp };
          this.chatHistory.push(msg);
          if (this.chatHistory.length > this.maxChatHistory) {
            this.chatHistory.shift();
          }
          this.events.emit("chat:message", msg);
          break;
        }
        case "CLAN_UPDATE":
        case "CLAN_JOIN_CREATE": {
          if (!payload || typeof payload !== "object") return;
          const c = payload;
          if (typeof c.clanId === "string" || c.clanId === null) {
            this.localPlayer.clanId = c.clanId;
          }
          break;
        }
        case "CLAN_DELETE": {
          this.localPlayer.clanId = null;
          break;
        }
        case "KILL_UPDATE": {
          if (Array.isArray(payload) && typeof payload[0] === "number") {
            this.localPlayer.kills = payload[0];
          } else if (payload && typeof payload === "object" && typeof payload.kills === "number") {
            this.localPlayer.kills = payload.kills;
          }
          break;
        }
        case "KILLED": {
          this.localPlayer.kills++;
          this.events.emit("stats:kill", { victim: typeof payload === "string" ? payload : void 0 });
          break;
        }
        case "PONG": {
          if (typeof payload === "number" && !Number.isNaN(payload)) {
            this.setPing(payload);
          } else if (payload && typeof payload === "object" && typeof payload.rtt === "number") {
            this.setPing(payload.rtt);
          } else if (this.getLastPingSentAt) {
            const sentAt = this.getLastPingSentAt();
            if (sentAt > 0) {
              this.setPing(Date.now() - sentAt);
            }
          }
          break;
        }
        default:
          break;
      }
    }
  };
  var GameActions = class {
    constructor(socket, _packets) {
      this.socket = socket;
    }
    spawn(name, skin = 0) {
      return this.socket.sendPacket("SPAWN", { name, skin });
    }
    move(angleOrMask) {
      return this.socket.sendPacket("MOVE", { direction: angleOrMask });
    }
    stopMove() {
      return this.socket.sendPacket("MOVE", { direction: null });
    }
    aim(angle) {
      return this.socket.sendPacket("ANGLE", { angle });
    }
    attack(angle) {
      if (angle !== void 0) {
        this.aim(angle);
      }
      return this.socket.sendPacket("ATTACK", { active: true, angle });
    }
    stopAttack() {
      return this.socket.sendPacket("STOP_ATTACK", { active: false });
    }
    selectItem(itemId) {
      return this.socket.sendPacket("SELECT_ITEM", { itemId });
    }
    placeItem(itemId, angle) {
      this.selectItem(itemId);
      if (angle !== void 0) {
        this.aim(angle);
      }
      return this.socket.sendPacket("PLACE", { itemId, angle });
    }
    equipHat(hatId) {
      return this.socket.sendPacket("EQUIP_HAT", { hatId });
    }
    buyHat(hatId) {
      return this.socket.sendPacket("BUY_HAT", { hatId });
    }
    upgrade(itemId) {
      return this.socket.sendPacket("UPGRADE", { itemId });
    }
    sendChat(message) {
      return this.socket.sendPacket("CHAT", { message });
    }
    createClan(name) {
      return this.socket.sendPacket("CLAN_CREATE", { name });
    }
    joinClan(clanId) {
      return this.socket.sendPacket("CLAN_JOIN", { clanId });
    }
    leaveClan() {
      return this.socket.sendPacket("CLAN_LEAVE", {});
    }
    ping() {
      return this.socket.sendPacket("PING", { t: Date.now() });
    }
  };
  var PacketDebugger = class {
    constructor(options) {
      this.entries = [];
      this.totalIn = 0;
      this.totalOut = 0;
      this.byOpcode = /* @__PURE__ */ new Map();
      this.unsubs = [];
      this.consoleFilter = null;
      this.events = options.events;
      this.maxEntries = options.maxEntries ?? 300;
    }
    start() {
      if (this.unsubs.length > 0) return;
      this.unsubs.push(
        this.events.on("packet:in", (pkt) => this.record(pkt, "in")),
        this.events.on("packet:out", (pkt) => this.record(pkt, "out"))
      );
    }
    stop() {
      for (const off of this.unsubs) off();
      this.unsubs = [];
      this.consoleFilter = null;
    }
    isRunning() {
      return this.unsubs.length > 0;
    }
    enableConsoleLog(filter = {}) {
      this.consoleFilter = filter;
      this.start();
    }
    disableConsoleLog() {
      this.consoleFilter = null;
    }
    getHistory(filter = {}) {
      let result = this.entries.filter((entry) => this.matches(entry, filter));
      if (filter.limit !== void 0 && filter.limit > 0) {
        result = result.slice(-filter.limit);
      }
      return result.map((e) => ({ ...e }));
    }
    getStats() {
      const byOpcode = {};
      for (const [op, count] of this.byOpcode.entries()) {
        byOpcode[op] = count;
      }
      return {
        totalIn: this.totalIn,
        totalOut: this.totalOut,
        byOpcode
      };
    }
    exportJSON(filter = {}) {
      return JSON.stringify(this.getHistory(filter), null, 2);
    }
    clear() {
      this.entries.length = 0;
      this.totalIn = 0;
      this.totalOut = 0;
      this.byOpcode.clear();
    }
    record(pkt, fallbackDirection) {
      if (!pkt || typeof pkt !== "object") return;
      const entry = {
        timestamp: Date.now(),
        direction: pkt.direction ?? fallbackDirection,
        type: pkt.type ?? "UNKNOWN",
        opcode: typeof pkt.opcode === "number" ? pkt.opcode : -1,
        payload: pkt.payload
      };
      if (entry.direction === "in") this.totalIn++;
      else this.totalOut++;
      this.byOpcode.set(entry.opcode, (this.byOpcode.get(entry.opcode) ?? 0) + 1);
      this.entries.push(entry);
      if (this.entries.length > this.maxEntries) {
        this.entries.shift();
      }
      if (this.consoleFilter && this.matches(entry, this.consoleFilter)) {
        console.log(`[SploopAPI:${entry.direction}] #${entry.opcode} ${entry.type}`, entry.payload);
      }
    }
    matches(entry, filter) {
      if (filter.direction && entry.direction !== filter.direction) return false;
      if (filter.types && !filter.types.includes(entry.type)) return false;
      if (filter.opcodes && !filter.opcodes.includes(entry.opcode)) return false;
      return true;
    }
  };

  // node_modules/sploop.io-api/dist/chunk-7EWYEFGI.mjs
  var InputManager = class {
    constructor(options = {}) {
      this.keysDown = /* @__PURE__ */ new Set();
      this.mouseDown = /* @__PURE__ */ new Set();
      this.clickTimestamps = /* @__PURE__ */ new Map();
      this.mousePos = { x: 0, y: 0 };
      this.attached = false;
      this.handleKeyDown = (ev) => {
        this.keysDown.add(ev.code);
      };
      this.handleKeyUp = (ev) => {
        this.keysDown.delete(ev.code);
      };
      this.handleMouseDown = (ev) => {
        this.mouseDown.add(ev.button);
        const now = Date.now();
        let list = this.clickTimestamps.get(ev.button);
        if (!list) {
          list = [];
          this.clickTimestamps.set(ev.button, list);
        }
        list.push(now);
        this.pruneClicks(ev.button, now);
      };
      this.handleMouseUp = (ev) => {
        this.mouseDown.delete(ev.button);
      };
      this.handleMouseMove = (ev) => {
        this.mousePos = { x: ev.clientX, y: ev.clientY };
      };
      this.handleBlur = () => {
        this.keysDown.clear();
        this.mouseDown.clear();
      };
      this.chatSelectors = options.chatSelectors ?? ["#chat", "#chat-wrapper input", "input[data-sploop-chat]"];
      this.target = options.target ?? (typeof window !== "undefined" ? window : null);
    }
    attach() {
      if (this.attached || !this.target) return;
      this.target.addEventListener("keydown", this.handleKeyDown);
      this.target.addEventListener("keyup", this.handleKeyUp);
      this.target.addEventListener("mousedown", this.handleMouseDown);
      this.target.addEventListener("mouseup", this.handleMouseUp);
      this.target.addEventListener("mousemove", this.handleMouseMove);
      this.target.addEventListener("blur", this.handleBlur);
      this.attached = true;
    }
    detach() {
      if (!this.attached || !this.target) return;
      this.target.removeEventListener("keydown", this.handleKeyDown);
      this.target.removeEventListener("keyup", this.handleKeyUp);
      this.target.removeEventListener("mousedown", this.handleMouseDown);
      this.target.removeEventListener("mouseup", this.handleMouseUp);
      this.target.removeEventListener("mousemove", this.handleMouseMove);
      this.target.removeEventListener("blur", this.handleBlur);
      this.keysDown.clear();
      this.mouseDown.clear();
      this.attached = false;
    }
    isKeyDown(code) {
      return this.keysDown.has(code);
    }
    isMouseDown(button = 0) {
      return this.mouseDown.has(button);
    }
    getMousePos() {
      return { ...this.mousePos };
    }
    getCps(button = 0) {
      const now = Date.now();
      this.pruneClicks(button, now);
      return this.clickTimestamps.get(button)?.length ?? 0;
    }
    isTypingInInput() {
      if (typeof document === "undefined") return false;
      const active = document.activeElement;
      if (!active) return false;
      const tag = active.tagName?.toUpperCase();
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
      if (active.isContentEditable) return true;
      for (const selector of this.chatSelectors) {
        try {
          if (active.matches?.(selector) || active.closest?.(selector)) return true;
        } catch {
        }
      }
      return false;
    }
    pruneClicks(button, now) {
      const list = this.clickTimestamps.get(button);
      if (!list) return;
      const cutoff = now - 1e3;
      while (list.length > 0 && list[0] < cutoff) {
        list.shift();
      }
    }
  };
  function parseCombo(combo) {
    const parts = combo.split("+").map((p) => p.trim()).filter(Boolean);
    let ctrl = false;
    let shift = false;
    let alt = false;
    let meta = false;
    let code = "";
    let mouseButton = null;
    for (const part of parts) {
      const lower = part.toLowerCase();
      if (lower === "ctrl" || lower === "control") ctrl = true;
      else if (lower === "shift") shift = true;
      else if (lower === "alt") alt = true;
      else if (lower === "meta" || lower === "cmd" || lower === "super") meta = true;
      else if (lower.startsWith("mouse")) {
        const btn = Number(lower.slice(5));
        mouseButton = Number.isNaN(btn) ? 0 : btn;
      } else {
        code = part;
      }
    }
    return { ctrl, shift, alt, meta, code, mouseButton };
  }
  function normalizeComboString(combo) {
    const p = parseCombo(combo);
    const parts = [];
    if (p.ctrl) parts.push("Ctrl");
    if (p.shift) parts.push("Shift");
    if (p.alt) parts.push("Alt");
    if (p.meta) parts.push("Meta");
    if (p.mouseButton !== null) parts.push(`Mouse${p.mouseButton}`);
    else if (p.code) parts.push(p.code);
    return parts.join("+");
  }
  var KeybindManager = class {
    constructor(options) {
      this.binds = /* @__PURE__ */ new Map();
      this.attached = false;
      this.handleKeyDown = (ev) => {
        if (ev.repeat) return;
        const typing = this.input.isTypingInInput();
        for (const bind of this.binds.values()) {
          if (!bind.enabled) continue;
          if (typing && !bind.allowWhileTyping) continue;
          if (bind.parsed.mouseButton !== null) continue;
          if (!this.matchesKeyboard(bind.parsed, ev)) continue;
          this.triggerDown(bind);
        }
      };
      this.handleKeyUp = (ev) => {
        for (const bind of this.binds.values()) {
          if (!bind.enabled || !bind.held) continue;
          if (bind.parsed.code === ev.code) {
            bind.held = false;
            bind.onRelease?.();
          }
        }
      };
      this.handleMouseDown = (ev) => {
        const typing = this.input.isTypingInInput();
        for (const bind of this.binds.values()) {
          if (!bind.enabled) continue;
          if (typing && !bind.allowWhileTyping) continue;
          if (bind.parsed.mouseButton === null) continue;
          if (bind.parsed.mouseButton === ev.button && bind.parsed.ctrl === ev.ctrlKey && bind.parsed.shift === ev.shiftKey && bind.parsed.alt === ev.altKey && bind.parsed.meta === ev.metaKey) {
            this.triggerDown(bind);
          }
        }
      };
      this.handleMouseUp = (ev) => {
        for (const bind of this.binds.values()) {
          if (!bind.enabled || !bind.held) continue;
          if (bind.parsed.mouseButton === ev.button) {
            bind.held = false;
            bind.onRelease?.();
          }
        }
      };
      this.input = options.input;
      this.storage = options.storage;
      this.events = options.events;
      this.target = options.target ?? (typeof window !== "undefined" ? window : null);
    }
    attach() {
      if (this.attached || !this.target) return;
      this.target.addEventListener("keydown", this.handleKeyDown);
      this.target.addEventListener("keyup", this.handleKeyUp);
      this.target.addEventListener("mousedown", this.handleMouseDown);
      this.target.addEventListener("mouseup", this.handleMouseUp);
      this.attached = true;
    }
    detach() {
      if (!this.attached || !this.target) return;
      this.target.removeEventListener("keydown", this.handleKeyDown);
      this.target.removeEventListener("keyup", this.handleKeyUp);
      this.target.removeEventListener("mousedown", this.handleMouseDown);
      this.target.removeEventListener("mouseup", this.handleMouseUp);
      this.attached = false;
    }
    register(config) {
      const savedCombo = this.storage.get(`keybind:${config.id}`, null);
      const combo = normalizeComboString(savedCombo ?? config.combo);
      this.binds.set(config.id, {
        ...config,
        combo,
        mode: config.mode ?? "press",
        enabled: config.enabled ?? true,
        parsed: parseCombo(combo),
        toggled: false,
        held: false
      });
    }
    unregister(id) {
      this.binds.delete(id);
    }
    rebind(id, newCombo) {
      const bind = this.binds.get(id);
      if (!bind) return;
      const normalized = normalizeComboString(newCombo);
      bind.combo = normalized;
      bind.parsed = parseCombo(normalized);
      this.storage.set(`keybind:${id}`, normalized);
      this.events.emit("keybind:rebound", { id, combo: normalized });
    }
    setEnabled(id, enabled) {
      const bind = this.binds.get(id);
      if (bind) bind.enabled = enabled;
    }
    getBind(id) {
      const b = this.binds.get(id);
      if (!b) return void 0;
      return { id: b.id, combo: b.combo, mode: b.mode, enabled: b.enabled, description: b.description };
    }
    listBinds() {
      return Array.from(this.binds.values()).map((b) => ({
        id: b.id,
        combo: b.combo,
        mode: b.mode,
        enabled: b.enabled,
        description: b.description
      }));
    }
    findConflicts(combo, ignoreId) {
      const norm = normalizeComboString(combo);
      const out = [];
      for (const bind of this.binds.values()) {
        if (bind.id !== ignoreId && bind.combo === norm) {
          out.push(bind.id);
        }
      }
      return out;
    }
    matchesKeyboard(parsed, ev) {
      const codeLower = parsed.code.toLowerCase();
      if (codeLower !== ev.code.toLowerCase()) return false;
      const isShiftKey = codeLower === "shiftleft" || codeLower === "shiftright";
      const isCtrlKey = codeLower === "controlleft" || codeLower === "controlright";
      const isAltKey = codeLower === "altleft" || codeLower === "altright";
      const isMetaKey = codeLower === "metaleft" || codeLower === "metaright";
      return (isCtrlKey || parsed.ctrl === ev.ctrlKey) && (isShiftKey || parsed.shift === ev.shiftKey) && (isAltKey || parsed.alt === ev.altKey) && (isMetaKey || parsed.meta === ev.metaKey);
    }
    triggerDown(bind) {
      if (bind.mode === "toggle") {
        bind.toggled = !bind.toggled;
        bind.onTrigger(bind.toggled);
        this.events.emit("keybind:trigger", { id: bind.id, active: bind.toggled });
        return;
      }
      if (bind.mode === "hold") {
        bind.held = true;
        bind.onTrigger(true);
        this.events.emit("keybind:trigger", { id: bind.id, active: true });
        return;
      }
      bind.onTrigger(true);
      this.events.emit("keybind:trigger", { id: bind.id, active: true });
    }
  };
  function abortableDelay(ms, signal) {
    if (signal.aborted) return Promise.resolve();
    return new Promise((resolve) => {
      const onAbort = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        signal.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      signal.addEventListener("abort", onAbort, { once: true });
    });
  }
  var MacroBuilder = class _MacroBuilder {
    constructor() {
      this.steps = [];
    }
    action(fn) {
      this.steps.push(fn);
      return this;
    }
    delay(ms) {
      this.steps.push((ctx) => abortableDelay(ms, ctx.signal));
      return this;
    }
    repeat(count, fn) {
      for (let i = 0; i < count; i++) {
        const sub = new _MacroBuilder();
        fn(sub, i);
        this.steps.push(...sub.build());
      }
      return this;
    }
    waitUntil(predicate, timeoutMs = 5e3, pollMs = 15) {
      this.steps.push(async (ctx) => {
        const deadline = Date.now() + timeoutMs;
        while (!ctx.signal.aborted && !predicate() && Date.now() < deadline) {
          await abortableDelay(pollMs, ctx.signal);
        }
      });
      return this;
    }
    selectItem(itemId) {
      return this.action((ctx) => {
        ctx.actions.selectItem(itemId);
      });
    }
    equipHat(hatId) {
      return this.action((ctx) => {
        ctx.actions.equipHat(hatId);
      });
    }
    attack(angle) {
      return this.action((ctx) => {
        ctx.actions.attack(angle);
      });
    }
    stopAttack() {
      return this.action((ctx) => {
        ctx.actions.stopAttack();
      });
    }
    place(itemId, angle) {
      return this.action((ctx) => {
        ctx.actions.placeItem(itemId, angle);
      });
    }
    aim(angle) {
      return this.action((ctx) => {
        ctx.actions.aim(angle);
      });
    }
    chat(message) {
      return this.action((ctx) => {
        ctx.actions.sendChat(message);
      });
    }
    build() {
      return [...this.steps];
    }
  };
  var MacroEngine = class {
    constructor(options) {
      this.macros = /* @__PURE__ */ new Map();
      this.events = options.events;
      this.actions = options.actions;
    }
    define(name, buildFn, options = {}) {
      const builder = new MacroBuilder();
      buildFn(builder);
      this.macros.set(name, {
        name,
        steps: builder.build(),
        cooldownMs: options.cooldownMs ?? 0,
        concurrency: options.concurrency ?? "ignore",
        lastRunAt: 0,
        controller: null,
        queue: Promise.resolve(),
        generation: 0
      });
    }
    undefine(name) {
      this.cancel(name);
      this.macros.delete(name);
    }
    async run(name, data) {
      const entry = this.macros.get(name);
      if (!entry) throw new Error(`Macro "${name}" is not defined`);
      const now = Date.now();
      if (entry.cooldownMs > 0 && now - entry.lastRunAt < entry.cooldownMs) {
        return;
      }
      if (entry.concurrency === "queue") {
        const gen = entry.generation;
        const chained = entry.queue.then(() => {
          if (entry.generation !== gen) return;
          return this.execute(entry, data);
        });
        entry.queue = chained.catch(() => {
        });
        return chained;
      }
      if (entry.controller) {
        if (entry.concurrency === "ignore") return;
        if (entry.concurrency === "restart") {
          entry.controller.abort();
          entry.controller = null;
        }
      }
      return this.execute(entry, data);
    }
    cancel(name) {
      const entry = this.macros.get(name);
      if (!entry) return;
      entry.generation++;
      if (!entry.controller) return;
      entry.controller.abort();
      entry.controller = null;
      this.events.emit("macro:cancel", { name });
    }
    cancelAll() {
      for (const name of this.macros.keys()) {
        this.cancel(name);
      }
    }
    isRunning(name) {
      return Boolean(this.macros.get(name)?.controller);
    }
    listMacros() {
      return Array.from(this.macros.keys());
    }
    async execute(entry, data) {
      const controller = new AbortController();
      entry.controller = controller;
      entry.lastRunAt = Date.now();
      this.events.emit("macro:start", { name: entry.name });
      const ctx = {
        signal: controller.signal,
        actions: this.actions,
        data
      };
      try {
        for (const step of entry.steps) {
          if (controller.signal.aborted) break;
          await step(ctx);
        }
      } finally {
        if (entry.controller === controller) {
          entry.controller = null;
        }
        this.events.emit("macro:end", { name: entry.name, aborted: controller.signal.aborted });
      }
    }
  };

  // node_modules/sploop.io-api/dist/chunk-3N4DB6IO.mjs
  var OverlayRenderer = class {
    constructor(ctx) {
      this.ctx = ctx;
    }
    clear() {
      this.ctx.clearRect(0, 0, this.ctx.canvas.width, this.ctx.canvas.height);
    }
    worldToScreen(wx, wy, cam) {
      const cx = this.ctx.canvas.width / 2;
      const cy = this.ctx.canvas.height / 2;
      return {
        x: cx + (wx - cam.x) * cam.zoom,
        y: cy + (wy - cam.y) * cam.zoom
      };
    }
    screenToWorld(sx, sy, cam) {
      const cx = this.ctx.canvas.width / 2;
      const cy = this.ctx.canvas.height / 2;
      const zoom = cam.zoom || 1;
      return {
        x: cam.x + (sx - cx) / zoom,
        y: cam.y + (sy - cy) / zoom
      };
    }
    drawLine(x1, y1, x2, y2, style = {}) {
      this.ctx.save();
      this.applyStyle(style);
      this.ctx.beginPath();
      this.ctx.moveTo(x1, y1);
      this.ctx.lineTo(x2, y2);
      this.ctx.stroke();
      this.ctx.restore();
    }
    drawTracer(fromX, fromY, toX, toY, color = "#ff4d6d", lineWidth = 2) {
      this.drawLine(fromX, fromY, toX, toY, { color, lineWidth, alpha: 0.85 });
    }
    drawCircle(x, y, radius, style = {}) {
      this.ctx.save();
      this.applyStyle(style);
      this.ctx.beginPath();
      this.ctx.arc(x, y, radius, 0, Math.PI * 2);
      if (style.fill) {
        this.ctx.fillStyle = style.fill;
        this.ctx.fill();
      }
      this.ctx.stroke();
      this.ctx.restore();
    }
    drawRangeRing(x, y, radius, color = "rgba(102, 224, 255, 0.7)") {
      this.drawCircle(x, y, radius, { color, lineWidth: 1.5, dash: [6, 4] });
    }
    drawRect(x, y, w, h, style = {}) {
      this.ctx.save();
      this.applyStyle(style);
      if (style.fill) {
        this.ctx.fillStyle = style.fill;
        this.ctx.fillRect(x, y, w, h);
      }
      this.ctx.strokeRect(x, y, w, h);
      this.ctx.restore();
    }
    drawHitbox(x, y, radius, color = "#ffd166") {
      this.drawCircle(x, y, radius, { color, lineWidth: 2, alpha: 0.9 });
    }
    drawHealthBar(x, y, width, height, health, maxHealth, fillColor = "#52d17a") {
      const ratio = maxHealth > 0 ? Math.max(0, Math.min(1, health / maxHealth)) : 0;
      this.ctx.save();
      this.ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
      this.ctx.fillRect(x - width / 2, y, width, height);
      this.ctx.fillStyle = fillColor;
      this.ctx.fillRect(x - width / 2, y, width * ratio, height);
      this.ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
      this.ctx.lineWidth = 1;
      this.ctx.strokeRect(x - width / 2, y, width, height);
      this.ctx.restore();
    }
    drawLabel(x, y, text, options = {}) {
      this.ctx.save();
      this.ctx.font = options.font ?? "600 13px Inter, system-ui, sans-serif";
      this.ctx.textAlign = options.align ?? "center";
      this.ctx.strokeStyle = options.outline ?? "rgba(0, 0, 0, 0.85)";
      this.ctx.lineWidth = 3;
      this.ctx.strokeText(text, x, y);
      this.ctx.fillStyle = options.color ?? "#ffffff";
      this.ctx.fillText(text, x, y);
      this.ctx.restore();
    }
    drawCrosshair(x, y, size = 10, color = "#ffffff", gap = 3) {
      this.drawLine(x - size, y, x - gap, y, { color, lineWidth: 2 });
      this.drawLine(x + gap, y, x + size, y, { color, lineWidth: 2 });
      this.drawLine(x, y - size, x, y - gap, { color, lineWidth: 2 });
      this.drawLine(x, y + gap, x, y + size, { color, lineWidth: 2 });
    }
    applyStyle(style) {
      if (style.color) this.ctx.strokeStyle = style.color;
      if (style.lineWidth !== void 0) this.ctx.lineWidth = style.lineWidth;
      if (style.alpha !== void 0) this.ctx.globalAlpha = style.alpha;
      if (style.dash && typeof this.ctx.setLineDash === "function") {
        this.ctx.setLineDash(style.dash);
      }
    }
  };
  var CanvasHook = class {
    constructor(options = {}) {
      this.targetCanvas = null;
      this.overlayCanvas = null;
      this.renderer = null;
      this.resizeListener = null;
      this.selector = options.selector ?? "#game-canvas, canvas";
      this.zIndex = options.zIndex ?? 9990;
    }
    attach(selectorOrCanvas) {
      if (typeof document === "undefined") return null;
      if (this.overlayCanvas) return this.renderer;
      let target = null;
      if (typeof selectorOrCanvas === "string") {
        target = document.querySelector(selectorOrCanvas);
      } else if (selectorOrCanvas) {
        target = selectorOrCanvas;
      } else {
        target = document.querySelector(this.selector);
      }
      this.targetCanvas = target;
      const overlay = document.createElement("canvas");
      overlay.setAttribute("data-sploop-overlay", "true");
      overlay.style.position = "fixed";
      overlay.style.top = "0";
      overlay.style.left = "0";
      overlay.style.width = "100vw";
      overlay.style.height = "100vh";
      overlay.style.pointerEvents = "none";
      overlay.style.zIndex = String(this.zIndex);
      document.body.appendChild(overlay);
      this.overlayCanvas = overlay;
      this.syncSize();
      if (typeof window !== "undefined") {
        this.resizeListener = () => this.syncSize();
        window.addEventListener("resize", this.resizeListener);
      }
      const ctx = overlay.getContext("2d");
      this.renderer = ctx ? new OverlayRenderer(ctx) : null;
      return this.renderer;
    }
    detach() {
      if (this.resizeListener && typeof window !== "undefined") {
        window.removeEventListener("resize", this.resizeListener);
        this.resizeListener = null;
      }
      this.overlayCanvas?.remove();
      this.overlayCanvas = null;
      this.targetCanvas = null;
      this.renderer = null;
    }
    syncSize() {
      if (!this.overlayCanvas) return;
      if (this.targetCanvas && this.targetCanvas.width > 0 && this.targetCanvas.height > 0) {
        this.overlayCanvas.width = this.targetCanvas.width;
        this.overlayCanvas.height = this.targetCanvas.height;
      } else if (typeof window !== "undefined") {
        this.overlayCanvas.width = window.innerWidth || 1280;
        this.overlayCanvas.height = window.innerHeight || 720;
      }
    }
    getOverlayCanvas() {
      return this.overlayCanvas;
    }
    getContext() {
      return this.overlayCanvas?.getContext("2d") ?? null;
    }
    getRenderer() {
      return this.renderer;
    }
  };
  var THEME_STYLES = {
    dark: { bg: "rgba(18, 20, 28, 0.88)", fg: "#f3f4f6", border: "rgba(255,255,255,0.12)" },
    light: { bg: "rgba(255, 255, 255, 0.92)", fg: "#111827", border: "rgba(0,0,0,0.12)" },
    glass: { bg: "rgba(15, 23, 42, 0.45)", fg: "#ffffff", border: "rgba(255,255,255,0.22)" }
  };
  var HudManager = class {
    constructor(options) {
      this.root = null;
      this.toastContainer = null;
      this.widgets = /* @__PURE__ */ new Map();
      this.widgetCleanups = /* @__PURE__ */ new Map();
      this.toastTimers = /* @__PURE__ */ new Set();
      this.enabled = /* @__PURE__ */ new Set();
      this.storage = options.storage;
      this.theme = options.theme ?? this.storage.get("hud:theme", "glass");
    }
    mount() {
      if (typeof document === "undefined" || this.root) return;
      const root = document.createElement("div");
      root.setAttribute("data-sploop-hud", "true");
      root.style.position = "fixed";
      root.style.inset = "0";
      root.style.pointerEvents = "none";
      root.style.zIndex = "9995";
      root.style.fontFamily = "Inter, system-ui, sans-serif";
      document.body.appendChild(root);
      this.root = root;
      const toasts = document.createElement("div");
      toasts.setAttribute("data-sploop-toasts", "true");
      toasts.style.position = "fixed";
      toasts.style.top = "16px";
      toasts.style.right = "16px";
      toasts.style.display = "flex";
      toasts.style.flexDirection = "column";
      toasts.style.gap = "8px";
      root.appendChild(toasts);
      this.toastContainer = toasts;
      for (const id of this.enabled) {
        this.createWidgetElement(id);
      }
    }
    unmount() {
      for (const timer of this.toastTimers) {
        clearTimeout(timer);
      }
      this.toastTimers.clear();
      for (const cleanup of this.widgetCleanups.values()) {
        cleanup();
      }
      this.widgetCleanups.clear();
      this.root?.remove();
      this.root = null;
      this.toastContainer = null;
      this.widgets.clear();
    }
    setTheme(theme) {
      this.theme = theme;
      this.storage.set("hud:theme", theme);
      for (const el of this.widgets.values()) {
        this.applyTheme(el);
      }
    }
    enableWidget(id) {
      this.enabled.add(id);
      if (this.root && !this.widgets.has(id)) {
        this.createWidgetElement(id);
      }
    }
    disableWidget(id) {
      this.enabled.delete(id);
      const cleanup = this.widgetCleanups.get(id);
      if (cleanup) {
        cleanup();
        this.widgetCleanups.delete(id);
      }
      const el = this.widgets.get(id);
      if (el) {
        el.remove();
        this.widgets.delete(id);
      }
    }
    setWidgetPosition(id, x, y) {
      this.storage.set(`hud:pos:${id}`, { x, y });
      const el = this.widgets.get(id);
      if (el) {
        el.style.left = `${x}px`;
        el.style.top = `${y}px`;
      }
    }
    resetPositions() {
      let idx = 0;
      for (const id of this.widgets.keys()) {
        const y = 16 + idx * 38;
        this.storage.remove(`hud:pos:${id}`);
        const el = this.widgets.get(id);
        if (el) {
          el.style.left = "16px";
          el.style.top = `${y}px`;
        }
        idx++;
      }
    }
    update(metrics) {
      const fpsEl = this.widgets.get("fps");
      if (fpsEl && metrics.fps !== void 0) {
        fpsEl.textContent = `FPS: ${Math.round(metrics.fps)}`;
      }
      const pingEl = this.widgets.get("ping");
      if (pingEl && metrics.ping !== void 0) {
        pingEl.textContent = `Ping: ${Math.round(metrics.ping)} ms`;
      }
      const cpsEl = this.widgets.get("cps");
      if (cpsEl && (metrics.cpsLeft !== void 0 || metrics.cpsRight !== void 0)) {
        cpsEl.textContent = `CPS: ${metrics.cpsLeft ?? 0} | ${metrics.cpsRight ?? 0}`;
      }
      const ksEl = this.widgets.get("keystrokes");
      if (ksEl && metrics.keysDown) {
        const k = metrics.keysDown;
        ksEl.textContent = `[${k.w ? "W" : "w"}] [${k.a ? "A" : "a"}] [${k.s ? "S" : "s"}] [${k.d ? "D" : "d"}] ${k.space ? "[SPACE]" : ""}`;
      }
      const resEl = this.widgets.get("resources");
      if (resEl && metrics.resources) {
        const r = metrics.resources;
        resEl.textContent = `Food ${r.food} | Wood ${r.wood} | Stone ${r.stone} | Gold ${r.gold}`;
      }
      const statsEl = this.widgets.get("stats");
      if (statsEl && metrics.stats) {
        const s = metrics.stats;
        statsEl.textContent = `K/D: ${s.kills}/${s.deaths} (${s.kdRatio.toFixed(1)}) \xB7 Streak: ${s.currentStreak}`;
      }
      const coordsEl = this.widgets.get("coords");
      if (coordsEl && metrics.coords) {
        const c = metrics.coords;
        const nearby = c.nearbyCount !== void 0 ? ` \xB7 Nearby: ${c.nearbyCount}` : "";
        coordsEl.textContent = `Pos: ${Math.round(c.x)}, ${Math.round(c.y)}${nearby}`;
      }
    }
    toast(message, options = {}) {
      if (typeof document === "undefined" || !this.toastContainer) return;
      const item = document.createElement("div");
      item.textContent = message;
      item.style.padding = "8px 14px";
      item.style.borderRadius = "8px";
      item.style.fontSize = "13px";
      item.style.fontWeight = "600";
      this.applyTheme(item);
      this.toastContainer.appendChild(item);
      const duration = options.durationMs ?? 2500;
      const timer = setTimeout(() => {
        this.toastTimers.delete(timer);
        item.remove();
      }, duration);
      this.toastTimers.add(timer);
    }
    createWidgetElement(id) {
      if (!this.root || typeof document === "undefined") return;
      const el = document.createElement("div");
      el.setAttribute("data-sploop-widget", id);
      el.style.position = "fixed";
      el.style.pointerEvents = "auto";
      el.style.cursor = "move";
      el.style.padding = "6px 10px";
      el.style.borderRadius = "8px";
      el.style.fontSize = "12px";
      el.style.fontWeight = "600";
      el.style.userSelect = "none";
      const index = this.widgets.size;
      const savedPos = this.storage.get(`hud:pos:${id}`, {
        x: 16,
        y: 16 + index * 38
      });
      el.style.left = `${savedPos.x}px`;
      el.style.top = `${savedPos.y}px`;
      this.applyTheme(el);
      const cleanup = this.makeDraggable(el, id);
      this.widgetCleanups.set(id, cleanup);
      this.root.appendChild(el);
      this.widgets.set(id, el);
    }
    applyTheme(el) {
      const t = THEME_STYLES[this.theme];
      el.style.background = t.bg;
      el.style.color = t.fg;
      el.style.border = `1px solid ${t.border}`;
    }
    makeDraggable(el, id) {
      let dragging = false;
      let offsetX = 0;
      let offsetY = 0;
      const onMouseDown = (ev) => {
        dragging = true;
        offsetX = ev.clientX - el.offsetLeft;
        offsetY = ev.clientY - el.offsetTop;
      };
      const onMouseMove = (ev) => {
        if (!dragging) return;
        const x = Math.max(0, ev.clientX - offsetX);
        const y = Math.max(0, ev.clientY - offsetY);
        el.style.left = `${x}px`;
        el.style.top = `${y}px`;
      };
      const onMouseUp = () => {
        if (!dragging) return;
        dragging = false;
        this.storage.set(`hud:pos:${id}`, {
          x: parseInt(el.style.left, 10) || 0,
          y: parseInt(el.style.top, 10) || 0
        });
      };
      el.addEventListener("mousedown", onMouseDown);
      if (typeof window !== "undefined") {
        window.addEventListener("mousemove", onMouseMove);
        window.addEventListener("mouseup", onMouseUp);
      }
      return () => {
        el.removeEventListener("mousedown", onMouseDown);
        if (typeof window !== "undefined") {
          window.removeEventListener("mousemove", onMouseMove);
          window.removeEventListener("mouseup", onMouseUp);
        }
      };
    }
  };
  var MenuBuilder = class {
    constructor(options) {
      this.sections = [];
      this.root = null;
      this.openState = false;
      this.activeCaptureCleanup = null;
      this.storage = options.storage;
      this.title = options.title ?? "SploopAPI Settings";
    }
    addSection(section) {
      this.sections.push(section);
      if (this.root) {
        this.render();
      }
    }
    mount() {
      if (typeof document === "undefined" || this.root) return;
      const root = document.createElement("div");
      root.setAttribute("data-sploop-menu", "true");
      root.style.position = "fixed";
      root.style.top = "50%";
      root.style.left = "50%";
      root.style.transform = "translate(-50%, -50%)";
      root.style.width = "360px";
      root.style.maxHeight = "75vh";
      root.style.overflowY = "auto";
      root.style.background = "rgba(18, 20, 28, 0.94)";
      root.style.color = "#f3f4f6";
      root.style.border = "1px solid rgba(255,255,255,0.14)";
      root.style.borderRadius = "12px";
      root.style.padding = "16px";
      root.style.zIndex = "9999";
      root.style.fontFamily = "Inter, system-ui, sans-serif";
      root.style.display = this.openState ? "block" : "none";
      document.body.appendChild(root);
      this.root = root;
      this.render();
    }
    unmount() {
      this.clearCapture();
      this.root?.remove();
      this.root = null;
      this.openState = false;
    }
    open() {
      this.openState = true;
      if (this.root) this.root.style.display = "block";
    }
    close() {
      this.openState = false;
      if (this.root) this.root.style.display = "none";
    }
    toggle() {
      if (this.openState) this.close();
      else this.open();
    }
    isOpen() {
      return this.openState;
    }
    clearCapture() {
      this.activeCaptureCleanup?.();
      this.activeCaptureCleanup = null;
    }
    render() {
      if (!this.root || typeof document === "undefined") return;
      this.clearCapture();
      this.root.innerHTML = "";
      const header = document.createElement("div");
      header.style.fontWeight = "700";
      header.style.fontSize = "15px";
      header.style.marginBottom = "12px";
      header.textContent = this.title;
      this.root.appendChild(header);
      for (const section of this.sections) {
        const secEl = document.createElement("div");
        secEl.style.marginBottom = "14px";
        const secTitle = document.createElement("div");
        secTitle.textContent = section.title;
        secTitle.style.fontSize = "12px";
        secTitle.style.textTransform = "uppercase";
        secTitle.style.opacity = "0.7";
        secTitle.style.marginBottom = "8px";
        secEl.appendChild(secTitle);
        for (const ctrl of section.controls) {
          secEl.appendChild(this.renderControl(ctrl));
        }
        this.root.appendChild(secEl);
      }
    }
    renderControl(ctrl) {
      const row = document.createElement("div");
      row.style.display = "flex";
      row.style.alignItems = "center";
      row.style.justifyContent = "space-between";
      row.style.marginBottom = "8px";
      row.style.fontSize = "13px";
      if (ctrl.type === "divider") {
        row.style.borderTop = "1px solid rgba(255,255,255,0.1)";
        row.style.paddingTop = "6px";
        if (ctrl.label) row.textContent = ctrl.label;
        return row;
      }
      if (ctrl.type === "button") {
        const btn = document.createElement("button");
        btn.textContent = ctrl.label;
        btn.style.width = "100%";
        btn.style.padding = "6px 10px";
        btn.style.borderRadius = "6px";
        btn.style.cursor = "pointer";
        btn.addEventListener("click", () => ctrl.onClick());
        row.appendChild(btn);
        return row;
      }
      const label = document.createElement("label");
      label.textContent = ctrl.label;
      row.appendChild(label);
      const storageKey = `menu:${ctrl.key}`;
      if (ctrl.type === "toggle") {
        const input = document.createElement("input");
        input.type = "checkbox";
        input.setAttribute("data-sploop-control", ctrl.key);
        input.checked = this.storage.get(storageKey, ctrl.defaultValue);
        input.addEventListener("change", () => {
          this.storage.set(storageKey, input.checked);
          ctrl.onChange?.(input.checked);
        });
        row.appendChild(input);
      } else if (ctrl.type === "slider") {
        const input = document.createElement("input");
        input.type = "range";
        input.setAttribute("data-sploop-control", ctrl.key);
        input.min = String(ctrl.min);
        input.max = String(ctrl.max);
        input.step = String(ctrl.step ?? 1);
        input.value = String(this.storage.get(storageKey, ctrl.defaultValue));
        input.addEventListener("input", () => {
          const val = Number(input.value);
          this.storage.set(storageKey, val);
          ctrl.onChange?.(val);
        });
        row.appendChild(input);
      } else if (ctrl.type === "select") {
        const select = document.createElement("select");
        select.setAttribute("data-sploop-control", ctrl.key);
        const current = this.storage.get(storageKey, ctrl.defaultValue);
        for (const opt of ctrl.options) {
          const o = document.createElement("option");
          o.value = opt;
          o.textContent = opt;
          o.selected = opt === current;
          select.appendChild(o);
        }
        select.addEventListener("change", () => {
          this.storage.set(storageKey, select.value);
          ctrl.onChange?.(select.value);
        });
        row.appendChild(select);
      } else if (ctrl.type === "color" || ctrl.type === "text") {
        const input = document.createElement("input");
        input.type = ctrl.type;
        input.setAttribute("data-sploop-control", ctrl.key);
        input.value = this.storage.get(storageKey, ctrl.defaultValue);
        input.addEventListener("change", () => {
          this.storage.set(storageKey, input.value);
          ctrl.onChange?.(input.value);
        });
        row.appendChild(input);
      } else if (ctrl.type === "keybind") {
        const btn = document.createElement("button");
        btn.setAttribute("data-sploop-control", ctrl.key);
        btn.textContent = this.storage.get(storageKey, ctrl.defaultValue);
        btn.addEventListener("click", () => {
          this.clearCapture();
          btn.textContent = "Press key...";
          const capture = (ev) => {
            ev.preventDefault();
            const parts = [];
            if (ev.ctrlKey) parts.push("Ctrl");
            if (ev.shiftKey) parts.push("Shift");
            if (ev.altKey) parts.push("Alt");
            parts.push(ev.code);
            const combo = parts.join("+");
            btn.textContent = combo;
            this.storage.set(storageKey, combo);
            ctrl.onChange?.(combo);
            this.clearCapture();
          };
          window.addEventListener("keydown", capture, true);
          this.activeCaptureCleanup = () => window.removeEventListener("keydown", capture, true);
        });
        row.appendChild(btn);
      }
      return row;
    }
  };
  var PRESET_TONES = {
    kill: { freq: 880, durationMs: 110, wave: "triangle" },
    hit: { freq: 320, durationMs: 60, wave: "square" },
    lowHealth: { freq: 220, durationMs: 180, wave: "sawtooth" },
    toggle: { freq: 520, durationMs: 55, wave: "sine" },
    success: { freq: 720, durationMs: 120, wave: "sine" },
    error: { freq: 180, durationMs: 150, wave: "sawtooth" }
  };
  var SoundManager = class {
    constructor(options) {
      this.ctx = null;
      this.storage = options.storage;
      this.volume = options.volume ?? this.storage.get("sound:volume", 0.5);
      this.muted = this.storage.get("sound:muted", false);
    }
    setVolume(volume) {
      this.volume = Math.max(0, Math.min(1, volume));
      this.storage.set("sound:volume", this.volume);
    }
    getVolume() {
      return this.volume;
    }
    setMuted(muted) {
      this.muted = muted;
      this.storage.set("sound:muted", muted);
    }
    isMuted() {
      return this.muted;
    }
    play(preset) {
      const tone = PRESET_TONES[preset];
      this.playBeep(tone.freq, tone.durationMs, tone.wave);
    }
    playBeep(frequency = 440, durationMs = 100, type = "sine") {
      if (this.muted || this.volume <= 0) return;
      if (typeof window === "undefined") return;
      const AudioCtx = window.AudioContext ?? window.webkitAudioContext;
      if (!AudioCtx) return;
      try {
        if (!this.ctx) {
          this.ctx = new AudioCtx();
        }
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = type;
        osc.frequency.value = frequency;
        gain.gain.value = this.volume * 0.25;
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start();
        osc.stop(this.ctx.currentTime + durationMs / 1e3);
      } catch {
      }
    }
    playUrl(url) {
      if (this.muted || this.volume <= 0 || typeof Audio === "undefined") return;
      try {
        const audio = new Audio(url);
        audio.volume = this.volume;
        void audio.play();
      } catch {
      }
    }
    destroy() {
      if (this.ctx && typeof this.ctx.close === "function") {
        void this.ctx.close();
      }
      this.ctx = null;
    }
  };
  var ThemeManager = class {
    constructor(options) {
      this.styleEl = null;
      this.storage = options.storage;
      this.transparentUi = this.storage.get("theme:transparentUi", false);
      this.hideClutter = this.storage.get("theme:hideClutter", false);
      this.customCss = this.storage.get("theme:customCss", "");
      this.gameZoom = this.storage.get("theme:gameZoom", 1);
      this.crosshair = this.storage.get("theme:crosshair", {
        style: "none",
        color: "#ffffff",
        size: 10
      });
    }
    setTransparentUi(enabled) {
      this.transparentUi = enabled;
      this.storage.set("theme:transparentUi", enabled);
      this.applyStyles();
    }
    setHideClutter(enabled) {
      this.hideClutter = enabled;
      this.storage.set("theme:hideClutter", enabled);
      this.applyStyles();
    }
    setGameZoom(scale) {
      this.gameZoom = Math.max(0.5, Math.min(2, scale));
      this.storage.set("theme:gameZoom", this.gameZoom);
      this.applyStyles();
    }
    setCustomCrosshair(style, color = "#ffffff", size = 10) {
      this.crosshair = { style, color, size };
      this.storage.set("theme:crosshair", this.crosshair);
    }
    getCrosshairConfig() {
      return { ...this.crosshair };
    }
    setCustomCss(css) {
      this.customCss = css;
      this.storage.set("theme:customCss", css);
      this.applyStyles();
    }
    applyStyles() {
      if (typeof document === "undefined") return;
      const chunks = [];
      if (this.transparentUi) {
        chunks.push(
          `#hat-menu, #clan-menu, #homepage, .menu-panel { background: rgba(15, 20, 18, 0.55) !important; backdrop-filter: blur(8px); }`
        );
      }
      if (this.hideClutter) {
        chunks.push(
          `#promo-banner, .ad-container, .adsbygoogle { display: none !important; } body { overflow: hidden; }`
        );
      }
      if (this.gameZoom !== 1) {
        chunks.push(`#game-canvas { transform: scale(${this.gameZoom}); transform-origin: center center; }`);
      }
      if (this.customCss.trim()) {
        chunks.push(this.customCss);
      }
      if (chunks.length === 0) {
        this.styleEl?.remove();
        this.styleEl = null;
        return;
      }
      if (!this.styleEl) {
        this.styleEl = document.createElement("style");
        this.styleEl.setAttribute("data-sploop-theme", "true");
        (document.head ?? document.body).appendChild(this.styleEl);
      }
      this.styleEl.textContent = chunks.join("\n");
    }
    destroy() {
      this.styleEl?.remove();
      this.styleEl = null;
    }
  };

  // node_modules/sploop.io-api/dist/chunk-3Y3LDA3D.mjs
  var TargetSelector = class {
    constructor(world) {
      this.world = world;
    }
    selectAll(filter = {}) {
      const me = this.world.getLocalPlayer();
      const excludeSelf = filter.excludeSelf ?? true;
      const excludeClan = filter.excludeClan ?? true;
      const allowedTypes = filter.types ? new Set(filter.types) : null;
      const candidates = this.world.getEntities().filter((e) => {
        if (excludeSelf && me.id !== null && e.id === me.id) return false;
        if (excludeClan && me.clanId && e.clanId && e.clanId === me.clanId) return false;
        if (allowedTypes && !allowedTypes.has(e.type)) return false;
        if (filter.maxRange !== void 0) {
          const dist = Math.hypot(e.x - me.x, e.y - me.y);
          if (dist > filter.maxRange) return false;
        }
        if (filter.predicate && !filter.predicate(e)) return false;
        return true;
      });
      const scored = candidates.map((entity) => {
        const dist = Math.hypot(entity.x - me.x, entity.y - me.y);
        let score;
        if (filter.scorer) {
          score = filter.scorer(entity, dist);
        } else if (filter.sortBy === "lowestHealth") {
          score = entity.health ?? Infinity;
        } else if (filter.sortBy === "highestHealth") {
          score = -(entity.health ?? 0);
        } else {
          score = dist;
        }
        return { entity, score };
      });
      scored.sort((a, b) => a.score - b.score);
      return scored.map((s) => s.entity);
    }
    select(filter = {}) {
      return this.selectAll(filter)[0];
    }
  };
  var CommandRouter = class {
    constructor(options = {}) {
      this.commands = /* @__PURE__ */ new Map();
      this.aliases = /* @__PURE__ */ new Map();
      this.lastUsed = /* @__PURE__ */ new Map();
      this.prefix = options.prefix ?? "!";
      this.getLocalPlayerId = options.getLocalPlayerId ?? (() => null);
      this.isClanMate = options.isClanMate ?? (() => false);
      this.whitelist = new Set(options.whitelistIds ?? []);
    }
    register(def) {
      const key = def.name.toLowerCase();
      this.commands.set(key, def);
      for (const alias of def.aliases ?? []) {
        this.aliases.set(alias.toLowerCase(), key);
      }
    }
    unregister(name) {
      const key = name.toLowerCase();
      const existing = this.commands.get(key);
      if (!existing) return;
      this.commands.delete(key);
      for (const alias of existing.aliases ?? []) {
        this.aliases.delete(alias.toLowerCase());
      }
    }
    addToWhitelist(playerId) {
      this.whitelist.add(playerId);
    }
    handleMessage(message) {
      const text = message.text.trim();
      if (!text.startsWith(this.prefix)) return false;
      const parts = text.slice(this.prefix.length).trim().split(/\s+/).filter(Boolean);
      if (parts.length === 0) return false;
      const rawCmd = parts[0].toLowerCase();
      const resolved = this.commands.has(rawCmd) ? rawCmd : this.aliases.get(rawCmd);
      if (!resolved) return false;
      const def = this.commands.get(resolved);
      if (!this.isAuthorized(def.permission ?? "all", message.senderId)) {
        return false;
      }
      const now = Date.now();
      const cooldown = def.cooldownMs ?? 0;
      const prev = this.lastUsed.get(resolved) ?? 0;
      if (cooldown > 0 && now - prev < cooldown) {
        return false;
      }
      this.lastUsed.set(resolved, now);
      def.handler(parts.slice(1), message);
      return true;
    }
    getHelpText() {
      return Array.from(this.commands.values()).map((c) => `${this.prefix}${c.name}${c.description ? ` - ${c.description}` : ""}`).join("\n");
    }
    isAuthorized(permission, senderId) {
      if (permission === "all") return true;
      const localId = this.getLocalPlayerId();
      if (permission === "self") return localId !== null && senderId === localId;
      if (permission === "clan") {
        return localId !== null && senderId === localId || this.isClanMate(senderId);
      }
      if (permission === "whitelist") {
        return localId !== null && senderId === localId || this.whitelist.has(senderId);
      }
      return false;
    }
  };

  // node_modules/sploop.io-api/dist/chunk-RX6QLQIZ.mjs
  var Vec2 = class _Vec2 {
    constructor(x = 0, y = 0) {
      this.x = x;
      this.y = y;
    }
    static fromAngle(radians, length = 1) {
      return new _Vec2(Math.cos(radians) * length, Math.sin(radians) * length);
    }
    add(other) {
      return new _Vec2(this.x + other.x, this.y + other.y);
    }
    sub(other) {
      return new _Vec2(this.x - other.x, this.y - other.y);
    }
    scale(scalar) {
      return new _Vec2(this.x * scalar, this.y * scalar);
    }
    length() {
      return Math.hypot(this.x, this.y);
    }
    normalize() {
      const len = this.length();
      return len === 0 ? new _Vec2(0, 0) : new _Vec2(this.x / len, this.y / len);
    }
    distanceTo(other) {
      return Math.hypot(other.x - this.x, other.y - this.y);
    }
    angleTo(other) {
      return Math.atan2(other.y - this.y, other.x - this.x);
    }
    dot(other) {
      return this.x * other.x + this.y * other.y;
    }
    lerp(other, t) {
      return new _Vec2(this.x + (other.x - this.x) * t, this.y + (other.y - this.y) * t);
    }
    clone() {
      return new _Vec2(this.x, this.y);
    }
  };
  var GameMath = {
    normalizeAngle(angle) {
      let a = angle % (Math.PI * 2);
      if (a > Math.PI) a -= Math.PI * 2;
      if (a <= -Math.PI) a += Math.PI * 2;
      return a;
    },
    angleDiff(from, to) {
      return GameMath.normalizeAngle(to - from);
    },
    predictPosition(targetPos, targetVel, projectileSpeed, origin) {
      if (projectileSpeed <= 0) return targetPos.clone();
      const dist = origin.distanceTo(targetPos);
      const travelTime = dist / projectileSpeed;
      return targetPos.add(targetVel.scale(travelTime));
    },
    circlesOverlap(a, b) {
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      return dist < a.radius + b.radius;
    },
    computeAvoidanceVector(position, obstacles, selfRadius = 25, margin = 20) {
      let avoidX = 0;
      let avoidY = 0;
      for (const obs of obstacles) {
        const dx = position.x - obs.x;
        const dy = position.y - obs.y;
        const dist = Math.hypot(dx, dy);
        const minClearance = obs.radius + selfRadius + margin;
        if (dist < minClearance) {
          const push = (minClearance - dist) / Math.max(minClearance, 1);
          const nx = dist === 0 ? 1 : dx / dist;
          const ny = dist === 0 ? 0 : dy / dist;
          avoidX += nx * push;
          avoidY += ny * push;
        }
      }
      return new Vec2(avoidX, avoidY);
    }
  };
  var StateMachine = class {
    constructor() {
      this.states = /* @__PURE__ */ new Map();
      this.current = null;
    }
    addState(config) {
      this.states.set(config.name, config);
      return this;
    }
    setState(name, ctx) {
      const next = this.states.get(name);
      if (!next) {
        throw new Error(`State "${name}" is not registered`);
      }
      if (this.current?.name === next.name) return;
      this.current?.onExit?.(ctx);
      this.current = next;
      this.current.onEnter?.(ctx);
    }
    getCurrentState() {
      return this.current?.name ?? null;
    }
    tick(dt, ctx) {
      if (!this.current) return;
      const nextState = this.current.onTick(dt, ctx);
      if (typeof nextState === "string" && nextState !== this.current.name) {
        this.setState(nextState, ctx);
      }
    }
    stop(ctx) {
      if (this.current && ctx !== void 0) {
        this.current.onExit?.(ctx);
      }
      this.current = null;
    }
  };

  // node_modules/sploop.io-api/dist/chunk-2PO5ZFDA.mjs
  var Presets = class {
    constructor(host) {
      this.counter = 0;
      this.host = host;
    }
    /**
     * Enables a complete legit HUD with sensible default widgets and theme.
     *
     * @example
     * ```ts
     * api.presets.legitHud({ theme: "glass", widgets: ["fps", "ping", "cps", "stats"] });
     * ```
     */
    legitHud(options = {}) {
      const widgets = options.widgets ?? [
        "fps",
        "ping",
        "cps",
        "keystrokes",
        "resources",
        "stats"
      ];
      let enabled = true;
      if (options.theme) this.host.hud.setTheme(options.theme);
      for (const w of widgets) this.host.hud.enableWidget(w);
      if (options.toastMessage) this.host.hud.toast(options.toastMessage);
      return {
        enable: () => {
          enabled = true;
          for (const w of widgets) this.host.hud.enableWidget(w);
        },
        disable: () => {
          enabled = false;
          for (const w of widgets) this.host.hud.disableWidget(w);
        },
        isEnabled: () => enabled,
        destroy: () => {
          enabled = false;
          for (const w of widgets) this.host.hud.disableWidget(w);
        }
      };
    }
    /**
     * Automatically uses food whenever local player health drops below `threshold`.
     *
     * @example
     * ```ts
     * const heal = api.presets.autoHeal({ threshold: 70, itemName: "Cookie" });
     * ```
     */
    autoHeal(options = {}) {
      const threshold = options.threshold ?? 75;
      const itemName = options.itemName ?? "Apple";
      const cooldownMs = options.cooldownMs ?? 120;
      const item = this.host.data.getItemByName(itemName);
      if (!item) throw new Error(`Unknown food item "${itemName}"`);
      let enabled = true;
      let lastHeal = 0;
      const tryHeal = () => {
        if (!enabled) return;
        const player = this.host.world.getLocalPlayer();
        if (!player.alive || player.health >= threshold) return;
        const now = Date.now();
        if (cooldownMs > 0 && now - lastHeal < cooldownMs) return;
        lastHeal = now;
        this.host.actions.placeItem(item.id);
        if (options.soundAlert) this.host.sound.play("lowHealth");
      };
      const offDamage = this.host.events.on("player:damage", tryHeal);
      const offTick = this.host.events.on("tick", tryHeal);
      return {
        enable: () => {
          enabled = true;
        },
        disable: () => {
          enabled = false;
        },
        isEnabled: () => enabled,
        destroy: () => {
          enabled = false;
          offDamage();
          offTick();
        }
      };
    }
    /**
     * Binds a single key to place an item (Spike, Trap, Boost Pad, etc.) and
     * optionally switch back to your main weapon after a short delay.
     *
     * @example
     * ```ts
     * api.presets.quickPlace({ key: "KeyV", itemName: "Spike", switchBackTo: "Katana" });
     * ```
     */
    quickPlace(options) {
      const item = this.host.data.getItemByName(options.itemName);
      if (!item) throw new Error(`Unknown item "${options.itemName}"`);
      const backWeapon = options.switchBackTo ? this.host.data.getItemByName(options.switchBackTo) : void 0;
      const delayMs = options.delayMs ?? 45;
      const cooldownMs = options.cooldownMs ?? 120;
      const id = `preset:quickplace:${++this.counter}`;
      this.host.macros.define(
        id,
        (b) => {
          b.place(item.id);
          if (backWeapon) {
            b.delay(delayMs).selectItem(backWeapon.id);
          }
        },
        { cooldownMs, concurrency: "ignore" }
      );
      let enabled = true;
      this.host.keybinds.register({
        id,
        combo: options.key,
        mode: "press",
        description: `Quick place ${item.name}`,
        onTrigger: () => {
          if (enabled) void this.host.macros.run(id);
        }
      });
      return {
        enable: () => {
          enabled = true;
          this.host.keybinds.setEnabled(id, true);
        },
        disable: () => {
          enabled = false;
          this.host.keybinds.setEnabled(id, false);
        },
        isEnabled: () => enabled,
        destroy: () => {
          enabled = false;
          this.host.keybinds.unregister(id);
          this.host.macros.undefine(id);
        }
      };
    }
    /**
     * Registers hotkeys to swap between hats instantaneously.
     *
     * @example
     * ```ts
     * api.presets.hatSwapper({ binds: { KeyB: "Berserker", KeyC: "Crystal Gear" }, toast: true });
     * ```
     */
    hatSwapper(options) {
      const bindIds = [];
      let enabled = true;
      for (const [combo, hatName] of Object.entries(options.binds)) {
        const hat = this.host.data.getHatByName(hatName);
        if (!hat) throw new Error(`Unknown hat "${hatName}"`);
        const id = `preset:hat:${++this.counter}`;
        bindIds.push(id);
        this.host.keybinds.register({
          id,
          combo,
          mode: "press",
          description: `Equip ${hat.name}`,
          onTrigger: () => {
            if (!enabled) return;
            this.host.actions.equipHat(hat.id);
            if (options.toast) this.host.hud.toast(`Equipped ${hat.name}`);
          }
        });
      }
      return {
        enable: () => {
          enabled = true;
          for (const id of bindIds) this.host.keybinds.setEnabled(id, true);
        },
        disable: () => {
          enabled = false;
          for (const id of bindIds) this.host.keybinds.setEnabled(id, false);
        },
        isEnabled: () => enabled,
        destroy: () => {
          enabled = false;
          for (const id of bindIds) this.host.keybinds.unregister(id);
        }
      };
    }
    /**
     * Draws tracers, hitboxes, health bars, names, and an optional weapon range
     * ring on the transparent overlay canvas every frame.
     */
    espOverlay(options = {}) {
      const tracers = options.tracers ?? true;
      const hitboxes = options.hitboxes ?? true;
      const healthBars = options.healthBars ?? true;
      const showNames = options.showNames ?? true;
      const enemyColor = options.enemyColor ?? "#ff4d6d";
      const allyColor = options.allyColor ?? "#52c47d";
      const zoom = options.zoom ?? 1;
      let enabled = true;
      const offRender = this.host.events.on("render", () => {
        if (!enabled) return;
        const renderer = this.host.canvas.getRenderer();
        if (!renderer) return;
        const me = this.host.world.getLocalPlayer();
        const cam = { x: me.x, y: me.y, zoom };
        const center = renderer.worldToScreen(me.x, me.y, cam);
        if (options.rangeRing) {
          renderer.drawRangeRing(center.x, center.y, options.rangeRing * zoom);
        }
        for (const entity of this.host.world.getPlayers()) {
          if (entity.id === me.id) continue;
          const isAlly2 = Boolean(me.clanId && entity.clanId === me.clanId);
          const color = isAlly2 ? allyColor : enemyColor;
          const pos = renderer.worldToScreen(entity.x, entity.y, cam);
          if (tracers) renderer.drawTracer(center.x, center.y, pos.x, pos.y, color);
          if (hitboxes) renderer.drawHitbox(pos.x, pos.y, (entity.radius ?? 28) * zoom, color);
          if (healthBars && entity.health !== void 0 && entity.maxHealth) {
            renderer.drawHealthBar(pos.x, pos.y - 42, 56, 6, entity.health, entity.maxHealth, color);
          }
          if (showNames && entity.name) {
            renderer.drawLabel(pos.x, pos.y - 48, entity.name, { color });
          }
        }
      });
      return {
        enable: () => {
          enabled = true;
        },
        disable: () => {
          enabled = false;
        },
        isEnabled: () => enabled,
        destroy: () => {
          enabled = false;
          offRender();
        }
      };
    }
    /**
     * Automatically respawns with the configured nickname after death.
     */
    autoRespawn(options) {
      const delayMs = options.delayMs ?? 350;
      const skin = options.skin ?? 0;
      let enabled = true;
      let timer = null;
      const offDeath = this.host.events.on("player:death", () => {
        if (!enabled) return;
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          timer = null;
          if (enabled) this.host.actions.spawn(options.name, skin);
        }, delayMs);
      });
      return {
        enable: () => {
          enabled = true;
        },
        disable: () => {
          enabled = false;
          if (timer) {
            clearTimeout(timer);
            timer = null;
          }
        },
        isEnabled: () => enabled,
        destroy: () => {
          enabled = false;
          if (timer) {
            clearTimeout(timer);
            timer = null;
          }
          offDeath();
        }
      };
    }
    /**
     * Sets up a finite-state-machine combat & healing assistant toggled via chat command.
     */
    combatBot(options = {}) {
      const cmdName = options.triggerCommand ?? "bot";
      const attackRange = options.attackRange ?? 420;
      const healThreshold = options.healThreshold ?? 55;
      const food = this.host.data.getItemByName(options.foodItem ?? "Apple");
      let enabled = options.startEnabled ?? false;
      const fsm = new StateMachine().addState({
        name: "idle",
        onTick(_dt, ctx) {
          const target = ctx.targets.select({ types: ["player"], excludeClan: true, maxRange: attackRange });
          if (target) return "engage";
        }
      }).addState({
        name: "engage",
        onTick(_dt, ctx) {
          const me = ctx.world.getLocalPlayer();
          if (food && me.health < healThreshold) return "heal";
          const target = ctx.targets.select({ types: ["player"], excludeClan: true, maxRange: attackRange });
          if (!target) return "idle";
          const angle = new Vec2(me.x, me.y).angleTo(target);
          ctx.actions.aim(angle);
          ctx.actions.move(angle);
          ctx.actions.attack(angle);
        }
      }).addState({
        name: "heal",
        onEnter(ctx) {
          if (food) ctx.actions.placeItem(food.id);
        },
        onTick(_dt, ctx) {
          if (ctx.world.getLocalPlayer().health >= Math.min(95, healThreshold + 25)) {
            return "idle";
          }
        }
      });
      fsm.setState("idle", this.host);
      this.host.commands.register({
        name: cmdName,
        permission: "self",
        description: "Toggle combat bot assistant (on/off)",
        handler: ([arg]) => {
          enabled = arg === "off" ? false : arg === "on" ? true : !enabled;
          this.host.hud.toast(`Combat Bot ${enabled ? "ON" : "OFF"}`);
        }
      });
      const offTick = this.host.events.on("tick", (payload) => {
        if (!enabled) return;
        const dt = payload?.dt ?? 16;
        fsm.tick(dt, this.host);
      });
      return {
        enable: () => {
          enabled = true;
        },
        disable: () => {
          enabled = false;
        },
        isEnabled: () => enabled,
        destroy: () => {
          enabled = false;
          offTick();
          this.host.commands.unregister(cmdName);
          fsm.stop(this.host);
        }
      };
    }
  };

  // node_modules/sploop.io-api/dist/index.mjs
  var SploopAPI = class {
    constructor(options = {}) {
      this.started = false;
      this.unsubs = [];
      this.autoMountUi = options.autoMountUi ?? true;
      this.menuToggleKey = options.menuToggleKey ?? "ShiftRight";
      this.events = new EventBus();
      this.storage = new StorageManager(options.namespace ?? "sploop-api");
      this.loop = new LoopManager();
      this.mods = new ModManager({ events: this.events, storage: this.storage });
      this.stats = new StatsTracker({ events: this.events, storage: this.storage });
      this.data = new GameData();
      this.packets = new PacketRegistry(options.packetOverrides);
      this.codec = new PacketCodec(this.packets);
      this.socket = new SocketHook({
        events: this.events,
        codec: this.codec,
        packets: this.packets,
        defaultFormat: options.packetFormat ?? "binary"
      });
      this.world = new WorldState(this.events, {
        getLastPingSentAt: () => this.socket.getLastPingSentAt()
      });
      this.actions = new GameActions(this.socket, this.packets);
      this.debugger = new PacketDebugger({ events: this.events });
      this.input = new InputManager({ chatSelectors: options.selectors?.chat });
      this.keybinds = new KeybindManager({
        input: this.input,
        storage: this.storage,
        events: this.events
      });
      this.macros = new MacroEngine({ events: this.events, actions: this.actions });
      this.canvas = new CanvasHook({ selector: options.selectors?.canvas });
      this.hud = new HudManager({ storage: this.storage, theme: options.hudTheme });
      this.menu = new MenuBuilder({ storage: this.storage });
      this.sound = new SoundManager({ storage: this.storage });
      this.theme = new ThemeManager({ storage: this.storage });
      this.targets = new TargetSelector(this.world);
      this.commands = new CommandRouter({
        prefix: options.commandPrefix ?? "!",
        getLocalPlayerId: () => this.world.getLocalPlayer().id,
        isClanMate: (senderId) => {
          const me = this.world.getLocalPlayer();
          const other = this.world.getEntity(senderId);
          return Boolean(me.clanId && other?.clanId && me.clanId === other.clanId);
        }
      });
      this.presets = new Presets(this);
    }
    /**
     * Creates a fluent `ModBuilder` to define settings, keybinds, macros,
     * HUD widgets, commands, and tick/render hooks in one chain.
     */
    createMod(id, name, version = "1.0.0") {
      return new ModBuilder(this, id, name, version);
    }
    start() {
      if (this.started) return this;
      this.started = true;
      this.world.attach();
      this.stats.attach();
      this.socket.hook();
      this.input.attach();
      this.keybinds.attach();
      if (this.autoMountUi && typeof document !== "undefined") {
        this.canvas.attach();
        this.hud.mount();
        this.menu.mount();
        this.theme.applyStyles();
      }
      this.keybinds.register({
        id: "__sploop_menu_toggle__",
        combo: this.menuToggleKey,
        mode: "press",
        description: "Toggle SploopAPI Settings Menu",
        onTrigger: () => this.menu.toggle()
      });
      this.unsubs.push(
        this.loop.onTick((dt, now) => {
          this.events.emit("tick", { dt, now });
          this.mods.tick(dt);
          const me = this.world.getLocalPlayer();
          const statsSnap = this.stats.getSnapshot();
          this.hud.update({
            fps: this.loop.getFps(),
            ping: this.world.getPing(),
            cpsLeft: this.input.getCps(0),
            cpsRight: this.input.getCps(2),
            keysDown: {
              w: this.input.isKeyDown("KeyW"),
              a: this.input.isKeyDown("KeyA"),
              s: this.input.isKeyDown("KeyS"),
              d: this.input.isKeyDown("KeyD"),
              space: this.input.isKeyDown("Space")
            },
            resources: me.resources,
            stats: {
              kills: statsSnap.kills,
              deaths: statsSnap.deaths,
              kdRatio: statsSnap.kdRatio,
              currentStreak: statsSnap.currentStreak
            },
            coords: {
              x: me.x,
              y: me.y,
              nearbyCount: this.world.getEnemies().length
            }
          });
        }),
        this.loop.onRender((dt, now) => {
          const renderer = this.canvas.getRenderer();
          renderer?.clear();
          const ch = this.theme.getCrosshairConfig();
          if (renderer && ch.style !== "none") {
            const mouse = this.input.getMousePos();
            if (ch.style === "dot") {
              renderer.drawCircle(mouse.x, mouse.y, Math.max(2, ch.size / 3), { color: ch.color, fill: ch.color });
            } else if (ch.style === "circle") {
              renderer.drawCircle(mouse.x, mouse.y, ch.size, { color: ch.color, lineWidth: 2 });
            } else {
              renderer.drawCrosshair(mouse.x, mouse.y, ch.size, ch.color, ch.style === "tactical" ? 4 : 2);
            }
          }
          this.events.emit("render", { dt, now });
          this.mods.render(dt);
        }),
        this.events.on("chat:message", (msg) => {
          if (msg && typeof msg === "object" && "text" in msg) {
            this.commands.handleMessage(msg);
          }
        })
      );
      this.loop.start();
      this.events.emit("ready", void 0);
      return this;
    }
    destroy() {
      if (!this.started) return;
      this.started = false;
      this.loop.stop();
      for (const off of this.unsubs) off();
      this.unsubs = [];
      this.macros.cancelAll();
      this.mods.destroyAll();
      this.debugger.stop();
      this.stats.destroy();
      this.keybinds.unregister("__sploop_menu_toggle__");
      this.keybinds.detach();
      this.input.detach();
      this.socket.unhook();
      this.world.destroy();
      this.canvas.detach();
      this.hud.unmount();
      this.menu.unmount();
      this.sound.destroy();
      this.theme.destroy();
    }
    isStarted() {
      return this.started;
    }
  };
  function createSploopAPI(options) {
    return new SploopAPI(options);
  }

  // src/constants.ts
  var VERSION = "2.12.1";
  var STORAGE_NAMESPACE = "thalor_sploop_v2";
  var HAT_COOLDOWN_MS = 1500;
  var CHANGELOG = [
    {
      version: "2.12.1",
      date: "2026-12-24",
      changes: [
        "Fixed WebSocket detection: replaced overly broad /sploop.io|ws|wss/i regex with strict game hostname validation (sploop.io / *.sploop.io over ws/wss) so unrelated page sockets can never hijack gameWs",
        "Blocked outgoing Thalor chat commands (//preset, //theme, //profile, //bug, !help, etc.) before they reach the server so other players never see them in public chat",
        "Switched sploop.io-api dependency from local file:../sploop.io-api to npm ^2.0.0 for portable builds",
        "Upgraded vitest (^4) and happy-dom (^21.0.4), clearing all critical and high npm audit vulnerabilities",
        "Added GitHub Actions CI workflow (.github/workflows/ci.yml) running typecheck, tests, build, and syntax check"
      ]
    },
    {
      version: "2.12.0",
      date: "2026-12-24",
      changes: [
        "Combat flow fix: holding Left Click (your normal attack) no longer switches combat automation off. Finishers (Naginata/Musket Sync), Auto Placer, Auto Turret and Aimbot now keep working while you're swinging \u2014 before, they only ran when you were NOT attacking, i.e. almost never in a real fight",
        "Heals, placements and finishers no longer cancel your swing: every place()/hit() ends with STOP_ATTACK, which silently dropped a held left-click. Thalor now puts the held attack back right after each automated action",
        "Aimbot now also runs while bullspamming / swinging, and compares against the angle actually on the wire (including your own mouse packets and cursor re-syncs) so it can't get stuck 400ms off-target after a placement",
        "Bullspam is now respected by hat logic: Naginata finisher and trapped-enemy Auto Place no longer swap to Berserker while you bullspam, so the 1.5s hat cooldown isn't wasted",
        "Anti-Sync's Crystal swap no longer fights the Naginata finisher window (HP >= 55 with enemy <= 65), your manual hat lock, or an active Scuba/Immunity hat"
      ]
    },
    {
      version: "2.11.0",
      date: "2026-12-24",
      changes: [
        "Fixed Left-Click Bullspam firing from clicks on Sploop.io's own UI (hat shop, clan menu, settings, buttons, chat) and Thalor's menu: it now only starts from clicks on the game canvas",
        "Fixed the UI-scroll/click guard checking the wrong host id (thalor-ui-host) \u2014 Thalor's real shadow host is thalor-shadow-host; all UI detection now shares one helper (dom-utils)",
        "Fixed Bullspam stopping when you released the OTHER trigger (e.g. tapping LMB while holding Space cut the spam): Space and LMB are now tracked separately and it only stops when both are released",
        "Fixed Bullspam leaving you stuck on Primary after you stop: it now hands the hotbar back to your real main weapon (Musket/Bow users), including on alt-tab / blur",
        "Added settings sanitizing: corrupted storage, bad profile slots or hand-edited/imported JSON can no longer crash combat code \u2014 wrong types reset to defaults, numbers are clamped to safe ranges, unknown enum values fall back",
        "Reduced packet spam: Aimbot now only re-sends your aim angle when it moved ~2\xB0 or every 400ms instead of on every update tick"
      ]
    },
    {
      version: "2.10.1",
      date: "2026-12-24",
      changes: [
        "Fixed Live Chat Log showing nothing: now decodes binary ENTITY_CHAT packets (Uint8Array) in addition to JSON formats, captures outgoing ClientPacket.CHAT messages (both manual and auto chat), and deduplicates server echoes within 600ms"
      ]
    },
    {
      version: "2.10.0",
      date: "2026-12-24",
      changes: [
        "Added Lovey v0.4 AutoPlace Style selector: Dsync+ (3-Spike Kill + Lead) or Lovey v0.4 Flank (\xB11.5 rad Spike on trapped enemy / \xB10.45 rad Trap with clearance checks)",
        "Added Lovey v0.4 Auto Break controls: Auto Break Spike First toggle, Trap After Break toggle (places Trap or Spike on exit), and Auto Break Weapon selector (Auto Hammer/Primary, Primary Only, Secondary)",
        "Expanded Anti-Trap Defense Ring to up to 3 flanking/behind traps per trap session with full clearance checks",
        "Upgraded AutoReplacer: when Naginata Sync is enabled and the enemy is trapped in an ally trap, replaces broken buildings with a SPIKE",
        "Upgraded Anti-Sync: automatically equips Crystal Gear (when hat cooldown is ready) to cut incoming burst damage"
      ]
    },
    {
      version: "2.9.0",
      date: "2026-12-24",
      changes: [
        "Ported & upgraded Lovey Mod v0.4 Final Edition features: Aimbot (auto-tracks nearest enemy <= 800px with predictive lead; pauses while trapped), Double Musket Sync (<= 70 HP), High-Ping AutoHeal mode (200ms steady cadence when ping >= 80ms), and Pumpkin Hat (id=12, KeyY)",
        "Upgraded Anti-Trap with Lovey v0.4 degree+radius flanking fallback (trapAngle \xB1 90\xB0 and + 180\xB0) with free-spot clearance checking",
        "Added lightweight canvas Winter Snow, Kill Border Effect (1.8s glow on kill), dynamic Low-HP Damage Vignette (< 60 HP), and Target HUD 'Tie' status"
      ]
    },
    {
      version: "2.8.0",
      date: "2026-12-24",
      changes: [
        "Added Bullspam / Hitspam (No Hat Swap): hold Space, Left Click, or Both (configurable trigger in Combat tab) for fast 80ms melee hit-spam with predictive aim \u2014 never equips Berserker or burns your 1.5s hat cooldown, and yields automatically while trapped",
        "Added Auto Immunity (PvP) to the unified Hat Priority Arbiter: automatically equips Immunity when a close enemy (<= 260px) wears Berserker/Spike Gear, when HP <= 70 in melee, or under hit-spam (without overwriting your saved hat)"
      ]
    },
    {
      version: "2.7.2",
      date: "2026-12-24",
      changes: [
        "Root-cause fix for trap/spike staying in your hand during fights: selectSlot() now matches Dsync Client and sends BOTH SELECT_BY_ID ([2, itemId]) AND SELECT_ITEM ([0, slotIndex]) when restoring primary or secondary weapons",
        "Removed redundant extra SELECT_ITEM send from Trap Escape since selectSlot() now guarantees both packets"
      ]
    },
    {
      version: "2.7.1",
      date: "2026-12-24",
      changes: [
        "Fixed same-tick healing shame: added hard 1-tick anti-shame floor (TICK_SHAME_MS = 115ms) across Hybrid and Safe modes; big-hit burst heal now schedules after >1 server tick instead of 0ms inside tick()",
        "Added velocity-predicted aim to Auto Turret placement so turrets lead moving enemies",
        "Guarded Spike Insta and Spike Circle hotkeys so they never fire while trapped in an enemy trap"
      ]
    },
    {
      version: "2.7.0",
      date: "2026-12-24",
      changes: [
        "Heavily upgraded Anti-Trap (Dsync+): responds at 100ms instead of 260ms, widens trap search arc to \xB11.35 rad, falls back to a defensive SPIKE if trapped within 165px and trap arc is blocked, and drops a Dsync-style escape trap when breaking free with a close enemy",
        "Heavily upgraded Healing (Lovey Mod+): added immediate big-hit burst heal (>= 30 dmg in one tick), Crystal Gear Anti-Sync check, try/catch heal-loop resilience so it never freezes, and HP <= 30 shame-gap override even in Safe mode",
        "Reset healLoopActive and lastTickHp cleanly on death/respawn"
      ]
    },
    {
      version: "2.6.1",
      date: "2026-12-24",
      changes: [
        "Added live in-game Chat Log in Misc -> Chat (records up to 100 messages with timestamps, sender names, Copy Log, and Clear buttons)",
        "Added Katana + Hammer Auto Upgrade Path (selects Katana 17 + Hammer 15)"
      ]
    },
    {
      version: "2.6.0",
      date: "2026-12-24",
      changes: [
        "Added Heal Mode selector in Combat: Hybrid (Lovey damage-scaled speed + Anti-Clown guard, new default), Lovey Fast (exact Lovey Mod damage-scaled speed & instant Anti-Sync), and Safe (strict anti-shame)",
        "Upgraded Anti-Sync to Lovey-style 2-tier emergency healing (HP <= 65 single fast heal, HP <= 50 double emergency burst)",
        "Upgraded AutoPlace to Dsync+: staggers up to 3 NON-overlapping free spikes around trapped enemies (with Berserker swap if ready) and adds velocity-predicted dual-trap intercept in non-standard placement modes"
      ]
    },
    {
      version: "2.5.1",
      date: "2026-12-24",
      changes: [
        "Fixed dying to hit-spamming: tracks recent hits (rolling 900ms window) and waives the 140ms shame gap when HP <= 52 or under sustained hit-spam (2+ hits in 900ms at HP <= 68) while shame budget allows, so rapid hits can never starve AutoHeal",
        "Added urgent initial heal response (25-50ms) when HP <= 42 during hit-spam while keeping the max 4 eats per ~1.05s cap intact"
      ]
    },
    {
      version: "2.5.0",
      date: "2026-12-24",
      changes: [
        "Added 3-slot Config Profiles (Save/Load Slot 1-3) in Misc tab plus //profile 1|2|3 chat command",
        "Added //status chat command showing version, mode, FPS, Ping, and PPS",
        "Smart Trap Kill in Auto Placer: equips Berserker (when hat cooldown is ready) before spiking an enemy stuck in an ally trap",
        "Danger-aware AutoHeal: uses tighter safe timing when HP <= 35 and trapped or in melee range",
        "Smart Auto Break My Obj: never breaks your own trap while an enemy is within 220px of it",
        "Trap warning rings on overlay: dashed amber ring around nearby enemy traps (<= 220px) and solid green ring around ally traps catching an enemy",
        "Upgraded Target HUD: displays enemy weapon name and switches status badge to TRAPPED when caught in an ally trap",
        "Added automatic stale-entity pruning (>400 entries, >1800px away) to prevent memory creep in long sessions"
      ]
    },
    {
      version: "2.4.5",
      date: "2026-12-24",
      changes: [
        "Fixed slow hat swaps in PvP: equipHat() no longer resends packets or resets the 1.5s cooldown for a hat you are already wearing",
        "Added ownedHats tracking from MOVE_UPDATE: already-owned hats now send a single [5, id] packet instead of double-sending",
        "Tightened manual hat lock from 2.5s to 1.6s, and allowed trap Demolist to override it so you never get stuck without Demolist inside a trap",
        "Smarter cooldown conservation: Auto Boost Chase only swaps outside 290px (HP >= 80) and Auto Jungle only swaps when nearDist > 165px so low-value hats don't lock out Demolist/Berserker in melee fights"
      ]
    },
    {
      version: "2.4.4",
      date: "2026-12-24",
      changes: [
        "Fixed Anti-Trap Defense Ring double-swapping weapons in a single tick: it now returns cleanly after placing a defensive trap so the next tick resumes breaking without packet clashes",
        "Anti-Trap Ring now skips placing if an ally trap already covers the enemy direction (within 135px / \xB10.7 rad), widens free-spot search to \xB11.15 rad, and enforces a 500ms global antiTrapRingCooldown"
      ]
    },
    {
      version: "2.4.3",
      date: "2026-12-24",
      changes: [
        "Fixed getting stuck holding a trap or spike inside an enemy trap: selecting any non-weapon slot (food/wall/spike/trap) now clears the cached weapon ID so Thalor immediately knows to switch back to primary/Hammer",
        "Trap Escape now pulls you off a trap/spike onto your break weapon even while holding LMB, and sends both SELECT_BY_ID and SELECT_ITEM when starting/recovering so native slot state stays synced",
        "Placement macros (spike, trap, wall, windmill, platform, turret, spawn) automatically pause while trapped so holding V/F never interrupts breaking out (heal macro Q still works)",
        "Anti-Trap Ring now waits 260ms after entering a trap and skips completely when a lethal enemy spike is nearby so breaking out always comes first"
      ]
    },
    {
      version: "2.4.2",
      date: "2026-12-24",
      changes: [
        "Added in-game Bug Report tab (and //bug chat command): submit a pre-filled GitHub issue or copy formatted Markdown with optional diagnostics (version, weapons, active flags, stats, last 15 packet headers)",
        "Added a subtle 'BREAKING TRAP' status pill overlay above the player while Trap Escape owns control",
        "Added ui.openTab(tabName) helper for direct menu tab navigation"
      ]
    },
    {
      version: "2.4.1",
      date: "2026-12-24",
      changes: [
        "Fixed random arrow shots while breaking a trap: restoreWeapon() now stays on primary/Hammer whenever breakingTrap is active (instead of restoring back to Bow/Musket after eating food or placing a trap), selectSlot() updates player.weapon optimistically, and trap escape forces break-slot selection once after any interruption",
        "Fixed smooth zoom firing while scrolling inside Sploop.io's hat shop or other scrollable UI panels (hat-menu, clan-menu, shop, pop-ui, chat, Thalor UI)"
      ]
    },
    {
      version: "2.4.0",
      date: "2026-12-24",
      changes: [
        "Added Anti-Boost Trap (Combat toggle, enabled in Rage preset): detects high-speed rushing enemies (closing velocity or Boost Hat) and drops a trap along their predicted path at a free angle",
        "Upgraded AutoReplace: matches the destroyed ally building type (Spike -> Spike, Trap -> Trap), skips non-buildings, and pauses while trapped",
        "Upgraded Smart Autoplace: velocity-predicted trap intercepts for moving enemies and cleanest free spike placement around trapped enemies",
        "Fixed Auto Break My Obj to strictly use primary weapon when secondary is Bow/Crossbow/Musket/Pearl (only Hammer secondary is used for breaking)"
      ]
    },
    {
      version: "2.3.6",
      date: "2026-12-24",
      changes: [
        "Fixed shortcut 1 / 2 stopping working after placing (e.g. pressing V): Thalor no longer swallows Digit1/Digit2 events so Sploop.io's native hotbar stays in sync with the server",
        "Auto-restores your primary/secondary weapon and re-syncs your cursor angle when releasing any placement key (V, F, E, N, H, R, P, Q) so you don't have to wiggle the mouse",
        "place() now re-sends your cursor angle whenever an auto-place used a different angle",
        "Improved Fast Break: uses Hammer (15) only when owned instead of swapping to Musket/Bow, passes remember=false for Demolist, and restores your saved hat cleanly",
        "Added window blur and hidden-tab cleanup for Fast Break so alt-tabbing never leaves you stuck swinging with Demolist",
        "Added placement clearance checks to Auto Mill and Spike Circle (360\xB0 Cage) so blocked spots are skipped",
        "Fixed equipHat() not starting cooldown when disconnected/PPS-blocked, and cleared stale enemy/trap/damage state on death"
      ]
    },
    {
      version: "2.3.5",
      date: "2026-12-24",
      changes: [
        "Fixed getting stuck in traps with zero progress: Trap Escape now runs even during heal locks, swings immediately with held attack (full weapon speed), and automatically resumes after eating",
        "Added placement clearance checking (isPlacementFree / findFreePlacementAngle) to Anti-Trap Ring, Anti-Fireball, Auto Placer, and Auto Turret \u2014 stops spamming placements when there is no room",
        "Anti-Trap Ring now skips permanently for the current trap if the front arc is blocked, and only tries when HP >= 45",
        "Added shame-safe healing gap (SHAME_GAP_MS = 140ms after last damage) with dynamic retry timing and shame budget tracking to stop shaming/clowning while trapped",
        "Enemy trap detection always runs even if Auto Break Trap is off, so auto-placers never spam while trapped"
      ]
    },
    {
      version: "2.3.4",
      date: "2026-12-24",
      changes: [
        "Fixed the mod panicking in traps: your own (and clan) traps are no longer detected as enemy traps, which used to trigger an endless Auto Break / Anti-Trap loop",
        "Rewrote Auto Break Trap: sticky trap tracking with hysteresis (no flickering in/out), holds the break weapon instead of swapping every swing, steady 260ms swing cadence, Hammer used automatically if owned",
        "Anti-Trap Defense Ring now places at most 2 traps per trapped session (was spamming every 360ms)",
        "Fixed hat spam: Demolist/Scuba/Jungle/Boost equips now respect the real 1.5s hat cooldown instead of resending every tick",
        "Fixed hats getting stuck after a trap, Naginata Sync or Spike Insta: restore now retries until the server confirms it (gives up after 6s if the hat is unavailable)",
        "Fixed Berserker/Boost being saved as your main hat after syncs and boost chase",
        "Auto Break lets you aim manually while you hold LMB (Demolist and heals keep running)"
      ]
    },
    {
      version: "2.3.3",
      date: "2026-12-24",
      changes: [
        "Fixed AutoHeal clowning easily: added Anti-Clown Heal Guard (on by default) with humanized reaction delay (never 0ms), jittered spacing (\xB120ms), and a rolling cap of max 4 heals per ~1.05s",
        "Fixed Anti-Sync instant double-eat clowning by spacing emergency heals safely (90-115ms then 145-175ms)",
        "Added AutoHeal Delay (ms) slider (95-260ms, default 145ms) and Anti-Clown Heal Guard toggle in Combat"
      ]
    },
    {
      version: "2.3.2",
      date: "2026-12-24",
      changes: [
        "Added Combat Priority Arbiter & Action Mutex: at most ONE combat action executes per tick with strict priority (Survival > Anti-Fireball > Auto Break Trap > Finishers > Offensive Placement > Passive), eliminating conflicting weapon/item swaps",
        "Added Unified Hat Priority Arbiter: Trap-Break Demolist > Auto Scuba > Auto Jungle > Auto Boost Chase > Restore, plus a 2.5s manual-hat lock so AutoHats never overwrite hats you equip manually",
        "Yielded passive & offensive automations (Auto Placer, Auto Turret, Auto Mill, Syncs) while holding LMB, Fast Break, or any manual placement macro",
        "Scoped Auto Mill & Auto Break My Obj strictly to out-of-combat safe state (no enemy within 360px & HP >= 85)"
      ]
    },
    {
      version: "2.3.1",
      date: "2026-12-24",
      changes: [
        "Fixed AutoHeal: switched to a dedicated Dsync-style heal loop (45ms/60ms/110ms/160ms) with clean FOOD placement ([0, 2] -> ATTACK -> STOP_ATTACK -> weapon restore)",
        "Fixed AutoHats & Hat Hotkeys: equipHat now sends buy+equip ([5, id] x2) when not yet wearing the hat and tracks actual server-confirmed hat state so Auto Scuba, Auto Jungle, Auto Boost, and Auto Break Demolist always equip reliably",
        "Fixed AutoUpgrade: added full age-by-age upgrade paths (Food, Spike, Trap/Boost, Powermill, Platform, Bed/Turret + Weapons) plus single-choice auto-skip so it upgrades smoothly all the way to max age",
        "Fixed Keybinds: attached keydown/keyup in capture phase so Sploop.io's native handlers never fight or drop Thalor's macros, hats, or combat keys"
      ]
    },
    {
      version: "2.3.0",
      date: "2026-12-24",
      changes: [
        "Fixed critical WebSocket capture bug: hooked WebSocket.prototype.send directly so closing auxiliary/ping sockets never disconnects Thalor from the live Sploop.io game socket",
        "Fixed insta-placing objects (V Spike, F Trap, E Wall, N Windmill, Q Heal, H Platform, R Turret, P Bed) across ALL presets (Balanced, Rage, and Legit)",
        "Fixed placement packet sequence to match Sploop.io exactly (weapon -> SELECT_ITEM -> ATTACK -> STOP_ATTACK -> force weapon restore) so your weapon never gets stuck on a placed item",
        "Fixed isTyping() false-positives that could block hotkeys when chat was closed",
        "Removed the Sound / SFX system completely as requested",
        "Added live WebSocket connection badge (CONNECTED / WAITING) in the menu header"
      ]
    },
    {
      version: "2.2.0",
      date: "2026-12-24",
      changes: [
        "Upgraded to sploop.io-api v2.0.0: integrated ModBuilder (api.createMod), StatsTracker (live K/D, killstreaks & all-time bests), SoundManager (Web Audio synth SFX), PacketDebugger (JSON dump export), and ThemeManager",
        "Redesigned the Thalor menu UI: modern tactical glass aesthetic, SVG icon sidebar with quick Rage/Legit & Sound toggles, session stats bar, global cross-tab search, and smooth open/close animations",
        "Major performance overhaul: cached Shadow DOM HUD element refs, dirty-checked HUD/ArrayList/PacketLog rendering (zero innerHTML thrashing), lazy hex formatting, cached canvas refs, Night Mode star cap & visibility pause, and a new Performance Mode toggle",
        "Added Sound Alerts (Kill chime, Low HP warning, Menu click) with volume slider and mute toggle"
      ]
    },
    {
      version: "2.1.0",
      date: "2026-12-24",
      changes: [
        "Added Auto Updater: checks GitHub on startup + manual Check button + in-menu Update Available banner with 1-click install",
        "Added Multibox (BETA): zero-server BroadcastChannel sync across Sploop.io tabs with Master/Slave roles, Follow Master Position, Movement/Aim/Attack/Placement/Hat/Chat sync, live peer counter, and Test Sync Ping",
        "Added Combat features: Auto Jungle on Low HP, Auto Boost Chase, Auto Turret, Anti-Fireball, and Spike Circle (360\xB0 Cage) hotkey",
        "Added Visuals features: Keystrokes HUD (WASD + LMB/RMB), accurate Sploop.io Coordinates & Biome HUD (snow/plains/river/desert), color-coded FPS & Ping, Damage Vignette flash, Smooth Camera Zoom (+ Reverse Zoom), Radar Size & Range sliders, Reset HUD Positions button, and 2 new themes (Midnight Sakura, Arctic Frost)",
        "Added Misc features: Auto Upgrade Path (Katana+Musket, Naginata+Musket, Stick+Shield), Auto Spawn Delay slider, Anti-AFK, Streamer/Privacy Mode, Hide Game Chat, exact KILL_UPDATE/KILLED name parsing, and lowercase // & ! chat commands (//multibox, //update, //coords, //zoom, //preset, //theme, //debug, //help)"
      ]
    },
    {
      version: "2.0.0",
      date: "2026-12-23",
      changes: [
        "Rebuilt Thalor on top of watispro1/sploop.io-api (modular TypeScript + tsup bundle into a single zero-dependency thalor.user.js)",
        "Added Modder Debug Tab: live incoming/outgoing Packet Inspector, live Entity & Weapon-Bar Inspector, and one-click Browser Self-Test",
        "Added Modder Debug Overlays via OverlayRenderer: Enemy Hitboxes, Range Rings, Entity ID + Velocity labels, and Velocity Vectors",
        "Added Target Priority Selector, Chat Commands (!preset, !theme, !debug, !help), window.Thalor DevTools API, and Vitest test suite"
      ]
    },
    {
      version: "1.2.0",
      date: "2026-12-23",
      changes: [
        "Fixed weapon selection & upgrade desync by tracking real itemBar weapon IDs from SPAWN and outgoing UPGRADE/SELECT packets",
        "Isolated entire Thalor UI inside a Shadow DOM so Sploop.io's global CSS can never distort the menu or HUDs",
        "Repositioned Target HUD (top-center) and Radar (bottom-right) and added error boundaries"
      ]
    },
    {
      version: "1.1.0",
      date: "2026-12-23",
      changes: [
        "Added velocity tracking & predictive aim lead, 1.5s Hat Cooldown Bar, Auto Scuba, Equip Last Hat, Auto Bed, Auto Accept Clan",
        "Added Placement Modes, Corner Radar, Mouse Button Keybinds, Draggable HUDs, FPS Counter, 5 Themes, Search, Presets, and Changelog tab"
      ]
    },
    {
      version: "1.0.0",
      date: "2026-12-23",
      changes: [
        "Initial release of Thalor [Sploop.io] combining Dsync Client & Lovey Mod concepts"
      ]
    }
  ];
  var THEMES = {
    violet: { name: "Obsidian Violet", accent: "#8b5cf6", hi: "#c4b5fd", border: "rgba(167, 139, 250, 0.30)" },
    crimson: { name: "Crimson Blood", accent: "#ef4444", hi: "#fca5a5", border: "rgba(248, 113, 113, 0.30)" },
    cyan: { name: "Cyber Cyan", accent: "#06b6d4", hi: "#67e8f9", border: "rgba(34, 211, 238, 0.30)" },
    emerald: { name: "Emerald Matrix", accent: "#10b981", hi: "#6ee7b7", border: "rgba(52, 211, 153, 0.30)" },
    gold: { name: "Solar Gold", accent: "#f59e0b", hi: "#fcd34d", border: "rgba(251, 191, 36, 0.30)" },
    sakura: { name: "Midnight Sakura", accent: "#ec4899", hi: "#f9a8d4", border: "rgba(244, 114, 182, 0.30)" },
    frost: { name: "Arctic Frost", accent: "#38bdf8", hi: "#bae6fd", border: "rgba(125, 211, 252, 0.30)" }
  };
  var ServerPacket = {
    LEADERBOARD: 3,
    DAMAGE: 6,
    PLAYER_STATS: 8,
    CONNECT: 12,
    UPGRADE: 14,
    PING: 15,
    UPDATE_CLAN: 16,
    REQUEST_RECEIVED: 17,
    DIED: 19,
    MOVE_UPDATE: 20,
    KILL_UPDATE: 22,
    JOIN_CREATE_CLAN: 24,
    DELETE_CLAN: 27,
    KILLED: 28,
    ATTACK_ANIMATION: 29,
    ENTITY_CHAT: 30,
    PLAYER_SPAWNED: 32,
    DEFAULT: 33,
    SPAWN: 35
  };
  var ClientPacket = {
    SELECT_ITEM: 0,
    MOVE_ANGLE: 1,
    SELECT_BY_ID: 2,
    HAT: 5,
    MOVE: 6,
    CHAT: 7,
    LOGIN: 10,
    ANGLE: 13,
    UPGRADE: 14,
    ACCEPT_DECLINE: 17,
    STOP_ATTACK: 18,
    ATTACK: 19,
    SCYTHE: 20,
    JOIN_CLAN: 21,
    CREATE_CLAN: 22,
    AUTO_ATTACK: 23,
    LEAVE_CLAN: 24,
    KICK: 25
  };
  var SERVER_PACKET_NAMES = Object.fromEntries(
    Object.entries(ServerPacket).map(([k, v]) => [v, k])
  );
  var CLIENT_PACKET_NAMES = Object.fromEntries(
    Object.entries(ClientPacket).map(([k, v]) => [v, k])
  );
  var Hats = {
    UNEQUIP: 0,
    BUSH: 1,
    BERSERKER: 2,
    JUNGLE: 3,
    CRYSTAL: 4,
    SPIKE_GEAR: 5,
    IMMUNITY: 6,
    BOOST: 7,
    APPLE: 8,
    SCUBA: 9,
    HOOD: 10,
    DEMOLIST: 11,
    PUMPKIN: 12
  };
  var HAT_NAMES = {
    0: "None",
    1: "Bush Hat",
    2: "Berserker",
    3: "Jungle Gear",
    4: "Crystal Gear",
    5: "Spike Gear",
    6: "Immunity",
    7: "Boost Hat",
    8: "Apple Hat",
    9: "Scuba Gear",
    10: "Hood",
    11: "Demolist",
    12: "Pumpkin Hat"
  };
  var ItemType = {
    PRIMARY: 0,
    SECONDARY: 1,
    FOOD: 2,
    WALL: 3,
    SPIKE: 4,
    WINDMILL: 5,
    FARM: 6,
    TRAP: 7,
    PLATFORM: 8,
    SPAWN: 9,
    TURRET: 10
  };
  var PRIMARY_WEAPON_IDS = /* @__PURE__ */ new Set([0, 1, 2, 3, 13, 17, 28, 30, 31, 57]);
  var SECONDARY_WEAPON_IDS = /* @__PURE__ */ new Set([4, 11, 15, 26, 27, 50]);
  var WEAPON_NAMES = {
    0: "Tool Hammer",
    1: "Stone Sword",
    2: "Stone Spear",
    3: "Stone Axe",
    4: "Musket",
    11: "Shield",
    13: "Stick",
    15: "Hammer",
    17: "Katana",
    26: "Bow",
    27: "Crossbow",
    28: "Naginata",
    30: "Great Axe",
    31: "Bat",
    50: "Pearl",
    57: "Scythe"
  };
  var UPGRADE_PATHS = {
    none: [],
    katana_musket: [1, 17, 26, 27, 4, 9, 19, 8, 16],
    katana_hammer: [1, 17, 15, 9, 19, 8, 16],
    naginata_musket: [2, 28, 26, 27, 4, 9, 19, 8, 16],
    stick_shield: [3, 13, 11, 6, 19, 8, 16]
  };
  var RawEntityType = {
    PLAYER: 0,
    SPIKE: 2,
    TRAP: 6,
    HARD_SPIKE: 7,
    WOOD_SPIKE: 17,
    FIREBALL: 29
  };

  // src/protocol.ts
  function createInitialState() {
    return {
      entities: /* @__PURE__ */ new Map(),
      nearestEnemy: null,
      enemiesList: [],
      teammatesList: [],
      clanMembers: /* @__PURE__ */ new Set(),
      mainWeapon: ItemType.PRIMARY,
      itemBar: { primary: 0, secondary: -1 },
      player: {
        id: 0,
        sid: 0,
        name: "",
        x: 0,
        y: 0,
        dir: 0,
        health: 100,
        weapon: 0,
        hat: 0,
        team: 0,
        alive: false,
        kills: 0,
        deaths: 0,
        age: 0,
        currentHat: 0,
        previousHat: 0,
        savedHat: 0,
        lastHatEquipTime: 0
      },
      mouse: {
        x: typeof window !== "undefined" ? window.innerWidth / 2 : 0,
        y: typeof window !== "undefined" ? window.innerHeight / 2 : 0,
        angle: 0
      },
      keysDown: { w: false, a: false, s: false, d: false, lmb: false, rmb: false },
      zoom: { current: 1, target: 1 },
      stats: {
        cps: 0,
        pps: 0,
        ping: 0,
        fps: 60,
        cpsTimestamps: [],
        ppsTimestamps: []
      },
      flags: {
        breakingTrap: false,
        trapId: null,
        fastBreaking: false,
        autoAttackOn: false,
        inRiverScuba: false,
        preScubaHat: 0,
        inJungleRegen: false,
        preJungleHat: 0,
        inBoostChase: false,
        bedPlacedThisLife: false,
        hitSyncCooldown: false,
        shotSyncCooldown: false,
        healCooldown: false,
        antiSyncCooldown: false,
        antiTrapRingCooldown: false,
        autoPlacerCooldown: false,
        autoTurretCooldown: false,
        antiFireballCooldown: false,
        antiBoostCooldown: false,
        autoMillCooldown: false,
        autoChatCooldown: false,
        autoChatIndex: 0,
        healthWarned: false,
        ppsWarned: false,
        damageFlashUntil: 0,
        killFlashUntil: 0,
        lastDamageAt: 0,
        lastInputTime: Date.now(),
        lastMoveX: -1,
        lastMoveY: -1,
        lastTickTime: performance.now()
      },
      packetLog: [],
      packetLogPaused: false,
      chatLog: [],
      updateStatus: null,
      menuOpen: false,
      hslHue: 0
    };
  }
  function pruneTimestamps(arr, windowMs = 1e3) {
    const cutoff = performance.now() - windowMs;
    while (arr.length && arr[0] < cutoff) arr.shift();
    return arr.length;
  }
  function encodeAngle162(rad) {
    const norm = (rad + Math.PI) * 65535 / (Math.PI * 2);
    const val = Math.round(norm) & 65535;
    return [val & 255, val >> 8 & 255];
  }
  function decodeAngle82(byte) {
    return byte / 255 * (Math.PI * 2) - Math.PI;
  }
  function decodeAngle162(lo, hi) {
    const val = lo | hi << 8;
    return val / 65535 * (Math.PI * 2) - Math.PI;
  }
  function formatHexPreview(raw, maxBytes = 12) {
    if (typeof raw === "string") {
      return raw.length > 42 ? raw.slice(0, 42) + "..." : raw;
    }
    const slice = raw.subarray(0, maxBytes);
    const hex = Array.from(slice, (b) => b.toString(16).padStart(2, "0")).join(" ");
    return raw.length > maxBytes ? `${hex} ...` : hex;
  }
  function getBiomeName(y) {
    if (y < 2e3) return "snow";
    if (y > 8e3 && y < 9e3) return "river";
    if (y >= 9e3) return "desert";
    return "plains";
  }
  function recordOwnedWeapon(state, itemId) {
    if (typeof itemId !== "number" || itemId < 0) return;
    if (PRIMARY_WEAPON_IDS.has(itemId)) {
      state.itemBar.primary = itemId;
    } else if (SECONDARY_WEAPON_IDS.has(itemId)) {
      state.itemBar.secondary = itemId;
    }
  }
  function hasSecondaryWeapon(state) {
    return state.itemBar.secondary !== -1;
  }
  function isAlly(state, entity) {
    if (!entity) return false;
    if (entity.id === state.player.id) return true;
    if (entity.type !== RawEntityType.PLAYER && state.player.id !== 0 && entity.sid === state.player.sid) {
      return true;
    }
    if (state.player.team && entity.team && entity.team === state.player.team) return true;
    if (state.clanMembers.has(entity.sid) || state.clanMembers.has(entity.id)) return true;
    return false;
  }
  function isSploopGameSocketUrl(url) {
    if (!url) return false;
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "ws:" && parsed.protocol !== "wss:") return false;
      const host = parsed.hostname.toLowerCase();
      return host === "sploop.io" || host.endsWith(".sploop.io");
    } catch {
      return false;
    }
  }
  function isEnemyInAllyTrap(state, enemy) {
    if (!enemy) return false;
    for (const ent of state.entities.values()) {
      if (ent.type === RawEntityType.TRAP && isAlly(state, ent) && Math.hypot(ent.x - enemy.x, ent.y - enemy.y) < 62) {
        return true;
      }
    }
    return false;
  }
  var SploopProtocolAdapter = class {
    api;
    state;
    getSettings;
    notify;
    onCombatTick;
    encoder = new TextEncoder();
    decoder = new TextDecoder();
    ownedHats = /* @__PURE__ */ new Set();
    lastSentAngle = Number.NaN;
    multiboxHooks = {};
    outgoingChatCommandHandler = null;
    gameWs = null;
    nativeSend = null;
    attachedSockets = /* @__PURE__ */ new WeakSet();
    wsHooked = false;
    constructor(opts) {
      this.api = opts.api;
      this.state = opts.state;
      this.getSettings = opts.getSettings;
      this.notify = opts.notify;
      this.onCombatTick = opts.onCombatTick;
    }
    setMultiboxHooks(hooks) {
      this.multiboxHooks = hooks;
    }
    /**
     * Registers a handler for outgoing chat packets (ClientPacket.CHAT = 7).
     * Return true to swallow the packet so commands (//preset, !theme, etc.) are never sent to public chat.
     */
    setOutgoingChatCommandHandler(handler) {
      this.outgoingChatCommandHandler = handler;
    }
    /** Returns true if an outgoing WebSocket payload is a Thalor chat command and should be blocked. */
    shouldBlockOutgoingSend(data) {
      if (!this.outgoingChatCommandHandler) return false;
      let bytes = null;
      if (data instanceof Uint8Array) bytes = data;
      else if (data instanceof ArrayBuffer) bytes = new Uint8Array(data);
      else if (ArrayBuffer.isView(data)) bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      if (!bytes || bytes.length < 2 || bytes[0] !== ClientPacket.CHAT) return false;
      const text = this.decoder.decode(bytes.subarray(1)).replace(/\0+$/g, "").trim();
      if (!text) return false;
      return this.outgoingChatCommandHandler(text);
    }
    isConnected() {
      if (this.gameWs && this.gameWs.readyState === 1) return true;
      return this.api.socket.isConnected();
    }
    hookPrototypeSend() {
      if (this.wsHooked || typeof WebSocket === "undefined") return;
      this.wsHooked = true;
      const adapter = this;
      const origSend = WebSocket.prototype.send;
      this.nativeSend = origSend;
      WebSocket.prototype.send = function(data) {
        if (this.readyState === 1) {
          const isSploopUrl = isSploopGameSocketUrl(this.url);
          if (isSploopUrl && !adapter.attachedSockets.has(this)) {
            adapter.attachedSockets.add(this);
            this.addEventListener("message", (ev) => {
              try {
                const raw = ev.data;
                if (raw instanceof ArrayBuffer) {
                  adapter.handleIncomingRaw(new Uint8Array(raw));
                } else if (typeof raw === "string") {
                  adapter.handleIncomingRaw(raw);
                } else if (typeof Blob !== "undefined" && raw instanceof Blob) {
                  void raw.arrayBuffer().then((ab) => adapter.handleIncomingRaw(new Uint8Array(ab)));
                }
              } catch (err) {
                console.warn("[Thalor] WS message handler error:", err);
              }
            });
            this.addEventListener("close", () => {
              if (adapter.gameWs === this) {
                adapter.gameWs = null;
                adapter.state.entities.clear();
                adapter.state.nearestEnemy = null;
                adapter.state.enemiesList = [];
                adapter.state.teammatesList = [];
                adapter.state.player.alive = false;
                adapter.api.world.reset();
              }
            });
          }
          if (isSploopUrl && (data instanceof Uint8Array || data instanceof ArrayBuffer || ArrayBuffer.isView(data) || typeof data === "string")) {
            if (!adapter.gameWs || adapter.gameWs.readyState !== 1) {
              adapter.gameWs = this;
            } else if (this !== adapter.gameWs && (data instanceof Uint8Array || data instanceof ArrayBuffer || ArrayBuffer.isView(data))) {
              adapter.gameWs = this;
            }
            if (adapter.shouldBlockOutgoingSend(data)) {
              return;
            }
            adapter.observeOutgoingRaw(data);
          }
        }
        return origSend.call(this, data);
      };
    }
    observeOutgoingRaw(data) {
      try {
        let bytes = null;
        if (data instanceof Uint8Array) bytes = data;
        else if (data instanceof ArrayBuffer) bytes = new Uint8Array(data);
        else if (ArrayBuffer.isView(data)) bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
        if (!bytes || bytes.length < 1) return;
        const op = bytes[0];
        this.pushLog("out", op, CLIENT_PACKET_NAMES[op] || `OP_${op}`, bytes.length, bytes);
        this.api.events.emit("packet:out", { type: "UNKNOWN", opcode: op, direction: "out", payload: bytes, raw: bytes });
        if (bytes.length >= 2) {
          const val = bytes[1];
          if (op === ClientPacket.UPGRADE || op === ClientPacket.SELECT_BY_ID) {
            recordOwnedWeapon(this.state, val);
            if (PRIMARY_WEAPON_IDS.has(val)) this.state.mainWeapon = ItemType.PRIMARY;
            else if (SECONDARY_WEAPON_IDS.has(val)) this.state.mainWeapon = ItemType.SECONDARY;
          } else if (op === ClientPacket.SELECT_ITEM) {
            if (val === ItemType.PRIMARY || val === ItemType.SECONDARY) {
              this.state.mainWeapon = val;
            } else {
              this.state.player.weapon = -1;
            }
          } else if (op === ClientPacket.MOVE) {
            this.multiboxHooks.onMove?.(val);
          } else if (op === ClientPacket.HAT) {
            this.multiboxHooks.onHat?.(val);
          } else if (op === ClientPacket.CHAT && bytes.length >= 2) {
            const text = this.decoder.decode(bytes.subarray(1)).replace(/\0+$/g, "").trim();
            if (text) {
              this.recordChatMessage(this.state.player.id, text, true);
            }
          } else if (op === ClientPacket.ANGLE && bytes.length >= 3) {
            const wireAngle = decodeAngle162(bytes[1], bytes[2]);
            this.lastSentAngle = wireAngle;
            this.multiboxHooks.onAim?.(wireAngle);
          } else if (op === ClientPacket.ATTACK && bytes.length >= 3) {
            this.multiboxHooks.onAttack?.(decodeAngle162(bytes[1], bytes[2]), true);
          }
        } else if (op === ClientPacket.STOP_ATTACK) {
          this.multiboxHooks.onAttack?.(this.state.mouse.angle, false);
        }
      } catch {
      }
    }
    install() {
      this.hookPrototypeSend();
      this.api.packets.override({
        SELECT_ITEM: ClientPacket.SELECT_ITEM,
        MOVE: ClientPacket.MOVE,
        ANGLE: ClientPacket.ANGLE,
        ATTACK: ClientPacket.ATTACK,
        STOP_ATTACK: ClientPacket.STOP_ATTACK,
        EQUIP_HAT: ClientPacket.HAT,
        CHAT: ClientPacket.CHAT,
        UPGRADE: ClientPacket.UPGRADE,
        CLAN_CREATE: ClientPacket.CREATE_CLAN,
        CLAN_JOIN: ClientPacket.JOIN_CLAN,
        CLAN_LEAVE: ClientPacket.LEAVE_CLAN,
        SPAWN_ACK: ServerPacket.SPAWN,
        DEATH: ServerPacket.DIED,
        UPDATE_ENTITIES: ServerPacket.MOVE_UPDATE,
        LEADERBOARD: ServerPacket.LEADERBOARD,
        CLAN_UPDATE: ServerPacket.UPDATE_CLAN,
        PONG: ServerPacket.PING
      });
      this.api.codec.registerEncoder("ANGLE", (opcode, payload) => {
        const angle = Number(payload?.angle) || 0;
        const [lo, hi] = encodeAngle162(angle);
        return new Uint8Array([opcode, lo, hi]);
      });
      this.api.codec.registerEncoder("ATTACK", (opcode, payload) => {
        const angle = Number(payload?.angle) || 0;
        const [lo, hi] = encodeAngle162(angle);
        return new Uint8Array([opcode, lo, hi]);
      });
      this.api.codec.registerEncoder("STOP_ATTACK", (opcode) => new Uint8Array([opcode]));
      this.api.codec.registerEncoder("SELECT_ITEM", (opcode, payload) => {
        const id = Number(payload?.itemId) || 0;
        return new Uint8Array([opcode, id & 255]);
      });
      this.api.codec.registerEncoder("EQUIP_HAT", (opcode, payload) => {
        const id = Number(payload?.hatId) || 0;
        return new Uint8Array([opcode, id & 255]);
      });
      this.api.codec.registerEncoder("CHAT", (opcode, payload) => {
        const msg = String(payload?.message ?? "").slice(0, 35);
        const bytes = this.encoder.encode(msg);
        return new Uint8Array([opcode, ...bytes]);
      });
    }
    pushLog(direction, opcode, name, size, raw) {
      const settings = this.getSettings();
      if (!settings.debug.logPackets || this.state.packetLogPaused) return;
      const compact = raw instanceof Uint8Array ? raw.slice(0, 12) : raw.slice(0, 48);
      this.state.packetLog.push({
        time: Date.now(),
        direction,
        opcode,
        name,
        size,
        raw: compact
      });
      if (this.state.packetLog.length > 80) {
        this.state.packetLog.shift();
      }
    }
    sendRawBytes(bytes) {
      const hasDirect = Boolean(this.gameWs && this.gameWs.readyState === 1 && this.nativeSend);
      const hasApi = !hasDirect && this.api.socket.isConnected();
      if (!hasDirect && !hasApi) return false;
      const settings = this.getSettings();
      const currentPps = pruneTimestamps(this.state.stats.ppsTimestamps);
      if (settings.misc.ppsGuard && currentPps >= settings.misc.maxPps) {
        if (!this.state.flags.ppsWarned) {
          this.state.flags.ppsWarned = true;
          this.notify("warning", "PPS Guard", "Packet rate throttled to prevent server kick.", 2500);
          setTimeout(() => {
            this.state.flags.ppsWarned = false;
          }, 3e3);
        }
        return false;
      }
      const payload = new Uint8Array(bytes);
      let ok = false;
      if (hasDirect) {
        try {
          this.nativeSend.call(this.gameWs, payload);
          ok = true;
        } catch {
          ok = false;
        }
      } else {
        ok = this.api.socket.sendRaw(payload);
      }
      if (ok) {
        this.state.stats.ppsTimestamps.push(performance.now());
        this.state.stats.pps = this.state.stats.ppsTimestamps.length;
        const op = payload[0];
        this.pushLog("out", op, CLIENT_PACKET_NAMES[op] || `OP_${op}`, payload.length, payload);
      }
      return ok;
    }
    moveMask(mask) {
      this.sendRawBytes([ClientPacket.MOVE, mask & 255]);
    }
    moveAngle(rad) {
      const [lo, hi] = encodeAngle162(rad);
      this.sendRawBytes([ClientPacket.MOVE_ANGLE, lo, hi]);
    }
    sendAngle(rad) {
      const [lo, hi] = encodeAngle162(rad);
      if (this.sendRawBytes([ClientPacket.ANGLE, lo, hi])) {
        this.lastSentAngle = rad;
      }
    }
    /** The aim angle most recently put on the wire (by Thalor or by your own mouse packets). */
    getLastSentAngle() {
      return this.lastSentAngle;
    }
    /**
     * Every place()/hit() ends with STOP_ATTACK, which silently cancels a held left-click even though
     * your finger is still down. Call this after an automated action to put the held attack back.
     */
    resumeHeldAttack() {
      if (this.state.keysDown.lmb) {
        this.attack(this.state.mouse.angle);
      }
    }
    upgradeItem(itemId) {
      this.sendRawBytes([ClientPacket.UPGRADE, itemId & 255]);
      recordOwnedWeapon(this.state, itemId);
    }
    selectSlot(slotType, force = false) {
      if (slotType === ItemType.SECONDARY && !hasSecondaryWeapon(this.state)) {
        slotType = ItemType.PRIMARY;
      }
      if (slotType === ItemType.PRIMARY && this.state.itemBar.primary >= 0) {
        if (!force && this.state.player.weapon === this.state.itemBar.primary) return;
        this.sendRawBytes([ClientPacket.SELECT_BY_ID, this.state.itemBar.primary]);
        this.sendRawBytes([ClientPacket.SELECT_ITEM, ItemType.PRIMARY]);
        this.state.player.weapon = this.state.itemBar.primary;
        return;
      }
      if (slotType === ItemType.SECONDARY && this.state.itemBar.secondary >= 0) {
        if (!force && this.state.player.weapon === this.state.itemBar.secondary) return;
        this.sendRawBytes([ClientPacket.SELECT_BY_ID, this.state.itemBar.secondary]);
        this.sendRawBytes([ClientPacket.SELECT_ITEM, ItemType.SECONDARY]);
        this.state.player.weapon = this.state.itemBar.secondary;
        return;
      }
      this.state.player.weapon = -1;
      this.sendRawBytes([ClientPacket.SELECT_ITEM, slotType]);
    }
    restoreWeapon(force = true) {
      if (this.state.flags.breakingTrap) {
        const breakSlot = this.state.itemBar.secondary === 15 ? ItemType.SECONDARY : ItemType.PRIMARY;
        this.selectSlot(breakSlot, force);
        return;
      }
      const slot = this.state.mainWeapon === ItemType.SECONDARY && hasSecondaryWeapon(this.state) ? ItemType.SECONDARY : ItemType.PRIMARY;
      this.selectSlot(slot, force);
    }
    attack(angleRad) {
      const [lo, hi] = encodeAngle162(angleRad);
      this.sendRawBytes([ClientPacket.ATTACK, lo, hi]);
    }
    stopAttack() {
      this.sendRawBytes([ClientPacket.STOP_ATTACK]);
    }
    hit(angleRad) {
      this.attack(angleRad);
      this.stopAttack();
    }
    hatReady() {
      return performance.now() - this.state.player.lastHatEquipTime >= HAT_COOLDOWN_MS;
    }
    hatCooldownProgress() {
      const elapsed = performance.now() - this.state.player.lastHatEquipTime;
      return Math.max(0, Math.min(1, elapsed / HAT_COOLDOWN_MS));
    }
    /**
     * @param force    send even if the 1.5s cooldown hasn't elapsed (server may ignore it)
     * @param remember store as `savedHat` so auto-hat systems restore to it later.
     *                 Temporary/situational hats (Berserker sync, Boost chase, Demolist...) pass false.
     */
    equipHat(hatId, force = false, remember = true) {
      if (this.state.player.hat === hatId) return false;
      if (!force && !this.hatReady()) return false;
      if (this.state.player.hat !== 0) {
        this.state.player.previousHat = this.state.player.hat;
      }
      if (remember && hatId !== Hats.UNEQUIP && hatId !== Hats.DEMOLIST && hatId !== Hats.SCUBA && hatId !== Hats.JUNGLE) {
        this.state.player.savedHat = hatId;
      }
      const sent1 = this.sendRawBytes([ClientPacket.HAT, hatId]);
      let sent2 = false;
      if (hatId !== Hats.UNEQUIP && !this.ownedHats.has(hatId)) {
        sent2 = this.sendRawBytes([ClientPacket.HAT, hatId]);
      }
      if (!sent1 && !sent2) return false;
      this.state.player.currentHat = hatId;
      this.state.player.lastHatEquipTime = performance.now();
      this.multiboxHooks.onHat?.(hatId);
      return true;
    }
    chat(text) {
      if (!text) return;
      const trimmed = String(text).slice(0, 35);
      const encoded = this.encoder.encode(trimmed);
      if (this.sendRawBytes([ClientPacket.CHAT, ...encoded])) {
        this.recordChatMessage(this.state.player.id, trimmed, true);
      }
      this.multiboxHooks.onChat?.(trimmed);
    }
    recordChatMessage(senderId, text, forceSelf = false) {
      const clean = text.replace(/\0+$/g, "").trim();
      if (!clean) return;
      const now = Date.now();
      const isSelf = forceSelf || this.state.player.id !== 0 && senderId === this.state.player.id;
      const prev = this.state.chatLog[this.state.chatLog.length - 1];
      if (prev && prev.text === clean && prev.isSelf === isSelf && now - prev.time < 600) {
        return;
      }
      const tracked = this.state.entities.get(senderId);
      const senderName = isSelf ? this.state.player.name || "You" : tracked?.name || (senderId > 0 ? `Player #${senderId}` : "Player");
      this.state.chatLog.push({ time: now, senderId, senderName, text: clean, isSelf });
      if (this.state.chatLog.length > 100) {
        this.state.chatLog.shift();
      }
      this.api.events.emit("chat:message", {
        senderId,
        senderName,
        text: clean,
        timestamp: now
      });
    }
    autoAttack(enable) {
      this.sendRawBytes([ClientPacket.AUTO_ATTACK, enable ? 1 : 0]);
    }
    acceptClanRequest(accept = true) {
      this.sendRawBytes([ClientPacket.ACCEPT_DECLINE, accept ? 1 : 0]);
    }
    place(itemType, angleRad) {
      const settings = this.getSettings();
      let dir = typeof angleRad === "number" ? angleRad : this.state.mouse.angle;
      if (typeof angleRad !== "number" && settings.combat.placementMode === "enemy" && !settings.combat.legitMode && this.state.nearestEnemy && itemType !== ItemType.FOOD && itemType !== ItemType.WINDMILL) {
        dir = Math.atan2(
          this.state.nearestEnemy.y - this.state.player.y,
          this.state.nearestEnemy.x - this.state.player.x
        );
      }
      const recordClick = () => {
        this.state.stats.cpsTimestamps.push(performance.now());
        this.state.stats.cps = pruneTimestamps(this.state.stats.cpsTimestamps);
      };
      if (settings.combat.legitMode && settings.combat.placeAssist) {
        this.selectSlot(itemType, true);
        const jitter = (Math.random() - 0.5) * 0.06;
        const delay = Math.floor(30 + Math.random() * 40);
        setTimeout(() => {
          this.hit(dir + jitter);
          this.restoreWeapon(true);
          recordClick();
        }, delay);
        return;
      }
      this.selectSlot(itemType, true);
      this.hit(dir);
      if (!settings.combat.legitMode && settings.combat.placementMode === "double" && (itemType === ItemType.SPIKE || itemType === ItemType.TRAP || itemType === ItemType.WALL)) {
        this.hit(dir + 0.52);
        this.hit(dir - 0.52);
      }
      this.restoreWeapon(true);
      if (Math.abs(dir - this.state.mouse.angle) > 1e-3) {
        this.sendAngle(this.state.mouse.angle);
      }
      this.resumeHeldAttack();
      recordClick();
      this.multiboxHooks.onPlace?.(itemType, dir);
    }
    handleIncomingRaw(raw) {
      let type;
      let isString = false;
      let jsonArr = null;
      let bytes = null;
      if (typeof raw === "string") {
        try {
          const parsed = JSON.parse(raw);
          if (!Array.isArray(parsed) || typeof parsed[0] !== "number") return;
          isString = true;
          jsonArr = parsed;
          type = parsed[0];
          this.pushLog("in", type, SERVER_PACKET_NAMES[type] || `JSON_${type}`, raw.length, raw);
        } catch {
          return;
        }
      } else {
        if (raw.length === 0) return;
        bytes = raw;
        type = raw[0];
        this.pushLog("in", type, SERVER_PACKET_NAMES[type] || `BIN_${type}`, raw.length, raw);
      }
      const settings = this.getSettings();
      switch (type) {
        case ServerPacket.SPAWN: {
          const data = isString ? jsonArr : bytes;
          this.state.player.alive = true;
          this.state.player.health = 100;
          this.state.player.id = Number(data[1]) || 0;
          if (typeof data[2] === "string") this.state.player.name = data[2];
          this.state.itemBar.primary = 0;
          this.state.itemBar.secondary = -1;
          this.state.mainWeapon = ItemType.PRIMARY;
          if (isString && Array.isArray(jsonArr[4])) {
            for (const id of jsonArr[4]) recordOwnedWeapon(this.state, id);
          }
          this.api.world.setLocalPlayer({
            id: this.state.player.id,
            name: this.state.player.name,
            health: 100,
            alive: true
          });
          this.state.flags.breakingTrap = false;
          this.state.flags.trapId = null;
          this.state.flags.healthWarned = false;
          this.state.flags.inRiverScuba = false;
          this.state.flags.inJungleRegen = false;
          this.state.flags.inBoostChase = false;
          this.state.flags.bedPlacedThisLife = false;
          this.state.flags.lastMoveX = -1;
          this.state.flags.lastMoveY = -1;
          if (settings.combat.equipLastHat && this.state.player.savedHat) {
            setTimeout(() => {
              if (this.state.player.alive) this.equipHat(this.state.player.savedHat, true);
            }, 300);
          }
          if (settings.combat.autoBed && !settings.combat.legitMode) {
            setTimeout(() => {
              if (this.state.player.alive && !this.state.flags.bedPlacedThisLife) {
                this.state.flags.bedPlacedThisLife = true;
                this.place(ItemType.SPAWN, this.state.mouse.angle + Math.PI);
              }
            }, 600);
          }
          break;
        }
        case ServerPacket.UPGRADE: {
          const pathKey = settings.misc.autoUpgradePath;
          if (pathKey !== "none" && !settings.combat.legitMode) {
            const pathIds = UPGRADE_PATHS[pathKey] || [];
            const offered = [];
            if (isString && Array.isArray(jsonArr[1])) {
              for (const x of jsonArr[1]) offered.push(Number(x));
            } else if (bytes) {
              for (let i = 1; i < bytes.length; i++) offered.push(bytes[i]);
            }
            if (offered.length > 0) {
              const match = offered.find((id) => pathIds.includes(id)) ?? offered[0];
              setTimeout(() => this.upgradeItem(match), 90);
            }
          }
          break;
        }
        case ServerPacket.REQUEST_RECEIVED: {
          if (settings.misc.autoAcceptClan) {
            this.acceptClanRequest(true);
            this.notify("info", "Clan", "Auto-accepted incoming clan request.", 2e3);
          }
          break;
        }
        case ServerPacket.JOIN_CREATE_CLAN:
        case ServerPacket.UPDATE_CLAN: {
          const data = isString ? jsonArr : bytes;
          this.state.clanMembers.clear();
          for (let i = 2; i < data.length; i++) {
            this.state.clanMembers.add(Number(data[i]));
          }
          break;
        }
        case ServerPacket.DELETE_CLAN: {
          this.state.clanMembers.clear();
          break;
        }
        case ServerPacket.DIED: {
          this.state.player.alive = false;
          this.state.player.deaths++;
          this.state.player.kills = 0;
          this.state.player.age = 0;
          this.state.itemBar.primary = 0;
          this.state.itemBar.secondary = -1;
          this.state.mainWeapon = ItemType.PRIMARY;
          this.state.flags.breakingTrap = false;
          this.state.flags.trapId = null;
          this.state.flags.fastBreaking = false;
          this.state.flags.lastDamageAt = 0;
          this.state.flags.inRiverScuba = false;
          this.state.flags.inJungleRegen = false;
          this.state.flags.inBoostChase = false;
          this.state.nearestEnemy = null;
          this.state.enemiesList = [];
          this.state.teammatesList = [];
          this.api.world.setLocalPlayer({ alive: false, health: 0 });
          this.api.stats.recordDeath();
          if (settings.misc.autoSpawn && typeof document !== "undefined") {
            const delay = Math.max(100, Number(settings.misc.autoSpawnDelay) || 350);
            setTimeout(() => {
              document.getElementById("play")?.click();
            }, delay);
          }
          break;
        }
        case ServerPacket.PLAYER_STATS: {
          if (bytes && bytes.length >= 5) {
            const xp = Math.max(0, bytes[1] | bytes[2] << 8 | bytes[3] << 16 | bytes[4] << 24);
            this.state.player.age = Math.floor(Math.pow(Math.log(1 + xp), 2.4) / 13);
          }
          break;
        }
        case ServerPacket.KILL_UPDATE: {
          if (isString && Array.isArray(jsonArr[1]) && typeof jsonArr[1][0] === "number") {
            this.state.player.kills = Number(jsonArr[1][0]);
          }
          break;
        }
        case ServerPacket.KILLED: {
          const rawVictim = isString && typeof jsonArr[1] === "string" ? jsonArr[1].replace(/^Killed\s+/i, "").trim() : "";
          if (!rawVictim) {
            this.state.player.kills++;
          }
          this.state.flags.killFlashUntil = performance.now() + 1800;
          this.api.stats.recordKill();
          if (settings.misc.killChat && !settings.combat.legitMode) {
            const victimName = rawVictim || this.state.nearestEnemy?.name || "player";
            const msg = (settings.misc.killMessage || "{KILL} down!").replace(/\{KILL\}/g, String(this.state.player.kills)).replace(/\{NAME\}/g, victimName);
            this.chat(msg);
          }
          break;
        }
        case ServerPacket.ENTITY_CHAT: {
          if (isString && jsonArr) {
            if (typeof jsonArr[2] === "string") {
              this.recordChatMessage(Number(jsonArr[1]) || -1, jsonArr[2]);
            } else if (Array.isArray(jsonArr[1]) && typeof jsonArr[1][1] === "string") {
              const inner = jsonArr[1];
              this.recordChatMessage(Number(inner[0]) || -1, String(inner[1]));
            } else if (typeof jsonArr[1] === "string") {
              this.recordChatMessage(-1, jsonArr[1]);
            }
          } else if (bytes && bytes.length >= 3) {
            const b2 = bytes[2];
            const is16BitId = bytes.length >= 4 && b2 < 32;
            const senderId = is16BitId ? bytes[1] | b2 << 8 : bytes[1];
            const textBytes = bytes.subarray(is16BitId ? 3 : 2);
            const text = this.decoder.decode(textBytes);
            this.recordChatMessage(senderId, text);
          }
          break;
        }
        case ServerPacket.PING: {
          const val = isString ? Number(jsonArr[1]) : bytes[1];
          if (typeof val === "number" && !Number.isNaN(val)) {
            this.state.stats.ping = val;
            this.api.world.setPing(val);
          }
          break;
        }
        case ServerPacket.MOVE_UPDATE: {
          if (bytes) {
            this.processEntityUpdate(bytes);
          }
          break;
        }
      }
    }
    processEntityUpdate(bytes) {
      const now = performance.now();
      const dtTicks = Math.max(0.5, (now - this.state.flags.lastTickTime) / 100);
      this.state.flags.lastTickTime = now;
      const prevNearest = this.state.nearestEnemy;
      const prevPlayerHp = this.state.player.health;
      this.state.nearestEnemy = null;
      this.state.enemiesList = [];
      this.state.teammatesList = [];
      const settings = this.getSettings();
      for (let i = 1; i + 18 < bytes.length; i += 19) {
        const entityType = bytes[i];
        const sid = bytes[i + 1];
        const id = bytes[i + 2] | bytes[i + 3] << 8;
        const x = bytes[i + 4] | bytes[i + 5] << 8;
        const y = bytes[i + 6] | bytes[i + 7] << 8;
        const flags = bytes[i + 8];
        const dir = decodeAngle82(bytes[i + 9]);
        const weapon = bytes[i + 10];
        const hat = bytes[i + 11];
        const team = bytes[i + 12];
        const health = bytes[i + 13] / 255 * 100;
        if (flags & 2) {
          const oldEntity = this.state.entities.get(id);
          this.state.entities.delete(id);
          this.api.world.removeEntity(id);
          if (id === this.state.flags.trapId) {
            this.state.flags.trapId = null;
            this.state.flags.breakingTrap = false;
          }
          if (settings.combat.autoReplacer && !settings.combat.legitMode && !this.state.flags.breakingTrap && oldEntity && oldEntity.type !== RawEntityType.PLAYER && oldEntity.type !== RawEntityType.FIREBALL && isAlly(this.state, oldEntity) && prevNearest && Math.hypot(prevNearest.x - this.state.player.x, prevNearest.y - this.state.player.y) < 300) {
            const enemyTrapped = isEnemyInAllyTrap(this.state, prevNearest);
            const replaceItem = enemyTrapped && settings.combat.naginataSync ? ItemType.SPIKE : oldEntity.type === RawEntityType.SPIKE || oldEntity.type === RawEntityType.HARD_SPIKE || oldEntity.type === RawEntityType.WOOD_SPIKE ? ItemType.SPIKE : oldEntity.type === RawEntityType.TRAP ? ItemType.TRAP : null;
            if (replaceItem !== null) {
              const replaceDist = Math.hypot(x - this.state.player.x, y - this.state.player.y);
              if (replaceDist <= 155) {
                const replaceAngle = Math.atan2(y - this.state.player.y, x - this.state.player.x);
                this.place(replaceItem, replaceAngle);
              }
            }
          }
          continue;
        }
        const existing = this.state.entities.get(id);
        const prevX = existing ? existing.x : x;
        const prevY = existing ? existing.y : y;
        const rawVx = (x - prevX) / dtTicks;
        const rawVy = (y - prevY) / dtTicks;
        const vx = existing ? existing.vx * 0.6 + rawVx * 0.4 : rawVx;
        const vy = existing ? existing.vy * 0.6 + rawVy * 0.4 : rawVy;
        const updated = {
          id,
          sid,
          type: entityType,
          x,
          y,
          vx,
          vy,
          dir,
          weapon,
          hat,
          team,
          health,
          alive: true,
          name: existing?.name
        };
        this.state.entities.set(id, updated);
        const apiEntity = {
          id,
          type: entityType === RawEntityType.PLAYER ? "player" : "building",
          x,
          y,
          vx,
          vy,
          angle: dir,
          health,
          maxHealth: 100,
          clanId: team ? String(team) : null,
          itemId: weapon,
          hatId: hat
        };
        this.api.world.upsertEntity(apiEntity);
        if (id === this.state.player.id) {
          if (health < prevPlayerHp - 0.5) {
            this.state.flags.lastDamageAt = performance.now();
          }
          if (health < prevPlayerHp - 3) {
            this.state.flags.damageFlashUntil = performance.now() + 260;
          }
          this.state.player.x = x;
          this.state.player.y = y;
          this.state.player.dir = dir;
          this.state.player.weapon = weapon;
          recordOwnedWeapon(this.state, weapon);
          this.state.player.hat = hat;
          this.state.player.currentHat = hat;
          if (hat > 0) this.ownedHats.add(hat);
          this.state.player.team = team;
          this.state.player.health = health;
          this.state.player.sid = sid;
          this.api.world.setLocalPlayer({
            x,
            y,
            angle: dir,
            health,
            activeItemId: weapon,
            activeHatId: hat,
            clanId: team ? String(team) : null
          });
        } else if (entityType === RawEntityType.PLAYER) {
          if (isAlly(this.state, updated)) {
            this.state.teammatesList.push(updated);
          } else {
            this.state.enemiesList.push(updated);
          }
        }
      }
      if (this.state.enemiesList.length > 0) {
        const priority = settings.combat.targetPriority;
        let best = this.state.enemiesList[0];
        let bestScore = Infinity;
        for (const e of this.state.enemiesList) {
          const d = Math.hypot(e.x - this.state.player.x, e.y - this.state.player.y);
          let score = d;
          if (priority === "lowest-hp") {
            score = e.health * 6 + d * 0.4;
          } else if (priority === "threat") {
            score = d - (e.hat === Hats.BERSERKER ? 120 : 0);
          }
          if (score < bestScore) {
            bestScore = score;
            best = e;
          }
        }
        this.state.nearestEnemy = best;
      }
      if (this.state.entities.size > 400) {
        for (const [eid, ent] of this.state.entities.entries()) {
          if (eid === this.state.player.id || eid === this.state.flags.trapId) continue;
          if (Math.hypot(ent.x - this.state.player.x, ent.y - this.state.player.y) > 1800) {
            this.state.entities.delete(eid);
            this.api.world.removeEntity(eid);
          }
        }
      }
      try {
        this.onCombatTick();
      } catch (err) {
        console.warn("[Thalor] Combat tick error:", err);
      }
    }
  };

  // src/combat.ts
  function isInRiver(y) {
    return y > 8050 && y < 8950;
  }
  function predictTargetPosition(player, target, projectileSpeed = 28) {
    const origin = new Vec2(player.x, player.y);
    const pos = new Vec2(target.x, target.y);
    const vel = new Vec2(target.vx || 0, target.vy || 0);
    const predicted = GameMath.predictPosition(pos, vel, projectileSpeed, origin);
    const delta = predicted.sub(pos);
    const maxLead = 180;
    if (delta.length() > maxLead) {
      return pos.add(delta.normalize().scale(maxLead));
    }
    return predicted;
  }
  function computeAimAngle(state, settings, target, projectileSpeed = 28) {
    if (!target) return state.mouse.angle;
    const origin = new Vec2(state.player.x, state.player.y);
    if (!settings.combat.predictiveAim) {
      return origin.angleTo(target);
    }
    const pred = predictTargetPosition(state.player, target, projectileSpeed);
    return origin.angleTo(pred);
  }
  var CombatEngine = class _CombatEngine {
    state;
    getSettings;
    protocol;
    notify;
    activeMacros = /* @__PURE__ */ new Map();
    // Priority & mutual-exclusion timers (prevents multiple combat modules fighting on the same tick)
    healLoopActive = false;
    recentHealTimes = [];
    lastHealAt = -Infinity;
    lastAimSentAt = 0;
    lastTickHp = 100;
    actionBusyUntil = 0;
    manualHatLockUntil = 0;
    lastTrapSwingAt = 0;
    activeAutoHatSource = "none";
    autoHatRestoreSince = 0;
    // Trap escape state machine (sticky + hysteresis so it never flickers in/out of "trapped")
    trapSession = null;
    spikeTargetId = null;
    spikeTargetUntil = 0;
    /** Trap detection radius on entry (matches Dsync) and the looser radius used to stay "trapped". */
    static TRAP_ENTER_DIST = 60;
    static TRAP_EXIT_DIST = 95;
    static TRAP_SPIKE_DIST = 100;
    static TRAP_SWING_MS = 200;
    static TRAP_RING_MAX = 3;
    /** Distance from player center to where a placed object lands, and min clearance to other entities. */
    static PLACE_OFFSET = 85;
    static PLACE_BLOCK_DIST = 72;
    holdingAttack = false;
    constructor(opts) {
      this.state = opts.state;
      this.getSettings = opts.getSettings;
      this.protocol = opts.protocol;
      this.notify = opts.notify;
    }
    /** Call when user manually equips a hat so AutoHats don't immediately overwrite it. */
    notifyManualHatEquip(lockMs = 1600) {
      this.manualHatLockUntil = performance.now() + lockMs;
      this.activeAutoHatSource = "none";
    }
    isActionLocked(now) {
      return now < this.actionBusyUntil;
    }
    lockAction(ms) {
      this.actionBusyUntil = Math.max(this.actionBusyUntil, performance.now() + ms);
    }
    /**
     * True while the player is manually driving a build/heal macro or fast-breaking.
     * Holding LEFT CLICK (your normal attack) and Bullspam deliberately do NOT count: combat
     * automation (finishers, Aimbot, Auto Place) must keep working while you're swinging.
     */
    isUserBusy() {
      if (this.state.flags.fastBreaking) return true;
      for (const id of this.activeMacros.keys()) {
        if (id !== "bullspam") return true;
      }
      return false;
    }
    /** True while Space/LMB Bullspam is running (hat-swapping finishers must stand down). */
    isBullspamming() {
      return this.activeMacros.has("bullspam");
    }
    /**
     * Sploop shame rule: eating within 1 server tick (~100-115ms) of taking damage triggers a shame point.
     * Keep SHAME_GAP_MS = 140ms (safe) and TICK_SHAME_MS = 115ms (hard 1-tick floor when antiClownHeal is ON).
     */
    static SHAME_GAP_MS = 140;
    static TICK_SHAME_MS = 115;
    shameEstimate = 0;
    lastShameDecayAt = 0;
    lastRecordedDmgAt = 0;
    recentDamageTimes = [];
    recordDamageIfNew(now) {
      const dmgAt = this.state.flags.lastDamageAt;
      if (dmgAt > this.lastRecordedDmgAt) {
        this.lastRecordedDmgAt = dmgAt;
        this.recentDamageTimes.push(dmgAt);
      }
      const cutoff = now - 900;
      while (this.recentDamageTimes.length && this.recentDamageTimes[0] < cutoff) {
        this.recentDamageTimes.shift();
      }
    }
    isUnderHitSpam(now) {
      this.recordDamageIfNew(now);
      return this.recentDamageTimes.length >= 2;
    }
    /** Returns up to `count` distinct free placement angles around `base`, spaced >= minSep rad apart. */
    findFreePlacementAngles(origin, base, count, maxSpread = 1.4, minSep = 0.45) {
      const steps = [0, 0.48, -0.48, 0.96, -0.96, 1.38, -1.38, 1.85, -1.85, Math.PI];
      const picked = [];
      for (const off of steps) {
        if (picked.length >= count) break;
        if (Math.abs(off) > maxSpread) continue;
        const cand = base + off;
        if (!this.isPlacementFree(origin, cand)) continue;
        const tooClose = picked.some((p) => {
          const d = Math.abs(Math.atan2(Math.sin(cand - p), Math.cos(cand - p)));
          return d < minSep;
        });
        if (!tooClose) picked.push(cand);
      }
      return picked;
    }
    /** Computes Lovey Mod damage-scaled heal delay (ms). */
    getLoveyHealDelay(hp) {
      const dmgTaken = Math.max(0, 100 - hp);
      if (dmgTaken >= 70) return Math.max(20, 100 - dmgTaken);
      if (dmgTaken >= 40) return 77;
      return 110;
    }
    /** ms until eating is safe (0 = safe now). */
    msUntilSafeEat(now, settings) {
      const mode = settings.combat.healMode || "hybrid";
      if (!settings.combat.antiClownHeal || mode === "lovey") return 0;
      this.recordDamageIfNew(now);
      const cutoff = now - 1050;
      while (this.recentHealTimes.length && this.recentHealTimes[0] < cutoff) {
        this.recentHealTimes.shift();
      }
      if (this.shameEstimate > 0 && now - this.lastShameDecayAt > 3e3) {
        this.shameEstimate--;
        this.lastShameDecayAt = now;
      }
      const baseCfg = Number(settings.combat.autoHealDelay) || 145;
      const minSpacing = mode === "hybrid" ? Math.max(70, Math.min(110, baseCfg - 45)) : Math.max(95, baseCfg - 25);
      let wait = Math.max(0, this.lastHealAt + minSpacing - now);
      if (this.recentHealTimes.length >= 4) {
        wait = Math.max(wait, this.recentHealTimes[0] + 1050 - now);
      }
      const sinceDmg = now - this.state.flags.lastDamageAt;
      const hardFloor = mode === "hybrid" ? _CombatEngine.TICK_SHAME_MS : _CombatEngine.SHAME_GAP_MS;
      const criticalEmergency = this.state.player.health <= 25 && this.shameEstimate < 3;
      if (sinceDmg < hardFloor && !criticalEmergency) {
        wait = Math.max(wait, hardFloor - sinceDmg);
      }
      return wait;
    }
    /** Returns true if eating now stays safely under Sploop.io's shame / Clown Hat threshold. */
    canEatSafely(now, settings) {
      return this.msUntilSafeEat(now, settings) <= 0;
    }
    performSafeHeal() {
      const now = performance.now();
      const settings = this.getSettings();
      if (!this.canEatSafely(now, settings)) return false;
      if (now - this.state.flags.lastDamageAt < _CombatEngine.SHAME_GAP_MS) {
        this.shameEstimate++;
        this.lastShameDecayAt = now;
      } else if (this.shameEstimate > 0) {
        this.shameEstimate--;
      }
      this.lastHealAt = now;
      this.recentHealTimes.push(now);
      this.lockAction(85);
      this.holdingAttack = false;
      this.protocol.place(ItemType.FOOD, this.state.mouse.angle);
      return true;
    }
    startHealLoop() {
      if (this.healLoopActive) return;
      this.healLoopActive = true;
      const settings0 = this.getSettings();
      const hp0 = this.state.player.health;
      const now0 = performance.now();
      const mode0 = settings0.combat.healMode || "hybrid";
      const baseDelay = Math.max(95, Math.min(260, Number(settings0.combat.autoHealDelay) || 145));
      const urgentHitSpam = hp0 <= 42 && this.isUnderHitSpam(now0) && !settings0.combat.legitMode;
      const initialDelay = settings0.combat.legitMode ? Math.floor(130 + Math.random() * 80) : mode0 === "lovey" && !settings0.combat.antiClownHeal ? this.getLoveyHealDelay(hp0) : urgentHitSpam && !settings0.combat.antiClownHeal ? Math.floor(25 + Math.random() * 25) : mode0 === "hybrid" ? Math.max(_CombatEngine.TICK_SHAME_MS, this.getLoveyHealDelay(hp0) + Math.floor(Math.random() * 22)) : settings0.combat.antiClownHeal ? Math.floor((hp0 < 40 ? Math.max(_CombatEngine.TICK_SHAME_MS, baseDelay - 25) : baseDelay - 15) + Math.random() * 28) : Math.floor(70 + Math.random() * 25);
      const step = () => {
        try {
          const settings = this.getSettings();
          const hp = this.state.player.health;
          if (!this.state.player.alive) {
            this.healLoopActive = false;
            return;
          }
          const isLegit = settings.combat.legitMode;
          const shouldHeal = isLegit ? settings.combat.legitAutoHeal && hp <= 65 : settings.combat.autoHeal && hp <= 95;
          if (!shouldHeal) {
            this.healLoopActive = false;
            return;
          }
          if (!this.performSafeHeal()) {
            const wait = this.msUntilSafeEat(performance.now(), settings);
            setTimeout(step, Math.max(15, wait + 4 + Math.floor(Math.random() * 12)));
            return;
          }
          const cfgDelay = Math.max(95, Math.min(260, Number(settings.combat.autoHealDelay) || 145));
          const healMode = settings.combat.healMode || "hybrid";
          const jitter = Math.floor((Math.random() - 0.5) * 36);
          let nextDelay = cfgDelay + jitter;
          if (isLegit) {
            nextDelay = Math.floor(150 + Math.random() * 90);
          } else if (healMode === "lovey") {
            nextDelay = this.getLoveyHealDelay(hp);
          } else if (healMode === "high_ping") {
            nextDelay = this.state.stats.ping >= 80 ? 195 : Math.max(65, this.getLoveyHealDelay(hp) + Math.floor(Math.random() * 20));
          } else if (healMode === "hybrid") {
            nextDelay = Math.max(65, this.getLoveyHealDelay(hp) + Math.floor(Math.random() * 20));
          } else if (hp <= 35 && (this.isTrapped() || this.state.nearestEnemy && Math.hypot(this.state.nearestEnemy.x - this.state.player.x, this.state.nearestEnemy.y - this.state.player.y) <= 165)) {
            nextDelay = Math.max(95, cfgDelay - 30) + Math.floor(Math.random() * 18);
          } else if (hp < 40) {
            nextDelay = Math.max(105, cfgDelay - 25) + Math.floor(Math.random() * 24);
          } else if (hp < 75) {
            nextDelay = Math.max(125, cfgDelay - 10) + Math.floor(Math.random() * 28);
          } else {
            nextDelay = Math.max(155, cfgDelay + 25) + Math.floor(Math.random() * 35);
          }
          setTimeout(step, Math.max(healMode === "lovey" ? 20 : 65, nextDelay));
        } catch {
          this.healLoopActive = false;
        }
      };
      setTimeout(step, initialDelay);
    }
    /**
     * Single Hat Priority Arbiter — chooses at most ONE hat per tick so
     * Trap-Break Demolist, Auto Scuba, Auto Jungle, Auto Boost, and manual hotkeys never fight.
     */
    evaluateAutoHat(now, settings, enemy, nearDist, hp, trapped) {
      if (this.state.flags.fastBreaking) return;
      const trapNeedsDemolist = trapped && settings.combat.autoBreakTrap && !settings.combat.legitMode;
      if (!trapNeedsDemolist && now < this.manualHatLockUntil) return;
      let desiredSource = "none";
      let desiredHat = null;
      if (trapNeedsDemolist) {
        desiredSource = "trap";
        desiredHat = Hats.DEMOLIST;
      } else if (settings.combat.autoScuba && isInRiver(this.state.player.y)) {
        desiredSource = "scuba";
        desiredHat = Hats.SCUBA;
      } else if (!settings.combat.legitMode && settings.combat.autoImmunity && enemy && nearDist <= 260 && (enemy.hat === Hats.BERSERKER || enemy.hat === Hats.SPIKE_GEAR || hp <= 70 || this.isUnderHitSpam(now))) {
        desiredSource = "immunity";
        desiredHat = Hats.IMMUNITY;
      } else if (settings.combat.autoJungle && hp <= 60 && nearDist > 165) {
        desiredSource = "jungle";
        desiredHat = Hats.JUNGLE;
      } else if (!settings.combat.legitMode && settings.combat.autoBoostChase && enemy && nearDist > 290 && nearDist < 650 && hp >= 80) {
        desiredSource = "boost";
        desiredHat = Hats.BOOST;
      }
      if (desiredHat !== null) {
        this.autoHatRestoreSince = 0;
        if (this.state.player.hat !== desiredHat) {
          if (this.protocol.hatReady()) {
            this.protocol.equipHat(desiredHat, true, false);
          }
        }
        this.activeAutoHatSource = desiredSource;
        return;
      }
      if (this.activeAutoHatSource !== "none") {
        const restoreHat = this.state.player.savedHat || Hats.CRYSTAL;
        if (this.state.player.hat === restoreHat) {
          this.activeAutoHatSource = "none";
          this.autoHatRestoreSince = 0;
          return;
        }
        if (!this.autoHatRestoreSince) this.autoHatRestoreSince = now;
        if (now - this.autoHatRestoreSince > 4e3) {
          this.activeAutoHatSource = "none";
          this.autoHatRestoreSince = 0;
          return;
        }
        if (this.protocol.hatReady()) {
          this.protocol.equipHat(restoreHat, true);
        }
      }
    }
    /** Returns the hostile trap we're stuck in (sticky until it breaks or we leave it), or null. */
    detectTrap(origin) {
      if (this.trapSession) {
        const ent = this.state.entities.get(this.trapSession.id);
        if (ent && ent.type === RawEntityType.TRAP && !isAlly(this.state, ent) && origin.distanceTo(ent) <= _CombatEngine.TRAP_EXIT_DIST) {
          return ent;
        }
        return null;
      }
      let best = null;
      let bestD = _CombatEngine.TRAP_ENTER_DIST;
      for (const ent of this.state.entities.values()) {
        if (ent.type !== RawEntityType.TRAP || isAlly(this.state, ent)) continue;
        const d = origin.distanceTo(ent);
        if (d < bestD) {
          bestD = d;
          best = ent;
        }
      }
      return best;
    }
    /** Nearest hostile spike that can hurt us while trapped (sticky target for ~700ms to stop aim flicker). */
    detectLethalSpike(origin, now) {
      if (this.spikeTargetId !== null && now < this.spikeTargetUntil) {
        const ent = this.state.entities.get(this.spikeTargetId);
        if (ent && origin.distanceTo(ent) < _CombatEngine.TRAP_SPIKE_DIST + 10) return ent;
      }
      let best = null;
      let bestD = _CombatEngine.TRAP_SPIKE_DIST;
      for (const ent of this.state.entities.values()) {
        if (ent.type !== RawEntityType.SPIKE && ent.type !== RawEntityType.HARD_SPIKE && ent.type !== RawEntityType.WOOD_SPIKE) continue;
        if (isAlly(this.state, ent)) continue;
        const d = origin.distanceTo(ent);
        if (d < bestD) {
          bestD = d;
          best = ent;
        }
      }
      this.spikeTargetId = best ? best.id : null;
      this.spikeTargetUntil = best ? now + 700 : 0;
      return best;
    }
    /** Best weapon slot for breaking structures (respects autoBreakWeapon; 'auto' uses Hammer 15 only, never Bow/Musket). */
    getBreakSlot() {
      const pref = this.getSettings().combat.autoBreakWeapon || "auto";
      if (pref === "primary") return ItemType.PRIMARY;
      if (pref === "secondary" && hasSecondaryWeapon(this.state)) return ItemType.SECONDARY;
      const sec = this.state.itemBar.secondary;
      return sec === 15 ? ItemType.SECONDARY : ItemType.PRIMARY;
    }
    endTrapSession() {
      if (!this.trapSession) return;
      this.trapSession = null;
      this.spikeTargetId = null;
      this.state.flags.breakingTrap = false;
      this.state.flags.trapId = null;
      if (this.holdingAttack) {
        this.holdingAttack = false;
        if (!this.state.keysDown.lmb) this.protocol.stopAttack();
      }
      const settings = this.getSettings();
      const enemy = this.state.nearestEnemy;
      if (!settings.combat.legitMode && settings.combat.trapAfterBreak && enemy && !this.state.flags.antiTrapRingCooldown) {
        const origin = new Vec2(this.state.player.x, this.state.player.y);
        const dist = origin.distanceTo(enemy);
        if (dist <= 220) {
          const angle = this.findFreePlacementAngle(origin, origin.angleTo(enemy), 0.9);
          if (angle !== null) {
            this.state.flags.antiTrapRingCooldown = true;
            const placeItem = isEnemyInAllyTrap(this.state, enemy) ? ItemType.SPIKE : ItemType.TRAP;
            this.protocol.place(placeItem, angle);
            setTimeout(() => {
              this.state.flags.antiTrapRingCooldown = false;
            }, 480);
            return;
          }
        }
      }
      this.protocol.restoreWeapon(false);
    }
    /**
     * Can an object be placed at `angle`? Sploop rejects placements that overlap anything, so we check
     * the spot in front of the player against every known entity (buildings + players).
     */
    isPlacementFree(origin, angle) {
      const tx = origin.x + Math.cos(angle) * _CombatEngine.PLACE_OFFSET;
      const ty = origin.y + Math.sin(angle) * _CombatEngine.PLACE_OFFSET;
      if (tx < 30 || ty < 30 || tx > 9970 || ty > 9970) return false;
      for (const ent of this.state.entities.values()) {
        if (ent.id === this.state.player.id) continue;
        if (ent.type === RawEntityType.FIREBALL) continue;
        const block = ent.type === RawEntityType.PLAYER ? 62 : _CombatEngine.PLACE_BLOCK_DIST;
        if (Math.hypot(ent.x - tx, ent.y - ty) < block) return false;
      }
      return true;
    }
    /** Nearest free placement angle to `base` within ±maxSpread radians, or null if fully blocked. */
    findFreePlacementAngle(origin, base, maxSpread = Math.PI) {
      const steps = [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.4, -1.4, 1.9, -1.9, 2.5, -2.5, Math.PI];
      for (const off of steps) {
        if (Math.abs(off) > maxSpread) continue;
        if (this.isPlacementFree(origin, base + off)) return base + off;
      }
      return null;
    }
    runTrapEscape(now, settings, trap, lethalSpike, enemy, nearDist, nearAngle, canAutoBreak, origin) {
      this.state.flags.trapId = trap.id;
      if (!this.trapSession || this.trapSession.id !== trap.id) {
        const isNew = !this.trapSession;
        this.trapSession = { id: trap.id, startedAt: now, ringPlaced: 0, lastRingAt: 0 };
        this.state.flags.breakingTrap = canAutoBreak;
        this.lastTrapSwingAt = 0;
        if (isNew) {
          if (canAutoBreak) {
            this.notify(
              lethalSpike ? "warning" : "info",
              "Auto Break",
              lethalSpike ? "Breaking enemy spike first, then trap!" : "Breaking enemy trap...",
              1600
            );
          } else if (!settings.combat.legitMode) {
            this.notify("warning", "Trapped", "Auto Break Trap is OFF \u2014 enable it in Combat.", 2600);
          }
        }
      }
      if (!canAutoBreak) return;
      const session = this.trapSession;
      if (settings.combat.antiTrapRing && !lethalSpike && enemy && nearDist < 220 && !this.state.flags.antiTrapRingCooldown && session.ringPlaced < _CombatEngine.TRAP_RING_MAX && now - session.startedAt >= 100 && (session.lastRingAt === 0 || now - session.lastRingAt >= 480) && this.state.player.health >= 40) {
        let alreadyCovered = false;
        for (const ent of this.state.entities.values()) {
          if (ent.type !== RawEntityType.TRAP || !isAlly(this.state, ent)) continue;
          if (origin.distanceTo(ent) > 135) continue;
          const diff = Math.abs(Math.atan2(Math.sin(origin.angleTo(ent) - nearAngle), Math.cos(origin.angleTo(ent) - nearAngle)));
          if (diff < 0.7) {
            alreadyCovered = true;
            break;
          }
        }
        session.lastRingAt = now;
        if (!alreadyCovered) {
          const trapAngle = origin.angleTo(trap);
          const flankCandidates = [
            trapAngle - Math.PI / 2,
            trapAngle + Math.PI / 2,
            trapAngle + Math.PI
          ];
          const angle = this.findFreePlacementAngle(origin, nearAngle, 1.35) ?? flankCandidates.find((a) => this.isPlacementFree(origin, a)) ?? null;
          if (angle !== null) {
            session.ringPlaced++;
            this.state.flags.antiTrapRingCooldown = true;
            this.lockAction(85);
            this.protocol.place(ItemType.TRAP, angle);
            this.holdingAttack = false;
            setTimeout(() => {
              this.state.flags.antiTrapRingCooldown = false;
            }, 480);
            return;
          } else if (nearDist <= 165) {
            const spikeAngle = this.findFreePlacementAngle(origin, nearAngle, Math.PI);
            if (spikeAngle !== null) {
              session.ringPlaced++;
              this.state.flags.antiTrapRingCooldown = true;
              this.lockAction(85);
              this.protocol.place(ItemType.SPIKE, spikeAngle);
              this.holdingAttack = false;
              setTimeout(() => {
                this.state.flags.antiTrapRingCooldown = false;
              }, 480);
              return;
            }
            session.ringPlaced = _CombatEngine.TRAP_RING_MAX;
          } else {
            session.ringPlaced = _CombatEngine.TRAP_RING_MAX;
          }
        }
      }
      const breakSlot = this.getBreakSlot();
      const breakId = breakSlot === ItemType.SECONDARY ? this.state.itemBar.secondary : this.state.itemBar.primary;
      if (this.state.keysDown.lmb || this.state.flags.fastBreaking) {
        if (this.state.player.weapon !== breakId) {
          this.protocol.selectSlot(breakSlot, true);
        }
        this.holdingAttack = false;
        return;
      }
      const target = settings.combat.autoBreakSpike && lethalSpike ? lethalSpike : trap;
      const breakAngle = origin.angleTo(target);
      const needsWeapon = this.state.player.weapon !== breakId;
      if (now - this.lastTrapSwingAt >= _CombatEngine.TRAP_SWING_MS || !this.holdingAttack || needsWeapon) {
        const needsForce = !this.holdingAttack || needsWeapon;
        this.lastTrapSwingAt = now;
        if (needsForce) {
          this.protocol.selectSlot(breakSlot, true);
        }
        this.protocol.attack(breakAngle);
        this.holdingAttack = true;
      } else {
        this.protocol.sendAngle(breakAngle);
      }
    }
    /** True while the trap-escape routine owns the weapon. */
    isTrapped() {
      return this.trapSession !== null;
    }
    tick() {
      if (!this.state.player.alive) {
        this.trapSession = null;
        this.spikeTargetId = null;
        this.holdingAttack = false;
        this.healLoopActive = false;
        this.lastTickHp = 100;
        this.shameEstimate = 0;
        this.lastRecordedDmgAt = 0;
        this.recentDamageTimes.length = 0;
        this.activeAutoHatSource = "none";
        return;
      }
      const now = performance.now();
      const settings = this.getSettings();
      const enemy = this.state.nearestEnemy;
      const origin = new Vec2(this.state.player.x, this.state.player.y);
      const nearDist = enemy ? origin.distanceTo(enemy) : Infinity;
      const nearAngle = enemy ? origin.angleTo(enemy) : this.state.mouse.angle;
      const hp = this.state.player.health;
      const isLegit = settings.combat.legitMode;
      const enemyTrap = this.detectTrap(origin);
      const lethalSpike = enemyTrap ? this.detectLethalSpike(origin, now) : null;
      const canAutoBreak = !isLegit && settings.combat.autoBreakTrap;
      if (!enemyTrap && this.trapSession) {
        this.endTrapSession();
      }
      this.evaluateAutoHat(now, settings, enemy, nearDist, hp, Boolean(enemyTrap) && canAutoBreak);
      const bigHit = this.lastTickHp - hp >= 30;
      this.lastTickHp = hp;
      let antiSyncFired = false;
      const isCrystal = this.state.player.hat === Hats.CRYSTAL;
      if (!isLegit && settings.combat.antiSync && enemy && nearDist <= 185 && (hp <= 65 || hp <= 50 && isCrystal) && !this.state.flags.antiSyncCooldown) {
        antiSyncFired = true;
        this.state.flags.antiSyncCooldown = true;
        const finisherWindow = settings.combat.naginataSync && enemy.health <= 65 && hp >= 55;
        const hatBusy = now < this.manualHatLockUntil || this.activeAutoHatSource === "scuba" || this.activeAutoHatSource === "immunity";
        if (!isCrystal && !finisherWindow && !hatBusy && this.protocol.hatReady() && !this.isTrapped()) {
          this.protocol.equipHat(Hats.CRYSTAL, true, false);
          this.activeAutoHatSource = "sync";
        }
        const isLoveyRaw = settings.combat.healMode === "lovey" || !settings.combat.antiClownHeal;
        if (isLoveyRaw && hp <= 50) {
          this.protocol.place(ItemType.FOOD, this.state.mouse.angle);
          this.protocol.place(ItemType.FOOD, this.state.mouse.angle);
        } else {
          setTimeout(() => {
            if (!this.state.player.alive || this.state.player.health > 88) return;
            this.performSafeHeal();
            if (hp <= 50 && this.state.player.alive && this.state.player.health <= 75) {
              setTimeout(() => {
                if (this.state.player.alive && this.state.player.health <= 80) {
                  this.performSafeHeal();
                }
              }, isLoveyRaw ? 25 : 95);
            }
          }, isLoveyRaw ? 0 : Math.floor(20 + Math.random() * 20));
        }
        this.startHealLoop();
        this.notify("warning", "Anti-Sync", "Blocked insta-kill burst!", 1600);
        setTimeout(() => {
          this.state.flags.antiSyncCooldown = false;
        }, 420);
      }
      if (!antiSyncFired && bigHit && !isLegit && settings.combat.autoHeal && (settings.combat.healMode || "hybrid") !== "safe") {
        const waitMs = settings.combat.healMode === "lovey" && !settings.combat.antiClownHeal ? this.getLoveyHealDelay(hp) : Math.max(_CombatEngine.TICK_SHAME_MS + 5, this.getLoveyHealDelay(hp));
        setTimeout(() => {
          if (this.state.player.alive && this.state.player.health <= 95) {
            this.performSafeHeal();
          }
        }, waitMs);
      }
      if (isLegit) {
        if (settings.combat.legitAutoHeal && hp <= 65) {
          this.startHealLoop();
        }
      } else if (settings.combat.autoHeal && hp <= 95) {
        this.startHealLoop();
      } else if (hp >= 100) {
        this.state.flags.healthWarned = false;
      } else if (hp < 100 && !settings.combat.autoHeal && !this.state.flags.healthWarned) {
        this.state.flags.healthWarned = true;
        this.notify("warning", "Auto Heal Off", "Auto Heal is currently disabled.", 3200);
      }
      if (enemyTrap) {
        this.runTrapEscape(now, settings, enemyTrap, lethalSpike, enemy, nearDist, nearAngle, canAutoBreak, origin);
        return;
      }
      if (antiSyncFired || isLegit) return;
      if (this.isActionLocked(now)) return;
      if (settings.combat.antiFireball && !this.state.flags.antiFireballCooldown) {
        for (const ent of this.state.entities.values()) {
          if (ent.type === RawEntityType.FIREBALL && origin.distanceTo(ent) < 170) {
            const angle = this.findFreePlacementAngle(origin, origin.angleTo(ent), 0.8);
            if (angle === null) break;
            this.state.flags.antiFireballCooldown = true;
            this.lockAction(120);
            this.protocol.place(ItemType.PLATFORM, angle);
            setTimeout(() => {
              this.state.flags.antiFireballCooldown = false;
            }, 420);
            return;
          }
        }
      }
      if (settings.combat.antiBoost && enemy && nearDist <= 340 && nearDist >= 75 && !this.state.flags.antiBoostCooldown) {
        const toMeX = (origin.x - enemy.x) / nearDist;
        const toMeY = (origin.y - enemy.y) / nearDist;
        const closingSpeed = (enemy.vx || 0) * toMeX + (enemy.vy || 0) * toMeY;
        const isBoostRushing = closingSpeed >= 12 || enemy.hat === Hats.BOOST && nearDist <= 240;
        if (isBoostRushing) {
          const pred = predictTargetPosition(this.state.player, enemy, 24);
          const interceptAngle = origin.angleTo(pred);
          const freeAngle = this.findFreePlacementAngle(origin, interceptAngle, 0.85);
          if (freeAngle !== null) {
            this.state.flags.antiBoostCooldown = true;
            this.lockAction(130);
            this.protocol.place(ItemType.TRAP, freeAngle);
            setTimeout(() => {
              this.state.flags.antiBoostCooldown = false;
            }, 520);
            return;
          }
        }
      }
      if (!isLegit && settings.combat.aimbot && enemy && nearDist <= 800 && !this.isTrapped() && !this.state.flags.fastBreaking) {
        const aim = computeAimAngle(this.state, settings, enemy, 28);
        const wire = this.protocol.getLastSentAngle();
        const diff = Number.isFinite(wire) ? Math.abs(Math.atan2(Math.sin(aim - wire), Math.cos(aim - wire))) : Infinity;
        if (diff > 0.035 || now - this.lastAimSentAt > 400) {
          this.lastAimSentAt = now;
          this.protocol.sendAngle(aim);
        }
      }
      if (this.isUserBusy()) return;
      if (settings.combat.naginataSync && enemy && hp >= 55 && enemy.health <= 65 && nearDist <= 165 && !this.state.flags.hitSyncCooldown) {
        this.state.flags.hitSyncCooldown = true;
        this.lockAction(180);
        this.protocol.selectSlot(ItemType.PRIMARY, true);
        if (this.protocol.hatReady() && !this.isBullspamming() && this.state.player.hat !== Hats.BERSERKER) {
          this.protocol.equipHat(Hats.BERSERKER, true, false);
          this.activeAutoHatSource = "sync";
        }
        this.protocol.hit(nearAngle);
        this.protocol.resumeHeldAttack();
        setTimeout(() => {
          this.state.flags.hitSyncCooldown = false;
        }, 750);
        return;
      }
      if (settings.combat.musketSync && hasSecondaryWeapon(this.state) && enemy && hp >= 55 && enemy.health <= (settings.combat.doubleMusketSync ? 70 : 49) && nearDist <= 950 && !this.state.flags.shotSyncCooldown) {
        this.state.flags.shotSyncCooldown = true;
        this.lockAction(160);
        const aimDir = computeAimAngle(this.state, settings, enemy, 28);
        this.protocol.selectSlot(ItemType.SECONDARY, true);
        this.protocol.hit(aimDir);
        this.protocol.restoreWeapon(true);
        this.protocol.resumeHeldAttack();
        setTimeout(() => {
          this.state.flags.shotSyncCooldown = false;
        }, 1400);
        return;
      }
      if (settings.combat.autoPlacer && enemy && hp >= 60 && nearDist <= 210 && !this.state.flags.autoPlacerCooldown) {
        const enemyInMyTrap = isEnemyInAllyTrap(this.state, enemy);
        const style = settings.combat.autoPlaceStyle || "dsync_plus";
        if (style === "lovey_flank") {
          const offsets = enemyInMyTrap ? [1.5, -1.5, 0] : [0.45, -0.45, 0];
          const freeOff = offsets.find((o) => this.isPlacementFree(origin, nearAngle + o));
          if (freeOff !== void 0) {
            this.state.flags.autoPlacerCooldown = true;
            this.lockAction(120);
            if (enemyInMyTrap && this.protocol.hatReady() && !this.isBullspamming() && this.state.player.hat !== Hats.BERSERKER) {
              this.protocol.equipHat(Hats.BERSERKER, true, false);
              this.activeAutoHatSource = "sync";
            }
            this.protocol.place(enemyInMyTrap ? ItemType.SPIKE : ItemType.TRAP, nearAngle + freeOff);
            setTimeout(() => {
              this.state.flags.autoPlacerCooldown = false;
            }, Math.max(90, 1e3 / settings.combat.placementCps));
            return;
          }
        } else if (enemyInMyTrap) {
          const angles = this.findFreePlacementAngles(origin, nearAngle, 3, 1.4, 0.45);
          if (angles.length > 0) {
            this.state.flags.autoPlacerCooldown = true;
            this.lockAction(150);
            if (this.protocol.hatReady() && !this.isBullspamming() && this.state.player.hat !== Hats.BERSERKER) {
              this.protocol.equipHat(Hats.BERSERKER, true, false);
              this.activeAutoHatSource = "sync";
            }
            angles.forEach((a, idx) => {
              if (idx === 0) {
                this.protocol.place(ItemType.SPIKE, a);
              } else {
                setTimeout(() => {
                  if (this.state.player.alive && !this.isTrapped()) {
                    this.protocol.place(ItemType.SPIKE, a);
                  }
                }, idx * 28);
              }
            });
            setTimeout(() => {
              this.state.flags.autoPlacerCooldown = false;
            }, Math.max(120, 1e3 / settings.combat.placementCps));
            return;
          }
        } else {
          const pred = predictTargetPosition(this.state.player, enemy, 24);
          const angles = this.findFreePlacementAngles(origin, origin.angleTo(pred), 2, 0.95, 0.5);
          if (angles.length > 0) {
            this.state.flags.autoPlacerCooldown = true;
            this.lockAction(130);
            this.protocol.place(ItemType.TRAP, angles[0]);
            if (angles[1] !== void 0 && settings.combat.placementMode !== "standard") {
              setTimeout(() => {
                if (this.state.player.alive && !this.isTrapped()) {
                  this.protocol.place(ItemType.TRAP, angles[1]);
                }
              }, 30);
            }
            setTimeout(() => {
              this.state.flags.autoPlacerCooldown = false;
            }, Math.max(90, 1e3 / settings.combat.placementCps));
            return;
          }
        }
      }
      if (settings.combat.autoTurret && enemy && hp >= 70 && nearDist <= 300 && !this.state.flags.autoTurretCooldown) {
        const pred = predictTargetPosition(this.state.player, enemy, 26);
        const angle = this.findFreePlacementAngle(origin, origin.angleTo(pred), 0.9);
        if (angle !== null) {
          this.state.flags.autoTurretCooldown = true;
          this.lockAction(150);
          this.protocol.place(ItemType.TURRET, angle);
          setTimeout(() => {
            this.state.flags.autoTurretCooldown = false;
          }, 1800);
          return;
        }
      }
      const isSafe = nearDist >= 360 && hp >= 85;
      if (isSafe && settings.combat.autoMill && !this.state.flags.autoMillCooldown) {
        if (this.state.flags.lastMoveX < 0 || this.state.flags.lastMoveY < 0) {
          this.state.flags.lastMoveX = this.state.player.x;
          this.state.flags.lastMoveY = this.state.player.y;
        } else {
          const moved = Math.hypot(
            this.state.player.x - this.state.flags.lastMoveX,
            this.state.player.y - this.state.flags.lastMoveY
          );
          if (moved > 95) {
            const backAngle = Math.atan2(
              this.state.flags.lastMoveY - this.state.player.y,
              this.state.flags.lastMoveX - this.state.player.x
            );
            const freeAngle = this.findFreePlacementAngle(origin, backAngle, 0.9);
            this.state.flags.lastMoveX = this.state.player.x;
            this.state.flags.lastMoveY = this.state.player.y;
            if (freeAngle !== null) {
              this.state.flags.autoMillCooldown = true;
              this.lockAction(140);
              this.protocol.place(ItemType.WINDMILL, freeAngle);
              setTimeout(() => {
                this.state.flags.autoMillCooldown = false;
              }, 450);
              return;
            }
          }
        }
      }
      if (isSafe && settings.combat.autoBreakMyObj && nearDist >= 480) {
        for (const ent of this.state.entities.values()) {
          if (!isAlly(this.state, ent)) continue;
          const isTrapOrSpike = ent.type === RawEntityType.TRAP || ent.type === RawEntityType.SPIKE || ent.type === RawEntityType.HARD_SPIKE || ent.type === RawEntityType.WOOD_SPIKE;
          if (isTrapOrSpike && origin.distanceTo(ent) <= 150) {
            if (ent.type === RawEntityType.TRAP && enemy && Math.hypot(enemy.x - ent.x, enemy.y - ent.y) < 220) {
              continue;
            }
            this.lockAction(200);
            this.protocol.selectSlot(this.getBreakSlot(), true);
            this.protocol.hit(origin.angleTo(ent));
            this.protocol.restoreWeapon(true);
            this.protocol.resumeHeldAttack();
            return;
          }
        }
      }
      if (settings.misc.autoChat && !this.state.flags.autoChatCooldown) {
        const msgs = settings.misc.autoChatMessages.filter((m) => m && m.trim().length > 0);
        if (msgs.length > 0) {
          this.state.flags.autoChatCooldown = true;
          this.protocol.chat(msgs[this.state.flags.autoChatIndex % msgs.length]);
          this.state.flags.autoChatIndex++;
          setTimeout(() => {
            this.state.flags.autoChatCooldown = false;
          }, 2400);
        }
      }
    }
    executeSpikeInsta() {
      const settings = this.getSettings();
      if (settings.combat.legitMode || !this.state.player.alive || this.isTrapped()) return;
      this.lockAction(220);
      this.notifyManualHatEquip(600);
      const dir = computeAimAngle(this.state, settings, this.state.nearestEnemy, 35);
      if (this.state.player.hat !== Hats.BERSERKER) {
        this.protocol.equipHat(Hats.BERSERKER, true, false);
        this.activeAutoHatSource = "sync";
      }
      this.protocol.selectSlot(ItemType.PRIMARY, true);
      this.protocol.hit(dir);
      setTimeout(() => {
        this.protocol.place(ItemType.SPIKE, dir);
      }, 55);
    }
    executeSpikeCircle() {
      const settings = this.getSettings();
      if (settings.combat.legitMode || !this.state.player.alive || this.isTrapped()) return;
      this.lockAction(220);
      const base = this.state.nearestEnemy ? Math.atan2(this.state.nearestEnemy.y - this.state.player.y, this.state.nearestEnemy.x - this.state.player.x) : this.state.mouse.angle;
      const offsets = [0, Math.PI / 2, Math.PI, Math.PI * 3 / 2];
      const origin = new Vec2(this.state.player.x, this.state.player.y);
      const valid = offsets.filter((off) => this.isPlacementFree(origin, base + off));
      valid.forEach((off, idx) => {
        setTimeout(() => {
          this.protocol.place(ItemType.SPIKE, base + off);
        }, idx * 32);
      });
    }
    /**
     * Bullspam / Hitspam (Space or LMB hold): fast weapon hit-spam with ZERO Berserker/hat swapping
     * so your 1.5s hat cooldown is never wasted. Yields automatically while trapped or fast-breaking.
     */
    startBullspam() {
      const settings = this.getSettings();
      if (!settings.combat.bullspam || settings.combat.legitMode || !this.state.player.alive) return;
      if (this.activeMacros.has("bullspam")) return;
      const swing = () => {
        const s = this.getSettings();
        if (!s.combat.bullspam || s.combat.legitMode || !this.state.player.alive) {
          this.stopBullspam();
          return;
        }
        if (this.isTrapped() || this.state.flags.fastBreaking) return;
        const enemy = this.state.nearestEnemy;
        const dist = enemy ? Math.hypot(enemy.x - this.state.player.x, enemy.y - this.state.player.y) : Infinity;
        const dir = enemy && dist <= 220 ? computeAimAngle(this.state, s, enemy, 35) : this.state.mouse.angle;
        this.protocol.selectSlot(ItemType.PRIMARY, false);
        this.protocol.hit(dir);
      };
      swing();
      const timer = setInterval(() => {
        if (!this.activeMacros.has("bullspam")) return;
        swing();
      }, 80);
      this.activeMacros.set("bullspam", timer);
    }
    stopBullspam() {
      if (!this.activeMacros.has("bullspam")) return;
      this.stopMacro("bullspam");
      this.protocol.stopAttack();
      if (this.state.player.alive && !this.isTrapped() && !this.state.flags.fastBreaking) {
        this.protocol.restoreWeapon(false);
      }
    }
    startMacro(id, action, getIntervalMs) {
      if (this.activeMacros.has(id)) return;
      const runIfAllowed = () => {
        if (this.isTrapped() && id !== "heal" && this.getSettings().combat.autoBreakTrap && !this.getSettings().combat.legitMode) {
          return;
        }
        action();
      };
      runIfAllowed();
      const timer = setInterval(() => {
        if (!this.activeMacros.has(id)) return;
        runIfAllowed();
      }, Math.max(16, getIntervalMs()));
      this.activeMacros.set(id, timer);
    }
    stopMacro(id) {
      const timer = this.activeMacros.get(id);
      if (timer !== void 0) {
        clearInterval(timer);
        this.activeMacros.delete(id);
      }
    }
    stopAllMacros() {
      if (this.activeMacros.has("bullspam")) this.stopBullspam();
      for (const [id, timer] of this.activeMacros.entries()) {
        clearInterval(timer);
        this.activeMacros.delete(id);
      }
    }
    getPlacementInterval() {
      const cps = Math.max(1, Math.min(60, Number(this.getSettings().combat.placementCps) || 25));
      return Math.round(1e3 / cps);
    }
  };

  // src/multibox.ts
  var MultiboxManager = class {
    tabId;
    channel = null;
    channelName = "";
    heartbeatTimer = null;
    peers = /* @__PURE__ */ new Map();
    state;
    getSettings;
    protocol;
    notify;
    constructor(opts) {
      this.tabId = `tab_${Math.random().toString(36).slice(2, 8)}`;
      this.state = opts.state;
      this.getSettings = opts.getSettings;
      this.protocol = opts.protocol;
      this.notify = opts.notify;
    }
    syncChannel() {
      const mb = this.getSettings().multibox;
      if (!mb.enabled) {
        this.disconnect();
        return;
      }
      const desired = `thalor-sploop-mb:${(mb.channel || "default").trim()}`;
      if (this.channel && this.channelName === desired) return;
      this.disconnect();
      if (typeof BroadcastChannel === "undefined") return;
      this.channelName = desired;
      this.channel = new BroadcastChannel(desired);
      this.channel.onmessage = (ev) => {
        this.handleMessage(ev.data);
      };
      this.heartbeatTimer = setInterval(() => {
        this.prunePeers();
        if (!this.getSettings().multibox.enabled) return;
        this.post({
          type: "heartbeat",
          senderId: this.tabId,
          role: this.getSettings().multibox.role,
          x: this.state.player.x,
          y: this.state.player.y,
          ts: Date.now()
        });
      }, 1e3);
    }
    disconnect() {
      if (this.heartbeatTimer) {
        clearInterval(this.heartbeatTimer);
        this.heartbeatTimer = null;
      }
      if (this.channel) {
        this.channel.close();
        this.channel = null;
      }
      this.channelName = "";
      this.peers.clear();
    }
    post(msg) {
      try {
        this.channel?.postMessage(msg);
      } catch {
      }
    }
    prunePeers() {
      const cutoff = Date.now() - 3500;
      for (const [id, peer] of this.peers.entries()) {
        if (peer.lastSeen < cutoff) this.peers.delete(id);
      }
    }
    getPeers() {
      this.prunePeers();
      return Array.from(this.peers.values());
    }
    getMasterPeer() {
      for (const p of this.getPeers()) {
        if (p.role === "master") return p;
      }
      return null;
    }
    isMasterActive() {
      const mb = this.getSettings().multibox;
      return mb.enabled && mb.role === "master" && this.channel !== null;
    }
    broadcastMove(mask) {
      if (!this.isMasterActive() || !this.getSettings().multibox.syncMove) return;
      this.post({ type: "move", senderId: this.tabId, mask });
    }
    broadcastAim(angle) {
      if (!this.isMasterActive() || !this.getSettings().multibox.syncAttack) return;
      this.post({ type: "aim", senderId: this.tabId, angle });
    }
    broadcastAttack(angle, active) {
      if (!this.isMasterActive() || !this.getSettings().multibox.syncAttack) return;
      this.post({ type: "attack", senderId: this.tabId, angle, active });
    }
    broadcastPlace(itemType, angle) {
      if (!this.isMasterActive() || !this.getSettings().multibox.syncPlace) return;
      this.post({ type: "place", senderId: this.tabId, itemType, angle });
    }
    broadcastHat(hatId) {
      if (!this.isMasterActive() || !this.getSettings().multibox.syncHats) return;
      this.post({ type: "hat", senderId: this.tabId, hatId });
    }
    broadcastChat(text) {
      if (!this.isMasterActive() || !this.getSettings().multibox.syncChat) return;
      this.post({ type: "chat", senderId: this.tabId, text });
    }
    sendTestPing() {
      this.syncChannel();
      if (!this.channel) {
        this.notify("warning", "Multibox (BETA)", "Enable Multibox first to test sync.", 2200);
        return;
      }
      this.post({ type: "ping", senderId: this.tabId, ts: Date.now() });
      this.notify("info", "Multibox Ping", `Sent sync ping on "${this.getSettings().multibox.channel}" (${this.getPeers().length} peers).`, 2500);
    }
    tickSlaveFollow() {
      const mb = this.getSettings().multibox;
      if (!mb.enabled || mb.role !== "slave" || !mb.followMaster || !this.state.player.alive) return;
      const master = this.getMasterPeer();
      if (!master) return;
      const dx = master.x - this.state.player.x;
      const dy = master.y - this.state.player.y;
      const dist = Math.hypot(dx, dy);
      if (dist > mb.followDistance) {
        this.protocol.moveAngle(Math.atan2(dy, dx));
      } else {
        this.protocol.moveMask(0);
      }
    }
    // Exposed for unit testing
    handleMessage(msg) {
      if (!msg || msg.senderId === this.tabId) return;
      const mb = this.getSettings().multibox;
      if (!mb.enabled) return;
      if (msg.type === "heartbeat") {
        this.peers.set(msg.senderId, {
          id: msg.senderId,
          role: msg.role,
          x: msg.x,
          y: msg.y,
          lastSeen: Date.now()
        });
        return;
      }
      if (msg.type === "ping") {
        this.notify("info", "Multibox Sync", `Received sync ping from ${msg.senderId}.`, 2e3);
        return;
      }
      if (mb.role !== "slave" || !this.state.player.alive) return;
      switch (msg.type) {
        case "move":
          if (mb.syncMove && !mb.followMaster) {
            this.protocol.moveMask(msg.mask);
          }
          break;
        case "aim":
          if (mb.syncAttack) {
            this.protocol.sendAngle(msg.angle);
          }
          break;
        case "attack":
          if (mb.syncAttack) {
            if (msg.active) this.protocol.attack(msg.angle);
            else this.protocol.stopAttack();
          }
          break;
        case "place":
          if (mb.syncPlace) {
            this.protocol.place(msg.itemType, msg.angle);
          }
          break;
        case "hat":
          if (mb.syncHats) {
            this.protocol.equipHat(msg.hatId, true);
          }
          break;
        case "chat":
          if (mb.syncChat) {
            this.protocol.chat(msg.text);
          }
          break;
      }
    }
  };

  // src/overlay.ts
  var SPIKE_IMAGE_PATTERNS = ["hard_spike.png", "spike.png", "wood_spike.png"];
  function installSpinningSpikesHook(getSettings) {
    if (typeof CanvasRenderingContext2D === "undefined") return;
    const NativeDrawImage = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function(img, ...args) {
      const settings = getSettings();
      if (settings.visuals.spinningSpikes && this.canvas && this.canvas.id === "game-canvas" && img instanceof HTMLImageElement && img.src && SPIKE_IMAGE_PATTERNS.some((p) => img.src.includes(p))) {
        let x = 0;
        let y = 0;
        let w = 0;
        let h = 0;
        if (args.length === 2) {
          [x, y] = args;
          w = img.width;
          h = img.height;
        } else if (args.length === 4) {
          [x, y, w, h] = args;
        } else if (args.length === 8) {
          [, , , , x, y, w, h] = args;
        } else {
          return NativeDrawImage.apply(this, [img, ...args]);
        }
        const speed = Number(settings.visuals.spikeSpinSpeed) || 2;
        const rot = performance.now() / 1e3 * speed % (Math.PI * 2);
        this.save();
        this.translate(x + w / 2, y + h / 2);
        this.rotate(rot);
        NativeDrawImage.call(
          this,
          img,
          -w / 2,
          -h / 2,
          w,
          h
        );
        this.restore();
        return;
      }
      return NativeDrawImage.apply(this, [img, ...args]);
    };
  }
  var ThalorOverlay = class {
    canvas = null;
    ctx = null;
    snowflakes = [];
    renderer = null;
    gameCanvasCache = null;
    wasAliveLastFrame = false;
    frameCounter = 0;
    state;
    getSettings;
    constructor(state, getSettings) {
      this.state = state;
      this.getSettings = getSettings;
    }
    mount() {
      if (typeof document === "undefined") return;
      this.canvas = document.createElement("canvas");
      this.canvas.id = "thalor-overlay-canvas";
      this.canvas.style.cssText = "position:fixed;top:0;left:0;width:100vw;height:100vh;pointer-events:none;z-index:2;";
      document.body.appendChild(this.canvas);
      this.ctx = this.canvas.getContext("2d");
      if (this.ctx) {
        this.renderer = new OverlayRenderer(this.ctx);
      }
      const resize = () => {
        if (!this.canvas) return;
        this.canvas.width = window.innerWidth;
        this.canvas.height = window.innerHeight;
      };
      resize();
      window.addEventListener("resize", resize);
    }
    render() {
      if (!this.ctx || !this.canvas || !this.renderer) return;
      const settings = this.getSettings();
      this.frameCounter++;
      if (settings.visuals.performanceMode && (this.frameCounter & 1) === 1 && this.state.player.alive) {
        return;
      }
      if (!this.gameCanvasCache || !this.gameCanvasCache.isConnected) {
        this.gameCanvasCache = document.getElementById("game-canvas");
      }
      const gameCanvas = this.gameCanvasCache;
      if (gameCanvas) {
        if (settings.visuals.smoothZoom) {
          const diff = this.state.zoom.target - this.state.zoom.current;
          if (Math.abs(diff) > 1e-3) {
            this.state.zoom.current += diff * 0.16;
            const z = this.state.zoom.current;
            gameCanvas.style.transform = Math.abs(z - 1) > 5e-3 ? `scale(${z.toFixed(3)})` : "";
            gameCanvas.style.transformOrigin = "center center";
          }
        } else if (gameCanvas.style.transform) {
          this.state.zoom.current = 1;
          this.state.zoom.target = 1;
          gameCanvas.style.transform = "";
        }
      }
      if (!this.state.player.alive) {
        if (this.wasAliveLastFrame) {
          this.renderer.clear();
          this.wasAliveLastFrame = false;
        }
        return;
      }
      this.wasAliveLastFrame = true;
      const w = this.canvas.width;
      const h = this.canvas.height;
      this.renderer.clear();
      const cx = w / 2;
      const cy = h / 2;
      this.state.hslHue = (this.state.hslHue + 1.5) % 360;
      const rainbowColor = `hsl(${this.state.hslHue}, 90%, 62%)`;
      const theme = THEMES[settings.visuals.theme] || THEMES.violet;
      if (settings.visuals.damageVignette && this.state.player.alive) {
        const hitAlpha = performance.now() < this.state.flags.damageFlashUntil ? 0.36 * ((this.state.flags.damageFlashUntil - performance.now()) / 260) : 0;
        const lowHpAlpha = this.state.player.health < 60 ? 0.32 * (1 - Math.max(0, this.state.player.health) / 60) : 0;
        const alpha = Math.max(hitAlpha, lowHpAlpha);
        if (alpha > 0.01) {
          const grad = this.ctx.createRadialGradient(cx, cy, Math.min(w, h) * 0.35, cx, cy, Math.max(w, h) * 0.72);
          grad.addColorStop(0, "rgba(239, 68, 68, 0)");
          grad.addColorStop(1, `rgba(239, 68, 68, ${alpha.toFixed(3)})`);
          this.ctx.fillStyle = grad;
          this.ctx.fillRect(0, 0, w, h);
        }
      }
      if (settings.visuals.killEffect && performance.now() < this.state.flags.killFlashUntil) {
        const rem = (this.state.flags.killFlashUntil - performance.now()) / 1800;
        const grad = this.ctx.createRadialGradient(cx, cy, Math.min(w, h) * 0.32, cx, cy, Math.max(w, h) * 0.72);
        grad.addColorStop(0, "rgba(226, 165, 214, 0)");
        grad.addColorStop(1, `rgba(226, 165, 214, ${(0.42 * rem).toFixed(3)})`);
        this.ctx.fillStyle = grad;
        this.ctx.fillRect(0, 0, w, h);
      }
      if (settings.visuals.winterSnow && !settings.visuals.performanceMode) {
        if (this.snowflakes.length === 0) {
          for (let i = 0; i < 45; i++) {
            this.snowflakes.push({
              x: Math.random() * w,
              y: Math.random() * h,
              r: 1.5 + Math.random() * 2.5,
              vy: 0.9 + Math.random() * 1.6,
              vx: (Math.random() - 0.5) * 0.7
            });
          }
        }
        this.ctx.save();
        this.ctx.fillStyle = "rgba(224, 242, 254, 0.75)";
        for (const f of this.snowflakes) {
          f.y += f.vy;
          f.x += f.vx;
          if (f.y > h) {
            f.y = -4;
            f.x = Math.random() * w;
          }
          if (f.x < 0) f.x = w;
          else if (f.x > w) f.x = 0;
          this.ctx.beginPath();
          this.ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
          this.ctx.fill();
        }
        this.ctx.restore();
      }
      if (this.state.flags.breakingTrap && this.state.player.alive) {
        this.ctx.save();
        this.ctx.font = "700 12px system-ui, -apple-system, sans-serif";
        const label = "BREAKING TRAP";
        const tw = this.ctx.measureText(label).width;
        const bx = cx - tw / 2 - 12;
        const by = cy - 92;
        this.ctx.fillStyle = "rgba(15, 23, 42, 0.82)";
        this.ctx.strokeStyle = "rgba(245, 158, 11, 0.9)";
        this.ctx.lineWidth = 1.5;
        this.ctx.beginPath();
        this.ctx.roundRect(bx, by, tw + 24, 24, 12);
        this.ctx.fill();
        this.ctx.stroke();
        this.ctx.fillStyle = "#fbbf24";
        this.ctx.textAlign = "center";
        this.ctx.textBaseline = "middle";
        this.ctx.fillText(label, cx, by + 12.5);
        this.ctx.restore();
      }
      if (settings.debug.showRangeRings) {
        this.renderer.drawRangeRing(cx, cy, 65, "rgba(245, 158, 11, 0.7)");
        this.renderer.drawRangeRing(cx, cy, 165, "rgba(239, 68, 68, 0.65)");
        this.renderer.drawRangeRing(cx, cy, 200, "rgba(139, 92, 246, 0.55)");
      }
      if (!settings.visuals.performanceMode && !settings.combat.legitMode) {
        for (const ent of this.state.entities.values()) {
          if (ent.type !== RawEntityType.TRAP) continue;
          const dx = ent.x - this.state.player.x;
          const dy = ent.y - this.state.player.y;
          const dist = Math.hypot(dx, dy);
          if (dist > 360) continue;
          const tx = cx + dx;
          const ty = cy + dy;
          if (isAlly(this.state, ent)) {
            const hasVictim = this.state.enemiesList.some((e) => Math.hypot(e.x - ent.x, e.y - ent.y) < 62);
            if (hasVictim) {
              this.renderer.drawCircle(tx, ty, 36, { color: "#4ade80", lineWidth: 2.5 });
            }
          } else if (dist <= 220) {
            this.renderer.drawCircle(tx, ty, 34, { color: "#f59e0b", lineWidth: 2, dash: [5, 4] });
          }
        }
      }
      if (this.state.enemiesList.length > 0) {
        const tracerColor = settings.visuals.rainbowTracers ? rainbowColor : settings.visuals.enemyColor;
        for (const enemy of this.state.enemiesList) {
          const dx = enemy.x - this.state.player.x;
          const dy = enemy.y - this.state.player.y;
          const sx = cx + dx;
          const sy = cy + dy;
          if (settings.visuals.enemyTracers) {
            this.renderer.drawTracer(cx, cy, sx, sy, tracerColor, 2);
            if (settings.visuals.tracerInfo) {
              const dist = Math.round(Math.hypot(dx, dy));
              const hp = Math.round(enemy.health || 0);
              this.renderer.drawLabel(cx + dx * 0.5, cy + dy * 0.5, `${dist}px | ${hp}HP`, {
                color: tracerColor,
                font: "700 11px Inter, system-ui, sans-serif"
              });
            }
          }
          if (settings.debug.showHitboxes) {
            this.renderer.drawHitbox(sx, sy, 32, "#ffd166");
            this.renderer.drawHealthBar(sx, sy - 46, 54, 6, enemy.health, 100, "#4ade80");
          }
          if (settings.debug.showVelocityVectors) {
            this.renderer.drawLine(sx, sy, sx + enemy.vx * 12, sy + enemy.vy * 12, {
              color: "#38bdf8",
              lineWidth: 2
            });
          }
          if (settings.debug.showEntityLabels) {
            this.renderer.drawLabel(
              sx,
              sy + 48,
              `#${enemy.id} v(${enemy.vx.toFixed(1)},${enemy.vy.toFixed(1)})`,
              { color: "#e5e7eb", font: "600 10.5px monospace" }
            );
          }
        }
      }
      if (settings.visuals.leadIndicator && this.state.nearestEnemy) {
        const pred = predictTargetPosition(this.state.player, this.state.nearestEnemy, 28);
        const px = cx + (pred.x - this.state.player.x);
        const py = cy + (pred.y - this.state.player.y);
        this.renderer.drawCircle(px, py, 6, { color: theme.hi, lineWidth: 2 });
        this.renderer.drawCircle(px, py, 2.5, { color: theme.accent, fill: theme.accent, lineWidth: 1 });
      }
      if (settings.visuals.teammateTracers && this.state.teammatesList.length > 0) {
        const color = settings.visuals.rainbowTracers ? rainbowColor : settings.visuals.teammateColor;
        for (const mate of this.state.teammatesList) {
          this.renderer.drawLine(cx, cy, cx + (mate.x - this.state.player.x), cy + (mate.y - this.state.player.y), {
            color,
            lineWidth: 1.5,
            dash: [6, 4]
          });
        }
      }
      if (settings.visuals.visualAim) {
        this.renderer.drawLine(
          cx,
          cy,
          cx + Math.cos(this.state.mouse.angle) * 260,
          cy + Math.sin(this.state.mouse.angle) * 260,
          { color: theme.hi, lineWidth: 1.5, alpha: 0.6, dash: [5, 5] }
        );
      }
      if (settings.visuals.customCrosshair) {
        const color = settings.visuals.rainbowTracers ? rainbowColor : theme.hi;
        this.renderer.drawCrosshair(this.state.mouse.x, this.state.mouse.y, 14, color, 4);
        this.renderer.drawCircle(this.state.mouse.x, this.state.mouse.y, 8, { color, lineWidth: 1.5 });
      }
      if (settings.visuals.radar) {
        const size = Math.max(96, Math.min(200, Number(settings.visuals.radarSize) || 132));
        const range = Math.max(500, Math.min(2500, Number(settings.visuals.radarRange) || 1100));
        this.renderRadar(this.ctx, w, h, size, range, theme.accent, theme.hi);
      }
    }
    renderRadar(ctx, screenW, screenH, size, range, accent, hi) {
      const pad = 16;
      const rx = screenW - size - pad;
      const ry = screenH - size - pad;
      const centerX = rx + size / 2;
      const centerY = ry + size / 2;
      const radius = size / 2;
      ctx.save();
      ctx.fillStyle = "rgba(15, 15, 24, 0.82)";
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = "rgba(255,255,255,0.08)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(centerX, centerY, radius * 0.5, 0, Math.PI * 2);
      ctx.moveTo(rx + 6, centerY);
      ctx.lineTo(rx + size - 6, centerY);
      ctx.moveTo(centerX, ry + 6);
      ctx.lineTo(centerX, ry + size - 6);
      ctx.stroke();
      for (const ent of this.state.entities.values()) {
        if (ent.id === this.state.player.id) continue;
        const dx = ent.x - this.state.player.x;
        const dy = ent.y - this.state.player.y;
        const dist = Math.hypot(dx, dy);
        if (dist > range) continue;
        const px = centerX + dx / range * (radius - 6);
        const py = centerY + dy / range * (radius - 6);
        if (ent.type === RawEntityType.PLAYER) {
          ctx.fillStyle = isAlly(this.state, ent) ? "#4ade80" : "#ff4d6d";
          ctx.beginPath();
          ctx.arc(px, py, 3.5, 0, Math.PI * 2);
          ctx.fill();
        } else if (ent.type === RawEntityType.TRAP) {
          ctx.fillStyle = isAlly(this.state, ent) ? "#38bdf8" : "#f59e0b";
          ctx.fillRect(px - 2, py - 2, 4, 4);
        } else if (ent.type === RawEntityType.SPIKE || ent.type === RawEntityType.HARD_SPIKE || ent.type === RawEntityType.WOOD_SPIKE) {
          ctx.fillStyle = isAlly(this.state, ent) ? "rgba(74,222,128,0.55)" : "rgba(248,113,113,0.55)";
          ctx.fillRect(px - 1.5, py - 1.5, 3, 3);
        }
      }
      ctx.strokeStyle = hi;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(centerX, centerY);
      ctx.lineTo(centerX + Math.cos(this.state.mouse.angle) * 14, centerY + Math.sin(this.state.mouse.angle) * 14);
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(centerX, centerY, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  };

  // src/settings.ts
  var DEFAULT_SETTINGS = {
    keybinds: {
      primary: "Digit1",
      secondary: "Digit2",
      heal: "KeyQ",
      wall: "KeyE",
      spike: "KeyV",
      windmill: "KeyN",
      trap: "KeyF",
      platform: "KeyH",
      turret: "KeyR",
      spawn: "KeyP",
      fastBreak: "KeyK",
      spikeInsta: "KeyO",
      spikeCircle: "KeyL",
      autoAttack: "",
      toggleMenu: "Escape",
      hatUnequip: "KeyX",
      hatBush: "",
      hatBerserker: "KeyB",
      hatJungle: "KeyJ",
      hatCrystal: "KeyC",
      hatSpike: "KeyT",
      hatImmunity: "KeyI",
      hatBoost: "ShiftLeft",
      hatApple: "",
      hatScuba: "KeyG",
      hatHood: "KeyU",
      hatDemolist: "KeyZ",
      hatPumpkin: "KeyY"
    },
    combat: {
      autoHeal: true,
      healMode: "hybrid",
      antiClownHeal: true,
      autoHealDelay: 145,
      antiSync: true,
      autoBreakTrap: false,
      autoBreakSpike: true,
      trapAfterBreak: true,
      autoBreakWeapon: "auto",
      antiTrapRing: true,
      autoPlacer: false,
      autoPlaceStyle: "dsync_plus",
      autoReplacer: false,
      autoBreakMyObj: false,
      autoTurret: false,
      antiFireball: false,
      antiBoost: false,
      musketSync: false,
      doubleMusketSync: false,
      naginataSync: false,
      aimbot: false,
      predictiveAim: true,
      targetPriority: "nearest",
      autoMill: false,
      autoBed: false,
      autoScuba: false,
      autoImmunity: false,
      autoJungle: false,
      autoBoostChase: false,
      bullspam: false,
      bullspamTrigger: "space",
      equipLastHat: true,
      placementCps: 25,
      placementMode: "standard",
      legitMode: false,
      legitAutoHeal: false,
      placeAssist: false
    },
    visuals: {
      theme: "violet",
      statusHud: true,
      arrayList: true,
      targetHud: true,
      keystrokesHud: false,
      coordsHud: true,
      damageVignette: true,
      smoothZoom: false,
      reverseZoom: false,
      radar: true,
      radarSize: 132,
      radarRange: 1100,
      enemyTracers: false,
      teammateTracers: false,
      tracerInfo: true,
      enemyColor: "#ff4d6d",
      teammateColor: "#4ade80",
      rainbowTracers: false,
      visualAim: false,
      leadIndicator: true,
      customCrosshair: false,
      spinningSpikes: true,
      spikeSpinSpeed: 2,
      nightMode: false,
      winterSnow: false,
      killEffect: true,
      cleanUi: true,
      menuTransparency: false,
      performanceMode: false,
      hudPos: { x: 14, y: 14 },
      targetPos: { x: null, y: null }
    },
    multibox: {
      enabled: false,
      role: "master",
      channel: "default",
      followMaster: true,
      followDistance: 120,
      syncMove: true,
      syncAttack: true,
      syncPlace: true,
      syncHats: true,
      syncChat: false
    },
    debug: {
      showHitboxes: false,
      showRangeRings: false,
      showEntityLabels: false,
      showVelocityVectors: false,
      logPackets: true
    },
    misc: {
      autoCheckUpdates: true,
      autoUpgradePath: "none",
      killChat: false,
      killMessage: "{KILL} down! GG {NAME}",
      autoChat: false,
      autoChatMessages: ["Thalor Client", "GG", "", ""],
      autoSpawn: false,
      autoSpawnDelay: 350,
      autoAcceptClan: false,
      antiAfk: false,
      streamerMode: false,
      hideGameChat: false,
      ppsGuard: true,
      maxPps: 500,
      notifications: true
    }
  };
  function cloneSettings(obj) {
    return JSON.parse(JSON.stringify(obj));
  }
  function deepMerge(target, source) {
    if (!source || typeof source !== "object") return target;
    const src = source;
    for (const key of Object.keys(target)) {
      if (!(key in src)) continue;
      const tv = target[key];
      const sv = src[key];
      if (tv && typeof tv === "object" && !Array.isArray(tv) && sv && typeof sv === "object" && !Array.isArray(sv)) {
        deepMerge(tv, sv);
      } else if (sv !== void 0) {
        target[key] = sv;
      }
    }
    return target;
  }
  function loadSettings(storage) {
    const saved = storage.get("settings", {});
    return sanitizeSettings(
      deepMerge(cloneSettings(DEFAULT_SETTINGS), saved)
    );
  }
  function clampNum(v, min, max, fallback) {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }
  function pickEnum(v, allowed, fallback) {
    return typeof v === "string" && allowed.includes(v) ? v : fallback;
  }
  function coerceToDefaults(target, defaults) {
    for (const key of Object.keys(defaults)) {
      const d = defaults[key];
      const v = target[key];
      if (d === null) continue;
      if (Array.isArray(d)) {
        if (!Array.isArray(v)) target[key] = JSON.parse(JSON.stringify(d));
        else if (d.every((x) => typeof x === "string")) target[key] = v.map((x) => typeof x === "string" ? x : "");
      } else if (typeof d === "object") {
        if (!v || typeof v !== "object" || Array.isArray(v)) target[key] = JSON.parse(JSON.stringify(d));
        else coerceToDefaults(v, d);
      } else if (typeof v !== typeof d) {
        target[key] = d;
      }
    }
  }
  function sanitizeSettings(settings) {
    coerceToDefaults(
      settings,
      DEFAULT_SETTINGS
    );
    const c = settings.combat;
    const d = DEFAULT_SETTINGS.combat;
    c.placementCps = clampNum(c.placementCps, 1, 60, d.placementCps);
    c.autoHealDelay = clampNum(c.autoHealDelay, 95, 260, d.autoHealDelay);
    c.healMode = pickEnum(c.healMode, ["hybrid", "lovey", "safe", "high_ping"], "hybrid");
    c.bullspamTrigger = pickEnum(c.bullspamTrigger, ["space", "lmb", "both"], "space");
    c.autoPlaceStyle = pickEnum(c.autoPlaceStyle, ["dsync_plus", "lovey_flank"], "dsync_plus");
    c.autoBreakWeapon = pickEnum(c.autoBreakWeapon, ["auto", "primary", "secondary"], "auto");
    c.placementMode = pickEnum(c.placementMode, ["standard", "double", "enemy"], "standard");
    c.targetPriority = pickEnum(c.targetPriority, ["nearest", "lowest-hp", "threat"], "nearest");
    const v = settings.visuals;
    v.radarSize = clampNum(v.radarSize, 96, 200, DEFAULT_SETTINGS.visuals.radarSize);
    v.radarRange = clampNum(v.radarRange, 500, 2500, DEFAULT_SETTINGS.visuals.radarRange);
    v.spikeSpinSpeed = clampNum(v.spikeSpinSpeed, 0, 12, DEFAULT_SETTINGS.visuals.spikeSpinSpeed);
    const m = settings.misc;
    m.maxPps = clampNum(m.maxPps, 60, 1e3, DEFAULT_SETTINGS.misc.maxPps);
    m.autoSpawnDelay = clampNum(m.autoSpawnDelay, 100, 2e3, DEFAULT_SETTINGS.misc.autoSpawnDelay);
    m.autoUpgradePath = pickEnum(
      m.autoUpgradePath,
      ["none", "katana_musket", "katana_hammer", "naginata_musket", "stick_shield"],
      "none"
    );
    settings.multibox.followDistance = clampNum(
      settings.multibox.followDistance,
      40,
      800,
      DEFAULT_SETTINGS.multibox.followDistance
    );
    return settings;
  }
  function saveSettings(storage, settings) {
    storage.set("settings", settings);
  }
  function resetSettings(storage) {
    storage.remove("settings");
    return cloneSettings(DEFAULT_SETTINGS);
  }
  function saveProfile(storage, slot, settings) {
    storage.set(`profile_${slot}`, cloneSettings(settings));
  }
  function loadProfile(storage, slot) {
    const saved = storage.get(`profile_${slot}`, null);
    if (!saved || typeof saved !== "object") return null;
    return sanitizeSettings(
      deepMerge(cloneSettings(DEFAULT_SETTINGS), saved)
    );
  }
  function applyPreset(settings, preset) {
    if (preset === "balanced") {
      Object.assign(settings.combat, {
        legitMode: false,
        autoHeal: true,
        healMode: "hybrid",
        antiSync: true,
        autoBreakTrap: true,
        antiTrapRing: true,
        autoPlacer: false,
        autoReplacer: false,
        autoTurret: false,
        musketSync: false,
        doubleMusketSync: false,
        naginataSync: false,
        aimbot: false,
        autoScuba: true,
        autoJungle: true,
        equipLastHat: true,
        placementCps: 25,
        placementMode: "standard"
      });
    } else if (preset === "rage") {
      Object.assign(settings.combat, {
        legitMode: false,
        autoHeal: true,
        healMode: "hybrid",
        antiSync: true,
        autoBreakTrap: true,
        antiTrapRing: true,
        autoPlacer: true,
        autoReplacer: true,
        autoTurret: true,
        antiFireball: true,
        antiBoost: true,
        musketSync: true,
        doubleMusketSync: false,
        naginataSync: true,
        aimbot: false,
        predictiveAim: true,
        autoScuba: true,
        autoImmunity: true,
        autoJungle: true,
        autoBoostChase: true,
        bullspam: true,
        equipLastHat: true,
        placementCps: 45,
        placementMode: "enemy"
      });
    } else if (preset === "legit") {
      Object.assign(settings.combat, {
        legitMode: true,
        legitAutoHeal: true,
        healMode: "safe",
        placeAssist: true,
        autoHeal: false,
        antiSync: false,
        autoBreakTrap: false,
        autoPlacer: false,
        autoReplacer: false,
        autoTurret: false,
        antiFireball: false,
        antiBoost: false,
        musketSync: false,
        doubleMusketSync: false,
        naginataSync: false,
        aimbot: false,
        autoImmunity: false,
        autoBoostChase: false,
        bullspam: false
      });
    }
  }
  function formatKey(code) {
    if (!code) return "NONE";
    if (code.startsWith("Mouse")) {
      const idx = code.slice(5);
      const map = { "0": "LMB", "1": "MMB", "2": "RMB", "3": "MB4", "4": "MB5" };
      return map[idx] || `M${idx}`;
    }
    return code.replace(/^Key/, "").replace(/^Digit/, "").replace(/^Numpad/, "NUM ").replace(/^Arrow/, "ARR ").replace("ShiftLeft", "L-SHIFT").replace("ShiftRight", "R-SHIFT").replace("ControlLeft", "L-CTRL").replace("ControlRight", "R-CTRL").replace("AltLeft", "L-ALT").replace("AltRight", "R-ALT").replace("Escape", "ESC").toUpperCase();
  }

  // src/dom-utils.ts
  var UI_ELEMENT_IDS = /* @__PURE__ */ new Set([
    "thalor-shadow-host",
    "hat-menu",
    "hat_menu_content",
    "clan-menu",
    "clan-menu-content",
    "shop",
    "pop-ui",
    "pop-settings",
    "pop-login",
    "chat-wrapper",
    "homepage"
  ]);
  var INTERACTIVE_TAGS = /* @__PURE__ */ new Set(["BUTTON", "INPUT", "SELECT", "TEXTAREA", "A", "LABEL"]);
  function isInteractiveUiPath(path) {
    for (const node of path) {
      if (typeof HTMLElement === "undefined" || !(node instanceof HTMLElement)) continue;
      if (node.id === "game-canvas") return false;
      if (UI_ELEMENT_IDS.has(node.id)) return true;
      if (INTERACTIVE_TAGS.has(node.tagName)) return true;
    }
    return false;
  }

  // src/ui.ts
  function escapeHtml(str) {
    return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function buildBugReportMarkdown(input) {
    const lines = [
      `### Category`,
      input.category || "Other",
      "",
      `### Description`,
      input.description.trim() || "_No description provided._"
    ];
    if (input.includeDiagnostics) {
      const s = input.settings.combat;
      const enabledCombat = Object.entries(s).filter(([, v]) => v === true).map(([k]) => k).join(", ");
      const recentPackets = input.state.packetLog.slice(-15).map((p) => `${p.direction.toUpperCase()} op=${p.opcode} (${p.name}) len=${p.size}`).join("\n");
      lines.push(
        "",
        `### Diagnostics`,
        `- **Version:** Thalor v${VERSION}`,
        `- **Alive / HP:** ${input.state.player.alive} / ${Math.round(input.state.player.health)}`,
        `- **Weapons:** primary=${input.state.itemBar.primary}, secondary=${input.state.itemBar.secondary}, mainSlot=${input.state.mainWeapon}, hat=${input.state.player.hat}`,
        `- **Stats:** FPS=${input.state.stats.fps}, Ping=${input.state.stats.ping}ms, CPS=${input.state.stats.cps}, PPS=${input.state.stats.pps}`,
        `- **Trapped:** ${input.state.flags.breakingTrap} (trapId=${input.state.flags.trapId ?? "none"})`,
        `- **Enabled Combat Flags:** ${enabledCombat || "none"}`,
        `- **Browser:** ${typeof navigator !== "undefined" ? navigator.userAgent : "unknown"}`
      );
      if (recentPackets) {
        lines.push("", "```text", recentPackets, "```");
      }
    }
    return lines.join("\n");
  }
  function buildGitHubIssueUrl(input) {
    const cleanTitle = `[${input.category}] ${input.title.trim() || "Bug report"}`.slice(0, 120);
    const rawBody = buildBugReportMarkdown(input);
    const body = rawBody.length > 3500 ? `${rawBody.slice(0, 3500)}

_(truncated)_` : rawBody;
    return `https://github.com/watispro1/Thalor-for-sploop.io/issues/new?title=${encodeURIComponent(cleanTitle)}&body=${encodeURIComponent(body)}`;
  }
  function getByPath(obj, path) {
    return path.split(".").reduce(
      (acc, part) => acc && typeof acc === "object" ? acc[part] : void 0,
      obj
    );
  }
  function setByPath(obj, path, value) {
    const parts = path.split(".");
    const last = parts.pop();
    const target = parts.reduce(
      (acc, part) => acc[part],
      obj
    );
    target[last] = value;
  }
  var ICONS = {
    keybinds: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M8 13h8"/></svg>`,
    combat: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M14.5 17.5L3 6V3h3l11.5 11.5"/><path d="M13 19l6-6"/><path d="M16 16l4 4"/><path d="M19 21l2-2"/></svg>`,
    visuals: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>`,
    multibox: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="8" rx="1.5"/><rect x="8" y="13" width="8" height="8" rx="1.5"/></svg>`,
    misc: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg>`,
    debug: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>`,
    changelog: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>`,
    credits: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`
  };
  var ThalorUI = class {
    host = null;
    shadow = null;
    notifContainer = null;
    menuRoot = null;
    statusHud = null;
    targetHud = null;
    keystrokesHud = null;
    nightOverlay = null;
    hudRefs = null;
    packetFilter = "all";
    lastArrayKey = "";
    lastPacketKey = "";
    lastChatKey = "";
    activeStars = 0;
    rebindingButton = null;
    api;
    state;
    getSettings;
    replaceSettings;
    persistSettings;
    resetAllSettings;
    protocol;
    multibox;
    onCheckUpdate;
    constructor(opts) {
      this.api = opts.api;
      this.state = opts.state;
      this.getSettings = opts.getSettings;
      this.replaceSettings = opts.replaceSettings;
      this.persistSettings = opts.persistSettings;
      this.resetAllSettings = opts.resetAllSettings;
      this.protocol = opts.protocol;
      this.multibox = opts.multibox;
      this.onCheckUpdate = opts.onCheckUpdate;
    }
    init() {
      if (typeof document === "undefined") return;
      this.createShadowHost();
      this.injectStyles();
      this.applyTheme();
      this.createNightModeLayer();
      this.createNotificationContainer();
      this.createStatusHud();
      this.createTargetHud();
      this.createKeystrokesHud();
      this.createMenu();
      this.cacheHudRefs();
      this.applyCleanUi();
      this.syncAllUi();
      setInterval(() => this.updateDynamicHud(), 140);
      setTimeout(() => {
        const key = formatKey(this.getSettings().keybinds.toggleMenu || "Escape");
        this.notify("info", `Thalor v${VERSION}`, `sploop.io-api v2 \u2022 Press ${key} for menu.`, 3400);
      }, 1100);
    }
    $(sel) {
      return this.shadow ? this.shadow.querySelector(sel) : null;
    }
    cacheHudRefs() {
      this.hudRefs = {
        fps: this.$("#th-fps"),
        ping: this.$("#th-ping"),
        cps: this.$("#th-cps"),
        pps: this.$("#th-pps"),
        kills: this.$("#th-kills"),
        hatCur: this.$("#th-hat-cur"),
        coords: this.$("#th-coords"),
        mode: this.$("#th-hud-mode"),
        cdBar: this.$("#th-hat-cd-bar"),
        cdTxt: this.$("#th-hat-cd-txt"),
        arrList: this.$("#thalor-arraylist"),
        arrDiv: this.$("#th-arr-div"),
        tName: this.$("#th-t-name"),
        tStatus: this.$("#th-t-status"),
        tHp: this.$("#th-t-hp"),
        tDist: this.$("#th-t-dist"),
        tHat: this.$("#th-t-hat"),
        tHpVal: this.$("#th-t-hpval"),
        ksW: this.$("#th-ks-w"),
        ksA: this.$("#th-ks-a"),
        ksS: this.$("#th-ks-s"),
        ksD: this.$("#th-ks-d"),
        ksLmb: this.$("#th-ks-lmb"),
        ksRmb: this.$("#th-ks-rmb"),
        headerKd: this.$("#th-hdr-kd"),
        headerWs: this.$("#th-hdr-ws")
      };
    }
    createShadowHost() {
      this.host = document.createElement("div");
      this.host.id = "thalor-shadow-host";
      this.host.style.cssText = "position:fixed;inset:0;width:0;height:0;z-index:99990;pointer-events:none;";
      document.body.appendChild(this.host);
      this.shadow = this.host.attachShadow({ mode: "open" });
    }
    applyTheme() {
      const t = THEMES[this.getSettings().visuals.theme] || THEMES.violet;
      if (this.host) {
        this.host.style.setProperty("--th-accent", t.accent);
        this.host.style.setProperty("--th-accent-hi", t.hi);
        this.host.style.setProperty("--th-border", t.border);
      }
      this.api.theme.setCustomCrosshair("none", t.hi, 12);
    }
    notify(type, title, desc, duration = 3e3) {
      if (!this.getSettings().misc.notifications || !this.notifContainer) return;
      const card = document.createElement("div");
      card.className = `thalor-toast thalor-toast-${type}`;
      card.innerHTML = `<div class="thalor-toast-title">${escapeHtml(title)}</div><div class="thalor-toast-desc">${escapeHtml(desc)}</div>`;
      this.notifContainer.appendChild(card);
      requestAnimationFrame(() => card.classList.add("show"));
      setTimeout(() => {
        card.classList.remove("show");
        setTimeout(() => card.remove(), 240);
      }, duration);
    }
    showUpdateStatus(res) {
      this.state.updateStatus = res;
      const banner = this.$("#th-update-banner");
      const bannerTxt = this.$("#th-update-banner-txt");
      const bannerLink = this.$("#th-update-banner-link");
      const miscTxt = this.$("#th-update-status-txt");
      if (res.updateAvailable && res.remoteVersion) {
        if (banner && bannerTxt && bannerLink) {
          banner.style.display = "flex";
          bannerTxt.textContent = `Update available: v${res.remoteVersion} (current v${res.currentVersion})`;
          bannerLink.href = res.downloadUrl;
        }
        if (miscTxt) {
          miscTxt.textContent = `v${res.remoteVersion} available!`;
          miscTxt.style.color = "#4ade80";
        }
        this.notify("info", `Update Available: v${res.remoteVersion}`, "Open Thalor menu and click Install Update.", 5e3);
      } else if (res.error) {
        if (miscTxt) {
          miscTxt.textContent = `Check failed (${res.error})`;
          miscTxt.style.color = "#f59e0b";
        }
      } else {
        if (banner) banner.style.display = "none";
        if (miscTxt) {
          miscTxt.textContent = `Up to date (v${res.currentVersion})`;
          miscTxt.style.color = "#9ca3af";
        }
      }
    }
    toggleMenu() {
      if (!this.menuRoot) return;
      this.state.menuOpen = !this.state.menuOpen;
      this.menuRoot.classList.toggle("open", this.state.menuOpen);
      this.statusHud?.classList.toggle("draggable", this.state.menuOpen);
      this.targetHud?.classList.toggle("draggable", this.state.menuOpen);
    }
    openTab(tabName) {
      if (!this.menuRoot) return;
      if (!this.state.menuOpen) this.toggleMenu();
      this.menuRoot.querySelectorAll(".th-nav-btn").forEach((b) => {
        b.classList.toggle("active", b.dataset.tab === tabName);
      });
      this.menuRoot.querySelectorAll(".th-page").forEach((p) => {
        p.classList.toggle("active", p.dataset.page === tabName);
      });
    }
    makeDraggable(el, onSave) {
      let dragging = false;
      let offsetX = 0;
      let offsetY = 0;
      el.addEventListener("mousedown", (e) => {
        if (!this.state.menuOpen) return;
        dragging = true;
        const rect = el.getBoundingClientRect();
        offsetX = e.clientX - rect.left;
        offsetY = e.clientY - rect.top;
        el.style.bottom = "auto";
        el.style.transform = "none";
        e.stopPropagation();
      });
      window.addEventListener("mousemove", (e) => {
        if (!dragging) return;
        const nx = Math.max(0, Math.min(window.innerWidth - 60, e.clientX - offsetX));
        const ny = Math.max(0, Math.min(window.innerHeight - 40, e.clientY - offsetY));
        el.style.left = `${nx}px`;
        el.style.top = `${ny}px`;
      });
      window.addEventListener("mouseup", () => {
        if (!dragging) return;
        dragging = false;
        const rect = el.getBoundingClientRect();
        onSave(Math.round(rect.left), Math.round(rect.top));
        this.persistSettings();
      });
    }
    injectStyles() {
      const style = document.createElement("style");
      style.textContent = `
      :host {
        all: initial;
        --th-bg: #0c0c13;
        --th-panel: #12121d;
        --th-card: #181826;
        --th-card-hi: #1f1f31;
        --th-border: rgba(167, 139, 250, 0.30);
        --th-accent: #8b5cf6;
        --th-accent-hi: #c4b5fd;
        --th-text: #f3f4f6;
        --th-muted: #94a3b8;
        --th-danger: #ef4444;
        --th-success: #4ade80;
        --th-warn: #f59e0b;
        font-family: "Inter", "Segoe UI", system-ui, -apple-system, sans-serif;
        color: var(--th-text);
        -webkit-font-smoothing: antialiased;
      }
      *, *::before, *::after { box-sizing: border-box; font-family: inherit; }

      /* Redesigned Tactical-Glass Menu */
      #thalor-menu-backdrop {
        position: fixed; inset: 0; display: flex; align-items: center; justify-content: center;
        z-index: 99990; background: rgba(5, 6, 12, 0.62);
        opacity: 0; pointer-events: none; transition: opacity 0.16s ease; user-select: none;
      }
      #thalor-menu-backdrop.open { opacity: 1; pointer-events: auto; }

      #thalor-menu {
        width: 940px; max-width: 95vw; height: 630px; max-height: 90vh;
        background: linear-gradient(165deg, rgba(16, 16, 26, 0.98), rgba(10, 10, 16, 0.99));
        border: 1px solid var(--th-border); border-radius: 16px;
        box-shadow: 0 28px 80px rgba(0, 0, 0, 0.78), 0 0 0 1px rgba(255,255,255,0.04) inset;
        display: flex; flex-direction: column; overflow: hidden; color: var(--th-text);
        transform: scale(0.97) translateY(6px); transition: transform 0.16s ease;
      }
      #thalor-menu-backdrop.open #thalor-menu { transform: scale(1) translateY(0); }
      #thalor-menu.transparent { background: rgba(13, 13, 21, 0.76); backdrop-filter: blur(16px); }
      :host(.perf-mode) #thalor-menu.transparent,
      :host(.perf-mode) #thalor-status-hud,
      :host(.perf-mode) #thalor-target-hud { backdrop-filter: none !important; }

      .th-header {
        display: flex; align-items: center; gap: 12px; padding: 12px 18px;
        background: rgba(20, 20, 32, 0.92); border-bottom: 1px solid rgba(255,255,255,0.07); flex-shrink: 0;
      }
      .th-brand { display: flex; align-items: center; gap: 10px; }
      .th-logo {
        width: 28px; height: 28px; border-radius: 8px;
        background: linear-gradient(135deg, var(--th-accent), rgba(255,255,255,0.12));
        display: flex; align-items: center; justify-content: center; color: #fff;
        box-shadow: 0 0 16px var(--th-border);
      }
      .th-brand-name { font-size: 16px; font-weight: 900; letter-spacing: 1.4px; color: #fff; }
      .th-brand-pill {
        font-size: 10.5px; font-weight: 700; padding: 2px 8px; border-radius: 999px;
        background: rgba(255, 255, 255, 0.06); color: var(--th-accent-hi);
        border: 1px solid var(--th-border);
      }
      .th-hdr-stat {
        font-size: 11px; font-weight: 700; padding: 3px 10px; border-radius: 999px;
        background: rgba(255,255,255,0.04); color: var(--th-muted);
        border: 1px solid rgba(255,255,255,0.07); font-family: ui-monospace, monospace;
      }
      .th-beta-pill {
        font-size: 9px; font-weight: 800; padding: 1px 5px; border-radius: 999px;
        background: rgba(245, 158, 11, 0.18); color: #fcd34d; border: 1px solid rgba(245, 158, 11, 0.45);
      }
      #th-update-banner {
        display: none; align-items: center; justify-content: space-between; gap: 10px;
        padding: 8px 18px; background: rgba(74, 222, 128, 0.12); border-bottom: 1px solid rgba(74, 222, 128, 0.35);
        font-size: 12px; font-weight: 700; color: #bbf7d0; flex-shrink: 0;
      }
      .th-search-wrap {
        margin-left: auto; position: relative; display: flex; align-items: center;
      }
      .th-search {
        width: 230px; height: 32px; background: #0b0b12;
        border: 1px solid rgba(255,255,255,0.10); border-radius: 999px; color: #fff;
        padding: 0 14px; font-size: 12px; outline: none; transition: border-color 0.15s, width 0.15s;
      }
      .th-search::placeholder { color: #64748b; }
      .th-search:focus { border-color: var(--th-accent); width: 255px; }
      .th-close {
        width: 30px; height: 30px; display: flex; align-items: center; justify-content: center;
        background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.07);
        color: var(--th-muted); font-size: 18px; cursor: pointer; border-radius: 8px; padding: 0;
      }
      .th-close:hover { background: rgba(239,68,68,0.2); border-color: rgba(239,68,68,0.4); color: #fff; }

      .th-body { display: flex; flex: 1; min-height: 0; }
      .th-nav {
        width: 192px; flex-shrink: 0; background: var(--th-panel);
        border-right: 1px solid rgba(255,255,255,0.06); padding: 12px 10px;
        display: flex; flex-direction: column; gap: 3px;
      }
      .th-nav-btn {
        width: 100%; background: transparent; border: 1px solid transparent;
        color: var(--th-muted); font-size: 12.5px; font-weight: 700; text-align: left;
        padding: 9px 11px; border-radius: 9px; cursor: pointer; transition: 0.14s;
        display: flex; align-items: center; gap: 9px;
      }
      .th-nav-btn:hover { background: rgba(255,255,255,0.045); color: #fff; }
      .th-nav-btn.active {
        background: linear-gradient(90deg, rgba(255,255,255,0.09), rgba(255,255,255,0.03));
        color: #fff; border-color: var(--th-border);
        box-shadow: 0 0 12px rgba(0,0,0,0.25);
      }
      .th-nav-btn.active svg { color: var(--th-accent-hi); }
      .th-nav-btn .th-nav-right { margin-left: auto; }
      .th-nav-footer {
        margin-top: auto; padding-top: 10px; border-top: 1px solid rgba(255,255,255,0.07);
        display: flex; flex-direction: column; gap: 6px;
      }
      .th-quick-row { display: flex; gap: 6px; }
      .th-pill-toggle {
        flex: 1; height: 28px; border-radius: 7px; border: 1px solid rgba(255,255,255,0.08);
        background: #0e0e17; color: var(--th-muted); font-size: 11px; font-weight: 800;
        cursor: pointer; transition: 0.14s;
      }
      .th-pill-toggle.on { background: var(--th-accent); color: #fff; border-color: var(--th-accent-hi); }

      .th-content { flex: 1; overflow-y: auto; padding: 18px 22px; }
      .th-content::-webkit-scrollbar { width: 6px; }
      .th-content::-webkit-scrollbar-thumb { background: #2d2d44; border-radius: 6px; }

      .th-page { display: none; }
      .th-page.active, .th-page.search-match { display: block; }
      .th-page h2 { font-size: 18px; font-weight: 800; margin: 0 0 3px 0; color: #fff; display: flex; align-items: center; gap: 8px; }
      .th-page-sub { font-size: 12px; color: var(--th-muted); margin: 0 0 14px 0; line-height: 1.45; }

      .th-section {
        background: var(--th-card); border: 1px solid rgba(255,255,255,0.065);
        border-radius: 12px; padding: 14px 16px; margin-bottom: 12px;
        transition: border-color 0.15s;
      }
      .th-section:hover { border-color: rgba(255,255,255,0.11); }
      .th-section-title {
        font-size: 10.5px; font-weight: 800; text-transform: uppercase;
        letter-spacing: 0.9px; color: var(--th-accent-hi); margin-bottom: 11px;
        display: flex; align-items: center; justify-content: space-between;
      }
      .th-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px 22px; }
      .th-grid.one-col { grid-template-columns: 1fr; }

      .th-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 30px; }
      .th-row.hidden { display: none; }
      .th-label { font-size: 12.5px; font-weight: 600; color: #e2e8f0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

      .th-keybtn {
        min-width: 84px; height: 28px; padding: 0 10px; border-radius: 7px;
        border: 1px solid var(--th-border); background: #101019; color: var(--th-accent-hi);
        font-size: 11px; font-weight: 800; cursor: pointer; flex-shrink: 0; transition: 0.12s;
      }
      .th-keybtn:hover { border-color: var(--th-accent); background: #1d1a31; }
      .th-keybtn.listening { background: var(--th-accent); color: #fff; border-color: #fff; }

      .th-switch { position: relative; width: 38px; height: 20px; display: inline-block; flex-shrink: 0; }
      .th-switch input { opacity: 0; width: 0; height: 0; margin: 0; }
      .th-slider { position: absolute; inset: 0; background: #2c2c42; border-radius: 999px; cursor: pointer; transition: 0.15s; }
      .th-slider::before {
        content: ""; position: absolute; width: 14px; height: 14px; left: 3px; top: 3px;
        border-radius: 50%; background: #cbd5e1; transition: 0.15s;
      }
      .th-switch input:checked + .th-slider { background: var(--th-accent); }
      .th-switch input:checked + .th-slider::before { transform: translateX(18px); background: #fff; }

      .th-range-wrap { display: flex; align-items: center; gap: 8px; }
      .th-range { accent-color: var(--th-accent); cursor: pointer; width: 120px; margin: 0; }
      .th-range-val { font-size: 11.5px; font-weight: 700; color: var(--th-accent-hi); min-width: 34px; text-align: right; font-family: ui-monospace, monospace; }

      .th-input, .th-select {
        height: 30px; background: #101019; border: 1px solid rgba(255,255,255,0.12);
        border-radius: 7px; color: #fff; padding: 0 10px; font-size: 12px; outline: none;
      }
      .th-input { width: 205px; }
      .th-select { cursor: pointer; min-width: 158px; }
      .th-input:focus, .th-select:focus { border-color: var(--th-accent); }

      .th-color { width: 30px; height: 24px; padding: 0; border: 1px solid rgba(255,255,255,0.15); border-radius: 6px; background: transparent; cursor: pointer; }

      .th-btn {
        height: 30px; background: var(--th-accent); color: #fff; border: none;
        border-radius: 7px; padding: 0 13px; font-size: 12px; font-weight: 700; cursor: pointer;
        text-decoration: none; display: inline-flex; align-items: center; justify-content: center; transition: 0.12s;
      }
      .th-btn:hover { filter: brightness(1.12); }
      .th-btn.danger { background: var(--th-danger); }
      .th-btn.secondary { background: #26263a; color: #e2e8f0; border: 1px solid rgba(255,255,255,0.08); }
      .th-btn.success { background: #16a34a; color: #fff; }

      .th-changelog-list { margin: 0; padding-left: 18px; color: #cbd5e1; font-size: 12px; line-height: 1.6; }
      .th-changelog-list li { margin-bottom: 4px; }

      .th-beta-notice {
        background: rgba(245, 158, 11, 0.10); border: 1px solid rgba(245, 158, 11, 0.35);
        border-radius: 10px; padding: 10px 13px; font-size: 12px; color: #fde68a; margin-bottom: 12px; line-height: 1.45;
      }

      /* Bento Stat Cards */
      .th-dbg-grid {
        display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px;
      }
      .th-dbg-grid.four { grid-template-columns: repeat(4, minmax(0, 1fr)); }
      .th-dbg-stat { background: #101019; border: 1px solid rgba(255,255,255,0.06); border-radius: 8px; padding: 8px 10px; }
      .th-dbg-stat-k { font-size: 9.5px; color: var(--th-muted); text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 3px; }
      .th-dbg-stat-v { color: var(--th-accent-hi); font-weight: 800; word-break: break-all; font-size: 12.5px; }
      .th-pkt-log {
        height: 170px; overflow-y: auto; background: #0a0a12; border: 1px solid rgba(255,255,255,0.08);
        border-radius: 8px; padding: 8px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 11px; line-height: 1.5; color: #cbd5e1;
      }
      .th-pkt-in { color: #38bdf8; }
      .th-pkt-out { color: #f59e0b; }

      /* Status HUD */
      #thalor-status-hud {
        position: fixed; top: 14px; left: 14px; width: 216px;
        background: rgba(12, 12, 19, 0.84); backdrop-filter: blur(10px);
        border: 1px solid var(--th-border); border-radius: 11px; padding: 10px 12px;
        color: #f3f4f6; font-size: 12px; z-index: 99995; pointer-events: none;
        box-shadow: 0 10px 28px rgba(0, 0, 0, 0.48);
      }
      #thalor-status-hud.draggable, #thalor-target-hud.draggable {
        pointer-events: auto; cursor: grab; box-shadow: 0 0 0 2px var(--th-accent), 0 8px 24px rgba(0, 0, 0, 0.5);
      }
      .th-hud-title { font-weight: 900; font-size: 12.5px; letter-spacing: 0.8px; color: var(--th-accent-hi); margin-bottom: 7px; display: flex; justify-content: space-between; }
      .th-hud-metrics { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 10px; font-weight: 600; font-size: 11.5px; color: #d1d5db; }
      .th-hud-coords { margin-top: 6px; font-size: 11px; color: var(--th-muted); font-family: ui-monospace, monospace; font-weight: 600; }
      .th-hat-cd-wrap { margin-top: 7px; }
      .th-hat-cd-lbl { display: flex; justify-content: space-between; font-size: 10px; color: var(--th-muted); margin-bottom: 3px; font-weight: 700; }
      .th-hat-cd-bg { width: 100%; height: 5px; background: #262638; border-radius: 999px; overflow: hidden; }
      .th-hat-cd-fill { height: 100%; width: 100%; background: var(--th-accent); transition: width 0.08s linear; }
      .th-hud-divider { height: 1px; background: var(--th-border); margin: 8px 0; }
      #thalor-arraylist { display: flex; flex-direction: column; gap: 2px; font-size: 11.5px; font-weight: 700; }
      .th-mod-on { color: #4ade80; }
      .th-mod-off { color: #64748b; }

      /* Target HUD */
      #thalor-target-hud {
        position: fixed; top: 14px; left: 50%; transform: translateX(-50%); width: 274px;
        background: rgba(12, 12, 19, 0.86); backdrop-filter: blur(10px);
        border: 1px solid var(--th-border); border-radius: 11px; padding: 9px 13px;
        color: #fff; z-index: 99995; pointer-events: none; opacity: 0; transition: opacity 0.16s ease;
        box-shadow: 0 10px 28px rgba(0, 0, 0, 0.48);
      }
      #thalor-target-hud.visible, #thalor-target-hud.draggable { opacity: 1; }
      .th-target-top { display: flex; justify-content: space-between; align-items: center; font-size: 12.5px; font-weight: 800; margin-bottom: 6px; }
      .th-target-bar-bg { width: 100%; height: 8px; background: #262638; border-radius: 999px; overflow: hidden; margin-bottom: 6px; }
      .th-target-bar-fill { height: 100%; background: linear-gradient(90deg, #ef4444, #4ade80); width: 100%; transition: width 0.1s linear; }
      .th-target-meta { display: flex; justify-content: space-between; font-size: 11px; color: var(--th-muted); font-weight: 600; }

      /* Keystrokes HUD */
      #thalor-keystrokes {
        position: fixed; bottom: 18px; left: 210px; display: none; flex-direction: column; gap: 4px;
        z-index: 99994; pointer-events: none; user-select: none;
      }
      .th-ks-row { display: flex; gap: 4px; justify-content: center; }
      .th-ks-key {
        width: 36px; height: 32px; display: flex; align-items: center; justify-content: center;
        border-radius: 7px; background: rgba(12, 12, 19, 0.80); border: 1px solid var(--th-border);
        color: #d1d5db; font-size: 11.5px; font-weight: 800; transition: 0.07s;
      }
      .th-ks-key.wide { width: 56px; font-size: 10.5px; }
      .th-ks-key.active { background: var(--th-accent); color: #fff; border-color: #fff; }

      /* Toasts */
      #thalor-toast-container {
        position: fixed; bottom: 166px; right: 16px; display: flex; flex-direction: column;
        gap: 8px; z-index: 99999; pointer-events: none;
      }
      .thalor-toast {
        width: 268px; padding: 9px 13px; border-radius: 10px; background: rgba(16, 16, 26, 0.95);
        border: 1px solid rgba(255,255,255,0.08); border-left: 4px solid var(--th-accent);
        color: #fff; box-shadow: 0 12px 28px rgba(0,0,0,0.48);
        opacity: 0; transform: translateX(20px); transition: 0.2s ease;
      }
      .thalor-toast.show { opacity: 1; transform: translateX(0); }
      .thalor-toast-warning { border-left-color: var(--th-warn); }
      .thalor-toast-error { border-left-color: var(--th-danger); }
      .thalor-toast-title { font-size: 12.5px; font-weight: 800; margin-bottom: 2px; }
      .thalor-toast-desc { font-size: 11.5px; color: #cbd5e1; line-height: 1.35; }
    `;
      this.shadow.appendChild(style);
      const nightStyle = document.createElement("style");
      nightStyle.id = "thalor-night-styles";
      nightStyle.textContent = `
      #thalor-night-overlay {
        position: fixed; inset: 0; background: rgba(10, 12, 42, 0.55);
        pointer-events: none; z-index: 1; opacity: 0; transition: opacity 0.35s ease;
      }
      #thalor-night-overlay.active { opacity: 1; }
      .thalor-star {
        position: fixed; top: -12px; width: 4px; height: 4px; border-radius: 50%;
        background: #c4b5fd; box-shadow: 0 0 10px #c4b5fd, 0 0 20px #8b5cf6;
        pointer-events: none; z-index: 2; animation: thalorFall 4.5s linear forwards;
      }
      @keyframes thalorFall {
        0% { transform: translateY(0); opacity: 0.95; }
        85% { opacity: 0.8; }
        100% { transform: translateY(105vh); opacity: 0; }
      }
    `;
      document.head.appendChild(nightStyle);
    }
    createNotificationContainer() {
      this.notifContainer = document.createElement("div");
      this.notifContainer.id = "thalor-toast-container";
      this.shadow.appendChild(this.notifContainer);
    }
    createNightModeLayer() {
      this.nightOverlay = document.createElement("div");
      this.nightOverlay.id = "thalor-night-overlay";
      document.body.appendChild(this.nightOverlay);
      setInterval(() => {
        const v = this.getSettings().visuals;
        if (!v.nightMode || v.performanceMode || document.hidden || this.activeStars >= 14) return;
        this.activeStars++;
        const star = document.createElement("div");
        star.className = "thalor-star";
        star.style.left = `${Math.random() * 100}vw`;
        star.style.animationDuration = `${2.5 + Math.random() * 2.5}s`;
        document.body.appendChild(star);
        setTimeout(() => {
          star.remove();
          this.activeStars = Math.max(0, this.activeStars - 1);
        }, 5100);
      }, 360);
    }
    createStatusHud() {
      const s = this.getSettings();
      this.statusHud = document.createElement("div");
      this.statusHud.id = "thalor-status-hud";
      if (s.visuals.hudPos) {
        this.statusHud.style.left = `${s.visuals.hudPos.x}px`;
        this.statusHud.style.top = `${s.visuals.hudPos.y}px`;
      }
      this.statusHud.innerHTML = `
      <div class="th-hud-title"><span>THALOR</span><span id="th-hud-mode">RAGE</span></div>
      <div class="th-hud-metrics">
        <span id="th-fps">FPS: 60</span>
        <span id="th-ping">Ping: 0ms</span>
        <span id="th-cps">CPS: 0</span>
        <span id="th-pps">PPS: 0</span>
        <span id="th-kills">Kills: 0</span>
        <span id="th-hat-cur">Hat: None</span>
      </div>
      <div class="th-hud-coords" id="th-coords">spawn to track coords</div>
      <div class="th-hat-cd-wrap">
        <div class="th-hat-cd-lbl"><span>Hat Cooldown</span><span id="th-hat-cd-txt">READY</span></div>
        <div class="th-hat-cd-bg"><div class="th-hat-cd-fill" id="th-hat-cd-bar"></div></div>
      </div>
      <div class="th-hud-divider" id="th-arr-div"></div>
      <div id="thalor-arraylist"></div>
    `;
      this.shadow.appendChild(this.statusHud);
      this.makeDraggable(this.statusHud, (x, y) => {
        this.getSettings().visuals.hudPos = { x, y };
      });
    }
    createTargetHud() {
      const s = this.getSettings();
      this.targetHud = document.createElement("div");
      this.targetHud.id = "thalor-target-hud";
      if (s.visuals.targetPos && s.visuals.targetPos.x !== null && s.visuals.targetPos.y !== null) {
        this.targetHud.style.left = `${s.visuals.targetPos.x}px`;
        this.targetHud.style.top = `${s.visuals.targetPos.y}px`;
        this.targetHud.style.transform = "none";
      }
      this.targetHud.innerHTML = `
      <div class="th-target-top">
        <span id="th-t-name">Target</span>
        <span id="th-t-status">Winning</span>
      </div>
      <div class="th-target-bar-bg"><div class="th-target-bar-fill" id="th-t-hp"></div></div>
      <div class="th-target-meta">
        <span id="th-t-dist">Dist: 0</span>
        <span id="th-t-hat">Hat: None</span>
        <span id="th-t-hpval">100 HP</span>
      </div>
    `;
      this.shadow.appendChild(this.targetHud);
      this.makeDraggable(this.targetHud, (x, y) => {
        this.getSettings().visuals.targetPos = { x, y };
      });
    }
    createKeystrokesHud() {
      this.keystrokesHud = document.createElement("div");
      this.keystrokesHud.id = "thalor-keystrokes";
      this.keystrokesHud.innerHTML = `
      <div class="th-ks-row"><div class="th-ks-key" id="th-ks-w">W</div></div>
      <div class="th-ks-row">
        <div class="th-ks-key" id="th-ks-a">A</div>
        <div class="th-ks-key" id="th-ks-s">S</div>
        <div class="th-ks-key" id="th-ks-d">D</div>
      </div>
      <div class="th-ks-row">
        <div class="th-ks-key wide" id="th-ks-lmb">LMB</div>
        <div class="th-ks-key wide" id="th-ks-rmb">RMB</div>
      </div>
    `;
      this.shadow.appendChild(this.keystrokesHud);
    }
    createMenu() {
      const backdrop = document.createElement("div");
      backdrop.id = "thalor-menu-backdrop";
      backdrop.innerHTML = `
      <div id="thalor-menu">
        <div class="th-header">
          <div class="th-brand">
            <div class="th-logo">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4">
                <polygon points="12 2 21 7 21 17 12 22 3 17 3 7 12 2"/>
              </svg>
            </div>
            <span class="th-brand-name">THALOR</span>
            <span class="th-brand-pill">v${VERSION} &bull; api v2</span>
            <span class="th-hdr-stat" id="th-hdr-ws">WS: WAITING</span>
            <span class="th-hdr-stat" id="th-hdr-kd">K/D 0.0 &bull; Streak 0</span>
          </div>
          <div class="th-search-wrap">
            <input type="text" id="th-search-input" class="th-search" placeholder="Search all settings & keybinds...">
          </div>
          <button class="th-close" id="th-close-btn" title="Close">&times;</button>
        </div>
        <div id="th-update-banner">
          <span id="th-update-banner-txt">Update available!</span>
          <a id="th-update-banner-link" class="th-btn success" href="#" target="_blank" style="height:24px;font-size:11px;">Install Update</a>
        </div>
        <div class="th-body">
          <nav class="th-nav">
            <button class="th-nav-btn active" data-tab="keybinds">${ICONS.keybinds}<span>Keybinds</span></button>
            <button class="th-nav-btn" data-tab="combat">${ICONS.combat}<span>Combat</span></button>
            <button class="th-nav-btn" data-tab="visuals">${ICONS.visuals}<span>Visuals</span></button>
            <button class="th-nav-btn" data-tab="multibox">${ICONS.multibox}<span>Multibox</span><span class="th-beta-pill th-nav-right">BETA</span></button>
            <button class="th-nav-btn" data-tab="misc">${ICONS.misc}<span>Misc</span></button>
            <button class="th-nav-btn" data-tab="debug">${ICONS.debug}<span>Debug</span></button>
            <button class="th-nav-btn" data-tab="changelog">${ICONS.changelog}<span>Changelog</span></button>
            <button class="th-nav-btn" data-tab="bugs">${ICONS.debug}<span>Bug Report</span></button>
            <button class="th-nav-btn" data-tab="credits">${ICONS.credits}<span>Credits</span></button>
            <div class="th-nav-footer">
              <div class="th-quick-row">
                <button class="th-pill-toggle" id="th-quick-legit" title="Toggle Legit Mode">LEGIT</button>
                <button class="th-pill-toggle" id="th-quick-perf" title="Toggle Performance Mode">PERF</button>
              </div>
            </div>
          </nav>
          <div class="th-content">
            ${this.buildKeybindsTab()}
            ${this.buildCombatTab()}
            ${this.buildVisualsTab()}
            ${this.buildMultiboxTab()}
            ${this.buildMiscTab()}
            ${this.buildDebugTab()}
            ${this.buildChangelogTab()}
            ${this.buildBugReportTab()}
            ${this.buildCreditsTab()}
          </div>
        </div>
      </div>
    `;
      this.shadow.appendChild(backdrop);
      this.menuRoot = backdrop;
      this.bindMenuEvents();
    }
    buildKeybindsTab() {
      const kb = this.getSettings().keybinds;
      const keyRow = (label, key) => `<div class="th-row" data-search="${label.toLowerCase()}"><span class="th-label">${label}</span><button class="th-keybtn" data-keybind="${key}">${formatKey(kb[key] || "")}</button></div>`;
      return `
      <div class="th-page active" data-page="keybinds">
        <h2>Keybinds</h2>
        <div class="th-page-sub">Click any button and press a keyboard key or mouse button (RMB/MB4/MB5). Backspace unbinds.</div>
        <div class="th-section">
          <div class="th-section-title">Items &amp; Weapons</div>
          <div class="th-grid">
            ${keyRow("Primary Weapon", "primary")}
            ${keyRow("Secondary Weapon", "secondary")}
            ${keyRow("Heal (Food)", "heal")}
            ${keyRow("Wall", "wall")}
            ${keyRow("Spike", "spike")}
            ${keyRow("Windmill", "windmill")}
            ${keyRow("Trap / Boost", "trap")}
            ${keyRow("Platform", "platform")}
            ${keyRow("Turret", "turret")}
            ${keyRow("Cosy Bed", "spawn")}
          </div>
        </div>
        <div class="th-section">
          <div class="th-section-title">Combat &amp; Menu</div>
          <div class="th-grid">
            ${keyRow("Fast Break (Hold)", "fastBreak")}
            ${keyRow("Spike Insta", "spikeInsta")}
            ${keyRow("Spike Circle (360\xB0)", "spikeCircle")}
            ${keyRow("Toggle Auto Attack", "autoAttack")}
            ${keyRow("Toggle Thalor Menu", "toggleMenu")}
          </div>
        </div>
        <div class="th-section">
          <div class="th-section-title">Hats</div>
          <div class="th-grid">
            ${keyRow("Unequip Hat", "hatUnequip")}
            ${keyRow("Bush Hat", "hatBush")}
            ${keyRow("Berserker Gear", "hatBerserker")}
            ${keyRow("Jungle Gear", "hatJungle")}
            ${keyRow("Crystal Gear", "hatCrystal")}
            ${keyRow("Spike Gear", "hatSpike")}
            ${keyRow("Immunity Gear", "hatImmunity")}
            ${keyRow("Boost Hat", "hatBoost")}
            ${keyRow("Apple Hat", "hatApple")}
            ${keyRow("Scuba Gear", "hatScuba")}
            ${keyRow("Hood", "hatHood")}
            ${keyRow("Demolist", "hatDemolist")}
            ${keyRow("Pumpkin Hat", "hatPumpkin")}
          </div>
        </div>
      </div>
    `;
    }
    buildCombatTab() {
      const sw = (label, path) => `<div class="th-row" data-search="${label.toLowerCase()}"><span class="th-label">${label}</span><label class="th-switch"><input type="checkbox" data-setting="${path}"><span class="th-slider"></span></label></div>`;
      return `
      <div class="th-page" data-page="combat">
        <h2>Combat</h2>
        <div class="th-page-sub">Session stats via sploop.io-api v2 StatsTracker, predictive syncs, hat automation, and presets.</div>
        <div class="th-section">
          <div class="th-section-title">
            <span>Session Stats (StatsTracker)</span>
            <button class="th-btn secondary" id="th-reset-stats-btn" style="height:22px;font-size:10.5px;">Reset Session</button>
          </div>
          <div class="th-dbg-grid four">
            <div class="th-dbg-stat"><div class="th-dbg-stat-k">Kills / Deaths</div><div class="th-dbg-stat-v" id="th-st-kd">0 / 0</div></div>
            <div class="th-dbg-stat"><div class="th-dbg-stat-k">K/D Ratio</div><div class="th-dbg-stat-v" id="th-st-ratio">0.00</div></div>
            <div class="th-dbg-stat"><div class="th-dbg-stat-k">Streak / Best</div><div class="th-dbg-stat-v" id="th-st-streak">0 / 0</div></div>
            <div class="th-dbg-stat"><div class="th-dbg-stat-k">All-Time Kills</div><div class="th-dbg-stat-v" id="th-st-alltime">0</div></div>
          </div>
        </div>
        <div class="th-section">
          <div class="th-section-title">Quick Playstyle Presets</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="th-btn" data-preset="balanced">Balanced</button>
            <button class="th-btn danger" data-preset="rage">Full Rage PvP</button>
            <button class="th-btn secondary" data-preset="legit">Legit Mode</button>
          </div>
        </div>
        <div class="th-section">
          <div class="th-section-title">Core Automation</div>
          <div class="th-grid">
            ${sw("Auto Heal", "combat.autoHeal")}
            <div class="th-row" data-search="heal mode lovey hybrid safe">
              <span class="th-label">Heal Mode</span>
              <select class="th-select" data-select="combat.healMode">
                <option value="hybrid">Hybrid (Lovey + Anti-Clown)</option>
                <option value="lovey">Lovey Fast (Max Speed)</option>
                <option value="high_ping">High-Ping (200ms @ >=80ms)</option>
                <option value="safe">Safe (Strict Anti-Shame)</option>
              </select>
            </div>
            ${sw("Anti-Clown Heal Guard", "combat.antiClownHeal")}
            ${sw("Anti-Sync / Anti-Insta", "combat.antiSync")}
            ${sw("Auto Break Trap", "combat.autoBreakTrap")}
            ${sw("Auto Break Spike First", "combat.autoBreakSpike")}
            ${sw("Trap After Break", "combat.trapAfterBreak")}
            <div class="th-row" data-search="auto break weapon primary secondary hammer">
              <span class="th-label">Auto Break Weapon</span>
              <select class="th-select" data-select="combat.autoBreakWeapon">
                <option value="auto">Auto (Hammer or Primary)</option>
                <option value="primary">Primary Only</option>
                <option value="secondary">Secondary</option>
              </select>
            </div>
            ${sw("Anti-Trap Defense Ring", "combat.antiTrapRing")}
            ${sw("Auto Placer", "combat.autoPlacer")}
            <div class="th-row" data-search="auto place style dsync lovey flank">
              <span class="th-label">Auto Place Style</span>
              <select class="th-select" data-select="combat.autoPlaceStyle">
                <option value="dsync_plus">Dsync+ (3-Spike Kill + Lead)</option>
                <option value="lovey_flank">Lovey v0.4 (\xB11.5 Spike / \xB10.45 Trap)</option>
              </select>
            </div>
            ${sw("Auto Replacer", "combat.autoReplacer")}
            ${sw("Auto Break My Obj", "combat.autoBreakMyObj")}
            ${sw("Auto Turret", "combat.autoTurret")}
            ${sw("Anti-Fireball Platform", "combat.antiFireball")}
            ${sw("Anti-Boost Trap", "combat.antiBoost")}
            ${sw("Musket Sync", "combat.musketSync")}
            ${sw("Double Musket Sync (<=70 HP)", "combat.doubleMusketSync")}
            ${sw("Naginata Sync", "combat.naginataSync")}
            ${sw("Aimbot (Auto Aim)", "combat.aimbot")}
            ${sw("Predictive Velocity Aim", "combat.predictiveAim")}
            ${sw("Auto Mill", "combat.autoMill")}
            ${sw("Auto Bed on Spawn", "combat.autoBed")}
            ${sw("Auto Scuba (River)", "combat.autoScuba")}
            ${sw("Auto Immunity (PvP)", "combat.autoImmunity")}
            ${sw("Auto Jungle (Low HP)", "combat.autoJungle")}
            ${sw("Auto Boost Chase", "combat.autoBoostChase")}
            ${sw("Bullspam / Hitspam (No Hat Swap)", "combat.bullspam")}
            <div class="th-row" data-search="bullspam hitspam trigger space left click">
              <span class="th-label">Bullspam Trigger</span>
              <select class="th-select" data-select="combat.bullspamTrigger">
                <option value="space">Hold Space</option>
                <option value="lmb">Hold Left Click</option>
                <option value="both">Both (Space + LMB)</option>
              </select>
            </div>
            ${sw("Equip Last Hat on Spawn", "combat.equipLastHat")}
          </div>
          <div class="th-row" style="margin-top:12px;" data-search="auto heal delay clown speed">
            <span class="th-label">AutoHeal Delay (ms)</span>
            <div class="th-range-wrap">
              <input type="range" class="th-range" min="95" max="260" step="5" data-range="combat.autoHealDelay">
              <span class="th-range-val" data-range-val="combat.autoHealDelay"></span>
            </div>
          </div>
          <div class="th-row" style="margin-top:8px;" data-search="target priority">
            <span class="th-label">Target Priority</span>
            <select class="th-select" data-select="combat.targetPriority">
              <option value="nearest">Nearest Enemy</option>
              <option value="lowest-hp">Lowest HP</option>
              <option value="threat">Highest Threat (Berserker)</option>
            </select>
          </div>
          <div class="th-row" style="margin-top:8px;" data-search="placement speed cps">
            <span class="th-label">Placement Speed (CPS)</span>
            <div class="th-range-wrap">
              <input type="range" class="th-range" min="1" max="60" step="1" data-range="combat.placementCps">
              <span class="th-range-val" data-range-val="combat.placementCps"></span>
            </div>
          </div>
          <div class="th-row" style="margin-top:8px;" data-search="placement mode">
            <span class="th-label">Placement Mode</span>
            <select class="th-select" data-select="combat.placementMode">
              <option value="standard">Standard (Cursor)</option>
              <option value="double">Triple Spread (Fan)</option>
              <option value="enemy">Smart Enemy-Aimed</option>
            </select>
          </div>
        </div>
        <div class="th-section">
          <div class="th-section-title">Legit Mode</div>
          <div class="th-grid">
            ${sw("Enable Legit Mode", "combat.legitMode")}
            ${sw("Legit Auto Heal", "combat.legitAutoHeal")}
            ${sw("Place Assist (Humanized)", "combat.placeAssist")}
          </div>
        </div>
      </div>
    `;
    }
    buildVisualsTab() {
      const sw = (label, path) => `<div class="th-row" data-search="${label.toLowerCase()}"><span class="th-label">${label}</span><label class="th-switch"><input type="checkbox" data-setting="${path}"><span class="th-slider"></span></label></div>`;
      const themeOpts = Object.entries(THEMES).map(([id, t]) => `<option value="${id}">${t.name}</option>`).join("");
      return `
      <div class="th-page" data-page="visuals">
        <h2>Visuals</h2>
        <div class="th-page-sub">HUD panels (drag while menu is open), Performance Mode, Keystrokes, Zoom, Radar, and 7 Themes.</div>
        <div class="th-section">
          <div class="th-section-title">Theme, Performance &amp; HUD</div>
          <div class="th-grid">
            <div class="th-row" data-search="accent theme color">
              <span class="th-label">Accent Theme</span>
              <select class="th-select" data-select="visuals.theme">${themeOpts}</select>
            </div>
            ${sw("Performance Mode (Low CPU)", "visuals.performanceMode")}
            ${sw("Menu Transparency", "visuals.menuTransparency")}
            ${sw("Status HUD", "visuals.statusHud")}
            ${sw("Active Module ArrayList", "visuals.arrayList")}
            ${sw("Coordinates & Biome", "visuals.coordsHud")}
            ${sw("Target HUD", "visuals.targetHud")}
            ${sw("Keystrokes HUD (WASD)", "visuals.keystrokesHud")}
            ${sw("Damage Vignette Flash", "visuals.damageVignette")}
            ${sw("Visual Aim Line", "visuals.visualAim")}
            ${sw("Predictive Lead Dot", "visuals.leadIndicator")}
            ${sw("Custom Crosshair", "visuals.customCrosshair")}
          </div>
          <div style="margin-top:10px;">
            <button class="th-btn secondary" id="th-reset-hud-btn">Reset HUD Positions</button>
          </div>
        </div>
        <div class="th-section">
          <div class="th-section-title">Camera &amp; Radar</div>
          <div class="th-grid">
            ${sw("Smooth Wheel Zoom", "visuals.smoothZoom")}
            ${sw("Reverse Zoom Direction", "visuals.reverseZoom")}
            ${sw("Corner Radar / Minimap", "visuals.radar")}
            <div class="th-row" data-search="radar size">
              <span class="th-label">Radar Size (px)</span>
              <div class="th-range-wrap">
                <input type="range" class="th-range" min="96" max="200" step="4" data-range="visuals.radarSize">
                <span class="th-range-val" data-range-val="visuals.radarSize"></span>
              </div>
            </div>
            <div class="th-row" data-search="radar range">
              <span class="th-label">Radar Range</span>
              <div class="th-range-wrap">
                <input type="range" class="th-range" min="500" max="2400" step="100" data-range="visuals.radarRange">
                <span class="th-range-val" data-range-val="visuals.radarRange"></span>
              </div>
            </div>
          </div>
        </div>
        <div class="th-section">
          <div class="th-section-title">Tracers</div>
          <div class="th-grid">
            ${sw("Enemy Tracers", "visuals.enemyTracers")}
            <div class="th-row" data-search="enemy color"><span class="th-label">Enemy Color</span><input type="color" class="th-color" data-color="visuals.enemyColor"></div>
            ${sw("Teammate Tracers", "visuals.teammateTracers")}
            <div class="th-row" data-search="teammate color"><span class="th-label">Teammate Color</span><input type="color" class="th-color" data-color="visuals.teammateColor"></div>
            ${sw("Tracer Dist & HP Badges", "visuals.tracerInfo")}
            ${sw("Rainbow Mode", "visuals.rainbowTracers")}
          </div>
        </div>
        <div class="th-section">
          <div class="th-section-title">World &amp; Atmosphere</div>
          <div class="th-grid">
            ${sw("Spinning Spikes", "visuals.spinningSpikes")}
            <div class="th-row" data-search="spin speed">
              <span class="th-label">Spin Speed</span>
              <div class="th-range-wrap">
                <input type="range" class="th-range" min="0.5" max="8" step="0.5" data-range="visuals.spikeSpinSpeed">
                <span class="th-range-val" data-range-val="visuals.spikeSpinSpeed"></span>
              </div>
            </div>
            ${sw("Night Mode + Stars", "visuals.nightMode")}
            ${sw("Winter Snow (Canvas)", "visuals.winterSnow")}
            ${sw("Kill Border Effect", "visuals.killEffect")}
            ${sw("Clean UI / Hide Ads", "visuals.cleanUi")}
          </div>
        </div>
      </div>
    `;
    }
    buildMultiboxTab() {
      const sw = (label, path) => `<div class="th-row" data-search="multibox ${label.toLowerCase()}"><span class="th-label">${label}</span><label class="th-switch"><input type="checkbox" data-setting="${path}"><span class="th-slider"></span></label></div>`;
      return `
      <div class="th-page" data-page="multibox">
        <h2>Multibox <span class="th-beta-pill" style="font-size:11px;">BETA</span></h2>
        <div class="th-page-sub">Synchronize multiple Sploop.io browser tabs locally via BroadcastChannel (no external server required).</div>
        <div class="th-beta-notice">
          <b>BETA Notice:</b> Open 2+ Sploop.io tabs in the same browser profile, join the same server, set one tab to <b>Master</b> and the others to <b>Slave</b> on the same channel name.
        </div>
        <div class="th-section">
          <div class="th-section-title">Live Multibox Status</div>
          <div class="th-dbg-grid" style="margin-bottom:10px;">
            <div class="th-dbg-stat"><div class="th-dbg-stat-k">This Tab ID</div><div class="th-dbg-stat-v">${escapeHtml(this.multibox.tabId)}</div></div>
            <div class="th-dbg-stat"><div class="th-dbg-stat-k">Active Role</div><div class="th-dbg-stat-v" id="th-mb-role">OFF</div></div>
            <div class="th-dbg-stat"><div class="th-dbg-stat-k">Connected Peers</div><div class="th-dbg-stat-v" id="th-mb-peers">0</div></div>
          </div>
          <button class="th-btn secondary" id="th-mb-ping-btn">Send Test Sync Ping</button>
        </div>
        <div class="th-section">
          <div class="th-section-title">Connection &amp; Role</div>
          <div class="th-grid">
            ${sw("Enable Multibox (BETA)", "multibox.enabled")}
            <div class="th-row" data-search="multibox role">
              <span class="th-label">Tab Role</span>
              <select class="th-select" data-select="multibox.role">
                <option value="master">Master (Controller)</option>
                <option value="slave">Slave (Follower)</option>
              </select>
            </div>
            <div class="th-row" data-search="multibox channel">
              <span class="th-label">Channel Name</span>
              <input type="text" class="th-input" style="width:155px;" maxlength="24" data-text="multibox.channel">
            </div>
            <div class="th-row" data-search="multibox follow distance">
              <span class="th-label">Follow Distance</span>
              <div class="th-range-wrap">
                <input type="range" class="th-range" min="40" max="350" step="10" data-range="multibox.followDistance">
                <span class="th-range-val" data-range-val="multibox.followDistance"></span>
              </div>
            </div>
          </div>
        </div>
        <div class="th-section">
          <div class="th-section-title">Sync Modules</div>
          <div class="th-grid">
            ${sw("Follow Master Position", "multibox.followMaster")}
            ${sw("Sync Raw Movement", "multibox.syncMove")}
            ${sw("Sync Aim & Attack", "multibox.syncAttack")}
            ${sw("Sync Place & Heal", "multibox.syncPlace")}
            ${sw("Sync Hats", "multibox.syncHats")}
            ${sw("Sync Chat", "multibox.syncChat")}
          </div>
        </div>
      </div>
    `;
    }
    buildMiscTab() {
      const sw = (label, path) => `<div class="th-row" data-search="${label.toLowerCase()}"><span class="th-label">${label}</span><label class="th-switch"><input type="checkbox" data-setting="${path}"><span class="th-slider"></span></label></div>`;
      return `
      <div class="th-page" data-page="misc">
        <h2>Misc</h2>
        <div class="th-page-sub">Auto Updater, Auto Upgrade Path, lowercase // commands, and settings backup.</div>
        <div class="th-section">
          <div class="th-section-title">Auto Updater</div>
          <div class="th-grid">
            ${sw("Auto Check Updates on Start", "misc.autoCheckUpdates")}
            <div class="th-row">
              <span class="th-label" id="th-update-status-txt" style="color:var(--th-muted);">Current: v${VERSION}</span>
              <button class="th-btn" id="th-check-update-btn">Check Now</button>
            </div>
          </div>
        </div>
        <div class="th-section">
          <div class="th-section-title">Automation &amp; Privacy</div>
          <div class="th-grid">
            <div class="th-row" data-search="auto upgrade path">
              <span class="th-label">Auto Upgrade Path</span>
              <select class="th-select" data-select="misc.autoUpgradePath">
                <option value="none">Disabled</option>
                <option value="katana_musket">Katana + Musket</option>
                <option value="katana_hammer">Katana + Hammer</option>
                <option value="naginata_musket">Naginata + Musket</option>
                <option value="stick_shield">Stick + Shield</option>
              </select>
            </div>
            ${sw("Auto Spawn", "misc.autoSpawn")}
            <div class="th-row" data-search="auto spawn delay">
              <span class="th-label">Auto Spawn Delay (ms)</span>
              <div class="th-range-wrap">
                <input type="range" class="th-range" min="100" max="2000" step="50" data-range="misc.autoSpawnDelay">
                <span class="th-range-val" data-range-val="misc.autoSpawnDelay"></span>
              </div>
            </div>
            ${sw("Auto Accept Clan Requests", "misc.autoAcceptClan")}
            ${sw("Anti-AFK Nudge", "misc.antiAfk")}
            ${sw("Streamer / Privacy Mode", "misc.streamerMode")}
            ${sw("Hide Game Chat Box", "misc.hideGameChat")}
            ${sw("PPS Kick Protection", "misc.ppsGuard")}
            ${sw("Toast Notifications", "misc.notifications")}
          </div>
        </div>
        <div class="th-section">
          <div class="th-section-title">Chat</div>
          <div class="th-grid one-col">
            ${sw("Kill Chat ({KILL}, {NAME})", "misc.killChat")}
            <div class="th-row" data-search="kill message">
              <span class="th-label">Kill Message</span>
              <input type="text" class="th-input" maxlength="35" data-text="misc.killMessage">
            </div>
            ${sw("Auto Chat (Rotating)", "misc.autoChat")}
            <div class="th-row" data-search="auto chat 1">
              <span class="th-label">Auto Chat #1</span>
              <input type="text" class="th-input" maxlength="35" data-autochat="0">
            </div>
            <div class="th-row" data-search="auto chat 2">
              <span class="th-label">Auto Chat #2</span>
              <input type="text" class="th-input" maxlength="35" data-autochat="1">
            </div>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin:12px 0 6px;">
            <span class="th-label" style="font-weight:700;">Live Chat Log</span>
            <div style="display:flex;gap:6px;">
              <button class="th-btn secondary" id="th-chat-copy" style="height:24px;font-size:11px;">Copy Log</button>
              <button class="th-btn secondary" id="th-chat-clear" style="height:24px;font-size:11px;">Clear</button>
            </div>
          </div>
          <div class="th-pkt-log" id="th-chat-log" style="max-height:140px;">No chat messages yet...</div>
        </div>
        <div class="th-section">
          <div class="th-section-title">Settings Profile</div>
          <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
            <button class="th-btn" id="th-export-btn">Export JSON</button>
            <button class="th-btn secondary" id="th-import-btn">Import JSON</button>
            <input type="file" id="th-import-file" accept=".json" style="display:none;">
            <button class="th-btn danger" id="th-reset-btn">Reset Defaults</button>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="th-btn secondary" data-prof-save="1" style="height:28px;font-size:11px;">Save Slot 1</button>
            <button class="th-btn secondary" data-prof-load="1" style="height:28px;font-size:11px;">Load Slot 1</button>
            <button class="th-btn secondary" data-prof-save="2" style="height:28px;font-size:11px;">Save Slot 2</button>
            <button class="th-btn secondary" data-prof-load="2" style="height:28px;font-size:11px;">Load Slot 2</button>
            <button class="th-btn secondary" data-prof-save="3" style="height:28px;font-size:11px;">Save Slot 3</button>
            <button class="th-btn secondary" data-prof-load="3" style="height:28px;font-size:11px;">Load Slot 3</button>
          </div>
        </div>
      </div>
    `;
    }
    buildDebugTab() {
      const sw = (label, path) => `<div class="th-row" data-search="${label.toLowerCase()}"><span class="th-label">${label}</span><label class="th-switch"><input type="checkbox" data-setting="${path}"><span class="th-slider"></span></label></div>`;
      return `
      <div class="th-page" data-page="debug">
        <h2>Debug &amp; Modder Tools</h2>
        <div class="th-page-sub">Powered by sploop.io-api v2 PacketDebugger &amp; OverlayRenderer. Console handle: window.Thalor</div>
        <div class="th-section">
          <div class="th-section-title">Debug Canvas Overlays</div>
          <div class="th-grid">
            ${sw("Enemy Hitboxes & HP Bars", "debug.showHitboxes")}
            ${sw("Range Rings (65 / 165 / 200)", "debug.showRangeRings")}
            ${sw("Entity ID & Velocity Labels", "debug.showEntityLabels")}
            ${sw("Enemy Velocity Vectors", "debug.showVelocityVectors")}
            ${sw("Capture Packet Log", "debug.logPackets")}
          </div>
        </div>
        <div class="th-section">
          <div class="th-section-title">Live State &amp; Weapon-Bar Inspector</div>
          <div class="th-dbg-grid">
            <div class="th-dbg-stat"><div class="th-dbg-stat-k">Player ID / Pos</div><div class="th-dbg-stat-v" id="th-dbg-pos">--</div></div>
            <div class="th-dbg-stat"><div class="th-dbg-stat-k">Active Weapon</div><div class="th-dbg-stat-v" id="th-dbg-wep">--</div></div>
            <div class="th-dbg-stat"><div class="th-dbg-stat-k">ItemBar (Pri / Sec)</div><div class="th-dbg-stat-v" id="th-dbg-bar">--</div></div>
            <div class="th-dbg-stat"><div class="th-dbg-stat-k">Entities / Enemies</div><div class="th-dbg-stat-v" id="th-dbg-ents">--</div></div>
            <div class="th-dbg-stat"><div class="th-dbg-stat-k">Nearest Enemy Vel</div><div class="th-dbg-stat-v" id="th-dbg-vel">--</div></div>
            <div class="th-dbg-stat"><div class="th-dbg-stat-k">PacketDebugger I/O</div><div class="th-dbg-stat-v" id="th-dbg-pkts">0 / 0</div></div>
          </div>
        </div>
        <div class="th-section">
          <div class="th-section-title">
            <span>Live WebSocket Packet Logger</span>
            <div style="display:flex;gap:6px;">
              <button class="th-btn secondary" id="th-pkt-filter" style="height:24px;font-size:11px;">Filter: ALL</button>
              <button class="th-btn secondary" id="th-pkt-pause" style="height:24px;font-size:11px;">Pause</button>
              <button class="th-btn secondary" id="th-pkt-clear" style="height:24px;font-size:11px;">Clear</button>
              <button class="th-btn secondary" id="th-pkt-export" style="height:24px;font-size:11px;">Export Dump</button>
              <button class="th-btn" id="th-selftest-btn" style="height:24px;font-size:11px;">Self-Test</button>
            </div>
          </div>
          <div class="th-pkt-log" id="th-pkt-log">Waiting for WebSocket traffic...</div>
        </div>
      </div>
    `;
    }
    buildChangelogTab() {
      const blocks = CHANGELOG.map(
        (entry) => `
        <div class="th-section">
          <div class="th-section-title">v${escapeHtml(entry.version)} &mdash; ${escapeHtml(entry.date)}</div>
          <ul class="th-changelog-list">
            ${entry.changes.map((c) => `<li>${escapeHtml(c)}</li>`).join("")}
          </ul>
        </div>
      `
      ).join("");
      return `
      <div class="th-page" data-page="changelog">
        <h2>Changelog</h2>
        <div class="th-page-sub">Release history for Thalor [Sploop.io].</div>
        ${blocks}
      </div>
    `;
    }
    buildBugReportTab() {
      return `
      <div class="th-page" data-page="bugs">
        <h2>Bug Report</h2>
        <div class="th-page-sub">Report a bug on GitHub with optional diagnostic info (no tokens or private chat included).</div>
        <div class="th-section">
          <div class="th-section-title">Report Details</div>
          <div class="th-grid one-col">
            <div class="th-row" data-search="bug report title">
              <span class="th-label">Short Title</span>
              <input type="text" class="th-input" id="th-bug-title" maxlength="100" placeholder="e.g. AutoBreak shot an arrow in trap">
            </div>
            <div class="th-row" data-search="bug report category">
              <span class="th-label">Category</span>
              <select class="th-select" id="th-bug-category">
                <option value="Combat / Trap">Combat / Trap</option>
                <option value="AutoHeal / Shame">AutoHeal / Shame</option>
                <option value="Weapons / Keybinds">Weapons / Keybinds</option>
                <option value="Visuals / UI">Visuals / UI</option>
                <option value="Performance">Performance</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div style="display:flex;flex-direction:column;gap:6px;padding:6px 0;">
              <span class="th-label">What happened &amp; steps to reproduce</span>
              <textarea id="th-bug-desc" rows="5" placeholder="Describe what happened, what you were holding, and what you expected..." style="width:100%;box-sizing:border-box;background:rgba(255,255,255,0.04);color:var(--th-text);border:1px solid var(--th-border);border-radius:8px;padding:10px;font-family:inherit;font-size:12.5px;resize:vertical;"></textarea>
            </div>
            <div class="th-row" data-search="attach diagnostics">
              <span class="th-label">Attach Diagnostic Snapshot (version, flags, weapons, last 15 packet headers)</span>
              <label class="th-switch"><input type="checkbox" id="th-bug-diag" checked><span class="th-slider"></span></label>
            </div>
          </div>
          <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:12px;">
            <button class="th-btn" id="th-bug-github-btn">Open GitHub Issue</button>
            <button class="th-btn secondary" id="th-bug-copy-btn">Copy Markdown Report</button>
          </div>
        </div>
      </div>
    `;
    }
    buildCreditsTab() {
      return `
      <div class="th-page" data-page="credits">
        <h2>Credits</h2>
        <div class="th-page-sub">Thalor for Sploop.io \u2014 Open-source MIT userscript powered by sploop.io-api v2.</div>
        <div class="th-section">
          <div class="th-section-title">Project</div>
          <div class="th-row"><span class="th-label">Mod Name</span><span class="th-label" style="color:var(--th-accent-hi);">Thalor [Sploop.io]</span></div>
          <div class="th-row"><span class="th-label">Version</span><span class="th-label">v${VERSION}</span></div>
          <div class="th-row"><span class="th-label">SDK</span><a href="https://github.com/watispro1/sploop.io-api" target="_blank" style="color:var(--th-accent-hi);font-size:12.5px;text-decoration:none;">watispro1/sploop.io-api (v2.0.0)</a></div>
          <div class="th-row"><span class="th-label">GitHub</span><a href="https://github.com/watispro1/Thalor-for-sploop.io" target="_blank" style="color:var(--th-accent-hi);font-size:12.5px;text-decoration:none;">watispro1/Thalor-for-sploop.io</a></div>
        </div>
        <div class="th-section">
          <div class="th-section-title">Inspirations &amp; Attribution</div>
          <div class="th-row"><span class="th-label">Dsync Client</span><span class="th-label" style="color:#94a3b8;">Murka007 (MIT)</span></div>
          <div class="th-row"><span class="th-label">Lovey Mod</span><span class="th-label" style="color:#94a3b8;">Ilyax, Bianos, Emre (MIT)</span></div>
        </div>
      </div>
    `;
    }
    runSelfTest() {
      const [lo, hi] = encodeAngle162(Math.PI / 2);
      const decoded = (hi << 8 | lo) / 65535 * Math.PI * 2 - Math.PI;
      const angleOk = Math.abs(decoded - Math.PI / 2) < 0.01;
      const shadowOk = Boolean(this.shadow && this.host?.shadowRoot);
      const apiV2Ok = Boolean(this.api.stats && this.api.debugger && this.api.theme);
      const results = [
        `Angle16: ${angleOk ? "PASS" : "FAIL"}`,
        `ShadowDOM: ${shadowOk ? "PASS" : "FAIL"}`,
        `WS: ${this.protocol.isConnected() ? "CONNECTED" : "WAITING"}`,
        `ItemBar: ${this.state.itemBar.primary}/${this.state.itemBar.secondary}`
      ];
      this.notify(angleOk && shadowOk && apiV2Ok ? "info" : "error", "Self-Test Complete", results.join(" | "), 4500);
    }
    bindMenuEvents() {
      const root = this.menuRoot;
      root.querySelector("#th-close-btn")?.addEventListener("click", () => this.toggleMenu());
      root.addEventListener("click", (e) => {
        if (e.target === root) this.toggleMenu();
      });
      root.querySelectorAll(".th-nav-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const searchEl = root.querySelector("#th-search-input");
          if (searchEl && searchEl.value) {
            searchEl.value = "";
            root.querySelectorAll(".th-row[data-search]").forEach((r) => r.classList.remove("hidden"));
            root.querySelectorAll(".th-page").forEach((p) => p.classList.remove("search-match"));
          }
          root.querySelectorAll(".th-nav-btn").forEach((b) => b.classList.remove("active"));
          root.querySelectorAll(".th-page").forEach((p) => p.classList.remove("active"));
          btn.classList.add("active");
          const page = root.querySelector(`.th-page[data-page="${btn.dataset.tab}"]`);
          page?.classList.add("active");
        });
      });
      const searchInput = root.querySelector("#th-search-input");
      searchInput?.addEventListener("input", () => {
        const q = searchInput.value.trim().toLowerCase();
        if (!q) {
          root.querySelectorAll(".th-row[data-search]").forEach((row) => row.classList.remove("hidden"));
          root.querySelectorAll(".th-page").forEach((p) => p.classList.remove("search-match"));
          return;
        }
        root.querySelectorAll(".th-page").forEach((page) => {
          let hasMatch = false;
          page.querySelectorAll(".th-row[data-search]").forEach((row) => {
            const match = row.dataset.search.includes(q);
            row.classList.toggle("hidden", !match);
            if (match) hasMatch = true;
          });
          page.classList.toggle("search-match", hasMatch);
        });
      });
      root.querySelector("#th-quick-legit")?.addEventListener("click", () => {
        const s = this.getSettings();
        s.combat.legitMode = !s.combat.legitMode;
        this.persistSettings();
        this.syncAllUi();
      });
      root.querySelector("#th-quick-perf")?.addEventListener("click", () => {
        const s = this.getSettings();
        s.visuals.performanceMode = !s.visuals.performanceMode;
        this.persistSettings();
        this.syncAllUi();
      });
      root.querySelector("#th-reset-stats-btn")?.addEventListener("click", () => {
        this.api.stats.resetSession();
        this.notify("info", "Session Stats", "Reset session kills, deaths, and streaks.", 2e3);
      });
      root.querySelectorAll("button[data-preset]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const preset = btn.dataset.preset;
          applyPreset(this.getSettings(), preset);
          this.persistSettings();
          this.syncAllUi();
          this.notify("info", "Preset Applied", `Switched to ${btn.textContent} preset.`, 2200);
        });
      });
      root.querySelectorAll(".th-keybtn").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          if (this.rebindingButton) {
            this.rebindingButton.classList.remove("listening");
            this.rebindingButton.textContent = formatKey(this.getSettings().keybinds[this.rebindingButton.dataset.keybind] || "");
          }
          this.rebindingButton = btn;
          btn.classList.add("listening");
          btn.textContent = "PRESS KEY...";
        });
      });
      root.querySelectorAll("input[data-setting]").forEach((input) => {
        input.addEventListener("change", () => {
          const path = input.dataset.setting;
          setByPath(this.getSettings(), path, input.checked);
          this.persistSettings();
          if (path.startsWith("multibox.")) this.multibox.syncChannel();
          if (path === "debug.logPackets") {
            if (input.checked) this.api.debugger.start();
            else this.api.debugger.stop();
          }
          this.syncAllUi();
        });
      });
      root.querySelectorAll("select[data-select]").forEach((sel) => {
        sel.addEventListener("change", () => {
          setByPath(this.getSettings(), sel.dataset.select, sel.value);
          if (sel.dataset.select === "visuals.theme") this.applyTheme();
          if (sel.dataset.select.startsWith("multibox.")) this.multibox.syncChannel();
          this.persistSettings();
        });
      });
      root.querySelectorAll("input[data-range]").forEach((input) => {
        input.addEventListener("input", () => {
          const val = Number(input.value);
          const path = input.dataset.range;
          setByPath(this.getSettings(), path, val);
          const lbl = root.querySelector(`[data-range-val="${path}"]`);
          if (lbl) lbl.textContent = String(val);
          this.persistSettings();
        });
      });
      root.querySelectorAll("input[data-color]").forEach((input) => {
        input.addEventListener("input", () => {
          setByPath(this.getSettings(), input.dataset.color, input.value);
          this.persistSettings();
        });
      });
      root.querySelectorAll("input[data-text]").forEach((input) => {
        input.addEventListener("input", () => {
          setByPath(this.getSettings(), input.dataset.text, input.value);
          if (input.dataset.text === "multibox.channel") this.multibox.syncChannel();
          this.persistSettings();
        });
      });
      root.querySelectorAll("input[data-autochat]").forEach((input) => {
        input.addEventListener("input", () => {
          const idx = Number(input.dataset.autochat);
          this.getSettings().misc.autoChatMessages[idx] = input.value;
          this.persistSettings();
        });
      });
      root.querySelectorAll("button[data-prof-save]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const slot = Number(btn.dataset.profSave);
          saveProfile(this.api.storage, slot, this.getSettings());
          this.notify("info", "Profile Saved", `Saved current config to Slot ${slot}.`, 2e3);
        });
      });
      root.querySelectorAll("button[data-prof-load]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const slot = Number(btn.dataset.profLoad);
          const loaded = loadProfile(this.api.storage, slot);
          if (!loaded) {
            this.notify("warning", "Profile Empty", `No config saved in Slot ${slot} yet.`, 2e3);
            return;
          }
          this.replaceSettings(loaded);
          this.notify("info", "Profile Loaded", `Loaded config from Slot ${slot}.`, 2e3);
        });
      });
      root.querySelector("#th-reset-hud-btn")?.addEventListener("click", () => {
        const s = this.getSettings();
        s.visuals.hudPos = { x: 14, y: 14 };
        s.visuals.targetPos = { x: null, y: null };
        if (this.statusHud) {
          this.statusHud.style.left = "14px";
          this.statusHud.style.top = "14px";
        }
        if (this.targetHud) {
          this.targetHud.style.left = "50%";
          this.targetHud.style.top = "14px";
          this.targetHud.style.transform = "translateX(-50%)";
        }
        this.persistSettings();
        this.notify("info", "HUD Reset", "Restored default HUD positions.", 2e3);
      });
      root.querySelector("#th-mb-ping-btn")?.addEventListener("click", () => this.multibox.sendTestPing());
      root.querySelector("#th-check-update-btn")?.addEventListener("click", async () => {
        const txt = this.$("#th-update-status-txt");
        if (txt) txt.textContent = "Checking GitHub...";
        const res = await this.onCheckUpdate();
        this.showUpdateStatus(res);
      });
      const filterBtn = root.querySelector("#th-pkt-filter");
      filterBtn?.addEventListener("click", () => {
        const order = ["all", "in", "out"];
        this.packetFilter = order[(order.indexOf(this.packetFilter) + 1) % order.length];
        filterBtn.textContent = `Filter: ${this.packetFilter.toUpperCase()}`;
        this.lastPacketKey = "";
      });
      const pauseBtn = root.querySelector("#th-pkt-pause");
      pauseBtn?.addEventListener("click", () => {
        this.state.packetLogPaused = !this.state.packetLogPaused;
        pauseBtn.textContent = this.state.packetLogPaused ? "Resume" : "Pause";
      });
      root.querySelector("#th-pkt-clear")?.addEventListener("click", () => {
        this.state.packetLog = [];
        this.api.debugger.clear();
        this.lastPacketKey = "";
        const logEl = this.$("#th-pkt-log");
        if (logEl) logEl.textContent = "Log cleared.";
      });
      root.querySelector("#th-chat-clear")?.addEventListener("click", () => {
        this.state.chatLog = [];
        this.lastChatKey = "";
        const chatEl = this.$("#th-chat-log");
        if (chatEl) chatEl.textContent = "Chat log cleared.";
      });
      root.querySelector("#th-chat-copy")?.addEventListener("click", async () => {
        if (this.state.chatLog.length === 0) {
          this.notify("warning", "Chat Log", "No messages to copy yet.", 1800);
          return;
        }
        const lines = this.state.chatLog.map((m) => `[${new Date(m.time).toLocaleTimeString()}] ${m.senderName}: ${m.text}`).join("\n");
        try {
          await navigator.clipboard.writeText(lines);
          this.notify("info", "Chat Log", `Copied ${this.state.chatLog.length} messages.`, 2e3);
        } catch {
          this.notify("warning", "Clipboard Blocked", "Could not copy chat log.", 2200);
        }
      });
      root.querySelector("#th-pkt-export")?.addEventListener("click", () => {
        const json = this.api.debugger.exportJSON();
        const blob = new Blob([json], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "thalor-packet-dump.json";
        a.click();
        URL.revokeObjectURL(url);
        this.notify("info", "Packet Dump", "Exported thalor-packet-dump.json", 2200);
      });
      const readBugInput = () => ({
        title: root.querySelector("#th-bug-title")?.value || "",
        category: root.querySelector("#th-bug-category")?.value || "Other",
        description: root.querySelector("#th-bug-desc")?.value || "",
        includeDiagnostics: Boolean(root.querySelector("#th-bug-diag")?.checked),
        state: this.state,
        settings: this.getSettings()
      });
      root.querySelector("#th-bug-github-btn")?.addEventListener("click", () => {
        const url = buildGitHubIssueUrl(readBugInput());
        window.open(url, "_blank", "noopener,noreferrer");
        this.notify("info", "Bug Report", "Opened pre-filled GitHub issue in a new tab.", 2500);
      });
      root.querySelector("#th-bug-copy-btn")?.addEventListener("click", async () => {
        const md = buildBugReportMarkdown(readBugInput());
        try {
          await navigator.clipboard.writeText(md);
          this.notify("info", "Copied", "Bug report Markdown copied to clipboard.", 2200);
        } catch {
          this.notify("warning", "Clipboard Blocked", "Copy failed \u2014 use Open GitHub Issue instead.", 2600);
        }
      });
      root.querySelector("#th-selftest-btn")?.addEventListener("click", () => this.runSelfTest());
      root.querySelector("#th-export-btn")?.addEventListener("click", () => {
        const blob = new Blob([JSON.stringify(this.getSettings(), null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "thalor-settings.json";
        a.click();
        URL.revokeObjectURL(url);
        this.notify("info", "Exported", "Saved thalor-settings.json", 2200);
      });
      const fileInput = root.querySelector("#th-import-file");
      root.querySelector("#th-import-btn")?.addEventListener("click", () => fileInput?.click());
      fileInput?.addEventListener("change", (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const imported = JSON.parse(String(reader.result));
            const merged = sanitizeSettings(
              deepMerge(
                cloneSettings(DEFAULT_SETTINGS),
                imported
              )
            );
            this.replaceSettings(merged);
            this.persistSettings();
            this.applyTheme();
            this.multibox.syncChannel();
            this.syncAllUi();
            this.notify("info", "Imported", "Settings profile loaded!", 2500);
          } catch {
            this.notify("error", "Import Failed", "Invalid JSON settings file.", 3e3);
          }
        };
        reader.readAsText(file);
        fileInput.value = "";
      });
      root.querySelector("#th-reset-btn")?.addEventListener("click", () => {
        this.replaceSettings(this.resetAllSettings());
        this.applyTheme();
        this.multibox.syncChannel();
        this.syncAllUi();
        this.notify("warning", "Settings Reset", "Restored all Thalor defaults.", 2500);
      });
    }
    syncAllUi() {
      if (!this.menuRoot) return;
      const root = this.menuRoot;
      const settings = this.getSettings();
      this.host?.classList.toggle("perf-mode", !!settings.visuals.performanceMode);
      root.querySelector("#thalor-menu")?.classList.toggle("transparent", !!settings.visuals.menuTransparency);
      root.querySelector("#th-quick-legit")?.classList.toggle("on", !!settings.combat.legitMode);
      root.querySelector("#th-quick-perf")?.classList.toggle("on", !!settings.visuals.performanceMode);
      root.querySelectorAll("input[data-setting]").forEach((input) => {
        input.checked = Boolean(getByPath(settings, input.dataset.setting));
      });
      root.querySelectorAll("select[data-select]").forEach((sel) => {
        sel.value = String(getByPath(settings, sel.dataset.select) ?? "");
      });
      root.querySelectorAll("input[data-range]").forEach((input) => {
        const val = getByPath(settings, input.dataset.range);
        input.value = String(val ?? "");
        const lbl = root.querySelector(`[data-range-val="${input.dataset.range}"]`);
        if (lbl) lbl.textContent = String(val ?? "");
      });
      root.querySelectorAll("input[data-color]").forEach((input) => {
        input.value = String(getByPath(settings, input.dataset.color) ?? "#ffffff");
      });
      root.querySelectorAll("input[data-text]").forEach((input) => {
        input.value = String(getByPath(settings, input.dataset.text) ?? "");
      });
      root.querySelectorAll("input[data-autochat]").forEach((input) => {
        input.value = settings.misc.autoChatMessages[Number(input.dataset.autochat)] || "";
      });
      root.querySelectorAll(".th-keybtn").forEach((btn) => {
        btn.textContent = formatKey(settings.keybinds[btn.dataset.keybind] || "");
      });
      this.nightOverlay?.classList.toggle("active", !!settings.visuals.nightMode);
      if (this.statusHud) {
        this.statusHud.style.display = settings.visuals.statusHud ? "block" : "none";
      }
      if (this.keystrokesHud) {
        this.keystrokesHud.style.display = settings.visuals.keystrokesHud ? "flex" : "none";
      }
      if (this.hudRefs?.coords) {
        this.hudRefs.coords.style.display = settings.visuals.coordsHud ? "block" : "none";
      }
      if (this.hudRefs?.arrList && this.hudRefs?.arrDiv) {
        const showArr = settings.visuals.arrayList && !settings.combat.legitMode;
        this.hudRefs.arrList.style.display = showArr ? "flex" : "none";
        this.hudRefs.arrDiv.style.display = showArr ? "block" : "none";
      }
      const chatWrap = document.getElementById("chat-wrapper");
      if (chatWrap) {
        chatWrap.style.visibility = settings.misc.hideGameChat ? "hidden" : "";
      }
    }
    updateDynamicHud() {
      const refs = this.hudRefs;
      if (!refs) return;
      const settings = this.getSettings();
      const cps = pruneTimestamps(this.state.stats.cpsTimestamps);
      const pps = pruneTimestamps(this.state.stats.ppsTimestamps);
      if (refs.fps) {
        refs.fps.textContent = `FPS: ${this.state.stats.fps}`;
        refs.fps.style.color = this.state.stats.fps >= 50 ? "#4ade80" : this.state.stats.fps >= 30 ? "#f59e0b" : "#ef4444";
      }
      if (refs.ping) {
        refs.ping.textContent = `Ping: ${this.state.stats.ping}ms`;
        refs.ping.style.color = this.state.stats.ping < 60 ? "#4ade80" : this.state.stats.ping < 130 ? "#f59e0b" : "#ef4444";
      }
      if (refs.cps) refs.cps.textContent = `CPS: ${cps}`;
      if (refs.pps) refs.pps.textContent = `PPS: ${pps}`;
      if (refs.kills) refs.kills.textContent = `Kills: ${this.state.player.kills}`;
      if (refs.hatCur) refs.hatCur.textContent = `Hat: ${HAT_NAMES[this.state.player.currentHat] || "None"}`;
      if (settings.visuals.coordsHud && refs.coords) {
        if (!this.state.player.alive) {
          refs.coords.textContent = "spawn to track coords";
        } else {
          const biome = getBiomeName(this.state.player.y);
          const zoomStr = settings.visuals.smoothZoom ? ` \u2022 ${Math.round(this.state.zoom.current * 100)}%` : "";
          refs.coords.textContent = settings.misc.streamerMode ? `biome: ${biome}${zoomStr}` : `x: ${Math.round(this.state.player.x)}  y: ${Math.round(this.state.player.y)} \u2022 ${biome}${zoomStr}`;
        }
      }
      if (refs.mode) {
        if (settings.multibox.enabled) {
          refs.mode.textContent = `MB:${settings.multibox.role.toUpperCase()}`;
          refs.mode.style.color = "#fcd34d";
        } else {
          refs.mode.textContent = settings.combat.legitMode ? "LEGIT" : "RAGE";
          refs.mode.style.color = settings.combat.legitMode ? "#4ade80" : "var(--th-accent-hi)";
        }
      }
      if (refs.cdBar && refs.cdTxt) {
        const prog = this.protocol.hatCooldownProgress();
        refs.cdBar.style.width = `${Math.round(prog * 100)}%`;
        refs.cdTxt.textContent = prog >= 1 ? "READY" : `${((1 - prog) * (HAT_COOLDOWN_MS / 1e3)).toFixed(1)}s`;
        refs.cdTxt.style.color = prog >= 1 ? "#4ade80" : "#f59e0b";
      }
      if (settings.visuals.keystrokesHud) {
        refs.ksW?.classList.toggle("active", this.state.keysDown.w);
        refs.ksA?.classList.toggle("active", this.state.keysDown.a);
        refs.ksS?.classList.toggle("active", this.state.keysDown.s);
        refs.ksD?.classList.toggle("active", this.state.keysDown.d);
        refs.ksLmb?.classList.toggle("active", this.state.keysDown.lmb);
        refs.ksRmb?.classList.toggle("active", this.state.keysDown.rmb);
      }
      if (refs.arrList && settings.visuals.arrayList && !settings.combat.legitMode) {
        const active = [];
        if (settings.combat.autoHeal) active.push("Auto Heal");
        if (settings.combat.antiSync) active.push("Anti-Sync");
        if (settings.combat.autoBreakTrap) active.push("Auto Break Trap");
        if (settings.combat.autoPlacer) active.push("Auto Placer");
        if (settings.combat.autoReplacer) active.push("Auto Replacer");
        if (settings.combat.autoTurret) active.push("Auto Turret");
        if (settings.combat.antiBoost) active.push("Anti-Boost");
        if (settings.combat.musketSync) active.push("Musket Sync");
        if (settings.combat.naginataSync) active.push("Naginata Sync");
        if (settings.combat.autoJungle) active.push("Auto Jungle");
        if (settings.combat.autoBoostChase) active.push("Auto Boost");
        if (settings.combat.autoScuba) active.push("Auto Scuba");
        if (settings.combat.autoImmunity) active.push("Auto Immunity");
        if (settings.combat.bullspam) active.push("Bullspam");
        if (settings.combat.aimbot) active.push("Aimbot");
        if (settings.multibox.enabled) active.push("Multibox (BETA)");
        if (settings.visuals.nightMode) active.push("Night Mode");
        const key = active.join("|");
        if (key !== this.lastArrayKey) {
          this.lastArrayKey = key;
          refs.arrList.innerHTML = active.length > 0 ? active.map((name) => `<span class="th-mod-on">&bull; ${name}</span>`).join("") : `<span class="th-mod-off">No active modules</span>`;
        }
      }
      if (this.targetHud) {
        const enemy = this.state.nearestEnemy;
        const dist = enemy ? Math.hypot(enemy.x - this.state.player.x, enemy.y - this.state.player.y) : Infinity;
        if (settings.visuals.targetHud && this.state.player.alive && enemy && dist <= 420) {
          this.targetHud.classList.add("visible");
          const hp = Math.max(0, Math.min(100, Math.round(enemy.health || 0)));
          if (refs.tName) refs.tName.textContent = settings.misc.streamerMode ? "Enemy" : enemy.name || `Enemy #${enemy.id}`;
          const trappedEnemy = isEnemyInAllyTrap(this.state, enemy);
          const myHp = Math.round(this.state.player.health || 0);
          const tied = myHp === hp;
          const winning = myHp > hp;
          if (refs.tStatus) {
            refs.tStatus.textContent = trappedEnemy ? "TRAPPED" : tied ? "Tie" : winning ? "Winning" : "Losing";
            refs.tStatus.style.color = trappedEnemy || tied ? "#fbbf24" : winning ? "#4ade80" : "#ef4444";
          }
          if (refs.tHp) refs.tHp.style.width = `${hp}%`;
          if (refs.tDist) refs.tDist.textContent = `Dist: ${Math.round(dist)} \u2022 ${WEAPON_NAMES[enemy.weapon] || "Unknown"}`;
          if (refs.tHat) refs.tHat.textContent = `Hat: ${HAT_NAMES[enemy.hat] || "None"}`;
          if (refs.tHpVal) refs.tHpVal.textContent = `${hp} HP`;
        } else {
          this.targetHud.classList.remove("visible");
        }
      }
      if (this.state.menuOpen) {
        if (refs.headerWs) {
          const connected = this.protocol.isConnected();
          refs.headerWs.textContent = connected ? "WS: CONNECTED" : "WS: WAITING";
          refs.headerWs.style.color = connected ? "#4ade80" : "#f59e0b";
        }
        const snap = this.api.stats.getSnapshot();
        if (refs.headerKd) {
          refs.headerKd.textContent = `K/D ${snap.kdRatio} \u2022 Streak ${snap.currentStreak}`;
        }
        const setM = (sel, val) => {
          const el = this.$(sel);
          if (el) el.textContent = val;
        };
        setM("#th-st-kd", `${snap.kills} / ${snap.deaths}`);
        setM("#th-st-ratio", snap.kdRatio.toFixed(2));
        setM("#th-st-streak", `${snap.currentStreak} / ${snap.bestStreak}`);
        setM("#th-st-alltime", String(snap.allTimeKills));
        setM("#th-mb-role", settings.multibox.enabled ? settings.multibox.role.toUpperCase() : "OFF");
        setM("#th-mb-peers", String(this.multibox.getPeers().length));
        setM("#th-dbg-pos", `#${this.state.player.id} (${Math.round(this.state.player.x)}, ${Math.round(this.state.player.y)})`);
        setM("#th-dbg-wep", `${WEAPON_NAMES[this.state.player.weapon] || this.state.player.weapon} (id=${this.state.player.weapon})`);
        const pName = WEAPON_NAMES[this.state.itemBar.primary] || String(this.state.itemBar.primary);
        const sName = this.state.itemBar.secondary === -1 ? "None" : WEAPON_NAMES[this.state.itemBar.secondary] || String(this.state.itemBar.secondary);
        setM("#th-dbg-bar", `${pName} / ${sName}`);
        setM("#th-dbg-ents", `${this.state.entities.size} total / ${this.state.enemiesList.length} enemies`);
        const ne = this.state.nearestEnemy;
        setM("#th-dbg-vel", ne ? `(${ne.vx.toFixed(1)}, ${ne.vy.toFixed(1)})` : "None");
        const dbgStats = this.api.debugger.getStats();
        setM("#th-dbg-pkts", `${dbgStats.totalIn} in / ${dbgStats.totalOut} out`);
        const logEl = this.$("#th-pkt-log");
        if (logEl) {
          const filtered = this.packetFilter === "all" ? this.state.packetLog : this.state.packetLog.filter((p) => p.direction === this.packetFilter);
          const last = filtered[filtered.length - 1];
          const pktKey = `${this.packetFilter}:${filtered.length}:${last?.time ?? 0}`;
          if (filtered.length > 0 && pktKey !== this.lastPacketKey) {
            this.lastPacketKey = pktKey;
            logEl.innerHTML = filtered.slice(-30).reverse().map(
              (p) => `<div><span class="${p.direction === "in" ? "th-pkt-in" : "th-pkt-out"}">[${p.direction.toUpperCase()}]</span> op=${p.opcode} <b>${escapeHtml(p.name)}</b> (${p.size}B) <span style="color:#64748b">${escapeHtml(formatHexPreview(p.raw))}</span></div>`
            ).join("");
          }
        }
        const chatEl = this.$("#th-chat-log");
        if (chatEl && this.state.chatLog.length > 0) {
          const lastMsg = this.state.chatLog[this.state.chatLog.length - 1];
          const chatKey = `${this.state.chatLog.length}:${lastMsg.time}`;
          if (chatKey !== this.lastChatKey) {
            this.lastChatKey = chatKey;
            chatEl.innerHTML = this.state.chatLog.slice(-50).reverse().map((m) => {
              const t = new Date(m.time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
              const nameColor = m.isSelf ? "#4ade80" : "var(--th-accent-hi)";
              return `<div><span style="color:#64748b">[${escapeHtml(t)}]</span> <b style="color:${nameColor}">${escapeHtml(m.senderName)}:</b> ${escapeHtml(m.text)}</div>`;
            }).join("");
          }
        }
      }
    }
    applyCleanUi() {
      if (!this.getSettings().visuals.cleanUi) return;
      setTimeout(() => {
        const clutterIds = [
          "da-left",
          "da-right",
          "lostworld-io_300x250_2",
          "lostworld-io_970x250",
          "game-bottom-content",
          "alsoTryImg",
          "cross-promo",
          "google_play",
          "policy"
        ];
        for (const id of clutterIds) {
          const el = document.getElementById(id);
          if (el) el.style.display = "none";
        }
      }, 600);
    }
  };

  // src/updater.ts
  var UPDATE_RAW_URL = "https://raw.githubusercontent.com/watispro1/Thalor-for-sploop.io/main/thalor.user.js";
  function parseUserscriptVersion(source) {
    const match = source.match(/\/\/\s*@version\s+([0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?)/);
    return match ? match[1] : null;
  }
  function compareSemver(a, b) {
    const clean = (v) => v.split("-")[0].split(".").map((n) => parseInt(n, 10) || 0);
    const pa = clean(a);
    const pb = clean(b);
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
      const da = pa[i] ?? 0;
      const db = pb[i] ?? 0;
      if (da > db) return 1;
      if (da < db) return -1;
    }
    return 0;
  }
  async function checkForUpdates(currentVersion, fetchImpl = fetch) {
    const checkedAt = Date.now();
    try {
      const res = await fetchImpl(`${UPDATE_RAW_URL}?t=${checkedAt}`, { cache: "no-store" });
      if (!res.ok) {
        return {
          checkedAt,
          currentVersion,
          remoteVersion: null,
          updateAvailable: false,
          downloadUrl: UPDATE_RAW_URL,
          error: `HTTP ${res.status}`
        };
      }
      const text = await res.text();
      const remoteVersion = parseUserscriptVersion(text.slice(0, 1500));
      if (!remoteVersion) {
        return {
          checkedAt,
          currentVersion,
          remoteVersion: null,
          updateAvailable: false,
          downloadUrl: UPDATE_RAW_URL,
          error: "Could not parse @version"
        };
      }
      return {
        checkedAt,
        currentVersion,
        remoteVersion,
        updateAvailable: compareSemver(remoteVersion, currentVersion) > 0,
        downloadUrl: UPDATE_RAW_URL
      };
    } catch (err) {
      return {
        checkedAt,
        currentVersion,
        remoteVersion: null,
        updateAvailable: false,
        downloadUrl: UPDATE_RAW_URL,
        error: err instanceof Error ? err.message : "Network error"
      };
    }
  }

  // src/index.ts
  function isTyping() {
    const el = document.activeElement;
    if (!el) return false;
    if (el.id === "thalor-shadow-host") {
      const shadowActive = el.shadowRoot?.activeElement;
      if (shadowActive && (shadowActive.tagName === "INPUT" || shadowActive.tagName === "TEXTAREA")) {
        return true;
      }
      return false;
    }
    const tag = el.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || el.isContentEditable;
  }
  function bootstrap() {
    const api = createSploopAPI({
      namespace: STORAGE_NAMESPACE,
      packetFormat: "binary",
      commandPrefix: "!",
      autoMountUi: false
    });
    const state = createInitialState();
    let settings = loadSettings(api.storage);
    const getSettings = () => settings;
    const persist = () => saveSettings(api.storage, settings);
    if (settings.debug.logPackets) {
      api.debugger.start();
    }
    let ui;
    let combat;
    const notify = (type, title, desc, ms) => {
      ui?.notify(type, title, desc, ms);
    };
    const protocol = new SploopProtocolAdapter({
      api,
      state,
      getSettings,
      notify,
      onCombatTick: () => combat?.tick()
    });
    protocol.install();
    const multibox = new MultiboxManager({ state, getSettings, protocol, notify });
    protocol.setMultiboxHooks({
      onMove: (mask) => multibox.broadcastMove(mask),
      onAim: (angle) => multibox.broadcastAim(angle),
      onAttack: (angle, active) => multibox.broadcastAttack(angle, active),
      onPlace: (itemType, angle) => multibox.broadcastPlace(itemType, angle),
      onHat: (hatId) => multibox.broadcastHat(hatId),
      onChat: (text) => multibox.broadcastChat(text)
    });
    combat = new CombatEngine({ state, getSettings, protocol, notify });
    const overlay = new ThalorOverlay(state, getSettings);
    const runUpdateCheck = () => checkForUpdates(VERSION);
    ui = new ThalorUI({
      api,
      state,
      getSettings,
      replaceSettings: (next) => {
        settings = next;
      },
      persistSettings: persist,
      resetAllSettings: () => resetSettings(api.storage),
      protocol,
      multibox,
      onCheckUpdate: runUpdateCheck
    });
    let slaveFollowAccum = 0;
    api.createMod("thalor-core", "Thalor", VERSION).description("Modular Sploop.io utility, combat & modder-debug client").onTick((dt) => {
      state.stats.fps = api.loop.getFps();
      slaveFollowAccum += dt;
      if (slaveFollowAccum >= 0.12) {
        slaveFollowAccum = 0;
        multibox.tickSlaveFollow();
      }
    }).onRender(() => {
      try {
        overlay.render();
      } catch (err) {
        console.warn("[Thalor] Overlay render error:", err);
      }
    }).register();
    setInterval(() => {
      if (!settings.misc.antiAfk || !state.player.alive) return;
      if (Date.now() - state.flags.lastInputTime > 25e3) {
        protocol.sendAngle(state.mouse.angle + (Math.random() - 0.5) * 0.25);
      }
    }, 1e4);
    const runPresetCmd = (raw) => {
      const name = raw?.toLowerCase();
      if (name === "balanced" || name === "rage" || name === "legit") {
        applyPreset(settings, name);
        persist();
        ui.syncAllUi();
        notify("info", "Preset", `Switched to ${name} via chat command.`, 2500);
      }
    };
    const runThemeCmd = (raw) => {
      const name = raw?.toLowerCase();
      if (name && name in THEMES) {
        settings.visuals.theme = name;
        persist();
        ui.applyTheme();
        ui.syncAllUi();
        notify("info", "Theme", `Theme changed to ${THEMES[name].name}.`, 2500);
      }
    };
    const runMultiboxCmd = (raw) => {
      const arg = raw?.toLowerCase();
      if (arg === "off") {
        settings.multibox.enabled = false;
      } else if (arg === "master" || arg === "slave") {
        settings.multibox.enabled = true;
        settings.multibox.role = arg;
      }
      persist();
      multibox.syncChannel();
      ui.syncAllUi();
      notify("info", "Multibox (BETA)", settings.multibox.enabled ? `Active as ${settings.multibox.role}` : "Disabled", 2500);
    };
    const runUpdateCmd = () => {
      void runUpdateCheck().then((res) => ui.showUpdateStatus(res));
    };
    const runCoordsCmd = () => {
      const b = getBiomeName(state.player.y);
      notify("info", "Location", `x: ${Math.round(state.player.x)}, y: ${Math.round(state.player.y)} (${b})`, 3e3);
    };
    const runZoomCmd = (raw) => {
      const val = raw?.toLowerCase();
      if (!val || val === "reset") {
        state.zoom.target = 1;
      } else {
        const n = parseFloat(val);
        if (!Number.isNaN(n)) state.zoom.target = Math.max(0.65, Math.min(1.6, n));
      }
      notify("info", "Camera Zoom", `Target zoom: ${Math.round(state.zoom.target * 100)}%`, 2e3);
    };
    const runDebugCmd = () => {
      const next = !settings.debug.showHitboxes;
      settings.debug.showHitboxes = next;
      settings.debug.showRangeRings = next;
      settings.debug.showEntityLabels = next;
      settings.debug.showVelocityVectors = next;
      persist();
      ui.syncAllUi();
      notify("info", "Debug Overlays", next ? "Enabled all debug overlays." : "Disabled debug overlays.", 2200);
    };
    const runBugCmd = () => {
      ui.openTab("bugs");
    };
    const runProfileCmd = (raw) => {
      const slot = Number(raw);
      if (slot !== 1 && slot !== 2 && slot !== 3) {
        notify("warning", "Profile", "Usage: //profile 1 | 2 | 3", 2500);
        return;
      }
      const loaded = loadProfile(api.storage, slot);
      if (!loaded) {
        notify("warning", "Profile Empty", `No config saved in Slot ${slot}.`, 2500);
        return;
      }
      settings = loaded;
      persist();
      ui.applyTheme();
      ui.syncAllUi();
      notify("info", "Profile Loaded", `Switched to config Slot ${slot}.`, 2200);
    };
    const runStatusCmd = () => {
      const mode = settings.combat.legitMode ? "LEGIT" : "RAGE";
      notify("info", `Thalor v${VERSION} (${mode})`, `FPS: ${state.stats.fps} \u2022 Ping: ${state.stats.ping}ms \u2022 PPS: ${state.stats.pps}`, 3500);
    };
    const runHelpCmd = () => {
      notify("info", "Thalor Commands", "//preset | //profile | //status | //theme | //multibox | //update | //coords | //zoom | //debug | //bug", 5e3);
    };
    api.commands.register({ name: "preset", permission: "self", description: "Switch preset", handler: ([a]) => runPresetCmd(a) });
    api.commands.register({ name: "theme", permission: "self", description: "Switch theme", handler: ([a]) => runThemeCmd(a) });
    api.commands.register({ name: "multibox", permission: "self", description: "Control multibox", handler: ([a]) => runMultiboxCmd(a) });
    api.commands.register({ name: "update", permission: "self", description: "Check updates", handler: () => runUpdateCmd() });
    api.commands.register({ name: "coords", permission: "self", description: "Show coords & biome", handler: () => runCoordsCmd() });
    api.commands.register({ name: "zoom", permission: "self", description: "Set/reset zoom", handler: ([a]) => runZoomCmd(a) });
    api.commands.register({ name: "debug", permission: "self", description: "Toggle debug overlays", handler: () => runDebugCmd() });
    api.commands.register({ name: "bug", permission: "self", description: "Open Bug Report tab", handler: () => runBugCmd() });
    api.commands.register({ name: "profile", permission: "self", description: "Load config profile 1-3", handler: ([a]) => runProfileCmd(a) });
    api.commands.register({ name: "status", permission: "self", description: "Show status summary", handler: () => runStatusCmd() });
    api.commands.register({ name: "help", permission: "self", description: "List commands", handler: () => runHelpCmd() });
    const dispatchThalorCommand = (rawText) => {
      const trimmed = rawText.trim();
      const prefix = trimmed.startsWith("//") ? "//" : trimmed.startsWith("!") ? "!" : null;
      if (!prefix) return false;
      const [cmdRaw, ...args] = trimmed.slice(prefix.length).trim().split(/\s+/);
      const cmd = (cmdRaw || "").toLowerCase();
      if (cmd === "preset") {
        runPresetCmd(args[0]);
        return true;
      }
      if (cmd === "theme") {
        runThemeCmd(args[0]);
        return true;
      }
      if (cmd === "multibox") {
        runMultiboxCmd(args[0]);
        return true;
      }
      if (cmd === "update") {
        runUpdateCmd();
        return true;
      }
      if (cmd === "coords") {
        runCoordsCmd();
        return true;
      }
      if (cmd === "zoom") {
        runZoomCmd(args[0]);
        return true;
      }
      if (cmd === "debug") {
        runDebugCmd();
        return true;
      }
      if (cmd === "bug") {
        runBugCmd();
        return true;
      }
      if (cmd === "profile") {
        runProfileCmd(args[0]);
        return true;
      }
      if (cmd === "status") {
        runStatusCmd();
        return true;
      }
      if (cmd === "help") {
        runHelpCmd();
        return true;
      }
      return false;
    };
    protocol.setOutgoingChatCommandHandler(dispatchThalorCommand);
    api.start();
    installSpinningSpikesHook(getSettings);
    multibox.syncChannel();
    const bullspamHeld = /* @__PURE__ */ new Set();
    const bullspamPress = (src) => {
      bullspamHeld.add(src);
      combat.startBullspam();
    };
    const bullspamRelease = (src) => {
      if (!bullspamHeld.delete(src)) return;
      if (bullspamHeld.size === 0) combat.stopBullspam();
    };
    const triggerBindDown = (code, isRepeat) => {
      state.flags.lastInputTime = Date.now();
      const kb = settings.keybinds;
      if (code === kb.toggleMenu && !isRepeat) {
        ui.toggleMenu();
        return true;
      }
      if (state.menuOpen || isTyping()) return false;
      if (code === "Space" && settings.combat.bullspam && !settings.combat.legitMode) {
        const trig = settings.combat.bullspamTrigger || "space";
        if (trig === "space" || trig === "both") {
          bullspamPress("space");
          return true;
        }
      }
      if (code === kb.primary) {
        state.mainWeapon = ItemType.PRIMARY;
        protocol.selectSlot(ItemType.PRIMARY, true);
        return false;
      }
      if (code === kb.secondary && hasSecondaryWeapon(state)) {
        state.mainWeapon = ItemType.SECONDARY;
        protocol.selectSlot(ItemType.SECONDARY, true);
        return false;
      }
      let handled = false;
      if (code === kb.spike) {
        combat.startMacro("spike", () => protocol.place(ItemType.SPIKE), () => combat.getPlacementInterval());
        handled = true;
      }
      if (code === kb.trap) {
        combat.startMacro("trap", () => protocol.place(ItemType.TRAP), () => combat.getPlacementInterval());
        handled = true;
      }
      if (code === kb.windmill) {
        combat.startMacro("windmill", () => protocol.place(ItemType.WINDMILL), () => combat.getPlacementInterval());
        handled = true;
      }
      if (code === kb.wall) {
        combat.startMacro("wall", () => protocol.place(ItemType.WALL), () => combat.getPlacementInterval());
        handled = true;
      }
      if (code === kb.platform) {
        combat.startMacro("platform", () => protocol.place(ItemType.PLATFORM), () => 80);
        handled = true;
      }
      if (code === kb.turret) {
        combat.startMacro("turret", () => protocol.place(ItemType.TURRET), () => 120);
        handled = true;
      }
      if (code === kb.spawn) {
        combat.startMacro("spawn", () => protocol.place(ItemType.SPAWN), () => 150);
        handled = true;
      }
      if (code === kb.heal) {
        combat.startMacro("heal", () => protocol.place(ItemType.FOOD), () => 75);
        handled = true;
      }
      if (handled) return true;
      if (isRepeat) return false;
      if (code === kb.fastBreak && !state.flags.fastBreaking) {
        state.flags.fastBreaking = true;
        protocol.equipHat(Hats.DEMOLIST, true, false);
        const breakSlot = state.itemBar.secondary === 15 ? ItemType.SECONDARY : ItemType.PRIMARY;
        protocol.selectSlot(breakSlot, true);
        protocol.attack(state.mouse.angle);
        return true;
      }
      if (code === kb.spikeInsta) {
        combat.executeSpikeInsta();
        return true;
      }
      if (code === kb.spikeCircle) {
        combat.executeSpikeCircle();
        return true;
      }
      if (code === kb.autoAttack) {
        state.flags.autoAttackOn = !state.flags.autoAttackOn;
        protocol.autoAttack(state.flags.autoAttackOn);
        return true;
      }
      const hatMap = [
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
        [kb.hatPumpkin, Hats.PUMPKIN]
      ];
      for (const [bind, hatId] of hatMap) {
        if (bind && code === bind) {
          combat.notifyManualHatEquip(1600);
          protocol.equipHat(hatId, true);
          return true;
        }
      }
      return false;
    };
    const triggerBindUp = (code) => {
      if (code === "Space") {
        bullspamRelease("space");
      }
      const kb = settings.keybinds;
      let placedMacro = false;
      if (code === kb.spike) {
        combat.stopMacro("spike");
        placedMacro = true;
      }
      if (code === kb.trap) {
        combat.stopMacro("trap");
        placedMacro = true;
      }
      if (code === kb.windmill) {
        combat.stopMacro("windmill");
        placedMacro = true;
      }
      if (code === kb.wall) {
        combat.stopMacro("wall");
        placedMacro = true;
      }
      if (code === kb.platform) {
        combat.stopMacro("platform");
        placedMacro = true;
      }
      if (code === kb.turret) {
        combat.stopMacro("turret");
        placedMacro = true;
      }
      if (code === kb.spawn) {
        combat.stopMacro("spawn");
        placedMacro = true;
      }
      if (code === kb.heal) {
        combat.stopMacro("heal");
        placedMacro = true;
      }
      if (placedMacro && !state.flags.fastBreaking && !combat.isTrapped()) {
        protocol.restoreWeapon(true);
        protocol.sendAngle(state.mouse.angle);
      }
      if (code === kb.fastBreak && state.flags.fastBreaking) {
        state.flags.fastBreaking = false;
        protocol.stopAttack();
        protocol.restoreWeapon(true);
        protocol.equipHat(state.player.savedHat || state.player.previousHat || Hats.CRYSTAL, true);
      }
    };
    const attachInputs = () => {
      window.addEventListener("mousemove", (e) => {
        state.mouse.x = e.clientX;
        state.mouse.y = e.clientY;
        state.mouse.angle = Math.atan2(e.clientY - window.innerHeight / 2, e.clientX - window.innerWidth / 2);
        state.flags.lastInputTime = Date.now();
      });
      const isScrollableUiTarget = (e) => {
        const path = typeof e.composedPath === "function" ? e.composedPath() : [];
        if (isInteractiveUiPath(path)) return true;
        for (const node of path) {
          if (!(node instanceof HTMLElement)) continue;
          if (node.id === "game-canvas") return false;
          if (node.scrollHeight > node.clientHeight + 2) {
            const ov = window.getComputedStyle(node).overflowY;
            if (ov === "auto" || ov === "scroll" || ov === "overlay") return true;
          }
        }
        return false;
      };
      window.addEventListener(
        "wheel",
        (e) => {
          if (!settings.visuals.smoothZoom || state.menuOpen || isTyping() || isScrollableUiTarget(e)) return;
          const dir = settings.visuals.reverseZoom ? -1 : 1;
          const delta = (e.deltaY > 0 ? -0.07 : 0.07) * dir;
          state.zoom.target = Math.max(0.65, Math.min(1.6, state.zoom.target + delta));
        },
        { passive: true }
      );
      const cleanupInputs = () => {
        bullspamHeld.clear();
        combat.stopAllMacros();
        if (state.flags.fastBreaking) {
          state.flags.fastBreaking = false;
          protocol.stopAttack();
          protocol.restoreWeapon(true);
          protocol.equipHat(state.player.savedHat || state.player.previousHat || Hats.CRYSTAL, true);
        }
        state.keysDown = { w: false, a: false, s: false, d: false, lmb: false, rmb: false };
      };
      window.addEventListener("blur", cleanupInputs);
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) cleanupInputs();
      });
      window.addEventListener("keydown", (e) => {
        if (e.code === "KeyW") state.keysDown.w = true;
        if (e.code === "KeyA") state.keysDown.a = true;
        if (e.code === "KeyS") state.keysDown.s = true;
        if (e.code === "KeyD") state.keysDown.d = true;
        if (ui.rebindingButton) {
          e.preventDefault();
          e.stopPropagation();
          const keyName = ui.rebindingButton.dataset.keybind;
          const newCode = e.code === "Backspace" ? "" : e.code;
          settings.keybinds[keyName] = newCode;
          persist();
          ui.rebindingButton.classList.remove("listening");
          ui.rebindingButton.textContent = formatKey(newCode);
          ui.rebindingButton = null;
          return;
        }
        if (triggerBindDown(e.code, e.repeat)) {
          e.stopImmediatePropagation();
        }
      }, true);
      window.addEventListener("keyup", (e) => {
        if (e.code === "KeyW") state.keysDown.w = false;
        if (e.code === "KeyA") state.keysDown.a = false;
        if (e.code === "KeyS") state.keysDown.s = false;
        if (e.code === "KeyD") state.keysDown.d = false;
        triggerBindUp(e.code);
      }, true);
      window.addEventListener("mousedown", (e) => {
        if (e.button === 0) state.keysDown.lmb = true;
        if (e.button === 2) state.keysDown.rmb = true;
        if (ui.rebindingButton) {
          const path = e.composedPath ? e.composedPath() : [];
          if (e.button === 0 && path.includes(ui.rebindingButton)) return;
          e.preventDefault();
          e.stopPropagation();
          const keyName = ui.rebindingButton.dataset.keybind;
          const newCode = `Mouse${e.button}`;
          settings.keybinds[keyName] = newCode;
          persist();
          ui.rebindingButton.classList.remove("listening");
          ui.rebindingButton.textContent = formatKey(newCode);
          ui.rebindingButton = null;
          return;
        }
        if (e.button === 0 && !state.menuOpen && !isTyping() && settings.combat.bullspam && !settings.combat.legitMode) {
          const overUi = isInteractiveUiPath(e.composedPath ? e.composedPath() : []);
          const trig = settings.combat.bullspamTrigger || "space";
          if (!overUi && (trig === "lmb" || trig === "both")) {
            bullspamPress("lmb");
          }
        }
        if (e.button !== 0) {
          triggerBindDown(`Mouse${e.button}`, false);
        }
      });
      window.addEventListener("mouseup", (e) => {
        if (e.button === 0) {
          state.keysDown.lmb = false;
          bullspamRelease("lmb");
        }
        if (e.button === 2) state.keysDown.rmb = false;
        if (e.button !== 0) {
          triggerBindUp(`Mouse${e.button}`);
        }
      });
    };
    window.Thalor = {
      version: VERSION,
      api,
      state,
      getSettings,
      protocol,
      combat,
      multibox,
      overlay,
      ui,
      checkForUpdates: runUpdateCheck
    };
    const mountDom = () => {
      ui.init();
      overlay.mount();
      attachInputs();
      if (settings.misc.autoCheckUpdates) {
        setTimeout(() => {
          void runUpdateCheck().then((res) => ui.showUpdateStatus(res));
        }, 2500);
      }
    };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", mountDom);
    } else {
      mountDom();
    }
  }
  bootstrap();
})();
