import { buildProjectGroups } from "@t3tools/client-runtime/state/project-grouping";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId, OrchestrationV2ThreadShell } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";

import type { WrappedPullRequestInput, WrappedThreadInput } from "./wrappedStats";

/** The parts of a thread shell Wrapped reads. */
export type WrappedThreadShell = Pick<
  OrchestrationV2ThreadShell,
  | "id"
  | "projectId"
  | "lineage"
  | "providerInstanceId"
  | "createdAt"
  | "updatedAt"
  | "creationSource"
  | "historyOrigin"
  | "delegatedFrom"
  | "workflowRun"
  | "handoff"
  | "title"
  | "itemCount"
  | "modelSelection"
  | "pullRequests"
>;

/** Every thread one machine created in the window. */
export interface MachineThreads {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly threads: readonly WrappedThreadShell[];
}

interface Read {
  readonly machine: MachineThreads;
  readonly thread: WrappedThreadShell;
}

const keyOf = (environmentId: string, threadId: string) => `${environmentId}:${threadId}`;

/** The app's default grouping, which puts clones of one repository together on any machine. */
const PROJECT_GROUPING = {
  sidebarProjectGroupingMode: "repository",
  sidebarProjectGroupingOverrides: {},
} as const;

const PULL_REQUEST_RANK = { unknown: 0, open: 1, closed: 2, merged: 3 } as const;

const pullRequestInput = ({
  url,
  snapshot,
}: NonNullable<WrappedThreadShell["pullRequests"]>[number]): WrappedPullRequestInput => ({
  key: url,
  state:
    snapshot?.state === "open" || snapshot?.state === "closed" || snapshot?.state === "merged"
      ? snapshot.state
      : "unknown",
  title: snapshot?.title ?? null,
  additions: snapshot?.additions ?? null,
  deletions: snapshot?.deletions ?? null,
  mergedAt: snapshot?.mergedAt ?? null,
});

const isNewer = (a: WrappedThreadShell, b: WrappedThreadShell) => {
  const delta = DateTime.toEpochMillis(a.updatedAt) - DateTime.toEpochMillis(b.updatedAt);
  return delta !== 0 ? delta > 0 : a.itemCount > b.itemCount;
};

/**
 * Every machine's threads as one list that counts each piece of work once:
 * - A thread or project two machines both hold, as from a copied database, counts once; a thread
 *   as its most recently updated copy.
 * - A thread moved to another machine is the original. The copy there starts with the original's
 *   history, so it adds only what was done after the move (the larger item count) and its PRs.
 * - A task one machine delegated to another is the sending thread's subagent, not a thread.
 * - Clones of one repository are one project, wherever they are, as the app's sidebar groups them,
 *   and so are the threads each machine keeps outside any project.
 */
export function wrappedThreadInputs(
  machines: readonly MachineThreads[],
  projects: readonly EnvironmentProject[],
): WrappedThreadInput[] {
  // A group is told by the project the app picks to stand for it, so its key still finds that
  // project's icon, and its name reads the same however many machines hold a clone.
  const projectOf = new Map<string, { readonly key: string; readonly title: string }>();
  const groups = buildProjectGroups({
    projects,
    settings: PROJECT_GROUPING,
    groupScratchProjects: true,
  });
  for (const { representative, memberProjectRefs } of groups) {
    const project = {
      key: keyOf(representative.environmentId, representative.id),
      title: representative.title,
    };
    for (const { environmentId, projectId } of memberProjectRefs) {
      projectOf.set(keyOf(environmentId, projectId), project);
    }
  }
  // Project ids are random, so two machines holding one came from a copied database.
  const firstHolder = new Map<string, string>();
  for (const { environmentId, id } of projects) {
    if (!firstHolder.has(id)) firstHolder.set(id, keyOf(environmentId, id));
  }
  const projectOfThread = (environmentId: string, projectId: string) =>
    projectOf.get(firstHolder.get(projectId) ?? keyOf(environmentId, projectId));

  const reads = new Map<string, Read>();
  const keysById = new Map<string, string[]>();
  for (const machine of machines) {
    for (const thread of machine.threads) {
      const key = keyOf(machine.environmentId, thread.id);
      reads.set(key, { machine, thread });
      keysById.set(thread.id, [...(keysById.get(thread.id) ?? []), key]);
    }
  }

  // A read that repeats another points at the one that counts for both; only those are linked.
  const countedAs = new Map<string, string>();
  const counted = (key: string) => {
    let current = key;
    for (let next = countedAs.get(current); next !== undefined; next = countedAs.get(current)) {
      current = next;
    }
    return current;
  };
  for (const keys of keysById.values()) {
    const newest = keys.reduce((best, key) =>
      isNewer(reads.get(key)!.thread, reads.get(best)!.thread) ? key : best,
    );
    for (const key of keys) if (key !== newest) countedAs.set(key, newest);
  }
  for (const [key, { thread }] of reads) {
    if (thread.handoff?.state !== "departed") continue;
    const copy = keyOf(thread.handoff.environmentId, thread.handoff.threadId);
    if (!reads.has(copy)) continue;
    const original = counted(key);
    const moved = counted(copy);
    if (moved !== original) countedAs.set(moved, original);
  }

  const copiesOf = new Map<string, Read[]>();
  for (const [key, read] of reads) {
    const into = counted(key);
    copiesOf.set(into, [...(copiesOf.get(into) ?? []), read]);
  }

  return [...copiesOf].map(([key, copies]): WrappedThreadInput => {
    const { machine, thread } = reads.get(key)!;
    const environmentId = machine.environmentId;
    const inMachine = (threadId: string) => counted(keyOf(environmentId, threadId));
    const sender =
      thread.delegatedFrom === undefined
        ? null
        : counted(keyOf(thread.delegatedFrom.environmentId, thread.delegatedFrom.threadId));
    const senderRead = sender === null ? undefined : reads.get(sender);
    const pullRequests = new Map<string, WrappedPullRequestInput>();
    for (const copy of copies) {
      for (const link of copy.thread.pullRequests ?? []) {
        if (link.source === "stack-dismissed") continue;
        const next = pullRequestInput(link);
        const known = pullRequests.get(next.key);
        if (!known || PULL_REQUEST_RANK[next.state] > PULL_REQUEST_RANK[known.state]) {
          pullRequests.set(next.key, next);
        }
      }
    }
    // Every leg, from the copy that made it; copies from one database share a handoff id.
    const moves = new Map<string, { from: string; to: string }>();
    for (const copy of copies) {
      const handoff = copy.thread.handoff;
      if (handoff?.state !== "departed") continue;
      moves.set(handoff.handoffId, { from: copy.machine.environmentId, to: handoff.environmentId });
    }
    const project = projectOfThread(environmentId, thread.projectId);
    return {
      id: key,
      rootId:
        sender === null
          ? inMachine(thread.lineage.rootThreadId)
          : senderRead === undefined
            ? sender
            : counted(
                keyOf(senderRead.machine.environmentId, senderRead.thread.lineage.rootThreadId),
              ),
      parentId:
        sender ?? (thread.lineage.parentThreadId ? inMachine(thread.lineage.parentThreadId) : null),
      agent: thread.providerInstanceId,
      createdAt: DateTime.formatIso(thread.createdAt),
      updatedAt: DateTime.formatIso(
        copies.reduce(
          (latest, copy) => (isNewer(copy.thread, latest) ? copy.thread : latest),
          thread,
        ).updatedAt,
      ),
      projectKey: project?.key ?? keyOf(environmentId, thread.projectId),
      projectTitle: project?.title ?? thread.projectId,
      machineKey: environmentId,
      machineTitle: machine.label,
      fromPhone: thread.creationSource === "mobile",
      imported: thread.historyOrigin === "v1_import",
      sentFrom:
        thread.delegatedFrom?.environmentId ??
        (thread.workflowRun !== undefined && thread.workflowRun.environmentId !== environmentId
          ? thread.workflowRun.environmentId
          : null),
      moves: [...moves.values()],
      title: thread.title,
      items: Math.max(...copies.map((copy) => copy.thread.itemCount)),
      model: thread.modelSelection.model,
      kind:
        sender !== null || thread.lineage.relationshipToParent === "subagent"
          ? "subagent"
          : thread.lineage.sideChat || thread.lineage.workflowStep
            ? "internal"
            : thread.lineage.relationshipToParent === "fork"
              ? "fork"
              : "thread",
      pullRequests: [...pullRequests.values()],
    };
  });
}
