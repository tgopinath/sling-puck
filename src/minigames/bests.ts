import type { MiniId } from './MiniGame';

/** Personal bests for the mini-games, saved on this device (also posted to the global leaderboards, see services/Leaderboard.ts). */
export interface MiniBests {
  targets: number;
  carrom: number;
  survival: number;
  /** stars (1–3) per trick-shot level id */
  tricks: Record<string, number>;
}

export const EMPTY_BESTS: MiniBests = { targets: 0, carrom: 0, survival: 0, tricks: {} };

export function normalizeBests(raw: unknown): MiniBests {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<MiniBests>;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  const tricks: Record<string, number> = {};
  if (r.tricks && typeof r.tricks === 'object') for (const [k, v] of Object.entries(r.tricks)) { const s = Math.min(3, num(v)); if (s) tricks[k] = s; }
  return { targets: num(r.targets), carrom: num(r.carrom), survival: num(r.survival), tricks };
}

/** Keep the higher score; says whether it is a new best. */
export function recordScore(b: MiniBests, id: Exclude<MiniId, 'tricks'>, score: number): { bests: MiniBests; isNew: boolean } {
  const isNew = score > b[id];
  return { bests: isNew ? { ...b, [id]: Math.floor(score) } : b, isNew };
}

export function recordTrick(b: MiniBests, levelId: number, stars: number): { bests: MiniBests; isNew: boolean } {
  const prev = b.tricks[levelId] ?? 0;
  const s = Math.max(0, Math.min(3, Math.floor(stars)));
  if (s <= prev) return { bests: b, isNew: false };
  return { bests: { ...b, tricks: { ...b.tricks, [levelId]: s } }, isNew: true };
}

export const totalStars = (b: MiniBests) => Object.values(b.tricks).reduce((a, s) => a + s, 0);

/** Level 1 is always open; each solved level opens the next one. */
export const isUnlocked = (b: MiniBests, levelId: number) => levelId === 1 || (b.tricks[levelId - 1] ?? 0) > 0;
