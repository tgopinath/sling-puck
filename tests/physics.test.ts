import { describe, expect, it } from 'vitest';
import { bandContactY, insideBoard } from '../src/core/geometry';
import { startPositions } from '../src/core/PuckController';
import { fingerShot, makeSim, runUntilRest } from './helpers';

function seeded(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
}

describe('physics integration', () => {
  it('a soft straight shot passes the slot and is counted', () => {
    const { sim, terr } = makeSim();
    sim.addPuck({ id: 1, owner: 'p2', colour: 'black', home: 'bottom' }, 0, bandContactY(sim.g, 'bottom') - 0.3);
    terr.register(1, sim.pucks.get(1)!.body.getPosition().y);
    const shot = fingerShot(sim, 1, 'bottom', 0, 0, 0.35);
    expect(shot?.valid).toBe(true);
    runUntilRest(sim, terr);
    expect(terr.zoneOf(1)).toBe('top');
  });

  it('a shot into the divider bounces back and stays home', () => {
    const { sim, terr } = makeSim();
    sim.addPuck({ id: 1, owner: 'p2', colour: 'black', home: 'bottom' }, -3, bandContactY(sim.g, 'bottom') - 0.3);
    terr.register(1, sim.pucks.get(1)!.body.getPosition().y);
    fingerShot(sim, 1, 'bottom', -3, 0, 0.5); // straight up into the solid divider
    runUntilRest(sim, terr);
    expect(terr.zoneOf(1)).toBe('bottom');
    expect(sim.pucks.get(1)!.body.getPosition().y).toBeGreaterThan(0);
  });

  it('min and max shots stay on the board and come to rest', () => {
    for (const power of [0, 1]) {
      const { sim, terr } = makeSim();
      sim.addPuck({ id: 1, owner: 'p2', colour: 'black', home: 'bottom' }, 1, bandContactY(sim.g, 'bottom') - 0.3);
      terr.register(1, 5);
      fingerShot(sim, 1, 'bottom', 1, 20, power);
      const t = runUntilRest(sim, terr);
      const p = sim.pucks.get(1)!.body.getPosition();
      expect(insideBoard(sim.g, p.x, p.y)).toBe(true);
      expect(t).toBeLessThan(12);
    }
  });

  it('200 random full-board shots: no tunnelling, no overlaps, everything stops', () => {
    const rnd = seeded(42);
    const { sim, terr } = makeSim();
    let id = 1;
    for (const side of ['top', 'bottom'] as const)
      for (const p of startPositions(sim.g, side, 5)) {
        sim.addPuck({ id, owner: side === 'top' ? 'p1' : 'p2', colour: side === 'top' ? 'white' : 'black', home: side }, p.x, p.y);
        terr.register(id, p.y);
        id++;
      }
    let maxSpeedSeen = 0;
    for (let n = 0; n < 200; n++) {
      // launch a random puck from wherever it is with a random impulse
      const list = [...sim.pucks.values()];
      const puck = list[Math.floor(rnd() * list.length)];
      const a = rnd() * Math.PI * 2;
      const sp = 4 + rnd() * 26;
      sim.launch(puck, { valid: true, pull: 1, power: 1, speed: sp, dir: { x: Math.cos(a), y: Math.sin(a) }, angleDeg: 0 });
      for (let i = 0; i < 240; i++) {
        sim.step();
        maxSpeedSeen = Math.max(maxSpeedSeen, sim.maxSpeedNow());
        for (const p of sim.pucks.values()) {
          const pos = p.body.getPosition();
          if (!insideBoard(sim.g, pos.x, pos.y, 0.02)) throw new Error(`puck ${p.id} escaped at ${pos.x},${pos.y}`);
          // never inside the solid divider
          if (Math.abs(pos.y) < sim.g.dividerHalf && Math.abs(pos.x) > sim.g.slotHalf + sim.g.postRadius * 2) throw new Error(`puck ${p.id} inside divider`);
          terr.update(p.id, pos.y);
        }
      }
    }
    runUntilRest(sim, terr, 15);
    expect(sim.atRest()).toBe(true);
    expect(maxSpeedSeen).toBeLessThanOrEqual(sim.cfg.physics.maxSpeed + 0.01);
    const ps = [...sim.pucks.values()].map((p) => p.body.getPosition());
    for (let i = 0; i < ps.length; i++)
      for (let j = i + 1; j < ps.length; j++) expect(Math.hypot(ps[i].x - ps[j].x, ps[i].y - ps[j].y)).toBeGreaterThan(sim.g.r * 2 - 0.05);
  });

  it('the band throws back a puck that hits it (no puck ends behind a band)', () => {
    const { sim, terr } = makeSim();
    sim.addPuck({ id: 1, owner: 'p1', colour: 'white', home: 'top' }, 0, 2);
    terr.register(1, 2);
    const p = sim.pucks.get(1)!;
    sim.launch(p, { valid: true, pull: 1, power: 1, speed: 15, dir: { x: 0, y: 1 }, angleDeg: 0 });
    p.grace = false;
    runUntilRest(sim, terr);
    const y = p.body.getPosition().y;
    expect(y + sim.g.r).toBeLessThanOrEqual(sim.g.bandOffset + 0.05);
  });
});
