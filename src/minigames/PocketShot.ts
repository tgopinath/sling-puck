import type { MiniCtx, MiniGame, MiniHud, MiniResult, MiniZone } from './MiniGame';
import { freeHomeSlot, homeSlots, speedOf, SpentReturner } from './MiniGame';

export const POCKET_SHOTS = 12;
export const COIN_POINTS = 10;
export const QUEEN_POINTS = 50;
export const FOUL_POINTS = 10;
export const SHOT_BONUS = 5;
const STRIKERS = 3;

/** The four pockets in the corners of the far half (in front of the far band). */
export function pockets(g: { halfW: number; bandOffset: number; dividerHalf: number }): MiniZone[] {
  const x = g.halfW - 0.82, r = 0.78;
  return [
    { kind: 'pocket', x: -x, y: -(g.bandOffset - 0.82), r },
    { kind: 'pocket', x, y: -(g.bandOffset - 0.82), r },
    { kind: 'pocket', x: -x, y: -(g.dividerHalf + 0.86), r },
    { kind: 'pocket', x, y: -(g.dividerHalf + 0.86), r },
  ];
}

/** Carrom-style rack: the red queen in the middle, six black coins around her. */
export function rack(cx: number, cy: number, gap: number) {
  const out = [{ x: cx, y: cy, queen: true }];
  for (let i = 0; i < 6; i++) out.push({ x: cx + Math.cos((i * Math.PI) / 3) * gap, y: cy + Math.sin((i * Math.PI) / 3) * gap, queen: false });
  return out;
}

/**
 * Pocket shot (carrom-style): shoot your white strikers through the slot and
 * knock the black coins (10) and the red queen (50) into the four pockets.
 * Pocketing your own striker is a foul (−10). 12 shots; clearing the board
 * early earns 5 per shot left.
 */
export class PocketShot implements MiniGame {
  readonly id = 'carrom' as const;
  readonly name = 'Pocket shot';
  score = 0;
  shotsLeft = POCKET_SHOTS;
  pocketed = 0;
  fouls = 0;
  private coins = new Set<number>();
  private queen = -1;
  private holes: MiniZone[] = [];
  private returner = new SpentReturner(STRIKERS);
  private stillCoin = new Map<number, number>();

  constructor(private best = 0) {}

  setup(ctx: MiniCtx) {
    const g = ctx.physics.g;
    this.holes = pockets(g);
    let id = 1;
    for (const s of homeSlots(g, STRIKERS)) {
      ctx.physics.addPuck({ id, owner: 'p1', colour: 'white', home: 'bottom' }, s.x, s.y);
      ctx.territory.register(id, s.y);
      id++;
    }
    for (const c of rack(0, -3.0, g.r * 2 + 0.06)) {
      ctx.physics.addPuck({ id, owner: 'p2', colour: c.queen ? 'red' : 'black', home: 'top' }, c.x, c.y);
      ctx.territory.register(id, c.y);
      this.coins.add(id);
      if (c.queen) this.queen = id;
      id++;
    }
  }

  get coinsLeft() { return this.coins.size; }

  canGrab() { return this.shotsLeft > 0; }

  onShot() { this.shotsLeft = Math.max(0, this.shotsLeft - 1); }

  update(ctx: MiniCtx, dt: number) {
    const ph = ctx.physics;
    for (const p of [...ph.pucks.values()]) {
      if (p.held) continue;
      const q = p.body.getPosition();
      const hole = this.holes.find((h) => Math.hypot(q.x - h.x, q.y - h.y) < h.r - 0.12);
      if (!hole) continue;
      if (this.coins.has(p.id)) {
        const pts = p.id === this.queen ? QUEEN_POINTS : COIN_POINTS;
        this.score += pts;
        this.pocketed++;
        this.coins.delete(p.id);
        ph.removePuck(p.id);
        ctx.effect(hole.x, hole.y, pts > COIN_POINTS);
        ctx.sound('pocket');
      } else {
        // own striker in a pocket: foul, it goes back to the band
        this.fouls++;
        this.score = Math.max(0, this.score - FOUL_POINTS);
        const s = freeHomeSlot(ph, STRIKERS, p.id);
        ph.placePuck(p.id, s.x, s.y);
        ctx.territory.register(p.id, s.y);
        ctx.sound('foul');
      }
    }
    // a coin knocked back through the slot is put back on the far half
    for (const id of this.coins) {
      if (ctx.territory.zoneOf(id) !== 'bottom' || speedOf(ph, id) > 0.2) { this.stillCoin.delete(id); continue; }
      const t = (this.stillCoin.get(id) ?? 0) + dt;
      this.stillCoin.set(id, t);
      if (t < 0.5) continue;
      this.stillCoin.delete(id);
      const spot = this.respot(ctx);
      ph.placePuck(id, spot.x, spot.y);
      ctx.territory.register(id, spot.y);
    }
    this.returner.update(ctx, dt, 'p1');
  }

  private respot(ctx: MiniCtx) {
    const ph = ctx.physics;
    for (const c of rack(0, -3.0, ph.g.r * 2 + 0.3)) {
      const free = [...ph.pucks.values()].every((p) => { const q = p.body.getPosition(); return Math.hypot(q.x - c.x, q.y - c.y) > ph.g.r * 2 + 0.05; });
      if (free) return c;
    }
    return { x: 0, y: -4.4 };
  }

  result(ctx: MiniCtx): MiniResult | null {
    const cleared = this.coins.size === 0;
    const outOfShots = this.shotsLeft === 0 && ctx.physics.atRest() && ctx.physics.hands.size === 0;
    if (!cleared && !outOfShots) return null;
    if (cleared) this.score += this.shotsLeft * SHOT_BONUS;
    const best = Math.max(this.best, this.score);
    return {
      win: cleared,
      title: cleared ? 'Board cleared!' : this.score > this.best && this.score > 0 ? 'New best!' : 'Out of shots',
      sub: cleared ? `All coins pocketed with ${this.shotsLeft} shot${this.shotsLeft === 1 ? '' : 's'} to spare (+${this.shotsLeft * SHOT_BONUS}).` : `${this.pocketed} pocketed${this.fouls ? ` · ${this.fouls} foul${this.fouls === 1 ? '' : 's'}` : ''}.`,
      score: this.score,
      stats: [['Score', String(this.score)], ['Best', String(best)]],
    };
  }

  hud(): MiniHud {
    return {
      title: this.name,
      score: String(this.score),
      sub: `${this.shotsLeft} shot${this.shotsLeft === 1 ? '' : 's'} left${this.fouls ? ` · ${this.fouls} foul${this.fouls === 1 ? '' : 's'}` : ''}`,
      info: `${this.coins.size} coin${this.coins.size === 1 ? '' : 's'} left`,
      infoSub: `Black ${COIN_POINTS} · queen ${QUEEN_POINTS} · best ${this.best}`,
      clock: null,
    };
  }

  extras() {
    return { zones: this.holes, obstacles: [] };
  }
}
