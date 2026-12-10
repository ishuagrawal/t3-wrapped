import { layerRemoteHttpClient } from "@t3tools/client-runtime/rpc";
import { DpopProof, ManagedRelay } from "@t3tools/client-runtime/relay";
import { RelayWebClientId } from "@t3tools/contracts/relay";
import * as Layer from "effect/Layer";
import * as Socket from "effect/socket/Socket";

import * as Dpop from "../cloud/dpop";

const layerHttpClient = layerRemoteHttpClient((input, init) => globalThis.fetch(input, init));

// The site has no T3 Connect account, so nothing reaches the relay itself; links through its
// tunnels are ordinary addresses.
const layerManagedRelay = ManagedRelay.layer({
  relayUrl: "http://relay.invalid",
  clientId: RelayWebClientId,
}).pipe(
  Layer.provideMerge(
    DpopProof.layerSigner({
      keyStore: "indexed-db",
      loadOrCreateKey: Dpop.loadOrCreateProofKey(),
    }),
  ),
  Layer.provide(Layer.mergeAll(layerHttpClient, Dpop.layer)),
);

export const layer = Layer.mergeAll(
  layerHttpClient,
  Dpop.layer,
  Socket.layerWebSocketConstructorGlobal,
  layerManagedRelay,
);
