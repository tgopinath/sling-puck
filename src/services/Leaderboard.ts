/**
 * Global leaderboards on the shared Baniantree boards (games.baniantreee.com).
 * Scores go through the Baniantree SDK: inside the games site they post to the
 * player's Baniantree account, on Sling Puck's own site / app as a guest from this
 * browser. Without the SDK or a connection nothing breaks: the Leaderboards screen
 * shows this device's bests and a friendly note.
 *
 * Only scores set on the standard table count (normal puck speed, wooden board,
 * default physics tuning; for fastest wins also Colour race, unlimited time and
 * no power-ups), so everyone on a board played the same game.
 */
import { DEFAULT_CONFIG, type Difficulty, type GameConfig } from '../config';
import type { Settings } from './SettingsManager';
import type { Stats } from './SaveManager';
import { totalStars, type MiniBests } from '../minigames/bests';

export type Period = 'all' | 'week' | 'day';
export type BoardId =
  | 'sling-fastest-easy' | 'sling-fastest-medium' | 'sling-fastest-hard'
  | 'sling-targets' | 'sling-carrom' | 'sling-survival' | 'sling-tricks';

export interface BoardInfo { id: BoardId; label: string; sub: string; unit: 'ms' | 'points' | 'waves' | 'stars'; periods: Period[] }

/** Same ids, units and periods as boards.json in the games site. */
export const BOARDS: BoardInfo[] = [
  { id: 'sling-fastest-easy', label: 'Fastest · Easy', sub: 'Quickest win against the Easy AI', unit: 'ms', periods: ['day', 'week', 'all'] },
  { id: 'sling-fastest-medium', label: 'Fastest · Medium', sub: 'Quickest win against the Medium AI', unit: 'ms', periods: ['day', 'week', 'all'] },
  { id: 'sling-fastest-hard', label: 'Fastest · Hard', sub: 'Quickest win against the Hard AI', unit: 'ms', periods: ['day', 'week', 'all'] },
  { id: 'sling-targets', label: 'Target practice', sub: 'Best 45-second score', unit: 'points', periods: ['day', 'week', 'all'] },
  { id: 'sling-carrom', label: 'Pocket shot', sub: 'Best carrom score', unit: 'points', periods: ['day', 'week', 'all'] },
  { id: 'sling-survival', label: 'Survival', sub: 'Most waves survived', unit: 'waves', periods: ['day', 'week', 'all'] },
  { id: 'sling-tricks', label: 'Trick shots', sub: 'Stars across all 24 levels', unit: 'stars', periods: ['all'] },
];

export const fastestBoard = (d: Difficulty): BoardId => `sling-fastest-${d}`;

/** Standard table: the same puck speed, board and physics for everyone. */
export function standardTable(s: Pick<Settings, 'puckSpeed' | 'arena'>, config: GameConfig): boolean {
  return s.puckSpeed === 'normal' && s.arena === 'wood' && JSON.stringify(config) === JSON.stringify(DEFAULT_CONFIG);
}

/** Fastest-win boards also need the classic match: Colour race, no clock, no power-ups. */
export function standardMatch(s: Pick<Settings, 'puckSpeed' | 'arena' | 'rules' | 'matchLength' | 'powerUps'>, config: GameConfig): boolean {
  return standardTable(s, config) && s.rules === 'race' && s.matchLength === 0 && !s.powerUps;
}

export function formatValue(b: Pick<BoardInfo, 'unit'>, v: number): string {
  if (b.unit === 'ms') {
    const s = v / 1000;
    if (s < 60) return `${s.toFixed(1)} s`;
    return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  }
  return `${v.toLocaleString('en-GB')} ${v === 1 ? b.unit.replace(/s$/, '') : b.unit}`;
}

/** All-time bests this device already knows (from before leaderboards, or offline). */
export function deviceBests(stats: Stats, bests: MiniBests): Partial<Record<BoardId, number>> {
  const out: Partial<Record<BoardId, number>> = {};
  for (const d of ['easy', 'medium', 'hard'] as const) {
    const t = stats.bestTimes?.[d];
    if (t && t > 0) out[fastestBoard(d)] = Math.round(t * 1000);
  }
  if (bests.targets > 0) out['sling-targets'] = bests.targets;
  if (bests.carrom > 0) out['sling-carrom'] = bests.carrom;
  if (bests.survival > 0) out['sling-survival'] = bests.survival;
  const stars = totalStars(bests);
  if (stars > 0) out['sling-tricks'] = stars;
  return out;
}

/* ---------- SDK ---------- */

export interface Entry { rank: number; uid: string; name: string; photo: string | null; value: number; mine: boolean }
export interface Top { online: boolean; period: Period; entries: Entry[]; me: { rank: number; value: number } | null; local: number | null }

interface LeaderboardSDK {
  ready(): Promise<{ embedded: boolean; player?: { name?: string | null; guest?: boolean } | null }>;
  submitScore?(board: string, value: number, opts?: { periods?: Period[] }): Promise<unknown>;
  topScores?(board: string, opts?: { period?: Period; limit?: number }): Promise<Top>;
  localBest?(board: string, opts?: { period?: Period }): number | null;
}
const sdk = () => (window as unknown as { Baniantree?: LeaderboardSDK }).Baniantree;

/** Post a score; never throws. periods: ['all'] for a best set earlier. */
export function postScore(board: BoardId, value: number, periods?: Period[]) {
  try {
    if (value > 0) sdk()?.submitScore?.(board, Math.round(value), periods ? { periods } : undefined)?.catch(() => {});
  } catch { /* optional */ }
}

export async function account() {
  try { return (await sdk()?.ready()) ?? null; } catch { return null; }
}

/** Top scores, or null when the SDK (new enough) isn't there. */
export async function topScores(board: BoardId, period: Period): Promise<Top | null> {
  const s = sdk();
  if (!s?.topScores) return null;
  try { return await s.topScores(board, { period, limit: 50 }); } catch { return null; }
}

export function sdkLocalBest(board: BoardId, period: Period): number | null {
  try { return sdk()?.localBest?.(board, { period }) ?? null; } catch { return null; }
}

/** Once the SDK is there: post the bests this device already had (all-time only). */
export function whenSdk(run: () => void) {
  try {
    if (sdk()) run();
    else document.getElementById('btsdk')?.addEventListener('load', run);
  } catch { /* optional */ }
}
