import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/config';
import { makeGeometry } from '../src/core/geometry';
import { ScoreManager, type PlayerInfo, type PuckState } from '../src/core/ScoreManager';
import { TerritoryManager, classify } from '../src/core/TerritoryManager';

const g = makeGeometry(DEFAULT_CONFIG.board);
const top: PlayerInfo = { id: 'p1', side: 'top', colour: 'white', name: 'A', isAI: false };
const bottom: PlayerInfo = { id: 'p2', side: 'bottom', colour: 'black', name: 'B', isAI: false };
const players = [top, bottom];

function pucks(topOver: number, bottomOver: number): PuckState[] {
  const out: PuckState[] = [];
  for (let i = 0; i < 5; i++) out.push({ id: i + 1, owner: 'p1', zone: i < topOver ? 'bottom' : 'top' });
  for (let i = 0; i < 5; i++) out.push({ id: i + 6, owner: 'p2', zone: i < bottomOver ? 'top' : 'bottom' });
  return out;
}

describe('territory classification', () => {
  it('needs the whole puck past the divider', () => {
    const edge = g.dividerHalf + g.r;
    expect(classify(g, edge + 0.001)).toBe('bottom');
    expect(classify(g, edge - 0.001)).toBe('crossing');
    expect(classify(g, 0)).toBe('crossing');
    expect(classify(g, -edge - 0.001)).toBe('top');
  });

  it('keeps the previous territory while crossing and when bouncing back', () => {
    const t = new TerritoryManager(g);
    t.register(1, 3);
    expect(t.zoneOf(1)).toBe('bottom');
    expect(t.update(1, 0.3)).toBeNull(); // poking into the slot
    expect(t.zoneOf(1)).toBe('bottom');
    expect(t.update(1, -0.5)).toBeNull(); // centre past the line, edge still in divider
    expect(t.zoneOf(1)).toBe('bottom');
    expect(t.update(1, 2)).toBeNull(); // bounced back
    expect(t.zoneOf(1)).toBe('bottom');
    const ch = t.update(1, -2);
    expect(ch).toEqual({ id: 1, from: 'bottom', to: 'top' });
    expect(t.zoneOf(1)).toBe('top');
    expect(t.update(1, 3)).toEqual({ id: 1, from: 'top', to: 'bottom' }); // knocked back counts back
  });

  it('tracks each puck independently', () => {
    const t = new TerritoryManager(g);
    t.register(1, 3);
    t.register(2, -3);
    t.update(1, -3);
    expect(t.zoneOf(1)).toBe('top');
    expect(t.zoneOf(2)).toBe('top');
    expect(t.countIn('top')).toBe(2);
    expect(t.countIn('bottom')).toBe(0);
  });
});

describe('race rules (spec)', () => {
  const s = new ScoreManager('race', 5);
  it('scores own pucks in the opponent half', () => {
    const st = s.standing(top, pucks(3, 1));
    expect(st.score).toBe(3);
    expect(st.remaining).toBe(2);
  });
  it('wins immediately on five transferred', () => {
    const o = s.checkCleared(players, pucks(5, 4));
    expect(o).toMatchObject({ kind: 'win', winner: top, reason: 'cleared' });
    expect(s.checkCleared(players, pucks(4, 4)).kind).toBe('none');
  });
  it('decides timed matches by count, with draws', () => {
    expect(s.decideOnTime(players, pucks(2, 3))).toMatchObject({ kind: 'win', winner: bottom, reason: 'time' });
    expect(s.decideOnTime(players, pucks(2, 2)).kind).toBe('draw');
    expect(s.decideOnTime(players, pucks(0, 0)).kind).toBe('draw');
  });
  it('lets a player touch only their own colour on their own side', () => {
    expect(s.canControl(top, { id: 1, owner: 'p1', zone: 'top' })).toBe(true);
    expect(s.canControl(top, { id: 1, owner: 'p1', zone: 'bottom' })).toBe(false);
    expect(s.canControl(top, { id: 6, owner: 'p2', zone: 'top' })).toBe(false);
  });
});

describe('classic rules', () => {
  const s = new ScoreManager('classic', 5);
  it('counts every puck on your side, either colour', () => {
    const ps = pucks(5, 5); // all white in bottom half, all black in top half
    expect(s.standing(top, ps).remaining).toBe(5);
    expect(s.canControl(top, { id: 6, owner: 'p2', zone: 'top' })).toBe(true);
  });
  it('wins by emptying your side', () => {
    const ps = pucks(5, 0); // top side empty (whites over, blacks home)
    expect(s.checkCleared(players, ps)).toMatchObject({ kind: 'win', winner: top });
  });
});
