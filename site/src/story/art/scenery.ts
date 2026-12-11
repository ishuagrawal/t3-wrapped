import {
  belt,
  fillDustGrid,
  lane,
  paintSetting,
  pillars,
  world,
  type Dust,
  type PackedInks,
  type Setting,
} from "./sets";
import { BAYER, BAYER4, lightness, mix, noise2, packRgba, smooth } from "./dither";
import type { SceneId } from "../chapters/scenes";
import { TONES, type Tone } from "../tones";

/**
 * Every chapter flies through the same dithered nebula: a faint veil across the whole stage and a
 * bright billowing cloud that wraps around the words. Each image overhangs the stage by more than
 * it moves, so a chapter change can glide it without ever showing an edge.
 *
 * Pure pixel-buffer renderer (no DOM) so it runs off the main thread in a Web Worker.
 */
export type Layout = "split" | "stack" | "center";

const OVERHANG_X = 0.14;
const OVERHANG_Y = 0.08;
const SIZE_STEP = 32;

export interface StageSize {
  readonly width: number;
  readonly height: number;
}

export const stageSize = (width: number, height: number): StageSize => ({
  width: Math.ceil(width / SIZE_STEP) * SIZE_STEP,
  height: Math.ceil(height / SIZE_STEP) * SIZE_STEP,
});

interface Shot {
  readonly layout: Layout;
  readonly low: number;
  readonly rise: number;
  readonly seed: number;
  readonly picture: number;
  readonly sets: readonly Setting[];
  readonly dust: readonly Dust[];
  /** Dims the sky away from a point (stage u, v; radius in stage heights) to lead the eye to it. */
  readonly focus?: { readonly u: number; readonly v: number; readonly r: number };
  /**
   * A second nebula arm sweeping in from the left edge (`v` there, rising `rise` per stage width)
   * so the words don't sit in empty sky; it clears only `around` the words, not the whole zone.
   */
  readonly arm?: {
    readonly v: number;
    readonly rise: number;
    readonly around: Ellipse;
    /** The most of its dots it lights; below the core ink's, so it never outshines the picture. */
    readonly most?: number;
  };
  /** How strongly the dimmer behind the words covers the sky, in percent; 64 by default. */
  readonly scrim?: number;
  /** Replaces the layout's clearing behind the words. */
  readonly words?: Ellipse;
}

/** Where words with a few rows of pills go. */
const TALL_WORDS: Ellipse = [0.2, 0.5, 0.3, 0.4];

const SHOTS: Record<SceneId, Shot> = {
  intro: {
    layout: "split",
    low: 0.86,
    rise: 0.6,
    seed: 11,
    picture: 0.45,
    sets: [world(0.78, 2.37, 1.5, "ocean", { backlit: true })],
    dust: [],
    // Its setup and small print run further down than other slides' words.
    words: [0.2, 0.6, 0.32, 0.56],
  },
  tokens: {
    layout: "split",
    low: 0.95,
    rise: 0.75,
    seed: 37,
    picture: 0.3,
    sets: [],
    dust: [lane([0.5, -0.08], [1.1, 0.4], 0.11)],
  },
  threads: {
    layout: "split",
    low: 0.9,
    rise: 0.5,
    seed: 41,
    picture: 0.2,
    sets: [belt([1.02, 0.97, 0.075], [0.42, 0.9, 0.006], 5)],
    dust: [],
  },
  calendar: {
    layout: "stack",
    low: 0.82,
    rise: 0.3,
    seed: 53,
    picture: 0.9,
    sets: [],
    dust: [],
  },
  clock: {
    layout: "split",
    low: 0.88,
    rise: 0.55,
    seed: 67,
    picture: 0.4,
    sets: [world(1.02, 1.25, 0.5, "ocean", { backlit: true })],
    dust: [],
  },
  models: {
    layout: "split",
    low: 0.85,
    rise: 0.4,
    seed: 83,
    picture: 0.4,
    sets: [world(1.15, -0.35, 0.5, "gas", { ring: 2.6 })],
    dust: [],
  },
  places: {
    layout: "split",
    low: 0.86,
    rise: 0.5,
    seed: 61,
    picture: 0.45,
    words: TALL_WORDS,
    sets: [],
    dust: [],
  },
  crew: {
    layout: "split",
    low: 0.86,
    rise: 0.5,
    seed: 97,
    picture: 0.45,
    words: TALL_WORDS,
    sets: [],
    dust: [lane([0.58, -0.08], [1.12, 0.3], 0.08)],
  },
  money: {
    layout: "split",
    low: 0.9,
    rise: 0.65,
    seed: 101,
    picture: 0.3,
    sets: [],
    dust: [pillars([0.86, 0.07, 0.56], [0.95, 0.09, 0.42], [1.04, 0.08, 0.5])],
  },
  // The chapter's picture brings its own planet, so the stop adds none.
  shipped: {
    layout: "split",
    low: 0.75,
    rise: 0.45,
    seed: 113,
    picture: 0.35,
    words: TALL_WORDS,
    sets: [],
    dust: [],
  },
  archetype: {
    layout: "split",
    low: 0.86,
    rise: 0.5,
    seed: 131,
    picture: 0.4,
    sets: [],
    dust: [lane([0.42, 1.08], [1.12, 0.7], 0.09)],
  },
  summary: {
    layout: "split",
    low: 1.19,
    rise: 1.16,
    seed: 139,
    picture: 0,
    sets: [world(0.2, 2.32, 1.5, "ocean", { backlit: true })],
    dust: [],
    focus: { u: 0.71, v: 0.45, r: 0.34 },
    scrim: 45,
  },
};

// While the standalone site's cover holds the setup walkthrough, the cover's own nebula frames
// it, the way a street frames what stands at its end: it clears only round the headline, drifts
// in behind the clip and falls away from it. Nothing is drawn around the clip itself.
const WALKTHROUGH_INTRO: Shot = {
  ...SHOTS.intro,
  words: [0.19, 0.21, 0.19, 0.14],
  arm: { v: 0.56, rise: 0.08, around: [0.19, 0.21, 0.19, 0.14] },
  focus: { u: 0.25, v: 0.55, r: 0.55 },
  scrim: 34,
};

/** Whether a chapter's sky differs while the walkthrough is on the cover. */
const skyFollowsWalkthrough = (scene: SceneId) => scene === "intro";

const shotFor = (scene: SceneId, walkthrough: boolean) =>
  walkthrough && skyFollowsWalkthrough(scene) ? WALKTHROUGH_INTRO : SHOTS[scene];

/** Nebula over the words, as the sky's own passes under them, so they stand in a break in it. */
const SKY_ARM = { v: 0.1, rise: 0.1, most: 0.4 } as const;

export const sceneLayout = (scene: SceneId) => SHOTS[scene].layout;
export const sceneScrim = (scene: SceneId, walkthrough = false) =>
  shotFor(scene, walkthrough).scrim ?? 64;

const STAR_HEX = "#e4eaff";
const STAR_PACKED = packRgba(STAR_HEX);

function packedPalette(tone: Tone): PackedInks & { readonly faint: number } {
  const { bg, bg2, fg } = TONES[tone];
  const veilHex = mix(
    bg,
    bg2,
    Math.min(0.3, 0.06 / Math.max(0.05, lightness(bg2) - lightness(bg))),
  );
  return {
    glow: packRgba(bg2),
    veil: packRgba(veilHex),
    core: packRgba(mix(bg2, fg, 0.4)),
    faint: packRgba(mix(bg, STAR_HEX, 0.38)),
    deep: packRgba(mix(bg, "#000000", 0.5)),
    dusk: packRgba(mix(mix(bg, "#000000", 0.1), bg2, 0.16)),
  };
}

type Ellipse = readonly [u: number, v: number, ru: number, rv: number];

/**
 * Where a slide's words can go: the sky there drops to a whisper, so no dot competes with a letter.
 * Beside the picture that's the middle of the left half; stacked over it, the top half.
 */
const WORDS: Record<Layout, Ellipse> = {
  split: [0.2, 0.5, 0.3, 0.32],
  stack: [0.3, 0.26, 0.34, 0.24],
  center: [0.5, 0.3, 0.33, 0.16],
};
const STACKED_WORDS: Ellipse = [0.5, 0.2, 0.68, 0.4];
/** Stages narrower than this, in CSS pixels, stack a slide's words over its picture. */
const STACKED_BELOW = 928;

const PICTURE: Record<Layout, Ellipse> = {
  split: [0.71, 0.5, 0.26, 0.38],
  stack: [0.5, 0.66, 0.54, 0.3],
  center: [0.5, 0.58, 0.44, 0.17],
};

/** 1 inside a rounded box, falling to 0 just past its edge; avoids Math.pow on 90% of pixels. */
function zoneFast(u: number, v: number, [cu, cv, ru, rv]: Ellipse) {
  const du = (u - cu) / ru;
  const dv = (v - cv) / rv;
  const du2 = du * du;
  const dv2 = dv * dv;
  const r4 = du2 * du2 + dv2 * dv2;
  if (r4 <= 0.52200625) return 1;
  if (r4 >= 2.0736) return 0;
  return 1 - smooth(0.85, 1.2, Math.sqrt(Math.sqrt(r4)));
}

export interface BackdropPixels {
  readonly width: number;
  readonly height: number;
  readonly px: number;
  readonly veil: Uint8ClampedArray<ArrayBuffer>;
  readonly bright: Uint8ClampedArray<ArrayBuffer>;
  readonly set: Uint8ClampedArray<ArrayBuffer> | null;
}

/**
 * Renders a chapter's parallax nebula layers into raw RGBA pixel buffers in a single fused pass.
 * Smooth fields (clouds, bands, clearings, dust SDF) are evaluated on a 4px grid and linearly
 * stepped across pixels, while dithering, stars, dust rims, and planet edges stay per-pixel crisp.
 */
export function renderBackdropPixels(
  scene: SceneId,
  tone: Tone,
  size: StageSize,
  walkthrough = false,
): BackdropPixels {
  const px = size.width >= 1920 ? 3 : 2;
  const sw = Math.ceil(size.width / px);
  const sh = Math.ceil(size.height / px);
  const w = Math.ceil(sw * (1 + 2 * OVERHANG_X));
  const h = Math.ceil(sh * (1 + 2 * OVERHANG_Y));
  const x0 = (w - sw) / 2;
  const y0 = (h - sh) / 2;
  const invSw = 1 / sw;
  const invSh = 1 / sh;
  const shot = shotFor(scene, walkthrough);
  const inks = packedPalette(tone);
  const stacked = size.width < STACKED_BELOW;
  const wordsBox = stacked ? STACKED_WORDS : (shot.words ?? WORDS[shot.layout]);
  const pictureBox = PICTURE[shot.layout];
  const hasDust = shot.dust.length > 0;
  const focus = shot.focus;
  const arm =
    shot.arm ??
    (stacked || shot.layout !== "split" || scene === "intro"
      ? undefined
      : { ...SKY_ARM, around: wordsBox });
  const aspect = sw / sh;

  const step = 4;
  const cols = Math.ceil(w / step) + 2;
  const rows = Math.ceil(h / step) + 2;
  const cells = cols * rows;

  const veilGrid = new Float32Array(cells);
  const densGrid = new Float32Array(cells);
  const starThreshGrid = new Uint32Array(cells);
  const faintStarGrid = new Uint32Array(cells);
  const quietGrid = new Float32Array(cells);
  const cloudGrid = hasDust ? new Float32Array(cells) : null;
  const hazeGrid = hasDust ? new Float32Array(cells) : null;

  const place = {
    x: (bu: number) => x0 + bu * sw,
    y: (bv: number) => y0 + bv * sh,
    size: (br: number) => br * sh,
  };
  const dustGrid = hasDust ? fillDustGrid(shot.dust, place, cols, rows, step) : null;
  const rimWidth = Math.max(2, sh * 0.006);
  const rimBacklitMax = rimWidth * 14;
  const invRimBacklit = 1 / (rimWidth * 4);
  const rimMax = rimWidth * 3;
  const invRim = 1 / rimWidth;
  const dustEdge = rimWidth * 5;
  const invDustEdge = 1 / dustEdge;

  const hazeSeed = 3 + shot.seed * 0.37;
  const cloudSeed = shot.seed;
  const invBandWidth = 1 / 0.42;

  for (let row = 0; row < rows; row += 1) {
    const py = row * step;
    const v = (py - y0) * invSh;
    const hy = py / 72;
    const cy = py / 58;
    const rowOff = row * cols;
    for (let col = 0; col < cols; col += 1) {
      const pxPos = col * step;
      const u = (pxPos - x0) * invSw;
      const wZone = zoneFast(u, v, wordsBox);
      const pZone = shot.picture * zoneFast(u, v, pictureBox);
      const q = (1 - 0.6 * wZone) * (1 - 0.35 * pZone);
      const dBand = (v - (shot.low - shot.rise * u)) * invBandWidth;
      const b = Math.exp(-(dBand * dBand));

      const hx = pxPos / 72 + hazeSeed;
      const hz =
        0.5 * noise2(hx, hy) + 0.3 * noise2(hx * 2.1, hy * 2.1) + 0.2 * noise2(hx * 4.3, hy * 4.3);
      const cx = pxPos / 58 + cloudSeed;
      const cl =
        0.5 * noise2(cx, cy) + 0.3 * noise2(cx * 2.1, cy * 2.1) + 0.2 * noise2(cx * 4.3, cy * 4.3);

      const idx = rowOff + col;
      quietGrid[idx] = q;
      veilGrid[idx] =
        0.9 * smooth(0.36, 0.78, hz) * (0.25 + 0.75 * b) * (1 - 0.55 * wZone) * (1 - 0.35 * pZone);
      const cloud = smooth(0.36, 0.8, cl) * b * (1 - pZone);
      let dens = cloud * (1 - 0.97 * wZone);
      // The cloud carries on behind the words in the veil's faint ink, so they don't sit in a hole.
      veilGrid[idx] = Math.min(1, veilGrid[idx]! + 0.7 * cloud * wZone);
      if (focus) {
        const reach = Math.hypot((u - focus.u) * aspect, v - focus.v) / focus.r;
        const dim = 1 - 0.7 * smooth(0.7, 2.2, reach);
        dens *= dim;
        veilGrid[idx] = veilGrid[idx]! * dim;
      }
      if (arm) {
        const along = (v - (arm.v + arm.rise * u)) / 0.26;
        const reach = Math.exp(-(along * along)) * (1 - smooth(0.45, 0.65, u));
        const clear = 1 - 0.97 * zoneFast(u, v, arm.around);
        const glow = Math.min(arm.most ?? 0.52, smooth(0.3, 0.8, cl) * reach * clear);
        dens = arm.most ? Math.max(dens, glow) : Math.min(1, dens + glow);
        veilGrid[idx] = Math.min(1, veilGrid[idx]! + 0.12 * reach * smooth(0.36, 0.78, hz));
      }
      if (dustGrid) {
        const out = dustGrid[idx]!;
        if (out > 0 && out < rimBacklitMax) {
          const lit = dens + 0.5 * Math.exp(-out * invRimBacklit) * smooth(0.3, 0.7, cl) * q;
          dens = lit < 1 ? lit : 1;
        }
        cloudGrid![idx] = cl;
        hazeGrid![idx] = hz;
      }
      densGrid[idx] = dens;
      faintStarGrid[idx] = Math.floor((0.995 + 0.0042 * wZone) * 4_294_967_296);
      const clear = 1 - (wZone > pZone ? wZone : pZone);
      // A full clearing is 2^32, which wraps to 0 in a Uint32Array and would fill it with stars.
      starThreshGrid[idx] = Math.min(
        4_294_967_295,
        Math.floor((1 - 0.006 * clear) * 4_294_967_296),
      );
    }
  }

  const byteLen = w * h * 4;
  const veilBuf = new ArrayBuffer(byteLen);
  const brightBuf = new ArrayBuffer(byteLen);
  const veilBytes = new Uint8ClampedArray(veilBuf);
  const brightBytes = new Uint8ClampedArray(brightBuf);
  const veilPixels = new Uint32Array(veilBuf);
  const brightPixels = new Uint32Array(brightBuf);

  const cVeil = inks.veil;
  const cFaint = inks.faint;
  const cGlow = inks.glow;
  const cCore = inks.core;
  const cDeep = inks.deep;
  const cDusk = inks.dusk;

  // Single fused dither pass over both veil and bright, stepping 4px blocks horizontally.
  for (let y = 0; y < h; y += 1) {
    const gy = y >> 2;
    const ty = (y & 3) * 0.25;
    const r0 = gy * cols;
    const r1 = r0 + cols;
    const bRow = (y & 7) << 3;
    const b4Row = (y & 3) << 2;
    const pRow = y * w;

    for (let x = 0; x < w; x += 4) {
      const gx = x >> 2;
      const i00 = r0 + gx;
      const i10 = i00 + 1;
      const i01 = r1 + gx;
      const i11 = i01 + 1;

      const vL = veilGrid[i00]! + (veilGrid[i01]! - veilGrid[i00]!) * ty;
      const vR = veilGrid[i10]! + (veilGrid[i11]! - veilGrid[i10]!) * ty;
      const dvx = (vR - vL) * 0.25;

      const dL = densGrid[i00]! + (densGrid[i01]! - densGrid[i00]!) * ty;
      const dR = densGrid[i10]! + (densGrid[i11]! - densGrid[i10]!) * ty;
      const ddx = (dR - dL) * 0.25;

      const starThresh = starThreshGrid[i00]!;
      const faintStarThresh = faintStarGrid[i00]!;
      const xEnd = x + 4 < w ? x + 4 : w;

      let dustActive = false;
      let dustL = Infinity;
      let dDustX = 0;
      let rimLit = 0;
      let dustTex = 0;
      if (dustGrid) {
        const g00 = dustGrid[i00]!;
        const g10 = dustGrid[i10]!;
        const g01 = dustGrid[i01]!;
        const g11 = dustGrid[i11]!;
        if (g00 < rimMax || g10 < rimMax || g01 < rimMax || g11 < rimMax) {
          dustActive = true;
          dustL = g00 + (g01 - g00) * ty;
          const dustR = g10 + (g11 - g10) * ty;
          dDustX = (dustR - dustL) * 0.25;
          const prevRow = gy > 0 ? r0 - cols : r0;
          const nextRow = gy + 1 < rows ? r1 : r0;
          const prevCol = gx > 0 ? gx - 1 : gx;
          const nextCol = gx + 1 < cols ? gx + 1 : gx;
          const dUpLeft = dustGrid[prevRow + prevCol]!;
          const dDownRight = dustGrid[nextRow + nextCol]!;
          const toward =
            Number.isFinite(dUpLeft) && Number.isFinite(dDownRight)
              ? (dUpLeft - dDownRight) / 11.3
              : 0;
          rimLit =
            smooth(-0.1, 0.7, toward) *
            (0.4 + 0.6 * smooth(0.25, 0.7, cloudGrid![i00]!)) *
            1.2 *
            quietGrid[i00]!;
          dustTex = 0.1 + 0.55 * smooth(0.35, 0.85, hazeGrid![i00]!);
        }
      }

      let vv = vL;
      let dv = dL;
      let dustVal = dustL;
      for (let pxX = x; pxX < xEnd; pxX += 1) {
        const th = BAYER[bRow | (pxX & 7)]!;
        const pIdx = pRow + pxX;

        // Veil layer
        let hv = Math.imul(pxX, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1);
        hv = Math.imul(hv ^ (hv >>> 15), 0x85ebca6b);
        hv ^= hv >>> 13;
        if (hv >>> 0 > faintStarThresh) {
          veilPixels[pIdx] = cFaint;
        } else if (vv > th) {
          veilPixels[pIdx] = cVeil;
        }

        // Bright layer (with optional dust rim + silhouette on top)
        let painted = false;
        if (dustActive && dustVal <= 0) {
          const inside = -dustVal;
          if (inside <= rimMax) {
            const rv = Math.exp(-inside * invRim) * rimLit;
            if (rv > 0.55 && (rv - 0.55) * 2.4 > th) {
              brightPixels[pIdx] = cCore;
              painted = true;
            } else if (rv > th) {
              brightPixels[pIdx] = cGlow;
              painted = true;
            }
          }
          if (
            !painted &&
            (inside >= dustEdge || BAYER4[b4Row | (pxX & 3)]! <= inside * invDustEdge)
          ) {
            brightPixels[pIdx] = dustTex > th ? cDusk : cDeep;
            painted = true;
          }
        }
        if (!painted) {
          let hs = Math.imul(pxX, 0x8da6b343) ^ Math.imul(y, 0xd8163841);
          hs = Math.imul(hs ^ (hs >>> 13), 0x5bd1e995);
          hs ^= hs >>> 15;
          if (hs >>> 0 > starThresh) {
            brightPixels[pIdx] = STAR_PACKED;
          } else if (dv > 0.55 && (dv - 0.55) * 2 > th) {
            brightPixels[pIdx] = cCore;
          } else if (dv > th) {
            brightPixels[pIdx] = cGlow;
          }
        }

        vv += dvx;
        dv += ddx;
        dustVal += dDustX;
      }
    }
  }

  let setBytes: Uint8ClampedArray<ArrayBuffer> | null = null;
  if (shot.sets.length > 0) {
    const setBuf = new ArrayBuffer(byteLen);
    setBytes = new Uint8ClampedArray(setBuf);
    const setPixels = new Uint32Array(setBuf);
    const quietAt = (x: number, y: number) => quietGrid[(y >> 2) * cols + (x >> 2)]!;
    for (const set of shot.sets) {
      paintSetting(setPixels, w, h, set, inks, place, quietAt);
    }
  }

  return { width: w, height: h, px, veil: veilBytes, bright: brightBytes, set: setBytes };
}
