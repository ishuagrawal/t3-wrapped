import { EnvironmentId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { siteMachines } from "./machines";

const LAPTOP = EnvironmentId.make("env-laptop");
const DESKTOP = EnvironmentId.make("env-desktop");

const presentation = (label: string, phase: "connected" | "connecting" | "error") => ({
  entry: { target: { label } },
  connection: { phase },
});

describe("siteMachines", () => {
  it("lists connected computers first, then the ones it only has snapshots of", () => {
    expect(
      siteMachines(
        new Map([[DESKTOP, presentation("Mac mini", "connecting")]]),
        new Map([[LAPTOP, { label: "MacBook Pro" }]]),
      ),
    ).toEqual([
      { environmentId: DESKTOP, label: "Mac mini", status: "live" },
      { environmentId: LAPTOP, label: "MacBook Pro", status: "disconnected" },
    ]);
  });

  it("lists a computer that connects again once, by its name now", () => {
    expect(
      siteMachines(
        new Map([[LAPTOP, presentation("Studio", "connected")]]),
        new Map([[LAPTOP, { label: "MacBook Pro" }]]),
      ),
    ).toEqual([{ environmentId: LAPTOP, label: "Studio", status: "live" }]);
  });

  it("tells a computer that refuses this page from one that was disconnected", () => {
    expect(
      siteMachines(new Map([[LAPTOP, presentation("MacBook Pro", "error")]]), new Map()),
    ).toEqual([{ environmentId: LAPTOP, label: "MacBook Pro", status: "refused" }]);
  });
});
