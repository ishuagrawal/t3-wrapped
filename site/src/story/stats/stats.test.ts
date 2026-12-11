import { describe, expect, it } from "vite-plus/test";

import { modelNamer } from "./modelNames";
import { demoActivity, wrappedStats } from "./stats";

describe("wrappedStats", () => {
  const { usage, threads } = demoActivity(2026);
  const [thread] = threads.filter(({ kind }) => kind === "thread");
  const nameOf = modelNamer([
    {
      instanceId: "devin",
      driver: "acpRegistry",
      models: [
        { slug: "fusion-a", name: "Fusion (A + B)" },
        { slug: "fusion-c", name: "Fusion (C + D)" },
      ],
      settings: [],
    },
  ]);

  it("counts a model once, whichever IDs its threads and usage were recorded under", () => {
    const stats = wrappedStats(
      {
        ...usage,
        models: [
          { provider: "claude", model: "claude-opus-5-5", totalTokens: 10, costUsd: 1 },
          { provider: "claude", model: "anthropic/claude-opus-5.5", totalTokens: 5, costUsd: 2 },
          { provider: "opencode", model: "claude-opus-5-5", totalTokens: 1, costUsd: 4 },
        ],
      },
      [
        { ...thread!, id: "1", agent: "devin", model: "fusion-a" },
        { ...thread!, id: "2", agent: "devin", model: "fusion-c" },
      ],
      2026,
      nameOf,
    );
    expect(stats.models).toEqual([
      { provider: "claude", model: "Claude Opus 5.5", totalTokens: 15, costUsd: 3 },
      { provider: "opencode", model: "Claude Opus 5.5", totalTokens: 1, costUsd: 4 },
    ]);
    expect(stats.threadModels).toEqual([{ model: "Fusion", threads: 2 }]);
  });

  it("doesn't call one setup of a model handing work to another a hand-off", () => {
    const lead = { ...thread!, id: "lead", rootId: "lead", agent: "devin", model: "fusion-a" };
    const child = { ...lead, parentId: "lead", kind: "subagent" as const };
    const stats = wrappedStats(
      usage,
      [
        lead,
        { ...child, id: "same", model: "fusion-c" },
        { ...child, id: "other", model: "gpt-6.1-sol", agent: "codex" },
      ],
      2026,
      nameOf,
    );
    expect(stats.delegation.routes).toEqual([
      { from: "Fusion", to: "GPT-6.1-Sol", count: 1, crossAgent: true },
    ]);
  });
});
