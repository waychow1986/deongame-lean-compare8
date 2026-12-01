// 一局盲棋的引擎状态：走棋、翻开、吃子亮身份、终局判定（FR-025、FR-028、FR-032、FR-033、FR-037）。
import type { CapturedPiece, XqMove } from '../../http/contract-types.js';
import { idx, other, sq, type Board, type Side } from './board.js';
import { checkMove, hasLegalMove, isInCheck, movementType, type IllegalReason } from './rules.js';

export type EndReason = 'checkmate' | 'stalemate' | 'resign' | 'timeout' | 'disconnect' | 'bare-kings';

export interface EngineResult {
  winner: Side | null;
  reason: EndReason;
}

export type PlayOutcome =
  | { ok: true; move: XqMove }
  | { ok: false; reason: IllegalReason | 'GAME_OVER'; message: string };

export class XiangqiEngine {
  moves: XqMove[] = [];
  captured: { red: CapturedPiece[]; black: CapturedPiece[] } = { red: [], black: [] };
  result: EngineResult | null = null;

  constructor(
    public board: Board,
    public turn: Side = 'red',
  ) {}

  get moveNumber(): number {
    return this.moves.length;
  }

  play(from: string, to: string): PlayOutcome {
    if (this.result) return { ok: false, reason: 'GAME_OVER', message: '对局已经结束' };
    const f = idx(from);
    const t = idx(to);
    const side = this.turn;
    const chk = checkMove(this.board, side, f, t);
    if (!chk.ok) return chk;
    const piece = this.board[f]!;
    const movedAs = movementType(this.board, f);
    const target = this.board[t];
    let captured: CapturedPiece | null = null;
    if (target) {
      captured = { side: target.side, type: target.type, wasHidden: target.hidden };
      this.captured[target.side].push(captured);
    }
    const revealed = piece.hidden ? piece.type : null;
    this.board[t] = { ...piece, hidden: false };
    this.board[f] = null;
    const opp = other(side);
    const check = isInCheck(this.board, opp);
    const move: XqMove = { n: this.moves.length + 1, side, from, to, movedAs, revealed, captured, check };
    this.moves.push(move);
    this.turn = opp;
    this.judge();
    return { ok: true, move };
  }

  /** 每步后对轮到的一方判定终局。 */
  judge(): void {
    if (this.result) return;
    const pieces = this.board.filter(Boolean);
    if (pieces.length === 2 && pieces.every((p) => p!.type === 'king')) {
      this.result = { winner: null, reason: 'bare-kings' };
      return;
    }
    if (!hasLegalMove(this.board, this.turn)) {
      this.result = { winner: other(this.turn), reason: isInCheck(this.board, this.turn) ? 'checkmate' : 'stalemate' };
    }
  }

  resign(side: Side): void {
    if (!this.result) this.result = { winner: other(side), reason: 'resign' };
  }

  timeout(side: Side): void {
    if (!this.result) this.result = { winner: other(side), reason: 'timeout' };
  }

  disconnect(side: Side): void {
    if (!this.result) this.result = { winner: other(side), reason: 'disconnect' };
  }

  lastMove(): XqMove | null {
    return this.moves[this.moves.length - 1] ?? null;
  }

  static squareName = sq;
}
