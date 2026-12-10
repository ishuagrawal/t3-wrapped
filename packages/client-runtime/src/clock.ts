// @effect-diagnostics globalTimers:off globalDate:off - Render clocks for React hooks, outside an Effect runtime.

import type { EnvironmentId } from "@t3tools/contracts";

// How far each environment's clock runs ahead of this one. Timers read it on
// every tick, so a reconnect's new reading lands without a re-render.
const serverClockOffsets = new Map<EnvironmentId, number>();

/**
 * The host stamped `serverTimeMs` between the request and its reply, so the
 * offset lies within that window. Keep the one nearest 0, so clocks that agree
 * read as 0 instead of shifting every timer by network latency.
 */
export function recordServerClock(
  environmentId: EnvironmentId,
  sample: {
    readonly serverTimeMs: number | undefined;
    readonly requestedAtMs: number;
    readonly receivedAtMs: number;
  },
): void {
  const { serverTimeMs, requestedAtMs, receivedAtMs } = sample;
  if (serverTimeMs === undefined || !Number.isFinite(serverTimeMs)) {
    serverClockOffsets.delete(environmentId);
    return;
  }
  serverClockOffsets.set(
    environmentId,
    serverTimeMs > receivedAtMs
      ? serverTimeMs - receivedAtMs
      : serverTimeMs < requestedAtMs
        ? serverTimeMs - requestedAtMs
        : 0,
  );
}

/**
 * A timestamp stamped by the host is never in its own future, so it gives a
 * lower bound on the host's clock. Raises a stale negative offset (for example
 * when a VM or WSL clock catches up after host sleep) without shifting a clock
 * that already agrees.
 */
export function observeServerTime(
  environmentId: EnvironmentId,
  serverTimeMs: number,
  receivedAtMs: number,
): void {
  const currentOffset = serverClockOffsets.get(environmentId);
  if (
    currentOffset === undefined ||
    !Number.isFinite(serverTimeMs) ||
    !Number.isFinite(receivedAtMs)
  ) {
    return;
  }
  if (receivedAtMs + currentOffset >= serverTimeMs) return;
  serverClockOffsets.set(environmentId, serverTimeMs - receivedAtMs);
}

