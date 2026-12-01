// 结算的重试（AC11、AC14、FR-062；计划 §3.1、§5.1）：写库失败（数据库短暂不可用）时，
// 按同一个幂等键反复重试，直到成功；成功后才把结果交回房间（排进房间队列，执行后推送快照）。
// 结算函数按幂等键写记录，重试不会重复改积分或余额。
import type { Clock } from '../clock.js';
import { log, errFields } from '../log.js';

/** 第 n 次重试前等待的毫秒数；超过表长后一直按最后一项（30 秒）重试。 */
export const SETTLE_RETRY_DELAYS_MS = [1000, 2000, 5000, 10000, 30000];
/** 连续失败到这个次数时记一条 settle_stuck 错误日志，提醒运维介入（仍继续重试）。 */
export const SETTLE_STUCK_AFTER = 5;

export interface SettleJob<T> {
  clock: Clock;
  /** 把回调排进房间的串行队列（执行后推送快照）。 */
  enqueue(fn: () => void | Promise<void>): void;
  /** 幂等键，只用于日志。 */
  key: string;
  event: string;
  fields?: Record<string, unknown>;
  attempt(): Promise<T>;
  onSettled(value: T): void | Promise<void>;
}

/**
 * 先在当前调用里试一次；成功时直接 onSettled 并返回 true。
 * 失败时记错误日志，按退避排程在后台重试（每次重试与 onSettled 都在房间队列里执行），返回 false。
 * 结算交给这里之后不会丢：房间关闭也照样重试到成功。
 */
export async function settleWithRetry<T>(job: SettleJob<T>): Promise<boolean> {
  let value: T;
  try {
    value = await job.attempt();
  } catch (err) {
    onFailure(job, 1, err);
    return false;
  }
  await job.onSettled(value);
  return true;
}

function onFailure<T>(job: SettleJob<T>, failures: number, err: unknown): void {
  const delay = SETTLE_RETRY_DELAYS_MS[Math.min(failures - 1, SETTLE_RETRY_DELAYS_MS.length - 1)];
  log.error('settlement failed, will retry', { event: job.event, key: job.key, failures, retryInMs: delay, ...job.fields, ...errFields(err) });
  if (failures === SETTLE_STUCK_AFTER) {
    log.error('settlement still failing', { event: 'settle_stuck', key: job.key, failures, ...job.fields });
  }
  job.clock.setTimeout(() => {
    job.enqueue(async () => {
      let value: T;
      try {
        value = await job.attempt();
      } catch (e) {
        onFailure(job, failures + 1, e);
        return;
      }
      log.info('settlement recovered', { event: 'settle_recovered', key: job.key, failures, ...job.fields });
      await job.onSettled(value);
    });
  }, delay);
}
