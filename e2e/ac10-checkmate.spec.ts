import { test, expect, startOnlineXiangqi, setPosition, square, move, P } from './support/fixtures.js';

test('AC10 会被将军的走法被拒；将死后双方看到结果', async ({ players }) => {
  const [a, b] = await players(2);
  const roomId = await startOnlineXiangqi(a, b);
  await setPosition(roomId, 'red', [
    P('d0', 'red', 'king'), P('e9', 'black', 'king'),
    P('e3', 'red', 'pawn'), P('e5', 'black', 'cannon'),
    P('a8', 'red', 'rook'), P('h1', 'red', 'rook'),
  ]);
  await a.page.reload();
  await b.page.reload();
  // 帅 d0 → e0：黑炮 e5 隔 e3 打帅，自将，被拒
  await square(a.page, 'd0').click();
  await expect(square(a.page, 'e0')).not.toHaveAttribute('data-target', 'true');
  await square(a.page, 'e0').click();
  await expect(a.page.getByTestId('hint')).toContainText('这样走后你的帅会被将军');
  await expect(square(a.page, 'd0')).toHaveAttribute('aria-label', 'd0 红方帥');
  // 将死：h1 → h9
  await move(a.page, 'h1', 'h9');
  for (const [page, title] of [[a.page, '你赢了'], [b.page, '你输了']] as const) {
    const dlg = page.getByRole('dialog', { name: title });
    await expect(dlg).toBeVisible();
    await expect(dlg.getByTestId('result-reason')).toContainText('将死');
  }
  const st = (await b.get(`/api/rooms/${roomId}/state`)).body;
  expect(st.result).toMatchObject({ winner: 'red', reason: 'checkmate' });
});
