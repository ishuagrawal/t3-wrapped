const PAIR_PREFIX = "#pair=";

const decoded = (value: string) => {
  try {
    return /%[0-9A-Fa-f]{2}/u.test(value) ? decodeURIComponent(value) : value;
  } catch {
    return value;
  }
};

/**
 * The pairing links in a `#pair=<link>&pair=<link>` address, in order and once each. Agents paste
 * a link as `t3 pair` prints it, with its own `#token=`, or percent-encoded, and macOS's `open`
 * turns that inner `#` into `%23`.
 */
export function readAgentPairingLinks(hash: string): readonly string[] {
  if (!hash.startsWith(PAIR_PREFIX)) return [];
  return [
    ...new Set(
      hash
        .slice(PAIR_PREFIX.length)
        .split("&pair=")
        // A list encoded as one value splits only once it is decoded.
        .flatMap((value) => decoded(value.trim()).split("&pair="))
        .map((link) => link.trim())
        .filter((link) => link !== ""),
    ),
  ];
}

/** The parts of a browser window that pairing links arrive through. */
export interface AddressBar extends Pick<EventTarget, "addEventListener"> {
  readonly location: Pick<Location, "hash" | "pathname" | "search">;
  readonly history: Pick<History, "state" | "replaceState">;
}

/**
 * Takes pairing links out of the page's address, now and whenever one is pasted into an open tab,
 * so their codes don't linger there. Call it before the router exists: a pasted link reaches both
 * as `popstate`, and the first to listen can keep it from the router, which knows no such route.
 */
export function takeAgentLinks(bar: AddressBar, onLinks: (links: readonly string[]) => void) {
  const take = (event?: Event) => {
    const { hash, pathname, search } = bar.location;
    if (!hash.startsWith(PAIR_PREFIX)) return;
    event?.stopImmediatePropagation();
    bar.history.replaceState(bar.history.state, "", pathname + search);
    const links = readAgentPairingLinks(hash);
    if (links.length > 0) onLinks(links);
  };
  take();
  bar.addEventListener("popstate", take);
  bar.addEventListener("hashchange", take);
}

/** One link an agent gave, and what came of it. */
export interface AgentLink {
  readonly link: string;
  readonly status: "waiting" | "connecting" | "connected" | "failed";
  /** The computer's own name, once it has answered. */
  readonly label: string | null;
  /** Why it failed, worded for the visitor. */
  readonly error: string | null;
}

export type AgentLinkResult = Pick<AgentLink, "label" | "error">;

const inFlight = ({ status }: AgentLink) => status === "waiting" || status === "connecting";

/**
 * The links an agent gave, connected one at a time. It lives outside the page's panels, which come
 * and go as the first computer connects, so each link's result is still there to show.
 */
export function createAgentLinks() {
  let links: readonly AgentLink[] = [];
  let running = false;
  const listeners = new Set<() => void>();
  const set = (next: readonly AgentLink[]) => {
    links = next;
    for (const listener of listeners) listener();
  };
  const update = (link: string, change: Partial<AgentLink>) =>
    set(links.map((entry) => (entry.link === link ? { ...entry, ...change } : entry)));
  const waiting = (link: string): AgentLink => ({
    link,
    status: "waiting",
    label: null,
    error: null,
  });

  return {
    getSnapshot: () => links,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** Queues links. Ones given after a batch has finished start another. */
    add: (added: readonly string[]) => {
      const current = links.some(inFlight) ? links : [];
      const known = new Set(current.map(({ link }) => link));
      set([...current, ...added.filter((link) => !known.has(link)).map(waiting)]);
    },
    /** Connects every waiting link in turn; one failing doesn't stop the rest. */
    run: async (connect: (link: string) => Promise<AgentLinkResult>) => {
      if (running) return;
      running = true;
      try {
        for (
          let next = links.find(({ status }) => status === "waiting");
          next !== undefined;
          next = links.find(({ status }) => status === "waiting")
        ) {
          const { link } = next;
          update(link, { status: "connecting" });
          const result = await connect(link).catch((cause: unknown): AgentLinkResult => ({
            label: null,
            error: String(cause),
          }));
          update(link, { ...result, status: result.error === null ? "connected" : "failed" });
        }
      } finally {
        running = false;
      }
    },
    /** Tries the links that failed again. A code that was never spent still works. */
    retry: () =>
      set(links.filter(({ status }) => status === "failed").map(({ link }) => waiting(link))),
    dismiss: () => set([]),
  };
}
