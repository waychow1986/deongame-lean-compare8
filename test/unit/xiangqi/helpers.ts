import { emptyBoard, idx, type Board, type PieceType, type Side } from '../../../src/server/games/xiangqi/board.js';

/** 用 "e0:red:king" / "b0:red:horse:hidden" 这样的写法摆局面。 */
export function makeBoard(spec: string[]): Board {
  const b = emptyBoard();
  for (const s of spec) {
    const [square, side, type, hidden] = s.split(':');
    b[idx(square)] = { side: side as Side, type: type as PieceType, hidden: hidden === 'hidden' };
  }
  return b;
}

export const sorted = (xs: string[]) => [...xs].sort();
