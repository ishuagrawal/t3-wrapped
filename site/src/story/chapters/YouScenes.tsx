import { T, useGT, Var } from "@t3-wrapped/text";

import { T3Wordmark } from "../../t3code/components/T3Wordmark";
import { PersonaArt, personaGlow } from "../art/PersonaArt";
import type { SceneProps } from "../labels";
import { POLYGLOT_SHARE } from "../stats/stats";
import { Chip, Dither, Line, SceneFrame, SceneHeader, Stat } from "../parts";
import {
  AURA,
  CARD,
  CARD_INKS,
  CARD_LABEL,
  cardArt,
  cardAura,
  cardRule,
  cardSkyDissolved,
  fit,
  RULE_BOX,
} from "../art/shareCard";
import { TONES, type Tone } from "../tones";

export function ArchetypeScene({
  stats,
  labels,
  palette,
}: SceneProps & { palette: (typeof TONES)[Tone] }) {
  const gt = useGT();
  const { badge, percent } = labels;
  if (!stats.badge || !badge) return null;
  const lines = titleLines(`${badge.name.replaceAll("-", "\u2011")}.`);
  const longest = Math.max(10, ...lines.map((line) => line.length));
  const inks = { night: palette.bg, nebula: palette.bg2, accent: palette.accent, fg: palette.fg };
  const lead = stats.badges.find((entry) => entry.kind === stats.badge)!;
  // The Polyglot's proof is how many models each carried a real share of the work.
  const shares =
    stats.models.length > 0
      ? stats.models.map((row) => row.totalTokens / (stats.totalTokens || 1))
      : stats.threadModels.map((row) => row.threads / (stats.threads || 1));
  const proof =
    stats.badge === "polyglot"
      ? labels.number.format(shares.filter((share) => share >= POLYGLOT_SHARE).length)
      : percent.format(lead.share);
  return (
    <SceneFrame>
      <SceneHeader
        size="hero"
        className="@container"
        title={
          <span
            className="block"
            style={{
              fontSize: `min(7rem, calc(100cqi / ${(longest * 0.54).toFixed(2)}))`,
            }}
          >
            <Line>{gt`You’re the`}</Line>
            {lines.map((line, index) => (
              <Line key={line} i={1 + index} className="text-(--w-accent)">
                {line}
              </Line>
            ))}
          </span>
        }
        sub={badge.tagline.split(/(?<=[.!?])\s+/).map((sentence) => (
          <span key={sentence} className="block text-balance">
            {sentence}
          </span>
        ))}
      >
        <div className="mt-7 flex flex-wrap gap-2">
          <Chip i={0} tone="accent">
            <Stat>{proof}</Stat> {badge.proof}
          </Chip>
        </div>
      </SceneHeader>
      <div
        data-wrapped-planet-in=""
        className="relative isolate mx-auto aspect-square w-full max-w-[32rem]"
      >
        <Dither
          src={personaGlow(inks)}
          className="absolute -z-10 aspect-square w-[180%]"
          style={{ left: "50%", top: "52.5%", translate: "-50% -50%" }}
        />
        <PersonaArt kind={stats.badge} inks={inks} className="size-full" />
      </div>
    </SceneFrame>
  );
}

export function SummaryScene({ stats, year, labels: { badge, summary } }: SceneProps) {
  const gt = useGT();
  const art = cardArt(stats.badge, year);
  const title = badge?.title ?? gt`My year in T3 Code`;
  const { pad, brand, stats: figures } = CARD;
  const at = (top: number, size: number, left: number = pad) => ({
    left: `${left}cqi`,
    top: `${top}cqi`,
    fontSize: `${size}cqi`,
  });
  return (
    <SceneFrame>
      <SceneHeader
        size="hero"
        title={
          <T>
            <Line>That's a</Line>
            <Line i={1} className="text-(--w-accent)">
              wrap.
            </Line>
          </T>
        }
        sub={
          <T>
            See you in <Var>{year + 1}</Var>.
          </T>
        }
      />
      <div
        className="relative mx-auto w-full"
        style={{ maxWidth: "min(30rem, calc((100dvh - 17rem) * 0.8))" }}
      >
        <Dither
          src={cardAura()}
          className="pointer-events-none absolute"
          style={{
            left: `${(-AURA / 1.8).toFixed(2)}%`,
            right: `${(-AURA / 1.8).toFixed(2)}%`,
            top: `${(-AURA / 2.25).toFixed(2)}%`,
            bottom: `${(-AURA / 2.25).toFixed(2)}%`,
          }}
        />
        <div className="relative w-full">
          <div data-wrapped-flip="" className="@container relative">
            <div
              data-wrapped-face=""
              className="relative aspect-[4/5] w-full leading-none whitespace-nowrap"
              style={{ color: CARD_INKS.fg }}
            >
              <Dither src={cardSkyDissolved()} className="absolute inset-0 size-full" />
              <span
                className="absolute flex items-center font-mono font-semibold tracking-widest uppercase"
                style={{
                  ...at(brand.y, brand.size),
                  color: CARD_LABEL,
                  height: `${brand.size}cqi`,
                }}
              >
                <T3Wordmark
                  className="me-[1.8cqi] shrink-0"
                  style={{ height: `${brand.mark}cqi`, color: CARD_INKS.fg }}
                />
                <T>Wrapped</T>
              </span>
              <span
                className="absolute font-mono font-semibold tracking-widest tabular-nums"
                style={{
                  ...at(brand.y, brand.size),
                  left: "auto",
                  right: `${pad}cqi`,
                  color: CARD_LABEL,
                }}
              >
                {year}
              </span>
              <Dither
                src={art.art}
                className="absolute"
                style={{
                  left: `${art.box.x}cqi`,
                  top: `${art.box.y}cqi`,
                  width: `${art.box.width}cqi`,
                  height: `${art.box.height}cqi`,
                }}
              />
              <p
                className="absolute font-sans font-bold tracking-tighter"
                style={at(CARD.title.y, fit(title, CARD.title.size, 100 - pad * 2, 0.5))}
              >
                {title}
              </p>
              <Dither
                src={cardRule()}
                className="absolute"
                style={{
                  left: `${RULE_BOX.x}cqi`,
                  top: `${RULE_BOX.y}cqi`,
                  width: `${RULE_BOX.width}cqi`,
                  height: `${RULE_BOX.height}cqi`,
                }}
              />
              <dl>
                {summary.map(({ label, value }, index) => {
                  const left = pad + (index % 2) * CARD.column;
                  const top = figures.y + Math.floor(index / 2) * figures.row;
                  return (
                    <div key={label}>
                      <dt
                        className="absolute font-mono font-semibold tracking-widest uppercase"
                        style={{
                          ...at(top + figures.label.gap, figures.label.size, left),
                          color: CARD_LABEL,
                        }}
                      >
                        {label}
                      </dt>
                      <dd
                        className="absolute font-sans font-bold tracking-tighter"
                        style={{
                          ...at(top, fit(value, figures.size, CARD.column - 4), left),
                          color: CARD_INKS.accent,
                        }}
                      >
                        {value}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            </div>
            <div
              aria-hidden="true"
              data-wrapped-face="back"
              className="grid place-items-center text-white"
            >
              <Dither src={cardSkyDissolved()} className="absolute inset-0 size-full" />
              <T3Wordmark className="relative h-[12cqi]" />
            </div>
          </div>
        </div>
      </div>
    </SceneFrame>
  );
}

/** Most names fit one line; longer ones split where the two lines come out most even. */
function titleLines(title: string) {
  const words = title.split(" ");
  if (title.length <= 12 || words.length < 2) return [title];
  let best = [title];
  let widest = Infinity;
  for (let cut = 1; cut < words.length; cut += 1) {
    const pair = [words.slice(0, cut).join(" "), words.slice(cut).join(" ")];
    const width = Math.max(...pair.map((line) => line.length));
    if (width < widest) {
      widest = width;
      best = pair;
    }
  }
  return best;
}
