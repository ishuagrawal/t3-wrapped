import { EnvironmentRegistry } from "@t3tools/client-runtime/connection";
import {
  createAtomCommandScheduler,
  createRuntimeCommand,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as SubscriptionRef from "effect/SubscriptionRef";

import { EphemeralProofKey } from "../cloud/dpop";
import { connectionAtomRuntime } from "./runtime";

/**
 * Ends this page's access to computers, or to every one: closes their sockets, forgets their
 * credentials, and with the last of them discards the key those credentials need.
 */
export const disconnect = Effect.fn("Disconnect.disconnect")(function* (
  environmentIds: readonly EnvironmentId[] | "all",
) {
  const registry = yield* EnvironmentRegistry.EnvironmentRegistry;
  const proofKey = yield* EphemeralProofKey;
  const connected = SubscriptionRef.get(registry.entries);
  yield* Effect.forEach(
    environmentIds === "all" ? [...(yield* connected).keys()] : environmentIds,
    // T3 Code gives a client no way to revoke its own session yet. Once it does, ask for that here,
    // before the removal, while there is still a credential to ask with.
    (environmentId) => registry.remove(environmentId).pipe(Effect.ignore),
    { concurrency: "unbounded", discard: true },
  );
  if ((yield* connected).size === 0) yield* proofKey.discard;
});

export const disconnectEnvironments = createRuntimeCommand(connectionAtomRuntime, {
  label: "web:connection:disconnect",
  scheduler: createAtomCommandScheduler(),
  concurrency: { mode: "serial", key: () => "disconnect" },
  execute: disconnect,
});
