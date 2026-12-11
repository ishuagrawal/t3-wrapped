import { describe, expect, it, vi } from "vite-plus/test";

import {
  type AddressBar,
  type AgentLinkResult,
  createAgentLinks,
  readAgentPairingLinks,
  readAgentPairingUrl,
  takeAgentLinks,
} from "./agentPairing";

const HERE = "http://127.0.0.1:3773/pair#token=ABCD2345EFGH";
const TUNNEL = "http://127.0.0.1:50123/pair#token=WXYZ6789WXYZ";
const CONNECT = "https://prod-ab12.t3coderelay.com/pair#token=QRST4567QRST";
const encode = encodeURIComponent;

describe("readAgentPairingLinks", () => {
  it.each([
    ["as t3 pair prints it", `#pair=${HERE}`, [HERE]],
    ["percent-encoded", `#pair=${encode(HERE)}`, [HERE]],
    ["double-encoded", `#pair=${encode(encode(HERE))}`, [HERE]],
    ["with a hash-router slash", `#/pair=${encode(HERE)}`, [HERE]],
    ["with a hash-router query", `#/?pair=${encode(HERE)}&pair=${encode(TUNNEL)}`, [HERE, TUNNEL]],
    ["as macOS's open rewrites it", `#pair=${HERE.replace("#", "%23")}`, [HERE]],
    [
      "several, percent-encoded",
      `#pair=${encode(HERE)}&pair=${encode(TUNNEL)}&pair=${encode(CONNECT)}`,
      [HERE, TUNNEL, CONNECT],
    ],
    ["several, as printed", `#pair=${HERE}&pair=${TUNNEL}`, [HERE, TUNNEL]],
    [
      "several, as macOS's open rewrites them",
      `#pair=${HERE.replace("#", "%23")}&pair=${TUNNEL.replace("#", "%23")}`,
      [HERE, TUNNEL],
    ],
    ["a list encoded as one value", `#pair=${encode(`${HERE}&pair=${TUNNEL}`)}`, [HERE, TUNNEL]],
    ["one repeated", `#pair=${encode(HERE)}&pair=${HERE}`, [HERE]],
    ["one with an empty neighbor", `#pair=&pair=${encode(HERE)}&pair=`, [HERE]],
    ["a stray percent sign", "#pair=100%zz%41", ["100%zz%41"]],
    ["an empty link", "#pair=", []],
    ["the site's own route", "#/", []],
    ["no hash", "", []],
  ])("reads %s", (_, hash, links) => {
    expect(readAgentPairingLinks(hash)).toEqual(links);
  });
});

function addressBar(hash: string, search = "?year=2026") {
  const target = new EventTarget();
  const location = { hash, pathname: "/", search };
  const bar: AddressBar = {
    location,
    history: {
      state: { key: "kept" },
      replaceState: (_state, _unused, url) => {
        const next = new URL(String(url), "https://site.test");
        location.search = next.search;
        location.hash = next.hash;
      },
    },
    addEventListener: target.addEventListener.bind(target),
  };
  return {
    bar,
    location,
    /** Follows a pasted address the way a browser does: popstate, then hashchange. */
    paste: (next: string) => {
      location.hash = next;
      target.dispatchEvent(new Event("popstate"));
      target.dispatchEvent(new Event("hashchange"));
    },
  };
}

describe("readAgentPairingUrl", () => {
  it.each([
    ["a single wrapped hash URL", `https://t3-wrapped.vercel.app/#pair=${encode(HERE)}`, [HERE]],
    [
      "a quoted multi-computer wrapped URL",
      `"https://t3-wrapped.vercel.app/#pair=${encode(HERE)}&pair=${encode(TUNNEL)}"`,
      [HERE, TUNNEL],
    ],
    [
      "a wrapped query URL",
      `https://t3-wrapped.vercel.app/?pair=${encode(HERE)}&pair=${encode(CONNECT)}`,
      [HERE, CONNECT],
    ],
    ["an unencoded wrapped query URL", `https://t3-wrapped.vercel.app/?pair=${HERE}`, [HERE]],
    ["a wrapped hash-router URL", `https://t3-wrapped.vercel.app/#/?pair=${encode(HERE)}`, [HERE]],
    ["a direct T3 Code pairing link", HERE, []],
    ["a bare pairing code", "WHNVE38QDMRJ", []],
    ["a T3 Connect MCP URL", "https://prod-ab12.t3coderelay.com/mcp", []],
    [
      "a hosted app pairing link",
      `https://app.t3.codes/pair?host=${encode("https://prod-ab12.t3coderelay.com")}#token=ABCD2345EFGH`,
      [],
    ],
  ])("unwraps %s", (_, input, links) => {
    expect(readAgentPairingUrl(input)).toEqual(links);
  });
});

describe("takeAgentLinks", () => {
  it("takes the links the page opened with out of its address", () => {
    const { bar, location } = addressBar(`#pair=${encode(HERE)}&pair=${encode(TUNNEL)}`);
    const onLinks = vi.fn();
    takeAgentLinks(bar, onLinks);
    expect(onLinks.mock.calls).toEqual([[[HERE, TUNNEL]]]);
    expect(location.hash).toBe("");
  });

  it("takes links pasted into an open tab once, before the router sees them", () => {
    const { bar, location, paste } = addressBar("#/");
    const onLinks = vi.fn();
    takeAgentLinks(bar, onLinks);
    const router = vi.fn();
    bar.addEventListener("popstate", () => router(location.hash));

    paste(`#pair=${encode(TUNNEL)}`);
    expect(onLinks.mock.calls).toEqual([[[TUNNEL]]]);
    expect(location.hash).toBe("");
    expect(router).not.toHaveBeenCalled();

    paste("#/");
    expect(router).toHaveBeenCalledWith("#/");
    expect(onLinks).toHaveBeenCalledTimes(1);
  });

  it("clears an address with no link in it rather than leave an unknown route", () => {
    const { bar, location } = addressBar("#pair=");
    const onLinks = vi.fn();
    takeAgentLinks(bar, onLinks);
    expect(location.hash).toBe("");
    expect(onLinks).not.toHaveBeenCalled();
  });

  it("takes links out of query parameters while keeping other query params and route hash", () => {
    const { bar, location } = addressBar(
      "#/",
      `?year=2026&pair=${encode(HERE)}&pair=${encode(TUNNEL)}`,
    );
    const onLinks = vi.fn();
    takeAgentLinks(bar, onLinks);
    expect(onLinks.mock.calls).toEqual([[[HERE, TUNNEL]]]);
    expect(location.search).toBe("?year=2026");
    expect(location.hash).toBe("#/");
  });

  it("reattaches an unencoded #token= hash when an agent used ?pair=", () => {
    const { bar, location } = addressBar("#token=ABCD2345EFGH", "?pair=http://127.0.0.1:3773/pair");
    const onLinks = vi.fn();
    takeAgentLinks(bar, onLinks);
    expect(onLinks.mock.calls).toEqual([[[HERE]]]);
    expect(location.search).toBe("");
    expect(location.hash).toBe("");
  });
});

describe("createAgentLinks", () => {
  const ok = (label: string): AgentLinkResult => ({ label, error: null });
  const statuses = (links: ReturnType<typeof createAgentLinks>) =>
    links.getSnapshot().map(({ link, status }) => [link, status]);

  it("connects links one at a time, and one failing leaves the rest alone", async () => {
    const links = createAgentLinks();
    links.add([HERE, TUNNEL, CONNECT]);
    let running = 0;
    const order: string[] = [];
    await links.run(async (link) => {
      running += 1;
      order.push(link);
      expect(running).toBe(1);
      await Promise.resolve();
      running -= 1;
      return link === TUNNEL ? { label: null, error: "Couldn't reach it." } : ok("Mac");
    });
    expect(order).toEqual([HERE, TUNNEL, CONNECT]);
    expect(statuses(links)).toEqual([
      [HERE, "connected"],
      [TUNNEL, "failed"],
      [CONNECT, "connected"],
    ]);
    expect(links.getSnapshot()[1]?.error).toBe("Couldn't reach it.");
  });

  it("spends each code once when it is started twice", async () => {
    const settled = vi.fn();
    const links = createAgentLinks(settled);
    links.add([HERE]);
    const connect = vi.fn(async () => ok("Mac"));
    await Promise.all([links.run(connect), links.run(connect)]);
    await links.run(connect);
    expect(connect).toHaveBeenCalledTimes(1);
    expect(settled).toHaveBeenCalledExactlyOnceWith(links.getSnapshot());
  });

  it("picks up links that arrive while others connect", async () => {
    const links = createAgentLinks();
    links.add([HERE]);
    await links.run(async (link) => {
      if (link === HERE) links.add([HERE, TUNNEL]);
      return ok(link);
    });
    expect(statuses(links)).toEqual([
      [HERE, "connected"],
      [TUNNEL, "connected"],
    ]);
  });

  it("keeps going when connecting throws", async () => {
    const links = createAgentLinks();
    links.add([HERE, TUNNEL]);
    await links.run(async (link) => {
      if (link === HERE) throw new Error("broken");
      return ok("Mac");
    });
    expect(statuses(links)).toEqual([
      [HERE, "failed"],
      [TUNNEL, "connected"],
    ]);
  });

  it("tries only the failed links again", async () => {
    const links = createAgentLinks();
    links.add([HERE, TUNNEL]);
    await links.run(async (link) => (link === TUNNEL ? { label: null, error: "No." } : ok("Mac")));
    links.retry();
    expect(statuses(links)).toEqual([[TUNNEL, "waiting"]]);
    await links.run(async () => ok("devbox"));
    expect(statuses(links)).toEqual([[TUNNEL, "connected"]]);
  });

  it("starts over with the next batch", async () => {
    const links = createAgentLinks();
    links.add([HERE]);
    await links.run(async () => ({ label: null, error: "No." }));
    links.add([TUNNEL]);
    expect(statuses(links)).toEqual([[TUNNEL, "waiting"]]);
  });
});
