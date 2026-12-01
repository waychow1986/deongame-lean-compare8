export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export const unauthenticated = () => new ApiError(401, 'UNAUTHENTICATED', '请先登录');
export const notInRoom = () => new ApiError(403, 'NOT_IN_ROOM', '你不在这个房间里');
export const roomNotFound = () => new ApiError(404, 'ROOM_NOT_FOUND', '房间不存在或已关闭');

export function errorBody(e: ApiError): { error: { code: string; message: string; details?: Record<string, unknown> } } {
  return { error: { code: e.code, message: e.message, ...(e.details ? { details: e.details } : {}) } };
}
