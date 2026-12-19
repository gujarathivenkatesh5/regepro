export function queueRefreshInterval(counters: readonly { now: string | null; waiting: number }[], failed: boolean): number {
  // Keep active counters responsive, but reduce idle/error traffic.
  return !failed && counters.some((counter) => counter.now !== null || counter.waiting > 0) ? 5_000 : 30_000;
}