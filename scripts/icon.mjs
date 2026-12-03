import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
const svg = readFileSync('resources/icon.svg', 'utf8');
const b = await chromium.launch({ channel: 'chrome', headless: true });
const p = await b.newPage({ viewport: { width: 1024, height: 1024 } });
await p.setContent(`<style>html,body{margin:0}</style>${svg}`);
await p.screenshot({ path: 'resources/icon.png' });
await b.close();
