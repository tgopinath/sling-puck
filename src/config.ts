// Gameplay configuration — the web equivalent of Unity ScriptableObjects.
// Every value here can be changed at runtime from Settings → Physics tuning
// (stored by SettingsManager) so the game can be tuned by play-testing.

export interface BoardConfig {
  /** Inner playing surface, world units (1 unit ≈ 2.8 cm on a real board). */
  width: number;
  height: number;
  frame: number;            // walnut frame thickness drawn around the surface
  dividerThickness: number;
  slotWidth: number;        // clear opening between the rounded slot posts
  puckRadius: number;
  bandInset: number;        // distance from the back wall to the elastic band
  pegInset: number;         // distance from the side wall to each band peg
  pegRadius: number;
  pucksPerPlayer: number;
}

export interface PhysicsConfig {
  fixedTimestep: number;    // seconds per physics step
  velocityIterations: number;
  positionIterations: number;
  maxStepsPerFrame: number;
  puckDensity: number;
  linearDamping: number;    // viscous drag (1/s)
  slideFriction: number;    // Coulomb friction, constant deceleration (units/s²)
  angularDamping: number;
  restitutionPuck: number;  // puck ↔ puck
  restitutionWall: number;  // puck ↔ frame
  restitutionDivider: number;
  surfaceFriction: number;  // tangential friction on contacts
  maxSpeed: number;
  restSpeed: number;        // below this a free puck is stopped (no endless creeping)
  bandStiffness: number;    // spring constant of the band on free pucks
  bandDamping: number;
  handMaxForce: number;     // how strongly a finger drags a puck (× mass)
  handFrequency: number;
  handDamping: number;
}

export interface ShotConfig {
  minPull: number;          // pulls shorter than this just drop the puck
  maxPull: number;          // furthest the band can be stretched
  minSpeed: number;         // launch speed at minPull (units/s)
  maxSpeed: number;         // launch speed at maxPull
  powerCurve: number;       // >1 gives finer control on soft shots
  maxAngleDeg: number;      // widest shot angle either side of straight ahead
}

export interface GameConfig {
  board: BoardConfig;
  physics: PhysicsConfig;
  shot: ShotConfig;
}

export const DEFAULT_CONFIG: GameConfig = {
  board: {
    width: 10,
    height: 16.4,
    frame: 0.62,
    dividerThickness: 0.4,
    slotWidth: 1.62,
    puckRadius: 0.52,
    bandInset: 2.5,
    pegInset: 0.5,
    pegRadius: 0.17,
    pucksPerPlayer: 5,
  },
  physics: {
    fixedTimestep: 1 / 120,
    velocityIterations: 8,
    positionIterations: 4,
    maxStepsPerFrame: 10,
    puckDensity: 1,
    linearDamping: 0.42,
    slideFriction: 2.1,
    angularDamping: 1.6,
    restitutionPuck: 0.9,
    restitutionWall: 0.62,
    restitutionDivider: 0.5,
    surfaceFriction: 0.08,
    maxSpeed: 30,
    restSpeed: 0.06,
    bandStiffness: 260,
    bandDamping: 9,
    handMaxForce: 160,
    handFrequency: 14,
    handDamping: 0.9,
  },
  shot: {
    minPull: 0.22,
    maxPull: 2.0,
    minSpeed: 4.5,
    maxSpeed: 23,
    powerCurve: 1.2,
    maxAngleDeg: 62,
  },
};

export function cloneConfig(c: GameConfig): GameConfig {
  return JSON.parse(JSON.stringify(c));
}

/** Merge a partial (e.g. saved) config onto the defaults, ignoring unknown keys. */
export function mergeConfig(base: GameConfig, patch: unknown): GameConfig {
  const out = cloneConfig(base);
  if (!patch || typeof patch !== 'object') return out;
  for (const group of ['board', 'physics', 'shot'] as const) {
    const src = (patch as Record<string, unknown>)[group];
    if (!src || typeof src !== 'object') continue;
    const dst = out[group] as unknown as Record<string, number>;
    for (const [k, v] of Object.entries(src as Record<string, unknown>)) {
      if (k in dst && typeof v === 'number' && Number.isFinite(v)) dst[k] = v;
    }
  }
  return out;
}

export type Side = 'top' | 'bottom';
export type PuckColour = 'white' | 'black' | 'red';
export type RuleSet = 'race' | 'classic';
export type MatchLength = 0 | 30 | 60 | 90; // 0 = unlimited
export type Difficulty = 'easy' | 'medium' | 'hard';

export const PALETTE = {
  walnut: '#4B2E20',
  darkWalnut: '#352016',
  oak: '#D7B98E',
  cream: '#F5E8D0',
  white: '#F5F3ED',
  black: '#202020',
  gold: '#C99A45',
};

export type PuckSpeed = 'slow' | 'normal' | 'fast';
export const SPEED_FACTOR: Record<PuckSpeed, number> = { slow: 0.8, normal: 1, fast: 1.2 };

/** The tuned config with shot and top speeds scaled for the chosen puck speed. */
export function withPuckSpeed(c: GameConfig, speed: PuckSpeed): GameConfig {
  const out = cloneConfig(c);
  const f = SPEED_FACTOR[speed] ?? 1;
  out.shot.minSpeed *= f;
  out.shot.maxSpeed *= f;
  out.physics.maxSpeed *= f;
  return out;
}
