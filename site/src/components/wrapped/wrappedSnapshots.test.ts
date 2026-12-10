import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import {
  EnvironmentId,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
  USAGE_CONTRACT_VERSION,
  UsageDay,
  type UsageSource,
  type UsageSummary,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import type { EnvironmentUsageStatus } from "../../state/usage";
import type { EnvironmentWrappedHistory } from "../../state/wrappedHistory";
import {
  missingMachines,
  snapshotsToSave,
  withSnapshots,
  type MachineReads,
  type WrappedSnapshot,
} from "./wrappedSnapshots";
import { activityGaps } from "./wrappedStats";
import type { WrappedThreadShell } from "./wrappedThreads";

const LAPTOP = EnvironmentId.make("env-laptop");
const DESKTOP = EnvironmentId.make("env-desktop");
const DEVBOX = EnvironmentId.make("env-devbox");
const CLAUDE = ProviderInstanceId.make("claudeAgent");
const SAVED_AT = "2026-12-08T18:00:00.000Z";
const NOW = new Date("2026-12-09T12:00:00.000Z");

const summary = (overrides: Partial<UsageSummary> = {}): UsageSummary => ({
  contractVersion: USAGE_CONTRACT_VERSION,
  readAt: SAVED_AT,
  timeZone: "UTC",
  sinceDay: UsageDay.make("2026-01-01"),
  untilDay: UsageDay.make("2026-12-08"),
  buckets: [],
  sources: [],
  pricing: { status: "fresh", source: "bundled", fetchedAt: null, knownModels: 0 },
  scanDurationMs: 1,
  ...overrides,
});

const thread = (id: string, overrides: Partial<WrappedThreadShell> = {}): WrappedThreadShell => ({
  id: ThreadId.make(id),
  projectId: ProjectId.make("project"),
  lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: ThreadId.make(id) },
  providerInstanceId: CLAUDE,
  createdAt: DateTime.makeUnsafe("2026-03-01T10:00:00Z"),
  updatedAt: DateTime.makeUnsafe("2026-03-01T11:00:00Z"),
  creationSource: "web",
  title: `Thread ${id}`,
  itemCount: 10,
  modelSelection: { instanceId: CLAUDE, model: "claude-opus-5-5" },
  ...overrides,
});

const project = (environmentId: EnvironmentId, title: string) =>
  ({ environmentId, id: ProjectId.make("project"), title }) as EnvironmentProject;

const usage = (
  environmentId: EnvironmentId,
  overrides: Partial<EnvironmentUsageStatus> = {},
): EnvironmentUsageStatus => ({
  environmentId,
  label: environmentId,
  isPending: false,
  canReadDiagnostics: true,
  accessRequests: [],
  isConnected: true,
  error: null,
  summary: summary(),
  ...overrides,
});

const history = (
  environmentId: EnvironmentId,
  overrides: Partial<Omit<EnvironmentWrappedHistory, "threads">> & {
    threads?: readonly WrappedThreadShell[];
  } = {},
) =>
  ({
    environmentId,
    label: environmentId,
    threads: [],
    isPending: false,
    loaded: true,
    complete: true,
    ...overrides,
  }) as EnvironmentWrappedHistory;

const offline = (environmentId: EnvironmentId) => ({
  usage: usage(environmentId, {
    isConnected: false,
    summary: null,
    error: "This environment is not connected.",
  }),
  history: history(environmentId, { loaded: false, complete: false }),
});

const snapshot = (
  environmentId: EnvironmentId,
  overrides: Partial<WrappedSnapshot> = {},
): WrappedSnapshot => ({
  environmentId,
  label: environmentId,
  year: 2026,
  savedAt: SAVED_AT,
  usage: summary(),
  threads: [thread("kept")],
  complete: true,
  projects: [project(environmentId, "kept")],
  ...overrides,
});

const saved = (...snapshots: WrappedSnapshot[]) =>
  new Map(snapshots.map((entry) => [entry.environmentId, entry]));

describe("withSnapshots", () => {
  const laptopOffline: MachineReads = {
    usage: [offline(LAPTOP).usage, usage(DESKTOP)],
    history: [offline(LAPTOP).history, history(DESKTOP, { threads: [thread("live")] })],
    projects: [project(LAPTOP, "stale shell"), project(DESKTOP, "live")],
  };
  const nothingWaits = () => false;

  it("reads a computer that can't answer from its snapshot, and dates it", () => {
    const kept = snapshot(LAPTOP);
    const reads = withSnapshots(laptopOffline, saved(kept), nothingWaits);
    expect([...reads.cachedAt]).toEqual([[LAPTOP, SAVED_AT]]);
    expect(reads.usage[0]).toMatchObject({ summary: kept.usage, error: null, isPending: false });
    expect(reads.history.map(({ threads }) => threads.map(({ id }) => id))).toEqual([
      ["kept"],
      ["live"],
    ]);
    expect(reads.projects.map(({ title }) => title)).toEqual(["live", "kept"]);
    expect(
      activityGaps({
        environments: reads.usage,
        contractMismatches: [],
        history: reads.history,
        cachedAt: reads.cachedAt,
      }),
    ).toEqual([{ kind: "snapshot", machine: LAPTOP, savedAt: SAVED_AT }]);
  });

  it("reports a computer with no snapshot as missing", () => {
    const reads = withSnapshots(laptopOffline, saved(), nothingWaits);
    expect(reads.cachedAt.size).toBe(0);
    expect(
      activityGaps({
        environments: reads.usage,
        contractMismatches: [],
        history: reads.history,
        cachedAt: reads.cachedAt,
      }),
    ).toEqual([{ kind: "unreported", machine: LAPTOP }]);
  });

  it("never replaces a live read", () => {
    const reads = withSnapshots(
      { ...laptopOffline, usage: [usage(LAPTOP)], history: [history(LAPTOP)] },
      saved(snapshot(LAPTOP)),
      nothingWaits,
    );
    expect(reads.cachedAt.size).toBe(0);
    expect(reads.history[0]?.threads).toEqual([]);
  });

  it("waits for a computer that may still answer", () => {
    const reads = withSnapshots(
      laptopOffline,
      saved(snapshot(LAPTOP)),
      (environmentId) => environmentId === LAPTOP,
    );
    expect(reads.cachedAt.size).toBe(0);
  });

  it("ignores a snapshot in a format this page can't merge", () => {
    const old = snapshot(LAPTOP, { usage: summary({ contractVersion: 1 }) });
    expect(withSnapshots(laptopOffline, saved(old), nothingWaits).cachedAt.size).toBe(0);
  });
});

describe("snapshotsToSave", () => {
  const live: MachineReads = {
    usage: [usage(LAPTOP)],
    history: [history(LAPTOP, { threads: [thread("live")] })],
    projects: [project(LAPTOP, "mine"), project(DESKTOP, "theirs")],
  };
  const toSave = (reads: MachineReads, kept = saved(), now = NOW) =>
    snapshotsToSave(2026, reads, kept, now);

  it("keeps what a connected computer just reported", () => {
    const [entry, ...rest] = toSave(live);
    expect(rest).toEqual([]);
    expect(entry).toMatchObject({
      environmentId: LAPTOP,
      year: 2026,
      savedAt: NOW.toISOString(),
      complete: true,
    });
    expect(entry?.threads.map(({ id }) => id)).toEqual(["live"]);
    expect(entry?.projects.map(({ title }) => title)).toEqual(["mine"]);
  });

  it("overwrites an older snapshot with a fresh read", () => {
    expect(toSave(live, saved(snapshot(LAPTOP)))).toHaveLength(1);
  });

  it("doesn't rewrite the same read for every thread that changes", () => {
    const [entry] = toSave(live);
    const soon = new Date(NOW.getTime() + 5_000);
    const later = new Date(NOW.getTime() + 120_000);
    expect(toSave(live, saved(entry!), soon)).toEqual([]);
    expect(toSave(live, saved(entry!), later)).toHaveLength(1);
  });

  const scanning = { status: "ok", refreshing: true } as UsageSource;
  it.each<[string, MachineReads]>([
    ["is offline", { ...live, usage: [offline(LAPTOP).usage], history: [offline(LAPTOP).history] }],
    ["failed to report usage", { ...live, usage: [usage(LAPTOP, { error: "No." })] }],
    ["hasn't loaded its threads", { ...live, history: [history(LAPTOP, { loaded: false })] }],
    ["is still reading", { ...live, usage: [usage(LAPTOP, { isPending: true })] }],
    [
      "is still scanning its logs",
      { ...live, usage: [usage(LAPTOP, { summary: summary({ sources: [scanning] }) })] },
    ],
    ["has dropped", { ...live, usage: [usage(LAPTOP, { isConnected: false })] }],
  ])("keeps nothing from a computer that %s", (_, reads) => {
    expect(toSave(reads)).toEqual([]);
  });

  it("doesn't replace a whole year with part of one", () => {
    const partial = { ...live, history: [history(LAPTOP, { complete: false })] };
    expect(toSave(partial, saved(snapshot(LAPTOP)))).toEqual([]);
    expect(toSave(partial, saved(snapshot(LAPTOP, { complete: false })))).toHaveLength(1);
  });
});

describe("missingMachines", () => {
  const machine = (...threads: WrappedThreadShell[]) => [
    { environmentId: LAPTOP, label: "laptop", threads },
  ];
  const departed = (environmentId: EnvironmentId, label: string) =>
    ({
      state: "departed",
      handoffId: "handoff",
      environmentId,
      label,
      threadId: ThreadId.make("there"),
    }) as const;

  it("names linked computers that aren't added", () => {
    expect(
      missingMachines(
        new Set([LAPTOP, DESKTOP]),
        [
          { environmentId: DESKTOP, label: "Mac mini" },
          { environmentId: DEVBOX, label: "devbox" },
        ],
        [],
      ),
    ).toEqual({ names: ["devbox"], unnamed: 0 });
  });

  it("finds computers that threads moved to or came from", () => {
    const threads = [
      thread("moved", { handoff: departed(DESKTOP, "Mac mini") }),
      thread("task", {
        delegatedFrom: { environmentId: DEVBOX, threadId: ThreadId.make("lead"), title: "Lead" },
      }),
    ];
    expect(missingMachines(new Set([LAPTOP]), [], machine(...threads))).toEqual({
      names: ["Mac mini"],
      unnamed: 1,
    });
    expect(
      missingMachines(
        new Set([LAPTOP]),
        [{ environmentId: DEVBOX, label: "devbox" }],
        machine(...threads),
      ),
    ).toEqual({ names: ["devbox", "Mac mini"], unnamed: 0 });
  });

  it("ignores added computers, unfinished moves and senders stored as null", () => {
    expect(
      missingMachines(
        new Set([LAPTOP, DESKTOP]),
        [],
        machine(
          thread("moved", { handoff: departed(DESKTOP, "Mac mini") }),
          thread("pending", {
            handoff: { state: "pending", handoffId: "h", environmentId: DEVBOX, label: "devbox" },
          }),
          thread("local", { delegatedFrom: null as never }),
        ),
      ),
    ).toEqual({ names: [], unnamed: 0 });
  });
});
