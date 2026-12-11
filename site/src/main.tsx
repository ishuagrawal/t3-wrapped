import { useAtomValue } from "@effect/atom-react";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts";
import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import ReactDOM from "react-dom/client";

import "@fontsource-variable/inter";
import "./t3code/index.css";

import { latestSnapshots } from "./story/stats/snapshots";
import { WrappedPage } from "./story/WrappedPage";
import { appAtomRegistry, AppAtomRegistryProvider } from "./t3code/rpc/atomRegistry";
import { disconnectEnvironments } from "./t3code/connection/disconnect";
import { deleteLegacyDatabases } from "./t3code/connection/legacyStorage";
import { environmentPresentations } from "./t3code/state/presentation";
import { createAgentLinks, takeAgentLinks } from "./setup/agentPairing";
import { WrappedAgentFailures } from "./setup/AgentSetup";
import { createAgentTries } from "./setup/agentTries";
import { siteMachines } from "./setup/machines";
import { createSnapshotCache, useSnapshots } from "./setup/snapshotCache";
import {
  useConnectAgentLink,
  WrappedSetupPanel,
  WrappedSiteDisclaimer,
  WrappedSiteMachines,
} from "./setup/SetupPanel";
import { applySystemTheme } from "./theme";

const snapshotCache = createSnapshotCache();
void snapshotCache.load();
const agentTries = createAgentTries(() => window.localStorage);
window.addEventListener("storage", agentTries.refresh);
const agentLinks = createAgentLinks((links) => {
  if (links.some(({ status }) => status === "failed")) agentTries.failed();
  else agentTries.connected();
});
takeAgentLinks(window, agentLinks.add);

/** Ends live access to computers. What they reported stays in the snapshot cache. */
const disconnect = (environmentIds: readonly EnvironmentId[] | "all") =>
  void runAtomCommand(appAtomRegistry, disconnectEnvironments, environmentIds);
deleteLegacyDatabases();
window.addEventListener("pagehide", () => disconnect("all"));

function SiteWrappedPage() {
  const presentations = useAtomValue(environmentPresentations.presentationsAtom);
  const snapshots = useSnapshots(snapshotCache);
  /** Computers on their way out, which nothing shows while their connections end. */
  const [removing, setRemoving] = useState<readonly EnvironmentId[]>([]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- forgets what a computer reported only once it can't report it again
  useEffect(() => {
    const gone = removing.filter((environmentId) => !presentations.has(environmentId));
    if (gone.length === 0) return;
    for (const environmentId of gone) void snapshotCache.forget(environmentId);
    setRemoving((current) => current.filter((environmentId) => !gone.includes(environmentId)));
  }, [removing, presentations]);
  const kept = latestSnapshots(snapshots);
  const machines = siteMachines(presentations, kept).filter(
    ({ environmentId }) => !removing.includes(environmentId),
  );
  // What a refused computer last reported still makes a story, so only one with nothing needs setup.
  const connected = machines.some(
    ({ environmentId, status }) => status !== "refused" || kept.has(environmentId),
  );

  const links = useSyncExternalStore(agentLinks.subscribe, agentLinks.getSnapshot);
  const connecting = links.some(({ status }) => status === "waiting" || status === "connecting");
  const connectLink = useConnectAgentLink({
    only: links.length === 1 && !machines.some(({ status }) => status === "live"),
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- connects links that arrive through the page's address
  useEffect(() => {
    if (!connecting) return;
    void agentLinks.run(connectLink).then(() => {
      setSettingUp(false);
      setAdding(null);
    });
  }, [connecting, connectLink]);
  const tries = useSyncExternalStore(agentTries.subscribe, agentTries.getSnapshot);
  const agentFailures =
    !connecting && links.some(({ status }) => status === "failed") ? (
      <WrappedAgentFailures
        links={links}
        help={
          connected ? { failed: tries.failed, onAddYourself: () => setAdding("steps") } : undefined
        }
        onRetry={agentLinks.retry}
        onDismiss={agentLinks.dismiss}
      />
    ) : null;

  const [settingUp, setSettingUp] = useState(false);
  /** Adding another computer: choosing how, or following the steps. */
  const [adding, setAdding] = useState<"choice" | "steps" | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const stopAdding = () => {
    if (adding === null) return;
    setAdding(null);
    requestAnimationFrame(() => addButton.current?.focus({ preventScroll: true }));
  };
  const stepsOpen = !connecting && (connected ? adding === "steps" : settingUp);
  // Whether there is a story to start or setup to do depends on what this browser saved.
  const waiting = snapshots === null && !connecting && presentations.size === 0;
  return (
    <WrappedPage
      standalone={{
        waiting,
        // While links connect, this also holds back Start: the story would miss their computers.
        coverAction:
          !waiting && (!connected || adding !== null || connecting) ? (
            <WrappedSetupPanel
              open={stepsOpen}
              onOpenChange={(open) => {
                if (connected) setAdding(open ? "steps" : "choice");
                else setSettingUp(open);
              }}
              reconnect={machines.length > 0}
              adding={connected}
              onDone={stopAdding}
              onAgentLinks={(pastedLinks) => {
                setSettingUp(false);
                setAdding(null);
                agentLinks.add(pastedLinks);
              }}
              agentLinks={connecting ? links : []}
              agentFailures={agentFailures}
              agentTries={tries}
              onAsk={agentTries.asked}
              onPaired={agentTries.connected}
            />
          ) : null,
        // While setting up, the panel carries this line so the cover fits short screens.
        coverNote: ({ cachedAt, missing }) =>
          connected && adding === null && !connecting ? (
            <>
              {agentFailures === null ? null : (
                <span className="mb-5 block max-w-[52ch]">{agentFailures}</span>
              )}
              <WrappedSiteMachines
                machines={machines.map((machine) => ({
                  ...machine,
                  cachedAt: cachedAt.get(machine.environmentId) ?? null,
                }))}
                missing={missing}
                addRef={addButton}
                onAdd={() => setAdding("choice")}
                onRemove={(environmentId) => {
                  if (!presentations.has(environmentId)) {
                    void snapshotCache.forget(environmentId);
                    return;
                  }
                  setRemoving((current) => [...current, environmentId]);
                  disconnect([environmentId]);
                }}
                onDisconnect={() => {
                  disconnect("all");
                  // The button goes with the last connection, so keys need somewhere to land.
                  addButton.current?.focus({ preventScroll: true });
                }}
              />
            </>
          ) : null,
        walkthrough: stepsOpen,
        coverFooter: <WrappedSiteDisclaimer />,
        snapshots: { saved: snapshots, save: snapshotCache.save },
        // Links still connecting may need the key that goes with the last connection.
        onFinished: connecting ? undefined : disconnect,
      }}
    />
  );
}

applySystemTheme();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <AppAtomRegistryProvider>
      <SiteWrappedPage />
    </AppAtomRegistryProvider>
  </React.StrictMode>,
);
