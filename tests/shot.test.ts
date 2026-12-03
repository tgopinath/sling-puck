import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/config';
import { computeShot, pullPointFor } from '../src/core/ElasticBandController';

const s = DEFAULT_CONFIG.shot;
const A = { x: 0, y: 5 };

describe('elastic shot calculation', () => {
  it('reverses the drag vector', () => {
    const r = computeShot(s, 'bottom', A, { x: 0.3, y: 6 }); // pulled back and right
    expect(r.dir.y).toBeLessThan(0); // bottom shoots up
    expect(r.dir.x).toBeLessThan(0); // and left
    expect(Math.hypot(r.dir.x, r.dir.y)).toBeCloseTo(1, 6);
  });
  it('rejects pulls below the minimum', () => {
    const r = computeShot(s, 'bottom', A, { x: 0, y: 5 + s.minPull * 0.5 });
    expect(r.valid).toBe(false);
    expect(r.speed).toBe(0);
  });
  it('clamps to min and max force', () => {
    expect(computeShot(s, 'bottom', A, { x: 0, y: 5 + s.minPull + 1e-9 }).speed).toBeCloseTo(s.minSpeed, 5);
    expect(computeShot(s, 'bottom', A, { x: 0, y: 5 + s.maxPull }).speed).toBeCloseTo(s.maxSpeed, 5);
    expect(computeShot(s, 'bottom', A, { x: 0, y: 5 + s.maxPull * 3 }).speed).toBeCloseTo(s.maxSpeed, 5);
  });
  it('clamps the shot angle', () => {
    const r = computeShot(s, 'bottom', A, { x: 3, y: 5.1 });
    expect(Math.abs(r.angleDeg)).toBeCloseTo(s.maxAngleDeg, 5);
  });
  it('works mirrored for the top side', () => {
    const r = computeShot(s, 'top', { x: 0, y: -5 }, { x: 0, y: -6 });
    expect(r.dir.y).toBeCloseTo(1, 6);
  });
  it('pullPointFor is the inverse of computeShot', () => {
    for (const side of ['top', 'bottom'] as const) {
      for (const [ang, pw] of [[0, 0.5], [12, 0.2], [-30, 0.9]]) {
        const anchor = { x: 0.7, y: side === 'bottom' ? 5 : -5 };
        const r = computeShot(s, side, anchor, pullPointFor(s, side, anchor, ang, pw));
        expect(r.angleDeg).toBeCloseTo(ang, 4);
        expect(r.power).toBeCloseTo(pw, 4);
      }
    }
  });
});
