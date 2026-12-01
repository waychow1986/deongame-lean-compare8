// AC14 余额结算：一手结束（或中途离开）时在一个事务中写幂等记录并更新真人余额（FR-062，余额无下限）。
import type { Db } from '../db/pool.js';
import { withTx } from '../db/pool.js';
import type { User } from '../http/contract-types.js';
import { toUser, type UserRow } from '../db/users.js';

export interface SettleEntry {
  userId: number;
  delta: number;
}

export interface SettledAccount {
  userId: number;
  before: number;
  after: number;
  delta: number;
  user: User;
}

/** 已结算过（同一 key）时返回 null，不重复改余额。 */
export async function settlePoker(db: Db, key: string, entries: SettleEntry[], info: Record<string, unknown> = {}): Promise<SettledAccount[] | null> {
  if (entries.length === 0) return [];
  return withTx(db, async (c) => {
    const ins = await c.query("INSERT INTO settlements (id, kind, detail) VALUES ($1, 'poker', '{}'::jsonb) ON CONFLICT (id) DO NOTHING RETURNING id", [key]);
    if (ins.rowCount === 0) return null;
    const out: SettledAccount[] = [];
    for (const e of [...entries].sort((a, b) => a.userId - b.userId)) {
      const r = await c.query<UserRow>(
        'UPDATE users SET chip_balance = chip_balance + $2 WHERE id = $1 RETURNING id, username, password_hash, xiangqi_score, chip_balance',
        [e.userId, e.delta],
      );
      if (!r.rows[0]) continue; // 账号已删除（测试清理）
      const user = toUser(r.rows[0]);
      out.push({ userId: e.userId, before: user.chipBalance - e.delta, after: user.chipBalance, delta: e.delta, user });
    }
    const detail = { ...info, accounts: out.map(({ userId, before, after, delta }) => ({ userId, before, after, delta })) };
    await c.query('UPDATE settlements SET detail = $2 WHERE id = $1', [key, JSON.stringify(detail)]);
    return out;
  });
}
