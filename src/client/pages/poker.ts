import type { MeResponse, PokerState, Seat, SeatLastAction } from '../../server/http/contract-types';
import { api } from '../common/api';
import { initPage, updateTopbar } from '../common/topbar';
import { connectSocket } from '../common/socket';
import { confirmDialog } from '../common/dialog';
import { toast } from '../common/toast';
import { $, esc, fmt, signed, ServerTime } from '../common/format';

const roomId = location.pathname.split('/').pop()!;
const SLOTS: [number, number][] = [[50, 88], [17, 82], [4, 50], [15, 16], [38, 7], [62, 7], [85, 16], [96, 50], [83, 82]];
const STREET_CN: Record<string, string> = { preflop: '翻牌前', flop: '翻牌', turn: '转牌', river: '河牌', showdown: '摊牌' };
const SUIT: Record<string, [string, string, boolean]> = { s: ['♠', '黑桃', false], h: ['♥', '红桃', true], d: ['♦', '方块', true], c: ['♣', '梅花', false] };
const RANK_CN: Record<string, string> = {
  'straight-flush': '同花顺', 'four-of-a-kind': '四条', 'full-house': '葫芦', flush: '同花', straight: '顺子',
  'three-of-a-kind': '三条', 'two-pair': '两对', 'one-pair': '一对', 'high-card': '高牌',
};

let st: PokerState | null = null;
let me: MeResponse | null = null;
const clock = new ServerTime();
let raiseTo = 0;
let raiseKey = '';
let lastHandSeen = 0;
let wasDisconnected = new Set<string>();

function cardName(c: string): string {
  const r = c[0] === 'T' ? '10' : c[0];
  return SUIT[c[1]][1] + r;
}

function cardHtml(c: string | null | '?', cls = ''): string {
  if (c === null) return `<span class="card-c ph ${cls}" aria-hidden="true"></span>`;
  if (c === '?') return `<span class="card-c back ${cls}" role="img" aria-label="牌背"></span>`;
  const [sym, , red] = SUIT[c[1]];
  return `<span class="card-c ${red ? 'red ' : ''}${cls}" role="img" aria-label="${cardName(c)}">${c[0] === 'T' ? '10' : c[0]}<span class="s" aria-hidden="true">${sym}</span></span>`;
}

function actionText(a: SeatLastAction | null): string {
  if (!a) return '';
  if (a.auto === 'timeout') return a.action === 'check' ? '超时自动过牌' : '超时自动弃牌';
  if (a.auto === 'left') return '离开（按弃牌）';
  switch (a.action) {
    case 'fold': return '弃牌';
    case 'check': return '过牌';
    case 'call': return `跟注 ${fmt(a.amount ?? 0)}`;
    case 'raise': return `加注到 ${fmt(a.amount ?? 0)}`;
    case 'allin': return `全下 ${fmt(a.amount ?? 0)}`;
    case 'sb': return `小盲 ${fmt(a.amount ?? 0)}`;
    case 'bb': return `大盲 ${fmt(a.amount ?? 0)}`;
  }
}

function mySeat(): number {
  return st?.you.seat ?? 0;
}

function slotOf(seat: number): [number, number] {
  return SLOTS[(seat - mySeat() + 9) % 9];
}

// ---------- 牌桌 ----------
function seatHtml(s: Seat): string {
  const state = st!;
  const h = state.hand;
  const [x, y] = slotOf(s.seat);
  const top = y < 40;
  const isMe = s.seat === mySeat();
  const finished = !!state.lastHandResult && h?.handNo === state.lastHandResult.handNo;
  const turn = !!h && !finished && h.toActSeat === s.seat;
  let cls = 'seat' + (turn ? ' turn' : '') + (s.folded ? ' folded' : '');
  if (s.inHand === false && h) cls += '';
  let tags = '';
  if (h && s.inHand) {
    if (h.dealerSeat === s.seat) tags += ' <span class="dealer" title="庄家">庄</span>';
    if (h.smallBlindSeat === s.seat) tags += ' <span class="pos-tag">小盲</span>';
    if (h.bigBlindSeat === s.seat) tags += ' <span class="pos-tag">大盲</span>';
  }
  if (s.kind === 'bot') tags += ' <span class="ai-tag">电脑</span>';
  if (!s.connected) tags += ' <span class="tag red" style="font-size:10px;padding:0 4px">掉线</span>';
  if (s.isOwner) tags += ' <span class="pos-tag" title="房主">房主</span>';

  let cards = '';
  if (s.inHand && !s.folded) {
    const best = finished ? state.lastHandResult!.winners.find((w) => w.seat === s.seat)?.bestCards ?? [] : [];
    cards = s.holeCards ? s.holeCards.map((c) => cardHtml(c, 'sm' + (best.includes(c) ? ' hl' : ''))).join('') : cardHtml('?', 'sm') + cardHtml('?', 'sm');
  }
  const stack = state.status === 'waiting' || !s.inHand ? '' : `<div class="stack" data-testid="seat-stack">本手剩余 ${fmt(s.stack)}</div>`;
  const bal =
    s.kind === 'bot'
      ? '<div class="bal" data-testid="seat-balance">电脑玩家，不计余额</div>'
      : `<div class="bal" data-testid="seat-balance">余额 <span class="${(s.chipBalance ?? 0) < 0 ? 'neg' : ''}">${fmt(s.chipBalance ?? 0)}</span></div>`;
  let status = '';
  if (s.waitingForNextHand) status = '<span class="wait">已入座，下一手开始参加</span>';
  else if (finished && s.inHand) {
    const w = state.lastHandResult!.winners.find((x) => x.seat === s.seat);
    const rv = state.lastHandResult!.revealed.find((r) => r.seat === s.seat);
    status = w ? `<span class="pos">赢得 ${fmt(w.amount)}</span>` : s.folded ? actionText(s.lastAction) : '未赢';
    if (rv) status += ` · ${RANK_CN[rv.rank]}`;
  } else if (turn) status = !s.connected ? '<span style="color:#ff9b9b">掉线，等待超时…</span>' : isMe ? '轮到你' : '思考中…';
  else if (s.inHand) status = actionText(s.lastAction);
  else if (state.status === 'waiting') status = s.kind === 'bot' ? '已就座' : s.isOwner ? '房主' : '等待开始';
  const tmr = turn && h!.actionDeadline ? `<div class="tmr"><i data-deadline="${h!.actionDeadline}" style="width:100%"></i></div>` : '';
  const bet = s.inHand && s.streetBet > 0 && !finished ? `<div class="bet" style="${top ? 'bottom:-26px' : 'top:-28px'}">${fmt(s.streetBet)}</div>` : '';
  const x2 = state.status === 'waiting' && state.youAreOwner && s.kind === 'bot' ? `<button type="button" class="x-btn" title="移除电脑玩家" aria-label="移除电脑玩家" data-remove="${s.seat}">✕</button>` : '';
  return (
    `<div class="${cls}" role="group" aria-label="${esc(s.username)}" data-seat="${s.seat}" style="left:${x}%;top:${y}%">` +
    `<div class="cards">${cards}</div><div class="box">${x2}` +
    `<div class="nm"><span class="avatar${s.kind === 'bot' ? ' ai' : ''}" style="width:22px;height:22px;font-size:11px" aria-hidden="true">${esc([...s.username][0] ?? '?')}</span>${esc(s.username)}${isMe ? '（我）' : ''}${tags}</div>` +
    `${stack}${bal}<div class="st" data-testid="seat-status">${status}</div>${tmr}</div>${bet}</div>`
  );
}

function renderTable(): void {
  const s = st!;
  let h = '<div class="felt"></div><div class="center" id="center"></div>';
  s.seats.forEach((seat, i) => {
    if (seat) h += seatHtml(seat);
    else if (s.status === 'waiting') {
      const [x, y] = slotOf(i);
      h +=
        `<div class="seat" role="group" aria-label="空座位 ${i + 1}" data-seat="${i}" style="left:${x}%;top:${y}%"><div class="empty-seat">空座位` +
        (s.youAreOwner ? `<br><button type="button" data-add="${i}">+ 加入电脑玩家</button>` : '') +
        '</div></div>';
    }
  });
  $('table').innerHTML = h;
  $('table').querySelectorAll<HTMLButtonElement>('[data-add]').forEach((b) => b.addEventListener('click', () => void addBot(Number(b.dataset.add))));
  $('table').querySelectorAll<HTMLButtonElement>('[data-remove]').forEach((b) => b.addEventListener('click', () => void removeBot(Number(b.dataset.remove))));
  const n = s.seats.filter(Boolean).length;
  $('seat-count').textContent = `在座 ${n} / 9 人`;
  renderCenter();
}

function renderCenter(): void {
  const s = st!;
  const c = document.getElementById('center');
  if (!c) return;
  const h = s.hand;
  if (s.status === 'waiting' && !h) {
    c.innerHTML =
      '<div class="street">等待开始</div><div class="hint">至少 2 人（真人或电脑）才能开始，最多 9 人。<br>' +
      (s.youAreOwner ? '空座位可以加入电脑玩家补位，其他玩家也可以从大厅加入。' : `等待房主 ${esc(s.ownerUsername)} 开始。`) +
      '</div>' + resultHtml();
    return;
  }
  if (!h) {
    c.innerHTML = '';
    return;
  }
  const res = s.lastHandResult && s.lastHandResult.handNo === h.handNo ? s.lastHandResult : null;
  const win = res?.showdown ? res.winners.flatMap((w) => w.bestCards ?? []) : [];
  let bd = '';
  for (let k = 0; k < 5; k++) {
    const card = h.board[k] ?? null;
    bd += card ? cardHtml(card, win.includes(card) ? 'hl' : win.length ? 'dim' : '') : cardHtml(null);
  }
  const street = res ? '本手结束' : STREET_CN[h.street];
  c.innerHTML =
    `<div class="street" data-testid="hand-info">第 ${h.handNo} 手 · ${street}</div>` +
    `<div class="board-cards" data-testid="board">${bd}</div>` +
    (res ? resultHtml() : `<div class="pot" data-testid="pot">底池 ${fmt(h.pot)}</div>`);
}

function resultHtml(): string {
  const s = st!;
  const r = s.lastHandResult;
  if (!r) return '';
  if (s.hand && s.hand.handNo !== r.handNo) return '';
  const names = r.winners.map((w) => esc(w.username)).join('、');
  const rank = r.winners[0]?.rank ? RANK_CN[r.winners[0].rank] : '';
  const title = !r.showdown
    ? `${names} 赢得底池 ${fmt(r.pot)}（其他玩家都已弃牌）`
    : r.winners.length > 1
      ? `平局：${names} 以${rank}平分底池 ${fmt(r.pot)}`
      : `${names} 以${rank}赢得底池 ${fmt(r.pot)}`;
  let h = `<div class="result" role="status" data-testid="hand-result"><h3>${title}</h3>`;
  if (r.you?.participated) {
    const d = r.you.delta;
    h +=
      `<div>你本手 ${d > 0 ? `<span class="pos">${signed(d)}</span>` : d < 0 ? `<span class="neg">${signed(d)}</span>` : '±0'}` +
      `，筹码余额 ${fmt(r.you.balanceBefore)} → <b class="${r.you.balanceAfter < 0 ? 'neg' : ''}">${fmt(r.you.balanceAfter)}</b>` +
      (r.you.balanceAfter < 0 ? '<div class="small" style="color:#8b92b8">余额为负也能照常参加下一手，下一手仍按 1,000 额度参加。</div>' : '') +
      '</div>';
  } else if (r.you) {
    h += '<div class="small muted">你没有参加这一手。</div>';
  }
  if (s.nextHandAt) h += '<div class="small" style="margin-top:6px;color:#8b92b8"><b data-testid="next-hand-seconds"></b> 秒后自动开始下一手</div>';
  else if (s.status === 'waiting') h += '<div class="small" style="margin-top:6px;color:#8b92b8">在座不足 2 人，等待房主开始下一手。</div>';
  return h + '</div>';
}

// ---------- 操作栏 ----------
function renderActions(): void {
  const s = st!;
  const a = $('action-bar');
  const n = s.seats.filter(Boolean).length;
  if (s.status === 'waiting') {
    if (s.youAreOwner) {
      a.innerHTML =
        `<div class="my-info">你是房主。真人 + 电脑共 <b>${n}</b> 人${n < 2 ? '，<span style="color:#ffc94a">至少 2 人才能开始</span>' : ''}。` +
        `筹码余额 <b class="${s.you.chipBalance < 0 ? 'neg' : ''}">${fmt(s.you.chipBalance)}</b>` +
        '<br>空座位可以加入电脑玩家；电脑玩家可以在开局前移除（点座位右上角 ✕）。</div><span class="spacer"></span>' +
        `<button type="button" class="btn success lg" id="btn-start" ${n < 2 ? 'disabled' : ''}>开始</button>`;
      $('btn-start').addEventListener('click', () => void start());
    } else {
      a.innerHTML = `<div class="my-info">已入座，等待房主 <b>${esc(s.ownerUsername)}</b> 开始。筹码余额 <b class="${s.you.chipBalance < 0 ? 'neg' : ''}">${fmt(s.you.chipBalance)}</b></div>`;
    }
    return;
  }
  const meSeat = s.seats[s.you.seat];
  if (s.you.waitingForNextHand || !meSeat?.inHand) {
    a.innerHTML = `<div class="my-info">你已入座。牌局进行中，<b>从下一手开始参加</b>。筹码余额 <b class="${s.you.chipBalance < 0 ? 'neg' : ''}">${fmt(s.you.chipBalance)}</b></div>`;
    return;
  }
  const h = s.hand!;
  const o = h.yourOptions;
  const finished = s.lastHandResult?.handNo === h.handNo;
  const info =
    `<div class="my-info">本手额度 <b>1,000</b> · 本手剩余 <b>${fmt(meSeat.stack)}</b> · 筹码余额 <b class="${s.you.chipBalance < 0 ? 'neg' : ''}">${fmt(s.you.chipBalance)}</b>` +
    (o?.handRankName && !meSeat.folded ? `<br>你当前的牌：<b data-testid="my-hand-rank">${o.handRankName}</b>` : '') +
    (meSeat.folded && !finished ? '<br>你已弃牌，等待本手结束' : '') +
    '</div>';
  if (!o || finished) {
    const who = !finished && h.toActSeat !== null ? s.seats[h.toActSeat] : null;
    a.innerHTML = info + '<span class="spacer"></span>' + (who ? `<span class="my-info">等待 ${esc(who.username)} 行动…</span>` : '');
    raiseKey = '';
    return;
  }
  const key = `${h.handNo}:${h.street}:${h.currentBet}`;
  if (raiseKey !== key || raiseTo < o.minRaiseTo || raiseTo > o.maxRaiseTo) {
    raiseTo = o.minRaiseTo;
    raiseKey = key;
  }
  let html = info + '<span class="spacer"></span><span class="my-info">剩余 <b data-testid="action-seconds"></b> 秒</span>';
  html += '<button type="button" class="btn danger" data-act="fold">弃牌</button>';
  if (o.canCheck) html += '<button type="button" class="btn" data-act="check">过牌</button>';
  else if (o.callAmount >= meSeat.stack) html += `<button type="button" class="btn primary" data-act="allin">全下 ${fmt(meSeat.streetBet + meSeat.stack)}</button>`;
  else html += `<button type="button" class="btn primary" data-act="call">跟注 ${fmt(o.callAmount)}</button>`;
  if (o.canRaise) {
    const pot = h.pot;
    const half = Math.max(o.minRaiseTo, Math.min(o.maxRaiseTo, h.currentBet + Math.round(pot / 2 / 10) * 10));
    const full = Math.max(o.minRaiseTo, Math.min(o.maxRaiseTo, h.currentBet + pot));
    const verb = h.currentBet > 0 ? '加注到' : '下注';
    html +=
      `<div class="raise-box"><input type="range" id="raise" aria-label="加注金额" min="${o.minRaiseTo}" max="${o.maxRaiseTo}" step="10" value="${raiseTo}">` +
      `<button type="button" class="q" data-set="${half}">½ 底池</button><button type="button" class="q" data-set="${full}">底池</button><button type="button" class="q" data-set="${o.maxRaiseTo}">全下</button></div>` +
      `<button type="button" class="btn warn" data-act="raise" id="btn-raise">${verb} ${fmt(raiseTo)}</button>`;
  }
  a.innerHTML = html;
  a.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) => b.addEventListener('click', () => void act(b.dataset.act as 'fold')));
  a.querySelectorAll<HTMLButtonElement>('[data-set]').forEach((b) =>
    b.addEventListener('click', () => {
      raiseTo = Number(b.dataset.set);
      renderActions();
    }),
  );
  const range = document.getElementById('raise') as HTMLInputElement | null;
  range?.addEventListener('input', () => {
    raiseTo = Number(range.value);
    if (raiseTo > o.maxRaiseTo - 10) raiseTo = o.maxRaiseTo;
    const verb = h.currentBet > 0 ? '加注到' : '下注';
    $('btn-raise').textContent = `${verb} ${fmt(raiseTo)}`;
  });
  tick();
}

// ---------- 操作 ----------
async function act(action: 'fold' | 'check' | 'call' | 'raise' | 'allin'): Promise<void> {
  const s = st!;
  if (!s.hand) return;
  let body: { handNo: number; action: string; amount?: number } = { handNo: s.hand.handNo, action };
  if (action === 'raise') {
    const o = s.hand.yourOptions!;
    body = raiseTo >= o.maxRaiseTo ? { handNo: s.hand.handNo, action: 'allin' } : { ...body, amount: raiseTo };
  }
  document.querySelectorAll<HTMLButtonElement>('#action-bar button').forEach((b) => (b.disabled = true));
  const r = await api<PokerState>('POST', `/api/rooms/${roomId}/poker/actions`, body);
  if (r.ok) apply(r.data);
  else {
    toast(r.message, true);
    void refresh();
  }
}

async function addBot(seat: number): Promise<void> {
  const r = await api<PokerState>('POST', `/api/rooms/${roomId}/poker/bots`, { seat });
  if (r.ok) apply(r.data);
  else toast(r.message, true);
}

async function removeBot(seat: number): Promise<void> {
  const r = await api<PokerState>('DELETE', `/api/rooms/${roomId}/poker/bots/${seat}`);
  if (r.ok) apply(r.data);
  else toast(r.message, true);
}

async function start(): Promise<void> {
  const r = await api<PokerState>('POST', `/api/rooms/${roomId}/poker/start`, {});
  if (r.ok) apply(r.data);
  else toast(r.message, true);
}

async function leave(): Promise<void> {
  const s = st;
  if (!s) return;
  const meSeat = s.seats[s.you.seat];
  const inPlay = !!s.hand && s.lastHandResult?.handNo !== s.hand.handNo && !!meSeat?.inHand;
  const others = s.seats.filter((x) => x?.kind === 'human' && x.seat !== s.you.seat).length;
  const text = inPlay
    ? '本手牌还没结束，现在离开按<b>弃牌</b>处理，本手已下注的筹码不退回。'
    : s.youAreOwner
      ? others
        ? '离开后回到大厅。你是房主，房主身份转给最早入座的真人玩家。'
        : '你是房主，牌桌上没有其他真人玩家，离开后房间关闭。'
      : '离开后回到大厅。';
  if (!(await confirmDialog('离开房间？', `<p>${text}</p>`, '离开', '留下', 'danger'))) return;
  const r = await api('POST', `/api/rooms/${roomId}/leave`, {});
  if (r.ok || r.code === 'ROOM_NOT_FOUND' || r.code === 'NOT_IN_ROOM') location.href = '/lobby';
  else toast(r.message, true);
}

// ---------- 状态 ----------
function renderNotice(): void {
  const s = st!;
  const el = $('notice');
  const off = s.seats.filter((x): x is Seat => !!x && x.kind === 'human' && !x.connected && x.seat !== s.you.seat);
  const parts: string[] = [];
  for (const x of off) {
    parts.push(`<div class="alert warn" role="status">${esc(x.username)} 掉线了。轮到他时照常计时，超时自动过牌或弃牌；60 秒内未回来，这一手结束后自动离座。剩余 <b data-reconnect="${x.reconnectDeadline ?? ''}"></b> 秒</div>`);
  }
  const nowOff = new Set(off.map((x) => x.username));
  for (const name of wasDisconnected) {
    if (!nowOff.has(name) && s.seats.some((x) => x?.username === name)) toast(`${name} 已重新连接`);
  }
  wasDisconnected = nowOff;
  if (s.you.waitingForNextHand) parts.push('<div class="alert info" role="status">已入座，从下一手开始参加。你可以先看看当前这一手的公开信息。</div>');
  el.innerHTML = parts.join('');
}

function renderLog(): void {
  const s = st!;
  $('pk-log').innerHTML = [...s.log].reverse().map((l) => `<div>${esc(l.text)}</div>`).join('');
}

function render(): void {
  const s = st!;
  $('room-name').textContent = `${s.name} · 德州扑克`;
  renderTable();
  renderActions();
  renderNotice();
  renderLog();
  tick();
}

function tick(): void {
  const s = st;
  if (!s) return;
  const h = s.hand;
  const left = h?.actionDeadline ? clock.secondsLeft(h.actionDeadline) : null;
  const a = document.querySelector<HTMLElement>('[data-testid="action-seconds"]');
  if (a && left !== null) {
    a.textContent = String(left);
    a.style.color = left <= 10 ? '#ff7b7b' : '';
  }
  document.querySelectorAll<HTMLElement>('.tmr i[data-deadline]').forEach((i) => {
    const l = clock.secondsLeft(i.dataset.deadline!) ?? 0;
    i.style.width = `${Math.max(0, Math.min(100, (l / s.actionSeconds) * 100))}%`;
  });
  const n = document.querySelector<HTMLElement>('[data-testid="next-hand-seconds"]');
  if (n && s.nextHandAt) n.textContent = String(clock.secondsLeft(s.nextHandAt));
  document.querySelectorAll<HTMLElement>('[data-reconnect]').forEach((e) => {
    e.textContent = e.dataset.reconnect ? String(clock.secondsLeft(e.dataset.reconnect)) : '';
  });
}

function apply(next: PokerState): void {
  if (st && Date.parse(next.serverNow) < Date.parse(st.serverNow)) return;
  if (next.status === 'closed') {
    location.href = '/lobby?notice=room-closed';
    return;
  }
  // 超时自动行动、掉线离座等提示（FR-064）
  if (st && st.roomId === next.roomId) {
    const seen = new Set(st.log.map((l) => l.time + l.text));
    for (const l of next.log) if (!seen.has(l.time + l.text) && /超时|掉线超过/.test(l.text)) toast(l.text, false, 3500);
  }
  st = next;
  clock.sync(next.serverNow);
  if (next.hand && next.hand.handNo !== lastHandSeen) {
    lastHandSeen = next.hand.handNo;
  }
  if (me && next.you.seat >= 0 && me.user.chipBalance !== next.you.chipBalance) {
    me.user.chipBalance = next.you.chipBalance;
    updateTopbar(me.user);
  }
  render();
}

async function refresh(): Promise<void> {
  const r = await api<PokerState>('GET', `/api/rooms/${roomId}/state`);
  if (r.ok) apply(r.data);
  else if (r.code === 'NOT_IN_ROOM' || r.code === 'ROOM_NOT_FOUND') location.href = '/lobby?notice=not-in-room';
}

async function main(): Promise<void> {
  me = await initPage({ back: true });
  if (!me) return;
  const wasAway = me.currentRoom?.roomId === roomId && !!me.currentRoom.reconnectDeadline;
  const r = await api<PokerState>('GET', `/api/rooms/${roomId}/state`);
  if (!r.ok) {
    location.href = '/lobby?notice=not-in-room';
    return;
  }
  apply(r.data);
  if (wasAway) toast('已重新连接，回到原牌桌。', false, 4000);
  $('btn-leave').addEventListener('click', () => void leave());
  const sock = connectSocket();
  sock.on('connect', () => sock.emit('room:watch', { roomId }));
  if (sock.connected) sock.emit('room:watch', { roomId });
  sock.on('room:state', (s: PokerState) => {
    if (s.roomId === roomId) apply(s);
  });
  sock.on('room:gone', () => (location.href = '/lobby?notice=not-in-room'));
  window.setInterval(tick, 250);
}

void main();
