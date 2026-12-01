// 电脑走棋（AC5、FR-036）：只读取裁剪后的棋盘（看不到任何暗子身份），对每个合法着打分取最高。
import type { CapturedPiece, PieceType, XqPiece } from '../../http/contract-types.js';
import { emptyBoard, idx, NON_KING_SET, other, sq, type Board, type Side } from './board.js';
import { applyRaw, hasLegalMove, isAttacked, isInCheck, legalMoves } from './rules.js';

const VALUE: Record<PieceType, number> = { rook: 9, cannon: 4.5, horse: 4, elephant: 2, advisor: 2, pawn: 1, king: 0 };

export interface BotInput {
  side: Side;
  board: XqPiece[];
  captured: { red: CapturedPiece[]; black: CapturedPiece[] };
}

/** 从裁剪后的棋盘重建引擎棋盘：暗子的 type 用位置类型代替（走法只取决于位置类型）。 */
export function boardFromView(pieces: XqPiece[]): Board {
  const b = emptyBoard();
  for (const p of pieces) {
    b[idx(p.square)] = { side: p.side, type: (p.hidden ? p.positionType : p.type) as PieceType, hidden: p.hidden };
  }
  return b;
}

/** 一方还没翻开的棋子的平均子力（按已知的明子与被吃子推算）。 */
function unknownAverage(pieces: XqPiece[], captured: CapturedPiece[], side: Side): number {
  const pool = [...NON_KING_SET];
  const remove = (t: PieceType) => {
    const k = pool.indexOf(t);
    if (k >= 0) pool.splice(k, 1);
  };
  for (const p of pieces) if (p.side === side && !p.hidden && p.type && p.type !== 'king') remove(p.type);
  for (const c of captured) if (c.side === side) remove(c.type);
  if (!pool.length) return 2;
  return pool.reduce((s, t) => s + VALUE[t], 0) / pool.length;
}

export function chooseMove(input: BotInput, rand: () => number = Math.random): { from: string; to: string } | null {
  const { side } = input;
  const opp = other(side);
  const board = boardFromView(input.board);
  const hiddenAt = new Set(input.board.filter((p) => p.hidden).map((p) => idx(p.square)));
  const typeAt = new Map(input.board.filter((p) => !p.hidden).map((p) => [idx(p.square), p.type as PieceType]));
  const myUnknown = unknownAverage(input.board, input.captured[side], side);
  const oppUnknown = unknownAverage(input.board, input.captured[opp], opp);
  const valueAt = (i: number, owner: Side) => (hiddenAt.has(i) ? (owner === side ? myUnknown : oppUnknown) : VALUE[typeAt.get(i) ?? 'pawn']);

  let best: { from: number; to: number; score: number } | null = null;
  for (const [f, ts] of legalMoves(board, side)) {
    for (const t of ts) {
      let score = 0;
      const nb = applyRaw(board, f, t);
      nb[t] = { ...nb[t]!, hidden: false };
      const target = board[t];
      if (target) score += valueAt(t, opp);
      const gives = isInCheck(nb, opp);
      if (gives && !hasLegalMove(nb, opp)) score += 10000;
      if (gives) score += 0.5;
      if (!gives && !hasLegalMove(nb, opp)) score += 10000; // 困毙同样获胜
      // 走后落点被攻击且没有保护：减去自身子力
      if (isAttacked(nb, t, opp)) {
        const guard = applyRaw(nb, t, t);
        guard[t] = { side: opp, type: 'pawn', hidden: false };
        const defended = isAttacked(guard, t, side);
        const own = hiddenAt.has(f) ? myUnknown : VALUE[typeAt.get(f) ?? 'pawn'];
        score -= defended ? Math.max(0, own - (target ? valueAt(t, opp) : 0)) / 2 : own;
      }
      score += (rand() - 0.5) * 0.2;
      if (!best || score > best.score) best = { from: f, to: t, score };
    }
  }
  return best ? { from: sq(best.from), to: sq(best.to) } : null;
}
