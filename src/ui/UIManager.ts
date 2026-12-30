import type { AudioManager } from '../audio/AudioManager';
import type { Difficulty, GameConfig, MatchLength, PuckSpeed, RuleSet } from '../config';
import type { SeriesLength } from '../core/Series';
import type { HudData, Mode } from '../core/GameManager';
import type { Outcome, PlayerInfo } from '../core/ScoreManager';
import type { Renderer } from '../render/Renderer';
import type { Stats } from '../services/SaveManager';
import type { SettingsManager } from '../services/SettingsManager';
import type { MiniHud, MiniId, MiniResult } from '../minigames/MiniGame';
import { isUnlocked, totalStars, type MiniBests } from '../minigames/bests';
import { TRICK_LEVELS } from '../minigames/trickLevels';

type ScreenId = 'splash' | 'menu' | 'setup' | 'howto' | 'settings' | 'tuning' | 'minis' | 'levels' | 'ranks' | 'game';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

interface TuneSpec {
  group: keyof GameConfig;
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  note?: string;
}

const TUNING: TuneSpec[] = [
  { group: 'shot', key: 'maxSpeed', label: 'Max launch speed', min: 10, max: 32, step: 0.5, note: 'Speed at a full stretch' },
  { group: 'shot', key: 'minSpeed', label: 'Min launch speed', min: 1, max: 10, step: 0.25 },
  { group: 'shot', key: 'maxPull', label: 'Max band stretch', min: 1, max: 2.4, step: 0.05 },
  { group: 'shot', key: 'minPull', label: 'Min pull to fire', min: 0.05, max: 0.6, step: 0.01 },
  { group: 'shot', key: 'powerCurve', label: 'Power curve', min: 0.6, max: 2, step: 0.05, note: 'Above 1 = finer soft shots' },
  { group: 'shot', key: 'maxAngleDeg', label: 'Max shot angle (°)', min: 20, max: 80, step: 1 },
  { group: 'physics', key: 'slideFriction', label: 'Table friction', min: 0, max: 6, step: 0.1, note: 'Constant slow-down, units/s²' },
  { group: 'physics', key: 'linearDamping', label: 'Air / felt drag', min: 0, max: 2, step: 0.02 },
  { group: 'physics', key: 'restitutionPuck', label: 'Puck bounce', min: 0.2, max: 1, step: 0.01 },
  { group: 'physics', key: 'restitutionWall', label: 'Wall bounce', min: 0.1, max: 1, step: 0.01 },
  { group: 'physics', key: 'restitutionDivider', label: 'Divider bounce', min: 0.1, max: 1, step: 0.01 },
  { group: 'physics', key: 'bandStiffness', label: 'Band stiffness', min: 60, max: 600, step: 10, note: 'How hard the band throws back pucks that hit it' },
  { group: 'physics', key: 'bandDamping', label: 'Band damping', min: 0, max: 30, step: 0.5 },
  { group: 'physics', key: 'maxSpeed', label: 'Speed cap', min: 15, max: 45, step: 0.5 },
  { group: 'physics', key: 'handMaxForce', label: 'Finger grip strength', min: 40, max: 400, step: 5 },
  { group: 'physics', key: 'angularDamping', label: 'Spin damping', min: 0, max: 6, step: 0.1 },
  { group: 'board', key: 'slotWidth', label: 'Slot width', min: 1.15, max: 2.6, step: 0.01, note: 'Puck diameter is 1.04' },
];

/** All DOM UI: screens, HUD, dialogs and the settings / tuning panels. */
export class UIManager {
  current: ScreenId = 'splash';
  private history: ScreenId[] = [];
  private setupMode: Mode = 'ai';
  private lastHud = '';
  private lastScores = new Map<string, number>();

  onStart: ((mode: Mode, difficulty: Difficulty) => void) | null = null;
  onPause: (() => void) | null = null;
  onResume: (() => void) | null = null;
  onRestart: (() => void) | null = null;
  onQuit: (() => void) | null = null;
  onTuningChanged: (() => void) | null = null;
  onResetStats: (() => void) | null = null;
  /** result card's main button (defaults to restart) */
  onRematch: (() => void) | null = null;
  onMini: ((id: MiniId) => void) | null = null;
  onTrick: ((levelId: number) => void) | null = null;
  /** the Leaderboards screen was opened */
  onRanks: (() => void) | null = null;
  private bests: MiniBests | null = null;

  constructor(private settings: SettingsManager, private audio: AudioManager, private renderer: Renderer) {
    this.bind();
    this.syncSettings();
    this.buildTuning();
  }

  // ───────── navigation ─────────
  show(id: ScreenId, push = true) {
    if (push && this.current !== id) this.history.push(this.current);
    this.current = id;
    for (const s of ['splash', 'menu', 'setup', 'howto', 'settings', 'tuning', 'minis', 'levels', 'ranks'] as const) {
      $(`screen-${s}`).hidden = s !== id;
    }
    $('hud').hidden = id !== 'game';
    if (id === 'game') this.layoutHud();
    if (id === 'ranks') this.onRanks?.();
  }

  back(): boolean {
    if (!$('dlg-over').hidden) return true;
    if (!$('dlg-pause').hidden) {
      this.click();
      this.onResume?.();
      this.hidePause();
      return true;
    }
    if (this.current === 'game') {
      this.onPause?.();
      this.showPause();
      return true;
    }
    if (this.current === 'menu' || this.current === 'splash') return false;
    const prev = this.history.pop() ?? 'menu';
    this.show(prev === 'game' || prev === 'splash' ? 'menu' : prev, false);
    return true;
  }

  click() {
    this.audio.unlock();
    this.audio.click();
  }

  private bind() {
    document.querySelectorAll<HTMLElement>('[data-go]').forEach((el) =>
      el.addEventListener('click', () => {
        this.click();
        const go = el.dataset.go!;
        if (go === 'setup-ai' || go === 'setup-local') this.openSetup(go === 'setup-ai' ? 'ai' : 'local');
        else this.show(go as ScreenId);
      }),
    );
    document.querySelectorAll<HTMLElement>('[data-back]').forEach((el) =>
      el.addEventListener('click', () => {
        this.click();
        this.back();
      }),
    );
    $('mini-list').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-mini]');
      if (!b) return;
      this.click();
      const id = b.dataset.mini as MiniId;
      if (id === 'tricks') this.show('levels');
      else this.onMini?.(id);
    });
    $('level-grid').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-level]');
      if (!b || b.disabled) return;
      this.click();
      this.onTrick?.(Number(b.dataset.level));
    });
    $('btn-sound').addEventListener('click', () => {
      const on = !(this.settings.settings.sfx || this.settings.settings.music);
      this.settings.set('sfx', on);
      this.settings.set('music', on);
      this.syncSettings();
      this.click();
    });
    $('chips-length').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-len]');
      if (!b) return;
      this.click();
      this.settings.set('matchLength', Number(b.dataset.len) as MatchLength);
      this.syncSettings();
    });
    $('chips-series').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-series]');
      if (!b) return;
      this.click();
      this.settings.set('series', Number(b.dataset.series) as SeriesLength);
      this.syncSettings();
    });
    $('chips-speed').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-speed]');
      if (!b) return;
      this.click();
      this.settings.set('puckSpeed', b.dataset.speed as PuckSpeed);
      this.syncSettings();
    });
    $('chips-arena').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-arena]');
      if (!b) return;
      this.click();
      this.settings.set('arena', b.dataset.arena as 'wood' | 'sky');
      this.syncSettings();
    });
    $('chips-power').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-power]');
      if (!b) return;
      this.click();
      this.settings.set('powerUps', b.dataset.power === 'on');
      this.syncSettings();
    });
    $('chips-rules').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-rules]');
      if (!b) return;
      this.click();
      this.settings.set('rules', b.dataset.rules as RuleSet);
      this.syncSettings();
    });
    $('difficulty-list').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-diff]');
      if (!b) return;
      this.click();
      const d = b.dataset.diff as Difficulty;
      this.settings.set('difficulty', d);
      this.onStart?.('ai', d);
    });
    $('btn-start-local').addEventListener('click', () => {
      this.click();
      this.onStart?.('local', this.settings.settings.difficulty);
    });

    const toggle = (id: string, key: 'sfx' | 'music' | 'haptics' | 'aimGuide') =>
      $<HTMLInputElement>(id).addEventListener('change', (e) => {
        this.settings.set(key, (e.target as HTMLInputElement).checked);
        this.syncSettings();
        this.click();
      });
    toggle('set-sfx', 'sfx');
    toggle('set-music', 'music');
    toggle('set-haptics', 'haptics');
    toggle('set-guide', 'aimGuide');
    $<HTMLInputElement>('set-sfx-vol').addEventListener('input', (e) => {
      this.settings.set('sfxVolume', Number((e.target as HTMLInputElement).value));
      this.syncSettings();
    });
    $<HTMLInputElement>('set-sfx-vol').addEventListener('change', () => this.click());
    $<HTMLInputElement>('set-music-vol').addEventListener('input', (e) => {
      this.settings.set('musicVolume', Number((e.target as HTMLInputElement).value));
      this.syncSettings();
    });
    $('btn-reset-stats').addEventListener('click', () => {
      this.click();
      if (confirm('Reset all statistics? This cannot be undone.')) this.onResetStats?.();
    });
    $('btn-reset-tuning').addEventListener('click', () => {
      this.click();
      this.settings.resetTuning();
      this.buildTuning();
      this.onTuningChanged?.();
    });

    $('btn-pause').addEventListener('click', () => {
      this.click();
      this.onPause?.();
      this.showPause();
    });
    $('btn-resume').addEventListener('click', () => {
      this.click();
      this.hidePause();
      this.onResume?.();
    });
    $('btn-restart').addEventListener('click', () => {
      this.click();
      this.hidePause();
      this.onRestart?.();
    });
    $('btn-menu').addEventListener('click', () => {
      this.click();
      this.hidePause();
      this.onQuit?.();
    });
    $('btn-rematch').addEventListener('click', () => {
      this.click();
      $('dlg-over').hidden = true;
      (this.onRematch ?? this.onRestart)?.();
    });
    $('btn-over-menu').addEventListener('click', () => {
      this.click();
      $('dlg-over').hidden = true;
      this.onQuit?.();
    });
  }

  openSetup(mode: Mode) {
    this.setupMode = mode;
    $('setup-title').textContent = mode === 'ai' ? 'Play vs AI' : 'Local 2 Players';
    $('difficulty-list').hidden = mode !== 'ai';
    $('local-start').hidden = mode !== 'local';
    this.syncSettings();
    this.show('setup');
  }

  syncSettings() {
    const s = this.settings.settings;
    $<HTMLInputElement>('set-sfx').checked = s.sfx;
    $<HTMLInputElement>('set-music').checked = s.music;
    $<HTMLInputElement>('set-haptics').checked = s.haptics;
    $<HTMLInputElement>('set-guide').checked = s.aimGuide;
    $<HTMLInputElement>('set-sfx-vol').value = String(s.sfxVolume);
    $<HTMLInputElement>('set-music-vol').value = String(s.musicVolume);
    const soundBtn = $('btn-sound');
    const any = s.sfx || s.music;
    soundBtn.classList.toggle('off', !any);
    soundBtn.setAttribute('aria-label', any ? 'Sound on' : 'Sound off');
    document.querySelectorAll<HTMLElement>('#chips-length [data-len]').forEach((b) => b.classList.toggle('on', Number(b.dataset.len) === s.matchLength));
    document.querySelectorAll<HTMLElement>('#chips-series [data-series]').forEach((b) => b.classList.toggle('on', Number(b.dataset.series) === s.series));
    document.querySelectorAll<HTMLElement>('#chips-speed [data-speed]').forEach((b) => b.classList.toggle('on', b.dataset.speed === s.puckSpeed));
    document.querySelectorAll<HTMLElement>('#chips-arena [data-arena]').forEach((b) => b.classList.toggle('on', b.dataset.arena === s.arena));
    document.querySelectorAll<HTMLElement>('#chips-power [data-power]').forEach((b) => b.classList.toggle('on', (b.dataset.power === 'on') === s.powerUps));
    document.querySelectorAll<HTMLElement>('#chips-rules [data-rules]').forEach((b) => b.classList.toggle('on', b.dataset.rules === s.rules));
    $('rules-hint').textContent =
      s.rules === 'race'
        ? 'You can only shoot your own colour. Get all five of yours into the other half.'
        : 'Shoot any puck on your side, either colour. First to empty their side wins.';
    document.querySelectorAll<HTMLElement>('[data-diff]').forEach((b) => b.classList.toggle('last', b.dataset.diff === s.difficulty && this.setupMode === 'ai'));
    this.audio.sfxOn = s.sfx;
    this.audio.musicOn = s.music;
    this.audio.sfxVolume = s.sfxVolume;
    this.audio.musicVolume = s.musicVolume;
    this.audio.applyVolumes();
  }

  private buildTuning() {
    const list = $('tuning-list');
    list.innerHTML = '';
    const intro = document.createElement('p');
    intro.className = 'hint';
    intro.textContent = 'Live physics values, saved on this device. Changes apply to the next match (and the AI uses them too).';
    list.append(intro);
    const groups: Record<string, string> = { shot: 'Shooting', physics: 'Physics', board: 'Board' };
    for (const g of Object.keys(groups) as (keyof GameConfig)[]) {
      const box = document.createElement('div');
      box.className = 'tune-group';
      box.innerHTML = `<h3>${groups[g]}</h3>`;
      for (const spec of TUNING.filter((t) => t.group === g)) {
        const val = (this.settings.config[g] as unknown as Record<string, number>)[spec.key];
        const row = document.createElement('div');
        row.className = 'tune-row';
        const id = `tune-${g}-${spec.key}`;
        row.innerHTML = `<label for="${id}">${spec.label}</label><output>${fmt(val)}</output><input id="${id}" type="range" min="${spec.min}" max="${spec.max}" step="${spec.step}" value="${val}">${spec.note ? `<small>${spec.note}</small>` : ''}`;
        const input = row.querySelector('input')!;
        const out = row.querySelector('output')!;
        input.addEventListener('input', () => {
          const v = Number(input.value);
          out.textContent = fmt(v);
          this.settings.setTuning(g, spec.key, v);
          this.onTuningChanged?.();
        });
        box.append(row);
      }
      list.append(box);
    }
  }

  setLoading(p: number, text?: string) {
    $('loader-bar').style.width = `${Math.round(p * 100)}%`;
    if (text) $('loader-text').textContent = text;
  }

  setStats(stats: Stats) {
    const wins = stats.wins.easy + stats.wins.medium + stats.wins.hard;
    const parts: string[] = [];
    if (stats.played) parts.push(`${stats.played} played`);
    if (wins) parts.push(`${wins} AI win${wins === 1 ? '' : 's'}${stats.wins.hard ? ` (${stats.wins.hard} on Hard)` : ''}`);
    if (stats.fastestWin) parts.push(`best ${clock(stats.fastestWin)}`);
    if (stats.bestTimes?.hard) parts.push(`Hard best ${clock(stats.bestTimes.hard)}`);
    if (stats.cups) parts.push(`${stats.cups} cup${stats.cups === 1 ? '' : 's'}`);
    $('stats-line').textContent = parts.join(' · ');
  }

  /** Bests on the mini-game cards and the trick-shot level grid. */
  setMiniBests(b: MiniBests) {
    this.bests = b;
    const set = (id: string, text: string) => { const el = document.querySelector(`[data-best="${id}"]`); if (el) el.textContent = text; };
    set('targets', b.targets ? `Best ${b.targets}` : '');
    set('carrom', b.carrom ? `Best ${b.carrom}` : '');
    set('survival', b.survival ? `Best wave ${b.survival}` : '');
    const stars = totalStars(b);
    const solved = Object.keys(b.tricks).length;
    set('tricks', stars ? `${stars} ★` : '');
    $('levels-line').textContent = `${solved} of ${TRICK_LEVELS.length} solved · ${stars} of ${TRICK_LEVELS.length * 3} stars. Solve a level to open the next.`;
    const grid = $('level-grid');
    grid.innerHTML = '';
    let nextMarked = false;
    for (const lv of TRICK_LEVELS) {
      const st = b.tricks[lv.id] ?? 0;
      const open = isUnlocked(b, lv.id);
      const btn = document.createElement('button');
      btn.className = 'level';
      btn.dataset.level = String(lv.id);
      btn.disabled = !open;
      if (open && !st && !nextMarked) { btn.classList.add('next'); nextMarked = true; }
      btn.setAttribute('aria-label', `Level ${lv.id}, ${lv.name}${open ? (st ? `, ${st} of 3 stars` : ', not solved yet') : ', locked'}`);
      btn.innerHTML = `<b>${lv.id}</b><span aria-hidden="true">${open ? '★'.repeat(st) + '☆'.repeat(3 - st) : '🔒'}</span>`;
      grid.append(btn);
    }
  }

  get miniBests() { return this.bests; }

  /** HUD for a solo mini-game: the player's panel at the bottom, the goal on the top panel. */
  setupMiniHud() {
    this.lastHud = '';
    const top = $('panel-top');
    top.classList.remove('flip');
    top.classList.add('info');
    top.innerHTML = `<div class="who"><span class="name" data-info></span><span class="sub" data-info-sub></span></div>`;
    const bottom = $('panel-bottom');
    bottom.classList.remove('info');
    bottom.innerHTML = `<span class="mini-puck white"></span><div class="who"><span class="name">You</span><span class="sub" data-sub></span></div><span class="count" data-count>0</span>`;
  }

  updateMiniHud(h: MiniHud) {
    const key = `${h.score}|${h.sub}|${h.info}|${h.infoSub}|${h.clock === null ? '-' : Math.ceil(h.clock)}`;
    if (key === this.lastHud) return;
    this.lastHud = key;
    const top = $('panel-top');
    const info = top.querySelector('[data-info]');
    if (!info) return;
    info.textContent = h.info;
    top.querySelector('[data-info-sub]')!.textContent = h.infoSub;
    const bottom = $('panel-bottom');
    const count = bottom.querySelector('[data-count]')!;
    if (count.textContent !== h.score && count.textContent !== '0') {
      bottom.classList.add('bump');
      setTimeout(() => bottom.classList.remove('bump'), 450);
    }
    count.textContent = h.score;
    bottom.querySelector('[data-sub]')!.textContent = h.sub;
    const c = $('clock');
    c.hidden = h.clock === null;
    if (h.clock !== null) {
      c.textContent = clock(h.clock);
      c.classList.toggle('urgent', h.clock <= 5.5 && h.clock > 0);
    }
  }

  /** Rename a panel (survival shows the wave on the AI's panel). */
  labelPanel(side: 'top' | 'bottom', text: string) {
    const n = $(side === 'top' ? 'panel-top' : 'panel-bottom').querySelector('.name');
    if (n) n.textContent = text;
  }

  /** Result card for mini-games and survival runs. */
  showMiniOver(r: MiniResult, button: string, extra: string | null = null) {
    $('trophy').classList.toggle('draw', !r.win);
    $('over-title').textContent = r.title;
    $('over-sub').textContent = r.sub;
    $('over-time-label').textContent = r.stats[0][0];
    $('over-time').textContent = r.stats[0][1];
    $('over-score-label').textContent = r.stats[1][0];
    $('over-score').textContent = r.stats[1][1];
    const ser = $('over-series');
    ser.hidden = !extra;
    ser.textContent = extra ?? '';
    $('btn-rematch').textContent = button;
    $('dlg-over').querySelector<HTMLElement>('.dialog')!.style.transform = '';
    if (r.win) { this.confetti(); this.audio.victory(); } else this.audio.draw();
    $('dlg-over').hidden = false;
  }

  // ───────── HUD ─────────
  /** Place panels above/below the board and the pause/clock on the divider ends. */
  layoutHud() {
    const R = this.renderer.boardRect;
    const top = $('panel-top');
    const bottom = $('panel-bottom');
    const gapTop = R.y;
    const gapBottom = window.innerHeight - (R.y + R.h);
    top.style.top = `${Math.max(gapTop / 2 - 30, 4)}px`;
    top.style.bottom = '';
    bottom.style.top = `${R.y + R.h + Math.max(gapBottom / 2 - 30, 4)}px`;
    const pause = $('btn-pause');
    const clockEl = $('clock');
    const cy = this.renderer.cy;
    pause.style.left = `${R.x + 6}px`;
    pause.style.top = `${cy - 22}px`;
    clockEl.style.right = `${window.innerWidth - (R.x + R.w) + 6}px`;
    clockEl.style.top = `${cy - 17}px`;
  }

  setupHud(players: PlayerInfo[], mode: Mode) {
    this.lastHud = '';
    $('panel-top').classList.remove('info');
    $('clock').hidden = false;
    this.lastScores.clear();
    for (const p of players) {
      const el = $(p.side === 'top' ? 'panel-top' : 'panel-bottom');
      el.classList.toggle('flip', p.side === 'top' && mode === 'local');
      el.innerHTML = `<span class="mini-puck ${p.colour}"></span><div class="who"><span class="name">${p.name}</span><span class="sub" data-sub></span></div><div class="pips" data-pips></div><span class="count" data-count>0</span>`;
    }
  }

  updateHud(h: HudData) {
    const key = h.standings.map((s) => `${s.player.id}:${s.score}:${s.remaining}`).join('|') + '|' + Math.ceil(h.clock);
    if (key === this.lastHud) return;
    this.lastHud = key;
    for (const s of h.standings) {
      const el = $(s.player.side === 'top' ? 'panel-top' : 'panel-bottom');
      const total = s.score + s.remaining;
      const pips = el.querySelector('[data-pips]');
      if (!pips) {
        this.lastHud = '';
        continue;
      }
      if (pips.childElementCount !== total) pips.innerHTML = Array.from({ length: total }, () => '<i class="pip"></i>').join('');
      pips.querySelectorAll('.pip').forEach((pip, i) => pip.classList.toggle('done', i < s.score));
      el.querySelector('[data-count]')!.textContent = `${s.score}/${total}`;
      el.querySelector('[data-sub]')!.textContent = s.remaining === 0 ? 'All clear!' : `${s.remaining} left on ${s.player.isAI ? 'its' : 'your'} side`;
      const prev = this.lastScores.get(s.player.id);
      if (prev !== undefined && s.score > prev) {
        el.classList.add('bump');
        setTimeout(() => el.classList.remove('bump'), 450);
      }
      this.lastScores.set(s.player.id, s.score);
    }
    const c = $('clock');
    c.textContent = clock(h.timed ? h.clock : Math.floor(h.clock));
    c.classList.toggle('urgent', h.timed && h.clock <= 5.5 && h.clock > 0);
  }

  countdown(n: number) {
    const el = $('countdown');
    el.hidden = false;
    el.classList.toggle('go', n === 0);
    el.textContent = n > 0 ? String(n) : 'Go!';
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
    if (n === 0) setTimeout(() => (el.hidden = true), 650);
  }

  showPause() {
    $('dlg-pause').hidden = false;
  }

  hidePause() {
    $('dlg-pause').hidden = true;
  }

  pauseOpen() {
    return !$('dlg-pause').hidden;
  }

  showOver(o: Outcome, duration: number, players: PlayerInfo[], scores: Record<string, number>, mode: Mode) {
    const title = $('over-title');
    const sub = $('over-sub');
    const trophy = $('trophy');
    trophy.classList.toggle('draw', o.kind !== 'win');
    const [a, b] = players;
    $('over-time-label').textContent = 'Duration';
    $('over-score-label').textContent = 'Score';
    $('over-score').textContent = `${scores[a.id]} – ${scores[b.id]}`;
    $('over-time').textContent = clock(duration);
    if (o.kind === 'win') {
      const w = o.winner;
      if (mode === 'ai') {
        title.textContent = w.isAI ? 'AI wins' : 'You win!';
        sub.textContent = w.isAI ? (o.reason === 'time' ? 'It moved more pucks before time ran out.' : 'It cleared its side first. Rematch?') : o.reason === 'time' ? 'More pucks over when time ran out.' : 'You cleared your side first.';
      } else {
        title.textContent = `${w.name} wins!`;
        sub.textContent = `${w.colour === 'white' ? 'White' : 'Black'} pucks · ${o.reason === 'time' ? 'ahead when time ran out' : 'side cleared'}`;
      }
      // flip the card for the top player in local play so the winner can read it
      $('dlg-over').querySelector<HTMLElement>('.dialog')!.style.transform = mode === 'local' && w.side === 'top' ? 'rotate(180deg)' : '';
      if (!(mode === 'ai' && w.isAI)) this.confetti();
      if (mode === 'ai' && w.isAI) this.audio.draw();
      else this.audio.victory();
    } else {
      title.textContent = "It's a draw";
      sub.textContent = 'Level on pucks when the clock ran out.';
      $('dlg-over').querySelector<HTMLElement>('.dialog')!.style.transform = '';
      this.audio.draw();
    }
    $('dlg-over').hidden = false;
  }

  /** Running cup score under the result, and the right label on the rematch button. */
  showSeries(text: string | null, next: 'next' | 'new' | 'rematch') {
    const el = $('over-series');
    el.hidden = !text;
    el.textContent = text ?? '';
    $('btn-rematch').textContent = next === 'next' ? 'Next game' : next === 'new' ? 'New cup' : 'Rematch';
  }

  hideOver() {
    $('dlg-over').hidden = true;
  }

  private confetti() {
    const box = $('confetti');
    box.innerHTML = '';
    const colours = ['#C99A45', '#F5E8D0', '#D7B98E', '#4B2E20', '#f2d595'];
    for (let i = 0; i < 70; i++) {
      const c = document.createElement('i');
      c.style.left = `${Math.random() * 100}%`;
      c.style.background = colours[i % colours.length];
      c.style.animationDuration = `${1.8 + Math.random() * 1.8}s`;
      c.style.animationDelay = `${Math.random() * 0.6}s`;
      c.style.transform = `rotate(${Math.random() * 360}deg)`;
      box.append(c);
    }
    setTimeout(() => (box.innerHTML = ''), 4500);
  }
}

export function clock(sec: number) {
  const s = Math.max(0, Math.ceil(sec - 1e-6));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function fmt(v: number) {
  return Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(2).replace(/0$/, '');
}
