import { useAtomValue } from "@effect/atom-react";
import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import React, { useRef, useState } from "react";
import ReactDOM from "react-dom/client";

import "@fontsource-variable/inter";
import "./index.css";

import { WrappedPage } from "./components/wrapped/WrappedPage";
import { I18nProvider } from "./i18n/I18nProvider";
import { startI18n, whenLocaleReady } from "./i18n/runtime";
import { AppAtomRegistryProvider } from "./rpc/atomRegistry";
import { environmentCatalog } from "./connection/catalog";
import { environmentPresentations } from "./state/presentation";
import { useAtomCommand } from "./state/use-atom-command";
import {
  WrappedSetupPanel,
  WrappedSiteDisclaimer,
  WrappedSiteMachines,
  type WrappedSiteMachine,
} from "./wrappedSiteSetup";

function SiteWrappedPage() {
  const presentations = useAtomValue(environmentPresentations.presentationsAtom);
  const removeEnvironment = useAtomCommand(environmentCatalog.remove, { reportFailure: false });
  // A link T3 Code revoked or refuses never comes back by itself; pairing that machine again mends it.
  const machines: WrappedSiteMachine[] = [...presentations].map(
    ([environmentId, { entry, connection }]) => ({
      environmentId,
      label: entry.target.label,
      refused: connection.phase === "error",
    }),
  );
  const reading = new Map(
    machines
      .filter(({ refused }) => !refused)
      .map(({ environmentId, label }) => [environmentId, label]),
  );
  const connected = reading.size > 0;
  const [settingUp, setSettingUp] = useState(false);
  const [adding, setAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const stopAdding = () => {
    setAdding(false);
    requestAnimationFrame(() => addButton.current?.focus({ preventScroll: true }));
  };
  return (
    <WrappedPage
      standalone={{
        coverAction: !connected ? (
          <WrappedSetupPanel
            open={settingUp}
            onOpenChange={setSettingUp}
            reconnect={machines.length > 0}
            onPaired={(paired) => {
              // With nothing left working, setup starts over rather than keep dead links.
              for (const { environmentId } of machines) {
                if (environmentId !== paired) void removeEnvironment(environmentId);
              }
            }}
          />
        ) : adding ? (
          <WrappedSetupPanel
            open
            onOpenChange={(open) => {
              if (!open) stopAdding();
            }}
            connected={reading}
            onPaired={stopAdding}
          />
        ) : null,
        // While setting up, the panel carries this line so the cover fits short screens.
        coverNote:
          connected && !adding ? (
            <WrappedSiteMachines
              machines={machines}
              addRef={addButton}
              onAdd={() => setAdding(true)}
              onRemove={(environmentId) => void removeEnvironment(environmentId)}
            />
          ) : null,
        walkthrough: connected ? adding : settingUp,
        coverFooter: <WrappedSiteDisclaimer />,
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
