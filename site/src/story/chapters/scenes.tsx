import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import type { ReactNode } from "react";

import type { WrappedLabels } from "../labels";
import { IntroScene, TokensScene } from "./StoryScenes";
import { CrewScene, ModelsScene, MoneyScene, ThreadsScene } from "./TasteScenes";
import { PlacesScene } from "./PlacesScene";
import { ShippedScene } from "./ShippedScene";
import { CalendarScene } from "./CalendarScene";
import { ClockScene } from "./ClockScene";
import { ArchetypeScene, SummaryScene } from "./YouScenes";
import type { WrappedStats } from "../stats/stats";
import { TONES, type Tone } from "../tones";

export type SceneId =
  | "intro"
  | "tokens"
  | "threads"
  | "places"
  | "calendar"
  | "clock"
  | "models"
  | "crew"
  | "money"
  | "shipped"
  | "archetype"
  | "summary";

export const ALL_SCENE_IDS: readonly SceneId[] = [
  "intro",
  "tokens",
  "threads",
  "places",
  "calendar",
  "clock",
  "models",
  "crew",
  "money",
  "shipped",
  "archetype",
  "summary",
];

/** Chapters with nothing to say are left out, so a short or quiet year still reads well. */
export function wrappedSceneIds(stats: WrappedStats): readonly SceneId[] {
  const tokens = stats.totalTokens > 0;
  const threads = stats.threads > 0;
  return (
    [
      ["intro", true],
      ["tokens", tokens],
      ["threads", threads],
      [
        "places",
        threads &&
          (stats.machines.filter((machine) => machine.threads > 0).length > 1 ||
            stats.phoneThreads > 0),
      ],
      ["calendar", stats.activeDays > 0],
      ["clock", threads],
      ["models", stats.models.length > 0 || stats.threadModels.length > 0],
      ["crew", stats.delegation.handedOff >= 3 && stats.delegation.routes.length > 0],
      ["money", stats.costUsd >= 1],
      ["shipped", stats.pullRequests > 0],
      ["archetype", stats.badge !== null],
      ["summary", true],
    ] as const
  )
    .filter(([, shown]) => shown)
    .map(([id]) => id);
}

export const SCENE_TONE: Record<SceneId, Tone> = {
  intro: "violet",
  tokens: "lagoon",
  threads: "space",
  calendar: "ocean",
  clock: "magenta",
  models: "veil",
  crew: "orchid",
  places: "aurora",
  money: "rose",
  shipped: "ocean",
  archetype: "magenta",
  summary: "space",
};

export function WrappedScene({
  id,
  chapter,
  stats,
  year,
  labels,
  untilDay,
  projects,
  introAction,
  introFootnote,
}: {
  id: SceneId;
  chapter: number;
  stats: WrappedStats;
  year: number;
  labels: WrappedLabels;
  untilDay: string;
  projects: readonly EnvironmentProject[];
  introAction: ReactNode;
  introFootnote: ReactNode;
}) {
  const props = { chapter, stats, year, untilDay, labels, projects };
  const accent = TONES[SCENE_TONE[id]].accent;
  switch (id) {
    case "intro":
      return (
        <IntroScene year={year} accent={accent} action={introAction} footnote={introFootnote} />
      );
    case "tokens":
      return <TokensScene {...props} />;
    case "threads":
      return <ThreadsScene {...props} />;
    case "places":
      return <PlacesScene {...props} />;
    case "calendar":
      return <CalendarScene {...props} />;
    case "clock":
      return <ClockScene {...props} />;
    case "models":
      return <ModelsScene {...props} />;
    case "crew":
      return <CrewScene {...props} />;
    case "money":
      return <MoneyScene {...props} />;
    case "shipped":
      return <ShippedScene {...props} />;
    case "archetype":
      return <ArchetypeScene {...props} palette={TONES[SCENE_TONE[id]]} />;
    case "summary":
      return <SummaryScene {...props} />;
  }
}
