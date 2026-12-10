import { describe, expect, it } from "vite-plus/test";

import { treemap } from "./wrappedTreemap";

const MIN = { w: 30, h: 30 };
const BOUNDS = { x: 0, y: 0, w: 160, h: 112 };

describe("treemap", () => {
  it.each([
    ["a close year", [65, 65, 41, 24, 11, 10, 7, 57]],
    ["one runaway project", [9000, 20, 10, 5, 3, 2, 1, 4]],
    ["equal projects", [7, 7, 7, 7, 7, 7, 7, 7]],
    ["a huge remainder", [10, 9, 8, 7, 6, 5, 4, 3000]],
    ["two projects", [500, 1]],
    ["one project", [3]],
  ])("fills the frame with readable tiles in order of size: %s", (_name, values) => {
    const tiles = treemap(
      values.map((value) => ({ value })),
      BOUNDS,
      MIN,
    );
    for (const tile of tiles) {
      expect(tile.w).toBeGreaterThan(MIN.w - 0.01);
      expect(tile.h).toBeGreaterThan(MIN.h - 0.01);
    }
    const bySize = tiles.toSorted((a, b) => a.value - b.value).map(({ w, h }) => w * h);
    for (const [i, size] of bySize.slice(1).entries()) {
      expect(size).toBeGreaterThan(bySize[i]! - 0.01);
    }
    expect(tiles.reduce((total, { w, h }) => total + w * h, 0)).toBeCloseTo(BOUNDS.w * BOUNDS.h);
  });

  it("has nothing to place without projects", () => {
    expect(treemap([], BOUNDS, MIN)).toEqual([]);
  });
});
