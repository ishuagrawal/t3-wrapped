import { UsageDay, type UsageProviderKind, type UsageSummary } from "@t3tools/contracts";

import { PROVIDER_PRESENTATION } from "../../t3code/components/usage/usageProviders";
import { modelFamily, modelNamer, type ModelNamer } from "./modelNames";

const DAY = 86_400_000;
const WORDS_PER_TOKEN = 0.75;
const WORDS_PER_NOVEL = 90_000;
const MILESTONES = [10, 50, 100, 250, 500, 1_000, 2_500, 5_000, 10_000];

const pad = (value: number) => String(value).padStart(2, "0");
const localDay = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

export function wrappedWindow(year: number, now: Date) {
  return {
    sinceDay: UsageDay.make(`${year}-01-01`),
    untilDay: UsageDay.make(year === now.getFullYear() ? localDay(now) : `${year}-12-31`),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    resolution: "day" as const,
  };
}

/** One reason the story may leave activity out, named by what the reader would fix. */
export type WrappedGap =
  | { readonly kind: "access" | "unread" | "refreshing"; readonly provider: UsageProviderKind }
  | { readonly kind: "unreported" | "outdated" | "threads"; readonly machine: string }
  /** The machine couldn't be reached, so what it last reported stands in. */
  | { readonly kind: "snapshot"; readonly machine: string; readonly savedAt: string };

export interface WrappedGapInput {
  readonly environments: readonly {
    readonly environmentId: string;
    readonly label: string;
    readonly summary: Pick<UsageSummary, "sources" | "accessRequests"> | null;
    /** Still waiting on a read, such as the fresh one that follows a cached scan. */
    readonly isPending: boolean;
    readonly error: string | null;
  }[];
  readonly contractMismatches: readonly { readonly environmentId: string }[];
  readonly history: readonly {
    readonly environmentId: string;
    readonly label: string;
    readonly complete: boolean;
  }[];
  /** When each machine that can't be reached last reported, as ISO text, if that stands in for it. */
  readonly unreachable?: ReadonlyMap<string, string>;
}

/**
 * Every reason the reads may have left activity out, deduplicated. A `missing` source is a folder
 * that does not exist, so it holds none; one the server cannot read comes back `partial`.
 */
export function activityGaps(input: WrappedGapInput): readonly WrappedGap[] {
  const gaps = new Map<string, WrappedGap>();
  const add = (gap: WrappedGap) =>
    gaps.set(`${gap.kind}:${"provider" in gap ? gap.provider : gap.machine}`, gap);
  const silent = new Set<string>();
  for (const { environmentId, label, summary, error } of input.environments) {
    const savedAt = input.unreachable?.get(environmentId);
    if (savedAt !== undefined) {
      add({ kind: "snapshot", machine: label, savedAt });
    } else if (summary === null || error !== null) {
      silent.add(environmentId);
      add({ kind: "unreported", machine: label });
    }
  }
  for (const { environmentId } of input.contractMismatches) {
    const label = input.environments.find(
      (environment) => environment.environmentId === environmentId,
    )?.label;
    if (label !== undefined && !silent.has(environmentId))
      add({ kind: "outdated", machine: label });
  }
  for (const { summary, isPending } of input.environments) {
    for (const { provider } of summary?.accessRequests ?? []) add({ kind: "access", provider });
    for (const { fingerprint, status, refreshing } of summary?.sources ?? []) {
      if (status === "partial" || status === "failed") {
        add({ kind: "unread", provider: fingerprint.provider });
      } else if (refreshing === true && !isPending) {
        add({ kind: "refreshing", provider: fingerprint.provider });
      }
    }
  }
  for (const { environmentId, label, complete } of input.history) {
    if (!complete && !silent.has(environmentId)) add({ kind: "threads", machine: label });
  }
  return [...gaps.values()];
}

export interface WrappedUsageInput {
  readonly totalTokens: number;
  readonly outputTokens: number;
  readonly uncachedInputTokens: number;
  readonly cachedInputTokens: number;
  readonly cacheCreationTokens: number;
  readonly reasoningTokens: number;
  readonly costUsd: number;
  readonly cacheSavingsUsd: number;
  readonly sessions: number;
  readonly daily: readonly {
    readonly day: string;
    readonly totalTokens: number;
    readonly byProvider?: ReadonlyMap<UsageProviderKind, { readonly totalTokens: number }>;
  }[];
  readonly models: readonly {
    readonly provider: UsageProviderKind;
    readonly model: string;
    readonly totalTokens: number;
    readonly costUsd: number;
    readonly tokens: { readonly outputTokens: number };
  }[];
  readonly providers: readonly {
    readonly provider: UsageProviderKind;
    readonly totalTokens: number;
  }[];
}

export interface WrappedThreadInput {
  readonly id: string;
  /** The top-level thread a subagent works for; its own id otherwise. */
  readonly rootId: string;
  /** The thread that started this one, for subagents and forks. */
  readonly parentId: string | null;
  /** The provider instance the thread ran on, such as `claudeAgent` or `codex`. */
  readonly agent: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly projectKey: string;
  readonly projectTitle: string;
  /** The machine (environment) it ran on. */
  readonly machineKey: string;
  readonly machineTitle: string;
  /** Started from the T3 Code phone app. */
  readonly fromPhone: boolean;
  /**
   * Brought in from elsewhere rather than started here: old v1 history, a session an agent
   * imported, or the copy of a thread handed off from another machine, which that machine counts.
   */
  readonly imported: boolean;
  /** The machine that sent this thread here: a delegation or a linked workflow step. */
  readonly sentFrom: string | null;
  /** Each time this thread moved to another machine, from the machine it left. */
  readonly moves: readonly { readonly from: string; readonly to: string }[];
  readonly title: string;
  readonly items: number;
  readonly kind: "thread" | "subagent" | "fork" | "internal";
  readonly model: string;
  readonly pullRequests: readonly WrappedPullRequestInput[];
}

/** A linked pull request; the details are null when it was never synced. */
export interface WrappedPullRequestInput {
  /** One pull request can be linked from several threads, such as a fork and its source. */
  readonly key: string;
  readonly state: "open" | "closed" | "merged" | "unknown";
  readonly title: string | null;
  readonly additions: number | null;
  readonly deletions: number | null;
  readonly mergedAt: string | null;
}

/**
 * What the year's merged pull requests add up to, and where each one landed in the year. A merge
 * missing its time lands when its thread last changed, and one past the year lands at its end.
 */
function shippedStats(threads: readonly WrappedThreadInput[], year: number) {
  const from = new Date(year, 0, 1).getTime();
  const to = new Date(year + 1, 0, 1).getTime();
  const months = Array.from({ length: 12 }, () => 0);
  const landings: {
    at: number;
    lines: number | null;
    additions: number | null;
    deletions: number | null;
    title: string;
  }[] = [];
  const waits: number[] = [];
  let additions = 0;
  let deletions = 0;
  let biggest: { title: string; additions: number; deletions: number } | null = null;
  const seen = new Set<string>();
  for (const thread of threads) {
    if (thread.kind === "subagent" || thread.kind === "internal") continue;
    for (const pullRequest of thread.pullRequests) {
      if (pullRequest.state !== "merged" || seen.has(pullRequest.key)) continue;
      seen.add(pullRequest.key);
      const mergedAt = Date.parse(pullRequest.mergedAt ?? thread.updatedAt);
      if (!Number.isFinite(mergedAt)) continue;
      const when = Math.min(to - 1, Math.max(from, mergedAt));
      months[new Date(when).getMonth()]! += 1;
      const known = pullRequest.additions !== null || pullRequest.deletions !== null;
      const added = pullRequest.additions ?? 0;
      const removed = pullRequest.deletions ?? 0;
      const title = pullRequest.title ?? thread.title;
      landings.push({
        at: (when - from) / (to - from),
        lines: known ? added + removed : null,
        additions: pullRequest.additions,
        deletions: pullRequest.deletions,
        title,
      });
      additions += added;
      deletions += removed;
      if (pullRequest.mergedAt !== null) {
        const wait = (mergedAt - Date.parse(thread.createdAt)) / DAY;
        if (wait >= 0) waits.push(wait);
      }
      if (known && title && (!biggest || added + removed > biggest.additions + biggest.deletions)) {
        biggest = { title, additions: added, deletions: removed };
      }
    }
  }
  waits.sort((a, b) => a - b);
  return {
    additions,
    deletions,
    months,
    landings: landings.toSorted((a, b) => a.at - b.at),
    biggest,
    medianDaysToMerge: waits.length > 0 ? waits[Math.floor(waits.length / 2)]! : null,
  };
}

interface WrappedMoment {
  readonly title: string;
  readonly at: string;
  readonly project: string;
}

/** Provider commands and placeholders make poor keepsakes; they read as no title at all. */
function keepsakeTitle(title: string) {
  const text = title
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text === "New thread" || text.startsWith("/") ? "" : text;
}

const peak = (totals: readonly number[]) => {
  const value = Math.max(...totals);
  return value > 0 ? { index: totals.indexOf(value), value } : null;
};

const moment = (thread: WrappedThreadInput): WrappedMoment => ({
  title: keepsakeTitle(thread.title),
  at: thread.createdAt,
  project: thread.projectTitle,
});

function activityStats(inputs: readonly WrappedThreadInput[], year: number, nameOf: ModelNamer) {
  const hours = Array.from({ length: 24 }, () => 0);
  const perDay = new Map<string, { threads: number; subagents: number }>();
  const machines = new Map<
    string,
    { key: string; title: string; threads: number; starts: number[] }
  >();
  const machineLinks = new Map<string, { from: string; to: string; threads: number }>();
  const yearStart = new Date(year, 0, 1).getTime();
  const yearLength = new Date(year + 1, 0, 1).getTime() - yearStart;
  const linkMachines = (from: string, to: string) => {
    if (from === to) return;
    const key = `${from}\0${to}`;
    const link = machineLinks.get(key) ?? { from, to, threads: 0 };
    link.threads += 1;
    machineLinks.set(key, link);
  };
  let phoneThreads = 0;
  const projects = new Map<
    string,
    {
      key: string;
      title: string;
      threads: number;
      items: number;
      firstAt: string;
      days: Set<string>;
    }
  >();
  const byId = new Map<string, WrappedThreadInput>();
  const routes = new Map<
    string,
    { from: string; to: string; count: number; crossAgent: boolean }
  >();
  let handedOff = 0;
  let crossAgent = 0;
  const models = new Map<string, number>();

  interface PreparedThread {
    readonly thread: WrappedThreadInput;
    readonly created: Date;
    readonly createdMs: number;
    readonly day: string;
    readonly cleanTitle: string;
  }

  const ordered: PreparedThread[] = [];
  for (const thread of inputs) {
    byId.set(thread.id, thread);
    const created = new Date(thread.createdAt);
    if (created.getFullYear() !== year) continue;
    ordered.push({
      thread,
      created,
      createdMs: created.getTime(),
      day: localDay(created),
      cleanTitle: keepsakeTitle(thread.title),
    });
  }
  ordered.sort((a, b) => a.createdMs - b.createdMs);

  const top: PreparedThread[] = [];
  const titled: PreparedThread[] = [];
  let subagents = 0;
  let items = 0;
  let pullRequests = 0;
  let mergedPullRequests = 0;
  const countedPullRequests = new Set<string>();
  let firstSubagent: WrappedThreadInput | null = null;
  let firstFork: WrappedThreadInput | null = null;
  const subagentRoots = new Set<string>();
  let shippedThreads = 0;
  let localThreads = 0;
  let phoneLocalThreads = 0;

  for (const entry of ordered) {
    const { thread, created, day, cleanTitle } = entry;
    const counts = perDay.get(day) ?? { threads: 0, subagents: 0 };
    perDay.set(day, counts);
    items += thread.items;
    if (thread.sentFrom !== null) linkMachines(thread.sentFrom, thread.machineKey);
    for (const { from, to } of thread.moves) linkMachines(from, to);
    // Every thread counts once, on the machine it ran on, whatever its kind.
    const machine = machines.get(thread.machineKey) ?? {
      key: thread.machineKey,
      title: thread.machineTitle,
      threads: 0,
      starts: [],
    };
    machines.set(thread.machineKey, machine);
    if (!thread.imported) {
      machine.threads += 1;
      machine.starts.push((entry.createdMs - yearStart) / yearLength);
      if (thread.fromPhone) phoneThreads += 1;
    }
    if (thread.kind === "subagent") {
      subagents += 1;
      subagentRoots.add(thread.rootId);
      counts.subagents += 1;
      firstSubagent ??= thread;
      const parent = thread.parentId ? byId.get(thread.parentId) : undefined;
      if (!parent?.model || !thread.model) continue;
      const from = nameOf(parent.model, parent.agent);
      const to = nameOf(thread.model, thread.agent);
      const otherAgent = parent.agent !== thread.agent;
      if (from === to && !otherAgent) continue;
      handedOff += 1;
      if (otherAgent) crossAgent += 1;
      if (from === to) continue;
      const route = routes.get(`${from}\0${to}`) ?? { from, to, count: 0, crossAgent: false };
      route.count += 1;
      route.crossAgent ||= otherAgent;
      routes.set(`${from}\0${to}`, route);
      continue;
    }
    if (thread.kind === "internal") continue;
    top.push(entry);
    if (cleanTitle) titled.push(entry);
    counts.threads += 1;
    if (thread.kind === "fork") firstFork ??= thread;
    if (thread.model) {
      const name = nameOf(thread.model, thread.agent);
      models.set(name, (models.get(name) ?? 0) + 1);
    }
    const hour = created.getHours();
    hours[hour] = (hours[hour] ?? 0) + 1;
    for (const pullRequest of thread.pullRequests) {
      if (countedPullRequests.has(pullRequest.key)) continue;
      countedPullRequests.add(pullRequest.key);
      pullRequests += 1;
      if (pullRequest.state === "merged") mergedPullRequests += 1;
    }
    if (thread.pullRequests.some((pullRequest) => pullRequest.state === "merged")) {
      shippedThreads += 1;
    }
    if (!thread.imported) {
      localThreads += 1;
      if (thread.fromPhone) phoneLocalThreads += 1;
    }
    const project = projects.get(thread.projectKey) ?? {
      key: thread.projectKey,
      title: thread.projectTitle,
      threads: 0,
      items: 0,
      firstAt: thread.createdAt,
      days: new Set<string>(),
    };
    project.threads += 1;
    project.items += thread.items;
    project.days.add(day);
    projects.set(thread.projectKey, project);
  }

  const threads = top.length;
  const inHours = (from: number, to: number) =>
    hours.reduce((sum, count, hour) => sum + (hour >= from && hour < to ? count : 0), 0);
  const night = inHours(22, 24) + inHours(0, 5);
  const dayparts = [
    { part: "morning" as const, threads: inHours(5, 12) },
    { part: "afternoon" as const, threads: inHours(12, 17) },
    { part: "evening" as const, threads: inHours(17, 22) },
    { part: "night" as const, threads: night },
  ];

  const dayTitles = new Map<string, string[]>();
  for (const entry of titled.toSorted((a, b) => b.thread.items - a.thread.items)) {
    const titles = dayTitles.get(entry.day) ?? [];
    if (titles.length < 3) titles.push(entry.cleanTitle);
    dayTitles.set(entry.day, titles);
  }

  const milestone = MILESTONES.findLast((count) => count <= threads);
  const tickerStep = Math.max(1, titled.length / 14);
  const reel = [
    ...new Set(
      Array.from(
        { length: Math.min(titled.length, 14) },
        (_, index) => titled[Math.floor(index * tickerStep)]!.cleanTitle,
      ),
    ),
  ];

  return {
    threads,
    subagents,
    /** Threads that ran at least one subagent. */
    subagentThreads: top.filter(({ thread }) => subagentRoots.has(thread.id)).length,
    /** Threads with at least one merged pull request. */
    shippedThreads,
    /** Threads started on this install (not imported), and how many of those came from the phone. */
    localThreads,
    phoneLocalThreads,
    items,
    pullRequests,
    mergedPullRequests,
    perDay,
    first: titled[0] ? moment(titled[0].thread) : top[0] ? moment(top[0].thread) : null,
    latest: titled.at(-1) ? moment(titled.at(-1)!.thread) : null,
    firstSubagent: firstSubagent ? moment(firstSubagent) : null,
    firstFork: firstFork ? moment(firstFork) : null,
    milestone:
      milestone !== undefined && top[milestone - 1]
        ? { count: milestone, ...moment(top[milestone - 1]!.thread) }
        : null,
    dayTitles,
    /** Subagents that ran on another model or agent than the thread that started them. */
    delegation: {
      handedOff,
      crossAgent,
      routes: [...routes.values()].toSorted((a, b) => b.count - a.count),
    },
    hours,
    peakHour: peak(hours),
    dayparts,
    topDaypart: dayparts.toSorted((a, b) => b.threads - a.threads)[0]?.part ?? "morning",
    nightShare: threads > 0 ? night / threads : 0,
    projects: [...projects.values()]
      .toSorted((a, b) => b.threads - a.threads)
      .map(({ days, ...project }) => ({ ...project, days: days.size })),
    // A machine that only received work still gets a place, so its link has somewhere to land.
    machines: [...machines.values()]
      .filter(
        ({ key, threads }) =>
          threads > 0 ||
          [...machineLinks.values()].some(({ from, to }) => from === key || to === key),
      )
      .toSorted((a, b) => b.threads - a.threads),
    /** Threads one machine sent to another this year, between machines this year's threads name. */
    machineLinks: [...machineLinks.values()]
      .filter(({ from, to }) => machines.has(from) && machines.has(to))
      .toSorted((a, b) => b.threads - a.threads),
    phoneThreads,
    threadModels: [...models]
      .toSorted((a, b) => b[1] - a[1])
      .map(([model, count]) => ({ model, threads: count })),
    reel,
  };
}

/** Effective model families (1 ÷ the sum of squared shares) a year needs for the Polyglot. */
const POLYGLOT_MODELS = 2;

/** The share of the work that counts a model family on the Polyglot's chip. */
export const POLYGLOT_CHIP_SHARE = 0.1;

/** Threads a year needs before its thread-share badges can be earned. */
const BADGE_MIN_THREADS = 20;

/** One row per model and provider, however many IDs the model was recorded under. */
function modelTotals(rows: WrappedUsageInput["models"], nameOf: ModelNamer) {
  const totals = new Map<string, WrappedUsageInput["models"][number]>();
  for (const { provider, totalTokens, costUsd, tokens, model: id } of rows) {
    const model = nameOf(id, PROVIDER_PRESENTATION[provider].driverKind);
    const key = `${provider}\0${model}`;
    const known = totals.get(key);
    totals.set(key, {
      provider,
      model,
      totalTokens: totalTokens + (known?.totalTokens ?? 0),
      costUsd: costUsd + (known?.costUsd ?? 0),
      tokens: { outputTokens: tokens.outputTokens + (known?.tokens.outputTokens ?? 0) },
    });
  }
  return [...totals.values()];
}

export function wrappedStats(
  usage: WrappedUsageInput,
  threads: readonly WrappedThreadInput[],
  year: number,
  nameOf: ModelNamer = modelNamer([]),
) {
  const start = Date.UTC(year, 0, 1);
  const end = Date.UTC(year + 1, 0, 1);
  const byDay = new Map(usage.daily.map((entry) => [entry.day, entry]));
  const activity = activityStats(threads, year, nameOf);
  const months = Array.from({ length: 12 }, () => 0);
  const weekdays = Array.from({ length: 7 }, () => 0);
  const days: { day: string; tokens: number; threads: number; subagents: number; title: string }[] =
    [];
  const weighByTokens = usage.totalTokens > 0;
  let activeDays = 0;
  let streak = 0;
  let longestStreak = 0;
  let streakEnd: string | null = null;
  let firstDay: string | null = null;
  let peakDay: { day: string; tokens: number; threads: number } | null = null;

  for (let instant = start; instant < end; instant += DAY) {
    const date = new Date(instant);
    const day = date.toISOString().slice(0, 10);
    const entry = byDay.get(day);
    const tokens = entry?.totalTokens ?? 0;
    const counts = activity.perDay.get(day);
    const threadCount = (counts?.threads ?? 0) + (counts?.subagents ?? 0);
    const month = date.getUTCMonth();
    days.push({
      day,
      tokens,
      threads: counts?.threads ?? 0,
      subagents: counts?.subagents ?? 0,
      title: activity.dayTitles.get(day)?.[0] ?? "",
    });
    months[month] = (months[month] ?? 0) + tokens;
    const weekday = (date.getUTCDay() + 6) % 7;
    weekdays[weekday] = (weekdays[weekday] ?? 0) + (weighByTokens ? tokens : threadCount);
    if (tokens === 0 && threadCount === 0) {
      streak = 0;
      continue;
    }
    firstDay ??= day;
    activeDays += 1;
    streak += 1;
    if (streak > longestStreak) {
      longestStreak = streak;
      streakEnd = day;
    }
    const weight = weighByTokens ? tokens : threadCount;
    if (!peakDay || weight > (weighByTokens ? peakDay.tokens : peakDay.threads)) {
      peakDay = { day, tokens, threads: threadCount };
    }
  }

  const rank = <T extends { totalTokens: number }>(entries: readonly T[]) =>
    entries
      .filter((entry) => entry.totalTokens > 0)
      .toSorted((a, b) => b.totalTokens - a.totalTokens);
  const providers = rank(usage.providers);
  const models = rank(modelTotals(usage.models, nameOf));
  const peakMonth = peak(months);
  const typicalDay = activeDays > 0 ? usage.totalTokens / activeDays : 0;
  const topModelShare =
    models.length > 0
      ? (models[0]?.totalTokens ?? 0) / (usage.totalTokens || 1)
      : (activity.threadModels[0]?.threads ?? 0) / (activity.threads || 1);
  const modelCount = Math.max(models.length, activity.threadModels.length);
  const peakDayMultiple = peakDay && typicalDay > 0 ? peakDay.tokens / typicalDay : 0;
  // Each badge is a share of the reader's own year, so it holds without knowing how anyone else
  // codes. Bars sit a little above a typical year, so most readers earn one; thin years can't.
  const enoughThreads = activity.threads >= BADGE_MIN_THREADS;
  const share = (part: number, whole: number) => (whole > 0 ? part / whole : 0);
  const spend = usage.costUsd + usage.cacheSavingsUsd;
  // Who did the writing, by model family. Output tokens follow each call's model through switches
  // and leave out re-read context, which grows with a thread's length; threads stand in otherwise.
  const familiesBy = models.some((row) => row.tokens.outputTokens > 0) ? "output" : "threads";
  const familyWork = new Map<string, number>();
  for (const [name, amount] of familiesBy === "output"
    ? models.map((row) => [row.model, row.tokens.outputTokens] as const)
    : activity.threadModels.map((row) => [row.model, row.threads] as const)) {
    const family = modelFamily(name);
    familyWork.set(family, (familyWork.get(family) ?? 0) + amount);
  }
  const work = [...familyWork.values()].reduce((sum, amount) => sum + amount, 0);
  const familyShares = [...familyWork.values()]
    .map((amount) => share(amount, work))
    .toSorted((a, b) => b - a);
  const effectiveModels = 1 / (familyShares.reduce((sum, part) => sum + part * part, 0) || 1);
  // How far a year got from a badge's bar toward a full 100%, so every badge tops out at 1 and none
  // wins just because its bar leaves more room above it.
  const headroom = (value: number, bar: number) => (value - bar) / (1 - bar);
  const badges = (
    [
      ["orchestrator", share(activity.subagentThreads, activity.threads), 0.3, enoughThreads],
      ["nightowl", activity.nightShare, 0.25, enoughThreads],
      [
        "polyglot",
        effectiveModels,
        POLYGLOT_MODELS,
        enoughThreads || spend >= 10,
        // Headroom in 1 − Σ share², the 0-to-1 measure the effective count is 1 ÷ (1 − it) of.
        1 - POLYGLOT_MODELS / effectiveModels,
      ],
      [
        "remote",
        share(activity.phoneLocalThreads, activity.localThreads),
        0.15,
        activity.localThreads >= BADGE_MIN_THREADS,
      ],
      ["shipper", share(activity.shippedThreads, activity.threads), 0.25, enoughThreads],
      // Harnesses cache on their own: a typical Claude year already saves about 91%.
      ["minmaxer", share(usage.cacheSavingsUsd, spend), 0.95, spend >= 10],
    ] as const
  )
    .map(([kind, value, bar, eligible, margin = headroom(value, bar)]) => ({
      kind,
      share: value,
      earned: eligible && value >= bar,
      margin,
    }))
    .toSorted((a, b) => Number(b.earned) - Number(a.earned) || b.margin - a.margin);
  const badge = badges[0]?.earned ? badges[0].kind : null;
  const wordsWritten = Math.round(usage.outputTokens * WORDS_PER_TOKEN);
  const { perDay: _perDay, dayTitles, ...rest } = activity;
  const busiestDay = peakDay
    ? {
        day: peakDay.day,
        tokens: peakDay.tokens,
        threads: activity.perDay.get(peakDay.day)?.threads ?? 0,
        subagents: activity.perDay.get(peakDay.day)?.subagents ?? 0,
        titles: dayTitles.get(peakDay.day) ?? [],
      }
    : null;

  return {
    ...rest,
    busiestDay,
    days,
    months,
    weekdays,
    peakMonth,
    peakDay,
    peakDayMultiple,
    weekendShare:
      ((weekdays[5] ?? 0) + (weekdays[6] ?? 0)) /
      (weekdays.reduce((sum, value) => sum + value, 0) || 1),
    activeDays,
    firstDay,
    longestStreak,
    streakEnd,
    providers,
    models,
    modelCount,
    topModelShare,
    /** Each model family's share of the work, largest first, as the Polyglot measures it. */
    modelFamilies: { by: familiesBy, shares: familyShares },
    badges,
    /** The earned badge that got furthest from its bar toward 100%, or null when none was earned. */
    badge,
    totalTokens: usage.totalTokens,
    outputTokens: usage.outputTokens,
    reasoningTokens: usage.reasoningTokens,
    cachedTokens: usage.cachedInputTokens,
    uncachedInputTokens: usage.uncachedInputTokens,
    cacheWriteTokens: usage.cacheCreationTokens,
    inputTokens: usage.uncachedInputTokens + usage.cachedInputTokens + usage.cacheCreationTokens,
    wordsWritten,
    wordsRead: Math.round(
      (usage.uncachedInputTokens + usage.cachedInputTokens + usage.cacheCreationTokens) *
        WORDS_PER_TOKEN,
    ),
    novels: wordsWritten / WORDS_PER_NOVEL,
    costUsd: usage.costUsd,
    cacheSavingsUsd: usage.cacheSavingsUsd,
    sessions: usage.sessions,
    shipped: shippedStats(threads, year),
  };
}

export type WrappedStats = ReturnType<typeof wrappedStats>;

const EMPTY_USAGE: WrappedUsageInput = {
  totalTokens: 0,
  outputTokens: 0,
  uncachedInputTokens: 0,
  cachedInputTokens: 0,
  cacheCreationTokens: 0,
  reasoningTokens: 0,
  costUsd: 0,
  cacheSavingsUsd: 0,
  sessions: 0,
  daily: [],
  models: [],
  providers: [],
};

/** Lightweight placeholder stats used while live activity is still loading. */
export const EMPTY_WRAPPED_STATS: WrappedStats = wrappedStats(EMPTY_USAGE, [], 2026);

/** A sample pull request: most are small, a few are large, and some stay open. */
function demoPullRequest(index: number, n: number, createdAt: Date): WrappedPullRequestInput {
  const roll = ((index * 7_919 + n * 104_729) % 1_000) / 1_000;
  const lines = Math.round(10 ** (1.2 + 2.4 * roll ** 1.6));
  const added = Math.round(lines * (0.62 + ((index * 13 + n * 7) % 30) / 100));
  const open = (index + n) % 28 === 0;
  return {
    key: `demo/${index}/${n}`,
    state: open ? "open" : "merged",
    title: null,
    additions: added,
    deletions: lines - added,
    mergedAt: open
      ? null
      : new Date(createdAt.getTime() + (0.3 + ((index * 5 + n) % 9) * 0.45) * DAY).toISOString(),
  };
}

const DEMO_PROJECTS = [
  ["t3code", 0.38],
  ["api-gateway", 0.24],
  ["design-system", 0.16],
  ["infra", 0.1],
  ["dotfiles", 0.07],
  ["side-quest", 0.05],
] as const;
const DEMO_MACHINES = [
  ["MacBook Pro", 0.56],
  ["devbox", 0.31],
  ["Mac mini", 0.13],
] as const;
const DEMO_HOURS = [2, 1, 0, 0, 0, 0, 1, 2, 5, 9, 13, 12, 7, 8, 11, 12, 9, 6, 4, 5, 8, 10, 8, 4];
const DEMO_MODELS = [
  ["claude", "claude-sonnet-5-5", 0.74, 11.6],
  ["codex", "gpt-6.1-sol", 1, 6.4],
  ["claude", "claude-opus-5-5", 0.26, 37.6],
  ["opencode", "gemini-4-neon", 1, 1.6],
] as const satisfies readonly (readonly [UsageProviderKind, string, number, number])[];

/** Where a sample thread sends some subagents: Opus spreads them around, the rest call Opus or Sonnet. */
const DEMO_HANDOFFS: Record<(typeof DEMO_MODELS)[number][1], readonly number[]> = {
  "claude-sonnet-5-5": [2],
  "claude-opus-5-5": [3, 3, 0, 1, 3, 0],
  "gpt-6.1-sol": [0],
  "gemini-4-neon": [2],
};

/** Share of a day's tokens per provider: Codex leads the spring, Claude the rest. */
const demoMix = (month: number): readonly (readonly [UsageProviderKind, number])[] =>
  month < 4
    ? [
        ["codex", 0.62],
        ["claude", 0.33],
        ["opencode", 0.05],
      ]
    : month < 9
      ? [
          ["claude", 0.68],
          ["codex", 0.24],
          ["opencode", 0.08],
        ]
      : [
          ["claude", 0.57],
          ["codex", 0.19],
          ["opencode", 0.24],
        ];

/** A year of invented activity. `titles[0]` names the marathon thread. */
export function demoActivity(
  year: number,
  titles: readonly string[] = [],
): { usage: WrappedUsageInput; threads: WrappedThreadInput[] } {
  const start = Date.UTC(year, 0, 1);
  const dayCount = (Date.UTC(year + 1, 0, 1) - start) / DAY;
  const providerTotals = new Map<UsageProviderKind, number>();
  const threads: WrappedThreadInput[] = [];
  const pick = <T>(table: readonly (readonly [T, number])[], roll: number) => {
    let left = roll * table.reduce((sum, [, weight]) => sum + weight, 0);
    for (const [value, weight] of table) {
      left -= weight;
      if (left < 0) return value;
    }
    return table[0]![0];
  };

  const daily = Array.from({ length: dayCount }, (_, index) => {
    const date = new Date(start + index * DAY);
    const day = date.toISOString().slice(0, 10);
    const signal = (index * 57 + index * index * 13) % 97;
    const run = index >= 273 && index < 294;
    const rhythm = [0.54, 0.92, 1.28, 1.12, 1.02, 0.84, 0.63][date.getUTCDay()] ?? 1;
    const base =
      run || signal >= 44
        ? Math.round((80_000 + signal * 10_000) * (0.68 + index / 600) * rhythm)
        : 0;
    const totalTokens = index === 286 ? 4_920_410 : index > 180 && index < 196 ? 0 : base;
    const byProvider = new Map<UsageProviderKind, { totalTokens: number }>();
    let assigned = 0;
    for (const [position, [provider, share]] of demoMix(date.getUTCMonth()).entries()) {
      const tokens = position === 2 ? totalTokens - assigned : Math.round(totalTokens * share);
      assigned += tokens;
      byProvider.set(provider, { totalTokens: tokens });
      providerTotals.set(provider, (providerTotals.get(provider) ?? 0) + tokens);
    }
    if (totalTokens > 0) {
      const count = 2 + ((signal + index) % 8);
      for (let n = 0; n < count; n += 1) {
        const roll = ((index * 31 + n * 17) % 101) / 101;
        const project = pick(DEMO_PROJECTS, roll);
        const machine = pick(DEMO_MACHINES, ((index * 23 + n * 7) % 103) / 103);
        const hour = pick(
          DEMO_HOURS.map((weight, value) => [value, weight] as const),
          ((index * 13 + n * 29) % 89) / 89,
        );
        const marathon = index === 286 && n === 0;
        const id = `demo-${index}-${n}`;
        const createdAt = new Date(
          year,
          date.getUTCMonth(),
          date.getUTCDate(),
          index === 140 && n === 0 ? 3 : hour,
          index === 140 && n === 0 ? 47 : (index * 7 + n * 11) % 60,
        );
        const [agent, model] = DEMO_MODELS[(index + n) % 3]!;
        threads.push({
          id,
          rootId: id,
          parentId: null,
          agent,
          createdAt: createdAt.toISOString(),
          updatedAt: new Date(createdAt.getTime() + (marathon ? 9 : 1) * DAY).toISOString(),
          projectKey: project,
          projectTitle: project,
          machineKey: machine,
          machineTitle: machine,
          sentFrom: machine === "devbox" && (index + n) % 6 === 0 ? "MacBook Pro" : null,
          moves:
            machine === "MacBook Pro" && (index + n) % 17 === 0
              ? [{ from: machine, to: "Mac mini" }]
              : [],
          fromPhone: (index * 11 + n * 41) % 97 < 17,
          imported: false,
          title: marathon
            ? (titles[0] ?? "")
            : (titles[1 + ((index * 5 + n * 3) % Math.max(1, titles.length - 1))] ?? ""),
          items: marathon ? 1_412 : 14 + ((index * 7 + n * 53) % 160),
          kind: (index + n) % 23 === 0 ? "fork" : "thread",
          model,
          pullRequests: (index + n) % 4 === 0 ? [demoPullRequest(index, n, createdAt)] : [],
        });
        if ((index + n) % 5 < 3) {
          const parent = threads.at(-1)!;
          for (let child = 0; child <= (index + n) % (marathon ? 12 : 3); child += 1) {
            const [childAgent, childModel] =
              DEMO_MODELS[
                (index + child) % 4 === 1
                  ? DEMO_HANDOFFS[model][(index * 5 + child) % DEMO_HANDOFFS[model].length]!
                  : (index + n) % 3
              ]!;
            threads.push({
              ...parent,
              id: `${id}-${child}`,
              rootId: id,
              parentId: id,
              agent: childAgent,
              model: childModel,
              title: "",
              items: 9 + ((index + n) % 30),
              kind: "subagent",
              fromPhone: false,
              sentFrom: null,
              moves: [],
              pullRequests: [],
            });
          }
        }
      }
    }
    return { day, totalTokens, byProvider };
  });

  const totalTokens = daily.reduce((total, day) => total + day.totalTokens, 0);
  const models = DEMO_MODELS.map(([provider, model, share, usdPerMillion]) => {
    const tokens = Math.round((providerTotals.get(provider) ?? 0) * share);
    return {
      provider,
      model,
      totalTokens: tokens,
      costUsd: (tokens / 1e6) * usdPerMillion,
      tokens: { outputTokens: Math.round(tokens * 0.12) },
    };
  });
  const sonnet = models[0]!;
  models[0] = {
    ...sonnet,
    totalTokens:
      sonnet.totalTokens + totalTokens - models.reduce((sum, row) => sum + row.totalTokens, 0),
  };
  const outputTokens = Math.round(totalTokens * 0.12);
  const cachedInputTokens = Math.round(totalTokens * 0.57);
  const costUsd = models.reduce((sum, row) => sum + row.costUsd, 0);
  return {
    usage: {
      daily,
      models,
      providers: [...providerTotals].map(([provider, tokens]) => ({
        provider,
        totalTokens: tokens,
      })),
      totalTokens,
      outputTokens,
      cachedInputTokens,
      cacheCreationTokens: 0,
      uncachedInputTokens: totalTokens - cachedInputTokens - outputTokens,
      reasoningTokens: Math.round(outputTokens * 0.41),
      costUsd,
      cacheSavingsUsd: costUsd * 1.87,
      sessions: threads.length,
    },
    threads,
  };
}
