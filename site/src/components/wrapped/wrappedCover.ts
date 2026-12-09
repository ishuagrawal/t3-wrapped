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

const DISPLAY_FONT = "-apple-system, BlinkMacSystemFont, 'Inter Variable', system-ui, sans-serif";

const NIGHT = "#06041a";
const DEEP = "#140b3a";
const VIOLET = "#3a1aa6";
const BRIGHT = "#5a2bff";
const LAVENDER = "#8f80ff";
const PALE = "#d9d2ff";
const WHITE = "#ffffff";

/** The year is drawn this wide; the launch is drawn on this canvas, anchored bottom-right. */
const YEAR_SIZE = { width: 360, height: 200 };
const LAUNCH_SIZE = { width: 400, height: 300 };

interface Point {
  readonly x: number;
  readonly y: number;
}

function painter(pixels: Uint32Array, w: number, h: number, accent: string) {
  const bayer = (x: number, y: number) => BAYER[((y & 7) << 3) | (x & 7)]!;
  return {
    bayer,
    lime: packRgba(accent),
    limeDark: packRgba(mix(accent, NIGHT, 0.45)),
    limePale: packRgba(mix(accent, WHITE, 0.55)),
    night: packRgba(NIGHT),
    deep: packRgba(DEEP),
    violet: packRgba(VIOLET),
    bright: packRgba(BRIGHT),
    lavender: packRgba(LAVENDER),
    pale: packRgba(PALE),
    white: packRgba(WHITE),
    set(x: number, y: number, color: number) {
      if (x < 0 || y < 0 || x >= w || y >= h) return;
      pixels[(y | 0) * w + (x | 0)] = color;
    },
    /** One of `inks`, chosen by `value` with an ordered dither between neighbours. */
    ramp(inks: readonly number[], value: number, x: number, y: number) {
      const step = Math.floor(value * (inks.length - 1) + bayer(x + 3, y + 5));
      return inks[Math.max(0, Math.min(inks.length - 1, step))]!;
    },
  };
}

/** Three passes of a box blur, close to a gaussian, for the glow around the year. */
function blur(source: Float32Array, w: number, h: number, radius: number) {
  let from = Float32Array.from(source);
  let to = new Float32Array(source.length);
  const span = radius * 2 + 1;
  for (let pass = 0; pass < 3; pass += 1) {
    for (let y = 0; y < h; y += 1) {
      let sum = 0;
      for (let x = -radius; x < w + radius; x += 1) {
        if (x + radius < w) sum += from[y * w + x + radius]!;
        if (x - radius - 1 >= 0) sum -= from[y * w + x - radius - 1]!;
        if (x >= 0 && x < w) to[y * w + x] = sum / span;
      }
    }
    [from, to] = [to, from];
    for (let x = 0; x < w; x += 1) {
      let sum = 0;
      for (let y = -radius; y < h + radius; y += 1) {
        if (y + radius < h) sum += from[(y + radius) * w + x]!;
        if (y - radius - 1 >= 0) sum -= from[(y - radius - 1) * w + x]!;
        if (y >= 0 && y < h) to[y * w + x] = sum / span;
      }
    }
    [from, to] = [to, from];
  }
  return from;
}

/** The year in luminous lime numerals with a ringed planet for its 0, glowing into the sky around it. */
export const coverYear = (year: number, accent: string): DitherArt => ({
  ...YEAR_SIZE,
  draw: (scale) => {
    const w = scaled(YEAR_SIZE.width, scale);
    const h = scaled(YEAR_SIZE.height, scale);
    return ditherPixels(scaledKey(`cover-year:${year}:${accent}`, scale, w, h), w, h, (pixels) =>
      drawYear(pixels, w, h, year, accent),
    );
  },
});

function drawYear(pixels: Uint32Array, w: number, h: number, year: number, accent: string) {
  const unit = w / YEAR_SIZE.width;
  const ink = painter(pixels, w, h, accent);
  const mask = document.createElement("canvas");
  mask.width = w;
  mask.height = h;
  const context = mask.getContext("2d");
  if (!context) return;
  context.font = `800 100px ${DISPLAY_FONT}`;
  const digits = String(year).split("");
  const advance = digits.map((digit) => context.measureText(digit).width);
  const scale = (w * 0.86) / advance.reduce((sum, value) => sum + value, 0);
  context.font = `800 ${100 * scale}px ${DISPLAY_FONT}`;
  context.textBaseline = "middle";
  context.fillStyle = "#fff";
  const planets: Point[] = [];
  let cursor = w * 0.07;
  digits.forEach((digit, index) => {
    const width = advance[index]! * scale;
    if (digit === "0") planets.push({ x: cursor + width / 2, y: h / 2 });
    else context.fillText(digit, cursor, h / 2);
    cursor += width;
  });
  const alpha = context.getImageData(0, 0, w, h).data;
  const inside = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < w && y < h && alpha[(y * w + x) * 4 + 3]! > 127;
  let top = h;
  let bottom = 0;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (!inside(x, y)) continue;
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  const radius = ((bottom - top) / 2) * 1.04;
  // A soft dithered glow around the numerals, so they light the sky a little.
  const solid = new Float32Array(w * h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      solid[y * w + x] = inside(x, y) ? 1 : 0;
    }
  }
  const near = blur(solid, w, h, Math.round(3 * unit));
  const far = blur(solid, w, h, Math.round(9 * unit));
  const digitInks = [ink.limeDark, ink.lime, ink.limePale];
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (!solid[y * w + x]) {
        const glow = 0.55 * near[y * w + x]! + 0.75 * far[y * w + x]!;
        if (glow > 0.05 && glow * 0.7 > ink.bayer(x, y)) {
          ink.set(x, y, glow > 0.55 ? ink.limeDark : glow > 0.3 ? ink.lavender : ink.bright);
        }
      }
      if (inside(x, y)) {
        const t = (y - top) / Math.max(1, bottom - top);
        ink.set(x, y, ink.ramp(digitInks, 0.62 - 0.38 * t, x, y));
      }
    }
  }

  const planetInks = [ink.night, ink.deep, ink.violet, ink.bright, ink.lavender, ink.pale];
  for (const planet of planets) {
    const steps = Math.round(52 * unit);
    const ring = (front: boolean) => {
      for (let step = 0; step < steps; step += 1) {
        const angle = (step / steps) * Math.PI * 2;
        if (Math.sin(angle) > 0 !== front) continue;
        const ex = Math.cos(angle) * radius * 1.62;
        const ey = Math.sin(angle) * radius * 0.36;
        const x = Math.round(planet.x + ex * Math.cos(-0.32) - ey * Math.sin(-0.32));
        const y = Math.round(planet.y + ex * Math.sin(-0.32) + ey * Math.cos(-0.32));
        const color = front ? ink.lime : ink.limeDark;
        ink.set(x, y, color);
        ink.set(x + 1, y, color);
        ink.set(x, y + 1, color);
        ink.set(x + 1, y + 1, color);
      }
    };
    ring(false);
    for (let y = Math.floor(planet.y - radius - 2); y <= planet.y + radius + 2; y += 1) {
      for (let x = Math.floor(planet.x - radius - 2); x <= planet.x + radius + 2; x += 1) {
        const dx = (x + 0.5 - planet.x) / radius;
        const dy = (y + 0.5 - planet.y) / radius;
        const reach = dx * dx + dy * dy;
        if (reach > 1.1) continue;
        if (reach > 1) {
          ink.set(x, y, ink.night);
          continue;
        }
        const facing = -dx * 0.55 - dy * 0.6;
        if (reach > 0.9 && facing > 0.2) {
          ink.set(x, y, ink.lime);
          continue;
        }
        const light = Math.max(0, facing + Math.sqrt(1 - reach) * 0.58);
        const land = noise2(dx * 3.2 + 4, dy * 3.2) > 0.56 ? 0.16 : 0;
        ink.set(x, y, ink.ramp(planetInks, Math.min(1, light * 0.95 + land), x, y));
      }
    }
    ring(true);
  }
}

const WARM_WHITE = "#fff4d6";
const WARM = "#ffe2a0";
const EMBER = "#ffb38a";

/** A smooth gravity turn: straight up from `from`, bending one way until it runs level at `to`. */
function gravityTurn(from: Point, to: Point) {
  return (t: number): Point => {
    const m = 1 - t;
    return {
      x: m * m * from.x + 2 * m * t * from.x + t * t * to.x,
      y: m * m * from.y + 2 * m * t * to.y + t * t * to.y,
    };
  };
}

/** Stamps a trail along `path`; returns per-pixel strength (0 at the edge, 1 on the line) and how far along it is. */
function trail(w: number, h: number, path: (t: number) => Point, width: (t: number) => number) {
  const strength = new Float32Array(w * h);
  const along = new Float32Array(w * h);
  for (let step = 0; step <= 900; step += 1) {
    const t = step / 900;
    const { x: cx, y: cy } = path(t);
    const reach = width(t);
    for (let y = Math.floor(cy - reach); y <= cy + reach; y += 1) {
      for (let x = Math.floor(cx - reach); x <= cx + reach; x += 1) {
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const value = 1 - Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / reach;
        if (value > strength[y * w + x]!) {
          strength[y * w + x] = value;
          along[y * w + x] = t;
        }
      }
    }
  }
  return { strength, along };
}

/** The engine, the brightest point in the scene: white, with a warm fringe. */
function engine(
  ink: ReturnType<typeof painter>,
  head: Point,
  warmWhite: number,
  warm: number,
  unit: number,
) {
  const reach = 8 * unit;
  for (let y = Math.floor(head.y - reach); y <= head.y + reach; y += 1) {
    for (let x = Math.floor(head.x - reach); x <= head.x + reach; x += 1) {
      const r = Math.hypot(x + 0.5 - head.x, y + 0.5 - head.y) / unit;
      if (r < 1.6) ink.set(x, y, ink.white);
      else if (r < 3) ink.set(x, y, warmWhite);
      else if (r < 8 && (1 - r / 8) * 0.9 > ink.bayer(x, y)) ink.set(x, y, warm);
    }
  }
}

/**
 * The home world's curved horizon with its cloud bands, a launch complex on top, and a long-exposure
 * trail that climbs straight up behind the year before bending away to the top-right corner.
 * Anchored to the stage's bottom-right corner; the year's middle lands near x = 0.55, y = 0.45 here.
 */
export const coverLaunch = (accent: string): DitherArt => ({
  ...LAUNCH_SIZE,
  draw: (scale) => {
    const w = scaled(LAUNCH_SIZE.width, scale);
    const h = scaled(LAUNCH_SIZE.height, scale);
    return ditherPixels(scaledKey(`cover-launch:${accent}`, scale, w, h), w, h, (pixels) =>
      drawLaunch(pixels, w, h, accent),
    );
  },
});

/**
 * Lengths below are in design pixels and scale with the drawing (`unit` dots each); the launch
 * complex is rebuilt on the dot grid in whole dots, so its one-dot lines stay one dot.
 */
function drawLaunch(pixels: Uint32Array, w: number, h: number, accent: string) {
  const unit = w / LAUNCH_SIZE.width;
  const dots = (length: number) => Math.max(1, Math.round(length * unit));
  const ink = painter(pixels, w, h, accent);
  const { bayer, set } = ink;
  const warmWhite = packRgba(WARM_WHITE);
  const warm = packRgba(WARM);
  const ember = packRgba(EMBER);
  // The world runs off the right and bottom edges; toward the left and top it dissolves into the sky.
  const fade = (x: number, y: number) => smooth(0, w * 0.32, x) * smooth(0, h * 0.2, y);
  const world = { x: w * 0.74, y: h * 2.35, r: h * 1.6 };
  const ground = (x: number) => world.y - Math.sqrt(Math.max(0, world.r ** 2 - (x - world.x) ** 2));

  const surface = [ink.deep, ink.violet, ink.bright, ink.lavender];
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const depth = (world.r - Math.hypot(x - world.x, y - world.y)) / unit;
      if (depth < -7 || fade(x, y) <= bayer(x, y)) continue;
      if (depth < 0) {
        if ((1 + depth / 7) ** 2 * 0.8 > bayer(x, y)) set(x, y, ink.lavender);
      } else if (depth < 1.5) set(x, y, ink.pale);
      else if (depth < 3.5) set(x, y, bayer(x, y) < 0.5 ? ink.pale : ink.lavender);
      else {
        const dx = x / unit;
        const clouds =
          noise2(dx / 24, (y - ground(x)) / unit / 6 + dx / 70) * 0.7 +
          noise2(dx / 7, y / unit / 3) * 0.3;
        const value = 0.06 + 0.55 * smooth(0.45, 0.8, clouds) + 0.35 * Math.exp(-depth / 18);
        set(x, y, ink.ramp(surface, value, x, y));
      }
    }
  }

  const pad: Point = { x: w * 0.63, y: ground(w * 0.63) - 2 * unit };
  // Exhaust rolling out along the ground both ways as separate billows, behind the complex,
  // lit from above and warm underneath where the flame meets it. Shapes come from the design
  // size, so every drawing billows the same way.
  const designW = LAUNCH_SIZE.width;
  const puffs = Array.from({ length: 40 }, (_, i) => {
    const side = i % 3 === 0 ? -1 : 1;
    const k = noise2(i * 7.3, 1.1) ** 1.3;
    const x = pad.x + side * (3 + k * designW * (side > 0 ? 0.38 : 0.2)) * unit;
    const designR = (5 + 13 * (1 - k) ** 1.5) * (0.7 + noise2(i, 2) * 0.6);
    const r = designR * unit;
    return {
      x,
      y: ground(x) - r * (0.15 + noise2(i * 1.7, 4) * 0.75),
      r,
      seed: { x: x / unit, r: designR },
    };
  }).sort((p, q) => p.y - p.r * 0.5 - (q.y - q.r * 0.5));
  const smokeInks = [ink.deep, ink.violet, ink.bright, ink.lavender, ink.pale];
  for (const puff of puffs) {
    for (let y = Math.floor(puff.y - puff.r); y <= puff.y + puff.r; y += 1) {
      for (let x = Math.floor(puff.x - puff.r); x <= puff.x + puff.r; x += 1) {
        const dx = (x + 0.5 - puff.x) / puff.r;
        const dy = (y + 0.5 - puff.y) / puff.r;
        const lumpy =
          1 + 0.14 * (noise2(Math.atan2(dy, dx) * 2.2 + puff.seed.x, puff.seed.r) - 0.5);
        const reach = (dx * dx + dy * dy) / (lumpy * lumpy);
        if (reach > 1 || fade(x, y) <= bayer(x, y)) continue;
        const dz = Math.sqrt(1 - reach);
        const light = Math.max(0, -0.35 * dx - 0.8 * dy + 0.5 * dz);
        const under = Math.max(0, dy) * Math.exp(-Math.abs(x - pad.x) / unit / 22);
        if (under > 0.35 && under > bayer(x, y)) set(x, y, under > 0.6 ? warm : ember);
        else set(x, y, ink.ramp(smokeInks, 0.15 + light * 0.8, x, y));
      }
    }
  }

  // The launch complex, in whole dots: low buildings with lit windows, the lattice tower and its arm.
  const half = dots(5);
  const towerX = Math.round(pad.x - dots(11));
  const towerTop = Math.round(ground(towerX) - h * 0.14);
  const windowEvery = dots(4);
  for (let x = Math.round(w * 0.47); x < towerX - dots(6); x += 1) {
    const roof = Math.floor(ground(x) - dots(x < w * 0.52 ? 6 : x < w * 0.56 ? 10 : 7));
    for (let y = roof; y < ground(x) + dots(2); y += 1) {
      const lit =
        x % windowEvery === 1 &&
        (y - roof) % windowEvery === Math.min(2, windowEvery - 1) &&
        noise2(x, y) > 0.35;
      set(x, y, y === roof ? ink.lavender : lit ? warm : ink.night);
    }
  }
  for (let y = towerTop; y < ground(towerX) + 1; y += 1) {
    const row = y - towerTop;
    for (let dx = -half; dx <= half; dx += 1) {
      const edge = Math.abs(dx) === half;
      const brace = Math.abs(dx) === Math.abs((row % (half * 2)) - half);
      set(
        towerX + dx,
        y,
        dx === half ? warm : dx === -half ? ink.pale : edge || brace ? ink.lavender : ink.night,
      );
    }
  }
  const mast = dots(10);
  for (let y = towerTop - mast; y < towerTop; y += 1) set(towerX, y, ink.pale);
  set(towerX, towerTop - mast - 1, warmWhite);
  const arm = towerTop + dots(6);
  for (let x = towerX + half; x < pad.x - dots(2); x += 1) {
    set(x, arm, ink.lavender);
    set(x, arm + 1, ink.night);
  }

  // The trail: straight up from the pad, then a smooth turn toward the top-right corner.
  const head: Point = { x: w * 0.95, y: h * 0.07 };
  const path = gravityTurn(pad, head);
  const { strength, along } = trail(w, h, path, (t) => (1.6 + 6 * (1 - t) ** 2) * unit);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const value = strength[y * w + x]!;
      if (value <= 0) continue;
      const t = along[y * w + x]!;
      if (t < 0.12) {
        if (value > 0.6) set(x, y, warmWhite);
        else if (value > 0.35) set(x, y, warm);
        else if (value * 1.6 > bayer(x, y)) set(x, y, ink.pale);
      } else if (value > 0.62) set(x, y, ink.white);
      else if (value > 0.42) set(x, y, bayer(x, y) < 0.5 ? ink.white : ink.pale);
      else if (value * 1.4 > bayer(x, y)) set(x, y, ink.lavender);
    }
  }

  for (let y = Math.floor(pad.y - 6 * unit); y <= pad.y + 3 * unit; y += 1) {
    for (let x = Math.floor(pad.x - 8 * unit); x <= pad.x + 8 * unit; x += 1) {
      const r = Math.hypot(x + 0.5 - pad.x, (y + 0.5 - pad.y) * 1.8) / unit;
      if (r < 2.5) set(x, y, ink.white);
      else if (r < 5) set(x, y, warmWhite);
      else if (r < 8 && 1 - r / 8 > bayer(x, y)) set(x, y, warm);
    }
  }

  // The rocket at the head of the trail, pointed along it, its engine the brightest point.
  const tip = path(0.985);
  const length = Math.hypot(head.x - tip.x, head.y - tip.y);
  const ux = (head.x - tip.x) / length;
  const uy = (head.y - tip.y) / length;
  engine(ink, { x: head.x - ux * 7 * unit, y: head.y - uy * 7 * unit }, warmWhite, warm, unit);
  for (let y = Math.floor(head.y - 16 * unit); y <= head.y + 16 * unit; y += 1) {
    for (let x = Math.floor(head.x - 16 * unit); x <= head.x + 16 * unit; x += 1) {
      const u = ((x + 0.5 - head.x) * ux + (y + 0.5 - head.y) * uy) / unit;
      const v = (-(x + 0.5 - head.x) * uy + (y + 0.5 - head.y) * ux) / unit;
      if (u < -6 || u > 10) continue;
      const body = u > 3 ? 2.8 * (1 - (u - 3) / 7) : 2.8;
      const fin = u < -2 ? 2.8 + (-2 - u) * 0.6 : 0;
      if (Math.abs(v) <= body)
        set(x, y, Math.hypot(u - 2, v) < 1.1 ? ink.violet : v < 0 ? ink.white : ink.pale);
      else if (fin && Math.abs(v) <= fin) set(x, y, ink.violet);
    }
  }
}
