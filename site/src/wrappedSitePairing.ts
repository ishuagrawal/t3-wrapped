import { ConnectionBlockedError, ConnectionTransientError } from "@t3tools/client-runtime/connection";
import { ORCHESTRATION_PROTOCOL_VERSION } from "@t3tools/contracts";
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
