import { describe, expect, it } from "vitest";

import { parseIsoDate } from "../src/dates.js";
import {
  API_MAX_BUCKETS,
  FINEST_AUTO_INTERVAL,
  INTERVALS,
  INTERVAL_SECONDS,
  bucketCount,
  pickInterval,
} from "../src/intervals.js";
import { FREE_PLAN_GAP_MS, MIN_GAP_MS, Pacer } from "../src/pacer.js";
import { fakeClock } from "./helpers.js";

describe("Pacer", () => {
  it("runs one task at a time, starting them at least the Free gap apart", async () => {
    const time = fakeClock();
    const pacer = new Pacer(time.clock);
    const starts: number[] = [];
    let running = 0;
    let maxRunning = 0;
    const task = async () => {
      starts.push(time.clock.now());
      running += 1;
      maxRunning = Math.max(maxRunning, running);
      await Promise.resolve();
      running -= 1;
    };
    await Promise.all([
      pacer.schedule(task),
      pacer.schedule(task),
      pacer.schedule(task),
    ]);
    expect(maxRunning).toBe(1);
    expect(starts[1]! - starts[0]!).toBeGreaterThanOrEqual(FREE_PLAN_GAP_MS);
    expect(starts[2]! - starts[1]!).toBeGreaterThanOrEqual(FREE_PLAN_GAP_MS);
  });

  it("follows the plan's X-RateLimit-Limit but never goes under the per-IP floor", () => {
    const pacer = new Pacer(fakeClock().clock);
    pacer.updateFromRateLimit(25);
    expect(pacer.gapMs).toBe(MIN_GAP_MS);
    pacer.updateFromRateLimit(1);
    expect(pacer.gapMs).toBe(1_200);
    pacer.updateFromRateLimit(0);
    pacer.updateFromRateLimit(Number.NaN);
    expect(pacer.gapMs).toBe(1_200);
    expect(60_000 / MIN_GAP_MS).toBeLessThan(100);
  });

  it("keeps going after a task fails", async () => {
    const pacer = new Pacer(fakeClock().clock);
    await expect(
      pacer.schedule(async () => Promise.reject(new Error("boom"))),
    ).rejects.toThrow("boom");
    await expect(pacer.schedule(async () => "next")).resolves.toBe("next");
  });
});

describe("interval planner", () => {
  const day = 86_400_000;

  it("uses the same bucket formula as the API (ceil of range / bucket)", () => {
    expect(bucketCount(0, 30 * day, "1h")).toBe(720); // the API's own default: 30 d at 1h, over the cap
    expect(bucketCount(0, 3_600_001, "1h")).toBe(2);
  });

  it("never picks an interval over max_points or the API cap of 500, for any range", () => {
    const ranges = [
      1,
      59,
      3_600,
      7_200,
      86_399,
      86_400,
      7 * 86_400,
      30 * 86_400,
      299 * 86_400,
    ];
    for (const seconds of ranges) {
      for (const maxPoints of [10, 120, 300]) {
        const picked = pickInterval(0, seconds * 1_000, maxPoints);
        if (picked === undefined) {
          expect(bucketCount(0, seconds * 1_000, "1d")).toBeGreaterThan(
            maxPoints,
          );
          continue;
        }
        const count = bucketCount(0, seconds * 1_000, picked);
        expect(count).toBeLessThanOrEqual(Math.min(maxPoints, API_MAX_BUCKETS));
        // and it is the finest that fits
        const finer = INTERVALS.filter(
          (i) =>
            INTERVAL_SECONDS[i] >= INTERVAL_SECONDS[FINEST_AUTO_INTERVAL] &&
            INTERVAL_SECONDS[i] < INTERVAL_SECONDS[picked],
        );
        for (const f of finer)
          expect(bucketCount(0, seconds * 1_000, f)).toBeGreaterThan(maxPoints);
      }
    }
  });

  it("picks 1h for the 7-day default only when 168 candles fit", () => {
    expect(pickInterval(0, 7 * day, 120)).toBe("4h");
    expect(pickInterval(0, 7 * day, 200)).toBe("1h");
    expect(pickInterval(0, 400 * day, 300)).toBeUndefined();
  });
});

describe("parseIsoDate", () => {
  it("reads dates, date-times and offsets, and a bare date-time as UTC", () => {
    expect(parseIsoDate("2026-10-01")).toBe(Date.parse("2026-10-01T00:00:00Z"));
    expect(parseIsoDate("2026-10-01T12:00")).toBe(
      Date.parse("2026-10-01T12:00:00Z"),
    );
    expect(parseIsoDate("2026-10-01T12:00:00Z")).toBe(
      Date.parse("2026-10-01T12:00:00Z"),
    );
    expect(parseIsoDate("2026-10-01T17:00:00+05:00")).toBe(
      Date.parse("2026-10-01T12:00:00Z"),
    );
  });

  it.each(["yesterday", "10/01/2026", "2026-13-01", "2026-10-01 12:00", ""])(
    "rejects %j",
    (value) => {
      expect(parseIsoDate(value)).toBeUndefined();
    },
  );
});
