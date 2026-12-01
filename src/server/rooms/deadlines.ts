import type { Clock, TimerHandle } from '../clock.js';

/**
 * 一个房间的计时器：每个截止时间有名字（例如 turn、reconnect:12、nextHand），
 * 只用一个时钟定时器调度到最近的到期时间。到期回调经 fire 排进房间队列执行。
 */
export class Deadlines {
  private items = new Map<string, { at: number; fn: () => void }>();
  private timer: TimerHandle | null = null;

  constructor(
    private clock: Clock,
    private fire: (fn: () => void) => void,
  ) {}

  set(name: string, at: number, fn: () => void): void {
    this.items.set(name, { at, fn });
    this.reschedule();
  }

  clear(name: string): void {
    if (this.items.delete(name)) this.reschedule();
  }

  clearPrefix(prefix: string): void {
    for (const k of [...this.items.keys()]) if (k.startsWith(prefix)) this.items.delete(k);
    this.reschedule();
  }

  get(name: string): number | null {
    return this.items.get(name)?.at ?? null;
  }

  has(name: string): boolean {
    return this.items.has(name);
  }

  /** 测试造数：所有未到期的截止时间提前 N 秒，并立即检查到期。 */
  shift(seconds: number): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [k, v] of this.items) {
      v.at -= seconds * 1000;
      out[k] = new Date(v.at).toISOString();
    }
    this.reschedule();
    return out;
  }

  snapshot(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [k, v] of this.items) out[k] = new Date(v.at).toISOString();
    return out;
  }

  dispose(): void {
    this.items.clear();
    this.timer?.cancel();
    this.timer = null;
  }

  private reschedule(): void {
    this.timer?.cancel();
    this.timer = null;
    let first: number | null = null;
    for (const v of this.items.values()) if (first === null || v.at < first) first = v.at;
    if (first === null) return;
    this.timer = this.clock.setTimeout(() => this.runDue(), first - this.clock.now());
  }

  private runDue(): void {
    this.timer = null;
    const now = this.clock.now();
    const due = [...this.items.entries()].filter(([, v]) => v.at <= now).sort((a, b) => a[1].at - b[1].at);
    for (const [k, v] of due) {
      // 到期时仍是同一个截止时间才触发（期间可能已被替换或清除）
      if (this.items.get(k) === v) {
        this.items.delete(k);
        this.fire(v.fn);
      }
    }
    this.reschedule();
  }
}
