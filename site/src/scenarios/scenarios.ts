import type { UsageProviderKind } from "@t3tools/contracts";

import type { Story } from "../story/WrappedPage";
import { modelNamer, type ModelList } from "../story/stats/modelNames";
import {
  demoActivity,
  wrappedStats,
  type WrappedStats,
  type WrappedThreadInput,
} from "../story/stats/stats";

/**
 * Made-up years that push the slides past what they were drawn with, for `scenarios.html` on the
 * dev server. Model IDs and names go through the same code a real year's do.
 */
export interface Scenario {
  readonly id: string;
  readonly label: string;
  /** What each provider lists, as its computer reports it. */
  readonly lists: readonly ModelList[];
  /** The models used, busiest first: the ID each was recorded under, and where it ran. */
  readonly models: readonly (readonly [id: string, agent: string, usage?: UsageProviderKind])[];
  /** Subagents sent from one model to another, by position in `models`. */
  readonly handoffs: readonly (readonly [from: number, to: number, count: number])[];
  readonly machines?: readonly string[];
  readonly projects?: readonly string[];
  readonly title?: string;
  /** Keeps only this many threads. */
  readonly threads?: number;
  readonly adjust?: (stats: WrappedStats) => WrappedStats;
}

const list = (
  agent: string,
  models: readonly (readonly [slug: string, name: string, ...aliases: string[]])[],
  settings: readonly string[] = ["low", "medium", "high", "xhigh", "max", "1m"],
): ModelList => ({
  instanceId: agent,
  driver: agent,
  models: models.map(([slug, name, ...aliases]) => ({ slug, name, aliases })),
  settings,
});

const CLAUDE = list("claudeAgent", [
  ["claude-opus-5-5", "Claude Opus 5.5", "opus"],
  ["claude-sonnet-5-5", "Claude Sonnet 5.5", "sonnet"],
  ["claude-haiku-4-5", "Claude Haiku 4.5", "claude-haiku-4-5-20251001"],
]);
const CODEX = list("codex", [
  ["gpt-6.1-sol", "GPT-6.1 Sol"],
  ["gpt-6-luna", "GPT-6 Luna"],
]);
const ANTIGRAVITY = list("antigravity", [
  ["gemini-4-neon", "Gemini 4 Neon"],
  ["gemini-4-hydrogen", "Gemini 4 Hydrogen"],
  ["gemini-pro-orchestrator-neon", "Orchestrator (Neon)"],
  ["gemini-pro-orchestrator", "Orchestrator (Carbon)"],
]);
const FUSION = "fusion-claude-opus-5-5-medium-sidekick-swe-2-high";
const DEVIN = list("devin", [
  [FUSION, "Fusion (Claude Opus 5.5 Medium + SWE-2 High)"],
  [
    "fusion-gpt-6-2-sol-high-sidekick-swe-2-medium",
    "Fusion (GPT-6.2 Sol High Thinking + SWE-2 Medium)",
  ],
  ["swe-2-1-medium", "SWE-2.1 Medium"],
  ["swe-2-1-high", "SWE-2.1 High"],
  ["gemini-4-neon-high", "Gemini 4 Neon High"],
]);
const EVERYDAY = [CLAUDE, CODEX, ANTIGRAVITY];

const FUSION_MODELS: Scenario["models"] = [
  [FUSION, "devin"],
  ["claude-opus-5-5", "claudeAgent", "claude"],
  ["gpt-6.1-sol", "codex", "codex"],
  ["gemini-4-neon-high", "devin"],
  ["swe-2-1-medium", "devin"],
];
const FUSION_HANDOFFS: Scenario["handoffs"] = [
  [0, 1, 46],
  [0, 2, 33],
  [0, 4, 21],
  [1, 2, 37],
  [3, 4, 31],
  [2, 1, 12],
  [1, 4, 8],
  [2, 4, 5],
];

const UNBROKEN =
  "accounts/fireworks/models/deepseek-v4-pro-0813-reasoning-preview-extended-thinking";

export const SCENARIOS: readonly Scenario[] = [
  {
    id: "everyday",
    label: "Everyday",
    lists: EVERYDAY,
    models: [
      ["claude-opus-5-5", "claudeAgent", "claude"],
      ["gpt-6.1-sol", "codex", "codex"],
      ["claude-sonnet-5-5", "claudeAgent", "claude"],
      ["gemini-4-neon-xhigh", "antigravity", "antigravity"],
    ],
    handoffs: [
      [0, 1, 62],
      [0, 2, 41],
      [0, 3, 18],
      [1, 0, 25],
      [2, 0, 9],
    ],
  },
  {
    id: "fusion",
    label: "Devin Fusion",
    lists: [...EVERYDAY, DEVIN],
    models: FUSION_MODELS,
    handoffs: FUSION_HANDOFFS,
  },
  {
    id: "fusion-old",
    label: "Fusion pairing no longer listed",
    lists: [...EVERYDAY, DEVIN],
    models: [
      ["fusion-claude-fable-5-1-medium-sidekick-gpt-6-luna-high", "devin"],
      ...FUSION_MODELS.slice(1),
    ],
    handoffs: FUSION_HANDOFFS,
  },
  {
    id: "unknown",
    label: "No names known (failsafe)",
    lists: [],
    models: [
      [FUSION, "devin", "opencode"],
      [UNBROKEN, "opencode", "opencode"],
      ["fusion-gpt-6-2-sol-high-sidekick-claude-sonnet-5-5-medium-priority", "devin"],
      ["antigravity-model-1535", "antigravity", "antigravity"],
      ["swe-2-1-medium", "devin"],
    ],
    handoffs: FUSION_HANDOFFS,
  },
  {
    id: "long-names",
    label: "Longest real names",
    lists: [
      list("opencode", [
        ["a/qwen3-coder", "Qwen3 Coder 480B A35B Instruct Turbo (free)"],
        ["b/nemotron", "NVIDIA Llama 3.3 Nemotron Super 49B v1.5"],
        ["c/deepseek", "DeepSeek V4 Flash Preview"],
        ["d/mistral", "Mistral Large 3 Reasoning Preview"],
        ["e/kimi", "Kimi K3 Thinking Turbo"],
      ]),
    ],
    models: [
      ["a/qwen3-coder", "opencode", "opencode"],
      ["b/nemotron", "opencode", "opencode"],
      ["c/deepseek", "opencode", "opencode"],
      ["d/mistral", "opencode", "opencode"],
      ["e/kimi", "opencode", "opencode"],
    ],
    handoffs: FUSION_HANDOFFS,
  },
  {
    id: "providers",
    label: "Every provider",
    lists: [
      ...EVERYDAY,
      DEVIN,
      list("cursor", [["composer-2", "Composer 2"]]),
      list("grok", [["grok-4.6", "Grok 4.6"]]),
      list("opencode", [["anthropic/claude-opus-5.5", "Claude Opus 5.5"]]),
      list("kiro", [["claude-sonnet-4.5", "claude-sonnet-4.5"]]),
      list("pi", [["deepseek/deepseek-v4", "DeepSeek V4"]]),
      list("muse", [["muse-wonder-full-1.0", "Muse Wonder Full 1.0"]]),
      list("fx", [["gateway:moonshot/kimi-k3", "moonshot/kimi-k3"]]),
    ],
    models: [
      ["muse-wonder-full-1.0", "muse", "muse"],
      ["composer-2", "cursor", "cursor"],
      ["grok-4.6", "grok", "grok"],
      ["anthropic/claude-opus-5.5", "opencode", "opencode"],
      ["deepseek/deepseek-v4", "pi", "pi"],
      ["claude-sonnet-4.5", "kiro"],
      ["gateway:moonshot/kimi-k3", "fx"],
      ["gemini-pro-orchestrator-neon", "antigravity", "antigravity"],
      ["claude-haiku-4-5-20251001", "claudeAgent", "claude"],
      ["gpt-6-luna", "codex", "codex"],
      ["swe-2-1-high", "devin"],
    ],
    handoffs: [
      [0, 1, 40],
      [0, 2, 30],
      [0, 3, 22],
      [0, 5, 15],
      [0, 6, 9],
      [0, 7, 4],
      [1, 8, 33],
      [2, 9, 20],
      [3, 10, 11],
      [4, 0, 6],
    ],
  },
  {
    id: "crowded",
    label: "Everything at once",
    lists: [...EVERYDAY, DEVIN],
    models: FUSION_MODELS,
    handoffs: [
      ...FUSION_HANDOFFS,
      [3, 0, 7],
      [3, 1, 6],
      [4, 0, 5],
      [4, 1, 4],
      [4, 2, 3],
      [0, 3, 2],
    ],
    machines: [
      "Bartholomew's MacBook Pro 16-inch (M5 Max)",
      "northwind-ci-runner-eu-west-1.internal.example.com",
      "Mac mini",
      "devbox",
      "Wiśniewska-Kowalczyk Studio",
      "raspberrypi",
    ],
    projects: [
      "t3code",
      "northwind-customer-onboarding-portal-frontend",
      "api-gateway",
      "design-system",
      "infra",
      "dotfiles",
      "Überprüfungsverwaltungssystem",
      "x",
      "side-quest",
      "docs",
      "playground",
      "wrapped",
    ],
    title:
      "Migrate the entire billing and subscription pipeline to the new event-sourced ledger without downtime",
  },
  {
    id: "big-numbers",
    label: "Huge numbers",
    lists: EVERYDAY,
    models: [
      ["claude-opus-5-5", "claudeAgent", "claude"],
      ["gpt-6.1-sol", "codex", "codex"],
    ],
    handoffs: [
      [0, 1, 400],
      [1, 0, 120],
    ],
    adjust: (stats) => ({
      ...stats,
      threads: 1_284_567,
      subagents: 9_876_543,
      items: 88_888_888_888,
      totalTokens: 888_888_888_888_888,
      costUsd: 12_345_678,
      cacheSavingsUsd: 98_765_432,
      sessions: 1_000_001,
      mergedPullRequests: 123_456,
      pullRequests: 124_000,
      activeDays: 366,
      longestStreak: 366,
      phoneThreads: 123_456,
      models: stats.models.map((row) => ({
        ...row,
        totalTokens: row.totalTokens * 1e5,
        costUsd: row.costUsd * 4_000,
      })),
      shipped: {
        ...stats.shipped,
        additions: 88_888_888,
        deletions: 77_777_777,
        biggest: {
          title:
            "Migrate the entire billing and subscription pipeline to the new event-sourced ledger",
          additions: 1_234_567,
          deletions: 987_654,
        },
      },
    }),
  },
  {
    id: "personality",
    label: "A personality, with the longest name",
    lists: EVERYDAY,
    models: [["claude-opus-5-5", "claudeAgent", "claude"]],
    handoffs: [],
    adjust: (stats) => ({
      ...stats,
      badge: "remote",
      badges: [{ kind: "remote", share: 0.62, earned: true, margin: 1.5 }],
    }),
  },
  {
    id: "usage-only",
    label: "Usage, but no threads",
    lists: EVERYDAY,
    models: [["claude-opus-5-5", "claudeAgent", "claude"]],
    handoffs: [],
    adjust: (stats) => ({
      ...stats,
      threads: 0,
      subagents: 0,
      phoneThreads: 0,
      pullRequests: 0,
      cachedTokens: 0,
      outputTokens: 0,
      longestStreak: 1,
      badge: null,
    }),
  },
  {
    id: "threads-only",
    label: "Threads, but no usage or merges",
    lists: EVERYDAY,
    models: [
      ["claude-opus-5-5", "claudeAgent", "claude"],
      ["gpt-6.1-sol", "codex", "codex"],
    ],
    handoffs: [[0, 1, 3]],
    adjust: (stats) => ({
      ...stats,
      totalTokens: 0,
      costUsd: 0,
      models: [],
      mergedPullRequests: 0,
      topDaypart: "night",
    }),
  },
  {
    id: "quiet",
    label: "One of everything",
    lists: EVERYDAY,
    models: [["claude-opus-5-5", "claudeAgent", "claude"]],
    handoffs: [],
    threads: 1,
    adjust: (stats) => ({
      ...stats,
      threads: 1,
      subagents: 1,
      items: 1,
      phoneThreads: 1,
      totalTokens: 12_000,
      outputTokens: 900,
      uncachedInputTokens: 11_100,
      costUsd: 1,
      sessions: 1,
      activeDays: 1,
      longestStreak: 1,
      mergedPullRequests: 1,
      pullRequests: 1,
      cachedTokens: 0,
    }),
  },
];

const YEAR = 2026;

/** The year a scenario describes, read the way a real one is. */
export function scenarioStory(scenario: Scenario): Story {
  const demo = demoActivity(YEAR, scenario.title ? [scenario.title, scenario.title] : []);
  const { models, machines, projects } = scenario;
  const own = demo.threads.filter(({ kind }) => kind !== "subagent");
  const pickOf = (names: readonly string[], index: number) =>
    names[(index * 7 + Math.floor(index / names.length)) % names.length]!;
  const threads: WrappedThreadInput[] = own
    .slice(0, scenario.threads ?? own.length)
    .map((thread, index) => {
      const [model, agent] = models[Math.floor(models.length * ((index * 0.618) % 1) ** 1.6)]!;
      const machine = machines && pickOf(machines, index);
      const project = projects && pickOf(projects, index);
      return {
        ...thread,
        model,
        agent,
        ...(project === undefined ? {} : { projectKey: project, projectTitle: project }),
        ...(machine === undefined
          ? {}
          : {
              machineKey: machine,
              machineTitle: machine,
              moves: index % 9 === 0 ? [{ from: machine, to: pickOf(machines!, index + 1) }] : [],
            }),
      };
    });
  for (const [from, to, count] of scenario.handoffs) {
    const [model, agent] = models[from]!;
    const parent = { ...threads[0]!, id: `handoff-${from}-${to}`, model, agent };
    threads.push({ ...parent, rootId: parent.id, pullRequests: [], moves: [] });
    const [childModel, childAgent] = models[to]!;
    for (let child = 0; child < count; child += 1) {
      threads.push({
        ...parent,
        id: `${parent.id}-${child}`,
        rootId: parent.id,
        parentId: parent.id,
        model: childModel,
        agent: childAgent,
        kind: "subagent",
        pullRequests: [],
        moves: [],
      });
    }
  }
  const used = models.filter((entry) => entry[2] !== undefined);
  const weight = used.reduce((sum, _, index) => sum + 1 / (index + 1), 0);
  const stats = wrappedStats(
    {
      ...demo.usage,
      models: used.map(([model, , provider], index) => {
        const share = 1 / (index + 1) / weight;
        return {
          provider: provider!,
          model,
          totalTokens: demo.usage.totalTokens * share,
          costUsd: demo.usage.costUsd * share,
          tokens: { outputTokens: demo.usage.outputTokens * share },
        };
      }),
    },
    threads,
    YEAR,
    modelNamer(scenario.lists),
  );
  return {
    year: YEAR,
    stats: scenario.adjust?.(stats) ?? stats,
    untilDay: `${YEAR}-12-11`,
    projects: [],
    gaps: [],
  };
}
