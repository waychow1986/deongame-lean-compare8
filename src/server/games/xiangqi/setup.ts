import { randomInt } from 'node:crypto';
import { emptyBoard, idx, NON_KING_SET, originalSquares, positionType, type Board, type Side } from './board.js';

/** 随机源：返回 [0, n) 的整数。 */
export type Rand = (n: number) => number;
export const cryptoRand: Rand = (n) => randomInt(n);

/**
 * 开局布局（FR-021）：将帅明摆原位；每方 15 枚非将帅棋子的类型用 Fisher–Yates 打乱，
 * 背面朝上放在本方 15 个非将帅原始位置上，不会换到对方阵营。
 */
export function createInitialBoard(rand: Rand = cryptoRand): Board {
  const b = emptyBoard();
  b[idx('e0')] = { side: 'red', type: 'king', hidden: false };
  b[idx('e9')] = { side: 'black', type: 'king', hidden: false };
  for (const side of ['red', 'black'] as Side[]) {
    const types = [...NON_KING_SET];
    for (let i = types.length - 1; i > 0; i--) {
      const j = rand(i + 1);
      [types[i], types[j]] = [types[j], types[i]];
    }
    const squares = originalSquares(side).filter((i) => positionType(i, side) !== 'king');
    squares.forEach((sqi, k) => (b[sqi] = { side, type: types[k], hidden: true }));
  }
  return b;
}
