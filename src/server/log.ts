// JSON 行日志：{"time","level","msg",...}。只记用户编号、房间编号等，不记用户名、口令、Cookie、牌面或暗子身份。
export type Level = 'debug' | 'info' | 'warn' | 'error' | 'fatal';

let silent = process.env.DG_LOG_SILENT === '1';
export function setLogSilent(v: boolean): void {
  silent = v;
}

function write(level: Level, msg: string, fields?: Record<string, unknown>): void {
  if (silent && level !== 'fatal') return;
  const line = JSON.stringify({ time: new Date().toISOString(), level, msg, ...fields });
  if (level === 'error' || level === 'fatal' || level === 'warn') process.stderr.write(line + '\n');
  else process.stdout.write(line + '\n');
}

export function errFields(err: unknown): Record<string, unknown> {
  if (err instanceof Error) return { err: err.message, errName: err.name, stack: err.stack };
  return { err: String(err) };
}

export const log = {
  debug: (msg: string, f?: Record<string, unknown>) => write('debug', msg, f),
  info: (msg: string, f?: Record<string, unknown>) => write('info', msg, f),
  warn: (msg: string, f?: Record<string, unknown>) => write('warn', msg, f),
  error: (msg: string, f?: Record<string, unknown>) => write('error', msg, f),
  fatal: (msg: string, f?: Record<string, unknown>) => write('fatal', msg, f),
};
