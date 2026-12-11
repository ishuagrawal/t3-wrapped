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

import type { EnvironmentUsageStatus } from "../../t3code/state/usage";
import type { EnvironmentWrappedHistory } from "./history";
import {
  emptyYear,
  finishedMachines,
  latestSnapshots,
  missingMachines,
  snapshotsToSave,
  withSnapshots,
  type MachineReads,
  type WrappedSnapshot,
} from "./snapshots";
import { activityGaps } from "./stats";
import type { WrappedThreadShell } from "./threads";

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

const scanning = summary({ sources: [{ status: "ok", refreshing: true } as UsageSource] });

const saved = (...snapshots: WrappedSnapshot[]) =>
  new Map(snapshots.map((entry) => [entry.environmentId, entry]));

describe("withSnapshots", () => {
  const laptopOffline: MachineReads = {
    usage: [offline(LAPTOP).usage, usage(DESKTOP)],
    history: [offline(LAPTOP).history, history(DESKTOP, { threads: [thread("live")] })],
    projects: [project(LAPTOP, "stale shell"), project(DESKTOP, "live")],
    models: new Map(),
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
        unreachable: reads.unreachable,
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
        unreachable: reads.unreachable,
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

  const gapsOf = (reads: ReturnType<typeof withSnapshots>) =>
    activityGaps({
      environments: reads.usage,
      contractMismatches: [],
      history: reads.history,
      unreachable: reads.unreachable,
    });
  const nothing: MachineReads = { usage: [], history: [], projects: [], models: new Map() };

  it("names a disconnected computer's models as they were when it was read", () => {
    const models = [{ instanceId: "devin", driver: "acpRegistry", models: [], settings: [] }];
    const [read] = snapshotsToSave(
      2026,
      {
        usage: [usage(LAPTOP)],
        history: [history(LAPTOP)],
        projects: [],
        models: new Map([[LAPTOP, models]]),
      },
      saved(),
      NOW,
    );
    expect(withSnapshots(nothing, saved(read!), nothingWaits).models).toEqual(models);
  });

  it("reads a computer that isn't connected from its snapshot, without a warning", () => {
    const kept = snapshot(LAPTOP);
    const reads = withSnapshots(nothing, saved(kept), nothingWaits);
    expect(reads.usage).toEqual([
      expect.objectContaining({ environmentId: LAPTOP, summary: kept.usage, error: null }),
    ]);
    expect(reads.history).toEqual([
      { environmentId: LAPTOP, label: LAPTOP, threads: kept.threads, complete: true },
    ]);
    expect(reads.projects).toEqual(kept.projects);
    expect([...reads.cachedAt]).toEqual([[LAPTOP, SAVED_AT]]);
    expect(reads.unreachable.size).toBe(0);
    expect(gapsOf(reads)).toEqual([]);
  });

  it("reads connected and disconnected computers together, warning only of one that should answer", () => {
    const reads = withSnapshots(
      laptopOffline,
      saved(snapshot(LAPTOP), snapshot(DEVBOX, { threads: [thread("devbox")] })),
      nothingWaits,
    );
    expect(reads.usage.map(({ environmentId }) => environmentId)).toEqual([
      LAPTOP,
      DESKTOP,
      DEVBOX,
    ]);
    expect(reads.history.map(({ threads }) => threads.map(({ id }) => id))).toEqual([
      ["kept"],
      ["live"],
      ["devbox"],
    ]);
    expect(reads.projects.map(({ environmentId }) => environmentId)).toEqual([
      DESKTOP,
      LAPTOP,
      DEVBOX,
    ]);
    expect([...reads.cachedAt.keys()]).toEqual([LAPTOP, DEVBOX]);
    expect(gapsOf(reads)).toEqual([{ kind: "snapshot", machine: LAPTOP, savedAt: SAVED_AT }]);
  });

  it("goes back to reading a computer live once it connects again", () => {
    const again = {
      usage: [usage(LAPTOP)],
      history: [history(LAPTOP)],
      projects: [],
      models: new Map(),
    };
    const reads = withSnapshots(again, saved(snapshot(LAPTOP)), nothingWaits);
    expect(reads.usage).toEqual(again.usage);
    expect(reads.cachedAt.size).toBe(0);
  });

  it("ignores a disconnected computer's snapshot in a format this page can't merge", () => {
    const old = snapshot(LAPTOP, { usage: summary({ contractVersion: 1 }) });
    expect(withSnapshots(nothing, saved(old), nothingWaits).usage).toEqual([]);
  });
});

describe("emptyYear", () => {
  it("tells a year with no computer to read from one nobody answered for and one with no activity", () => {
    expect(emptyYear([])).toBe("disconnected");
    expect(emptyYear([offline(LAPTOP).usage])).toBe("unreachable");
    expect(emptyYear([offline(LAPTOP).usage, usage(DESKTOP)])).toBe("unused");
  });
});

describe("latestSnapshots", () => {
  it("keeps each computer's newest report, whichever year it was about", () => {
    const newer = snapshot(LAPTOP, { year: 2025, savedAt: "2026-12-09T00:00:00.000Z" });
    const years = new Map([
      [2026, saved(snapshot(LAPTOP), snapshot(DESKTOP))],
      [2025, saved(newer)],
      [2024, saved(snapshot(DEVBOX, { usage: summary({ contractVersion: 1 }) }))],
    ]);
    expect([...latestSnapshots(years).entries()]).toEqual([
      [LAPTOP, newer],
      [DESKTOP, snapshot(DESKTOP)],
    ]);
    expect(latestSnapshots(null).size).toBe(0);
  });
});

describe("snapshotsToSave", () => {
  const live: MachineReads = {
    usage: [usage(LAPTOP)],
    history: [history(LAPTOP, { threads: [thread("live")] })],
    projects: [project(LAPTOP, "mine"), project(DESKTOP, "theirs")],
    models: new Map(),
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

  it.each<[string, MachineReads]>([
    ["is offline", { ...live, usage: [offline(LAPTOP).usage], history: [offline(LAPTOP).history] }],
    ["failed to report usage", { ...live, usage: [usage(LAPTOP, { error: "No." })] }],
    ["hasn't loaded its threads", { ...live, history: [history(LAPTOP, { loaded: false })] }],
    ["is still reading", { ...live, usage: [usage(LAPTOP, { isPending: true })] }],
    ["is still scanning its logs", { ...live, usage: [usage(LAPTOP, { summary: scanning })] }],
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

describe("finishedMachines", () => {
  const live: MachineReads = {
    usage: [usage(LAPTOP), usage(DESKTOP)],
    history: [history(LAPTOP), history(DESKTOP)],
    projects: [],
    models: new Map(),
  };
  const kept = saved(...snapshotsToSave(2026, live, saved(), NOW));
  const done = (
    reads: Pick<MachineReads, "usage" | "history">,
    kept: ReturnType<typeof saved>,
    ...waiting: EnvironmentId[]
  ) => finishedMachines(reads, kept, (environmentId) => waiting.includes(environmentId));

  it("is done with a computer once what it just reported is saved", () => {
    expect(done(live, saved())).toEqual([]);
    expect(done(live, kept)).toEqual([LAPTOP, DESKTOP]);
  });

  it("isn't done with one whose saved report is from before, or that is still reading", () => {
    expect(done(live, saved(snapshot(LAPTOP)))).toEqual([]);
    const [laptop, desktop] = live.usage;
    expect(
      done({ ...live, usage: [{ ...laptop!, isPending: true }, desktop!] }, kept, LAPTOP),
    ).toEqual([DESKTOP]);
  });

  it("is done with one that can't improve on the whole year already saved", () => {
    const partial = { ...live, history: [history(LAPTOP, { complete: false })] };
    expect(done({ ...partial, usage: [usage(LAPTOP)] }, saved(snapshot(LAPTOP)))).toEqual([LAPTOP]);
  });

  type Read = [Partial<EnvironmentUsageStatus>, Parameters<typeof history>[1]?];
  const reading = ([usageIs, historyIs]: Read) => ({
    usage: [usage(LAPTOP, usageIs)],
    history: [history(LAPTOP, historyIs)],
  });
  const unloaded = { loaded: false, complete: false };

  it.each<[string, Read]>([
    ["whose link can't read usage", [{ canReadDiagnostics: false, summary: null, error: "No." }]],
    ["that failed to report usage", [{ summary: null, error: "No." }]],
    ["that failed to report usage again", [{ error: "No." }]],
    ["whose usage this page can't merge", [{ summary: summary({ contractVersion: 1 }) }]],
    ["that couldn't load its threads", [{}, unloaded]],
    ["that is offline or refused", [{ isConnected: false, summary: null, error: "No." }, unloaded]],
    ["that dropped mid-scan", [{ isConnected: false, isPending: true, summary: scanning }]],
    [
      "that dropped while loading threads",
      [{ isConnected: false }, { ...unloaded, isPending: true }],
    ],
  ])("is done with one %s, which can't be saved", (_, read) => {
    expect(done(reading(read), saved())).toEqual([LAPTOP]);
    expect(done(reading(read), saved(snapshot(LAPTOP)))).toEqual([LAPTOP]);
  });

  it.each<[string, Read]>([
    ["is connecting", [{ isConnected: false, isPending: true, summary: null }, unloaded]],
    ["is still reading usage", [{ isPending: true, summary: null }]],
    ["is still loading threads", [{}, { ...unloaded, isPending: true }]],
  ])("waits for one that %s", (_, read) => {
    expect(done(reading(read), saved(), LAPTOP)).toEqual([]);
  });

  it("waits for one that is still scanning its logs", () => {
    expect(done(reading([{ summary: scanning }]), saved(snapshot(LAPTOP)))).toEqual([]);
  });

  it("lets one that can't be saved go without the ones still to be", () => {
    const reads = {
      usage: [
        usage(LAPTOP),
        usage(DESKTOP, { canReadDiagnostics: false, summary: null, error: "No." }),
      ],
      history: [history(LAPTOP), history(DESKTOP)],
    };
    expect(done(reads, saved())).toEqual([DESKTOP]);
    expect(
      done(
        reads,
        saved(
          ...snapshotsToSave(2026, { ...reads, projects: [], models: new Map() }, saved(), NOW),
        ),
      ),
    ).toEqual([LAPTOP, DESKTOP]);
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
