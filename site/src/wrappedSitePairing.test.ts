import {
  BearerConnectionProfile,
  BearerConnectionTarget,
  type ConnectionCatalogEntry,
  ConnectionBlockedError,
  type ConnectionRoute,
  type EnvironmentConnectionPhase,
  mapRemoteDpopEnvironmentError,
  mapRemoteEnvironmentError,
} from "@t3tools/client-runtime/connection";
import {
  EnvironmentAuthInvalidError,
  EnvironmentId,
  EnvironmentInternalError,
  EnvironmentRequestInvalidError,
  EnvironmentScopeRequiredError,
} from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import * as Option from "effect/Option";
import { AsyncResult } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";

import {
  addressRoute,
  isSafari,
  pairComputer,
  type PairingConnections,
  pairingProblem,
  replacedLoopbackRoutes,
  versionProblem,
} from "./wrappedSitePairing";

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

const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)";
const KIT = "AppleWebKit/605.1.15 (KHTML, like Gecko)";
const BLINK = "AppleWebKit/537.36 (KHTML, like Gecko)";

describe("isSafari", () => {
  it.each([
    ["Safari on a Mac", `${MAC} ${KIT} Version/26.1 Safari/605.1.15`, true],
    ["Safari on an iPhone", `${IPHONE} ${KIT} Version/26.0 Mobile/15E148 Safari/604.1`, true],
    ["Chrome", `${MAC} ${BLINK} Chrome/156.0.0.0 Safari/537.36`, false],
    ["Chrome on an iPhone", `${IPHONE} ${KIT} CriOS/156.0 Mobile/15E148 Safari/604.1`, false],
    ["Headless Chrome", `${MAC} ${BLINK} HeadlessChrome/156.0.0.0 Safari/537.36`, false],
    ["Edge", `${MAC} ${BLINK} Chrome/156.0.0.0 Safari/537.36 Edg/156.0.0.0`, false],
    ["Edge on an iPhone", `${IPHONE} ${KIT} Version/26.0 EdgiOS/156.0 Safari/604.1`, false],
    ["Firefox", `${MAC.replace(")", "; rv:148.0)")} Gecko/20100101 Firefox/148.0`, false],
    ["Firefox on an iPhone", `${IPHONE} ${KIT} FxiOS/148.0 Mobile/15E148 Safari/605.1.15`, false],
    [
      "an Android browser",
      `Mozilla/5.0 (Linux; Android 16) ${BLINK} Version/4.0 Safari/537.36`,
      false,
    ],
  ])("knows %s", (_, userAgent, safari) => {
    expect(isSafari(userAgent)).toBe(safari);
  });
});

const MINI = EnvironmentId.make("env-mini");

const route = (httpBaseUrl: string, learned = false): ConnectionRoute => {
  const connectionId = `bearer:${MINI}:${new URL(httpBaseUrl).origin}`;
  return {
    target: new BearerConnectionTarget({ environmentId: MINI, label: "Mac mini", connectionId }),
    profile: Option.some(
      new BearerConnectionProfile({
        connectionId,
        environmentId: MINI,
        label: "Mac mini",
        httpBaseUrl,
        wsBaseUrl: httpBaseUrl.replace("http", "ws"),
        ...(learned ? { learned: true as const } : {}),
      }),
    ),
  };
};

const entry = (...[first, ...rest]: [ConnectionRoute, ...ConnectionRoute[]]) =>
  ({ ...first, alternateRoutes: rest, enabled: true }) satisfies ConnectionCatalogEntry;

const OLD_TUNNEL = "http://127.0.0.1:50001/";
const NEW_TUNNEL = "http://127.0.0.1:50002";

describe("replacedLoopbackRoutes", () => {
  it("drops closed tunnels and keeps every other way to the computer", () => {
    const saved = entry(
      route(OLD_TUNNEL),
      route("http://localhost:50003/"),
      route("http://192.168.1.20:3773/"),
      route("https://mini.tail1234.ts.net/"),
    );
    expect(replacedLoopbackRoutes(saved, NEW_TUNNEL)).toEqual([
      `bearer:${MINI}:http://127.0.0.1:50001`,
      `bearer:${MINI}:http://localhost:50003`,
    ]);
    expect(replacedLoopbackRoutes(saved, "https://mini.tail1234.ts.net")).toEqual([]);
  });

  it("keeps the address it is renewing", () => {
    expect(replacedLoopbackRoutes(entry(route(OLD_TUNNEL)), "http://127.0.0.1:50001")).toEqual([]);
  });
});

describe("pairComputer", () => {
  function connections(phase: EnvironmentConnectionPhase | null = null) {
    const calls = {
      describe: vi.fn<PairingConnections["describe"]>(async () =>
        AsyncResult.success({
          environmentId: MINI,
          label: "Mac mini",
          orchestrationProtocolVersion: 2,
        }),
      ),
      pair: vi.fn<PairingConnections["pair"]>(async () => AsyncResult.success(MINI)),
      removeRoute: vi.fn<PairingConnections["removeRoute"]>(async () => undefined),
      saved: () =>
        phase === null ? undefined : { entry: entry(route(OLD_TUNNEL)), connection: { phase } },
    };
    return calls;
  }
  const link = { host: NEW_TUNNEL, pairingCode: "ABCD2345EFGH" };
  const scopes = ["orchestration:read", "diagnostics:read"];

  it("adds a new computer, asking only to read", async () => {
    const calls = connections();
    expect(await pairComputer(link, calls)).toEqual({
      kind: "paired",
      environmentId: MINI,
      label: "Mac mini",
    });
    expect(calls.pair.mock.calls).toEqual([[{ ...link, scopes }]]);
    expect(calls.removeRoute).not.toHaveBeenCalled();
  });

  it.each<EnvironmentConnectionPhase>([
    "offline",
    "connecting",
    "reconnecting",
    "error",
    "available",
  ])("renews a saved computer that is %s at its new address", async (phase) => {
    const calls = connections(phase);
    expect((await pairComputer(link, calls)).kind).toBe("paired");
    // Naming the computer is what lets the connections take a new address for it.
    expect(calls.pair.mock.calls).toEqual([[{ ...link, scopes, expectedEnvironmentId: MINI }]]);
    expect(calls.removeRoute.mock.calls).toEqual([
      [{ environmentId: MINI, routeId: `bearer:${MINI}:http://127.0.0.1:50001` }],
    ]);
  });

  it("spends no code on a computer already connected", async () => {
    const calls = connections("connected");
    expect((await pairComputer(link, calls)).kind).toBe("already-connected");
    expect(calls.pair).not.toHaveBeenCalled();
  });

  it("finds a computer at an address with no code", async () => {
    const calls = connections();
    expect(await pairComputer({ ...link, pairingCode: null }, calls)).toEqual({
      kind: "answered",
      environmentId: MINI,
      label: "Mac mini",
    });
    expect(calls.pair).not.toHaveBeenCalled();
  });

  it("spends no code on an address nothing answers at", async () => {
    const calls = connections();
    calls.describe.mockResolvedValue(AsyncResult.fail("refused"));
    expect(await pairComputer(link, calls)).toEqual({
      kind: "failed",
      problem: "unreachable",
      label: null,
    });
    expect(calls.pair).not.toHaveBeenCalled();
  });

  it("spends no code on a computer too old to read", async () => {
    const calls = connections();
    calls.describe.mockResolvedValue(
      AsyncResult.success({ environmentId: MINI, label: "Mac mini" }),
    );
    expect(await pairComputer(link, calls)).toMatchObject({ problem: "update-there" });
    expect(calls.pair).not.toHaveBeenCalled();
  });

  it("keeps a saved computer's addresses when its code is refused", async () => {
    const calls = connections("error");
    const refused = new ConnectionBlockedError({ reason: "authentication", detail: "No." });
    calls.pair.mockResolvedValue(AsyncResult.fail(refused));
    expect(await pairComputer(link, calls)).toEqual({
      kind: "failed",
      problem: "code-refused",
      label: "Mac mini",
      cause: refused,
    });
    expect(calls.removeRoute).not.toHaveBeenCalled();
  });

  it("says when it was interrupted rather than failed", async () => {
    const calls = connections();
    calls.pair.mockResolvedValue(AsyncResult.failure(Cause.interrupt()));
    expect(await pairComputer(link, calls)).toEqual({ kind: "interrupted" });
  });
});
