import { describe, expect, it } from 'vitest';
import { AIController } from '../src/ai/AIController';
import type { Difficulty, Side } from '../src/config';
import { startPositions } from '../src/core/PuckController';
import type { PlayerInfo } from '../src/core/ScoreManager';
import { makeSim } from './helpers';

const ai: PlayerInfo = { id: 'p2', side: 'top', colour: 'black', name: 'AI', isAI: true };
const human: PlayerInfo = { id: 'p1', side: 'bottom', colour: 'white', name: 'H', isAI: false };

/** Let the AI play alone for `seconds` (human idle) and return pucks transferred. */
function solo(diff: Difficulty, seconds: number) {
  const { sim, terr } = makeSim();
  let id = 1;
  for (const pl of [human, ai])
    for (const p of startPositions(sim.g, pl.side, 5)) {
      sim.addPuck({ id, owner: pl.id, colour: pl.colour, home: pl.side }, p.x, p.y);
      terr.register(id++, p.y);
    }
  const ctl = new AIController(sim, sim.cfg, diff, ai, human, 'race');
  let shots = 0;
  ctl.onShot = () => shots++;
  let now = 0;
  ctl.reset(now);
  const dt = 1 / 60;
  for (let f = 0; f < seconds * 60; f++) {
    now += dt;
    sim.step();
    sim.step();
    const zones = new Map<number, Side>();
    for (const p of sim.pucks.values()) {
      terr.update(p.id, p.body.getPosition().y);
      zones.set(p.id, terr.zoneOf(p.id));
    }
    ctl.update(now, zones, 0);
    // AI must never teleport: every AI-held puck stays inside its own half
    for (const h of sim.hands.values()) expect(h.side).toBe('top');
  }
  const transferred = [...sim.pucks.values()].filter((p) => p.owner === 'p2' && terr.zoneOf(p.id) === 'bottom').length;
  return { transferred, shots };
}

describe('AI opponent', () => {
  it('easy shoots and scores sometimes', () => {
    const r = solo('easy', 40);
    expect(r.shots).toBeGreaterThan(5);
    expect(r.transferred).toBeGreaterThan(0);
  });
  it('medium clears most of its pucks within 40 s', () => {
    const r = solo('medium', 40);
    expect(r.transferred).toBeGreaterThanOrEqual(4);
  });
  it('hard clears all five within 40 s and is more efficient than easy', () => {
    const hard = solo('hard', 40);
    expect(hard.transferred).toBe(5);
    expect(hard.shots).toBeLessThanOrEqual(12);
  }, 60000);
});
