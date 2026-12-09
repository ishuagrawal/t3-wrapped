import { T, Var } from "gt-react";
import { ArrowRightIcon, SmartphoneIcon } from "lucide-react";
import { useLayoutEffect, useRef } from "react";

import type { SceneProps } from "./wrappedLabels";
import {
  Chip,
  Dither,
  Line,
  SceneFrame,
  SceneHeader,
  Stat,
  StatPill,
  isOutgoing,
  useDitherFit,
  vars,
} from "./WrappedParts";
import {
  BAYER,
  ditherPixels,
  mix,
  noise2,
  packRgba,
  scaled,
  scaledKey,
  smooth,
  type DitherArt,
} from "./wrappedDither";
import type { WrappedStats } from "./wrappedStats";
import { TONES } from "./wrappedTones";

const ART = 260;
const SKY = TONES.aurora;
const MAX_MACHINES = 4;
const MAX_LINK_CHIPS = 2;
/** The busiest links drawn; more would tangle the picture. */
const MAX_ARCS = 3;
/** How far apart a pair of opposite links bow at their middle, in picture pixels. */
const LANE_GAP = 4;
/** The most glints the busiest link carries; past it, each stands for several threads. */
const MAX_GLINTS = 10;
/** Clearance kept around a link and a city's lights when placing labels, in picture pixels. */
const LABEL_MARGIN = 3;
const LABEL_HEIGHT = 11;

/**
 * Where the camera sits. Few machines get a close orbit, so a lone city fills the frame instead
 * of sitting small in the dark; more machines pull back to fit them. In both, the limb rises from
 * the bottom-left to past the top-right, the sun comes up over it near the top-right, and the
 * cities sit busiest first.
 */
interface Frame {
  readonly key: string;
  readonly planet: { readonly x: number; readonly y: number; readonly r: number };
  readonly sunAngle: number;
  readonly spots: readonly (readonly [number, number])[];
  /** The most lights the busiest city carries; past it, each light stands for several threads. */
  readonly marks: number;
  /** Spacing of the land's dot lattice where the globe faces the viewer, in picture pixels. */
  readonly gap: number;
  /** A city light's side, in picture pixels: closer frames see bigger lights. */
  readonly light: number;
  /** Dots across the picture; `ART` unless the frame is scaled to draw it at another size. */
  readonly size?: number;
}

/** The frame for a picture drawn `size` dots across: every position and length scaled with it. */
function scaleFrame(frame: Frame, size: number): Frame {
  if (size === ART) return frame;
  const unit = size / ART;
  return {
    ...frame,
    key: `${frame.key}@${size}`,
    size,
    planet: { x: frame.planet.x * unit, y: frame.planet.y * unit, r: frame.planet.r * unit },
    spots: frame.spots.map(([x, y]) => [x * unit, y * unit] as const),
    gap: frame.gap * unit,
    light: frame.light * unit,
  };
}

const scalePoint = <P extends Point>(point: P, unit: number): P => ({
  ...point,
  x: point.x * unit,
  y: point.y * unit,
});

const WIDE: Frame = {
  key: "wide",
  planet: { x: 300, y: 330, r: 290 },
  sunAngle: -1.85,
  spots: [
    [150, 160],
    [226, 212],
    [80, 214],
    [228, 116],
  ],
  marks: 56,
  gap: 4.6,
  light: 2,
};

const CLOSE_ONE: Frame = {
  key: "close-one",
  planet: { x: 370, y: 440, r: 400 },
  sunAngle: -1.942,
  spots: [[156, 176]],
  marks: 64,
  gap: 6.4,
  light: 3,
};

const CLOSE_TWO: Frame = {
  ...CLOSE_ONE,
  key: "close-two",
  spots: [
    [128, 166],
    [218, 222],
  ],
  marks: 52,
};

const frameFor = (machines: number) =>
  machines <= 1 ? CLOSE_ONE : machines === 2 ? CLOSE_TWO : WIDE;

type Machine = WrappedStats["machines"][number];
type MachineLink = WrappedStats["machineLinks"][number];

interface City {
  readonly x: number;
  readonly y: number;
  readonly lights: number;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

interface Dot extends Point {
  /** 1 facing the viewer, 0 on the limb. */
  readonly z: number;
  readonly land: boolean;
}

interface ArcPoint extends Point {
  /** How far along the arc, from 0 at the sending city to 1 at the receiving one. */
  readonly t: number;
  /** How high above the surface this point flies, as a share of the planet's radius. */
  readonly height: number;
  /** The spot on the surface straight below. */
  readonly ground: Point;
}

interface Arc {
  readonly points: readonly ArcPoint[];
  readonly glints: number;
}

const pct = (fraction: number) => `${Math.max(0, Math.min(100, fraction * 100))}%`;
const threshold = (x: number, y: number) => BAYER[((y & 7) << 3) | (x & 7)]!;

const onSphere = ({ planet }: Frame, point: Point) => {
  const nx = (point.x - planet.x) / planet.r;
  const ny = (point.y - planet.y) / planet.r;
  return [nx, ny, Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny))] as const;
};

const latticeByFrame = new Map<string, readonly Dot[]>();

/**
 * The surface as orbital data globes draw it: an even sunflower lattice of dots over the whole
 * sphere, so spacing stays even from pole to pole, kept where the picture can see it. Dots on
 * land show; the lattice is also where cities light up.
 */
function lattice(frame: Frame): readonly Dot[] {
  const cached = latticeByFrame.get(frame.key);
  if (cached !== undefined) return cached;
  const { planet } = frame;
  const count = Math.round((4 * Math.PI * planet.r ** 2) / frame.gap ** 2);
  const turn = Math.sqrt(count * Math.PI);
  const dots: Dot[] = [];
  for (let index = 0; index < count; index += 1) {
    const polar = Math.acos(-1 + (2 * (index + 0.5)) / count);
    const nz = Math.sin(polar) * Math.sin(turn * polar);
    if (nz <= 0.02) continue;
    const nx = Math.sin(polar) * Math.cos(turn * polar);
    const ny = -Math.cos(polar);
    const x = planet.x + planet.r * nx;
    const y = planet.y + planet.r * ny;
    const size = frame.size ?? ART;
    if (x < 0 || y < 0 || x >= size || y >= size) continue;
    const lon = Math.atan2(nx, nz);
    const lat = Math.asin(ny);
    const landness =
      noise2(lon * 3.1 + 7.3, lat * 3.1 + 2.1) * 0.65 +
      noise2(lon * 7.7 + 1.9, lat * 7.7 + 9.4) * 0.35;
    dots.push({ x, y, z: nz, land: landness > 0.5 });
  }
  latticeByFrame.set(frame.key, dots);
  return dots;
}

/**
 * A city: the lattice dots nearest its centre switched on, one per light, core first, with a
 * little noise in the distance so it sprawls instead of filling a disc. Every light stays on the
 * lattice, so each one is distinct and countable.
 */
function cityLights(frame: Frame, city: City): Point[] {
  const seed = city.x * 0.173 + city.y * 0.071;
  return lattice(frame)
    .filter((dot) => Math.abs(dot.x - city.x) < 90 && Math.abs(dot.y - city.y) < 90)
    .map((dot) => ({
      dot,
      score:
        Math.hypot(dot.x - city.x, dot.y - city.y) *
        (0.62 + 0.72 * noise2(dot.x * 0.09 + seed, dot.y * 0.09 - seed)),
    }))
    .toSorted((a, b) => a.score - b.score)
    .slice(0, city.lights)
    .map(({ dot }) => ({ x: dot.x, y: dot.y }));
}

/**
 * A link as an arch over the planet: it follows the great circle between the cities and rises on
 * a sine, so it springs from the surface like an arch, and longer links fly higher.
 */
function arc(frame: Frame, from: City, to: City, lane = 0): ArcPoint[] {
  const { planet } = frame;
  const a = onSphere(frame, from);
  const b = onSphere(frame, to);
  const omega = Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
  // Rising straight up off the globe can point back the way the arc is heading on screen, so it
  // would climb backwards and hook. Cap the height so takeoff and landing always move forward.
  const span = Math.hypot(to.x - from.x, to.y - from.y);
  const ux = (to.x - from.x) / span;
  const uy = (to.y - from.y) / span;
  const backward = Math.max(0, -(a[0] * ux + a[1] * uy), b[0] * ux + b[1] * uy);
  const rise = Math.min(
    0.42 * Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
    backward > 0 ? (0.5 * span) / (Math.PI * planet.r * backward) : Infinity,
  );
  const steps = Math.max(2, Math.ceil(omega * planet.r * 4));
  return Array.from({ length: steps + 1 }, (_, index) => {
    const t = index / steps;
    const wa = Math.sin((1 - t) * omega) / Math.sin(omega);
    const wb = Math.sin(t * omega) / Math.sin(omega);
    const sx = wa * a[0] + wb * b[0];
    const sy = wa * a[1] + wb * b[1];
    const height = rise * Math.sin(Math.PI * t);
    // Opposite links between one pair take a lane each side, meeting at both cities.
    const side = lane * LANE_GAP * Math.sin(Math.PI * t);
    return {
      x: planet.x + planet.r * (1 + height) * sx - uy * side,
      y: planet.y + planet.r * (1 + height) * sy + ux * side,
      t,
      height,
      ground: { x: planet.x + planet.r * sx - uy * side, y: planet.y + planet.r * sy + ux * side },
    };
  });
}

/** A label's width in picture pixels, judged generously so it never runs into a link. */
const labelWidth = (text: string) => (26 + text.length * 7.6) / 2.4;

interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

const boxAt = (x: number, y: number, width: number): Box => ({
  x0: x - width / 2,
  y0: y - LABEL_HEIGHT / 2,
  x1: x + width / 2,
  y1: y + LABEL_HEIGHT / 2,
});

const hits = (box: Box, point: Point) =>
  point.x > box.x0 - LABEL_MARGIN &&
  point.x < box.x1 + LABEL_MARGIN &&
  point.y > box.y0 - LABEL_MARGIN &&
  point.y < box.y1 + LABEL_MARGIN;

const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/**
 * Puts each city's label beside its lights: below, above, right or left, whichever first stays in
 * the picture and clear of every link, every city's lights and the labels already placed.
 */
function placeLabels(
  cities: readonly City[],
  lights: readonly (readonly Point[])[],
  links: readonly (readonly Point[])[],
  texts: readonly string[],
): Point[] {
  const placed: Box[] = [];
  const obstacles = [...links.flat(), ...lights.flat()];
  return cities.map((city, index) => {
    // A city that only received work has no lights of its own; its label sits by the arc's end.
    const own = lights[index]!.length > 0 ? lights[index]! : [city];
    const xs = own.map((light) => light.x);
    const ys = own.map((light) => light.y);
    const width = labelWidth(texts[index]!);
    const gap = LABEL_HEIGHT / 2 + 4;
    const candidates = [
      { x: city.x, y: Math.max(...ys) + 2 + gap },
      { x: city.x, y: Math.min(...ys) - gap },
      { x: Math.max(...xs) + 6 + width / 2, y: city.y },
      { x: Math.min(...xs) - 6 - width / 2, y: city.y },
    ];
    const fits = (spot: Point) => {
      const box = boxAt(spot.x, spot.y, width);
      return (
        box.x0 >= 2 &&
        box.y0 >= 2 &&
        box.x1 <= ART - 2 &&
        box.y1 <= ART - 2 &&
        !obstacles.some((point) => hits(box, point)) &&
        !placed.some((other) => overlaps(box, other))
      );
    };
    const spot = candidates.find(fits) ?? candidates[0]!;
    placed.push(boxAt(spot.x, spot.y, width));
    return spot;
  });
}

/**
 * The night side of a planet from orbit, drawn like a data globe in dither: a rim-lit limb with
 * the sun breaking over it and aurora on the dark side, land as a lattice of dots that fades into
 * the limb, and the glow each city casts. The city lights and the arcs sit on top in their own
 * layers, so they can come on in turn.
 */
function planetArt(
  frame: Frame,
  cities: readonly City[],
  lightsOf: readonly (readonly Point[])[],
): DitherArt {
  const key = `places-planet:${frame.key}:${JSON.stringify(cities)}`;
  return {
    width: ART,
    height: ART,
    draw: (scale) => {
      const size = scaled(ART, scale);
      return ditherPixels(scaledKey(key, scale, size, size), size, size, (pixels) =>
        drawPlanet(pixels, size, frame, cities, lightsOf),
      );
    },
  };
}

/**
 * Lengths here are in design picture pixels and scale with the drawing (`unit` dots each); the
 * frame, cities and lights are scaled to the drawing first.
 */
function drawPlanet(
  pixels: Uint32Array,
  size: number,
  designFrame: Frame,
  designCities: readonly City[],
  designLights: readonly (readonly Point[])[],
) {
  const unit = size / ART;
  const frame = scaleFrame(designFrame, size);
  const cities = designCities.map((city) => scalePoint(city, unit));
  const lightsOf = designLights.map((lights) => lights.map((light) => scalePoint(light, unit)));
  const { planet, sunAngle } = frame;
  const sun = {
    x: planet.x + planet.r * Math.cos(sunAngle),
    y: planet.y + planet.r * Math.sin(sunAngle),
  };
  const zoom = (frame.gap / 4.6) ** 2;
  {
    const deep = packRgba(mix(SKY.bg, "#000000", 0.62));
    const rim = packRgba(mix(SKY.bg2, "#ffffff", 0.55));
    const rimGlow = packRgba(mix(SKY.bg2, SKY.bg, 0.15));
    const rimBright = packRgba(mix(SKY.bg2, "#ffffff", 0.3));
    const airInner = packRgba(mix(SKY.bg2, "#ffffff", 0.2));
    const airOuter = packRgba(mix(SKY.bg2, SKY.bg, 0.35));
    const aurora = packRgba(mix(SKY.accent, SKY.bg2, 0.55));
    const landDot = packRgba(mix(SKY.bg2, SKY.bg, 0.42));
    const glowLow = packRgba(mix("#6a2a0a", SKY.bg, 0.25));
    const glowMid = packRgba(mix("#a5470f", SKY.bg, 0.15));
    const groundLit = packRgba(mix(SKY.accent, SKY.bg, 0.5));
    const groundLitBright = packRgba(mix(SKY.accent, SKY.bg, 0.2));
    const beacon = packRgba(mix(SKY.accent, "#ffffff", 0.6));
    const flareWhite = packRgba("#ffffff");
    const flareMid = packRgba(mix(SKY.accent, "#ffffff", 0.55));
    const flareOuter = packRgba(mix(SKY.bg2, "#ffffff", 0.25));

    const at = (x: number, y: number) => {
      const px = Math.round(x);
      const py = Math.round(y);
      return px >= 0 && py >= 0 && px < size && py < size ? py * size + px : -1;
    };
    const put = (x: number, y: number, color: number) => {
      const index = at(x, y);
      if (index >= 0) pixels[index] = color;
    };
    // Sky light fades out before the picture's top and left edges, so its box never shows.
    const edgeFade = (x: number, y: number) => smooth(0, 22 * unit, x) * smooth(0, 14 * unit, y);

    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const dx = x + 0.5 - planet.x;
        const dy = y + 0.5 - planet.y;
        const d = Math.hypot(dx, dy);
        const angle = Math.atan2(dy, dx);
        const sunNear = Math.exp(-(((angle - sunAngle) / 0.42) ** 2));
        const t = threshold(x, y);
        let color = 0;
        if (d < planet.r) {
          const depth = (planet.r - d) / unit;
          const glow = depth < 16 ? (1 - (depth - 1.3) / 14.7) ** 1.8 * (0.28 + 0.72 * sunNear) : 0;
          if (depth < 1.3) color = rim;
          else if (glow > t) color = glow > 0.55 + t * 0.45 ? rimBright : rimGlow;
          else color = deep;
        } else {
          const h = (d - planet.r) / unit;
          const fade = edgeFade(x, y);
          const thick = 6 + 11 * sunNear;
          const air = h < thick ? (1 - h / thick) ** 1.5 * (0.6 + 0.4 * sunNear) * fade : 0;
          const curtainHeight = 12 + 18 * noise2(angle * 9 + 4.2, 0.5);
          const curtain =
            h > 2 && h < 2 + curtainHeight
              ? (1 - (h - 2) / curtainHeight) ** 1.4 *
                smooth(0.42, 0.78, noise2(angle * 24 + 1.3, 3.3)) *
                0.6 *
                (1 - sunNear) *
                fade
              : 0;
          if (air > t) color = air > 0.5 + t * 0.5 ? airInner : airOuter;
          else if (curtain > t) color = aurora;
        }
        if (color !== 0) pixels[y * size + x] = color;
      }
    }

    // Land dots thin out toward the limb, the way a thicker atmosphere would hide them.
    for (const dot of lattice(frame)) {
      if (!dot.land) continue;
      const x = Math.round(dot.x);
      const y = Math.round(dot.y);
      if (smooth(0.06, 0.5, dot.z) * 0.95 > threshold(x, y)) put(x, y, landDot);
    }

    // A machine that only received work has no lights of its own. Where its arcs land, the
    // lattice glows in the arcs' colour around one pale light, so the work visibly arrives.
    const beaconReach = 18 * Math.sqrt(zoom);
    for (const city of cities) {
      if (city.lights > 0) continue;
      for (const dot of lattice(frame)) {
        const distance = Math.hypot(dot.x - city.x, dot.y - city.y);
        if (distance >= beaconReach) continue;
        const x = Math.round(dot.x);
        const y = Math.round(dot.y);
        const value = 1 - distance / beaconReach;
        if (value <= threshold(x, y) * 0.7) continue;
        put(x, y, value > 0.55 ? groundLitBright : groundLit);
      }
      const pool = Math.floor(5 * unit);
      for (let oy = -pool; oy <= pool; oy += 1) {
        for (let ox = -pool; ox <= pool; ox += 1) {
          const x = Math.round(city.x) + ox;
          const y = Math.round(city.y) + oy;
          const value = 0.7 * (1 - Math.hypot(ox, oy) / unit / 5.5) ** 1.5;
          if (value > threshold(x, y)) put(x, y, groundLit);
        }
      }
      const light = Math.max(1, Math.round(frame.light));
      const half = Math.floor(light / 2);
      for (let oy = 0; oy < light; oy += 1) {
        for (let ox = 0; ox < light; ox += 1) {
          put(Math.round(city.x) - half + ox, Math.round(city.y) - half + oy, beacon);
        }
      }
    }

    // Light pollution: one smooth field over every light, cut into bands by the dither.
    cities.forEach((city, index) => {
      const lights = lightsOf[index]!;
      const reach = Math.round(56 * Math.sqrt(zoom));
      for (let y = Math.floor(city.y - reach); y <= city.y + reach; y += 1) {
        for (let x = Math.floor(city.x - reach); x <= city.x + reach; x += 1) {
          const pixel = at(x, y);
          if (pixel < 0) continue;
          let field = 0;
          for (const lit of lights) {
            const d2 = (lit.x - x) ** 2 + (lit.y - y) ** 2;
            if (d2 < 120 * zoom) field += Math.exp(-d2 / (11 * zoom));
          }
          const value = 0.62 * (1 - Math.exp(-field * 0.4));
          const t = threshold(x, y);
          if (value <= t) continue;
          pixels[pixel] = value > 0.42 + t * 0.2 ? glowMid : glowLow;
        }
      }
    });

    const tangentX = -Math.sin(sunAngle);
    const tangentY = Math.cos(sunAngle);
    const spokes = [
      [sunAngle, 70],
      [sunAngle - 0.7, 40],
      [sunAngle + 0.7, 40],
      [sunAngle - 2.3, 30],
      [sunAngle + Math.PI, 46],
    ] as const;
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const fx = (x + 0.5 - sun.x) / unit;
        const fy = (y + 0.5 - sun.y) / unit;
        const distance = Math.hypot(fx, fy);
        if (distance > 130) continue;
        const core = distance < 42 ? (1 - distance / 42) ** 1.6 : 0;
        const bloom = distance < 84 ? (1 - distance / 84) ** 2 * 0.45 : 0;
        const along = fx * tangentX + fy * tangentY;
        const across = -fx * tangentY + fy * tangentX;
        const streak =
          Math.abs(along) < 130
            ? Math.exp(-((across / 1.8) ** 2)) * (1 - Math.abs(along) / 130) ** 1.4 * 0.95
            : 0;
        let rays = 0;
        for (const [direction, reach] of spokes) {
          const c = Math.cos(direction);
          const s = Math.sin(direction);
          const out = fx * c + fy * s;
          if (out <= 0 || out >= reach) continue;
          const side = Math.abs(-fx * s + fy * c);
          rays = Math.max(
            rays,
            Math.exp(-((side / (1.4 + out * 0.04)) ** 2)) * (1 - out / reach) ** 1.2,
          );
        }
        const value = Math.max(core, bloom, streak, rays * 0.85) * smooth(0, 10 * unit, y);
        const t = threshold(x, y);
        if (value <= t) continue;
        pixels[y * size + x] =
          value > 0.72 ? flareWhite : value > 0.38 + t * 0.3 ? flareMid : flareOuter;
      }
    }
  }
}

interface ArcPixel {
  readonly index: number;
  readonly color: number;
  /** When it appears, from 0 as the first arc leaves to 1 as the last lands. */
  readonly at: number;
}

/** Each arc after the first leaves this share of an arc's flight behind the one before. */
const ARC_STAGGER = 0.35;

/**
 * Every pixel the arcs paint, with the moment it appears: each arc draws from the machine that
 * sent the work to the one that received it, lighting the lattice beneath as it passes.
 */
function arcPixels(
  designFrame: Frame,
  designArcs: readonly Arc[],
  designLights: readonly (readonly Point[])[],
  size: number,
) {
  const unit = size / ART;
  const frame = scaleFrame(designFrame, size);
  const arcs = designArcs.map((link) => ({
    ...link,
    points: link.points.map((point) => ({
      ...scalePoint(point, unit),
      ground: scalePoint(point.ground, unit),
    })),
  }));
  const lightsOf = designLights.map((lights) => lights.map((light) => scalePoint(light, unit)));
  const { planet } = frame;
  const zoom = (frame.gap / 4.6) ** 2;
  const groundLit = packRgba(mix(SKY.accent, SKY.bg, 0.5));
  const groundLitBright = packRgba(mix(SKY.accent, SKY.bg, 0.2));
  const arcCore = packRgba(mix(SKY.accent, "#ffffff", 0.35));
  const arcFaint = packRgba(mix(SKY.accent, SKY.bg, 0.3));
  const arcGlow = packRgba(mix(SKY.accent, SKY.bg, 0.55));
  const glint = packRgba("#ffffff");
  const span = 1 + ARC_STAGGER * Math.max(0, arcs.length - 1);
  const pixels = new Map<number, { color: number; at: number }>();
  const put = (x: number, y: number, color: number, t: number, order: number) => {
    const px = Math.round(x);
    const py = Math.round(y);
    if (px < 0 || py < 0 || px >= size || py >= size) return;
    const index = py * size + px;
    const at = (order * ARC_STAGGER + t) / span;
    const previous = pixels.get(index);
    pixels.set(index, { color, at: previous === undefined ? at : Math.min(previous.at, at) });
  };
  const nearCity = (x: number, y: number) =>
    lightsOf.some((lights) =>
      lights.some((light) => Math.hypot(light.x - x, light.y - y) < 7 * Math.sqrt(zoom)),
    );

  arcs.forEach(({ points }, order) => {
    // The arc lights the lattice beneath it: a tight bright pool where it runs low near a city,
    // spreading wide and faint under its apex, so its height reads without any extra lines.
    const sources = points.filter(
      (_, index) => index % 3 === 0 && index > 0 && index < points.length - 1,
    );
    for (const dot of lattice(frame)) {
      let lit = 0;
      let when = 0;
      for (const point of sources) {
        const above = point.height * planet.r;
        const spread = 2.4 * unit + above * 0.26;
        const d2 = (dot.x - point.ground.x) ** 2 + (dot.y - point.ground.y) ** 2;
        if (d2 > 9 * spread * spread) continue;
        const value = Math.exp(-d2 / (2 * spread * spread)) * ((2.4 * unit) / spread) ** 0.4;
        if (value > lit) {
          lit = value;
          when = point.t;
        }
      }
      const x = Math.round(dot.x);
      const y = Math.round(dot.y);
      const value = lit * 1.15 * smooth(0.04, 0.3, dot.z);
      if (value <= threshold(x, y) * 0.9 || nearCity(x, y)) continue;
      put(x, y, value > 0.5 ? groundLitBright : groundLit, when, order);
    }

    // The arc brightens toward the machine that received the work, so it reads in one
    // direction, and its glow widens as it rises, nearer the viewer.
    const peak = Math.max(...points.map((point) => point.height), 0.001);
    for (const point of points) {
      const ends = smooth(0, 0.16, point.t) * smooth(0, 0.16, 1 - point.t);
      const width = (1.8 + 1.6 * (point.height / peak)) * unit;
      const reach = Math.ceil(width) - 1;
      for (let oy = -reach; oy <= reach; oy += 1) {
        for (let ox = -reach; ox <= reach; ox += 1) {
          const x = Math.round(point.x + ox);
          const y = Math.round(point.y + oy);
          const reach = Math.hypot(ox, oy) / width;
          if (reach >= 1) continue;
          const value = (0.35 + 0.35 * point.t) * ends * (1 - reach) ** 1.4;
          if (value > threshold(x, y)) put(x, y, arcGlow, point.t, order);
        }
      }
    }
    for (const point of points) {
      const ends = smooth(0, 0.12, point.t) * smooth(0, 0.12, 1 - point.t);
      const x = Math.round(point.x);
      const y = Math.round(point.y);
      if (ends <= threshold(x, y) * 0.8) continue;
      put(x, y, point.t > 0.45 + threshold(x, y) * 0.25 ? arcCore : arcFaint, point.t, order);
    }
  });

  // One glint per few threads that moved, spaced along the middle of each arc.
  arcs.forEach(({ points, glints }, order) => {
    for (let k = 0; k < glints; k += 1) {
      const t = 0.22 + (0.56 * (k + 0.5)) / glints;
      const point = points[Math.round(t * (points.length - 1))]!;
      put(point.x, point.y, glint, t, order);
      put(point.x - 1, point.y, arcCore, t, order);
      put(point.x + 1, point.y, arcCore, t, order);
      put(point.x, point.y - 1, arcCore, t, order);
      put(point.x, point.y + 1, arcCore, t, order);
    }
  });

  return [...pixels]
    .map(([index, { color, at }]): ArcPixel => ({ index, color, at }))
    .toSorted((a, b) => a.at - b.at);
}

/** When the cities have finished switching on; matches `[data-wrapped-light]` in wrapped.css. */
const LIGHTS_DONE_MS = 150 + 1000 + 320;
/** How long one arc takes to fly from its sender to its receiver. */
const ARC_FLIGHT_MS = 800;

/**
 * The arcs, drawn once after the cities light: each pixel appears at its moment, then the layer
 * holds still. A re-render mid-flight keeps the original start, so the flight never restarts.
 */
function ArcLayer({
  frame,
  arcs,
  lightsOf,
}: {
  frame: Frame;
  arcs: readonly Arc[];
  lightsOf: readonly (readonly Point[])[];
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const started = useRef<{ key: string; at: number } | null>(null);
  // Drawn on the same dot grid as the planet beneath it, which shares its box.
  const { holder, scale, canvasStyle } = useDitherFit({ width: ART });
  const size = scale === null ? null : scaled(ART, scale);
  const pixels = size === null ? [] : arcPixels(frame, arcs, lightsOf, size);
  const flights = arcs.length;
  // The flight keeps its start through a redraw at another size.
  const key = `${frame.key}:${arcs.map(({ points }) => `${points[0]?.x},${points.at(-1)?.x}`).join(";")}`;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- paints a canvas on animation frames until the arcs land
  useLayoutEffect(() => {
    const node = canvas.current;
    const context = node?.getContext("2d");
    if (!node || !context || size === null || pixels.length === 0) return;
    const image = context.createImageData(size, size);
    const buffer = new Uint32Array(image.data.buffer);
    const durationMs = ARC_FLIGHT_MS * (1 + ARC_STAGGER * Math.max(0, flights - 1));
    if (started.current?.key !== key) {
      started.current = { key, at: performance.now() + LIGHTS_DONE_MS };
    }
    const start = started.current.at;
    let next = 0;
    const drawUntil = (progress: number) => {
      while (next < pixels.length && pixels[next]!.at <= progress) {
        buffer[pixels[next]!.index] = pixels[next]!.color;
        next += 1;
      }
      context.putImageData(image, 0, 0);
    };
    if (isOutgoing(node) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      drawUntil(Infinity);
      return;
    }
    let frame = 0;
    const step = (now: number) => {
      drawUntil((now - start) / durationMs);
      if (next < pixels.length) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [key, pixels, flights, size]);
  return (
    <span
      ref={holder}
      aria-hidden="true"
      data-wrapped-dither=""
      className="absolute inset-0 block overflow-hidden"
    >
      {size === null ? null : (
        <canvas
          ref={canvas}
          width={size}
          height={size}
          className="block"
          style={canvasStyle(size, size) ?? { width: "100%", height: "100%" }}
        />
      )}
    </span>
  );
}

/** City lights by rank from the core out: a white-hot centre, gold, then a dim amber fringe. */
const lightColor = (rank: number) =>
  rank < 0.18 ? "#fffaf0" : rank < 0.62 ? "#ffd27a" : "#d98a2b";

export function PlacesScene({ stats, labels: { number } }: SceneProps) {
  const machines: readonly Machine[] = stats.machines.slice(0, MAX_MACHINES);
  const frame = frameFor(machines.length);
  const phone = stats.phoneThreads;
  const busyMachines = stats.machines.filter(({ threads }) => threads > 0).length;
  const perMark = Math.max(1, Math.ceil((machines[0]?.threads ?? 1) / frame.marks));
  const cities = machines.map((machine, index): City => ({
    x: frame.spots[index]![0],
    y: frame.spots[index]![1],
    lights: Math.ceil(machine.threads / perMark),
  }));
  const lightsOf = cities.map((city) => cityLights(frame, city));
  const cityOf = new Map(machines.map((machine, index) => [machine.key, cities[index]!]));
  const links: readonly MachineLink[] = stats.machineLinks.filter(
    (link) => cityOf.has(link.from) && cityOf.has(link.to),
  );
  const drawn = links.slice(0, MAX_ARCS);
  const perGlint = Math.max(1, Math.ceil((drawn[0]?.threads ?? 1) / MAX_GLINTS));
  const arcs: Arc[] = drawn.map((link) => {
    const twoWay = drawn.some((other) => other.from === link.to && other.to === link.from);
    return {
      points: arc(frame, cityOf.get(link.from)!, cityOf.get(link.to)!, twoWay ? 1 : 0),
      glints: Math.ceil(link.threads / perGlint),
    };
  });
  const titleOf = new Map(machines.map((machine) => [machine.key, machine.title]));
  const labels = placeLabels(
    cities,
    lightsOf,
    arcs.map((link) => link.points),
    machines.map((machine) => `${machine.title} ${number.format(machine.threads)}`),
  );
  // Core lights stand for the year's first threads, so each city grows outward as the year goes.
  const placed = machines.flatMap((machine, index) => {
    const own = lightsOf[index]!;
    return own.map((point, rank) => ({
      key: `${machine.key}:${rank}`,
      x: Math.round(point.x - frame.light / 2),
      y: Math.round(point.y - frame.light / 2),
      color: lightColor(rank / Math.max(1, own.length - 1)),
      start: machine.starts[rank * perMark] ?? 1,
    }));
  });
  // Lights switch on across the span the user was active, so the first comes on at once even
  // when their year started late.
  const first = Math.min(...placed.map((light) => light.start));
  const span = Math.max(...placed.map((light) => light.start)) - first || 1;
  const lights = placed.map((light) => ({ ...light, at: (light.start - first) / span }));
  const at = (x: number, y: number) => ({ left: pct(x / ART), top: pct(y / ART) });

  return (
    <SceneFrame>
      <SceneHeader
        title={
          <T>
            <Line>Work from</Line>
            <Line i={1} className="text-(--w-accent)">
              anywhere.
            </Line>
          </T>
        }
        sub={
          busyMachines <= 1 ? (
            <T>One machine ran all your threads.</T>
          ) : links.length > 0 ? (
            <T>
              Your threads hopped across{" "}
              <Var>
                <Stat>{number.format(busyMachines)}</Stat>
              </Var>{" "}
              machines.
            </T>
          ) : (
            <T>
              Your threads ran on{" "}
              <Var>
                <Stat>{number.format(busyMachines)}</Stat>
              </Var>{" "}
              machines.
            </T>
          )
        }
      >
        {phone > 0 || links.length > 0 ? (
          <div className="mt-7 flex flex-col items-start gap-2">
            {phone > 0 ? (
              <Chip i={5} tone="accent" icon={<SmartphoneIcon />}>
                <T>
                  <Var>
                    <Stat>{number.format(phone)}</Stat>
                  </Var>{" "}
                  threads from your phone
                </T>
              </Chip>
            ) : null}
            {links.slice(0, MAX_LINK_CHIPS).map((link, index) => (
              <Chip
                key={`${link.from}\0${link.to}`}
                i={6 + index}
                trail={<Stat>{number.format(link.threads)}</Stat>}
              >
                {titleOf.get(link.from)}
                <ArrowRightIcon
                  aria-hidden="true"
                  className="mx-1.5 inline size-3.5 align-[-0.125em] opacity-60"
                />
                <span className="sr-only">
                  <T>sent threads to</T>{" "}
                </span>
                {titleOf.get(link.to)}
              </Chip>
            ))}
          </div>
        ) : null}
      </SceneHeader>
      {/* Holds the picture's place below the words when the slide stacks. There the picture
          is drawn larger than the card and centred on the cities, its empty sky cropped off. */}
      <div
        aria-hidden="true"
        className="aspect-square w-full max-w-[30rem] lg:aspect-auto lg:max-w-none"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 left-1/2 -z-10 aspect-square w-[125%] max-w-[40rem] -translate-x-[58%] lg:right-0 lg:left-auto lg:h-full lg:w-auto lg:max-w-none lg:translate-x-0"
      >
        <Dither
          src={planetArt(frame, cities, lightsOf)}
          data-wrapped-in=""
          className="absolute inset-0"
          style={vars({ "--i": 1 })}
        />
        <ArcLayer frame={frame} arcs={arcs} lightsOf={lightsOf} />
        {/* Each light switches on once, at its thread's place in the year. */}
        {lights.map((light) => (
          <span
            key={light.key}
            data-wrapped-light=""
            className="absolute"
            style={{
              ...at(light.x, light.y),
              width: pct(frame.light / ART),
              height: pct(frame.light / ART),
              backgroundColor: light.color,
              ...vars({ "--at": light.at.toFixed(3) }),
            }}
          />
        ))}
        {machines.map((machine, index) => (
          <span
            key={machine.key}
            data-wrapped-in=""
            className="absolute -translate-x-1/2 -translate-y-1/2"
            style={{ ...at(labels[index]!.x, labels[index]!.y), ...vars({ "--i": 6 + index }) }}
          >
            <StatPill name={machine.title} value={number.format(machine.threads)} />
          </span>
        ))}
      </div>
    </SceneFrame>
  );
}
