import { Plural, T, useGT, Var } from "@t3-wrapped/text";
import { useId, useState } from "react";

import { cn } from "../../t3code/lib/utils";
import type { SceneProps } from "../labels";
import { Chip, Dither, Line, SceneFrame, SceneHeader, Stat, StatPill, vars } from "../parts";
import { ditherArt, sphere } from "../art/dither";

const SKY = [
  [0, "#5a3bff"],
  [5, "#7a5cff"],
  [7, "#ff8a5c"],
  [10, "#ffd25c"],
  [15, "#ffd25c"],
  [18, "#ff6fc8"],
  [21, "#7a5cff"],
  [24, "#5a3bff"],
] as const;

/** The color of the sky at an hour, blended between the stops above. */
function sky(hour: number) {
  const next = SKY.findIndex(([at]) => at >= hour);
  const [toAt, to] = SKY[Math.max(0, next)]!;
  const [fromAt, from] = SKY[Math.max(0, next - 1)]!;
  const mix = toAt === fromAt ? 0 : (hour - fromAt) / (toAt - fromAt);
  const channel = (hex: string, offset: number) =>
    Number.parseInt(hex.slice(offset, offset + 2), 16);
  const blend = (offset: number) =>
    Math.round(channel(from, offset) + (channel(to, offset) - channel(from, offset)) * mix)
      .toString(16)
      .padStart(2, "0");
  return `#${blend(1)}${blend(3)}${blend(5)}`;
}

const MOON = () =>
  ditherArt("moon", 120, 120, [
    { color: "#f3efff", shadow: "#241b5c", field: sphere(60, 60, 58, 0.78, -0.35) },
  ]);
const SUNBALL = () =>
  ditherArt("sunball", 120, 120, [
    { color: "#fff4b0", shadow: "#ff7a2f", field: sphere(60, 60, 58, -0.45, -0.7) },
  ]);

/**
 * Circles for the hour labels, a little outside the ring so the longest bar has room. One runs
 * clockwise from the bottom so 6 PM, 12 AM and 6 AM read around the top; the other runs the
 * other way so 12 PM stays upright.
 */
const LABEL_RING_TOP = "M0 212A212 212 0 1 1 0-212A212 212 0 1 1 0 212";
const LABEL_RING_BOTTOM = "M0-212A212 212 0 1 0 0 212A212 212 0 1 0 0-212";
const HOUR_LABELS = [
  { value: 18, ring: "top", at: "25%" },
  { value: 0, ring: "top", at: "50%" },
  { value: 6, ring: "top", at: "75%" },
  { value: 12, ring: "bottom", at: "50%" },
] as const;

/** One hour's slice of the dial, from the globe's edge to the ring, so a thin bar is easy to hover. */
const HOUR_WEDGE = "-10.4,-79.3 -26.1,-198.3 26.1,-198.3 10.4,-79.3";

function Dial({
  stats,
  labels,
  focus,
  onFocus,
}: Pick<SceneProps, "stats" | "labels"> & {
  focus: number | null;
  onFocus: (hour: number | null) => void;
}) {
  const gt = useGT();
  const ringId = useId();
  const { hour, number } = labels;
  const max = Math.max(...stats.hours, 1);
  const barLength = (count: number) => 8 + (count / max) * 96;
  const peak = stats.peakHour?.index ?? 0;
  const night = peak < 6 || peak >= 18;
  const focusCount = focus === null ? 0 : (stats.hours[focus] ?? 0);
  const tip = (() => {
    if (focus === null) return null;
    const angle = ((focus * 15 - 90) * Math.PI) / 180;
    const r = 84 + barLength(focusCount) + 6;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    return {
      left: `${50 + (r * cos * 100) / 420}%`,
      top: `${50 + (r * sin * 100) / 420}%`,
      // Pushes the pill outward so its nearest edge, not its middle, meets the bar's end.
      transform: `translate(${(cos - 1) * 50}%, ${(sin - 1) * 50}%)`,
    };
  })();
  return (
    <div className="relative aspect-square w-full">
      {/* The globe only fades: a rotate or scale resamples its dither, which snaps when it ends. */}
      <Dither
        src={night ? MOON() : SUNBALL()}
        data-wrapped-planet-in=""
        className="absolute inset-[31%] rounded-full"
      />
      <svg
        data-wrapped-swirl=""
        viewBox="-210 -210 420 420"
        role="img"
        aria-label={gt`Threads started by hour of day`}
        className="relative size-full overflow-visible"
        onPointerLeave={() => onFocus(null)}
      >
        <defs>
          <path id={`${ringId}top`} d={LABEL_RING_TOP} />
          <path id={`${ringId}bottom`} d={LABEL_RING_BOTTOM} />
        </defs>
        <circle r="200" fill="none" stroke="var(--w-line)" strokeDasharray="1 7" />
        {stats.hours.map((count, value) => {
          const length = barLength(count);
          return (
            <g
              // oxlint-disable-next-line react/no-array-index-key -- one bar per hour of the day
              key={value}
              transform={`rotate(${value * 15})`}
              onPointerEnter={() => onFocus(value)}
            >
              <polygon points={HOUR_WEDGE} fill="transparent" />
              <rect
                x={-7}
                y={-(84 + length)}
                width={14}
                height={length}
                rx={7}
                fill={sky(value)}
                opacity={
                  focus === null
                    ? value === peak
                      ? 1
                      : 0.35 + 0.65 * (count / max)
                    : value === focus
                      ? 1
                      : 0.3 + 0.35 * (count / max)
                }
                className="transition-opacity duration-150"
              />
            </g>
          );
        })}
        <g
          className="fill-(--w-fg) stroke-(--w-bg) font-mono text-sm font-bold"
          letterSpacing="0.35em"
          strokeWidth={4}
          paintOrder="stroke"
          strokeLinejoin="round"
          textAnchor="middle"
        >
          {HOUR_LABELS.map(({ value, ring, at }) => (
            <text key={value} dominantBaseline="central">
              <textPath href={`#${ringId}${ring}`} startOffset={at}>
                {hour(value)}
              </textPath>
            </text>
          ))}
        </g>
      </svg>
      <div aria-live="polite" className="pointer-events-none absolute inset-0">
        {focus !== null && tip ? (
          <span className="absolute" style={tip}>
            <StatPill
              name={hour(focus)}
              value={
                <T>
                  <Plural
                    n={focusCount}
                    one={
                      <>
                        <Var>{number.format(focusCount)}</Var> thread
                      </>
                    }
                  >
                    <Var>{number.format(focusCount)}</Var> threads
                  </Plural>
                </T>
              }
            />
          </span>
        ) : null}
      </div>
    </div>
  );
}

export function ClockScene({ stats, labels }: SceneProps) {
  const { percent, hour } = labels;
  const peak = stats.peakHour?.index ?? 0;
  const [focus, setFocus] = useState<number | null>(null);
  return (
    <SceneFrame>
      <SceneHeader
        size="hero"
        title={
          {
            morning: (
              <T>
                <Line className="text-(--w-accent)">Early</Line>
                <Line i={1}>bird.</Line>
              </T>
            ),
            afternoon: (
              <T>
                <Line className="text-(--w-accent)">Afternoon</Line>
                <Line i={1}>engine.</Line>
              </T>
            ),
            evening: (
              <T>
                <Line className="text-(--w-accent)">Evening</Line>
                <Line i={1}>shift.</Line>
              </T>
            ),
            night: (
              <T>
                <Line className="text-(--w-accent)">Night</Line>
                <Line i={1}>owl.</Line>
              </T>
            ),
          }[stats.topDaypart]
        }
      >
        <div className="mt-7 flex flex-wrap gap-2">
          <Chip i={5} tone="accent">
            <T>
              Peak ·{" "}
              <Var>
                <Stat>{hour(peak)}</Stat>
              </Var>
            </T>
          </Chip>
          <Chip i={6}>
            <T>
              <Var>
                <Stat>{percent.format(stats.nightShare)}</Stat>
              </Var>{" "}
              after dark
            </T>
          </Chip>
        </div>
      </SceneHeader>
      <div data-wrapped-fit="" className="mx-auto">
        <Dial stats={stats} labels={labels} focus={focus} onFocus={setFocus} />
        <p
          data-wrapped-in=""
          data-wrapped-halo=""
          style={vars({ "--i": 6 })}
          className={cn(
            "mt-8 text-center font-mono text-xs text-(--w-muted)",
            focus !== null && "invisible",
          )}
        >
          <T>Threads started, by hour</T>
        </p>
      </div>
    </SceneFrame>
  );
}
