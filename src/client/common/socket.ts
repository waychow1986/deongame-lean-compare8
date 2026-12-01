import { io, type Socket } from 'socket.io-client';

let sock: Socket | null = null;

/** 实时推送连接（只接收推送）。会话被退出或顶替时跳到登录页。 */
export function connectSocket(): Socket {
  if (sock) return sock;
  sock = io({ path: '/socket.io', withCredentials: true });
  sock.on('session:ended', (p: { reason: string }) => {
    sock?.disconnect();
    location.href = p.reason === 'replaced' ? '/login?notice=replaced' : '/login?notice=logged-out';
  });
  sock.on('connect_error', (e: Error) => {
    if (e.message === 'UNAUTHENTICATED') location.href = '/login?notice=auth-required';
  });
  return sock;
}
