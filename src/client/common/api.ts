import type { ApiErrorBody } from '../../server/http/contract-types';

export interface ApiOk<T> {
  ok: true;
  status: number;
  data: T;
}
export interface ApiFail {
  ok: false;
  status: number;
  code: string;
  message: string;
  details: Record<string, unknown>;
}
export type ApiResult<T> = ApiOk<T> | ApiFail;

/** 调用 /api；改变状态的请求统一带 X-Requested-With（D-4）。401 时跳到登录页。 */
export async function api<T = unknown>(method: string, path: string, body?: unknown, opts: { noAuthRedirect?: boolean } = {}): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: { 'X-Requested-With': 'deongame', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    return { ok: false, status: 0, code: 'NETWORK', message: '网络连接失败，请检查网络后重试', details: {} };
  }
  if (res.status === 204) return { ok: true, status: 204, data: undefined as T };
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    /* 空体 */
  }
  if (res.ok) return { ok: true, status: res.status, data: json as T };
  const err = (json as ApiErrorBody | null)?.error;
  if (res.status === 401 && !opts.noAuthRedirect && err?.code === 'UNAUTHENTICATED') {
    location.href = '/login?notice=auth-required';
  }
  return {
    ok: false,
    status: res.status,
    code: err?.code ?? 'HTTP_' + res.status,
    message: err?.message ?? '服务器出了点问题，请稍后再试',
    details: err?.details ?? {},
  };
}
