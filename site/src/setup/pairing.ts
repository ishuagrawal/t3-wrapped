import {
  type ConnectionCatalogEntry,
  ConnectionBlockedError,
  connectionRouteId,
  connectionRoutes,
  ConnectionTransientError,
  type EnvironmentConnectionPhase,
  isLearned,
  routeHttpBaseUrl,
} from "@t3tools/client-runtime/connection";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  type AuthEnvironmentScope,
  AuthDiagnosticsReadScope,
  AuthOrchestrationReadScope,
  type EnvironmentId,
  type ExecutionEnvironmentDescriptor,
  ORCHESTRATION_PROTOCOL_VERSION,
} from "@t3tools/contracts";
import { isLocalLoopbackHost, isTailnetHost } from "@t3tools/shared/hostClassification";
import * as Schema from "effect/Schema";

const isBlocked = Schema.is(ConnectionBlockedError);
const isTransient = Schema.is(ConnectionTransientError);

/** What stopped a computer from being added, named by the fix the page offers for it. */
export type PairingProblem =
  | "unreachable"
  | "update-there"
  | "update-page"
  | "code-refused"
  | "clock"
  | "no-read-access"
  | "saved-elsewhere"
  | "host-error"
  | "unknown";

/** The page reads only its own wire protocol; servers from before negotiation speak the first. */
export function versionProblem(
  orchestrationProtocolVersion: number | undefined,
): "update-there" | "update-page" | null {
  const version = orchestrationProtocolVersion ?? 1;
  if (version === ORCHESTRATION_PROTOCOL_VERSION) return null;
  return version < ORCHESTRATION_PROTOCOL_VERSION ? "update-there" : "update-page";
}

/**
 * Why pairing failed once the computer had answered. T3 Code gives one answer for a code it never
 * made, one that expired and one already spent, so all three are "code-refused".
 */
export function pairingProblem(cause: unknown): PairingProblem {
  if (isBlocked(cause)) {
    switch (cause.reason) {
      case "authentication":
        return cause.failureCause === "clock_skew" ? "clock" : "code-refused";
      case "permission":
        return "no-read-access";
      case "unsupported":
        return "update-there";
      case "configuration":
        // Only the check against addresses saved in this browser fails without naming a hop.
        return cause.hop === undefined ? "saved-elsewhere" : "update-there";
    }
  }
  if (isTransient(cause)) {
    switch (cause.reason) {
      case "remote-unavailable":
        return "host-error";
      case "approval-pending":
      case "session-pending":
        return "unknown";
      default:
        return "unreachable";
    }
  }
  return "unknown";
}

/** How the page reaches an address, which decides what has to be on at the other end. */
export function addressRoute(host: string): "connect" | "tailscale" | "this-computer" | "other" {
  const { hostname } = new URL(host);
  if (hostname.endsWith(".t3coderelay.com")) return "connect";
  if (isTailnetHost(hostname)) return "tailscale";
  if (isLocalLoopbackHost(hostname)) return "this-computer";
  return "other";
}

/** Whether this browser was told to keep the page away from apps on this computer or the network. */
export async function networkAccessBlocked(
  name: "loopback-network" | "local-network",
): Promise<boolean> {
  return navigator.permissions.query({ name: name as PermissionName }).then(
    (status) => status.state === "denied",
    () => false,
  );
}

/**
 * Whether this is Safari, which won't let an https page reach plain-http addresses, not even this
 * computer's own. Every other browser on a Mac names itself besides.
 */
export function isSafari(userAgent: string): boolean {
  return (
    /AppleWebKit\/.*\bSafari\//u.test(userAgent) &&
    !/Chrom(?:e|ium)\/|CriOS\/|Edg(?:e|A|iOS)?\/|Firefox\/|FxiOS\/|OPR\/|OPiOS\/|Android/u.test(
      userAgent,
    )
  );
}

/** Wrapped only reads threads and usage, so that is all the page asks for, whatever the link allows. */
const WRAPPED_SCOPES: readonly AuthEnvironmentScope[] = [
  AuthOrchestrationReadScope,
  AuthDiagnosticsReadScope,
];

/** What adding a computer needs from the connections. */
export interface PairingConnections {
  /** Asks which computer answers at an address, which spends no code. */
  readonly describe: (input: {
    readonly host: string;
  }) => Promise<
    AtomCommandResult<
      Pick<
        ExecutionEnvironmentDescriptor,
        "environmentId" | "label" | "orchestrationProtocolVersion"
      >,
      unknown
    >
  >;
  readonly pair: (input: {
    readonly host: string;
    readonly pairingCode: string;
    readonly scopes: readonly AuthEnvironmentScope[];
    readonly expectedEnvironmentId?: EnvironmentId;
  }) => Promise<AtomCommandResult<EnvironmentId, unknown>>;
  /** A computer this browser has saved, as it stands now. */
  readonly saved: (environmentId: EnvironmentId) =>
    | {
        readonly entry: ConnectionCatalogEntry;
        readonly connection: { readonly phase: EnvironmentConnectionPhase };
      }
    | undefined;
  readonly removeRoute: (input: {
    readonly environmentId: EnvironmentId;
    readonly routeId: string;
  }) => Promise<unknown>;
}

export type PairingOutcome =
  | {
      /** `answered` found the computer at an address that came with no code. */
      readonly kind: "paired" | "already-connected" | "answered";
      readonly environmentId: EnvironmentId;
      readonly label: string;
    }
  | {
      readonly kind: "failed";
      readonly problem: PairingProblem;
      /** The computer's own name, once it has answered. */
      readonly label: string | null;
      readonly cause?: unknown;
    }
  | { readonly kind: "interrupted" };

/**
 * Adds the computer at an address, or renews it. The computer is asked its name first, so a wrong
 * address or one already connected spends no code. One that was saved but isn't connected, such as
 * through a tunnel that has since closed, takes the new address beside its own.
 */
export async function pairComputer(
  { host, pairingCode }: { readonly host: string; readonly pairingCode: string | null },
  connections: PairingConnections,
): Promise<PairingOutcome> {
  const described = await connections.describe({ host });
  if (described._tag === "Failure") {
    return isAtomCommandInterrupted(described)
      ? { kind: "interrupted" }
      : { kind: "failed", problem: "unreachable", label: null };
  }
  const { environmentId, label, orchestrationProtocolVersion } = described.value;
  const before = connections.saved(environmentId);
  if (before?.connection.phase === "connected") {
    return { kind: "already-connected", environmentId, label };
  }
  const outdated = versionProblem(orchestrationProtocolVersion);
  if (outdated !== null) return { kind: "failed", problem: outdated, label };
  if (pairingCode === null) return { kind: "answered", environmentId, label };
  const result = await connections.pair({
    host,
    pairingCode,
    scopes: WRAPPED_SCOPES,
    // Without this, a saved computer turns down any address but the one it was saved with.
    ...(before === undefined ? {} : { expectedEnvironmentId: environmentId }),
  });
  if (result._tag === "Failure") {
    if (isAtomCommandInterrupted(result)) return { kind: "interrupted" };
    const cause = squashAtomCommandFailure(result);
    return { kind: "failed", problem: pairingProblem(cause), label, cause };
  }
  if (before !== undefined) {
    for (const routeId of replacedLoopbackRoutes(before.entry, host)) {
      await connections.removeRoute({ environmentId, routeId });
    }
  }
  return { kind: "paired", environmentId, label };
}

/**
 * A computer's saved loopback addresses that one at `host` replaces. Each is a tunnel that has
 * closed or a port T3 Code has left, and another computer's tunnel may come to use it.
 */
export function replacedLoopbackRoutes(
  entry: ConnectionCatalogEntry,
  host: string,
): readonly string[] {
  if (addressRoute(host) !== "this-computer") return [];
  const { origin } = new URL(host);
  return connectionRoutes(entry).flatMap((route) => {
    const saved = routeHttpBaseUrl(route);
    return saved !== null &&
      !isLearned(route) &&
      addressRoute(saved) === "this-computer" &&
      new URL(saved).origin !== origin
      ? [connectionRouteId(route.target)]
      : [];
  });
}
