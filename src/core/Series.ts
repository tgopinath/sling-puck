/** A cup: best of 1, 3 or 5 games with a running score. Draws replay the game. */
export type SeriesLength = 1 | 3 | 5;

export interface Series {
  length: SeriesLength;
  wins: Record<string, number>;
  game: number;          // games played, draws included
  champion: string | null;
}

export function newSeries(length: SeriesLength, playerIds: string[]): Series {
  return { length, wins: Object.fromEntries(playerIds.map((id) => [id, 0])), game: 0, champion: null };
}

export const winsNeeded = (length: SeriesLength) => Math.floor(length / 2) + 1;

/** Records one finished game (winner id, or null for a draw). Returns the updated series. */
export function recordGame(s: Series, winner: string | null): Series {
  if (s.champion) return s;
  const wins = { ...s.wins };
  if (winner) wins[winner] = (wins[winner] ?? 0) + 1;
  const champion = winner && wins[winner] >= winsNeeded(s.length) ? winner : null;
  return { ...s, wins, game: s.game + 1, champion };
}
