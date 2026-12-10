import { createEnvironmentSessionAtoms } from "@t3tools/client-runtime/state/session";

import { connectionAtomRuntime } from "../connection/runtime";

export const environmentSession = createEnvironmentSessionAtoms(connectionAtomRuntime);
