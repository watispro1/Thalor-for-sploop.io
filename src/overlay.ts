import { OverlayRenderer } from "sploop.io-api";
import { RawEntityType } from "./constants.js";
import { predictTargetPosition } from "./combat/index.js";
import { isAlly, type ThalorState } from "./protocol.js";
import type { ThalorSettings } from "./settings/index.js";
import { getTheme } from "./ui/theme.js";

const SPIKE_IMAGE_PATTERNS = ["hard_spike.png", "spike.png", "wood_spike.png"];

export function installSpinningSpikesHook(getSettings: () => ThalorSettings): void {
  if (typeof CanvasRenderingContext2D === "undefined") return;
  const NativeDrawImage = CanvasRenderingContext2D.prototype.drawImage;
  const nativeDraw = NativeDrawImage as (this: CanvasRenderingContext2D, ...args: unknown[]) => void;

  CanvasRenderingContext2D.prototype.drawImage = function (
    this: CanvasRenderingContext2D,
    img: CanvasImageSource,
  ): void {
    const settings = getSettings();
    if (
      !settings.visuals.spinningSpikes ||
      !this.canvas ||
      this.canvas.id !== "game-canvas" ||
      !(img instanceof HTMLImageElement) ||
      !img.src ||
      !SPIKE_IMAGE_PATTERNS.some((p) => img.src.includes(p))
    ) {
      return nativeDraw.apply(this, arguments as unknown as unknown[]);
    }

    const argc = arguments.length;
    const speed = Number(settings.visuals.spikeSpinSpeed) || 2;
    const rot = ((performance.now() / 1000) * speed) % (Math.PI * 2);

    if (argc === 3) {
      const x = arguments[1] as number;
      const y = arguments[2] as number;
      const w = img.width;
      const h = img.height;
      this.save();
      this.translate(x + w / 2, y + h / 2);
      this.rotate(rot);
      nativeDraw.call(this, img, -w / 2, -h / 2, w, h);
      this.restore();
      return;
    }
    if (argc === 5) {
      const x = arguments[1] as number;
      const y = arguments[2] as number;
      const w = arguments[3] as number;
      const h = arguments[4] as number;
      this.save();
      this.translate(x + w / 2, y + h / 2);
      this.rotate(rot);
      nativeDraw.call(this, img, -w / 2, -h / 2, w, h);
      this.restore();
      return;
    }
    if (argc === 9) {
      const sx = arguments[1] as number;
      const sy = arguments[2] as number;
      const sw = arguments[3] as number;
      const sh = arguments[4] as number;
      const dx = arguments[5] as number;
      const dy = arguments[6] as number;
      const dw = arguments[7] as number;
      const dh = arguments[8] as number;
      this.save();
      this.translate(dx + dw / 2, dy + dh / 2);
      this.rotate(rot);
      nativeDraw.call(this, img, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh);
      this.restore();
      return;
    }
    return nativeDraw.apply(this, arguments as unknown as unknown[]);
  } as typeof CanvasRenderingContext2D.prototype.drawImage;
}

export class ThalorOverlay {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private snowflakes: Array<{ x: number; y: number; r: number; vy: number; vx: number }> = [];
  private renderer: OverlayRenderer | null = null;
  private gameCanvasCache: HTMLElement | null = null;
  private wasAliveLastFrame = false;
  private frameCounter = 0;
  private readonly state: ThalorState;
  private readonly getSettings: () => ThalorSettings;
  private readonly getBots?: () => ReadonlyArray<{ name: string; status: string; x: number; y: number; health: number }>;

  constructor(
    state: ThalorState,
    getSettings: () => ThalorSettings,
    getBots?: () => ReadonlyArray<{ name: string; status: string; x: number; y: number; health: number }>,
  ) {
    this.state = state;
    this.getSettings = getSettings;
    this.getBots = getBots;
  }

  mount(): void {
    if (typeof document === "undefined") return;
    this.canvas = document.createElement("canvas");
    this.canvas.id = "thalor-overlay-canvas";
    this.canvas.style.cssText =
      "position:fixed;top:0;left:0;width:100vw;height:100vh;pointer-events:none;z-index:2;";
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

  private drawSidBadge(x: number, y: number, sid: number, color: string): void {
    const label = `SID:${sid}`;
    if (this.ctx) {
      this.ctx.save();
      this.ctx.font = "700 10px ui-monospace, monospace";
      const tw = this.ctx.measureText(label).width;
      const bw = tw + 10;
      const bh = 16;
      const bx = x - bw / 2;
      const by = y - bh / 2;
      this.ctx.fillStyle = "rgba(10, 10, 18, 0.78)";
      this.ctx.strokeStyle = color;
      this.ctx.lineWidth = 1;
      if (typeof this.ctx.roundRect === "function") {
        this.ctx.beginPath();
        this.ctx.roundRect(bx, by, bw, bh, 5);
        this.ctx.fill();
        this.ctx.stroke();
      } else if (typeof this.ctx.fillRect === "function" && typeof this.ctx.strokeRect === "function") {
        this.ctx.fillRect(bx, by, bw, bh);
        this.ctx.strokeRect(bx, by, bw, bh);
      }
      this.ctx.restore();
    }
    this.renderer?.drawLabel(x, y, label, {
      color,
      font: "700 10px ui-monospace, monospace",
    });
  }

  render(): void {
    const settings = this.getSettings();
    this.frameCounter++;

    // Cached #game-canvas lookup for Smooth Camera Zoom (never shrink below 1.0 or it leaves empty borders)
    if (!this.gameCanvasCache || !this.gameCanvasCache.isConnected) {
      this.gameCanvasCache = document.getElementById("game-canvas");
    }
    const gameCanvas = this.gameCanvasCache;
    if (settings.visuals.smoothZoom) {
      this.state.zoom.target = Math.max(1, Math.min(1.8, this.state.zoom.target));
      this.state.zoom.current = Math.max(1, this.state.zoom.current);
      const diff = this.state.zoom.target - this.state.zoom.current;
      if (Math.abs(diff) > 0.001) {
        this.state.zoom.current = Math.max(1, this.state.zoom.current + diff * 0.16);
      }
      if (gameCanvas) {
        const z = this.state.zoom.current;
        gameCanvas.style.transform = z > 1.005 ? `scale(${z.toFixed(3)})` : "";
        gameCanvas.style.transformOrigin = "center center";
      }
    } else {
      this.state.zoom.current = 1;
      this.state.zoom.target = 1;
      if (gameCanvas && gameCanvas.style.transform) {
        gameCanvas.style.transform = "";
      }
    }

    if (!this.ctx || !this.canvas || !this.renderer) return;

    // Performance Mode: skip alternate overlay frames (~30fps overlay while game stays 60+fps)
    if (settings.visuals.performanceMode && (this.frameCounter & 1) === 1 && this.state.player.alive) {
      return;
    }

    // Avoid redundant clearRect calls when dead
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
    const z = settings.visuals.smoothZoom ? Math.max(1, this.state.zoom.current) : 1;
    this.state.hslHue = (this.state.hslHue + 1.5) % 360;
    const rainbowColor = `hsl(${this.state.hslHue}, 90%, 62%)`;
    const theme = getTheme(settings.visuals.theme);

    // Dynamic Low-HP + Hit Damage Vignette
    if (settings.visuals.damageVignette && this.state.player.alive) {
      const hitAlpha =
        performance.now() < this.state.flags.damageFlashUntil
          ? 0.36 * ((this.state.flags.damageFlashUntil - performance.now()) / 260)
          : 0;
      const lowHpAlpha =
        this.state.player.health < 60
          ? 0.32 * (1 - Math.max(0, this.state.player.health) / 60)
          : 0;
      const alpha = Math.max(hitAlpha, lowHpAlpha);
      if (alpha > 0.01) {
        const grad = this.ctx.createRadialGradient(cx, cy, Math.min(w, h) * 0.35, cx, cy, Math.max(w, h) * 0.72);
        grad.addColorStop(0, "rgba(239, 68, 68, 0)");
        grad.addColorStop(1, `rgba(239, 68, 68, ${alpha.toFixed(3)})`);
        this.ctx.fillStyle = grad;
        this.ctx.fillRect(0, 0, w, h);
      }
    }

    // Kill Border Glow (zero DOM overhead)
    if (settings.visuals.killEffect && performance.now() < this.state.flags.killFlashUntil) {
      const rem = (this.state.flags.killFlashUntil - performance.now()) / 1800;
      const grad = this.ctx.createRadialGradient(cx, cy, Math.min(w, h) * 0.32, cx, cy, Math.max(w, h) * 0.72);
      grad.addColorStop(0, "rgba(226, 165, 214, 0)");
      grad.addColorStop(1, `rgba(226, 165, 214, ${(0.42 * rem).toFixed(3)})`);
      this.ctx.fillStyle = grad;
      this.ctx.fillRect(0, 0, w, h);
    }

    // Lightweight Canvas Winter Snow (zero DOM leaks)
    if (settings.visuals.winterSnow && !settings.visuals.performanceMode) {
      if (this.snowflakes.length === 0) {
        for (let i = 0; i < 45; i++) {
          this.snowflakes.push({
            x: Math.random() * w,
            y: Math.random() * h,
            r: 1.5 + Math.random() * 2.5,
            vy: 0.9 + Math.random() * 1.6,
            vx: (Math.random() - 0.5) * 0.7,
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

    // Subtle TRAPPED status pill while Trap Escape owns control
    if (this.state.flags.breakingTrap && this.state.player.alive) {
      this.ctx.save();
      this.ctx.font = "800 11px Inter, system-ui, -apple-system, sans-serif";
      const label = "BREAKING TRAP";
      const tw = this.ctx.measureText(label).width;
      const bx = cx - tw / 2 - 12;
      const by = cy - 92;
      this.ctx.fillStyle = "rgba(12, 12, 20, 0.86)";
      this.ctx.strokeStyle = "rgba(251, 191, 36, 0.9)";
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

    // 1. Modder Debug Range Rings (scaled with zoom)
    if (settings.debug.showRangeRings) {
      this.renderer.drawRangeRing(cx, cy, 65 * z, "rgba(245, 158, 11, 0.7)");
      this.renderer.drawRangeRing(cx, cy, 165 * z, "rgba(239, 68, 68, 0.65)");
      this.renderer.drawRangeRing(cx, cy, 200 * z, "rgba(139, 92, 246, 0.55)");
    }

    // 1b. Trap & Enemy Spike Warning Rings + Building SID Ownership Tags
    if (!settings.visuals.performanceMode && !settings.combat.legitMode) {
      for (const ent of this.state.entities.values()) {
        if (ent.type === RawEntityType.PLAYER || ent.type === RawEntityType.FIREBALL) continue;
        const dx = ent.x - this.state.player.x;
        const dy = ent.y - this.state.player.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 360) continue;

        const tx = cx + dx * z;
        const ty = cy + dy * z;
        const ally = isAlly(this.state, ent);
        const isTrap = ent.type === RawEntityType.TRAP;
        const isSpike =
          ent.type === RawEntityType.SPIKE ||
          ent.type === RawEntityType.HARD_SPIKE ||
          ent.type === RawEntityType.WOOD_SPIKE;

        if (isTrap) {
          if (ally) {
            const hasVictim = this.state.enemiesList.some((e) => Math.hypot(e.x - ent.x, e.y - ent.y) < 62);
            if (hasVictim) {
              this.renderer.drawCircle(tx, ty, 36 * z, { color: "#4ade80", lineWidth: 2.5 });
            }
          } else if (dist <= 220) {
            this.renderer.drawCircle(tx, ty, 34 * z, { color: "#f59e0b", lineWidth: 2, dash: [5, 4] });
          }
        } else if (isSpike && !ally && dist <= 320) {
          if (dist <= 125) {
            this.renderer.drawCircle(tx, ty, 36 * z, {
              color: "#ff4d6d",
              fill: "rgba(239, 68, 68, 0.14)",
              lineWidth: 2.5,
            });
          } else {
            this.renderer.drawCircle(tx, ty, 35 * z, { color: "#ef4444", lineWidth: 2, dash: [4, 4] });
          }
        }

        if (ent.sid > 0) {
          const sidColor = ally ? "#4ade80" : isSpike ? "#fca5a5" : isTrap ? "#fde68a" : "#cbd5e1";
          this.drawSidBadge(tx, ty + 20 * z, ent.sid, sidColor);
        }
      }
    }

    // 2. Enemy Tracers, SID Tags & Debug Overlays
    if (this.state.enemiesList.length > 0) {
      const tracerColor = settings.visuals.rainbowTracers ? rainbowColor : settings.visuals.enemyColor;
      for (const enemy of this.state.enemiesList) {
        const dx = enemy.x - this.state.player.x;
        const dy = enemy.y - this.state.player.y;
        const dist = Math.hypot(dx, dy);
        const sx = cx + dx * z;
        const sy = cy + dy * z;

        if (!settings.visuals.performanceMode && !settings.combat.legitMode && enemy.sid > 0 && dist <= 480) {
          this.drawSidBadge(sx, sy + 36 * z, enemy.sid, "#fda4af");
        }

        if (settings.visuals.enemyTracers) {
          this.renderer.drawTracer(cx, cy, sx, sy, tracerColor, 2);
          if (settings.visuals.tracerInfo) {
            const hp = Math.round(enemy.health || 0);
            this.renderer.drawLabel(cx + dx * z * 0.5, cy + dy * z * 0.5, `${Math.round(dist)}px | ${hp}HP`, {
              color: tracerColor,
              font: "700 11px Inter, system-ui, sans-serif",
            });
          }
        }

        if (settings.debug.showHitboxes) {
          this.renderer.drawHitbox(sx, sy, 32 * z, "#ffd166");
          this.renderer.drawHealthBar(sx, sy - 46 * z, 54, 6, enemy.health, 100, "#4ade80");
        }

        if (settings.debug.showVelocityVectors) {
          this.renderer.drawLine(sx, sy, sx + enemy.vx * 12 * z, sy + enemy.vy * 12 * z, {
            color: "#38bdf8",
            lineWidth: 2,
          });
        }

        if (settings.debug.showEntityLabels) {
          this.renderer.drawLabel(
            sx,
            sy + 50 * z,
            `#${enemy.id} sid:${enemy.sid} v(${enemy.vx.toFixed(1)},${enemy.vy.toFixed(1)})`,
            { color: "#e5e7eb", font: "600 10.5px monospace" },
          );
        }
      }
    }

    // 3. Predictive Lead Dot on nearest enemy
    if (settings.visuals.leadIndicator && this.state.nearestEnemy) {
      const pred = predictTargetPosition(this.state.player, this.state.nearestEnemy, 28);
      const px = cx + (pred.x - this.state.player.x) * z;
      const py = cy + (pred.y - this.state.player.y) * z;
      this.renderer.drawCircle(px, py, 6, { color: theme.hi, lineWidth: 2 });
      this.renderer.drawCircle(px, py, 2.5, { color: theme.accent, fill: theme.accent, lineWidth: 1 });
    }

    // 4. Teammate Tracers & SID Tags
    if (this.state.teammatesList.length > 0) {
      const color = settings.visuals.rainbowTracers ? rainbowColor : settings.visuals.teammateColor;
      for (const mate of this.state.teammatesList) {
        const dx = mate.x - this.state.player.x;
        const dy = mate.y - this.state.player.y;
        const mx = cx + dx * z;
        const my = cy + dy * z;
        if (settings.visuals.teammateTracers) {
          this.renderer.drawLine(cx, cy, mx, my, {
            color,
            lineWidth: 1.5,
            dash: [6, 4],
          });
        }
        if (!settings.visuals.performanceMode && !settings.combat.legitMode && mate.sid > 0 && Math.hypot(dx, dy) <= 480) {
          this.drawSidBadge(mx, my + 36 * z, mate.sid, "#4ade80");
        }
      }
    }

    // 4b. Headless In-Tab Multibox Bot Tracers (clamped to screen edge so off-screen bots are always locatable)
    const bots = this.getBots?.() ?? [];
    for (const bot of bots) {
      if (bot.status !== "alive") continue;
      const dx = bot.x - this.state.player.x;
      const dy = bot.y - this.state.player.y;
      const dist = Math.hypot(dx, dy);
      const bx = Math.max(40, Math.min(w - 40, cx + dx * z));
      const by = Math.max(40, Math.min(h - 40, cy + dy * z));
      this.renderer.drawLine(cx, cy, bx, by, {
        color: "#22d3ee",
        lineWidth: 1.8,
        dash: [6, 4],
      });
      this.renderer.drawLabel(bx, by - 14, `${bot.name} · ${Math.round(dist)}px`, {
        color: "#67e8f9",
        font: "700 10.5px ui-monospace, monospace",
      });
    }

    // 5. Visual Aim Line
    if (settings.visuals.visualAim) {
      this.renderer.drawLine(
        cx,
        cy,
        cx + Math.cos(this.state.mouse.angle) * 260,
        cy + Math.sin(this.state.mouse.angle) * 260,
        { color: theme.hi, lineWidth: 1.5, alpha: 0.6, dash: [5, 5] },
      );
    }

    // 6. Custom Crosshair
    if (settings.visuals.customCrosshair) {
      const color = settings.visuals.rainbowTracers ? rainbowColor : theme.hi;
      this.renderer.drawCrosshair(this.state.mouse.x, this.state.mouse.y, 14, color, 4);
      this.renderer.drawCircle(this.state.mouse.x, this.state.mouse.y, 8, { color, lineWidth: 1.5 });
    }

    // 7. Corner Radar
    if (settings.visuals.radar) {
      const size = Math.max(96, Math.min(200, Number(settings.visuals.radarSize) || 132));
      const range = Math.max(500, Math.min(2500, Number(settings.visuals.radarRange) || 1100));
      this.renderRadar(this.ctx, w, h, size, range, theme.accent, theme.hi, settings.visuals.performanceMode);
    }
  }

  private renderRadar(
    ctx: CanvasRenderingContext2D,
    screenW: number,
    screenH: number,
    size: number,
    range: number,
    accent: string,
    hi: string,
    performanceMode = false,
  ): void {
    const padX = 16;
    const padBottom = 26;
    const rx = screenW - size - padX;
    const ry = screenH - size - padBottom;
    const centerX = rx + size / 2;
    const centerY = ry + size / 2;
    const radius = size / 2;

    ctx.save();
    // Panel: same dark glass + accent border as the DOM HUD panels.
    const bg = ctx.createRadialGradient(centerX, centerY, radius * 0.1, centerX, centerY, radius);
    bg.addColorStop(0, "rgba(22, 22, 34, 0.86)");
    bg.addColorStop(1, "rgba(12, 12, 20, 0.86)");
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
    ctx.fill();
    if (!performanceMode) {
      ctx.shadowColor = accent;
      ctx.shadowBlur = 10;
    }
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.shadowBlur = 0;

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

      const px = centerX + (dx / range) * (radius - 6);
      const py = centerY + (dy / range) * (radius - 6);

      if (ent.type === RawEntityType.PLAYER) {
        ctx.fillStyle = isAlly(this.state, ent) ? "#4ade80" : "#ff4d6d";
        ctx.beginPath();
        ctx.arc(px, py, 3.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (ent.type === RawEntityType.TRAP) {
        ctx.fillStyle = isAlly(this.state, ent) ? "#38bdf8" : "#f59e0b";
        ctx.fillRect(px - 2, py - 2, 4, 4);
      } else if (
        ent.type === RawEntityType.SPIKE ||
        ent.type === RawEntityType.HARD_SPIKE ||
        ent.type === RawEntityType.WOOD_SPIKE
      ) {
        ctx.fillStyle = isAlly(this.state, ent) ? "rgba(74,222,128,0.55)" : "rgba(248,113,113,0.55)";
        ctx.fillRect(px - 1.5, py - 1.5, 3, 3);
      }
    }

    // In-tab bots on radar (cyan dots, clamped to radar rim if beyond range)
    const radarBots = this.getBots?.() ?? [];
    for (const bot of radarBots) {
      if (bot.status !== "alive") continue;
      const dx = bot.x - this.state.player.x;
      const dy = bot.y - this.state.player.y;
      const dist = Math.hypot(dx, dy);
      const scale = dist > range ? (radius - 6) / dist : (radius - 6) / range;
      const px = centerX + dx * scale;
      const py = centerY + dy * scale;
      ctx.fillStyle = "#22d3ee";
      ctx.beginPath();
      ctx.arc(px, py, 4, 0, Math.PI * 2);
      ctx.fill();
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

    // Range label pill under the radar
    ctx.font = "800 9px Inter, system-ui, sans-serif";
    const label = `${Math.round(range)}u`;
    const tw = ctx.measureText(label).width;
    const lx = centerX - tw / 2 - 6;
    const ly = ry + size - 7;
    ctx.fillStyle = "rgba(12, 12, 20, 0.9)";
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(lx, ly, tw + 12, 14, 7);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = hi;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, centerX, ly + 7.5);
    ctx.restore();
  }
}
