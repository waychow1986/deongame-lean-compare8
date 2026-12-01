import { describe, it, expect } from 'vitest';
import { idx, sq } from '../../../src/server/games/xiangqi/board.js';
import { createInitialBoard } from '../../../src/server/games/xiangqi/setup.js';
import { legalMoves } from '../../../src/server/games/xiangqi/rules.js';
import { XiangqiEngine } from '../../../src/server/games/xiangqi/game.js';
import { boardView } from '../../../src/server/games/xiangqi/view.js';
import { chooseMove } from '../../../src/server/games/xiangqi/bot.js';
import { makeBoard } from './helpers.js';

describe('FR-022 裁剪后的棋盘不含暗子身份', () => {
  it('暗子只给出位置类型，type 为 null', () => {
    const b = createInitialBoard();
    const v = boardView(b);
    expect(v).toHaveLength(32);
    for (const p of v) {
      if (p.square === 'e0' || p.square === 'e9') expect(p).toMatchObject({ hidden: false, type: 'king', positionType: null });
      else expect(p).toMatchObject({ hidden: true, type: null });
    }
    expect(v.find((p) => p.square === 'b0')!.positionType).toBe('horse');
  });

  it('两个暗子身份不同的棋盘，裁剪结果完全相同', () => {
    const a = makeBoard(['e0:red:king', 'f9:black:king', 'b0:red:rook:hidden', 'h9:black:pawn:hidden']);
    const b = makeBoard(['e0:red:king', 'f9:black:king', 'b0:red:cannon:hidden', 'h9:black:advisor:hidden']);
    expect(JSON.stringify(boardView(a))).toBe(JSON.stringify(boardView(b)));
  });
});

describe('AC5 电脑走棋', () => {
  it('随机对局中电脑每步都是合法着，可以一直下到分出胜负或步数上限', { timeout: 60000 }, () => {
    let finished = 0;
    for (let gi = 0; gi < 30; gi++) {
      const g = new XiangqiEngine(createInitialBoard(), 'red');
      for (let k = 0; k < 150 && !g.result; k++) {
        const mv = chooseMove({ side: g.turn, board: boardView(g.board), captured: g.captured });
        expect(mv).not.toBeNull();
        const legal = legalMoves(g.board, g.turn).get(idx(mv!.from))?.map(sq) ?? [];
        expect(legal).toContain(mv!.to);
        expect(g.play(mv!.from, mv!.to).ok).toBe(true);
      }
      if (g.result) finished++;
    }
    expect(finished).toBeGreaterThan(0);
  });

  it('看不到暗子身份：暗子身份不同时，同一随机源下选同一步', () => {
    const a = makeBoard(['e0:red:king', 'f9:black:king', 'b0:red:rook:hidden', 'h9:black:pawn:hidden', 'b7:black:rook:hidden']);
    const b = makeBoard(['e0:red:king', 'f9:black:king', 'b0:red:cannon:hidden', 'h9:black:advisor:hidden', 'b7:black:pawn:hidden']);
    const fixed = () => 0.42;
    const ma = chooseMove({ side: 'red', board: boardView(a), captured: { red: [], black: [] } }, fixed);
    const mb = chooseMove({ side: 'red', board: boardView(b), captured: { red: [], black: [] } }, fixed);
    expect(ma).toEqual(mb);
  });

  it('能一步将死时走将死', () => {
    const b = makeBoard(['d0:red:king', 'e9:black:king', 'a8:red:rook', 'h1:red:rook']);
    expect(chooseMove({ side: 'red', board: boardView(b), captured: { red: [], black: [] } })).toEqual({ from: 'h1', to: 'h9' });
  });

  it('优先吃对方的大子', () => {
    const b = makeBoard(['d0:red:king', 'f9:black:king', 'a0:red:rook', 'a7:black:rook', 'i0:red:pawn']);
    expect(chooseMove({ side: 'red', board: boardView(b), captured: { red: [], black: [] } })).toEqual({ from: 'a0', to: 'a7' });
  });
});
