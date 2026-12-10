import { T3_WORDMARK_PATH } from "../../t3code/components/T3Wordmark";
import { personaArt, type Persona } from "./PersonaArt";
import { coverYear } from "./cover";
import {
  BAYER,
  packRgba,
  dither,
  ditherArt,
  ditherPixels,
  mix,
  noise2,
  scaled,
  scaledKey,
  smooth,
  type DitherArt,
  type DitherSurface,
} from "./dither";
import { TONES } from "../tones";

const TONE = TONES.space;

export const CARD_INKS = {
  night: TONE.bg,
  nebula: TONE.bg2,
  accent: TONE.accent,
  fg: TONE.fg,
};

/**
 * The card's small mono text (brand row and stat labels) in a lilac drawn from the nebula, which
 * sets off the lime figures; the hairline is a faint shade of it. Solid inks so the PNG matches.
 */
export const CARD_LABEL = mix(TONE.bg2, TONE.fg, 0.62);
const CARD_RULE = mix(CARD_LABEL, TONE.bg, 0.78);

/**
 * The share card's layout in hundredths of its width (`cqi` on screen), so the slide and the saved
 * PNG are one design at two sizes. Text boxes are line-height 1 and positioned by their top edge.
 */
export const CARD = {
  aspect: 1.25,
  pad: 7,
  brand: { y: 7, size: 2.6, mark: 2.2 },
  art: { y: 11.5, size: 57 },
  title: { y: 74.4, size: 9 },
  rule: 87.4,
  stats: { y: 92.4, row: 14.2, size: 7, label: { gap: 8.8, size: 2.6 } },
  column: 45,
} as const;

/** A font size that fits `text` in `width`, assuming an average glyph of `em` of the size. */
export const fit = (text: string, size: number, width: number, em = 0.56) =>
  Math.min(size, width / Math.max(1, [...text].length * em));

const SKY = { width: 180, height: 225 };
const PX = SKY.width / 100;
/** Stars stay out of the brand row and everything below the art, so no word lands on one. */
const starry = (y: number) =>
  y > (CARD.brand.y + CARD.brand.size + 1.5) * PX && y < (CARD.title.y - 2) * PX;
const ART_CENTER = { x: 50 * PX, y: (CARD.art.y + CARD.art.size / 2) * PX };

const starAt = (x: number, y: number, every: number) =>
  (Math.imul((x * 73_856_093) ^ (y * 19_349_663), 0x9e3779b1) >>> 0) % every === 0;

/** Bright four-point stars, placed by hand clear of the art and the words. */
const SPARKLES = [
  [15, 38],
  [163, 34],
  [161, 108],
  [27, 104],
] as const;

/**
 * The nebula stream in card sky pixels. It runs on past the card's edges, so the card's sky and the
 * aura around it are one cloud: a band sweeping down from the top right through a glow behind the art.
 */
const stream = (x: number, y: number) => {
  const across = x * 0.55 + y * 0.84 - 112;
  const band = Math.exp(-(across * across) / (2 * 30 * 30));
  const dx = (x - ART_CENTER.x) / 1.2;
  const dy = y - ART_CENTER.y;
  const halo = Math.max(0, 1 - Math.hypot(dx, dy) / 78) ** 1.4;
  const cloud = noise2(x / 28 + 2.3, y / 20) * 0.62 + noise2(x / 10 + 7, y / 7.5) * 0.38;
  return (band * 0.8 + halo * 0.75) * (0.35 + cloud * 0.9);
};

/** How much of the stream shows through the card: all of it around the art, a trace under the words. */
const shelter = (y: number) => 0.22 + 0.78 * (1 - smooth(92, 136, y));

/** The stream's inks, brightest first, with the density each one starts at. */
const STREAM_INKS = [
  { from: 0.62, to: 1.05, color: mix(TONE.bg2, TONE.fg, 0.42) },
  { from: 0.36, to: 0.8, color: TONE.bg2 },
  { from: 0.1, to: 0.52, color: mix(TONE.bg, TONE.bg2, 0.42) },
] as const;

/** A dot's position in design sky pixels, for a sky drawn `unit` dots per sky pixel. */
const skyPoint = (value: number, unit: number) => (value + 0.5) / unit - 0.5;

/**
 * The card's sky: the stream dimmed to a trace under the words, dithered in the closing chapter's
 * inks over a faint veil. Drawn at `scale`, its stars and sparkles stay single dots.
 */
function cardSky(scale = 1): DitherSurface | null {
  const width = scaled(SKY.width, scale);
  const height = scaled(SKY.height, scale);
  const unit = width / SKY.width;
  const at = (value: number) => skyPoint(value, unit);
  const density = (x: number, y: number) => stream(at(x), at(y)) * shelter(at(y));
  const veil = (x: number, y: number) => {
    const [px, py] = [at(x), at(y)];
    const edge = Math.min(px, py, SKY.width - 1 - px, SKY.height - 1 - py);
    const haze = noise2(px / 14 + 5, py / 11) * 0.7 + noise2(px / 5, py / 4) * 0.3;
    return (0.1 + 0.55 * (1 - smooth(3, 34, edge))) * smooth(0.25, 0.75, haze) * 1.6;
  };
  const sparkles = SPARKLES.map(([sx, sy]) => [
    Math.round((sx + 0.5) * unit - 0.5),
    Math.round((sy + 0.5) * unit - 0.5),
  ]);
  const sparkle = (x: number, y: number) => {
    for (const [sx, sy] of sparkles) {
      const d = Math.abs(x - sx!) + Math.abs(y - sy!);
      if (d === 0) return 2;
      if (d === 1 && (x === sx || y === sy)) return 1;
    }
    return 0;
  };
  return dither(scaledKey("wrapped-card-sky", scale, width, height), width, height, [
    { field: (x, y) => (sparkle(x, y) === 2 ? 1 : null), color: TONE.fg },
    {
      field: (x, y) => (sparkle(x, y) === 1 ? 1 : null),
      color: mix(TONE.fg, TONE.bg2, 0.35),
    },
    {
      field: (x, y) => (starry(at(y)) && starAt(x, y, 61) && density(x, y) < 0.55 ? 1 : null),
      color: mix(TONE.fg, TONE.bg2, 0.3),
    },
    ...STREAM_INKS.map(({ from, to, color }) => ({
      field: (x: number, y: number) => smooth(from, to, density(x, y)),
      color,
    })),
    { field: veil, color: mix(TONE.bg, TONE.bg2, 0.3) },
    { field: () => 1, color: TONE.bg },
  ]);
}

/** How far in from the card's edge its sky dissolves, in sky pixels, and how round its corners go. */
const DISSOLVE = { depth: 9, corner: 22 };

/** Distance in sky pixels inside the card's rounded edge; negative outside it. */
const cardInside = (x: number, y: number) => {
  const { corner } = DISSOLVE;
  const qx = Math.abs(x + 0.5 - SKY.width / 2) - (SKY.width / 2 - corner);
  const qy = Math.abs(y + 0.5 - SKY.height / 2) - (SKY.height / 2 - corner);
  return corner - Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - Math.min(Math.max(qx, qy), 0);
};

/** The rim where the stream catches the card's edge, as a band inside it in sky pixels. */
const RIM = { from: 4, to: 5.2 };
const RIM_INKS = [mix(TONE.bg2, TONE.fg, 0.7), mix(TONE.bg2, TONE.fg, 0.3)] as const;

/**
 * The card's sky with its edges dithered away, so on the slide the card melts into the nebula
 * behind it instead of ending at a hard edge. Cloudy noise keeps the melt from tracing a rectangle.
 * A thin rim lights up only where the stream crosses the edge, so the card reads as a pane of
 * glass catching the light rather than a framed box.
 */
export const cardSkyDissolved = (): DitherArt => ({
  ...SKY,
  draw: (scale) => dissolvedSky(scale),
});

function dissolvedSky(scale: number): DitherSurface | null {
  const sky = cardSky(scale);
  if (!sky) return null;
  const unit = sky.width / SKY.width;
  const at = (value: number) => skyPoint(value, unit);
  const source = sky.canvas.getContext("2d")?.getImageData(0, 0, sky.width, sky.height);
  if (!source) return null;
  const from = new Uint32Array(source.data.buffer);
  // The rim breaks around the brand row, so it never reads as punctuation beside the year.
  const beside = (y: number) =>
    y > (CARD.brand.y - 1.5) * PX && y < (CARD.brand.y + CARD.brand.size + 1.5) * PX;
  const rimBright = packRgba(RIM_INKS[0]);
  const rimFaint = packRgba(RIM_INKS[1]);
  return ditherPixels(
    scaledKey("wrapped-card-sky-dissolved", scale, sky.width, sky.height),
    sky.width,
    sky.height,
    (pixels, width, height) => {
      for (let y = 0; y < height; y += 1) {
        const py = at(y);
        for (let x = 0; x < width; x += 1) {
          const px = at(x);
          const inside = cardInside(px, py);
          const threshold = BAYER[((y & 7) << 3) | (x & 7)]!;
          const index = y * width + x;
          const ragged = inside + (noise2(px / 7 + 4, py / 7) - 0.5) * 5;
          if (smooth(0, DISSOLVE.depth, ragged) > threshold) pixels[index] = from[index]!;
          if (inside < RIM.from || inside >= RIM.to || beside(py)) continue;
          const thin = smooth(0.3, 0.65, noise2(px / 11 + 9, py / 11));
          const lit = smooth(0.18, 0.75, stream(px, py)) * (0.5 + 0.5 * thin);
          if (lit > 0.6 && (lit - 0.6) * 2.5 > threshold) pixels[index] = rimBright;
          else if (lit > threshold) pixels[index] = rimFaint;
        }
      }
    },
  );
}

/** How far the stream carries on past the card, in sky pixels on every side. */
export const AURA = 60;

/** A slightly darker ring of sky around the card that the stream still runs over. */
const MOAT = { strength: 0.45, reach: 36 };

/**
 * The stream where it leaves the card: identical to the card's sky at its edge, so the dissolve
 * shows no seam, then brightening to full strength as it comes out from behind the words, and
 * thinning away before the margin so the slide's own nebula takes over. Under it, the moat dims the
 * sky just around the card, so the edge shows by contrast without a frame.
 */
export function cardAura(): DitherArt {
  const width = SKY.width + AURA * 2;
  const height = SKY.height + AURA * 2;
  const density = (ax: number, ay: number) => {
    const x = ax - AURA;
    const y = ay - AURA;
    const out = -cardInside(x, y);
    const through = shelter(y) + (1 - shelter(y)) * smooth(0, 26, out);
    const ragged = (noise2(ax / 11 + 3, ay / 9) - 0.5) * 18;
    const margin = smooth(0, 36, Math.min(ax, ay, width - 1 - ax, height - 1 - ay) + ragged);
    return stream(x, y) * through * margin;
  };
  const moat = (ax: number, ay: number) => {
    const out = -cardInside(ax - AURA, ay - AURA);
    if (out < -DISSOLVE.depth) return null;
    const ragged = (noise2(ax / 9 + 11, ay / 9) - 0.5) * 14;
    return MOAT.strength * (1 - smooth(0, MOAT.reach, out + ragged));
  };
  return ditherArt("wrapped-card-aura", width, height, [
    ...STREAM_INKS.map(({ from, to, color }) => ({
      field: (x: number, y: number) => smooth(from, to, density(x, y)),
      color,
    })),
    { field: moat, color: TONE.bg },
  ]);
}

/** The divider's stars sit on the text's left and right edges; its dust fades `spill` past them. */
const RULE_SKY = { span: Math.round((100 - CARD.pad * 2) * PX), spill: 6 };
/** Where the divider sits, in hundredths of the card's width. */
export const RULE_BOX = {
  x: CARD.pad - RULE_SKY.spill / PX,
  y: CARD.rule,
  width: (RULE_SKY.span + RULE_SKY.spill * 2) / PX,
  height: 1 / PX,
};

/**
 * The divider under the badge name: a hairline-dim line in the card's sky pixels that breaks into
 * dust toward both ends, with a faint star on each edge of the text and a little dust past it.
 */
export const cardRule = (): DitherArt => ({
  width: RULE_SKY.span + RULE_SKY.spill * 2,
  height: 1,
  draw: (scale) => ruleSurface(scale),
});

function ruleSurface(scale: number): DitherSurface | null {
  const { span, spill } = RULE_SKY;
  const design = span + spill * 2;
  const width = scaled(design, scale);
  const unit = width / design;
  // The stars keep to the text's edges, one dot each, however many dots the rule is drawn with.
  const edge = Math.round((spill + 0.5) * unit - 0.5);
  const stars = [edge, width - 1 - edge];
  const half = (span - 1) / 2;
  const mid = spill + half;
  const density = (x: number) => {
    const from = Math.abs(skyPoint(x, unit) - mid);
    if (from <= half) return 1 - 0.65 * smooth(0.7, 1, from / half);
    return 0.35 * (1 - smooth(0, spill, from - half));
  };
  return dither(scaledKey("wrapped-card-rule", scale, width, 1), width, 1, [
    { field: (x) => (stars.includes(x) ? 1 : null), color: CARD_LABEL },
    { field: density, color: CARD_RULE },
  ]);
}

/** The card's picture: the top badge, or the cover's year when no badge was earned. */
export function cardArt(badge: Persona | null, year: number): { art: DitherArt; box: CardBox } {
  if (badge) {
    return {
      art: personaArt(badge, CARD_INKS, 160),
      box: {
        x: 50 - CARD.art.size / 2,
        y: CARD.art.y,
        width: CARD.art.size,
        height: CARD.art.size,
      },
    };
  }
  const width = 84;
  const height = width * (200 / 360);
  return {
    art: coverYear(year, TONE.accent),
    box: { x: 50 - width / 2, y: CARD.art.y + (CARD.art.size - height) / 2, width, height },
  };
}

interface CardBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const W = 1080;
const H = W * CARD.aspect;
const U = W / 100;

/** Draws the share card as a 1080×1350 PNG and downloads it; the same layout as on screen. */
export function saveWrappedCard(input: {
  year: number;
  badge: Persona | null;
  title: string;
  stats: readonly { label: string; value: string }[];
}): boolean {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  const theme = getComputedStyle(document.documentElement);
  const sans = theme.getPropertyValue("--font-sans").trim() || "system-ui, sans-serif";
  const mono = theme.getPropertyValue("--font-mono").trim() || "monospace";
  ctx.imageSmoothingEnabled = false;

  ctx.fillStyle = TONE.bg;
  ctx.fillRect(0, 0, W, H);
  const sky = cardSky();
  if (sky) ctx.drawImage(sky.canvas, 0, 0, W, H);
  // The picture gets whole pixels per dot too, centred in its box.
  const { art, box } = cardArt(input.badge, input.year);
  const across = box.width * U;
  const dot = Math.max(1, Math.round(across / art.width));
  const picture = art.draw(Math.round(across / dot) / art.width);
  if (picture) {
    const width = picture.width * dot;
    const height = picture.height * dot;
    ctx.drawImage(
      picture.canvas,
      Math.round((box.x + box.width / 2) * U - width / 2),
      Math.round((box.y + box.height / 2) * U - height / 2),
      width,
      height,
    );
  }

  const text = (
    value: string,
    x: number,
    top: number,
    size: number,
    style: { font: string; color: string; tracking: number; align?: CanvasTextAlign },
  ) => {
    ctx.font = `${style.font} ${size * U}px ${style.font.includes("700") ? sans : mono}`;
    ctx.letterSpacing = `${style.tracking * size * U}px`;
    ctx.fillStyle = style.color;
    ctx.textAlign = style.align ?? "left";
    ctx.textBaseline = "middle";
    ctx.fillText(value, x * U, (top + size / 2) * U);
  };
  const label = { font: "600", color: CARD_LABEL, tracking: 0.1 };

  const { pad, brand } = CARD;
  ctx.save();
  ctx.translate(pad * U, (brand.y + (brand.size - brand.mark) / 2) * U);
  ctx.scale((brand.mark * U) / 56.96, (brand.mark * U) / 56.96);
  ctx.translate(-15.5309, -37);
  ctx.fillStyle = TONE.fg;
  const mark = new Path2D(T3_WORDMARK_PATH);
  // oxlint-disable-next-line unicorn/no-array-fill-with-reference-type -- a canvas path fill, not Array#fill
  ctx.fill(mark);
  ctx.restore();
  const markWidth = brand.mark * (94.3941 / 56.96);
  text("WRAPPED", pad + markWidth + 1.8, brand.y, brand.size, label);
  text(String(input.year), 100 - pad, brand.y, brand.size, { ...label, align: "right" });

  const display = { font: "700", color: TONE.fg, tracking: -0.05 };
  text(
    input.title,
    pad,
    CARD.title.y,
    fit(input.title, CARD.title.size, 100 - pad * 2, 0.5),
    display,
  );

  const rule = ruleSurface(1);
  if (rule) {
    ctx.drawImage(
      rule.canvas,
      RULE_BOX.x * U,
      RULE_BOX.y * U,
      RULE_BOX.width * U,
      RULE_BOX.height * U,
    );
  }

  const { stats } = CARD;
  for (const [index, stat] of input.stats.entries()) {
    const x = pad + (index % 2) * CARD.column;
    const y = stats.y + Math.floor(index / 2) * stats.row;
    text(stat.value, x, y, fit(stat.value, stats.size, CARD.column - 4), {
      ...display,
      color: TONE.accent,
    });
    text(stat.label.toUpperCase(), x, y + stats.label.gap, stats.label.size, label);
  }

  const link = document.createElement("a");
  link.download = `t3-code-wrapped-${input.year}.png`;
  link.href = canvas.toDataURL("image/png");
  link.click();
  return true;
}
