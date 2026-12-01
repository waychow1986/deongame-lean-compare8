import type { CapturedPiece, MeResponse, PieceType, Side, XiangqiState, XqMove, XqPiece, XqPlayer } from '../../server/http/contract-types';
import { api } from '../common/api';
import { initPage } from '../common/topbar';
import { connectSocket } from '../common/socket';
import { confirmDialog, openDialog } from '../common/dialog';
import { toast } from '../common/toast';
import { $, esc, fmt, ServerTime } from '../common/format';

const roomId = location.pathname.split('/').pop()!;
const NAMES: Record<Side, Record<PieceType, string>> = {
  red: { king: '帥', advisor: '仕', elephant: '相', horse: '傌', rook: '俥', cannon: '炮', pawn: '兵' },
  black: { king: '將', advisor: '士', elephant: '象', horse: '馬', rook: '車', cannon: '砲', pawn: '卒' },
};
const WORD: Record<Side, Record<PieceType, string>> = {
  red: { king: '帅', advisor: '仕', elephant: '相', horse: '马', rook: '车', cannon: '炮', pawn: '兵' },
  black: { king: '将', advisor: '士', elephant: '象', horse: '马', rook: '车', cannon: '炮', pawn: '卒' },
};
const SIDE_CN: Record<Side, string> = { red: '红', black: '黑' };
const other = (s: Side): Side => (s === 'red' ? 'black' : 'red');

let st: XiangqiState | null = null;
let me: MeResponse | null = null;
const clock = new ServerTime();
let selected: string | null = null;
let resultShownFor = -1;
let resultDlg: { close: () => void; el: HTMLElement } | null = null;
let lastSeenMove = -1;
let lastGameNo = -1;
let oppWasConnected = true;
let bannerTimer: number | undefined;
let hintOverride: string | null = null;

// ---------- 坐标 ----------
const COLS = 'abcdefghi';
function pos(square: string, side: Side): { x: number; y: number } {
  const c = COLS.indexOf(square[0]);
  const r = Number(square[1]);
  // 己方在下方（FR-020）
  const vc = side === 'red' ? c : 8 - c;
  const vr = side === 'red' ? 9 - r : r;
  return { x: 30 + vc * 62, y: 30 + vr * 61 };
}

function gridSvg(): string {
  let s = '<svg width="556" height="612" stroke="#7a4f1d" stroke-width="1.4" fill="none" aria-hidden="true">';
  for (let r = 0; r < 10; r++) s += `<line x1="30" y1="${30 + r * 61}" x2="526" y2="${30 + r * 61}"/>`;
  for (let c = 0; c < 9; c++) {
    const x = 30 + c * 62;
    if (c === 0 || c === 8) s += `<line x1="${x}" y1="30" x2="${x}" y2="579"/>`;
    else s += `<line x1="${x}" y1="30" x2="${x}" y2="274"/><line x1="${x}" y1="335" x2="${x}" y2="579"/>`;
  }
  s += '<line x1="216" y1="30" x2="340" y2="152"/><line x1="340" y1="30" x2="216" y2="152"/>';
  s += '<line x1="216" y1="457" x2="340" y2="579"/><line x1="340" y1="457" x2="216" y2="579"/>';
  s += '<text x="110" y="314" fill="#7a4f1d" stroke="none" font-size="26" font-family="KaiTi,STKaiti,serif">楚 河</text>';
  s += '<text x="370" y="314" fill="#7a4f1d" stroke="none" font-size="26" font-family="KaiTi,STKaiti,serif">汉 界</text>';
  return s + '</svg>';
}

function pieceLabel(p: XqPiece): string {
  if (p.hidden) return `${SIDE_CN[p.side]}方暗子（${WORD[p.side][p.positionType!]}位）`;
  return `${SIDE_CN[p.side]}方${NAMES[p.side][p.type!]}`;
}

function movedDesc(m: XqMove): string {
  const who = SIDE_CN[m.side];
  let d = `${who} ` + (m.revealed ? `暗子(${WORD[m.side][m.movedAs]}位)` : NAMES[m.side][m.movedAs]) + ` ${m.from}→${m.to}`;
  if (m.captured) d += ' 吃 ' + (m.captured.wasHidden ? `暗子（亮出：${NAMES[m.captured.side][m.captured.type]}）` : NAMES[m.captured.side][m.captured.type]);
  if (m.revealed) d += ` → 翻开为 ${NAMES[m.side][m.revealed]}`;
  if (m.check) d += '，将军！';
  return d;
}

// ---------- 绘制 ----------
function renderBoard(): void {
  const s = st!;
  const holder = $('board-holder');
  if (s.status === 'waiting') {
    $('bar-opp').style.display = 'none';
    $('bar-me').style.display = 'none';
    holder.innerHTML =
      '<div class="waiting"><div class="spinner" aria-hidden="true"></div><h2 style="margin:0">等待对手加入…</h2>' +
      '<div class="muted">房间已出现在大厅的房间列表中，其他玩家加入后自动开局。</div>' +
      '<div class="muted small">你是房主，执红先走</div>' +
      '<button type="button" class="btn" id="btn-leave-wait">离开房间</button>' +
      '<div class="small muted">离开后房间关闭</div></div>';
    $('btn-leave-wait').addEventListener('click', () => void leaveRoom());
    return;
  }
  $('bar-opp').style.display = '';
  $('bar-me').style.display = '';
  const side = s.you.side;
  const bySq = new Map(s.board.map((p) => [p.square, p]));
  const targets = new Set(selected && s.legalMoves ? s.legalMoves[selected] ?? [] : []);
  const checkedKing = s.inCheck ? s.board.find((p) => p.side === s.inCheck && p.type === 'king')?.square : null;
  let h = `<div class="board" id="board" role="grid" aria-label="棋盘">${gridSvg()}`;
  if (s.lastMove) {
    for (const q of [s.lastMove.from, s.lastMove.to]) {
      const { x, y } = pos(q, side);
      h += `<div class="last" style="left:${x}px;top:${y}px" aria-hidden="true"></div>`;
    }
  }
  // 行按棋盘显示顺序（上 → 下）
  for (let vr = 0; vr < 10; vr++) {
    const r = side === 'red' ? 9 - vr : vr;
    h += '<div role="row">';
    for (let vc = 0; vc < 9; vc++) {
      const c = side === 'red' ? vc : 8 - vc;
      const q = COLS[c] + r;
      const p = bySq.get(q);
      const { x, y } = pos(q, side);
      const tgt = targets.has(q) ? ' data-target="true"' : '';
      const pressed = selected === q ? 'true' : 'false';
      if (p) {
        let cls = `pc ${p.hidden ? 'back' : 'face'} ${p.side === 'red' ? 'r' : 'b'}`;
        if (selected === q) cls += ' sel';
        if (q === checkedKing) cls += ' checked';
        if (s.lastMove?.to === q && s.lastMove.revealed && lastSeenMove === s.moveNumber) cls += ' flip';
        const txt = p.hidden ? '<span class="dk">暗</span>' : NAMES[p.side][p.type!];
        h += `<div role="gridcell"><button type="button" class="${cls}" style="left:${x}px;top:${y}px" data-square="${q}" aria-pressed="${pressed}"${tgt} aria-label="${q} ${pieceLabel(p)}">${txt}</button></div>`;
      } else {
        h += `<div role="gridcell"><button type="button" class="pt" style="left:${x}px;top:${y}px" data-square="${q}" aria-pressed="false"${tgt} aria-label="${q} 空"></button></div>`;
      }
    }
    h += '</div>';
  }
  holder.innerHTML = h + '</div>';
  holder.querySelectorAll<HTMLButtonElement>('[data-square]').forEach((b) => b.addEventListener('click', () => void clickSquare(b.dataset.square!)));
}

function playerBar(el: HTMLElement, p: XqPlayer | null, side: Side, isMe: boolean): void {
  const s = st!;
  el.dataset.testid = `player-bar-${side}`;
  if (!p) {
    el.innerHTML = '<span class="muted">等待对手…</span>';
    return;
  }
  const myTurn = s.status === 'playing' && !s.result && s.turn === side;
  el.className = 'player-bar' + (myTurn ? ' turn' : '');
  const extra = p.isBot ? ' <span class="tag">电脑</span>' : p.xiangqiScore !== null ? ` <span class="muted small">积分 ${fmt(p.xiangqiScore)}</span>` : '';
  const off = !p.connected ? ' <span class="tag red">已掉线</span>' : '';
  el.innerHTML =
    `<span class="avatar${p.isBot ? ' ai' : ''}" aria-hidden="true">${esc([...p.username][0] ?? '?')}</span>` +
    `<span class="nm">${esc(p.username)}${isMe ? '（我）' : ''}</span>` +
    `<span class="side ${side === 'red' ? 'r' : 'b'}">${side === 'red' ? '执红' : '执黑'}</span>${extra}${off}` +
    `<span class="timer" data-testid="turn-seconds" data-side="${side}">—</span>`;
}

function tickTimers(): void {
  if (!st) return;
  const s = st;
  document.querySelectorAll<HTMLElement>('[data-testid="turn-seconds"]').forEach((el) => {
    const side = el.dataset.side as Side;
    const active = s.status === 'playing' && s.turn === side && s.turnDeadline;
    if (!active) {
      const thinking = s.status === 'playing' && s.turn === side && s.players[side]?.isBot;
      el.textContent = thinking ? '思考中' : '—';
      el.classList.remove('low');
      return;
    }
    const left = clock.secondsLeft(s.turnDeadline)!;
    el.textContent = `0:${String(Math.min(left, 99)).padStart(2, '0')}`.replace('0:60', '1:00');
    el.classList.toggle('low', left <= 10);
  });
  const ob = document.querySelector<HTMLElement>('[data-testid="opp-offline-seconds"]');
  const opp = s.players[other(s.you.side)];
  if (ob && opp?.reconnectDeadline) ob.textContent = String(clock.secondsLeft(opp.reconnectDeadline));
}

function mini(x: CapturedPiece): string {
  const title = (x.wasHidden ? '未翻开即被吃，亮出为 ' : '') + WORD[x.side][x.type];
  return `<span class="mini ${x.side === 'red' ? 'r' : 'b'}" title="${title}" aria-label="${title}">${NAMES[x.side][x.type]}${x.wasHidden ? '<span class="dark-tag">暗</span>' : ''}</span>`;
}

function renderSide(): void {
  const s = st!;
  const mine = s.captured[s.you.side];
  const theirs = s.captured[other(s.you.side)];
  document.querySelector('[data-testid="captured-mine"]')!.innerHTML = mine.map(mini).join('') || '<span class="muted small">无</span>';
  document.querySelector('[data-testid="captured-theirs"]')!.innerHTML = theirs.map(mini).join('') || '<span class="muted small">无</span>';
  const items = s.moves.map((m) => `<li role="listitem" class="${m.check ? 'chk' : ''}">${m.n}. ${esc(movedDesc(m))}</li>`);
  if (s.result) items.unshift(`<li role="listitem">对局结束：${esc(resultReason(s))}</li>`);
  if (s.status !== 'waiting') items.push('<li role="listitem" class="muted">对局开始：将帅明摆，其余棋子已随机打乱盖上。</li>');
  $('log').innerHTML = items.join('') || '<li class="muted">还没有走棋</li>';

  const title = s.mode === 'ai' ? '和电脑对战 · 盲棋' : `${s.name} · 联机对局`;
  $('room-title').textContent = title;
  $('room-sub').innerHTML =
    s.mode === 'ai' ? '你执红先走 · 每步 60 秒 · 不计积分' : '房主执红先走 · 每步 60 秒 · 胜 +10 / 负 -10 / 和棋不变' + (s.gameNo > 1 ? ` · 第 ${s.gameNo} 局` : '');

  const act = $('actions');
  if (s.status === 'playing') {
    act.innerHTML =
      '<button type="button" class="btn danger block" id="btn-resign">认输</button>' +
      '<div class="small muted" style="margin-top:8px">对局中关闭页面或断网按掉线处理：60 秒内回来可以继续，否则判负。</div>';
    $('btn-resign').addEventListener('click', () => void askResign());
  } else if (s.status === 'waiting') {
    act.innerHTML = '<div class="small muted">对局开始后可以认输。</div>';
  } else if (s.status === 'ended') {
    act.innerHTML =
      `<div class="small muted">对局已结束：${esc(resultTitle(s))}</div>` +
      '<button type="button" class="btn block" id="btn-show-result" style="margin-top:8px">查看结算</button>';
    $('btn-show-result').addEventListener('click', () => showResult(true));
  } else {
    act.innerHTML = '<div class="small muted">房间已关闭。</div>';
  }
}

function hint(html: string): void {
  $('hint').innerHTML = html;
}

function defaultHint(): string {
  const s = st!;
  if (s.status === 'waiting') return '等待对手加入。';
  if (s.status === 'ended' && s.result) return `对局已结束：${esc(resultTitle(s))}。${esc(resultReason(s))}`;
  if (s.status !== 'playing') return '房间已关闭。';
  const opp = s.players[other(s.you.side)];
  if (s.turn !== s.you.side) {
    if (opp?.isBot) return '电脑正在思考…';
    return `等待 ${esc(opp?.username ?? '对手')} 走棋…`;
  }
  if (s.inCheck === s.you.side) return '<span class="neg"><b>你被将军了！</b></span>必须应将：移动将帅、垫子或吃掉将军的棋子。';
  return '轮到你走棋。点选一枚己方棋子；暗子按所在位置的棋子类型走第一步，走完立即翻开。';
}

function selectedHint(q: string): string {
  const s = st!;
  const p = s.board.find((x) => x.square === q)!;
  const ts = s.legalMoves?.[q] ?? [];
  const chk = s.inCheck === s.you.side ? '<span class="neg"><b>你被将军了！</b></span>必须应将。<br>' : '';
  return chk + selectedHintBody(p, ts);
}

function selectedHintBody(p: XqPiece, ts: string[]): string {
  if (p.hidden) {
    const w = WORD[p.side][p.positionType!];
    return `这枚<b>暗子</b>在<b>${w}位</b>，第一步按<b>${w}</b>的走法走；走完立即翻开，双方都能看到它的身份。` + (ts.length ? '' : '<br><span class="neg">现在这枚暗子没有可走的位置。</span>');
  }
  const t = p.type!;
  const relax = t === 'advisor' || t === 'elephant' ? `翻开后的${WORD[p.side][t]}可以离开九宫、过河。` : '';
  return `<b>${NAMES[p.side][t]}</b>（已翻开）按${WORD[p.side][t]}的正常走法走。${relax}` + (ts.length ? '' : '<br><span class="neg">现在没有可走的位置。</span>');
}

// ---------- 交互 ----------
async function clickSquare(q: string): Promise<void> {
  const s = st;
  if (!s || s.status !== 'playing' || s.result) return;
  if (s.turn !== s.you.side) {
    hint('还没轮到你，' + defaultHint());
    toast('还没轮到你');
    return;
  }
  const p = s.board.find((x) => x.square === q);
  if (p && p.side === s.you.side) {
    selected = selected === q ? null : q;
    hintOverride = selected ? selectedHint(q) : null;
    render();
    return;
  }
  if (!selected) {
    hint('请先点选一枚己方棋子。');
    return;
  }
  const from = selected;
  const r = await api<XiangqiState>('POST', `/api/rooms/${roomId}/xiangqi/moves`, { from, to: q, moveNumber: s.moveNumber });
  if (r.ok) {
    selected = null;
    hintOverride = null;
    apply(r.data);
    return;
  }
  if (r.code === 'ILLEGAL_MOVE') {
    // 不合法：棋子留在原处，说明原因（FR-024、FR-030）
    hint(`<span class="neg">${esc(r.message)}</span>`);
    toast(r.message, true);
    return;
  }
  toast(r.message, true);
  if (r.code === 'STALE_MOVE' || r.code === 'GAME_NOT_ACTIVE' || r.code === 'NOT_YOUR_TURN') void refresh();
}

async function askResign(): Promise<void> {
  const s = st!;
  const text = s.mode === 'ai' ? '认输后对局立即结束，判你负。和电脑的对局不计积分。' : '认输后对局立即结束，判你负，象棋积分 -10（最低为 0）。';
  if (!(await confirmDialog('确定认输吗？', `<p>${text}</p>`, '认输', '继续下棋', 'danger'))) return;
  const r = await api<XiangqiState>('POST', `/api/rooms/${roomId}/xiangqi/resign`, {});
  if (r.ok) apply(r.data);
  else toast(r.message, true);
}

async function leaveRoom(): Promise<void> {
  const r = await api('POST', `/api/rooms/${roomId}/leave`, {});
  if (r.ok || r.code === 'ROOM_NOT_FOUND' || r.code === 'NOT_IN_ROOM') location.href = '/lobby';
  else toast(r.message, true);
}

async function rematch(btn: HTMLButtonElement): Promise<void> {
  btn.disabled = true;
  const r = await api<XiangqiState>('POST', `/api/rooms/${roomId}/xiangqi/rematch`, {});
  if (!r.ok) {
    btn.disabled = false;
    toast(r.message, true);
    return;
  }
  apply(r.data);
}

// ---------- 结算 ----------
function outcome(s: XiangqiState): 'win' | 'lose' | 'draw' {
  if (!s.result || s.result.winner === null) return 'draw';
  return s.result.winner === s.you.side ? 'win' : 'lose';
}

function resultTitle(s: XiangqiState): string {
  return { win: '你赢了', lose: '你输了', draw: '和棋' }[outcome(s)];
}

function resultReason(s: XiangqiState): string {
  const r = s.result!;
  const oc = outcome(s);
  const opp = s.players[other(s.you.side)]?.username ?? '对手';
  switch (r.reason) {
    case 'checkmate':
      return oc === 'win' ? `${opp}被将死。` : '你被将死。';
    case 'stalemate':
      return oc === 'win' ? `${opp}无子可走（困毙）。` : '你无子可走（困毙）。';
    case 'resign':
      return oc === 'win' ? `${opp}认输了。` : '你认输了。';
    case 'timeout':
      return oc === 'win' ? `${opp}在 60 秒内没有走棋，超时判负。` : '你在 60 秒内没有走棋，超时判负。';
    case 'disconnect':
      return oc === 'win' ? `${opp}掉线后 60 秒内没有回来，判负。` : '你掉线后 60 秒内没有回到对局，判负。';
    case 'bare-kings':
      return '双方都只剩将帅，判和。';
  }
}

function showResult(force = false): void {
  const s = st!;
  if (!s.result || s.status !== 'ended') return;
  if (!force && resultShownFor === s.gameNo) {
    updateResultButtons();
    return;
  }
  resultShownFor = s.gameNo;
  resultDlg?.close();
  const oc = outcome(s);
  let score: string;
  if (!s.result.scored || !s.result.scores) {
    score = s.mode === 'ai' ? `和电脑的对局不计积分<br><span class="muted small">象棋积分仍为 ${fmt(me?.user.xiangqiScore ?? 0)}</span>` : '本局没有计分';
  } else {
    const c = s.result.scores[s.you.side];
    const d = c.delta;
    score =
      `象棋积分 ${fmt(c.before)} → <b>${fmt(c.after)}</b> ` +
      (d > 0 ? `<span class="pos">（+${d}）</span>` : d < 0 ? `<span class="neg">（${d}）</span>` : '<span class="muted">（不变）</span>') +
      (oc === 'lose' && c.before < 10 ? '<div class="small muted">积分最低为 0，不会减成负数</div>' : '');
  }
  const body =
    `<p style="text-align:center" data-testid="result-reason">${esc(resultReason(s))}</p>` +
    `<div class="score-change" data-testid="score-change">${score}</div>` +
    (s.mode === 'online' ? '<div class="small muted" style="margin-top:10px" id="rematch-note">两人都点“再来一局”就开始新一局，红黑互换；任一方离开，房间关闭。</div>' : '');
  const buttons =
    s.mode === 'ai'
      ? [
          { label: '返回大厅', value: 'leave' },
          { label: '再来一局', value: 'rematch', cls: 'primary' },
        ]
      : [
          { label: '离开房间', value: 'leave' },
          { label: '再来一局', value: 'rematch', cls: 'primary' },
        ];
  const d = openDialog(resultTitle(s), body, buttons, { closable: true });
  const h2 = d.el.querySelector('h2')!;
  h2.className = 'result-big';
  h2.innerHTML = `<span class="${oc === 'win' ? 'pos' : oc === 'lose' ? 'neg' : ''}">${resultTitle(s)}</span>`;
  // 按钮点击后保持对话框（再来一局等待对方）
  d.el.querySelectorAll<HTMLButtonElement>('.actions button').forEach((b, i) => {
    const nb = b.cloneNode(true) as HTMLButtonElement;
    b.replaceWith(nb);
    nb.addEventListener('click', () => {
      if (buttons[i].value === 'leave') void leaveRoom();
      else void rematch(nb);
    });
  });
  resultDlg = d;
  updateResultButtons();
}

function updateResultButtons(): void {
  const s = st!;
  if (!resultDlg || s.mode !== 'online') return;
  const btn = resultDlg.el.querySelector<HTMLButtonElement>('.actions button.primary');
  const note = resultDlg.el.querySelector<HTMLElement>('#rematch-note');
  const mine = s.rematch[s.you.side];
  const theirs = s.rematch[other(s.you.side)];
  const opp = s.players[other(s.you.side)]?.username ?? '对方';
  if (btn) {
    btn.disabled = mine;
    btn.textContent = mine ? `等待 ${opp} 同意…` : '再来一局';
  }
  if (note && theirs && !mine) note.textContent = `${opp} 想再来一局，点“再来一局”即可开始（红黑互换）。`;
}

// ---------- 掉线提示 ----------
function renderBanner(): void {
  const s = st!;
  const el = $('top-banner');
  const opp = s.players[other(s.you.side)];
  if (s.status === 'playing' && opp && !opp.isBot && !opp.connected) {
    el.innerHTML = `<div class="xq-banner alert warn" role="status">⚠ ${esc(opp.username)} 掉线了。60 秒内回来可以继续，否则判负。剩余 <b data-testid="opp-offline-seconds">${clock.secondsLeft(opp.reconnectDeadline) ?? ''}</b> 秒</div>`;
    oppWasConnected = false;
    return;
  }
  if (!oppWasConnected && opp?.connected && s.status === 'playing') {
    oppWasConnected = true;
    flashBanner(`<div class="xq-banner alert success" role="status">${esc(opp.username)} 已重新连接，对局继续。</div>`);
    return;
  }
  if (!el.dataset.flash) el.innerHTML = '';
}

function flashBanner(html: string, ms = 6000): void {
  const el = $('top-banner');
  el.innerHTML = html;
  el.dataset.flash = '1';
  window.clearTimeout(bannerTimer);
  bannerTimer = window.setTimeout(() => {
    delete el.dataset.flash;
    el.innerHTML = '';
    if (st) renderBanner();
  }, ms);
}

// ---------- 状态 ----------
function render(): void {
  const s = st!;
  renderBoard();
  playerBar($('bar-opp'), s.players[other(s.you.side)], other(s.you.side), false);
  playerBar($('bar-me'), s.players[s.you.side], s.you.side, true);
  renderSide();
  renderBanner();
  hint(hintOverride ?? defaultHint());
  tickTimers();
}

function apply(next: XiangqiState): void {
  // 推送与接口响应可能乱序到达：只接受不比当前更旧的快照（按服务端生成时间）
  if (st && (next.gameNo < st.gameNo || Date.parse(next.serverNow) < Date.parse(st.serverNow))) return;
  const prev = st;
  st = next;
  clock.sync(next.serverNow);
  if (next.status === 'closed') {
    location.href = '/lobby?notice=room-closed';
    return;
  }
  if (!prev || prev.gameNo !== next.gameNo || prev.moveNumber !== next.moveNumber || prev.status !== next.status) {
    // 局面变了：清除选中，提示翻开与吃暗子
    if (selected && !(next.legalMoves && next.legalMoves[selected])) {
      selected = null;
      hintOverride = null;
    }
    if (prev && prev.gameNo === next.gameNo && next.lastMove && next.moveNumber > prev.moveNumber) {
      const m = next.lastMove;
      if (m.captured?.wasHidden) toast(`被吃的暗子亮出身份：${NAMES[m.captured.side][m.captured.type]}（${WORD[m.captured.side][m.captured.type]}）`);
      else if (m.revealed) toast(`${SIDE_CN[m.side]}方翻开：${NAMES[m.side][m.revealed]}（${WORD[m.side][m.revealed]}）`);
    }
    if (prev && prev.gameNo !== next.gameNo) {
      resultDlg?.close();
      resultDlg = null;
      toast(`第 ${next.gameNo} 局开始，你执${next.you.side === 'red' ? '红' : '黑'}`);
    }
  }
  lastSeenMove = next.moveNumber;
  if (lastGameNo !== next.gameNo) lastGameNo = next.gameNo;
  render();
  if (next.status === 'ended') showResult();
  else if (resultDlg) {
    resultDlg.close();
    resultDlg = null;
  }
}

async function refresh(): Promise<void> {
  const r = await api<XiangqiState>('GET', `/api/rooms/${roomId}/state`);
  if (r.ok) apply(r.data);
  else if (r.code === 'NOT_IN_ROOM' || r.code === 'ROOM_NOT_FOUND') location.href = '/lobby?notice=not-in-room';
}

async function main(): Promise<void> {
  me = await initPage({ back: true });
  if (!me) return;
  const wasAway = me.currentRoom?.roomId === roomId && !!me.currentRoom.reconnectDeadline;
  const r = await api<XiangqiState>('GET', `/api/rooms/${roomId}/state`);
  if (!r.ok) {
    location.href = '/lobby?notice=not-in-room';
    return;
  }
  apply(r.data);
  if (wasAway && st && st.status === 'playing') {
    const s = st;
    const oppMoves = s.moves.filter((m) => m.side !== s.you.side).slice(0, 1);
    const left = s.turn === s.you.side ? clock.secondsLeft(s.turnDeadline) : null;
    flashBanner(
      '<div class="xq-banner alert success" role="status">已重新连接，回到原对局。' +
        (oppMoves.length ? `对方最近走了一步：${esc(movedDesc(oppMoves[0]))}（虚线框）。` : '') +
        (left !== null ? `轮到你，本步剩余 ${left} 秒。` : '') +
        '</div>',
      10000,
    );
  }
  const sock = connectSocket();
  sock.on('connect', () => sock.emit('room:watch', { roomId }));
  if (sock.connected) sock.emit('room:watch', { roomId });
  sock.on('room:state', (s: XiangqiState) => {
    if (s.roomId === roomId) apply(s);
  });
  sock.on('room:gone', () => (location.href = '/lobby?notice=not-in-room'));
  sock.on('me:changed', (p: { user: MeResponse['user'] }) => {
    if (me) me.user = p.user;
  });
  window.setInterval(tickTimers, 250);
}

void main();
