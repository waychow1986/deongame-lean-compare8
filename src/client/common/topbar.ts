import type { MeResponse, User } from '../../server/http/contract-types';
import { api } from './api';
import { confirmDialog } from './dialog';
import { esc, fmt } from './format';
import { connectSocket } from './socket';

let current: User | null = null;

/** 已登录页面的公共顶栏（FR-006、LF-002）。 */
export function renderTopbar(user: User, opts: { back?: boolean } = {}): void {
  current = user;
  const el = document.getElementById('topbar')!;
  el.setAttribute('role', 'banner');
  el.innerHTML =
    `<a class="logo" href="/lobby">Deon<span>Game</span></a>` +
    (opts.back ? `<a class="back-link" href="/lobby">← 返回大厅</a>` : '') +
    `<div class="spacer"></div>` +
    `<div class="stat">象棋积分<b data-testid="topbar-score"></b></div>` +
    `<div class="stat">德州筹码余额<b data-testid="topbar-chips"></b></div>` +
    `<div class="user"><span class="avatar" aria-hidden="true">${esc([...user.username][0] ?? '?')}</span><span data-testid="topbar-username">${esc(user.username)}</span></div>` +
    `<button type="button" class="btn-ghost" id="btn-logout">退出登录</button>`;
  updateTopbar(user);
  document.getElementById('btn-logout')!.addEventListener('click', async () => {
    if (!(await confirmDialog('退出登录', '<p>确定退出登录吗？对局中退出按掉线处理。</p>', '确定', '取消'))) return;
    await api('POST', '/api/auth/logout', {}, { noAuthRedirect: true });
    location.href = '/login?notice=logged-out';
  });
}

export function updateTopbar(user: User): void {
  current = user;
  const s = document.querySelector<HTMLElement>('[data-testid="topbar-score"]');
  const c = document.querySelector<HTMLElement>('[data-testid="topbar-chips"]');
  if (s) s.textContent = fmt(user.xiangqiScore);
  if (c) {
    c.textContent = fmt(user.chipBalance);
    c.classList.toggle('neg', user.chipBalance < 0);
  }
}

export function currentUser(): User | null {
  return current;
}

/** 加载 /api/me 并画顶栏；同时订阅 me:changed 更新积分与余额。 */
export async function initPage(opts: { back?: boolean } = {}): Promise<MeResponse | null> {
  const r = await api<MeResponse>('GET', '/api/me');
  if (!r.ok) return null;
  renderTopbar(r.data.user, opts);
  const s = connectSocket();
  s.on('me:changed', (p: { user: User }) => updateTopbar(p.user));
  return r.data;
}
