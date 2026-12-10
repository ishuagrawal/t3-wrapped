import type { AuthEnvironmentScope } from "./auth.ts";

/** T3 Code checks some methods' scopes before sending them; Wrapped calls none of those. */
export type ClientGuardedRpcTag = never;

export function clientRpcRequiredScopes(
  _method: string,
  _input: unknown,
): readonly AuthEnvironmentScope[] {
  return [];
}
