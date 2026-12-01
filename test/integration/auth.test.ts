import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startHarness, Client, randomName, type Harness } from './support/harness.js';

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => {
  await h.close();
});

describe('AC1 注册', () => {
  it('新用户名注册成功，初始积分与余额为 1000，不建立会话', async () => {
    const c = new Client(h);
    const r = await c.register();
    expect(r.status).toBe(201);
    expect(r.body.user).toMatchObject({ username: c.username, xiangqiScore: 1000, chipBalance: 1000 });
    expect(r.headers.get('set-cookie')).toBeNull();
    expect((await c.get('/api/me')).status).toBe(401);
  });

  it('重名（不区分大小写）被拒绝', async () => {
    const c = new Client(h);
    await c.register();
    const d = new Client(h, c.username.toUpperCase().replace('T_', 't_'));
    const r = await d.register();
    expect(r.status).toBe(409);
    expect(r.body.error).toMatchObject({ code: 'USERNAME_TAKEN', message: '这个用户名已被占用' });
    expect(r.body.error.details.fields.username).toBe('这个用户名已被占用');
  });

  it('格式不对时返回各字段提示', async () => {
    const c = new Client(h, 'ab', '123');
    const r = await c.post('/api/auth/register', { username: 'ab', password: '123', confirmPassword: '1234' });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('VALIDATION_FAILED');
    expect(Object.keys(r.body.error.details.fields).sort()).toEqual(['confirmPassword', 'password', 'username']);
  });
});

describe('AC2 登录与退出', () => {
  it('正确口令登录，/api/me 返回账号；退出后 401', async () => {
    const c = new Client(h);
    await c.register();
    const r = await c.login();
    expect(r.status).toBe(200);
    expect(r.headers.get('set-cookie')).toMatch(/dg_session=.+HttpOnly/i);
    const me = await c.get('/api/me');
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({ user: { username: c.username }, currentRoom: null });
    expect((await c.post('/api/auth/logout')).status).toBe(204);
    expect((await c.get('/api/me')).status).toBe(401);
  });

  it('口令错误与用户名不存在统一提示；未填写提示', async () => {
    const c = new Client(h);
    await c.register();
    const bad = await c.post('/api/auth/login', { username: c.username, password: 'wrongpass' });
    expect(bad.status).toBe(401);
    expect(bad.body.error).toMatchObject({ code: 'INVALID_CREDENTIALS', message: '用户名或密码错误' });
    const none = await c.post('/api/auth/login', { username: randomName(), password: 'whatever' });
    expect(none.body.error.message).toBe('用户名或密码错误');
    const empty = await c.post('/api/auth/login', { username: '', password: '' });
    expect(empty.status).toBe(400);
    expect(empty.body.error.code).toBe('MISSING_FIELDS');
  });

  it('未登录访问受保护页面被带到登录页；接口 401', async () => {
    const c = new Client(h);
    for (const p of ['/lobby', '/xiangqi/abc', '/poker/abc']) {
      const r = await c.get(p);
      expect(r.status).toBe(302);
      expect(r.headers.get('location')).toBe('/login?notice=auth-required');
    }
    expect((await c.get('/api/rooms')).status).toBe(401);
  });

  it('另一处登录顶替之前的会话（A-02）', async () => {
    const a = new Client(h);
    await a.signup();
    const b = new Client(h, a.username, a.password);
    await b.login();
    expect((await a.get('/api/me')).status).toBe(401);
    expect((await b.get('/api/me')).status).toBe(200);
  });

  it('改变状态的请求缺少 X-Requested-With 被拒', async () => {
    const r = await fetch(h.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    expect(r.status).toBe(403);
    expect(((await r.json()) as any).error.code).toBe('CSRF_REJECTED');
  });
});
