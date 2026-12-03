import { DEFAULT_CONFIG, cloneConfig, type Side } from '../src/config';
import { pullPointFor } from '../src/core/ElasticBandController';
import { bandContactY } from '../src/core/geometry';
import { PhysicsManager } from '../src/core/PhysicsManager';
import { TerritoryManager } from '../src/core/TerritoryManager';

export function makeSim() {
  const sim = new PhysicsManager(cloneConfig(DEFAULT_CONFIG));
  const terr = new TerritoryManager(sim.g);
  return { sim, terr };
}

/** Drive a shot exactly the way a finger does: grab, pull back via the joint, release. */
export function fingerShot(sim: PhysicsManager, id: number, side: Side, anchorX: number, angleDeg: number, power: number) {
  const anchor = { x: anchorX, y: bandContactY(sim.g, side) };
  const pull = pullPointFor(sim.cfg.shot, side, anchor, angleDeg, power);
  const hand = sim.grab(id, side, anchor)!;
  // move to the band, then pull back
  for (let i = 0; i < 90; i++) sim.step();
  sim.moveHand(id, pull);
  for (let i = 0; i < 120; i++) sim.step();
  void hand;
  return sim.release(id);
}

export function runUntilRest(sim: PhysicsManager, terr: TerritoryManager, maxSeconds = 12) {
  const steps = Math.round(maxSeconds / sim.cfg.physics.fixedTimestep);
  let i = 0;
  for (; i < steps; i++) {
    sim.step();
    for (const p of sim.pucks.values()) terr.update(p.id, p.body.getPosition().y);
    if (i > 10 && sim.atRest()) break;
  }
  return i * sim.cfg.physics.fixedTimestep;
}
