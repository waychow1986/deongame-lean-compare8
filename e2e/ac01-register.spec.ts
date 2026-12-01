import { test, expect } from './support/fixtures.js';

test.describe('AC1 注册', () => {
  test('用未被占用的用户名注册后可以登录', async ({ players }) => {
    const [p] = await players(1);
    const page = p.page;
    await page.goto('/register');
    await expect(page.getByRole('heading', { name: '注册账号' })).toBeVisible();
    await page.getByLabel('用户名').fill(p.username);
    await page.getByLabel('密码', { exact: true }).fill(p.password);
    await page.getByLabel('确认密码').fill(p.password);
    await page.getByRole('button', { name: '注册' }).click();
    await expect(page).toHaveURL(/\/login\?notice=registered/);
    await expect(page.getByText('注册成功，请用新账号登录。')).toBeVisible();
    await page.getByLabel('密码').fill(p.password);
    await page.getByRole('button', { name: '登录' }).click();
    await expect(page).toHaveURL(/\/lobby$/);
    await expect(page.getByTestId('topbar-username')).toHaveText(p.username);
    await expect(page.getByTestId('topbar-score')).toHaveText('1,000');
    await expect(page.getByTestId('topbar-chips')).toHaveText('1,000');
  });

  test('用已被占用的用户名注册被拒绝并看到提示', async ({ players }) => {
    const [a, b] = await players(2);
    await a.signup();
    const page = b.page;
    await page.goto('/register');
    await page.getByLabel('用户名').fill(a.username);
    await page.getByLabel('密码', { exact: true }).fill('another123');
    await page.getByLabel('确认密码').fill('another123');
    await page.getByRole('button', { name: '注册' }).click();
    await expect(page.getByRole('alert').filter({ hasText: '已被占用' })).toBeVisible();
    await expect(page).toHaveURL(/\/register$/);
  });

  test('格式不对时在对应输入项旁边说明原因', async ({ players }) => {
    const [p] = await players(1);
    const page = p.page;
    await page.goto('/register');
    await page.getByLabel('用户名').fill('ab');
    await page.getByLabel('密码', { exact: true }).fill('123');
    await page.getByLabel('确认密码').fill('1234');
    await page.getByRole('button', { name: '注册' }).click();
    await expect(page.getByText('用户名为 3～16 个字符，只能用中文、英文字母、数字和下划线')).toBeVisible();
    await expect(page.getByText('密码长度为 6～32 位')).toBeVisible();
    await expect(page.getByText('两次输入的密码不一致')).toBeVisible();
  });
});
