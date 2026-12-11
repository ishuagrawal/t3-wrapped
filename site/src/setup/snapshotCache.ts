import {
  EnvironmentId,
  OrchestrationProjectShell,
  OrchestrationV2ThreadShell,
  UsageSummary,
} from "@t3tools/contracts";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { useSyncExternalStore } from "react";

import type { WrappedSnapshot } from "../story/stats/snapshots";

/**
 * What each computer last reported, kept in this browser so the story still has it once that
 * computer is disconnected or asleep. Reports only: nothing here can reach a computer.
 */
export const DATABASE_NAME = "t3wrapped:snapshot-cache";
const DATABASE_VERSION = 1;
const STORE_NAME = "snapshots";

const thread = OrchestrationV2ThreadShell.fields;
/** Only the parts of a thread Wrapped reads (see WrappedThreadShell) are kept. */
const StoredThread = Schema.Struct({
  id: thread.id,
  projectId: thread.projectId,
  lineage: thread.lineage,
  providerInstanceId: thread.providerInstanceId,
  createdAt: thread.createdAt,
  updatedAt: thread.updatedAt,
  creationSource: thread.creationSource,
  historyOrigin: thread.historyOrigin,
  delegatedFrom: thread.delegatedFrom,
  workflowRun: thread.workflowRun,
  handoff: thread.handoff,
  title: thread.title,
  itemCount: thread.itemCount,
  modelSelection: thread.modelSelection,
  pullRequests: thread.pullRequests,
});
const StoredSnapshot = Schema.Struct({
  environmentId: EnvironmentId,
  label: Schema.String,
  year: Schema.Int,
  savedAt: Schema.String,
  usage: UsageSummary,
  threads: Schema.Array(StoredThread),
  complete: Schema.Boolean,
  projects: Schema.Array(
    Schema.Struct({
      ...OrchestrationProjectShell.fields,
      environmentId: EnvironmentId,
      isScratch: Schema.optionalKey(Schema.Literal(true)),
    }),
  ),
  models: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        instanceId: Schema.String,
        driver: Schema.String,
        models: Schema.Array(
          Schema.Struct({
            slug: Schema.String,
            name: Schema.String,
            aliases: Schema.optionalKey(Schema.Array(Schema.String)),
          }),
        ),
        settings: Schema.Array(Schema.String),
      }),
    ),
  ),
});
const StoredSnapshotJson = Schema.fromJsonString(Schema.toCodecJson(StoredSnapshot));
const encodeSnapshot = Schema.encodeSync(StoredSnapshotJson);
/** A row an older or newer page wrote that this one can't read counts as none. */
const decodeSnapshot = Schema.decodeUnknownOption(StoredSnapshotJson);

/** Where snapshots are kept, one row per computer and year. */
export interface SnapshotStore {
  readonly readAll: () => Promise<readonly unknown[]>;
  readonly put: (environmentId: EnvironmentId, year: number, row: string) => Promise<void>;
  /** Removes every year of a computer. */
  readonly remove: (environmentId: EnvironmentId) => Promise<void>;
}

const opened = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.addEventListener("upgradeneeded", () => request.result.createObjectStore(STORE_NAME));
    request.addEventListener("success", () => resolve(request.result));
    request.addEventListener("error", () => reject(request.error));
    request.addEventListener("blocked", () => reject(new Error("The database is blocked.")));
  });

/** Runs one request in its own transaction, resolving once it is saved. */
async function transact<A>(
  mode: IDBTransactionMode,
  use: (store: IDBObjectStore) => IDBRequest<A>,
): Promise<A> {
  const database = await opened();
  try {
    return await new Promise<A>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, mode);
      const request = use(transaction.objectStore(STORE_NAME));
      transaction.addEventListener("complete", () => resolve(request.result));
      // Every failure aborts, and one at commit time fires abort alone.
      transaction.addEventListener("abort", () => reject(transaction.error));
    });
  } finally {
    database.close();
  }
}

export const indexedDbSnapshotStore: SnapshotStore = {
  readAll: () => transact("readonly", (store) => store.getAll()),
  put: async (environmentId, year, row) => {
    await transact("readwrite", (store) => store.put(row, [environmentId, year]));
  },
  remove: (environmentId) =>
    transact("readwrite", (store) =>
      store.delete(IDBKeyRange.bound([environmentId, -Infinity], [environmentId, Infinity])),
    ),
};

/** Snapshots by year, then computer. */
type Saved = ReadonlyMap<number, ReadonlyMap<EnvironmentId, WrappedSnapshot>>;

/**
 * The snapshots in memory, mirrored to a store. The browser may refuse storage altogether (some
 * private windows do), and then they last only as long as the page, so nothing here ever rejects.
 */
export function createSnapshotCache(store: SnapshotStore = indexedDbSnapshotStore) {
  /** Null until the store has been read. */
  let saved: Saved | null = null;
  let loading: Promise<void> | null = null;
  // One at a time, so forgetting a computer can't be overtaken by a save already under way.
  let writing: Promise<void> = Promise.resolve();
  const listeners = new Set<() => void>();

  const set = (next: Saved) => {
    saved = next;
    for (const listener of listeners) listener();
  };
  const write = (operation: () => Promise<void>) => {
    writing = writing.then(operation).catch((cause: unknown) => {
      console.warn("Couldn't save to this browser.", cause);
    });
    return writing;
  };
  const withSnapshot = (current: Saved, snapshot: WrappedSnapshot): Saved =>
    new Map(current).set(
      snapshot.year,
      new Map(current.get(snapshot.year)).set(snapshot.environmentId, snapshot),
    );

  return {
    getSnapshot: () => saved,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    load: () =>
      (loading ??= Promise.resolve()
        .then(store.readAll)
        .catch((cause: unknown) => {
          console.warn("Couldn't read what this browser saved.", cause);
          return [];
        })
        .then((rows) => {
          const read = rows.flatMap((row) => Option.toArray(decodeSnapshot(row)));
          // Anything saved while this was reading is newer than what it read.
          const newer = [...(saved?.values() ?? [])].flatMap((year) => [...year.values()]);
          set([...read, ...newer].reduce(withSnapshot, new Map()));
        })),
    save: (snapshot: WrappedSnapshot) => {
      set(withSnapshot(saved ?? new Map(), snapshot));
      return write(() =>
        store.put(snapshot.environmentId, snapshot.year, encodeSnapshot(snapshot)),
      );
    },
    /** Drops everything a computer reported. */
    forget: (environmentId: EnvironmentId) => {
      set(
        new Map(
          [...(saved ?? [])].map(([year, machines]) => [
            year,
            new Map([...machines].filter(([id]) => id !== environmentId)),
          ]),
        ),
      );
      return write(() => store.remove(environmentId));
    },
  };
}

export type SnapshotCache = ReturnType<typeof createSnapshotCache>;

/** The cache's snapshots, or null until `load` has read this browser's copy. */
export function useSnapshots(cache: SnapshotCache): Saved | null {
  return useSyncExternalStore(cache.subscribe, cache.getSnapshot);
}
