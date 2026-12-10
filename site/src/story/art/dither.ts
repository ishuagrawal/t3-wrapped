/**
 * Ordered (Bayer) dithering into cached offscreen canvases, drawn directly with crisp pixels
 * (no PNG encoding/decoding). All helpers here are worker-safe when canvas creation is skipped.
 */

const LITTLE_ENDIAN = new Uint8Array(new Uint32Array([0x01020304]).buffer)[0] === 0x04;

/** Fast repeatable integer hash in [0, 1). */
function fastHash2(x: number, y: number): number {
  let h = Math.imul(x | 0, 0x8da6b343) ^ Math.imul(y | 0, 0xd8163841);
  h = Math.imul(h ^ (h >>> 13), 0x5bd1e995);
  h ^= h >>> 15;
  return (h >>> 0) * 2.3283064365386963e-10;
}

export const smooth = (from: number, to: number, value: number) => {
  const t = (value - from) / (to - from);
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t * t * (3 - 2 * t);
};

/** Smooth value noise in [0, 1]. */
export const noise2 = (x: number, y: number) => {
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  const tx = x - cx;
  const ty = y - cy;
  const ux = tx * tx * (3 - 2 * tx);
  const uy = ty * ty * (3 - 2 * ty);
  const a = fastHash2(cx, cy);
  const b = fastHash2(cx + 1, cy);
  const c = fastHash2(cx, cy + 1);
  const d = fastHash2(cx + 1, cy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
};

/** 0–1 coverage at a pixel, or null where the layer leaves the pixel alone. */
export type Field = (x: number, y: number) => number | null;

export interface DitherLayer {
  readonly color: string;
  readonly field: Field;
  /** Painted where the field is present but below the threshold; transparent when absent. */
  readonly shadow?: string;
}

export const BAYER = (() => {
  let matrix = [[0]];
  while (matrix.length < 8) {
    const size = matrix.length;
    const next = Array.from({ length: size * 2 }, () => Array.from({ length: size * 2 }, () => 0));
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const value = matrix[y]![x]! * 4;
        next[y]![x] = value;
        next[y]![x + size] = value + 2;
        next[y + size]![x] = value + 3;
        next[y + size]![x + size] = value + 1;
      }
    }
    matrix = next;
  }
  const flat = matrix.flat();
  const out = new Float32Array(64);
  for (let i = 0; i < 64; i += 1) out[i] = (flat[i]! + 0.5) / 64;
  return out;
})();

export const BAYER4 = new Float32Array(
  [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16),
);

function rgb(color: string): readonly [number, number, number] {
  const hex = color.replace("#", "");
  const full = hex.length === 3 ? [...hex].map((char) => char + char).join("") : hex;
  const value = Number.parseInt(full.slice(0, 6), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/** Packs an opaque hex color into a 32-bit pixel value matching host Uint32Array byte order. */
export function packRgba(color: string): number {
  const [r, g, b] = rgb(color);
  return LITTLE_ENDIAN
    ? ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0
    : ((r << 24) | (g << 16) | (b << 8) | 255) >>> 0;
}

/** A hex color part way from `from` to `to`. */
export function mix(from: string, to: string, amount: number) {
  const a = rgb(from);
  const b = rgb(to);
  return `#${a
    .map((channel, index) =>
      Math.round(channel + (b[index]! - channel) * amount)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/** Relative brightness, 0 for black and 1 for white. */
export function lightness(color: string) {
  const [r, g, b] = rgb(color);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

export interface DitherSurface {
  readonly canvas: HTMLCanvasElement;
  readonly width: number;
  readonly height: number;
}

const surfaceCache = new Map<string, DitherSurface>();

function rememberSurface(key: string, surface: DitherSurface) {
  surfaceCache.set(key, surface);
  if (surfaceCache.size > 64) {
    const oldest = surfaceCache.keys().next().value!;
    surfaceCache.delete(oldest);
  }
}

/** Releases all cached dither surfaces when Wrapped closes so no memory lingers in the app. */
export function clearDitherCache() {
  surfaceCache.clear();
}

/** Paints into a cached offscreen canvas via a direct 32-bit pixel buffer (no PNG encode). */
export function ditherPixels(
  key: string,
  width: number,
  height: number,
  fill: (pixels: Uint32Array, width: number, height: number) => void,
): DitherSurface | null {
  const cached = surfaceCache.get(key);
  if (cached !== undefined) return cached;
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const image = context.createImageData(width, height);
  const pixels = new Uint32Array(image.data.buffer);
  fill(pixels, width, height);
  context.putImageData(image, 0, 0);
  const surface: DitherSurface = { canvas, width, height };
  rememberSurface(key, surface);
  return surface;
}

/**
 * A picture that can be drawn at any number of dots. Shown at its design size, a picture's dots
 * rarely cover a whole number of screen pixels, so they come out unevenly sized. `Dither` instead
 * picks the nearest whole number of screen pixels per dot and asks for as many dots as keep the
 * picture its laid-out size: `draw(scale)` renders about `scale` × the design size.
 */
export interface DitherArt {
  readonly width: number;
  readonly height: number;
  readonly draw: (scale: number) => DitherSurface | null;
}

/** A design length at `scale`, in whole dots. */
export const scaled = (length: number, scale: number) => Math.max(1, Math.round(length * scale));

/** Even dots, for art whose middle must fall between four of them so it dithers symmetrically. */
export const scaledEven = (length: number, scale: number) =>
  Math.max(2, Math.round((length * scale) / 2) * 2);

/** The cache key for one drawing of a picture; the design-size drawing keeps the plain key. */
export const scaledKey = (key: string, scale: number, width: number, height: number) =>
  scale === 1 ? key : `${key}@${width}x${height}`;

/**
 * How a picture fills a box `width` CSS pixels wide on a screen of `dpr`: whole screen pixels per
 * dot (`dot`) and the scale to draw it at so it keeps the box's size.
 */
export function fitDots(art: Pick<DitherArt, "width">, width: number, dpr: number) {
  const across = width * dpr;
  const dot = Math.max(1, Math.round(across / art.width));
  return { dot, scale: Math.round(across / dot) / art.width };
}

/**
 * A picture made of dithered field layers in design pixels. Drawn at another scale, each layer is
 * read at the design point under every dot, and the ordered pattern runs over the dots themselves.
 */
export function ditherArt(
  key: string,
  width: number,
  height: number,
  layers: readonly DitherLayer[],
): DitherArt {
  return {
    width,
    height,
    draw: (scale) => {
      if (scale === 1) return dither(key, width, height, layers);
      const w = scaled(width, scale);
      const h = scaled(height, scale);
      const at = (value: number) => (value + 0.5) / scale - 0.5;
      return dither(
        scaledKey(key, scale, w, h),
        w,
        h,
        layers.map((layer) => ({ ...layer, field: (x, y) => layer.field(at(x), at(y)) })),
      );
    },
  };
}

type Box = readonly [x0: number, y0: number, x1: number, y1: number];

/** A cached dithered canvas of the layers, first layer on top. Null when canvas is unavailable. */
export function dither(
  key: string,
  width: number,
  height: number,
  layers: readonly DitherLayer[],
  /** When given, only these boxes are painted; the rest stays clear. */
  regions?: readonly Box[],
): DitherSurface | null {
  const cached = surfaceCache.get(key);
  if (cached !== undefined) return cached;
  return ditherPixels(key, width, height, (pixels) => {
    const inks = layers.map((layer) => ({
      field: layer.field,
      ink: packRgba(layer.color),
      dark: layer.shadow ? packRgba(layer.shadow) : 0,
    }));
    const boxes = regions ?? [[0, 0, width, height] as const];
    for (const [rx0, ry0, rx1, ry1] of boxes) {
      const sy = Math.max(0, Math.floor(ry0));
      const ey = Math.min(height, Math.ceil(ry1));
      const sx = Math.max(0, Math.floor(rx0));
      const ex = Math.min(width, Math.ceil(rx1));
      for (let y = sy; y < ey; y += 1) {
        const bRow = (y & 7) << 3;
        const pRow = y * width;
        for (let x = sx; x < ex; x += 1) {
          const threshold = BAYER[bRow | (x & 7)]!;
          for (const layer of inks) {
            const value = layer.field(x, y);
            if (value === null) continue;
            const color = value > threshold ? layer.ink : layer.dark;
            if (color === 0) continue;
            pixels[pRow + x] = color;
            break;
          }
        }
      }
    }
  });
}

/** A lit ball: light from (lx, ly), front-facing; null outside the disc. */
export const sphere = (cx: number, cy: number, radius: number, lx = -0.55, ly = -0.6): Field => {
  const invR = 1 / radius;
  const lz = Math.sqrt(Math.max(0, 1 - lx * lx - ly * ly));
  return (x, y) => {
    const dx = (x - cx) * invR;
    const dy = (y - cy) * invR;
    const reach = dx * dx + dy * dy;
    if (reach > 1) return null;
    const light = dx * lx + dy * ly + Math.sqrt(1 - reach) * lz;
    return Math.max(0, Math.min(1, 0.06 + light * 0.98));
  };
};

/** A straight ramp from 0 at one edge to 1 at the other. */
export const ramp =
  (length: number, vertical = true, from = 0, to = 1): Field =>
  (x, y) =>
    from + ((vertical ? y : x) / length) * (to - from);
