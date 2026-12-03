import { Circle, Vec2, type Body, type World } from 'planck';
import type { PhysicsConfig, PuckColour, Side } from '../config';
import type { BodyTag } from './BoardController';
import { bandContactY, forwardSign, type BoardGeometry } from './geometry';

export interface Puck {
  /** Unique runtime id. */
  id: number;
  owner: 'p1' | 'p2';
  colour: PuckColour;
  /** Territory it started in. */
  home: Side;
  body: Body;
  held: boolean;
  /** Just launched: the band ignores it until it is clear of the band. */
  grace: boolean;
}

export function createPuckBody(world: World, g: BoardGeometry, p: PhysicsConfig, id: number, x: number, y: number): Body {
  const body = world.createBody({
    type: 'dynamic',
    position: Vec2(x, y),
    bullet: true, // continuous collision against other moving pucks
    linearDamping: p.linearDamping,
    angularDamping: p.angularDamping,
    allowSleep: true,
    userData: { kind: 'puck', id } as BodyTag,
  });
  body.createFixture({
    shape: new Circle(g.r),
    density: p.puckDensity,
    friction: p.surfaceFriction,
    restitution: p.restitutionPuck,
  });
  return body;
}

/** Five pucks in a gentle arc just in front of a side's band, ready to shoot. */
export function startPositions(g: BoardGeometry, side: Side, count: number) {
  const f = forwardSign(side);
  const y0 = bandContactY(g, side) + f * 0.12;
  const span = g.pegX - g.r - 0.35;
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0 : i / (count - 1) - 0.5;
    const x = t * 2 * span;
    // arc: middle pucks sit slightly further forward
    const y = y0 + f * (0.55 - Math.abs(t) * 1.1) * 0.9 + f * (i % 2) * 0.05;
    out.push({ x, y });
  }
  return out;
}
