// 一手德州扑克的状态机：盲注、发牌、四轮下注、摊牌、分池（FR-056～FR-059、FR-061）。
import type { HandRank, PokerAction, SeatLastAction, Street } from '../../http/contract-types.js';
import { compareEval, evaluate7, type Evaluation } from './evaluator.js';

export const SMALL_BLIND = 10;
export const BIG_BLIND = 20;
export const HAND_ALLOWANCE = 1000;

export interface HandSetup {
  handNo: number;
  dealerSeat: number;
  /** 参加这一手的座位（任意顺序；按座位号顺时针） */
  players: { seat: number; key: string }[];
  /** 洗好的整副牌 */
  deck: string[];
}

export interface HandPlayer {
  seat: number;
  key: string;
  holeCards: string[];
  stack: number;
  streetBet: number;
  handBet: number;
  folded: boolean;
  allIn: boolean;
  acted: boolean;
  /** 最近一次行动时的完整加注序号，用于判断能否再加注 */
  actedAtRaise: number;
  lastAction: SeatLastAction | null;
}

export interface HandOutcome {
  pot: number;
  showdown: boolean;
  winners: { seat: number; amount: number; rank: HandRank | null; best: string[] | null }[];
  revealed: { seat: number; holeCards: string[]; rank: HandRank }[];
  /** 每个座位赢回的筹码 */
  payouts: Map<number, number>;
}

export type ActReason = 'CANNOT_CHECK' | 'NOTHING_TO_CALL' | 'RAISE_TOO_SMALL' | 'RAISE_EXCEEDS_STACK' | 'RAISE_NOT_ALLOWED';

export type ActResult =
  | { ok: true }
  | { ok: false; code: 'NOT_YOUR_TURN' | 'HAND_OVER'; message: string }
  | { ok: false; code: 'INVALID_ACTION'; reason: ActReason; message: string; details?: Record<string, number> };

export interface Options {
  canFold: boolean;
  canCheck: boolean;
  callAmount: number;
  canRaise: boolean;
  minRaiseTo: number;
  maxRaiseTo: number;
}

export class PokerHand {
  readonly handNo: number;
  readonly dealerSeat: number;
  readonly smallBlindSeat: number;
  readonly bigBlindSeat: number;
  readonly players = new Map<number, HandPlayer>();
  /** 顺时针的座位顺序 */
  readonly order: number[];
  street: Street = 'preflop';
  board: string[] = [];
  currentBet = 0;
  lastRaiseSize = BIG_BLIND;
  raiseNo = 0;
  toAct: number | null = null;
  finished = false;
  result: HandOutcome | null = null;
  private deck: string[];

  constructor(setup: HandSetup) {
    if (setup.players.length < 2) throw new Error('need 2+ players');
    this.handNo = setup.handNo;
    this.dealerSeat = setup.dealerSeat;
    this.order = setup.players.map((p) => p.seat).sort((a, b) => a - b);
    for (const p of setup.players) {
      this.players.set(p.seat, {
        seat: p.seat, key: p.key, holeCards: [], stack: HAND_ALLOWANCE, streetBet: 0, handBet: 0,
        folded: false, allIn: false, acted: false, actedAtRaise: -1, lastAction: null,
      });
    }
    this.deck = [...setup.deck];
    const headsUp = this.order.length === 2;
    // 两人时庄家下小盲；三人以上庄家左边第一位下小盲、再左边下大盲（FR-056）
    this.smallBlindSeat = headsUp ? this.dealerSeat : this.nextSeat(this.dealerSeat);
    this.bigBlindSeat = this.nextSeat(this.smallBlindSeat);
    // 发底牌：从小盲起顺时针每人一张，发两轮
    for (let round = 0; round < 2; round++) {
      let s = this.smallBlindSeat;
      for (let i = 0; i < this.order.length; i++) {
        this.players.get(s)!.holeCards.push(this.draw());
        s = this.nextSeat(s);
      }
    }
    this.post(this.smallBlindSeat, SMALL_BLIND, 'sb');
    this.post(this.bigBlindSeat, BIG_BLIND, 'bb');
    this.currentBet = BIG_BLIND;
    this.lastRaiseSize = BIG_BLIND;
    this.toAct = this.nextToAct(this.bigBlindSeat);
    this.afterAction();
  }

  get pot(): number {
    let s = 0;
    for (const p of this.players.values()) s += p.handBet;
    return s;
  }

  private draw(): string {
    const c = this.deck.shift();
    if (!c) throw new Error('deck exhausted');
    return c;
  }

  /** 下一个座位（不论状态）。 */
  nextSeat(seat: number): number {
    const i = this.order.indexOf(seat);
    if (i >= 0) return this.order[(i + 1) % this.order.length];
    return this.order.find((s) => s > seat) ?? this.order[0];
  }

  private canAct(p: HandPlayer): boolean {
    return !p.folded && !p.allIn;
  }

  /** seat 之后（不含）第一个还能行动的座位。 */
  private nextToAct(seat: number): number | null {
    let s = seat;
    for (let i = 0; i < this.order.length; i++) {
      s = this.nextSeat(s);
      if (this.canAct(this.players.get(s)!)) return s;
    }
    return null;
  }

  private post(seat: number, amount: number, kind: 'sb' | 'bb'): void {
    const p = this.players.get(seat)!;
    const a = Math.min(amount, p.stack);
    p.stack -= a;
    p.streetBet += a;
    p.handBet += a;
    if (p.stack === 0) p.allIn = true;
    p.lastAction = { action: kind, amount: a, auto: null };
  }

  private put(p: HandPlayer, toStreetBet: number): void {
    const add = toStreetBet - p.streetBet;
    p.stack -= add;
    p.streetBet = toStreetBet;
    p.handBet += add;
    if (p.stack === 0) p.allIn = true;
  }

  options(seat: number): Options {
    const p = this.players.get(seat)!;
    const callAmount = Math.min(this.currentBet - p.streetBet, p.stack);
    const maxRaiseTo = p.streetBet + p.stack;
    const rightToRaise = !p.acted || p.actedAtRaise < this.raiseNo;
    const canRaise = rightToRaise && maxRaiseTo > this.currentBet;
    const fullMin = this.currentBet === 0 ? BIG_BLIND : this.currentBet + this.lastRaiseSize;
    return {
      canFold: true,
      canCheck: this.currentBet === p.streetBet,
      callAmount,
      canRaise,
      minRaiseTo: Math.min(fullMin, maxRaiseTo),
      maxRaiseTo,
    };
  }

  act(seat: number, action: PokerAction, amount?: number, auto: 'timeout' | 'left' | null = null): ActResult {
    if (this.finished) return { ok: false, code: 'HAND_OVER', message: '这一手已经结束' };
    if (this.toAct !== seat) return { ok: false, code: 'NOT_YOUR_TURN', message: '还没轮到你' };
    const p = this.players.get(seat)!;
    const o = this.options(seat);
    const bad = (reason: ActReason, message: string, details?: Record<string, number>): ActResult => ({ ok: false, code: 'INVALID_ACTION', reason, message, details });
    switch (action) {
      case 'fold':
        p.folded = true;
        p.lastAction = { action: 'fold', amount: null, auto };
        break;
      case 'check':
        if (!o.canCheck) return bad('CANNOT_CHECK', '有人下注，不能过牌');
        p.lastAction = { action: 'check', amount: null, auto };
        break;
      case 'call':
        if (o.canCheck) return bad('NOTHING_TO_CALL', '没有人下注，不需要跟注');
        this.put(p, p.streetBet + o.callAmount);
        p.lastAction = { action: p.allIn ? 'allin' : 'call', amount: p.allIn ? p.handBet : o.callAmount, auto };
        break;
      case 'raise':
      case 'allin': {
        const to = action === 'allin' ? o.maxRaiseTo : amount ?? -1;
        if (action === 'allin' && to <= this.currentBet) {
          // 全下不超过当前最高注：等同于（全下）跟注
          if (o.canCheck && p.stack === 0) return bad('NOTHING_TO_CALL', '没有可以下注的筹码');
          this.put(p, to);
          p.lastAction = { action: 'allin', amount: p.handBet, auto };
          break;
        }
        if (!o.canRaise) return bad('RAISE_NOT_ALLOWED', '对方的全下不足一个完整加注，你只能跟注或弃牌');
        if (to > o.maxRaiseTo) return bad('RAISE_EXCEEDS_STACK', `这一手最多下注到 ${o.maxRaiseTo}`, { maxRaiseTo: o.maxRaiseTo });
        if (to < o.minRaiseTo) return bad('RAISE_TOO_SMALL', `至少要${this.currentBet === 0 ? '下注' : '加注到'} ${o.minRaiseTo}`, { minRaiseTo: o.minRaiseTo });
        const raiseSize = to - this.currentBet;
        if (raiseSize >= this.lastRaiseSize) {
          this.lastRaiseSize = raiseSize;
          this.raiseNo++;
        }
        this.currentBet = to;
        this.put(p, to);
        p.lastAction = { action: p.allIn ? 'allin' : 'raise', amount: to, auto };
        break;
      }
    }
    p.acted = true;
    p.actedAtRaise = this.raiseNo;
    this.toAct = this.nextToAct(seat);
    this.afterAction();
    return { ok: true };
  }

  /** 超时：能过牌就过牌，否则弃牌（FR-064）。 */
  timeout(seat: number): { action: 'check' | 'fold' } {
    const o = this.options(seat);
    const action = o.canCheck ? 'check' : 'fold';
    this.act(seat, action, undefined, 'timeout');
    return { action };
  }

  /** 中途离开：按弃牌处理，不是自己的回合也立即生效（FR-054）。 */
  leave(seat: number): void {
    const p = this.players.get(seat);
    if (!p || p.folded || this.finished) return;
    if (this.toAct === seat) {
      this.act(seat, 'fold', undefined, 'left');
      return;
    }
    p.folded = true;
    p.lastAction = { action: 'fold', amount: null, auto: 'left' };
    this.afterAction();
  }

  private live(): HandPlayer[] {
    return [...this.players.values()].filter((p) => !p.folded);
  }

  private roundComplete(): boolean {
    for (const p of this.players.values()) {
      if (!this.canAct(p)) continue;
      if (!p.acted || p.streetBet !== this.currentBet) return false;
    }
    return true;
  }

  private afterAction(): void {
    if (this.finished) return;
    if (this.live().length === 1) {
      this.finishUncontested();
      return;
    }
    if (!this.roundComplete()) {
      if (this.toAct === null) this.toAct = this.nextToAct(this.dealerSeat);
      return;
    }
    // 本轮结束：还能行动的不超过 1 人时自动发完公共牌
    const actors = this.live().filter((p) => !p.allIn).length;
    if (actors <= 1) {
      while (this.board.length < 5) this.dealStreet();
      this.showdown();
      return;
    }
    if (this.street === 'river') {
      this.showdown();
      return;
    }
    this.dealStreet();
    for (const p of this.players.values()) {
      p.streetBet = 0;
      p.acted = false;
      p.actedAtRaise = -1;
    }
    this.currentBet = 0;
    this.lastRaiseSize = BIG_BLIND;
    this.raiseNo = 0;
    // 翻牌后从庄家左边第一位还没弃牌（且能行动）的玩家开始
    this.toAct = this.nextToAct(this.dealerSeat);
  }

  private dealStreet(): void {
    this.draw(); // 烧牌
    if (this.board.length === 0) {
      this.board.push(this.draw(), this.draw(), this.draw());
      this.street = 'flop';
    } else if (this.board.length === 3) {
      this.board.push(this.draw());
      this.street = 'turn';
    } else {
      this.board.push(this.draw());
      this.street = 'river';
    }
  }

  private finishUncontested(): void {
    const w = this.live()[0];
    const pot = this.pot;
    this.finished = true;
    this.toAct = null;
    this.result = { pot, showdown: false, winners: [{ seat: w.seat, amount: pot, rank: null, best: null }], revealed: [], payouts: new Map([[w.seat, pot]]) };
  }

  private showdown(): void {
    this.street = 'showdown';
    this.finished = true;
    this.toAct = null;
    const evals = new Map<number, Evaluation>();
    for (const p of this.live()) evals.set(p.seat, evaluate7([...p.holeCards, ...this.board]));
    const payouts = new Map<number, number>();
    // 按贡献额分层计算底池（主池与边池）
    const levels = [...new Set([...this.players.values()].map((p) => p.handBet))].filter((x) => x > 0).sort((a, b) => a - b);
    let prev = 0;
    for (const level of levels) {
      let amount = 0;
      for (const p of this.players.values()) amount += Math.min(p.handBet, level) - Math.min(p.handBet, prev);
      const eligible = this.live().filter((p) => p.handBet >= level);
      prev = level;
      if (amount === 0) continue;
      if (eligible.length === 0) {
        // 只有已弃牌的玩家投到这一层：退还给仍在牌局中投得最多的玩家（不会发生在固定额度下）
        continue;
      }
      let best: Evaluation | null = null;
      for (const p of eligible) {
        const e = evals.get(p.seat)!;
        if (!best || compareEval(e, best) > 0) best = e;
      }
      const winners = eligible.filter((p) => compareEval(evals.get(p.seat)!, best!) === 0).map((p) => p.seat);
      // 零头给庄家左边第一位赢家（FR-059）
      const ordered: number[] = [];
      let s = this.dealerSeat;
      for (let i = 0; i < this.order.length; i++) {
        s = this.nextSeat(s);
        if (winners.includes(s)) ordered.push(s);
      }
      const share = Math.floor(amount / ordered.length);
      let rem = amount - share * ordered.length;
      for (const w of ordered) {
        payouts.set(w, (payouts.get(w) ?? 0) + share + (rem > 0 ? 1 : 0));
        if (rem > 0) rem--;
      }
    }
    const winners = [...payouts.entries()]
      .filter(([, a]) => a > 0)
      .map(([seat, amount]) => ({ seat, amount, rank: evals.get(seat)!.rank, best: evals.get(seat)!.best }));
    const revealed = this.live().map((p) => ({ seat: p.seat, holeCards: [...p.holeCards], rank: evals.get(p.seat)!.rank }));
    this.result = { pot: this.pot, showdown: true, winners, revealed, payouts };
  }
}
