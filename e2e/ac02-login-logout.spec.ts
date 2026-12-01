import { test, expect } from './support/fixtures.js';

test.describe('AC2 登录与退出', () => {
  test('正确登录进入大厅；退出后回到登录页且不能进入大厅', async ({ players }) => {
    const [p] = await players(1);
    await p.post('/api/auth/register', { username: p.username, password: p.password, confirmPassword: p.password });
    const page = p.page;
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: '登录 DeonGame' })).toBeVisible();
    await page.getByLabel('用户名').fill(p.username);
    await page.getByLabel('密码').fill(p.password);
    await page.getByRole('button', { name: '登录' }).click();
    await expect(page).toHaveURL(/\/lobby$/);
    await expect(page.getByRole('banner').getByText(p.username)).toBeVisible();

    await page.getByRole('button', { name: '退出登录' }).click();
    await page.getByRole('dialog').getByRole('button', { name: '确定' }).click();
    await expect(page).toHaveURL(/\/login\?notice=logged-out/);
    await expect(page.getByText('你已退出登录。')).toBeVisible();

    await page.goto('/lobby');
    await expect(page).toHaveURL(/\/login\?notice=auth-required/);
    await expect(page.getByText('请先登录')).toBeVisible();
  });

  test('密码错误时不能登录并看到提示', async ({ players }) => {
    const [p] = await players(1);
    await p.post('/api/auth/register', { username: p.username, password: p.password, confirmPassword: p.password });
    const page = p.page;
    await page.goto('/login');
    await page.getByLabel('用户名').fill(p.username);
    await page.getByLabel('密码').fill('wrong-password');
    await page.getByRole('button', { name: '登录' }).click();
    await expect(page.getByRole('alert')).toContainText('用户名或密码错误');
    await expect(page).toHaveURL(/\/login/);
    await page.goto('/lobby');
    await expect(page).toHaveURL(/\/login\?notice=auth-required/);
  });

  test('未登录不能进入房间页面', async ({ players }) => {
    const [p] = await players(1);
    await p.page.goto('/xiangqi/abcdefghij');
    await expect(p.page).toHaveURL(/\/login\?notice=auth-required/);
    await p.page.goto('/poker/abcdefghij');
    await expect(p.page).toHaveURL(/\/login\?notice=auth-required/);
  });
});
