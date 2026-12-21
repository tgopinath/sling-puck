import type { BoardGeometry } from '../core/geometry';
import type { Obstacle, PhysicsManager } from '../core/PhysicsManager';
import { startPositions } from '../core/PuckController';
import type { TerritoryManager } from '../core/TerritoryManager';

/**
 * Mini-games run on the same board, physics and shot as the match. A mini-game
 * is a small rules object plugged into GameManager (solo mode): it places pucks
 * and obstacles, watches the physics every frame and says when the run is over.
 */
export type MiniId = 'targets' | 'carrom' | 'survival' | 'tricks';

export interface MiniZone {
  kind: 'target' | 'pocket' | 'hole';
  x: number;
  y: number;
  r: number;
  label?: string;
}

export interface MiniExtras {
  zones: MiniZone[];
  obstacles: Obstacle[];
}

export interface MiniHud {
  title: string;
  /** big number on the player's panel */
  score: string;
  /** small line under the player's name */
  sub: string;
  /** the top panel: goal, best, shots left */
  info: string;
  infoSub: string;
  /** seconds left, or null for no clock */
  clock: number | null;
}

export interface MiniResult {
  win: boolean;
  title: string;
  sub: string;
  score: number;
  /** labels/values for the two boxes on the result card */
  stats: [string, string][];
}

export interface MiniCtx {
  physics: PhysicsManager;
  territory: TerritoryManager;
  /** match seconds (excludes countdown and pause) */
  clock: number;
  effect(x: number, y: number, big?: boolean): void;
  sound(kind: 'hit' | 'pocket' | 'foul' | 'shot'): void;
}

export interface MiniGame {
  readonly id: MiniId;
  readonly name: string;
  setup(ctx: MiniCtx): void;
  /** a valid shot was just fired with this puck */
  onShot(ctx: MiniCtx, puckId: number): void;
  update(ctx: MiniCtx, dt: number): void;
  /** non-null ends the run */
  result(ctx: MiniCtx): MiniResult | null;
  hud(ctx: MiniCtx): MiniHud;
  extras(): MiniExtras;
  canGrab?(ctx: MiniCtx, puckId: number): boolean;
}

export const speedOf = (physics: PhysicsManager, id: number) => {
  const p = physics.pucks.get(id);
  if (!p) return 0;
  const v = p.body.getLinearVelocity();
  return Math.hypot(v.x, v.y);
};

/** The bottom player's start slots (same arc as a match). */
export const homeSlots = (g: BoardGeometry, n: number) => startPositions(g, 'bottom', n);

/** A start slot with no puck on it (or the least crowded one). */
export function freeHomeSlot(physics: PhysicsManager, n = 5, ignore = -1) {
  let best = homeSlots(physics.g, n)[0];
  let bestGap = -1;
  for (const s of homeSlots(physics.g, n)) {
    let gap = Infinity;
    for (const p of physics.pucks.values()) {
      if (p.id === ignore) continue;
      const q = p.body.getPosition();
      gap = Math.min(gap, Math.hypot(q.x - s.x, q.y - s.y));
    }
    if (gap > bestGap) { bestGap = gap; best = s; }
  }
  return best;
}

/**
 * Pucks of the player that have stopped in the far half (or that a mini-game
 * says are spent) slide back to a free start slot so play can go on.
 */
export class SpentReturner {
  private still = new Map<number, number>();
  constructor(private slots = 5) {}
  update(ctx: MiniCtx, dt: number, owner: 'p1' | 'p2' = 'p1', onReturn?: (id: number) => void) {
    for (const p of ctx.physics.pucks.values()) {
      if (p.owner !== owner || p.held) { this.still.delete(p.id); continue; }
      const far = ctx.territory.zoneOf(p.id) === 'top' && ctx.territory.placementOf(p.id) === 'top';
      if (!far || speedOf(ctx.physics, p.id) > 0.25) { this.still.delete(p.id); continue; }
      const t = (this.still.get(p.id) ?? 0) + dt;
      this.still.set(p.id, t);
      if (t < 0.5) continue;
      this.still.delete(p.id);
      const s = freeHomeSlot(ctx.physics, this.slots, p.id);
      ctx.physics.placePuck(p.id, s.x, s.y);
      ctx.territory.register(p.id, s.y);
      onReturn?.(p.id);
    }
  }
}

/** Small seeded random for repeatable tests. */
export function seeded(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
}
