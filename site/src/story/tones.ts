import type { CSSProperties } from "react";

/**
 * Each chapter's night sky: a deep base, the nebula's color, and an accent. Chapters that paint
 * models in brand colors each get a sky well away from every brand color they draw, so no model's
 * color sinks into it (wrappedTones.test.ts holds them to that).
 */
export const TONES = {
  violet: { bg: "#1d0b4f", bg2: "#5a2bff", fg: "#ffffff", accent: "#d2ff4d", ink: "#0d1203" },
  ember: { bg: "#250a22", bg2: "#ff5a36", fg: "#fff4ec", accent: "#ffd25c", ink: "#2a0a06" },
  ocean: { bg: "#06184f", bg2: "#1a5cff", fg: "#ffffff", accent: "#7cf3ff", ink: "#04153d" },
  space: { bg: "#04051a", bg2: "#2f22a0", fg: "#f4f4ff", accent: "#d2ff4d", ink: "#0d1203" },
  rose: { bg: "#1c0a1e", bg2: "#ff5f8f", fg: "#fff0f3", accent: "#ffb38a", ink: "#1c0a1e" },
  mint: { bg: "#03251d", bg2: "#0f8f6c", fg: "#eafff7", accent: "#8dffcf", ink: "#03251d" },
  magenta: { bg: "#1f052b", bg2: "#c8168f", fg: "#fff0fa", accent: "#ffd25c", ink: "#1f052b" },
  aurora: { bg: "#06170f", bg2: "#38c46a", fg: "#eefff2", accent: "#d2ff4d", ink: "#0d1203" },
  lagoon: { bg: "#021a19", bg2: "#12907e", fg: "#effffb", accent: "#ffd25c", ink: "#021a19" },
  veil: { bg: "#03141b", bg2: "#0f8a95", fg: "#effcff", accent: "#ffd25c", ink: "#03141b" },
  orchid: { bg: "#15061c", bg2: "#a92ab3", fg: "#fbf0ff", accent: "#d2ff4d", ink: "#0d1203" },
} as const;

export type Tone = keyof typeof TONES;

export function toneStyle(tone: Tone): CSSProperties {
  const palette = TONES[tone];
  return {
    "--w-bg": palette.bg,
    "--w-bg-2": palette.bg2,
    "--w-fg": palette.fg,
    "--w-accent": palette.accent,
    "--w-accent-ink": palette.ink,
  } as CSSProperties;
}
