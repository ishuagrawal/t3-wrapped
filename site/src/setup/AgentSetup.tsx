import { T } from "@t3-wrapped/text";
import {
  ArrowUpRightIcon,
  CheckIcon,
  CircleDashedIcon,
  LoaderCircleIcon,
  type LucideIcon,
  PowerIcon,
  TriangleAlertIcon,
} from "lucide-react";

import type { ReactNode } from "react";

import { WrappedNudge } from "../story/controls";
import { cn } from "../t3code/lib/utils";
import agentPrompt from "./agentPrompt.txt?raw";
import type { AgentLink } from "./agentPairing";

const HOSTED_APP = "https://app.t3.codes";

/**
 * What the visitor's T3 Code agent is asked to do. It goes in a prompt link, which only opens a
 * draft, so the visitor reads it before sending. The agent makes read-only pairing links with
 * T3 Code's own command and opens this page with them; the page then reads T3 Code directly.
 *
 * Each rule in it covers a way it has failed: `t3` run inside a git worktree sees only that
 * worktree's server, `t3 pair` works only on the computer it runs on, a machine's LAN address
 * isn't reachable from an https page, Safari blocks plain http outright, a tunnel left in the
 * foreground never hands the agent its shell back, and a code is spent by whatever opens it first.
 */
export const agentSetupPrompt = (site: string) => agentPrompt.trim().replaceAll("{site}", site);

/** A T3 Code prompt link: it opens a draft and never sends it. */
export function agentSetupLink(site: string): string {
  const url = new URL("/new", HOSTED_APP);
  url.searchParams.set("prompt", agentSetupPrompt(site));
  return url.toString();
}

/** Opens T3 Code with the setup prompt drafted; nothing runs until the visitor sends it. */
export function WrappedAgentSetupLink({
  look = "primary",
  again = false,
  onAsk,
}: {
  readonly look?: "primary" | "quiet";
  /** It has been asked before. */
  readonly again?: boolean;
  readonly onAsk: () => void;
}) {
  return (
    <a
      data-wrapped-button={look}
      data-size="lg"
      href={agentSetupLink(window.location.origin)}
      target="_blank"
      rel="noreferrer"
      onClick={onAsk}
    >
      {again ? <T>Ask your T3 agent again</T> : <T>Ask your T3 agent</T>}
      <WrappedNudge>
        <ArrowUpRightIcon className="rtl:-scale-x-100" />
      </WrappedNudge>
    </a>
  );
}

/** What to check once asking the agent has failed: first the computers, then another way in. */
export function WrappedAgentHelp({
  failed,
  children,
}: {
  readonly failed: number;
  /** What went wrong, where that's known. */
  readonly children?: ReactNode;
}) {
  return (
    <div
      role="status"
      data-setup-item=""
      data-site-machines-tip=""
      className="flex w-fit max-w-full gap-3 py-3 ps-3.5 pe-5"
    >
      <PowerIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-(--w-accent)" />
      <div className="flex max-w-[46ch] flex-col gap-1 text-sm leading-snug">
        <p className="font-medium text-(--w-fg)">
          {failed > 1 ? <T>Still not connecting?</T> : <T>Are all your computers on?</T>}
        </p>
        <p className="text-balance text-(--w-muted)">
          {failed > 1 ? (
            <T>
              If they're all on and awake with T3 Code open, skip the agent and set it up yourself.
            </T>
          ) : (
            <T>Your agent can only connect the ones that are awake with T3 Code open.</T>
          )}
        </p>
        {children ? <div className="mt-1.5">{children}</div> : null}
      </div>
    </div>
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
  help,
  onRetry,
  onDismiss,
}: {
  readonly links: readonly AgentLink[];
  /** Where nothing else says what to check, the tries that failed and another way in. */
  readonly help?: { readonly failed: number; readonly onAddYourself: () => void } | undefined;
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
      {help ? (
        <span className="text-pretty text-(--w-muted)">
          {help.failed > 1 ? (
            <T>
              Still not connecting? If it's on and awake with T3 Code open, skip the agent and add
              it yourself.
            </T>
          ) : (
            <T>Check that all your computers are on and awake with T3 Code open, then try again.</T>
          )}
        </span>
      ) : null}
      <span className="flex gap-4 font-mono text-2xs">
        <button type="button" className={action} onClick={onRetry}>
          <T>Try again</T>
        </button>
        {help && help.failed > 1 ? (
          <button type="button" className={action} onClick={help.onAddYourself}>
            <T>Add it yourself</T>
          </button>
        ) : null}
        <button type="button" className={action} onClick={onDismiss}>
          <T>Dismiss</T>
        </button>
      </span>
    </span>
  );
}
