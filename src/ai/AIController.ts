import { Vec2 } from 'planck';
import type { Difficulty, GameConfig, RuleSet, Side } from '../config';
import { computeShot, pullPointFor, type ShotResult, type Vec } from '../core/ElasticBandController';
import { bandContactY, forwardSign, otherSide } from '../core/geometry';
import { PhysicsManager, type PuckSnapshot } from '../core/PhysicsManager';
import type { PlayerInfo } from '../core/ScoreManager';
import { classify } from '../core/TerritoryManager';

interface Profile {
  reaction: [number, number];  // seconds between shots
  handSpeed: number;           // units/s the AI hand moves a puck
  pullTime: number;            // seconds to stretch the band
  angleNoise: number;          // degrees of execution error
  powerNoise: number;
  simulate: boolean;
  strategic: boolean;
  waitForOwnShot: boolean;
  missChance: number;          // chance of a clearly poor shot
}

const PROFILES: Record<Difficulty, Profile> = {
  easy: { reaction: [1.4, 2.4], handSpeed: 5.5, pullTime: 0.7, angleNoise: 6.5, powerNoise: 0.13, simulate: false, strategic: false, waitForOwnShot: false, missChance: 0.18 },
  medium: { reaction: [0.95, 1.6], handSpeed: 8.5, pullTime: 0.5, angleNoise: 1.8, powerNoise: 0.04, simulate: true, strategic: false, waitForOwnShot: true, missChance: 0 },
  hard: { reaction: [0.35, 0.7], handSpeed: 12, pullTime: 0.36, angleNoise: 0.45, powerNoise: 0.012, simulate: true, strategic: true, waitForOwnShot: true, missChance: 0 },
};

interface Candidate {
  anchorX: number;
  angle: number;
  power: number;
  score?: number;
}

type Phase =
  | { k: 'idle'; until: number }
  | { k: 'fetch'; id: number; anchorX: number; started: number }
  | { k: 'plan'; id: number; anchorX: number; queue: Candidate[]; done: Candidate[]; refined: boolean; snap: PuckSnapshot[]; retries: number }
  | { k: 'wait'; id: number; anchorX: number; until: number; retries: number }
  | { k: 'pull'; id: number; from: Vec; to: Vec; started: number; dur: number }
  | { k: 'hold'; id: number; until: number };

/**
 * Computer opponent. It never moves pucks directly: it grabs one with the same
 * finger joint a human uses, carries it to the band, pulls and lets go. Medium
 * and Hard choose shots by simulating candidates in a private copy of the
 * physics world (same engine, same parameters) and scoring the outcomes.
 */
export class AIController {
  private phase: Phase = { k: 'idle', until: 0 };
  private sim: PhysicsManager;
  private profile: Profile;
  private lastShotId = -1;
  onShot: ((id: number, shot: ShotResult) => void) | null = null;
  onGrab: ((id: number) => void) | null = null;
  /** Diagnostics for the tuning panel. */
  lastPlan = { candidates: 0, ms: 0, best: 0 };

  constructor(
    private world: PhysicsManager,
    cfg: GameConfig,
    public difficulty: Difficulty,
    private me: PlayerInfo,
    private opp: PlayerInfo,
    private rules: RuleSet,
  ) {
    this.sim = new PhysicsManager(cfg);
    for (const p of world.pucks.values()) {
      const pos = p.body.getPosition();
      this.sim.addPuck({ id: p.id, owner: p.owner, colour: p.colour, home: p.home }, pos.x, pos.y);
    }
    this.profile = PROFILES[difficulty];
  }

  reset(now: number) {
    if ('id' in this.phase) this.world.drop(this.phase.id);
    this.phase = { k: 'idle', until: now + 0.6 + Math.random() * 0.4 };
  }

  private get side(): Side {
    return this.me.side;
  }

  private rand(a: number, b: number) {
    return a + Math.random() * (b - a);
  }

  private gauss() {
    return (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
  }

  private zoneOfY(y: number, before: Side): Side {
    const p = classify(this.world.g, y);
    return p === 'crossing' ? before : p;
  }

  /** Pucks the AI may shoot right now. */
  private controllable(zones: Map<number, Side>) {
    const list: { id: number; x: number; y: number }[] = [];
    for (const p of this.world.pucks.values()) {
      if (p.held) continue;
      if (zones.get(p.id) !== this.side) continue;
      if (this.rules === 'race' && p.owner !== this.me.id) continue;
      const v = p.body.getLinearVelocity();
      if (Math.hypot(v.x, v.y) > 1.2) continue;
      const pos = p.body.getPosition();
      list.push({ id: p.id, x: pos.x, y: pos.y });
    }
    return list;
  }

  update(now: number, zones: Map<number, Side>, oppScore: number) {
    const ph = this.phase;
    const g = this.world.g;
    const f = forwardSign(this.side);
    const contactY = bandContactY(g, this.side);
    const xLim = g.pegX - g.r - 0.15;

    switch (ph.k) {
      case 'idle': {
        if (now < ph.until) return;
        if (this.profile.waitForOwnShot && this.lastShotId >= 0) {
          const p = this.world.pucks.get(this.lastShotId);
          if (p) {
            const v = p.body.getLinearVelocity();
            const pos = p.body.getPosition();
            if (Math.hypot(v.x, v.y) > 3 && Math.abs(pos.y) < g.halfH * 0.6) return;
          }
        }
        const options = this.controllable(zones);
        if (!options.length) {
          this.phase = { k: 'idle', until: now + 0.25 };
          return;
        }
        // nearest to the band first (least travel), slight randomness
        options.sort((a, b) => Math.abs(a.y - contactY) + Math.abs(a.x) * 0.15 - (Math.abs(b.y - contactY) + Math.abs(b.x) * 0.15));
        const pick = this.difficulty === 'easy' ? options[Math.floor(Math.random() * Math.min(2, options.length))] : options[0];
        const hand = this.world.grab(pick.id, this.side, { x: pick.x, y: pick.y });
        if (!hand) {
          this.phase = { k: 'idle', until: now + 0.2 };
          return;
        }
        this.onGrab?.(pick.id);
        const anchorX = Math.max(-xLim, Math.min(xLim, pick.x * (this.difficulty === 'easy' ? 1 : 0.6)));
        this.phase = { k: 'fetch', id: pick.id, anchorX, started: now };
        return;
      }

      case 'fetch': {
        const puck = this.world.pucks.get(ph.id);
        const hand = this.world.hands.get(ph.id);
        if (!puck || !hand) return this.abort(now);
        const stage = { x: ph.anchorX, y: contactY + f * 0.12 };
        const pos = puck.body.getPosition();
        const dx = stage.x - hand.target.x;
        const dy = stage.y - hand.target.y;
        const d = Math.hypot(dx, dy);
        const stepLen = this.profile.handSpeed / 60;
        if (d > stepLen) this.world.moveHand(ph.id, { x: hand.target.x + (dx / d) * stepLen, y: hand.target.y + (dy / d) * stepLen });
        else this.world.moveHand(ph.id, stage);
        const close = Math.hypot(stage.x - pos.x, stage.y - pos.y) < 0.08;
        if (close) {
          this.beginPlan(ph.id, ph.anchorX, oppScore);
        } else if (now - ph.started > 3) {
          this.abort(now);
        }
        return;
      }

      case 'plan': {
        const budget = performance.now() + (this.difficulty === 'hard' ? 7 : 5);
        while (ph.queue.length && performance.now() < budget) {
          const c = ph.queue.shift()!;
          c.score = this.evaluate(ph.snap, ph.id, c, oppScore);
          ph.done.push(c);
          this.lastPlan.candidates++;
        }
        if (ph.queue.length) return;
        ph.done.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
        const best = ph.done[0];
        if (this.difficulty === 'hard' && !ph.refined && best) {
          ph.refined = true;
          for (const da of [-0.8, 0.8]) for (const dp of [-0.04, 0, 0.04]) ph.queue.push({ anchorX: best.anchorX, angle: best.angle + da, power: Math.max(0.08, Math.min(1, best.power + dp)) });
          ph.queue.push({ anchorX: best.anchorX, angle: best.angle, power: Math.max(0.08, best.power - 0.04) }, { anchorX: best.anchorX, angle: best.angle, power: Math.min(1, best.power + 0.04) });
          return;
        }
        // Nothing gets through (slot blocked, pucks still moving): hold and look again.
        if ((best?.score ?? 0) < 0 && ph.retries < 3) {
          this.phase = { k: 'wait', id: ph.id, anchorX: ph.anchorX, until: now + 0.45, retries: ph.retries + 1 };
          return;
        }
        this.lastPlan.best = best?.score ?? 0;
        this.lastPlan.ms = Math.round(performance.now() - (this.planStart ?? performance.now()));
        this.startPull(ph.id, best ?? this.geometric(ph.anchorX), now);
        return;
      }

      case 'wait': {
        if (!this.world.hands.get(ph.id)) return this.abort(now);
        if (now >= ph.until) this.beginPlan(ph.id, ph.anchorX, oppScore, ph.retries);
        return;
      }

      case 'pull': {
        const hand = this.world.hands.get(ph.id);
        if (!hand) return this.abort(now);
        const t = Math.min(1, (now - ph.started) / ph.dur);
        const e = t < 0.25 ? t / 0.25 : 1;
        // first ease back onto the band, then stretch it
        const contact = { x: ph.from.x, y: contactY - f * 0.03 };
        let target: Vec;
        if (t < 0.25) target = { x: ph.from.x + (contact.x - ph.from.x) * e, y: ph.from.y + (contact.y - ph.from.y) * e };
        else {
          const k = (t - 0.25) / 0.75;
          const s = k * k * (3 - 2 * k);
          target = { x: contact.x + (ph.to.x - contact.x) * s, y: contact.y + (ph.to.y - contact.y) * s };
        }
        this.world.moveHand(ph.id, target);
        if (t >= 1) this.phase = { k: 'hold', id: ph.id, until: now + 0.14 };
        return;
      }

      case 'hold': {
        if (now < ph.until) return;
        const shot = this.world.release(ph.id);
        this.lastShotId = ph.id;
        if (shot) this.onShot?.(ph.id, shot);
        const [a, b] = this.profile.reaction;
        const urgency = this.profile.strategic && oppScore >= 3 ? 0.7 : 1;
        this.phase = { k: 'idle', until: now + this.rand(a, b) * urgency };
        return;
      }
    }
  }

  private planStart: number | null = null;

  private abort(now: number) {
    if ('id' in this.phase) this.world.drop(this.phase.id);
    this.phase = { k: 'idle', until: now + 0.4 };
  }

  /** Straight-at-the-slot aim from an anchor. */
  private geometric(anchorX: number): Candidate {
    const g = this.world.g;
    const f = forwardSign(this.side);
    const ay = bandContactY(g, this.side);
    const angle = (Math.atan2(0 - anchorX, (0 - ay) * f) * 180) / Math.PI;
    return { anchorX, angle, power: 0.3 };
  }

  private beginPlan(id: number, anchorX: number, oppScore: number, retries = 0) {
    this.planStart = performance.now();
    this.lastPlan = { candidates: 0, ms: 0, best: 0 };
    const geo = this.geometric(anchorX);
    if (!this.profile.simulate) {
      // Easy: aim at the slot with a guessed power
      let c: Candidate = { anchorX, angle: geo.angle, power: this.rand(0.16, 0.6) };
      if (Math.random() < this.profile.missChance) c = { ...c, angle: c.angle + this.rand(-14, 14), power: this.rand(0.05, 0.95) };
      this.startPull(id, c, performance.now() / 1000);
      return;
    }
    const queue: Candidate[] = [];
    const angles = this.difficulty === 'hard' ? [-4.5, -3, -1.5, 0, 1.5, 3, 4.5] : [-3, -1.5, 0, 1.5, 3];
    const powers = this.difficulty === 'hard' ? [0.14, 0.24, 0.34, 0.46, 0.6] : [0.18, 0.3, 0.45, 0.6];
    for (const a of angles) for (const p of powers) queue.push({ anchorX, angle: geo.angle + a, power: p });
    if (this.profile.strategic && this.rules === 'race' && oppScore > 0) {
      // Try to knock the opponent's transferred pucks back through the slot.
      const g = this.world.g;
      const ay = bandContactY(g, this.side);
      const f = forwardSign(this.side);
      for (const p of this.world.pucks.values()) {
        if (p.owner !== this.opp.id) continue;
        const pos = p.body.getPosition();
        if ((pos.y - 0) * f > 0) continue; // only pucks in my half
        const ang = (Math.atan2(pos.x - anchorX, (pos.y - ay) * f) * 180) / Math.PI;
        if (Math.abs(ang) > 55) continue;
        for (const pw of [0.45, 0.65, 0.85]) queue.push({ anchorX, angle: ang, power: pw });
      }
    }
    this.phase = { k: 'plan', id, anchorX, queue, done: [], refined: false, snap: this.world.snapshot(), retries };
  }

  private startPull(id: number, c: Candidate, now: number) {
    const g = this.world.g;
    const p = this.profile;
    const angle = c.angle + this.gauss() * p.angleNoise;
    const power = Math.max(0.03, Math.min(1, c.power + this.gauss() * p.powerNoise));
    const anchor = { x: c.anchorX, y: bandContactY(g, this.side) };
    const to = pullPointFor(this.world.cfg.shot, this.side, anchor, angle, power);
    const hand = this.world.hands.get(id);
    if (!hand) return;
    this.phase = { k: 'pull', id, from: { ...hand.target }, to, started: now, dur: p.pullTime * (0.8 + power * 0.5) };
  }

  /** Simulate a candidate in the private world and score the result. */
  private evaluate(snap: PuckSnapshot[], id: number, c: Candidate, oppScore: number): number {
    const sim = this.sim;
    const g = sim.g;
    sim.restore(snap);
    const before = new Map<number, Side>();
    for (const s of snap) {
      const pl = classify(g, s.y);
      before.set(s.id, pl === 'crossing' ? (s.y >= 0 ? 'bottom' : 'top') : pl);
    }
    const anchor = { x: c.anchorX, y: bandContactY(g, this.side) };
    const pull = pullPointFor(sim.cfg.shot, this.side, anchor, c.angle, c.power);
    const puck = sim.pucks.get(id)!;
    const shot = computeShot(sim.cfg.shot, this.side, anchor, pull);
    puck.body.setTransform(Vec2(pull.x, pull.y), 0);
    sim.launch(puck, shot);
    const maxSteps = Math.round(4.5 / sim.cfg.physics.fixedTimestep);
    for (let i = 0; i < maxSteps; i++) {
      sim.step();
      if (i > 30 && i % 10 === 0 && sim.atRest()) break;
    }
    const opp = otherSide(this.side);
    let score = 0;
    for (const p of sim.pucks.values()) {
      const pos = p.body.getPosition();
      const b0 = before.get(p.id)!;
      const z = this.zoneOfY(pos.y, b0);
      if (this.rules === 'race') {
        if (p.owner === this.me.id) {
          if (p.id === id) score += z === opp ? 100 + (this.profile.strategic ? 0 : Math.min(4, Math.abs(pos.y)) * 2) : -Math.min(6, Math.abs(pos.y)) * 1.5;
          else if (b0 !== z) score += z === opp ? 60 : -70;
        } else if (this.profile.strategic) {
          const w = 30 + oppScore * 14;
          if (b0 === this.side && z === opp) score += w; // undid one of their transfers
          if (b0 === opp && z === this.side) score -= 90; // helped them
        }
      } else {
        if (b0 === this.side && z === opp) score += p.id === id ? 100 : 60;
        if (b0 === opp && z === this.side) score -= 80;
      }
    }
    // prefer gentler shots when equally good (less chance of rebounding)
    score -= c.power * 6;
    return score;
  }
}
