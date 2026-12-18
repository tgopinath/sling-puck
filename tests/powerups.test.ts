import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/config';
import { makeGeometry } from '../src/core/geometry';
import { FREEZE_SECONDS, PowerUps, TURBO_FACTOR, TURBO_SECONDS } from '../src/core/PowerUps';

const g = makeGeometry(DEFAULT_CONFIG.board);
const seq = (...v: number[]) => { let i = 0; return () => v[i++ % v.length]; };
const opp = (id: string) => (id === 'p1' ? 'p2' : 'p1');

describe('power-ups', () => {
  it('orbs appear inside a half, clear of the slot and the band', () => {
    const pu = new PowerUps(g, 0);
    for (const side of ['top', 'bottom'] as const) {
      for (let i = 0; i < 50; i++) {
        const p = pu.spawnPoint(side);
        expect(Math.abs(p.x)).toBeLessThan(g.halfW - 1);
        expect(Math.abs(p.y)).toBeGreaterThan(g.dividerHalf + 1.5);
        expect(Math.abs(p.y)).toBeLessThan(g.bandOffset - 1);
        expect(side === 'top' ? p.y < 0 : p.y > 0).toBe(true);
      }
    }
  });

  it('a shot puck that touches a turbo orb speeds up its shooter for a while', () => {
    const pu = new PowerUps(g, 0, seq(0.5, 0.5, 0.2)); // kind: 0.2 < 0.5 → turbo
    pu.update(10, [], new Map(), opp);
    const o = pu.orb!;
    expect(o.kind).toBe('turbo');
    const ev = pu.update(10.1, [{ id: 3, x: o.x, y: o.y, held: false }], new Map([[3, 'p1']]), opp);
    expect(ev?.by).toBe('p1');
    expect(pu.orb).toBeNull();
    expect(pu.speedFactor('p1', 11)).toBe(TURBO_FACTOR);
    expect(pu.speedFactor('p2', 11)).toBe(1);
    expect(pu.speedFactor('p1', 10.1 + TURBO_SECONDS + 0.01)).toBe(1);
  });

  it('a freeze orb locks the other player briefly', () => {
    const pu = new PowerUps(g, 0, seq(0.5, 0.5, 0.9)); // 0.9 → freeze
    pu.update(10, [], new Map(), opp);
    const o = pu.orb!;
    pu.update(10.1, [{ id: 1, x: o.x, y: o.y, held: false }], new Map([[1, 'p2']]), opp);
    expect(pu.isFrozen('p1', 11)).toBe(true);
    expect(pu.isFrozen('p2', 11)).toBe(false);
    expect(pu.isFrozen('p1', 10.1 + FREEZE_SECONDS + 0.01)).toBe(false);
  });

  it('held pucks and pucks nobody shot do not collect', () => {
    const pu = new PowerUps(g, 0);
    pu.update(10, [], new Map(), opp);
    const o = pu.orb!;
    expect(pu.update(10.1, [{ id: 1, x: o.x, y: o.y, held: true }], new Map([[1, 'p1']]), opp)).toBeNull();
    expect(pu.update(10.2, [{ id: 2, x: o.x, y: o.y, held: false }], new Map(), opp)).toBeNull();
    expect(pu.orb).not.toBeNull();
  });
});
