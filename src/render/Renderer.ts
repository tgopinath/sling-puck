import { PALETTE, type PuckColour, type Side } from '../config';
import { bandShape, type ShotResult, type Vec } from '../core/ElasticBandController';
import type { BoardGeometry } from '../core/geometry';
import type { Textures } from './textures';
import type { MiniExtras } from '../minigames/MiniGame';

export interface RenderPuck {
  id: number;
  x: number;
  y: number;
  angle: number;
  colour: PuckColour;
  held: boolean;
  grabbable: boolean;
}

export interface RenderAim {
  puckId: number;
  side: Side;
  shot: ShotResult;
  guide: Vec[]; // predicted path points (may be empty)
}

export interface FrameState {
  pucks: RenderPuck[];
  aims: RenderAim[];
  time: number;
  hintSides: Side[]; // sides whose grabbable pucks should glow (start of match)
  orb?: { x: number; y: number; kind: 'turbo' | 'freeze' } | null;
  frozenSides?: Side[];
  turboSides?: Side[];
  /** mini-games: targets, pockets, the trick-shot hole and obstacles */
  extras?: MiniExtras | null;
}

export type Arena = 'wood' | 'sky';

interface Mote {
  x: number; // world units
  y: number;
  vx: number; // world units / s
  vy: number;
  t0: number;
  life: number;
  size: number; // × puck radius
  gold: boolean;
}

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

interface Effect {
  kind: 'ring' | 'transfer';
  x: number;
  y: number;
  t0: number;
  life: number;
  strength: number;
}

/** Canvas renderer: static wooden board cached once per resize, dynamic layer every frame. */
export class Renderer {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private staticLayer = document.createElement('canvas');
  private sprites = new Map<string, HTMLCanvasElement>();
  private effects: Effect[] = [];
  private motes: Mote[] = [];
  private lastPos = new Map<number, Vec>();
  private dpr = 1;
  /** CSS px per world unit and board centre in CSS px. */
  scale = 30;
  cx = 0;
  cy = 0;
  cssW = 0;
  cssH = 0;
  boardRect = { x: 0, y: 0, w: 0, h: 0 }; // outer frame rect, CSS px
  arena: Arena = 'wood';

  /** Switch the board look (wood = the traditional board, sky = a cloud-white board in the sky). */
  setArena(a: Arena) {
    if (a === this.arena) return;
    this.arena = a;
    this.resize(this.cssW, this.cssH);
  }

  constructor(canvas: HTMLCanvasElement, private g: BoardGeometry, private frame: number, private tex: Textures) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
  }

  setGeometry(g: BoardGeometry, frame: number) {
    this.g = g;
    this.frame = frame;
    this.resize(this.cssW, this.cssH);
  }

  /** Board ≈ 92% of width and ≤ 70% of height, centred, proportions preserved. */
  resize(cssW: number, cssH: number) {
    if (!cssW || !cssH) return;
    this.cssW = cssW;
    this.cssH = cssH;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.canvas.width = Math.round(cssW * this.dpr);
    this.canvas.height = Math.round(cssH * this.dpr);
    this.canvas.style.width = cssW + 'px';
    this.canvas.style.height = cssH + 'px';
    const outerW = this.g.halfW * 2 + this.frame * 2;
    const outerH = this.g.halfH * 2 + this.frame * 2;
    this.scale = Math.min((cssW * 0.92) / outerW, (cssH * 0.7) / outerH);
    this.cx = cssW / 2;
    this.cy = cssH / 2;
    const w = outerW * this.scale;
    const h = outerH * this.scale;
    this.boardRect = { x: this.cx - w / 2, y: this.cy - h / 2, w, h };
    this.sprites.clear();
    this.lastPos.clear();
    this.buildStatic();
  }

  toWorld(px: number, py: number): Vec {
    return { x: (px - this.cx) / this.scale, y: (py - this.cy) / this.scale };
  }

  toScreen(x: number, y: number): Vec {
    return { x: this.cx + x * this.scale, y: this.cy + y * this.scale };
  }

  addImpact(x: number, y: number, strength: number, now: number) {
    if (this.effects.length > 40) this.effects.shift();
    this.effects.push({ kind: 'ring', x, y, t0: now, life: 0.35, strength: Math.min(1, strength / 14) });
    // hard knocks kick up a few specks of varnish dust
    if (strength > 8 && !reducedMotion()) this.spawnMotes(x, y, Math.min(6, Math.round(strength / 3)), now, false);
  }

  private spawnMotes(x: number, y: number, n: number, now: number, gold: boolean) {
    for (let i = 0; i < n && this.motes.length < 80; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = (gold ? 2.2 : 1.4) * (0.4 + Math.random());
      this.motes.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, t0: now, life: (gold ? 0.75 : 0.4) + Math.random() * 0.25, size: (gold ? 0.09 : 0.06) + Math.random() * 0.05, gold });
    }
  }

  addTransfer(x: number, y: number, now: number) {
    this.effects.push({ kind: 'transfer', x, y, t0: now, life: 0.9, strength: 1 });
    if (!reducedMotion()) this.spawnMotes(x, y, 16, now, true);
  }

  // ───────────────────────── static board ─────────────────────────
  private buildStatic() {
    if (this.arena === 'sky') { this.buildSky(); return; }
    const c = this.staticLayer;
    c.width = this.canvas.width;
    c.height = this.canvas.height;
    // CPU-backed: drawn once per resize; avoids GPU-canvas glitches seen in some Android WebViews.
    const x = c.getContext('2d', { willReadFrequently: true })!;
    const d = this.dpr;
    x.setTransform(d, 0, 0, d, 0, 0);
    const s = this.scale;
    const g = this.g;

    // Table behind the board
    this.fillTexture(x, this.tex.table, 0, 0, this.cssW, this.cssH, 0.9, false);
    x.fillStyle = 'rgba(20, 11, 6, 0.55)';
    x.fillRect(0, 0, this.cssW, this.cssH);
    const vig = x.createRadialGradient(this.cx, this.cy, this.cssH * 0.2, this.cx, this.cy, this.cssH * 0.75);
    vig.addColorStop(0, 'rgba(255, 220, 170, 0.10)');
    vig.addColorStop(1, 'rgba(0, 0, 0, 0.55)');
    x.fillStyle = vig;
    x.fillRect(0, 0, this.cssW, this.cssH);

    const R = this.boardRect;
    const rOuter = s * 0.9;
    // Cast shadow
    x.save();
    x.shadowColor = 'rgba(0,0,0,0.6)';
    x.shadowBlur = s * 1.1;
    x.shadowOffsetY = s * 0.45;
    x.fillStyle = PALETTE.darkWalnut;
    roundRect(x, R.x, R.y, R.w, R.h, rOuter);
    x.fill();
    x.restore();

    // Walnut frame
    x.save();
    roundRect(x, R.x, R.y, R.w, R.h, rOuter);
    x.clip();
    this.fillTexture(x, this.tex.walnut, R.x, R.y, R.w, R.h, 1, true);
    x.fillStyle = 'rgba(53, 32, 22, 0.25)';
    x.fillRect(R.x, R.y, R.w, R.h);
    const sheen = x.createLinearGradient(R.x, R.y, R.x + R.w, R.y + R.h);
    sheen.addColorStop(0, 'rgba(255, 230, 190, 0.22)');
    sheen.addColorStop(0.45, 'rgba(255, 230, 190, 0.02)');
    sheen.addColorStop(1, 'rgba(0, 0, 0, 0.28)');
    x.fillStyle = sheen;
    x.fillRect(R.x, R.y, R.w, R.h);
    x.restore();
    // Frame bevel
    x.lineWidth = Math.max(1, s * 0.06);
    x.strokeStyle = 'rgba(255, 225, 180, 0.35)';
    roundRect(x, R.x + 1, R.y + 1, R.w - 2, R.h - 2, rOuter - 1);
    x.stroke();

    // Oak playing surface (grain along the board's length)
    const sx = this.cx - g.halfW * s;
    const sy = this.cy - g.halfH * s;
    const sw = g.halfW * 2 * s;
    const sh = g.halfH * 2 * s;
    const rIn = s * 0.35;
    x.save();
    roundRect(x, sx, sy, sw, sh, rIn);
    x.clip();
    x.fillStyle = PALETTE.oak;
    x.fillRect(sx, sy, sw, sh);
    x.globalCompositeOperation = 'multiply';
    x.globalAlpha = 0.5;
    this.fillTexture(x, this.tex.oak, sx, sy, sw, sh, 1, true);
    x.globalAlpha = 1;
    x.globalCompositeOperation = 'soft-light';
    x.fillStyle = 'rgba(255, 240, 215, 0.55)';
    x.fillRect(sx, sy, sw, sh);
    x.globalCompositeOperation = 'source-over';
    // varnish highlight
    const gloss = x.createLinearGradient(sx, sy, sx + sw * 0.6, sy + sh);
    gloss.addColorStop(0, 'rgba(255,255,255,0.18)');
    gloss.addColorStop(0.35, 'rgba(255,255,255,0.0)');
    gloss.addColorStop(1, 'rgba(60,30,10,0.12)');
    x.fillStyle = gloss;
    x.fillRect(sx, sy, sw, sh);

    // Pull zones behind each band (slightly worn)
    for (const sign of [-1, 1]) {
      const by = this.cy + sign * g.bandOffset * s;
      const edge = this.cy + sign * g.halfH * s;
      const zg = x.createLinearGradient(0, by, 0, edge);
      zg.addColorStop(0, 'rgba(90, 50, 20, 0.0)');
      zg.addColorStop(1, 'rgba(90, 50, 20, 0.16)');
      x.fillStyle = zg;
      x.fillRect(sx, Math.min(by, edge), sw, Math.abs(edge - by));
    }

    // Inlaid border line
    x.strokeStyle = 'rgba(75, 46, 32, 0.38)';
    x.lineWidth = Math.max(1, s * 0.045);
    roundRect(x, sx + s * 0.3, sy + s * 0.3, sw - s * 0.6, sh - s * 0.6, rIn * 0.8);
    x.stroke();
    // Centre marks: little arcs at the slot on each side
    x.strokeStyle = 'rgba(201, 154, 69, 0.55)';
    x.lineWidth = Math.max(1, s * 0.05);
    for (const sign of [-1, 1]) {
      x.beginPath();
      x.arc(this.cx, this.cy, s * (g.slotHalf + 1.1), sign > 0 ? 0.2 * Math.PI : 1.2 * Math.PI, sign > 0 ? 0.8 * Math.PI : 1.8 * Math.PI);
      x.stroke();
    }
    // Engraved name in each half
    x.fillStyle = 'rgba(75, 46, 32, 0.16)';
    x.font = `600 ${Math.round(s * 0.62)}px "BT Emoji", Fraunces, Georgia, serif`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.save();
    x.translate(this.cx, this.cy + (g.halfH * 0.42) * s);
    x.fillText('SLING PUCK', 0, 0);
    x.restore();
    x.save();
    x.translate(this.cx, this.cy - (g.halfH * 0.42) * s);
    x.rotate(Math.PI);
    x.fillText('SLING PUCK', 0, 0);
    x.restore();

    // Inner shadow along the frame
    const insetW = s * 0.5;
    const edges: [number, number, number, number, number, number, number, number][] = [
      [sx, sy, sx, sy + insetW, sx, sy, sw, insetW],
      [sx, sy + sh, sx, sy + sh - insetW, sx, sy + sh - insetW, sw, insetW],
      [sx, sy, sx + insetW, sy, sx, sy, insetW, sh],
      [sx + sw, sy, sx + sw - insetW, sy, sx + sw - insetW, sy, insetW, sh],
    ];
    for (const [x0, y0, x1, y1, rx, ry, rw, rh] of edges) {
      const eg = x.createLinearGradient(x0, y0, x1, y1);
      eg.addColorStop(0, 'rgba(40, 20, 8, 0.38)');
      eg.addColorStop(1, 'rgba(40, 20, 8, 0)');
      x.fillStyle = eg;
      x.fillRect(rx, ry, rw, rh);
    }
    x.restore();

    // Divider with slot (walnut strip with rounded posts)
    const t = g.dividerHalf * s;
    const slotEdge = (g.slotHalf + g.postRadius) * s;
    x.save();
    x.shadowColor = 'rgba(30, 14, 4, 0.55)';
    x.shadowBlur = s * 0.35;
    x.shadowOffsetY = s * 0.14;
    x.fillStyle = PALETTE.walnut;
    const divPath = new Path2D();
    divPath.moveTo(sx, this.cy - t);
    divPath.lineTo(this.cx - slotEdge, this.cy - t);
    divPath.arc(this.cx - slotEdge, this.cy, t, -Math.PI / 2, Math.PI / 2, false);
    divPath.lineTo(sx, this.cy + t);
    divPath.closePath();
    divPath.moveTo(sx + sw, this.cy - t);
    divPath.lineTo(this.cx + slotEdge, this.cy - t);
    divPath.arc(this.cx + slotEdge, this.cy, t, -Math.PI / 2, Math.PI / 2, true);
    divPath.lineTo(sx + sw, this.cy + t);
    divPath.closePath();
    x.fill(divPath);
    x.restore();
    x.save();
    x.clip(divPath);
    this.fillTexture(x, this.tex.walnut, sx, this.cy - t, sw, t * 2, 1, false);
    const dg = x.createLinearGradient(0, this.cy - t, 0, this.cy + t);
    dg.addColorStop(0, 'rgba(255, 225, 180, 0.35)');
    dg.addColorStop(0.5, 'rgba(255, 225, 180, 0.0)');
    dg.addColorStop(1, 'rgba(0, 0, 0, 0.35)');
    x.fillStyle = dg;
    x.fillRect(sx, this.cy - t, sw, t * 2);
    x.restore();

    // Brass pegs
    for (const sy2 of [-1, 1]) {
      for (const sx2 of [-1, 1]) {
        const p = this.toScreen(sx2 * g.pegX, sy2 * g.bandOffset);
        const pr = g.pegRadius * s * 1.25;
        x.save();
        x.shadowColor = 'rgba(0,0,0,0.45)';
        x.shadowBlur = s * 0.2;
        x.shadowOffsetY = s * 0.08;
        const pg = x.createRadialGradient(p.x - pr * 0.4, p.y - pr * 0.4, pr * 0.1, p.x, p.y, pr);
        pg.addColorStop(0, '#f3d79a');
        pg.addColorStop(0.55, PALETTE.gold);
        pg.addColorStop(1, '#7a5a22');
        x.fillStyle = pg;
        x.beginPath();
        x.arc(p.x, p.y, pr, 0, Math.PI * 2);
        x.fill();
        x.restore();
      }
    }
  }

  /** Sky arena: a cloud-white board floating in a blue sky, pale-blue surface, white divider, silver pegs. */
  private buildSky() {
    const c = this.staticLayer;
    c.width = this.canvas.width;
    c.height = this.canvas.height;
    const x = c.getContext('2d', { willReadFrequently: true })!;
    x.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const s = this.scale, g = this.g;
    const sky = x.createLinearGradient(0, 0, 0, this.cssH);
    sky.addColorStop(0, '#2f7fd6'); sky.addColorStop(0.55, '#7cc3f5'); sky.addColorStop(1, '#d9f0ff');
    x.fillStyle = sky; x.fillRect(0, 0, this.cssW, this.cssH);
    // soft clouds drifting behind the board (fixed pattern so it's the same every resize)
    const clouds = [[0.12, 0.1, 1], [0.8, 0.18, 1.3], [0.3, 0.86, 1.2], [0.88, 0.8, 0.9], [0.55, 0.05, 0.8], [0.05, 0.55, 1.1], [0.95, 0.5, 1]];
    x.fillStyle = 'rgba(255,255,255,0.75)';
    for (const [fx, fy, k] of clouds) {
      const cx = fx * this.cssW, cy = fy * this.cssH, u = s * 0.9 * k;
      x.beginPath();
      x.arc(cx, cy, u, 0, Math.PI * 2); x.arc(cx + u * 1.1, cy + u * 0.2, u * 0.8, 0, Math.PI * 2); x.arc(cx - u * 1.1, cy + u * 0.25, u * 0.7, 0, Math.PI * 2);
      x.fill();
    }
    const R = this.boardRect, rOuter = s * 0.9;
    x.save();
    x.shadowColor = 'rgba(20, 60, 120, 0.35)'; x.shadowBlur = s * 1.4; x.shadowOffsetY = s * 0.6;
    x.fillStyle = '#ffffff'; roundRect(x, R.x, R.y, R.w, R.h, rOuter); x.fill();
    x.restore();
    const fr = x.createLinearGradient(R.x, R.y, R.x + R.w, R.y + R.h);
    fr.addColorStop(0, '#ffffff'); fr.addColorStop(1, '#dbe9f7');
    x.fillStyle = fr; roundRect(x, R.x, R.y, R.w, R.h, rOuter); x.fill();
    const sx = this.cx - g.halfW * s, sy = this.cy - g.halfH * s, sw = g.halfW * 2 * s, sh = g.halfH * 2 * s;
    x.save();
    roundRect(x, sx, sy, sw, sh, s * 0.35); x.clip();
    const surf = x.createLinearGradient(sx, sy, sx, sy + sh);
    surf.addColorStop(0, '#bfe3ff'); surf.addColorStop(0.5, '#e8f6ff'); surf.addColorStop(1, '#bfe3ff');
    x.fillStyle = surf; x.fillRect(sx, sy, sw, sh);
    x.strokeStyle = 'rgba(60, 130, 200, 0.25)'; x.lineWidth = Math.max(1, s * 0.05);
    roundRect(x, sx + s * 0.3, sy + s * 0.3, sw - s * 0.6, sh - s * 0.6, s * 0.28); x.stroke();
    x.fillStyle = 'rgba(60, 130, 200, 0.14)';
    x.font = `600 ${Math.round(s * 0.62)}px "BT Emoji", Fraunces, Georgia, serif`;
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.save(); x.translate(this.cx, this.cy + g.halfH * 0.42 * s); x.fillText('SKY ARENA', 0, 0); x.restore();
    x.save(); x.translate(this.cx, this.cy - g.halfH * 0.42 * s); x.rotate(Math.PI); x.fillText('SKY ARENA', 0, 0); x.restore();
    x.restore();
    const t = g.dividerHalf * s, slotEdge = (g.slotHalf + g.postRadius) * s;
    const div = new Path2D();
    div.moveTo(sx, this.cy - t); div.lineTo(this.cx - slotEdge, this.cy - t);
    div.arc(this.cx - slotEdge, this.cy, t, -Math.PI / 2, Math.PI / 2, false); div.lineTo(sx, this.cy + t); div.closePath();
    div.moveTo(sx + sw, this.cy - t); div.lineTo(this.cx + slotEdge, this.cy - t);
    div.arc(this.cx + slotEdge, this.cy, t, -Math.PI / 2, Math.PI / 2, true); div.lineTo(sx + sw, this.cy + t); div.closePath();
    x.save(); x.shadowColor = 'rgba(20, 60, 120, 0.3)'; x.shadowBlur = s * 0.3; x.shadowOffsetY = s * 0.1;
    x.fillStyle = '#ffffff'; x.fill(div); x.restore();
    for (const sy2 of [-1, 1]) for (const sx2 of [-1, 1]) {
      const p = this.toScreen(sx2 * g.pegX, sy2 * g.bandOffset), pr = g.pegRadius * s * 1.25;
      const pg = x.createRadialGradient(p.x - pr * 0.4, p.y - pr * 0.4, pr * 0.1, p.x, p.y, pr);
      pg.addColorStop(0, '#ffffff'); pg.addColorStop(0.6, '#b8c6d6'); pg.addColorStop(1, '#6d7f93');
      x.fillStyle = pg; x.beginPath(); x.arc(p.x, p.y, pr, 0, Math.PI * 2); x.fill();
    }
  }

  /** Cover a rect with a texture, optionally rotated 90° so grain runs vertically. */
  private fillTexture(x: CanvasRenderingContext2D, img: HTMLImageElement, rx: number, ry: number, rw: number, rh: number, alpha: number, vertical: boolean) {
    if (!img.width) return;
    x.save();
    x.globalAlpha *= alpha;
    x.beginPath();
    x.rect(rx, ry, rw, rh);
    x.clip();
    if (vertical) {
      // One unbroken image across the whole area (rotated so grain runs lengthways): no tile seams.
      x.translate(rx + rw / 2, ry + rh / 2);
      x.rotate(Math.PI / 2);
      x.drawImage(img, -rh / 2, -rw / 2, rh, rw);
      x.restore();
      return;
    }
    const tile = Math.max(this.scale * 7, 260);
    for (let ty = ry; ty < ry + rh; ty += tile) for (let tx = rx; tx < rx + rw; tx += tile) x.drawImage(img, tx, ty, tile + 0.5, tile + 0.5);
    x.restore();
  }

  // ───────────────────────── pucks ─────────────────────────
  private puckSprite(colour: PuckColour): HTMLCanvasElement {
    const key = colour;
    const cached = this.sprites.get(key);
    if (cached) return cached;
    const r = this.g.r * this.scale * this.dpr;
    const pad = r * 0.6;
    const size = Math.ceil((r + pad) * 2);
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const x = c.getContext('2d')!;
    const m = size / 2;
    const white = colour === 'white';
    // body
    const body = x.createRadialGradient(m - r * 0.35, m - r * 0.4, r * 0.1, m, m, r);
    if (white) {
      body.addColorStop(0, '#ffffff');
      body.addColorStop(0.55, PALETTE.white);
      body.addColorStop(1, '#d9d2c2');
    } else if (colour === 'red') {
      body.addColorStop(0, '#ff8a7a');
      body.addColorStop(0.5, '#c0302a');
      body.addColorStop(1, '#6e1210');
    } else {
      body.addColorStop(0, '#4a4a4a');
      body.addColorStop(0.5, '#2a2a2a');
      body.addColorStop(1, '#101010');
    }
    x.fillStyle = body;
    x.beginPath();
    x.arc(m, m, r, 0, Math.PI * 2);
    x.fill();
    // outline
    x.lineWidth = Math.max(1, r * 0.07);
    x.strokeStyle = white ? 'rgba(32,32,32,0.85)' : 'rgba(0,0,0,0.9)';
    x.stroke();
    // groove ring
    x.lineWidth = Math.max(1, r * 0.06);
    x.strokeStyle = white ? 'rgba(120, 105, 85, 0.45)' : 'rgba(255,255,255,0.10)';
    x.beginPath();
    x.arc(m, m, r * 0.68, 0, Math.PI * 2);
    x.stroke();
    // inner disc
    const inner = x.createRadialGradient(m + r * 0.2, m + r * 0.2, r * 0.05, m, m, r * 0.62);
    inner.addColorStop(0, white ? 'rgba(0,0,0,0.0)' : 'rgba(255,255,255,0.0)');
    inner.addColorStop(1, white ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.05)');
    x.fillStyle = inner;
    x.beginPath();
    x.arc(m, m, r * 0.62, 0, Math.PI * 2);
    x.fill();
    // spin mark (a small inlaid gold dot) so rotation reads
    x.fillStyle = white ? 'rgba(201,154,69,0.85)' : 'rgba(201,154,69,0.75)';
    x.beginPath();
    x.arc(m + r * 0.42, m, r * 0.1, 0, Math.PI * 2);
    x.fill();
    this.sprites.set(key, c);
    return c;
  }

  private gloss(x: CanvasRenderingContext2D, px: number, py: number, r: number, colour: PuckColour) {
    // Fixed highlight (light source stays put while the puck spins)
    const hg = x.createRadialGradient(px - r * 0.38, py - r * 0.45, 0, px - r * 0.3, py - r * 0.35, r * 0.75);
    hg.addColorStop(0, colour === 'white' ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.35)');
    hg.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = hg;
    x.beginPath();
    x.arc(px, py, r * 0.97, 0, Math.PI * 2);
    x.fill();
    // thin rim light on the lit edge, fixed to the light like the highlight
    x.strokeStyle = colour === 'white' ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.22)';
    x.lineWidth = Math.max(1, r * 0.07);
    x.lineCap = 'round';
    x.beginPath();
    x.arc(px, py, r * 0.9, Math.PI * 1.05, Math.PI * 1.55);
    x.stroke();
  }

  // ───────────────────────── frame ─────────────────────────
  draw(state: FrameState) {
    const x = this.ctx;
    const d = this.dpr;
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.drawImage(this.staticLayer, 0, 0);
    x.setTransform(d, 0, 0, d, 0, 0);
    const s = this.scale;
    const r = this.g.r * s;
    const now = state.time;
    if (state.extras) this.drawExtras(x, state.extras, now);

    // effects under pucks
    this.effects = this.effects.filter((e) => now - e.t0 < e.life);
    for (const e of this.effects) {
      const k = (now - e.t0) / e.life;
      const p = this.toScreen(e.x, e.y);
      if (e.kind === 'ring') {
        x.strokeStyle = `rgba(255, 244, 220, ${(1 - k) * 0.5 * e.strength})`;
        x.lineWidth = 2;
        x.beginPath();
        x.arc(p.x, p.y, r * (0.3 + k * 0.9), 0, Math.PI * 2);
        x.stroke();
      } else {
        if (k < 0.5) {
          const gr = r * (1.2 + k * 2.4);
          const fg = x.createRadialGradient(p.x, p.y, r * 0.4, p.x, p.y, gr);
          fg.addColorStop(0, `rgba(255, 222, 150, ${(0.5 - k) * 0.9})`);
          fg.addColorStop(1, 'rgba(255, 222, 150, 0)');
          x.fillStyle = fg;
          x.beginPath();
          x.arc(p.x, p.y, gr, 0, Math.PI * 2);
          x.fill();
        }
        x.strokeStyle = `rgba(201, 154, 69, ${(1 - k) * 0.9})`;
        x.lineWidth = 3 * (1 - k) + 1;
        x.beginPath();
        x.arc(p.x, p.y, r * (1 + k * 1.6), 0, Math.PI * 2);
        x.stroke();
      }
    }

    // motion streaks behind fast pucks (from last frame's position; no blur filters)
    const calm = reducedMotion();
    for (const p of state.pucks) {
      const sp = this.toScreen(p.x, p.y);
      const prev = this.lastPos.get(p.id);
      this.lastPos.set(p.id, sp);
      if (calm || !prev || p.held) continue;
      const dx = sp.x - prev.x, dy = sp.y - prev.y;
      const len = Math.hypot(dx, dy);
      if (len < r * 0.22 || len > r * 6) continue;
      const k = Math.min(1, (len - r * 0.22) / (r * 1.2));
      const tail = { x: sp.x - (dx / len) * Math.min(r * 4, len * 3.2), y: sp.y - (dy / len) * Math.min(r * 4, len * 3.2) };
      const tg = x.createLinearGradient(tail.x, tail.y, sp.x, sp.y);
      const rgb = p.colour === 'white' ? '255, 246, 228' : '40, 26, 18';
      tg.addColorStop(0, `rgba(${rgb}, 0)`);
      tg.addColorStop(1, `rgba(${rgb}, ${(p.colour === 'white' ? 0.5 : 0.32) * k})`);
      x.strokeStyle = tg;
      x.lineCap = 'round';
      x.lineWidth = r * 1.5;
      x.beginPath();
      x.moveTo(tail.x, tail.y);
      x.lineTo(sp.x, sp.y);
      x.stroke();
    }
    if (this.lastPos.size > state.pucks.length) {
      const live = new Set(state.pucks.map((p) => p.id));
      for (const id of this.lastPos.keys()) if (!live.has(id)) this.lastPos.delete(id);
    }

    // shadows
    for (const p of state.pucks) {
      const sp = this.toScreen(p.x, p.y);
      const lift = p.held ? 0.22 : 0.1;
      x.fillStyle = p.held ? 'rgba(30,15,5,0.32)' : 'rgba(30,15,5,0.38)';
      x.beginPath();
      x.ellipse(sp.x + r * lift, sp.y + r * (lift + 0.08), r * (p.held ? 1.08 : 1.02), r * (p.held ? 1.04 : 0.98), 0, 0, Math.PI * 2);
      x.fill();
    }

    // grab hints
    const pulse = 0.5 + 0.5 * Math.sin(now * 4);
    for (const p of state.pucks) {
      if (!p.grabbable || p.held) continue;
      const side: Side = p.y > 0 ? 'bottom' : 'top';
      if (!state.hintSides.includes(side)) continue;
      const sp = this.toScreen(p.x, p.y);
      x.strokeStyle = `rgba(201, 154, 69, ${0.35 + pulse * 0.45})`;
      x.lineWidth = 2.5;
      x.beginPath();
      x.arc(sp.x, sp.y, r * (1.18 + pulse * 0.1), 0, Math.PI * 2);
      x.stroke();
    }

    // pucks
    for (const p of state.pucks) {
      const sp = this.toScreen(p.x, p.y);
      const spr = this.puckSprite(p.colour);
      const size = spr.width / d;
      const scaleUp = p.held ? 1.04 : 1;
      x.save();
      x.translate(sp.x, sp.y);
      x.rotate(p.angle);
      x.scale(scaleUp, scaleUp);
      x.drawImage(spr, -size / 2, -size / 2, size, size);
      x.restore();
      this.gloss(x, sp.x, sp.y, r * scaleUp, p.colour);
    }

    // dust / sparkle motes (eased drift, fade out)
    if (this.motes.length) {
      this.motes = this.motes.filter((m) => now - m.t0 < m.life);
      for (const m of this.motes) {
        const t = now - m.t0;
        const k = t / m.life;
        const ease = t * (1 - k * 0.5);
        const mp = this.toScreen(m.x + m.vx * ease, m.y + m.vy * ease);
        x.fillStyle = m.gold ? `rgba(255, 214, 120, ${(1 - k) * 0.95})` : `rgba(255, 238, 205, ${(1 - k) * 0.7})`;
        x.beginPath();
        x.arc(mp.x, mp.y, Math.max(0.8, r * m.size * (m.gold ? 1 - k * 0.5 : 1)), 0, Math.PI * 2);
        x.fill();
      }
    }

    // bands (after pucks: the rubber hugs the puck's back edge)
    for (const side of ['top', 'bottom'] as Side[]) {
      const shape = bandShape(this.g, side, state.pucks.map((p) => ({ x: p.x, y: p.y })));
      const L = this.toScreen(shape.left.x, shape.left.y);
      const Rr = this.toScreen(shape.right.x, shape.right.y);
      x.lineCap = 'round';
      const width = Math.max(2, s * 0.11 * (1 - Math.min(shape.stretch, 2) * 0.12));
      const strokeBand = (color: string, w: number, dy: number) => {
        x.strokeStyle = color;
        x.lineWidth = w;
        x.beginPath();
        x.moveTo(L.x, L.y + dy);
        if (shape.wrap) {
          const w0 = shape.wrap;
          const tl = this.toScreen(w0.tl.x, w0.tl.y);
          const tr = this.toScreen(w0.tr.x, w0.tr.y);
          const c = this.toScreen(w0.c.x, w0.c.y);
          x.lineTo(tl.x, tl.y + dy);
          x.arc(c.x, c.y + dy, w0.r * s, w0.a0, w0.a1, w0.anticlockwise);
          x.lineTo(tr.x, tr.y + dy);
        }
        x.lineTo(Rr.x, Rr.y + dy);
        x.stroke();
      };
      strokeBand('rgba(0,0,0,0.28)', width, s * 0.08);
      strokeBand('#2b1d17', width, 0);
      strokeBand('rgba(255,255,255,0.16)', Math.max(1, width * 0.3), -width * 0.2);
    }

    // aim indicators
    for (const aim of state.aims) this.drawAim(x, aim, state.pucks.find((p) => p.id === aim.puckId));
    this.drawPower(x, state);
  }

  /** Mini-game layer: pockets and holes (dark wells), numbered targets (rings), bars and bumpers. */
  private drawExtras(x: CanvasRenderingContext2D, e: MiniExtras, now: number) {
    const s = this.scale;
    for (const z of e.zones) {
      const p = this.toScreen(z.x, z.y);
      const r = z.r * s;
      if (z.kind === 'target') {
        const pulse = reducedMotion() ? 0 : 0.04 * Math.sin(now * 3 + z.x);
        const rr = r * (1 + pulse);
        x.fillStyle = 'rgba(255, 246, 228, 0.86)';
        x.beginPath(); x.arc(p.x, p.y, rr, 0, Math.PI * 2); x.fill();
        x.strokeStyle = '#b8322b'; x.lineWidth = Math.max(2, rr * 0.16);
        x.beginPath(); x.arc(p.x, p.y, rr * 0.86, 0, Math.PI * 2); x.stroke();
        x.beginPath(); x.arc(p.x, p.y, rr * 0.5, 0, Math.PI * 2); x.stroke();
        x.fillStyle = '#3a1c10';
        x.font = `800 ${Math.round(rr * 0.78)}px "BT Emoji", Manrope, system-ui, sans-serif`;
        x.textAlign = 'center'; x.textBaseline = 'middle';
        x.fillText(z.label ?? '', p.x, p.y + rr * 0.04);
        continue;
      }
      // pocket / hole: a dark well with a brass rim
      const well = x.createRadialGradient(p.x, p.y - r * 0.2, r * 0.1, p.x, p.y, r);
      well.addColorStop(0, '#050302');
      well.addColorStop(0.8, '#1a0f08');
      well.addColorStop(1, '#3b2414');
      x.fillStyle = well;
      x.beginPath(); x.arc(p.x, p.y, r, 0, Math.PI * 2); x.fill();
      x.strokeStyle = z.kind === 'hole' ? PALETTE.gold : 'rgba(201, 154, 69, 0.75)';
      x.lineWidth = Math.max(2, r * 0.12);
      x.beginPath(); x.arc(p.x, p.y, r, 0, Math.PI * 2); x.stroke();
      if (z.kind === 'hole' && !reducedMotion()) {
        x.strokeStyle = `rgba(201, 154, 69, ${0.25 + 0.25 * Math.sin(now * 3)})`;
        x.lineWidth = 2;
        x.beginPath(); x.arc(p.x, p.y, r * 1.3, 0, Math.PI * 2); x.stroke();
      }
    }
    for (const o of e.obstacles) {
      const p = this.toScreen(o.x, o.y);
      x.save();
      x.translate(p.x, p.y);
      x.fillStyle = 'rgba(20, 10, 4, 0.35)';
      if (o.kind === 'circle') {
        const r = o.r * s;
        x.beginPath(); x.arc(r * 0.12, r * 0.16, r, 0, Math.PI * 2); x.fill();
        const g = x.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r);
        g.addColorStop(0, '#e9c886'); g.addColorStop(0.6, PALETTE.gold); g.addColorStop(1, '#6d4c1c');
        x.fillStyle = g;
        x.beginPath(); x.arc(0, 0, r, 0, Math.PI * 2); x.fill();
      } else {
        x.rotate(((o.angle ?? 0) * Math.PI) / 180);
        const w = o.hw * s, h = o.hh * s;
        x.fillRect(-w + h * 0.3, -h + h * 0.5, w * 2, h * 2);
        const g = x.createLinearGradient(0, -h, 0, h);
        g.addColorStop(0, '#6a4128'); g.addColorStop(1, PALETTE.darkWalnut);
        x.fillStyle = g;
        x.beginPath();
        x.roundRect(-w, -h, w * 2, h * 2, Math.min(h, 6));
        x.fill();
        x.strokeStyle = 'rgba(201, 154, 69, 0.55)'; x.lineWidth = 1;
        x.stroke();
      }
      x.restore();
    }
  }

  /** Power-up orb, a frost veil over a frozen half and a warm edge on a turbo half. */
  private drawPower(x: CanvasRenderingContext2D, state: FrameState) {
    const s = this.scale, g = this.g, now = state.time;
    const sx = this.cx - g.halfW * s, sw = g.halfW * 2 * s, hh = g.halfH * s;
    for (const side of state.frozenSides ?? []) {
      x.fillStyle = 'rgba(170, 220, 255, 0.28)';
      x.fillRect(sx, side === 'top' ? this.cy - hh : this.cy, sw, hh);
    }
    for (const side of state.turboSides ?? []) {
      x.strokeStyle = `rgba(255, 170, 40, ${0.5 + 0.3 * Math.sin(now * 10)})`;
      x.lineWidth = s * 0.12;
      x.strokeRect(sx + s * 0.1, side === 'top' ? this.cy - hh + s * 0.1 : this.cy + s * 0.1, sw - s * 0.2, hh - s * 0.2);
    }
    const o = state.orb;
    if (!o) return;
    const p = this.toScreen(o.x, o.y);
    const r = 0.55 * s * (1 + 0.08 * Math.sin(now * 6));
    const col = o.kind === 'turbo' ? ['#fff2c4', '#ffb21e', 'rgba(255,170,30,0)'] : ['#ffffff', '#6fd0ff', 'rgba(90,190,255,0)'];
    const halo = x.createRadialGradient(p.x, p.y, r * 0.3, p.x, p.y, r * 2);
    halo.addColorStop(0, col[1]); halo.addColorStop(1, col[2]);
    x.fillStyle = halo; x.beginPath(); x.arc(p.x, p.y, r * 2, 0, Math.PI * 2); x.fill();
    const core = x.createRadialGradient(p.x - r * 0.3, p.y - r * 0.3, r * 0.1, p.x, p.y, r);
    core.addColorStop(0, col[0]); core.addColorStop(1, col[1]);
    x.fillStyle = core; x.beginPath(); x.arc(p.x, p.y, r, 0, Math.PI * 2); x.fill();
    x.fillStyle = o.kind === 'turbo' ? '#5a3300' : '#0b3a5c';
    x.font = `700 ${Math.round(r * 1.1)}px "BT Emoji", system-ui, sans-serif`;
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(o.kind === 'turbo' ? '⚡' : '❄', p.x, p.y + r * 0.05);
  }

  private drawAim(x: CanvasRenderingContext2D, aim: RenderAim, puck?: RenderPuck) {
    if (!puck) return;
    const s = this.scale;
    const r = this.g.r * s;
    const c = this.toScreen(puck.x, puck.y);
    const shot = aim.shot;
    // power ring
    const col = shot.valid ? lerpColour([201, 154, 69], [190, 70, 40], shot.power) : [150, 140, 120];
    x.lineWidth = Math.max(3, s * 0.12);
    x.strokeStyle = 'rgba(0,0,0,0.25)';
    x.beginPath();
    x.arc(c.x, c.y, r * 1.32, 0, Math.PI * 2);
    x.stroke();
    x.strokeStyle = `rgb(${col.join(',')})`;
    x.beginPath();
    const start = -Math.PI / 2;
    x.arc(c.x, c.y, r * 1.32, start, start + Math.PI * 2 * Math.max(0.02, shot.valid ? shot.power : shot.pull / 0.25 * 0.02));
    x.stroke();
    if (!shot.valid) return;
    // direction guide
    const pts = aim.guide.length ? aim.guide : [puck, { x: puck.x + shot.dir.x * 3, y: puck.y + shot.dir.y * 3 }];
    x.save();
    x.setLineDash([s * 0.18, s * 0.22]);
    x.lineDashOffset = -performance.now() / 30;
    x.lineWidth = Math.max(2, s * 0.07);
    x.strokeStyle = `rgba(${col.join(',')}, 0.9)`;
    x.beginPath();
    const p0 = this.toScreen(puck.x + shot.dir.x * this.g.r * 1.5, puck.y + shot.dir.y * this.g.r * 1.5);
    x.moveTo(p0.x, p0.y);
    for (let i = 1; i < pts.length; i++) {
      const p = this.toScreen(pts[i].x, pts[i].y);
      x.lineTo(p.x, p.y);
    }
    x.stroke();
    x.restore();
    // arrow head
    const tip = this.toScreen(puck.x + shot.dir.x * (this.g.r * 1.5 + 0.9 + shot.power * 1.3), puck.y + shot.dir.y * (this.g.r * 1.5 + 0.9 + shot.power * 1.3));
    const ang = Math.atan2(shot.dir.y, shot.dir.x);
    x.fillStyle = `rgb(${col.join(',')})`;
    x.beginPath();
    x.moveTo(tip.x + Math.cos(ang) * s * 0.35, tip.y + Math.sin(ang) * s * 0.35);
    x.lineTo(tip.x + Math.cos(ang + 2.5) * s * 0.3, tip.y + Math.sin(ang + 2.5) * s * 0.3);
    x.lineTo(tip.x + Math.cos(ang - 2.5) * s * 0.3, tip.y + Math.sin(ang - 2.5) * s * 0.3);
    x.closePath();
    x.fill();
    // power label
    x.font = `700 ${Math.round(s * 0.42)}px "BT Emoji", Manrope, system-ui, sans-serif`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.save();
    const back = aim.side === 'bottom' ? 1 : -1;
    x.translate(c.x, c.y + back * r * 2.05);
    if (aim.side === 'top') x.rotate(Math.PI);
    x.fillStyle = 'rgba(0,0,0,0.45)';
    x.fillText(`${Math.round(shot.power * 100)}%`, 1, 1);
    x.fillStyle = PALETTE.cream;
    x.fillText(`${Math.round(shot.power * 100)}%`, 0, 0);
    x.restore();
  }
}

function lerpColour(a: number[], b: number[], t: number) {
  return a.map((v, i) => Math.round(v + (b[i] - v) * t));
}

function roundRect(x: CanvasRenderingContext2D, rx: number, ry: number, w: number, h: number, r: number) {
  x.beginPath();
  x.roundRect(rx, ry, w, h, r);
}
