import type { Difficulty, MatchLength } from '../config';

export interface WaveSpec {
  wave: number;
  difficulty: Difficulty;
  /** seconds for the wave (a timed race; fewer pucks left wins) */
  seconds: number;
  /** pucks you must clear */
  yours: number;
  /** pucks the AI must clear (fewer = it finishes sooner) */
  theirs: number;
}

/**
 * Survival vs AI: back-to-back timed waves, colour-race rules. The AI gets
 * smarter (Easy → Medium → Hard), then the clock shortens, you get more pucks
 * to clear and the AI fewer. Lose a wave and the run ends; the score is the
 * number of waves survived.
 */
export function waveSpec(wave: number): WaveSpec {
  const n = Math.max(1, Math.floor(wave));
  const difficulty: Difficulty = n === 1 ? 'easy' : n === 2 ? 'medium' : 'hard';
  const seconds = Math.max(30, 60 - Math.max(0, n - 3) * 5);
  const yours = Math.min(7, 5 + Math.max(0, n - 3));
  const theirs = Math.max(3, 5 - Math.max(0, n - 5));
  return { wave: n, difficulty, seconds, yours, theirs };
}

/** Did the player survive the wave? A draw counts as holding on. */
export const survived = (outcome: { kind: string; winner?: { isAI: boolean } }) => outcome.kind === 'draw' || (outcome.kind === 'win' && !outcome.winner!.isAI);

export const asMatchLength = (s: number) => s as MatchLength;
