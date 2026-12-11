import { Plural, T, Var } from "@t3-wrapped/text";
import type { UsageProviderKind } from "@t3tools/contracts";
import type { ComponentProps, ReactNode } from "react";

import { observeResize } from "../../t3code/lib/observeResize";
import { cn } from "../../t3code/lib/utils";
import { T3_WORDMARK_PATH } from "../../t3code/components/T3Wordmark";
import type { SceneProps } from "../labels";
import {
  Chip,
  Dither,
  FromTo,
  HeadlineName,
  Line,
  harnessOf,
  ModelMark,
  modelTint,
  CountUp,
  Odometer,
  PROJECT_TINTS,
  SceneFrame,
  SceneHeader,
  Stat,
  StatPill,
  vars,
} from "../parts";
import {
  BAYER,
  BAYER4,
  ditherPixels,
  mix,
  noise2,
  packRgba,
  scaled,
  scaledEven,
  scaledKey,
  smooth,
  type DitherArt,
} from "../art/dither";
import { ProjectIconShade } from "../art/ProjectIconShade";
import { TONES } from "../tones";
import { treemap } from "./treemap";

const pct = (fraction: number) => `${Math.max(0, Math.min(100, fraction * 100))}%`;

/** The "+N more" tile lets the sky through, since it isn't a project; any clearer and stars fight its text. */
const REST_TINT = "rgb(104 92 190 / 0.62)";

export function ThreadsScene({ stats, labels, projects }: SceneProps) {
  const { number, compact } = labels;
  const byKey = new Map(
    projects.map((project) => [`${project.environmentId}:${project.id}`, project]),
  );
  const shown = stats.projects.slice(0, 7);
  const rest = stats.projects.slice(7);
  const items = [
    ...shown.map((project, index) => ({
      key: project.key,
      title: project.title,
      value: project.threads,
      tint: PROJECT_TINTS[index] ?? "#ffffff",
      rank: index + 1,
    })),
    ...(rest.length > 0
      ? [
          {
            key: "",
            title: "",
            value: rest.reduce((sum, project) => sum + project.threads, 0),
            tint: REST_TINT,
            rank: 0,
          },
        ]
      : []),
  ];
  const layouts = [
    {
      key: "wide",
      w: 160,
      h: 112,
      min: { w: 30, h: 30 },
      text: { name: "clamp(14px, 3cqw, 16px)", count: 26, growth: 47 },
      className: "aspect-[160/112] max-sm:hidden lg:aspect-auto lg:h-[min(100cqh-8rem,44cqw)]",
    },
    {
      key: "tall",
      w: 100,
      h: 125,
      min: { w: 28, h: 28 },
      text: { name: "14px", count: 22, growth: 79 },
      className: "aspect-[4/5] sm:hidden",
    },
  ].map((frame) => ({
    ...frame,
    // The least a tile needs for its title over its count on the narrowest screens.
    tiles: treemap(items, { x: 0, y: 0, w: frame.w, h: frame.h }, frame.min),
  }));
  return (
    <SceneFrame>
      <SceneHeader
        title={
          <T>
            <Line className="text-(--w-accent)">
              <Var>
                <Odometer value={number.format(stats.threads)} />
              </Var>
            </Line>
            <Line i={1}>
              <Plural n={stats.threads} one="thread.">
                threads.
              </Plural>
            </Line>
          </T>
        }
        pills={
          <>
            {stats.subagents > 0 ? (
              <Chip i={5} tone="accent">
                <T>
                  <Var>
                    <Stat>{number.format(stats.subagents)}</Stat>
                  </Var>{" "}
                  <Plural n={stats.subagents} one="subagent">
                    subagents
                  </Plural>
                </T>
              </Chip>
            ) : null}
            <Chip i={6}>
              <T>
                <Var>
                  <Stat>{compact.format(stats.items)}</Stat>
                </Var>{" "}
                <Plural n={stats.items} one="step">
                  steps
                </Plural>
              </T>
            </Chip>
            <Chip i={7}>
              <T>
                <Var>
                  <Stat>{number.format(stats.projects.length)}</Stat>
                </Var>{" "}
                <Plural n={stats.projects.length} one="project">
                  projects
                </Plural>
              </T>
            </Chip>
          </>
        }
      />
      <div className="min-w-0">
        {layouts.map((frame) => (
          <div key={frame.key} className={cn("@container relative w-full", frame.className)}>
            {frame.tiles.map((tile, index) => {
              const { text } = frame;
              const count = number.format(tile.value);
              // Text grows with the tile, in percent of the frame's width, so the busiest projects
              // read first.
              const growth = Math.min(
                (text.growth * (tile.w * tile.h)) / (frame.w * frame.h),
                (36 * tile.h) / frame.w,
              );
              const nameSize = `max(${text.name}, min(${growth * 0.36}cqw, 22px))`;
              const countSize = `clamp(${text.count}px, ${growth}cqw, 64px)`;
              // A long count shrinks to its tile: the room inside the padding, over its digits.
              const countFit = `(${(100 * tile.w) / frame.w}cqw - 2rem) / ${count.length * 0.55}`;
              return (
                <div
                  key={tile.key || "rest"}
                  data-wrapped-pop=""
                  className="absolute p-1"
                  style={{
                    left: pct(tile.x / frame.w),
                    top: pct(tile.y / frame.h),
                    width: pct(tile.w / frame.w),
                    height: pct(tile.h / frame.h),
                    ...vars({ "--i": 3 + index * 1.6 }),
                  }}
                >
                  <div
                    className="relative flex size-full min-w-0 flex-col overflow-hidden rounded-2xl p-3 text-(--wp-ink) @lg:p-4"
                    style={{
                      backgroundColor: tile.tint,
                      color: tile.rank === 0 ? "var(--w-fg)" : undefined,
                    }}
                  >
                    {tile.rank > 0 ? (
                      <ProjectIconShade project={byKey.get(tile.key)} title={tile.title} />
                    ) : null}
                    <p
                      data-wrapped-display=""
                      data-wrapped-tile-name=""
                      className="relative -mb-[0.15em] min-w-0 shrink-0 truncate pb-[0.15em]"
                      style={{ fontSize: nameSize }}
                    >
                      {tile.rank === 0 ? (
                        <T>
                          +<Var>{number.format(rest.length)}</Var> more
                        </T>
                      ) : (
                        tile.title
                      )}
                    </p>
                    <p
                      data-wrapped-display=""
                      data-wrapped-tile-count=""
                      className="relative mt-1.5 shrink-0 self-start @lg:mt-2"
                      style={{ fontSize: `min(${countSize}, ${countFit})` }}
                    >
                      {count}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </SceneFrame>
  );
}

const ORBIT_SPOTS = [
  { x: 84, y: 30 },
  { x: 14, y: 70 },
  { x: 84, y: 76 },
  { x: 18, y: 18 },
  { x: 50, y: 96 },
] as const;

/**
 * A model's name and amount, set under its body on the orbit. Three stand abreast there at most, so
 * none is wider than a third of it.
 */
function OrbitLabel({
  model,
  amount,
  byTokens,
  className,
}: {
  model: string;
  amount: string;
  byTokens: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "grid w-max justify-items-center rounded-xl bg-(--w-bg) px-2 py-1 text-center ring-1 @sm:px-3 ring-(--w-line) ring-inset",
        className,
      )}
    >
      <span className="line-clamp-3 max-w-24 text-xs leading-tight font-semibold text-balance wrap-anywhere sm:max-w-[min(11rem,33cqw-1.5rem)] @sm:text-sm">
        {model}
      </span>
      <span className="font-mono text-2xs whitespace-nowrap text-(--w-muted) @sm:text-xs">
        {byTokens ? (
          <T>
            <Var>
              <Stat>{amount}</Stat>
            </Var>{" "}
            tokens
          </T>
        ) : (
          <T>
            <Var>
              <Stat>{amount}</Stat>
            </Var>{" "}
            threads
          </T>
        )}
      </span>
    </span>
  );
}

/** The night side of the models art: the base of its sky. */
const NIGHT = TONES.veil.bg;
/** The crew art's night: the base of its sky. */
const CREW_NIGHT = TONES.orchid.bg;

/**
 * The leading model as an eclipsed star, in the planets' own inks: a night disc to hold its mark,
 * a lit rim, and a rayed corona that dithers out into the sky.
 */
const SUN = (tint: string): DitherArt => ({
  width: 128,
  height: 128,
  draw: (scale) => {
    const size = scaled(128, scale);
    return ditherPixels(scaledKey(`model-sun:${tint}`, scale, size, size), size, size, (pixels) => {
      sunPixels(pixels, size, tint);
    });
  },
});

function sunPixels(pixels: Uint32Array, size: number, tint: string) {
  const unit = size / 128;
  const middle = Math.round(size / 2);
  const DISC = 34 * unit;
  const CORONA = 28 * unit;
  const cTint = packRgba(tint);
  const cBelt = packRgba(mix(tint, NIGHT, 0.32));
  const cNight = packRgba(mix(tint, NIGHT, 0.78));
  for (let y = 0; y < size; y += 1) {
    const dy = y - middle;
    const bRow = (y & 7) << 3;
    for (let x = 0; x < size; x += 1) {
      const dx = x - middle;
      const d = Math.sqrt(dx * dx + dy * dy);
      const pIdx = y * size + x;
      if (d <= DISC) {
        pixels[pIdx] = d >= DISC - 1.5 ? cTint : cNight;
        continue;
      }
      if (d > DISC + CORONA) continue;
      const th = BAYER[bRow | (x & 7)]!;
      const around = Math.atan2(dy, dx);
      const rays = 0.7 + 0.3 * Math.sin(around * 14 + Math.sin(around * 5) * 1.5);
      const g = (1 - (d - DISC) / CORONA) ** 1.3 * rays;
      if (g > th) pixels[pIdx] = cTint;
      else if (g * 2 > th) pixels[pIdx] = cBelt;
    }
  }
}

/** The planet's night pocket for its mark, and how far that pocket dithers out into the face. */
const POCKET = 14;
const POCKET_EDGE = 4;

/**
 * A planet seen mostly by day: a night pocket holding the mark in its own colours, then a lit
 * face, cloud belts and a dithered night edge toward the rim facing away from the sun. The
 * largest one wears a ring, which passes behind the pocket.
 */
const PLANET = (tint: string, angle: number, ringed: boolean): DitherArt => ({
  width: 80,
  height: 80,
  draw: (scale) => {
    const size = scaledEven(80, scale);
    const key = `model-planet:${tint}:${angle.toFixed(2)}:${ringed}`;
    return ditherPixels(scaledKey(key, scale, size, size), size, size, (pixels) => {
      planetPixels(pixels, size, tint, angle, ringed);
    });
  },
});

function planetPixels(
  pixels: Uint32Array,
  size: number,
  tint: string,
  angle: number,
  ringed: boolean,
) {
  const unit = size / 80;
  const middle = size / 2;
  const lx = Math.cos(angle) * 0.42;
  const ly = Math.sin(angle) * 0.42;
  const lz = Math.sqrt(1 - lx * lx - ly * ly);
  const cTint = packRgba(tint);
  const cNight = packRgba(mix(tint, NIGHT, 0.78));
  const cBelt = packRgba(mix(tint, NIGHT, 0.32));
  const cPocket = packRgba(mix(tint, NIGHT, 0.88));
  const cos = Math.cos(-0.38);
  const sin = Math.sin(-0.38);
  const inv26 = 1 / (26 * unit);
  const inv39 = 1 / (39 * unit);
  const across10 = 0.1 / unit;
  const body2 = (26 * unit) ** 2;
  const reach2 = (40 * unit) ** 2;
  const pocketR = POCKET * unit;
  const pocketEdge = POCKET_EDGE * unit;

  const ringVal = (dx: number, dy: number, front: boolean): number => {
    if (!ringed) return -1;
    const along = dx * cos + dy * sin;
    const across = -dx * sin + dy * cos;
    if (across >= 0 !== front) return -1;
    const sa = along * inv39;
    const sb = across * across10;
    const spread2 = sa * sa + sb * sb;
    if (spread2 < 0.5476 || spread2 > 1) return -1;
    return spread2 < 0.6889 ? 0.5 : 0.95;
  };

  for (let y = 0; y < size; y += 1) {
    const dy = y - middle;
    const dy2 = dy * dy;
    const bRow = (y & 7) << 3;
    const pRow = y * size;
    for (let x = 0; x < size; x += 1) {
      const dx = x - middle;
      const d2 = dx * dx + dy2;
      if (!ringed && d2 > body2) continue;
      if (d2 > reach2) continue;
      const th = BAYER[bRow | (x & 7)]!;
      const pIdx = pRow + x;

      // Measured from the art's centre, between four pixels, so the pocket dithers symmetrically.
      const pocket = Math.hypot(dx + 0.5, dy + 0.5) - pocketR;
      if (pocket <= 0) {
        pixels[pIdx] = cPocket;
        continue;
      }
      if (
        pocket < pocketEdge &&
        1 - pocket / pocketEdge > mirroredThreshold(dx < 0 ? -1 - dx : dx, dy < 0 ? -1 - dy : dy)
      ) {
        pixels[pIdx] = cPocket;
        continue;
      }

      const frontRing = ringVal(dx, dy, true);
      if (frontRing > th) {
        pixels[pIdx] = cTint;
        continue;
      }
      if (d2 <= body2) {
        const ndx = dx * inv26;
        const ndy = dy * inv26;
        const reach = d2 * inv26 * inv26;
        if (reach >= 0.42 && Math.abs(Math.sin(ndy * 9.5)) > 0.82) {
          pixels[pIdx] = cBelt;
          continue;
        }
        const nz = Math.sqrt(1 - reach);
        const lit = ndx * lx + ndy * ly + nz * lz;
        const v = lit * 1.35 - 0.05;
        pixels[pIdx] = v > th ? cTint : cNight;
        continue;
      }
      const backRing = ringVal(dx, dy, false);
      if (backRing > th) {
        pixels[pIdx] = cTint;
      }
    }
  }
}

export function ModelsScene({ stats, labels: { percent, compact, number } }: SceneProps) {
  const byTokens = stats.models.length > 0;
  const rows: { key: string; model: string; provider?: UsageProviderKind; value: number }[] =
    byTokens
      ? stats.models.map((row) => ({
          key: `${row.provider}:${row.model}`,
          model: row.model,
          provider: row.provider,
          value: row.totalTokens,
        }))
      : stats.threadModels.map((row) => ({ key: row.model, model: row.model, value: row.threads }));
  const top = rows[0];
  const total = byTokens ? stats.totalTokens || 1 : stats.threads || 1;
  const planets = rows.slice(1, 1 + ORBIT_SPOTS.length);
  const most = planets[0]?.value ?? 1;
  return (
    <SceneFrame>
      <SceneHeader
        title={
          top ? (
            <T>
              <Line>Top model</Line>
              <Line i={1} className="text-(--w-accent)" title={top.model}>
                <Var>
                  <HeadlineName name={top.model} />
                </Var>
              </Line>
            </T>
          ) : null
        }
        pills={
          top ? (
            <>
              <Chip i={5} tone="accent">
                {byTokens ? (
                  <T>
                    <Var>
                      <Stat>{percent.format(top.value / total)}</Stat>
                    </Var>{" "}
                    of tokens
                  </T>
                ) : (
                  <T>
                    <Var>
                      <Stat>{percent.format(top.value / total)}</Stat>
                    </Var>{" "}
                    of threads
                  </T>
                )}
              </Chip>
              <Chip i={6}>
                <T>
                  <Var>
                    <Stat>{number.format(stats.modelCount)}</Stat>
                  </Var>{" "}
                  <Plural n={stats.modelCount} one="model tried">
                    models tried
                  </Plural>
                </T>
              </Chip>
            </>
          ) : null
        }
      />
      {top ? (
        <div className="relative mx-auto aspect-square w-full max-w-[34rem] lg:max-w-[min(34rem,100cqh-6rem)] @container">
          <svg
            viewBox="0 0 100 100"
            aria-hidden="true"
            data-wrapped-orbit-in=""
            className="absolute inset-0 size-full overflow-visible text-(--w-fg)"
          >
            <ellipse
              cx="50"
              cy="50"
              rx="34"
              ry="34"
              fill="none"
              stroke="currentColor"
              strokeOpacity=".55"
              strokeWidth=".5"
              strokeLinecap="round"
              strokeDasharray="1.2 1.6"
            />
            <ellipse
              cx="50"
              cy="50"
              rx="47"
              ry="47"
              fill="none"
              stroke="currentColor"
              strokeOpacity=".4"
              strokeWidth=".45"
              strokeLinecap="round"
              strokeDasharray="1.2 1.6"
            />
          </svg>
          <div
            data-wrapped-fade=""
            style={vars({ "--i": 2 })}
            className="absolute inset-[36%] grid place-items-center"
          >
            <Dither
              src={SUN(modelTint(top.model, top.provider))}
              className="absolute -inset-[23%]"
            />
            <ModelMark model={top.model} provider={top.provider} className="relative size-[44%]" />
            <OrbitLabel
              model={top.model}
              amount={(byTokens ? compact : number).format(top.value)}
              byTokens={byTokens}
              className="absolute top-full left-1/2 mt-2 -translate-x-1/2 max-sm:hidden"
            />
          </div>
          <div className="absolute inset-0">
            {planets.map((planet, index) => {
              const spot = ORBIT_SPOTS[index]!;
              const size = 11 + 8 * Math.sqrt(planet.value / most);
              return (
                <div
                  key={planet.key}
                  data-wrapped-planet-in=""
                  className="absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-2"
                  style={{
                    ...vars({ "--i": index }),
                    left: `${spot.x}%`,
                    top: `${spot.y}%`,
                    width: `${size}%`,
                  }}
                >
                  <span className="relative grid aspect-square w-full place-items-center">
                    <Dither
                      src={PLANET(
                        modelTint(planet.model, planet.provider),
                        Math.atan2(50 - spot.y, 50 - spot.x),
                        index === 0,
                      )}
                      className="absolute -inset-[27%]"
                    />
                    <ModelMark
                      model={planet.model}
                      provider={planet.provider}
                      className="relative size-[38%]"
                    />
                  </span>
                  <OrbitLabel
                    model={planet.model}
                    amount={(byTokens ? compact : number).format(planet.value)}
                    byTokens={byTokens}
                  />
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </SceneFrame>
  );
}

/** The flare picture is a square of this many dither pixels, anchored to the slide's corner. */
const ART = 260;
/** The sender's sun sits past the corner, so only its upper-left limb rises into view. */
const STAR = { x: ART + 42, y: ART + 42, r: 196 } as const;
/** Where flares leave the limb, busiest first: the middle of the visible limb, then outward. */
const FLARE_ANGLES = [-2.33, -2.1, -2.56, -1.9, -2.76] as const;
/** The longest flare, and the shortest, in pixels from the limb. */
const FLARE_REACH = { min: 28, max: 120 } as const;
/** The most data pixels one flare carries; past it, each stands for several subagents. */
const MAX_EMBERS = 24;
const WORLD_R = 10;
/** Where the sender's mark sits on the star, and how big. */
const SENDER = { x: ART - 57.5, y: ART - 75.5, r: 15 } as const;
const MAX_CHIPS = 3;

interface Flare {
  readonly model: string;
  readonly count: number;
  readonly angle: number;
  readonly length: number;
  readonly embers: number;
}

/** Accents for flares between models of the same brand, so the hand-off still shows. */
const KIN_ACCENTS = ["#ffc24a", "#ff7aa8", "#c08cff"] as const;

/** A point on a flare's spine, `along` pixels out from the limb. */
const flareSpine = (flare: Flare, along: number) => ({
  x: STAR.x + Math.cos(flare.angle) * (STAR.r + along),
  y: STAR.y + Math.sin(flare.angle) * (STAR.r + along),
});

/**
 * The model's mark caps the end of its jet, on a pixel's centre so its dark pocket is symmetric
 * about it.
 */
const flareWorld = (flare: Flare) => {
  const tip = flareSpine(flare, flare.length + WORLD_R - 1);
  return { x: Math.floor(tip.x) + 0.5, y: Math.floor(tip.y) + 0.5 };
};

/** Half a jet's core width, in pixels. Its glow starts three times as wide and fans out. */
const JET_HALF = 2.2;

/** How far a mark's edge glow reaches past its disc, and the sender's penumbra past its umbra. */
const EDGE_GLOW = 6;
const PENUMBRA = 5;
/** Around a mark, a jet's fanned glow is gone inside the first radius and whole past the second. */
const WEDGE_CLEAR = [WORLD_R + 3, WORLD_R + 14] as const;

/** A Bayer threshold mirrored about a mark's centre pixel, so its glow dithers symmetrically. */
const mirroredThreshold = (dx: number, dy: number) =>
  BAYER[((Math.abs(dy) & 7) << 3) | (Math.abs(dx) & 7)]!;

/** Where along a jet its knots sit, one per ember, evenly up to just short of the world. */
const knotsAlong = (flare: Flare) =>
  Array.from(
    { length: flare.embers },
    (_, knot) => ((knot + 0.6) / (flare.embers + 0.4)) * flare.length * 0.9,
  );

/**
 * The colour each flare arrives in: its model's, except that a flare to a model of the
 * sender's own brand would end in the colour it started in, so those take a clear accent.
 */
function flareTints(sender: string, flares: readonly Flare[], tintOf: (model: string) => string) {
  let kin = 0;
  return new Map(
    flares.map((flare) => {
      const color = tintOf(flare.model);
      if (color !== tintOf(sender)) return [flare, color] as const;
      return [flare, mix(color, KIN_ACCENTS[kin++ % KIN_ACCENTS.length]!, 0.75)] as const;
    }),
  );
}

/**
 * The sender as a star in its own colours under a corona of fine hairlines, with one jet per
 * model it sent subagents to: a thin thread carrying a glowing knot per subagent inside a glow
 * that fans out toward that model's mark, shifting from the star's colours to the model's.
 */
function flareArt(
  sender: string,
  flares: readonly Flare[],
  tintOf: (model: string) => string,
): DitherArt {
  const key = `crew-flames:${sender}:${tintOf(sender)}:${flares.map((flare) => [flare.model, tintOf(flare.model), flare.angle, flare.length, flare.embers].join("/")).join("|")}`;
  return {
    width: ART,
    height: ART,
    draw: (scale) => {
      const size = scaled(ART, scale);
      return ditherPixels(scaledKey(key, scale, size, size), size, size, (pixels) =>
        drawFlares(pixels, size, sender, flares, tintOf),
      );
    },
  };
}

/**
 * Shapes are measured in design pixels from each dot's centre (`unit` dots per design pixel). Each
 * mark's pocket is centred on a dot of the drawing, so its glow still dithers mirror-symmetrically.
 */
function drawFlares(
  pixels: Uint32Array,
  size: number,
  sender: string,
  flares: readonly Flare[],
  tintOf: (model: string) => string,
) {
  const unit = size / ART;
  const design = (value: number) => (value + 0.5) / unit - 0.5;
  const onDot = (value: number) => Math.floor(value * unit) + 0.5;
  const senderX = onDot(SENDER.x);
  const senderY = onDot(SENDER.y);
  {
    const tint = tintOf(sender);
    const tipTint = flareTints(sender, flares, tintOf);
    const cWhite = packRgba("#ffffff");
    const cNight = packRgba(CREW_NIGHT);
    const cStarLight = packRgba(mix(tint, "#ffffff", 0.62));
    const cStarBody = packRgba(mix(tint, "#ffffff", 0.18));
    const cStarRim = packRgba(mix(tint, CREW_NIGHT, 0.4));
    const cStarGlow = packRgba(mix(tint, "#ffffff", 0.08));

    const cStarKnot = packRgba(mix(tint, "#ffffff", 0.45));
    const cStarCore = packRgba(mix(tint, "#ffffff", 0.35));
    const cStarMid = packRgba(tint);
    const cStarOuter = packRgba(mix(tint, CREW_NIGHT, 0.4));

    const [clearFrom, clearTo] = WEDGE_CLEAR;
    const prepared = flares.map((flare) => {
      const cos = Math.cos(flare.angle);
      const sin = Math.sin(flare.angle);
      const tipColor = tipTint.get(flare)!;
      const world = flareWorld(flare);
      return {
        cos,
        sin,
        worldX: onDot(world.x),
        worldY: onDot(world.y),
        end: flare.length - 1,
        invLength: 1 / flare.length,
        length: flare.length,
        knots: knotsAlong(flare),
        footX: STAR.x + cos * STAR.r,
        footY: STAR.y + sin * STAR.r,
        cKnot: packRgba(mix(tipColor, "#ffffff", 0.45)),
        cCore: packRgba(mix(tipColor, "#ffffff", 0.35)),
        cMid: packRgba(tipColor),
        cOuter: packRgba(mix(tipColor, CREW_NIGHT, 0.4)),
      };
    });

    const disc2 = WORLD_R * WORLD_R;
    const umbra2 = SENDER.r * SENDER.r;

    for (let y = 0; y < size; y += 1) {
      const yd = design(y);
      const dy = yd - STAR.y;
      const dy2 = dy * dy;
      const bRow = (y & 7) << 3;
      const b4Row = ((y + 1) & 3) << 2;
      const pRow = y * size;
      const sDy = y + 0.5 - senderY;
      const sDy2 = (sDy / unit) ** 2;

      for (let x = 0; x < size; x += 1) {
        const xd = design(x);
        const th = BAYER[bRow | (x & 7)]!;
        const pIdx = pRow + x;

        // 1. Each receiver's mark sits on a solid night disc wider than the mark.
        let onDisc = false;
        for (const f of prepared) {
          const wDx = (x + 0.5 - f.worldX) / unit;
          const wDy = (y + 0.5 - f.worldY) / unit;
          if (wDx * wDx + wDy * wDy <= disc2) {
            onDisc = true;
            break;
          }
        }
        if (onDisc) {
          pixels[pIdx] = cNight;
          continue;
        }

        // 2. The sender's sunspot: a solid umbra wider than its mark, then a penumbra.
        const sDx = x + 0.5 - senderX;
        const sD2 = (sDx / unit) ** 2 + sDy2;
        if (sD2 <= umbra2) {
          pixels[pIdx] = cNight;
          continue;
        }
        const pastUmbra = Math.sqrt(sD2) - SENDER.r;
        if (
          pastUmbra < PENUMBRA &&
          0.95 * (1 - pastUmbra / PENUMBRA) ** 1.2 > mirroredThreshold(sDx, sDy)
        ) {
          pixels[pIdx] = cStarRim;
          continue;
        }

        // 3. Flares (first matching flare along spine)
        const dx = xd - STAR.x;
        let hitFlare = false;
        for (const f of prepared) {
          const along = dx * f.cos + dy * f.sin - STAR.r;
          if (along < -2 || along > f.end) continue;
          const t = along <= 0 ? 0 : along >= f.length ? 1 : along * f.invLength;
          const across = Math.abs(-dx * f.sin + dy * f.cos);
          const gHalf = JET_HALF * 3 + 9 * t ** 1.4;
          if (across > gHalf) continue;
          const spread = across / gHalf;
          const inner = across / JET_HALF;
          const wDx = (x + 0.5 - f.worldX) / unit;
          const wDy = (y + 0.5 - f.worldY) / unit;
          const clear = smooth(clearFrom, clearTo, Math.sqrt(wDx * wDx + wDy * wDy));
          const isStar = 1 - smooth(0.2, 0.85, t) > BAYER4[b4Row | ((x + 2) & 3)]!;

          // Knot glow
          let knotDist2 = Infinity;
          for (const kat of f.knots) {
            const kd = along - kat;
            const d2 = kd * kd + across * across;
            if (d2 < knotDist2) knotDist2 = d2;
          }
          if (knotDist2 < 14.44) {
            const kv = (1 - Math.sqrt(knotDist2) / 3.8) * 1.3;
            if ((kv > 1 ? 1 : kv) > th) {
              pixels[pIdx] = isStar ? cStarKnot : f.cKnot;
              hitFlare = true;
              break;
            }
          }
          if (inner < 0.5 && 1 - 0.35 * t > th) {
            pixels[pIdx] = isStar ? cStarCore : f.cCore;
            hitFlare = true;
            break;
          }
          if (inner < 1 && 0.8 - 0.35 * t > th) {
            pixels[pIdx] = isStar ? cStarMid : f.cMid;
            hitFlare = true;
            break;
          }
          if ((0.22 + 0.2 * t) * (1 - spread) ** 0.8 * clear > th) {
            pixels[pIdx] = isStar ? cStarOuter : f.cOuter;
            hitFlare = true;
            break;
          }
          break;
        }
        if (hitFlare) continue;

        // 4. A mark's edge glow: dense at its disc and thinning out, mirrored about the mark.
        let lit = 0;
        for (const f of prepared) {
          const wDx = x + 0.5 - f.worldX;
          const wDy = y + 0.5 - f.worldY;
          const past = Math.sqrt(wDx * wDx + wDy * wDy) / unit - WORLD_R;
          if (past >= EDGE_GLOW) continue;
          const g = 0.85 * (1 - past / EDGE_GLOW) ** 1.4;
          const markTh = mirroredThreshold(wDx, wDy);
          if (g > markTh) lit = f.cMid;
          else if (g * 1.7 > markTh) lit = f.cOuter;
          break;
        }
        if (lit !== 0) {
          pixels[pIdx] = lit;
          continue;
        }

        // 5. Star disc, footpoints, limb darkening, and corona
        const fromStar = Math.sqrt(dx * dx + dy2) - STAR.r;
        if (fromStar <= 1) {
          let footHit = false;
          for (const f of prepared) {
            const fdx = xd - f.footX;
            const fdy = yd - f.footY;
            const fd2 = fdx * fdx + fdy * fdy;
            if (fd2 < 81 && 0.9 * (1 - Math.sqrt(fd2) / 9) > th) {
              pixels[pIdx] = cStarLight;
              footHit = true;
              break;
            }
          }
          if (footHit) continue;
        }
        if (fromStar <= 0) {
          const depth = -fromStar;
          if (depth >= 12) {
            const v = 0.25 + depth / 110;
            pixels[pIdx] = (v > 0.92 ? 0.92 : v) > th ? cStarLight : cStarBody;
          } else {
            pixels[pIdx] = depth / 12 > th ? cStarBody : cStarRim;
          }
          continue;
        }
        if (fromStar <= 34) {
          const around = Math.atan2(dy, dx);
          const hairs = 0.55 + 0.45 * Math.sin(around * 170 + Math.sin(around * 37) * 2);
          if (0.55 * (1 - fromStar / 34) ** 1.5 * hairs > th) {
            pixels[pIdx] = cStarGlow;
          }
        }
      }
    }

    // 6. Solid 2x2 data embers on top
    for (let fi = 0; fi < flares.length; fi += 1) {
      const flare = flares[fi]!;
      for (const along of prepared[fi]!.knots) {
        const point = flareSpine(flare, along);
        const x0 = Math.round((point.x + 0.5) * unit - 0.5) - 1;
        const y0 = Math.round((point.y + 0.5) * unit - 0.5) - 1;
        for (let ey = y0; ey <= y0 + 1; ey += 1) {
          if (ey < 0 || ey >= size) continue;
          const rowOff = ey * size;
          for (let ex = x0; ex <= x0 + 1; ex += 1) {
            if (ex >= 0 && ex < size) pixels[rowOff + ex] = cWhite;
          }
        }
      }
    }
  }
}

/** A model's mark in its own brand colours, sized to the dark pocket the art leaves for it. */
function MarkBadge({
  model,
  provider,
  className,
  ...props
}: ComponentProps<"span"> & { model: string; provider: UsageProviderKind | undefined }) {
  return (
    <span className={cn("grid aspect-square place-items-center", className)} {...props}>
      <ModelMark model={model} provider={provider} className="size-[70%]" />
    </span>
  );
}

function RouteChip({
  from,
  to,
  count,
  i,
  number,
  harness,
}: {
  from: string;
  to: string;
  count: number;
  i: number;
  number: Intl.NumberFormat;
  harness: (model: string) => UsageProviderKind | undefined;
}) {
  return (
    <Chip i={i} trail={<Stat>{number.format(count)}</Stat>}>
      <FromTo
        from={from}
        fromMark={<ModelMark model={from} provider={harness(from)} className="size-4 shrink-0" />}
        joiner={<T>sent subagents to</T>}
        to={to}
        toMark={<ModelMark model={to} provider={harness(to)} className="size-4 shrink-0" />}
      />
    </Chip>
  );
}

/** Where a label sits by a flare's world: centred just above it, the same for every world. */
function labelPlacement(flare: Flare) {
  const world = flareWorld(flare);
  return { x: world.x, y: world.y - WORLD_R - EDGE_GLOW };
}

/** The least room, in CSS pixels, kept between two labels, and from a label to the stage's edge. */
const LABEL_GAP = 4;
const LABEL_INSET = 10;
/** The room between the words and the picture where they stack, which labels may lift into. */
const STACK_GAP = 40;

/**
 * Keeps the labels inside the picture and off each other, so neighbours on a narrow screen stay
 * apart. One that would cover another world, or the label of a lower one, lifts just far enough to
 * clear it, or slides aside if that would take it off the slide. Sizes come from layout, not
 * on-screen boxes, so the labels' entrance motion can't skew them.
 */
function spreadCrowdedLabels(art: HTMLElement, flares: readonly Flare[]) {
  const nodes = [...art.querySelectorAll<HTMLElement>("[data-wrapped-crew-label]")];
  const scaleX = art.clientWidth / ART;
  const scaleY = art.clientHeight / ART;
  // Stacked under the words, the picture starts part way down the slide.
  const stacked = art.offsetTop > 0;
  const highest = stacked ? LABEL_INSET - STACK_GAP : LABEL_INSET;
  // Beside the words, a label may slide out past the picture's near edge; stacked, that's the slide's.
  const leftmost = stacked ? LABEL_INSET : -Infinity;
  const labels = nodes.map((node, index) => {
    const anchor = labelPlacement(flares[index]!);
    const x = anchor.x * scaleX;
    const bottom = anchor.y * scaleY;
    const [width, height] = [node.offsetWidth, node.offsetHeight];
    const left = Math.min(art.clientWidth - LABEL_INSET - width, x - width / 2);
    return { node, x, bottom, width, height, left: Math.max(LABEL_INSET, left) };
  });
  const taken = flares.map((flare) => {
    const { x, y } = flareWorld(flare);
    return {
      left: (x - WORLD_R) * scaleX,
      right: (x + WORLD_R) * scaleX,
      top: (y - WORLD_R) * scaleY,
      bottom: (y + WORLD_R) * scaleY,
    };
  });
  for (const label of labels.toSorted((a, b) => b.bottom - a.bottom)) {
    const { width, height } = label;
    let { left, bottom } = label;
    for (const other of taken.toSorted((a, b) => b.bottom - a.bottom)) {
      const apart =
        left + width + LABEL_GAP <= other.left ||
        left >= other.right + LABEL_GAP ||
        bottom - height >= other.bottom + LABEL_GAP ||
        bottom + LABEL_GAP <= other.top;
      if (apart) continue;
      const lifted = other.top - LABEL_GAP;
      if (lifted - height >= highest) bottom = lifted;
      else left = Math.max(leftmost, other.left - LABEL_GAP - width);
    }
    taken.push({ left, right: left + width, top: bottom - height, bottom });
    label.node.style.setProperty("--lift", `${label.bottom - bottom}px`);
    label.node.style.setProperty("--shift", `${left + width / 2 - label.x}px`);
  }
}

/**
 * The model that spawned the most subagents on other models, as a sun rising out of the
 * slide's corner. Each model it sent them to is a solar flare as long as its count, with that
 * world riding the tip. Every other sender and receiver pair is a chip under the headline.
 */
export function CrewScene({ stats, labels: { number } }: SceneProps) {
  const { routes } = stats.delegation;
  const harness = (model: string) => harnessOf(stats.models, model);
  const tintOf = (model: string) => modelTint(model, harness(model));
  const sentBy = new Map<string, number>();
  for (const route of routes) sentBy.set(route.from, (sentBy.get(route.from) ?? 0) + route.count);
  const sender = [...sentBy].toSorted((a, b) => b[1] - a[1])[0]?.[0];
  if (!sender) return null;
  const own = routes.filter((route) => route.from === sender);
  const others = routes.filter((route) => route.from !== sender);
  const shown = own.slice(0, FLARE_ANGLES.length);
  const most = shown[0]?.count ?? 1;
  const perEmber = Math.max(1, Math.ceil(most / MAX_EMBERS));
  const flares = shown.map((route, index): Flare => ({
    model: route.to,
    count: route.count,
    angle: FLARE_ANGLES[index]!,
    length: FLARE_REACH.min + (FLARE_REACH.max - FLARE_REACH.min) * (route.count / most),
    embers: Math.ceil(route.count / perEmber),
  }));
  const unshown = own.length - shown.length + Math.max(0, others.length - MAX_CHIPS);
  const at = (x: number, y: number) => ({ left: pct(x / ART), top: pct(y / ART) });
  const labelSpots = flares.map(labelPlacement);
  const spreadLabels = (art: HTMLDivElement | null) => {
    if (!art) return;
    const labels = [...art.querySelectorAll("[data-wrapped-crew-label]")];
    return observeResize([art, ...labels], () => spreadCrowdedLabels(art, flares));
  };

  return (
    <SceneFrame>
      <SceneHeader
        title={
          <T>
            <Line className="text-(--w-accent)" title={sender}>
              <Var>
                <HeadlineName name={sender} />
              </Var>
            </Line>
            <Line i={1}>called in backup.</Line>
          </T>
        }
        sub={
          <T>
            It sent{" "}
            <Var>
              <Stat>{number.format(sentBy.get(sender) ?? 0)}</Stat>
            </Var>{" "}
            <Plural n={sentBy.get(sender) ?? 0} one="subagent">
              subagents
            </Plural>{" "}
            to other models, more than any other model you used.
          </T>
        }
        pillsIn="column"
        pills={
          others.length > 0 || unshown > 0 ? (
            <>
              {others.slice(0, MAX_CHIPS).map((route, index) => (
                <RouteChip
                  key={`${route.from}\0${route.to}`}
                  from={route.from}
                  to={route.to}
                  count={route.count}
                  i={6 + index}
                  number={number}
                  harness={harness}
                />
              ))}
              {unshown > 0 ? (
                <Chip i={9}>
                  <T>
                    +
                    <Var>
                      <Stat>{number.format(unshown)}</Stat>
                    </Var>{" "}
                    <Plural n={unshown} one="more route">
                      more routes
                    </Plural>
                  </T>
                </Chip>
              ) : null}
            </>
          ) : null
        }
      />
      {/* Holds the flares' place below the words when the slide stacks. */}
      <div
        aria-hidden="true"
        className="aspect-square w-full max-w-[30rem] lg:aspect-auto lg:max-w-none"
      />
      <div
        ref={spreadLabels}
        aria-hidden="true"
        className="pointer-events-none absolute right-0 bottom-0 -z-10 aspect-square w-full max-w-[30rem] lg:h-[min(100%,56cqw)] lg:w-auto lg:max-w-none"
      >
        <Dither
          src={flareArt(sender, flares, tintOf)}
          data-wrapped-in=""
          data-wrapped-under=""
          className="absolute inset-0"
          style={vars({ "--i": 1 })}
        />
        <span
          data-wrapped-pop=""
          className="absolute -translate-x-1/2 -translate-y-1/2"
          style={{
            ...at(SENDER.x, SENDER.y),
            width: pct((SENDER.r * 2) / ART),
            ...vars({ "--i": 3 }),
          }}
        >
          <MarkBadge model={sender} provider={harness(sender)} />
          <span className="absolute top-[118%] left-1/2 -translate-x-1/2 max-sm:[&_span]:max-w-24">
            <StatPill name={sender} />
          </span>
        </span>
        {flares.map((flare, index) => {
          const world = flareWorld(flare);
          return (
            <MarkBadge
              key={flare.model}
              model={flare.model}
              provider={harness(flare.model)}
              data-wrapped-pop=""
              className="absolute -translate-x-1/2 -translate-y-1/2"
              style={{
                ...at(world.x, world.y),
                width: pct((WORLD_R * 2) / ART),
                ...vars({ "--i": 6 + index * 2 }),
              }}
            />
          );
        })}
        {flares.map((flare, index) => {
          const label = labelSpots[index]!;
          return (
            <span
              key={flare.model}
              data-wrapped-in=""
              data-wrapped-crew-label=""
              className="absolute"
              style={{
                ...at(label.x, label.y),
                transform:
                  "translate(calc(-50% + var(--shift, 0px)), calc(-100% - var(--lift, 0px)))",
                ...vars({ "--i": 8 + index }),
              }}
            >
              <StatPill name={flare.model} value={number.format(flare.count)} />
            </span>
          );
        })}
      </div>
    </SceneFrame>
  );
}

/** A receipt line with dot leaders; the total and the caching savings print a size up. */
function Leader({
  label,
  value,
  size,
}: {
  label: ReactNode;
  value: string;
  size?: "total" | "savings";
}) {
  return (
    <div
      className={cn(
        "flex items-baseline gap-2",
        size === "total" && "text-lg font-bold",
        size === "savings" && "mt-2 text-sm",
      )}
    >
      <span className="min-w-0 truncate">{label}</span>
      <span
        aria-hidden="true"
        className="min-w-4 flex-1 border-b border-dotted border-current/40"
      />
      <span className={cn("shrink-0 tabular-nums", size === "savings" && "font-bold")}>
        {value}
      </span>
    </div>
  );
}

const RECEIPT_STARS: readonly (readonly [x: number, y: number, big: boolean])[] = [
  [8, 9, false],
  [21, 30, true],
  [34, 14, false],
  [47, 4, false],
  [52, 38, false],
  [14, 47, false],
  [40, 46, false],
  [70, 6, true],
  [114, 9, false],
  [118, 40, true],
  [113, 47, false],
  [161, 44, false],
  [96, 4, false],
  [126, 5, false],
  [58, 22, false],
  [162, 8, true],
];

/**
 * The receipt's header picture as a thermal printer would print it: one ink, ordered dither. The
 * T3 mark sits centered in the sky over a world's horizon, a ringed planet off to the right.
 */
const RECEIPT_PRINT = (): DitherArt => ({
  width: 168,
  height: 76,
  draw: (scale) => {
    const width = scaled(168, scale);
    const height = scaled(76, scale);
    return ditherPixels(scaledKey("receipt-print", scale, width, height), width, height, (pixels) =>
      drawReceiptPrint(pixels, width, height),
    );
  },
});

/** Shapes are measured in design pixels from each dot's centre; the stars stay single dots. */
function drawReceiptPrint(pixels: Uint32Array, width: number, height: number) {
  const unit = width / 168;
  const design = (value: number) => (value + 0.5) / unit - 0.5;
  {
    const ink = packRgba("#17130a");
    const logo = new Uint8Array(width * height);
    const mark = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    if (mark) {
      mark.canvas.width = width;
      mark.canvas.height = height;
      const size = (26 / 56.96) * unit;
      mark.setTransform(
        size,
        0,
        0,
        size,
        (84 - 21.5) * unit - 15.5309 * size,
        14 * unit - 37 * size,
      );
      // oxlint-disable-next-line unicorn/no-array-fill-with-reference-type -- canvas fill, not Array#fill
      mark.fill(new Path2D(T3_WORDMARK_PATH));
      const alpha = mark.getImageData(0, 0, width, height).data;
      for (let index = 0; index < logo.length; index += 1)
        logo[index] = alpha[index * 4 + 3]! >= 128 ? 1 : 0;
    }
    const PX = 141;
    const PY = 25;
    const PR = 10;
    const HR = 330;
    const HY = 76 - 22 + HR;
    const cos = Math.cos(-0.32);
    const sin = Math.sin(-0.32);
    for (let y = 0; y < height; y += 1) {
      const yd = design(y);
      for (let x = 0; x < width; x += 1) {
        const xd = design(x);
        const index = y * width + x;
        if (logo[index]) continue;
        // Sky: solid ink, a faint glow off the top left.
        let b = 0.3 * Math.max(0, 1 - Math.hypot(xd, yd + 8) / 60) ** 1.8;
        // Horizon: a dark banded face, a bright limb, and a thin atmosphere above it.
        const hd = Math.hypot(xd - 84, yd - HY);
        if (hd <= HR) {
          const depth = HR - hd;
          b =
            depth < 1.4
              ? 1
              : 0.24 * smooth(9, 0, depth) + 0.1 * noise2(xd / 22, yd / 3.2) * smooth(2, 8, depth);
        } else if (hd - HR < 7) {
          b = Math.max(b, 0.55 * (1 - (hd - HR) / 7) ** 1.4);
        }
        // Ringed planet, lit from the upper left; the ring passes in front of its lower half.
        const dx = xd - PX;
        const dy = yd - PY;
        const ringX = dx * cos - dy * sin;
        const ringY = (dx * sin + dy * cos) * 3.6;
        const ring = Math.hypot(ringX, ringY);
        const onRing = ring > 13.6 && ring < 17;
        const inDisc = dx * dx + dy * dy <= PR * PR;
        if (onRing && (ringY > 0 || !inDisc)) {
          b = 1;
        } else if (inDisc && ringY > 0 && ring > 12.4 && ring < 18.2) {
          // A dark gap keeps the near side of the ring off the planet's face.
          b = 0;
        } else if (inDisc) {
          const nx = dx / PR;
          const ny = dy / PR;
          const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
          const light = Math.max(0, -0.55 * nx - 0.6 * ny + 0.58 * nz);
          b = 0.04 + light * 0.96;
        }
        if (b <= BAYER[((y & 7) << 3) | (x & 7)]!) pixels[index] = ink;
      }
    }
    for (const [designX, designY, big] of RECEIPT_STARS) {
      const x = Math.round((designX + 0.5) * unit - 0.5);
      const y = Math.round((designY + 0.5) * unit - 0.5);
      pixels[y * width + x] = 0;
      if (big)
        for (const [ox, oy] of [
          [-1, 0],
          [1, 0],
          [0, -1],
          [0, 1],
        ] as const)
          pixels[(y + oy) * width + x + ox] = 0;
    }
  }
}

export function MoneyScene({ stats, year, labels: { usd, number } }: SceneProps) {
  const priced = stats.models
    .filter((row) => row.costUsd >= 0.5)
    .toSorted((a, b) => b.costUsd - a.costUsd);
  const total = usd.format(stats.costUsd);
  return (
    <SceneFrame>
      <SceneHeader
        title={
          <>
            <Line className="text-(--w-accent)">
              <CountUp value={stats.costUsd} format={(value) => usd.format(value)} />
            </Line>
            <Line i={1}>
              <T>in tokens.</T>
            </Line>
          </>
        }
      />
      <div className="mx-auto w-full max-w-sm">
        <div
          aria-hidden="true"
          className="relative z-10 h-3.5 rounded-full bg-(--wp-ink) shadow-lg"
        />
        <div data-wrapped-receipt-slot="" data-wrapped-print="" className="-mt-2">
          <div
            data-wrapped-receipt=""
            className="bg-(--wp-paper) px-6 pt-7 pb-9 font-mono text-xs text-(--wp-ink) uppercase shadow-2xl shadow-black/30"
          >
            <Dither
              src={RECEIPT_PRINT()}
              data-wrapped-receipt-print=""
              role="img"
              aria-hidden={false}
              aria-label="T3 Code"
              className="-mx-1 -mt-2 aspect-168/76"
            />
            <p className="mt-4 text-center text-sm font-bold tracking-widest">
              <T>
                Year in review · <Var>{year}</Var>
              </T>
            </p>
            <p className="mt-1 text-center text-2xs tracking-widest opacity-60">
              <T>
                <Plural
                  n={stats.sessions}
                  one={
                    <>
                      <Var>{number.format(stats.sessions)}</Var> session
                    </>
                  }
                >
                  <Var>{number.format(stats.sessions)}</Var> sessions
                </Plural>
              </T>
            </p>
            <div className="my-4 border-t border-dashed border-current/40" />
            <div className="grid grid-cols-1 gap-1.5">
              {priced.slice(0, 6).map((row) => (
                <div key={`${row.provider}:${row.model}`} className="flex items-center gap-2">
                  <ModelMark
                    model={row.model}
                    provider={row.provider}
                    paper
                    className="size-3.5 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <Leader label={row.model} value={usd.format(row.costUsd)} />
                  </div>
                </div>
              ))}
            </div>
            <div aria-hidden="true" className="my-4 h-1 border-y border-current/60" />
            <Leader size="total" label={<T>Total</T>} value={total} />
            {stats.cacheSavingsUsd >= 1 ? (
              <Leader
                size="savings"
                label={<T>Saved with caching</T>}
                value={usd.format(stats.cacheSavingsUsd)}
              />
            ) : null}
            <div className="my-4 border-t border-dashed border-current/40" />
            <p className="text-center text-2xs tracking-widest opacity-60">
              <T>Thank you for building</T>
            </p>
          </div>
        </div>
      </div>
    </SceneFrame>
  );
}
