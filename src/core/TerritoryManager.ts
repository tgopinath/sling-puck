import type { Side } from '../config';
import type { BoardGeometry } from './geometry';

/**
 * Tracks which territory each puck belongs to.
 *
 * A puck only changes territory once its WHOLE body has crossed the divider.
 * While any part of it overlaps the divider band it keeps its previous
 * territory — so a puck that pokes into the slot and bounces back never
 * counts as transferred.
 */
export type Placement = 'top' | 'bottom' | 'crossing';

export function classify(g: BoardGeometry, y: number): Placement {
  if (y - g.r > g.dividerHalf) return 'bottom';
  if (y + g.r < -g.dividerHalf) return 'top';
  return 'crossing';
}

export interface TerritoryChange {
  id: number;
  from: Side;
  to: Side;
}

export class TerritoryManager {
  private zones = new Map<number, Side>();
  private placements = new Map<number, Placement>();

  constructor(private g: BoardGeometry) {}

  setGeometry(g: BoardGeometry) {
    this.g = g;
  }

  reset() {
    this.zones.clear();
    this.placements.clear();
  }

  register(id: number, y: number) {
    const p = classify(this.g, y);
    this.placements.set(id, p);
    this.zones.set(id, p === 'crossing' ? (y >= 0 ? 'bottom' : 'top') : p);
  }

  /** Update one puck; returns a change record when it fully entered the other half. */
  update(id: number, y: number): TerritoryChange | null {
    const p = classify(this.g, y);
    this.placements.set(id, p);
    if (p === 'crossing') return null;
    const prev = this.zones.get(id);
    if (prev === undefined) {
      this.zones.set(id, p);
      return null;
    }
    if (prev !== p) {
      this.zones.set(id, p);
      return { id, from: prev, to: p };
    }
    return null;
  }

  zoneOf(id: number): Side {
    const z = this.zones.get(id);
    if (!z) throw new Error(`Unknown puck ${id}`);
    return z;
  }

  placementOf(id: number): Placement {
    return this.placements.get(id) ?? 'crossing';
  }

  countIn(side: Side, ids?: Iterable<number>): number {
    let n = 0;
    const list = ids ? [...ids] : [...this.zones.keys()];
    for (const id of list) if (this.zones.get(id) === side) n++;
    return n;
  }
}
