import { T } from "gt-react";
import {
  ArrowUpRightIcon,
  CheckIcon,
  CircleDashedIcon,
  LoaderCircleIcon,
  type LucideIcon,
  TriangleAlertIcon,
} from "lucide-react";

import { WrappedNudge } from "./components/wrapped/WrappedControls";
import { cn } from "./lib/utils";
import type { AgentLink } from "./wrappedAgentPairing";

const HOSTED_APP = "https://app.t3.codes";

/**
 * What the visitor's T3 Code agent is asked to do. It goes in a prompt link, which only opens a
 * draft, so the visitor reads it before sending. The agent makes read-only pairing links with
 * T3 Code's own command and opens this page with them; the page then reads T3 Code directly.
 *
 * Each rule here covers a way it has failed: `t3 pair` finds no server from inside a git worktree,
 * a machine's LAN address isn't reachable from an https page, Safari blocks plain http outright,
 * and a tunnel left in the foreground never hands the agent its shell back.
 */
export function agentSetupPrompt(site: string): string {
  return [
    `Connect my T3 Wrapped (${site}) to T3 Code on this computer and on my other computers.`,
    "",
    "It only reads, and nothing is uploaded: the page reads T3 Code directly in my browser. Run these commands yourself instead of delegating them, and don't install, start or change anything.",
    "",
    "1. Make a one-time link for this computer, from my home folder:",
    '   cd ~ && t3 pair --scope orchestration:read --scope diagnostics:read --ttl 15m --label "T3 Wrapped"',
    '   If t3 isn\'t found, try "$T3CODE_CLI_PATH", ~/.t3/bin/t3 (Windows: %USERPROFILE%\\.t3\\bin\\t3.cmd), or the newest t3 in ~/.t3/runtime/versions/.',
    '   Take the port and token from its "Pairing URL:" line. The link is http://127.0.0.1:<port>/pair#token=<token>, even if that line shows another address.',
    "",
    "2. Make one for each of my other computers you can reach over SSH: the hosts in ~/.ssh/config and any I name, but not code hosts like github.com or servers that aren't mine.",
    "   - Run the same t3 pair command there, with ssh -o BatchMode=yes -o ConnectTimeout=5. If it fails because T3 Code isn't installed, isn't running or doesn't match its t3, skip that computer.",
    '   - Take its port and token from the "Pairing URL:" line (the port is also in ~/.t3/userdata/server-runtime.json there). Then open a tunnel that closes by itself, on a free port here:',
    "     ssh -f -o BatchMode=yes -o ExitOnForwardFailure=yes -o RemoteCommand=none -L <free port>:127.0.0.1:<its port> <host> sleep 900 </dev/null >/dev/null 2>&1",
    "   - The link is http://127.0.0.1:<free port>/pair#token=<token>.",
    "   - If `t3 environment list --json` here lists an https address for that computer (*.t3coderelay.com or *.ts.net), use that in the link and skip the tunnel.",
    "",
    "3. Percent-encode each link and put them all in one address:",
    `   ${site}/#pair=<encoded link>&pair=<encoded link>`,
    '   Open it once, within 15 minutes, in Chrome, since Safari blocks these links: open -a "Google Chrome" "<address>" on macOS, start "" chrome "<address>" on Windows, google-chrome "<address>" on Linux.',
    "",
    "4. Reply with that address, in case my browser didn't show it. It only works in a browser on this computer. Name any computer you skipped and why, so I can add it myself.",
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
