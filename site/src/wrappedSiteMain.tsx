import { useAtomValue } from "@effect/atom-react";
import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import React, { useState } from "react";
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
import { WrappedSetupPanel, WrappedSiteDisclaimer, WrappedSiteNote } from "./wrappedSiteSetup";

function SiteWrappedPage() {
  const presentations = useAtomValue(environmentPresentations.presentationsAtom);
  const removeEnvironment = useAtomCommand(environmentCatalog.remove, { reportFailure: false });
  // A link T3 Code revoked or refuses never comes back by itself, so setup starts over.
  const refused = [...presentations]
    .filter(([, { connection }]) => connection.phase === "error")
    .map(([environmentId]) => environmentId);
  const connected = presentations.size > refused.length;
  const [settingUp, setSettingUp] = useState(false);
  return (
    <WrappedPage
      standalone={{
        coverAction: connected ? null : (
          <WrappedSetupPanel
            open={settingUp}
            onOpenChange={setSettingUp}
            reconnect={refused.length > 0}
            onPaired={(paired) => {
              for (const environmentId of refused) {
                if (environmentId !== paired) void removeEnvironment(environmentId);
              }
            }}
          />
        ),
        // While setting up, the panel carries this line so the cover fits short screens.
        coverNote: connected ? <WrappedSiteNote /> : null,
        walkthrough: !connected && settingUp,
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
