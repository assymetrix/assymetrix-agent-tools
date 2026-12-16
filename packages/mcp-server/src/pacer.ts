export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export const systemClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/**
 * Requests arrive with network jitter, so a gap of exactly 1000 / rate can land
 * two inside one second of the plan's bucket (seen live: 429s at 1000 ms).
 */
export const JITTER_MARGIN = 1.2;

/** The Free plan allows 1 request per second per user; 1200 ms with the margin. */
export const FREE_PLAN_GAP_MS = Math.ceil(1_000 * JITTER_MARGIN);

/**
 * About 92 requests a minute. The API also limits each IP address to 100
 * requests a minute in front of the plan limits,
 * so a paid plan's higher per-second rate never takes us past that.
 */
export const MIN_GAP_MS = 650;

/**
 * Runs API requests one at a time, with at least `gapMs` between the start of
 * one and the start of the next. The gap starts at the Free plan's rate and
 * follows the plan's X-RateLimit-Limit header once a response has arrived.
 */
export class Pacer {
  private tail: Promise<unknown> = Promise.resolve();
  private lastStartAt: number | undefined;
  private gap = FREE_PLAN_GAP_MS;

  constructor(private readonly clock: Clock) {}

  get gapMs(): number {
    return this.gap;
  }

  updateFromRateLimit(perSecond: number): void {
    if (!Number.isFinite(perSecond) || perSecond <= 0) return;
    this.gap = Math.max(
      MIN_GAP_MS,
      Math.ceil((1_000 / perSecond) * JITTER_MARGIN),
    );
  }

  schedule<T>(task: () => Promise<T>): Promise<T> {
    const run = async (): Promise<T> => {
      if (this.lastStartAt !== undefined) {
        const wait = this.lastStartAt + this.gap - this.clock.now();
        if (wait > 0) await this.clock.sleep(wait);
      }
      this.lastStartAt = this.clock.now();
      return task();
    };
    const result = this.tail.then(run, run);
    this.tail = result.catch(() => undefined);
    return result;
  }
}
