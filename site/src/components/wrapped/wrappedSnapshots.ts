import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import {
  USAGE_CONTRACT_VERSION,
  type EnvironmentId,
  type PeerLinkName,
  type UsageSummary,
} from "@t3tools/contracts";
import { isCompatibleUsageContractVersion } from "@t3tools/shared/usageMerge";

import type { EnvironmentUsageStatus } from "../../state/usage";
import type { EnvironmentWrappedHistory } from "../../state/wrappedHistory";
import type { MachineThreads, WrappedThreadShell } from "./wrappedThreads";

/** What one machine last told Wrapped about a year, kept for when it can't be reached. */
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
}

/** Every machine's answers about one year, as the connections gave them. */
export interface MachineReads {
  readonly usage: readonly EnvironmentUsageStatus[];
  readonly history: readonly EnvironmentWrappedHistory[];
  readonly projects: readonly EnvironmentProject[];
}

/** The threads of one machine, and whether they are all of them. */
export type ReadThreads = MachineThreads & { readonly complete: boolean };

const usable = ({ contractVersion }: UsageSummary) =>
  isCompatibleUsageContractVersion(contractVersion, USAGE_CONTRACT_VERSION);

/** Both reads came back from the machine itself this session. */
const answered = (
  usage: EnvironmentUsageStatus,
  history: EnvironmentWrappedHistory | undefined,
): history is EnvironmentWrappedHistory =>
  usage.summary !== null && usage.error === null && history?.loaded === true;

/**
 * The year's reads, with a machine that can't answer read from what it last reported instead.
 * `cachedAt` dates those, so nothing old passes for live. A machine in `waiting` may still answer.
 */
export function withSnapshots(
  reads: MachineReads,
  snapshots: ReadonlyMap<EnvironmentId, WrappedSnapshot>,
  waiting: (environmentId: EnvironmentId) => boolean,
) {
  const historyOf = new Map(reads.history.map((history) => [history.environmentId, history]));
  const used = new Map<EnvironmentId, WrappedSnapshot>();
  for (const usage of reads.usage) {
    const { environmentId } = usage;
    const snapshot = snapshots.get(environmentId);
    if (snapshot === undefined || !usable(snapshot.usage)) continue;
    if (answered(usage, historyOf.get(environmentId)) || waiting(environmentId)) continue;
    used.set(environmentId, snapshot);
  }
  return {
    usage: reads.usage.map((usage): EnvironmentUsageStatus => {
      const snapshot = used.get(usage.environmentId);
      return snapshot === undefined
        ? usage
        : { ...usage, isPending: false, error: null, accessRequests: [], summary: snapshot.usage };
    }),
    history: reads.history.map((history): ReadThreads => {
      const snapshot = used.get(history.environmentId);
      return snapshot === undefined
        ? history
        : { ...history, threads: snapshot.threads, complete: snapshot.complete };
    }),
    projects:
      used.size === 0
        ? reads.projects
        : [
            ...reads.projects.filter(({ environmentId }) => !used.has(environmentId)),
            ...[...used.values()].flatMap(({ projects }) => projects),
          ],
    cachedAt: new Map([...used].map(([environmentId, { savedAt }]) => [environmentId, savedAt])),
  };
}

/** Threads change as agents work, so between usage reads a machine is saved this often at most. */
const SAVE_EVERY_MS = 60_000;

/** The machines that finished reading live and have something newer to keep. */
export function snapshotsToSave(
  year: number,
  reads: MachineReads,
  saved: ReadonlyMap<EnvironmentId, WrappedSnapshot>,
  now: Date,
): readonly WrappedSnapshot[] {
  const historyOf = new Map(reads.history.map((history) => [history.environmentId, history]));
  return reads.usage.flatMap((usage): WrappedSnapshot[] => {
    const { environmentId, label, summary } = usage;
    const history = historyOf.get(environmentId);
    if (summary === null || !usable(summary) || !answered(usage, history)) return [];
    // A scan still under way would be kept as if it were the machine's whole year.
    const settled =
      usage.isConnected &&
      !usage.isPending &&
      !history.isPending &&
      !summary.sources.some(({ refreshing }) => refreshing === true);
    if (!settled) return [];
    const last = saved.get(environmentId);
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
      },
    ];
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
