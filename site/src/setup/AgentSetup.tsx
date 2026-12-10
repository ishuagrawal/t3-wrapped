import { T } from "@t3-wrapped/text";
import {
  ArrowUpRightIcon,
  CheckIcon,
  CircleDashedIcon,
  LoaderCircleIcon,
  type LucideIcon,
  TriangleAlertIcon,
} from "lucide-react";

import { WrappedNudge } from "../story/controls";
import { cn } from "../t3code/lib/utils";
import type { AgentLink } from "./agentPairing";

const HOSTED_APP = "https://app.t3.codes";

/**
 * What the visitor's T3 Code agent is asked to do. It goes in a prompt link, which only opens a
 * draft, so the visitor reads it before sending. The agent makes read-only pairing links with
 * T3 Code's own command and opens this page with them; the page then reads T3 Code directly.
 *
 * Each rule here covers a way it has failed: `t3` run inside a git worktree sees only that
 * worktree's server, `t3 pair` works only on the computer it runs on, a machine's LAN address
 * isn't reachable from an https page, Safari blocks plain http outright, a tunnel left in the
 * foreground never hands the agent its shell back, and a code is spent by whatever opens it first.
 */
export function agentSetupPrompt(site: string): string {
  return [
    `Connect my T3 Wrapped (${site}) to T3 Code on this computer and on all my other computers, in one go.`,
    "",
    "It only reads, and nothing is uploaded: the page reads T3 Code directly in my browser. Don't install, start or change anything. Don't ask me questions unless something is blocked; make every link, then open one address.",
    "",
    "1. Find my computers:",
    `   - Linked computers: run \`cd ~ && t3 environment list --json\` (PowerShell: \`Set-Location ~; t3 environment list --json\`; find t3 as in step 2). Every entry with \`status: "reachable"\` is mine. Note its \`environmentId\`, its \`label\` and its https:// address from \`urls\` (*.t3coderelay.com, *.ts.net or any https:// origin).`,
    "   - SSH computers: any I name, plus clearly personal hosts in ~/.ssh/config (skip wildcards, code hosts like github.com, and work/production/shared servers; if unsure, skip it and name it in your reply).",
    "   - A computer in both lists counts once. Prefer its linked https:// address, which needs no SSH tunnel.",
    "",
    "2. This computer: run this yourself from my home folder (not a git worktree):",
    '   cd ~ && t3 pair --scope orchestration:read --scope diagnostics:read --ttl 15m --label "T3 Wrapped"',
    '   On Windows PowerShell, use `Set-Location ~;` instead of `cd ~ &&`. If t3 isn\'t on PATH, try "$T3CODE_CLI_PATH" (PowerShell: $env:T3CODE_CLI_PATH), ~/.t3/bin/t3 (Windows: %USERPROFILE%\\.t3\\bin\\t3.cmd), or the newest t3 under ~/.t3/runtime/versions/.',
    '   Read the port from "Pairing URL:" (or ~/.t3/userdata/server-runtime.json) and the token from "Token:". Link: http://127.0.0.1:<port>/pair#token=<token>, even if "Pairing URL:" shows another address.',
    "",
    "3. Each linked computer with an https:// address:",
    "   - If you can also reach it over SSH, run the same t3 pair command there as in step 4. It's faster, and needs no helper or tunnel.",
    '   - Otherwise start one small helper agent there, since t3 pair only works on the computer it runs on (you may do this without asking): call `t3_project_list` with its `environmentId` and pick the "No project" project (or any), then call `delegate_task` with `target.environmentId` and `target.projectId` (call `orchestrator_capabilities` with its `environmentId` first to pick an available provider/model, or omit `target.model` to inherit). Brief it to run the same t3 pair command once from the home folder (give it the full command, its PowerShell form and the t3 fallback paths), change nothing, spawn nothing, and reply with only the "Pairing URL:", "Token:" and "Expires:" lines. Start all helpers at once. If delegating fails or the link is read-only, skip that computer and name it in your reply.',
    '   - Link: <its https origin from step 1>/pair#token=<token>. Never use the address in a remote "Pairing URL:"; it is usually a LAN or loopback address this computer can\'t reach.',
    "",
    "4. Each remaining SSH computer:",
    "   - Run the same t3 pair command with `ssh -T -o BatchMode=yes -o ConnectTimeout=5 <host> ...`. Non-interactive SSH has a minimal PATH, so also check ~/.t3/bin/t3 and ~/.t3/runtime/versions/ (Windows: %USERPROFILE%\\.t3\\bin\\t3.cmd). If T3 Code isn't installed, isn't running or doesn't match its t3, skip it.",
    '   - Read its port (from "Pairing URL:" or ~/.t3/userdata/server-runtime.json there) and token, then open an auto-closing 15-minute loopback tunnel on a free local port:',
    "     - macOS/Linux: ssh -f -T -S none -o BatchMode=yes -o ConnectTimeout=5 -o ExitOnForwardFailure=yes -o RemoteCommand=none -L 127.0.0.1:<free port>:127.0.0.1:<its port> <host> sleep 900 </dev/null >/dev/null 2>&1",
    "     - Windows (PowerShell): Start-Process -WindowStyle Hidden ssh -ArgumentList '-T','-S','none','-o','BatchMode=yes','-o','ConnectTimeout=5','-o','ExitOnForwardFailure=yes','-o','RemoteCommand=none','-L','127.0.0.1:<free port>:127.0.0.1:<its port>','<host>','sleep 900'",
    '     (If the remote computer runs Windows, replace `sleep 900` with `powershell -Command "Start-Sleep 900"`.)',
    "   - Link: http://127.0.0.1:<free port>/pair#token=<token>.",
    "",
    "5. Build one address: once every helper has replied, percent-encode each link with a script (`node`, `python3`, or PowerShell `[uri]::EscapeDataString`) and join them, one `pair=` per computer:",
    `   ${site}/#pair=<encoded link>&pair=<encoded link>`,
    "   Always quote it in shell commands so `&` isn't split.",
    "",
    "6. Open it exactly once, right away (codes expire in 15 minutes), in my default browser, never Safari (it blocks local links):",
    "   - macOS: read the default https handler (`defaults read com.apple.LaunchServices/com.apple.launchservices.secure LSHandlers`). If it explicitly names a non-Safari browser, run `open '<address>'`. Otherwise use a running non-Safari browser (Chrome, Arc, Brave, Dia, Edge, Firefox, Vivaldi) with `open -a \"<App>\" '<address>'`, or `open -a \"Google Chrome\" '<address>'` if installed.",
    '   - Windows: `Start-Process \'<address>\'` (cmd: `start "" "<address>"`). Linux: `xdg-open \'<address>\'` (WSL: `wslview \'<address>\'` or `cmd.exe /c start "" "<address>"`).',
    "   Each code works only once, and opening the page uses it. Never fetch, preview or reopen the same address. If I need it again, make fresh codes for every computer and build a new address.",
    "",
    "7. Reply with the address (it only works in a browser on this computer, and can be pasted into Wrapped's setup box if it didn't open by itself), the computers it includes, and any you skipped and why.",
  ].join("\n");
}

/** A T3 Code prompt link: it opens a draft and never sends it. */
export function agentSetupLink(site: string): string {
  const url = new URL("/new", HOSTED_APP);
  url.searchParams.set("prompt", agentSetupPrompt(site));
  return url.toString();
}

/** Opens T3 Code with the setup prompt drafted; nothing runs until the visitor sends it. */
export function WrappedAgentSetupLink({ className }: { readonly className?: string }) {
  return (
    <a
      data-wrapped-button="primary"
      data-size="lg"
      className={className}
      href={agentSetupLink(window.location.origin)}
      target="_blank"
      rel="noreferrer"
    >
      <T>Ask your T3 agent</T>
      <WrappedNudge>
        <ArrowUpRightIcon className="rtl:-scale-x-100" />
      </WrappedNudge>
    </a>
  );
}

/** The address a link reaches, which names its computer until that answers. Never its code. */
const addressOf = (link: string) => URL.parse(link)?.host ?? "";

const LINK_ICON = {
  waiting: CircleDashedIcon,
  connecting: LoaderCircleIcon,
  connected: CheckIcon,
  failed: TriangleAlertIcon,
} satisfies Record<AgentLink["status"], LucideIcon>;

/** The agent's links as they connect, in the cover's own place for what to do next. */
export function WrappedAgentProgress({ links }: { readonly links: readonly AgentLink[] }) {
  return (
    <div data-setup-item="" role="status">
      <p className="max-w-[34ch] text-base leading-snug font-medium text-balance text-(--w-muted) sm:text-lg">
        {links.length > 1 ? (
          <T>Connecting to T3 Code on your computers…</T>
        ) : (
          <T>Connecting to T3 Code…</T>
        )}
      </p>
      {links.length > 1 ? (
        <ul className="mt-5 flex flex-col gap-2 font-mono text-xs text-(--w-fg)">
          {links.map(({ link, label, status }) => {
            const Icon = LINK_ICON[status];
            return (
              <li
                key={link}
                className={cn("flex items-center gap-2.5", status === "waiting" && "opacity-55")}
              >
                <Icon
                  aria-hidden="true"
                  className={cn(
                    "size-3.5 shrink-0 text-(--w-accent)",
                    status === "connecting" && "animate-spin",
                    status === "failed" && "text-red-400",
                  )}
                />
                <span className="truncate">{label ?? addressOf(link)}</span>
                <span className="text-(--w-muted)">
                  {status === "connected" ? (
                    <T>Connected</T>
                  ) : status === "failed" ? (
                    <T>Couldn't connect</T>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
      <p className="mt-5 font-mono text-2xs leading-relaxed text-(--w-muted)">
        <T>If your browser asks to reach apps or devices near you, choose Allow.</T>
      </p>
    </div>
  );
}

/** The agent's links that didn't work, and why. Spans only, for a cover's footnote paragraph. */
export function WrappedAgentFailures({
  links,
  onRetry,
  onDismiss,
}: {
  readonly links: readonly AgentLink[];
  readonly onRetry: () => void;
  readonly onDismiss: () => void;
}) {
  const failed = links.filter(({ status }) => status === "failed");
  if (failed.length === 0) return null;
  const action =
    "text-(--w-fg) underline decoration-(--w-faint) underline-offset-2 hover:decoration-(--w-fg)";
  return (
    <span role="alert" className="flex flex-col gap-1.5 text-xs leading-relaxed">
      {failed.map(({ link, error }) => (
        <span key={link} className="text-pretty text-red-400">
          {error}
        </span>
      ))}
      <span className="flex gap-4 font-mono text-2xs">
        <button type="button" className={action} onClick={onRetry}>
          <T>Try again</T>
        </button>
        <button type="button" className={action} onClick={onDismiss}>
          <T>Dismiss</T>
        </button>
      </span>
    </span>
  );
}
