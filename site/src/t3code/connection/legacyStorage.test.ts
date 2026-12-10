import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { deleteLegacyDatabases } from "./legacyStorage";

afterEach(() => vi.unstubAllGlobals());

describe("deleteLegacyDatabases", () => {
  it("deletes what earlier versions saved, and nothing else", () => {
    const deleteDatabase = vi.fn();
    vi.stubGlobal("indexedDB", { deleteDatabase });
    deleteLegacyDatabases();
    expect(deleteDatabase.mock.calls).toEqual([
      ["t3code:cloud-auth"],
      ["t3code:connection-runtime"],
    ]);
  });

  it.each<[string, unknown]>([
    ["has no storage", undefined],
    [
      "blocks storage",
      {
        deleteDatabase: () => {
          throw new DOMException("Blocked.", "SecurityError");
        },
      },
    ],
  ])("does nothing in a browser that %s", (_, indexedDB) => {
    vi.stubGlobal("indexedDB", indexedDB);
    expect(deleteLegacyDatabases).not.toThrow();
  });
});
