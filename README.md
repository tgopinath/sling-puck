# Sling Puck

A premium wooden tabletop sling-puck game for phones (portrait 9:16). Stretch the elastic band, fire your pucks through the narrow slot, and clear your side before your opponent.

**Play:** [in the browser](https://games.baniantreee.com/games/sling-puck) · **Android:** [download the APK](https://github.com/tgopinath/sling-puck/releases/latest/download/sling-puck-1.0.0.apk) (Android 7.0+, works offline)

- **Modes:** Local 2 players on one phone (simultaneous, no turns) and vs AI (Easy / Medium / Hard)
- **Rules:** *Colour race* (spec rule — get all 5 of your colour across) or *Classic* (shoot any puck on your side, empty it to win)
- **Match length:** Unlimited, 30 s, 60 s, 90 s (timed matches are decided by pucks moved; equal = draw)
- **Cup:** one game, best of 3 or best of 5, with a running score on the result card (draws are replayed)
- **Puck speed:** Slow, Normal or Fast (scales shot and top speed; fine tuning still lives in Settings → Physics tuning)
- **Bests:** fastest win overall and per AI level, cups won (on this device, and in your Baniantree account inside the games site)
- **Platforms:** Android APK, iOS (Xcode project), and the browser

- **Extras (optional, off by default):** *Power-ups* — orbs appear on the board; shoot a puck through one for ⚡ turbo shots (6 s) or ❄ to freeze your opponent (3 s). *Sky arena* — a cloud-white board in the sky, slightly slicker than wood.

- **Mini-games** (menu → Mini-games), all on the same board, band and physics, each with its own best saved on the device:
  - *Target practice*: 45 s, numbered targets in the far half (further = worth more, 1–5); two targets with one shot score double. Spent pucks slide back to your band.
  - *Pocket shot* (carrom-style): knock six black coins (10) and the red queen (50) into four pockets in 12 shots; sinking your own striker is a foul (−10); clearing early earns 5 per shot left.
  - *Survival*: back-to-back timed waves vs the AI (colour race). Easy → Medium → Hard, then the clock shortens (60 → 30 s), you get more pucks to clear (up to 7) and the AI fewer (down to 3). Lose a wave and the run ends; best = waves survived.
  - *Trick shots*: 24 bank-shot puzzles (walls, bars, bumpers, the divider and the far band). One puck at a time, three shots, 1–3 stars; solving a level opens the next.

- **Global leaderboards** (trophy button, top left of the menu): fastest win per AI level (today, this week, all time), Target practice, Pocket shot and Survival bests, and total Trick-shot stars, on the shared Baniantree boards (`src/services/Leaderboard.ts`, `src/ui/RanksView.ts`). Scores go through the Baniantree SDK: inside games.baniantreee.com they post to the player's Baniantree account, elsewhere as a guest from this device. There is no game server, so Firestore rules cap each board and only let a player raise their own best; scores only count on the standard table (normal speed, wooden board, default physics; fastest wins also need Colour race, no clock and no power-ups). Offline, the screen shows this device's bests and a note; device bests post to the all-time boards the next time the game opens online.

## Why not Unity

Unity isn't installed on this Mac, and installing it needs a Unity account sign-in. The game was therefore built as a TypeScript web game with **Planck.js (a Box2D port, the same family of engine Unity's Physics2D uses)** and wrapped natively with **Capacitor** for Android and iOS. Everything in the brief that is engine-agnostic is implemented as specified; the Unity concepts map like this:

| Unity brief | Here |
|---|---|
| Rigidbody2D + CircleCollider2D per puck | Planck dynamic body + circle fixture (`src/core/PuckController.ts`) |
| Physics material | per-contact restitution/friction set in `pre-solve` (`PhysicsManager.ts`) |
| Continuous collision detection | `bullet: true` on pucks + thick static walls |
| Fixed timestep | 120 Hz fixed step with accumulator, capped steps per frame |
| ScriptableObjects for gameplay settings | `src/config.ts` (`GameConfig`), editable live |
| Inspector-exposed physics values | **Settings → Physics tuning** (sliders, saved on device, reset button) |
| Prefabs | `createPuckBody` / `startPositions` factories |
| Unity Test Runner | Vitest (`npm test`) |

## Project layout

```
src/
  config.ts                 GameConfig (board, physics, shot) + palette
  core/
    GameManager.ts          match state machine, fixed-step loop, input→hands, timers, outcome
    BoardController.ts      static colliders: frame, divider with rounded slot posts, band pegs
    PuckController.ts       puck bodies, ids/ownership, start layout
    PhysicsManager.ts       Planck world, finger joints, band spring, table friction, speed cap, gate anti-jam, impact events
    ElasticBandController.ts shot maths (reverse drag → impulse, clamps), band wrap geometry
    TerritoryManager.ts     per-puck territory; changes only when the whole puck has crossed
    ScoreManager.ts         race / classic rules, win, timed decision, draw, who may touch what
    geometry.ts             derived board geometry helpers
  ai/AIController.ts        AI opponent (uses the same finger joint; plans in a private physics copy)
  input/InputController.ts  multi-touch pointer handling
  render/Renderer.ts        canvas renderer (cached wooden board + dynamic pucks, band, aim, effects)
  audio/AudioManager.ts     synthesised sound effects + music
  minigames/                MiniGame interface (solo rules plugged into GameManager), TargetPractice, PocketShot,
                            TrickShots + trickLevels (24 levels, each with a stored solution), survival waves, local bests
  services/SaveManager.ts, SettingsManager.ts
  ui/UIManager.ts, styles.css  splash, menu, setup, how-to, settings, tuning, HUD, pause, win
tests/                      automated tests (rules, territory, shot maths, physics integrity, AI, mini-games)
scripts/                    headless play-test, perf, icon and splash generators
public/assets/textures/     ambientCG CC0 wood textures (+ LICENSE.txt)
android/, ios/              Capacitor native projects
release/                    built APK
```

## How the shot works

1. Touch one of your pucks (fat-finger radius 1.75 × puck). A mouse joint attaches to its centre, so the puck is *dragged physically* and pushes other pucks.
2. When its back edge meets your band the drag **anchor** is recorded; the band wraps around the puck as you pull.
3. Direction = reverse of the drag vector (anchor − puck), clamped to ±62°. Power = drag distance, clamped between min pull (0.22) and max stretch (2.0), mapped to 4.5–23 units/s with a 1.2 power curve.
4. On release the puck's velocity is zeroed and a single `applyLinearImpulse` launches it. No transform moves, no scripted motion.
5. Free pucks that hit a band are thrown back by a damped spring; behind-band space can't be reached any other way.

## Mini-games under the hood

`GameManager` gained a `solo` mode: a `MiniGame` object places its pucks and obstacles (`PhysicsManager.addObstacles`), sees every frame, may veto grabs, and returns a result that ends the run. Shots, the band, friction and bounces are exactly the match's. Survival reuses the normal vs-AI match with per-side puck counts (`MatchOptions.puckCounts`). Bests live under the `slingpuck.minibests` key.

Every trick-shot level has a stored solution that `tests/minigames.test.ts` replays on the real physics, and `tests/trick-solver.test.ts` checks that small aiming errors (±0.1 on the band, ±0.6°, ±3% power) still sink it at least 20% of the time. To design or retune a level, run the brute-force solver: `SOLVE=1 LEVELS=5,6 npx vitest run tests/trick-solver.test.ts`.

## Run, test, build

```bash
npm install
```

```bash
npm run dev
```

```bash
npm test
```

```bash
npm run build && npx cap sync
```

Android debug APK (uses the Android Studio JDK):

```bash
cd android && JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home" ./gradlew assembleDebug
```

iOS: open `ios/App/App.xcodeproj` in Xcode, choose your signing team, run on a device or simulator.

## Assets and licences

- Wood: ambientCG Wood049 (oak surface, tinted at runtime), Wood066 (walnut frame), Wood051 (table) — CC0.
- Sound: Kenney's packs couldn't be downloaded automatically from this machine, so every effect (clack, wall thock, slide, band creak and snap, clicks, transfer chime, victory) and the music loop are **synthesised in code** with Web Audio, with pitch/length variation and rate limiting so they never repeat exactly. To use Kenney's CC0 audio instead, drop the files in `public/assets/audio/` and swap the calls in `AudioManager`.
- Fonts: Fraunces and Manrope (SIL OFL), bundled offline via Fontsource.
