import { ThreadId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import { familiesToRead } from "./wrappedHistory.logic";

const FROM = Date.parse("2026-01-01T00:00:00Z");
const BEFORE = Date.parse("2027-01-01T00:00:00Z");

const thread = (
  id: string,
  {
    root = id,
    createdAt = "2026-03-01T00:00:00Z",
    updatedAt = createdAt,
  }: { root?: string; createdAt?: string; updatedAt?: string } = {},
) => ({
  id: ThreadId.make(id),
  lineage: {
    parentThreadId: root === id ? null : ThreadId.make(root),
    relationshipToParent: root === id ? null : ("subagent" as const),
    rootThreadId: ThreadId.make(root),
  },
  createdAt: DateTime.makeUnsafe(createdAt),
  updatedAt: DateTime.makeUnsafe(updatedAt),
});

describe("familiesToRead", () => {
  const read = (...threads: ReturnType<typeof thread>[]) => familiesToRead(threads, FROM, BEFORE);

  it("reads every family once, archived roots included", () => {
    // Archived roots come in with the rest; their subagents show up nowhere else.
    expect(read(thread("active"), thread("archived"), thread("live", { root: "active" }))).toEqual([
      "active",
      "archived",
    ]);
  });

  it("reads a family begun before the window that worked in it", () => {
    expect(
      read(thread("old", { createdAt: "2025-12-20T00:00:00Z", updatedAt: "2026-01-04T00:00:00Z" })),
    ).toEqual(["old"]);
  });

  it("reads a deleted root's family through a thread that outlived it", () => {
    expect(read(thread("fork", { root: "deleted" }))).toEqual(["fork"]);
  });

  it("skips families with no work in the window", () => {
    expect(
      read(
        thread("before", { createdAt: "2025-03-01T00:00:00Z" }),
        thread("after", { createdAt: "2027-02-01T00:00:00Z" }),
      ),
    ).toEqual([]);
  });
});
