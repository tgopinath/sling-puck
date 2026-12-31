import { account, BOARDS, formatValue, sdkLocalBest, topScores, type BoardInfo, type Entry, type Period } from '../services/Leaderboard';

const $ = (id: string) => document.getElementById(id)!;
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const PERIOD: Record<Period, string> = { day: 'Today', week: 'This week', all: 'All time' };
const SITE = 'https://games.baniantreee.com/games/sling-puck';

/**
 * The Leaderboards screen: board chips, Today / This week / All time, the top 50
 * with your row highlighted (and your rank under the list when you're further down).
 * Offline, or without the SDK, it shows this device's best and a friendly note.
 */
export class RanksView {
  private board: BoardInfo = BOARDS[0];
  private period: Period = 'all';
  private seq = 0;

  /** deviceBest: the game's own all-time bests, used when the SDK has none. */
  constructor(private deviceBest: (b: BoardInfo['id']) => number | null, private click: () => void) {
    $('ranks-boards').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-board]');
      if (!b) return;
      this.click();
      this.board = BOARDS.find((x) => x.id === b.dataset.board) ?? BOARDS[0];
      if (!this.board.periods.includes(this.period)) this.period = this.board.periods[this.board.periods.length - 1];
      void this.load();
    });
    $('ranks-periods').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-period]');
      if (!b) return;
      this.click();
      this.period = b.dataset.period as Period;
      void this.load();
    });
    $('ranks-list').addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('[data-retry]')) { this.click(); void this.load(); }
    });
    window.addEventListener('online', () => { if (!$('screen-ranks').hidden) void this.load(); });
  }

  async open() {
    const a = await account();
    $('ranks-who').innerHTML = a?.embedded
      ? `${a.player?.name ? `Playing as <b>${esc(a.player.name)}</b>. ` : ''}Your bests post to your Baniantree account.${a.player?.guest !== false ? ' Sign in on the games site to show your name.' : ''}`
      : `Your bests post to the global boards as a guest from this device. Play on <a href="${SITE}" target="_blank" rel="noopener">games.baniantreee.com</a> and sign in to show your name.`;
    await this.load();
  }

  private chrome() {
    $('ranks-boards').innerHTML = BOARDS.map((b) => `<button class="chip ${b.id === this.board.id ? 'on' : ''}" role="tab" aria-selected="${b.id === this.board.id}" data-board="${b.id}">${b.label}</button>`).join('');
    $('ranks-boards').querySelector<HTMLElement>('.chip.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const ps = this.board.periods;
    $('ranks-periods').hidden = ps.length < 2;
    $('ranks-periods').innerHTML = ps.map((p) => `<button class="chip ${p === this.period ? 'on' : ''}" role="tab" aria-selected="${p === this.period}" data-period="${p}">${PERIOD[p]}</button>`).join('');
    $('ranks-sub').textContent = `${this.board.sub}.${this.period === 'day' ? ' Starts fresh at midnight your time.' : this.period === 'week' ? ' Weeks run Monday to Sunday.' : ''}${this.board.unit === 'ms' ? ' Counts on the standard table: Colour race, no clock, normal speed, no extras.' : ''}`;
  }

  private async load() {
    const my = ++this.seq;
    this.chrome();
    const list = $('ranks-list');
    list.innerHTML = '<p class="hint center">Loading…</p>';
    const res = navigator.onLine === false ? null : await topScores(this.board.id, this.period);
    if (my !== this.seq) return;
    if (!res || !res.online) {
      const best = sdkLocalBest(this.board.id, this.period) ?? (this.period === 'all' ? this.deviceBest(this.board.id) : null);
      list.innerHTML = `<div class="lb-note"><b>You're offline</b>${best != null ? `<b class="big">${esc(formatValue(this.board, best))}</b><p>Your best on this device${this.period === 'all' ? '' : ' ' + PERIOD[this.period].toLowerCase()}.</p>` : ''}<p>Scores are kept on this device and post to the global boards when you're back online.</p><button class="chip" data-retry>Try again</button></div>`;
      return;
    }
    if (!res.entries.length) {
      list.innerHTML = `<div class="lb-note"><b>${this.period === 'day' ? 'No scores today' : this.period === 'week' ? 'No scores this week' : 'No scores yet'}</b><p>Set one and be first on the board.</p></div>`;
      return;
    }
    const mine = res.entries.some((e) => e.mine);
    const rows = res.entries.map((e) => this.row(e));
    if (!mine && res.me) rows.push('<li class="lb-gap" aria-hidden="true">⋯</li>', this.row({ rank: res.me.rank, uid: 'me', name: 'You', photo: null, value: res.me.value, mine: true }));
    list.innerHTML = `<ol class="lb-list">${rows.join('')}</ol>`;
  }

  private row(e: Entry) {
    let h = 0;
    for (const c of e.name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    const av = e.photo
      ? `<img class="lb-av" src="${esc(e.photo)}" alt="" width="34" height="34" referrerpolicy="no-referrer">`
      : `<span class="lb-av" aria-hidden="true" style="background:${e.mine ? 'var(--gold)' : `hsl(${h % 360} 45% 40%)`}">${esc((e.name.replace(/^Player /, '').trim()[0] ?? '?').toUpperCase())}</span>`;
    return `<li class="lb-row ${e.mine ? 'mine' : ''} ${e.rank <= 3 ? 'top' + e.rank : ''}"${e.mine ? ' aria-current="true"' : ''}><span class="lb-pos">${e.rank}</span>${av}<span class="lb-name">${esc(e.name)}</span>${e.mine ? '<span class="lb-you">You</span>' : ''}<span class="lb-val">${esc(formatValue(this.board, e.value))}</span></li>`;
  }
}
