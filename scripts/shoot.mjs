// Drives the dev build in headless Chrome: starts a match, drags a real puck
// with pointer input, releases it and saves screenshots.
// Usage: node scripts/shoot.mjs <outDir> [mode] [difficulty]
import { chromium } from 'playwright-core';

const out = process.argv[2] ?? '.';
const mode = process.argv[3] ?? 'ai';
const diff = process.argv[4] ?? 'medium';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.goto('http://localhost:4317/');
await page.waitForTimeout(600);
await page.screenshot({ path: `${out}/01-splash.png` });
await page.waitForTimeout(1600);
await page.screenshot({ path: `${out}/02-menu.png` });
await page.evaluate(([m, d]) => window.__sling.ui.onStart(m, d), [mode, diff]);
await page.waitForTimeout(1000);
await page.screenshot({ path: `${out}/03-countdown.png` });
await page.waitForTimeout(2600);

const toScreen = (id) =>
  page.evaluate((id) => {
    const s = window.__sling;
    const p = s.game.physics.pucks.get(id).body.getPosition();
    return s.renderer.toScreen(p.x, p.y);
  }, id);
// human bottom puck in the middle (ids 1..5 belong to p1)
const id = mode === 'local' ? 8 : 3;
const a = await toScreen(id);
await page.mouse.move(a.x, a.y);
await page.mouse.down();
await page.mouse.move(a.x + 6, a.y + 70, { steps: 12 });
await page.waitForTimeout(350);
await page.screenshot({ path: `${out}/04-aiming.png` });
const preview = await page.evaluate((id) => {
  const sh = window.__sling.game.physics.previewShot(id);
  return sh && { power: sh.power, angle: sh.angleDeg, valid: sh.valid };
}, id);
await page.mouse.up();
await page.waitForTimeout(250);
await page.screenshot({ path: `${out}/05-flying.png` });
await page.waitForTimeout(6000);
await page.screenshot({ path: `${out}/06-after.png` });
const state = await page.evaluate(() => {
  const s = window.__sling;
  return {
    state: s.game.state,
    zones: [...s.game.physics.pucks.values()].map((p) => `${p.id}:${p.owner}:${s.game.territory.zoneOf(p.id)}`),
    ai: s.game.ai?.lastPlan,
  };
});
console.log(JSON.stringify({ preview, state, errors }, null, 1));
await browser.close();
