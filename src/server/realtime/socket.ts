import type { Server as HttpServer } from 'node:http';
import { Server as IoServer, type Socket } from 'socket.io';
import { parse as parseCookie } from './cookie.js';
import type { Db } from '../db/pool.js';
import type { Clock } from '../clock.js';
import { findSessionUser } from '../db/sessions.js';
import { SESSION_COOKIE } from '../auth/session.js';
import type { Hub } from '../rooms/types.js';
import type { RoomRegistry } from '../rooms/registry.js';
import type { RoomState, User } from '../http/contract-types.js';
import { log, errFields } from '../log.js';

interface SocketData {
  userId: number;
}

/** Socket.IO 只做推送：Cookie 鉴权、订阅大厅或自己的房间、在线状态（plan.md §4.7）。 */
export function attachRealtime(http: HttpServer, db: Db, clock: Clock, registry: RoomRegistry): { io: IoServer; hub: Hub } {
  const io = new IoServer(http, {
    path: '/socket.io',
    pingInterval: 10000,
    pingTimeout: 10000,
    serveClient: false,
    cors: undefined,
  });

  io.use((socket, next) => {
    const cookies = parseCookie(socket.handshake.headers.cookie ?? '');
    const token = cookies[SESSION_COOKIE];
    if (!token) return next(new Error('UNAUTHENTICATED'));
    findSessionUser(db, token, clock.now())
      .then((uid) => {
        if (!uid) return next(new Error('UNAUTHENTICATED'));
        (socket.data as SocketData).userId = uid;
        next();
      })
      .catch((e) => {
        log.warn('socket auth failed', { event: 'socket.auth_error', ...errFields(e) });
        next(new Error('UNAUTHENTICATED'));
      });
  });

  io.on('connection', (socket: Socket) => {
    const uid = (socket.data as SocketData).userId;
    void socket.join(`user:${uid}`);
    socket.on('lobby:watch', () => void socket.join('lobby'));
    socket.on('room:watch', (arg: unknown) => {
      const roomId = typeof arg === 'object' && arg && typeof (arg as { roomId?: unknown }).roomId === 'string'
        ? (arg as { roomId: string }).roomId
        : null;
      if (!roomId) return;
      void socket.join(`watch:${roomId}:${uid}`);
      if (!registry.attach(uid, roomId, socket.id)) socket.emit('room:gone', { roomId });
    });
    socket.on('disconnect', () => registry.detach(uid, socket.id));
  });

  const hub: Hub = {
    pushRoomState(roomId: string, userId: number, state: RoomState) {
      io.to(`watch:${roomId}:${userId}`).emit('room:state', state);
    },
    lobbyChanged() {
      io.to('lobby').emit('lobby:changed', {});
    },
    meChanged(user: User) {
      io.to(`user:${user.id}`).emit('me:changed', { user });
    },
    endSessions(userId: number, reason) {
      io.to(`user:${userId}`).emit('session:ended', { reason });
      io.in(`user:${userId}`).disconnectSockets(true);
    },
  };
  return { io, hub };
}
