import { describe, expect, it } from "vite-plus/test";

import { readAgentPairingLinks } from "./wrappedAgentPairing";
import { agentSetupLink, agentSetupPrompt } from "./wrappedAgentSetup";

const SITE = "https://t3-wrapped.vercel.app";

describe("agent setup prompt", () => {
  const prompt = agentSetupPrompt(SITE);

  it("fits in a T3 Code prompt link", () => {
    // T3 Code refuses prompt links over 8,000 characters (PROMPT_LINK_MAX_PROMPT_LENGTH).
    expect(prompt.length).toBeLessThan(8000);
    const link = new URL(agentSetupLink(SITE));
    expect(link.origin + link.pathname).toBe("https://app.t3.codes/new");
    expect(link.searchParams.get("prompt")).toBe(prompt);
  });

  it("asks for a read-only link that outlasts setting up several computers", () => {
    // From the home folder: in a linked worktree, t3 pair looks only for that worktree's server.
    expect(prompt).toContain("cd ~ && t3 pair ");
    expect(prompt).toContain("--scope orchestration:read --scope diagnostics:read --ttl 15m");
    expect(prompt.match(/--scope \S+/gu)).toHaveLength(2);
    for (const path of ["$T3CODE_CLI_PATH", "~/.t3/bin/t3", "~/.t3/runtime/versions/"]) {
      expect(prompt).toContain(path);
    }
  });

  it("opens tunnels that can't hang the agent and close by themselves", () => {
    const tunnel = prompt.split("\n").find((line) => line.includes("ssh -f"))!;
    for (const part of [
      "-T",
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
    expect(prompt).toContain("Start-Process -WindowStyle Hidden ssh");
    expect(prompt).toContain("Start-Sleep 900");
  });

  it("never asks for another environment's access", () => {
    expect(prompt).not.toMatch(/peerLinksPair|delegate_task|environment link\b/u);
  });

  it("opens one address for every computer, in the current non-Safari browser across OSes", () => {
    const address = prompt
      .split("\n")
      .find((line) => line.includes(`${SITE}/#pair=`))!
      .trim();
    expect(readAgentPairingLinks(new URL(address).hash)).toHaveLength(1);
    expect(address.match(/pair=/gu)).toHaveLength(2);
    expect(prompt).toContain("open '<address>'");
    expect(prompt).toContain('open -a "Google Chrome"');
    expect(prompt).toContain("Start-Process '<address>'");
    expect(prompt).toContain("xdg-open '<address>'");
    expect(prompt).toContain("Safari blocks these links");
  });
});
