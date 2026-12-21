import type { MiniCtx, MiniGame, MiniHud, MiniResult } from './MiniGame';
import { homeSlots } from './MiniGame';
import type { TrickLevel } from './trickLevels';

/** Stars for a solved level: first shot 3, second 2, third 1. */
export const starsFor = (shotsUsed: number) => Math.max(1, 4 - shotsUsed);

/**
 * Trick shots: one hole, a few bars and bumpers, three shots. Sink your puck in
 * the hole, usually by banking it off a wall, a bar, the divider or the far
 * band. One puck sits on your band at a time; a spent puck is cleared away and
 * a fresh one appears, so every attempt starts from the same clean board.
 */
export class TrickShots implements MiniGame {
  readonly id = 'tricks' as const;
  readonly name = 'Trick shots';
  shotsUsed = 0;
  sunk = false;
  private rolling = -1;
  private still = 0;
  private nextId = 1;

  constructor(public level: TrickLevel, private bestStars = 0) {}

  setup(ctx: MiniCtx) {
    ctx.physics.addObstacles(this.level.obstacles);
    this.addPuck(ctx);
  }

  private addPuck(ctx: MiniCtx) {
    const s = homeSlots(ctx.physics.g, 1)[0];
    const id = this.nextId++;
    ctx.physics.addPuck({ id, owner: 'p1', colour: 'white', home: 'bottom' }, s.x, s.y);
    ctx.territory.register(id, s.y);
  }

  /** still waiting for a fired puck to stop? */
  get busy() { return this.rolling >= 0; }

  canGrab() { return !this.sunk && !this.busy && this.shotsUsed < this.level.shots; }

  onShot(_ctx?: MiniCtx, puckId = -1) { this.shotsUsed++; this.rolling = puckId; this.still = 0; }

  update(ctx: MiniCtx, dt = 0) {
    if (this.sunk) return;
    if (this.busy) {
      // the spent puck has stopped: clear it and put a fresh one on the band
      this.still = ctx.physics.atRest() && !ctx.physics.hands.size ? this.still + dt : 0;
      if (this.still > 0.35) {
        ctx.physics.removePuck(this.rolling);
        this.rolling = -1;
        if (this.shotsUsed < this.level.shots) this.addPuck(ctx);
      }
    }
    const h = this.level.hole;
    for (const p of [...ctx.physics.pucks.values()]) {
      if (p.held) continue;
      const q = p.body.getPosition();
      if (Math.hypot(q.x - h.x, q.y - h.y) >= h.r) continue;
      this.sunk = true;
      this.rolling = -1;
      ctx.physics.removePuck(p.id);
      ctx.effect(h.x, h.y, true);
      ctx.sound('pocket');
      return;
    }
  }

  result(ctx: MiniCtx): MiniResult | null {
    const lv = this.level;
    if (this.sunk) {
      const stars = starsFor(this.shotsUsed);
      return {
        win: true,
        title: stars === 3 ? 'Perfect shot!' : 'In the hole!',
        sub: `Level ${lv.id} · ${lv.name} solved in ${this.shotsUsed} shot${this.shotsUsed === 1 ? '' : 's'}.`,
        score: stars,
        stats: [['Stars', '★'.repeat(stars) + '☆'.repeat(3 - stars)], ['Best', '★'.repeat(Math.max(stars, this.bestStars)) + '☆'.repeat(3 - Math.max(stars, this.bestStars))]],
      };
    }
    if (this.shotsUsed < lv.shots || this.busy) return null;
    return {
      win: false,
      title: 'So close',
      sub: lv.hint,
      score: 0,
      stats: [['Level', String(lv.id)], ['Best', this.bestStars ? '★'.repeat(this.bestStars) + '☆'.repeat(3 - this.bestStars) : '–']],
    };
  }

  hud(): MiniHud {
    const left = this.level.shots - this.shotsUsed;
    return {
      title: this.name,
      score: `${left}`,
      sub: `shot${left === 1 ? '' : 's'} left · sink a puck in the hole`,
      info: `Level ${this.level.id} · ${this.level.name}`,
      infoSub: this.shotsUsed ? this.level.hint : 'Three shots. Bank off walls, bars, the divider or the far band.',
      clock: null,
    };
  }

  extras() {
    return { zones: [{ kind: 'hole' as const, ...this.level.hole }], obstacles: this.level.obstacles };
  }
}
