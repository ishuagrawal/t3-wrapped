import { Connection } from "@t3tools/client-runtime/connection";
import { ShellSnapshotLoader } from "@t3tools/client-runtime/state/shell";
import * as Layer from "effect/Layer";
import { Atom } from "effect/reactivity";

import * as Runtime from "../lib/runtime";
import * as ConnectionPlatform from "./platform";

const layerConnection = ShellSnapshotLoader.layer.pipe(
  Layer.provideMerge(Connection.layer),
  Layer.provideMerge(
    Layer.mergeAll(Runtime.layer, ConnectionPlatform.layer.pipe(Layer.provide(Runtime.layer))),
  ),
);

export const connectionAtomRuntime = Atom.runtime(layerConnection);
