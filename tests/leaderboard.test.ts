import { describe, expect, it } from 'vitest';
import { cloneConfig, DEFAULT_CONFIG, mergeConfig } from '../src/config';
import { BOARDS, deviceBests, fastestBoard, formatValue, standardMatch, standardTable } from '../src/services/Leaderboard';
import { EMPTY_STATS } from '../src/services/SaveManager';
import { EMPTY_BESTS } from '../src/minigames/bests';

const base = { puckSpeed: 'normal', arena: 'wood', rules: 'race', matchLength: 0, powerUps: false } as const;

describe('global leaderboards', () => {
  it('a fresh install is on the standard table (saved tuning merges to the defaults)', () => {
    expect(standardTable(base, mergeConfig(DEFAULT_CONFIG, null))).toBe(true);
    expect(standardMatch(base, mergeConfig(DEFAULT_CONFIG, null))).toBe(true);
  });
  it('custom physics, speed or the sky board keep scores off the boards', () => {
    const tuned = cloneConfig(DEFAULT_CONFIG);
    tuned.shot.maxSpeed += 1;
    expect(standardTable(base, tuned)).toBe(false);
    expect(standardTable({ ...base, puckSpeed: 'fast' }, DEFAULT_CONFIG)).toBe(false);
    expect(standardTable({ ...base, arena: 'sky' }, DEFAULT_CONFIG)).toBe(false);
  });
  it('fastest wins also need Colour race, no clock and no power-ups', () => {
    expect(standardMatch({ ...base, rules: 'classic' }, DEFAULT_CONFIG)).toBe(false);
    expect(standardMatch({ ...base, matchLength: 60 }, DEFAULT_CONFIG)).toBe(false);
    expect(standardMatch({ ...base, powerUps: true }, DEFAULT_CONFIG)).toBe(false);
  });
  it('device bests map onto the boards (seconds become ms, stars are summed)', () => {
    const stats = { ...EMPTY_STATS, bestTimes: { hard: 42.37 } };
    const bests = { ...EMPTY_BESTS, targets: 31, survival: 4, tricks: { 1: 3, 2: 2 } };
    expect(deviceBests(stats, bests)).toEqual({ 'sling-fastest-hard': 42370, 'sling-targets': 31, 'sling-survival': 4, 'sling-tricks': 5 });
    expect(deviceBests(EMPTY_STATS, EMPTY_BESTS)).toEqual({});
  });
  it('board ids and formatting', () => {
    expect(fastestBoard('medium')).toBe('sling-fastest-medium');
    expect(BOARDS.map((b) => b.id)).toContain('sling-carrom');
    expect(formatValue({ unit: 'ms' }, 42370)).toBe('42.4 s');
    expect(formatValue({ unit: 'ms' }, 75000)).toBe('1:15');
    expect(formatValue({ unit: 'waves' }, 1)).toBe('1 wave');
  });
});
