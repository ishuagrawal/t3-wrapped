import type { EnvironmentConnectionPhase } from "@t3tools/client-runtime/connection";
import type { EnvironmentId } from "@t3tools/contracts";

import type { WrappedSnapshot } from "../story/stats/snapshots";

/** A computer the story is read from. */
export interface SiteMachine {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  /**
   * `refused`: T3 Code there no longer accepts this page's link. `disconnected`: no longer
   * connected, by finishing, leaving or asking to be, so only what it last reported is here.
   */
  readonly status: "live" | "refused" | "disconnected";
}

/** Every computer this page knows: the connected ones, then the ones it has only snapshots of. */
export function siteMachines(
  connected: ReadonlyMap<
    EnvironmentId,
    {
      readonly entry: { readonly target: { readonly label: string } };
      readonly connection: { readonly phase: EnvironmentConnectionPhase };
    }
  >,
  kept: ReadonlyMap<EnvironmentId, Pick<WrappedSnapshot, "label">>,
): readonly SiteMachine[] {
  return [
    // A link T3 Code revoked or refuses never comes back by itself; pairing again mends it.
    ...[...connected].map(([environmentId, { entry, connection }]): SiteMachine => ({
      environmentId,
      label: entry.target.label,
      status: connection.phase === "error" ? "refused" : "live",
    })),
    ...[...kept]
      .filter(([environmentId]) => !connected.has(environmentId))
      .map(([environmentId, { label }]): SiteMachine => ({
        environmentId,
        label,
        status: "disconnected",
      })),
  ];
}
