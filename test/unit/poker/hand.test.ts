import { describe, it, expect } from 'vitest';
import { PokerHand, type HandSetup } from '../../../src/server/games/poker/hand.js';
import { fullDeck, shuffle } from '../../../src/server/games/poker/cards.js';

/** 把指定的前几张牌放在牌序最前，其余随机（与造数入口 4 相同的规则）。 */
function deckWith(first: string[]): string[] {
  const rest = shuffle(fullDeck().filter((c) => !first.includes(c)));
  return [...first, ...rest];
}

function hand(seats: number[], dealerSeat: number, deck = shuffle(fullDeck())): PokerHand {
  const setup: HandSetup = { handNo: 1, dealerSeat, players: seats.map((s) => ({ seat: s, key: 'p' + s })), deck };
  return new PokerHand(setup);
}

function sumDelta(h: PokerHand): number {
  return [...h.players.values()].reduce((s, p) => s + (h.result!.payouts.get(p.seat) ?? 0) - p.handBet, 0);
}

describe('AC12 盲注、发牌与行动顺序（FR-056）', () => {
  it('三人：庄家左边小盲、再左边大盲，翻牌前从大盲左边开始', () => {
    const h = hand([0, 2, 5], 0);
    expect(h.smallBlindSeat).toBe(2);
    expect(h.bigBlindSeat).toBe(5);
    expect(h.players.get(2)!.streetBet).toBe(10);
    expect(h.players.get(5)!.streetBet).toBe(20);
    expect(h.players.get(5)!.stack).toBe(980);
    expect(h.toAct).toBe(0);
    for (const p of h.players.values()) expect(p.holeCards).toHaveLength(2);
    expect(h.board).toEqual([]);
    expect(h.pot).toBe(30);
  });

  it('两人：庄家下小盲，翻牌前先行动，翻牌后后行动', () => {
    const h = hand([3, 7], 7);
    expect(h.smallBlindSeat).toBe(7);
    expect(h.bigBlindSeat).toBe(3);
    expect(h.toAct).toBe(7);
    expect(h.act(7, 'call').ok).toBe(true);
    expect(h.toAct).toBe(3);
    expect(h.act(3, 'check').ok).toBe(true);
    expect(h.street).toBe('flop');
    expect(h.board).toHaveLength(3);
    expect(h.toAct).toBe(3);
  });

  it('发牌顺序：从小盲起每人一张发两轮，烧牌后翻牌、转牌、河牌', () => {
    const order = ['As', 'Kd', 'Qh', 'Jc', 'Ts', '9d', '2c', '3c', '4c', '5d', '6d', '7h', '8h', '9h', 'Th'];
    // 三人，庄家 0：小盲 1、大盲 2
    const h = hand([0, 1, 2], 0, deckWith(order));
    expect(h.players.get(1)!.holeCards).toEqual(['As', 'Jc']);
    expect(h.players.get(2)!.holeCards).toEqual(['Kd', 'Ts']);
    expect(h.players.get(0)!.holeCards).toEqual(['Qh', '9d']);
    h.act(0, 'call');
    h.act(1, 'call');
    h.act(2, 'check');
    expect(h.board).toEqual(['3c', '4c', '5d']); // 2c 烧掉
    for (const s of [1, 2, 0]) h.act(s, 'check');
    expect(h.board).toEqual(['3c', '4c', '5d', '7h']); // 6d 烧掉
    for (const s of [1, 2, 0]) h.act(s, 'check');
    expect(h.board).toEqual(['3c', '4c', '5d', '7h', '9h']); // 8h 烧掉
  });

  it('四轮下注都完成后摊牌', () => {
    const h = hand([0, 1, 2], 0);
    h.act(0, 'call');
    h.act(1, 'call');
    h.act(2, 'check');
    for (let st = 0; st < 3; st++) for (const s of [1, 2, 0]) expect(h.act(s, 'check').ok).toBe(true);
    expect(h.street).toBe('showdown');
    expect(h.finished).toBe(true);
    expect(h.result!.showdown).toBe(true);
    expect(h.result!.revealed).toHaveLength(3);
    expect(sumDelta(h)).toBe(0);
  });
});

describe('AC12 下注规则（FR-057）', () => {
  it('有人下注时不能过牌，没人下注时不能跟注', () => {
    const h = hand([0, 1, 2], 0);
    expect(h.act(0, 'check')).toMatchObject({ ok: false, reason: 'CANNOT_CHECK' });
    h.act(0, 'call');
    h.act(1, 'call');
    expect(h.act(2, 'call')).toMatchObject({ ok: false, reason: 'NOTHING_TO_CALL' });
    expect(h.act(1, 'check')).toMatchObject({ ok: false, code: 'NOT_YOUR_TURN' });
  });

  it('最小下注为大盲，加注至少多出上一次的增量', () => {
    const h = hand([0, 1, 2], 0);
    expect(h.options(0)).toMatchObject({ callAmount: 20, canRaise: true, minRaiseTo: 40, maxRaiseTo: 1000 });
    expect(h.act(0, 'raise', 30)).toMatchObject({ ok: false, reason: 'RAISE_TOO_SMALL', details: { minRaiseTo: 40 } });
    expect(h.act(0, 'raise', 1001)).toMatchObject({ ok: false, reason: 'RAISE_EXCEEDS_STACK', details: { maxRaiseTo: 1000 } });
    expect(h.act(0, 'raise', 100).ok).toBe(true); // 增量 80
    expect(h.options(1)).toMatchObject({ callAmount: 90, minRaiseTo: 180 });
    h.act(1, 'fold');
    h.act(2, 'call');
    expect(h.street).toBe('flop');
    expect(h.options(2)).toMatchObject({ canCheck: true, callAmount: 0, minRaiseTo: 20 });
    expect(h.act(2, 'raise', 10)).toMatchObject({ ok: false, reason: 'RAISE_TOO_SMALL' });
    expect(h.act(2, 'raise', 20).ok).toBe(true);
  });

  it('每手额度 1000：下注总额不超过 1000，全下即押上本手剩余（FR-061）', () => {
    const h = hand([0, 1], 0);
    expect(h.act(0, 'allin').ok).toBe(true);
    expect(h.players.get(0)!.handBet).toBe(1000);
    expect(h.players.get(0)!.stack).toBe(0);
    expect(h.options(1)).toMatchObject({ callAmount: 980, canRaise: false });
    h.act(1, 'call');
    expect(h.finished).toBe(true);
    expect(h.board).toHaveLength(5); // 都全下，自动发完公共牌
    expect(h.pot).toBe(2000);
    expect(sumDelta(h)).toBe(0);
  });

  it('不足一个完整加注的全下不重新开放加注', () => {
    const h = hand([0, 1, 2], 0);
    // 庄家 0 加注到 600（增量 580），小盲 1 加注…… 构造不完整全下：先让 2 号只剩不足的额度
    h.act(0, 'raise', 600);
    h.act(1, 'fold');
    // 2 号（大盲）再加注到 1000 全下：增量 400 < 580，不是完整加注
    h.act(2, 'allin');
    expect(h.currentBet).toBe(1000);
    // 0 号已经行动过，面对不完整加注只能跟注或弃牌
    expect(h.options(0).canRaise).toBe(false);
    expect(h.act(0, 'raise', 1000)).toMatchObject({ ok: false, reason: 'RAISE_NOT_ALLOWED' });
    expect(h.act(0, 'call').ok).toBe(true);
    expect(h.finished).toBe(true);
  });

  it('只剩一人未弃牌立即结束，直接赢得底池且不亮牌', () => {
    const h = hand([0, 1, 2], 0);
    h.act(0, 'raise', 60);
    h.act(1, 'fold');
    h.act(2, 'fold');
    expect(h.finished).toBe(true);
    expect(h.result).toMatchObject({ showdown: false, pot: 90, revealed: [] });
    expect(h.result!.winners).toEqual([{ seat: 0, amount: 90, rank: null, best: null }]);
    expect(h.result!.payouts.get(0)).toBe(90);
    expect(sumDelta(h)).toBe(0);
  });

  it('超时：能过牌自动过牌，否则自动弃牌（FR-064）', () => {
    const h = hand([0, 1, 2], 0);
    expect(h.timeout(0)).toMatchObject({ action: 'fold' });
    expect(h.players.get(0)!.lastAction).toEqual({ action: 'fold', amount: null, auto: 'timeout' });
    h.act(1, 'call');
    expect(h.timeout(2)).toMatchObject({ action: 'check' });
    expect(h.players.get(2)!.lastAction).toEqual({ action: 'check', amount: null, auto: 'timeout' });
    expect(h.street).toBe('flop');
  });

  it('中途离开按弃牌处理（不是自己的回合也可以）', () => {
    const h = hand([0, 1, 2], 0);
    h.leave(2);
    expect(h.players.get(2)!.folded).toBe(true);
    expect(h.players.get(2)!.lastAction?.auto).toBe('left');
    expect(h.toAct).toBe(0);
    h.act(0, 'call');
    h.act(1, 'call');
    expect(h.street).toBe('flop');
  });
});

describe('AC13 摊牌与分池（FR-059）', () => {
  it('牌型大的赢走整个底池', () => {
    // 两人，庄家 0（小盲）先拿第 1、3 张
    const deck = deckWith(['As', '2c', 'Ad', '7h', 'Ks', 'Kh', 'Qd', '9c', 'Jd', '4s', 'Ac', '8s', '3d']);
    const h = hand([0, 1], 0, deck);
    expect(h.players.get(0)!.holeCards).toEqual(['As', 'Ad']);
    h.act(0, 'call');
    h.act(1, 'check');
    for (let k = 0; k < 3; k++) {
      h.act(1, 'check');
      h.act(0, 'check');
    }
    expect(h.result!.winners).toEqual([{ seat: 0, amount: 40, rank: 'one-pair', best: expect.any(Array) }]);
    expect(h.result!.payouts.get(0)).toBe(40);
    expect(h.result!.payouts.get(1) ?? 0).toBe(0);
  });

  it('一样大时平分；分不尽的零头给庄家左边第一位赢家', () => {
    // 公共牌是同花大顺，所有未弃牌的玩家平分
    const royal = ['2c', '3c', '4c', '2d', '3d', '4d', 'Kh', 'As', 'Ks', 'Qs', '7h', 'Js', '8h', 'Ts'];
    const h = hand([0, 1, 2], 0, deckWith(royal));
    h.act(0, 'call');
    h.act(1, 'fold'); // 小盲 10 留在底池：底池 50，两人各 25
    h.act(2, 'check');
    for (let k = 0; k < 3; k++) {
      h.act(2, 'check');
      h.act(0, 'check');
    }
    expect(h.board).toEqual(['As', 'Ks', 'Qs', 'Js', 'Ts']);
    expect(h.result!.winners.map((w) => w.seat).sort()).toEqual([0, 2]);
    expect(h.result!.winners[0].rank).toBe('straight-flush');
    expect(h.result!.pot).toBe(50);
    expect(h.result!.payouts.get(0)).toBe(25);
    expect(h.result!.payouts.get(2)).toBe(25);

    // 奇数底池 245：0 号与 2 号平分，零头给庄家（0）左边第一位赢家 2 号
    const h2 = hand([0, 1, 2], 0, deckWith(royal));
    h2.act(0, 'raise', 45);
    h2.act(1, 'call');
    h2.act(2, 'raise', 100);
    h2.act(0, 'call');
    h2.act(1, 'fold');
    for (let k = 0; k < 3; k++) {
      h2.act(2, 'check');
      h2.act(0, 'check');
    }
    expect(h2.result!.pot).toBe(245);
    expect(h2.result!.payouts.get(2)).toBe(123);
    expect(h2.result!.payouts.get(0)).toBe(122);
    expect(sumDelta(h2)).toBe(0);
  });
});

describe('随机对局不变量', () => {
  it('随机行动 500 手：每人下注不超过 1000，底池全部分出，输赢之和为 0', () => {
    const actions = ['fold', 'check', 'call', 'raise', 'allin'] as const;
    for (let k = 0; k < 500; k++) {
      const n = 2 + (k % 8);
      const seats = Array.from({ length: n }, (_, i) => i);
      const h = hand(seats, k % n);
      let guard = 0;
      while (!h.finished && guard++ < 500) {
        const s = h.toAct!;
        const o = h.options(s);
        const a = actions[Math.floor(Math.random() * actions.length)];
        let amount: number | undefined;
        if (a === 'raise') amount = o.minRaiseTo + Math.floor(Math.random() * Math.max(1, o.maxRaiseTo - o.minRaiseTo));
        const r = h.act(s, a, amount);
        if (!r.ok) h.timeout(s);
      }
      expect(h.finished).toBe(true);
      for (const p of h.players.values()) {
        expect(p.handBet).toBeLessThanOrEqual(1000);
        expect(p.stack + p.handBet).toBe(1000);
      }
      const paid = [...h.result!.payouts.values()].reduce((x, y) => x + y, 0);
      expect(paid).toBe(h.result!.pot);
      expect(sumDelta(h)).toBe(0);
    }
  });
});
