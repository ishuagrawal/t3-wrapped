import { describe, expect, it } from "vite-plus/test";

import { readAgentPairingLinks } from "./agentPairing";
import { agentSetupLink, agentSetupPrompt } from "./AgentSetup";

const SITE = "https://t3-wrapped.vercel.app";

describe("agent setup prompt", () => {
  const prompt = agentSetupPrompt(SITE);
  /** The numbered step `n`, up to the next one. */
  const step = (n: number) => prompt.split(/^(?=\d\. )/mu)[n]!;

  it("fits in a T3 Code prompt link", () => {
    // T3 Code refuses prompt links over 8,000 characters (PROMPT_LINK_MAX_PROMPT_LENGTH).
    expect(prompt.length).toBeLessThan(8000);
    const link = new URL(agentSetupLink(SITE));
    expect(link.origin + link.pathname).toBe("https://app.t3.codes/new");
    expect(link.searchParams.get("prompt")).toBe(prompt);
  });

  it("connects every computer in one go, without stopping to ask", () => {
    expect(prompt.split("\n")[0]).toBe(
      `Connect my T3 Wrapped (${SITE}) to T3 Code on this computer and on all my other computers, in one go.`,
    );
    expect(prompt).toContain("Don't ask me questions unless something is blocked");
    expect(prompt).toContain("Don't install, start or change anything.");
    expect(prompt.match(/^\d\. /gmu)).toEqual(["1. ", "2. ", "3. ", "4. ", "5. ", "6. ", "7. "]);
  });

  it("finds linked computers and SSH hosts, counting one in both lists once", () => {
    const find = step(1);
    // From the home folder: in a linked worktree, t3 looks only at that worktree's server.
    expect(find).toContain("cd ~ && t3 environment list --json");
    expect(find).toContain("Set-Location ~; t3 environment list --json");
    expect(find).toContain('status: "reachable"');
    for (const field of ["environmentId", "label", "urls"]) expect(find).toContain(`\`${field}\``);
    expect(find).toContain("*.t3coderelay.com, *.ts.net or any https:// origin");
    expect(find).toContain("~/.ssh/config");
    expect(find).toContain("work/production/shared servers");
    expect(find).toMatch(/in both lists counts once.*https:\/\//u);
  });

  it("asks for a read-only link that outlasts setting up several computers", () => {
    expect(step(2)).toContain("cd ~ && t3 pair ");
    expect(step(2)).toContain("--scope orchestration:read --scope diagnostics:read --ttl 15m");
    expect(prompt.match(/--scope \S+/gu)).toHaveLength(2);
    expect(prompt).not.toMatch(/:(?:write|operate|admin)\b/u);
    for (const path of ["$T3CODE_CLI_PATH", "~/.t3/bin/t3", "~/.t3/runtime/versions/"]) {
      expect(step(2)).toContain(path);
    }
    expect(step(2)).toContain("http://127.0.0.1:<port>/pair#token=<token>");
  });

  it("never links environments or asks one for another's access", () => {
    expect(prompt).not.toMatch(/peerLinksPair|environment link\b|t3_environment_link\b/u);
  });

  it("pairs a linked computer over SSH when it can, and through a helper there when it can't", () => {
    const linked = step(3);
    const [ssh, helper, link] = linked.split("\n").slice(1);
    expect(ssh).toContain("also reach it over SSH");
    expect(ssh).toContain("step 4");
    for (const part of [
      "without asking",
      "`t3_project_list` with its `environmentId`",
      '"No project"',
      "`delegate_task` with `target.environmentId` and `target.projectId`",
      "`orchestrator_capabilities` with its `environmentId` first",
      "or omit `target.model` to inherit",
      "spawn nothing",
      "Start all helpers at once",
      "read-only, skip that computer and name it",
    ]) {
      expect(helper).toContain(part);
    }
    expect(link).toContain("<its https origin from step 1>/pair#token=<token>");
    expect(link).toContain('Never use the address in a remote "Pairing URL:"');
    expect(prompt).toContain("once every helper has replied");
  });

  it("opens tunnels that can't hang the agent and close by themselves", () => {
    expect(step(4)).toContain("ssh -T -o BatchMode=yes -o ConnectTimeout=5 <host>");
    const tunnel = step(4)
      .split("\n")
      .find((line) => line.includes("ssh -f"))!;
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
    expect(step(4)).toContain("Start-Process -WindowStyle Hidden ssh");
    expect(step(4)).toContain("Start-Sleep 900");
  });

  it("builds one address for every computer", () => {
    const address = step(5)
      .split("\n")
      .find((line) => line.includes(`${SITE}/#pair=`))!
      .trim();
    expect(readAgentPairingLinks(new URL(address).hash)).toHaveLength(1);
    expect(address.match(/pair=/gu)).toHaveLength(2);
    expect(step(5)).toContain("[uri]::EscapeDataString");
    expect(step(5)).toContain("quote it");
  });

  it("opens it once, in the default browser across OSes, never Safari", () => {
    const open = step(6);
    expect(open).toContain("exactly once, right away");
    expect(open).toContain("never Safari");
    // A Mac whose default was never changed lists no https handler, and `open` there means Safari.
    expect(open).toContain("If it explicitly names a non-Safari browser, run `open '<address>'`.");
    expect(open).toContain('open -a "Google Chrome"');
    expect(open).toContain("Start-Process '<address>'");
    expect(open).toContain("xdg-open '<address>'");
    expect(open).toContain("wslview '<address>'");
  });

  it("warns that opening the address spends its codes", () => {
    expect(step(6)).toContain("Each code works only once, and opening the page uses it.");
    expect(step(6)).toContain("Never fetch, preview or reopen the same address.");
    expect(step(6)).toContain("make fresh codes for every computer");
  });

  it("replies with the address and what it left out", () => {
    expect(step(7)).toContain("Wrapped's setup box");
    expect(step(7)).toContain("any you skipped and why");
  });
});
