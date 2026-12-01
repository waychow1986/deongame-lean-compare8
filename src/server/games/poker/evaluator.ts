// 7 选 5 牌型评估：枚举 21 种组合，按（牌型等级, 比较键）取最大；只比点数不比花色（FR-059）。
import type { HandRank } from '../../http/contract-types.js';
import { rankValue } from './cards.js';

export interface Evaluation {
  rank: HandRank;
  /** [等级, 比较键…]，逐项比较 */
  key: number[];
  best: string[];
}

const LEVEL: HandRank[] = ['high-card', 'one-pair', 'two-pair', 'three-of-a-kind', 'straight', 'flush', 'full-house', 'four-of-a-kind', 'straight-flush'];

export const RANK_CN: Record<HandRank, string> = {
  'straight-flush': '同花顺',
  'four-of-a-kind': '四条',
  'full-house': '葫芦',
  flush: '同花',
  straight: '顺子',
  'three-of-a-kind': '三条',
  'two-pair': '两对',
  'one-pair': '一对',
  'high-card': '高牌',
};

function eval5(cards: string[]): number[] {
  const vals = cards.map(rankValue).sort((a, b) => b - a);
  const flush = cards.every((c) => c[1] === cards[0][1]);
  const uniq = [...new Set(vals)];
  let straightHigh = 0;
  if (uniq.length === 5) {
    if (vals[0] - vals[4] === 4) straightHigh = vals[0];
    else if (vals[0] === 14 && vals[1] === 5) straightHigh = 5; // A-2-3-4-5
  }
  const counts = new Map<number, number>();
  for (const v of vals) counts.set(v, (counts.get(v) ?? 0) + 1);
  // 按（张数, 点数）降序排列的分组
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const byGroup = groups.map(([v]) => v);
  if (straightHigh && flush) return [8, straightHigh];
  if (groups[0][1] === 4) return [7, ...byGroup];
  if (groups[0][1] === 3 && groups[1][1] === 2) return [6, ...byGroup];
  if (flush) return [5, ...vals];
  if (straightHigh) return [4, straightHigh];
  if (groups[0][1] === 3) return [3, ...byGroup];
  if (groups[0][1] === 2 && groups[1][1] === 2) return [2, ...byGroup];
  if (groups[0][1] === 2) return [1, ...byGroup];
  return [0, ...vals];
}

export function compareKeys(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

export function compareEval(a: Evaluation, b: Evaluation): number {
  return compareKeys(a.key, b.key);
}

export function evaluate7(cards: string[]): Evaluation {
  let best: { key: number[]; cards: string[] } | null = null;
  const n = cards.length;
  for (let a = 0; a < n; a++)
    for (let b = a + 1; b < n; b++)
      for (let c = b + 1; c < n; c++)
        for (let d = c + 1; d < n; d++)
          for (let e = d + 1; e < n; e++) {
            const five = [cards[a], cards[b], cards[c], cards[d], cards[e]];
            const key = eval5(five);
            if (!best || compareKeys(key, best.key) > 0) best = { key, cards: five };
          }
  if (!best) throw new Error('need at least 5 cards');
  return { rank: LEVEL[best.key[0]], key: best.key, best: best.cards };
}
