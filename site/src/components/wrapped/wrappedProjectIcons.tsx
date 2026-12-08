import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { isProjectFaviconFallbackUrl } from "@t3tools/shared/projectFavicon";
import { createElement, useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import { deriveProjectIdentity } from "../../projectIdentity";
import { projectFaviconUrlAtom } from "../../state/assets";
import { dither, ramp, smooth, type Field } from "./wrappedDither";
import { Dither } from "./WrappedParts";

interface IconSource {
  readonly kind: "image" | "lucide" | "text";
  /** The image URL, the Lucide icon name or the text to draw. */
  readonly value: string;
}

const MASK = 64;
/** A clear margin around the icon, so the rim of a tile-shaped favicon reads as an edge. */
const PAD = 8;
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
  const { lucideIconByName } = await import("../../lib/lucideIconByName");
  const icon = lucideIconByName(name);
  if (!icon) return null;
  const host = document.createElement("div");
  const root = createRoot(host);
  flushSync(() => root.render(createElement(icon, { size: ART, color: "#000", strokeWidth: 2.5 })));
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
  // A tile's bevelled rim contrasts with its middle too; only marks well inside it count as art.
  const rim = back === null ? null : blur(alphas, 3);
  const cover = new Float32Array(MASK * MASK);
  let total = 0;
  for (let cell = 0; cell < cover.length; cell += 1) {
    const at = cell * 4;
    const alpha = rim !== null && rim[cell]! < 0.97 ? 0 : alphas[cell]!;
    // Gentle shading across the tile stays background; only marks that stand out become art.
    const contrast =
      back === null
        ? 1
        : (Math.hypot(data[at]! - back[0]!, data[at + 1]! - back[1]!, data[at + 2]! - back[2]!) -
            40) /
          80;
    cover[cell] = alpha * Math.max(0, Math.min(1, contrast));
    total += cover[cell]!;
  }
  // A plain tile with no artwork on it: use its silhouette.
  if (total < cover.length * 0.02) {
    cover.set(alphas);
  }
  return cover;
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

/** Extra dot density inside the icon, on top of the tile's top-to-bottom shading. */
const ICON_INK = 0.53;

/**
 * The tile's dot shading, with the project's icon as a denser patch of the same dots, large and
 * cropped by the lower right corner. It stays as quiet as the shading so the title and count lead.
 */
function IconShade({
  source,
  width,
  height,
}: {
  source: IconSource;
  width: number;
  height: number;
}) {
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
  const w = Math.max(8, Math.round(width));
  const h = Math.max(8, Math.round(height));
  const shade = ramp(h, true, -0.1, 0.5);
  if (!mask) {
    return (
      <ShadeCanvas
        src={dither(`tile-shade:${w}x${h}`, w, h, [{ color: "#000000", field: shade }])}
      />
    );
  }
  const box = Math.min(w, h) * 1.05;
  const x0 = w - box * 0.8;
  const y0 = h - box * 0.8;
  const field: Field = (x, y) => {
    const u = (x + 0.5 - x0) / box;
    const v = (y + 0.5 - y0) / box;
    const icon = u >= 0 && v >= 0 && u <= 1 && v <= 1 ? smooth(0.3, 0.7, sample(mask, u, v)) : 0;
    return (shade(x, y) ?? 0) + icon * ICON_INK;
  };
  return (
    <ShadeCanvas src={dither(`tile-icon:${key}:${w}x${h}`, w, h, [{ color: "#000000", field }])} />
  );
}

/** Clear under the title, whose end the tile sets in `--wt`, then fade in. */
const BELOW_TITLE =
  "linear-gradient(to bottom, transparent calc(var(--wt, 0px) + 0.3rem), black calc(var(--wt, 0px) + 1.1rem))";

function ShadeCanvas({ src }: { src: ReturnType<typeof dither> }) {
  return (
    <Dither
      src={src}
      className="absolute inset-0 opacity-25 mix-blend-multiply"
      style={{ maskImage: BELOW_TITLE, WebkitMaskImage: BELOW_TITLE }}
    />
  );
}

type IconProject = Pick<
  EnvironmentProject,
  "environmentId" | "workspaceRoot" | "title" | "faviconPath" | "projectIcon" | "isScratch"
>;

function FaviconShade({
  project,
  width,
  height,
}: {
  project: IconProject;
  width: number;
  height: number;
}) {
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
  return <IconShade source={source} width={width} height={height} />;
}

/** A treemap tile's dithered shading, drawn from the project's icon as the sidebar shows it. */
export function ProjectIconShade({
  project,
  title,
  width,
  height,
}: {
  project: IconProject | undefined;
  title: string;
  width: number;
  height: number;
}) {
  const icon = project?.projectIcon;
  if (project && !icon && !project.isScratch) {
    return <FaviconShade project={project} width={width} height={height} />;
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
  return <IconShade source={source} width={width} height={height} />;
}
