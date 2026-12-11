import { Plural, T, useGT, Var } from "@t3-wrapped/text";
import { FlagIcon, FlameIcon } from "lucide-react";
import { useState } from "react";

import { cn } from "../../t3code/lib/utils";
import type { SceneProps } from "../labels";
import { Chip, Line, SceneFrame, SceneHeader, Stat, vars } from "../parts";
import type { WrappedStats } from "../stats/stats";

type Day = WrappedStats["days"][number];

/** Grid geometry in viewBox units: square pitch, square size, and the streak's bracket below. */
const STEP = 22;
const SIZE = 18;
const GRID_H = 7 * STEP - (STEP - SIZE);
const BRACKET_Y = GRID_H + 8;
const GRAPH_H = BRACKET_Y + 6;
/** Past this many weeks, narrow screens stack the year as two halves. */
const SPLIT_WEEKS = 30;

/**
 * No activity, then four shades by tokens. Stepped far apart so neighbouring levels stay distinct
 * on the chapter's night sky; empty days are solid so the sky never shows through as a level.
 */
const SHADES = ["#13245d", "#0f4f7a", "#1b86b5", "#3cc3dc", "#9ff8ff"];

const pct = (value: number, of: number) => `${((value / of) * 100).toFixed(3)}%`;

const monthOf = (day: string) => Number(day.slice(5, 7)) - 1;
/** Monday-first weekday of a day key. */
const weekdayOf = (day: string) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;

/** The days the graph draws: from the first active month to the last day shown. */
function graphDays(stats: WrappedStats, untilDay: string) {
  const firstMonth = stats.firstDay ? monthOf(stats.firstDay) : 0;
  return stats.days.filter((entry) => monthOf(entry.day) >= firstMonth && entry.day <= untilDay);
}

/**
 * A contribution graph the way every code host draws one: weeks across, weekdays down, months on
 * top, four shades by tokens. The longest streak is bracketed underneath and the peak day is gold.
 */
function ContributionGraph({
  stats,
  untilDay,
  focus,
  onFocus,
  labels: { month, weekdayName, day },
}: Pick<SceneProps, "stats" | "untilDay" | "labels"> & {
  focus: string | null;
  onFocus: (day: string | null) => void;
}) {
  const gt = useGT();
  const days = graphDays(stats, untilDay);
  const weight = (entry: Day) =>
    stats.totalTokens > 0 ? entry.tokens : entry.threads + entry.subagents;
  const active = days
    .map(weight)
    .filter((value) => value > 0)
    .toSorted((a, b) => a - b);
  const quartile = (q: number) => active[Math.floor((active.length - 1) * q)] ?? 0;
  const cuts = [quartile(0.25), quartile(0.5), quartile(0.75)] as const;
  const shade = (value: number) =>
    value <= 0 ? 0 : value <= cuts[0] ? 1 : value <= cuts[1] ? 2 : value <= cuts[2] ? 3 : 4;
  const streakEnd = stats.longestStreak > 1 ? stats.streakEnd : null;
  const streakStart = (() => {
    if (!streakEnd) return null;
    const start = new Date(`${streakEnd}T00:00:00Z`);
    start.setUTCDate(start.getUTCDate() - stats.longestStreak + 1);
    return start.toISOString().slice(0, 10);
  })();
  const lead = weekdayOf(days[0]?.day ?? untilDay);
  const cells = days.map((entry, index) => ({
    entry,
    col: Math.floor((index + lead) / 7),
    row: (index + lead) % 7,
    level: shade(weight(entry)),
    streak: streakStart !== null && entry.day >= streakStart && entry.day <= streakEnd!,
    peak: entry.day === stats.busiestDay?.day,
  }));
  const weeks = (cells.at(-1)?.col ?? 0) + 1;
  // A week belongs to the month holding most of its days, so month labels never share a column.
  const owners = Array.from({ length: weeks }, (_, col) => {
    const inWeek = cells.filter((cell) => cell.col === col).map((cell) => monthOf(cell.entry.day));
    const count = (m: number) => inWeek.filter((other) => other === m).length;
    return inWeek.toSorted((a, b) => count(b) - count(a))[0]!;
  });
  const months = [...new Set(owners)].map((index) => ({
    index,
    from: owners.indexOf(index),
    to: owners.lastIndexOf(index),
  }));
  const streakTitle = gt`${{ count: stats.longestStreak }}-day streak`;
  const streakDates =
    streakStart && streakEnd
      ? gt`${{ from: day(streakStart, "short") }} – ${{ to: day(streakEnd, "short") }}`
      : null;
  // The words around the grid are HTML, so they keep to the page's text sizes however big it draws.
  const graph = (from: number, to: number, className?: string, withKey = true) => {
    const x = (col: number) => (col - from) * STEP;
    const w = (to - from) * STEP - (STEP - SIZE);
    const shown = cells.filter((cell) => cell.col >= from && cell.col < to);
    const streakCols = shown.filter((cell) => cell.streak).map((cell) => cell.col);
    const streakFrom = streakCols.length > 0 ? x(Math.min(...streakCols)) : 0;
    const streakTo = streakCols.length > 0 ? x(Math.max(...streakCols)) + SIZE : 0;
    const streakMid = (streakFrom + streakTo) / 2 / w;
    const hasStreak = streakCols.length > 0 && streakDates !== null;
    return (
      <div
        className={cn("mx-auto w-full", className)}
        // Short years grow until the graph's height, not its width, runs out of stage.
        style={{ maxWidth: `calc(34dvh * ${(w / GRAPH_H).toFixed(3)})` }}
      >
        <div aria-hidden="true" className="relative h-6">
          {months
            .filter((m) => Math.min(m.to, to - 1) - Math.max(m.from, from) >= 1)
            .map((m) => (
              <span
                key={m.index}
                data-wrapped-caption=""
                className="absolute bottom-1.5 uppercase"
                style={{ left: pct(x(Math.max(m.from, from)), w) }}
              >
                {month(m.index)}
              </span>
            ))}
        </div>
        <div className="relative">
          <svg
            viewBox={`0 0 ${w} ${GRAPH_H}`}
            aria-hidden="true"
            onPointerLeave={() => onFocus(null)}
            className="block h-auto w-full overflow-visible"
          >
            {shown.map((cell) => (
              <rect
                key={cell.entry.day}
                x={x(cell.col)}
                y={cell.row * STEP}
                width={SIZE}
                height={SIZE}
                rx={4}
                onPointerEnter={() => onFocus(cell.entry.day)}
                stroke={cell.entry.day === focus ? "var(--w-fg)" : undefined}
                strokeWidth={1.5}
                style={{ fill: cell.peak ? "var(--wp-sun)" : SHADES[cell.level] }}
              />
            ))}
            {hasStreak ? (
              <path
                d={`M${streakFrom} ${BRACKET_Y}v5H${streakTo}v-5`}
                fill="none"
                stroke="var(--w-fg)"
                strokeWidth="1.5"
              />
            ) : null}
          </svg>
          {[0, 2, 4].map((row) => (
            <span
              key={row}
              aria-hidden="true"
              data-wrapped-caption=""
              className="absolute end-full me-1.5 -translate-y-1/2 max-sm:hidden"
              style={{ top: pct(row * STEP + SIZE / 2, GRAPH_H) }}
            >
              {weekdayName(row, "short")}
            </span>
          ))}
        </div>
        {hasStreak ? (
          // Centred under its bracket, or as near as the graph's ends allow.
          <div aria-hidden="true" className="mt-1.5 flex">
            <span style={{ flexGrow: streakMid }} />
            <span data-wrapped-caption="" className="shrink-0">
              <span className="text-(--w-fg)">{streakTitle}</span> {streakDates}
            </span>
            <span style={{ flexGrow: 1 - streakMid }} />
          </div>
        ) : null}
        {withKey ? (
          <div aria-hidden="true" className="mt-2.5 flex items-center gap-2">
            <span data-wrapped-caption="">
              <T>Less</T>
            </span>
            <span className="flex gap-0.5">
              {SHADES.map((fill, level) => (
                <span
                  key={fill}
                  className={cn(
                    "size-2.5 rounded-xs",
                    // The empty swatch is close to the sky, so a faint edge keeps it visible.
                    level === 0 && "ring-1 ring-(--w-line) ring-inset",
                  )}
                  style={{ backgroundColor: fill }}
                />
              ))}
            </span>
            <span data-wrapped-caption="">
              <T>More</T>
            </span>
          </div>
        ) : null}
      </div>
    );
  };

  const label = gt`Calendar of your active days`;
  if (weeks <= SPLIT_WEEKS) {
    return (
      <div role="img" aria-label={label}>
        {graph(0, weeks)}
      </div>
    );
  }
  const half = Math.ceil(weeks / 2);
  return (
    <div role="img" aria-label={label}>
      {graph(0, weeks, "hidden sm:block")}
      <div className="grid gap-6 sm:hidden">
        {graph(0, half, undefined, false)}
        {graph(half, weeks)}
      </div>
    </div>
  );
}

export function CalendarScene(props: SceneProps) {
  const {
    stats,
    untilDay,
    labels: { number, compact, day },
  } = props;
  const [focus, setFocus] = useState<string | null>(null);
  const focused = focus === null ? null : stats.days.find((entry) => entry.day === focus);
  const busiest = stats.busiestDay;
  return (
    <SceneFrame layout="stack">
      <SceneHeader
        title={
          <T>
            <Line>
              <Plural
                n={stats.activeDays}
                one={
                  <>
                    <Var>
                      <span className="text-(--w-accent)">{number.format(stats.activeDays)}</span>
                    </Var>{" "}
                    day
                  </>
                }
              >
                <Var>
                  <span className="text-(--w-accent)">{number.format(stats.activeDays)}</span>
                </Var>{" "}
                days
              </Plural>
            </Line>
            <Line i={1}>in the zone.</Line>
          </T>
        }
        pills={
          <>
            {stats.longestStreak > 1 ? (
              <Chip i={5} tone="accent" icon={<FlameIcon />}>
                <T>
                  <Var>
                    <Stat>{number.format(stats.longestStreak)}</Stat>
                  </Var>
                  -day streak
                </T>
              </Chip>
            ) : null}
            {busiest ? (
              <Chip i={6} tone="ink" icon={<FlagIcon />}>
                <T>
                  Peak ·{" "}
                  <Var>
                    <Stat>{day(busiest.day, "short")}</Stat>
                  </Var>
                </T>
              </Chip>
            ) : null}
          </>
        }
      />
      <div
        data-wrapped-in=""
        style={vars({ "--i": 3 })}
        className="relative grid min-w-0 gap-3 max-lg:my-auto"
      >
        <ContributionGraph
          stats={stats}
          untilDay={untilDay}
          labels={props.labels}
          focus={focus}
          onFocus={setFocus}
        />
        <p
          aria-live="polite"
          className="flex min-h-8 justify-center text-sm lg:absolute lg:inset-x-0 lg:top-full"
        >
          {focused ? (
            <span className="flex max-w-full items-baseline gap-3 rounded-full bg-(--w-bg) px-4 py-1.5 ring-1 ring-(--w-line) ring-inset">
              <span className="shrink-0 font-semibold">{day(focused.day)}</span>
              <span className="shrink-0 text-(--w-muted)">
                {stats.totalTokens > 0 ? (
                  <T>
                    <Var>
                      <Stat>{compact.format(focused.tokens)}</Stat>
                    </Var>{" "}
                    tokens
                  </T>
                ) : (
                  <T>
                    <Var>
                      <Stat>{number.format(focused.threads + focused.subagents)}</Stat>
                    </Var>{" "}
                    threads
                  </T>
                )}
              </span>
            </span>
          ) : null}
        </p>
      </div>
    </SceneFrame>
  );
}
