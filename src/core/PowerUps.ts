import type { Side } from '../config';
import type { BoardGeometry } from './geometry';

/** Optional power-ups (match setting, off by default so the traditional game stays the default).
 *  A glowing orb appears on one side of the board now and then; the player whose shot sends a puck
 *  through it gets the power:
 *   - turbo:  that player's shots fly 35% faster for 6 s
 *   - freeze: the other player can't touch a puck for 3 s */
export type PowerKind = 'turbo' | 'freeze';

export interface Orb { kind: PowerKind; x: number; y: number; side: Side; born: number }
export interface PowerEvent { kind: PowerKind; by: string; x: number; y: number }

export const ORB_RADIUS = 0.55;
export const ORB_LIFE = 9;           // seconds an orb waits before fading
export const TURBO_SECONDS = 6;
export const FREEZE_SECONDS = 3;
export const TURBO_FACTOR = 1.35;
const GAP_MIN = 5, GAP_MAX = 9;       // seconds between orbs

export interface PuckPos { id: number; x: number; y: number; held: boolean }

export class PowerUps {
  orb: Orb | null = null;
  private nextAt: number;
  private turbo = new Map<string, number>();   // player id → until
  private frozen = new Map<string, number>();  // player id → until
  private sideToggle: Side = Math.random() < 0.5 ? 'top' : 'bottom';

  constructor(private g: BoardGeometry, start: number, private rand: () => number = Math.random) {
    this.nextAt = start + GAP_MIN;
  }

  /** Where an orb may appear: inside one half, clear of the walls, the slot area and the band. */
  spawnPoint(side: Side): { x: number; y: number } {
    const g = this.g;
    const x = (this.rand() * 2 - 1) * (g.halfW - 1.3);
    const near = g.dividerHalf + 1.6, far = g.bandOffset - 1.2;
    const d = near + this.rand() * Math.max(0.1, far - near);
    return { x, y: side === 'top' ? -d : d };
  }

  /** Advance one frame. `shooter` maps a puck to the player whose shot last sent it. */
  update(now: number, pucks: PuckPos[], shooter: Map<number, string>, opponentOf: (id: string) => string | undefined): PowerEvent | null {
    if (this.orb && now - this.orb.born > ORB_LIFE) { this.orb = null; this.nextAt = now + GAP_MIN; }
    if (!this.orb && now >= this.nextAt) {
      const side = this.sideToggle;
      this.sideToggle = side === 'top' ? 'bottom' : 'top';
      const p = this.spawnPoint(side);
      this.orb = { kind: this.rand() < 0.5 ? 'turbo' : 'freeze', x: p.x, y: p.y, side, born: now };
    }
    const o = this.orb;
    if (!o) return null;
    for (const p of pucks) {
      if (p.held) continue;
      const by = shooter.get(p.id);
      if (!by) continue;
      if (Math.hypot(p.x - o.x, p.y - o.y) > this.g.r + ORB_RADIUS) continue;
      this.orb = null;
      this.nextAt = now + GAP_MIN + this.rand() * (GAP_MAX - GAP_MIN);
      if (o.kind === 'turbo') this.turbo.set(by, now + TURBO_SECONDS);
      else { const opp = opponentOf(by); if (opp) this.frozen.set(opp, now + FREEZE_SECONDS); }
      return { kind: o.kind, by, x: o.x, y: o.y };
    }
    return null;
  }

  speedFactor(player: string, now: number) { return (this.turbo.get(player) ?? 0) > now ? TURBO_FACTOR : 1; }
  isFrozen(player: string, now: number) { return (this.frozen.get(player) ?? 0) > now; }
  turboLeft(player: string, now: number) { return Math.max(0, (this.turbo.get(player) ?? 0) - now); }
}
