import { useAtomValue } from "@effect/atom-react";
import { createEnvironmentProjectAtoms } from "@t3tools/client-runtime/state/project-entities";

import { environmentCatalog } from "../connection/catalog";
import { serverEnvironment } from "./server";
import { environmentSnapshotAtom } from "./shell";

const environmentProjects = createEnvironmentProjectAtoms({
  catalogValueAtom: environmentCatalog.catalogValueAtom,
  snapshotAtom: environmentSnapshotAtom,
  serverConfigValueAtom: serverEnvironment.configValueAtom,
});

/** Every project on every connected computer. */
export function useProjects() {
  return useAtomValue(environmentProjects.projectsAtom);
}
