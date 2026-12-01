// 德州扑克房间状态机：座位、电脑玩家、开始、每手循环、结算到余额、计时、掉线、离开（FR-050～FR-065）。
import type {
  HandResult, HandView, LobbyRoom, PokerAction, PokerLogEntry, PokerState, RoomRef, Seat, User,
} from '../http/contract-types.js';
import { ApiError } from '../http/errors.js';
import { log } from '../log.js';
import { Deadlines } from './deadlines.js';
import type { Room, RoomContext } from './types.js';
import type { RoomFactory } from './registry.js';
import { PokerHand, BIG_BLIND, SMALL_BLIND, HAND_ALLOWANCE } from '../games/poker/hand.js';
import { deckStartingWith } from '../games/poker/cards.js';
import { RANK_CN } from '../games/poker/evaluator.js';
import { botView, currentRankName, visibleHoleCards } from '../games/poker/view.js';
import { decide, type BotPolicy } from '../games/poker/bot.js';
import { settlePoker } from '../services/poker-settlement.js';
import { settleWithRetry } from '../services/settle-retry.js';

export const ACTION_SECONDS = 30;
export const RECONNECT_SECONDS = 60;
export const NEXT_HAND_SECONDS = 5;
export const MAX_SEATS = 9;

interface HumanSeat {
  kind: 'human';
  userId: number;
  username: string;
  balance: number;
  joinedAt: number;
  waitingForNextHand: boolean;
  leaveAfterHand: boolean;
}
interface BotSeat {
  kind: 'bot';
  name: string;
}
type SeatOcc = HumanSeat | BotSeat;

interface Participant {
  seat: number;
  kind: 'human' | 'bot';
  userId: number | null;
  username: string;
  /** 中途离开：本手输赢按离开者自己的幂等键（pk:房间:手号:用户）结算，不再计入一手结束的结算。 */
  leftMidHand: boolean;
  /** 本手输赢已写进账号余额（结算成功后才置为 true）。 */
  settled: boolean;
}

interface StoredResult {
  base: Omit<HandResult, 'you'>;
  perUser: Map<number, { delta: number; balanceBefore: number; balanceAfter: number }>;
}

const ACTION_CN: Record<string, string> = { fold: '弃牌', check: '过牌', call: '跟注', raise: '加注到', allin: '全下', sb: '小盲', bb: '大盲' };

export function createPokerRoom(): RoomFactory {
  return (id, ctx) => new PokerRoom(id, ctx);
}

export class PokerRoom implements Room {
  readonly game = 'poker' as const;
  readonly mode = 'online' as const;
  readonly createdAt: number;
  name = '';
  status: 'waiting' | 'playing' | 'closed' = 'waiting';
  private seats: (SeatOcc | null)[] = new Array(MAX_SEATS).fill(null);
  private ownerUserId: number | null = null;
  private hand: PokerHand | null = null;
  private handNo = 0;
  private dealerSeat: number | null = null;
  private participants = new Map<number, Participant>();
  private lastResult: StoredResult | null = null;
  private logs: PokerLogEntry[] = [];
  private disconnected = new Set<number>();
  private expired = new Set<number>();
  private deadlines: Deadlines;
  private botTimer: { cancel(): void } | null = null;
  private botPolicy: BotPolicy = 'default';
  private nextDeck: string[] | null = null;
  private settling = false;

  constructor(
    readonly id: string,
    private ctx: RoomContext,
  ) {
    this.createdAt = ctx.clock.now();
    this.deadlines = new Deadlines(ctx.clock, (fn) => ctx.enqueue(fn));
  }

  // ---------- 基础 ----------

  isClosed(): boolean {
    return this.status === 'closed';
  }

  memberIds(): number[] {
    return this.humans().map((h) => h.userId);
  }

  private humans(): HumanSeat[] {
    return this.seats.filter((s): s is HumanSeat => s?.kind === 'human');
  }

  private seatOf(userId: number): number {
    return this.seats.findIndex((s) => s?.kind === 'human' && s.userId === userId);
  }

  private taken(): number {
    return this.seats.filter(Boolean).length;
  }

  private addLog(text: string): void {
    this.logs.push({ time: new Date(this.ctx.clock.now()).toISOString(), text });
    if (this.logs.length > 30) this.logs.splice(0, this.logs.length - 30);
  }

  private seatName(seat: number): string {
    const s = this.seats[seat];
    if (s) return s.kind === 'human' ? s.username : s.name;
    return this.participants.get(seat)?.username ?? `座位 ${seat + 1}`;
  }

  private handActive(): boolean {
    return !!this.hand && !this.hand.finished;
  }

  // ---------- 加入、离开 ----------

  join(user: User): void {
    const seat = this.seats.findIndex((s) => s === null);
    if (seat < 0) throw new ApiError(409, 'ROOM_FULL', '房间已满，无法加入', { reason: 'full' });
    const h: HumanSeat = {
      kind: 'human',
      userId: user.id,
      username: user.username,
      balance: user.chipBalance,
      joinedAt: this.ctx.clock.now(),
      waitingForNextHand: this.status === 'playing',
      leaveAfterHand: false,
    };
    this.seats[seat] = h;
    if (this.ownerUserId === null) {
      this.ownerUserId = user.id;
      this.name = `${user.username}的房间`;
      this.addLog(`${user.username} 创建了房间`);
    } else {
      this.addLog(`${user.username} 加入了牌桌${h.waitingForNextHand ? '，从下一手开始参加' : ''}`);
    }
  }

  async leave(userId: number): Promise<void> {
    await this.removeHuman(userId, 'left');
  }

  async forceRemove(userId: number): Promise<void> {
    await this.removeHuman(userId, 'left');
  }

  /** 离座：正在参加一手时按弃牌处理并立即结算本手输赢（FR-054）；房主转交或关闭房间。 */
  private async removeHuman(userId: number, why: 'left' | 'expired'): Promise<void> {
    const seat = this.seatOf(userId);
    if (seat < 0) return;
    const h = this.seats[seat] as HumanSeat;
    const part = this.participants.get(seat);
    if (this.hand && this.handActive() && part && part.userId === userId && !part.leftMidHand) {
      this.hand.leave(seat);
      const bet = this.hand.players.get(seat)!.handBet;
      part.leftMidHand = true;
      await this.settleLeaver(part, userId, bet);
    }
    this.seats[seat] = null;
    this.disconnected.delete(userId);
    this.expired.delete(userId);
    this.deadlines.clear(`reconnect:${userId}`);
    this.ctx.releaseUser(userId);
    this.addLog(why === 'expired' ? `${h.username} 掉线超过 60 秒，离开了座位` : `${h.username} 离开了房间`);
    log.info('poker seat left', { event: 'poker.left', roomId: this.id, userId, why });
    if (this.ownerUserId === userId) {
      const next = this.humans().sort((a, b) => a.joinedAt - b.joinedAt)[0];
      if (!next) {
        this.close();
        return;
      }
      this.ownerUserId = next.userId;
      this.addLog(`房主变为 ${next.username}`);
    }
    if (this.humans().length === 0) {
      this.close();
      return;
    }
    if (this.handActive()) this.schedule();
    else if (this.hand?.finished && !this.settling && !this.lastResultFor(this.hand.handNo)) await this.endHand();
  }

  /** 中途离开者的本手输赢：写库失败时按同一个幂等键在后台重试到成功（房间关闭也照样补上）。 */
  private async settleLeaver(part: Participant, userId: number, bet: number): Promise<void> {
    const handNo = this.handNo;
    const key = `pk:${this.id}:${handNo}:${userId}`;
    await settleWithRetry({
      clock: this.ctx.clock,
      enqueue: (fn) => this.ctx.enqueue(fn),
      key,
      event: 'poker.settle_failed',
      fields: { roomId: this.id, handNo, reason: 'left' },
      attempt: () => settlePoker(this.ctx.db, key, [{ userId, delta: -bet }], { roomId: this.id, handNo, reason: 'left' }),
      onSettled: (out) => {
        part.settled = true;
        for (const a of out) this.ctx.userChanged(a.user);
      },
    });
  }

  private close(): void {
    if (this.status === 'closed') return;
    this.status = 'closed';
    this.dispose();
    this.ctx.closed();
    log.info('room closed', { event: 'room.closed', roomId: this.id });
  }

  dispose(): void {
    this.deadlines.dispose();
    this.botTimer?.cancel();
    this.botTimer = null;
  }

  // ---------- 电脑玩家与开始（FR-050、FR-051、A-05） ----------

  private assertOwnerWaiting(userId: number): void {
    if (this.seatOf(userId) < 0) throw new ApiError(403, 'NOT_IN_ROOM', '你不在这个房间里');
    if (userId !== this.ownerUserId) throw new ApiError(403, 'NOT_OWNER', '只有房主可以这样做');
    if (this.status !== 'waiting') throw new ApiError(409, 'NOT_WAITING', '牌局进行中，只能在等待开始时操作');
  }

  addBot(userId: number, seat: number): void {
    this.assertOwnerWaiting(userId);
    if (this.taken() >= MAX_SEATS) throw new ApiError(409, 'TABLE_FULL', '牌桌已满 9 人');
    if (this.seats[seat]) throw new ApiError(409, 'SEAT_TAKEN', '这个座位已经有人了');
    const used = new Set(this.seats.filter((s): s is BotSeat => s?.kind === 'bot').map((s) => s.name));
    let n = 1;
    while (used.has(`电脑 ${n}`)) n++;
    this.seats[seat] = { kind: 'bot', name: `电脑 ${n}` };
    this.addLog(`房主加入了电脑玩家「电脑 ${n}」`);
  }

  removeBot(userId: number, seat: number): void {
    this.assertOwnerWaiting(userId);
    const s = this.seats[seat];
    if (!s || s.kind !== 'bot') throw new ApiError(409, 'SEAT_EMPTY', '这个座位不是电脑玩家');
    this.seats[seat] = null;
    this.addLog(`房主移除了电脑玩家「${s.name}」`);
  }

  start(userId: number): void {
    this.assertOwnerWaiting(userId);
    if (this.taken() < 2) throw new ApiError(409, 'NOT_ENOUGH_PLAYERS', '至少 2 人才能开始');
    this.startHand();
  }

  // ---------- 每手循环 ----------

  private startHand(): void {
    const seated: number[] = [];
    this.seats.forEach((s, i) => {
      if (s) seated.push(i);
    });
    if (seated.length < 2) {
      this.status = 'waiting';
      this.hand = null;
      this.addLog('在座不足 2 人，回到等待开始');
      return;
    }
    for (const i of seated) {
      const s = this.seats[i]!;
      if (s.kind === 'human') s.waitingForNextHand = false;
    }
    // 庄家位每手顺时针移到下一位参加的玩家（FR-056）
    if (this.dealerSeat === null) this.dealerSeat = seated[0];
    else this.dealerSeat = seated.find((x) => x > this.dealerSeat!) ?? seated[0];
    this.handNo++;
    this.participants.clear();
    for (const i of seated) {
      const s = this.seats[i]!;
      this.participants.set(i, { seat: i, kind: s.kind, userId: s.kind === 'human' ? s.userId : null, username: s.kind === 'human' ? s.username : s.name, leftMidHand: false, settled: false });
    }
    this.hand = new PokerHand({
      handNo: this.handNo,
      dealerSeat: this.dealerSeat,
      players: seated.map((i) => ({ seat: i, key: String(i) })),
      deck: deckStartingWith(this.nextDeck),
    });
    this.nextDeck = null;
    this.status = 'playing';
    this.deadlines.clear('nextHand');
    this.addLog(`第 ${this.handNo} 手开始，庄家 ${this.seatName(this.dealerSeat)}`);
    log.info('poker hand started', { event: 'poker.hand_started', roomId: this.id, handNo: this.handNo, players: seated.length });
    this.schedule();
  }

  /** 安排当前该行动的人：电脑排程行动，真人设 30 秒截止；掉线超时的人立即按超时处理（D-3）。 */
  private schedule(): void {
    this.deadlines.clear('action');
    this.botTimer?.cancel();
    this.botTimer = null;
    const hand = this.hand;
    if (!hand) return;
    if (hand.finished) {
      void this.endHand();
      return;
    }
    const seat = hand.toAct;
    if (seat === null) return;
    const occ = this.seats[seat];
    const handNo = hand.handNo;
    const marker = this.actionMarker();
    if (occ?.kind === 'bot') {
      const delay = this.ctx.botDelayMs(600, 1200);
      this.botTimer = this.ctx.clock.setTimeout(() => this.ctx.enqueue(() => this.botAct(handNo, seat, marker)), delay);
      return;
    }
    if (occ?.kind === 'human' && this.expired.has(occ.userId)) {
      this.ctx.enqueue(() => this.autoAct(handNo, seat, marker));
      return;
    }
    this.deadlines.set('action', this.ctx.clock.now() + ACTION_SECONDS * 1000, () => this.autoAct(handNo, seat, marker));
  }

  /** 一手里每次行动后都会变的标记，用来丢弃过期的计时回调。 */
  private actionMarker(): string {
    const h = this.hand!;
    return `${h.handNo}:${h.street}:${h.toAct}:${h.pot}:${[...h.players.values()].map((p) => (p.acted ? 1 : 0)).join('')}`;
  }

  private async autoAct(handNo: number, seat: number, marker: string): Promise<void> {
    const h = this.hand;
    if (!h || h.finished || h.handNo !== handNo || h.toAct !== seat || this.actionMarker() !== marker) return;
    const { action } = h.timeout(seat);
    this.addLog(`${this.seatName(seat)} 超时，自动${action === 'check' ? '过牌' : '弃牌'}`);
    log.info('poker action timeout', { event: 'poker.timeout', roomId: this.id, handNo, seat });
    await this.afterAction();
  }

  private async botAct(handNo: number, seat: number, marker: string): Promise<void> {
    const h = this.hand;
    if (!h || h.finished || h.handNo !== handNo || h.toAct !== seat || this.actionMarker() !== marker) return;
    const d = decide(botView(h, seat), this.botPolicy);
    const r = h.act(seat, d.action, d.amount);
    if (!r.ok) {
      log.warn('poker bot action rejected', { event: 'poker.bot_rejected', roomId: this.id });
      h.timeout(seat);
    }
    this.logAction(seat);
    await this.afterAction();
  }

  private logAction(seat: number): void {
    const p = this.hand?.players.get(seat);
    const a = p?.lastAction;
    if (!a) return;
    const amt = a.action === 'call' || a.action === 'raise' || a.action === 'allin' ? ` ${a.amount}` : '';
    this.addLog(`${this.seatName(seat)} ${ACTION_CN[a.action]}${amt}`);
  }

  async act(userId: number, handNo: number, action: PokerAction, amount: number | undefined): Promise<void> {
    const seat = this.seatOf(userId);
    if (seat < 0) throw new ApiError(403, 'NOT_IN_ROOM', '你不在这个房间里');
    const h = this.hand;
    if (!h || h.finished || this.status !== 'playing') throw new ApiError(409, 'STALE_HAND', '这一手已经结束');
    if (handNo !== h.handNo) throw new ApiError(409, 'STALE_HAND', '这一手已经结束');
    if (h.toAct !== seat) throw new ApiError(409, 'NOT_YOUR_TURN', '还没轮到你');
    if (action === 'raise' && amount === undefined) throw new ApiError(400, 'VALIDATION_FAILED', '请填写加注金额', { fields: { amount: '格式不正确' } });
    const r = h.act(seat, action, amount);
    if (!r.ok) {
      if (r.code === 'INVALID_ACTION') {
        log.info('poker action rejected', { event: 'poker.action_rejected', roomId: this.id, reason: r.reason });
        throw new ApiError(422, 'INVALID_ACTION', r.message, { reason: r.reason, ...(r.details ?? {}) });
      }
      throw new ApiError(409, r.code === 'NOT_YOUR_TURN' ? 'NOT_YOUR_TURN' : 'STALE_HAND', r.message);
    }
    this.logAction(seat);
    await this.afterAction();
  }

  private async afterAction(): Promise<void> {
    if (this.hand?.finished) await this.endHand();
    else this.schedule();
  }

  private lastResultFor(handNo: number): boolean {
    return this.lastResult?.base.handNo === handNo;
  }

  /**
   * 一手结束：真人输赢计入余额（事务 + 幂等），结算完成后才给出本手结果，5 秒后开始下一手（FR-052、FR-060、FR-062）。
   * 结算写库失败时按同一个幂等键在后台重试到成功（settleWithRetry）；重试期间这一手停在“结算中”
   * （settling：不给出本手结果、不排下一手），成功后才给出结果并推送。
   */
  private async endHand(): Promise<void> {
    const h = this.hand;
    if (!h?.finished || !h.result || this.settling || this.lastResultFor(h.handNo)) return;
    this.settling = true;
    this.deadlines.clear('action');
    this.botTimer?.cancel();
    const res = h.result;
    const entries: { userId: number; delta: number }[] = [];
    for (const [seat, part] of this.participants) {
      const p = h.players.get(seat)!;
      const delta = (res.payouts.get(seat) ?? 0) - p.handBet;
      if (part.kind === 'human' && part.userId !== null && !part.leftMidHand) entries.push({ userId: part.userId, delta });
    }
    const key = `pk:${this.id}:${h.handNo}`;
    const participants = [...this.participants.values()];
    await settleWithRetry({
      clock: this.ctx.clock,
      enqueue: (fn) => this.ctx.enqueue(fn),
      key,
      event: 'poker.settle_failed',
      fields: { roomId: this.id, handNo: h.handNo },
      attempt: () => settlePoker(this.ctx.db, key, entries, { roomId: this.id, handNo: h.handNo, pot: res.pot }),
      onSettled: (out) => {
        const perUser = new Map<number, { delta: number; balanceBefore: number; balanceAfter: number }>();
        for (const a of out) {
          perUser.set(a.userId, { delta: a.delta, balanceBefore: a.before, balanceAfter: a.after });
          const s = this.seatOf(a.userId);
          if (s >= 0) (this.seats[s] as HumanSeat).balance = a.after;
          this.ctx.userChanged(a.user);
        }
        for (const part of participants) if (!part.leftMidHand) part.settled = true;
        if (this.status === 'closed' || this.hand !== h) return;
        this.finishHand(h, perUser);
      },
    });
  }

  /** 结算成功后：给出本手结果、记牌局记录、排下一手。 */
  private finishHand(h: PokerHand, perUser: StoredResult['perUser']): void {
    const res = h.result!;
    const winners = res.winners.map((w) => ({ seat: w.seat, username: this.seatName(w.seat), amount: w.amount, rank: w.rank, bestCards: w.best }));
    this.lastResult = {
      base: { handNo: h.handNo, pot: res.pot, showdown: res.showdown, winners, revealed: res.revealed.map((r) => ({ seat: r.seat, holeCards: r.holeCards, rank: r.rank })) },
      perUser,
    };
    for (const w of winners) this.addLog(`${w.username} 赢得底池 ${w.amount}${w.rank ? `（${RANK_CN[w.rank]}）` : ''}`);
    log.info('poker hand ended', { event: 'poker.hand_ended', roomId: this.id, handNo: h.handNo, showdown: res.showdown });
    this.settling = false;
    this.deadlines.set('nextHand', this.ctx.clock.now() + NEXT_HAND_SECONDS * 1000, () => this.nextHand(h.handNo));
  }

  private async nextHand(handNo: number): Promise<void> {
    if (this.status !== 'playing' || this.hand?.handNo !== handNo) return;
    // 掉线超过 60 秒的玩家在这一手结束后离座（FR-065）
    for (const s of this.humans().filter((x) => x.leaveAfterHand)) await this.removeHuman(s.userId, 'expired');
    if (this.isClosed()) return;
    if (this.taken() < 2) {
      this.status = 'waiting';
      this.hand = null;
      this.participants.clear();
      this.addLog('在座不足 2 人，回到等待开始');
      return;
    }
    this.startHand();
  }

  // ---------- 在线状态（FR-065） ----------

  onDisconnect(userId: number): void {
    if (this.seatOf(userId) < 0 || this.status === 'closed') return;
    this.disconnected.add(userId);
    this.deadlines.set(`reconnect:${userId}`, this.ctx.clock.now() + RECONNECT_SECONDS * 1000, () => this.reconnectExpired(userId));
  }

  /**
   * 掉线超过 60 秒（FR-065）：这一手剩下的行动都按超时处理（轮到时立即处理，D-3），
   * 这一手结束后自动离座。不在一手牌中时同样标记，在下一次一手结束时离座。
   */
  private async reconnectExpired(userId: number): Promise<void> {
    const seat = this.seatOf(userId);
    if (seat < 0 || !this.disconnected.has(userId)) return;
    this.expired.add(userId);
    (this.seats[seat] as HumanSeat).leaveAfterHand = true;
    log.info('poker disconnect expired', { event: 'poker.disconnect_expired', roomId: this.id, userId });
    if (this.handActive() && this.hand!.toAct === seat) await this.autoAct(this.hand!.handNo, seat, this.actionMarker());
  }

  onReconnect(userId: number): void {
    // 60 秒内回来：清除回连计时；超过 60 秒才回来的，这一手仍按超时处理并在结束后离座（FR-065）
    this.disconnected.delete(userId);
    this.deadlines.clear(`reconnect:${userId}`);
  }

  updateUser(user: User): void {
    const seat = this.seatOf(user.id);
    if (seat >= 0) (this.seats[seat] as HumanSeat).balance = user.chipBalance;
  }

  fastForward(seconds: number): Record<string, unknown> {
    const shifted = this.deadlines.shift(seconds);
    const reconnect: Record<string, string> = {};
    for (const [k, v] of Object.entries(shifted)) if (k.startsWith('reconnect:')) reconnect[k.slice(10)] = v;
    return { turn: shifted.action ?? null, reconnect, nextHand: shifted.nextHand ?? null };
  }

  // ---------- 输出 ----------

  private iso(at: number | null): string | null {
    return at === null ? null : new Date(at).toISOString();
  }

  ref(userId: number): RoomRef {
    const seat = this.seatOf(userId);
    const part = this.participants.get(seat);
    return {
      roomId: this.id,
      game: 'poker',
      mode: 'online',
      name: this.name,
      status: this.status,
      activeGame: this.handActive() && !!part && part.userId === userId,
      reconnectDeadline: this.iso(this.deadlines.get(`reconnect:${userId}`)),
      url: `/poker/${this.id}`,
    };
  }

  lobbyEntry(): LobbyRoom | null {
    if (this.status === 'closed' || this.taken() >= MAX_SEATS) return null;
    const owner = this.humans().find((h) => h.userId === this.ownerUserId);
    return {
      roomId: this.id,
      name: this.name,
      game: 'poker',
      owner: { username: owner?.username ?? '', xiangqiScore: null },
      seats: { taken: this.taken(), max: 9, bots: this.seats.filter((s) => s?.kind === 'bot').length },
      status: this.status === 'playing' ? 'playing' : 'waiting',
      joinNote: this.status === 'playing' ? '加入后从下一手开始' : null,
      createdAt: new Date(this.createdAt).toISOString(),
    };
  }

  private seatView(i: number, viewerSeat: number | null): Seat | null {
    const s = this.seats[i];
    if (!s) return null;
    const h = this.hand;
    const part = this.participants.get(i);
    const inHand = !!h && !!part && (s.kind === 'bot' ? part.kind === 'bot' : part.userId === s.userId);
    const p = inHand ? h!.players.get(i)! : null;
    const human = s.kind === 'human' ? s : null;
    return {
      seat: i,
      kind: s.kind,
      username: human ? human.username : (s as BotSeat).name,
      isOwner: !!human && human.userId === this.ownerUserId,
      chipBalance: human ? human.balance : null,
      connected: human ? !this.disconnected.has(human.userId) : true,
      reconnectDeadline: human ? this.iso(this.deadlines.get(`reconnect:${human.userId}`)) : null,
      waitingForNextHand: human ? human.waitingForNextHand : false,
      inHand,
      folded: p?.folded ?? false,
      allIn: p?.allIn ?? false,
      stack: p ? p.stack : HAND_ALLOWANCE,
      streetBet: p?.streetBet ?? 0,
      handBet: p?.handBet ?? 0,
      lastAction: p?.lastAction ?? null,
      holeCards: p ? visibleHoleCards(h!, i, viewerSeat) : null,
    };
  }

  private handView(viewerSeat: number | null): HandView | null {
    const h = this.hand;
    if (!h) return null;
    const mine = viewerSeat !== null && h.toAct === viewerSeat && !h.finished && this.participants.get(viewerSeat) !== undefined;
    let yourOptions: HandView['yourOptions'] = null;
    if (mine) {
      const o = h.options(viewerSeat!);
      const p = h.players.get(viewerSeat!)!;
      yourOptions = { ...o, handRankName: currentRankName(p.holeCards, h.board) };
    }
    return {
      handNo: h.handNo,
      dealerSeat: h.dealerSeat,
      smallBlindSeat: h.smallBlindSeat,
      bigBlindSeat: h.bigBlindSeat,
      street: h.street,
      board: [...h.board],
      pot: h.pot,
      currentBet: h.currentBet,
      toActSeat: h.toAct,
      actionDeadline: this.iso(this.deadlines.get('action')),
      yourOptions,
    };
  }

  state(userId: number): PokerState {
    const seat = this.seatOf(userId);
    const viewerSeat = seat >= 0 ? seat : null;
    const me = seat >= 0 ? (this.seats[seat] as HumanSeat) : null;
    const owner = this.humans().find((h) => h.userId === this.ownerUserId);
    let lastHandResult: HandResult | null = null;
    if (this.lastResult) {
      const pu = this.lastResult.perUser.get(userId);
      lastHandResult = {
        ...this.lastResult.base,
        you: pu ? { participated: true, ...pu } : me ? { participated: false, delta: 0, balanceBefore: me.balance, balanceAfter: me.balance } : null,
      };
    }
    return {
      game: 'poker',
      roomId: this.id,
      name: this.name,
      status: this.status,
      serverNow: new Date(this.ctx.clock.now()).toISOString(),
      ownerUsername: owner?.username ?? '',
      youAreOwner: userId === this.ownerUserId,
      blinds: { small: SMALL_BLIND, big: BIG_BLIND },
      handAllowance: HAND_ALLOWANCE,
      actionSeconds: ACTION_SECONDS,
      you: { seat, chipBalance: me?.balance ?? 0, waitingForNextHand: me?.waitingForNextHand ?? false },
      seats: this.seats.map((_, i) => this.seatView(i, viewerSeat)),
      hand: this.handView(viewerSeat),
      lastHandResult,
      nextHandAt: this.iso(this.deadlines.get('nextHand')),
      log: [...this.logs],
    };
  }

  // ---------- 测试造数入口（plan.md §6.4） ----------

  testSetNextDeck(cards: string[]): void {
    this.nextDeck = [...cards];
  }

  testSetBotPolicy(policy: BotPolicy): void {
    this.botPolicy = policy;
  }
}
