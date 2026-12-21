import { homeSlots, speedOf, SpentReturner, type MiniCtx, type MiniGame, type MiniHud, type MiniResult, type MiniZone } from './MiniGame';

export const TARGET_SECONDS = 45;
const PUCKS = 4;

export interface Target extends MiniZone { value: number }

/** Value of a target by distance from the slot: further = worth more (1–5), and a little smaller. */
export function targetValue(x: number, y: number) {
  return Math.max(1, Math.min(5, Math.round(Math.hypot(x, y) / 1.15)));
}
export const targetRadius = (value: number) => 1.02 - value * 0.09;

/**
 * Target practice: 45 seconds, numbered targets in the far half. A shot puck
 * that touches a target scores its number; hitting more than one with the same
 * shot doubles each extra target. Spent pucks slide back to your band.
 */
export class TargetPractice implements MiniGame {
  readonly id = 'targets' as const;
  readonly name = 'Target practice';
  score = 0;
  hits = 0;
  shots = 0;
  targets: Target[] = [];
  private live = new Map<number, number>(); // puck → targets hit this shot
  private returner = new SpentReturner(PUCKS);

  constructor(private rand: () => number = Math.random, private best = 0, public seconds = TARGET_SECONDS) {}

  setup(ctx: MiniCtx) {
    let id = 1;
    for (const s of homeSlots(ctx.physics.g, PUCKS)) {
      ctx.physics.addPuck({ id, owner: 'p1', colour: 'white', home: 'bottom' }, s.x, s.y);
      ctx.territory.register(id, s.y);
      id++;
    }
    for (let i = 0; i < 3; i++) this.targets.push(this.spawn(ctx));
  }

  /** A new target in the far half, clear of the walls, band, slot, other targets and resting pucks. */
  spawn(ctx: MiniCtx): Target {
    const g = ctx.physics.g;
    for (let tries = 0; tries < 60; tries++) {
      const x = (this.rand() * 2 - 1) * (g.halfW - 1.1);
      const y = -(g.dividerHalf + 1.3 + this.rand() * (g.bandOffset - g.dividerHalf - 2.3));
      const value = targetValue(x, y);
      const r = targetRadius(value);
      const clear = this.targets.every((t) => Math.hypot(t.x - x, t.y - y) > t.r + r + 0.5)
        && [...ctx.physics.pucks.values()].every((p) => { const q = p.body.getPosition(); return Math.hypot(q.x - x, q.y - y) > r + g.r + 0.2; });
      if (clear || tries === 59) return { kind: 'target', x, y, r, value, label: String(value) };
    }
    throw new Error('unreachable');
  }

  onShot(_ctx: MiniCtx, puckId: number) {
    this.shots++;
    this.live.set(puckId, 0);
  }

  update(ctx: MiniCtx, dt: number) {
    const g = ctx.physics.g;
    for (const [id, n] of [...this.live]) {
      const p = ctx.physics.pucks.get(id);
      if (!p || speedOf(ctx.physics, id) < 0.05) { this.live.delete(id); continue; }
      const q = p.body.getPosition();
      for (const t of [...this.targets]) {
        if (Math.hypot(q.x - t.x, q.y - t.y) > g.r + t.r * 0.85) continue;
        const pts = t.value * (n > 0 ? 2 : 1);
        this.score += pts;
        this.hits++;
        this.live.set(id, n + 1);
        this.targets.splice(this.targets.indexOf(t), 1);
        this.targets.push(this.spawn(ctx));
        ctx.effect(t.x, t.y, pts >= 4);
        ctx.sound('hit');
      }
    }
    this.returner.update(ctx, dt, 'p1', (id) => this.live.delete(id));
  }

  result(ctx: MiniCtx): MiniResult | null {
    if (ctx.clock < this.seconds) return null;
    const newBest = this.score > this.best;
    return {
      win: this.score > 0,
      title: newBest && this.score > 0 ? 'New best!' : "Time's up",
      sub: `${this.hits} target${this.hits === 1 ? '' : 's'} from ${this.shots} shot${this.shots === 1 ? '' : 's'}.`,
      score: this.score,
      stats: [['Score', String(this.score)], ['Best', String(Math.max(this.best, this.score))]],
    };
  }

  hud(ctx: MiniCtx): MiniHud {
    const acc = this.shots ? Math.round((this.hits / this.shots) * 100) : 0;
    return {
      title: this.name,
      score: String(this.score),
      sub: `${this.hits} hits · ${acc}% accuracy`,
      info: 'Hit the numbers',
      infoSub: `Best ${this.best} · extra targets in one shot score ×2`,
      clock: Math.max(0, this.seconds - ctx.clock),
    };
  }

  extras() {
    return { zones: this.targets, obstacles: [] };
  }
}
