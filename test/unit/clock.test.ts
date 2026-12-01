import { describe, it, expect } from "vitest";
import { FakeClock } from "../../src/server/clock.js";
describe("FakeClock", () => {
  it("按到期顺序执行回调", () => {
    const c = new FakeClock(0); const out: number[] = [];
    c.setTimeout(() => out.push(2), 20); c.setTimeout(() => out.push(1), 10);
    const h = c.setTimeout(() => out.push(3), 15); h.cancel();
    c.advance(25);
    expect(out).toEqual([1, 2]); expect(c.now()).toBe(25);
  });
});
