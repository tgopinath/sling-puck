import type { PuckColour, RuleSet, Side } from '../config';

export interface PlayerInfo {
  id: 'p1' | 'p2';
  side: Side;
  colour: PuckColour;
  name: string;
  isAI: boolean;
}

export interface PuckState {
  id: number;
  owner: 'p1' | 'p2';
  zone: Side;
}

export interface Standing {
  player: PlayerInfo;
  /** Race rules: own pucks fully in the opponent's half. Classic: pucks cleared from own half. */
  score: number;
  /** Pucks still to move before this player wins. */
  remaining: number;
}

export type Outcome =
  | { kind: 'none' }
  | { kind: 'win'; winner: PlayerInfo; reason: 'cleared' | 'time' }
  | { kind: 'draw' };

/**
 * Pure scoring rules.
 *
 * race    — each player owns five pucks of their colour and wins by getting
 *           all five fully into the opponent's half (the spec's rule).
 * classic — the traditional table rule: any puck on your side is yours to
 *           shoot; you win when your side is empty.
 */
export class ScoreManager {
  constructor(public rules: RuleSet, public pucksPerPlayer: number) {}

  standing(player: PlayerInfo, pucks: PuckState[]): Standing {
    if (this.rules === 'race') {
      const mine = pucks.filter((p) => p.owner === player.id);
      const score = mine.filter((p) => p.zone !== player.side).length;
      return { player, score, remaining: mine.length - score };
    }
    const onMySide = pucks.filter((p) => p.zone === player.side).length;
    return { player, score: pucks.length - onMySide, remaining: onMySide };
  }

  /** Called every frame; immediate win as soon as a player has no pucks left to move. */
  checkCleared(players: PlayerInfo[], pucks: PuckState[]): Outcome {
    const done = players.filter((p) => this.standing(p, pucks).remaining === 0);
    if (done.length === 1) return { kind: 'win', winner: done[0], reason: 'cleared' };
    if (done.length > 1) return { kind: 'draw' };
    return { kind: 'none' };
  }

  /** Called when a timed match ends: fewest pucks left to move wins, equal = draw. */
  decideOnTime(players: PlayerInfo[], pucks: PuckState[]): Outcome {
    const [a, b] = players.map((p) => this.standing(p, pucks));
    if (a.remaining === b.remaining) return { kind: 'draw' };
    return { kind: 'win', winner: a.remaining < b.remaining ? a.player : b.player, reason: 'time' };
  }

  /** May this player pick up this puck? */
  canControl(player: PlayerInfo, puck: PuckState): boolean {
    if (puck.zone !== player.side) return false;
    return this.rules === 'classic' || puck.owner === player.id;
  }
}
