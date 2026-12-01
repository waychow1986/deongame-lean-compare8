// 坐标（ICCS：列 a～i，行 0～9，红方底线为 0）、原始位置与位置类型。
import type { PieceType, Side } from '../../http/contract-types.js';

export type { PieceType, Side };

export interface Piece {
  side: Side;
  type: PieceType;
  hidden: boolean;
}

export type Board = (Piece | null)[];

export const COLS = 'abcdefghi';

export function idx(square: string): number {
  const c = COLS.indexOf(square[0]);
  const r = Number(square[1]);
  if (square.length !== 2 || c < 0 || !(r >= 0 && r <= 9)) throw new Error('bad square ' + square);
  return r * 9 + c;
}

export function sq(i: number): string {
  return COLS[i % 9] + String(Math.floor(i / 9));
}

export const col = (i: number) => i % 9;
export const row = (i: number) => Math.floor(i / 9);
export const at = (c: number, r: number) => r * 9 + c;
export const onBoard = (c: number, r: number) => c >= 0 && c < 9 && r >= 0 && r <= 9;
export const other = (s: Side): Side => (s === 'red' ? 'black' : 'red');

/** 红方 16 个原始位置（黑方按行号 9-r 镜像）。 */
const RED_ORIGINAL: [string, PieceType][] = [
  ['a0', 'rook'], ['b0', 'horse'], ['c0', 'elephant'], ['d0', 'advisor'], ['e0', 'king'],
  ['f0', 'advisor'], ['g0', 'elephant'], ['h0', 'horse'], ['i0', 'rook'],
  ['b2', 'cannon'], ['h2', 'cannon'],
  ['a3', 'pawn'], ['c3', 'pawn'], ['e3', 'pawn'], ['g3', 'pawn'], ['i3', 'pawn'],
];

const POSITION_TYPE: Record<Side, Map<number, PieceType>> = { red: new Map(), black: new Map() };
for (const [s, t] of RED_ORIGINAL) {
  const i = idx(s);
  POSITION_TYPE.red.set(i, t);
  POSITION_TYPE.black.set(at(col(i), 9 - row(i)), t);
}

/** 原始位置对应的棋子类型；不是该方原始位置时为 null。 */
export function positionType(i: number, side: Side): PieceType | null {
  return POSITION_TYPE[side].get(i) ?? null;
}

/** 一方 16 个原始位置（含将帅）。 */
export function originalSquares(side: Side): number[] {
  return [...POSITION_TYPE[side].keys()];
}

export function kingHome(side: Side): number {
  return side === 'red' ? idx('e0') : idx('e9');
}

/** 每方 15 枚非将帅棋子的类型多重集合。 */
export const NON_KING_SET: PieceType[] = RED_ORIGINAL.filter(([, t]) => t !== 'king').map(([, t]) => t);

export function inPalace(i: number, side: Side): boolean {
  const c = col(i);
  const r = row(i);
  if (c < 3 || c > 5) return false;
  return side === 'red' ? r <= 2 : r >= 7;
}

/** 是否已过河（以棋子所属一方为准）。 */
export function crossedRiver(i: number, side: Side): boolean {
  return side === 'red' ? row(i) >= 5 : row(i) <= 4;
}

export function emptyBoard(): Board {
  return new Array<Piece | null>(90).fill(null);
}

export function cloneBoard(b: Board): Board {
  return b.map((p) => (p ? { ...p } : null));
}

const RED_NAMES: Record<PieceType, string> = { king: '帥', advisor: '仕', elephant: '相', horse: '傌', rook: '俥', cannon: '炮', pawn: '兵' };
const BLACK_NAMES: Record<PieceType, string> = { king: '將', advisor: '士', elephant: '象', horse: '馬', rook: '車', cannon: '砲', pawn: '卒' };

/** 棋子的传统字样（FR-023）。 */
export function pieceName(side: Side, type: PieceType): string {
  return (side === 'red' ? RED_NAMES : BLACK_NAMES)[type];
}

/** 提示里用的简体类型名。 */
export function typeWord(side: Side, type: PieceType): string {
  const red: Record<PieceType, string> = { king: '帅', advisor: '仕', elephant: '相', horse: '马', rook: '车', cannon: '炮', pawn: '兵' };
  const black: Record<PieceType, string> = { king: '将', advisor: '士', elephant: '象', horse: '马', rook: '车', cannon: '炮', pawn: '卒' };
  return (side === 'red' ? red : black)[type];
}
