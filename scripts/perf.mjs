// Measures frame times during a Hard AI match in headless Chrome (CPU raster, so a pessimistic number).
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 });
await page.goto('http://localhost:4317/');
await page.waitForTimeout(2200);
await page.evaluate(() => window.__sling.ui.onStart('ai', 'hard'));
await page.waitForTimeout(3500);
const r = await page.evaluate(() => new Promise((res) => {
  const times = []; let last = performance.now(); const end = last + 8000;
  const f = (t) => { times.push(t - last); last = t; if (t < end) requestAnimationFrame(f); else res(times); };
  requestAnimationFrame(f);
}));
r.sort((a, b) => a - b);
const avg = r.reduce((a, b) => a + b, 0) / r.length;
console.log(`frames ${r.length}, avg ${avg.toFixed(2)} ms (${(1000 / avg).toFixed(1)} fps), p95 ${r[Math.floor(r.length * 0.95)].toFixed(2)} ms, max ${r[r.length - 1].toFixed(1)} ms`);
const state = await page.evaluate(() => [window.__sling.game.state, window.__sling.game.ai.lastPlan]);
console.log(JSON.stringify(state));
await browser.close();
