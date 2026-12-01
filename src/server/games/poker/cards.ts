// 牌：点数 2-9 T J Q K A + 花色 s h d c；洗牌用 crypto.randomInt。
import { randomInt } from 'node:crypto';

export const RANKS = '23456789TJQKA';
export const SUITS = 'shdc';

export function fullDeck(): string[] {
  const d: string[] = [];
  for (const r of RANKS) for (const s of SUITS) d.push(r + s);
  return d;
}

export function shuffle<T>(xs: T[], rand: (n: number) => number = randomInt): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** 下一手的牌序：先用指定的牌（造数入口 4），其余随机。 */
export function deckStartingWith(first: string[] | null): string[] {
  if (!first?.length) return shuffle(fullDeck());
  const used = new Set(first);
  return [...first, ...shuffle(fullDeck().filter((c) => !used.has(c)))];
}

export const rankValue = (c: string) => RANKS.indexOf(c[0]) + 2;

const SUIT_CN: Record<string, string> = { s: '黑桃', h: '红桃', d: '方块', c: '梅花' };
const RANK_CN: Record<string, string> = { T: '10', J: 'J', Q: 'Q', K: 'K', A: 'A' };

/** 中文牌名，例如“黑桃A”“红桃10”（无障碍名称）。 */
export function cardName(c: string): string {
  return SUIT_CN[c[1]] + (RANK_CN[c[0]] ?? c[0]);
}
