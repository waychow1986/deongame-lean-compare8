// 启动时执行的建表语句（只用 IF NOT EXISTS，可重复执行）。
export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username text NOT NULL,
  username_key text NOT NULL,
  password_hash text NOT NULL,
  xiangqi_score integer NOT NULL DEFAULT 1000 CHECK (xiangqi_score >= 0),
  chip_balance bigint NOT NULL DEFAULT 1000,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_username_key_idx ON users (username_key);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions (user_id);

CREATE TABLE IF NOT EXISTS settlements (
  id text PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('xiangqi','poker')),
  detail jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
`;
