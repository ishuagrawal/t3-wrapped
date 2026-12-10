import { xaiIcon } from "@t3tools/client-runtime/provider-clients";
import type { UsageProviderKind } from "@t3tools/contracts";
import { CpuIcon } from "lucide-react";
import {
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
} from "react";

import { cn } from "../t3code/lib/utils";
import { ProviderInstanceIcon } from "../t3code/components/chat/ProviderInstanceIcon";
import { ProviderPackageIcon } from "../t3code/components/chat/ProviderPackageIcon";
import { PROVIDER_PRESENTATION } from "../t3code/components/usage/usageProviders";
import { fitDots, type DitherArt, type DitherSurface } from "./art/dither";

export const vars = (values: Record<`--${string}`, string | number>) => values as CSSProperties;

/**
 * The outgoing chapter is a fresh copy of the one just read, so anything drawn on animation frames
 * has to show itself finished there instead of starting over.
 */
export const isOutgoing = (element: Element) =>
  element.closest('[data-wrapped-stage="leave"]') !== null;

/** Project colors, shared by the treemap and the summary card. */
export const PROJECT_TINTS = ["#d2ff4d", "#ff6fc8", "#7cc4ff", "#ffb38a", "#5df2b6", "#b49bff"];

const REEL = Array.from({ length: 20 }, (_, index) => index % 10);

/** Digits roll into place like a counter; the plain value stays readable to screen readers. */
export function Odometer({ value, className }: { value: string; className?: string }) {
  return (
    <span className={cn("inline-block whitespace-nowrap", className)}>
      <span className="sr-only">{value}</span>
      <span aria-hidden="true">
        {[...value].map((char, index) =>
          /\d/.test(char) ? (
            <span
              // oxlint-disable-next-line react/no-array-index-key -- characters have no identity but their position
              key={index}
              data-wrapped-digit=""
              style={vars({ "--d": Number(char), "--i": index })}
            >
              {/* The final digit sizes the slot, so a 1 is as narrow as it reads. */}
              <span data-wrapped-digit-size="">{char}</span>
              <span>
                {REEL.map((digit, slot) => (
                  // oxlint-disable-next-line react/no-array-index-key -- the reel repeats its digits
                  <span key={slot}>{digit}</span>
                ))}
              </span>
            </span>
          ) : (
            // oxlint-disable-next-line react/no-array-index-key -- characters have no identity but their position
            <span key={index} data-wrapped-glyph="">
              {char}
            </span>
          ),
        )}
      </span>
    </span>
  );
}

/** One headline line that slides up from behind its own baseline. */
export function Line({ i = 0, children, ...props }: ComponentProps<"span"> & { i?: number }) {
  return (
    <span data-wrapped-line="" {...props}>
      <span style={vars({ "--i": i })}>{children}</span>
    </span>
  );
}

export function SceneFrame({
  layout = "split",
  className,
  ...props
}: ComponentProps<"article"> & { layout?: "split" | "stack" | "center" }) {
  return (
    <article
      aria-labelledby="wrapped-heading"
      className={cn(
        "relative isolate z-[2] min-h-full w-full flex-1 overflow-hidden px-6 py-9 sm:px-10 sm:py-10 lg:px-16 lg:py-12",
        layout === "split" &&
          "grid content-center items-center gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-14",
        layout === "stack" && "flex flex-col justify-center gap-8 lg:gap-10",
        layout === "center" && "flex flex-col items-center justify-center gap-8 text-center",
        className,
      )}
      {...props}
    />
  );
}

/** A chapter's words: a headline and at most one line under it. */
export function SceneHeader({
  title,
  sub,
  size = "title",
  className,
  children,
}: {
  title: ReactNode;
  sub?: ReactNode;
  size?: "title" | "hero";
  className?: string;
  children?: ReactNode;
}) {
  return (
    <header className={cn("min-w-0", className)}>
      <h1
        id="wrapped-heading"
        data-wrapped-display=""
        data-wrapped-size={size}
        className="text-balance wrap-anywhere"
      >
        {title}
      </h1>
      {sub ? (
        <p
          data-wrapped-in=""
          style={vars({ "--i": 4 })}
          className="mt-5 max-w-[52ch] text-base leading-snug font-medium text-balance text-(--w-muted) sm:text-lg lg:text-xl"
        >
          {sub}
        </p>
      ) : null}
      {children}
    </header>
  );
}

/** A small stat on a pill: a number or name, with optional marks before and after it. */
export function Chip({
  i = 0,
  icon,
  trail,
  tone = "panel",
  className,
  children,
}: {
  i?: number;
  icon?: ReactNode;
  trail?: ReactNode;
  tone?: "panel" | "accent" | "ink";
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      data-wrapped-pop=""
      style={vars({ "--i": i })}
      className={cn(
        "inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-sm font-semibold whitespace-nowrap sm:text-base [&>svg]:size-4",
        tone === "panel" && "bg-(--w-panel) text-(--w-fg) ring-1 ring-(--w-line) ring-inset",
        tone === "accent" && "bg-(--w-accent) text-(--w-accent-ink) [--w-stat:currentColor]",
        tone === "ink" && "bg-(--w-fg) text-(--w-bg) [--w-stat:currentColor]",
        className,
      )}
    >
      {icon}
      {/* One run of text, so a number set apart inside it keeps its normal spacing. */}
      <span>{children}</span>
      {trail}
    </span>
  );
}

/** A dithered picture from `wrappedDither`, drawn directly onto a canvas with hard pixel edges. */
interface DitherBox {
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
}

/**
 * Measures a picture's box (its laid-out size, not its transforms) before paint and on every
 * resize, and fits whole screen pixels per dot to it: `fit.scale` is the scale to draw the art at,
 * and `canvasStyle` sizes and centres a canvas of `width` × `height` dots in the box.
 */
export function useDitherFit(art: Pick<DitherArt, "width"> | null) {
  const holder = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState<DitherBox | null>(null);
  const fitted = art !== null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the laid-out box before paint, so the first frame already has the fitted drawing
  useLayoutEffect(() => {
    const element = holder.current;
    if (!fitted || !element) return;
    const read = (width: number, height: number) =>
      setBox((current) =>
        current?.width === width && current.height === height && current.dpr === devicePixelRatio
          ? current
          : { width, height, dpr: devicePixelRatio },
      );
    const computed = getComputedStyle(element);
    read(Number.parseFloat(computed.width), Number.parseFloat(computed.height));
    const observer = new ResizeObserver(([entry]) => {
      if (entry) read(entry.contentRect.width, entry.contentRect.height);
    });
    // Device pixels change with the screen too, which the plain content box does not report.
    try {
      observer.observe(element, { box: "device-pixel-content-box" });
    } catch {
      observer.observe(element);
    }
    return () => observer.disconnect();
  }, [fitted]);
  const fit = art && box && box.width > 0 ? fitDots(art, box.width, box.dpr) : null;
  const canvasStyle = (width: number, height: number): CSSProperties | undefined => {
    if (!fit || !box) return undefined;
    const snap = (value: number) => Math.round(value * box.dpr) / box.dpr;
    const cssWidth = (width * fit.dot) / box.dpr;
    const cssHeight = (height * fit.dot) / box.dpr;
    return {
      position: "relative",
      width: cssWidth,
      height: cssHeight,
      maxWidth: "none",
      left: snap((box.width - cssWidth) / 2),
      top: snap((box.height - cssHeight) / 2),
    };
  };
  return { holder, scale: fit?.scale ?? null, canvasStyle };
}

/**
 * A dithered picture. Given a `DitherArt`, it is drawn with a whole number of screen pixels per dot
 * and as many dots as fill its box, so every dot is the same size and the picture keeps its size.
 */
export function Dither({
  src,
  className,
  style,
  ...props
}: ComponentProps<"span"> & { src: DitherSurface | DitherArt | null }) {
  const art = src !== null && "draw" in src ? src : null;
  const plain = src !== null && !("draw" in src) ? src : null;
  const { holder, scale, canvasStyle } = useDitherFit(art);
  const surface = art ? (scale === null ? null : art.draw(scale)) : plain;
  const draw = (canvas: HTMLCanvasElement | null) => {
    if (!canvas || !surface) return;
    if (canvas.width !== surface.width) canvas.width = surface.width;
    if (canvas.height !== surface.height) canvas.height = surface.height;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, surface.width, surface.height);
    context.drawImage(surface.canvas, 0, 0);
  };
  const size = art && surface ? canvasStyle(surface.width, surface.height) : undefined;
  return (
    <span
      ref={holder}
      aria-hidden="true"
      data-wrapped-dither=""
      className={cn("block overflow-hidden", className)}
      style={style}
      {...props}
    >
      {surface ? (
        <canvas
          ref={draw}
          width={surface.width}
          height={surface.height}
          className={size ? "block" : "block size-full"}
          style={size}
        />
      ) : null}
    </span>
  );
}

/** The brand behind a model, read from its name. */
function modelBrand(model: string) {
  const name = model.toLowerCase();
  if (/claude|opus|sonnet|haiku|fable/.test(name)) return "claude";
  if (/gpt|codex|\bo\d/.test(name)) return "openai";
  if (/gemini/.test(name)) return "gemini";
  return null;
}

/**
 * The color of the art around each harness's mark, one apiece and each drawn from the brand's own
 * palette: Antigravity's light blue against Meta's deeper one, Pi's amber block, and the
 * black-and-white brands told apart by shade and warmth (Grok Build keeps Cursor's warm paper).
 */
export const HARNESS_TINTS = {
  claude: "#d97757",
  codex: "#6b7080",
  antigravity: "#749bff",
  muse: "#0a58ff",
  opencode: "#a3a3a3",
  pi: "#f1be58",
  cursor: "#d6ccb6",
  grok: "#e4e6eb",
} as const satisfies Record<UsageProviderKind, string>;

/** The color for a model whose harness is unknown. */
export const OTHER_TINT = "#b49bff";

/** The color of the art around a model's mark: its harness's, like the mark itself. */
export const modelTint = (model: string, provider?: UsageProviderKind) => {
  const harness = provider ?? modelHarness(model);
  return harness ? HARNESS_TINTS[harness] : OTHER_TINT;
};

/** The harness a model ran in most, from the year's usage rows (busiest first). */
export const harnessOf = (
  models: readonly { readonly model: string; readonly provider: UsageProviderKind }[],
  model: string,
) => models.find((row) => row.model === model)?.provider;

/** The harness a model most likely ran in, read from its name, for data that doesn't say. */
function modelHarness(model: string): UsageProviderKind | null {
  const brand = modelBrand(model);
  if (brand === "claude") return "claude";
  if (brand === "openai") return "codex";
  if (brand === "gemini") return "antigravity";
  if (/\bmuse\b/i.test(model)) return "muse";
  if (/\bgrok\b/i.test(model)) return "grok";
  return null;
}

/**
 * The mark of the harness a model ran in, drawn with the app's own provider icons. Wrapped's sky
 * is always night, so marks take their dark-theme colors unless they sit on `paper`.
 */
export function ModelMark({
  model,
  provider,
  paper = false,
  className,
}: {
  model: string;
  provider?: UsageProviderKind | undefined;
  paper?: boolean;
  className?: string;
}) {
  const harness = provider ?? modelHarness(model);
  if (!harness) return <CpuIcon className={cn("text-(--w-muted)", className)} />;
  const { driverKind, label } = PROVIDER_PRESENTATION[harness];
  return (
    <span
      data-wrapped-paper-mark={paper ? "" : undefined}
      className={cn("inline-flex shrink-0", !paper && "dark", className)}
    >
      {/* Grok's harness has no logo of its own yet, so it shows xAI's rather than initials. */}
      {harness === "grok" ? (
        <ProviderPackageIcon icon={xaiIcon} className="size-full" aria-hidden />
      ) : (
        <ProviderInstanceIcon
          driverKind={driverKind}
          displayName={label}
          className="size-full"
          iconClassName="size-full"
        />
      )}
    </span>
  );
}

/** A name and its number on a solid pill, so a label reads over the busiest part of the sky. */
export function StatPill({
  mark,
  name,
  value,
}: {
  mark?: ReactNode;
  name: ReactNode;
  value: ReactNode;
}) {
  return (
    <span
      className={cn(
        "flex items-center gap-1.5 rounded-full bg-(--w-bg)/85 py-1 pe-2.5 text-2xs font-semibold whitespace-nowrap shadow-lg ring-1 ring-white/15 ring-inset sm:gap-2 sm:pe-3 sm:text-sm",
        mark ? "ps-0.5 py-0.5" : "ps-3",
      )}
    >
      {mark}
      <span>{name}</span>
      <Stat>{value}</Stat>
    </span>
  );
}

/** A key number in running copy, set apart in mono and the chapter's accent (`--w-stat`). */
export function Stat({ children, color }: { children: ReactNode; color?: string }) {
  return (
    <span
      className="font-mono font-semibold text-(--w-stat)"
      style={color ? vars({ "--w-stat": color }) : undefined}
    >
      {children}
    </span>
  );
}
/** A thread title read back exactly as the user named it. */
export function Quote({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={className}>
      <span aria-hidden="true">“</span>
      {children}
      <span aria-hidden="true">”</span>
    </span>
  );
}

/**
 * A figure that counts up from zero once its chapter opens. The final value holds the layout and
 * is what screen readers get; the climbing copy is written straight to the DOM each frame.
 */
export function CountUp({
  value,
  format,
  durationMs = 1600,
  delayMs = 250,
}: {
  value: number;
  format: (value: number) => string;
  durationMs?: number;
  delayMs?: number;
}) {
  const counter = useRef<HTMLSpanElement>(null);
  const final = format(value);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drives a one-shot count on animation frames
  useLayoutEffect(() => {
    const node = counter.current;
    if (!node) return;
    if (isOutgoing(node) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      node.textContent = final;
      return;
    }
    const start = performance.now() + delayMs;
    let frame = 0;
    const tick = (now: number) => {
      // A steady climb: an eased count races through most of the total, then crawls the last few.
      const t = Math.min(1, Math.max(0, (now - start) / durationMs));
      node.textContent = format(t >= 1 ? value : Math.floor(value * t));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, final, format, durationMs, delayMs]);
  return (
    <span className="relative inline-block whitespace-nowrap tabular-nums">
      <span className="sr-only">{final}</span>
      <span aria-hidden="true" className="invisible">
        {final}
      </span>
      <span ref={counter} aria-hidden="true" className="absolute inset-y-0 start-0">
        {format(0)}
      </span>
    </span>
  );
}
