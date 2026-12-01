import type { Clock } from '../clock.js';
import type { Db } from '../db/pool.js';
import type { GameKind, LobbyRoom, RoomMode, RoomRef, RoomState, User } from '../http/contract-types.js';

/** 服务端推送出口（由 realtime/socket.ts 实现；测试中可替换）。 */
export interface Hub {
  pushRoomState(roomId: string, userId: number, state: RoomState): void;
  lobbyChanged(): void;
  meChanged(user: User): void;
  endSessions(userId: number, reason: 'logged-out' | 'replaced'): void;
}

export const nullHub: Hub = {
  pushRoomState: () => undefined,
  lobbyChanged: () => undefined,
  meChanged: () => undefined,
  endSessions: () => undefined,
};

export interface RoomContext {
  clock: Clock;
  db: Db;
  /** 把一个房间变化排进该房间的串行队列，执行后推送快照。 */
  enqueue(fn: () => void | Promise<void>): void;
  /** 账号的积分或余额变了（结算后），用于顶栏与其他房间里的显示。 */
  userChanged(user: User): void;
  /** 成员离开房间（释放一人一房占用）。 */
  releaseUser(userId: number): void;
  /** 房间关闭。 */
  closed(): void;
  /** 电脑的思考延迟（毫秒）；测试可设为 0。 */
  botDelayMs(min: number, max: number): number;
}

export interface Room {
  readonly id: string;
  readonly game: GameKind;
  readonly mode: RoomMode;
  readonly createdAt: number;
  readonly name: string;
  isClosed(): boolean;
  /** 房间里的真人成员。 */
  memberIds(): number[];
  ref(userId: number): RoomRef;
  state(userId: number): RoomState;
  /** 是否出现在大厅列表；出现时给出列表行。 */
  lobbyEntry(): LobbyRoom | null;
  join(user: User): void;
  leave(userId: number): void | Promise<void>;
  onDisconnect(userId: number): void;
  onReconnect(userId: number): void;
  /** 用户资料（积分/余额）变化时更新房间里的副本。 */
  updateUser(user: User): void;
  /** 测试造数入口 1：把所有截止时间提前 N 秒。 */
  fastForward(seconds: number): Record<string, unknown>;
  /** 测试清理：把成员移出房间（按离开处理，进行中的象棋按认输处理）。 */
  forceRemove?(userId: number): void | Promise<void>;
  dispose(): void;
}
