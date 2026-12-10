import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts";
import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { AsyncResult } from "effect/reactivity";
import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import ReactDOM from "react-dom/client";

import "@fontsource-variable/inter";
import "./t3code/index.css";

import { WrappedPage } from "./story/WrappedPage";
import { I18nProvider } from "./t3code/i18n/I18nProvider";
import { startI18n, whenLocaleReady } from "./t3code/i18n/runtime";
import { AppAtomRegistryProvider } from "./t3code/rpc/atomRegistry";
import { environmentCatalog } from "./t3code/connection/catalog";
import { environmentPresentations } from "./t3code/state/presentation";
import { useAtomCommand } from "./t3code/state/use-atom-command";
import { createAgentLinks, takeAgentLinks } from "./setup/agentPairing";
import { WrappedAgentFailures } from "./setup/AgentSetup";
import { createSnapshotCache, useSnapshots } from "./setup/snapshotCache";
import {
  useConnectAgentLink,
  WrappedSetupPanel,
  WrappedSiteDisclaimer,
  WrappedSiteMachines,
} from "./setup/SetupPanel";

const snapshotCache = createSnapshotCache();
const agentLinks = createAgentLinks();
// Before the router below is made, so it never sees these addresses.
takeAgentLinks(window, agentLinks.add);

function SiteWrappedPage() {
  const presentations = useAtomValue(environmentPresentations.presentationsAtom);
  const catalog = useAtomValue(environmentCatalog.catalogAtom);
  const removeEnvironment = useAtomCommand(environmentCatalog.remove, { reportFailure: false });
  const snapshots = useSnapshots(snapshotCache);
  const hasSnapshot = (environmentId: EnvironmentId) =>
    [...(snapshots?.values() ?? [])].some((year) => year.has(environmentId));
  // A link T3 Code revoked or refuses never comes back by itself; pairing that machine again mends it.
  const machines = [...presentations].map(([environmentId, { entry, connection }]) => ({
    environmentId,
    label: entry.target.label,
    refused: connection.phase === "error",
  }));
  // What a refused computer last reported still makes a story, so only one with nothing needs setup.
  const connected = machines.some(
    ({ environmentId, refused }) => !refused || hasSnapshot(environmentId),
  );

  const links = useSyncExternalStore(agentLinks.subscribe, agentLinks.getSnapshot);
  const connecting = links.some(({ status }) => status === "waiting" || status === "connecting");
  const connectLink = useConnectAgentLink({ only: links.length === 1 && !connected });
  // The saved computers decide whether a link is new or renews one, so the links wait for them.
  // Saved computers that can't be read never arrive; pairing then fails with the reason.
  const catalogRead =
    AsyncResult.isFailure(catalog) || AsyncResult.getOrElse(catalog, () => null)?.isReady === true;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- connects links that arrive through the page's address
  useEffect(() => {
    if (!catalogRead || !connecting) return;
    void agentLinks.run(connectLink).then(() => {
      setSettingUp(false);
      setAdding(null);
    });
  }, [catalogRead, connecting, connectLink]);
  const agentFailures =
    !connecting && links.some(({ status }) => status === "failed") ? (
      <WrappedAgentFailures
        links={links}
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
  return (
    <WrappedPage
      standalone={{
        // While links connect, this also holds back Start: the story would miss their computers.
        coverAction:
          !connected || adding !== null || connecting ? (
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
            />
          ) : null,
        // While setting up, the panel carries this line so the cover fits short screens.
        coverNote: ({ cachedAt, missing }) =>
          connected && adding === null && !connecting ? (
            <>
              {agentFailures === null ? null : <span className="mb-5 block">{agentFailures}</span>}
              <WrappedSiteMachines
                machines={machines.map((machine) => ({
                  ...machine,
                  cachedAt: cachedAt.get(machine.environmentId) ?? null,
                }))}
                missing={missing}
                addRef={addButton}
                onAdd={() => setAdding("choice")}
                onRemove={(environmentId) =>
                  void removeEnvironment(environmentId).then(() =>
                    snapshotCache.forget(environmentId),
                  )
                }
              />
            </>
          ) : null,
        walkthrough: stepsOpen,
        coverFooter: <WrappedSiteDisclaimer />,
        snapshots: { saved: snapshots, save: snapshotCache.save },
      }}
    />
  );
}

const rootRoute = createRootRoute({ component: Outlet });
const router = createRouter({
  history: createHashHistory(),
  routeTree: rootRoute.addChildren([
    createRoute({ getParentRoute: () => rootRoute, path: "/", component: SiteWrappedPage }),
  ]),
});

startI18n();

void whenLocaleReady().then(() => {
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      <I18nProvider>
        <AppAtomRegistryProvider>
          <RouterProvider router={router} />
        </AppAtomRegistryProvider>
      </I18nProvider>
    </React.StrictMode>,
  );
});
