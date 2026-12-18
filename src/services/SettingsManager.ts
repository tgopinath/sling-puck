import { DEFAULT_CONFIG, mergeConfig, type Difficulty, type GameConfig, type MatchLength, type PuckSpeed, type RuleSet } from '../config';
import type { SeriesLength } from '../core/Series';
import type { SaveManager } from './SaveManager';

export interface Settings {
  sfx: boolean;
  music: boolean;
  sfxVolume: number;
  musicVolume: number;
  haptics: boolean;
  aimGuide: boolean;
  matchLength: MatchLength;
  rules: RuleSet;
  difficulty: Difficulty;
  puckSpeed: PuckSpeed;
  series: SeriesLength;
  /** optional extras, off/wood by default so the traditional board game stays the default */
  powerUps: boolean;
  arena: 'wood' | 'sky';
}

const DEFAULTS: Settings = {
  sfx: true,
  music: true,
  sfxVolume: 0.8,
  musicVolume: 0.45,
  haptics: true,
  aimGuide: true,
  matchLength: 0,
  rules: 'race',
  difficulty: 'medium',
  puckSpeed: 'normal',
  series: 1,
  powerUps: false,
  arena: 'wood',
};

export class SettingsManager {
  settings: Settings;
  config: GameConfig;
  private listeners: (() => void)[] = [];

  constructor(private save: SaveManager) {
    this.settings = { ...DEFAULTS, ...save.load<Partial<Settings>>('settings', {}) };
    this.config = mergeConfig(DEFAULT_CONFIG, save.load('tuning', null));
  }

  onChange(fn: () => void) {
    this.listeners.push(fn);
  }

  set<K extends keyof Settings>(key: K, value: Settings[K]) {
    this.settings[key] = value;
    this.save.save('settings', this.settings);
    this.listeners.forEach((l) => l());
  }

  setTuning(group: keyof GameConfig, key: string, value: number) {
    (this.config[group] as unknown as Record<string, number>)[key] = value;
    this.save.save('tuning', this.config);
    this.listeners.forEach((l) => l());
  }

  resetTuning() {
    this.config = mergeConfig(DEFAULT_CONFIG, null);
    this.save.remove('tuning');
    this.listeners.forEach((l) => l());
  }
}
