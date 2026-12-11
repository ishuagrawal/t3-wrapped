import {
  EnvironmentId,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
  USAGE_CONTRACT_VERSION,
  UsageDay,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect, it, vi } from "vite-plus/test";

import type { WrappedSnapshot } from "../story/stats/snapshots";
import { createSnapshotCache, type SnapshotStore } from "./snapshotCache";

const LAPTOP = EnvironmentId.make("env-laptop");
const DESKTOP = EnvironmentId.make("env-desktop");
const CLAUDE = ProviderInstanceId.make("claudeAgent");

const snapshot = (
  environmentId: EnvironmentId,
  overrides: Partial<WrappedSnapshot> = {},
): WrappedSnapshot => ({
  environmentId,
  label: "MacBook Pro",
  year: 2026,
  savedAt: "2026-12-09T12:00:00.000Z",
  usage: {
    contractVersion: USAGE_CONTRACT_VERSION,
    readAt: "2026-12-09T12:00:00.000Z",
    timeZone: "America/New_York",
    sinceDay: UsageDay.make("2026-01-01"),
    untilDay: UsageDay.make("2026-12-09"),
    buckets: [],
    sources: [],
    pricing: { status: "fresh", source: "bundled", fetchedAt: null, knownModels: 0 },
    scanDurationMs: 12,
  },
  threads: [
    {
      id: ThreadId.make("thread"),
      projectId: ProjectId.make("project"),
      lineage: {
        parentThreadId: null,
        relationshipToParent: null,
        rootThreadId: ThreadId.make("thread"),
      },
      providerInstanceId: CLAUDE,
      createdAt: DateTime.makeUnsafe("2026-03-01T10:00:00Z"),
      updatedAt: DateTime.makeUnsafe("2026-03-01T11:00:00Z"),
      creationSource: "web",
      title: "Thread",
      itemCount: 10,
      modelSelection: { instanceId: CLAUDE, model: "claude-opus-5-5" },
      delegatedFrom: {
        environmentId: DESKTOP,
        threadId: ThreadId.make("lead"),
        title: "Lead",
      },
    },
  ],
  complete: true,
  projects: [
    {
      environmentId,
      isScratch: true,
      id: ProjectId.make("project"),
      title: "No project",
      workspaceRoot: "/Users/me/scratch",
      repositoryIdentity: null,
      defaultModelSelection: null,
      scripts: [],
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
  ],
  models: [
    {
      instanceId: "claudeAgent",
      driver: "claudeAgent",
      models: [
        { slug: "claude-opus-5-5", name: "Claude Opus 5.5", aliases: ["opus"] },
        { slug: "claude-haiku-5-5", name: "Claude Haiku 5.5" },
      ],
      settings: ["high"],
    },
  ],
  ...overrides,
});

/** A store that keeps rows for as long as the test, as IndexedDB keeps them between visits. */
function memoryStore() {
  const rows = new Map<string, unknown>();
  const key = (environmentId: string, year: number) => `${environmentId} ${year}`;
  const store: SnapshotStore = {
    readAll: async () => [...rows.values()],
    put: async (environmentId, year, row) => void rows.set(key(environmentId, year), row),
    remove: async (environmentId) => {
      for (const name of rows.keys()) if (name.startsWith(`${environmentId} `)) rows.delete(name);
    },
  };
  return { rows, store };
}

const brokenStore: SnapshotStore = {
  readAll: () => Promise.reject(new Error("Blocked")),
  put: () => Promise.reject(new Error("QuotaExceeded")),
  remove: () => Promise.reject(new Error("Blocked")),
};

async function nextVisit(store: SnapshotStore) {
  const cache = createSnapshotCache(store);
  await cache.load();
  return cache.getSnapshot();
}

describe("createSnapshotCache", () => {
  it("brings back what it saved, by year and computer", async () => {
    const { store } = memoryStore();
    const cache = createSnapshotCache(store);
    const entries = [
      snapshot(LAPTOP),
      snapshot(LAPTOP, { year: 2025 }),
      snapshot(DESKTOP, { complete: false }),
    ];
    for (const entry of entries) await cache.save(entry);

    const saved = await nextVisit(store);
    expect(saved?.get(2026)?.get(LAPTOP)).toEqual(entries[0]);
    expect(saved?.get(2025)?.get(LAPTOP)).toEqual(entries[1]);
    expect(saved?.get(2026)?.get(DESKTOP)).toEqual(entries[2]);
  });

  it("keeps only what Wrapped reads from a thread", async () => {
    const { rows, store } = memoryStore();
    const [read] = snapshot(LAPTOP).threads;
    const shell = { ...read!, lastError: "secret", latestVisibleMessage: { text: "secret" } };
    await createSnapshotCache(store).save(snapshot(LAPTOP, { threads: [shell] }));
    const row = [...rows.values()].join();
    expect(row).toContain('"title":"Thread"');
    expect(row).not.toContain("secret");
  });

  it("replaces a computer's snapshot with a fresh one", async () => {
    const { rows, store } = memoryStore();
    const cache = createSnapshotCache(store);
    await cache.save(snapshot(LAPTOP));
    const fresh = snapshot(LAPTOP, { savedAt: "2026-12-10T12:00:00.000Z", threads: [] });
    await cache.save(fresh);
    expect(rows.size).toBe(1);
    expect((await nextVisit(store))?.get(2026)?.get(LAPTOP)).toEqual(fresh);
  });

  it("forgets every year of a removed computer and nothing else", async () => {
    const { rows, store } = memoryStore();
    const cache = createSnapshotCache(store);
    void cache.save(snapshot(LAPTOP));
    void cache.save(snapshot(LAPTOP, { year: 2025 }));
    void cache.save(snapshot(DESKTOP));
    await cache.forget(LAPTOP);
    expect(rows.size).toBe(1);
    expect([...cache.getSnapshot()!.values()].flatMap((year) => [...year.keys()])).toEqual([
      DESKTOP,
    ]);
  });

  it("skips rows it can't read", async () => {
    const { rows, store } = memoryStore();
    await createSnapshotCache(store).save(snapshot(LAPTOP));
    rows.set("old", JSON.stringify({ environmentId: DESKTOP, year: 2026 }));
    rows.set("torn", "{");
    rows.set("foreign", 7);
    expect([...(await nextVisit(store))!.get(2026)!.keys()]).toEqual([LAPTOP]);
  });

  it("keeps a read that came in while it was loading", async () => {
    const { store } = memoryStore();
    await createSnapshotCache(store).save(snapshot(LAPTOP));
    const cache = createSnapshotCache(store);
    const loaded = cache.load();
    const fresh = snapshot(LAPTOP, { savedAt: "2026-12-10T12:00:00.000Z" });
    void cache.save(fresh);
    await loaded;
    expect(cache.getSnapshot()?.get(2026)?.get(LAPTOP)).toEqual(fresh);
  });

  it("works for this visit when the browser refuses to store anything", async () => {
    using warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const cache = createSnapshotCache(brokenStore);
    await cache.load();
    expect(cache.getSnapshot()).toEqual(new Map());
    await cache.save(snapshot(LAPTOP));
    expect(cache.getSnapshot()?.get(2026)?.has(LAPTOP)).toBe(true);
    await cache.forget(LAPTOP);
    expect(cache.getSnapshot()?.get(2026)?.has(LAPTOP)).toBe(false);
    expect(warn).toHaveBeenCalledTimes(3);
  });

  it("works for this visit in a browser with no IndexedDB", async () => {
    using _warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const cache = createSnapshotCache();
    await cache.load();
    await cache.save(snapshot(LAPTOP));
    expect(cache.getSnapshot()?.get(2026)?.has(LAPTOP)).toBe(true);
  });
});
