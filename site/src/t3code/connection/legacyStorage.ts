/** Where the page used to keep its signing key and its connections between visits. */
const LEGACY_DATABASES = ["t3code:cloud-auth", "t3code:connection-runtime"];

/** Clears access an earlier version of the page saved. A browser with no storage has none. */
export function deleteLegacyDatabases() {
  try {
    for (const name of LEGACY_DATABASES) indexedDB.deleteDatabase(name);
  } catch {
    // Storage is missing or blocked here, so it holds nothing to clear.
  }
}
