import {
  type ConnectionCatalogDocument,
  EMPTY_CONNECTION_CATALOG_DOCUMENT,
  Persistence,
  putRemoteDpopTokenInCatalog,
  registerConnectionInCatalog,
  removeCatalogValue,
  removeConnectionFromCatalog,
  replaceCatalogValue,
  setConnectionEnabledInCatalog,
  setRoutesInCatalog,
} from "@t3tools/client-runtime/platform";
import { TokenStore } from "@t3tools/client-runtime/authorization";
import { CredentialStore, ProfileStore } from "@t3tools/client-runtime/connection";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";

const keepsNone = () => Effect.succeedNone;
const skips = () => Effect.void;

/**
 * The page's connections and their credentials, kept only in memory: closing the tab leaves
 * nothing behind that could reach a computer again. What computers reported is kept apart from
 * this, by the snapshot cache.
 */
export const layer = Layer.effectContext(
  Effect.gen(function* () {
    const catalog = yield* Ref.make(EMPTY_CONNECTION_CATALOG_DOCUMENT);
    const read = <A>(select: (document: ConnectionCatalogDocument) => A) =>
      Effect.map(Ref.get(catalog), select);
    const update = (change: (document: ConnectionCatalogDocument) => ConnectionCatalogDocument) =>
      Ref.update(catalog, change);

    const targetStore = Persistence.ConnectionTargetStore.of({
      list: read((document) => document.targets),
      listDisabled: read((document) => document.disabledEnvironmentIds),
    });
    const registrationStore = Persistence.ConnectionRegistrationStore.of({
      register: Effect.fn("Persistence.ConnectionRegistrationStore.register")(
        (registration, routes) =>
          update((document) => registerConnectionInCatalog(document, registration, routes)),
      ),
      setRoutes: Effect.fn("Persistence.ConnectionRegistrationStore.setRoutes")(
        (environmentId, routes) =>
          update((document) => setRoutesInCatalog(document, environmentId, routes)),
      ),
      remove: Effect.fn("Persistence.ConnectionRegistrationStore.remove")((environmentId) =>
        update((document) => removeConnectionFromCatalog(document, environmentId)),
      ),
      setEnabled: Effect.fn("Persistence.ConnectionRegistrationStore.setEnabled")(
        (environmentId, enabled) =>
          update((document) => setConnectionEnabledInCatalog(document, environmentId, enabled)),
      ),
    });
    const profileStore = ProfileStore.make({
      get: (connectionId) =>
        read((document) =>
          Option.fromUndefinedOr(
            document.profiles.find((profile) => profile.connectionId === connectionId),
          ),
        ),
      put: (profile) =>
        update((document) => ({
          ...document,
          profiles: replaceCatalogValue(document.profiles, (value) => value.connectionId, profile),
        })),
      remove: (connectionId) =>
        update((document) => ({
          ...document,
          profiles: removeCatalogValue(
            document.profiles,
            (value) => value.connectionId,
            connectionId,
          ),
        })),
    });
    const credentialStore = CredentialStore.make({
      get: (connectionId) =>
        read((document) =>
          Option.fromUndefinedOr(
            document.credentials.find((entry) => entry.connectionId === connectionId)?.credential,
          ),
        ),
      put: (connectionId, credential) =>
        update((document) => ({
          ...document,
          credentials: replaceCatalogValue(document.credentials, (value) => value.connectionId, {
            connectionId,
            credential,
          }),
        })),
      remove: (connectionId) =>
        update((document) => ({
          ...document,
          credentials: removeCatalogValue(
            document.credentials,
            (value) => value.connectionId,
            connectionId,
          ),
        })),
    });
    const remoteTokenStore = TokenStore.make({
      get: (environmentId) =>
        read((document) =>
          Option.fromUndefinedOr(
            document.remoteDpopTokens.find((token) => token.environmentId === environmentId),
          ),
        ),
      put: (token) => update((document) => putRemoteDpopTokenInCatalog(document, token)),
      remove: (environmentId) =>
        update((document) => ({
          ...document,
          remoteDpopTokens: removeCatalogValue(
            document.remoteDpopTokens,
            (value) => value.environmentId,
            environmentId,
          ),
        })),
    });
    // A connection lasts one visit, and its computer is read afresh, so nothing is cached.
    const cacheStore = Persistence.EnvironmentCacheStore.of({
      loadShell: keepsNone,
      saveShell: skips,
      loadServerConfig: keepsNone,
      saveServerConfig: skips,
      loadThread: keepsNone,
      saveThread: skips,
      removeThread: skips,
      loadVcsRefs: keepsNone,
      saveVcsRefs: skips,
      removeVcsRefs: skips,
      clearVcsRefs: skips,
      clear: skips,
    });

    return Context.make(Persistence.ConnectionTargetStore, targetStore).pipe(
      Context.add(Persistence.ConnectionRegistrationStore, registrationStore),
      Context.add(ProfileStore.ConnectionProfileStore, profileStore),
      Context.add(CredentialStore.ConnectionCredentialStore, credentialStore),
      Context.add(TokenStore.RemoteDpopAccessTokenStore, remoteTokenStore),
      Context.add(Persistence.EnvironmentCacheStore, cacheStore),
    );
  }),
);
