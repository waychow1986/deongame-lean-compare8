import { randomInt } from 'node:crypto';
import type { Clock } from '../clock.js';
import type { Db } from '../db/pool.js';
import type { GameKind, LobbyPage, RoomRef, User } from '../http/contract-types.js';
import { ApiError, notInRoom, roomNotFound } from '../http/errors.js';
import { log, errFields } from '../log.js';
import type { Hub, Room, RoomContext } from './types.js';

export interface RegistryOptions {
  clock: Clock;
  db: Db;
  hub: Hub;
  /** 电脑思考延迟倍率：1 为产品行为，0 为测试中立即行动。 */
  botDelayFactor?: number;
}

export type RoomFactory = (id: string, ctx: RoomContext) => Room;

const ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';
function newRoomId(): string {
  let s = '';
  for (let i = 0; i < 10; i++) s += ID_CHARS[randomInt(ID_CHARS.length)];
  return s;
}

/** 房间表：一人一房（FR-014）、大厅列表（FR-011/012）、每个房间的串行队列、在线状态。 */
export class RoomRegistry {
  private rooms = new Map<string, Room>();
  private userRoom = new Map<number, string>();
  private queues = new Map<string, Promise<void>>();
  /** userId → 正在观看自己房间的连接 */
  private presence = new Map<number, { roomId: string; sockets: Set<string> }>();
  private lobbyTimer: NodeJS.Timeout | null = null;
  botDelayFactor: number;

  constructor(private opts: RegistryOptions) {
    this.botDelayFactor = opts.botDelayFactor ?? 1;
  }

  get hub(): Hub {
    return this.opts.hub;
  }

  set hub(h: Hub) {
    this.opts.hub = h;
  }

  get(roomId: string): Room | undefined {
    return this.rooms.get(roomId);
  }

  roomOf(userId: number): Room | undefined {
    const id = this.userRoom.get(userId);
    return id ? this.rooms.get(id) : undefined;
  }

  currentRoomRef(userId: number): RoomRef | null {
    const r = this.roomOf(userId);
    return r ? r.ref(userId) : null;
  }

  /** 已在别的房间时抛 409 ALREADY_IN_ROOM。 */
  assertFree(userId: number): void {
    const r = this.roomOf(userId);
    if (r) {
      throw new ApiError(409, 'ALREADY_IN_ROOM', '你已经在一个房间里了，请先离开原来的房间', {
        currentRoom: r.ref(userId),
      });
    }
  }

  /** 新建房间并让 user 成为第一个成员。 */
  async create(user: User, factory: RoomFactory): Promise<Room> {
    this.assertFree(user.id);
    const id = newRoomId();
    const ctx = this.makeContext(id);
    const room = factory(id, ctx);
    this.rooms.set(id, room);
    await this.run(id, () => {
      this.assertFree(user.id);
      room.join(user);
      this.userRoom.set(user.id, id);
    });
    log.info('room created', { event: 'room.created', roomId: id, game: room.game, mode: room.mode, userId: user.id });
    return room;
  }

  async join(user: User, roomId: string): Promise<Room> {
    const room = this.rooms.get(roomId);
    if (!room || room.isClosed()) {
      throw new ApiError(409, 'ROOM_FULL', '房间已满，无法加入', { reason: 'closed' });
    }
    if (this.userRoom.get(user.id) === roomId) return room;
    this.assertFree(user.id);
    await this.run(roomId, () => {
      if (room.isClosed()) throw new ApiError(409, 'ROOM_FULL', '房间已满，无法加入', { reason: 'closed' });
      if (this.userRoom.get(user.id) === roomId) return;
      this.assertFree(user.id);
      room.join(user);
      this.userRoom.set(user.id, roomId);
    });
    log.info('room joined', { event: 'room.joined', roomId, userId: user.id });
    return room;
  }

  async leave(userId: number, roomId: string): Promise<void> {
    const room = this.requireMember(userId, roomId);
    await this.run(roomId, () => room.leave(userId));
  }

  /** 房间成员校验：不存在时 404，不是成员时 403。 */
  requireMember(userId: number, roomId: string): Room {
    const room = this.rooms.get(roomId);
    if (!room) throw roomNotFound();
    if (this.userRoom.get(userId) !== roomId) throw notInRoom();
    return room;
  }

  /** 大厅列表（FR-011、FR-012）：新建的在前。 */
  list(game: 'all' | GameKind, page: number, pageSize: number): LobbyPage {
    const all = [...this.rooms.values()]
      .filter((r) => !r.isClosed() && (game === 'all' || r.game === game))
      .map((r) => r.lobbyEntry())
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.roomId < b.roomId ? 1 : -1));
    const start = (page - 1) * pageSize;
    return { items: all.slice(start, start + pageSize), page, pageSize, total: all.length };
  }

  /** 在房间的串行队列里执行 fn；执行后把快照推给房间里每个人，并通知大厅。 */
  run<T>(roomId: string, fn: () => T | Promise<T>): Promise<T> {
    const prev = this.queues.get(roomId) ?? Promise.resolve();
    let result!: Promise<T>;
    const next = prev.then(() => {
      result = (async () => {
        try {
          return await fn();
        } finally {
          this.afterChange(roomId);
        }
      })();
      return result.then(
        () => undefined,
        () => undefined,
      );
    });
    this.queues.set(roomId, next);
    void next.then(() => {
      if (this.queues.get(roomId) === next) this.queues.delete(roomId);
    });
    return next.then(() => result);
  }

  // ---------- 在线状态（FR-044、FR-045、FR-065） ----------

  /** 页面在房间里订阅了推送。 */
  attach(userId: number, roomId: string, socketId: string): boolean {
    const room = this.rooms.get(roomId);
    if (!room || this.userRoom.get(userId) !== roomId) return false;
    let p = this.presence.get(userId);
    if (!p || p.roomId !== roomId) {
      p = { roomId, sockets: new Set() };
      this.presence.set(userId, p);
    }
    const wasEmpty = p.sockets.size === 0;
    p.sockets.add(socketId);
    if (wasEmpty) void this.run(roomId, () => room.onReconnect(userId)).catch(() => undefined);
    else this.pushState(room, userId);
    return true;
  }

  detach(userId: number, socketId: string): void {
    const p = this.presence.get(userId);
    if (!p || !p.sockets.delete(socketId) || p.sockets.size > 0) return;
    const room = this.rooms.get(p.roomId);
    if (room && this.userRoom.get(userId) === p.roomId) {
      void this.run(p.roomId, () => room.onDisconnect(userId)).catch(() => undefined);
    }
  }

  /** 账号的积分/余额变化：更新所在房间里的副本，并推送给本人。 */
  userChanged(user: User): void {
    const room = this.roomOf(user.id);
    room?.updateUser(user);
    this.opts.hub.meChanged(user);
  }

  /** 测试清理：让账号离开所在房间（按离开处理）。 */
  async evict(userId: number): Promise<void> {
    const room = this.roomOf(userId);
    if (!room) return;
    await this.run(room.id, async () => {
      await room.forceRemove?.(userId);
    });
    if (this.userRoom.get(userId) === room.id) this.userRoom.delete(userId);
  }

  pushState(room: Room, userId: number): void {
    try {
      this.opts.hub.pushRoomState(room.id, userId, room.state(userId));
    } catch (e) {
      log.error('push state failed', { event: 'room.push_failed', roomId: room.id, ...errFields(e) });
    }
  }

  lobbyChanged(): void {
    if (this.lobbyTimer) return;
    this.lobbyTimer = setTimeout(() => {
      this.lobbyTimer = null;
      this.opts.hub.lobbyChanged();
    }, 300);
    this.lobbyTimer.unref?.();
  }

  dispose(): void {
    for (const r of this.rooms.values()) r.dispose();
    this.rooms.clear();
    this.userRoom.clear();
    if (this.lobbyTimer) clearTimeout(this.lobbyTimer);
  }

  private afterChange(roomId: string): void {
    const room = this.rooms.get(roomId);
    if (!room) return;
    const members = new Set(room.memberIds());
    for (const uid of members) this.pushState(room, uid);
    // 刚被移出的人（关闭、离开）也收到一次最终快照
    for (const [uid, p] of this.presence) {
      if (p.roomId === roomId && !members.has(uid)) {
        this.pushState(room, uid);
        this.presence.delete(uid);
      }
    }
    if (room.isClosed()) {
      room.dispose();
      this.rooms.delete(roomId);
    }
    this.lobbyChanged();
  }

  private makeContext(roomId: string): RoomContext {
    return {
      clock: this.opts.clock,
      db: this.opts.db,
      enqueue: (fn) => {
        void this.run(roomId, fn).catch((e) =>
          log.error('room task failed', { event: 'room.task_failed', roomId, ...errFields(e) }),
        );
      },
      userChanged: (user) => this.userChanged(user),
      releaseUser: (userId) => {
        if (this.userRoom.get(userId) === roomId) this.userRoom.delete(userId);
      },
      closed: () => {
        for (const [uid, rid] of this.userRoom) if (rid === roomId) this.userRoom.delete(uid);
      },
      botDelayMs: (min, max) => (min + Math.random() * (max - min)) * this.botDelayFactor,
    };
  }
}
