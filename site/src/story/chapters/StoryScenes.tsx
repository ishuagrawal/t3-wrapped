import { T, useGT, Var } from "@t3-wrapped/text";
import type { ReactNode } from "react";

import type { SceneProps } from "../labels";
import { Chip, Dither, Line, Odometer, SceneFrame, SceneHeader, Stat, vars } from "../parts";
import { PAD_NIGHT, RocketArt, rulerStep, tokenStages } from "../art/RocketArt";
import { TONES } from "../tones";
import { coverLaunch, coverYear } from "../art/cover";

export function IntroScene({
  year,
  accent,
  action,
  footnote,
}: {
  year: number;
  accent: string;
  /** Null until it's known what the cover offers; the words wait, since it decides where they sit. */
  action: ReactNode;
  footnote: ReactNode;
}) {
  return (
    <SceneFrame>
      <SceneHeader
        className={action === null ? "invisible" : ""}
        title={
          <T>
            <Line>Your year</Line>
            <Line i={1}>
              in <span className="text-(--w-accent)">T3 Code.</span>
            </Line>
          </T>
        }
      >
        <div data-wrapped-in="" style={vars({ "--i": 4 })} className="mt-9">
          {action}
        </div>
        {footnote == null ? null : (
          <p
            data-wrapped-in=""
            style={vars({ "--i": 5 })}
            className="mt-5 text-xs leading-relaxed text-balance text-(--w-faint)"
          >
            {footnote}
          </p>
        )}
      </SceneHeader>
      <Dither
        data-wrapped-in=""
        src={coverLaunch(accent)}
        className="pointer-events-none absolute right-0 bottom-0 -z-10 aspect-[4/3] h-[42%] max-w-full lg:h-[92%]"
      />
      <div
        data-wrapped-pop=""
        style={vars({ "--i": 2 })}
        className="pointer-events-none mx-auto w-full max-w-[38rem] lg:mr-0"
      >
        <Dither src={coverYear(year, accent)} className="aspect-[36/20] w-full" />
      </div>
    </SceneFrame>
  );
}

const BOOK_COLORS = ["#d2ff4d", "#ff6fc8", "#ffffff", "#ffd25c", "#7cf3ff", "#ff8a5c", "#b49bff"];

/** A pile of books lying flat, one per novel's worth of words your agents wrote. */
function BookStack({ count }: { count: number }) {
  const books = Math.max(1, Math.min(24, Math.round(count)));
  return (
    <div aria-hidden="true" className="flex w-full max-w-[22rem] flex-col-reverse items-center">
      {Array.from({ length: books }, (_, index) => {
        const width = 62 + ((index * 37) % 34);
        const shift = ((index * 53) % 15) - 7;
        return (
          <span
            key={index}
            data-wrapped-stack=""
            style={{
              width: `${width}%`,
              translate: `${shift}% 0`,
              backgroundColor: BOOK_COLORS[index % BOOK_COLORS.length],
              ...vars({ "--i": index }),
            }}
            className="relative -mt-px block h-[clamp(0.8rem,2.1vh,1.3rem)] rounded-xs"
          >
            <span className="absolute inset-y-[30%] left-[12%] w-[22%] rounded-full bg-black/15" />
            <span className="absolute inset-y-0 right-[8%] w-1.5 bg-black/10" />
          </span>
        );
      })}
    </div>
  );
}

export function TokensScene({ stats, labels }: SceneProps) {
  const { compact, percent, number, day } = labels;
  const gt = useGT();
  const total = compact.format(stats.totalTokens);
  const novels = Math.max(1, Math.round(stats.novels));
  const stages = tokenStages(
    stats,
    {
      cached: gt`Cached input`,
      writes: gt`Cache writes`,
      input: gt`Input`,
      output: gt`Output`,
    },
    (amount) => compact.format(amount),
  );
  return (
    <SceneFrame>
      <SceneHeader
        size="hero"
        className="@container"
        title={
          <>
            <span
              data-wrapped-size="mega"
              data-wrapped-fit=""
              style={vars({ "--chars": total.length })}
              className="block text-(--w-accent)"
            >
              <Odometer value={total} />
            </span>
            <Line i={4}>
              <T>tokens.</T>
            </Line>
          </>
        }
        sub={
          stats.outputTokens > 0 ? (
            <T>
              That&apos;s about{" "}
              <Var>
                <Stat>{number.format(novels)}</Stat>
              </Var>{" "}
              novels of writing.
            </T>
          ) : null
        }
      >
        <div className="mt-7 flex flex-wrap gap-2">
          {stats.peakDay && stats.peakDay.tokens > 0 ? (
            <Chip i={5} tone="accent">
              <T>
                Peak ·{" "}
                <Var>
                  <Stat>{compact.format(stats.peakDay.tokens)}</Stat>
                </Var>{" "}
                on{" "}
                <Var>
                  <Stat>{day(stats.peakDay.day, "short")}</Stat>
                </Var>
              </T>
            </Chip>
          ) : null}
          {stats.cachedTokens > 0 ? (
            <Chip i={6}>
              <T>
                <Var>
                  <Stat>{percent.format(stats.cachedTokens / (stats.totalTokens || 1))}</Stat>
                </Var>{" "}
                cached input
              </T>
            </Chip>
          ) : null}
        </div>
      </SceneHeader>
      {stages.length > 0 ? (
        <RocketArt
          stages={stages}
          step={rulerStep(stats.totalTokens)}
          floorLabel={(amount) => compact.format(amount)}
          night={PAD_NIGHT}
          rim={TONES.lagoon.bg2}
        />
      ) : stats.outputTokens > 0 ? (
        <div className="grid justify-items-center">
          <BookStack count={stats.novels} />
        </div>
      ) : null}
    </SceneFrame>
  );
}
