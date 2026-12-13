import type { ServerProvider } from "@t3tools/contracts";
import { resolveModelShortName } from "@t3tools/client-runtime/provider-clients";
import { formatModelSlugName } from "@t3tools/shared/model";

/** What a provider says about its models: the parts of `ServerProvider` their names come from. */
export interface ModelList {
  /** The provider instance, as threads name it. */
  readonly instanceId: string;
  /** The kind of provider it is, which is all usage records say. */
  readonly driver: string;
  readonly models: readonly {
    readonly slug: string;
    readonly name: string;
    readonly shortName?: string;
    readonly aliases?: readonly string[];
  }[];
  /** Every choice its models' options offer, such as "high" or "1m". */
  readonly settings: readonly string[];
}

export function modelLists(providers: readonly ServerProvider[]): readonly ModelList[] {
  return providers.map(({ instanceId, driver, models }) => ({
    instanceId,
    driver,
    models: models.map(({ slug, name, shortName, aliases }) => ({
      slug,
      name,
      ...(shortName === undefined ? {} : { shortName }),
      ...(aliases === undefined ? {} : { aliases }),
    })),
    settings: [
      ...new Set(
        models.flatMap(({ capabilities }) =>
          (capabilities?.optionDescriptors ?? []).flatMap((option) =>
            option.type === "select" ? option.options.map(({ id }) => id) : [],
          ),
        ),
      ),
    ],
  }));
}

/** The name to show for a model, given the ID it was recorded under and the provider it ran on. */
export type ModelNamer = (model: string, provider?: string) => string;

/** A shown name without its version, so a year of upgrades (Opus 5 to Opus 5.5) is one model. */
export const modelFamily = (name: string) =>
  name
    .split(/[\s-]+/)
    .filter((word) => !/^v?\d+(\.\d+)*$/i.test(word))
    .join(" ") || name;

const lastPart = (id: string) => (/\s/.test(id) ? id : id.slice(id.lastIndexOf("/") + 1));

/** "Fusion (Claude Opus 5.5 Medium + SWE-2 High)" is Fusion: what's in parentheses is its setup. */
const withoutSetup = (name: string) => name.replace(/\s*\([^()]*\)\s*$/, "") || name;

/** Shortened as T3 Code's model picker does: "Claude Opus 5.5" on Claude is "Opus 5.5". */
const displayName = (name: string, driver?: string, shortName?: string) => {
  const full = withoutSetup(formatModelSlugName(lastPart(name)));
  return resolveModelShortName({ name: full, shortName }, driver) ?? full;
};

/** The words of a name or ID, so different spellings of one model compare equal. */
const wordsOf = (text: string) =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .join(" ");

/** An ID and its last setting: `gemini-4-neon-xhigh`, `claude-opus-5-5[1m]`. */
const SETTING = /^(.+)[-[]([^-[\]]+)\]?$/;

interface IndexedList {
  readonly list: ModelList;
  readonly names: ReadonlyMap<string, string>;
  /** The words of each name several models share, with the name. */
  readonly families: ReadonlyMap<string, string>;
}

function indexList(list: ModelList): IndexedList {
  const names = new Map<string, string>();
  const families = new Map<string, string>();
  const seen = new Set<string>();
  for (const { slug, name, shortName, aliases } of list.models) {
    const shown = displayName(name, list.driver, shortName);
    // A name stands in for an ID too: some agents report a subagent's model by name.
    for (const id of [slug, ...(aliases ?? []), name]) if (!names.has(id)) names.set(id, shown);
    const words = wordsOf(shown);
    if (seen.has(words)) families.set(words, shown);
    seen.add(words);
  }
  return { list, names, families };
}

/**
 * Names models the way their providers do, so a new model needs nothing here. An ID its provider
 * lists gets the listed name. One it doesn't is tried without its trailing settings, if those are
 * ones providers report, then as a member of a family: an ID that begins with a name several
 * listed models share, such as Fusion. Anything else is tidied up as it is.
 */
export function modelNamer(lists: readonly ModelList[]): ModelNamer {
  const indexed = lists.map(indexList);
  const settings = new Set(lists.flatMap((list) => list.settings));
  const spellings = new Map<string, string>();
  for (const { names } of indexed) {
    for (const name of names.values()) {
      const words = wordsOf(name);
      if (!spellings.has(words)) spellings.set(words, name);
    }
  }

  const listed = (from: readonly IndexedList[], id: string) => {
    for (let rest: string | undefined = id; rest !== undefined;) {
      for (const { names } of from) {
        const name = names.get(rest);
        if (name !== undefined) return name;
      }
      const [, base, setting]: RegExpMatchArray | [] = rest.match(SETTING) ?? [];
      rest = setting !== undefined && settings.has(setting) ? base : undefined;
    }
    return undefined;
  };
  const family = (from: readonly IndexedList[], id: string) => {
    const words = wordsOf(id);
    for (const { families } of from) {
      for (const [start, name] of families) {
        // A number next would be another version, not a setting.
        if (words.startsWith(`${start} `) && !/^\d/.test(words.slice(start.length + 1))) {
          return name;
        }
      }
    }
    return undefined;
  };

  const named = new Map<string, string>();
  return (model, provider = "") => {
    if (model === "") return "";
    const key = `${provider}\0${model}`;
    const known = named.get(key);
    if (known !== undefined) return known;
    const own = indexed.filter(
      ({ list }) => list.instanceId === provider || list.driver === provider,
    );
    const name =
      listed(own, model) ??
      listed(indexed, model) ??
      family(own.length > 0 ? own : indexed, model) ??
      displayName(model, own[0]?.list.driver ?? provider);
    const words = wordsOf(name);
    const shown = spellings.get(words) ?? name;
    spellings.set(words, shown);
    named.set(key, shown);
    return shown;
  };
}
