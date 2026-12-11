import { GitMergeIcon } from "lucide-react";
import { Plural, T, Var } from "@t3-wrapped/text";

import { cn } from "../../t3code/lib/utils";
import type { SceneProps } from "../labels";
import {
  Chip,
  Dither,
  Line,
  Odometer,
  Quote,
  SceneFrame,
  SceneHeader,
  Stat,
  StatPill,
  vars,
} from "../parts";
import {
  dither,
  noise2,
  scaled,
  scaledKey,
  smooth,
  type DitherArt,
  type DitherLayer,
} from "../art/dither";
import type { WrappedStats } from "../stats/stats";
import { TONES } from "../tones";

/**
 * The merge chapter's picture: a meteor shower over main, one meteor per merged pull request,
 * longer for bigger ones, with the three biggest as fireballs. Main's horizon is the year, and its
 * atmosphere thickens with each month's merges.
 */
const W = 400;
const H = 370;
const PLANET = { x: W * 1.02, y: H * 1.16, r: H * 0.86 };
/** Where the year runs along the horizon, as angles from the planet's center. */
const YEAR_FROM = Math.PI * 1.06;
const YEAR_TO = Math.PI * 1.41;
/** The point the shower streams from, off the picture's top left. */
const RADIANT = [-W * 0.45, -H * 0.7] as const;
const MAX_METEORS = 420;
const FIREBALLS = 3;
/** How far above the horizon the haze reaches in the busiest month; it stays close to main. */
const HAZE_REACH = 22;
/** Merges in a month that make the haze full; a quieter year's busiest month glows less. */
const BUSY_MONTH = 8;

const INK = {
  head: TONES.ocean.accent,
  trail: "#9fdcff",
  fire: "#c9f9ff",
  core: "#a8f1ff",
  glow: "#3f86ff",
  haze: "#1d47b8",
  rim: "#d9f6ff",
  night: "#020b26",
  shade: "#06194a",
  shell: "#030a26",
  twilight: "#1a4fb0",
  land: "#0b2766",
};
/** Lines removed, a violet beside the accent's lines added. */
const REMOVED = "#b4a6ff";

/** A point `out` px above main's horizon, at a moment of the year from 0 to 1. */
function horizon(at: number, out = 0) {
  const angle = YEAR_FROM + (YEAR_TO - YEAR_FROM) * at;
  return {
    x: PLANET.x + Math.cos(angle) * (PLANET.r + out),
    y: PLANET.y + Math.sin(angle) * (PLANET.r + out),
  };
}

const unit = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43_758.5453;
  return s - Math.floor(s);
};

/**
 * How thick main's atmosphere is over a moment of the year, 0–1: each month's merges, eased from
 * one month's center to the next so the haze rises and falls without peaks. Months are measured
 * against a busy month, not the reader's busiest, so a year of one merge barely stirs the haze.
 */
function atmosphere(months: readonly number[]) {
  const most = Math.max(BUSY_MONTH, ...months);
  return (at: number) => {
    const month = Math.max(0, Math.min(11, Math.max(0, Math.min(1, at)) * 12 - 0.5));
    const index = Math.floor(month);
    const blend = (1 - Math.cos(Math.PI * (month - index))) / 2;
    const from = months[index]! / most;
    return from + (months[Math.min(11, index + 1)]! / most - from) * blend;
  };
}

type Shipped = WrappedStats["shipped"];

interface Fireball {
  readonly x: number;
  readonly y: number;
  readonly side: "left" | "right";
  readonly below: boolean;
  readonly labeled: boolean;
  readonly title: string;
  readonly additions: number;
  readonly deletions: number;
}

function showerArt(shipped: Shipped) {
  const thickness = atmosphere(shipped.months);
  /** How far main's haze reaches above the horizon at a moment of the year. */
  const glowHeight = (at: number) => 3 + HAZE_REACH * thickness(at);
  const every = Math.max(1, shipped.landings.length / MAX_METEORS);
  const landings = Array.from(
    { length: Math.min(shipped.landings.length, MAX_METEORS) },
    (_, index) => shipped.landings[Math.floor(index * every)]!,
  );
  const largest = Math.max(1, ...landings.map(({ lines }) => lines ?? 0));
  const fiery = landings
    .filter(({ lines, title }) => lines !== null && title)
    .toSorted((a, b) => b.lines! - a.lines!)
    .slice(0, FIREBALLS)
    .toSorted((a, b) => a.at - b.at);
  const placed = placeFireballs(fiery, glowHeight);
  const streaks: { x: number; y: number; ux: number; uy: number; tail: number; kind: number }[] =
    [];
  const fireballs: Fireball[] = [];

  landings.forEach((landing, index) => {
    const fire = fiery.indexOf(landing);
    // Meteors burn out above the haze so it stays readable; fireballs fly where their labels fit.
    const spot =
      fire >= 0
        ? placed[fire]!
        : {
            up: glowHeight(landing.at) + 16 + unit(index * 3.1) ** 1.6 * H * 0.58,
            fan: unit(index * 7.7) * 2 - 1,
          };
    const { x: hx, y: hy, ux, uy } = meteor(landing.at, spot.up, spot.fan, glowHeight);
    const size = 4 + 70 * Math.sqrt((landing.lines ?? largest * 0.06) / largest);
    const tail = size * (fire >= 0 ? 1.9 : 1);
    streaks.push({
      x: hx,
      y: hy,
      ux,
      uy,
      tail,
      kind: fire >= 0 ? 3 : landing.lines !== null && landing.lines > largest * 0.4 ? 2 : 1,
    });
    if (fire >= 0) {
      fireballs.push({
        x: hx,
        y: hy,
        side: placed[fire]!.side,
        below: placed[fire]!.below,
        labeled: placed[fire]!.labeled,
        title: landing.title,
        additions: landing.additions ?? 0,
        deletions: landing.deletions ?? 0,
      });
    }
  });

  // Distance above the horizon and the haze's thickness there, shared by every layer at one pixel.
  let lastX = -1;
  let lastY = -1;
  let height = 0;
  let swelling = 0;
  let along = 0;
  const at = (x: number, y: number) => {
    if (x === lastX && y === lastY) return;
    lastX = x;
    lastY = y;
    height = Math.hypot(x - PLANET.x, y - PLANET.y) - PLANET.r;
    const angle = Math.atan2(y - PLANET.y, x - PLANET.x);
    along = (angle < 0 ? angle + 2 * Math.PI : angle) * PLANET.r;
    swelling = thickness(
      ((angle < 0 ? angle + 2 * Math.PI : angle) - YEAR_FROM) / (YEAR_TO - YEAR_FROM),
    );
  };
  const reachAt = () => 3 + HAZE_REACH * swelling;
  const haze: DitherLayer[] = [
    {
      color: "#ffffff",
      field: (x, y) => {
        at(x, y);
        const width = 1.5 + 3.5 * swelling;
        return height > 0 && height < width ? swelling ** 1.3 * (1 - height / width) * 1.5 : null;
      },
    },
    {
      color: INK.core,
      field: (x, y) => {
        at(x, y);
        const reach = reachAt();
        return height > 0 && height < reach
          ? Math.exp(-height / (reach * 0.28)) * (0.25 + 0.75 * swelling) * 1.1
          : null;
      },
    },
    {
      color: INK.glow,
      field: (x, y) => {
        at(x, y);
        const reach = reachAt();
        return height > 0 && height < reach * 1.35
          ? Math.exp(-height / (reach * 0.5)) * (0.4 + 0.6 * swelling)
          : null;
      },
    },
    {
      color: INK.haze,
      field: (x, y) => {
        at(x, y);
        const reach = reachAt();
        return height > 0 && height < reach * 1.6
          ? Math.exp(-height / (reach * 0.6)) * (0.15 + 0.35 * swelling)
          : null;
      },
    },
  ];
  const key = `shipped:${shipped.landings.length}:${shipped.months.join(",")}:${largest}`;
  const fire: DitherLayer = {
    color: INK.fire,
    field: (x, y) => {
      let value = 0;
      for (const ball of fireballs) {
        const distance = Math.hypot(x - ball.x, y - ball.y);
        if (distance < 9) value = Math.max(value, (1 - distance / 9) ** 1.5);
      }
      return value || null;
    },
  };
  const sky: DitherLayer[] = [
    ...haze,
    {
      color: INK.rim,
      field: (x, y) => {
        at(x, y);
        return Math.abs(height) < 1.2 ? 0.55 : null;
      },
    },
    {
      // Main's haze lights the ground just inside the horizon, brighter under busier months.
      color: INK.twilight,
      field: (x, y) => {
        at(x, y);
        if (height >= 0) return null;
        const reach = 4 + 26 * swelling;
        const value = Math.exp(height / (reach * 0.5)) * (0.2 + 0.7 * swelling);
        return value > 0.04 ? value : null;
      },
    },
    {
      // Faint land and ocean, foreshortened toward the limb as features on a sphere are.
      color: INK.land,
      field: (x, y) => {
        at(x, y);
        const depth = -height;
        if (depth <= 0 || depth > 120) return null;
        const v = Math.sqrt(depth) * 2.2;
        const n = 0.6 * noise2(along / 34, v / 3 + 3) + 0.4 * noise2(along / 13, v / 1.4 + 9);
        return smooth(0.5, 0.68, n) * (1 - smooth(25, 120, depth)) * 0.9 || null;
      },
    },
    {
      color: INK.night,
      shadow: INK.shade,
      field: (x, y) => {
        at(x, y);
        return height < 0 ? 0.3 + 0.7 * smooth(-4, -60, height) : null;
      },
    },
    {
      // The nebula dims around main, so the glow reads against a dark sky.
      color: INK.shell,
      field: (x, y) => {
        at(x, y);
        const reach = H * 0.5;
        return height > 0 && height < reach
          ? (1 - height / reach) ** 0.9 * 0.95 * smooth(0, 40, x)
          : null;
      },
    },
  ];
  // Heads and trails are laid in dots at the drawing's size, so each head stays one dot and each
  // trail one dot wide; everything else is read at the design point under each dot.
  const art: DitherArt = {
    width: W,
    height: H,
    draw: (scale) => {
      const w = scaled(W, scale);
      const h = scaled(H, scale);
      const dotsPer = w / W;
      const onDot = (value: number) => (value + 0.5) * dotsPer - 0.5;
      const heads = new Uint8Array(w * h);
      const trails = new Float32Array(w * h);
      for (const streak of streaks) {
        const hx = onDot(streak.x);
        const hy = onDot(streak.y);
        if (streak.x >= 0 && streak.x < W && streak.y >= 0 && streak.y < H) {
          heads[Math.round(hy) * w + Math.round(hx)] = streak.kind;
        }
        const tail = streak.tail * dotsPer;
        for (let along = 0.5; along < tail; along += 0.5) {
          const x = Math.round(hx - streak.ux * along);
          const y = Math.round(hy - streak.uy * along);
          if (x < 0 || x >= w || y < 0 || y >= h) break;
          const at = y * w + x;
          trails[at] = Math.max(trails[at]!, 0.95 * (1 - along / tail) ** 0.8);
        }
      }
      const design = (value: number) => (value + 0.5) / dotsPer - 0.5;
      const read = (layer: DitherLayer): DitherLayer =>
        scale === 1 ? layer : { ...layer, field: (x, y) => layer.field(design(x), design(y)) };
      return dither(scaledKey(key, scale, w, h), w, h, [
        { color: "#ffffff", field: (x, y) => (heads[y * w + x]! >= 2 ? 1 : null) },
        { color: INK.head, field: (x, y) => (heads[y * w + x] === 1 ? 1 : null) },
        read(fire),
        { color: INK.trail, field: (x, y) => trails[y * w + x] || null },
        ...sky.map(read),
      ]);
    },
  };
  return { art, fireballs };
}

/**
 * Where a meteor bound for a moment of the year burns out: `up` back along its way in from the
 * radiant, fanned across that way by `fan` (−1 to 1) the farther out it is, as a real shower
 * spreads, and never inside main's glow. Its streak points back to the radiant.
 */
function meteor(at: number, up: number, fan: number, glowHeight: (at: number) => number) {
  const ground = horizon(at, 2);
  const inX = ground.x - RADIANT[0];
  const inY = ground.y - RADIANT[1];
  const inLength = Math.hypot(inX, inY);
  const [wx, wy] = [inX / inLength, inY / inLength];
  let x = ground.x - wx * up - wy * fan * up * 0.45;
  let y = ground.y - wy * up + wx * fan * up * 0.45;
  const fromX = x - PLANET.x;
  const fromY = y - PLANET.y;
  const distance = Math.hypot(fromX, fromY);
  const angle = Math.atan2(fromY, fromX);
  const moment = ((angle < 0 ? angle + 2 * Math.PI : angle) - YEAR_FROM) / (YEAR_TO - YEAR_FROM);
  const clear = PLANET.r + glowHeight(moment) + 16;
  if (distance < clear) {
    x = PLANET.x + (fromX / distance) * clear;
    y = PLANET.y + (fromY / distance) * clear;
  }
  const outX = x - RADIANT[0];
  const outY = y - RADIANT[1];
  const outLength = Math.hypot(outX, outY);
  return { x, y, ux: outX / outLength, uy: outY / outLength };
}

/**
 * How high each fireball flies and where its label sits: near its own band of sky, on the first
 * spot where the label overlaps no other, stays inside the picture, and keeps clear of main's
 * glow. A fireball with no such spot goes unlabeled. Sizes are estimates in picture pixels.
 */
function placeFireballs(
  fiery: readonly { at: number; title: string; lines: number | null }[],
  glowHeight: (at: number) => number,
) {
  const boxes: (readonly [number, number, number, number])[] = [];
  // The biggest claims its spot first; each keeps its band of sky in the year's order.
  const bySize = fiery
    .map((ball, index) => ({ ball, index }))
    .toSorted((a, b) => (b.ball.lines ?? 0) - (a.ball.lines ?? 0));
  const spots = new Map<
    number,
    { up: number; fan: number; side: "left" | "right"; below: boolean; labeled: boolean }
  >();
  for (const { ball, index } of bySize) spots.set(index, place(ball, index));
  return fiery.map((_, index) => spots.get(index)!);

  function place({ at, title }: { at: number; title: string }, index: number) {
    const width = 64 + Math.min(title.length, 22) * 3.8;
    const glowTop = PLANET.r + glowHeight(at);
    // Bands fill from the horizon up, so a lone fireball sits where its label reads, not in
    // an empty corner; three span the sky.
    const target = H * (0.26 + 0.18 * (fiery.length - 1 - index));
    const ups = Array.from(
      { length: 25 },
      (_, step) => target + (step % 2 === 0 ? 1 : -1) * Math.ceil(step / 2) * H * 0.03,
    ).filter((up) => up > 0);
    for (const up of ups) {
      for (const fan of [0, -0.35, 0.35, -0.7, 0.7, -1, 1]) {
        const { x, y } = meteor(at, up, fan, glowHeight);
        if (x < 6 || y < 6 || x > W - 6) continue;
        for (const below of [false, true]) {
          for (const side of ["right", "left"] as const) {
            const left = side === "right" ? x + 4 : x - 4 - width;
            const box = below
              ? ([left, y - 2, left + width, y + 16] as const)
              : ([left, y - 16, left + width, y + 2] as const);
            const inside = box[0] > -24 && box[2] < W - 2 && box[1] > 2 && box[3] < H - 2;
            const offPlanet = [box[0], box[2]].every(
              (edge) => Math.hypot(edge - PLANET.x, box[3] - PLANET.y) > glowTop,
            );
            const apart = boxes.every(
              (other) =>
                box[0] > other[2] + 6 ||
                box[2] + 6 < other[0] ||
                box[1] > other[3] + 16 ||
                box[3] + 16 < other[1],
            );
            if (inside && offPlanet && apart) {
              boxes.push(box);
              return { up, fan, side, below, labeled: true };
            }
          }
        }
      }
    }
    return { up: target, fan: 0, side: "right" as const, below: false, labeled: false };
  }
}

const pct = (value: number, of: number) => `${Math.max(0, Math.min(100, (value / of) * 100))}%`;

export function ShippedScene({
  stats,
  labels: { number, percent, compact, days, month },
}: SceneProps) {
  const { shipped } = stats;
  const merged = stats.mergedPullRequests;
  const { art, fireballs } = showerArt(shipped);
  const kilo = (lines: number) => compact.format(lines);
  const linesOf = (ball: (typeof fireballs)[number]) => ball.additions + ball.deletions;
  const most = Math.max(...fireballs.map(linesOf));

  return (
    <SceneFrame>
      <SceneHeader
        title={
          merged > 0 ? (
            <T>
              <Line>
                <Plural
                  n={merged}
                  one={
                    <>
                      <Var>
                        <span className="text-(--w-accent)">
                          <Odometer value={number.format(merged)} />
                        </span>
                      </Var>{" "}
                      PR
                    </>
                  }
                >
                  <Var>
                    <span className="text-(--w-accent)">
                      <Odometer value={number.format(merged)} />
                    </span>
                  </Var>{" "}
                  PRs
                </Plural>
              </Line>
              <Line i={1}>merged.</Line>
            </T>
          ) : (
            <T>
              <Line>
                <Plural
                  n={stats.pullRequests}
                  one={
                    <>
                      <Var>
                        <span className="text-(--w-accent)">
                          <Odometer value={number.format(stats.pullRequests)} />
                        </span>
                      </Var>{" "}
                      PR
                    </>
                  }
                >
                  <Var>
                    <span className="text-(--w-accent)">
                      <Odometer value={number.format(stats.pullRequests)} />
                    </span>
                  </Var>{" "}
                  PRs
                </Plural>
              </Line>
              <Line i={1}>opened.</Line>
            </T>
          )
        }
        sub={
          shipped.additions + shipped.deletions > 0 ? (
            <T>
              That&apos;s{" "}
              <Var>
                <Stat>+{kilo(shipped.additions)}</Stat>
              </Var>{" "}
              lines in and{" "}
              <Var>
                <Stat color={REMOVED}>−{kilo(shipped.deletions)}</Stat>
              </Var>{" "}
              out.
            </T>
          ) : undefined
        }
        pills={
          <>
            <Chip i={5} tone="accent" icon={<GitMergeIcon />}>
              <T>
                <Var>
                  <Stat>{percent.format(merged / (stats.pullRequests || 1))}</Stat>
                </Var>{" "}
                merge rate
              </T>
            </Chip>
            {shipped.medianDaysToMerge !== null ? (
              <Chip i={6}>
                <T>
                  <Var>
                    <Stat>{days.format(shipped.medianDaysToMerge)}</Stat>
                  </Var>{" "}
                  to merge
                </T>
              </Chip>
            ) : null}
          </>
        }
        more={
          shipped.biggest ? (
            <div
              data-wrapped-in=""
              style={vars({ "--i": 8 })}
              className="mt-4 flex max-w-md items-center gap-3 rounded-2xl bg-(--w-solid) p-3 ring-1 ring-(--w-line) ring-inset"
            >
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-(--w-fg) text-(--w-bg)">
                <GitMergeIcon className="size-5" />
              </span>
              <span className="min-w-0">
                <span className="block font-mono text-xs font-semibold text-(--w-muted) sm:text-sm">
                  <T>
                    Biggest merge ·{" "}
                    <Var>
                      <Stat>+{number.format(shipped.biggest.additions)}</Stat>
                    </Var>{" "}
                    <Var>
                      <Stat color={REMOVED}>−{number.format(shipped.biggest.deletions)}</Stat>
                    </Var>
                  </T>
                </span>
                <Quote className="block truncate text-[0.8125rem] font-semibold sm:text-base">
                  {shipped.biggest.title}
                </Quote>
              </span>
            </div>
          ) : null
        }
      />
      {/* Holds the picture's place below the words when the slide stacks. */}
      <div aria-hidden="true" className="w-full lg:hidden" style={{ aspectRatio: `${W} / ${H}` }} />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute right-0 bottom-0 -z-10 w-full lg:h-full lg:w-auto"
        style={{ aspectRatio: `${W} / ${H}` }}
      >
        <Dither
          src={art}
          data-wrapped-in=""
          data-wrapped-under=""
          className="absolute inset-0"
          style={vars({ "--i": 1 })}
        />
        {Array.from({ length: 12 }, (_, index) => {
          const point = horizon((index + 0.5) / 12, -16);
          return (
            <span
              key={index}
              data-wrapped-in=""
              data-wrapped-caption=""
              className="absolute -translate-x-1/2 -translate-y-1/2 uppercase"
              style={{ left: pct(point.x, W), top: pct(point.y, H), ...vars({ "--i": 3 }) }}
            >
              {month(index)}
            </span>
          );
        })}
        {fireballs.map((ball, index) =>
          ball.labeled ? (
            <span
              key={`${index}:${ball.title}`}
              data-wrapped-in=""
              data-wrapped-spare={linesOf(ball) < most ? "extra" : "last"}
              className={cn(
                "absolute max-sm:hidden",
                ball.side === "right" ? "ps-3" : "-translate-x-full pe-3",
                ball.below ? "pt-1" : "-translate-y-full",
              )}
              style={{
                left: pct(ball.x, W),
                top: pct(ball.y, H),
                ...vars({ "--i": 6 + index }),
              }}
            >
              <StatPill
                name={ball.title}
                value={
                  <>
                    +{kilo(ball.additions)} <Stat color={REMOVED}>−{kilo(ball.deletions)}</Stat>
                  </>
                }
              />
            </span>
          ) : null,
        )}
      </div>
    </SceneFrame>
  );
}
