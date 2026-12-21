import { describe, expect, it } from 'vitest';
import { cloneConfig, DEFAULT_CONFIG } from '../src/config';
import { computeShot, pullPointFor } from '../src/core/ElasticBandController';
import { GameManager } from '../src/core/GameManager';
import { bandContactY } from '../src/core/geometry';
import { PhysicsManager } from '../src/core/PhysicsManager';
import { TerritoryManager } from '../src/core/TerritoryManager';
import { EMPTY_BESTS, isUnlocked, normalizeBests, recordScore, recordTrick, totalStars } from '../src/minigames/bests';
import { homeSlots, seeded, type MiniCtx } from '../src/minigames/MiniGame';
import { COIN_POINTS, FOUL_POINTS, PocketShot, pockets, POCKET_SHOTS, QUEEN_POINTS } from '../src/minigames/PocketShot';
import { survived, waveSpec } from '../src/minigames/survival';
import { TargetPractice, targetRadius, targetValue } from '../src/minigames/TargetPractice';
import { TRICK_LEVELS } from '../src/minigames/trickLevels';
import { simulateTrick } from '../src/minigames/trickSim';
import { starsFor, TrickShots } from '../src/minigames/TrickShots';

function makeCtx() {
  const physics = new PhysicsManager(cloneConfig(DEFAULT_CONFIG));
  const territory = new TerritoryManager(physics.g);
  const ctx: MiniCtx & { hits: number } = { physics, territory, clock: 0, hits: 0, effect: () => { ctx.hits++; }, sound: () => {} };
  return ctx;
}

/** Step physics + the mini-game for up to `seconds`, like GameManager does. */
function run(ctx: MiniCtx, mini: { update(c: MiniCtx, dt: number): void }, seconds: number) {
  const dt = ctx.physics.cfg.physics.fixedTimestep;
  for (let i = 0; i < seconds / dt; i++) {
    ctx.physics.step();
    for (const p of ctx.physics.pucks.values()) ctx.territory.update(p.id, p.body.getPosition().y);
    ctx.clock += dt;
    mini.update(ctx, dt);
  }
}

/** Fire puck `id` from the bottom band the way a released finger does. */
function fire(ctx: MiniCtx, id: number, x: number, angle: number, power: number) {
  const ph = ctx.physics;
  const anchor = { x, y: bandContactY(ph.g, 'bottom') };
  const pos = pullPointFor(ph.cfg.shot, 'bottom', anchor, angle, power);
  ph.placePuck(id, pos.x, pos.y);
  ctx.territory.register(id, pos.y);
  ph.launch(ph.pucks.get(id)!, computeShot(ph.cfg.shot, 'bottom', anchor, pos));
}

describe('mini-game bests (local only)', () => {
  it('keeps the higher score and flags new bests', () => {
    let b = EMPTY_BESTS;
    ({ bests: b } = recordScore(b, 'targets', 18));
    const r = recordScore(b, 'targets', 12);
    expect(r.isNew).toBe(false);
    expect(r.bests.targets).toBe(18);
    expect(recordScore(b, 'targets', 25)).toMatchObject({ isNew: true, bests: { targets: 25 } });
  });
  it('stores stars per trick level and unlocks the next level', () => {
    let b = EMPTY_BESTS;
    expect(isUnlocked(b, 1)).toBe(true);
    expect(isUnlocked(b, 2)).toBe(false);
    ({ bests: b } = recordTrick(b, 1, 2));
    expect(isUnlocked(b, 2)).toBe(true);
    expect(recordTrick(b, 1, 1).isNew).toBe(false);
    ({ bests: b } = recordTrick(b, 1, 3));
    ({ bests: b } = recordTrick(b, 2, 1));
    expect(totalStars(b)).toBe(4);
  });
  it('repairs bad saved data', () => {
    expect(normalizeBests({ targets: -3, carrom: 'x', survival: 4.7, tricks: { 1: 9, 2: 'a' } })).toEqual({ targets: 0, carrom: 0, survival: 4, tricks: { 1: 3 } });
    expect(normalizeBests(null)).toEqual(EMPTY_BESTS);
  });
});

describe('survival waves', () => {
  it('ramp up: smarter AI, then shorter clock, more pucks for you, fewer for it', () => {
    expect(waveSpec(1)).toMatchObject({ difficulty: 'easy', seconds: 60, yours: 5, theirs: 5 });
    expect(waveSpec(2).difficulty).toBe('medium');
    expect(waveSpec(3).difficulty).toBe('hard');
    for (let w = 1; w < 30; w++) {
      const a = waveSpec(w), b = waveSpec(w + 1);
      expect(b.seconds).toBeLessThanOrEqual(a.seconds);
      expect(b.yours).toBeGreaterThanOrEqual(a.yours);
      expect(b.theirs).toBeLessThanOrEqual(a.theirs);
      expect(b.seconds).toBeGreaterThanOrEqual(30);
      expect(b.yours).toBeLessThanOrEqual(7);
      expect(b.theirs).toBeGreaterThanOrEqual(3);
    }
  });
  it('a win or a draw survives a wave; an AI win ends the run', () => {
    expect(survived({ kind: 'win', winner: { isAI: false } })).toBe(true);
    expect(survived({ kind: 'draw' })).toBe(true);
    expect(survived({ kind: 'win', winner: { isAI: true } })).toBe(false);
  });
});

describe('target practice', () => {
  it('values grow with distance from the slot and targets shrink', () => {
    expect(targetValue(0, -1.2)).toBe(1);
    expect(targetValue(4, -5)).toBe(5);
    expect(targetRadius(5)).toBeLessThan(targetRadius(1));
  });
  it('targets spawn in the far half, apart from each other', () => {
    const ctx = makeCtx();
    const tp = new TargetPractice(seeded(7));
    tp.setup(ctx);
    for (let i = 0; i < 40; i++) tp.targets.push(tp.spawn(ctx));
    for (const t of tp.targets) {
      expect(t.y).toBeLessThan(-ctx.physics.g.dividerHalf - 1);
      expect(t.y).toBeGreaterThan(-ctx.physics.g.bandOffset + 0.5);
      expect(Math.abs(t.x)).toBeLessThan(ctx.physics.g.halfW - 1);
    }
    const first = tp.targets.slice(0, 3);
    for (const a of first) for (const b of first) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.r + b.r);
  });
  it('a real shot through the slot scores the target it hits, and the spent puck comes back', () => {
    const ctx = makeCtx();
    const tp = new TargetPractice(seeded(3));
    tp.setup(ctx);
    tp.targets = [{ kind: 'target', x: 0, y: -3, r: targetRadius(3), value: 3, label: '3' }];
    fire(ctx, 1, 0, 0, 0.4);
    tp.onShot(ctx, 1);
    run(ctx, tp, 6);
    expect(tp.score).toBe(3);
    expect(tp.hits).toBe(1);
    expect(tp.targets.length).toBe(1); // a new one replaced it
    expect(ctx.territory.zoneOf(1)).toBe('bottom');
    expect(ctx.physics.pucks.get(1)!.body.getPosition().y).toBeGreaterThan(4);
  });
  it('ends when the clock runs out', () => {
    const ctx = makeCtx();
    const tp = new TargetPractice(seeded(1), 10);
    tp.setup(ctx);
    expect(tp.result(ctx)).toBeNull();
    ctx.clock = tp.seconds;
    expect(tp.result(ctx)).toMatchObject({ win: false, score: 0, stats: [['Score', '0'], ['Best', '10']] });
  });
});

describe('pocket shot', () => {
  it('racks six black coins and the queen in the far half, three strikers on your band', () => {
    const ctx = makeCtx();
    const ps = new PocketShot();
    ps.setup(ctx);
    const all = [...ctx.physics.pucks.values()];
    expect(all.filter((p) => p.owner === 'p1').length).toBe(3);
    expect(all.filter((p) => p.colour === 'black').length).toBe(6);
    expect(all.filter((p) => p.colour === 'red').length).toBe(1);
    for (const p of all.filter((q) => q.owner === 'p2')) expect(p.body.getPosition().y).toBeLessThan(-1);
    expect(ps.shotsLeft).toBe(POCKET_SHOTS);
  });
  it('pockets coins (10) and the queen (50); a pocketed striker is a foul and goes home', () => {
    const ctx = makeCtx();
    const ps = new PocketShot();
    ps.setup(ctx);
    const [p0, p1] = pockets(ctx.physics.g);
    const coin = [...ctx.physics.pucks.values()].find((p) => p.colour === 'black')!;
    const queen = [...ctx.physics.pucks.values()].find((p) => p.colour === 'red')!;
    ctx.physics.placePuck(coin.id, p0.x, p0.y);
    ps.update(ctx, 0.01);
    expect(ps.score).toBe(COIN_POINTS);
    expect(ctx.physics.pucks.has(coin.id)).toBe(false);
    ctx.physics.placePuck(queen.id, p1.x, p1.y);
    ps.update(ctx, 0.01);
    expect(ps.score).toBe(COIN_POINTS + QUEEN_POINTS);
    ctx.physics.placePuck(1, p0.x, p0.y);
    ps.update(ctx, 0.01);
    expect(ps.fouls).toBe(1);
    expect(ps.score).toBe(COIN_POINTS + QUEEN_POINTS - FOUL_POINTS);
    expect(ctx.physics.pucks.get(1)!.body.getPosition().y).toBeGreaterThan(4);
    expect(ps.coinsLeft).toBe(5);
  });
  it('a real shot breaks the rack', () => {
    const ctx = makeCtx();
    const ps = new PocketShot();
    ps.setup(ctx);
    const before = [...ctx.physics.pucks.values()].filter((p) => p.owner === 'p2').map((p) => ({ ...p.body.getPosition() }));
    fire(ctx, 2, 0, 0, 0.7);
    ps.onShot();
    run(ctx, ps, 6);
    const moved = [...ctx.physics.pucks.values()].filter((p) => p.owner === 'p2').some((p, i) => Math.hypot(p.body.getPosition().x - before[i].x, p.body.getPosition().y - before[i].y) > 0.3);
    expect(moved || ps.pocketed > 0).toBe(true);
    expect(ps.shotsLeft).toBe(POCKET_SHOTS - 1);
  });
  it('ends when the shots run out and the board is still, or when the board is cleared', () => {
    const ctx = makeCtx();
    const ps = new PocketShot();
    ps.setup(ctx);
    for (let i = 0; i < POCKET_SHOTS; i++) ps.onShot();
    expect(ps.canGrab()).toBe(false);
    expect(ps.result(ctx)?.win).toBe(false);
    const ctx2 = makeCtx();
    const ps2 = new PocketShot();
    ps2.setup(ctx2);
    const [p0] = pockets(ctx2.physics.g);
    for (const p of [...ctx2.physics.pucks.values()].filter((q) => q.owner === 'p2')) { ctx2.physics.placePuck(p.id, p0.x, p0.y); ps2.update(ctx2, 0.01); }
    const r = ps2.result(ctx2)!;
    expect(r.win).toBe(true);
    expect(r.score).toBe(6 * COIN_POINTS + QUEEN_POINTS + POCKET_SHOTS * 5);
  });
});

describe('trick shots', () => {
  it('has 20+ levels with ids 1..n, three shots each', () => {
    expect(TRICK_LEVELS.length).toBeGreaterThanOrEqual(20);
    TRICK_LEVELS.forEach((l, i) => {
      expect(l.id).toBe(i + 1);
      expect(l.shots).toBe(3);
      expect(l.name.length).toBeGreaterThan(2);
      expect(l.hint.length).toBeGreaterThan(5);
    });
    expect(new Set(TRICK_LEVELS.map((l) => l.name)).size).toBe(TRICK_LEVELS.length);
  });

  it('holes sit on the board, off the divider, and your start pucks are clear of every obstacle', () => {
    const ctx = makeCtx();
    const g = ctx.physics.g;
    ctx.physics.addObstacles(TRICK_LEVELS.flatMap((l) => l.obstacles)); // compile check of every shape
    for (const l of TRICK_LEVELS) {
      expect(Math.abs(l.hole.x) + l.hole.r).toBeLessThanOrEqual(g.halfW);
      expect(Math.abs(l.hole.y)).toBeGreaterThan(g.dividerHalf + l.hole.r * 0.5);
      expect(Math.abs(l.hole.y)).toBeLessThan(g.bandOffset);
      for (const s of homeSlots(g, 1)) {
        for (const o of l.obstacles) {
          const reach = o.kind === 'circle' ? o.r : Math.hypot(o.hw, o.hh);
          expect(Math.hypot(s.x - o.x, s.y - o.y), `level ${l.id}`).toBeGreaterThan(g.r + Math.min(reach, 0.2));
          if (o.kind === 'box') expect(Math.abs(s.y - o.y) > g.r + o.hh || Math.hypot(s.x - o.x, s.y - o.y) > reach + g.r, `level ${l.id}`).toBe(true);
        }
      }
    }
  });

  it('every level is solvable: its stored solution sinks a puck on the real physics', () => {
    for (const l of TRICK_LEVELS) expect(simulateTrick(l, l.solution).sunk, `level ${l.id} ${l.name}`).toBe(true);
  }, 60000);

  it('a first-shot solve gives three stars through the mini-game rules', () => {
    const l = TRICK_LEVELS[0];
    const ctx = makeCtx();
    const tr = new TrickShots(l);
    tr.setup(ctx);
    fire(ctx, 1, l.solution.x, l.solution.angle, l.solution.power);
    tr.onShot(ctx, 1);
    run(ctx, tr, 6);
    expect(tr.sunk).toBe(true);
    expect(tr.result(ctx)).toMatchObject({ win: true, score: 3 });
    expect(starsFor(2)).toBe(2);
    expect(starsFor(3)).toBe(1);
  });

  it('three misses and a still board is a fail', () => {
    const l = TRICK_LEVELS[0];
    const ctx = makeCtx();
    const tr = new TrickShots(l);
    tr.setup(ctx);
    // three soft misses into the divider: each spent puck is cleared and a fresh one appears
    for (let shot = 1; shot <= 3; shot++) {
      const id = [...ctx.physics.pucks.keys()][0];
      expect(tr.canGrab()).toBe(true);
      fire(ctx, id, -3, 0, 0.3);
      tr.onShot(ctx, id);
      expect(tr.canGrab()).toBe(false);
      run(ctx, tr, 5);
    }
    expect(ctx.physics.pucks.size).toBe(0);
    expect(tr.result(ctx)).toMatchObject({ win: false, score: 0 });
  });
});

describe('GameManager runs mini-games and survival waves', () => {
  const noop = () => new Proxy({}, { get: () => () => {} });
  it('solo mode: one player, mini-game pucks and extras, HUD and a result', () => {
    const gm = new GameManager(cloneConfig(DEFAULT_CONFIG), noop() as never, noop() as never);
    const huds: unknown[] = [];
    let over: unknown = null;
    gm.onMiniHud = (h) => huds.push(h);
    gm.onMiniOver = (r) => { over = r; };
    const tp = new TargetPractice(seeded(5), 0, 2);
    gm.start({ mode: 'solo', mini: tp, difficulty: 'easy', rules: 'race', matchLength: 0, aimGuide: false, haptics: false });
    expect(gm.players.length).toBe(1);
    expect(gm.physics.pucks.size).toBe(4);
    let t = 0;
    for (let i = 0; i < 60 * 6; i++) gm.frame(1 / 60, (t += 1 / 60));
    expect(gm.renderState(t).extras?.zones.length).toBe(3);
    expect(huds.length).toBeGreaterThan(0);
    expect(over).toMatchObject({ title: "Time's up" });
    expect(gm.state).toBe('over');
  });
  it('survival waves can give each side its own puck count', () => {
    const gm = new GameManager(cloneConfig(DEFAULT_CONFIG), noop() as never, noop() as never);
    const w = waveSpec(6);
    gm.start({ mode: 'ai', difficulty: w.difficulty, rules: 'race', matchLength: 60, aimGuide: false, haptics: false, puckCounts: { p1: w.yours, p2: w.theirs } });
    const mine = [...gm.physics.pucks.values()].filter((p) => p.owner === 'p1').length;
    const theirs = [...gm.physics.pucks.values()].filter((p) => p.owner === 'p2').length;
    expect([mine, theirs]).toEqual([7, 4]);
  });
});
