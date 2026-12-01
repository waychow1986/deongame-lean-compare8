import { test, expect, startOnlineXiangqi, setPosition, square, move, P } from './support/fixtures.js';

test('AC9 翻开后的象、士可以过河、离开九宫并继续走', async ({ players }) => {
  const [a, b] = await players(2);
  const roomId = await startOnlineXiangqi(a, b);
  await setPosition(roomId, 'red', [
    P('e0', 'red', 'king'), P('f9', 'black', 'king'),
    P('c4', 'red', 'elephant'), P('f2', 'red', 'advisor'),
    P('a9', 'black', 'rook'),
  ]);
  await a.page.reload();
  await b.page.reload();
  // 象过河 c4 → e6
  await move(a.page, 'c4', 'e6');
  await expect(square(b.page, 'e6')).toHaveAttribute('aria-label', 'e6 红方相');
  await move(b.page, 'a9', 'a8');
  // 在对岸继续走 e6 → g8
  await move(a.page, 'e6', 'g8');
  await expect(square(b.page, 'g8')).toHaveAttribute('aria-label', 'g8 红方相');
  await move(b.page, 'a8', 'a7');
  // 仕离开九宫 f2 → g3，再走 g3 → h4
  await move(a.page, 'f2', 'g3');
  await move(b.page, 'a7', 'a6');
  await move(a.page, 'g3', 'h4');
  await expect(square(b.page, 'h4')).toHaveAttribute('aria-label', 'h4 红方仕');
  const st = (await a.get(`/api/rooms/${roomId}/state`)).body;
  expect(st.moveNumber).toBe(7);
});
