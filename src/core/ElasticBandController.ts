import type { ShotConfig, Side } from '../config';
import { bandStretch, bandY, forwardSign, type BoardGeometry } from './geometry';

export interface Vec {
  x: number;
  y: number;
}

export interface ShotResult {
  valid: boolean;       // false → too short a pull, the puck is just let go
  pull: number;         // drag distance used for power (clamped)
  power: number;        // 0..1
  speed: number;        // launch speed, units/s
  dir: Vec;             // unit launch direction
  angleDeg: number;     // angle from straight ahead (after clamping)
}

/**
 * Shot from an elastic pull. `anchor` is where the puck's centre was when its
 * back edge first met the band; `pos` is where it is now. The drag vector is
 * pos − anchor; the shot goes the opposite way, scaled by drag distance and
 * clamped to the configured power and angle limits.
 */
export function computeShot(s: ShotConfig, side: Side, anchor: Vec, pos: Vec): ShotResult {
  const f = forwardSign(side);
  const dx = anchor.x - pos.x;
  const dy = anchor.y - pos.y;
  const dist = Math.hypot(dx, dy);
  const pull = Math.min(dist, s.maxPull);
  // angle relative to straight ahead (0, f)
  let ang = dist > 1e-6 ? Math.atan2(dx, dy * f) : 0;
  const maxA = (s.maxAngleDeg * Math.PI) / 180;
  ang = Math.max(-maxA, Math.min(maxA, ang));
  const dir = { x: Math.sin(ang), y: Math.cos(ang) * f };
  const valid = pull >= s.minPull;
  const t = Math.max(0, Math.min(1, (pull - s.minPull) / (s.maxPull - s.minPull)));
  const power = Math.pow(t, s.powerCurve);
  const speed = valid ? s.minSpeed + (s.maxSpeed - s.minSpeed) * power : 0;
  return { valid, pull, power: valid ? Math.max(power, 0.02) : 0, speed, dir, angleDeg: (ang * 180) / Math.PI };
}

/** Where to put a puck (centre) to make a planned shot: inverse of computeShot. */
export function pullPointFor(s: ShotConfig, side: Side, anchor: Vec, angleDeg: number, power: number): Vec {
  const f = forwardSign(side);
  const t = Math.pow(Math.max(0, Math.min(1, power)), 1 / s.powerCurve);
  const pull = s.minPull + (s.maxPull - s.minPull) * t;
  const a = (angleDeg * Math.PI) / 180;
  return { x: anchor.x - Math.sin(a) * pull, y: anchor.y - Math.cos(a) * pull * f };
}

/** Tangent point from external point p to circle (c, r); `which` picks the side. */
function tangent(p: Vec, c: Vec, r: number, which: 1 | -1): Vec | null {
  const dx = c.x - p.x;
  const dy = c.y - p.y;
  const d = Math.hypot(dx, dy);
  if (d <= r) return null;
  const base = Math.atan2(dy, dx);
  const off = Math.asin(r / d);
  const a = base + which * off;
  const len = Math.sqrt(d * d - r * r);
  return { x: p.x + Math.cos(a) * len, y: p.y + Math.sin(a) * len };
}

export interface BandShape {
  side: Side;
  left: Vec;
  right: Vec;
  /** When a puck is pressing the band: tangent points and wrap arc. */
  wrap: null | { c: Vec; r: number; tl: Vec; tr: Vec; a0: number; a1: number; anticlockwise: boolean };
  stretch: number;
}

/**
 * Visual shape of a band: straight between its pegs, or wrapped around the
 * back of the puck that is stretching it furthest.
 */
export function bandShape(g: BoardGeometry, side: Side, pucks: Vec[]): BandShape {
  const y = bandY(g, side);
  const left = { x: -g.pegX, y };
  const right = { x: g.pegX, y };
  let best: Vec | null = null;
  let bestS = 0;
  for (const p of pucks) {
    if (Math.abs(p.x) > g.pegX) continue;
    const s = bandStretch(g, side, p.y);
    if (s > bestS) {
      bestS = s;
      best = p;
    }
  }
  if (!best) return { side, left, right, wrap: null, stretch: 0 };
  const r = g.r + 0.02;
  const f = forwardSign(side);
  // The band runs behind the puck (away from the forward direction).
  const wl = f === -1 ? 1 : -1;
  const tl = tangent(left, best, r, wl as 1 | -1);
  const tr = tangent(right, best, r, -wl as 1 | -1);
  if (!tl || !tr) return { side, left, right, wrap: null, stretch: bestS };
  const a0 = Math.atan2(tl.y - best.y, tl.x - best.x);
  const a1 = Math.atan2(tr.y - best.y, tr.x - best.x);
  return { side, left, right, wrap: { c: best, r, tl, tr, a0, a1, anticlockwise: f === -1 }, stretch: bestS };
}
