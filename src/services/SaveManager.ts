/** Thin, failure-proof wrapper around localStorage (private mode / blocked storage just means no saving). */
export class SaveManager {
  constructor(private prefix = 'slingpuck.') {}

  load<T>(key: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(this.prefix + key);
      return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
      return fallback;
    }
  }

  save(key: string, value: unknown) {
    try {
      localStorage.setItem(this.prefix + key, JSON.stringify(value));
    } catch {
      /* storage unavailable */
    }
  }

  remove(key: string) {
    try {
      localStorage.removeItem(this.prefix + key);
    } catch {
      /* ignore */
    }
  }
}

export interface Stats {
  played: number;
  wins: Record<'easy' | 'medium' | 'hard' | 'local', number>;
  losses: Record<'easy' | 'medium' | 'hard', number>;
  draws: number;
  fastestWin: number | null; // seconds
  bestTimes?: Partial<Record<'easy' | 'medium' | 'hard', number>>; // fastest win per AI level
  cups?: number; // best-of-3/5 cups won (vs AI or local)
}

export const EMPTY_STATS: Stats = {
  played: 0,
  wins: { easy: 0, medium: 0, hard: 0, local: 0 },
  losses: { easy: 0, medium: 0, hard: 0 },
  draws: 0,
  fastestWin: null,
};
