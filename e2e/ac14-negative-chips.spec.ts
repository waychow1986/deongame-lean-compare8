import { test, expect, openPokerRoom, setBotPolicy, setDeck, setBalances, fastForward } from './support/fixtures.js';

test('AC14 余额为负：显示负数，照常以 1000 额度参加，输了继续扣，换房间与重新登录后不变', async ({ players }) => {
  const [a] = await players(1);
  await a.signup();
  await setBalances(a.username, { chipBalance: -500 });
  await a.page.goto('/lobby');
  const chips = a.page.getByTestId('topbar-chips');
  await expect(chips).toHaveText('-500');
  await expect(chips).toHaveClass(/neg/);
  const roomId = await openPokerRoom(a);
  await a.page.getByRole('group', { name: '空座位 2' }).getByRole('button', { name: '+ 加入电脑玩家' }).click();
  await setBotPolicy(roomId, 'check-call');
  // A 拿 7♣ 2♦，电脑拿 A♠ A♦：A 全下 1000 输掉
  await setDeck(roomId, ['7c', 'As', '2d', 'Ad', '3h', 'Ks', 'Kd', '9h', '4h', 'Qc', '5s', 'Jd', '8s']);
  await a.page.getByRole('button', { name: '开始' }).click();
  await expect(a.page.locator('#action-bar')).toContainText('本手剩余 990');
  await a.page.getByRole('button', { name: '全下', exact: true }).click();
  await a.page.getByRole('button', { name: /^加注到 1,000$/ }).click();
  const res = a.page.getByTestId('hand-result');
  await expect(res).toContainText('你本手 −1,000，筹码余额 -500 → -1,500');
  await expect(res).toContainText('下一手仍按 1,000 额度参加');
  await expect(chips).toHaveText('-1,500');
  // 下一手照常参加：本手剩余按 1000 额度
  await fastForward(roomId, 5);
  await expect(a.page.getByTestId('hand-info')).toHaveText(/第 2 手/);
  const st = (await a.get(`/api/rooms/${roomId}/state`)).body;
  expect(st.seats[0].inHand).toBe(true);
  expect(st.seats[0].stack + st.seats[0].handBet).toBe(1000);
  // 这一手弃牌（大盲 20 计入），离开房间后余额 -1,520
  await a.page.getByRole('button', { name: '弃牌' }).click().catch(() => undefined);
  await expect(a.page.getByTestId('hand-result')).toBeVisible();
  await a.page.getByRole('button', { name: '离开房间' }).click();
  await a.page.getByRole('dialog').getByRole('button', { name: '离开' }).click();
  await expect(a.page).toHaveURL(/\/lobby/);
  const bal = (await a.me()).user.chipBalance;
  expect(bal).toBeLessThan(-1500);
  // 换房间、重新登录后保持不变
  const r2 = await openPokerRoom(a);
  await expect(a.page.locator('#action-bar')).toContainText(`筹码余额 ${bal.toLocaleString('en-US')}`);
  await a.post(`/api/rooms/${r2}/leave`);
  await a.page.goto('about:blank');
  await a.login();
  await a.page.goto('/lobby');
  await expect(chips).toHaveText(bal.toLocaleString('en-US'));
});
