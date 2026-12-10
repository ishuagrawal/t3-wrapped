import {
  type ConnectionCatalogEntry,
  ConnectionTransientError,
  EnvironmentRegistry,
} from "@t3tools/client-runtime/connection";
import { EnvironmentId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { describe, expect, it, vi } from "vite-plus/test";

import * as Dpop from "../cloud/dpop";
import { disconnect } from "./disconnect";

// The real one watches the window it runs in.
vi.mock("./runtime", () => ({ connectionAtomRuntime: null }));

const LAPTOP = EnvironmentId.make("env-laptop");
const DESKTOP = EnvironmentId.make("env-desktop");
const STUCK = EnvironmentId.make("env-stuck");

/** Disconnects from computers, giving the ones left and whether the key they need is still there. */
const after = (environmentIds: readonly EnvironmentId[] | "all", ...connected: EnvironmentId[]) =>
  Effect.gen(function* () {
    const entries = yield* SubscriptionRef.make<ReadonlyMap<EnvironmentId, ConnectionCatalogEntry>>(
      new Map(connected.map((id) => [id, {} as ConnectionCatalogEntry])),
    );
    const key = yield* Dpop.EphemeralProofKey;
    const before = yield* key.getOrCreate;
    yield* disconnect(environmentIds).pipe(
      Effect.provideService(EnvironmentRegistry.EnvironmentRegistry, {
        entries,
        remove: (id: EnvironmentId) =>
          id === STUCK
            ? Effect.fail(new ConnectionTransientError({ reason: "transport", detail: "No." }))
            : SubscriptionRef.update(
                entries,
                (current) =>
                  new Map([...current].filter(([environmentId]) => environmentId !== id)),
              ),
      } as Partial<
        EnvironmentRegistry.EnvironmentRegistry["Service"]
      > as EnvironmentRegistry.EnvironmentRegistry["Service"]),
    );
    return {
      left: [...(yield* SubscriptionRef.get(entries)).keys()],
      keyKept: (yield* key.getOrCreate) === before,
    };
  }).pipe(Effect.provide(Dpop.layer), Effect.runPromise);

describe("disconnect", () => {
  it("removes every computer and discards the key", async () => {
    expect(await after("all", LAPTOP, DESKTOP)).toEqual({ left: [], keyKept: false });
  });

  it("keeps the key while another computer still needs it", async () => {
    expect(await after([LAPTOP], LAPTOP, DESKTOP)).toEqual({ left: [DESKTOP], keyKept: true });
  });

  it("discards the key with the last computer, however it goes", async () => {
    expect(await after([LAPTOP], LAPTOP)).toEqual({ left: [], keyKept: false });
    expect(await after([DESKTOP])).toEqual({ left: [], keyKept: false });
  });

  it("removes the rest when one won't go", async () => {
    expect(await after("all", STUCK, LAPTOP)).toEqual({ left: [STUCK], keyKept: true });
  });
});
