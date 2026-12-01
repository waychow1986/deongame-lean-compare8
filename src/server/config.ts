// 只从环境变量读取配置；不在代码里写任何连接信息或机密。
export interface DbConfig {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  ssl: boolean;
}

export interface AppConfig {
  port: number;
  db: DbConfig;
  testHooksToken: string | null;
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const v = env[name];
  if (!v) throw new Error(`缺少环境变量 ${name}`);
  return v;
}

export function readDbConfig(env: NodeJS.ProcessEnv = process.env): DbConfig {
  const mode = env.AIDH_DEP_GAME_DB_AUTH_MODE;
  if (mode && mode !== 'credential') throw new Error(`不支持的 game-db 认证方式：${mode}`);
  const address = required(env, 'AIDH_DEP_GAME_DB_ADDRESS');
  const idx = address.lastIndexOf(':');
  const host = idx > 0 ? address.slice(0, idx) : address;
  const port = idx > 0 ? Number(address.slice(idx + 1)) : 5432;
  return {
    host,
    port,
    database: required(env, 'AIDH_DEP_GAME_DB_DATABASE'),
    user: required(env, 'AIDH_DEP_GAME_DB_USERNAME'),
    password: required(env, 'AIDH_DEP_GAME_DB_PASSWORD'),
    ssl: (env.AIDH_DEP_GAME_DB_SSLMODE ?? 'disable') === 'require',
  };
}

export function readConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return {
    port: Number(env.PORT ?? 8080),
    db: readDbConfig(env),
    testHooksToken: env.AIDH_SECRET_TEST_HOOKS_TOKEN || null,
  };
}
