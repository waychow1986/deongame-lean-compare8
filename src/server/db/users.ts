import type { Db } from './pool.js';
import type { User } from '../http/contract-types.js';
import { usernameKey } from '../auth/validate.js';

export interface UserRow {
  id: string;
  username: string;
  password_hash: string;
  xiangqi_score: number;
  chip_balance: string;
}

export function toUser(r: UserRow): User {
  return { id: Number(r.id), username: r.username, xiangqiScore: Number(r.xiangqi_score), chipBalance: Number(r.chip_balance) };
}

const COLS = 'id, username, password_hash, xiangqi_score, chip_balance';

/** 用户名已被占用时返回 null。 */
export async function createUser(db: Db, username: string, passwordHash: string): Promise<User | null> {
  const r = await db.query<UserRow>(
    `INSERT INTO users (username, username_key, password_hash) VALUES ($1, $2, $3)
     ON CONFLICT (username_key) DO NOTHING RETURNING ${COLS}`,
    [username, usernameKey(username), passwordHash],
  );
  return r.rows[0] ? toUser(r.rows[0]) : null;
}

export async function findUserByName(db: Db, username: string): Promise<UserRow | null> {
  const r = await db.query<UserRow>(`SELECT ${COLS} FROM users WHERE username_key = $1`, [usernameKey(username)]);
  return r.rows[0] ?? null;
}

export async function getUser(db: Db, id: number): Promise<User | null> {
  const r = await db.query<UserRow>(`SELECT ${COLS} FROM users WHERE id = $1`, [id]);
  return r.rows[0] ? toUser(r.rows[0]) : null;
}

export async function getUsers(db: Db, ids: number[]): Promise<Map<number, User>> {
  const m = new Map<number, User>();
  if (ids.length === 0) return m;
  const r = await db.query<UserRow>(`SELECT ${COLS} FROM users WHERE id = ANY($1::bigint[])`, [ids]);
  for (const row of r.rows) m.set(Number(row.id), toUser(row));
  return m;
}

export async function setBalances(
  db: Db,
  id: number,
  v: { xiangqiScore?: number; chipBalance?: number },
): Promise<User | null> {
  const r = await db.query<UserRow>(
    `UPDATE users SET xiangqi_score = COALESCE($2, xiangqi_score), chip_balance = COALESCE($3, chip_balance)
     WHERE id = $1 RETURNING ${COLS}`,
    [id, v.xiangqiScore ?? null, v.chipBalance ?? null],
  );
  return r.rows[0] ? toUser(r.rows[0]) : null;
}

export async function deleteUser(db: Db, id: number): Promise<void> {
  await db.query('DELETE FROM users WHERE id = $1', [id]);
}
