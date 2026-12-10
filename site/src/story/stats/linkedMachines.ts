import { useAtomValue } from "@effect/atom-react";
import { request } from "@t3tools/client-runtime/rpc";
import {
  createEnvironmentQueryAtomFamily,
  selectEnvironmentQueryData,
} from "@t3tools/client-runtime/state/runtime";
import { WS_METHODS, type PeerLinkName } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import { Atom } from "effect/reactivity";

import { connectionAtomRuntime } from "../../t3code/connection/runtime";
import { environmentPresentations } from "../../t3code/state/presentation";

/** The names only add a hint to the cover, so a server that can't list them has none. */
const linkedNamesRead = createEnvironmentQueryAtomFamily(connectionAtomRuntime, {
  label: "environment-data:wrapped:linked-machines",
  staleTimeMs: Number.POSITIVE_INFINITY,
  idleTtlMs: 5 * 60_000,
  execute: Effect.fn("LinkedMachines.readNames")((_input: object) =>
    request(WS_METHODS.peerLinksNames, {}).pipe(
      Effect.map(({ links }) => links),
      // A server from before this method dies on it rather than failing.
      Effect.catchCause(() => Effect.succeed<readonly PeerLinkName[]>([])),
    ),
  ),
});

const linkedMachinesAtom = Atom.make((get): readonly PeerLinkName[] =>
  [...get(environmentPresentations.presentationsAtom)].flatMap(
    ([environmentId, { connection, serverConfig }]) =>
      connection.phase === "connected" && serverConfig?.environment.capabilities.peerLinks === true
        ? (selectEnvironmentQueryData(get(linkedNamesRead({ environmentId, input: {} }))) ?? [])
        : [],
  ),
).pipe(Atom.withLabel("web-wrapped-linked-machines"));

/** The computers the connected ones are linked to, by name. */
export function useLinkedMachines(): readonly PeerLinkName[] {
  return useAtomValue(linkedMachinesAtom);
}
