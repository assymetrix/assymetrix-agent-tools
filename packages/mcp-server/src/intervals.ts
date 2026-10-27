export const INTERVALS = ["1m", "5m", "15m", "30m", "1h", "4h", "1d"] as const;
export type Interval = (typeof INTERVALS)[number];

export const INTERVAL_SECONDS: Record<Interval, number> = {
  "1m": 60,
  "5m": 300,
  "15m": 900,
  "30m": 1_800,
  "1h": 3_600,
  "4h": 14_400,
  "1d": 86_400,
};

/** The API answers 400 above this many buckets. */
export const API_MAX_BUCKETS = 500;

export const FINEST_AUTO_INTERVAL: Interval = "1h";

/** Same formula as the API: ceil(range in seconds / bucket seconds). */
export function bucketCount(
  fromMs: number,
  toMs: number,
  interval: Interval,
): number {
  return Math.ceil((toMs - fromMs) / 1_000 / INTERVAL_SECONDS[interval]);
}

/** The finest interval whose bucket count fits `maxPoints` (and the API cap), or undefined. */
export function pickInterval(
  fromMs: number,
  toMs: number,
  maxPoints: number,
): Interval | undefined {
  const cap = Math.min(maxPoints, API_MAX_BUCKETS);
  const candidates = INTERVALS.slice(INTERVALS.indexOf(FINEST_AUTO_INTERVAL));
  return candidates.find(
    (interval) => bucketCount(fromMs, toMs, interval) <= cap,
  );
}
