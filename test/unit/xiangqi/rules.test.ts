import { describe, it, expect } from 'vitest';
import { idx, sq, originalSquares, positionType, type Board } from '../../../src/server/games/xiangqi/board.js';
import { createInitialBoard } from '../../../src/server/games/xiangqi/setup.js';
import { checkMove, isInCheck, kingsFacing, legalMoves } from '../../../src/server/games/xiangqi/rules.js';
import { XiangqiEngine } from '../../../src/server/games/xiangqi/game.js';
import { makeBoard, sorted } from './helpers.js';

function targets(board: Board, side: 'red' | 'black', from: string): string[] {
  return sorted((legalMoves(board, side).get(idx(from)) ?? []).map(sq));
}

describe('AC6 开局布局（FR-021）', () => {
  it('将帅明摆原位，每方 15 枚暗子在本方 15 个原始位置上', () => {
    const b = createInitialBoard();
    expect(b[idx('e0')]).toEqual({ side: 'red', type: 'king', hidden: false });
    expect(b[idx('e9')]).toEqual({ side: 'black', type: 'king', hidden: false });
    for (const side of ['red', 'black'] as const) {
      const squares = originalSquares(side).filter((i) => positionType(i, side) !== 'king');
      expect(squares).toHaveLength(15);
      const types: string[] = [];
      for (const i of squares) {
        const p = b[i]!;
        expect(p.side).toBe(side);
        expect(p.hidden).toBe(true);
        expect(p.type).not.toBe('king');
        types.push(p.type);
      }
      expect(sorted(types)).toEqual(sorted(['rook', 'rook', 'horse', 'horse', 'elephant', 'elephant', 'advisor', 'advisor', 'cannon', 'cannon', 'pawn', 'pawn', 'pawn', 'pawn', 'pawn']));
    }
    expect(b.filter(Boolean)).toHaveLength(32);
  });

  it('连续多局的暗子排列不总是相同', () => {
    const key = (b: Board) => b.map((p) => (p ? p.type[0] : '.')).join('');
    const seen = new Set<string>();
    for (let i = 0; i < 10; i++) seen.add(key(createInitialBoard()));
    expect(seen.size).toBeGreaterThan(1);
  });

  it('随机源可注入（固定随机源得到相同布局）', () => {
    const fixed = () => 0;
    expect(createInitialBoard(fixed)).toEqual(createInitialBoard(fixed));
  });
});

describe('AC7 暗子第一步按位置类型走（FR-024）', () => {
  // 暗子真实身份故意和位置类型不同，证明走法只看位置
  it('马位的暗子按马走（含蹩马腿）', () => {
    const b = makeBoard(['e0:red:king', 'f9:black:king', 'b0:red:rook:hidden']);
    expect(targets(b, 'red', 'b0')).toEqual(['a2', 'c2', 'd1']);
    const r = checkMove(b, 'red', idx('b0'), idx('b3'));
    expect(r).toMatchObject({ ok: false, reason: 'HIDDEN_PATTERN', message: '暗子在马位，第一步只能按马走' });
    const b2 = makeBoard(['e0:red:king', 'f9:black:king', 'b0:red:rook:hidden', 'c0:red:pawn:hidden']);
    expect(targets(b2, 'red', 'b0')).toEqual(['a2', 'c2']);
    const b3 = makeBoard(['e0:red:king', 'f9:black:king', 'b0:red:rook:hidden', 'b1:red:pawn']);
    expect(targets(b3, 'red', 'b0')).toEqual(['d1']);
  });

  it('车位按车走，炮位按炮走（隔一子才能吃）', () => {
    const b = makeBoard(['e0:red:king', 'f9:black:king', 'a0:red:pawn:hidden', 'a3:red:horse:hidden', 'b2:red:pawn:hidden', 'b7:black:pawn:hidden', 'b9:black:horse:hidden']);
    expect(targets(b, 'red', 'a0')).toEqual(['a1', 'a2', 'b0', 'c0', 'd0']);
    const cannon = targets(b, 'red', 'b2');
    expect(cannon).toContain('b9'); // 隔 b7 吃 b9
    expect(cannon).not.toContain('b7');
    expect(cannon).toContain('b6');
    expect(checkMove(b, 'red', idx('b2'), idx('c3'))).toMatchObject({ ok: false, reason: 'HIDDEN_PATTERN', message: '暗子在炮位，第一步只能按炮走' });
  });

  it('相位按相走田（塞象眼），仕位在九宫内斜走一格，兵位向前一格', () => {
    const b = makeBoard(['e0:red:king', 'f9:black:king', 'c0:red:rook:hidden', 'd0:red:rook:hidden', 'c3:red:rook:hidden']);
    expect(targets(b, 'red', 'c0')).toEqual(['a2', 'e2']);
    expect(targets(b, 'red', 'd0')).toEqual(['e1']); // c1 出九宫
    expect(targets(b, 'red', 'c3')).toEqual(['c4']);
    const blocked = makeBoard(['e0:red:king', 'f9:black:king', 'c0:red:rook:hidden', 'd1:red:pawn']);
    expect(targets(blocked, 'red', 'c0')).toEqual(['a2']);
    // 黑方兵位向下（行号减小）
    const bb = makeBoard(['e0:red:king', 'f9:black:king', 'c6:black:rook:hidden']);
    expect(targets(bb, 'black', 'c6')).toEqual(['c5']);
    expect(checkMove(bb, 'black', idx('c6'), idx('c7'))).toMatchObject({ reason: 'HIDDEN_PATTERN', message: '暗子在卒位，第一步只能按卒走' });
  });
});

describe('AC8 翻开（FR-025、FR-027、FR-028）', () => {
  it('暗子走完立即翻开，之后按真实身份走', () => {
    const b = makeBoard(['e0:red:king', 'f9:black:king', 'b0:red:rook:hidden', 'a9:black:rook:hidden']);
    const g = new XiangqiEngine(b, 'red');
    const r = g.play('b0', 'c2');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.move).toMatchObject({ n: 1, side: 'red', from: 'b0', to: 'c2', movedAs: 'horse', revealed: 'rook', captured: null });
    expect(g.board[idx('c2')]).toEqual({ side: 'red', type: 'rook', hidden: false });
    g.play('a9', 'a8');
    // 翻开的车按车走：c2 → c8 直线
    expect(g.play('c2', 'c8').ok).toBe(true);
  });

  it('翻开后按真实身份走，不符合身份的走法被拒', () => {
    const b = makeBoard(['e0:red:king', 'f9:black:king', 'c4:red:horse']);
    expect(checkMove(b, 'red', idx('c4'), idx('c5'))).toMatchObject({ ok: false, reason: 'PIECE_PATTERN' });
    expect(checkMove(b, 'red', idx('c4'), idx('d6')).ok).toBe(true);
  });

  it('吃掉未翻开的暗子时亮出真实身份', () => {
    const b = makeBoard(['e0:red:king', 'f9:black:king', 'a0:red:rook', 'a6:black:cannon:hidden']);
    const g = new XiangqiEngine(b, 'red');
    const r = g.play('a0', 'a6');
    expect(r.ok && r.move.captured).toEqual({ side: 'black', type: 'cannon', wasHidden: true });
    expect(g.captured.black).toEqual([{ side: 'black', type: 'cannon', wasHidden: true }]);
  });

  it('暗子吃子后同样翻开', () => {
    const b = makeBoard(['e0:red:king', 'f9:black:king', 'a0:red:cannon:hidden', 'a5:black:pawn', 'a9:black:advisor:hidden']);
    // a0 是车位，按车走吃 a5
    const g = new XiangqiEngine(b, 'red');
    const r = g.play('a0', 'a5');
    expect(r.ok && r.move).toMatchObject({ movedAs: 'rook', revealed: 'cannon', captured: { type: 'pawn', wasHidden: false } });
  });

  it('翻开的兵：没过河只能向前，过河后可横走，不能后退', () => {
    const b = makeBoard(['e0:red:king', 'f9:black:king', 'c4:red:pawn', 'g5:red:pawn', 'c5:black:pawn']);
    expect(targets(b, 'red', 'c4')).toEqual(['c5']);
    expect(targets(b, 'red', 'g5')).toEqual(['f5', 'g6', 'h5']);
    expect(targets(b, 'black', 'c5')).toEqual(['c4']);
  });

  it('不能吃己方棋子', () => {
    const b = makeBoard(['e0:red:king', 'f9:black:king', 'a0:red:rook', 'a4:red:pawn']);
    expect(checkMove(b, 'red', idx('a0'), idx('a4'))).toMatchObject({ ok: false, reason: 'OWN_PIECE_AT_TARGET' });
    expect(checkMove(b, 'red', idx('a4'), idx('a5')).ok).toBe(true);
    expect(checkMove(b, 'red', idx('f9'), idx('f8'))).toMatchObject({ ok: false, reason: 'NOT_OWN_PIECE' });
  });
});

describe('AC9 翻开的士、象可以过河、离开九宫（FR-026）', () => {
  it('明仕斜走一格不受九宫限制', () => {
    const b = makeBoard(['e0:red:king', 'f9:black:king', 'f2:red:advisor']);
    expect(targets(b, 'red', 'f2')).toEqual(['e1', 'e3', 'g1', 'g3']);
    const far = makeBoard(['e0:red:king', 'f9:black:king', 'c6:red:advisor']);
    expect(targets(far, 'red', 'c6')).toEqual(['b5', 'b7', 'd5', 'd7']);
  });

  it('明象走田可过河、在对岸继续走，仍会被塞象眼', () => {
    const b = makeBoard(['e0:red:king', 'f9:black:king', 'c4:red:elephant']);
    expect(targets(b, 'red', 'c4')).toEqual(['a2', 'a6', 'e2', 'e6']);
    const g = new XiangqiEngine(makeBoard(['e0:red:king', 'f9:black:king', 'c4:red:elephant', 'a9:black:rook']), 'red');
    expect(g.play('c4', 'e6').ok).toBe(true);
    g.play('a9', 'a8');
    expect(g.play('e6', 'g8').ok).toBe(true);
    const blocked = makeBoard(['e0:red:king', 'f9:black:king', 'c4:red:elephant', 'd5:black:pawn']);
    expect(targets(blocked, 'red', 'c4')).toEqual(['a2', 'a6', 'e2']);
  });

  it('黑方明士、明象同样可以过河', () => {
    const b = makeBoard(['e0:red:king', 'f9:black:king', 'g5:black:elephant', 'd5:black:advisor']);
    expect(targets(b, 'black', 'g5')).toContain('e3');
    expect(targets(b, 'black', 'd5')).toEqual(['c4', 'c6', 'e4', 'e6']);
  });
});

describe('AC10 将军、照面与胜负（FR-029～FR-033）', () => {
  it('走后本方被将军的走法被拒', () => {
    const b = makeBoard(['e0:red:king', 'e9:black:king', 'e3:red:rook', 'e7:black:rook', 'd9:black:advisor']);
    expect(checkMove(b, 'red', idx('e3'), idx('d3'))).toMatchObject({ ok: false, reason: 'SELF_CHECK', message: '这样走后你的帅会被将军' });
  });

  it('将帅照面的走法被拒', () => {
    const b = makeBoard(['d0:red:king', 'e9:black:king', 'e5:red:pawn']);
    expect(kingsFacing(b)).toBe(false);
    expect(checkMove(b, 'red', idx('d0'), idx('e0')).ok).toBe(true); // e5 挡着
    const b2 = makeBoard(['d0:red:king', 'e9:black:king', 'e5:red:rook']);
    expect(checkMove(b2, 'red', idx('e5'), idx('a5')).ok).toBe(true);
    const b3 = makeBoard(['e0:red:king', 'e9:black:king', 'e5:red:rook']);
    expect(checkMove(b3, 'red', idx('e5'), idx('a5'))).toMatchObject({ ok: false, reason: 'FLYING_GENERAL', message: '这样走后将帅会照面' });
  });

  it('暗子与明子一样充当炮架；炮位暗子按炮攻击（FR-029）', () => {
    // 黑方卒位 e6 的暗子（真实是车）充当炮架，红炮隔它将军
    const b = makeBoard(['d0:red:king', 'e9:black:king', 'e2:red:cannon', 'e6:black:rook:hidden']);
    expect(isInCheck(b, 'black')).toBe(true);
    // 炮位暗子（真实是兵）按炮隔子吃
    const b3 = makeBoard(['d0:red:king', 'f9:black:king', 'h7:black:pawn:hidden', 'h2:red:pawn:hidden', 'h5:red:pawn']);
    expect(targets(b3, 'red', 'h2')).toContain('h7');
    expect(targets(b3, 'red', 'h2')).toContain('h3');
  });

  it('被将军时提示，必须应将', () => {
    const b = makeBoard(['e0:red:king', 'e9:black:king', 'e5:black:rook', 'a0:red:rook']);
    expect(isInCheck(b, 'red')).toBe(true);
    expect(checkMove(b, 'red', idx('a0'), idx('a1'))).toMatchObject({ ok: false, reason: 'SELF_CHECK' });
    expect(checkMove(b, 'red', idx('e0'), idx('d0')).ok).toBe(true);
  });

  it('将死判负，双方都能读到结果', () => {
    const g = new XiangqiEngine(makeBoard(['d0:red:king', 'e9:black:king', 'a8:red:rook', 'h1:red:rook']), 'red');
    const r = g.play('h1', 'h9');
    expect(r.ok).toBe(true);
    expect(r.ok && r.move.check).toBe(true);
    expect(g.result).toEqual({ winner: 'red', reason: 'checkmate' });
    expect(g.play('e9', 'e8')).toMatchObject({ ok: false, reason: 'GAME_OVER' });
  });

  it('困毙（无子可走但未被将军）判负', () => {
    // 黑将 d9 只有一个子；红方控制它所有去处但不将军
    const b = makeBoard(['e0:red:king', 'd9:black:king', 'c0:red:rook', 'a8:red:rook']);
    // 黑将可走 d8（被 a8 车控制）、e9（被红帅照面）……红走一步无关棋后黑方无着
    const g = new XiangqiEngine(b, 'red');
    const r = g.play('c0', 'c1');
    expect(r.ok).toBe(true);
    expect(isInCheck(g.board, 'black')).toBe(false);
    expect(g.result).toEqual({ winner: 'red', reason: 'stalemate' });
  });

  it('双方只剩将帅判和', () => {
    const b = makeBoard(['e0:red:king', 'd9:black:king', 'd8:red:pawn']);
    const g = new XiangqiEngine(b, 'black');
    const r = g.play('d9', 'd8');
    expect(r.ok).toBe(true);
    expect(g.result).toEqual({ winner: null, reason: 'bare-kings' });
  });

  it('对局结束后不能再走棋；轮到对方时不能走', () => {
    const g = new XiangqiEngine(makeBoard(['e0:red:king', 'd9:black:king', 'a5:red:rook', 'a8:black:rook']), 'red');
    expect(g.play('a8', 'a7')).toMatchObject({ ok: false, reason: 'NOT_OWN_PIECE' });
    g.resign('red');
    expect(g.result).toEqual({ winner: 'black', reason: 'resign' });
    expect(g.play('a5', 'a6')).toMatchObject({ ok: false, reason: 'GAME_OVER' });
  });
});

describe('随机局面中合法着与引擎一致', () => {
  it('从初始局面随机走 80 局各 60 步，每步合法且引擎状态一致', { timeout: 60000 }, () => {
    for (let gi = 0; gi < 80; gi++) {
      const g = new XiangqiEngine(createInitialBoard(), 'red');
      for (let k = 0; k < 60 && !g.result; k++) {
        const lm = legalMoves(g.board, g.turn);
        const all: [number, number][] = [];
        for (const [f, ts] of lm) for (const t of ts) all.push([f, t]);
        expect(all.length).toBeGreaterThan(0);
        const [f, t] = all[Math.floor(Math.random() * all.length)];
        const r = g.play(sq(f), sq(t));
        expect(r.ok).toBe(true);
        expect(isInCheck(g.board, r.ok ? r.move.side : 'red')).toBe(false);
        expect(kingsFacing(g.board)).toBe(false);
        // 暗子总在本方原始位置上
        g.board.forEach((p, i) => {
          if (p?.hidden) expect(positionType(i, p.side)).not.toBeNull();
        });
      }
    }
  });
});
