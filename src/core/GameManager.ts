import { Vec2 } from 'planck';
import { AIController } from '../ai/AIController';
import type { AudioManager } from '../audio/AudioManager';
import type { Difficulty, GameConfig, MatchLength, RuleSet, Side } from '../config';
import type { FrameState, RenderAim, Renderer } from '../render/Renderer';
import type { BodyTag } from './BoardController';
import type { ShotResult, Vec } from './ElasticBandController';
import { bandStretch, otherSide } from './geometry';
import { PhysicsManager } from './PhysicsManager';
import { PowerUps } from './PowerUps';
import { startPositions } from './PuckController';
import { ScoreManager, type Outcome, type PlayerInfo, type PuckState, type Standing } from './ScoreManager';
import { TerritoryManager } from './TerritoryManager';
import type { MiniCtx, MiniGame, MiniHud, MiniResult } from '../minigames/MiniGame';

export type Mode = 'ai' | 'local' | 'solo';
export type MatchState = 'idle' | 'countdown' | 'playing' | 'paused' | 'ending' | 'over';

export interface MatchOptions {
  mode: Mode;
  difficulty: Difficulty;
  rules: RuleSet;
  matchLength: MatchLength;
  aimGuide: boolean;
  haptics: boolean;
  /** optional: orbs that give turbo shots or freeze the other player */
  powerUps?: boolean;
  /** solo mode: the mini-game whose rules run on the board */
  mini?: MiniGame;
  /** pucks each side starts with (survival waves); default pucksPerPlayer */
  puckCounts?: { p1: number; p2: number };
}

export interface HudData {
  standings: Standing[];
  clock: number;     // seconds left (timed) or elapsed (unlimited)
  timed: boolean;
}

interface Pointer {
  puckId: number;
  player: PlayerInfo;
  offset: Vec;
}

/**
 * Runs a match: owns the physics world, territory tracking, scoring, AI and
 * player input mapping. Rendering, UI and audio are separate modules that it
 * only notifies.
 */
export class GameManager {
  physics!: PhysicsManager;
  territory!: TerritoryManager;
  score!: ScoreManager;
  ai: AIController | null = null;
  players: PlayerInfo[] = [];
  state: MatchState = 'idle';
  opts!: MatchOptions;

  private acc = 0;
  private clock = 0;          // match seconds (excludes pause / countdown)
  private countdownLeft = 0;
  private lastCount = -1;
  private pointers = new Map<number, Pointer>();
  private pendingOutcome: { o: Outcome; since: number } | null = null;
  private endingSince = 0;
  private now = 0;            // render clock (s)
  power: PowerUps | null = null;
  private shooter = new Map<number, string>(); // puck → player whose shot last sent it

  onHud: ((h: HudData) => void) | null = null;
  onCountdown: ((n: number) => void) | null = null;
  onOver: ((o: Outcome, duration: number) => void) | null = null;
  onTransfer: ((player: PlayerInfo | null, side: Side) => void) | null = null;
  onPower: ((kind: 'turbo' | 'freeze', by: PlayerInfo) => void) | null = null;
  onMiniHud: ((h: MiniHud) => void) | null = null;
  onMiniOver: ((r: MiniResult, duration: number) => void) | null = null;
  mini: MiniGame | null = null;

  constructor(private cfg: GameConfig, private renderer: Renderer, private audio: AudioManager) {}

  setConfig(cfg: GameConfig) {
    this.cfg = cfg;
  }

  // ───────── lifecycle ─────────
  start(opts: MatchOptions) {
    this.opts = opts;
    this.mini = opts.mode === 'solo' ? opts.mini ?? null : null;
    if (opts.mode === 'solo') {
      this.players = [{ id: 'p1', side: 'bottom', colour: 'white', name: 'You', isAI: false }];
    } else if (opts.mode === 'local') {
      this.players = [
        { id: 'p1', side: 'top', colour: 'white', name: 'Player 1', isAI: false },
        { id: 'p2', side: 'bottom', colour: 'black', name: 'Player 2', isAI: false },
      ];
    } else {
      this.players = [
        { id: 'p1', side: 'bottom', colour: 'white', name: 'You', isAI: false },
        { id: 'p2', side: 'top', colour: 'black', name: `AI · ${cap(opts.difficulty)}`, isAI: true },
      ];
    }
    this.physics = new PhysicsManager(this.cfg);
    this.renderer.setGeometry(this.physics.g, this.cfg.board.frame);
    this.territory = new TerritoryManager(this.physics.g);
    this.score = new ScoreManager(opts.rules, this.cfg.board.pucksPerPlayer);
    let id = 1;
    for (const pl of this.mini ? [] : this.players) {
      for (const pos of startPositions(this.physics.g, pl.side, opts.puckCounts?.[pl.id] ?? this.cfg.board.pucksPerPlayer)) {
        this.physics.addPuck({ id, owner: pl.id, colour: pl.colour, home: pl.side }, pos.x, pos.y);
        this.territory.register(id, pos.y);
        id++;
      }
    }
    this.mini?.setup(this.miniCtx());
    this.physics.onImpact = (e) => {
      if (e.kind === 'puck') this.audio.puckHit(e.strength);
      else this.audio.wallHit(e.strength, e.kind);
      if (e.strength > 3) this.renderer.addImpact(e.x, e.y, e.strength, this.now);
    };
    const aiPlayer = this.players.find((p) => p.isAI);
    this.ai = null;
    if (aiPlayer) {
      const human = this.players.find((p) => !p.isAI)!;
      this.ai = new AIController(this.physics, this.cfg, opts.difficulty, aiPlayer, human, opts.rules);
      this.ai.onShot = (id, shot) => { this.afterShot(id, aiPlayer, shot); this.shotFeedback(shot, false); };
      this.ai.onGrab = () => this.audio.grab();
    }
    this.shooter.clear();
    this.power = opts.powerUps ? new PowerUps(this.physics.g, 3) : null;
    this.pointers.clear();
    this.pendingOutcome = null;
    this.acc = 0;
    this.clock = 0;
    this.countdownLeft = 3;
    this.lastCount = -1;
    this.state = 'countdown';
    this.emitHud();
  }

  pause() {
    if (this.state !== 'playing' && this.state !== 'countdown') return;
    for (const pid of [...this.pointers.keys()]) this.cancelPointer(pid);
    this.prevState = this.state;
    this.state = 'paused';
    this.audio.setSlide(0);
    this.audio.setStretch(0);
  }

  private prevState: MatchState = 'playing';

  resume() {
    if (this.state !== 'paused') return;
    this.state = this.prevState;
    this.acc = 0;
  }

  quit() {
    this.state = 'idle';
    this.pointers.clear();
    this.audio.setSlide(0);
    this.audio.setStretch(0);
  }

  // ───────── input (from InputController) ─────────
  private playerAt(world: Vec): PlayerInfo | null {
    const humans = this.players.filter((p) => !p.isAI);
    if (humans.length === 1) return humans[0];
    return humans.find((p) => (p.side === 'bottom' ? world.y >= 0 : world.y < 0)) ?? null;
  }

  private puckStates(): PuckState[] {
    return [...this.physics.pucks.values()].map((p) => ({ id: p.id, owner: p.owner, zone: this.territory.zoneOf(p.id) }));
  }

  canGrab(player: PlayerInfo, id: number): boolean {
    const p = this.physics.pucks.get(id);
    if (!p || p.held) return false;
    if (this.mini?.canGrab && !this.mini.canGrab(this.miniCtx(), id)) return false;
    return this.score.canControl(player, { id, owner: p.owner, zone: this.territory.zoneOf(id) });
  }

  pointerDown(pid: number, world: Vec): boolean {
    if (this.state !== 'playing') return false;
    const player = this.playerAt(world);
    if (!player) return false;
    if (this.power?.isFrozen(player.id, this.clock)) return false;
    // one hand per player
    for (const ptr of this.pointers.values()) if (ptr.player.id === player.id) return false;
    const reach = this.physics.g.r * 1.75;
    let best: { id: number; d: number; pos: Vec } | null = null;
    for (const p of this.physics.pucks.values()) {
      if (!this.canGrab(player, p.id)) continue;
      const pos = p.body.getPosition();
      const d = Math.hypot(pos.x - world.x, pos.y - world.y);
      if (d < reach && (!best || d < best.d)) best = { id: p.id, d, pos: { x: pos.x, y: pos.y } };
    }
    if (!best) return false;
    const hand = this.physics.grab(best.id, player.side, best.pos);
    if (!hand) return false;
    this.pointers.set(pid, { puckId: best.id, player, offset: { x: best.pos.x - world.x, y: best.pos.y - world.y } });
    this.audio.grab();
    this.vibrate(8);
    return true;
  }

  pointerMove(pid: number, world: Vec) {
    const ptr = this.pointers.get(pid);
    if (!ptr) return;
    this.physics.moveHand(ptr.puckId, { x: world.x + ptr.offset.x, y: world.y + ptr.offset.y });
  }

  pointerUp(pid: number) {
    const ptr = this.pointers.get(pid);
    if (!ptr) return;
    this.pointers.delete(pid);
    const shot = this.physics.release(ptr.puckId);
    if (shot && shot.valid) { this.afterShot(ptr.puckId, ptr.player, shot); this.shotFeedback(shot, true); }
  }

  cancelPointer(pid: number) {
    const ptr = this.pointers.get(pid);
    if (!ptr) return;
    this.pointers.delete(pid);
    this.physics.drop(ptr.puckId);
  }

  /** Remember who shot a puck (for power-ups) and apply turbo to the launch. */
  private afterShot(puckId: number, player: PlayerInfo, shot: ShotResult) {
    if (shot.valid && this.mini) this.mini.onShot(this.miniCtx(), puckId);
    if (!shot.valid || !this.power) return;
    this.shooter.set(puckId, player.id);
    const f = this.power.speedFactor(player.id, this.clock);
    if (f === 1) return;
    const b = this.physics.pucks.get(puckId)?.body;
    if (!b) return;
    const v = b.getLinearVelocity();
    b.setLinearVelocity(Vec2(v.x * f, v.y * f));
  }

  private updatePower() {
    if (!this.power) return;
    const pucks = [...this.physics.pucks.values()].map((p) => { const q = p.body.getPosition(); return { id: p.id, x: q.x, y: q.y, held: p.held }; });
    const ev = this.power.update(this.clock, pucks, this.shooter, (id) => this.players.find((p) => p.id !== id)?.id);
    if (!ev) return;
    const by = this.players.find((p) => p.id === ev.by)!;
    this.renderer.addTransfer(ev.x, ev.y, this.now);
    this.audio.transfer();
    if (ev.kind === 'freeze') {
      const victim = this.players.find((p) => p.id !== ev.by)!;
      for (const [pid, ptr] of [...this.pointers]) if (ptr.player.id === victim.id) this.cancelPointer(pid);
      for (const hand of [...this.physics.hands.values()]) if (hand.side === victim.side) this.physics.drop(hand.puckId);
    }
    this.onPower?.(ev.kind, by);
  }

  private shotFeedback(shot: ShotResult, human: boolean) {
    if (!shot.valid) return;
    this.audio.release(shot.power);
    if (human) this.vibrate(12 + Math.round(shot.power * 18));
  }

  private vibrate(ms: number) {
    if (!this.opts?.haptics) return;
    try {
      navigator.vibrate?.(ms);
    } catch {
      /* not supported */
    }
  }

  // ───────── frame loop ─────────
  frame(dtReal: number, now: number) {
    this.now = now;
    const dt = Math.min(dtReal, 0.1);
    if (this.state === 'idle') return;

    if (this.state === 'countdown') {
      this.countdownLeft -= dt;
      const n = Math.ceil(this.countdownLeft);
      if (n !== this.lastCount) {
        this.lastCount = n;
        this.onCountdown?.(Math.max(0, n));
        if (n > 0) this.audio.countdown(false);
        else this.audio.countdown(true);
      }
      if (this.countdownLeft <= 0) {
        this.state = 'playing';
        this.ai?.reset(now);
      }
    }

    if (this.state === 'playing' || this.state === 'ending') {
      const ph = this.cfg.physics;
      this.acc += dt;
      let steps = 0;
      while (this.acc >= ph.fixedTimestep && steps < ph.maxStepsPerFrame) {
        this.physics.step();
        for (const hit of this.physics.bandHits) this.audio.bandTwang(hit.strength);
        this.acc -= ph.fixedTimestep;
        steps++;
      }
      if (steps === ph.maxStepsPerFrame) this.acc = 0; // never spiral on a slow device
      this.trackTerritory(now);
      if (this.state === 'playing' && this.mini) {
        this.clock += dt;
        const ctx = this.miniCtx();
        this.mini.update(ctx, dt);
        const r = this.mini.result(ctx);
        if (r) this.finishMini(r);
      } else if (this.state === 'playing') {
        this.clock += dt;
        this.updatePower();
        const aiFrozen = !!this.ai && !!this.power?.isFrozen(this.players.find((p) => p.isAI)!.id, this.clock);
        if (this.ai && !aiFrozen) this.ai.update(now, this.zoneMap(), this.standingOf(this.players.find((p) => !p.isAI)!).score);
        this.checkOutcome(now);
      } else {
        // timed match is over: let moving pucks settle (max 3 s) then decide
        if (this.physics.atRest() || now - this.endingSince > 3) this.finish(this.score.decideOnTime(this.players, this.puckStates()));
      }
    }

    this.updateAudio();
    this.emitHud();
  }

  private zoneMap() {
    const m = new Map<number, Side>();
    for (const p of this.physics.pucks.values()) m.set(p.id, this.territory.zoneOf(p.id));
    return m;
  }

  private standingOf(pl: PlayerInfo) {
    return this.score.standing(pl, this.puckStates());
  }

  private trackTerritory(now: number) {
    for (const p of this.physics.pucks.values()) {
      const pos = p.body.getPosition();
      const ch = this.territory.update(p.id, pos.y);
      if (!ch || this.mini) continue;
      const owner = this.players.find((pl) => pl.id === p.owner) ?? null;
      const scored = this.opts.rules === 'classic' ? ch.from !== ch.to : owner?.side === ch.from;
      if (scored) {
        this.renderer.addTransfer(pos.x, pos.y, now);
        this.audio.transfer();
      }
      this.onTransfer?.(owner, ch.to);
    }
  }

  private checkOutcome(now: number) {
    if (this.opts.matchLength > 0 && this.clock >= this.opts.matchLength) {
      this.clock = this.opts.matchLength;
      this.state = 'ending';
      this.endingSince = now;
      for (const pid of [...this.pointers.keys()]) this.cancelPointer(pid);
      this.ai?.reset(now + 999);
      return;
    }
    const o = this.score.checkCleared(this.players, this.puckStates());
    if (o.kind === 'none') {
      this.pendingOutcome = null;
      return;
    }
    // hold for a moment: a puck that just crossed may still bounce back
    if (!this.pendingOutcome || this.pendingOutcome.o.kind !== o.kind) this.pendingOutcome = { o, since: now };
    else if (now - this.pendingOutcome.since > 0.6) this.finish(o);
  }

  private finish(o: Outcome) {
    if (this.state === 'over') return;
    this.state = 'over';
    for (const pid of [...this.pointers.keys()]) this.cancelPointer(pid);
    this.audio.setStretch(0);
    this.onOver?.(o, this.clock);
  }

  private finishMini(r: MiniResult) {
    if (this.state === 'over') return;
    this.state = 'over';
    for (const pid of [...this.pointers.keys()]) this.cancelPointer(pid);
    this.audio.setStretch(0);
    this.onMiniOver?.(r, this.clock);
  }

  /** What a mini-game may see and do. */
  private miniCtx(): MiniCtx {
    return {
      physics: this.physics,
      territory: this.territory,
      clock: this.clock,
      effect: (x, y, big) => {
        this.renderer.addTransfer(x, y, this.now);
        if (big) this.renderer.addImpact(x, y, 8, this.now);
      },
      sound: (kind) => {
        if (kind === 'foul') this.audio.wallHit(4, 'wall');
        else this.audio.transfer();
      },
    };
  }

  private updateAudio() {
    if (this.state !== 'playing' && this.state !== 'ending') {
      this.audio.setSlide(0);
      this.audio.setStretch(0);
      return;
    }
    let sum = 0;
    for (const p of this.physics.pucks.values()) {
      if (p.held) continue;
      const v = p.body.getLinearVelocity();
      sum += Math.hypot(v.x, v.y);
    }
    this.audio.setSlide(sum);
    let stretch = 0;
    for (const hand of this.physics.hands.values()) {
      const p = this.physics.pucks.get(hand.puckId);
      if (!p) continue;
      stretch = Math.max(stretch, bandStretch(this.physics.g, hand.side, p.body.getPosition().y) / this.cfg.shot.maxPull);
    }
    this.audio.setStretch(stretch);
  }

  private emitHud() {
    if (this.mini) {
      if (this.physics) this.onMiniHud?.(this.mini.hud(this.miniCtx()));
      return;
    }
    if (!this.onHud || !this.players.length) return;
    const pucks = this.puckStates();
    const timed = this.opts.matchLength > 0;
    this.onHud({
      standings: this.players.map((p) => this.score.standing(p, pucks)),
      clock: timed ? Math.max(0, this.opts.matchLength - this.clock) : this.clock,
      timed,
    });
  }

  // ───────── render state ─────────
  renderState(now: number): FrameState {
    const pucks = [...this.physics.pucks.values()].map((p) => {
      const pos = p.body.getPosition();
      const zone = this.territory.zoneOf(p.id);
      const human = this.players.find((pl) => !pl.isAI && pl.side === zone);
      return {
        id: p.id,
        x: pos.x,
        y: pos.y,
        angle: p.body.getAngle(),
        colour: p.colour,
        held: p.held,
        grabbable: !!human && this.state === 'playing' && this.canGrab(human, p.id),
      };
    });
    const aims: RenderAim[] = [];
    for (const hand of this.physics.hands.values()) {
      const shot = this.physics.previewShot(hand.puckId);
      if (!shot) continue;
      const isAI = this.players.find((p) => p.side === hand.side)?.isAI;
      const pos = this.physics.pucks.get(hand.puckId)!.body.getPosition();
      aims.push({
        puckId: hand.puckId,
        side: hand.side,
        shot,
        guide: this.opts.aimGuide && !isAI && shot.valid ? this.guide({ x: pos.x, y: pos.y }, shot) : [],
      });
    }
    const hintSides: Side[] = this.state === 'playing' && this.clock < 5 ? this.players.filter((p) => !p.isAI).map((p) => p.side) : [];
    const orb = this.power?.orb ? { x: this.power.orb.x, y: this.power.orb.y, kind: this.power.orb.kind } : null;
    const frozenSides = this.power ? this.players.filter((p) => this.power!.isFrozen(p.id, this.clock)).map((p) => p.side) : [];
    const turboSides = this.power ? this.players.filter((p) => this.power!.speedFactor(p.id, this.clock) > 1).map((p) => p.side) : [];
    const extras = this.mini?.extras() ?? null;
    return { pucks, aims, time: now, hintSides, orb, frozenSides, turboSides, extras };
  }

  /** Aim guide: ray from the puck against the board's walls/divider, one bounce. */
  private guide(from: Vec, shot: ShotResult): Vec[] {
    const g = this.physics.g;
    const ph = this.cfg.physics;
    const v = shot.speed;
    // rough slide distance under friction + damping
    let remaining = Math.min(14, (v * v) / (2 * (ph.slideFriction + ph.linearDamping * v * 0.5)));
    remaining *= 0.55; // show the opening part only, the rest is up to the player
    const pts: Vec[] = [from];
    let p = from;
    let d = shot.dir;
    for (let bounce = 0; bounce < 2 && remaining > 0.2; bounce++) {
      const end = { x: p.x + d.x * remaining, y: p.y + d.y * remaining };
      let hit: { pt: Vec; n: Vec; frac: number } | null = null;
      this.physics.world.rayCast(Vec2(p.x, p.y), Vec2(end.x, end.y), (fixture, point, normal, fraction) => {
        const tag = fixture.getBody().getUserData() as BodyTag | null;
        if (!tag || tag.kind === 'puck') return -1;
        hit = { pt: { x: point.x, y: point.y }, n: { x: normal.x, y: normal.y }, frac: fraction };
        return fraction;
      });
      const h = hit as { pt: Vec; n: Vec; frac: number } | null;
      if (!h) {
        pts.push(end);
        break;
      }
      // stop a radius short of the surface (the puck's edge touches first)
      const back = Math.min(g.r, remaining * h.frac);
      const stop = { x: h.pt.x - d.x * back, y: h.pt.y - d.y * back };
      pts.push(stop);
      remaining -= remaining * h.frac;
      const dot = d.x * h.n.x + d.y * h.n.y;
      d = { x: d.x - 2 * dot * h.n.x, y: d.y - 2 * dot * h.n.y };
      remaining *= ph.restitutionWall;
      p = stop;
    }
    return pts;
  }

  humanSides(): Side[] {
    return this.players.filter((p) => !p.isAI).map((p) => p.side);
  }

  opponentOf(side: Side) {
    return this.players.find((p) => p.side === otherSide(side));
  }
}

function cap(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
