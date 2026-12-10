/**
 * The site's copy is English only. These keep the names the T3 Code app uses to mark text for
 * translation, so its code and Wrapped's read the same, and simply give the English back.
 */
import type { ReactNode } from "react";

type Value = string | number | Readonly<Record<string, string | number | undefined>>;

export interface Text {
  (text: string): string;
  (text: TemplateStringsArray, ...values: readonly Value[]): string;
  (options: { readonly context: string }): (
    text: TemplateStringsArray,
    ...values: readonly Value[]
  ) => string;
}

const join = (text: TemplateStringsArray, values: readonly Value[]) =>
  text.reduce((joined, part, index) => {
    const value = values[index - 1];
    return `${joined}${typeof value === "object" ? Object.values(value)[0] : value}${part}`;
  });

function write(
  text: string | TemplateStringsArray | { readonly context: string },
  ...values: readonly Value[]
) {
  if (typeof text === "string") return text;
  if ("raw" in text) return join(text, values);
  return (parts: TemplateStringsArray, ...rest: readonly Value[]) => join(parts, rest);
}

/** Text held in a constant; `${{ name: value }}` puts in the value. */
export const msg = write as Text;

export type Resolve = (text: string) => string;
export const resolveText: Resolve = (text) => text;

export const useGT = () => msg;
export const useMessages = () => resolveText;
export const useLocale = () => "en";

export const T = ({ children }: { readonly children: ReactNode }) => children;
export const Var = ({ children }: { readonly children: ReactNode }) => children;
export const Plural = ({
  n,
  one,
  children,
}: {
  readonly n: number;
  readonly one: ReactNode;
  readonly children: ReactNode;
}) => (n === 1 ? one : children);
