import {
  type EnvironmentId,
  type ServerConfig,
  type ServerConfigStreamEvent,
  type UsageSummary,
  resolveProviderInstanceEnabled,
  WS_METHODS,
} from "@t3tools/contracts";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";

import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";
import * as Result from "effect/Result";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { AsyncResult, Atom } from "effect/reactivity";

import * as EnvironmentRegistry from "../connection/registry.ts";
import * as EnvironmentSupervisor from "../connection/supervisor.ts";
import { safeErrorLogAttributes } from "../errors/safeLog.ts";
import * as Persistence from "../platform/persistence.ts";
import { request, subscribe } from "../rpc/client.ts";
import { runCachePersistence } from "./cachePersistence.ts";
import { createEnvironmentRpcQueryAtomFamily, followStreamInEnvironment } from "./runtime.ts";
import {
  applyServerConfigProjection,
  type ServerConfigProjection,
  withoutEnvironmentThemes,
} from "./serverConfigProjection.ts";

const cachedConfigSnapshotEvent = (config: ServerConfig): ServerConfigStreamEvent => ({
  version: 1,
  type: "snapshot",
  config,
});

// Configs are JSON-shaped. Missing and undefined object fields persist identically.
// `ignoreCheckStamps` treats `checkedAt` fields as equal.
function sameCacheValue(previous: unknown, next: unknown, ignoreCheckStamps = false): boolean {
  if (previous === next) return true;
  if (
    previous === null ||
    next === null ||
    typeof previous !== "object" ||
    typeof next !== "object"
  ) {
    return false;
  }
  if (Array.isArray(previous) || Array.isArray(next)) {
    if (!Array.isArray(previous) || !Array.isArray(next) || previous.length !== next.length) {
      return false;
    }
    for (let index = 0; index < previous.length; index += 1) {
      if (!sameCacheValue(previous[index], next[index], ignoreCheckStamps)) return false;
    }
    return true;
  }
  if (
    Object.getPrototypeOf(previous) !== Object.prototype ||
    Object.getPrototypeOf(next) !== Object.prototype
  ) {
    return false;
  }
  const before = previous as Record<string, unknown>;
  const after = next as Record<string, unknown>;
  return (
    Object.keys(before).every(
      (key) =>
        (ignoreCheckStamps && key === "checkedAt") ||
        sameCacheValue(
          before[key],
          Object.hasOwn(after, key) ? after[key] : undefined,
          ignoreCheckStamps,
        ),
    ) && Object.keys(after).every((key) => Object.hasOwn(before, key) || after[key] === undefined)
  );
}

const CHECK_STAMP_SAVE_INTERVAL_MS = 5 * 60_000;

export const makeEnvironmentServerConfigState = Effect.fn("EnvironmentServerConfigState.make")(
  function* () {
    const supervisor = yield* EnvironmentSupervisor.EnvironmentSupervisor;
    const cache = yield* Persistence.EnvironmentCacheStore;
    const environmentId = supervisor.target.environmentId;
    const cachedConfig = yield* cache.loadServerConfig(environmentId).pipe(
      Effect.catch((error) =>
        Effect.logWarning("Could not load cached server configuration.").pipe(
          Effect.annotateLogs({
            environmentId,
            ...safeErrorLogAttributes(error),
          }),
          Effect.as(Option.none<ServerConfig>()),
        ),
      ),
    );
    const state = yield* SubscriptionRef.make<Option.Option<ServerConfigProjection>>(
      Option.map(cachedConfig, (cached) => ({
        config: withoutEnvironmentThemes(cached),
        latestEvent: cachedConfigSnapshotEvent(withoutEnvironmentThemes(cached)),
        source: "cache" as const,
      })),
    );
    const persistence = yield* Queue.sliding<ServerConfig>(1);
    const pendingPersistence = yield* Ref.make<Option.Option<ServerConfig>>(Option.none());
    let lastPersisted = Option.getOrUndefined(cachedConfig);
    let lastPersistedAt = 0;

    const persist = Effect.fn("EnvironmentServerConfigState.persist")(function* (
      config: ServerConfig,
    ) {
      // A cached stall would read as a fresh freeze on the next launch, and
      // serverTime changes every connect, which would rewrite the cache each time.
      // Pressure is live-only.
      const {
        environmentThemes: _themes,
        usageLimitSources: _sources,
        lastEventLoopStall: _stall,
        hostPressure: _pressure,
        serverTime: _serverTime,
        ...cacheable
      } = config;
      if (lastPersisted !== undefined && sameCacheValue(lastPersisted, cacheable)) {
        return true;
      }
      // Hosts re-stamp every provider's `checkedAt` each status check, every few seconds across
      // several hosts, and each save re-encodes the whole config with its model lists.
      const now = yield* Clock.currentTimeMillis;
      if (
        lastPersisted !== undefined &&
        now - lastPersistedAt < CHECK_STAMP_SAVE_INTERVAL_MS &&
        sameCacheValue(lastPersisted, cacheable, true)
      ) {
        return true;
      }
      const saved = yield* cache.saveServerConfig(environmentId, cacheable).pipe(
        Effect.as(true),
        Effect.catch((error) =>
          Effect.logWarning("Could not persist cached server configuration.").pipe(
            Effect.annotateLogs({
              environmentId,
              ...safeErrorLogAttributes(error),
            }),
            Effect.as(false),
          ),
        ),
      );
      if (saved) {
        lastPersisted = cacheable;
        lastPersistedAt = now;
      }
      return saved;
    });

    const persistPending = Effect.fn("EnvironmentServerConfigState.persistPending")(function* (
      config: ServerConfig,
    ) {
      if (!(yield* persist(config))) {
        return;
      }
      yield* Ref.update(pendingPersistence, (pending) =>
        Option.isSome(pending) && pending.value === config ? Option.none() : pending,
      );
    });

    yield* Effect.addFinalizer(() =>
      Ref.get(pendingPersistence).pipe(
        Effect.flatMap(
          Option.match({
            onNone: () => Effect.void,
            onSome: (config) => persist(config).pipe(Effect.asVoid),
          }),
        ),
      ),
    );

    yield* runCachePersistence(persistence, persistPending).pipe(Effect.forkScoped);

    type Update = (
      current: Option.Option<ServerConfigProjection>,
    ) => Option.Option<ServerConfigProjection>;
    const configUpdates = subscribe(WS_METHODS.subscribeServerConfig, {}).pipe(
      Stream.map(
        (event): Update =>
          (current) =>
            applyServerConfigProjection(current, event),
      ),
    );

    yield* configUpdates.pipe(
      Stream.runForEach((update) =>
        Effect.gen(function* () {
          const current = yield* SubscriptionRef.get(state);
          const next = update(current);
          if (Option.isNone(next) || next.value === Option.getOrUndefined(current)) {
            return;
          }
          yield* Ref.set(pendingPersistence, Option.some(next.value.config));
          yield* SubscriptionRef.set(state, next);
          yield* Queue.offer(persistence, next.value.config);
        }),
      ),
      Effect.forkScoped,
    );

    return state;
  },
);

function serverConfigStateChanges(environmentId: EnvironmentId) {
  return followStreamInEnvironment(
    environmentId,
    Stream.unwrap(
      makeEnvironmentServerConfigState().pipe(
        Effect.map((state) =>
          SubscriptionRef.changes(state).pipe(
            Stream.filterMap((projection) =>
              Option.match(projection, {
                onNone: () => Result.failVoid,
                onSome: (value) => Result.succeed(value),
              }),
            ),
          ),
        ),
      ),
    ),
  );
}

export function resolveServerConfigValue(
  projection: ServerConfigProjection | null,
  initialConfig: ServerConfig | null,
): ServerConfig | null {
  if (
    projection?.source === "live" &&
    (initialConfig === null ||
      projection.config.environment.serverVersion === initialConfig.environment.serverVersion)
  ) {
    return projection.config;
  }
  return initialConfig ?? projection?.config ?? null;
}

/** What Wrapped reads from each computer's server: its config and its usage. */
export function createServerEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<
    EnvironmentRegistry.EnvironmentRegistry | Persistence.EnvironmentCacheStore | R,
    E
  >,
  options: {
    readonly initialConfigValueAtom: (
      environmentId: EnvironmentId,
    ) => Atom.Atom<ServerConfig | null>;
  },
) {
  const configProjection = Atom.family((environmentId: EnvironmentId) =>
    runtime
      .atom(serverConfigStateChanges(environmentId))
      .pipe(
        Atom.setIdleTTL(5 * 60_000),
        Atom.withLabel(`environment-data:server:config-projection:${environmentId}`),
      ),
  );
  const configValueAtom = Atom.family((environmentId: EnvironmentId) =>
    Atom.make((get): ServerConfig | null =>
      resolveServerConfigValue(
        AsyncResult.getOrElse(get(configProjection(environmentId)), () => null),
        get(options.initialConfigValueAtom(environmentId)),
      ),
    ).pipe(Atom.withLabel(`environment-data:server:config:${environmentId}`)),
  );
  const settingsValueAtom = Atom.family((environmentId: EnvironmentId) =>
    Atom.make((get) => get(configValueAtom(environmentId))?.settings ?? null).pipe(
      Atom.withLabel(`environment-data:server:settings:${environmentId}`),
    ),
  );
  const usagePricesAtom = Atom.family((environmentId: EnvironmentId) =>
    Atom.make((get) => {
      const overrides = get(settingsValueAtom(environmentId))?.usagePriceOverrides ?? {};
      // Only changed prices should trigger another transcript scan. Settings
      // snapshots can recreate the same mapping in a different property order.
      return JSON.stringify(
        Object.keys(overrides)
          .sort()
          .map((model) => {
            const price = overrides[model]!;
            return [
              model,
              price.inputCostPerMillionTokens,
              price.outputCostPerMillionTokens,
              price.cacheReadCostPerMillionTokens,
              price.cacheWriteCostPerMillionTokens,
            ];
          }),
      );
    }).pipe(Atom.withLabel(`environment-data:server:usage-prices:${environmentId}`)),
  );
  const usageScanSettingsAtom = Atom.family((environmentId: EnvironmentId) =>
    Atom.make((get) => {
      const settings = get(settingsValueAtom(environmentId));
      const aliases = settings?.usageModelAliases ?? {};
      const instances = settings?.providerInstances ?? {};
      return JSON.stringify([
        get(usagePricesAtom(environmentId)),
        Object.keys(aliases)
          .sort()
          .map((model) => [model, aliases[model]]),
        // The server scans only enabled instances whose usage access is allowed.
        Object.entries(instances)
          .map(([id, instance]) => [
            id,
            resolveProviderInstanceEnabled(instance),
            instance.usageAccess,
          ])
          .sort(([a], [b]) => String(a).localeCompare(String(b))),
      ]);
    }).pipe(Atom.withLabel(`environment-data:server:usage-scan-settings:${environmentId}`)),
  );
  // Settings snapshots rebuild the filter object; only a changed filter should touch the Usage tab.
  const usageModelFilterAtom = Atom.family((environmentId: EnvironmentId) =>
    Atom.make((get) => get(settingsValueAtom(environmentId))?.usageModelFilter).pipe(
      Atom.withEquality((a, b) => JSON.stringify(a) === JSON.stringify(b)),
      Atom.withLabel(`environment-data:server:usage-model-filter:${environmentId}`),
    ),
  );
  return {
    configValueAtom,
    usageModelFilterAtom,
    // A cold transcript scan is measured in seconds, so keep the result around
    // long enough that switching windows or re-rendering does not rescan. With
    // nothing to show yet, the server's last scan answers first, then a plain
    // read, then a read that waits for slow sources.
    usageSummary: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:server:usage-summary",
      tag: WS_METHODS.serverGetUsageSummary,
      staleTimeMs: 60_000,
      refreshTrigger: ({ environmentId }) => usageScanSettingsAtom(environmentId),
      execute: (input, emit, previous) => {
        const settled = (summary: UsageSummary) =>
          !summary.sources.some((source) => source.refreshing === true);
        const read = request(WS_METHODS.serverGetUsageSummary, input).pipe(
          Effect.filterOrElse(settled, (summary) =>
            emit(summary).pipe(
              Effect.andThen(
                request(WS_METHODS.serverGetUsageSummary, { ...input, awaitRefresh: true }),
              ),
              Effect.catch((error) =>
                Effect.logWarning("Could not refresh slow usage sources.").pipe(
                  Effect.annotateLogs({ ...safeErrorLogAttributes(error) }),
                  Effect.as(summary),
                ),
              ),
            ),
          ),
        );
        if (Option.isSome(previous)) return read;
        return request(WS_METHODS.serverGetUsageSummary, { ...input, provisional: true }).pipe(
          Effect.matchEffect({
            // The saved answer only speeds things up; without it the plain read still answers.
            onFailure: () => read,
            onSuccess: (saved) =>
              settled(saved) ? Effect.succeed(saved) : emit(saved).pipe(Effect.andThen(read)),
          }),
        );
      },
    }),
  };
}
