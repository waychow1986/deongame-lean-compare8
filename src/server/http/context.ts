import type { Clock } from '../clock.js';
import type { Db } from '../db/pool.js';
import type { RoomRegistry } from '../rooms/registry.js';
import type { Hub } from '../rooms/types.js';

export interface AppContext {
  db: Db;
  clock: Clock;
  hub: Hub;
  registry: RoomRegistry;
  testHooksToken: string | null;
}
