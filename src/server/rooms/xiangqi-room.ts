// 象棋房间状态机：联机/人机、开局、走棋、认输、结算计分、再来一局、计时、掉线与重连（FR-034～FR-045）。
import type {
  LobbyRoom, RoomMode, RoomRef, User, XiangqiState, XqPlayer, XqResult, PieceType,
} from '../http/contract-types.js';
import { ApiError } from '../http/errors.js';
import { log } from '../log.js';
import { Deadlines } from './deadlines.js';
import type { Room, RoomContext } from './types.js';
import type { RoomFactory } from './registry.js';
import { XiangqiEngine } from '../games/xiangqi/game.js';
import { createInitialBoard } from '../games/xiangqi/setup.js';
import { boardView, legalMovesView } from '../games/xiangqi/view.js';
import { chooseMove } from '../games/xiangqi/bot.js';
import { emptyBoard, idx, other, positionType, sq, type Side } from '../games/xiangqi/board.js';
import { isInCheck } from '../games/xiangqi/rules.js';
import { settleXiangqi } from '../services/xiangqi-scoring.js';
import { settleWithRetry } from '../services/settle-retry.js';

export const MOVE_SECONDS = 60;
export const RECONNECT_SECONDS = 60;
const BOT = 'bot' as const;

interface Member {
  userId: number;
  username: string;
  score: number;
}

type Seat = number | typeof BOT | null;

/** 结算写库失败、正在重试期间的操作：对局已分出结果，还没完成结算。 */
function settlingError(): ApiError {
  return new ApiError(409, 'GAME_NOT_ACTIVE', '对局已结束，正在结算，请稍候');
}

export function createXiangqiRoom(mode: RoomMode): RoomFactory {
  return (id, ctx) => new XiangqiRoom(id, ctx, mode);
}

export class XiangqiRoom implements Room {
  readonly game = 'xiangqi' as const;
  readonly createdAt: number;
  name = '';
  status: 'waiting' | 'playing' | 'ended' | 'closed' = 'waiting';
  private members: Member[] = [];
  private seats: { red: Seat; black: Seat } = { red: null, black: null };
  private engine: XiangqiEngine | null = null;
  private gameNo = 0;
  private result: XqResult | null = null;
  private rematch = { red: false, black: false };
  private disconnected = new Map<number, true>();
  private deadlines: Deadlines;
  private botTimer: { cancel(): void } | null = null;
  private finishing = false;

  constructor(
    readonly id: string,
    private ctx: RoomContext,
    readonly mode: RoomMode,
  ) {
    this.createdAt = ctx.clock.now();
    this.deadlines = new Deadlines(ctx.clock, (fn) => ctx.enqueue(fn));
  }

  isClosed(): boolean {
    return this.status === 'closed';
  }

  memberIds(): number[] {
    return this.members.map((m) => m.userId);
  }

  private sideOf(userId: number): Side | null {
    if (this.seats.red === userId) return 'red';
    if (this.seats.black === userId) return 'black';
    return null;
  }

  private member(userId: number): Member | undefined {
    return this.members.find((m) => m.userId === userId);
  }

  // ---------- 加入、离开 ----------

  join(user: User): void {
    const m: Member = { userId: user.id, username: user.username, score: user.xiangqiScore };
    if (this.members.length === 0) {
      this.members.push(m);
      this.name = `${user.username}的房间`;
      this.seats.red = user.id; // 房主执红（FR-034），人机时玩家执红（FR-036）
      if (this.mode === 'ai') {
        this.seats.black = BOT;
        this.startGame();
      }
      return;
    }
    if (this.mode === 'ai' || this.status !== 'waiting' || this.members.length >= 2) {
      throw new ApiError(409, 'ROOM_FULL', '房间已满，无法加入', { reason: 'full' });
    }
    this.members.push(m);
    this.seats.black = user.id;
    this.startGame();
  }

  leave(userId: number): void {
    if (this.finishing) throw settlingError();
    if (this.status === 'playing') throw new ApiError(409, 'GAME_IN_PROGRESS', '对局进行中，请先认输');
    log.info('room left', { event: 'room.left', roomId: this.id, userId });
    // 等待对手时房主离开、对局结束后任一方离开：房间关闭（FR-035、FR-039）
    this.close();
  }

  async forceRemove(userId: number): Promise<void> {
    const side = this.sideOf(userId);
    if (this.status === 'playing' && !this.finishing && this.engine && side) {
      this.engine.resign(side);
      await this.finish();
    }
    this.close();
  }

  private close(): void {
    if (this.status === 'closed') return;
    this.status = 'closed';
    this.deadlines.dispose();
    this.botTimer?.cancel();
    this.ctx.closed();
    log.info('room closed', { event: 'room.closed', roomId: this.id });
  }

  dispose(): void {
    this.deadlines.dispose();
    this.botTimer?.cancel();
  }

  // ---------- 对局 ----------

  private startGame(): void {
    this.gameNo++;
    this.engine = new XiangqiEngine(createInitialBoard(), 'red');
    this.status = 'playing';
    this.result = null;
    this.rematch = { red: false, black: false };
    log.info('xiangqi game started', { event: 'xiangqi.started', roomId: this.id, gameNo: this.gameNo, mode: this.mode });
    for (const uid of this.disconnected.keys()) this.armReconnect(uid);
    this.afterTurnChange();
  }

  /** 轮到谁：真人设每步截止；电脑排程走棋（FR-043、A-04）。 */
  private afterTurnChange(): void {
    this.deadlines.clear('turn');
    this.botTimer?.cancel();
    this.botTimer = null;
    const e = this.engine;
    if (!e || e.result || this.status !== 'playing') return;
    const who = this.seats[e.turn];
    const gameNo = this.gameNo;
    const moveNumber = e.moveNumber;
    if (who === BOT) {
      const delay = this.ctx.botDelayMs(800, 1500);
      this.botTimer = this.ctx.clock.setTimeout(() => this.ctx.enqueue(() => this.botMove(gameNo, moveNumber)), delay);
      return;
    }
    const side = e.turn;
    this.deadlines.set('turn', this.ctx.clock.now() + MOVE_SECONDS * 1000, async () => {
      if (this.gameNo !== gameNo || this.engine?.moveNumber !== moveNumber || this.status !== 'playing') return;
      log.info('xiangqi turn timeout', { event: 'xiangqi.timeout', roomId: this.id, gameNo });
      this.engine.timeout(side);
      await this.finish();
    });
  }

  private async botMove(gameNo: number, moveNumber: number): Promise<void> {
    const e = this.engine;
    if (!e || this.gameNo !== gameNo || e.moveNumber !== moveNumber || this.status !== 'playing') return;
    const side = e.turn;
    const mv = chooseMove({ side, board: boardView(e.board), captured: e.captured });
    if (!mv) return;
    const r = e.play(mv.from, mv.to);
    if (!r.ok) {
      log.error('bot produced illegal move', { event: 'xiangqi.bot_illegal', roomId: this.id, reason: r.reason });
      return;
    }
    await this.afterMove();
  }

  private async afterMove(): Promise<void> {
    if (this.engine?.result) await this.finish();
    else this.afterTurnChange();
  }

  async move(userId: number, from: string, to: string, moveNumber: number): Promise<void> {
    const e = this.engine;
    if (this.finishing) throw settlingError();
    if (this.status !== 'playing' || !e || e.result) throw new ApiError(409, 'GAME_NOT_ACTIVE', '对局不在进行中');
    const side = this.sideOf(userId);
    if (!side) throw new ApiError(403, 'NOT_IN_ROOM', '你不在这局棋里');
    if (e.turn !== side) throw new ApiError(409, 'NOT_YOUR_TURN', '还没轮到你');
    if (moveNumber !== e.moveNumber) throw new ApiError(409, 'STALE_MOVE', '局面已经变化，请按最新局面走棋');
    const r = e.play(from, to);
    if (!r.ok) {
      log.info('xiangqi move rejected', { event: 'xiangqi.move_rejected', roomId: this.id, reason: r.reason });
      throw new ApiError(422, 'ILLEGAL_MOVE', r.message, { reason: r.reason });
    }
    await this.afterMove();
  }

  async resign(userId: number): Promise<void> {
    const side = this.sideOf(userId);
    if (this.finishing) throw settlingError();
    if (this.status !== 'playing' || !this.engine || !side) throw new ApiError(409, 'GAME_NOT_ACTIVE', '对局不在进行中');
    this.engine.resign(side);
    await this.finish();
  }

  requestRematch(userId: number): void {
    const side = this.sideOf(userId);
    if (this.status !== 'ended' || !side) throw new ApiError(409, 'GAME_NOT_ENDED', '对局还没结束');
    if (this.mode === 'ai') {
      this.startGame();
      return;
    }
    this.rematch[side] = true;
    if (this.rematch.red && this.rematch.black) {
      // 红黑互换（FR-039）
      this.seats = { red: this.seats.black, black: this.seats.red };
      this.startGame();
    }
  }

  /**
   * 对局结束：联机对局结算计分（事务 + 幂等），人机不计分。结算完成后才推送 ended。
   * 结算写库失败时按同一个幂等键在后台重试到成功（settleWithRetry）；重试期间对局停在“结算中”
   * （finishing：不计时、不能走棋、不给出结果），成功后才结束并推送。
   */
  private async finish(): Promise<void> {
    const e = this.engine;
    if (!e?.result || this.status !== 'playing' || this.finishing) return;
    this.finishing = true;
    this.deadlines.clear('turn');
    this.deadlines.clearPrefix('reconnect:');
    this.botTimer?.cancel();
    const { winner, reason } = e.result;
    if (this.mode !== 'online' || typeof this.seats.red !== 'number' || typeof this.seats.black !== 'number') {
      this.ended({ winner, reason, scored: false, scores: null });
      return;
    }
    const gameNo = this.gameNo;
    const key = `xq:${this.id}:${gameNo}`;
    const input = { key, redUserId: this.seats.red, blackUserId: this.seats.black, winner, reason };
    await settleWithRetry({
      clock: this.ctx.clock,
      enqueue: (fn) => this.ctx.enqueue(fn),
      key,
      event: 'xiangqi.settle_failed',
      fields: { roomId: this.id, gameNo },
      attempt: () => settleXiangqi(this.ctx.db, input),
      onSettled: (out) => {
        for (const u of out.users) {
          const m = this.member(u.id);
          if (m) m.score = u.xiangqiScore;
          this.ctx.userChanged(u);
        }
        if (this.gameNo === gameNo && this.finishing) this.ended({ winner, reason, scored: true, scores: { red: out.red, black: out.black } });
      },
    });
  }

  private ended(res: XqResult): void {
    this.result = res;
    this.finishing = false;
    if (this.status === 'playing') this.status = 'ended';
    log.info('xiangqi game ended', { event: 'xiangqi.ended', roomId: this.id, gameNo: this.gameNo, reason: res.reason, scored: res.scored });
  }

  // ---------- 在线状态 ----------

  private armReconnect(userId: number): void {
    const side = this.sideOf(userId);
    if (!side || this.status !== 'playing' || this.finishing) return;
    const gameNo = this.gameNo;
    this.deadlines.set(`reconnect:${userId}`, this.ctx.clock.now() + RECONNECT_SECONDS * 1000, async () => {
      if (this.gameNo !== gameNo || this.status !== 'playing' || this.finishing || !this.disconnected.has(userId) || !this.engine) return;
      log.info('xiangqi disconnect timeout', { event: 'xiangqi.disconnect_timeout', roomId: this.id, userId });
      this.engine.disconnect(side);
      await this.finish();
    });
  }

  onDisconnect(userId: number): void {
    if (!this.member(userId) || this.status === 'closed') return;
    this.disconnected.set(userId, true);
    this.armReconnect(userId);
  }

  onReconnect(userId: number): void {
    this.disconnected.delete(userId);
    this.deadlines.clear(`reconnect:${userId}`);
  }

  updateUser(user: User): void {
    const m = this.member(user.id);
    if (m) m.score = user.xiangqiScore;
  }

  fastForward(seconds: number): Record<string, unknown> {
    const shifted = this.deadlines.shift(seconds);
    const reconnect: Record<string, string> = {};
    for (const [k, v] of Object.entries(shifted)) if (k.startsWith('reconnect:')) reconnect[k.slice(10)] = v;
    return { turn: shifted.turn ?? null, reconnect, nextHand: null };
  }

  // ---------- 输出 ----------

  private reconnectDeadline(userId: number): string | null {
    const at = this.deadlines.get(`reconnect:${userId}`);
    return at === null ? null : new Date(at).toISOString();
  }

  ref(userId: number): RoomRef {
    return {
      roomId: this.id,
      game: 'xiangqi',
      mode: this.mode,
      name: this.name,
      status: this.status,
      activeGame: this.status === 'playing',
      reconnectDeadline: this.reconnectDeadline(userId),
      url: `/xiangqi/${this.id}`,
    };
  }

  lobbyEntry(): LobbyRoom | null {
    if (this.mode !== 'online' || this.status !== 'waiting' || !this.members[0]) return null;
    const owner = this.members[0];
    return {
      roomId: this.id,
      name: this.name,
      game: 'xiangqi',
      owner: { username: owner.username, xiangqiScore: owner.score },
      seats: { taken: this.members.length, max: 2, bots: 0 },
      status: 'waiting',
      joinNote: null,
      createdAt: new Date(this.createdAt).toISOString(),
    };
  }

  private player(seat: Seat): XqPlayer | null {
    if (seat === null) return null;
    if (seat === BOT) return { username: '电脑', isBot: true, xiangqiScore: null, connected: true, reconnectDeadline: null };
    const m = this.member(seat);
    if (!m) return null;
    return {
      username: m.username,
      isBot: false,
      xiangqiScore: this.mode === 'online' ? m.score : null,
      connected: !this.disconnected.has(seat),
      reconnectDeadline: this.reconnectDeadline(seat),
    };
  }

  state(userId: number): XiangqiState {
    const e = this.engine;
    const side = this.sideOf(userId) ?? 'red';
    const turnAt = this.deadlines.get('turn');
    const playing = this.status === 'playing' && !!e && !e.result;
    return {
      game: 'xiangqi',
      roomId: this.id,
      name: this.name,
      mode: this.mode,
      status: this.status,
      serverNow: new Date(this.ctx.clock.now()).toISOString(),
      you: { side },
      players: { red: this.player(this.seats.red), black: this.player(this.seats.black) },
      gameNo: this.gameNo,
      board: e ? boardView(e.board) : [],
      turn: e?.turn ?? 'red',
      moveNumber: e?.moveNumber ?? 0,
      turnDeadline: playing && turnAt !== null ? new Date(turnAt).toISOString() : null,
      inCheck: e && playing && isInCheck(e.board, e.turn) ? e.turn : null,
      legalMoves: playing && e!.turn === side && this.seats[side] === userId ? legalMovesView(e!.board, side) : null,
      lastMove: e?.lastMove() ?? null,
      moves: e ? [...e.moves].reverse() : [],
      captured: e ? { red: [...e.captured.red], black: [...e.captured.black] } : { red: [], black: [] },
      result: this.status === 'ended' || this.status === 'closed' ? this.result : null,
      rematch: { ...this.rematch },
    };
  }

  // ---------- 测试造数入口（plan.md §6.4） ----------

  async testSetPosition(body: { turn: Side; pieces: { square: string; side: Side; type: string; hidden: boolean }[] }): Promise<void> {
    if (this.status !== 'playing' || this.finishing || !this.engine) throw new ApiError(409, 'GAME_NOT_ACTIVE', '对局不在进行中');
    const b = emptyBoard();
    const kings = { red: 0, black: 0 };
    for (const p of body.pieces) {
      const i = idx(p.square);
      if (b[i]) throw new ApiError(400, 'VALIDATION_FAILED', `重复的位置 ${p.square}`, { fields: { pieces: '重复的位置' } });
      const type = p.type as PieceType;
      if (type === 'king') {
        kings[p.side]++;
        if (p.hidden) throw new ApiError(400, 'VALIDATION_FAILED', '将帅不能是暗子', { fields: { pieces: '将帅不能是暗子' } });
      }
      if (p.hidden) {
        const pt = positionType(i, p.side);
        if (!pt || pt === 'king') throw new ApiError(400, 'VALIDATION_FAILED', `暗子必须在本方原始位置上：${p.square}`, { fields: { pieces: '暗子位置不对' } });
      }
      b[i] = { side: p.side, type, hidden: p.hidden };
    }
    if (kings.red !== 1 || kings.black !== 1) throw new ApiError(400, 'VALIDATION_FAILED', '双方必须各有一个将帅', { fields: { pieces: '将帅数量不对' } });
    this.engine = new XiangqiEngine(b, body.turn);
    this.engine.judge();
    if (this.engine.result) await this.finish();
    else this.afterTurnChange();
  }

  testHidden(): { gameNo: number; pieces: { square: string; side: Side; type: PieceType }[] } {
    const pieces: { square: string; side: Side; type: PieceType }[] = [];
    this.engine?.board.forEach((p, i) => {
      if (p?.hidden) pieces.push({ square: sq(i), side: p.side, type: p.type });
    });
    return { gameNo: this.gameNo, pieces };
  }

  static other = other;
}
