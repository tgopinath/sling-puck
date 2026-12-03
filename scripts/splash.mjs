import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
const icon = readFileSync('resources/icon.png').toString('base64');
const b = await chromium.launch({ channel: 'chrome', headless: true });
const p = await b.newPage({ viewport: { width: 2732, height: 2732 } });
await p.setContent(`<style>html,body{margin:0;background:#352016;width:2732px;height:2732px;display:grid;place-items:center}img{width:520px;border-radius:110px;box-shadow:0 30px 80px rgba(0,0,0,.5)}</style><img src="data:image/png;base64,${icon}">`);
await p.screenshot({ path: 'resources/splash.png' });
await b.close();
