import type { Db } from './pool.js';
import { withTx } from './pool.js';
import { hashToken, newSessionToken, SESSION_DAYS } from '../auth/session.js';

export interface CreatedSession {
  token: string;
  expiresAt: Date;
  replacedSessions: number;
}

/** 登录：建新会话，并在同一事务里删除该用户的其他会话（A-02 以最新的登录为准）。 */
export async function createSession(db: Db, userId: number, now: number): Promise<CreatedSession> {
  const token = newSessionToken();
  const expiresAt = new Date(now + SESSION_DAYS * 86400_000);
  const replaced = await withTx(db, async (c) => {
    const d = await c.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
    await c.query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)', [
      hashToken(token),
      userId,
      expiresAt,
    ]);
    return d.rowCount ?? 0;
  });
  return { token, expiresAt, replacedSessions: replaced };
}

export async function findSessionUser(db: Db, token: string, now: number): Promise<number | null> {
  const r = await db.query<{ user_id: string }>(
    'SELECT user_id FROM sessions WHERE token_hash = $1 AND expires_at > $2',
    [hashToken(token), new Date(now)],
  );
  return r.rows[0] ? Number(r.rows[0].user_id) : null;
}

export async function deleteSession(db: Db, token: string): Promise<void> {
  await db.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
}
