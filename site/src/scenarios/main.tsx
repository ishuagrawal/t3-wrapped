import { useState } from "react";
import ReactDOM from "react-dom/client";

import "@fontsource-variable/inter";
import "../t3code/index.css";

import { WrappedStory } from "../story/WrappedPage";
import { SCENARIOS, scenarioStory } from "./scenarios";

/**
 * Every slide against the awkward years in scenarios.ts: `scenarios.html` on the dev server, left
 * out of builds. The picked scenario stays in the address.
 */
function Scenarios() {
  const [id, setId] = useState(
    () => new URLSearchParams(location.search).get("scenario") ?? SCENARIOS[0]!.id,
  );
  const scenario = SCENARIOS.find((entry) => entry.id === id) ?? SCENARIOS[0]!;
  const bare = new URLSearchParams(location.search).has("bare");
  return (
    <>
      <WrappedStory
        key={scenario.id}
        live={scenarioStory(scenario)}
        pending={false}
        empty="unused"
        coverage={{ cachedAt: new Map(), missing: { names: [], unnamed: 0 } }}
        years={[2026]}
        year={2026}
        onYearChange={() => {}}
        doneMachines="[]"
      />
      {bare ? null : (
        <select
          aria-label="Scenario"
          value={scenario.id}
          onChange={(event) => {
            setId(event.target.value);
            history.replaceState(null, "", `?scenario=${event.target.value}`);
          }}
          className="fixed top-2 left-1/2 z-50 -translate-x-1/2 rounded-full border border-border bg-background px-3 py-1.5 text-xs"
        >
          {SCENARIOS.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.label}
            </option>
          ))}
        </select>
      )}
    </>
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(<Scenarios />);
