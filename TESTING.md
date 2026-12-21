# Sling Puck — testing report

Date: 3 December 2026 · Build 1.0.0

## Summary

| Area | Result |
|---|---|
| Automated tests (`npm test`) | **23 / 23 pass** |
| Type check (`tsc --noEmit`) | pass |
| Headless browser play-test (real pointer drag → shot → transfer) | pass, no console errors |
| All screens clicked through (menu, setup, how-to, settings, tuning, pause, win, draw, rematch, main menu) | pass |
| Android APK on emulator (Pixel-class, Android 16, API 36) | installs, launches, real touch swipe fires a puck, AI plays |
| iOS simulator build (iPhone 16e, iOS 26.1) | builds, installs, launches to the menu |
| Frame rate (headless Chrome, 3× pixel density, Hard AI planning) | **60.1 fps avg, p95 16.7 ms, worst 16.8 ms** |

## Automated tests

`tests/rules.test.ts` — game rules and territory tracking
- Whole-puck rule: a puck is in a half only when its whole body is past the divider.
- Previous territory is kept while crossing and after bouncing back; a puck knocked back counts back.
- Each puck is tracked independently.
- Race rules: scoring, immediate win at 5, timed decision, draws (including 0–0), ownership limits.
- Classic rules: either colour on your side counts; empty side wins.

`tests/shot.test.ts` — elastic shot maths
- Direction is the reversed drag vector; unit length.
- Pulls under the minimum don't fire; force clamps at min and max (and beyond max).
- Angle clamp; mirrored behaviour for the top side; AI's inverse function round-trips exactly.

`tests/physics.test.ts` — physics integrity (real Planck world, driven through the finger joint)
- Soft straight shot passes the slot and is counted.
- Shot into the solid divider bounces back and stays home.
- Minimum and maximum shots stay on the board and come to rest.
- **200 random shots at 4–30 units/s on a full board:** no puck ever leaves the board or enters the solid divider, speed never exceeds the cap, everything comes to rest, no overlaps at the end.
- The band throws a puck back; no free puck ends up behind a band.

`tests/ai.test.ts` — AI
- Easy shoots and sometimes scores; Medium gets ≥ 4 across in 40 s; Hard gets all 5 across in 40 s within 12 shots.
- The AI only ever holds pucks on its own side (it uses the finger joint, never teleports).

### AI benchmark (AI alone, 5–8 runs each, time to get all five across)

| Level | Time | Shots |
|---|---|---|
| Easy | 29–48 s | 12–19 |
| Medium | 14–19 s | 6–8 |
| Hard | 11–20 s | 5–8 |

Hard also tries to knock your transferred pucks back through the slot and speeds up when you have 3+ across.

## Bugs found and fixed during testing

1. **Drag joint attached off-centre** — full pulls fell 15% short. The joint now always attaches at the puck centre.
2. **Band drawn on the wrong side** of the puck — now hugs its back edge.
3. **Slot jam** — a puck resting just past the slot blocked every shot (a head-on hit stops the shooter dead in the slot). Pucks left resting in or at the mouth of the slot now get a small nudge after 1.2 s; the AI's look-ahead includes it. Hard AI went from occasionally never finishing to always finishing.
4. **AI firing duds** — when nothing gets through, Medium and Hard now hold the puck at the band and re-plan (up to 3 times).
5. **Android WebView GPU-canvas glitch** — the cached board layer lost the table area above and below the board. The layer is now CPU-backed (drawn once per resize).
6. **Android status/navigation bars were white** — theme now uses walnut bars and a walnut launch splash.

## Not verified here

- A physical Android phone and a physical iPhone (only emulator/simulator). Running on an iPhone needs your Apple signing team in Xcode.
- Real-world feel of haptics and sound levels on device speakers.
- Release-signed APK / Play Store build (needs a keystore). The APK in `release/` is a debug build for testing.

## Manual checklist (touch controls and physics)

Run each on a real phone. Tick when it behaves as described.

**Touch and shooting**
- [ ] Touching near (not exactly on) one of your pucks picks it up; touching an opponent's puck or empty board does nothing.
- [ ] A dragged puck pushes other pucks rather than passing through them.
- [ ] The band wraps around the back of the puck and stretches smoothly as you pull; the creak rises with stretch.
- [ ] Arrow and % follow your finger; pulling sideways angles the shot the opposite way.
- [ ] A tiny pull (ring grey, no arrow) just drops the puck — no shot.
- [ ] A full pull fires hard; the power caps at 100% even if you keep pulling.
- [ ] Shots at the widest angle hit the side wall and bounce realistically.
- [ ] Aim guide line can be switched off in Settings.

**Physics**
- [ ] Puck-to-puck hits transfer momentum (a head-on hit nearly stops the shooter).
- [ ] Pucks never pass through walls, the divider or each other, even at full power.
- [ ] Pucks always come to rest (no endless creeping or bouncing).
- [ ] A puck that stops in the slot gets eased out within ~1–2 s.
- [ ] A puck that hits the far band bounces back off it.
- [ ] A puck that pokes into the slot and comes back is NOT counted.
- [ ] The counter changes only when the whole puck is past the divider.

**Two players**
- [ ] Both players can drag and fire at the same moment (two fingers, one each side).
- [ ] Each player can hold only one puck at a time.
- [ ] Top panel reads the right way up for the top player; winner card faces the winner.

**AI**
- [ ] Easy is beatable by a new player; Hard is a real challenge.
- [ ] The AI visibly carries its puck to the band and pulls back (never jumps).

**Match flow**
- [ ] 3-2-1-Go countdown; timer counts down in timed modes and turns red in the last 5 s.
- [ ] Timed match ending lets moving pucks settle before deciding; equal counts give a draw.
- [ ] Pause → Resume / Restart / Main Menu all work; Android back button pauses, and closes the pause dialog.
- [ ] Switching apps mid-match pauses the game.
- [ ] Rematch starts a fresh match with the same settings.

**Layout and performance**
- [ ] Board is ~92% of the width, ≤70% of the height, centred, on a small phone (e.g. 360×640) and a tall one (e.g. 412×915).
- [ ] Notch / home-indicator areas don't cover the HUD.
- [ ] Smooth 60 fps with all 10 pucks moving.

**Audio**
- [ ] Sound effects and music toggle and set volume independently; the menu speaker button mutes both.
- [ ] Collisions, wall hits, sliding, band stretch/release, button clicks and victory are all audible and don't machine-gun on multi-hits.

## Mini-games (December 2026)

`tests/minigames.test.ts` and `tests/trick-solver.test.ts`
- Bests: higher score kept, per-level stars, unlock order, bad saved data repaired.
- Survival: waves only get harder (AI level, clock ≥ 30 s, your pucks ≤ 7, AI pucks ≥ 3); a draw survives, an AI win ends the run; GameManager gives each side its own puck count.
- Target practice: values/radii, spawns stay in the far half and apart, a real shot through the slot scores and the spent puck returns, clock ends the run.
- Pocket shot: rack layout, coin/queen points, striker foul returns home, a real shot breaks the rack, out-of-shots and board-cleared endings (with bonus).
- Trick shots: 24 levels with ids 1..n, holes on the board, start puck clear of obstacles, every stored solution sinks on the real physics, 3/2/1 stars, three misses fail; each level still solvable with small aiming errors.
- GameManager solo mode end to end with a stub renderer and audio (HUD, extras, result).

Browser check (dev build, 375×812): Mini-games screen, Target practice, Pocket shot, Trick shot level 22 render; level 1 solved through real pointer input (anchor → pull → release) shows "Perfect shot!" and "Level 2"; a Survival wave runs to the "Run over" card without touching match stats.
