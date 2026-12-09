import type { ComponentProps } from "react";

import { cn } from "../../lib/utils";
import {
  BAYER,
  ditherPixels,
  mix,
  noise2,
  packRgba,
  scaled,
  smooth,
  type DitherArt,
} from "./wrappedDither";
import { Dither } from "./WrappedParts";
import type { WrappedStats } from "./wrappedStats";

export type Persona = WrappedStats["badges"][number]["kind"];

export interface PersonaInks {
  readonly night: string;
  readonly nebula: string;
  readonly accent: string;
  readonly fg: string;
}

const S = 160;

/**
 * K night shadow, N the badge's sky, D dusk, M nebula, A accent with A2 its shadow and AH its
 * light, F/F2 starlight.
 */
type Inks = Record<"K" | "N" | "D" | "M" | "A" | "A2" | "AH" | "F" | "F2", number>;

/** The packed ink at a point, or 0 where whatever is behind shows. */
type Paint = (x: number, y: number, th: number, ink: Inks) => number;

/**
 * One role's emblem. Solid things (`body`) get a night keyline so they stay crisp on any ground;
 * light (`light`: stars, signals) never does.
 */
interface Emblem {
  readonly body: Paint;
  readonly light?: Paint;
}

/**
 * How big each emblem is drawn and where it sits: scaled about the badge's centre, then shifted.
 * Every emblem is larger than the badge in some direction, so part of it always breaks out.
 */
const PLACE: Record<Persona, readonly [scale: number, dx: number, dy: number]> = {
  orchestrator: [1.12, 0, 0],
  nightowl: [1.25, -6, 6],
  polyglot: [1.12, 0, 0],
  remote: [1.3, -4, 10],
  shipper: [1.15, 0, 2],
  minmaxer: [1.25, 0, 6],
};

const placed = (kind: Persona, paint: Paint): Paint => {
  const [scale, dx, dy] = PLACE[kind];
  return (x, y, th, ink) => paint(80 + (x - dx - 80) / scale, 84 + (y - dy - 84) / scale, th, ink);
};

/** Three flat tones with a narrow dithered seam between them, so shading reads as cut shapes. */
const steps = (tone: number, th: number, low: number, mid: number, high: number) => {
  const t = tone + (th - 0.5) * 0.08;
  return t > 0.66 ? high : t > 0.33 ? mid : low;
};

/** Light on a ball lit from the top left, 0–1, or -1 off it. */
const ball = (x: number, y: number, cx: number, cy: number, r: number) => {
  const dx = (x - cx) / r;
  const dy = (y - cy) / r;
  const reach = dx * dx + dy * dy;
  if (reach > 1) return -1;
  return Math.max(0, -0.55 * dx - 0.6 * dy + Math.sqrt(1 - reach) * 0.58);
};

/** A point in axes turned by `turn` around (cx, cy). */
const turned = (x: number, y: number, cx: number, cy: number, turn: number) => {
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  return { u: (x - cx) * c + (y - cy) * s, v: -(x - cx) * s + (y - cy) * c };
};

/** Roughly how far inside an ellipse's edge a point is, in canvas units. */
const ellipseDepth = (u: number, v: number, a: number, b: number) => {
  const e = (u / a) ** 2 + (v / b) ** 2;
  return (1 - e) / (2 * Math.hypot(u / (a * a), v / (b * b)) + 1e-6);
};

const toSegment = (x: number, y: number, ax: number, ay: number, bx: number, by: number) => {
  const vx = bx - ax;
  const vy = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy)));
  return Math.hypot(x - ax - vx * t, y - ay - vy * t);
};

/** A four-point star of the given reach. */
const sparkle = (x: number, y: number, cx: number, cy: number, reach: number) => {
  const dx = Math.abs(x - cx);
  const dy = Math.abs(y - cy);
  return (dx < 0.8 && dy <= reach) || (dy < 0.8 && dx <= reach) || (dx < 1.3 && dy < 1.3);
};

/** A short glow that thins out from `from` to `to` units, dithered. */
const glow = (d: number, from: number, to: number, th: number) =>
  d >= from && d < to && (1 - (d - from) / (to - from)) ** 1.3 * 0.9 > th;

/** Distance to a rounded box's edge, negative inside. */
const roundBox = (u: number, v: number, halfW: number, halfH: number, r: number) => {
  const qx = Math.abs(u) - (halfW - r);
  const qy = Math.abs(v) - (halfH - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
};

const inTriangle = (x: number, y: number, points: readonly (readonly [number, number])[]) => {
  const [a, b, c] = points as readonly [
    readonly [number, number],
    readonly [number, number],
    readonly [number, number],
  ];
  const side = (p: readonly [number, number], q: readonly [number, number]) =>
    (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]);
  const s1 = side(a, b);
  const s2 = side(b, c);
  const s3 = side(c, a);
  return (s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0);
};

const MUG = { x: 62, y: 102, w: 17, top: 82, bottom: 122 };
const LUNA = { x: 104, y: 50, r: 26 };
const LUNA_SHADE = { x: 92, y: 62, r: 24 };

/** The Night Owl: a fresh mug of coffee under the moon, long after everyone else turned in. */
const nightowl: Emblem = {
  body: (x, y, th, ink) => {
    const rim = ellipseDepth(x - MUG.x, y - MUG.top, MUG.w, 4.5);
    if (rim >= 0) return rim < 1.4 ? ink.F : ink.K;
    const inBody =
      Math.abs(x - MUG.x) < MUG.w &&
      y > MUG.top &&
      roundBox(x - MUG.x, y - (MUG.top + MUG.bottom) / 2, MUG.w, (MUG.bottom - MUG.top) / 2, 6) < 0;
    if (inBody) {
      if (y > 96 && y < 103) return x < MUG.x - 6 ? ink.AH : x < MUG.x + 9 ? ink.A : ink.A2;
      return steps(0.62 - (x - MUG.x) / (MUG.w * 1.6), th, ink.D, ink.F2, ink.F);
    }
    const handle = Math.hypot(x - (MUG.x + MUG.w), y - 100);
    if (x > MUG.x + MUG.w - 1 && handle < 10 && handle > 5.4) return y < 100 ? ink.F2 : ink.D;
    const light = ball(x, y, LUNA.x, LUNA.y, LUNA.r);
    if (light >= 0 && Math.hypot(x - LUNA_SHADE.x, y - LUNA_SHADE.y) > LUNA_SHADE.r) {
      return steps(0.35 + light * 0.55, th, ink.A2, ink.A, ink.AH);
    }
    return 0;
  },
  light: (x, y, _th, ink) => {
    for (const offset of [-6, 5]) {
      const sx = MUG.x + offset + 2.6 * Math.sin((y - 50) / 4.5 + offset);
      if (y > 56 && y < 76 && Math.abs(x - sx) < 1.1) return ink.F2;
    }
    for (const [sx, sy, reach] of [
      [40, 52, 3],
      [124, 84, 2],
    ] as const) {
      if (sparkle(x, y, sx, sy, reach)) return ink.F2;
    }
    return 0;
  },
};

const PHONE = { x: 70, y: 84, turn: -0.22, w: 21, h: 38 };
const SIGNAL = [92, 42] as const;

/** The Remote Operator: a phone running the whole operation, beaming orders up to the agents. */
const remote: Emblem = {
  body: (x, y, th, ink) => {
    const { u, v } = turned(x, y, PHONE.x, PHONE.y, PHONE.turn);
    const frame = roundBox(u, v, PHONE.w, PHONE.h, 8);
    if (frame >= 0) return 0;
    if (frame > -1.8) return u < 0 || v < 0 ? ink.F2 : ink.D;
    const screen = roundBox(u, v, PHONE.w - 3.4, PHONE.h - 3.4, 5);
    if (screen >= 0) return ink.K;
    if (roundBox(u, v + PHONE.h - 8, 6, 1.8, 1.8) < 0) return ink.K;
    // A tiny chat: the agent's replies on the left, yours on the right, the composer below.
    if (roundBox(u + 4, v + 18, 10, 3.6, 3) < 0) return ink.F2;
    if (roundBox(u - 5, v + 6, 9, 3.6, 3) < 0) return ink.A;
    if (roundBox(u + 3, v - 6, 11, 3.6, 3) < 0) return ink.F2;
    if (roundBox(u, v - 24, 14, 4, 4) < 0) return Math.hypot(u - 10, v - 24) < 2.4 ? ink.A : ink.D;
    return steps(0.5 - v / 90, th, ink.N, ink.D, ink.D);
  },
  light: (x, y, th, ink) => {
    const r = Math.hypot(x - SIGNAL[0], y - SIGNAL[1]);
    const off = Math.abs(Math.atan2(y - SIGNAL[1], x - SIGNAL[0]) + Math.PI / 4);
    if (off < 0.55) {
      for (const [radius, tone] of [
        [8, ink.AH],
        [16, ink.A],
        [24, ink.A2],
      ] as const) {
        if (Math.abs(r - radius) < 1.4) return tone;
      }
    }
    if (sparkle(x, y, 132, 22, 4)) return ink.F;
    return glow(Math.hypot(x - 132, y - 22), 2, 7, th) ? ink.A2 : 0;
  },
};

/**
 * Lucide's git-pull-request-arrow, the icon T3 Code shows for a pull request, on its 24-unit grid,
 * built from solid tubes lit from the top left like the other emblems.
 */
const PR = { x: 78 - 12 * 4.3, y: 80 - 11 * 4.3, unit: 4.3, tube: 1.25 };
const PR_SEGMENTS = [
  [5, 9, 5, 21],
  [12, 6, 17, 6],
  [19, 8, 19, 15],
  [15, 9, 12, 6],
  [12, 6, 15, 3],
] as const;
const PR_NODES = [
  [5, 6],
  [19, 18],
] as const;

/** The nearest point of the icon's centre line to (u, v), in grid units. */
const prNearest = (u: number, v: number) => {
  let best = { d: Infinity, du: 0, dv: 0 };
  const consider = (pu: number, pv: number) => {
    const d = Math.hypot(u - pu, v - pv);
    if (d < best.d) best = { d, du: u - pu, dv: v - pv };
  };
  for (const [ax, ay, bx, by] of PR_SEGMENTS) {
    const vx = bx - ax;
    const vy = by - ay;
    const t = Math.max(0, Math.min(1, ((u - ax) * vx + (v - ay) * vy) / (vx * vx + vy * vy)));
    consider(ax + vx * t, ay + vy * t);
  }
  for (const [cx, cy] of PR_NODES) {
    const d = Math.hypot(u - cx, v - cy) || 1;
    consider(cx + ((u - cx) / d) * 3, cy + ((v - cy) / d) * 3);
  }
  if (u >= 17 && v <= 8) {
    const d = Math.hypot(u - 17, v - 8) || 1;
    consider(17 + ((u - 17) / d) * 2, 8 + ((v - 8) / d) * 2);
  }
  return best;
};

/** The Shipper: T3 Code's own pull-request icon, cast as a solid emblem. */
const shipper: Emblem = {
  body: (x, y, th, ink) => {
    const u = (x - PR.x) / PR.unit;
    const v = (y - PR.y) / PR.unit;
    const { d, du, dv } = prNearest(u, v);
    if (d >= PR.tube) return 0;
    // Which side of the tube faces the light decides its tone: a bevel, not a flat stroke.
    const facing = (-du * 0.6 - dv * 0.8) / PR.tube;
    const merged = Math.hypot(u - 19, v - 18) < 3 + PR.tube;
    if (facing > 0.35) return merged ? ink.F : ink.AH;
    if (facing < -0.4) return ink.A2;
    return merged ? steps(0.7, th, ink.A, ink.AH, ink.AH) : ink.A;
  },
  light: (x, y, th, ink) => {
    const nx = PR.x + 19 * PR.unit;
    const ny = PR.y + 18 * PR.unit;
    if (
      glow(Math.hypot(x - nx, y - ny), (3 + PR.tube) * PR.unit, (3 + PR.tube) * PR.unit + 8, th)
    ) {
      return ink.A2;
    }
    for (const [sx, sy, reach] of [
      [106, 34, 3],
      [42, 40, 2],
    ] as const) {
      if (sparkle(x, y, sx, sy, reach)) return ink.F2;
    }
    return 0;
  },
};

const bend = (
  from: readonly [number, number],
  via: readonly [number, number],
  to: readonly [number, number],
) =>
  Array.from({ length: 21 }, (_, step) => {
    const t = step / 20;
    return [
      (1 - t) ** 2 * from[0] + 2 * (1 - t) * t * via[0] + t * t * to[0],
      (1 - t) ** 2 * from[1] + 2 * (1 - t) * t * via[1] + t * t * to[1],
    ] as const;
  });

/** Distance to a polyline and the offset from its nearest point, for bevelled tubes. */
const nearest = (x: number, y: number, points: readonly (readonly [number, number])[]) => {
  let best = { d: Infinity, dx: 0, dy: 0 };
  for (let index = 1; index < points.length; index += 1) {
    const [ax, ay] = points[index - 1]!;
    const [bx, by] = points[index]!;
    const vx = bx - ax;
    const vy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy || 1)));
    const px = ax + vx * t;
    const py = ay + vy * t;
    const d = Math.hypot(x - px, y - py);
    if (d < best.d) best = { d, dx: x - px, dy: y - py };
  }
  return best;
};

const tube = (dx: number, dy: number, r: number, ink: Inks) => {
  const facing = (-dx * 0.6 - dy * 0.8) / r;
  return facing > 0.35 ? ink.AH : facing < -0.4 ? ink.A2 : ink.A;
};

const sphere = (x: number, y: number, cx: number, cy: number, r: number, th: number, ink: Inks) => {
  if (Math.hypot(x - cx + r * 0.35, y - cy + r * 0.35) < r * 0.24) return ink.F;
  return steps(ball(x, y, cx, cy, r), th, ink.A2, ink.A, ink.AH);
};

const FAN_HUB = [40, 88, 13] as const;
const FAN_AGENTS = [
  [112, 36, 8],
  [128, 68, 8],
  [124, 102, 8],
  [100, 130, 7],
] as const;
const FAN_WIRES = FAN_AGENTS.map(([ax, ay]) =>
  bend([FAN_HUB[0], FAN_HUB[1]], [84, FAN_HUB[1] + (ay - FAN_HUB[1]) * 0.15], [ax, ay]),
);

/** The Orchestrator: one bright thread dispatching its work out to a fan of agents. */
const orchestrator: Emblem = {
  body: (x, y, th, ink) => {
    const [hx, hy, hr] = FAN_HUB;
    if (Math.hypot(x - hx, y - hy) < hr) {
      return steps(ball(x, y, hx, hy, hr), th, ink.AH, ink.F, ink.F);
    }
    for (const [ax, ay, r] of FAN_AGENTS) {
      if (Math.hypot(x - ax, y - ay) < r) return sphere(x, y, ax, ay, r, th, ink);
    }
    for (const wire of FAN_WIRES) {
      const near = nearest(x, y, wire);
      if (near.d < 2.4) return tube(near.dx, near.dy, 2.4, ink);
    }
    return 0;
  },
  light: (x, y, th, ink) =>
    glow(Math.hypot(x - FAN_HUB[0], y - FAN_HUB[1]), FAN_HUB[2], FAN_HUB[2] + 8, th) ? ink.AH : 0,
};

type Tint = "A" | "F" | "M";
const TINTS = {
  A: (ink: Inks) => [ink.AH, ink.A, ink.A2] as const,
  F: (ink: Inks) => [ink.F, ink.F2, ink.M] as const,
  M: (ink: Inks) => [ink.F2, ink.M, ink.D] as const,
};

/** A bevelled chat bubble turned by `turn`, its tail at the lower left (or right). */
const tippedBubble = (
  x: number,
  y: number,
  ink: Inks,
  cx: number,
  cy: number,
  w: number,
  h: number,
  turn: number,
  tint: Tint,
  glyph: "code" | "check" | "dots",
  tailRight = false,
) => {
  const { u, v } = turned(x, y, cx, cy, turn);
  const box = roundBox(u, v, w, h, 7);
  const side = tailRight ? -1 : 1;
  const tail = inTriangle(-side * u, v, [
    [-w + 6, h - 2],
    [-w + 16, h - 2],
    [-w - 2, h + 9],
  ]);
  if (box >= 0 && !tail) return 0;
  const [light, base, shade] = TINTS[tint](ink);
  const mark = tint === "M" ? ink.F : ink.D;
  const strokes =
    glyph === "code"
      ? [
          [-8, -5, -13, 0],
          [-13, 0, -8, 5],
          [2, -7, -2, 7],
          [8, -5, 13, 0],
          [13, 0, 8, 5],
        ]
      : glyph === "check"
        ? [
            [-6, 0, -2, 4],
            [-2, 4, 6, -5],
          ]
        : [];
  if (strokes.some(([ax, ay, bx, by]) => toSegment(u, v, ax!, ay!, bx!, by!) < 1.5)) return mark;
  if (glyph === "dots") {
    for (const dot of [-7, 0, 7]) if (Math.hypot(u - dot, v) < 2.3) return mark;
  }
  if (box > -2.2 && v < 0) return light;
  if ((box > -2.4 && v > 0) || tail) return shade;
  return base;
};

/** The Polyglot: three agents in a loose huddle, each talking its own way: code, typing, agreed. */
const polyglot: Emblem = {
  body: (x, y, _th, ink) =>
    tippedBubble(x, y, ink, 114, 44, 21, 13, 0.14, "F", "dots") ||
    tippedBubble(x, y, ink, 50, 92, 28, 17, -0.1, "A", "code") ||
    tippedBubble(x, y, ink, 116, 108, 17, 12, -0.18, "M", "check", true),
};

/** The cache: the classic database of stacked discs, and whether a point is on its lid. */
const database = (x: number, y: number, th: number, ink: Inks, cx: number, top: number) => {
  const dx = (x - cx) / 22;
  if (Math.abs(dx) > 1) return { ink: 0, lid: false };
  const curve = 6 * Math.sqrt(1 - dx * dx);
  if (Math.abs(y - top) <= curve) {
    return { ink: Math.abs(y - top) > curve - 1.4 ? ink.F : ink.M, lid: true };
  }
  if (y < top || y > top + 30 + curve) return { ink: 0, lid: false };
  const seam = Math.round((y - top - curve) / 10);
  if (seam >= 1 && seam < 3 && Math.abs(y - (top + seam * 10 + curve)) < 1)
    return { ink: ink.D, lid: false };
  return { ink: steps(0.6 - dx * 0.45, th, ink.D, ink.F2, ink.F), lid: false };
};

/** A gold coin in its own axes, tipped by `turn`: face, dollar, thick edge. */
const tiltedCoin = (
  x: number,
  y: number,
  th: number,
  ink: Inks,
  cx: number,
  cy: number,
  turn: number,
) => {
  const { u, v } = turned(x, y, cx, cy, turn);
  const face = ellipseDepth(u, v, 15, 17);
  if (face >= 0) {
    for (const [ax, ay, bx, by] of [
      [-5, -6, 5, -6],
      [-5, -6, -5, 0],
      [-5, 0, 5, 0],
      [5, 0, 5, 6],
      [-5, 6, 5, 6],
      [0, -10, 0, 10],
    ] as const) {
      if (toSegment(u, v, ax, ay, bx, by) < 1.4) return ink.A2;
    }
    if (face < 1.4) return ink.AH;
    if (Math.abs(ellipseDepth(u, v, 12, 14)) < 0.8) return ink.A2;
    return steps(0.45 + ball(x, y, cx, cy, 16) * 0.6, th, ink.A, ink.AH, ink.F);
  }
  if (u > 0 && ellipseDepth(u - 4, v, 15, 17) >= 0) return Math.abs(v) % 3 < 1 ? ink.A2 : ink.A;
  return 0;
};

const FLIP = { x: 114, y: 36, turn: 0.35 };
const CACHE_AT = { x: 72, top: 84 };
/** The coin's path down into the slot, as dots that grow toward the coin. */
const FLIGHT = bend([100, 50], [80, 46], [CACHE_AT.x, CACHE_AT.top - 4])
  .filter((_, index) => index % 3 === 1)
  .map(
    ([x, y], index, all) => [x, y, 1.1 + ((all.length - 1 - index) / all.length) * 1.1] as const,
  );

/** The Min-Maxer: a gold coin flipped into the cache's slot, a hit that cost next to nothing. */
const minmaxer: Emblem = {
  body: (x, y, th, ink) => {
    const coin = tiltedCoin(x, y, th, ink, FLIP.x, FLIP.y, FLIP.turn);
    if (coin) return coin;
    const cache = database(x, y, th, ink, CACHE_AT.x, CACHE_AT.top);
    if (cache.lid && Math.abs(x - CACHE_AT.x) < 10 && Math.abs(y - CACHE_AT.top) < 1.3)
      return ink.K;
    return cache.ink;
  },
  light: (x, y, _th, ink) =>
    FLIGHT.some(([dx, dy, r]) => Math.hypot(x - dx, y - dy) < r) ? ink.F2 : 0,
};

const EMBLEMS: Record<Persona, Emblem> = {
  orchestrator,
  nightowl,
  polyglot,
  remote,
  shipper,
  minmaxer,
};

const DISC = { x: 80, y: 84, r: 54 };

/** The world every badge looks down on, its horizon tipped a little for movement. */
const WORLD = { x: 70, y: 254, r: 160 };

const starAt = (x: number, y: number) =>
  (Math.imul((Math.floor(x) * 73_856_093) ^ (Math.floor(y) * 19_349_663), 0x9e3779b1) >>> 0) %
    173 ===
  0;

/**
 * The badge every role shares: a round window onto space, with a curved world's horizon below
 * (cloud bands, a pale rim, a little atmosphere) and stars and a wisp of nebula above.
 */
const badge = (x: number, y: number, th: number, ink: Inks) => {
  const edge = Math.hypot(x - DISC.x, y - DISC.y) - DISC.r;
  if (edge >= 0) return glow(edge, 0, 4, th * 1.8) ? ink.D : 0;
  // A slim rim, lit toward the top left, so the window reads as a shape the emblem breaks out of.
  if (edge > -2.6) {
    const facing = (-(x - DISC.x) * 0.6 - (y - DISC.y) * 0.8) / DISC.r;
    return facing > 0.35 ? ink.F2 : facing > -0.3 ? ink.M : ink.D;
  }
  const depth = WORLD.r - Math.hypot(x - WORLD.x, y - WORLD.y);
  if (depth >= 0) {
    if (depth < 1.5) return ink.F2;
    if (depth < 3.5) return th < 0.5 ? ink.F2 : ink.M;
    // Cloud bands run along the curve and crowd together toward the limb.
    const band = Math.sqrt(depth) * 2.2;
    const clouds = noise2(x / 46 + band * 0.15, band) * 0.75 + noise2(x / 9, band * 2.5) * 0.25;
    const value = 0.05 + 0.48 * smooth(0.5, 0.78, clouds) + 0.4 * Math.exp(-depth / 10);
    return steps(value, th, ink.K, ink.D, ink.M);
  }
  if (depth > -7 && (1 + depth / 7) ** 2 * 0.8 > th) return ink.M;
  if (starAt(x, y)) return ink.F2;
  const wisp = smooth(0.6, 0.85, noise2(x / 26 + 3, y / 15));
  return wisp * 0.4 > th ? ink.D : ink.N;
};

const packInks = (inks: PersonaInks): Inks => ({
  K: packRgba(mix(inks.night, "#000000", 0.45)),
  N: packRgba(mix(inks.night, inks.nebula, 0.2)),
  D: packRgba(mix(inks.night, inks.nebula, 0.45)),
  M: packRgba(inks.nebula),
  A: packRgba(inks.accent),
  A2: packRgba(mix(inks.accent, inks.nebula, 0.55)),
  AH: packRgba(mix(inks.accent, inks.fg, 0.55)),
  F: packRgba(inks.fg),
  F2: packRgba(mix(inks.fg, inks.nebula, 0.45)),
});

export const personaSurface = (kind: Persona, inks: PersonaInks, res: number) =>
  ditherPixels(`persona:${kind}:${res}:${Object.values(inks).join(":")}`, res, res, (pixels) => {
    const ink = packInks(inks);
    const body = placed(kind, EMBLEMS[kind].body);
    const light = EMBLEMS[kind].light && placed(kind, EMBLEMS[kind].light);
    const scale = S / res;
    const solid = new Uint32Array(res * res);
    for (let y = 0; y < res; y += 1) {
      for (let x = 0; x < res; x += 1) {
        const th = BAYER[((y & 7) << 3) | (x & 7)]!;
        solid[y * res + x] = body((x + 0.5) * scale, (y + 0.5) * scale, th, ink);
      }
    }
    const at = (x: number, y: number) =>
      x >= 0 && y >= 0 && x < res && y < res && solid[y * res + x] !== 0;
    for (let y = 0; y < res; y += 1) {
      for (let x = 0; x < res; x += 1) {
        const own = solid[y * res + x]!;
        if (own !== 0) {
          pixels[y * res + x] = own;
          continue;
        }
        if (at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1)) {
          pixels[y * res + x] = ink.K;
          continue;
        }
        const th = BAYER[((y & 7) << 3) | (x & 7)]!;
        const px = (x + 0.5) * scale;
        const py = (y + 0.5) * scale;
        const fill = light?.(px, py, th, ink) || badge(px, py, th, ink);
        if (fill !== 0) pixels[y * res + x] = fill;
      }
    }
  });

/**
 * The nebula catching the light of a newly revealed badge: a billowing, uneven glow that thins
 * into the sky, with stars crowding in toward it.
 */
/** A badge's emblem as a picture `res` dots across at its design size. */
export const personaArt = (kind: Persona, inks: PersonaInks, res: number): DitherArt => ({
  width: res,
  height: res,
  draw: (scale) => personaSurface(kind, inks, scaled(res, scale)),
});

const personaGlowSurface = (inks: PersonaInks, res: number) =>
  ditherPixels(`persona:glow:${res}:${Object.values(inks).join(":")}`, res, res, (pixels) => {
    const ink = packInks(inks);
    const c = res / 2;
    const unit = res / 160;
    for (let y = 0; y < res; y += 1) {
      for (let x = 0; x < res; x += 1) {
        const dx = (x + 0.5 - c) / c;
        const dy = (y + 0.5 - c) / c;
        const r = Math.hypot(dx, dy);
        if (r > 1) continue;
        const px = x / unit;
        const py = y / unit;
        const billow = noise2(px / 26 + 7, py / 20 + 3) * 0.7 + noise2(px / 8, py / 7) * 0.3;
        const falloff = Math.max(0, 1 - r) ** 2.2;
        const core = Math.max(0, 1 - r / 0.42) ** 2 * 0.45;
        const value = falloff * 1.3 * smooth(0.42, 0.85, billow) + core;
        const th = BAYER[((y & 7) << 3) | (x & 7)]!;
        const star =
          (Math.imul((Math.floor(px) * 73_856_093) ^ (Math.floor(py) * 19_349_663), 0x9e3779b1) >>>
            0) %
            61 ===
          0;
        if (star && falloff > 0.08 && x % 2 === 0 && y % 2 === 0) pixels[y * res + x] = ink.F2;
        else if (value * 0.4 > th) pixels[y * res + x] = ink.A2;
        else if (value * 0.85 > th) pixels[y * res + x] = ink.M;
        else if (value * 1.3 > th) pixels[y * res + x] = ink.D;
      }
    }
  });

export const personaGlow = (inks: PersonaInks): DitherArt => ({
  width: 320,
  height: 320,
  draw: (scale) => personaGlowSurface(inks, scaled(320, scale)),
});

/** A role's badge: its emblem over the shared window onto space, free to break past the edge. */
export function PersonaArt({
  kind,
  inks,
  res = S,
  className,
  ...props
}: Omit<ComponentProps<typeof Dither>, "src"> & {
  kind: Persona;
  inks: PersonaInks;
  /** Pixels across; small badges draw fewer so their dither stays crisp. */
  res?: number;
}) {
  return (
    <Dither
      {...props}
      src={personaArt(kind, inks, res)}
      className={cn("aspect-square", className)}
    />
  );
}
