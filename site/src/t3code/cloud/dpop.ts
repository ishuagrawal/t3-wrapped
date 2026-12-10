import { msg } from "@t3-wrapped/text";
import { DpopProof } from "@t3tools/client-runtime/relay";
import { DpopPublicJwk } from "@t3tools/shared/dpopCommon";
import * as Cache from "effect/Cache";
import * as Context from "effect/Context";
import * as Digest from "effect/crypto/Digest";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Signature from "effect/crypto/Signature";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";

export class BrowserDpopError extends Schema.TaggedError<BrowserDpopError>()("BrowserDpopError", {
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

const decodeDpopPublicJwk = Schema.decodeUnknownEffect(DpopPublicJwk);

const dpopError = (message: string) => (cause: unknown) => new BrowserDpopError({ message, cause });

const generateProofKey = Effect.fn("dpop.generateProofKey")(function* () {
  const signature = yield* Signature.Signature;
  // Not extractable: the browser signs with the private half and never hands it out.
  const generated = yield* Effect.tryPromise({
    try: () =>
      crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]),
    catch: dpopError(msg("Could not generate DPoP proof key.")),
  });
  const publicJwk = yield* Effect.tryPromise({
    try: () => crypto.subtle.exportKey("jwk", generated.publicKey),
    catch: dpopError(msg("Could not export DPoP public key.")),
  }).pipe(
    Effect.flatMap((jwk) =>
      decodeDpopPublicJwk(jwk).pipe(
        Effect.mapError(dpopError(msg("Generated DPoP public key is invalid."))),
      ),
    ),
  );
  const privateKey = yield* Signature.privateKeyFromCryptoKey(
    Signature.ecdsaP256,
    generated.privateKey,
  ).pipe(Effect.mapError(dpopError(msg("Could not load DPoP proof key."))));
  return {
    publicJwk,
    sign: (signingInput) =>
      signature.sign(privateKey, signingInput).pipe(
        Effect.mapError(
          (cause) =>
            new DpopProof.DpopProofError({
              message: msg("Could not sign DPoP proof."),
              cause,
            }),
        ),
      ),
  } satisfies DpopProof.DpopProofKey;
});

/**
 * The key that proves this page's connections are its own, held only in memory. A computer's
 * tokens work with the key they were made for and no other, so without it they are worthless.
 */
export class EphemeralProofKey extends Context.Service<
  EphemeralProofKey,
  {
    /** The current key, made on first use. */
    readonly getOrCreate: Effect.Effect<DpopProof.DpopProofKey, BrowserDpopError>;
    /** Forgets the key for good; the next use makes another. */
    readonly discard: Effect.Effect<void>;
  }
>()("@t3-wrapped/site/t3code/cloud/dpop/EphemeralProofKey") {}

const layerProofKey = Layer.effect(
  EphemeralProofKey,
  Effect.gen(function* () {
    const current = yield* Cache.makeWith(generateProofKey, {
      capacity: 1,
      timeToLive: (exit) => (Exit.isSuccess(exit) ? Duration.infinity : Duration.zero),
    });
    return EphemeralProofKey.of({
      getOrCreate: Cache.get(current, undefined),
      discard: Cache.invalidate(current, undefined),
    });
  }),
);

export const layer = layerProofKey.pipe(
  Layer.provideMerge(Layer.mergeAll(Digest.layerWebCrypto, Signature.layerWebCrypto)),
  Layer.provideMerge(SecureRandom.layerWebCrypto),
);
