import type { ServerProvider } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { modelLists, modelNamer, type ModelList } from "./modelNames";

const list = (
  instanceId: string,
  models: ModelList["models"],
  settings: readonly string[] = [],
): ModelList => ({ instanceId, driver: instanceId, models, settings });

const ANTIGRAVITY = list(
  "antigravity",
  [
    { slug: "gemini-4-neon", name: "Gemini 4 Neon" },
    { slug: "gemini-pro-orchestrator-neon", name: "Orchestrator (Neon)" },
    { slug: "gemini-pro-orchestrator", name: "Orchestrator (Carbon)" },
  ],
  ["low", "medium", "high", "xhigh"],
);
const CLAUDE = list(
  "claudeAgent",
  [
    { slug: "claude-opus-5", name: "Claude Opus 5" },
    {
      slug: "claude-haiku-4-5",
      name: "Claude Haiku 4.5",
      aliases: ["haiku-4.5", "claude-haiku-4-5-20251001"],
    },
  ],
  ["high", "max", "1m"],
);
const DEVIN = list("devin", [
  {
    slug: "fusion-claude-opus-5-5-medium-sidekick-swe-2-high",
    name: "Fusion (Claude Opus 5.5 Medium + SWE-2 High)",
  },
  {
    slug: "fusion-gpt-6-2-sol-high-sidekick-swe-2-medium",
    name: "Fusion (GPT-6.2 Sol High Thinking + SWE-2 Medium)",
  },
  { slug: "swe-2-1-medium", name: "SWE-2.1 Medium" },
]);
const FX = list("fx", [
  { slug: "default", name: "Default (gpt-5.5)" },
  { slug: "gateway:anthropic/claude-sonnet-5.5", name: "anthropic/claude-sonnet-5.5" },
]);
const KIRO = list("kiro", [{ slug: "default", name: "Kiro default" }]);

const nameOf = modelNamer([CLAUDE, ANTIGRAVITY, DEVIN, FX, KIRO]);

describe("modelNamer", () => {
  it.each([
    ["the listed name", "gemini-4-neon", "antigravity", "4 Neon"],
    ["an ID listed as an alias", "claude-haiku-4-5-20251001", "claudeAgent", "Haiku 4.5"],
    ["a name instead of an ID", "SWE-2.1 Medium", "devin", "SWE-2.1 Medium"],
    [
      "a listed name that is itself an ID",
      "gateway:anthropic/claude-sonnet-5.5",
      "fx",
      "Sonnet 5.5",
    ],
    [
      "a setup in parentheses",
      "fusion-claude-opus-5-5-medium-sidekick-swe-2-high",
      "devin",
      "Fusion",
    ],
    ["a reported setting on the end", "gemini-4-neon-xhigh", "antigravity", "4 Neon"],
    ["a reported setting in brackets", "claude-opus-5[1m]", "claudeAgent", "Opus 5"],
    [
      "a family member no longer listed",
      "fusion-claude-fable-5-1-low-sidekick-gpt-6-luna-high",
      "devin",
      "Fusion",
    ],
    ["a newer version", "claude-opus-5-5", "claudeAgent", "Opus 5.5"],
    ["a family kept when only a version is left", "gpt-5.5", "codex", "GPT-5.5"],
    ["a setting on a model nobody lists", "qwen3-max", "opencode", "qwen3-max"],
    ["a path in front", "openrouter/deepseek/deepseek-v4", "opencode", "deepseek-v4"],
    ["nothing known", "antigravity-model-1535", "antigravity", "antigravity-model-1535"],
    ["no model", "", "codex", ""],
  ])("handles %s", (_, id, provider, name) => {
    expect(nameOf(id, provider)).toBe(name);
  });

  it("asks the model's own provider first", () => {
    expect(nameOf("default", "fx")).toBe("Default");
    expect(nameOf("default", "kiro")).toBe("Kiro default");
  });

  it("doesn't take a different version for a family member", () => {
    const tiers = modelNamer([
      list("acp", [
        { slug: "a", name: "Claude Opus 5 (low)" },
        { slug: "b", name: "Claude Opus 5 (high)" },
      ]),
    ]);
    expect(tiers("claude-opus-5-5", "acp")).toBe("Opus 5.5");
  });

  it("spells one model one way, however each computer does", () => {
    const codex = modelNamer([
      list("codex", [{ slug: "gpt-6.1-sol", name: "GPT-6.1 Sol" }]),
      list("devin", [{ slug: "gpt-6-1-sol", name: "GPT-6.1-Sol" }]),
    ]);
    expect(codex("gpt-6-1-sol", "devin")).toBe("6.1 Sol");
  });

  it("still reads well with no lists, as from a copy saved before they were kept", () => {
    const bare = modelNamer([]);
    expect(bare("claude-opus-5-5")).toBe("Opus 5.5");
    expect(bare("gpt-6.1-sol")).toBe("6.1 Sol");
  });
});

describe("modelLists", () => {
  it("keeps the names and every setting a model's options offer", () => {
    const provider = {
      instanceId: "antigravity",
      driver: "antigravity",
      models: [
        {
          slug: "gemini-4-neon",
          name: "Gemini 4 Neon",
          isCustom: false,
          capabilities: {
            optionDescriptors: [
              {
                id: "thought_level",
                label: "Thinking",
                type: "select",
                options: [
                  { id: "high", label: "High" },
                  { id: "xhigh", label: "Extra high" },
                ],
              },
              { id: "fast", label: "Fast", type: "boolean" },
            ],
          },
        },
        { slug: "other", name: "Other", aliases: ["o"], isCustom: true, capabilities: null },
      ],
    } as unknown as ServerProvider;
    expect(modelLists([provider])).toEqual([
      {
        instanceId: "antigravity",
        driver: "antigravity",
        models: [
          { slug: "gemini-4-neon", name: "Gemini 4 Neon" },
          { slug: "other", name: "Other", aliases: ["o"] },
        ],
        settings: ["high", "xhigh"],
      },
    ]);
  });
});
