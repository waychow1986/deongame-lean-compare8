// 盲棋走法：暗子按位置类型、明子按真实身份（士、象放宽），将军、照面与合法着（FR-024～FR-030）。
import {
  at, col, row, onBoard, inPalace, crossedRiver, positionType, other, cloneBoard, typeWord,
  type Board, type PieceType, type Side,
} from './board.js';

/** 这枚棋子按什么走：暗子按所在原始位置的类型，明子按真实身份。 */
export function movementType(board: Board, i: number): PieceType {
  const p = board[i]!;
  if (p.hidden) return positionType(i, p.side) ?? p.type;
  return p.type;
}

const ORTHO: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAG: [number, number][] = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const HORSE: [number, number, number, number][] = [
  [1, 2, 0, 1], [-1, 2, 0, 1], [1, -2, 0, -1], [-1, -2, 0, -1],
  [2, 1, 1, 0], [2, -1, 1, 0], [-2, 1, -1, 0], [-2, -1, -1, 0],
];

/** 伪合法落点（不考虑走后被将军），不含己方棋子所在点。 */
export function pseudoTargets(board: Board, i: number): number[] {
  const p = board[i];
  if (!p) return [];
  const c = col(i);
  const r = row(i);
  const out: number[] = [];
  const own = (j: number) => board[j]?.side === p.side;
  const add = (cc: number, rr: number) => {
    if (!onBoard(cc, rr)) return;
    const j = at(cc, rr);
    if (!own(j)) out.push(j);
  };
  const type = movementType(board, i);
  switch (type) {
    case 'rook':
      for (const [dc, dr] of ORTHO) {
        for (let cc = c + dc, rr = r + dr; onBoard(cc, rr); cc += dc, rr += dr) {
          const j = at(cc, rr);
          if (board[j]) {
            if (!own(j)) out.push(j);
            break;
          }
          out.push(j);
        }
      }
      break;
    case 'cannon':
      for (const [dc, dr] of ORTHO) {
        let screen = false;
        for (let cc = c + dc, rr = r + dr; onBoard(cc, rr); cc += dc, rr += dr) {
          const j = at(cc, rr);
          if (!screen) {
            if (board[j]) screen = true;
            else out.push(j);
          } else if (board[j]) {
            if (!own(j)) out.push(j);
            break;
          }
        }
      }
      break;
    case 'horse':
      for (const [dc, dr, lc, lr] of HORSE) {
        if (!onBoard(c + lc, r + lr) || board[at(c + lc, r + lr)]) continue;
        add(c + dc, r + dr);
      }
      break;
    case 'elephant':
      // 明象不受河界限制（FR-026）；暗子只在原始相位上，走不过河
      for (const [dc, dr] of DIAG) {
        if (!onBoard(c + dc, r + dr) || board[at(c + dc, r + dr)]) continue;
        add(c + 2 * dc, r + 2 * dr);
      }
      break;
    case 'advisor':
      // 暗子在仕位只能在九宫内斜走一格；明仕不受九宫限制（FR-024、FR-026）
      for (const [dc, dr] of DIAG) {
        const cc = c + dc;
        const rr = r + dr;
        if (!onBoard(cc, rr)) continue;
        if (p.hidden && !inPalace(at(cc, rr), p.side)) continue;
        add(cc, rr);
      }
      break;
    case 'king':
      for (const [dc, dr] of ORTHO) {
        const cc = c + dc;
        const rr = r + dr;
        if (onBoard(cc, rr) && inPalace(at(cc, rr), p.side)) add(cc, rr);
      }
      break;
    case 'pawn': {
      const fwd = p.side === 'red' ? 1 : -1;
      add(c, r + fwd);
      if (!p.hidden && crossedRiver(i, p.side)) {
        add(c - 1, r);
        add(c + 1, r);
      }
      break;
    }
  }
  return out;
}

export function findKing(board: Board, side: Side): number {
  for (let i = 0; i < 90; i++) {
    const p = board[i];
    if (p && p.side === side && p.type === 'king' && !p.hidden) return i;
  }
  return -1;
}

/** 某点是否被 bySide 的棋子攻击（暗子按位置类型算，FR-029）。 */
export function isAttacked(board: Board, target: number, bySide: Side): boolean {
  for (let i = 0; i < 90; i++) {
    const p = board[i];
    if (!p || p.side !== bySide) continue;
    if (pseudoTargets(board, i).includes(target)) return true;
  }
  return false;
}

export function isInCheck(board: Board, side: Side): boolean {
  const k = findKing(board, side);
  return k >= 0 && isAttacked(board, k, other(side));
}

/** 将帅在同一列上照面、中间没有棋子。 */
export function kingsFacing(board: Board): boolean {
  const a = findKing(board, 'red');
  const b = findKing(board, 'black');
  if (a < 0 || b < 0 || col(a) !== col(b)) return false;
  for (let r = row(a) + 1; r < row(b); r++) if (board[at(col(a), r)]) return false;
  return true;
}

export function applyRaw(board: Board, from: number, to: number): Board {
  const nb = cloneBoard(board);
  nb[to] = nb[from];
  nb[from] = null;
  return nb;
}

/** 一方全部合法着：from → [to...]。 */
export function legalMoves(board: Board, side: Side): Map<number, number[]> {
  const out = new Map<number, number[]>();
  for (let i = 0; i < 90; i++) {
    const p = board[i];
    if (!p || p.side !== side) continue;
    const ts = pseudoTargets(board, i).filter((t) => {
      const nb = applyRaw(board, i, t);
      return !isInCheck(nb, side) && !kingsFacing(nb);
    });
    if (ts.length) out.set(i, ts);
  }
  return out;
}

export function hasLegalMove(board: Board, side: Side): boolean {
  for (let i = 0; i < 90; i++) {
    const p = board[i];
    if (!p || p.side !== side) continue;
    for (const t of pseudoTargets(board, i)) {
      const nb = applyRaw(board, i, t);
      if (!isInCheck(nb, side) && !kingsFacing(nb)) return true;
    }
  }
  return false;
}

export type IllegalReason = 'NOT_OWN_PIECE' | 'HIDDEN_PATTERN' | 'PIECE_PATTERN' | 'OWN_PIECE_AT_TARGET' | 'SELF_CHECK' | 'FLYING_GENERAL';

export type MoveCheck = { ok: true } | { ok: false; reason: IllegalReason; message: string };

const PATTERN_MSG: Record<PieceType, (side: Side) => string> = {
  rook: () => '车只能直走，且中间不能隔子',
  horse: () => '马走日，且不能蹩马腿',
  cannon: () => '炮直走，吃子时必须隔一个子',
  elephant: (s) => `${typeWord(s, 'elephant')}走田字，且不能塞${typeWord(s, 'elephant')}眼`,
  advisor: (s) => `${typeWord(s, 'advisor')}只能斜走一格`,
  king: (s) => `${typeWord(s, 'king')}只能在九宫内直走一格`,
  pawn: (s) => `${typeWord(s, 'pawn')}没过河只能向前走一格，过河后可以向前或横走一格，不能后退`,
};

/** 校验一步棋；不合法时给出原因与提示（plan.md §4.5 ILLEGAL_MOVE）。 */
export function checkMove(board: Board, side: Side, from: number, to: number): MoveCheck {
  const p = board[from];
  if (!p || p.side !== side) return { ok: false, reason: 'NOT_OWN_PIECE', message: '只能走自己的棋子' };
  if (board[to]?.side === side) return { ok: false, reason: 'OWN_PIECE_AT_TARGET', message: '不能吃自己的棋子' };
  if (!pseudoTargets(board, from).includes(to)) {
    const t = movementType(board, from);
    if (p.hidden) {
      const w = typeWord(side, t);
      return { ok: false, reason: 'HIDDEN_PATTERN', message: `暗子在${w}位，第一步只能按${w}走` };
    }
    return { ok: false, reason: 'PIECE_PATTERN', message: PATTERN_MSG[t](side) };
  }
  const nb = applyRaw(board, from, to);
  if (kingsFacing(nb)) return { ok: false, reason: 'FLYING_GENERAL', message: '这样走后将帅会照面' };
  if (isInCheck(nb, side)) return { ok: false, reason: 'SELF_CHECK', message: `这样走后你的${typeWord(side, 'king')}会被将军` };
  return { ok: true };
}
