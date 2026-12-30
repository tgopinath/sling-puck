import '@fontsource/fraunces/600.css';
import '@fontsource/fraunces/700.css';
import '@fontsource/fraunces/600-italic.css';
import '@fontsource/manrope/500.css';
import '@fontsource/manrope/700.css';
import '@fontsource/manrope/800.css';
import './ui/styles.css';

import { AudioManager } from './audio/AudioManager';
import type { Difficulty } from './config';
import { GameManager, type Mode } from './core/GameManager';
import { makeGeometry } from './core/geometry';
import { InputController } from './input/InputController';
import { Renderer } from './render/Renderer';
import { loadTextures } from './render/textures';
import { EMPTY_STATS, SaveManager, type Stats } from './services/SaveManager';
import { SettingsManager } from './services/SettingsManager';
import { UIManager } from './ui/UIManager';
import { native } from './native';
import { aiWins, award, btScore, cloudSave, initCloud } from './services/Baniantree';
import { newSeries, recordGame, winsNeeded, type Series } from './core/Series';
import { withPuckSpeed } from './config';
import type { MiniGame, MiniId } from './minigames/MiniGame';
import { TargetPractice } from './minigames/TargetPractice';
import { PocketShot } from './minigames/PocketShot';
import { TrickShots } from './minigames/TrickShots';
import { TRICK_LEVELS } from './minigames/trickLevels';
import { asMatchLength, survived, waveSpec } from './minigames/survival';
import { normalizeBests, recordScore, recordTrick, totalStars, type MiniBests } from './minigames/bests';
import { deviceBests, fastestBoard, postScore, standardMatch, standardTable, whenSdk } from './services/Leaderboard';
import { RanksView } from './ui/RanksView';

async function boot() {
  const save = new SaveManager();
  const settings = new SettingsManager(save);
  const audio = new AudioManager();
  const canvas = document.getElementById('board') as HTMLCanvasElement;

  const fontsReady = document.fonts?.ready ?? Promise.resolve();
  const started = performance.now();
  const loaderText = document.getElementById('loader-text')!;
  const bar = document.getElementById('loader-bar')!;
  const tex = await loadTextures((p) => {
    bar.style.width = `${Math.round(p * 80)}%`;
    if (p > 0.6) loaderText.textContent = 'Waxing the pucks…';
  });
  await fontsReady;
  bar.style.width = '100%';
  loaderText.textContent = 'Stretching the bands…';

  const renderer = new Renderer(canvas, makeGeometry(settings.config.board), settings.config.board.frame, tex);
  const game = new GameManager(settings.config, renderer, audio);
  const ui = new UIManager(settings, audio, renderer);
  const input = new InputController(canvas, renderer, game, () => audio.unlock());

  let stats: Stats = { ...EMPTY_STATS, ...save.load<Partial<Stats>>('stats', {}) };
  ui.setStats(stats);
  initCloud(() => stats, () => {
    save.save('stats', stats);
    ui.setStats(stats);
  });

  let lastMode: Mode = 'ai';
  let lastDiff: Difficulty = settings.settings.difficulty;

  let series: Series = newSeries(1, ['p1', 'p2']);

  // mini-games: what is running now (null = a normal match) and the device's bests
  type Session = { kind: 'mini'; id: Exclude<MiniId, 'survival'>; level: number } | { kind: 'survival'; wave: number };
  let session: Session | null = null;
  let bests: MiniBests = normalizeBests(save.load('minibests', {}));
  ui.setMiniBests(bests);
  const saveBests = (b: MiniBests) => { bests = b; save.save('minibests', b); ui.setMiniBests(b); };

  // Global leaderboards (shared Baniantree boards). Scores only count on the standard table.
  const ranks = new RanksView((id) => deviceBests(stats, bests)[id] ?? null, () => ui.click());
  ui.onRanks = () => void ranks.open();
  const onStandardTable = () => standardTable(settings.settings, settings.config);
  whenSdk(() => {
    // bests from before leaderboards existed (or set offline) go to the all-time boards
    if (!onStandardTable()) return;
    for (const [id, v] of Object.entries(deviceBests(stats, bests))) postScore(id as Parameters<typeof postScore>[0], v, ['all']);
  });

  /** Physics config for this device's speed / arena settings. */
  const matchConfig = () => {
    const s = settings.settings;
    const cfg = withPuckSpeed(settings.config, s.puckSpeed);
    if (s.arena === 'sky') cfg.physics.slideFriction *= 0.8; // the sky board is a little slicker: pucks glide further
    game.setConfig(cfg);
    renderer.setArena(s.arena);
  };

  const startMini = (id: Exclude<MiniId, 'survival'>, level = 1) => {
    session = { kind: 'mini', id, level };
    input.releaseAll();
    ui.hideOver();
    matchConfig();
    const lv = TRICK_LEVELS.find((l) => l.id === level) ?? TRICK_LEVELS[0];
    const mini: MiniGame = id === 'targets' ? new TargetPractice(Math.random, bests.targets)
      : id === 'carrom' ? new PocketShot(bests.carrom)
      : new TrickShots(lv, bests.tricks[lv.id] ?? 0);
    const s = settings.settings;
    game.start({ mode: 'solo', mini, difficulty: s.difficulty, rules: 'race', matchLength: 0, aimGuide: s.aimGuide, haptics: s.haptics, powerUps: false });
    ui.setupMiniHud();
    ui.show('game');
  };

  const startWave = (wave: number) => {
    session = { kind: 'survival', wave };
    input.releaseAll();
    ui.hideOver();
    matchConfig();
    const w = waveSpec(wave);
    const s = settings.settings;
    game.start({ mode: 'ai', difficulty: w.difficulty, rules: 'race', matchLength: asMatchLength(w.seconds), aimGuide: s.aimGuide, haptics: s.haptics, powerUps: false, puckCounts: { p1: w.yours, p2: w.theirs } });
    ui.setupHud(game.players, 'ai');
    ui.labelPanel('top', `Wave ${wave} · ${w.difficulty[0].toUpperCase()}${w.difficulty.slice(1)}`);
    ui.show('game');
  };

  ui.onMini = (id) => (id === 'survival' ? startWave(1) : startMini(id));
  ui.onTrick = (level) => startMini('tricks', level);

  const startMatch = (mode: Mode, difficulty: Difficulty, fresh = true) => {
    session = null;
    ui.onRematch = null;
    lastMode = mode;
    lastDiff = difficulty;
    if (fresh || series.champion) series = newSeries(settings.settings.series, ['p1', 'p2']);
    input.releaseAll();
    ui.hideOver();
    const s = settings.settings;
    matchConfig();
    game.start({ mode, difficulty, rules: s.rules, matchLength: s.matchLength, aimGuide: s.aimGuide, haptics: s.haptics, powerUps: s.powerUps });
    ui.setupHud(game.players, mode);
    ui.show('game');
  };

  ui.onStart = startMatch;
  ui.onPause = () => {
    input.releaseAll();
    game.pause();
  };
  ui.onResume = () => game.resume();
  ui.onRestart = () => {
    if (session?.kind === 'mini') startMini(session.id, session.level);
    else if (session?.kind === 'survival') startWave(1); // restart = a fresh run
    else startMatch(lastMode, lastDiff, false);
  };
  ui.onQuit = () => {
    input.releaseAll();
    game.quit();
    if (session?.kind === 'mini' && session.id === 'tricks') ui.show('levels', false);
    else if (session) ui.show('minis', false);
    else ui.show('menu');
  };
  ui.onTuningChanged = () => {
    renderer.setGeometry(makeGeometry(settings.config.board), settings.config.board.frame);
  };
  ui.onResetStats = () => {
    stats = JSON.parse(JSON.stringify(EMPTY_STATS));
    save.save('stats', stats);
    ui.setStats(stats);
    cloudSave(stats);
  };

  game.onHud = (h) => ui.updateHud(h);
  game.onMiniHud = (h) => ui.updateMiniHud(h);
  game.onCountdown = (n) => ui.countdown(n);
  game.onMiniOver = (r) => {
    if (session?.kind !== 'mini') return;
    const cur = session;
    let extra: string | null = null;
    let button = 'Play again';
    if (cur.id === 'tricks') {
      if (r.win) {
        const { bests: nb, isNew } = recordTrick(bests, cur.level, r.score);
        saveBests(nb);
        if (isNew && onStandardTable()) postScore('sling-tricks', totalStars(nb));
        if (isNew) extra = 'New best for this level';
        const next = TRICK_LEVELS.find((l) => l.id === cur.level + 1);
        if (next) { button = `Level ${next.id}`; ui.onRematch = () => startMini('tricks', next.id); }
        else { button = 'Play again'; extra = 'You solved the last level!'; ui.onRematch = () => startMini('tricks', cur.level); }
      } else { button = 'Try again'; ui.onRematch = () => startMini('tricks', cur.level); }
    } else {
      const { bests: nb, isNew } = recordScore(bests, cur.id, r.score);
      saveBests(nb);
      if (onStandardTable()) postScore(cur.id === 'targets' ? 'sling-targets' : 'sling-carrom', r.score);
      if (isNew && r.score > 0) extra = 'New personal best';
      ui.onRematch = () => startMini(cur.id, 1);
    }
    native.haptic(r.win ? 'success' : 'light', settings.settings.haptics);
    setTimeout(() => ui.showMiniOver(r, button, extra), 450);
  };

  game.onOver = (o, duration) => {
    if (session?.kind === 'survival') {
      const wave = session.wave;
      const ok = survived(o);
      const reached = ok ? wave : wave - 1;
      const { bests: nb, isNew } = recordScore(bests, 'survival', reached);
      saveBests(nb);
      if (onStandardTable()) postScore('sling-survival', reached);
      native.haptic(ok ? 'success' : 'light', settings.settings.haptics);
      const next = waveSpec(wave + 1);
      const r = ok
        ? { win: true, title: `Wave ${wave} survived`, sub: `Next: AI ${next.difficulty}, ${next.seconds} s, you clear ${next.yours}, it clears ${next.theirs}.`, score: reached, stats: [['Waves', String(reached)], ['Best', String(nb.survival)]] as [string, string][] }
        : { win: false, title: 'Run over', sub: `The AI took wave ${wave}.`, score: reached, stats: [['Waves survived', String(reached)], ['Best', String(nb.survival)]] as [string, string][] };
      ui.onRematch = ok ? () => startWave(wave + 1) : () => startWave(1);
      setTimeout(() => ui.showMiniOver(r, ok ? `Wave ${wave + 1}` : 'New run', isNew && reached > 0 && !ok ? 'New personal best' : null), 450);
      return;
    }
    const scores: Record<string, number> = {};
    const pucks = [...game.physics.pucks.values()].map((p) => ({ id: p.id, owner: p.owner, zone: game.territory.zoneOf(p.id) }));
    for (const p of game.players) scores[p.id] = game.score.standing(p, pucks).score;
    stats.played++;
    if (o.kind === 'draw') stats.draws++;
    else if (o.kind !== 'win') return;
    else if (lastMode === 'local') stats.wins.local++;
    else if (o.winner.isAI) stats.losses[lastDiff]++;
    else {
      stats.wins[lastDiff]++;
      if (!stats.fastestWin || duration < stats.fastestWin) stats.fastestWin = duration;
      const bt = (stats.bestTimes ??= {});
      if (!bt[lastDiff] || duration < bt[lastDiff]!) bt[lastDiff] = duration;
      if (standardMatch(settings.settings, settings.config)) postScore(fastestBoard(lastDiff), duration * 1000);
    }
    series = recordGame(series, o.kind === 'win' ? o.winner.id : null);
    const cupWon = series.length > 1 && series.champion !== null;
    const cupForHuman = cupWon && !game.players.find((p) => p.id === series.champion)?.isAI;
    if (cupForHuman) stats.cups = (stats.cups ?? 0) + 1;
    save.save('stats', stats);
    ui.setStats(stats);
    cloudSave(stats);
    if (cupForHuman) award(series.length === 5 ? 'cup-5' : 'cup-3', series.length === 5 ? 'Best-of-5 cup' : 'Best-of-3 cup', '🏆');
    if (o.kind === 'win' && !o.winner.isAI) {
      if (lastMode === 'local') award('table-for-two', 'Table for two', '👥');
      else {
        const loser = game.players.find((p) => p.id !== o.winner.id);
        award('first-win', 'First win', '🥇');
        if (lastDiff !== 'easy') award('beat-medium', 'Beat Medium', '🎯');
        if (lastDiff === 'hard') award('beat-hard', 'Beat Hard', '👑');
        if (stats.wins.hard >= 5) award('hard-5', 'Hard five', '🔥');
        if (aiWins(stats) >= 10) award('ten-wins', 'Ten AI wins', '🔟');
        if (loser && scores[loser.id] === 0) award('flawless', 'Flawless', '✨');
        if (duration < 30) award('quick-draw', 'Quick draw', '⚡');
        btScore(aiWins(stats));
      }
    }
    native.haptic(o.kind === 'win' && !o.winner.isAI ? 'success' : 'light', settings.settings.haptics);
    const [pa, pb] = game.players;
    const line = series.length === 1 ? null
      : `${series.champion ? `${game.players.find((p) => p.id === series.champion)?.name} takes the cup` : `Cup, first to ${winsNeeded(series.length)}`} · ${pa.name} ${series.wins[pa.id]} – ${series.wins[pb.id]} ${pb.name}`;
    setTimeout(() => {
      ui.showOver(o, duration, game.players, scores, lastMode);
      ui.showSeries(line, series.length === 1 ? 'rematch' : series.champion ? 'new' : 'next');
    }, 450);
  };

  // Resize: keep the board 92% wide / ≤70% tall in portrait
  const resize = () => {
    renderer.resize(window.innerWidth, window.innerHeight);
    if (ui.current === 'game') ui.layoutHud();
  };
  window.addEventListener('resize', resize);
  window.visualViewport?.addEventListener('resize', resize);
  resize();

  // Background / foreground
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (ui.current === 'game' && (game.state === 'playing' || game.state === 'countdown')) {
        input.releaseAll();
        game.pause();
        ui.showPause();
      }
      audio.suspend();
    } else audio.resume();
  });

  // Back button (Android) / Escape
  const back = () => {
    if (!ui.back()) native.exit();
  };
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') back();
  });
  native.onBack(back);

  // Main loop
  let last = performance.now();
  const loop = (t: number) => {
    const dt = (t - last) / 1000;
    last = t;
    if (ui.current === 'game') {
      game.frame(dt, t / 1000);
      if (game.state !== 'idle') renderer.draw(game.renderState(t / 1000));
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);

  // Splash stays at least a moment so the logo and puck animation are seen
  const wait = Math.max(0, 1400 - (performance.now() - started));
  setTimeout(() => {
    ui.show('menu', false);
    native.hideSplash();
  }, wait);

  // dev hook for automated checks
  let simNow = 0;
  const advance = (seconds: number) => {
    // step the match deterministically at 60 fps (used by automated checks)
    simNow = Math.max(simNow, performance.now() / 1000);
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      simNow += 1 / 60;
      game.frame(1 / 60, simNow);
    }
    if (game.state !== 'idle') renderer.draw(game.renderState(simNow));
    return game.state;
  };
  if (import.meta.env.DEV) (window as unknown as { __sling: unknown }).__sling = { game, ui, renderer, settings, advance };
}

boot();
