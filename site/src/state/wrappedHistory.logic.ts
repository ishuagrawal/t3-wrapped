import type { OrchestrationV2ThreadShell, ThreadId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";

type FamilyThread = Pick<OrchestrationV2ThreadShell, "id" | "lineage" | "createdAt" | "updatedAt">;

/**
 * One thread from each family that may hold idle subagents created in the window, which only a
 * family read returns. Archiving hides a thread and not its subagents, and a thread begun before
 * the window can still start some in it, so a family counts when any thread known from it existed
 * before the window closed and changed after it opened.
 */
export function familiesToRead(
  threads: readonly FamilyThread[],
  fromMs: number,
  beforeMs: number,
): readonly ThreadId[] {
  const members = new Map<ThreadId, ThreadId>();
  for (const { id, lineage, createdAt, updatedAt } of threads) {
    const created = DateTime.toEpochMillis(createdAt);
    const changed = Math.max(created, DateTime.toEpochMillis(updatedAt));
    if (created < beforeMs && changed >= fromMs && !members.has(lineage.rootThreadId)) {
      members.set(lineage.rootThreadId, id);
    }
  }
  return [...members.values()];
}
