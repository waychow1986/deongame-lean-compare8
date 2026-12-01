import { describe, it, expect } from 'vitest';
import { PokerHand } from '../../../src/server/games/poker/hand.js';
import { fullDeck, shuffle, cardName } from '../../../src/server/games/poker/cards.js';
import { botView, currentRankName, visibleHoleCards } from '../../../src/server/games/poker/view.js';
import { decide, preflopStrength } from '../../../src/server/games/poker/bot.js';

describe('AC15 电脑行动合法', () => {
  it('电脑之间打 50 手，每次行动都被规则接受', { timeout: 60000 }, () => {
    for (let k = 0; k < 50; k++) {
      const n = 2 + (k % 8);
      const h = new PokerHand({ handNo: k + 1, dealerSeat: k % n, players: Array.from({ length: n }, (_, i) => ({ seat: i, key: 'b' + i })), deck: shuffle(fullDeck()) });
      let guard = 0;
      while (!h.finished && guard++ < 300) {
        const s = h.toAct!;
        const d = decide(botView(h, s));
        const r = h.act(s, d.action, d.amount);
        expect(r.ok, JSON.stringify({ d, r })).toBe(true);
      }
      expect(h.finished).toBe(true);
    }
  });

  it('测试用的行动方式：check-call 一直过牌或跟注，fold 能过就过、否则弃牌', () => {
    const h = new PokerHand({ handNo: 1, dealerSeat: 0, players: [{ seat: 0, key: 'a' }, { seat: 1, key: 'b' }], deck: shuffle(fullDeck()) });
    expect(decide(botView(h, 0), 'check-call')).toEqual({ action: 'call' });
    expect(decide(botView(h, 0), 'fold')).toEqual({ action: 'fold' });
  });

  it('强牌加注、弱牌面对大注弃牌', () => {
    expect(preflopStrength(['As', 'Ad'])).toBeGreaterThan(0.75);
    expect(preflopStrength(['7c', '2d'])).toBeLessThan(0.4);
  });
});

describe('FR-058 底牌可见性', () => {
  it('只有本人能看到底牌；摊牌后亮出未弃牌玩家的底牌', () => {
    const h = new PokerHand({ handNo: 1, dealerSeat: 0, players: [{ seat: 0, key: 'a' }, { seat: 1, key: 'b' }, { seat: 2, key: 'c' }], deck: shuffle(fullDeck()) });
    expect(visibleHoleCards(h, 0, 0)).toHaveLength(2);
    expect(visibleHoleCards(h, 1, 0)).toBeNull();
    h.act(0, 'fold');
    h.act(1, 'call');
    h.act(2, 'check');
    for (let k = 0; k < 3; k++) {
      h.act(1, 'check');
      h.act(2, 'check');
    }
    expect(h.finished).toBe(true);
    expect(visibleHoleCards(h, 1, 2)).toHaveLength(2);
    expect(visibleHoleCards(h, 0, 2)).toBeNull(); // 弃牌玩家的底牌始终不公开
  });

  it('电脑看到的信息里只有自己的底牌', () => {
    const h = new PokerHand({ handNo: 1, dealerSeat: 0, players: [{ seat: 0, key: 'a' }, { seat: 1, key: 'b' }], deck: shuffle(fullDeck()) });
    const v = botView(h, 0);
    const other = h.players.get(1)!.holeCards;
    expect(JSON.stringify(v)).not.toContain(other[0]);
    expect(JSON.stringify(v)).not.toContain(other[1]);
  });

  it('牌名与当前牌型', () => {
    expect(cardName('As')).toBe('黑桃A');
    expect(cardName('Th')).toBe('红桃10');
    expect(currentRankName(['As', 'Ad'], [])).toBe('一对');
    expect(currentRankName(['As', 'Kd'], ['Ac', 'Kh', '2s'])).toBe('两对');
  });
});
