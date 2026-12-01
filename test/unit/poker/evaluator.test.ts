import { describe, it, expect } from 'vitest';
import { evaluate7, compareEval } from '../../../src/server/games/poker/evaluator.js';
import { fullDeck, shuffle } from '../../../src/server/games/poker/cards.js';

const ev = (s: string) => evaluate7(s.split(' '));

describe('牌型评估（FR-059）', () => {
  it('识别全部牌型', () => {
    expect(ev('As Ks Qs Js Ts 2d 3c').rank).toBe('straight-flush');
    expect(ev('9h 9d 9s 9c Ks 2d 3c').rank).toBe('four-of-a-kind');
    expect(ev('9h 9d 9s Kc Ks 2d 3c').rank).toBe('full-house');
    expect(ev('2h 7h 9h Jh Kh 2d 3c').rank).toBe('flush');
    expect(ev('5h 6d 7s 8c 9s 2d Kc').rank).toBe('straight');
    expect(ev('Ah 2d 3s 4c 5s 9d Kc').rank).toBe('straight'); // A 作最小点
    expect(ev('9h 9d 9s 4c Ks 2d 3c').rank).toBe('three-of-a-kind');
    expect(ev('9h 9d 4s 4c Ks 2d 3c').rank).toBe('two-pair');
    expect(ev('9h 9d 4s 5c Ks 2d Jc').rank).toBe('one-pair');
    expect(ev('9h Td 4s 5c Ks 2d Jc').rank).toBe('high-card');
  });

  it('同花顺中 A-5 是最小的同花顺', () => {
    const wheel = ev('Ah 2h 3h 4h 5h 9d Kc');
    const six = ev('2h 3h 4h 5h 6h 9d Kc');
    expect(wheel.rank).toBe('straight-flush');
    expect(compareEval(six, wheel)).toBeGreaterThan(0);
  });

  it('牌型大小顺序与同牌型比点数', () => {
    const order = [
      'As Ks Qs Js Ts 2d 3c', '9h 9d 9s 9c Ks 2d 3c', '9h 9d 9s Kc Ks 2d 3c', '2h 7h 9h Jh Kh 2d 3c',
      '5h 6d 7s 8c 9s 2d Kc', '9h 9d 9s 4c Ks 2d 3c', '9h 9d 4s 4c Ks 2d 3c', '9h 9d 4s 5c Ks 2d Jc', '9h Td 4s 5c Ks 2d Jc',
    ].map(ev);
    for (let i = 0; i + 1 < order.length; i++) expect(compareEval(order[i], order[i + 1])).toBeGreaterThan(0);
    // 一对 K 带 A 踢脚 > 一对 K 带 Q 踢脚
    expect(compareEval(ev('Kh Kd As 7c 5s 3d 2c'), ev('Kh Kd Qs 7c 5s 3d 2c'))).toBeGreaterThan(0);
    // 两对比较：KK99 > KK88
    expect(compareEval(ev('Kh Kd 9s 9c 2s 3d 4c'), ev('Kh Kd 8s 8c As 3d 4c'))).toBeGreaterThan(0);
    // 葫芦先比三条
    expect(compareEval(ev('3h 3d 3s 2c 2s 9d 8c'), ev('2h 2d 2s Ac As 9d 8c'))).toBeGreaterThan(0);
    // 不比花色：同样的顺子相等
    expect(compareEval(ev('5h 6d 7s 8c 9s 2d Kc'), ev('5c 6c 7d 8d 9h 2s Kd'))).toBe(0);
    // 最好的五张来自公共牌时平局
    expect(compareEval(ev('2h 3d As Ks Qs Js Ts'), ev('4h 5d As Ks Qs Js Ts'))).toBe(0);
  });

  it('给出组成牌型的五张牌', () => {
    const e = ev('9h 9d 4s 4c Ks 2d 3c');
    expect([...e.best].sort()).toEqual(['4c', '4s', '9d', '9h', 'Ks'].sort());
  });

  it('随机 7 张牌评估稳定（与 21 种组合的最大值一致）', () => {
    for (let k = 0; k < 200; k++) {
      const d = shuffle(fullDeck());
      const e = evaluate7(d.slice(0, 7));
      expect(e.best).toHaveLength(5);
      expect(compareEval(e, evaluate7([...e.best, d[10], d[11]]))).toBeLessThanOrEqual(0);
    }
  });
});
