import { TokenStore } from "@t3tools/client-runtime/authorization";
import {
  BearerConnectionProfile,
  BearerConnectionRegistration,
  BearerConnectionTarget,
  CredentialStore,
  DpopConnectionCredential,
  ProfileStore,
} from "@t3tools/client-runtime/connection";
import { Persistence } from "@t3tools/client-runtime/platform";
import { EnvironmentId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import * as ConnectionStorage from "./storage";

const LAPTOP = EnvironmentId.make("env-laptop");
const CONNECTION = "bearer:env-laptop:http://127.0.0.1:3773";
const ORIGIN = { connectionId: CONNECTION, environmentId: LAPTOP, label: "MacBook Pro" };
const TOKEN = new DpopConnectionCredential({ accessToken: "token", expiresAtEpochMs: 1 });
const REGISTRATION = new BearerConnectionRegistration({
  target: new BearerConnectionTarget(ORIGIN),
  profile: new BearerConnectionProfile({
    ...ORIGIN,
    httpBaseUrl: "http://127.0.0.1:3773",
    wsBaseUrl: "ws://127.0.0.1:3773",
  }),
  credential: TOKEN,
});

const held = Effect.gen(function* () {
  return {
    targets: yield* (yield* Persistence.ConnectionTargetStore).list,
    profile: yield* (yield* ProfileStore.ConnectionProfileStore).get(CONNECTION),
    credential: yield* (yield* CredentialStore.ConnectionCredentialStore).get(CONNECTION),
    token: yield* (yield* TokenStore.RemoteDpopAccessTokenStore).get(LAPTOP),
  };
});
const NOTHING = {
  targets: [],
  profile: Option.none(),
  credential: Option.none(),
  token: Option.none(),
};

afterEach(() => vi.unstubAllGlobals());

describe("connection storage", () => {
  it("holds a connection until it is removed, and never stores it", async () => {
    const open = vi.fn();
    vi.stubGlobal("indexedDB", { open });
    const [connected, removed] = await Effect.runPromise(
      Effect.gen(function* () {
        const registrations = yield* Persistence.ConnectionRegistrationStore;
        yield* registrations.register(REGISTRATION, [REGISTRATION.target]);
        const connected = yield* held;
        yield* registrations.remove(LAPTOP);
        return [connected, yield* held] as const;
      }).pipe(Effect.provide(ConnectionStorage.layer)),
    );
    expect(connected).toEqual({
      ...NOTHING,
      targets: [REGISTRATION.target],
      profile: Option.some(REGISTRATION.profile),
      credential: Option.some(TOKEN),
    });
    expect(removed).toEqual(NOTHING);
    expect(open).not.toHaveBeenCalled();
  });

  it("connects in a browser without storage, and starts each visit with nothing", async () => {
    vi.stubGlobal("indexedDB", undefined);
    const register = Effect.flatMap(Persistence.ConnectionRegistrationStore, (registrations) =>
      registrations.register(REGISTRATION, [REGISTRATION.target]),
    );
    await Effect.runPromise(register.pipe(Effect.provide(ConnectionStorage.layer)));
    expect(await Effect.runPromise(held.pipe(Effect.provide(ConnectionStorage.layer)))).toEqual(
      NOTHING,
    );
  });
});
