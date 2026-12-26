import { GameMath, Vec2 } from "sploop.io-api";
import type { ThalorState, TrackedEntity } from "../protocol.js";
import type { ThalorSettings } from "../settings/index.js";
import type { CombatDeps, CombatTick } from "./types.js";

export function predictTargetPosition(
  player: { x: number; y: number },
  target: TrackedEntity,
  projectileSpeed = 28,
): Vec2 {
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

export function computeAimAngle(
  state: ThalorState,
  settings: ThalorSettings,
  target: TrackedEntity | null,
  projectileSpeed = 28,
): number {
  if (!target) return state.mouse.angle;
  const origin = new Vec2(state.player.x, state.player.y);
  if (!settings.combat.predictiveAim) {
    return origin.angleTo(target);
  }
  const pred = predictTargetPosition(state.player, target, projectileSpeed);
  return origin.angleTo(pred);
}

/**
 * Aimbot module: runs before the manual-busy gate so it still helps while swinging or bullspamming.
 * Compares against the angle actually on the wire and only re-sends when > ~2 deg off or every 400ms.
 */
export class AimbotModule {
  private readonly state: ThalorState;
  private readonly protocol: CombatDeps["protocol"];
  private lastAimSentAt = 0;

  constructor(deps: Pick<CombatDeps, "state" | "protocol">) {
    this.state = deps.state;
    this.protocol = deps.protocol;
  }

  tick(tick: CombatTick, trapped: boolean): void {
    const { now, settings, enemy, nearDist, isLegit } = tick;
    if (isLegit || !settings.combat.aimbot || !enemy || nearDist > settings.combat.aimbotRange || trapped || this.state.flags.fastBreaking) {
      return;
    }
    const aim = computeAimAngle(this.state, settings, enemy, 28);
    const wire = this.protocol.getLastSentAngle();
    const diff = Number.isFinite(wire)
      ? Math.abs(Math.atan2(Math.sin(aim - wire), Math.cos(aim - wire)))
      : Infinity;
    if (diff > 0.035 || now - this.lastAimSentAt > 400) {
      this.lastAimSentAt = now;
      this.protocol.sendAngle(aim);
    }
  }

  reset(): void {
    this.lastAimSentAt = 0;
  }
}
