import {
  ConnectionBlockedError,
  ConnectionOnboarding,
  mapRemoteEnvironmentError,
} from "@t3tools/client-runtime/connection";
import {
  fetchRemoteEnvironmentDescriptor,
  normalizeHttpBaseUrl,
} from "@t3tools/client-runtime/environment";
import {
  createAtomCommandScheduler,
  createRuntimeCommand,
} from "@t3tools/client-runtime/state/runtime";
import type { DesktopSshEnvironmentTarget } from "@t3tools/contracts";
import * as Effect from "effect/Effect";

import { connectionAtomRuntime } from "./runtime";

const onboardingScheduler = createAtomCommandScheduler();

export const connectPairing = createRuntimeCommand(connectionAtomRuntime, {
  label: "web:connection:connect-pairing",
  scheduler: onboardingScheduler,
  concurrency: {
    mode: "singleFlight",
    key: (input: ConnectionOnboarding.PairingConnectionInput) => JSON.stringify(input),
  },
  execute: (input: ConnectionOnboarding.PairingConnectionInput) =>
    ConnectionOnboarding.ConnectionOnboarding.pipe(
      Effect.flatMap((onboarding) => onboarding.registerPairing(input)),
    ),
});

export const connectSshEnvironment = createRuntimeCommand(connectionAtomRuntime, {
  label: "web:connection:connect-ssh",
  scheduler: onboardingScheduler,
  concurrency: {
    mode: "serial",
    key: (input: { readonly target: DesktopSshEnvironmentTarget }) => JSON.stringify(input.target),
  },
  execute: (input: ConnectionOnboarding.SshConnectionInput) =>
    ConnectionOnboarding.ConnectionOnboarding.pipe(
      Effect.flatMap((onboarding) => onboarding.registerSsh(input)),
    ),
});

/** Which computer answers at `host`. Nothing is sent but the question, so no code is spent. */
export const describeEnvironment = createRuntimeCommand(connectionAtomRuntime, {
  label: "web:connection:describe-environment",
  execute: (input: { readonly host: string }) =>
    Effect.try({
      try: () => normalizeHttpBaseUrl(input.host),
      catch: () =>
        new ConnectionBlockedError({
          reason: "configuration",
          detail: "The environment URL is invalid.",
        }),
    }).pipe(
      Effect.flatMap((httpBaseUrl) =>
        fetchRemoteEnvironmentDescriptor({ httpBaseUrl }).pipe(
          Effect.mapError(mapRemoteEnvironmentError),
        ),
      ),
    ),
});
