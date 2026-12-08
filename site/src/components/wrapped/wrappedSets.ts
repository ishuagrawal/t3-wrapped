import { BAYER, smooth } from "./wrappedDither";

/**
 * Where a chapter is staged, drawn as part of the nebula: dark worlds, rings and rocks whose
 * edges catch the cloud's light, plus dust lanes and pillars carved out of the cloud itself.
 * Positions are across and down the stage; sizes are in stage heights.
 */
type Surface = "gas" | "rock" | "ocean" | "ice";

export type Setting =
  | {
      readonly kind: "world";
      readonly at: readonly [u: number, v: number, r: number];
      readonly surface: Surface;
      readonly ring: number;
      /** The light is behind it: the whole rim glows, not just the side facing up. */
      readonly backlit: boolean;
    }
  | {
      readonly kind: "belt";
      readonly near: readonly [u: number, v: number, r: number];
      readonly far: readonly [u: number, v: number, r: number];
      readonly seed: number;
    };

/** Dark dust inside the cloud: a ragged lane across it, or columns rising from the bottom. */
export type Dust =
  | {
      readonly kind: "lane";
      readonly from: readonly [u: number, v: number];
      readonly to: readonly [u: number, v: number];
      readonly width: number;
    }
  | {
      readonly kind: "pillars";
      /** Each column: where it stands across the stage, its width, and where its top reaches. */
      readonly columns: readonly (readonly [u: number, width: number, top: number])[];
    };

export const world = (
  u: number,
  v: number,
  r: number,
  surface: Surface,
  { ring = 0, backlit = false }: { readonly ring?: number; readonly backlit?: boolean } = {},
): Setting => ({ kind: "world", at: [u, v, r], surface, ring, backlit });

export const belt = (
  near: readonly [number, number, number],
  far: readonly [number, number, number],
  seed: number,
): Setting => ({ kind: "belt", near, far, seed });

export const lane = (
  from: readonly [number, number],
  to: readonly [number, number],
  width: number,
): Dust => ({ kind: "lane", from, to, width });

export const pillars = (...columns: readonly (readonly [number, number, number])[]): Dust => ({
  kind: "pillars",
  columns,
});

/** Pre-packed 32-bit chapter nebula inks, darkest first. */
export interface PackedInks {
  readonly deep: number;
  readonly dusk: number;
  readonly veil: number;
  readonly glow: number;
  readonly core: number;
}

function grain(x: number, y: number, z: number) {
  let h =
    Math.imul(x | 0, 0x8da6b343) ^ Math.imul(y | 0, 0xd8163841) ^ Math.imul(z | 0, 0xcb1ab31f);
  h = Math.imul(h ^ (h >>> 13), 0x5bd1e995);
  h ^= h >>> 15;
  return (h >>> 0) * 2.3283064365386963e-10;
}

function noise3(x: number, y: number, z: number) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const fx = x - xi;
  const fy = y - yi;
  const fz = z - zi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const w = fz * fz * (3 - 2 * fz);
  const c000 = grain(xi, yi, zi);
  const c100 = grain(xi + 1, yi, zi);
  const c010 = grain(xi, yi + 1, zi);
  const c110 = grain(xi + 1, yi + 1, zi);
  const c001 = grain(xi, yi, zi + 1);
  const c101 = grain(xi + 1, yi, zi + 1);
  const c011 = grain(xi, yi + 1, zi + 1);
  const c111 = grain(xi + 1, yi + 1, zi + 1);
  const x00 = c000 + (c100 - c000) * u;
  const x10 = c010 + (c110 - c010) * u;
  const x01 = c001 + (c101 - c001) * u;
  const x11 = c011 + (c111 - c011) * u;
  const y0 = x00 + (x10 - x00) * v;
  const y1 = x01 + (x11 - x01) * v;
  return y0 + (y1 - y0) * w;
}

function fbm3(x: number, y: number, z: number, octaves = 4) {
  let sum = 0;
  let amplitude = 0.5;
  let frequency = 1;
  let total = 0;
  for (let octave = 0; octave < octaves; octave += 1) {
    sum += amplitude * noise3(x * frequency, y * frequency, z * frequency);
    total += amplitude;
    amplitude *= 0.5;
    frequency *= 2.03;
  }
  return sum / total;
}

function craters(px: number, py: number, pz: number) {
  const cx = Math.floor(px);
  const cy = Math.floor(py);
  const cz = Math.floor(pz);
  let out = 1;
  for (let k = -1; k <= 1; k += 1) {
    const gz = cz + k;
    for (let j = -1; j <= 1; j += 1) {
      const gy = cy + j;
      for (let i = -1; i <= 1; i += 1) {
        const gx = cx + i;
        if (grain(gx, gy, gz + 7) < 0.55) continue;
        const dx = px - gx - grain(gx + 3, gy, gz);
        const dy = py - gy - grain(gx, gy + 5, gz);
        const dz = pz - gz - grain(gx, gy, gz + 9);
        const rad = 0.18 + 0.3 * grain(gx + 1, gy + 2, gz + 3);
        const d2 = (dx * dx + dy * dy + dz * dz) / (rad * rad);
        if (d2 >= 1.3225) continue;
        if (d2 < 0.7225) out = Math.min(out, 0.45);
        else out = Math.max(out, 1.4);
      }
    }
  }
  return out;
}

/** The nebula's light comes from up and to the left. */
const LIGHT_LEN = Math.hypot(-0.55, -0.6, 0.35);
const LIGHT_X = -0.55 / LIGHT_LEN;
const LIGHT_Y = -0.6 / LIGHT_LEN;

export type Place = {
  readonly x: (u: number) => number;
  readonly y: (v: number) => number;
  readonly size: (r: number) => number;
};

type Quiet = (x: number, y: number) => number;

function sampleGrid(
  grid: Float32Array,
  gCols: number,
  ox: number,
  oy: number,
  stepShift: number,
  stepInv: number,
  x: number,
  y: number,
) {
  const lx = x - ox;
  const ly = y - oy;
  const gx = lx >> stepShift;
  const gy = ly >> stepShift;
  const tx = (lx - (gx << stepShift)) * stepInv;
  const ty = (ly - (gy << stepShift)) * stepInv;
  const r0 = gy * gCols + gx;
  const r1 = r0 + gCols;
  const top = grid[r0]! + (grid[r0 + 1]! - grid[r0]!) * tx;
  const bottom = grid[r1]! + (grid[r1 + 1]! - grid[r1]!) * tx;
  return top + (bottom - top) * ty;
}

function paintWorld(
  pixels: Uint32Array,
  w: number,
  h: number,
  set: Extract<Setting, { kind: "world" }>,
  inks: PackedInks,
  place: Place,
  quiet: Quiet,
) {
  const [su, sv, sr] = set.at;
  const cx = place.x(su);
  const cy = place.y(sv);
  const r = place.size(sr);
  const invR = 1 / r;
  const rim = Math.max(2.5, Math.min(7, r * 0.012));
  const rimLimit = rim * 4;
  const haloReach = Math.max(10, r * 0.12);
  const haloLimit = haloReach * 3;
  const seed = su * 13 + sv * 7;
  const scale = Math.min(9, 2.4 * Math.max(1, sr));
  const reach = r * Math.max(1.35, set.ring * 1.02) + 4;

  const bx0 = Math.max(0, Math.floor(cx - reach));
  const by0 = Math.max(0, Math.floor(cy - reach));
  const bx1 = Math.min(w, Math.ceil(cx + reach));
  const by1 = Math.min(h, Math.ceil(cy + reach));
  if (bx0 >= bx1 || by0 >= by1) return;

  // Precompute smooth interior surface noise on a coarse grid inside the visible disc only.
  const discX0 = Math.max(bx0, Math.floor(cx - r - 2));
  const discY0 = Math.max(by0, Math.floor(cy - r - 2));
  const discX1 = Math.min(bx1, Math.ceil(cx + r + 2));
  const discY1 = Math.min(by1, Math.ceil(cy + r + 2));
  const surfShift = set.surface === "rock" ? 1 : 2;
  const surfStep = 1 << surfShift;
  const surfInv = 1 / surfStep;
  const hasDisc = discX0 < discX1 && discY0 < discY1;
  const surfCols = hasDisc ? Math.ceil((discX1 - discX0) / surfStep) + 2 : 0;
  const surfRows = hasDisc ? Math.ceil((discY1 - discY0) / surfStep) + 2 : 0;
  const surfGrid = hasDisc ? new Float32Array(surfCols * surfRows) : null;

  if (surfGrid) {
    const discPadR2 = (r + surfStep * 1.6) ** 2;
    for (let gy = 0; gy < surfRows; gy += 1) {
      const py = discY0 + gy * surfStep;
      const dy = py - cy;
      const dy2 = dy * dy;
      const rowOff = gy * surfCols;
      for (let gx = 0; gx < surfCols; gx += 1) {
        const px = discX0 + gx * surfStep;
        const dx = px - cx;
        const d2 = dx * dx + dy2;
        if (d2 > discPadR2) {
          surfGrid[rowOff + gx] = 0.5;
          continue;
        }
        const nx = dx * invR;
        const ny = dy * invR;
        const dist2 = nx * nx + ny * ny;
        const nz = dist2 >= 1 ? 0 : Math.sqrt(1 - dist2);
        const sx = nx * scale + seed;
        const sy = ny * scale;
        const sz = nz * scale;
        let value = 0.5;
        switch (set.surface) {
          case "gas":
            value = fbm3(sx, sy, sz, 3);
            break;
          case "rock":
            value =
              0.45 * craters(sx * 2.4, sy * 2.4, sz * 2.4) * (0.7 + 0.6 * fbm3(sx, sy, sz, 3));
            break;
          case "ocean":
            value = fbm3(sx * 1.3 + 9, sy * 2.6, sz * 1.3, 4);
            break;
          case "ice":
            value = fbm3(sx * 0.9, sy * 0.9, sz * 0.9, 4);
            break;
        }
        surfGrid[rowOff + gx] = value;
      }
    }
  }

  // Precompute outer halo billowing noise on a 4px grid strictly around the planet's outer rim.
  const haloX0 = Math.max(bx0, Math.floor(cx - r - haloLimit - 2));
  const haloY0 = Math.max(by0, Math.floor(cy - r - haloLimit - 2));
  const haloX1 = Math.min(bx1, Math.ceil(cx + r + haloLimit + 2));
  const haloY1 = Math.min(by1, Math.ceil(cy + r + haloLimit + 2));
  const hasHalo = haloX0 < haloX1 && haloY0 < haloY1;
  const haloCols = hasHalo ? Math.ceil((haloX1 - haloX0) / 4) + 2 : 0;
  const haloRows = hasHalo ? Math.ceil((haloY1 - haloY0) / 4) + 2 : 0;
  const haloGrid = hasHalo ? new Float32Array(haloCols * haloRows) : null;
  if (haloGrid) {
    const minHaloR2 = Math.max(0, r - 6) ** 2;
    const maxHaloR2 = (r + haloLimit + 6) ** 2;
    for (let gy = 0; gy < haloRows; gy += 1) {
      const py = haloY0 + gy * 4;
      const dy = py - cy;
      const dy2 = dy * dy;
      const rowOff = gy * haloCols;
      for (let gx = 0; gx < haloCols; gx += 1) {
        const px = haloX0 + gx * 4;
        const dx = px - cx;
        const d2 = dx * dx + dy2;
        if (d2 < minHaloR2 || d2 > maxHaloR2) {
          haloGrid[rowOff + gx] = 0.85;
          continue;
        }
        haloGrid[rowOff + gx] = 0.55 + 0.6 * fbm3(px * 0.04 + seed, py * 0.04, 1, 3);
      }
    }
  }

  const hasRing = set.ring > 0;
  const ringA = r * set.ring;
  const ringB = ringA * 0.24;
  const invRingA = hasRing ? 1 / ringA : 0;
  const invRingB = hasRing ? 1 / ringB : 0;
  const ringInner = hasRing ? 1.3 / set.ring : 0;
  const invRingSpan = hasRing ? 1 / (1 - ringInner) : 0;
  const ringCos = Math.cos(-0.28);
  const ringSin = Math.sin(-0.28);

  const r2 = r * r;
  const innerRimR = Math.max(0, r - rimLimit);
  const innerRimR2 = innerRimR * innerRimR;
  const maxOuterR2 = (r + haloLimit) ** 2;
  const gasFreq = 9 * Math.max(1, sr);
  const invRim = 1 / rim;
  const invHaloHalf = 1 / (haloReach * 0.5);

  const evalRing = (dx: number, dy: number, front: boolean, q: number): number => {
    const along = dx * ringCos + dy * ringSin;
    const across = -dx * ringSin + dy * ringCos;
    if (across >= 0 !== front) return -1;
    const sa = along * invRingA;
    const sb = across * invRingB;
    const spread2 = sa * sa + sb * sb;
    if (spread2 > 1 || spread2 < ringInner * ringInner) return -1;
    const spread = Math.sqrt(spread2);
    const t = (spread - ringInner) * invRingSpan;
    if (t > 0.6 && t < 0.67) return -1;
    const bands = 0.5 + 0.5 * Math.sin(t * 34) * Math.sin(t * 6 + 1);
    return (bands > 0.05 ? bands : 0.05) * (0.4 + 0.6 * smooth(ringA, -ringA * 0.4, along)) * q;
  };

  for (let y = by0; y < by1; y += 1) {
    const dy = y - cy;
    const dy2 = dy * dy;
    const bRow = (y & 7) << 3;
    const pRow = y * w;
    for (let x = bx0; x < bx1; x += 1) {
      const dx = x - cx;
      const d2 = dx * dx + dy2;
      if (!hasRing && d2 > maxOuterR2) continue;

      const th = BAYER[bRow | (x & 7)]!;
      const pIdx = pRow + x;

      // 1. Front ring
      if (hasRing) {
        const rv = evalRing(dx, dy, true, quiet(x, y));
        if (rv >= 0) {
          if (rv > 0.45 && grain(x, y, 21) > 0.9) {
            pixels[pIdx] = inks.core;
            continue;
          }
          if (rv * 1.4 > th) {
            pixels[pIdx] = inks.veil;
            continue;
          }
        }
      }

      if (d2 <= r2) {
        // 2. Limb edge light (only within rimLimit of the planet's edge)
        if (d2 >= innerRimR2) {
          const dist = Math.sqrt(d2);
          const inside = r - dist;
          const toward = dist > 0 ? (dx * LIGHT_X + dy * LIGHT_Y) / dist : 0;
          const face = set.backlit
            ? 0.6 + 0.4 * (toward > 0 ? toward : 0)
            : 0.15 + 0.85 * smooth(-0.3, 0.7, toward);
          const lv = Math.exp(-inside * invRim) * face * quiet(x, y);
          if (lv > 0.55 && (lv - 0.55) * 2.4 > th) {
            pixels[pIdx] = inks.core;
            continue;
          }
          if (lv > th) {
            pixels[pIdx] = inks.glow;
            continue;
          }
        }
        // 3. Planet silhouette texture
        const nx = dx * invR;
        const ny = dy * invR;
        const nz = Math.sqrt(1 - d2 * invR * invR);
        let surface = 0.5;
        if (surfGrid) {
          const sample = sampleGrid(surfGrid, surfCols, discX0, discY0, surfShift, surfInv, x, y);
          switch (set.surface) {
            case "gas":
              surface = 0.5 + 0.5 * Math.sin((ny * 0.92 + nx * 0.38) * gasFreq + sample * 5);
              break;
            case "rock":
              surface = sample;
              break;
            case "ocean":
              surface = sample > 0.58 ? 0.9 : 0.3;
              break;
            case "ice":
              surface = Math.abs(sample - 0.5) < 0.025 ? 0 : 0.55;
              break;
          }
        }
        const lit = smooth(-0.1, 0.9, nx * LIGHT_X + ny * LIGHT_Y + nz * 0.5);
        const tv = 0.1 + 0.5 * surface * lit;
        pixels[pIdx] = tv > th ? inks.dusk : inks.deep;
        continue;
      }

      // 4. Outer halo
      if (d2 < maxOuterR2 && haloGrid) {
        const dist = Math.sqrt(d2);
        const out = dist - r;
        const toward = (dx * LIGHT_X + dy * LIGHT_Y) / dist;
        const face = set.backlit
          ? 0.6 + 0.4 * (toward > 0 ? toward : 0)
          : 0.15 + 0.85 * smooth(-0.3, 0.7, toward);
        const billow = sampleGrid(haloGrid, haloCols, haloX0, haloY0, 2, 0.25, x, y);
        const hv = Math.exp(-out * invHaloHalf) * face * billow * 1.15 * quiet(x, y);
        if (hv > 0.55 && (hv - 0.55) * 2.4 > th) {
          pixels[pIdx] = inks.core;
          continue;
        }
        if (hv > th) {
          pixels[pIdx] = inks.glow;
          continue;
        }
      }

      // 5. Back ring
      if (hasRing) {
        const rv = evalRing(dx, dy, false, quiet(x, y));
        if (rv >= 0) {
          if (rv > 0.45 && grain(x, y, 21) > 0.9) {
            pixels[pIdx] = inks.core;
            continue;
          }
          if (rv * 1.4 > th) {
            pixels[pIdx] = inks.veil;
          }
        }
      }
    }
  }
}

/** Dark rocks strung from a big one near an edge to specks far off, each with a lit rim. */
function paintBelt(
  pixels: Uint32Array,
  w: number,
  h: number,
  set: Extract<Setting, { kind: "belt" }>,
  inks: PackedInks,
  place: Place,
  quiet: Quiet,
) {
  const count = 22;
  const stones = Array.from({ length: count }, (_, index) => {
    const t = index / (count - 1);
    const pick = (salt: number) => grain(index, set.seed, salt);
    const u = set.near[0] + (set.far[0] - set.near[0]) * t;
    const v = set.near[1] + (set.far[1] - set.near[1]) * t;
    const size =
      place.size(set.near[2] * (1 - t) ** 2.2 + set.far[2] * t) * (0.4 + 0.7 * pick(1) ** 2);
    const spread = place.size(set.near[2] * (1 - t) + set.far[2] * t) * 3.4;
    return {
      x: place.x(u) + (pick(2) - 0.5) * spread,
      y: place.y(v) + (pick(3) - 0.5) * spread * 0.7,
      size: Math.max(1.5, size),
      seed: index * 3.1 + set.seed,
    };
  });

  // Paint back-to-front so earlier stones cleanly occlude later ones without checking all 22 per pixel.
  for (let index = stones.length - 1; index >= 0; index -= 1) {
    const stone = stones[index]!;
    const maxR = stone.size * 1.4;
    const sx0 = Math.max(0, Math.floor(stone.x - maxR));
    const sy0 = Math.max(0, Math.floor(stone.y - maxR));
    const sx1 = Math.min(w, Math.ceil(stone.x + maxR));
    const sy1 = Math.min(h, Math.ceil(stone.y + maxR));
    for (let y = sy0; y < sy1; y += 1) {
      const dy = y - stone.y;
      const bRow = (y & 7) << 3;
      const pRow = y * w;
      for (let x = sx0; x < sx1; x += 1) {
        const dx = x - stone.x;
        const d = Math.hypot(dx, dy) || 1;
        if (d > maxR) continue;
        const edge =
          stone.size *
          (0.76 + 0.32 * fbm3((dx / d) * 1.3 + stone.seed, (dy / d) * 1.3, stone.seed, 2));
        if (d > edge) continue;
        const th = BAYER[bRow | (x & 7)]!;
        const pIdx = pRow + x;
        const depth = Math.min(0.999, d / edge);
        const toward = (dx * LIGHT_X + dy * LIGHT_Y) / d;
        const rimVal = smooth(0.55, 0.98, depth) * smooth(0, 0.8, toward) * quiet(x, y);
        if (rimVal > 0.05) {
          if (rimVal > 0.55 && (rimVal - 0.55) * 2.4 > th) {
            pixels[pIdx] = inks.core;
            continue;
          }
          if (rimVal > th) {
            pixels[pIdx] = inks.glow;
            continue;
          }
        }
        const bodyVal = 0.08 + 0.25 * fbm3(x * 0.15, y * 0.15, index, 2);
        pixels[pIdx] = bodyVal > th ? inks.dusk : inks.deep;
      }
    }
  }
}

export function paintSetting(
  pixels: Uint32Array,
  w: number,
  h: number,
  set: Setting,
  inks: PackedInks,
  place: Place,
  quiet: Quiet,
) {
  if (set.kind === "belt") {
    paintBelt(pixels, w, h, set, inks, place, quiet);
  } else {
    paintWorld(pixels, w, h, set, inks, place, quiet);
  }
}

/** Evaluates signed distance to dust on a coarse `step`-pixel grid for fast interpolation. */
export function fillDustGrid(
  dusts: readonly Dust[],
  place: Place,
  cols: number,
  rows: number,
  step: number,
): Float32Array {
  const grid = new Float32Array(cols * rows);
  grid.fill(Infinity);
  for (const dust of dusts) {
    if (dust.kind === "lane") {
      const ax = place.x(dust.from[0]);
      const ay = place.y(dust.from[1]);
      const bx = place.x(dust.to[0]);
      const by = place.y(dust.to[1]);
      const lx = bx - ax;
      const ly = by - ay;
      const length = Math.hypot(lx, ly) || 1;
      const invLen = 1 / length;
      const invLen2 = invLen * invLen;
      const half = place.size(dust.width) / 2;
      const margin = half * 2.5;
      const x0 = Math.min(ax, bx) - margin;
      const y0 = Math.min(ay, by) - margin;
      const x1 = Math.max(ax, bx) + margin;
      const y1 = Math.max(ay, by) + margin;
      const r0 = Math.max(0, Math.floor(y0 / step));
      const r1 = Math.min(rows - 1, Math.ceil(y1 / step));
      const c0 = Math.max(0, Math.floor(x0 / step));
      const c1 = Math.min(cols - 1, Math.ceil(x1 / step));
      for (let row = r0; row <= r1; row += 1) {
        const y = row * step;
        const rowOff = row * cols;
        for (let col = c0; col <= c1; col += 1) {
          const x = col * step;
          const t = ((x - ax) * lx + (y - ay) * ly) * invLen2;
          const along = t < 0 ? 0 : t > 1 ? 1 : t;
          const across = Math.abs(((x - ax) * ly - (y - ay) * lx) * invLen);
          const width = half * Math.sin(Math.PI * along) ** 0.6;
          const fray = (fbm3(x * 0.025, y * 0.025, 3, 4) - 0.5) * half * 1.6;
          const side = across - width - fray;
          const beyond = Math.abs(t - along) * length;
          const dist = beyond > 0 ? Math.hypot(side > 0 ? side : 0, beyond) : side;
          const idx = rowOff + col;
          if (dist < grid[idx]!) grid[idx] = dist;
        }
      }
      continue;
    }

    const columns = dust.columns.map(([u, width, top]) => ({
      x: place.x(u),
      half: place.size(width) / 2,
      top: place.y(top),
    }));
    const margin = Math.max(...columns.map((column) => column.half)) * 3;
    const left = Math.min(...columns.map((column) => column.x)) - margin * 2;
    const right = Math.max(...columns.map((column) => column.x)) + margin * 2;
    const top = Math.min(...columns.map((column) => column.top)) - margin;
    const r0 = Math.max(0, Math.floor(top / step));
    const c0 = Math.max(0, Math.floor(left / step));
    const c1 = Math.min(cols - 1, Math.ceil(right / step));
    // Precompute wobble per row and column once instead of per pixel.
    const wobbles = columns.map((column) => {
      const arr = new Float32Array(rows);
      for (let row = r0; row < rows; row += 1) {
        arr[row] = (fbm3(column.x * 0.01, row * step * 0.015, 5, 3) - 0.5) * column.half * 2;
      }
      return arr;
    });
    for (let row = r0; row < rows; row += 1) {
      const y = row * step;
      const rowOff = row * cols;
      for (let col = c0; col <= c1; col += 1) {
        const x = col * step;
        let nearest = grid[rowOff + col]!;
        let frayVal = Number.NaN;
        for (let ci = 0; ci < columns.length; ci += 1) {
          const column = columns[ci]!;
          const below = y > column.top ? y - column.top : 0;
          if (y < column.top - margin || Math.abs(x - column.x - below * 0.12) > column.half * 5) {
            if (margin < nearest) nearest = margin;
            continue;
          }
          const wobble = wobbles[ci]![row]!;
          const half = column.half * (0.45 + 1.3 * Math.min(1, below / (column.half * 16)) ** 0.8);
          const dx = Math.abs(x - column.x - wobble - below * 0.12);
          const distance = y < column.top ? Math.hypot(dx, y - column.top) - half : dx - half;
          if (Number.isNaN(frayVal)) {
            frayVal =
              (fbm3(x * 0.022, y * 0.022, 7, 5) - 0.5) * 1.6 +
              (fbm3(x * 0.09, y * 0.09, 9, 2) - 0.5) * 0.5;
          }
          const dist = distance - frayVal * column.half;
          if (dist < nearest) nearest = dist;
        }
        grid[rowOff + col] = nearest;
      }
    }
  }
  return grid;
}
