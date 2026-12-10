import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { isProjectFaviconFallbackUrl } from "@t3tools/shared/projectFavicon";
import { createElement, useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import { observeResize } from "../../t3code/lib/observeResize";
import { deriveProjectIdentity } from "../../t3code/projectIdentity";
import { projectFaviconUrlAtom } from "../../t3code/state/assets";
import { BAYER4 } from "./dither";

interface IconSource {
  readonly kind: "image" | "lucide" | "text";
  /** The image URL, the Lucide icon name or the text to draw. */
  readonly value: string;
}

const MASK = 128;
/** A clear margin around the icon, so the rim of a tile-shaped favicon reads as an edge. */
const PAD = 16;
const ART = MASK - PAD * 2;
/** "No project" threads, drawn with the icon the new-thread picker gives them. */
const SCRATCH_ICON = "message-square-dashed";

/** How much of each mask cell the icon covers, 0 to 1. */
const masks = new Map<string, Promise<Float32Array | null>>();

const sourceKey = (source: IconSource) => `${source.kind}:${source.value}`;

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.addEventListener("load", () => resolve(image));
    image.addEventListener("error", reject);
    image.src = src;
  });
}

async function lucideMarkup(name: string) {
  const { lucideIconByName } = await import("../../t3code/lib/lucideIconByName");
  const icon = lucideIconByName(name);
  if (!icon) return null;
  const host = document.createElement("div");
  const root = createRoot(host);
  flushSync(() => root.render(createElement(icon, { size: ART, color: "#000", strokeWidth: 3 })));
  const markup = host.innerHTML;
  root.unmount();
  return markup;
}

/**
 * The typical color of an icon that is its own opaque tile (an app icon, a square favicon), or
 * null for artwork on a clear background.
 */
function backing(data: Uint8ClampedArray) {
  const channels: [number[], number[], number[]] = [[], [], []];
  for (let at = 0; at < data.length; at += 4) {
    if (data[at + 3]! < 230) continue;
    channels[0].push(data[at]!);
    channels[1].push(data[at + 1]!);
    channels[2].push(data[at + 2]!);
  }
  if (channels[0].length < ART * ART * 0.6) return null;
  return channels.map((values) => values.toSorted((x, y) => x - y)[values.length >> 1]!);
}

/** A box blur. */
function blur(source: Float32Array, radius: number) {
  const span = radius * 2 + 1;
  const clamp = (value: number) => Math.max(0, Math.min(MASK - 1, value));
  const across = new Float32Array(source.length);
  const out = new Float32Array(source.length);
  for (let y = 0; y < MASK; y += 1) {
    for (let x = 0; x < MASK; x += 1) {
      let sum = 0;
      for (let d = -radius; d <= radius; d += 1) sum += source[y * MASK + clamp(x + d)]!;
      across[y * MASK + x] = sum / span;
    }
  }
  for (let y = 0; y < MASK; y += 1) {
    for (let x = 0; x < MASK; x += 1) {
      let sum = 0;
      for (let d = -radius; d <= radius; d += 1) sum += across[clamp(y + d) * MASK + x]!;
      out[y * MASK + x] = sum / span;
    }
  }
  return out;
}

/**
 * How much of each cell the icon covers. An icon on its own tile (an app icon, a square favicon)
 * is read against that tile's color, so the artwork rather than its backing becomes the shape.
 */
function readMask(context: CanvasRenderingContext2D) {
  const { data } = context.getImageData(0, 0, MASK, MASK);
  const back = backing(data);
  const alphas = Float32Array.from({ length: MASK * MASK }, (_, cell) => data[cell * 4 + 3]! / 255);
  if (back === null) return alphas;
  // A tile's bevelled rim contrasts with its middle too; only marks well inside it count as art.
  const rim = blur(alphas, 6);
  const distance = Float32Array.from({ length: MASK * MASK }, (_, cell) => {
    if (rim[cell]! < 0.97) return 0;
    const at = cell * 4;
    return Math.hypot(data[at]! - back[0]!, data[at + 1]! - back[1]!, data[at + 2]! - back[2]!);
  });
  const peak = distance.reduce((max, value) => Math.max(max, value), 0);
  const cover = (low: number, high: number) =>
    Float32Array.from(
      distance,
      (value, cell) => alphas[cell]! * Math.max(0, Math.min(1, (value - low) / (high - low))),
    );
  const enough = (mask: Float32Array) =>
    mask.reduce((sum, value) => sum + value, 0) >= mask.length * 0.02;
  // When the boldest marks alone make a flat mark, they are the logo: a tile's gloss, texture or
  // the grid behind a blueprint glyph stand out from its color too, but far less.
  const bold = cover(Math.max(40, peak * 0.5), Math.max(120, peak * 0.8));
  if (enough(bold) && !isPicture(bold)) return bold;
  // A picture keeps every tone that stands out from its backing; gentle shading stays background.
  const tones = cover(40, 120);
  // A plain tile with no artwork on it: use its silhouette.
  return enough(tones) ? tones : alphas;
}

async function rasterize(source: IconSource) {
  const canvas = document.createElement("canvas");
  canvas.width = MASK;
  canvas.height = MASK;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  if (source.kind === "text") {
    const size = [...source.value].length > 1 ? ART * 0.62 : ART * 0.9;
    context.font = `800 ${size}px ui-sans-serif, system-ui, sans-serif`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillStyle = "#000";
    context.fillText(source.value, MASK / 2, MASK * 0.53, ART);
    return readMask(context);
  }
  const src =
    source.kind === "image"
      ? source.value
      : await lucideMarkup(source.value).then((markup) =>
          markup ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}` : null,
        );
  if (!src) return null;
  const image = await loadImage(src);
  const natural = { w: image.naturalWidth || ART, h: image.naturalHeight || ART };
  const scale = Math.min(ART / natural.w, ART / natural.h);
  const width = natural.w * scale;
  const height = natural.h * scale;
  context.drawImage(image, (MASK - width) / 2, (MASK - height) / 2, width, height);
  // A cross-origin icon without CORS taints the canvas; the tile then keeps its plain shading.
  return readMask(context);
}

function iconMask(source: IconSource) {
  const key = sourceKey(source);
  let mask = masks.get(key);
  if (!mask) {
    mask = rasterize(source).catch(() => null);
    masks.set(key, mask);
  }
  return mask;
}

const sample = (mask: Float32Array, u: number, v: number) => {
  const x = Math.max(0, Math.min(MASK - 1.001, u * MASK - 0.5));
  const y = Math.max(0, Math.min(MASK - 1.001, v * MASK - 0.5));
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  const tx = x - cx;
  const ty = y - cy;
  const at = cy * MASK + cx;
  const top = mask[at]! + (mask[at + 1]! - mask[at]!) * tx;
  const bottom = mask[at + MASK]! + (mask[at + MASK + 1]! - mask[at + MASK]!) * tx;
  return top + (bottom - top) * ty;
};

/** CSS pixels per dithered pixel. */
const PIXEL = 3;
/** Share of the tile's own dots, spaced the same everywhere. */
const DOTS = 2 / 16;
const DOT_INK = "rgb(0 0 0 / 0.1)";
/** In a box smaller than this an icon is a few dots, a smudge rather than a mark, so it is left out. */
const MIN_ICON = 18 * PIXEL;
/** Clear space between a tile's count and its icon, in CSS pixels. */
const COUNT_GAP = 8;

/**
 * How an icon's solid and half-tone parts are printed: each is a dither of two inks, kept low so
 * the tile's title and count lead. A flat mark reads from its outline alone. A picture needs finer
 * dots and more range to stay a likeness.
 */
const FLAT = {
  pixel: PIXEL,
  dark: "rgb(0 0 0 / 0.33)",
  light: "rgb(0 0 0 / 0.19)",
  half: "rgb(0 0 0 / 0.19)",
  faint: "rgb(0 0 0 / 0.19)",
};
const PICTURE = {
  pixel: 2,
  dark: "rgb(0 0 0 / 0.46)",
  light: "rgb(0 0 0 / 0.34)",
  half: "rgb(0 0 0 / 0.19)",
  faint: "rgb(0 0 0 / 0.11)",
};

/** Whether the art is largely half tone (a portrait, a photo) rather than a flat mark. */
function isPicture(mask: Float32Array) {
  let covered = 0;
  let half = 0;
  for (const cover of mask) {
    if (cover <= 0.35) continue;
    covered += 1;
    if (cover <= 0.7) half += 1;
  }
  return half > covered * 0.3;
}

/**
 * Evenly spaced dots over the tile, with the project's icon filled in a dither that thickens toward
 * its lower right. Every pixel of the icon is inked, so thin lines stay whole.
 */
function paintShade(canvas: HTMLCanvasElement, art: Float32Array | null) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const context = canvas.getContext("2d");
  if (!context || width === 0 || height === 0) return;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  // The icon sits whole in the lower right, under the tile's name, and under or beside its count,
  // whichever leaves it larger.
  const text = (part: string) => canvas.parentElement?.querySelector<HTMLElement>(part);
  const name = text("[data-wrapped-tile-name]");
  const count = text("[data-wrapped-tile-count]");
  const nameEnd = name ? name.offsetTop + name.offsetHeight : 0;
  const countEnd = count ? count.offsetTop + count.offsetHeight : nameEnd;
  const countSide = count ? count.offsetLeft + count.offsetWidth + COUNT_GAP : 0;
  const under = (height - countEnd) * 1.12;
  const beside = Math.min((height - nameEnd) * 1.12, (width - countSide) / 0.9);
  const box = Math.max(1, Math.min(Math.min(width, height) * 1.04, Math.max(under, beside)));
  const mask = box >= MIN_ICON ? art : null;
  const left = width - box * 0.9;
  const top = height - box * 0.89;
  const picture = mask !== null && isPicture(mask);
  const inks = picture ? PICTURE : FLAT;

  /** Runs `paint` over a grid of dots of `pixel` CSS pixels, a whole number of device pixels each. */
  const grid = (
    pixel: number,
    paint: (u: number, v: number, cover: number, threshold: number) => string | null,
  ) => {
    const step = Math.max(1, Math.round(pixel * ratio));
    for (let row = 0; row * step < canvas.height; row += 1) {
      for (let column = 0; column * step < canvas.width; column += 1) {
        const u = (((column + 0.5) * step) / ratio - left) / box;
        const v = (((row + 0.5) * step) / ratio - top) / box;
        const cover = mask && u >= 0 && v >= 0 && u <= 1 && v <= 1 ? sample(mask, u, v) : 0;
        const ink = paint(u, v, cover, BAYER4[(row % 4) * 4 + (column % 4)]!);
        if (ink === null) continue;
        context.fillStyle = ink;
        context.fillRect(column * step, row * step, step, step);
      }
    }
  };

  grid(PIXEL, (_u, _v, cover, threshold) => (cover <= 0.35 && DOTS > threshold ? DOT_INK : null));
  grid(inks.pixel, (u, v, cover, threshold) => {
    if (cover <= 0.35) return null;
    // Edges and half tones take the lighter pair.
    if (cover <= 0.7) return threshold < 0.5 ? inks.half : inks.faint;
    // A picture's detail is in its solid parts, so those never thin out to the light ink.
    const depth = Math.max(picture ? 0.62 : 0.1, Math.min(0.92, u + v - 0.45));
    return depth > threshold ? inks.dark : inks.light;
  });
}

/** The tile's dots, with the project's icon once it has loaded. */
function IconShade({ source }: { source: IconSource }) {
  const { kind, value } = source;
  const key = sourceKey(source);
  const [loaded, setLoaded] = useState<{ key: string; mask: Float32Array | null } | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- icons load and rasterize asynchronously
  useEffect(() => {
    let live = true;
    void iconMask({ kind, value }).then((mask) => {
      if (live) setLoaded({ key: `${kind}:${value}`, mask });
    });
    return () => {
      live = false;
    };
  }, [kind, value]);
  const mask = loaded?.key === key ? loaded.mask : null;
  // Dots keep their size when the tile changes its own, so it is painted again.
  const paint = (canvas: HTMLCanvasElement | null) =>
    canvas ? observeResize(canvas, () => paintShade(canvas, mask)) : undefined;
  return (
    <canvas
      ref={paint}
      aria-hidden="true"
      className="absolute inset-0 size-full mix-blend-multiply"
    />
  );
}

type IconProject = Pick<
  EnvironmentProject,
  "environmentId" | "workspaceRoot" | "title" | "faviconPath" | "projectIcon" | "isScratch"
>;

function FaviconShade({ project }: { project: IconProject }) {
  const src = useAtomValue(
    projectFaviconUrlAtom({
      environmentId: project.environmentId,
      cwd: project.workspaceRoot,
      faviconPath: project.faviconPath,
    }),
  );
  const source: IconSource =
    src && !isProjectFaviconFallbackUrl(src)
      ? { kind: "image", value: src }
      : { kind: "text", value: deriveProjectIdentity(project.title).monogram };
  return <IconShade source={source} />;
}

/** A treemap tile's dithered shading, drawn from the project's icon as the sidebar shows it. */
export function ProjectIconShade({
  project,
  title,
}: {
  project: IconProject | undefined;
  title: string;
}) {
  const icon = project?.projectIcon;
  if (project && !icon && !project.isScratch) {
    return <FaviconShade project={project} />;
  }
  const source: IconSource = project?.isScratch
    ? { kind: "lucide", value: SCRATCH_ICON }
    : icon?.kind === "lucide"
      ? { kind: "lucide", value: icon.name }
      : icon?.kind === "emoji"
        ? { kind: "text", value: icon.emoji }
        : icon?.kind === "monogram"
          ? { kind: "text", value: icon.text }
          : { kind: "text", value: deriveProjectIdentity(title).monogram };
  return <IconShade source={source} />;
}
