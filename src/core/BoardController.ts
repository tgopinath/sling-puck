import { Box, Circle, Vec2, type World } from 'planck';
import type { BoardGeometry } from './geometry';

export type BodyKind = 'puck' | 'wall' | 'divider' | 'peg';
export interface BodyTag {
  kind: BodyKind;
  id?: number;
}

/**
 * Builds the static board colliders: four frame walls, the two divider
 * sections either side of the slot (with rounded posts so a puck can never
 * hang on a sharp corner) and the four band pegs.
 */
export function buildBoard(world: World, g: BoardGeometry, surfaceFriction: number) {
  const { halfW: w, halfH: h } = g;

  const walls = world.createBody({ type: 'static', userData: { kind: 'wall' } as BodyTag });
  const T = 1; // thick walls make tunnelling impossible even at max speed
  const fx = { friction: surfaceFriction, restitution: 0 };
  walls.createFixture({ shape: new Box(w + T, T / 2, Vec2(0, -h - T / 2)), ...fx });
  walls.createFixture({ shape: new Box(w + T, T / 2, Vec2(0, h + T / 2)), ...fx });
  walls.createFixture({ shape: new Box(T / 2, h + T, Vec2(-w - T / 2, 0)), ...fx });
  walls.createFixture({ shape: new Box(T / 2, h + T, Vec2(w + T / 2, 0)), ...fx });

  const div = world.createBody({ type: 'static', userData: { kind: 'divider' } as BodyTag });
  const t = g.dividerHalf;
  const postR = g.postRadius;
  const slotEdge = g.slotHalf + postR; // centre of each post
  const segLen = w - slotEdge;
  div.createFixture({ shape: new Box(segLen / 2, t, Vec2(-(slotEdge + segLen / 2), 0)), ...fx });
  div.createFixture({ shape: new Box(segLen / 2, t, Vec2(slotEdge + segLen / 2, 0)), ...fx });
  div.createFixture({ shape: new Circle(Vec2(-slotEdge, 0), postR), ...fx });
  div.createFixture({ shape: new Circle(Vec2(slotEdge, 0), postR), ...fx });

  const pegs = world.createBody({ type: 'static', userData: { kind: 'peg' } as BodyTag });
  for (const sy of [-1, 1]) {
    for (const sx of [-1, 1]) {
      pegs.createFixture({ shape: new Circle(Vec2(sx * g.pegX, sy * g.bandOffset), g.pegRadius), ...fx });
    }
  }
  return { walls, div, pegs };
}
