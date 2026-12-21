import type { Obstacle } from '../core/PhysicsManager';
import type { TrickShot } from './trickSim';

export interface TrickLevel {
  id: number;
  name: string;
  hint: string;
  hole: { x: number; y: number; r: number };
  obstacles: Obstacle[];
  shots: number;
  /** one known solution, replayed by the tests on the real physics (x on the band, angle, power) */
  solution: TrickShot;
}

/** A bar from (x1, y1) to (x2, y2). World units, +y is towards you; the far half is y < 0. */
export const bar = (x1: number, y1: number, x2: number, y2: number, t = 0.16): Obstacle => ({ kind: 'box', x: (x1 + x2) / 2, y: (y1 + y2) / 2, hw: Math.hypot(x2 - x1, y2 - y1) / 2, hh: t, angle: (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI });
export const bump = (x: number, y: number, r = 0.45): Obstacle => ({ kind: 'circle', x, y, r });
const H = (x: number, y: number, r = 0.85) => ({ x, y, r });

/**
 * 24 bank-shot puzzles, easiest first. Each was found with a brute-force
 * search over band position, angle and power on the game's own physics
 * (tests/trick-solver.test.ts, run with SOLVE=1). The stored solution is
 * replayed in the tests, which also check that small aiming errors still
 * sink it often enough to be fair by hand.
 */
export const TRICK_LEVELS: TrickLevel[] = [
  { id: 1, name: 'Through the slot', hint: 'Straight up the middle. Soft or hard, it only has to cross the hole.', hole: H(0, -3.2), obstacles: [], shots: 3, solution: { x: -0.9, angle: 9, power: 0.7 } },
  { id: 2, name: 'Lean right', hint: 'Angle the pull a little: drag left to shoot right.', hole: H(2.2, -3.8), obstacles: [], shots: 3, solution: { x: -2.1, angle: 22.5, power: 0.7 } },
  { id: 3, name: 'Short and sweet', hint: 'The hole is on your own side. A gentle angled shot does it.', hole: H(-2.8, 2.6), obstacles: [], shots: 3, solution: { x: -3.6, angle: -58.5, power: 0.25 } },
  { id: 4, name: 'Far corner', hint: 'A long diagonal through the slot. The far band can throw a hard shot back.', hole: H(-3.2, -4.7), obstacles: [], shots: 3, solution: { x: 2.1, angle: -22.5, power: 0.925 } },
  { id: 5, name: 'Home pocket', hint: 'Stay on your side: soft and wide, close to the divider.', hole: H(3.0, 1.6), obstacles: [], shots: 3, solution: { x: -3.3, angle: 46.5, power: 0.325 } },
  { id: 6, name: 'Behind the bar', hint: 'The bar hides the hole. Bounce off the divider and come back down.', hole: H(0, 2.2), obstacles: [bar(-1.8, 3.4, 1.8, 3.4)], shots: 3, solution: { x: -3.6, angle: -48, power: 0.55 } },
  { id: 7, name: 'Divider bank', hint: 'Play it off the divider, over the top of the bar.', hole: H(-3.2, 3.0), obstacles: [bar(-4.5, 3.9, -1.8, 3.9)], shots: 3, solution: { x: -1.8, angle: 60, power: 0.925 } },
  { id: 8, name: 'Other side', hint: 'Same idea, mirrored: off the divider, behind the bar.', hole: H(3.0, 2.4), obstacles: [bar(1.6, 3.4, 4.5, 3.4)], shots: 3, solution: { x: -2.7, angle: 43.5, power: 0.55 } },
  { id: 9, name: 'Round the bumper', hint: 'Off the divider, past the bumper, into the hole.', hole: H(-3.0, 1.4), obstacles: [bump(-2.0, 3.0, 0.5), bar(-4.5, 2.4, -2.6, 2.4)], shots: 3, solution: { x: 1.2, angle: -34.5, power: 0.325 } },
  { id: 10, name: 'Mirror', hint: 'Let the slanted bar turn your shot sideways.', hole: H(3.8, -3.0), obstacles: [bar(-0.6, -4.2, 0.6, -5.0), bar(2.2, -1.2, 2.2, -2.4)], shots: 3, solution: { x: -0.3, angle: 1.5, power: 0.85 } },
  { id: 11, name: 'Over the shelf', hint: 'The shelf covers the hole from below. Come in from above.', hole: H(-3.4, -3.6), obstacles: [bar(-4.5, -2.1, -1.0, -2.1), bar(0.4, -4.8, 1.8, -3.8)], shots: 3, solution: { x: -0.9, angle: 9, power: 0.625 } },
  { id: 12, name: 'Slalom', hint: 'Weave between the bars on your side, then through the slot.', hole: H(0, -2.6), obstacles: [bar(-4.5, 2.6, -1.0, 2.6), bar(1.0, 3.8, 4.5, 3.8)], shots: 3, solution: { x: 0, angle: 0, power: 0.55 } },
  { id: 13, name: 'Bumper field', hint: 'Thread the bumpers to the far corner.', hole: H(-3.0, -4.0), obstacles: [bump(-1.6, -2.1, 0.4), bump(-2.6, -2.8, 0.36), bump(0.2, -3.8, 0.4)], shots: 3, solution: { x: 1.2, angle: -13.5, power: 0.775 } },
  { id: 14, name: 'Bumper gate', hint: 'Three bumpers guard the hole. A hard, slightly angled shot sneaks through.', hole: H(0, -4.8), obstacles: [bump(0, -3.0, 0.55), bump(-2.4, -4.4, 0.5), bump(2.4, -4.4, 0.5)], shots: 3, solution: { x: -2.1, angle: 22.25, power: 0.85 } },
  { id: 15, name: 'Hidden corner', hint: 'The wall guards the corner. Use the deflector or the far band.', hole: H(-3.8, -1.6), obstacles: [bar(-2.4, -0.6, -2.4, -3.2), bar(-1.0, -4.4, 0.6, -3.8)], shots: 3, solution: { x: 2.1, angle: -22.75, power: 0.8 } },
  { id: 16, name: 'Angled guard', hint: 'A slanted guard blocks the easy line. Go around it and let the far band help.', hole: H(-2.6, -3.2), obstacles: [bar(-0.9, -1.4, -2.3, -2.3)], shots: 3, solution: { x: 1.1, angle: -10.5, power: 0.775 } },
  { id: 17, name: 'Deflector', hint: 'Hit the slanted bar hard and it sends the puck into the corner.', hole: H(-3.8, -1.4), obstacles: [bar(-0.6, -3.6, 0.6, -2.6), bar(-2.0, -0.6, -2.0, -2.2)], shots: 3, solution: { x: 1.8, angle: -21, power: 0.925 } },
  { id: 18, name: 'Needle', hint: 'A narrow gate. Line it up with the aim guide and shoot hard.', hole: H(2.8, -4.4), obstacles: [bar(-4.5, -2.6, -0.9, -2.6), bar(0.9, -2.6, 4.5, -2.6)], shots: 3, solution: { x: -1, angle: 9.25, power: 0.925 } },
  { id: 19, name: 'Ricochet', hint: 'Bounce off the angled bar to reach the corner behind the shelf.', hole: H(-3.6, -4.6), obstacles: [bar(1.0, -3.0, 2.0, -4.0), bar(-4.5, -3.4, -1.4, -3.4)], shots: 3, solution: { x: 1.3, angle: -12.75, power: 0.975 } },
  { id: 20, name: 'Tucked away', hint: 'The hole sits in a pocket of walls. Drop in from the far band.', hole: H(-3.9, -4.9), obstacles: [bar(-4.5, -3.0, -2.0, -3.0), bar(-2.0, -3.0, -2.0, -4.2)], shots: 3, solution: { x: 1.5, angle: -16.5, power: 0.925 } },
  { id: 21, name: 'Wall in front', hint: 'The bar blocks the straight line. Go hard and wide, and the far band brings it back.', hole: H(0, -4.4), obstacles: [bar(-0.7, -2.4, 0.7, -2.4)], shots: 3, solution: { x: -3.3, angle: 31.5, power: 0.975 } },
  { id: 22, name: 'Pinball', hint: 'Bumpers everywhere. Find the line that bounces you home.', hole: H(3.6, -4.8), obstacles: [bump(1.2, -2.2, 0.5), bump(2.6, -3.2, 0.5), bar(-4.5, -3.0, -1.0, -3.0)], shots: 3, solution: { x: 1, angle: -11.25, power: 0.975 } },
  { id: 23, name: 'Double trouble', hint: 'A wall and a mirror. The mirror is the way round.', hole: H(3.7, -2.0), obstacles: [bar(2.4, -0.8, 2.4, -3.0), bar(-0.8, -3.6, 0.8, -2.8)], shots: 3, solution: { x: -2.5, angle: 26.5, power: 0.975 } },
  { id: 24, name: 'Grand finale', hint: 'Bars on both halves. Every trick you know, in one shot.', hole: H(1.8, -4.4), obstacles: [bar(-4.5, 2.4, -0.4, 2.4), bar(-4.5, -2.6, 0.3, -2.6), bar(2.2, -2.6, 4.5, -2.6)], shots: 3, solution: { x: 2.8, angle: -31.75, power: 0.725 } },
];
