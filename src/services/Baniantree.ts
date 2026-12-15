/**
 * Baniantree account (games.baniantreee.com). When Sling Puck runs inside the
 * games site, the SDK sends trophies, the number of AI wins as the best score
 * and the stats line to the player's account. On its own the SDK keeps them in
 * this browser. Everything is optional: without the SDK the game is unchanged.
 */
import { EMPTY_STATS, type Stats } from './SaveManager';

interface BaniantreeSDK {
  ready(): Promise<{ embedded: boolean }>;
  trophy(id: string, title: string, emoji: string): Promise<unknown>;
  score(n: number): Promise<unknown>;
  save(data: unknown): Promise<unknown>;
  load(): Promise<unknown>;
}
const sdk = () => (window as unknown as { Baniantree?: BaniantreeSDK }).Baniantree;

export function award(id: string, title: string, emoji: string) {
  try { sdk()?.trophy(id, title, emoji).catch(() => {}); } catch { /* optional */ }
}

export const aiWins = (s: Stats) => s.wins.easy + s.wins.medium + s.wins.hard;

export function btScore(n: number) {
  try { if (n > 0) sdk()?.score(n).catch(() => {}); } catch { /* optional */ }
}

let cloudReady = false;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Debounced cloud copy of the stats; only after the first load inside the games site. */
export function cloudSave(stats: Stats) {
  if (!cloudReady) return;
  clearTimeout(timer);
  const snap = { v: 1, ...JSON.parse(JSON.stringify(stats)) as Stats };
  timer = setTimeout(() => { try { sdk()?.save(snap).catch(() => {}); } catch { /* optional */ } }, 1500);
}

const num = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : 0);

/** Merge the account copy into local stats by taking the max (never lowers local progress). */
function merge(stats: Stats, d: Record<string, unknown>) {
  stats.played = Math.max(stats.played, num(d.played));
  stats.draws = Math.max(stats.draws, num(d.draws));
  const w = (d.wins ?? {}) as Record<string, unknown>;
  for (const k of Object.keys(EMPTY_STATS.wins) as (keyof Stats['wins'])[]) stats.wins[k] = Math.max(stats.wins[k], num(w[k]));
  const l = (d.losses ?? {}) as Record<string, unknown>;
  for (const k of Object.keys(EMPTY_STATS.losses) as (keyof Stats['losses'])[]) stats.losses[k] = Math.max(stats.losses[k], num(l[k]));
  const f = num(d.fastestWin);
  if (f > 0 && (!stats.fastestWin || f < stats.fastestWin)) stats.fastestWin = f;
}

/** Start once the async SDK script is there; `apply` saves locally and refreshes the menu. */
export function initCloud(stats: () => Stats, apply: () => void) {
  const run = async () => {
    try {
      const s = sdk();
      if (!s || !(await s.ready()).embedded) return;
      const d = await s.load();
      if (d && typeof d === 'object' && (d as { v?: unknown }).v === 1) merge(stats(), d as Record<string, unknown>);
      cloudReady = true;
      apply();
      btScore(aiWins(stats()));
    } catch { /* optional */ }
  };
  try {
    if (sdk()) run();
    else document.getElementById('btsdk')?.addEventListener('load', run);
  } catch { /* optional */ }
}
