/** All Thalor shadow-DOM styles. Theme colours come from CSS variables set by theme.ts. */
export const STYLES = /* css */ `
:host {
  all: initial;
  --th-accent: #8b5cf6;
  --th-accent-hi: #c4b5fd;
  --th-accent-rgb: 139, 92, 246;
  --th-border: rgba(167, 139, 250, 0.30);
  --th-bg: #0b0b12;
  --th-surface: #11111b;
  --th-surface-2: #161623;
  --th-surface-3: #1d1d2d;
  --th-line: rgba(255, 255, 255, 0.07);
  --th-line-2: rgba(255, 255, 255, 0.12);
  --th-text: #eef0f6;
  --th-text-2: #c3c7d4;
  --th-muted: #8a90a6;
  --th-good: #4ade80;
  --th-warn: #fbbf24;
  --th-bad: #f87171;
  --th-radius: 12px;
  --th-ease: cubic-bezier(.2, .8, .2, 1);
  --th-hud-bg: rgba(12, 12, 20, 0.82);
  font-family: "Inter", "Segoe UI", system-ui, -apple-system, sans-serif;
  color: var(--th-text);
  -webkit-font-smoothing: antialiased;
}
*, *::before, *::after { box-sizing: border-box; font-family: inherit; }
svg { width: 16px; height: 16px; flex-shrink: 0; }
[hidden] { display: none !important; }
button { font: inherit; color: inherit; }
mark { background: rgba(var(--th-accent-rgb), 0.35); color: #fff; border-radius: 3px; padding: 0 1px; }
kbd { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }

/* ───────── Menu root, backdrop & window ───────── */
.th-menu-root { position: fixed; inset: 0; z-index: 99990; pointer-events: none; visibility: hidden; transition: visibility 0s linear .2s; }
.th-menu-root.open { pointer-events: auto; visibility: visible; transition: none; }
.th-backdrop { position: absolute; inset: 0; background: radial-gradient(ellipse at center, rgba(5,6,12,.45), rgba(5,6,12,.72)); opacity: 0; transition: opacity .2s ease; }
.th-menu-root.open .th-backdrop { opacity: 1; }
.th-window { position: absolute; transform-origin: top left; min-width: 0; }
.th-panel {
  width: 100%; height: 100%; display: flex; flex-direction: column; overflow: hidden;
  background:
    radial-gradient(640px 260px at 0% 0%, rgba(var(--th-accent-rgb), .14), transparent 65%),
    linear-gradient(170deg, rgba(20,20,33,.985), rgba(9,9,15,.995));
  border: 1px solid var(--th-border); border-radius: 18px;
  box-shadow:
    0 34px 96px rgba(0,0,0,.76),
    0 1px 0 rgba(255,255,255,.09) inset,
    0 0 0 1px rgba(255,255,255,.035) inset,
    0 0 70px rgba(var(--th-accent-rgb), .10);
  opacity: 0; transform: translateY(10px) scale(.975);
  transition: opacity .2s var(--th-ease), transform .24s var(--th-ease);
  user-select: none;
}
.th-menu-root.open .th-panel { opacity: 1; transform: none; }
.th-window.transparent .th-panel { background: rgba(14,14,22,.78); backdrop-filter: blur(18px) saturate(1.2); }
.th-panel.perf, .th-panel.perf * { backdrop-filter: none !important; }
.th-window.moving .th-panel, .th-window.resizing .th-panel { transition: none; }
.th-menu-root.no-anim *, .th-menu-root.no-anim *::before, .th-menu-root.no-anim *::after { transition: none !important; animation: none !important; }
@media (prefers-reduced-motion: reduce) {
  .th-menu-root *, .th-menu-root *::before { transition-duration: 0s !important; animation-duration: 0s !important; }
}
.th-grip { position: absolute; right: 2px; bottom: 2px; width: 18px; height: 18px; cursor: nwse-resize; color: var(--th-muted); display: flex; align-items: center; justify-content: center; opacity: .55; }
.th-grip:hover { opacity: 1; color: var(--th-accent-hi); }
.th-grip svg { width: 12px; height: 12px; }

/* ───────── Header ───────── */
.th-header { position: relative; display: flex; align-items: center; gap: 14px; padding: 13px 16px 13px 20px; border-bottom: 1px solid var(--th-line); background: linear-gradient(180deg, rgba(255,255,255,.035), rgba(255,255,255,.01)); cursor: grab; flex-shrink: 0; }
.th-header::after { content: ""; position: absolute; left: 0; right: 0; bottom: -1px; height: 1px; background: linear-gradient(90deg, transparent, rgba(var(--th-accent-rgb), .38), transparent); pointer-events: none; }
.th-window.moving .th-header { cursor: grabbing; }
.th-brand { display: flex; align-items: center; gap: 10px; }
.th-logo { width: 32px; height: 32px; border-radius: 10px; display: grid; place-items: center; color: #fff; background: linear-gradient(135deg, var(--th-accent), rgba(var(--th-accent-rgb), .35)); box-shadow: 0 0 18px rgba(var(--th-accent-rgb), .45); }
.th-brand-text { display: flex; flex-direction: column; line-height: 1.05; }
.th-brand-name { font-size: 15px; font-weight: 900; letter-spacing: 1.8px; color: #fff; }
.th-brand-ver { font-size: 10.5px; font-weight: 700; color: var(--th-accent-hi); letter-spacing: .3px; }
.th-header-pills { display: flex; gap: 6px; }
.th-pill { font-size: 10.5px; font-weight: 800; letter-spacing: .4px; padding: 4px 9px; border-radius: 999px; background: rgba(255,255,255,.04); border: 1px solid var(--th-line); color: var(--th-muted); white-space: nowrap; font-family: ui-monospace, monospace; }
.th-pill[data-tone="good"] { color: var(--th-good); border-color: rgba(74,222,128,.3); }
.th-pill[data-tone="warn"] { color: var(--th-warn); border-color: rgba(251,191,36,.3); }
.th-header-actions { display: flex; gap: 6px; }
.th-icon-btn { width: 32px; height: 32px; display: grid; place-items: center; border-radius: 9px; border: 1px solid var(--th-line); background: rgba(255,255,255,.03); color: var(--th-muted); cursor: pointer; transition: .15s; padding: 0; }
.th-icon-btn:hover { color: #fff; background: rgba(255,255,255,.07); }
.th-icon-btn.on { color: var(--th-accent-hi); border-color: var(--th-border); background: rgba(var(--th-accent-rgb), .14); }
.th-close:hover { background: rgba(248,113,113,.18); border-color: rgba(248,113,113,.4); color: #fff; }

/* ───────── Search ───────── */
.th-search { position: relative; margin-left: auto; display: flex; align-items: center; width: 290px; max-width: 40%; cursor: text; }
.th-search-icon { position: absolute; left: 11px; color: var(--th-muted); display: flex; pointer-events: none; }
.th-search-icon svg { width: 14px; height: 14px; }
.th-search-input { width: 100%; height: 34px; padding: 0 34px 0 33px; border-radius: 10px; border: 1px solid var(--th-line-2); background: var(--th-bg); color: #fff; font-size: 12.5px; outline: none; transition: border-color .15s, box-shadow .15s; }
.th-search-input::-webkit-search-cancel-button { display: none; }
.th-search-input::placeholder { color: #5f6478; }
.th-search-input:focus { border-color: var(--th-accent); box-shadow: 0 0 0 3px rgba(var(--th-accent-rgb), .18); }
.th-search-kbd { position: absolute; right: 9px; font-size: 10px; color: var(--th-muted); border: 1px solid var(--th-line-2); border-radius: 5px; padding: 1px 5px; pointer-events: none; }
.th-search-input:focus ~ .th-search-kbd { display: none; }
.th-search-results { position: absolute; top: calc(100% + 6px); left: 0; right: 0; min-width: 340px; max-height: 360px; overflow-y: auto; z-index: 5; padding: 6px; border-radius: 12px; background: #151521; border: 1px solid var(--th-line-2); box-shadow: 0 18px 50px rgba(0,0,0,.6); opacity: 0; transform: translateY(-4px); pointer-events: none; transition: .14s var(--th-ease); }
.th-search-results.open { opacity: 1; transform: none; pointer-events: auto; }
.th-sr { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 10px; border-radius: 8px; cursor: pointer; }
.th-sr.selected { background: rgba(var(--th-accent-rgb), .16); }
.th-sr-main { display: flex; flex-direction: column; min-width: 0; }
.th-sr-name { font-size: 12.5px; font-weight: 650; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.th-sr-crumb { font-size: 10.5px; color: var(--th-muted); margin-top: 1px; }
.th-sr-value { font-size: 10.5px; font-weight: 700; color: var(--th-accent-hi); white-space: nowrap; max-width: 120px; overflow: hidden; text-overflow: ellipsis; }
.th-search-empty { padding: 14px; text-align: center; font-size: 12px; color: var(--th-muted); }

/* ───────── Banner ───────── */
.th-banner { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 18px; background: rgba(74,222,128,.1); border-bottom: 1px solid rgba(74,222,128,.3); color: #bbf7d0; font-size: 12px; font-weight: 700; flex-shrink: 0; }

/* ───────── Body / sidebar ───────── */
.th-body { display: flex; flex: 1; min-height: 0; }
.th-nav { width: 196px; flex-shrink: 0; display: flex; flex-direction: column; gap: 2px; padding: 10px 10px 12px; border-right: 1px solid var(--th-line); background: rgba(0,0,0,.18); overflow-y: auto; }
.th-nav::-webkit-scrollbar { width: 0; }
.th-nav-section { font-size: 9.5px; font-weight: 800; letter-spacing: 1.2px; text-transform: uppercase; color: #5f6478; padding: 8px 10px 3px; }
.th-nav-section:first-child { padding-top: 2px; }
.th-nav-btn { position: relative; display: flex; align-items: center; gap: 10px; width: 100%; padding: 7px 11px; border-radius: 10px; border: 1px solid transparent; background: transparent; color: var(--th-muted); font-size: 12.5px; font-weight: 650; text-align: left; cursor: pointer; transition: background .15s, color .15s, border-color .15s; outline: none; }
.th-nav-btn:hover { background: rgba(255,255,255,.045); color: #fff; }
.th-nav-btn:focus-visible { border-color: var(--th-border); }
.th-nav-btn.active { color: #fff; border-color: rgba(var(--th-accent-rgb), .24); background: linear-gradient(90deg, rgba(var(--th-accent-rgb), .24), rgba(var(--th-accent-rgb), .05)); box-shadow: 0 4px 14px rgba(0,0,0,.22); }
.th-nav-btn.active::before { content: ""; position: absolute; left: -10px; top: 7px; bottom: 7px; width: 3px; border-radius: 0 3px 3px 0; background: var(--th-accent); box-shadow: 0 0 10px var(--th-accent); }
.th-nav-icon { display: flex; }
.th-nav-btn.active .th-nav-icon { color: var(--th-accent-hi); }
.th-nav-label { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.th-nav-count { font-size: 10px; font-weight: 800; color: var(--th-accent-hi); min-width: 16px; text-align: center; }
.th-nav-count:empty { display: none; }
.th-nav-footer { margin-top: auto; padding-top: 10px; display: flex; flex-direction: column; gap: 6px; border-top: 1px solid var(--th-line); }
.th-nav-profile { width: 100%; font-size: 11px; font-weight: 650; color: var(--th-text-2); background: rgba(255,255,255,.03); border: 1px solid var(--th-line); border-radius: 8px; padding: 6px 8px; cursor: pointer; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.th-nav-profile:hover { border-color: var(--th-border); color: #fff; }
.th-quick-row { display: flex; gap: 6px; }
.th-quick { flex: 1; height: 28px; border-radius: 8px; border: 1px solid var(--th-line); background: var(--th-bg); color: var(--th-muted); font-size: 10.5px; font-weight: 800; letter-spacing: .6px; cursor: pointer; transition: .15s; }
.th-quick:hover { color: #fff; }
.th-quick.on { background: var(--th-accent); color: #fff; border-color: var(--th-accent-hi); box-shadow: 0 0 12px rgba(var(--th-accent-rgb), .4); }

/* ───────── Content ───────── */
.th-content { flex: 1; min-width: 0; overflow-y: auto; padding: 18px 22px 26px; scroll-behavior: auto; }
.th-content::-webkit-scrollbar { width: 8px; }
.th-content::-webkit-scrollbar-thumb { background: #2a2a3e; border-radius: 8px; border: 2px solid transparent; background-clip: padding-box; }
.th-page-head { margin-bottom: 14px; }
.th-page-title { margin: 0; font-size: 20px; font-weight: 850; color: #fff; letter-spacing: -.2px; }
.th-page-desc { margin: 4px 0 0; font-size: 12px; line-height: 1.5; color: var(--th-muted); max-width: 680px; }
.th-page { display: none; flex-direction: column; gap: 12px; }
.th-page.active { display: flex; }
.th-page.enter { animation: thPageIn .26s var(--th-ease); }
@keyframes thPageIn { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
.th-grid { columns: 2 330px; column-gap: 12px; }
.th-grid > * { break-inside: avoid; margin-bottom: 12px; }
.th-card-pair { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 12px; }

/* ───────── Cards ───────── */
.th-card { background: linear-gradient(180deg, rgba(28, 28, 43, .88), rgba(20, 20, 32, .94)); border: 1px solid var(--th-line); border-radius: 13px; padding: 13px 15px 9px; box-shadow: 0 1px 0 rgba(255,255,255,.045) inset, 0 8px 22px rgba(0,0,0,.22); transition: border-color .2s, box-shadow .2s; display: block; }
.th-card:hover { border-color: rgba(var(--th-accent-rgb), .28); }
.th-card-wide { padding-bottom: 14px; }
.th-card-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 6px; min-height: 22px; }
.th-card-title { font-size: 10.5px; font-weight: 850; letter-spacing: 1px; text-transform: uppercase; color: var(--th-accent-hi); }
.th-card-body { display: flex; flex-direction: column; }
.th-card-note { margin: 0 0 10px; font-size: 12px; color: var(--th-muted); line-height: 1.5; }

/* ───────── Rows ───────── */
.th-row { position: relative; display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; padding: 8px 6px 8px 22px; margin: 0 -6px; border-radius: 9px; outline: none; transition: background .15s, opacity .2s; }
.th-row + .th-row { border-top: 1px solid rgba(255,255,255,.035); }
.th-row:hover { background: rgba(255,255,255,.025); }
.th-row:focus-visible { background: rgba(var(--th-accent-rgb), .1); box-shadow: 0 0 0 1px var(--th-border) inset; }
.th-row.inactive { opacity: .5; }
.th-row.inactive:hover, .th-row.inactive:focus-visible { opacity: .85; }
.th-row.flash { animation: thFlash 1.5s ease; }
@keyframes thFlash { 0%, 40% { background: rgba(var(--th-accent-rgb), .28); box-shadow: 0 0 0 1px var(--th-accent) inset; } 100% { background: transparent; box-shadow: none; } }
.th-row-tall { align-items: flex-start; }
.th-row-text { flex: 1 1 170px; min-width: 140px; cursor: default; }
.th-row-label { display: flex; align-items: center; gap: 6px; font-size: 12.5px; font-weight: 650; color: var(--th-text); }
.th-row-name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.th-row-desc { margin-top: 2px; font-size: 11px; line-height: 1.4; color: var(--th-muted); }
.th-row-info { display: none; color: var(--th-muted); cursor: help; }
.th-row-info svg { width: 13px; height: 13px; }
.th-row-ctrl { display: flex; align-items: center; gap: 4px; flex-shrink: 0; margin-left: auto; max-width: 100%; }
.th-fav { position: absolute; left: 2px; top: 50%; transform: translateY(-50%); width: 18px; height: 18px; padding: 0; border: none; background: none; color: #4a4f63; cursor: pointer; opacity: 0; transition: opacity .15s, color .15s; display: grid; place-items: center; }
.th-row-tall .th-fav { top: 18px; }
.th-fav svg { width: 12px; height: 12px; }
.th-row:hover .th-fav, .th-row:focus-visible .th-fav, .th-fav.on { opacity: 1; }
.th-fav:hover { color: var(--th-accent-hi); }
.th-fav.on { color: #facc15; }
.th-reset { width: 22px; height: 22px; padding: 0; border: none; border-radius: 6px; background: none; color: var(--th-muted); cursor: pointer; display: grid; place-items: center; visibility: hidden; opacity: 0; transition: .15s; }
.th-reset svg { width: 12px; height: 12px; }
.th-row.modified .th-reset { visibility: visible; opacity: .6; }
.th-reset:hover { opacity: 1 !important; color: #fff; background: rgba(255,255,255,.06); }
.th-badge { font-size: 8.5px; font-weight: 900; letter-spacing: .6px; padding: 1px 5px; border-radius: 999px; }
.th-badge-beta { background: rgba(251,191,36,.16); color: #fcd34d; border: 1px solid rgba(251,191,36,.4); }
.th-badge-new { background: rgba(var(--th-accent-rgb), .18); color: var(--th-accent-hi); border: 1px solid var(--th-border); }

/* Compact / no-description modes */
.th-window.compact .th-row { padding-top: 5px; padding-bottom: 5px; }
.th-window.compact .th-row-desc, .th-window.no-desc .th-row-desc { display: none; }
.th-window.compact .th-row-info, .th-window.no-desc .th-row-info { display: inline-flex; }
.th-window.compact .th-card { padding: 10px 12px 6px; }
.th-window.compact .th-nav { width: 58px; padding-left: 8px; padding-right: 8px; }
.th-window.compact .th-nav-label, .th-window.compact .th-nav-section, .th-window.compact .th-nav-count, .th-window.compact .th-nav-btn .th-badge, .th-window.compact .th-nav-profile { display: none; }
.th-window.compact .th-nav-btn { justify-content: center; padding: 9px 0; }
.th-window.compact .th-quick-row { flex-direction: column; }
.th-window.compact .th-quick { font-size: 8.5px; letter-spacing: .2px; height: 24px; }
.th-window.compact .th-row-text { flex-basis: 130px; min-width: 110px; }
.th-window.compact .th-content { padding: 14px 16px 20px; }
.th-window.compact .th-grid { columns: 3 280px; }

/* ───────── Controls ───────── */
.th-switch { position: relative; display: inline-flex; cursor: pointer; }
.th-switch input { position: absolute; opacity: 0; width: 0; height: 0; margin: 0; }
.th-switch-track { width: 36px; height: 20px; border-radius: 999px; background: #2a2b3d; transition: background .18s; position: relative; box-shadow: inset 0 0 0 1px rgba(255,255,255,.05); }
.th-switch-thumb { position: absolute; top: 3px; left: 3px; width: 14px; height: 14px; border-radius: 50%; background: #c9cedd; transition: transform .2s var(--th-ease), background .2s; box-shadow: 0 1px 3px rgba(0,0,0,.4); }
.th-switch input:checked + .th-switch-track { background: var(--th-accent); box-shadow: 0 0 10px rgba(var(--th-accent-rgb), .45); }
.th-switch input:checked + .th-switch-track .th-switch-thumb { transform: translateX(16px); background: #fff; }

.th-range-wrap { display: flex; align-items: center; gap: 8px; }
.th-range { -webkit-appearance: none; appearance: none; width: 120px; height: 4px; border-radius: 999px; margin: 0; cursor: pointer; outline: none; background: linear-gradient(90deg, var(--th-accent) var(--fill, 50%), #2a2b3d var(--fill, 50%)); }
.th-range::-webkit-slider-thumb { -webkit-appearance: none; width: 14px; height: 14px; border-radius: 50%; background: #fff; border: 3px solid var(--th-accent); box-shadow: 0 0 0 3px rgba(var(--th-accent-rgb), .18); transition: transform .12s; }
.th-range::-webkit-slider-thumb:hover { transform: scale(1.15); }
.th-range::-moz-range-thumb { width: 10px; height: 10px; border-radius: 50%; background: #fff; border: 3px solid var(--th-accent); }
.th-range-val { min-width: 54px; text-align: right; font-size: 11px; font-weight: 750; color: var(--th-accent-hi); font-family: ui-monospace, monospace; }

.th-select-wrap { position: relative; }
.th-select-wrap::after { content: ""; position: absolute; right: 10px; top: 50%; width: 6px; height: 6px; border-right: 2px solid var(--th-muted); border-bottom: 2px solid var(--th-muted); transform: translateY(-70%) rotate(45deg); pointer-events: none; }
.th-select, .th-input, .th-textarea { height: 30px; border-radius: 8px; border: 1px solid var(--th-line-2); background: var(--th-bg); color: #fff; font-size: 12px; outline: none; transition: border-color .15s, box-shadow .15s; }
.th-select { -webkit-appearance: none; appearance: none; padding: 0 28px 0 10px; min-width: 150px; max-width: 230px; cursor: pointer; }
.th-select option { background: #151521; }
.th-input { width: 190px; padding: 0 10px; }
.th-input-wide { width: 100%; }
.th-textarea { width: 100%; height: auto; padding: 9px 10px; resize: vertical; line-height: 1.45; user-select: text; }
.th-select:focus, .th-input:focus, .th-textarea:focus { border-color: var(--th-accent); box-shadow: 0 0 0 3px rgba(var(--th-accent-rgb), .16); }
.th-textlist { display: flex; flex-direction: column; gap: 5px; }
.th-color-wrap { display: flex; align-items: center; gap: 6px; }
.th-color { width: 30px; height: 26px; padding: 0; border: 1px solid var(--th-line-2); border-radius: 7px; background: none; cursor: pointer; }
.th-color::-webkit-color-swatch-wrapper { padding: 2px; }
.th-color::-webkit-color-swatch { border: none; border-radius: 5px; }
.th-hex { width: 78px; font-family: ui-monospace, monospace; text-transform: lowercase; }

.th-key-wrap { display: flex; align-items: center; gap: 2px; }
.th-keybtn { min-width: 92px; height: 28px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--th-border); background: var(--th-bg); color: var(--th-accent-hi); font-size: 11px; font-weight: 800; letter-spacing: .4px; cursor: pointer; font-family: ui-monospace, monospace; transition: .15s; }
.th-keybtn:hover { background: rgba(var(--th-accent-rgb), .12); }
.th-keybtn.unbound { color: #5f6478; border-color: var(--th-line-2); border-style: dashed; }
.th-keybtn.listening { background: var(--th-accent); color: #fff; border-color: #fff; animation: thPulse 1.1s ease infinite; }
.th-keybtn.conflict { border-color: var(--th-bad); color: #fecaca; box-shadow: 0 0 0 2px rgba(248,113,113,.15); }
@keyframes thPulse { 50% { box-shadow: 0 0 0 4px rgba(var(--th-accent-rgb), .3); } }
.th-key-clear { width: 22px; height: 22px; padding: 0; border: none; border-radius: 6px; background: none; color: var(--th-muted); cursor: pointer; display: grid; place-items: center; opacity: 0; transition: .15s; }
.th-key-clear svg { width: 11px; height: 11px; }
.th-row:hover .th-key-clear { opacity: .7; }
.th-key-clear:hover { opacity: 1 !important; color: var(--th-bad); }
.th-row-key .th-reset { display: none; }
.th-row-key.modified .th-reset { display: grid; }

/* ───────── Buttons & bits ───────── */
.th-btn { height: 30px; padding: 0 13px; border-radius: 8px; border: 1px solid transparent; font-size: 12px; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 6px; text-decoration: none; white-space: nowrap; transition: filter .15s, background .15s, transform .1s; }
.th-btn:active { transform: translateY(1px); }
.th-btn:disabled { opacity: .45; cursor: not-allowed; }
.th-btn-primary { background: var(--th-accent); color: #fff; box-shadow: 0 4px 14px rgba(var(--th-accent-rgb), .3); }
.th-btn-primary:hover { filter: brightness(1.12); }
.th-btn-secondary { background: var(--th-surface-3); color: var(--th-text); border-color: var(--th-line-2); }
.th-btn-secondary:hover { background: #26263a; }
.th-btn-ghost { height: 26px; padding: 0 10px; font-size: 11px; background: transparent; color: var(--th-text-2); border-color: var(--th-line); }
.th-btn-ghost:hover { background: rgba(255,255,255,.05); color: #fff; }
.th-btn-danger { background: rgba(248,113,113,.14); color: #fecaca; border-color: rgba(248,113,113,.35); }
.th-btn-danger:hover, .th-btn.armed { background: #dc2626; color: #fff; border-color: #ef4444; }
.th-btn-success { background: #16a34a; color: #fff; }
.th-actions { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.th-card-body > .th-actions { margin-top: 10px; }
.th-chip { display: inline-flex; align-items: center; font-size: 10.5px; font-weight: 700; padding: 2px 8px; border-radius: 999px; background: rgba(255,255,255,.05); border: 1px solid var(--th-line); color: var(--th-text-2); white-space: nowrap; }
.th-chip-master, .th-chip-active { color: var(--th-accent-hi); border-color: var(--th-border); background: rgba(var(--th-accent-rgb), .12); }
.th-stats { display: grid; gap: 8px; }
.th-stats-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.th-stats-4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.th-stat { background: linear-gradient(180deg, rgba(255,255,255,.025), rgba(0,0,0,.15)); border: 1px solid var(--th-line); border-radius: 10px; padding: 9px 11px; min-width: 0; box-shadow: 0 1px 0 rgba(255,255,255,.04) inset; }
.th-stat-k { font-size: 9.5px; font-weight: 750; letter-spacing: .6px; text-transform: uppercase; color: var(--th-muted); margin-bottom: 3px; }
.th-stat-v { font-size: 14px; font-weight: 800; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.th-mono .th-stat-v { font-family: ui-monospace, monospace; font-size: 12px; color: var(--th-accent-hi); }
.th-presets { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.th-preset { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; padding: 11px 13px; border-radius: 10px; border: 1px solid var(--th-line); background: var(--th-bg); cursor: pointer; text-align: left; transition: .15s; }
.th-preset strong { font-size: 12.5px; color: #fff; }
.th-preset span { font-size: 11px; color: var(--th-muted); }
.th-preset:hover { border-color: var(--th-border); background: rgba(var(--th-accent-rgb), .08); transform: translateY(-1px); }
.th-preset-danger:hover { border-color: rgba(248,113,113,.45); background: rgba(248,113,113,.08); }
.th-log { height: 150px; overflow-y: auto; padding: 8px 10px; border-radius: 9px; border: 1px solid var(--th-line); background: #08080e; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; line-height: 1.55; color: var(--th-text-2); user-select: text; }
.th-log-tall { height: 200px; }
.th-log-time { color: #5f6478; }
.th-log-name { color: var(--th-accent-hi); }
.th-log-self { color: var(--th-good); }
.th-pkt-in { color: #38bdf8; font-weight: 800; }
.th-pkt-out { color: #f59e0b; font-weight: 800; }
.th-empty { padding: 14px; text-align: center; font-size: 12px; color: var(--th-muted); }
.th-empty-big { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 46px 20px; border: 1px dashed var(--th-line-2); border-radius: var(--th-radius); column-span: all; }
.th-empty-big strong { color: #fff; font-size: 14px; }
.th-empty-icon svg { width: 28px; height: 28px; color: #facc15; opacity: .8; }
.th-steps, .th-tips { margin: 10px 0 0; padding-left: 18px; font-size: 12px; line-height: 1.6; color: var(--th-text-2); }
.th-shortcuts { display: grid; grid-template-columns: max-content 1fr; gap: 7px 14px; align-items: center; font-size: 12px; color: var(--th-text-2); }
.th-shortcuts kbd { font-size: 10.5px; padding: 3px 7px; border-radius: 6px; background: var(--th-bg); border: 1px solid var(--th-line-2); color: var(--th-accent-hi); white-space: nowrap; }
.th-update-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.th-update-status { font-size: 12.5px; font-weight: 700; color: var(--th-muted); }
.th-update-status[data-tone="ok"] { color: var(--th-text-2); }
.th-update-status[data-tone="new"] { color: var(--th-good); }
.th-update-status[data-tone="warn"] { color: var(--th-warn); }
.th-kv { display: flex; justify-content: space-between; gap: 10px; padding: 7px 0; font-size: 12.5px; border-top: 1px solid rgba(255,255,255,.035); }
.th-kv:first-child { border-top: none; }
.th-kv span:first-child { color: var(--th-muted); }
.th-link { color: var(--th-accent-hi); text-decoration: none; }
.th-link:hover { text-decoration: underline; }
.th-form { display: flex; flex-direction: column; gap: 10px; }
.th-field { display: flex; flex-direction: column; gap: 5px; }
.th-field-label { font-size: 11px; font-weight: 700; color: var(--th-text-2); }
.th-field .th-select { max-width: 260px; }
.th-select-inline { align-self: flex-start; }
.th-check { display: flex; gap: 8px; align-items: center; font-size: 12px; color: var(--th-text-2); cursor: pointer; }
.th-check input { accent-color: var(--th-accent); }
.th-changelog { display: flex; flex-direction: column; gap: 6px; }
.th-release { border: 1px solid var(--th-line); border-radius: 10px; background: var(--th-bg); padding: 0 12px; }
.th-release summary { display: flex; align-items: center; gap: 10px; padding: 10px 0; cursor: pointer; list-style: none; }
.th-release summary::-webkit-details-marker { display: none; }
.th-release summary::before { content: "▸"; color: var(--th-muted); transition: transform .15s; }
.th-release[open] summary::before { transform: rotate(90deg); }
.th-release-v { font-weight: 850; font-size: 12.5px; color: #fff; }
.th-release-d { font-size: 11px; color: var(--th-muted); }
.th-release ul { margin: 0 0 12px; padding-left: 20px; font-size: 12px; line-height: 1.6; color: var(--th-text-2); user-select: text; }
.th-release li { margin-bottom: 3px; }

/* Multibox */
.th-mb-status { display: flex; align-items: center; gap: 12px; padding: 10px 12px; margin-bottom: 10px; border-radius: 10px; background: var(--th-bg); border: 1px solid var(--th-line); }
.th-mb-dot { width: 12px; height: 12px; border-radius: 50%; background: #4a4f63; flex-shrink: 0; }
.th-mb-dot[data-level="linked"] { background: var(--th-good); box-shadow: 0 0 10px var(--th-good); }
.th-mb-dot[data-level="waiting"], .th-mb-dot[data-level="no-master"] { background: var(--th-warn); animation: thBlink 1.4s ease infinite; }
.th-mb-dot[data-level="unsupported"] { background: var(--th-bad); }
@keyframes thBlink { 50% { opacity: .35; } }
.th-mb-title { font-size: 13px; font-weight: 800; color: #fff; }
.th-mb-detail { font-size: 11.5px; color: var(--th-muted); margin-top: 1px; }
.th-mb-peers { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.th-mb-peers:empty { display: none; }

/* Profiles */
.th-profile-create { display: flex; gap: 8px; margin-bottom: 10px; }
.th-profile-create .th-input { flex: 1; width: auto; }
.th-profiles { display: flex; flex-direction: column; gap: 6px; }
.th-profile { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding: 9px 11px; border-radius: 10px; border: 1px solid var(--th-line); background: var(--th-bg); transition: border-color .15s; }
.th-profile.active { border-color: var(--th-border); box-shadow: 0 0 0 1px rgba(var(--th-accent-rgb), .2) inset; }
.th-profile-main { display: flex; flex-direction: column; gap: 2px; min-width: 140px; flex: 1; }
.th-profile-main .th-input { width: 100%; }
.th-profile-name { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 750; color: #fff; }
.th-profile-meta { font-size: 10.5px; color: var(--th-muted); }

/* ───────── Tooltip ───────── */
.th-tooltip { position: fixed; z-index: 100000; max-width: 280px; padding: 7px 10px; border-radius: 8px; background: #1c1c2b; border: 1px solid var(--th-line-2); color: var(--th-text); font-size: 11.5px; line-height: 1.45; box-shadow: 0 10px 30px rgba(0,0,0,.55); pointer-events: none; opacity: 0; transform: translateY(3px); transition: opacity .12s, transform .12s; }
.th-tooltip.show { opacity: 1; transform: none; }

/* ───────── HUD ───────── */
.th-hud-layer { position: fixed; inset: 0; pointer-events: none; z-index: 99995; }
.th-hud { position: fixed; top: 0; left: 0; transform-origin: top left; pointer-events: none; color: var(--th-text); background: var(--th-hud-bg); border: 1px solid var(--th-border); border-radius: 13px; box-shadow: 0 12px 32px rgba(0,0,0,.46), 0 1px 0 rgba(255,255,255,.08) inset; backdrop-filter: blur(12px); }
.th-hud.hidden { display: none; }
.th-hud-layer.editing .th-hud { pointer-events: auto; cursor: grab; outline: 1px dashed rgba(var(--th-accent-rgb), .8); outline-offset: 3px; }
.th-hud-layer.editing .th-hud::after { content: attr(data-label); position: absolute; left: 10px; top: -8px; font-size: 9.5px; font-weight: 800; letter-spacing: .6px; text-transform: uppercase; padding: 2px 6px; border-radius: 5px; background: var(--th-accent); color: #fff; white-space: nowrap; }
.th-hud.dragging { cursor: grabbing; box-shadow: 0 0 0 2px var(--th-accent), 0 18px 40px rgba(0,0,0,.6); }
.th-guide { position: fixed; display: none; background: var(--th-accent); box-shadow: 0 0 6px var(--th-accent); opacity: .85; }
.th-guide-x { top: 0; bottom: 0; width: 1px; }
.th-guide-y { left: 0; right: 0; height: 1px; }

.th-hud-status { width: 244px; padding: 10px 12px; }
.th-hud-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
.th-hud-brand { display: flex; align-items: center; gap: 6px; font-size: 11.5px; font-weight: 900; letter-spacing: 1.5px; color: #fff; }
.th-hud-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--th-accent); box-shadow: 0 0 8px var(--th-accent); }
.th-hud-pill { font-size: 9.5px; font-weight: 850; letter-spacing: .7px; padding: 2px 7px; border-radius: 999px; background: rgba(var(--th-accent-rgb), .16); color: var(--th-accent-hi); border: 1px solid var(--th-border); white-space: nowrap; }
.th-hud-pill[data-tone="good"] { background: rgba(74,222,128,.12); color: var(--th-good); border-color: rgba(74,222,128,.35); }
.th-hud-pill[data-tone="warn"] { background: rgba(251,191,36,.12); color: var(--th-warn); border-color: rgba(251,191,36,.35); }
.th-hud-pill[data-tone="bad"] { background: rgba(248,113,113,.12); color: var(--th-bad); border-color: rgba(248,113,113,.35); }
.th-metrics { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; }
.th-metric { display: flex; flex-direction: column; padding: 4px 6px; border-radius: 7px; background: rgba(255,255,255,.035); min-width: 0; }
.th-metric-k { font-size: 8.5px; font-weight: 800; letter-spacing: .7px; color: var(--th-muted); }
.th-metric-v { font-size: 11.5px; font-weight: 800; color: #fff; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.th-metric-v[data-tone="good"] { color: var(--th-good); }
.th-metric-v[data-tone="warn"] { color: var(--th-warn); }
.th-metric-v[data-tone="bad"] { color: var(--th-bad); }
.th-hud-coords { margin-top: 7px; font-size: 10.5px; font-weight: 650; color: var(--th-muted); font-family: ui-monospace, monospace; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.th-cd { margin-top: 7px; }
.th-cd-lbl { display: flex; justify-content: space-between; font-size: 9.5px; font-weight: 750; color: var(--th-muted); margin-bottom: 3px; }
.th-cd-bg { height: 4px; border-radius: 999px; background: rgba(255,255,255,.08); overflow: hidden; }
.th-cd-fill { height: 100%; width: 100%; background: var(--th-warn); transition: width .1s linear; }
.th-cd-fill[data-ready="true"] { background: var(--th-accent); box-shadow: 0 0 8px var(--th-accent); }

.th-hud-arraylist { background: transparent; border: none; box-shadow: none; backdrop-filter: none; padding: 2px; }
.th-al { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; }
.th-hud-arraylist.align-right .th-al { align-items: flex-end; }
.th-al-item { position: relative; font-size: 12px; font-weight: 750; color: #fff; padding: 3px 9px 3px 11px; border-radius: 4px; background: var(--th-hud-bg); text-shadow: 0 1px 2px rgba(0,0,0,.6); white-space: nowrap; }
.th-al-item::before { content: ""; position: absolute; left: 0; top: 3px; bottom: 3px; width: 3px; border-radius: 3px; background: var(--th-accent); box-shadow: 0 0 6px var(--th-accent); }
.th-hud-arraylist.align-right .th-al-item { padding: 3px 11px 3px 9px; }
.th-hud-arraylist.align-right .th-al-item::before { left: auto; right: 0; }
.th-al-item.enter { animation: thSlideIn .3s var(--th-ease); }
@keyframes thSlideIn { from { opacity: 0; transform: translateX(-10px); } to { opacity: 1; transform: none; } }
.th-al-empty { font-size: 11px; color: var(--th-muted); padding: 3px 8px; border-radius: 4px; background: var(--th-hud-bg); }

.th-hud-target { width: 270px; padding: 10px 12px; opacity: 0; transition: opacity .18s ease; }
.th-hud-target.visible, .th-hud-layer.editing .th-hud-target { opacity: 1; }
.th-target-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 7px; }
.th-target-name { font-size: 13px; font-weight: 800; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.th-target-bar { position: relative; height: 14px; border-radius: 999px; background: rgba(255,255,255,.08); overflow: hidden; margin-bottom: 7px; }
.th-target-fill { height: 100%; width: 100%; border-radius: 999px; transition: width .12s linear, background .2s; }
.th-target-hp { position: absolute; inset: 0; display: grid; place-items: center; font-size: 9.5px; font-weight: 850; color: #fff; text-shadow: 0 1px 2px rgba(0,0,0,.8); }
.th-target-meta { display: flex; gap: 5px; flex-wrap: wrap; }

.th-hud-keys { display: flex; flex-direction: column; gap: 4px; padding: 6px; background: transparent; border: none; box-shadow: none; backdrop-filter: none; }
.th-ks-row { display: flex; gap: 4px; justify-content: center; }
.th-ks-key { width: 36px; height: 32px; display: grid; place-items: center; border-radius: 8px; background: var(--th-hud-bg); border: 1px solid var(--th-border); color: var(--th-text-2); font-size: 11.5px; font-weight: 800; transition: background .06s, transform .06s; }
.th-ks-key.wide { width: 56px; font-size: 10.5px; }
.th-ks-key.active { background: var(--th-accent); color: #fff; border-color: var(--th-accent-hi); transform: scale(.94); box-shadow: 0 0 10px rgba(var(--th-accent-rgb), .5); }
:host(.perf-mode) .th-hud, :host(.perf-mode) .th-panel { backdrop-filter: none !important; }

/* ───────── Toasts ───────── */
.th-toasts { position: fixed; right: 16px; bottom: 166px; display: flex; flex-direction: column; gap: 8px; z-index: 99999; pointer-events: none; }
.th-toast { position: relative; display: flex; gap: 10px; width: 280px; padding: 10px 12px; border-radius: 12px; overflow: hidden; background: rgba(18,18,28,.96); border: 1px solid var(--th-line-2); box-shadow: 0 14px 34px rgba(0,0,0,.5); opacity: 0; transform: translateX(24px); transition: opacity .22s var(--th-ease), transform .22s var(--th-ease); pointer-events: auto; cursor: pointer; }
.th-toast.show { opacity: 1; transform: none; }
.th-toast-icon { width: 22px; height: 22px; flex-shrink: 0; border-radius: 7px; display: grid; place-items: center; font-size: 12px; font-weight: 900; color: #fff; background: var(--th-accent); }
.th-toast-success .th-toast-icon { background: #16a34a; }
.th-toast-warning .th-toast-icon { background: #d97706; }
.th-toast-error .th-toast-icon { background: #dc2626; }
.th-toast-body { min-width: 0; }
.th-toast-title { font-size: 12.5px; font-weight: 800; color: #fff; margin-bottom: 1px; }
.th-toast-desc { font-size: 11.5px; line-height: 1.4; color: var(--th-text-2); word-wrap: break-word; }
.th-toast-bar { position: absolute; left: 0; bottom: 0; height: 2px; width: 100%; background: var(--th-accent); transform-origin: left; animation: thToastBar linear forwards; opacity: .7; }
.th-toast-warning .th-toast-bar { background: var(--th-warn); }
.th-toast-error .th-toast-bar { background: var(--th-bad); }
@keyframes thToastBar { from { transform: scaleX(1); } to { transform: scaleX(0); } }

@media (max-width: 760px) {
  .th-hide-sm { display: none; }
  .th-header-pills { display: none; }
}
`;
