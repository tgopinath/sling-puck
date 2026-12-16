import { describe, expect, it } from 'vitest';
import { newSeries, recordGame, winsNeeded } from '../src/core/Series';
import { DEFAULT_CONFIG, withPuckSpeed } from '../src/config';

describe('cup series', () => {
  it('needs a majority', () => {
    expect(winsNeeded(1)).toBe(1);
    expect(winsNeeded(3)).toBe(2);
    expect(winsNeeded(5)).toBe(3);
  });
  it('keeps a running score, ignores draws and stops at a champion', () => {
    let s = newSeries(3, ['p1', 'p2']);
    s = recordGame(s, 'p1');
    expect(s.champion).toBeNull();
    s = recordGame(s, null);
    expect(s.wins).toEqual({ p1: 1, p2: 0 });
    s = recordGame(s, 'p2');
    s = recordGame(s, 'p1');
    expect(s.champion).toBe('p1');
    expect(s.game).toBe(4);
    expect(recordGame(s, 'p2')).toBe(s);
  });
  it('single game is decided at once', () => {
    expect(recordGame(newSeries(1, ['a', 'b']), 'b').champion).toBe('b');
  });
});

describe('puck speed', () => {
  it('scales shot and top speed without touching the defaults', () => {
    const fast = withPuckSpeed(DEFAULT_CONFIG, 'fast');
    expect(fast.shot.maxSpeed).toBeCloseTo(DEFAULT_CONFIG.shot.maxSpeed * 1.2);
    expect(fast.physics.maxSpeed).toBeCloseTo(DEFAULT_CONFIG.physics.maxSpeed * 1.2);
    expect(withPuckSpeed(DEFAULT_CONFIG, 'normal')).toEqual(DEFAULT_CONFIG);
    expect(DEFAULT_CONFIG.shot.maxSpeed).toBe(23);
  });
});
