import { cn } from "../../lib/utils";
import { Dither, StatPill, vars } from "./WrappedParts";
import { BAYER, ditherPixels, mix, noise2, packRgba, smooth } from "./wrappedDither";
import type { WrappedStats } from "./wrappedStats";

/** One stage of the rocket: one kind of token, as providers bill it. */
export interface RocketStage {
  readonly key: string;
  readonly name: string;
  readonly amount: number;
  readonly label: string;
  readonly tint: string;
}

/** The rocket picture's square canvas, the whole right half of the slide. */
const CANVAS = { w: 300, h: 300, axis: 182 } as const;
/** The rocket always stands this tall on the pad, its base on `base` and its nose cone above `peak`. */
const PAD = { ground: 266, base: 256, peak: 68, half: 13, nose: 22 } as const;
const TOWER = { left: CANVAS.axis - 60, right: CANVAS.axis - 42 } as const;
/** The pad's night, shared with the tokens slide. */
export const PAD_NIGHT = "#011311";
const PLAIN_TINT = "#d8d4e6";
/**
 * Stage colors that say what each kind is: the cached bulk is the plain white body, the other
 * input kinds cool, output warm. All stay off model brand hues so the hull never reads as a model.
 */
const STAGE_TINTS = {
  cached: "#ece8dc",
  writes: "#a9b4d0",
  input: "#7cc4ff",
  output: "#ffb547",
} as const;
/**
 * Cached input is usually nearly all of an agent's tokens, so the others would be hairlines. The
 * smallest keeps this many pixels of hull and each larger one `STEP_PX` more per doubling, taken
 * from the biggest: not to scale, but in order, so a bigger amount never looks smaller.
 */
const MIN_STAGE_PX = 6;
const STEP_PX = 1.5;
/** Room between the hull and the stage labels for the lines that join them. */
const LEADER = 16;
/**
 * Where a leader line turns up toward its label, as a share of the gap: higher stages turn nearer
 * the hull, so stacked leaders nest instead of crossing.
 */
const leaderElbow = (index: number, count: number) =>
  count > 1 ? 25 + (50 * (count - 1 - index)) / (count - 1) : 50;
/** The brand already shows on the mark, so labels drop it. */
const at = (value: number, of: number) => `${(value / of) * 100}%`;
/**
 * Narrow slides stack the picture under the words. The pad rocket shifts left so the stage labels
 * on its right fit; the flying one is shorter, as its jets and their labels fan out left and down.
 */
const CONTAINER = {
  pad: "pointer-events-none relative mx-auto -mb-9 aspect-square h-[36dvh] -translate-x-[16%] sm:-mb-10 lg:absolute lg:right-0 lg:bottom-0 lg:-z-10 lg:m-0 lg:h-full lg:translate-x-0",
  flight:
    "pointer-events-none relative mx-auto -mb-9 aspect-square h-[31dvh] translate-x-[5%] sm:-mb-10 lg:absolute lg:right-0 lg:bottom-0 lg:-z-10 lg:m-0 lg:h-full lg:translate-x-0",
} as const;

/** A round ruler step, 1, 2, 2.5 or 5 times a power of ten, giving at most `most` floors. */
export function rulerStep(total: number, most = 5) {
  const rough = total / most;
  const power = 10 ** Math.floor(Math.log10(rough));
  return ([1, 2, 2.5, 5, 10] as const)
    .map((factor) => factor * power)
    .find((step) => step >= rough)!;
}

/**
 * The rocket's stages from the year's tokens, bottom up, in the terms provider pricing uses:
 * input read back from cache, cache writes, plain input, then output (reasoning included).
 */
export function tokenStages(
  stats: Pick<
    WrappedStats,
    "cachedTokens" | "cacheWriteTokens" | "uncachedInputTokens" | "outputTokens"
  >,
  names: Record<keyof typeof STAGE_TINTS, string>,
  format: (amount: number) => string,
): RocketStage[] {
  return (
    [
      ["cached", stats.cachedTokens],
      ["writes", stats.cacheWriteTokens],
      ["input", stats.uncachedInputTokens],
      ["output", stats.outputTokens],
    ] as const
  )
    .filter(([, amount]) => amount > 0)
    .map(([key, amount]) => ({
      key,
      name: names[key],
      amount,
      label: format(amount),
      tint: STAGE_TINTS[key],
    }));
}

/**
 * Where each stage sits, bottom up, and where its label goes: beside the stage's middle, or a
 * label's height above the last one when thin neighbours would stack them. That height is the
 * pill's own (`--label-gap`), as canvas units shrink with the slide and pills do not.
 */
/** Each stage's height in canvas pixels; see `MIN_STAGE_PX`. Sums to the true total. */
export function stageHeights(amounts: readonly number[], perUnit: number) {
  const heights = amounts.map((amount) => amount * perUnit);
  const biggest = heights.indexOf(Math.max(...heights));
  const smallest = Math.min(...amounts.filter((_, index) => index !== biggest));
  for (const [index, amount] of amounts.entries()) {
    if (index === biggest) continue;
    const floor = MIN_STAGE_PX + STEP_PX * Math.log2(amount / smallest);
    if (heights[index]! >= floor) continue;
    heights[biggest]! -= floor - heights[index]!;
    heights[index] = floor;
  }
  return heights;
}

function stackStages(stages: readonly RocketStage[], base: number, perUnit: number) {
  const heights = stageHeights(
    stages.map((stage) => stage.amount),
    perUnit,
  );
  const placed = [];
  const labelAt: string[] = [];
  const middles: string[] = [];
  let bottom = base;
  for (const [index, stage] of stages.entries()) {
    const top = bottom - heights[index]!;
    placed.push({ stage, bottom, top, tint: stage.tint });
    const middle = at((top + bottom) / 2, CANVAS.h);
    const below = labelAt[index - 1];
    labelAt.push(below ? `min(${middle}, calc(${below} - var(--label-gap)))` : middle);
    middles.push(middle);
    bottom = top;
  }
  return { placed, labelAt, middles };
}

type Placed = ReturnType<typeof stackStages>["placed"];

/**
 * Paints the upright rocket body directly into a 32-bit pixel buffer, strictly within its tight
 * bounding box so empty sky pixels cost nothing.
 */
function paintRocketBody(pixels: Uint32Array, placed: Placed, night: string) {
  const half = PAD.half;
  const base = PAD.base;
  const peak = PAD.peak;
  const nose = PAD.nose;
  const axis = CANVAS.axis;
  const bell = half * 0.58;
  const nightColor = packRgba(night);
  const noseLight = packRgba("#e9e6f2");
  const noseDark = packRgba("#4a4658");
  const bellColor = packRgba(mix(night, "#ffffff", 0.15));
  const stageColors = placed.map((entry) => ({
    top: entry.top,
    bottom: entry.bottom,
    light: packRgba(entry.tint),
    dark: packRgba(mix(entry.tint, night, 0.4)),
  }));

  const x0 = Math.max(0, Math.floor(axis - half - 4));
  const x1 = Math.min(CANVAS.w, Math.ceil(axis + half + 5));
  const y0 = Math.max(0, Math.floor(peak - nose));
  const y1 = Math.min(CANVAS.h, Math.ceil(base + 7));
  const invSpan = 1 / (half * 2);

  for (let y = y0; y < y1; y += 1) {
    const bRow = (y & 7) << 3;
    const pRow = y * CANVAS.w;
    // Nose cone
    if (y < peak) {
      const rise = peak - y;
      if (rise >= 0 && rise <= nose) {
        const halfW = half * Math.sqrt(1 - rise / nose);
        const nx0 = Math.max(x0, Math.floor(axis - halfW));
        const nx1 = Math.min(x1, Math.ceil(axis + halfW));
        for (let x = nx0; x < nx1; x += 1) {
          const off = x - axis;
          if (Math.abs(off) > halfW) continue;
          const v = 0.95 - ((off + halfW) / (halfW * 2 + 0.01)) * 0.8;
          pixels[pRow + x] = v > BAYER[bRow | (x & 7)]! ? noseLight : noseDark;
        }
      }
      continue;
    }
    // Engine bells
    if (y > base) {
      if (y <= base + 6) {
        const flare = (y - base) * 0.6;
        const limit = half * 0.17 + flare;
        for (let x = x0; x < x1; x += 1) {
          const dx = x - axis;
          if (Math.abs(dx + bell) < limit || Math.abs(dx) < limit || Math.abs(dx - bell) < limit) {
            pixels[pRow + x] = bellColor;
          }
        }
      }
      continue;
    }
    // Stages & interstage seams
    let isSeam = false;
    let stage: (typeof stageColors)[number] | undefined;
    for (const entry of stageColors) {
      if (Math.abs(y - entry.top) < 0.8) {
        isSeam = true;
        break;
      }
      if (!stage && y <= entry.bottom && y >= entry.top) {
        stage = entry;
      }
    }
    const sx0 = Math.max(x0, Math.ceil(axis - half));
    const sx1 = Math.min(x1, Math.floor(axis + half) + 1);
    for (let x = sx0; x < sx1; x += 1) {
      if (Math.abs(x - axis) > half) continue;
      if (isSeam) {
        pixels[pRow + x] = nightColor;
      } else if (stage) {
        const v = 1.3 - ((x - (axis - half)) * invSpan) ** 1.1;
        pixels[pRow + x] = v > BAYER[bRow | (x & 7)]! ? stage.light : stage.dark;
      }
    }
  }
}

function StageMark({ tint }: { tint: string }) {
  return (
    <span className="grid size-6 shrink-0 place-items-center rounded-full bg-(--wp-night) ring-1 ring-white/15 sm:size-8 lg:size-9">
      <span className="size-[38%] rounded-full" style={{ backgroundColor: tint }} />
    </span>
  );
}

/** The rocket on the pad: its stages stacked to the same height whatever the amounts. */
function padRocket(stages: readonly RocketStage[]) {
  const body =
    stages.length > 0 ? stages : [{ key: "", name: "", amount: 1, label: "", tint: PLAIN_TINT }];
  const total = body.reduce((sum, stage) => sum + stage.amount, 0) || 1;
  const { placed } = stackStages(body, PAD.base, (PAD.base - PAD.peak) / total);
  const hull = stages.length > 0 ? placed : placed.map((entry) => ({ ...entry, tint: PLAIN_TINT }));
  return {
    key: hull.map((entry) => [entry.stage.key, entry.top.toFixed(1)].join("/")).join("|"),
    hull,
  };
}

/**
 * A rocket on the pad at night: each stage is one kind of token, so the stack is the whole
 * amount. The launch tower beside it is the ruler, one lit floor per
 * `step`. The night and rim colors come from the chapter's sky.
 */
export function RocketArt({
  stages,
  step,
  floorLabel,
  night,
  rim,
}: {
  stages: readonly RocketStage[];
  step: number;
  floorLabel: (amount: number) => string;
  night: string;
  rim: string;
}) {
  const total = stages.reduce((sum, stage) => sum + stage.amount, 0) || 1;
  const base = PAD.base;
  const perUnit = (PAD.base - PAD.peak) / total;
  const { placed, labelAt, middles } = stackStages(stages, base, perUnit);
  const floors = Array.from({ length: Math.floor(total / step) }, (_, index) => (index + 1) * step);
  const key = `rocket:${night}:${placed.map((entry) => [entry.stage.key, entry.top.toFixed(1)].join("/")).join("|")}:${floors.length}`;
  const rocket = padRocket(stages);
  const surface = ditherPixels(key, CANVAS.w, CANVAS.h, (pixels) => {
    const floorYs = new Set(floors.map((amount) => Math.round(base - amount * perUnit)));
    const towerTop = PAD.peak - PAD.nose - 6;
    const cFloor = packRgba("#ffe7c2");
    const cTowerLight = packRgba(mix(night, "#ffffff", 0.55));
    const cTowerDark = packRgba(mix(night, "#ffffff", 0.22));
    const cArm = packRgba(mix(night, "#ffffff", 0.3));
    const cSteam = packRgba(mix("#ffe2c4", night, 0.35));
    const cGroundRim = packRgba(mix(night, rim, 0.55));
    const cGround = packRgba(night);
    const cHorizon = packRgba(mix(rim, night, 0.35));
    const cGlow = packRgba(mix("#ffcf9a", night, 0.6));
    const glowR2 = 120 * 120;
    const invGlowR = 1 / 120;
    const towerSpan = TOWER.right - TOWER.left;

    // The flat ground thins out toward both sides, densest under the pad, so it dissolves into the
    // sky instead of stopping where the picture does (on narrow slides that is mid-slide).
    const groundFade = Float32Array.from(
      { length: CANVAS.w },
      (_, x) => smooth(0, CANVAS.axis - PAD.half, x) ** 1.3 * smooth(CANVAS.w, CANVAS.axis + 50, x),
    );

    // 1. Background pad glow, horizon, ground, steam, swing arms, tower, and lit floors.
    for (let y = 0; y < CANVAS.h; y += 1) {
      const bRow = (y & 7) << 3;
      const pRow = y * CANVAS.w;
      const dyGlow = y - PAD.ground;
      const dyGlow2 = dyGlow * dyGlow;
      const isFloorY = floorYs.has(y);
      const inTowerY = y >= towerTop && y <= PAD.ground;
      const cell = inTowerY ? ((y - towerTop) % 16) / 16 : 0;
      const isArmY = y === PAD.peak + 4 || y === PAD.peak - 8;
      const dySteam = (y - PAD.ground) / 1.2;
      const dySteam2 = dySteam * dySteam;
      const nearSteamY = dySteam2 < 18 * 18;

      for (let x = 0; x < CANVAS.w; x += 1) {
        const th = BAYER[bRow | (x & 7)]!;
        const pIdx = pRow + x;
        const aboveGround = PAD.ground - y;
        const fade = groundFade[x]!;

        if (isFloorY && x >= TOWER.left - 3 && x <= TOWER.right) {
          pixels[pIdx] = cFloor;
          continue;
        }
        if (inTowerY && x >= TOWER.left && x <= TOWER.right) {
          if (x === TOWER.left || x === TOWER.right) {
            pixels[pIdx] = cTowerLight;
            continue;
          }
          const u = (x - TOWER.left) / towerSpan;
          if (Math.abs(u - cell) < 0.08 || Math.abs(1 - u - cell) < 0.08) {
            pixels[pIdx] = 0.7 > th ? cTowerLight : cTowerDark;
            continue;
          }
        }
        if (isArmY && x > TOWER.right && x < CANVAS.axis - PAD.half) {
          pixels[pIdx] = cArm;
          continue;
        }
        if (nearSteamY) {
          const dxS = (x - CANVAS.axis) / 2.6;
          const d2S = dxS * dxS + dySteam2;
          if (d2S < 18 * 18) {
            const dS = Math.sqrt(d2S) / 18;
            if (0.75 * (1 - dS) ** 1.3 * (0.6 + 0.4 * noise2(x * 0.2, y * 0.25)) > th) {
              pixels[pIdx] = cSteam;
              continue;
            }
          }
        }
        if (aboveGround <= 0 && fade > th) {
          pixels[pIdx] = aboveGround > -1.3 ? cGroundRim : cGround;
          continue;
        }
        if (
          aboveGround >= 0 &&
          aboveGround <= 14 &&
          0.5 * (1 - aboveGround / 14) ** 1.7 * fade > th
        ) {
          pixels[pIdx] = cHorizon;
          continue;
        }
        const dxGlow = x - CANVAS.axis;
        const d2G = dxGlow * dxGlow + dyGlow2;
        if (d2G < glowR2) {
          const dist = Math.sqrt(d2G) * invGlowR;
          if (0.35 * (1 - dist) ** 1.7 > th) {
            pixels[pIdx] = cGlow;
          }
        }
      }
    }

    // 2. Rocket sits on top of the pad & tower.
    paintRocketBody(pixels, rocket.hull, PAD_NIGHT);
  });

  return (
    <>
      {/* Holds the picture's column on wide slides, where the rocket stands on the slide's floor. */}
      <div aria-hidden="true" className="hidden lg:block" />
      <div
        className={cn(
          CONTAINER.pad,
          "[--label-gap:1.9rem] sm:[--label-gap:2.4rem] lg:[--label-gap:2.65rem]",
        )}
      >
        <Dither
          src={surface}
          data-wrapped-in=""
          className="absolute inset-0"
          style={vars({ "--i": 1 })}
        />
        {floors.map((amount, index) => (
          <span
            key={amount}
            data-wrapped-in=""
            data-wrapped-halo=""
            className="absolute -translate-x-full -translate-y-1/2 pe-2 font-mono text-xs font-bold whitespace-nowrap text-(--w-fg)/85 lg:text-sm"
            style={{
              left: at(TOWER.left - 3, CANVAS.w),
              top: at(base - amount * perUnit, CANVAS.h),
              ...vars({ "--i": 3 + index * 0.5 }),
            }}
          >
            {floorLabel(amount)}
          </span>
        ))}
        {placed.map((entry, index) => (
          <svg
            key={`leader-${entry.stage.key}`}
            data-wrapped-in=""
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="absolute overflow-visible"
            style={{
              left: at(CANVAS.axis + PAD.half + 1, CANVAS.w),
              width: at(LEADER - 1, CANVAS.w),
              top: labelAt[index],
              height: `max(1px, calc(${middles[index]} - ${labelAt[index]}))`,
              ...vars({ "--i": 5 + index }),
            }}
          >
            <path
              d={`M0 100H${leaderElbow(index, placed.length)}V0H100`}
              fill="none"
              stroke={entry.stage.tint}
              strokeOpacity={0.75}
              strokeWidth={1.5}
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        ))}
        {placed.map((entry, index) => (
          <div
            key={entry.stage.key}
            data-wrapped-in=""
            className="absolute -translate-y-1/2"
            style={{
              left: at(CANVAS.axis + PAD.half + LEADER, CANVAS.w),
              top: labelAt[index],
              ...vars({ "--i": 5 + index }),
            }}
          >
            <StatPill
              mark={<StageMark tint={entry.stage.tint} />}
              name={entry.stage.name}
              value={entry.stage.label}
            />
          </div>
        ))}
      </div>
    </>
  );
}
