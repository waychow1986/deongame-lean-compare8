// 德州扑克电脑（AC15）：只读取 BotView（自己的底牌与公开信息）。翻牌前按起手牌分档，翻牌后蒙特卡洛估计胜率。
import type { PokerAction } from '../../http/contract-types.js';
import type { BotView } from './view.js';
import { fullDeck, rankValue, shuffle } from './cards.js';
import { compareEval, evaluate7 } from './evaluator.js';

export type BotPolicy = 'default' | 'check-call' | 'fold';

export interface BotDecision {
  action: PokerAction;
  amount?: number;
}

/** 翻牌前起手牌分档，返回近似胜率。 */
export function preflopStrength(hole: string[]): number {
  const [a, b] = hole.map(rankValue).sort((x, y) => y - x);
  const suited = hole[0][1] === hole[1][1];
  let s: number;
  if (a === b) s = 0.55 + (a - 2) * 0.03; // 22 ≈ 0.55，AA ≈ 0.91
  else {
    s = 0.3 + (a - 2) * 0.015 + (b - 2) * 0.01;
    if (suited) s += 0.04;
    if (a - b === 1) s += 0.03;
    else if (a - b === 2) s += 0.015;
  }
  return Math.min(0.95, s);
}

export function estimateEquity(view: BotView, sims = 300, rand: (n: number) => number = (n) => Math.floor(Math.random() * n)): number {
  const known = new Set([...view.holeCards, ...view.board]);
  const rest = fullDeck().filter((c) => !known.has(c));
  const opps = Math.max(1, view.opponents);
  let score = 0;
  for (let k = 0; k < sims; k++) {
    const d = shuffle(rest, rand);
    let i = 0;
    const board = [...view.board];
    while (board.length < 5) board.push(d[i++]);
    const mine = evaluate7([...view.holeCards, ...board]);
    let best = 1; // 1 = 赢，0.5 = 平
    for (let o = 0; o < opps; o++) {
      const theirs = evaluate7([d[i++], d[i++], ...board]);
      const c = compareEval(mine, theirs);
      if (c < 0) {
        best = 0;
        break;
      }
      if (c === 0) best = Math.min(best, 0.5);
    }
    score += best;
  }
  return score / sims;
}

export function decide(view: BotView, policy: BotPolicy = 'default'): BotDecision {
  const o = view.options;
  if (policy === 'fold') return o.canCheck ? { action: 'check' } : { action: 'fold' };
  if (policy === 'check-call') return o.canCheck ? { action: 'check' } : { action: 'call' };
  const equity = view.board.length === 0 ? preflopStrength(view.holeCards) - 0.04 * Math.max(0, view.opponents - 1) : estimateEquity(view);
  if (equity > 0.75 && o.canRaise) {
    const target = view.currentBet + Math.round((view.pot * 2) / 3);
    const to = Math.max(o.minRaiseTo, Math.min(o.maxRaiseTo, target));
    return to >= o.maxRaiseTo ? { action: 'allin' } : { action: 'raise', amount: to };
  }
  if (o.canCheck) return { action: 'check' };
  const potOdds = o.callAmount / (view.pot + o.callAmount);
  if (equity > potOdds) return { action: 'call' };
  return { action: 'fold' };
}
