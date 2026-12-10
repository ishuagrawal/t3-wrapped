import { useAtomValue } from "@effect/atom-react";
import { request } from "@t3tools/client-runtime/rpc";
import {
  createEnvironmentQueryAtomFamily,
  selectEnvironmentQueryData,
} from "@t3tools/client-runtime/state/runtime";
import {
  ORCHESTRATION_V2_WS_METHODS,
  type EnvironmentId,
  type OrchestrationV2ThreadShell,
  type ThreadId,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";

import { connectionAtomRuntime } from "../../t3code/connection/runtime";
import { appAtomRegistry } from "../../t3code/rpc/atomRegistry";
import { environmentPresentations } from "../../t3code/state/presentation";
import { serverEnvironment } from "../../t3code/state/server";
import { environmentShell } from "../../t3code/state/shell";
import { familiesToRead } from "./history.logic";

const OLDER_SETTLED_PAGE = 50;
const FAMILY_READS_AT_ONCE = 4;

export interface EnvironmentWrappedHistory {
  readonly environmentId: EnvironmentId;
  /** The machine's name, as the app shows it. */
  readonly label: string;
  /** Every thread this environment created in the window that the existing reads could find. */
  readonly threads: readonly OrchestrationV2ThreadShell[];
  readonly isPending: boolean;
  /** The machine has answered this session, so `threads` is what it holds now. */
  readonly loaded: boolean;
  /** False when a read failed, so some threads may be missing. */
  readonly complete: boolean;
}

interface WindowInput {
  readonly createdFrom: string;
  readonly createdBefore: string;
}

const createdIn = (thread: OrchestrationV2ThreadShell, fromMs: number, beforeMs: number) => {
  const at = DateTime.toEpochMillis(thread.createdAt);
  return at >= fromMs && at < beforeMs;
};

/**
 * The rows a live shell leaves out: archived threads, older settled threads below the shell's
 * cut, and idle subagents, which only their family read returns.
 */
const leftOutRowsRead = createEnvironmentQueryAtomFamily(connectionAtomRuntime, {
  label: "environment-data:wrapped:left-out-rows",
  staleTimeMs: Number.POSITIVE_INFINITY,
  idleTtlMs: 5 * 60_000,
  execute: Effect.fn("WrappedHistory.readLeftOutRows")(function* (
    input: WindowInput & {
      readonly environmentId: EnvironmentId;
      // Keys the read to one authoritative shell, whose rows it reads below.
      readonly generation: number;
      readonly families: boolean;
    },
  ) {
    const fromMs = Date.parse(input.createdFrom);
    const beforeMs = Date.parse(input.createdBefore);
    const state = AsyncResult.getOrElse(
      (yield* AtomRegistry.AtomRegistry).get(environmentShell.stateAtom(input.environmentId)),
      () => null,
    );
    const snapshot = state === null ? null : Option.getOrNull(state.snapshot);
    let complete = true;
    const rows: OrchestrationV2ThreadShell[] = [];

    const archived = yield* request(ORCHESTRATION_V2_WS_METHODS.getArchivedShellSnapshot, {}).pipe(
      Effect.map(({ threads }) => threads),
      Effect.orElseSucceed(() => {
        complete = false;
        return [];
      }),
    );
    rows.push(...archived);

    const cut = snapshot?.olderSettled;
    if (cut !== undefined) {
      let before: { settledAt: string; threadId?: ThreadId } = { settledAt: cut.before };
      while (true) {
        const page = yield* request(ORCHESTRATION_V2_WS_METHODS.getOlderSettledThreads, {
          before,
          limit: OLDER_SETTLED_PAGE,
        }).pipe(Effect.orElseSucceed(() => null));
        if (page === null) {
          complete = false;
          break;
        }
        rows.push(...page.threads);
        const last = page.threads.at(-1);
        // A thread settles after it is created, so one that settled before the window began
        // and everything older than it were created before the window too.
        if (
          page.threads.length < OLDER_SETTLED_PAGE ||
          last?.settledAt == null ||
          DateTime.toEpochMillis(last.settledAt) < fromMs
        ) {
          break;
        }
        before = { settledAt: DateTime.formatIso(last.settledAt), threadId: last.id };
      }
    }

    if (input.families) {
      const families = yield* Effect.forEach(
        familiesToRead([...(snapshot?.threads ?? []), ...rows], fromMs, beforeMs),
        (threadId) =>
          request(ORCHESTRATION_V2_WS_METHODS.getThreadFamily, { threadId }).pipe(
            Effect.map(({ threads }) => threads),
            Effect.orElseSucceed(() => null),
          ),
        { concurrency: FAMILY_READS_AT_ONCE },
      );
      for (const family of families) {
        if (family === null) complete = false;
        else rows.push(...family);
      }
    }

    return { rows: rows.filter((thread) => createdIn(thread, fromMs, beforeMs)), complete };
  }),
});

const wrappedHistoryAtom = Atom.family((windowKey: string) =>
  Atom.make((get): readonly EnvironmentWrappedHistory[] => {
    const input = JSON.parse(windowKey) as WindowInput;
    const fromMs = Date.parse(input.createdFrom);
    const beforeMs = Date.parse(input.createdBefore);
    return [...get(environmentPresentations.presentationsAtom)].map(
      ([environmentId, presentation]) => {
        const label = presentation.entry.target.label;
        const state = AsyncResult.getOrElse(
          get(environmentShell.stateAtom(environmentId)),
          () => null,
        );
        const snapshot = state === null ? null : Option.getOrNull(state.snapshot);
        const config = get(serverEnvironment.configValueAtom(environmentId));
        // Generation 0 is a cached shell from before this session's first authoritative snapshot.
        if (state === null || snapshot === null || state.generation === 0 || config === null) {
          return {
            environmentId,
            label,
            threads: [],
            isPending: state?.status === "synchronizing",
            loaded: false,
            complete: false,
          };
        }
        const result = get(
          leftOutRowsRead({
            environmentId,
            input: {
              ...input,
              environmentId,
              generation: state.generation,
              families: config.shellThreadFamilies === true,
            },
          }),
        );
        const leftOut = selectEnvironmentQueryData(result);
        // Live shell rows win: shell deltas keep them newer than any read.
        const byId = new Map<ThreadId, OrchestrationV2ThreadShell>();
        for (const thread of leftOut?.rows ?? []) byId.set(thread.id, thread);
        for (const thread of snapshot.threads) {
          if (createdIn(thread, fromMs, beforeMs)) byId.set(thread.id, thread);
        }
        return {
          environmentId,
          label,
          threads: [...byId.values()],
          isPending: leftOut === null && !AsyncResult.isFailure(result),
          loaded: leftOut !== null,
          complete: leftOut?.complete === true,
        };
      },
    );
  }).pipe(Atom.withLabel(`web-wrapped-history:${windowKey}`)),
);

/** Every thread each environment created in the window, from the reads the app already has. */
export function useWrappedHistory(createdFrom: string, createdBefore: string) {
  return useAtomValue(wrappedHistoryAtom(JSON.stringify({ createdFrom, createdBefore })));
}

/** Starts loading a window's threads ahead of a view that will read them; returns the release. */
export function prefetchWrappedHistory(createdFrom: string, createdBefore: string) {
  return appAtomRegistry.mount(wrappedHistoryAtom(JSON.stringify({ createdFrom, createdBefore })));
}
