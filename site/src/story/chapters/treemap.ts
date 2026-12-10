export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

/** Fills `bounds` strip by strip, each along the shorter side; bit `i` of `cuts` ends one after item `i`. */
function strips(weights: readonly number[], cuts: number, bounds: Rect): Rect[] {
  const tiles: Rect[] = [];
  let { x, y, w, h } = bounds;
  let left = sum(weights);
  let start = 0;
  for (let end = 1; end <= weights.length; end += 1) {
    if (end < weights.length && !((cuts >> (end - 1)) & 1)) continue;
    const strip = weights.slice(start, end);
    const total = sum(strip);
    const upright = w >= h;
    const depth = ((upright ? w : h) * total) / left;
    let at = upright ? y : x;
    for (const weight of strip) {
      const length = ((upright ? h : w) * weight) / total;
      tiles.push(upright ? { x, y: at, w: depth, h: length } : { x: at, y, w: length, h: depth });
      at += length;
    }
    if (upright) {
      x += depth;
      w -= depth;
    } else {
      y += depth;
      h -= depth;
    }
    left -= total;
    start = end;
  }
  return tiles;
}

const ROUNDS = 60;

/**
 * A treemap whose every tile is at least `min`. It tries each way to cut the items into strips,
 * grows the tiles that come out too small without letting one pass a larger one, and keeps the cut whose tiles stay closest to their
 * share of the whole and to square. Tries double with each item, so keep it to about ten.
 */
export function treemap<Item extends { readonly value: number }>(
  items: readonly Item[],
  bounds: Rect,
  min: { readonly w: number; readonly h: number },
): (Item & Rect)[] {
  const values = items.map((item) => Math.max(item.value, Number.EPSILON));
  const total = sum(values);
  const area = bounds.w * bounds.h;
  let best: Rect[] = [];
  let bestScore = Infinity;
  for (let cuts = 0; cuts < 2 ** Math.max(0, items.length - 1); cuts += 1) {
    let weights = values;
    let tiles = strips(weights, cuts, bounds);
    let fits = false;
    for (let round = 0; round < ROUNDS; round += 1) {
      const short = tiles.map(({ w, h }) => Math.max(min.w / w, min.h / h));
      fits = short.every((by) => by <= 1.0001);
      if (fits) break;
      const grown = weights.map((weight, i) =>
        short[i]! > 1.0001 ? weight * Math.min(1.5, short[i]!) : weight,
      );
      // A tile's area is its weight, so one that grew must not pass one worth more.
      weights = grown.map((_, i) =>
        Math.max(...grown.filter((_weight, j) => values[j]! <= values[i]!)),
      );
      tiles = strips(weights, cuts, bounds);
    }
    let score = fits ? 0 : 1000;
    let longest = 0;
    tiles.forEach(({ w, h }, i) => {
      const share = (w * h) / area;
      const stretch = Math.log(w / h) ** 2;
      longest = Math.max(longest, stretch);
      score += 3 * Math.abs(share - values[i]! / total) + share * stretch;
    });
    score += longest / 4;
    if (score < bestScore) {
      bestScore = score;
      best = tiles;
    }
  }
  return items.map((item, i) => ({ ...item, ...best[i]! }));
}
