// 按观看者裁剪（FR-058）：底牌只给本人；摊牌时亮出未弃牌玩家的底牌；不给出未发的牌。
import type { HandRank } from '../../http/contract-types.js';
import type { Options, PokerHand } from './hand.js';
import { evaluate7, RANK_CN } from './evaluator.js';
import { rankValue } from './cards.js';

/** 某座位此刻能看到的底牌。 */
export function visibleHoleCards(hand: PokerHand, seat: number, viewerSeat: number | null): string[] | null {
  const p = hand.players.get(seat);
  if (!p) return null;
  if (seat === viewerSeat) return [...p.holeCards];
  if (hand.finished && hand.result?.showdown && hand.result.revealed.some((r) => r.seat === seat)) return [...p.holeCards];
  return null;
}

/** 当前牌型名称（自己的底牌 + 已发的公共牌）。 */
export function currentRankName(hole: string[], board: string[]): string {
  const cards = [...hole, ...board];
  if (cards.length >= 5) return RANK_CN[evaluate7(cards).rank as HandRank];
  const vals = cards.map(rankValue);
  const counts = new Map<number, number>();
  for (const v of vals) counts.set(v, (counts.get(v) ?? 0) + 1);
  const max = Math.max(...counts.values());
  if (max >= 3) return '三条';
  const pairs = [...counts.values()].filter((c) => c === 2).length;
  if (pairs >= 2) return '两对';
  if (pairs === 1) return '一对';
  return '高牌';
}

/** 电脑能看到的信息：只有自己的底牌与公开信息。 */
export interface BotView {
  holeCards: string[];
  board: string[];
  pot: number;
  currentBet: number;
  options: Options;
  opponents: number;
  bigBlind: number;
}

export function botView(hand: PokerHand, seat: number): BotView {
  const p = hand.players.get(seat)!;
  const opponents = [...hand.players.values()].filter((x) => !x.folded && x.seat !== seat).length;
  return {
    holeCards: [...p.holeCards],
    board: [...hand.board],
    pot: hand.pot,
    currentBet: hand.currentBet,
    options: hand.options(seat),
    opponents,
    bigBlind: 20,
  };
}
