import { useGT, useLocale } from "@t3-wrapped/text";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";

import type { WrappedStats } from "./stats/stats";

const DAY = 86_400_000;

interface LocaleFormatters {
  readonly number: Intl.NumberFormat;
  readonly compact: Intl.NumberFormat;
  readonly percent: Intl.NumberFormat;
  readonly decimal: Intl.NumberFormat;
  readonly hours: Intl.NumberFormat;
  readonly minutes: Intl.NumberFormat;
  readonly days: Intl.NumberFormat;
  readonly usd: Intl.NumberFormat;
  readonly monthShort: Intl.DateTimeFormat;
  readonly monthLong: Intl.DateTimeFormat;
  readonly dayShort: Intl.DateTimeFormat;
  readonly dayLong: Intl.DateTimeFormat;
  readonly dateNoYear: Intl.DateTimeFormat;
  readonly dateWithYear: Intl.DateTimeFormat;
  readonly shortDate: Intl.DateTimeFormat;
  readonly stamp: Intl.DateTimeFormat;
  readonly moment: Intl.DateTimeFormat;
  readonly weekdayLocal: Intl.DateTimeFormat;
  readonly weekdayUtcLong: Intl.DateTimeFormat;
  readonly weekdayUtcShort: Intl.DateTimeFormat;
  readonly hour: Intl.DateTimeFormat;
}

const formatterCache = new Map<string, LocaleFormatters>();

function getFormatters(locale: string): LocaleFormatters {
  const existing = formatterCache.get(locale);
  if (existing) return existing;
  const created: LocaleFormatters = {
    number: new Intl.NumberFormat(locale),
    compact: new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }),
    percent: new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 }),
    decimal: new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }),
    hours: new Intl.NumberFormat(locale, {
      style: "unit",
      unit: "hour",
      unitDisplay: "narrow",
      maximumFractionDigits: 0,
    }),
    minutes: new Intl.NumberFormat(locale, {
      style: "unit",
      unit: "minute",
      unitDisplay: "narrow",
      maximumFractionDigits: 0,
    }),
    days: new Intl.NumberFormat(locale, {
      style: "unit",
      unit: "day",
      unitDisplay: "long",
      maximumFractionDigits: 1,
    }),
    usd: new Intl.NumberFormat(locale, {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: 0,
    }),
    monthShort: new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" }),
    monthLong: new Intl.DateTimeFormat(locale, { month: "long", timeZone: "UTC" }),
    dayShort: new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", timeZone: "UTC" }),
    dayLong: new Intl.DateTimeFormat(locale, { month: "long", day: "numeric", timeZone: "UTC" }),
    dateNoYear: new Intl.DateTimeFormat(locale, { month: "long", day: "numeric" }),
    dateWithYear: new Intl.DateTimeFormat(locale, {
      month: "long",
      day: "numeric",
      year: "numeric",
    }),
    shortDate: new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }),
    stamp: new Intl.DateTimeFormat(locale, {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }),
    moment: new Intl.DateTimeFormat(locale, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }),
    weekdayLocal: new Intl.DateTimeFormat(locale, { weekday: "long" }),
    weekdayUtcLong: new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" }),
    weekdayUtcShort: new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }),
    hour: new Intl.DateTimeFormat(locale, { hour: "numeric" }),
  };
  if (formatterCache.size >= 4) formatterCache.delete(formatterCache.keys().next().value!);
  formatterCache.set(locale, created);
  return created;
}

const MODEL_BRAND =
  /^(?:claude|gpt|gemini|grok|muse|kimi|qwen|deepseek|glm|llama|mistral)(?=[\s\d-])[\s-]*/i;

/**
 * A model's name without its brand, which its mark already shows: "Opus 5.5", "6.1-Sol". A name
 * that would be left as a bare number keeps its brand.
 */
export function shortModelName(model: string) {
  const rest = model.replace(MODEL_BRAND, "");
  return /\p{L}/u.test(rest) ? rest : model;
}

/** Words a recent moment, given as ISO text, like "Dec 9, 6:12 PM". */
export function useMomentLabel() {
  const { moment } = getFormatters(useLocale());
  return (at: string) => moment.format(new Date(at));
}

export function useWrappedLabels(stats: WrappedStats, year: number) {
  const gt = useGT();
  const locale = useLocale();
  const fmt = getFormatters(locale);
  const { number, compact, percent, decimal, hours, minutes, days, usd } = fmt;

  /** A span of time as hours and minutes, like "3h 42m". */
  const duration = (seconds: number) => {
    const whole = Math.round(seconds / 60);
    const [h, m] = [Math.floor(whole / 60), whole % 60];
    if (h === 0) return minutes.format(Math.max(1, m));
    return m === 0 ? hours.format(h) : `${hours.format(h)} ${minutes.format(m)}`;
  };
  const month = (index: number, width: "short" | "long" = "short") =>
    (width === "long" ? fmt.monthLong : fmt.monthShort).format(Date.UTC(year, index, 1));
  /** A calendar day key ("2026-10-01"), read in UTC so it never shifts a day. */
  const day = (value: string, width: "short" | "long" = "long") =>
    (width === "short" ? fmt.dayShort : fmt.dayLong).format(new Date(value.slice(0, 10)));
  /** A moment's local date, from its ISO timestamp. */
  const date = (iso: string, withYear = false) =>
    (withYear ? fmt.dateWithYear : fmt.dateNoYear).format(new Date(iso));
  const shortDate = (iso: string) => fmt.shortDate.format(new Date(iso));
  /** A timestamp the way `git log` prints one, in the reader's locale. */
  const stamp = (iso: string) => fmt.stamp.format(new Date(iso));
  const weekday = (iso: string) => fmt.weekdayLocal.format(new Date(iso));
  const weekdayName = (index: number, width: "long" | "short" = "long") =>
    (width === "short" ? fmt.weekdayUtcShort : fmt.weekdayUtcLong).format(
      Date.UTC(2024, 0, 1 + index),
    );
  const hour = (value: number) => fmt.hour.format(new Date(2024, 0, 1, value));
  /** Whole days from a local timestamp to a day key, counting neither end. */
  const daysBetween = (fromIso: string, untilDay: string) => {
    const from = new Date(fromIso);
    return Math.max(
      0,
      Math.round(
        (Date.parse(untilDay) - Date.UTC(from.getFullYear(), from.getMonth(), from.getDate())) /
          DAY,
      ),
    );
  };
  const badges = {
    orchestrator: {
      title: gt`The Orchestrator`,
      name: gt`Orchestrator`,
      tagline: gt`Your threads routinely handed work off to subagents.`,
      proof: gt`of threads used subagents`,
    },
    nightowl: {
      title: gt`The Night Owl`,
      name: gt`Night Owl`,
      tagline: gt`Most of your threads started between 10 PM and 5 AM.`,
      proof: gt`of threads after dark`,
    },
    polyglot: {
      title: gt`The Polyglot`,
      name: gt`Polyglot`,
      tagline: gt`You spread your work across several models instead of sticking to one.`,
      proof:
        stats.models.length > 0 ? gt`models with 20%+ of tokens` : gt`models with 20%+ of threads`,
    },
    remote: {
      title: gt`The Remote Operator`,
      name: gt`Remote Operator`,
      tagline: gt`You started a big share of your threads from your phone.`,
      proof: gt`of threads from your phone`,
    },
    shipper: {
      title: gt`The Shipper`,
      name: gt`Shipper`,
      tagline: gt`Your threads routinely ended in a merged pull request.`,
      proof: gt`of threads merged a PR`,
    },
    minmaxer: {
      title: gt`The Min-Maxer`,
      name: gt`Min-Maxer`,
      tagline: gt`You leaned on the cache to keep your API bill low.`,
      proof: gt`cache savings`,
    },
  } satisfies Record<WrappedStats["badges"][number]["kind"], unknown>;
  const badge = stats.badge ? badges[stats.badge] : null;
  // The share card's four figures, most telling first; the rest fill in when one is missing.
  const summary = [
    { label: gt`API spend`, value: usd.format(stats.costUsd), shown: stats.costUsd >= 1 },
    { label: gt`Tokens`, value: compact.format(stats.totalTokens), shown: stats.totalTokens > 0 },
    { label: gt`Active days`, value: number.format(stats.activeDays), shown: stats.activeDays > 0 },
    {
      label: gt`Top model`,
      value: shortModelName(stats.models[0]?.model ?? stats.threadModels[0]?.model ?? ""),
      shown: stats.models.length > 0 || stats.threadModels.length > 0,
    },
    { label: gt`Threads`, value: number.format(stats.threads), shown: stats.threads > 0 },
    {
      label: gt`Subagents`,
      value: number.format(stats.subagents),
      shown: stats.subagents > 0,
    },
    {
      label: gt`PRs merged`,
      value: number.format(stats.mergedPullRequests),
      shown: stats.mergedPullRequests > 0,
    },
    {
      label: gt`Longest streak`,
      value: gt`${{ count: number.format(stats.longestStreak) }} days`,
      shown: stats.longestStreak > 1,
    },
  ]
    .filter((item) => item.shown)
    .slice(0, 4);
  return {
    locale,
    number,
    compact,
    percent,
    decimal,
    hours,
    duration,
    days,
    usd,
    month,
    day,
    date,
    shortDate,
    stamp,
    weekday,
    weekdayName,
    hour,
    daysBetween,
    badge,
    badges,
    summary,
  };
}

export type WrappedLabels = ReturnType<typeof useWrappedLabels>;

export interface SceneProps {
  readonly chapter: number;
  readonly stats: WrappedStats;
  readonly year: number;
  readonly untilDay: string;
  readonly labels: WrappedLabels;
  /** The projects the story's threads belong to. */
  readonly projects: readonly EnvironmentProject[];
}
