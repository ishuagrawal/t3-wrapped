import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import {
  USAGE_CONTRACT_VERSION,
  type EnvironmentId,
  type PeerLinkName,
  type UsageSummary,
} from "@t3tools/contracts";
import { isCompatibleUsageContractVersion } from "@t3tools/shared/usageMerge";

import type { EnvironmentUsageStatus } from "../../t3code/state/usage";
import type { EnvironmentWrappedHistory } from "./history";
import type { ModelList } from "./modelNames";
import type { MachineThreads, WrappedThreadShell } from "./threads";

/** What one machine last told Wrapped about a year, kept for when it isn't connected. */
export interface WrappedSnapshot {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly year: number;
  /** When the machine was read, as ISO text. */
  readonly savedAt: string;
  readonly usage: UsageSummary;
  readonly threads: readonly WrappedThreadShell[];
  /** False when some of its threads couldn't be read. */
  readonly complete: boolean;
  /** The machine's projects, which name and group its threads. */
  readonly projects: readonly EnvironmentProject[];
  /** What its providers called their models; left out of copies saved before this was kept. */
  readonly models?: readonly ModelList[];
}

/** Every machine's answers about one year, as the connections gave them. */
export interface MachineReads {
  readonly usage: readonly EnvironmentUsageStatus[];
  readonly history: readonly EnvironmentWrappedHistory[];
  readonly projects: readonly EnvironmentProject[];
  readonly models: ReadonlyMap<EnvironmentId, readonly ModelList[]>;
}

/** The threads of one machine, and whether they are all of them. */
export type ReadThreads = MachineThreads & { readonly complete: boolean };

const usable = ({ contractVersion }: UsageSummary) =>
  isCompatibleUsageContractVersion(contractVersion, USAGE_CONTRACT_VERSION);

/** The machine is still going through its logs, so more usage is on its way. */
const scanning = (summary: UsageSummary | null) =>
  summary?.sources.some(({ refreshing }) => refreshing === true) === true;

/** Both reads came back from the machine itself this session. */
const answered = (
  usage: EnvironmentUsageStatus,
  history: EnvironmentWrappedHistory | undefined,
): history is EnvironmentWrappedHistory =>
  usage.summary !== null && usage.error === null && history?.loaded === true;

/**
 * The year's reads, with what a machine last reported in place of a machine that can't answer, and
 * beside the others for one no longer connected. A machine in `waiting` may still answer.
 */
export function withSnapshots(
  reads: MachineReads,
  snapshots: ReadonlyMap<EnvironmentId, WrappedSnapshot>,
  waiting: (environmentId: EnvironmentId) => boolean,
) {
  const historyOf = new Map(reads.history.map((history) => [history.environmentId, history]));
  const connected = new Set(reads.usage.map(({ environmentId }) => environmentId));
  const unreachable = new Map<EnvironmentId, WrappedSnapshot>();
  for (const usage of reads.usage) {
    const { environmentId } = usage;
    const snapshot = snapshots.get(environmentId);
    if (snapshot === undefined || !usable(snapshot.usage)) continue;
    if (answered(usage, historyOf.get(environmentId)) || waiting(environmentId)) continue;
    unreachable.set(environmentId, snapshot);
  }
  const disconnected = [...snapshots.values()].filter(
    ({ environmentId, usage }) => !connected.has(environmentId) && usable(usage),
  );
  const used = [...unreachable.values(), ...disconnected];
  return {
    usage: [
      ...reads.usage.map((usage): EnvironmentUsageStatus => {
        const snapshot = unreachable.get(usage.environmentId);
        return snapshot === undefined
          ? usage
          : { ...usage, isPending: false, error: null, summary: snapshot.usage };
      }),
      ...disconnected.map(({ environmentId, label, usage }): EnvironmentUsageStatus => ({
        environmentId,
        label,
        isPending: false,
        canReadDiagnostics: true,
        isConnected: false,
        error: null,
        summary: usage,
      })),
    ],
    history: [
      ...reads.history.map((history): ReadThreads => {
        const snapshot = unreachable.get(history.environmentId);
        return snapshot === undefined
          ? history
          : { ...history, threads: snapshot.threads, complete: snapshot.complete };
      }),
      ...disconnected.map(({ environmentId, label, threads, complete }): ReadThreads => ({
        environmentId,
        label,
        threads,
        complete,
      })),
    ],
    projects:
      used.length === 0
        ? reads.projects
        : [
            ...reads.projects.filter(({ environmentId }) => !unreachable.has(environmentId)),
            ...used.flatMap(({ projects }) => projects),
          ],
    models: [...[...reads.models.values()].flat(), ...used.flatMap(({ models }) => models ?? [])],
    /** When each machine read from a snapshot last reported, so nothing old passes for live. */
    cachedAt: new Map(used.map(({ environmentId, savedAt }) => [environmentId, savedAt])),
    /** The ones among them that should have answered. The others were disconnected on purpose. */
    unreachable: new Map(
      [...unreachable].map(([environmentId, { savedAt }]) => [environmentId, savedAt]),
    ),
  };
}

/** Why a year has nothing to show: no machine to read it from, none that answered, or no activity. */
export function emptyYear(
  usage: readonly Pick<EnvironmentUsageStatus, "summary">[],
): "disconnected" | "unreachable" | "unused" {
  if (usage.length === 0) return "disconnected";
  return usage.every(({ summary }) => summary === null) ? "unreachable" : "unused";
}

/** What each machine last reported, whichever year that was about. */
export function latestSnapshots(
  saved: ReadonlyMap<number, ReadonlyMap<EnvironmentId, WrappedSnapshot>> | null,
): ReadonlyMap<EnvironmentId, WrappedSnapshot> {
  const latest = new Map<EnvironmentId, WrappedSnapshot>();
  for (const year of saved?.values() ?? []) {
    for (const snapshot of year.values()) {
      const known = latest.get(snapshot.environmentId);
      if (!usable(snapshot.usage) || (known && known.savedAt >= snapshot.savedAt)) continue;
      latest.set(snapshot.environmentId, snapshot);
    }
  }
  return latest;
}

/** Threads change as agents work, so between usage reads a machine is saved this often at most. */
const SAVE_EVERY_MS = 60_000;

interface SettledRead {
  readonly usage: EnvironmentUsageStatus;
  readonly history: EnvironmentWrappedHistory;
  readonly summary: UsageSummary;
}

/** The machines whose year came back whole: a scan still under way would pass for all of it. */
function settledReads(reads: Pick<MachineReads, "usage" | "history">): readonly SettledRead[] {
  const historyOf = new Map(reads.history.map((history) => [history.environmentId, history]));
  return reads.usage.flatMap((usage): SettledRead[] => {
    const history = historyOf.get(usage.environmentId);
    const { summary } = usage;
    return summary !== null &&
      usable(summary) &&
      answered(usage, history) &&
      usage.isConnected &&
      !usage.isPending &&
      !history.isPending &&
      !scanning(summary)
      ? [{ usage, history, summary }]
      : [];
  });
}

/** The machines that finished reading live and have something newer to keep. */
export function snapshotsToSave(
  year: number,
  reads: MachineReads,
  saved: ReadonlyMap<EnvironmentId, WrappedSnapshot>,
  now: Date,
): readonly WrappedSnapshot[] {
  return settledReads(reads).flatMap(({ usage, history, summary }): WrappedSnapshot[] => {
    const { environmentId, label } = usage;
    const last = saved.get(environmentId);
    const models = reads.models.get(environmentId) ?? last?.models;
    if (last !== undefined) {
      if (last.complete && !history.complete) return [];
      const unchanged = last.usage === summary && last.complete === history.complete;
      if (unchanged && now.getTime() - Date.parse(last.savedAt) < SAVE_EVERY_MS) return [];
    }
    return [
      {
        environmentId,
        label,
        year,
        savedAt: now.toISOString(),
        usage: summary,
        threads: history.threads,
        complete: history.complete,
        projects: reads.projects.filter((project) => project.environmentId === environmentId),
        ...(models === undefined ? {} : { models }),
      },
    ];
  });
}

/**
 * The machines with nothing more to say about the year: ones read and saved in full, and ones that
 * never will be, such as a link without access to usage or a machine that can't be reached. A
 * machine in `waiting` may still answer.
 */
export function finishedMachines(
  reads: Pick<MachineReads, "usage" | "history">,
  saved: ReadonlyMap<EnvironmentId, WrappedSnapshot>,
  waiting: (environmentId: EnvironmentId) => boolean,
): readonly EnvironmentId[] {
  const settled = new Map(settledReads(reads).map((read) => [read.usage.environmentId, read]));
  return reads.usage.flatMap(({ environmentId, isConnected, summary }) => {
    const read = settled.get(environmentId);
    const last = saved.get(environmentId);
    const finished =
      read === undefined
        ? !waiting(environmentId) && !(isConnected && scanning(summary))
        : last !== undefined &&
          (last.usage === read.summary || (last.complete && !read.history.complete));
    return finished ? [environmentId] : [];
  });
}

/** Computers the story's threads and links mention that it isn't read from. */
export interface MissingMachines {
  readonly names: readonly string[];
  /** Ones known only by id, which nothing here gives a name. */
  readonly unnamed: number;
}

/**
 * The computers this visitor seems to use but hasn't added: ones T3 Code is linked to, and ones
 * a thread moved to or was sent from.
 */
export function missingMachines(
  known: ReadonlySet<EnvironmentId>,
  links: readonly PeerLinkName[],
  machines: readonly MachineThreads[],
): MissingMachines {
  const labels = new Map<EnvironmentId, string | null>();
  const mention = (environmentId: EnvironmentId | undefined, label: string | null) => {
    if (environmentId === undefined || known.has(environmentId)) return;
    labels.set(environmentId, labels.get(environmentId) ?? (label?.trim() || null));
  };
  for (const { environmentId, label } of links) mention(environmentId, label);
  for (const { threads } of machines) {
    for (const { handoff, delegatedFrom, workflowRun } of threads) {
      // A move that failed, or hasn't happened yet, left no work there.
      if (handoff?.state === "departed") mention(handoff.environmentId, handoff.label);
      // The server stores an absent sender as null, whatever its type says.
      mention(delegatedFrom?.environmentId, null);
      mention(workflowRun?.environmentId, null);
    }
  }
  const named = [...labels.values()].filter((label) => label !== null);
  return { names: [...new Set(named)], unnamed: labels.size - named.length };
}
