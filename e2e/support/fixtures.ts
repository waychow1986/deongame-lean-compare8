import { test as base, expect, request as pwRequest, type APIRequestContext, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';

export const BASE = process.env.AIDH_SERVICE_WEB_URL!;

export function hooksToken(): string {
  const t = process.env.AIDH_SECRET_TEST_HOOKS_TOKEN;
  if (!t) throw new Error('缺少测试身份 AIDH_SECRET_TEST_HOOKS_TOKEN：本用例要调用测试造数入口（/api/test/*）');
  return t;
}

export function randomName(): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let s = 't_';
  for (const b of randomBytes(10)) s += chars[b % chars.length];
  return s;
}

const HDR = { 'X-Requested-With': 'deongame' };

/** 一个测试玩家：独立的浏览器上下文（Cookie 隔离）+ 同一 Cookie 的接口客户端。 */
export class Player {
  context!: BrowserContext;
  page!: Page;
  api!: APIRequestContext;
  constructor(
    public username = randomName(),
    public password = 'pass1234',
  ) {}

  async open(browser: Browser): Promise<this> {
    this.context = await browser.newContext();
    this.page = await this.context.newPage();
    this.api = this.context.request;
    return this;
  }

  /** 经公开接口注册并登录（浏览器上下文同时得到会话 Cookie）。 */
  async signup(): Promise<this> {
    const r = await this.api.post('/api/auth/register', { headers: HDR, data: { username: this.username, password: this.password, confirmPassword: this.password } });
    expect(r.status(), await r.text()).toBe(201);
    await this.login();
    return this;
  }

  async login(): Promise<void> {
    const r = await this.api.post('/api/auth/login', { headers: HDR, data: { username: this.username, password: this.password } });
    expect(r.status()).toBe(200);
  }

  async post(path: string, data: unknown = {}) {
    const r = await this.api.post(path, { headers: HDR, data });
    return { status: r.status(), body: await r.json().catch(() => null) };
  }

  async get(path: string) {
    const r = await this.api.get(path, { headers: HDR });
    return { status: r.status(), body: await r.json().catch(() => null) };
  }

  async me() {
    return (await this.get('/api/me')).body;
  }

  async close(): Promise<void> {
    await this.context?.close().catch(() => undefined);
  }
}

/** 测试造数入口客户端（plan.md §6.4）。 */
export async function hooks(): Promise<APIRequestContext> {
  return pwRequest.newContext({ baseURL: BASE, extraHTTPHeaders: { 'X-Test-Hooks-Token': hooksToken(), 'X-Requested-With': 'deongame' } });
}

/** 清理：删除测试账号（造数入口 7）。没有造数令牌时退而让账号退出所在房间。 */
export async function cleanup(players: Player[]): Promise<void> {
  const token = process.env.AIDH_SECRET_TEST_HOOKS_TOKEN;
  if (token) {
    const h = await hooks();
    for (const p of players) await h.delete(`/api/test/users/${encodeURIComponent(p.username)}`).catch(() => undefined);
    await h.dispose();
  } else {
    for (const p of players) {
      const me = await p.me().catch(() => null);
      const room = me?.currentRoom;
      if (room) await p.post(`/api/rooms/${room.roomId}/leave`).catch(() => undefined);
    }
  }
  for (const p of players) await p.close();
}

type Fixtures = { players: (n: number) => Promise<Player[]> };

export const test = base.extend<Fixtures>({
  players: async ({ browser }, use) => {
    const made: Player[] = [];
    await use(async (n: number) => {
      const out: Player[] = [];
      for (let i = 0; i < n; i++) {
        const p = await new Player().open(browser);
        made.push(p);
        out.push(p);
      }
      return out;
    });
    await cleanup(made);
  },
});

export { expect };

// ---------- 象棋辅助 ----------

/** 两名玩家经接口开一局联机盲棋（A 执红），双方打开对局页面。 */
export async function startOnlineXiangqi(a: Player, b: Player): Promise<string> {
  await a.signup();
  await b.signup();
  const r = await a.post('/api/rooms', { game: 'xiangqi' });
  expect(r.status).toBe(201);
  const roomId = r.body.room.roomId as string;
  expect((await b.post(`/api/rooms/${roomId}/join`)).status).toBe(200);
  await a.page.goto(`/xiangqi/${roomId}`);
  await b.page.goto(`/xiangqi/${roomId}`);
  await expect(a.page.getByRole('grid', { name: '棋盘' })).toBeVisible();
  await expect(b.page.getByRole('grid', { name: '棋盘' })).toBeVisible();
  return roomId;
}

export function square(page: Page, sq: string) {
  return page.locator(`[data-square="${sq}"]`);
}

/** 造数入口 2：布置局面。 */
export async function setPosition(roomId: string, turn: 'red' | 'black', pieces: { square: string; side: 'red' | 'black'; type: string; hidden: boolean }[]) {
  const h = await hooks();
  const r = await h.put(`/api/test/rooms/${roomId}/xiangqi/position`, { data: { turn, pieces } });
  expect(r.status(), await r.text()).toBe(200);
  await h.dispose();
}

export async function fastForward(roomId: string, seconds: number) {
  const h = await hooks();
  const r = await h.post(`/api/test/rooms/${roomId}/fast-forward`, { data: { seconds } });
  expect(r.status(), await r.text()).toBe(200);
  await h.dispose();
}

export async function hiddenPieces(roomId: string): Promise<{ gameNo: number; pieces: { square: string; side: string; type: string }[] }> {
  const h = await hooks();
  const r = await h.get(`/api/test/rooms/${roomId}/xiangqi/hidden`);
  expect(r.status()).toBe(200);
  const body = await r.json();
  await h.dispose();
  return body;
}

export async function setBalances(username: string, v: { xiangqiScore?: number; chipBalance?: number }) {
  const h = await hooks();
  const r = await h.put(`/api/test/users/${encodeURIComponent(username)}/balances`, { data: v });
  expect(r.status(), await r.text()).toBe(200);
  await h.dispose();
}

/** 点选并走一步。 */
export async function move(page: Page, from: string, to: string) {
  await square(page, from).click();
  await expect(square(page, to)).toHaveAttribute('data-target', 'true');
  await square(page, to).click();
}

export const P = (sq: string, side: 'red' | 'black', type: string, hidden = false) => ({ square: sq, side, type, hidden });

// ---------- 德州辅助 ----------

export async function setDeck(roomId: string, cards: string[]) {
  const h = await hooks();
  const r = await h.put(`/api/test/rooms/${roomId}/poker/next-deck`, { data: { cards } });
  expect(r.status(), await r.text()).toBe(204);
  await h.dispose();
}

export async function setBotPolicy(roomId: string, policy: 'default' | 'check-call' | 'fold') {
  const h = await hooks();
  const r = await h.put(`/api/test/rooms/${roomId}/poker/bot-policy`, { data: { policy } });
  expect(r.status(), await r.text()).toBe(204);
  await h.dispose();
}

/** 房主经接口建德州房并打开牌桌页面。 */
export async function openPokerRoom(owner: Player): Promise<string> {
  const r = await owner.post('/api/rooms', { game: 'poker' });
  expect(r.status).toBe(201);
  const roomId = r.body.room.roomId as string;
  await owner.page.goto(`/poker/${roomId}`);
  await expect(owner.page.getByText('在座 1 / 9 人')).toBeVisible();
  return roomId;
}

export function seatGroup(page: Page, seat: number) {
  return page.locator(`[role="group"][data-seat="${seat}"]`);
}
