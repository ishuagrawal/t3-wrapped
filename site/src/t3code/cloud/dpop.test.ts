import { ManagedRelay } from "@t3tools/client-runtime/relay";
import * as Effect from "effect/Effect";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import * as Runtime from "../lib/runtime";
import { EphemeralProofKey } from "./dpop";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const run = <A, E>(
  effect: Effect.Effect<A, E, EphemeralProofKey | ManagedRelay.ManagedRelayDpopSigner>,
) => Effect.runPromise(effect.pipe(Effect.provide(Runtime.layer)));

const PROOF = { method: "POST", url: "http://127.0.0.1:3773/oauth/token" } as const;
const decode = (segment: string) => Buffer.from(segment, "base64url");

describe("the proof key", () => {
  it("can't leave the browser", async () => {
    const generateKey = vi.spyOn(crypto.subtle, "generateKey");
    await run(Effect.flatMap(EphemeralProofKey, (key) => key.getOrCreate));
    expect(generateKey).toHaveBeenCalledOnce();
    const { privateKey } = (await generateKey.mock.results[0]!.value) as CryptoKeyPair;
    expect(privateKey.extractable).toBe(false);
    await expect(crypto.subtle.exportKey("jwk", privateKey)).rejects.toThrow();
  });

  it("signs proofs its public half verifies", async () => {
    const proof = await run(
      Effect.flatMap(ManagedRelay.ManagedRelayDpopSigner, (signer) => signer.createProof(PROOF)),
    );
    const [header, payload, signature] = proof.split(".");
    const { jwk } = JSON.parse(decode(header!).toString());
    expect(Object.keys(jwk).sort()).toEqual(["crv", "kty", "x", "y"]);
    const algorithm = { name: "ECDSA", namedCurve: "P-256" };
    expect(
      await crypto.subtle.verify(
        { ...algorithm, hash: "SHA-256" },
        await crypto.subtle.importKey("jwk", jwk, algorithm, false, ["verify"]),
        decode(signature!),
        new TextEncoder().encode(`${header}.${payload}`),
      ),
    ).toBe(true);
  });

  it("lasts until it is discarded, and the next one is different", async () => {
    const thumbprints = await run(
      Effect.gen(function* () {
        const key = yield* EphemeralProofKey;
        const { thumbprint } = yield* ManagedRelay.ManagedRelayDpopSigner;
        const first = yield* thumbprint;
        const again = yield* thumbprint;
        yield* key.discard;
        return { first, again, next: yield* thumbprint };
      }),
    );
    expect(thumbprints.again).toBe(thumbprints.first);
    expect(thumbprints.next).not.toBe(thumbprints.first);
  });

  it("is never stored", async () => {
    const open = vi.fn();
    vi.stubGlobal("indexedDB", { open });
    await run(
      Effect.flatMap(ManagedRelay.ManagedRelayDpopSigner, (signer) => signer.createProof(PROOF)),
    );
    expect(open).not.toHaveBeenCalled();
  });
});
