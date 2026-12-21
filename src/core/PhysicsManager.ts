import { Box, Circle, MouseJoint, Vec2, World, type Body, type Contact, type ContactImpulse } from 'planck';
import type { GameConfig, Side } from '../config';
import { buildBoard, type BodyKind, type BodyTag } from './BoardController';
import { computeShot, type ShotResult, type Vec } from './ElasticBandController';
import { bandContactY, bandStretch, forwardSign, makeGeometry, type BoardGeometry } from './geometry';
import { createPuckBody, type Puck } from './PuckController';

export interface ImpactEvent {
  kind: 'puck' | 'wall' | 'divider' | 'peg';
  strength: number; // change of speed, units/s
  x: number;
  y: number;
}

export interface Hand {
  side: Side;
  puckId: number;
  joint: MouseJoint;
  target: Vec;
  /** Puck centre when its back edge first met the band, or null if not touching. */
  anchor: Vec | null;
}

/** A static obstacle added by a mini-game (bars, bumpers). Angles in degrees. */
export type Obstacle =
  | { kind: 'box'; x: number; y: number; hw: number; hh: number; angle?: number }
  | { kind: 'circle'; x: number; y: number; r: number };

export interface PuckSnapshot {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  a: number;
  w: number;
}

/**
 * Owns a Planck (Box2D) world: board colliders, pucks, finger joints, the
 * elastic band spring and table friction. Used by the real match AND by the
 * AI for look-ahead, so both run on identical physics.
 */
export class PhysicsManager {
  readonly world: World;
  readonly g: BoardGeometry;
  readonly pucks = new Map<number, Puck>();
  readonly hands = new Map<number, Hand>(); // keyed by puck id
  private ground: Body;
  private lastImpact = new WeakMap<Contact, number>();
  private time = 0;
  onImpact: ((e: ImpactEvent) => void) | null = null;
  /** Speed lost by the band this step (for the band twang sound). */
  bandHits: { side: Side; strength: number }[] = [];

  constructor(public cfg: GameConfig) {
    this.g = makeGeometry(cfg.board);
    this.world = new World({ gravity: Vec2(0, 0) });
    buildBoard(this.world, this.g, cfg.physics.surfaceFriction);
    this.ground = this.world.createBody({ type: 'static' });
    this.world.on('pre-solve', (c) => this.preSolve(c));
    this.world.on('post-solve', (c, i) => this.postSolve(c, i));
  }

  // ───────── pucks ─────────
  addPuck(p: Omit<Puck, 'body' | 'held' | 'grace'>, x: number, y: number): Puck {
    const body = createPuckBody(this.world, this.g, this.cfg.physics, p.id, x, y);
    const puck: Puck = { ...p, body, held: false, grace: false };
    this.pucks.set(p.id, puck);
    return puck;
  }

  /** Take one puck off the board (pocketed, sunk). */
  removePuck(id: number) {
    this.drop(id);
    const p = this.pucks.get(id);
    if (!p) return;
    this.world.destroyBody(p.body);
    this.pucks.delete(id);
  }

  /** Put a puck somewhere else at rest (mini-games return spent pucks). */
  placePuck(id: number, x: number, y: number) {
    this.drop(id);
    const p = this.pucks.get(id);
    if (!p) return;
    p.body.setTransform(Vec2(x, y), 0);
    p.body.setLinearVelocity(Vec2(0, 0));
    p.body.setAngularVelocity(0);
    p.body.setAwake(true);
    p.grace = false;
  }

  /** Static obstacles behave like the frame (same bounce, same friction). */
  readonly obstacles: Obstacle[] = [];
  addObstacles(list: Obstacle[]) {
    if (!list.length) return;
    const body = this.world.createBody({ type: 'static', userData: { kind: 'wall' } as BodyTag });
    const fx = { friction: this.cfg.physics.surfaceFriction, restitution: 0 };
    for (const o of list) {
      if (o.kind === 'circle') body.createFixture({ shape: new Circle(Vec2(o.x, o.y), o.r), ...fx });
      else body.createFixture({ shape: new Box(o.hw, o.hh, Vec2(o.x, o.y), ((o.angle ?? 0) * Math.PI) / 180), ...fx });
      this.obstacles.push(o);
    }
  }

  clearPucks() {
    for (const id of [...this.hands.keys()]) this.drop(id);
    for (const p of this.pucks.values()) this.world.destroyBody(p.body);
    this.pucks.clear();
  }

  snapshot(): PuckSnapshot[] {
    return [...this.pucks.values()].map((p) => {
      const pos = p.body.getPosition();
      const v = p.body.getLinearVelocity();
      return { id: p.id, x: pos.x, y: pos.y, vx: v.x, vy: v.y, a: p.body.getAngle(), w: p.body.getAngularVelocity() };
    });
  }

  restore(snap: PuckSnapshot[]) {
    for (const s of snap) {
      const p = this.pucks.get(s.id);
      if (!p) continue;
      p.body.setTransform(Vec2(s.x, s.y), s.a);
      p.body.setLinearVelocity(Vec2(s.vx, s.vy));
      p.body.setAngularVelocity(s.w);
      p.body.setAwake(true);
      p.grace = false;
    }
  }

  // ───────── hands (finger or AI) ─────────
  grab(puckId: number, side: Side, target: Vec): Hand | null {
    const puck = this.pucks.get(puckId);
    if (!puck || puck.held) return null;
    const ph = this.cfg.physics;
    const m = puck.body.getMass();
    // Attach at the puck centre (a mouse joint pins the body point under its first target).
    const c = puck.body.getPosition();
    const joint = this.world.createJoint(
      new MouseJoint(
        { maxForce: ph.handMaxForce * m, frequencyHz: ph.handFrequency, dampingRatio: ph.handDamping },
        this.ground,
        puck.body,
        Vec2(c.x, c.y),
      ),
    ) as MouseJoint;
    puck.held = true;
    puck.grace = false;
    puck.body.setAwake(true);
    const hand: Hand = { side, puckId, joint, target: { ...target }, anchor: null };
    const pos = puck.body.getPosition();
    if (bandStretch(this.g, side, pos.y) > 0) hand.anchor = { x: pos.x, y: bandContactY(this.g, side) };
    this.hands.set(puckId, hand);
    this.moveHand(puckId, target);
    return hand;
  }

  moveHand(puckId: number, target: Vec) {
    const hand = this.hands.get(puckId);
    if (!hand) return;
    const t = this.clampHandTarget(hand, target);
    hand.target = t;
    hand.joint.setTarget(Vec2(t.x, t.y));
  }

  /** Keep the finger target inside the player's half and within the band's reach. */
  clampHandTarget(hand: Hand, target: Vec): Vec {
    const g = this.g;
    const side = hand.side;
    const f = forwardSign(side);
    const r = g.r + 0.01;
    let x = Math.max(-g.halfW + r, Math.min(g.halfW - r, target.x));
    let y = target.y;
    const near = side === 'bottom' ? g.dividerHalf + r : -g.dividerHalf - r;
    const maxStretch = this.cfg.shot.maxPull;
    // furthest back the centre may go: band stretched to maxPull
    const back = bandContactY(g, side) - f * maxStretch;
    const wall = side === 'bottom' ? g.halfH - r : -g.halfH + r;
    const lim = side === 'bottom' ? Math.min(back, wall) : Math.max(back, wall);
    if (side === 'bottom') y = Math.max(near, Math.min(lim, y));
    else y = Math.min(near, Math.max(lim, y));
    // behind the band the puck must stay between the pegs
    if (bandStretch(g, side, y) > 0) x = Math.max(-g.pegX + r, Math.min(g.pegX - r, x));
    return { x, y };
  }

  /** Let go without shooting. */
  drop(puckId: number) {
    const hand = this.hands.get(puckId);
    if (!hand) return;
    this.world.destroyJoint(hand.joint);
    this.hands.delete(puckId);
    const puck = this.pucks.get(puckId);
    if (puck) puck.held = false;
  }

  /** What a release would do right now (for the aim indicator). */
  previewShot(puckId: number): ShotResult | null {
    const hand = this.hands.get(puckId);
    const puck = this.pucks.get(puckId);
    if (!hand || !puck || !hand.anchor) return null;
    const pos = puck.body.getPosition();
    return computeShot(this.cfg.shot, hand.side, hand.anchor, { x: pos.x, y: pos.y });
  }

  /**
   * Release: if the band is stretched far enough the puck is launched with a
   * physics impulse along the reversed drag vector; otherwise it is just let go.
   */
  release(puckId: number): ShotResult | null {
    const shot = this.previewShot(puckId);
    const puck = this.pucks.get(puckId);
    this.drop(puckId);
    if (!puck || !shot || !shot.valid) return shot;
    this.launch(puck, shot);
    return shot;
  }

  launch(puck: Puck, shot: ShotResult) {
    const b = puck.body;
    const m = b.getMass();
    b.setLinearVelocity(Vec2(0, 0));
    b.setAngularVelocity(0);
    b.applyLinearImpulse(Vec2(shot.dir.x * shot.speed * m, shot.dir.y * shot.speed * m), b.getWorldCenter(), true);
    puck.grace = true;
  }

  // ───────── stepping ─────────
  step() {
    const ph = this.cfg.physics;
    const dt = ph.fixedTimestep;
    const g = this.g;
    this.bandHits.length = 0;

    // Elastic band acts as a stiff spring on any free puck pressing into it.
    for (const p of this.pucks.values()) {
      if (p.held) continue;
      const pos = p.body.getPosition();
      if (Math.abs(pos.x) > g.pegX + g.r * 0.5) continue;
      for (const side of ['top', 'bottom'] as Side[]) {
        const s = bandStretch(g, side, pos.y);
        if (s <= 0) {
          if (p.grace && side === this.sideOfY(pos.y)) p.grace = false;
          continue;
        }
        if (p.grace) continue;
        const f = forwardSign(side);
        const v = p.body.getLinearVelocity();
        const vBack = v.y * -f;
        const a = Math.max(0, ph.bandStiffness * s + ph.bandDamping * vBack);
        const m = p.body.getMass();
        p.body.applyForceToCenter(Vec2(0, f * a * m), true);
        if (vBack > 2) this.bandHits.push({ side, strength: vBack });
      }
    }

    this.world.step(dt, ph.velocityIterations, ph.positionIterations);
    this.time += dt;

    // Table friction (constant deceleration) + speed cap + rest threshold.
    for (const p of this.pucks.values()) {
      const b = p.body;
      if (!b.isAwake()) continue;
      const v = b.getLinearVelocity();
      let sp = Math.hypot(v.x, v.y);
      if (sp > ph.maxSpeed) {
        b.setLinearVelocity(Vec2((v.x / sp) * ph.maxSpeed, (v.y / sp) * ph.maxSpeed));
        sp = ph.maxSpeed;
      }
      if (p.held) continue;
      const pressing = !p.grace && this.pressingBand(b);
      const ns = Math.max(0, sp - ph.slideFriction * dt);
      if (ns < ph.restSpeed && !pressing) {
        b.setLinearVelocity(Vec2(0, 0));
        b.setAngularVelocity(b.getAngularVelocity() * 0.8);
      } else if (sp > 0) {
        const k = ns / sp;
        b.setLinearVelocity(Vec2(v.x * k, v.y * k));
      }
    }

    this.keepGateClear(dt);

    // Track where held pucks meet the band (the drag anchor).
    for (const hand of this.hands.values()) {
      const puck = this.pucks.get(hand.puckId);
      if (!puck) continue;
      const pos = puck.body.getPosition();
      const s = bandStretch(g, hand.side, pos.y);
      if (s > 0 && !hand.anchor) hand.anchor = { x: pos.x, y: bandContactY(g, hand.side) };
      else if (s < -0.06) hand.anchor = null;
    }
  }

  /**
   * The slot must never jam: a puck left resting inside the slot, or right at
   * its mouth where it would block every shot, gets a small nudge away from
   * the divider (into the half its centre is in) after a short wait.
   */
  private keepGateClear(dt: number) {
    const g = this.g;
    for (const p of this.pucks.values()) {
      if (p.held) {
        this.restTimers.delete(p.id);
        continue;
      }
      const pos = p.body.getPosition();
      const v = p.body.getLinearVelocity();
      const near = Math.abs(pos.x) < g.slotHalf + g.r * 1.3 && Math.abs(pos.y) < g.dividerHalf + g.r * 2.4;
      if (!near || v.x * v.x + v.y * v.y > 0.0025) {
        this.restTimers.delete(p.id);
        continue;
      }
      const t = (this.restTimers.get(p.id) ?? 0) + dt;
      this.restTimers.set(p.id, t);
      if (t < 1.2) continue;
      const dir = Math.abs(pos.y) < 0.02 ? (p.id % 2 ? 1 : -1) : Math.sign(pos.y);
      const m = p.body.getMass();
      const sideways = Math.abs(pos.x) < 0.05 ? 0 : Math.sign(pos.x) * 0.4;
      p.body.applyLinearImpulse(Vec2(sideways * m, dir * 2.2 * m), p.body.getWorldCenter(), true);
      this.restTimers.set(p.id, 0);
    }
  }

  private restTimers = new Map<number, number>();

  private sideOfY(y: number): Side {
    return y >= 0 ? 'bottom' : 'top';
  }

  private pressingBand(b: Body): boolean {
    const pos = b.getPosition();
    if (Math.abs(pos.x) > this.g.pegX + this.g.r * 0.5) return false;
    return bandStretch(this.g, this.sideOfY(pos.y), pos.y) > 0;
  }

  /** Every free puck has stopped. */
  atRest(): boolean {
    for (const p of this.pucks.values()) {
      if (p.held) return false;
      const v = p.body.getLinearVelocity();
      if (v.x * v.x + v.y * v.y > 0.0004) return false;
    }
    return true;
  }

  maxSpeedNow(): number {
    let m = 0;
    for (const p of this.pucks.values()) {
      const v = p.body.getLinearVelocity();
      m = Math.max(m, Math.hypot(v.x, v.y));
    }
    return m;
  }

  // ───────── contacts ─────────
  private kinds(c: Contact): [BodyKind, BodyKind] {
    const a = (c.getFixtureA().getBody().getUserData() as BodyTag | null)?.kind ?? 'wall';
    const b = (c.getFixtureB().getBody().getUserData() as BodyTag | null)?.kind ?? 'wall';
    return [a, b];
  }

  private preSolve(c: Contact) {
    const ph = this.cfg.physics;
    const [a, b] = this.kinds(c);
    if (a === 'puck' && b === 'puck') c.setRestitution(ph.restitutionPuck);
    else if (a === 'divider' || b === 'divider') c.setRestitution(ph.restitutionDivider);
    else if (a === 'peg' || b === 'peg') c.setRestitution(0.7);
    else c.setRestitution(ph.restitutionWall);
  }

  private postSolve(c: Contact, impulse: ContactImpulse) {
    if (!this.onImpact) return;
    const n = impulse.normalImpulses[0] ?? 0;
    const [a, b] = this.kinds(c);
    const puckBody = a === 'puck' ? c.getFixtureA().getBody() : c.getFixtureB().getBody();
    const dv = n / puckBody.getMass();
    if (dv < 0.5) return;
    const last = this.lastImpact.get(c) ?? -1;
    if (this.time - last < 0.1) return;
    this.lastImpact.set(c, this.time);
    const kind = a === 'puck' && b === 'puck' ? 'puck' : a === 'puck' ? b : a;
    const wm = c.getWorldManifold(null);
    const pt = wm?.points[0] ?? puckBody.getPosition();
    this.onImpact({ kind: kind as ImpactEvent['kind'], strength: dv, x: pt.x, y: pt.y });
  }
}
