import type { LobbyPage, LobbyRoom, MeResponse, RoomRef } from '../../server/http/contract-types';
import { api } from '../common/api';
import { initPage } from '../common/topbar';
import { connectSocket } from '../common/socket';
import { openDialog } from '../common/dialog';
import { toast } from '../common/toast';
import { $, esc, fmt } from '../common/format';

let filter: 'all' | 'xiangqi' | 'poker' = 'all';
let page = 1;
const PAGE_SIZE = 10;
let me: MeResponse | null = null;
let bannerTimer: number | undefined;

const GAME_NAME = { xiangqi: '中国象棋（盲棋）', poker: '德州扑克' } as const;
const STATUS_NAME: Record<string, string> = { waiting: '等待中', playing: '对局中', ended: '对局已结束', closed: '已关闭' };

async function loadRooms(): Promise<void> {
  const r = await api<LobbyPage>('GET', `/api/rooms?game=${filter}&page=${page}&pageSize=${PAGE_SIZE}`);
  if (!r.ok) {
    $('rooms').innerHTML = `<div class="empty"><div>房间列表加载失败：${esc(r.message)}</div><button type="button" class="btn" id="retry" style="margin-top:10px">重试</button></div>`;
    $('retry').addEventListener('click', () => void loadRooms());
    return;
  }
  const pages = Math.max(1, Math.ceil(r.data.total / PAGE_SIZE));
  if (page > pages) {
    page = pages;
    return loadRooms();
  }
  renderRooms(r.data.items, r.data.total, pages);
}

function renderRooms(items: LobbyRoom[], total: number, pages: number): void {
  const el = $('rooms');
  if (!items.length) {
    el.innerHTML =
      '<div class="empty" role="status"><div class="ico" aria-hidden="true">🪑</div><div>暂时没有可加入的房间</div>' +
      '<div class="small" style="margin-top:6px">创建一个房间等别人加入，或先和电脑下一盘盲棋。</div></div>';
    return;
  }
  let h =
    '<table role="table" aria-labelledby="rooms-title"><thead><tr role="row"><th>房间</th><th>游戏</th><th>房主</th><th>人数</th><th>状态</th><th><span class="sr-only">操作</span></th></tr></thead><tbody>';
  for (const r of items) {
    const game = r.game === 'xiangqi' ? '<span class="tag orange">中国象棋（盲棋）</span>' : '<span class="tag green">德州扑克</span>';
    const host = esc(r.owner.username) + (r.owner.xiangqiScore !== null ? ` <span class="muted small">积分 ${fmt(r.owner.xiangqiScore)}</span>` : '');
    const n = `${r.seats.taken} / ${r.seats.max}` + (r.seats.bots ? ` <span class="muted small">(含电脑 ${r.seats.bots})</span>` : '');
    const statusText = r.game === 'xiangqi' ? '等待对手' : r.status === 'playing' ? '牌局进行中' : '等待开始';
    const stc = r.status === 'playing' ? 'blue' : '';
    const note = r.joinNote ? `<div class="muted small">${esc(r.joinNote)}</div>` : '';
    h +=
      `<tr role="row" data-room="${esc(r.roomId)}"><td><b>${esc(r.name)}</b></td><td>${game}</td><td>${host}</td><td>${n}</td>` +
      `<td><span class="tag ${stc}">${statusText}</span>${note}</td>` +
      `<td style="text-align:right"><button type="button" class="btn primary" data-join="${esc(r.roomId)}" aria-label="加入 ${esc(r.name)}">加入</button></td></tr>`;
  }
  h += '</tbody></table>';
  h +=
    `<div class="pager"><span class="muted small">共 ${total} 个房间 · 第 ${page} / ${pages} 页</span>` +
    `<button type="button" class="btn" id="prev" ${page <= 1 ? 'disabled' : ''}>上一页</button>` +
    `<button type="button" class="btn" id="next" ${page >= pages ? 'disabled' : ''}>下一页</button></div>`;
  el.innerHTML = h;
  el.querySelectorAll<HTMLButtonElement>('[data-join]').forEach((b) => b.addEventListener('click', () => void join(b.dataset.join!, b)));
  $('prev').addEventListener('click', () => {
    page--;
    void loadRooms();
  });
  $('next').addEventListener('click', () => {
    page++;
    void loadRooms();
  });
}

async function busy(ref: RoomRef): Promise<void> {
  const d = openDialog(
    '你已经在一个房间里',
    `<p>你正在“${esc(ref.name)}”（${GAME_NAME[ref.game]}${ref.mode === 'ai' ? '，人机对局' : ''}，${STATUS_NAME[ref.status] ?? ''}）。同一时间只能在一个房间，请先离开那个房间再创建或加入新房间。</p>`,
    [
      { label: '知道了', value: 'cancel' },
      { label: '回到我的房间', value: 'back', cls: 'primary' },
    ],
  );
  if ((await d.result) === 'back') location.href = ref.url;
}

async function handleEnter(r: Awaited<ReturnType<typeof api<{ room: RoomRef }>>>): Promise<void> {
  if (r.ok) {
    location.href = r.data.room.url;
    return;
  }
  if (r.code === 'ALREADY_IN_ROOM') {
    await busy(r.details.currentRoom as RoomRef);
    return;
  }
  if (r.code === 'ROOM_FULL') {
    toast('房间已满，无法加入。房间列表已刷新。', true);
    void loadRooms();
    return;
  }
  toast(r.message, true);
}

async function join(roomId: string, btn: HTMLButtonElement): Promise<void> {
  btn.disabled = true;
  const r = await api<{ room: RoomRef }>('POST', `/api/rooms/${roomId}/join`, {});
  btn.disabled = false;
  await handleEnter(r);
}

async function createRoom(game: 'xiangqi' | 'poker'): Promise<void> {
  if (me?.currentRoom) return busy(me.currentRoom);
  const name = esc(me?.user.username ?? '') + '的房间';
  const body =
    `<div class="field"><label for="dc-name">房间名称</label><input id="dc-name" value="${name}" disabled></div>` +
    '<div class="muted small">房间名称自动使用“用户名的房间”，创建时不需要填写。</div>' +
    (game === 'xiangqi'
      ? '<div class="alert info small">联机对局，2 人。房主执红先走；结束后胜 +10 / 负 -10 积分，和棋不变。每步限时 60 秒。</div>'
      : '<div class="alert info small">无限注，盲注 10/20，每手额度 1,000。2–9 人，创建后可以加入电脑玩家补位。每次行动限时 30 秒。</div>');
  const d = openDialog(game === 'xiangqi' ? '创建中国象棋（盲棋）房间' : '创建德州扑克房间', body, [
    { label: '取消', value: 'cancel' },
    { label: '创建', value: 'ok', cls: 'primary' },
  ]);
  if ((await d.result) !== 'ok') return;
  await handleEnter(await api<{ room: RoomRef }>('POST', '/api/rooms', { game }));
}

async function startAi(btn: HTMLButtonElement): Promise<void> {
  if (me?.currentRoom) return busy(me.currentRoom);
  btn.disabled = true;
  const r = await api<{ room: RoomRef }>('POST', '/api/xiangqi/ai-games', {});
  btn.disabled = false;
  await handleEnter(r);
}

function renderBanner(): void {
  window.clearInterval(bannerTimer);
  const el = $('banner');
  const ref = me?.currentRoom;
  if (!ref) {
    el.innerHTML = '';
    return;
  }
  if (ref.activeGame) {
    const what = ref.game === 'xiangqi' ? (ref.mode === 'ai' ? '你有一局和电脑的盲棋还没下完' : '你有一局盲棋还没下完') : '你正在德州扑克牌桌上，这一手还没结束';
    const fail = ref.game === 'xiangqi' ? '超时未回按掉线判负' : '超时未回，这一手剩下的行动按超时处理';
    const deadline = ref.reconnectDeadline ? Date.parse(ref.reconnectDeadline) : null;
    el.innerHTML =
      `<div class="banner" role="status"><span style="font-size:22px" aria-hidden="true">⚡</span><div class="t"><b>${what}</b>（${esc(ref.name)}）。` +
      (deadline
        ? `<div class="small muted">掉线后 60 秒内回到对局可以继续，剩余 <b data-testid="reconnect-seconds"></b> 秒；${fail}。</div>`
        : '<div class="small muted">回到对局继续。</div>') +
      `</div><button type="button" class="btn warn" id="btn-back">回到对局</button></div>`;
    if (deadline) {
      const tick = () => {
        const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
        const b = el.querySelector('[data-testid="reconnect-seconds"]');
        if (b) b.textContent = String(left);
        if (left <= 0) {
          window.clearInterval(bannerTimer);
          void refreshMe();
        }
      };
      tick();
      bannerTimer = window.setInterval(tick, 1000);
    }
  } else {
    el.innerHTML =
      `<div class="banner" role="status"><span style="font-size:22px" aria-hidden="true">🚪</span><div class="t"><b>你还在“${esc(ref.name)}”里</b>（${GAME_NAME[ref.game]}）。` +
      '<div class="small muted">同一时间只能在一个房间；要创建或加入别的房间，请先回去离开这个房间。</div></div>' +
      `<button type="button" class="btn warn" id="btn-back">回到房间</button></div>`;
  }
  $('btn-back').addEventListener('click', () => (location.href = ref.url));
}

async function refreshMe(): Promise<void> {
  const r = await api<MeResponse>('GET', '/api/me');
  if (r.ok) {
    me = r.data;
    renderBanner();
  }
}

async function main(): Promise<void> {
  me = await initPage();
  if (!me) return;
  const notice = new URLSearchParams(location.search).get('notice');
  const NOTICES: Record<string, string> = {
    'room-closed': '房间已关闭（对方已离开），已回到大厅。',
    'not-in-room': '你不在那个房间里，或房间已关闭。',
  };
  if (notice && NOTICES[notice]) {
    toast(NOTICES[notice], false, 4000);
    history.replaceState(null, '', '/lobby');
  }
  renderBanner();
  document.querySelectorAll<HTMLButtonElement>('.tabs [role=tab]').forEach((b) =>
    b.addEventListener('click', () => {
      filter = b.dataset.f as typeof filter;
      page = 1;
      document.querySelectorAll<HTMLButtonElement>('.tabs [role=tab]').forEach((x) => {
        x.classList.toggle('on', x === b);
        x.setAttribute('aria-selected', String(x === b));
      });
      void loadRooms();
    }),
  );
  $('btn-create-xq').addEventListener('click', () => void createRoom('xiangqi'));
  $('btn-create-pk').addEventListener('click', () => void createRoom('poker'));
  $('btn-ai').addEventListener('click', (e) => void startAi(e.currentTarget as HTMLButtonElement));
  const s = connectSocket();
  s.on('connect', () => {
    s.emit('lobby:watch');
    void loadRooms();
  });
  if (s.connected) s.emit('lobby:watch');
  s.on('lobby:changed', () => void loadRooms());
  await loadRooms();
}

void main();
