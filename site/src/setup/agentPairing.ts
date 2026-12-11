const PAIR_HASH_PREFIX = /^#(?:\/(?:\?)?)?pair=/u;
const TOKEN_HASH_PREFIX = "#token=";

const decoded = (value: string) => {
  let current = value;
  for (let pass = 0; pass < 2; pass += 1) {
    if (!/%[0-9A-Fa-f]{2}/u.test(current)) break;
    try {
      const next = decodeURIComponent(current);
      if (next === current) break;
      current = next;
    } catch {
      break;
    }
  }
  return current;
};

const uniqueLinks = (values: readonly string[]): readonly string[] => [
  ...new Set(
    values
      .flatMap((value) => decoded(value.trim()).split("&pair="))
      .map((link) => link.trim())
      .filter((link) => link !== ""),
  ),
];

/**
 * The pairing links in a `#pair=<link>&pair=<link>` address (also tolerating `#/pair=` and
 * `#/?pair=`), in order and once each. Agents paste a link as `t3 pair` prints it, with its own
 * `#token=`, or percent-encoded (even double-encoded), and macOS's `open` turns an inner `#` into
 * `%23`.
 */
export function readAgentPairingLinks(hash: string): readonly string[] {
  const match = PAIR_HASH_PREFIX.exec(hash);
  if (!match) return [];
  return uniqueLinks(hash.slice(match[0].length).split("&pair="));
}

function readAgentPairingSearch(
  search: string,
  hash: string,
): { readonly links: readonly string[]; readonly consumedHash: boolean } {
  const params = new URLSearchParams(search);
  const raw = params.getAll("pair");
  if (raw.length === 0) return { links: [], consumedHash: false };
  const links = uniqueLinks(raw);
  // An unencoded `?pair=http://127.0.0.1:3773/pair#token=...` splits `#token=...` into `hash`.
  if (links.length === 1 && hash.startsWith(TOKEN_HASH_PREFIX) && !links[0]!.includes("#")) {
    return { links: [`${links[0]}${hash}`], consumedHash: true };
  }
  return { links, consumedHash: false };
}

/**
 * Unwraps pairing links when someone pastes a full Wrapped agent URL (such as
 * `https://t3-wrapped.vercel.app/#pair=...` or `?pair=...`) into the manual setup field, even if
 * wrapped in quotes or angle brackets. Returns `[]` for direct T3 Code links and bare codes.
 */
export function readAgentPairingUrl(raw: string): readonly string[] {
  const trimmed = raw
    .trim()
    .replace(/^["'<]+|["'>]+$/gu, "")
    .trim();
  if (!trimmed) return [];
  if (PAIR_HASH_PREFIX.test(trimmed)) return readAgentPairingLinks(trimmed);
  const parsed = URL.parse(trimmed);
  if (!parsed || (parsed.protocol !== "http:" && parsed.protocol !== "https:")) return [];
  const fromHash = readAgentPairingLinks(parsed.hash);
  if (fromHash.length > 0) return fromHash;
  return readAgentPairingSearch(parsed.search, parsed.hash).links;
}

/** The parts of a browser window that pairing links arrive through. */
export interface AddressBar extends Pick<EventTarget, "addEventListener"> {
  readonly location: Pick<Location, "hash" | "pathname" | "search">;
  readonly history: Pick<History, "state" | "replaceState">;
}

/**
 * Takes pairing links out of the page's address (`#pair=` or `?pair=`), now and whenever one is
 * pasted into an open tab, so their codes don't linger there. Call it before the router exists: a
 * pasted link reaches both as `popstate`, and the first to listen can keep it from the router,
 * which knows no such route.
 */
export function takeAgentLinks(bar: AddressBar, onLinks: (links: readonly string[]) => void) {
  const take = (event?: Event) => {
    const { hash, pathname, search } = bar.location;
    if (PAIR_HASH_PREFIX.test(hash)) {
      event?.stopImmediatePropagation();
      bar.history.replaceState(bar.history.state, "", pathname + search);
      const links = readAgentPairingLinks(hash);
      if (links.length > 0) onLinks(links);
      return;
    }
    const params = new URLSearchParams(search);
    if (!params.has("pair")) return;
    event?.stopImmediatePropagation();
    const { links, consumedHash } = readAgentPairingSearch(search, hash);
    params.delete("pair");
    const nextSearch = params.size > 0 ? `?${params.toString()}` : "";
    const nextHash = consumedHash ? "" : hash;
    bar.history.replaceState(bar.history.state, "", pathname + nextSearch + nextHash);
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
export function createAgentLinks(
  /** Told how each batch ended. */
  onSettled: (links: readonly AgentLink[]) => void = () => {},
) {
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
      let tried = 0;
      try {
        for (
          let next = links.find(({ status }) => status === "waiting");
          next !== undefined;
          next = links.find(({ status }) => status === "waiting")
        ) {
          const { link } = next;
          tried += 1;
          update(link, { status: "connecting" });
          const result = await connect(link).catch((cause: unknown): AgentLinkResult => ({
            label: null,
            error: String(cause),
          }));
          update(link, { ...result, status: result.error === null ? "connected" : "failed" });
        }
        if (tried > 0) onSettled(links);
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
