// 按观看者裁剪棋盘（FR-022）：暗子只给出位置类型，type 恒为 null。这是暗子信息离开引擎的唯一出口。
import type { XqPiece } from '../../http/contract-types.js';
import { positionType, sq, type Board, type Side } from './board.js';
import { legalMoves } from './rules.js';

export function boardView(board: Board): XqPiece[] {
  const out: XqPiece[] = [];
  board.forEach((p, i) => {
    if (!p) return;
    out.push(
      p.hidden
        ? { square: sq(i), side: p.side, hidden: true, positionType: positionType(i, p.side), type: null }
        : { square: sq(i), side: p.side, hidden: false, positionType: null, type: p.type },
    );
  });
  return out;
}

export function legalMovesView(board: Board, side: Side): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [f, ts] of legalMoves(board, side)) out[sq(f)] = ts.map(sq);
  return out;
}
