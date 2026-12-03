// Captures promo screenshots (phone + desktop) mid-match and composes the games-site card.
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
const out = process.argv[2];
const b = await chromium.launch({ channel: 'chrome', headless: true });

async function capture(w, h, dpr, file) {
  const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: dpr });
  await p.goto('http://localhost:4317/');
  await p.waitForTimeout(2300);
  await p.evaluate(() => window.__sling.ui.onStart('ai', 'medium'));
  await p.waitForTimeout(3300);
  await p.waitForTimeout(5200); // let the AI land a couple of pucks
  const id = 2;
  const a = await p.evaluate((id) => { const s = window.__sling; const q = s.game.physics.pucks.get(id).body.getPosition(); return s.renderer.toScreen(q.x, q.y); }, id);
  await p.mouse.move(a.x, a.y); await p.mouse.down();
  const sc = await p.evaluate(() => window.__sling.renderer.scale);
  await p.mouse.move(a.x + sc * 0.9, a.y + sc * 1.7, { steps: 10 });
  await p.waitForTimeout(400);
  await p.screenshot({ path: file });
  await p.close();
}
await capture(430, 932, 2, `${out}/phone.png`);
await capture(1440, 900, 1, `${out}/desktop.png`);

const phone = readFileSync(`${out}/phone.png`).toString('base64');
const table = readFileSync('public/assets/textures/table.jpg').toString('base64');
const fraunces = readFileSync('node_modules/@fontsource/fraunces/files/fraunces-latin-700-normal.woff2').toString('base64');
const frauncesI = readFileSync('node_modules/@fontsource/fraunces/files/fraunces-latin-600-italic.woff2').toString('base64');
const manrope = readFileSync('node_modules/@fontsource/manrope/files/manrope-latin-800-normal.woff2').toString('base64');
const c = await b.newPage({ viewport: { width: 1672, height: 1256 } });
await c.setContent(`<style>
@font-face{font-family:F;src:url(data:font/woff2;base64,${fraunces})}
@font-face{font-family:FI;src:url(data:font/woff2;base64,${frauncesI})}
@font-face{font-family:M;src:url(data:font/woff2;base64,${manrope})}
html,body{margin:0;width:1672px;height:1256px;overflow:hidden}
body{background:url(data:image/jpeg;base64,${table}) center/700px;position:relative}
body::before{content:'';position:absolute;inset:0;background:radial-gradient(ellipse at 68% 45%,rgba(255,200,140,.22),rgba(15,7,3,.86) 72%)}
.t{position:absolute;left:110px;top:330px;color:#F5E8D0}
h1{font:700 190px/0.9 F;margin:0;letter-spacing:-4px;text-shadow:0 6px 0 #352016,0 20px 50px rgba(0,0,0,.6)}
h1 span{display:block;font-family:FI;color:#C99A45}
p{font:800 34px M;letter-spacing:6px;text-transform:uppercase;color:rgba(245,232,208,.75);margin:40px 0 0}
.pucks{display:flex;gap:22px;margin-bottom:34px}
.pk{width:70px;height:70px;border-radius:50%;box-shadow:0 8px 16px rgba(0,0,0,.5)}
.w{background:radial-gradient(circle at 35% 30%,#fff,#F5F3ED 55%,#cfc6b3);border:3px solid #202020}
.k{background:radial-gradient(circle at 35% 30%,#5a5a5a,#262626 55%,#0c0c0c);border:3px solid #000}
img{position:absolute;right:120px;top:70px;height:1116px;border-radius:54px;transform:rotate(5deg);box-shadow:0 0 0 14px #2a170f,0 0 0 17px #C99A45,0 40px 90px rgba(0,0,0,.7)}
</style><img src="data:image/png;base64,${phone}"><div class="t"><div class="pucks"><span class="pk w"></span><span class="pk k"></span></div><h1>Sling<span>Puck</span></h1><p>Stretch · Aim · Fire</p></div>`);
await c.waitForTimeout(400);
await c.screenshot({ path: `${out}/card.png` });
await b.close();
console.log('ok');
