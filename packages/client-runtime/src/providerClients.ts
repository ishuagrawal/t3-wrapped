import { modelShortName } from "@t3tools/provider-core/modelShortName";

// Trimmed: each provider's `modelFamilies`, the only part of its client Wrapped reads.
const MODEL_FAMILIES: Readonly<Record<string, ReadonlyArray<string>>> = {
  codex: ["GPT-", "GPT "],
  claudeAgent: ["Claude "],
  cursor: ["Grok "],
  grok: ["Grok "],
  antigravity: ["Gemini "],
  muse: ["Muse "],
};

export function resolveModelShortName(
  model: { readonly name: string; readonly shortName?: string | undefined },
  driverKind: string | null | undefined,
): string | undefined {
  if (model.shortName) return model.shortName;
  const families = driverKind ? MODEL_FAMILIES[driverKind] : undefined;
  return modelShortName(model.name, families ?? []);
}
