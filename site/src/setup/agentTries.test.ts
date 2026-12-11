import { describe, expect, it } from "vite-plus/test";

import { createAgentTries } from "./agentTries";

const MINUTE = 60_000;

function setup() {
  const saved = new Map<string, string>();
  let time = 1_000_000;
  const storage = {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
    removeItem: (key: string) => void saved.delete(key),
  };
  return {
    open: () =>
      createAgentTries(
        () => storage,
        () => time,
      ),
    wait: (ms: number) => {
      time += ms;
    },
  };
}

describe("agent tries", () => {
  it("counts failures across tabs until a computer connects", () => {
    const { open } = setup();
    const cover = open();
    cover.asked();
    expect(cover.getSnapshot()).toEqual({ failed: 0, askedAt: 1_000_000 });
    // The agent opens its link in a new tab.
    const agents = open();
    agents.failed();
    cover.refresh();
    expect(cover.getSnapshot()).toEqual({ failed: 1, askedAt: null });
    cover.failed();
    expect(open().getSnapshot().failed).toBe(2);
    cover.connected();
    expect(open().getSnapshot()).toEqual({ failed: 0, askedAt: null });
  });

  it("takes asking again as the last try having failed, unless it's a slip", () => {
    const { open, wait } = setup();
    const tab = open();
    tab.asked();
    wait(MINUTE / 2);
    tab.asked();
    expect(tab.getSnapshot().failed).toBe(0);
    wait(5 * MINUTE);
    tab.asked();
    expect(tab.getSnapshot().failed).toBe(1);
    // A try already counted when its links failed isn't counted again.
    tab.failed();
    wait(5 * MINUTE);
    tab.asked();
    expect(tab.getSnapshot().failed).toBe(2);
  });

  it("forgets old trouble", () => {
    const { open, wait } = setup();
    open().failed();
    wait(25 * 60 * MINUTE);
    expect(open().getSnapshot()).toEqual({ failed: 0, askedAt: null });
  });

  it("still counts when the browser won't store anything", () => {
    const tab = createAgentTries(() => {
      throw new Error("blocked");
    });
    tab.failed();
    expect(tab.getSnapshot().failed).toBe(1);
  });
});
