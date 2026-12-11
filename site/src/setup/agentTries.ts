/** How connecting through the visitor's T3 agent has gone, until something connects. */
export interface AgentTries {
  /** Tries that left a computer out, or that the visitor gave up on and asked again. */
  readonly failed: number;
  /** When the agent was last asked, until something comes of it. */
  readonly askedAt: number | null;
}

const KEY = "wrapped-agent-tries";
const NONE: AgentTries = { failed: 0, askedAt: null };
/** Asking again sooner than this is a slip, not a sign that asking didn't work. */
const SLIP = 60_000;
/** Trouble from long ago says nothing about today's try. */
const KEPT_FOR = 24 * 60 * 60_000;

/**
 * Counts tries in this browser's storage, since the agent opens the page in a new tab, which would
 * otherwise know nothing of the tries before it.
 */
export function createAgentTries(
  storage: () => Pick<Storage, "getItem" | "setItem" | "removeItem">,
  now: () => number = Date.now,
) {
  const read = (): AgentTries => {
    try {
      const { failed, askedAt, at } = JSON.parse(storage().getItem(KEY) ?? "null") ?? {};
      if (typeof failed !== "number" || typeof at !== "number" || now() - at > KEPT_FOR) {
        return NONE;
      }
      return { failed, askedAt: typeof askedAt === "number" ? askedAt : null };
    } catch {
      return NONE;
    }
  };
  let tries = read();
  const listeners = new Set<() => void>();
  const show = (next: AgentTries) => {
    tries = next;
    for (const listener of listeners) listener();
  };
  const save = (next: AgentTries) => {
    try {
      if (next === NONE) storage().removeItem(KEY);
      else storage().setItem(KEY, JSON.stringify({ ...next, at: now() }));
    } catch {
      // Without storage, this tab still counts its own.
    }
    show(next);
  };
  return {
    getSnapshot: () => tries,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** Catches up with what another tab counted. */
    refresh: () => show(read()),
    asked: () => {
      const gaveUp = tries.askedAt !== null && now() - tries.askedAt > SLIP;
      save({ failed: tries.failed + (gaveUp ? 1 : 0), askedAt: now() });
    },
    failed: () => save({ failed: tries.failed + 1, askedAt: null }),
    connected: () => save(NONE),
  };
}
