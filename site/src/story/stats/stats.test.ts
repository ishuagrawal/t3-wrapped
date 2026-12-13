import type { UsageProviderKind } from "@t3tools/contracts";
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

  const row = (model: string, totalTokens: number, outputTokens: number) => ({
    provider: "claude" as UsageProviderKind,
    model,
    totalTokens,
    costUsd: 100,
    tokens: { outputTokens },
  });

  it("counts a model once, whichever IDs its threads and usage were recorded under", () => {
    const stats = wrappedStats(
      {
        ...usage,
        models: [
          { ...row("claude-opus-5-5", 10, 1), costUsd: 1 },
          { ...row("anthropic/claude-opus-5.5", 5, 2), costUsd: 2 },
          { ...row("claude-opus-5-5", 1, 4), provider: "opencode", costUsd: 4 },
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
      { ...row("Opus 5.5", 15, 3), costUsd: 3 },
      { ...row("Opus 5.5", 1, 4), provider: "opencode", costUsd: 4 },
    ]);
    expect(stats.threadModels).toEqual([{ model: "Fusion", threads: 2 }]);
  });

  it("measures the Polyglot by each model family's share of the output", () => {
    const polyglot = (models: ReturnType<typeof row>[]) =>
      wrappedStats({ ...usage, models }, threads, 2026, nameOf).badges.find(
        ({ kind }) => kind === "polyglot",
      )!;

    // Upgrading from Opus 5 to Opus 5.5 is still one model.
    expect(polyglot([row("claude-opus-5", 10, 50), row("claude-opus-5-5", 10, 50)]).share).toBe(1);
    // An even split of the writing counts, however much context each model re-read.
    const split = polyglot([
      row("claude-opus-5-5", 1_000_000, 50),
      row("claude-haiku-5-5", 10, 50),
    ]);
    expect(split.share).toBe(2);
    expect(split.earned).toBe(true);
  });

  it("leads with the badge that got furthest from its bar toward 100%", () => {
    // 70% merged is 40% of the way from Shipper's 50% bar; 98% saved is 60% past Min-Maxer's 95%.
    const shipped = Array.from({ length: 20 }, (_, index) => ({
      ...thread!,
      id: `${index}`,
      rootId: `${index}`,
      createdAt: "2026-06-10T12:00:00",
      fromPhone: false,
      pullRequests:
        index < 14
          ? [
              {
                key: `${index}`,
                state: "merged" as const,
                title: null,
                additions: null,
                deletions: null,
                mergedAt: null,
              },
            ]
          : [],
    }));
    const stats = wrappedStats(
      { ...usage, costUsd: 2, cacheSavingsUsd: 98 },
      shipped,
      2026,
      nameOf,
    );
    expect(stats.badges.filter(({ earned }) => earned).map(({ kind }) => kind)).toContain(
      "shipper",
    );
    expect(stats.badge).toBe("minmaxer");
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
      { from: "Fusion", to: "6.1 Sol", count: 1, crossAgent: true },
    ]);
  });
});
