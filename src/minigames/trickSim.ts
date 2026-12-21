import { cloneConfig, DEFAULT_CONFIG, type GameConfig } from '../config';
import { computeShot, pullPointFor } from '../core/ElasticBandController';
import { bandContactY } from '../core/geometry';
import { PhysicsManager } from '../core/PhysicsManager';
import type { TrickLevel } from './trickLevels';

export interface TrickShot {
  /** x where the puck meets the band */
  x: number;
  /** shot angle, degrees from straight ahead (+ = right) */
  angle: number;
  /** 0..1 band stretch */
  power: number;
}

/**
 * Headless replay of one trick-shot attempt on the real physics: one puck on
 * the band, launched the same way a released finger launches it. Returns
 * whether it reached the hole (and when). Used by tests and the level solver.
 */
export function simulateTrick(level: TrickLevel, shot: TrickShot, cfg: GameConfig = cloneConfig(DEFAULT_CONFIG), maxSeconds = 8) {
  const sim = new PhysicsManager(cfg);
  sim.addObstacles(level.obstacles);
  const anchor = { x: shot.x, y: bandContactY(sim.g, 'bottom') };
  const pos = pullPointFor(cfg.shot, 'bottom', anchor, shot.angle, shot.power);
  const puck = sim.addPuck({ id: 1, owner: 'p1', colour: 'white', home: 'bottom' }, pos.x, pos.y);
  const s = computeShot(cfg.shot, 'bottom', anchor, pos);
  sim.launch(puck, s);
  const steps = Math.round(maxSeconds / cfg.physics.fixedTimestep);
  const sink = level.hole.r;
  for (let i = 0; i < steps; i++) {
    sim.step();
    const p = puck.body.getPosition();
    if (Math.hypot(p.x - level.hole.x, p.y - level.hole.y) < sink) return { sunk: true, t: i * cfg.physics.fixedTimestep };
    if (i > 20 && sim.atRest()) break;
  }
  return { sunk: false, t: maxSeconds };
}
