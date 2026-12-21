import { describe, expect, it } from 'vitest';
import { seeded } from '../src/minigames/MiniGame';
import { TRICK_LEVELS } from '../src/minigames/trickLevels';
import { simulateTrick } from '../src/minigames/trickSim';

describe('trick-shot levels are playable by hand', () => {
  it('a small aiming error still sinks it often enough (≥ 20% of jittered shots)', () => {
    const r = seeded(11);
    for (const l of TRICK_LEVELS) {
      let ok = 0;
      for (let i = 0; i < 40; i++) {
        const s = { x: l.solution.x + (r() * 2 - 1) * 0.1, angle: l.solution.angle + (r() * 2 - 1) * 0.6, power: Math.min(1, l.solution.power + (r() * 2 - 1) * 0.03) };
        if (simulateTrick(l, s).sunk) ok++;
      }
      expect(ok / 40, `level ${l.id} ${l.name}`).toBeGreaterThanOrEqual(0.2);
    }
  }, 60000);
});

/**
 * Level design helper (skipped normally). Brute-forces band position × angle × power on the real
 * physics and prints the most forgiving solution for each level:
 *   SOLVE=1 LEVELS=3,7 npx vitest run tests/trick-solver.test.ts
 */
describe.skipIf(!process.env.SOLVE)('trick-shot solver', () => {
  it('finds solutions', () => {
    const ids = process.env.LEVELS?.split(',').map(Number);
    const xs: number[] = []; for (let x = -3.9; x <= 3.9001; x += 0.3) xs.push(+x.toFixed(2));
    const as: number[] = []; for (let a = -61.5; a <= 61.5001; a += 1.5) as.push(+a.toFixed(1));
    const ps: number[] = []; for (let p = 0.1; p <= 1.0001; p += 0.075) ps.push(+p.toFixed(3));
    for (const l of TRICK_LEVELS.filter((q) => !ids || ids.includes(q.id))) {
      const ok = new Set<string>();
      xs.forEach((x, i) => as.forEach((a, j) => ps.forEach((p, k) => { if (simulateTrick(l, { x, angle: a, power: p }).sunk) ok.add(`${i},${j},${k}`); })));
      let best: { x: number; angle: number; power: number; nb: number } | null = null;
      for (const key of ok) {
        const [i, j, k] = key.split(',').map(Number);
        let nb = 0;
        for (const di of [-1, 0, 1]) for (const dj of [-1, 0, 1]) for (const dk of [-1, 0, 1]) if (ok.has(`${i + di},${j + dj},${k + dk}`)) nb++;
        if (!best || nb > best.nb) best = { x: xs[i], angle: as[j], power: ps[k], nb };
      }
      console.log(`level ${l.id} ${l.name}: ${ok.size} solving shots, most forgiving`, best);
    }
  }, 3600000);
});
