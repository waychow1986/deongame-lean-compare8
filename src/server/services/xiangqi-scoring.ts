// AC11/AC19 计分：联机对局结束时在一个事务中写幂等记录并更新两人积分（FR-040）。
import type { Db } from '../db/pool.js';
import { withTx } from '../db/pool.js';
import type { ScoreChange, User } from '../http/contract-types.js';
import { toUser, type UserRow } from '../db/users.js';

export const WIN_POINTS = 10;
export const LOSS_POINTS = 10;

export interface ScoringInput {
  key: string; // xq:<roomId>:<gameNo>
  redUserId: number;
  blackUserId: number;
  winner: 'red' | 'black' | null;
  reason: string;
}

export interface ScoringOutput {
  red: ScoreChange;
  black: ScoreChange;
  users: User[];
}

/** 纯计分规则：胜 +10；负 -10 且最低为 0；和棋不变。 */
export function scoreAfter(before: number, outcome: 'win' | 'loss' | 'draw'): number {
  if (outcome === 'win') return before + WIN_POINTS;
  if (outcome === 'loss') return Math.max(0, before - LOSS_POINTS);
  return before;
}

export async function settleXiangqi(db: Db, input: ScoringInput): Promise<ScoringOutput> {
  return withTx(db, async (c) => {
    const ins = await c.query("INSERT INTO settlements (id, kind, detail) VALUES ($1, 'xiangqi', '{}'::jsonb) ON CONFLICT (id) DO NOTHING RETURNING id", [input.key]);
    if (ins.rowCount === 0) {
      // 已结算过：返回当时的记录
      const prev = await c.query<{ detail: { red: ScoreChange; black: ScoreChange } }>('SELECT detail FROM settlements WHERE id = $1', [input.key]);
      const rows = await c.query<UserRow>('SELECT id, username, password_hash, xiangqi_score, chip_balance FROM users WHERE id = ANY($1::bigint[])', [[input.redUserId, input.blackUserId]]);
      return { red: prev.rows[0].detail.red, black: prev.rows[0].detail.black, users: rows.rows.map(toUser) };
    }
    const rows = await c.query<UserRow>(
      'SELECT id, username, password_hash, xiangqi_score, chip_balance FROM users WHERE id = ANY($1::bigint[]) ORDER BY id FOR UPDATE',
      [[input.redUserId, input.blackUserId]],
    );
    const byId = new Map(rows.rows.map((r) => [Number(r.id), r]));
    const users: User[] = [];
    const change = async (uid: number, side: 'red' | 'black'): Promise<ScoreChange> => {
      const row = byId.get(uid);
      const before = row ? Number(row.xiangqi_score) : 0;
      const outcome = input.winner === null ? 'draw' : input.winner === side ? 'win' : 'loss';
      const after = scoreAfter(before, outcome);
      if (row) {
        if (after !== before) {
          const u = await c.query<UserRow>(
            'UPDATE users SET xiangqi_score = $2 WHERE id = $1 RETURNING id, username, password_hash, xiangqi_score, chip_balance',
            [uid, after],
          );
          users.push(toUser(u.rows[0]));
        } else {
          users.push(toUser(row));
        }
      }
      return { before, after, delta: after - before };
    };
    const red = await change(input.redUserId, 'red');
    const black = await change(input.blackUserId, 'black');
    const detail = {
      result: { winner: input.winner, reason: input.reason },
      red,
      black,
      accounts: [
        { userId: input.redUserId, ...red },
        { userId: input.blackUserId, ...black },
      ],
    };
    await c.query('UPDATE settlements SET detail = $2 WHERE id = $1', [input.key, JSON.stringify(detail)]);
    return { red, black, users };
  });
}
