import {
  ConnectionBlockedError,
  mapRemoteDpopEnvironmentError,
  mapRemoteEnvironmentError,
} from "@t3tools/client-runtime/connection";
import {
  EnvironmentAuthInvalidError,
  EnvironmentInternalError,
  EnvironmentRequestInvalidError,
  EnvironmentScopeRequiredError,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { addressRoute, pairingProblem, versionProblem } from "./wrappedSitePairing";

const traceId = "trace-1";

describe("pairingProblem", () => {
  it("treats every code T3 Code turns down as one to make again", () => {
    // Unknown, expired and spent codes all come back as this one answer.
    const refused = new EnvironmentAuthInvalidError({
      code: "auth_invalid",
      reason: "invalid_credential",
      traceId,
    });
    expect(pairingProblem(mapRemoteEnvironmentError(refused))).toBe("code-refused");
    expect(pairingProblem(mapRemoteDpopEnvironmentError(refused, "direct"))).toBe("code-refused");
  });

  it("names a clock mismatch apart from a refused code", () => {
    const skewed = new EnvironmentAuthInvalidError({
      code: "auth_invalid",
      reason: "invalid_credential",
      dpopFailureReason: "time_window",
      traceId,
    });
    expect(pairingProblem(mapRemoteDpopEnvironmentError(skewed, "direct"))).toBe("clock");
  });

  it("asks for a Read only link when the link grants nothing to read", () => {
    const scoped = new EnvironmentScopeRequiredError({
      code: "insufficient_scope",
      requiredScope: "orchestration:read",
      traceId,
    });
    expect(pairingProblem(mapRemoteEnvironmentError(scoped))).toBe("no-read-access");
  });

  it("asks to update a server that does not understand the request", () => {
    const invalid = new EnvironmentRequestInvalidError({
      code: "invalid_request",
      reason: "invalid_scope",
      traceId,
    });
    expect(pairingProblem(mapRemoteEnvironmentError(invalid))).toBe("update-there");
  });

  it("separates an error on the other computer from one getting there", () => {
    const internal = new EnvironmentInternalError({
      code: "internal_error",
      reason: "access_token_issuance_failed",
      traceId,
    });
    expect(pairingProblem(mapRemoteEnvironmentError(internal))).toBe("host-error");
  });

  it("recognizes a computer this browser already saved under another address", () => {
    const saved = new ConnectionBlockedError({
      reason: "configuration",
      detail: "That address claims to be Mac mini, which is already saved.",
    });
    expect(pairingProblem(saved)).toBe("saved-elsewhere");
  });

  it("falls back for anything else", () => {
    expect(pairingProblem(new Error("disk full"))).toBe("unknown");
  });
});

describe("versionProblem", () => {
  it("reads servers on this page's protocol", () => {
    expect(versionProblem(2)).toBeNull();
  });

  it("asks older servers, including ones from before negotiation, to update", () => {
    expect(versionProblem(undefined)).toBe("update-there");
    expect(versionProblem(1)).toBe("update-there");
  });

  it("owns up when the server is newer than the page", () => {
    expect(versionProblem(3)).toBe("update-page");
  });
});

describe("addressRoute", () => {
  it("tells the routes apart by address", () => {
    expect(addressRoute("https://prod-ab12cd34.t3coderelay.com")).toBe("connect");
    expect(addressRoute("https://mac-mini.tail1234.ts.net")).toBe("tailscale");
    expect(addressRoute("http://127.0.0.1:3773")).toBe("this-computer");
    expect(addressRoute("http://localhost:3773")).toBe("this-computer");
    expect(addressRoute("https://example.com")).toBe("other");
  });
});
