import { describe, expect, it } from "vite-plus/test";

import { readAgentPairingLinks } from "./agentPairing";
import { agentSetupLink, agentSetupPrompt } from "./AgentSetup";

const SITE = "https://t3-wrapped.vercel.app";
const PAIR =
  'cd ~ && t3 pair --scope orchestration:read --scope diagnostics:read --ttl 15m --label "T3 Wrapped"';

describe("agent setup prompt", () => {
  const prompt = agentSetupPrompt(SITE);
  /** The numbered step `n`, up to the next one; 0 is everything before them. */
  const step = (n: number) => prompt.split(/^(?=\d\. )/mu)[n]!;

  it("fits in a T3 Code prompt link", () => {
    // T3 Code refuses prompt links over 8,000 characters (PROMPT_LINK_MAX_PROMPT_LENGTH).
    expect(prompt.length).toBeLessThan(8000);
    const link = new URL(agentSetupLink(SITE));
    expect(link.origin + link.pathname).toBe("https://app.t3.codes/new");
    expect(link.searchParams.get("prompt")).toBe(prompt);
  });

  it("names the site it came from, wherever it's served", () => {
    const other = agentSetupPrompt("https://example.test");
    expect(other).not.toContain(SITE);
    expect(other).not.toContain("{site}");
    expect(other.split("https://example.test")).toHaveLength(3);
  });

  it("connects every computer in one link, without stopping to ask", () => {
    expect(prompt.split("\n")[0]).toBe(
      `Connect my T3 Wrapped (${SITE}) to T3 Code on every computer I use, in one link.`,
    );
    expect(step(0)).toContain("Don't ask me questions unless something is blocked.");
    expect(step(0)).toContain("Don't install, start or change anything.");
    expect(prompt.match(/^\d\. /gmu)).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map((n) => `${n}. `));
  });

  it("only ever asks for read-only codes that outlast setting up several computers", () => {
    // The agent's own command, and the one its helpers are briefed with.
    expect(prompt.split(PAIR)).toHaveLength(3);
    expect(prompt.match(/--scope \S+/gu)).toHaveLength(4);
    expect(prompt).not.toMatch(/:(?:write|operate|admin)\b/u);
  });

  it("never links environments or asks one for another's access", () => {
    expect(prompt).not.toMatch(/peerLinksPair|environment link\b|t3_environment_link\b/u);
  });

  it("warns that opening the address spends its codes", () => {
    expect(step(0)).toContain("Each pairing code works once and lasts 15 minutes.");
    expect(step(0)).toContain("Never open, fetch, preview or reopen the same address.");
    expect(step(7)).toContain("Open it exactly once, right away");
    expect(step(7)).toContain("never Safari");
  });

  it("opens tunnels that can't hang the agent and close by themselves", () => {
    const tunnel = step(4)
      .split("\n")
      .find((line) => line.includes("ssh -f"))!;
    for (const part of [
      "-S none",
      "-o BatchMode=yes",
      "-o ConnectTimeout=5",
      "-o ExitOnForwardFailure=yes",
      "-o RemoteCommand=none",
      "127.0.0.1:<free port>:127.0.0.1:",
      "sleep 900",
      "</dev/null >/dev/null 2>&1",
    ]) {
      expect(tunnel).toContain(part);
    }
  });

  it("builds an address this page reads", () => {
    const address = step(6)
      .split("\n")
      .find((line) => line.includes(`${SITE}/#pair=`))!
      .trim();
    expect(readAgentPairingLinks(new URL(address).hash)).toHaveLength(1);
    expect(address.match(/pair=/gu)).toHaveLength(2);
  });
});
