import { msg } from "@t3-wrapped/text";
import {
  ClientCapabilities,
  PlatformConnectionSource,
  Persistence,
} from "@t3tools/client-runtime/platform";
import { ConnectionBlockedError, Connectivity, Wakeups } from "@t3tools/client-runtime/connection";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";

import { clientPresentationMetadata } from "./clientMetadata";
import * as ConnectionStorage from "./storage";

const layerConnectivity = Connectivity.layer({
  status: Effect.sync(() => (navigator.onLine ? "online" : "offline")),
  changes: Stream.callback((queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const online = () => Queue.offerUnsafe(queue, "online");
        const offline = () => Queue.offerUnsafe(queue, "offline");
        window.addEventListener("online", online);
        window.addEventListener("offline", offline);
        return { online, offline };
      }),
      ({ online, offline }) =>
        Effect.sync(() => {
          window.removeEventListener("online", online);
          window.removeEventListener("offline", offline);
        }),
    ).pipe(Effect.asVoid),
  ),
});

const whenVisible = <Wakeup extends "application-active" | "application-focused">(
  target: EventTarget,
  event: string,
  wakeup: Wakeup,
) =>
  Stream.callback<Wakeup>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const listener = () => {
          if (document.visibilityState === "visible") Queue.offerUnsafe(queue, wakeup);
        };
        target.addEventListener(event, listener);
        return listener;
      }),
      (listener) => Effect.sync(() => target.removeEventListener(event, listener)),
    ).pipe(Effect.asVoid),
  );

interface NetworkInformationLike extends EventTarget {
  readonly type?: string;
}

// change also fires for same-network bandwidth and latency estimates; count only type changes.
const networkPathChanges = Stream.callback<"network-changed">((queue) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const connection = (navigator as Navigator & { readonly connection?: NetworkInformationLike })
        .connection;
      if (connection?.type === undefined) return undefined;
      let previous = connection.type;
      const listener = () => {
        const type = connection.type;
        if (type === undefined || type === previous) return;
        previous = type;
        Queue.offerUnsafe(queue, "network-changed");
      };
      connection.addEventListener("change", listener);
      return { connection, listener };
    }),
    (subscription) =>
      Effect.sync(() =>
        subscription?.connection.removeEventListener("change", subscription.listener),
      ),
  ).pipe(Effect.asVoid),
);

const layerWakeups = Wakeups.layer({
  changes: Stream.mergeAll(
    [
      whenVisible(document, "visibilitychange", "application-active"),
      // A window left visible beside another app never fires visibilitychange when refocused.
      whenVisible(window, "focus", "application-focused"),
      networkPathChanges,
    ],
    { concurrency: "unbounded" },
  ),
});

const unsupportedSsh = Effect.failSync(
  () =>
    new ConnectionBlockedError({
      reason: "unsupported",
      detail: msg("SSH environments are only available in the desktop app."),
    }),
);

const refusesSsh = () => unsupportedSsh;
const skips = () => Effect.void;

/** The site has no account, desktop app or device of its own, so it offers only what a link does. */
const layerCapabilities = Layer.effectContext(
  Effect.sync(() =>
    Context.make(
      ClientCapabilities.CloudSession,
      ClientCapabilities.CloudSession.of({
        identity: Effect.succeedNone,
        clerkToken: Effect.failSync(
          () =>
            new ConnectionBlockedError({
              reason: "authentication",
              detail: msg("Sign in to T3 Connect to connect this environment."),
            }),
        ),
      }),
    ).pipe(
      Context.add(
        ClientCapabilities.PrimaryEnvironmentAuth,
        ClientCapabilities.PrimaryEnvironmentAuth.of({ bearerToken: Effect.succeedNone }),
      ),
      Context.add(
        ClientCapabilities.RelayDeviceIdentity,
        ClientCapabilities.RelayDeviceIdentity.of({ deviceId: Effect.succeedNone }),
      ),
      Context.add(
        ClientCapabilities.ClientPresentation,
        ClientCapabilities.ClientPresentation.of({
          metadata: clientPresentationMetadata({
            appVersion: import.meta.env.APP_VERSION,
            identity: {
              userAgent: navigator.userAgent,
              platform: navigator.platform,
              maxTouchPoints: navigator.maxTouchPoints,
            },
          }),
        }),
      ),
      Context.add(
        ClientCapabilities.SshEnvironmentGateway,
        ClientCapabilities.SshEnvironmentGateway.of({
          provision: refusesSsh,
          prepare: refusesSsh,
          disconnect: skips,
        }),
      ),
    ),
  ),
);

/** Computers only ever come from links; the site's own address never serves one. */
const layerPlatformConnectionSource = Layer.succeed(
  PlatformConnectionSource.PlatformConnectionSource,
  PlatformConnectionSource.PlatformConnectionSource.of({ registrations: Stream.empty }),
);

const layerEnvironmentOwnedDataCleanup = Layer.succeed(
  Persistence.EnvironmentOwnedDataCleanup,
  Persistence.EnvironmentOwnedDataCleanup.of({ clear: skips }),
);

export const layer = Layer.mergeAll(
  ConnectionStorage.layer,
  layerConnectivity,
  layerWakeups,
  layerCapabilities,
  layerPlatformConnectionSource,
  layerEnvironmentOwnedDataCleanup,
);
