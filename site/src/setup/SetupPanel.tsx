import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import type { EnvironmentId } from "@t3tools/contracts";
import { isLocalLoopbackHost } from "@t3tools/shared/hostClassification";
import { T, useGT, useLocale, Var } from "@t3-wrapped/text";
import {
  ArrowRightIcon,
  HistoryIcon,
  LaptopIcon,
  LoaderCircleIcon,
  LockIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  RefreshCwIcon,
  TriangleAlertIcon,
  UnplugIcon,
  XIcon,
} from "lucide-react";
import {
  type CSSProperties,
  type FormEvent,
  type ReactNode,
  type Ref,
  useRef,
  useState,
} from "react";

import "./setup.css";

import { WrappedButton, WrappedField, WrappedNudge } from "../story/controls";
import { useMomentLabel } from "../story/labels";
import type { MissingMachines } from "../story/stats/snapshots";
import { Hint } from "../t3code/components/ui/hint";
import { environmentCatalog } from "../t3code/connection/catalog";
import { connectPairing, describeEnvironment } from "../t3code/connection/onboarding";
import { cn } from "../t3code/lib/utils";
import { appAtomRegistry } from "../t3code/rpc/atomRegistry";
import { environmentPresentations } from "../t3code/state/presentation";
import { useAtomCommand } from "../t3code/state/use-atom-command";
import { readAgentPairingUrl, type AgentLink, type AgentLinkResult } from "./agentPairing";
import {
  agentSetupLink,
  WrappedAgentHelp,
  WrappedAgentProgress,
  WrappedAgentSetupLink,
} from "./AgentSetup";
import type { AgentTries } from "./agentTries";
import type { SiteMachine } from "./machines";
import {
  addressRoute,
  isSafari,
  networkAccessBlocked,
  pairComputer,
  type PairingProblem,
} from "./pairing";
import { parsePairingLink } from "./pairingLink";
import setupPoster from "./clips/setup-poster.jpg";
import setupMp4 from "./clips/setup.mp4";
import setupWebm from "./clips/setup.webm";
import tailscalePoster from "./clips/setup-tailscale-poster.jpg";
import tailscaleMp4 from "./clips/setup-tailscale.mp4";
import tailscaleWebm from "./clips/setup-tailscale.webm";
import connectPoster from "./clips/setup-connect-poster.jpg";
import connectMp4 from "./clips/setup-connect.mp4";
import connectWebm from "./clips/setup-connect.webm";
import localPoster from "./clips/setup-local-poster.jpg";
import localMp4 from "./clips/setup-local.mp4";
import localWebm from "./clips/setup-local.webm";

/** The desktop app's first port choice; a bare code is tried there. */
const DESKTOP_DEFAULT_ORIGIN = "http://127.0.0.1:3773";

interface SetupClip {
  readonly webm: string;
  readonly mp4: string;
  readonly poster: string;
  /** Where each step begins in the recording, in seconds. */
  readonly starts: readonly number[];
  /** Steps that move quickly in the recording play a little slower, so they can be followed. */
  readonly rates: readonly number[];
  /** Until here the clip points at the Settings gear in its bottom-left corner. */
  readonly gearUntil: number;
  /** Steps whose framing puts a control low in the frame, so the bottom fade draws back. */
  readonly floor: readonly number[];
  /** Steps whose framing ends at the window's right edge, where its switches sit. */
  readonly wide: readonly number[];
}

/** Pairing T3 Code on this computer, the desktop app's own address. */
const THIS_COMPUTER_CLIP: SetupClip = {
  webm: setupWebm,
  mp4: setupMp4,
  poster: setupPoster,
  starts: [0, 5.3, 6.97, 10.45],
  rates: [1, 0.65, 0.85, 1],
  gearUntil: 2.6,
  floor: [2],
  wide: [],
};

/** The ways this browser can reach another computer, each with its own steps there. */
type Route = "connect" | "tailscale" | "local";

/** Another computer's T3 Connect tunnel: its MCP URL gives the address, then a code. */
const CONNECT_CLIP: SetupClip = {
  webm: connectWebm,
  mp4: connectMp4,
  poster: connectPoster,
  starts: [0, 4.68, 6.59, 12.05],
  rates: [1, 0.85, 0.85, 1],
  gearUntil: 2.77,
  floor: [2],
  wide: [1, 2, 3],
};

/** Another computer's Tailscale name, an https address any browser may call. */
const TAILSCALE_CLIP: SetupClip = {
  webm: tailscaleWebm,
  mp4: tailscaleMp4,
  poster: tailscalePoster,
  starts: [0, 6.37, 9.22, 13.94, 19.58],
  rates: [1, 0.85, 0.85, 0.85, 1],
  gearUntil: 2.7,
  floor: [2, 3],
  wide: [1, 2, 3],
};

/** Another computer's local network address, which Chrome reaches once allowed. */
const LOCAL_CLIP: SetupClip = {
  webm: localWebm,
  mp4: localMp4,
  poster: localPoster,
  starts: [0, 4.67, 8.43, 13.88],
  rates: [1, 0.85, 0.85, 1],
  gearUntil: 2.76,
  floor: [2],
  wide: [1, 2, 3],
};

const ROUTE_CLIPS: Record<Route, SetupClip> = {
  connect: CONNECT_CLIP,
  tailscale: TAILSCALE_CLIP,
  local: LOCAL_CLIP,
};

type PairingInput =
  | {
      readonly host: string;
      readonly pairingCode: string;
      /**
       * How the host was chosen, which decides what a failure says. A bare `code` is guessed to be
       * for this computer, while `this-computer` is a pasted link moved to loopback.
       */
      readonly route: "as-pasted" | "this-computer" | "code" | "local" | "address";
    }
  /** An https address with no code, such as a T3 Connect MCP URL; the code comes next. */
  | { readonly address: string }
  /** A plain http address with no code, such as the MCP URL of a computer with T3 Connect off. */
  | { readonly plainAddress: string };

/** Where a value was headed: an MCP URL to ask first, a code by one of the routes, or an agent's link. */
type Via = "mcp" | "agent" | Extract<PairingInput, { readonly route: string }>["route"];

const HOSTNAME = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/iu;

function readAddress(value: string): PairingInput | null {
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//iu.test(value) ? value : `https://${value}`);
    if (url.protocol === "http:") return { plainAddress: url.origin };
    return url.protocol === "https:" && HOSTNAME.test(url.hostname)
      ? { address: url.origin }
      : null;
  } catch {
    return null;
  }
}

/**
 * A pasted link, a bare code, or an https address to send the next code to. Settings copies the
 * LAN address when Network access is on. From an HTTPS page only Chromium browsers reach plain
 * HTTP off loopback, and only for IP literals after Local Network Access, so the first computer's
 * link is tried on loopback, and another computer's as pasted.
 */
function readPairingInput(
  value: string,
  input: { readonly adding: boolean; readonly address: string | null },
): PairingInput | null {
  const trimmed = value
    .trim()
    .replace(/^["'<]+|["'>]+$/gu, "")
    .trim();
  if (/^[A-Za-z0-9]{8,32}$/u.test(trimmed)) {
    return input.address === null
      ? { host: DESKTOP_DEFAULT_ORIGIN, pairingCode: trimmed, route: "code" }
      : { host: input.address, pairingCode: trimmed, route: "address" };
  }
  const fields = parsePairingLink(trimmed);
  if (fields === null) return readAddress(trimmed);
  const url = new URL(fields.host);
  if (url.protocol === "https:" || isLocalLoopbackHost(url.hostname)) {
    return { ...fields, route: "as-pasted" };
  }
  if (input.address !== null) {
    return { host: input.address, pairingCode: fields.pairingCode, route: "address" };
  }
  if (input.adding) return { ...fields, route: "local" };
  url.hostname = "127.0.0.1";
  return { ...fields, host: url.origin, route: "this-computer" };
}

/**
 * Chromium holds a request to this computer or the local network while it asks to allow that, often
 * longer than pairing waits. When it is going to ask, an untimed first request waits for the answer.
 */
async function awaitNetworkPermission(host: string) {
  const states = await Promise.all(
    ["loopback-network", "local-network"].map((name) =>
      navigator.permissions.query({ name: name as PermissionName }).then(
        (status) => status.state,
        () => null,
      ),
    ),
  );
  if (!states.includes("prompt")) return;
  await fetch(new URL("/.well-known/t3/environment", host), {
    signal: AbortSignal.timeout(120_000),
  }).catch(() => {});
}

/**
 * The one reassurance under the call to action: where the data goes, said plainly enough to check.
 * Spans only, since on the connected cover it sits inside the scene's footnote paragraph.
 */
export function WrappedSiteNote({
  computers = 1,
  live = true,
  className,
}: {
  readonly computers?: number;
  /** False once every connection has ended, so only what was saved is left. */
  readonly live?: boolean;
  readonly className?: string;
}) {
  return (
    <span
      className={cn("flex gap-2 font-mono text-2xs leading-relaxed text-(--w-muted)", className)}
    >
      <LockIcon aria-hidden="true" className="mt-[0.25em] size-3 shrink-0" />
      <span className="text-balance">
        {!live ? (
          <T>Saved in this browser from T3 Code. Nothing is uploaded, and no connection is open.</T>
        ) : computers > 1 ? (
          <T>
            Read straight from T3 Code on these computers. Nothing is uploaded, and the connections
            end when you finish or close the tab.
          </T>
        ) : (
          <T>
            Read straight from T3 Code on this computer. Nothing is uploaded, and the connection
            ends when you finish or close the tab.
          </T>
        )}
      </span>
    </span>
  );
}

/** Adds a computer, or renews one, through this page's connections. */
function usePairComputer() {
  const pair = useAtomCommand(connectPairing, { reportFailure: false });
  const describe = useAtomCommand(describeEnvironment, { reportFailure: false });
  const removeRoute = useAtomCommand(environmentCatalog.removeRoute, { reportFailure: false });
  return async (input: Parameters<typeof pairComputer>[0]) => {
    await awaitNetworkPermission(input.host);
    return pairComputer(input, {
      describe,
      pair,
      removeRoute,
      saved: (environmentId) =>
        appAtomRegistry.get(environmentPresentations.presentationsAtom).get(environmentId),
    });
  };
}

const causeDetail = (cause: unknown) =>
  cause instanceof Error ? (thrownErrorMessage(cause) ?? cause.message) : "";

/** Words what stopped a computer from being added. Each message names it and what to do there. */
function useProblemText() {
  const gt = useGT();
  return async (
    problem: PairingProblem,
    at: {
      readonly via: Via;
      readonly host: string;
      /** The computer's own name, once it has answered. */
      readonly label: string | null;
      readonly cause?: unknown;
    },
  ) => {
    const host = new URL(at.host).host;
    const name = at.label ?? host;
    const here =
      at.via === "code" || at.via === "this-computer" || addressRoute(at.host) === "this-computer";
    switch (problem) {
      case "unreachable":
        if (at.via === "local") {
          return (await networkAccessBlocked("local-network"))
            ? gt`Chrome blocked this page from your local network, so it couldn't reach ${{ host }}. Allow local network access in the site settings next to the address bar, then try again.`
            : gt`Couldn't reach ${{ host }} on your local network. Check that both computers are on the same network, open this page in Chrome and allow local network access when it asks. Or use T3 Connect or Tailscale.`;
        }
        if (here) {
          if (isSafari(navigator.userAgent)) {
            return gt`Safari won't let this page reach T3 Code at ${{ host }}. Open this page in Chrome instead.`;
          }
          if (await networkAccessBlocked("loopback-network")) {
            return gt`Your browser blocked this page from reaching T3 Code on this computer. Allow it in the site settings next to the address bar, then try again.`;
          }
          if (at.via === "agent") {
            return gt`Couldn't reach T3 Code at ${{ host }}.`;
          }
          return at.via === "code"
            ? gt`Couldn't reach T3 Code on this computer. Make sure it's open, then try again. If it is, paste the whole link from Copy link instead of the code.`
            : gt`Couldn't reach T3 Code on this computer at ${{ host }}. Make sure it's open, then try again.`;
        }
        switch (addressRoute(at.host)) {
          case "connect":
            return gt`Couldn't reach that computer through T3 Connect. Make sure T3 Code is open there with T3 Connect on, then try again.`;
          case "tailscale":
            return gt`Couldn't reach ${{ host }} over Tailscale. Make sure T3 Code is open there and Tailscale is on for both computers, then try again.`;
          default:
            return at.via === "mcp"
              ? gt`Couldn't reach ${{ host }}. Check that you copied the MCP URL from T3 Code, and that T3 Code is open on that computer.`
              : gt`Couldn't reach ${{ host }}. Check that you copied the link from T3 Code, and that T3 Code is open on that computer.`;
        }
      case "update-there":
        // An agent's link may reach another computer through a tunnel, so loopback isn't always here.
        return here && at.via !== "agent"
          ? gt`T3 Code on this computer is too old for this page. Update it, then try again.`
          : gt`T3 Code on ${{ name }} is too old for this page. Update it there, then try again.`;
      case "update-page":
        return gt`T3 Code on ${{ name }} is newer than this page can read yet. Reload the page, and if this stays, check back soon.`;
      case "code-refused":
        return at.via === "agent"
          ? gt`${{ name }} didn't accept your T3 agent's link. A link works once and for a few minutes. Ask your agent for a new one.`
          : at.via === "address"
            ? gt`${{ name }} didn't accept that code. A code works once, for 5 minutes, and only on the computer that made it. On ${{ name }}, make a new link and paste its code right away.`
            : at.via === "code"
              ? gt`T3 Code on this computer didn't accept that code. A code works once, for 5 minutes, and only on the computer that made it. Make a new link in T3 Code here and paste it right away.`
              : here
                ? gt`T3 Code on this computer didn't accept that link. A link works once and for 5 minutes. Make a new one and paste it right away.`
                : gt`${{ name }} didn't accept that link. A link works once and for 5 minutes. On ${{ name }}, make a new one and paste it right away.`;
      case "clock":
        return gt`This computer's clock and ${{ name }}'s don't match, so ${{ name }} turned the connection down. Turn on automatic date and time on both, then try again.`;
      case "no-read-access":
        return gt`That link from ${{ name }} doesn't let this page read anything. On ${{ name }}, make a new link with Read only and paste it.`;
      case "saved-elsewhere":
        return gt`${{ name }} is already saved in this browser through another address. Remove it with the × next to its name, then paste this again.`;
      case "host-error":
        return gt`T3 Code on ${{ name }} ran into an error. Make a new link there and try again. If it keeps happening, restart T3 Code there.`;
      case "unknown":
        return gt`Couldn't connect to ${{ name }}: ${{ detail: causeDetail(at.cause) }} Make a new link there and try again.`;
    }
  };
}

/**
 * Connects a link the visitor's T3 agent gave. The only link, with nothing connected yet, is for
 * this computer however it is addressed; among several, each is taken as given.
 */
export function useConnectAgentLink({ only }: { readonly only: boolean }) {
  const gt = useGT();
  const pairComputer = usePairComputer();
  const problemText = useProblemText();
  return async (link: string): Promise<AgentLinkResult> => {
    const input = readPairingInput(link, { adding: !only, address: null });
    if (input === null || !("host" in input)) {
      return {
        label: null,
        error: gt`Your T3 agent gave a link this page can't read. Ask it for a new one.`,
      };
    }
    const outcome = await pairComputer(input);
    if (outcome.kind === "interrupted") {
      return { label: null, error: gt`Connecting was interrupted. Try again.` };
    }
    if (outcome.kind !== "failed") return { label: outcome.label, error: null };
    const { problem, label, cause } = outcome;
    return {
      label,
      error: await problemText(problem, { via: "agent", host: input.host, label, cause }),
    };
  };
}

export interface WrappedSiteMachine extends SiteMachine {
  /** When it last reported, as ISO text, while the story uses that instead of reading it live. */
  readonly cachedAt: string | null;
}

/** Points out computers the visitor uses that the story isn't read from, by name if it knows them. */
function MachinesTip({ missing }: { readonly missing: MissingMachines }) {
  const locale = useLocale();
  const names = new Intl.ListFormat(locale, { type: "conjunction" }).format(missing.names);
  return (
    <span data-site-machines-tip="" className="flex w-fit max-w-full gap-2.5 py-2 ps-3 pe-4">
      <LaptopIcon aria-hidden="true" className="mt-px size-3.5 shrink-0 text-(--w-accent)" />
      <span className="flex flex-col gap-0.5 text-xs leading-snug">
        <span className="font-medium text-(--w-fg)">
          {missing.names.length > 0 ? (
            <T>
              You also use T3 Code on <Var>{names}</Var>.
            </T>
          ) : missing.unnamed > 0 ? (
            <T>Some of your work involves a computer that isn't here.</T>
          ) : (
            <T>Use T3 Code on other computers too?</T>
          )}
        </span>
        <span className="text-(--w-muted)">
          <T>Add each one. Your stats only include the computers below.</T>
        </span>
      </span>
    </span>
  );
}

/** One computer's name, and how the story reads it when that isn't live. */
function MachineName({ machine }: { readonly machine: WrappedSiteMachine }) {
  const gt = useGT();
  const momentLabel = useMomentLabel();
  const { label, status, cachedAt } = machine;
  if (status === "live" && cachedAt === null) return label;
  const date = cachedAt === null ? "" : momentLabel(cachedAt);
  if (status === "disconnected") {
    return (
      <Hint
        trigger={
          <span
            tabIndex={0}
            aria-label={
              cachedAt === null
                ? gt`${{ label }}, not connected`
                : gt`${{ label }}, saved ${{ date }}`
            }
            className="flex items-center gap-1.5"
          />
        }
        text={
          cachedAt === null ? (
            <T>It isn't connected, and the year shown isn't saved.</T>
          ) : (
            <T>It isn't connected, so your story uses what it last reported.</T>
          )
        }
      >
        {label}
        <span data-site-machine-saved="">
          {cachedAt === null ? (
            <T>Not connected</T>
          ) : (
            <T>
              Saved <Var>{date}</Var>
            </T>
          )}
        </span>
      </Hint>
    );
  }
  return (
    <Hint
      trigger={
        <span
          tabIndex={0}
          aria-label={
            cachedAt === null
              ? gt`${{ label }} no longer accepts this browser's link`
              : gt`${{ label }}, as of ${{ date }}`
          }
          className="flex items-center gap-1.5"
        />
      }
      text={
        cachedAt === null ? (
          <T>It no longer accepts this browser's link. Add it again with a new one.</T>
        ) : status === "refused" ? (
          <T>It no longer accepts this browser's link, so this is what it last reported.</T>
        ) : (
          <T>It can't be reached right now, so this is what it last reported.</T>
        )
      }
    >
      {status === "refused" ? (
        <TriangleAlertIcon aria-hidden="true" className="size-3 text-(--w-accent)" />
      ) : (
        <HistoryIcon aria-hidden="true" className="size-3 text-(--w-accent)" />
      )}
      {label}
      {cachedAt === null ? null : (
        <span data-site-machine-cached="">
          <T>
            As of <Var>{date}</Var>
          </T>
        </span>
      )}
    </Hint>
  );
}

/**
 * The connected cover's small print: each computer the story is read from, with a way to drop it,
 * to add another and to end the connections. Spans and buttons only, since it sits inside the
 * scene's footnote paragraph.
 */
export function WrappedSiteMachines({
  machines,
  missing,
  onAdd,
  onRemove,
  onDisconnect,
  addRef,
}: {
  readonly machines: readonly WrappedSiteMachine[];
  readonly missing: MissingMachines;
  readonly onAdd: () => void;
  readonly onRemove: (environmentId: EnvironmentId) => void;
  readonly onDisconnect: () => void;
  readonly addRef?: Ref<HTMLButtonElement>;
}) {
  const gt = useGT();
  const stale = ({ status, cachedAt }: WrappedSiteMachine) =>
    status !== "live" || cachedAt !== null;
  const live = machines.some(({ status }) => status === "live");
  return (
    <span className="flex flex-col">
      <MachinesTip missing={missing} />
      <span
        role="list"
        aria-label={gt`Computers`}
        className="mt-2 flex flex-wrap items-center gap-1.5"
      >
        {machines.map((machine) => (
          <span
            key={machine.environmentId}
            role="listitem"
            data-site-machine={machine.status !== "disconnected" && stale(machine) ? "stale" : ""}
            className="font-mono text-2xs"
          >
            <MachineName machine={machine} />
            <button
              type="button"
              aria-label={gt`Remove ${{ label: machine.label }}`}
              data-site-machine-remove=""
              onClick={() => onRemove(machine.environmentId)}
            >
              <XIcon aria-hidden="true" />
            </button>
          </span>
        ))}
        {/* Together, so wrapping never leaves one of them on a row of its own. */}
        <span className="flex flex-wrap items-center gap-1.5">
          {machines.some(stale) ? (
            <a
              data-site-machine-add=""
              className="font-mono text-2xs"
              href={agentSetupLink(window.location.origin)}
              target="_blank"
              rel="noreferrer"
            >
              <RefreshCwIcon aria-hidden="true" />
              <T>Refresh with T3 agent</T>
            </a>
          ) : null}
          <button
            ref={addRef}
            type="button"
            data-site-machine-add=""
            className="font-mono text-2xs"
            onClick={onAdd}
          >
            <PlusIcon aria-hidden="true" />
            <T>Add a computer</T>
          </button>
          {live ? (
            <button
              type="button"
              data-site-machine-add="quiet"
              className="font-mono text-2xs"
              onClick={onDisconnect}
            >
              <UnplugIcon aria-hidden="true" />
              <T>Disconnect</T>
            </button>
          ) : null}
        </span>
      </span>
      <WrappedSiteNote computers={machines.length} live={live} className="mt-3 text-(--w-faint)" />
    </span>
  );
}

/** Said before anything is tried: in Safari, no local address can work from this page. */
function SafariNotice() {
  return (
    <div
      role="note"
      data-site-machines-tip=""
      className="mb-5 flex w-fit max-w-full gap-2.5 py-2.5 ps-3 pe-4"
    >
      <TriangleAlertIcon aria-hidden="true" className="mt-px size-3.5 shrink-0 text-(--w-accent)" />
      <div className="flex flex-col gap-0.5 text-xs leading-snug">
        <p className="font-medium text-(--w-fg)">
          <T>Safari blocks this page from T3 Code on your computer.</T>
        </p>
        <p className="max-w-[52ch] text-pretty text-(--w-muted)">
          <T>
            Open it in Chrome instead. Safari doesn't let secure sites reach local addresses like
            127.0.0.1. Links from T3 Connect or Tailscale HTTPS still work here.
          </T>
        </p>
      </div>
    </div>
  );
}

/** The page's own small print: an unofficial site, said where page-level notices go. */
export function WrappedSiteDisclaimer() {
  return <T>Unofficial. Not affiliated with or endorsed by T3 Tools, Inc.</T>;
}

// The clip sits in a dark hull like a viewing window, with light catching only its top-left rim.
// The cover's own nebula frames it (see the standalone shot in wrappedScenery), so nothing here
// glows or decorates; a soft veil stays under the field so its small print reads.
const HULL: CSSProperties = {
  background:
    "linear-gradient(160deg, color-mix(in oklab, var(--w-bg) 70%, black), color-mix(in oklab, var(--w-bg) 22%, black) 60%)",
  boxShadow:
    "0 0 0 1px rgb(255 255 255 / 0.06), 0 0 0 10px color-mix(in oklab, var(--w-bg) 30%, transparent), 0 30px 60px -20px rgb(0 0 0 / 0.8)",
};
const RIM: CSSProperties = {
  padding: 1,
  background:
    "linear-gradient(150deg, color-mix(in oklab, var(--w-bg-2) 55%, white), color-mix(in oklab, var(--w-bg-2) 25%, transparent) 30%, transparent 60%)",
  WebkitMask: "linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)",
  WebkitMaskComposite: "xor",
  maskComposite: "exclude",
};
const VEIL: CSSProperties = {
  background: "color-mix(in oklab, var(--w-bg) 72%, transparent)",
  filter: "blur(22px)",
};

const swapState = (index: number, step: number) =>
  index < step ? "past" : index === step ? "current" : "upcoming";

interface Progress {
  readonly step: number;
  /** How far the clip is through the current step, 0 to 1. */
  readonly fill: number;
  /** Bumps when the clip loops, so finished bars reset without animating backwards. */
  readonly loop: number;
}

/**
 * The site's cover action. It opens on one quiet choice, whether to ask a T3 agent, and shows the
 * walkthrough and the field only when asked, in place. Both states stay mounted so either way
 * crossfades and can turn back mid-way; the cover glides its layout and its sky to match (see
 * WrappedPage).
 */
export function WrappedSetupPanel({
  open,
  onOpenChange,
  reconnect = false,
  adding = false,
  onDone,
  onAgentLinks,
  agentLinks,
  agentFailures,
  agentTries,
  onAsk,
  onPaired,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** This browser's saved link stopped working, so setup is about making a new one. */
  readonly reconnect?: boolean;
  /** Other computers are already read, so this is about one more. */
  readonly adding?: boolean;
  /** A computer was added, or adding one was called off. */
  readonly onDone: () => void;
  /** Called when the visitor pastes a Wrapped agent URL (`#pair=` / `?pair=`) into the field. */
  readonly onAgentLinks: (links: readonly string[]) => void;
  /** The T3 agent's links connecting now, which take the choice's place. */
  readonly agentLinks: readonly AgentLink[];
  /** Why some of the agent's links didn't work, if any didn't. */
  readonly agentFailures: ReactNode;
  /** How connecting through the agent has gone, which decides what to try next. */
  readonly agentTries: AgentTries;
  readonly onAsk: () => void;
  /** A computer was added by hand. */
  readonly onPaired: () => void;
}) {
  const [route, setRoute] = useState<Route>("connect");
  const clip = adding ? ROUTE_CLIPS[route] : THIS_COMPUTER_CLIP;
  const gt = useGT();
  const pairComputer = usePairComputer();
  const problemText = useProblemText();
  const video = useRef<HTMLVideoElement>(null);
  const lastTime = useRef(0);
  const reduceMotion =
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [progress, setProgress] = useState<Progress>({ step: 0, fill: 0, loop: 0 });
  const [playing, setPlaying] = useState(false);
  const [link, setLink] = useState("");
  /** The computer an MCP URL reached, which the next code is sent to. */
  const [address, setAddress] = useState<{
    readonly origin: string;
    readonly label: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const connecting = agentLinks.length > 0;
  const safari = isSafari(navigator.userAgent);
  const asked = agentTries.askedAt !== null;
  /** After a second failed try, setting up by hand comes first. */
  const byHand = agentTries.failed > 1;

  // Each step is named for the control to click; the caption spells out the whole instruction,
  // with the names of the controls lit so they match what the clip shows.
  // Captions name the controls to click, in order, so each stays on one line; the hint says it in full.
  const openAccess = {
    label: gt`Sharing & access`,
    hint: gt`Open Settings, then Sharing & access`,
    caption: (
      <T>
        Open <strong>Settings</strong>
        <span data-then="">›</span>
        <strong>Sharing & access</strong>
      </T>
    ),
  };
  const networkAccess = {
    label: gt`Network access`,
    hint: gt`Turn on Network access, then Restart and enable`,
    caption: (
      <T>
        <strong>Network access</strong>
        <span data-then="">›</span>
        <strong>Restart and enable</strong>
      </T>
    ),
  };
  const readOnlyLink = {
    label: gt`Read only`,
    hint: gt`Click Create link, choose Read only, then Create link`,
    caption: (
      <T>
        <strong>Create link</strong>
        <span data-then="">›</span>
        <strong>Read only</strong>
        <span data-then="">›</span>
        <strong>Create link</strong>
      </T>
    ),
  };
  const routeChapters: Record<Route, (typeof openAccess)[]> = {
    connect: [
      openAccess,
      {
        label: gt`MCP URL`,
        hint: gt`Next to MCP URL, click Copy and paste it below`,
        caption: (
          <T>
            <strong>MCP URL</strong>
            <span data-then="">›</span>
            <strong>Copy</strong>, then paste it below
          </T>
        ),
      },
      readOnlyLink,
      {
        label: gt`Copy code`,
        hint: gt`On the new link, click Copy code and paste it below`,
        caption: (
          <T>
            <strong>Copy code</strong>, then paste it below
          </T>
        ),
      },
    ],
    tailscale: [
      openAccess,
      networkAccess,
      {
        label: gt`Tailscale HTTPS`,
        hint: gt`Turn on Tailscale HTTPS, then Enable`,
        caption: (
          <T>
            <strong>Tailscale HTTPS</strong>
            <span data-then="">›</span>
            <strong>Enable</strong>
          </T>
        ),
      },
      readOnlyLink,
      {
        label: gt`Copy link`,
        hint: gt`Pick Tailscale HTTPS, click Copy link and paste it below`,
        caption: (
          <T>
            <strong>Tailscale HTTPS</strong>
            <span data-then="">›</span>
            <strong>Copy link</strong>
          </T>
        ),
      },
    ],
    local: [
      openAccess,
      networkAccess,
      readOnlyLink,
      {
        label: gt`Copy link`,
        hint: gt`Pick Local network, click Copy link and paste it below`,
        caption: (
          <T>
            <strong>Local network</strong>
            <span data-then="">›</span>
            <strong>Copy link</strong>
          </T>
        ),
      },
    ],
  };
  const routes: readonly { readonly id: Route; readonly label: string }[] = [
    { id: "connect", label: gt`T3 Connect` },
    { id: "tailscale", label: gt`Tailscale` },
    { id: "local", label: gt`Local network` },
  ];
  const chapters = adding
    ? routeChapters[route]
    : [
        openAccess,
        {
          label: gt`Create link`,
          hint: gt`Next to Authorized clients, click Create link`,
          caption: (
            <T>
              Next to Authorized clients, <strong>Create link</strong>
            </T>
          ),
        },
        {
          label: gt`Read only`,
          hint: gt`Choose Read only, then Create link`,
          caption: (
            <T>
              <strong>Read only</strong>
              <span data-then="">›</span>
              <strong>Create link</strong>
            </T>
          ),
        },
        {
          label: gt`Copy link`,
          hint: gt`Click Copy link and paste it below`,
          caption: (
            <T>
              <strong>Copy link</strong>, then paste it below
            </T>
          ),
        },
      ];

  const track = (element: HTMLVideoElement) => {
    const now = element.currentTime;
    const step = Math.max(
      0,
      clip.starts.findLastIndex((start) => now >= start),
    );
    const start = clip.starts[step] ?? 0;
    const end = clip.starts[step + 1] ?? (element.duration || now + 1);
    const rate = clip.rates[step] ?? 1;
    if (element.playbackRate !== rate) element.playbackRate = rate;
    const looped = now + 1 < lastTime.current;
    lastTime.current = now;
    setProgress((previous) => ({
      step,
      fill: Math.min(1, Math.max(0, (now - start) / (end - start))),
      loop: looped ? previous.loop + 1 : previous.loop,
    }));
  };

  const jumpTo = (index: number) => {
    const element = video.current;
    if (!element) return;
    element.currentTime = clip.starts[index] ?? 0;
    element.playbackRate = clip.rates[index] ?? 1;
    lastTime.current = element.currentTime;
    setProgress((previous) => ({ step: index, fill: 0, loop: previous.loop + 1 }));
    void element.play().catch(() => {});
  };

  // The new route's clip mounts in the old one's place and plays from its first step.
  const chooseRoute = (next: Route) => {
    setRoute(next);
    setAddress(null);
    setError(null);
    lastTime.current = 0;
    setProgress((previous) => ({ step: 0, fill: 0, loop: previous.loop + 1 }));
  };

  const togglePlayback = () => {
    const element = video.current;
    if (!element) return;
    if (element.paused) void element.play().catch(() => {});
    else element.pause();
  };

  // Every message names the computer it is about and ends with what to do there.
  const unreadableError = () =>
    address !== null
      ? gt`That isn't a code. On ${{ label: address.label }}, click Create link › Read only › Create link, then Copy code, and paste it here.`
      : !adding
        ? gt`That isn't a T3 Code link or code. In T3 Code, open Settings › Sharing & access, make a new link and click Copy link.`
        : route === "connect"
          ? gt`That isn't an MCP URL. On the other computer, open Settings › Sharing & access and click Copy next to MCP URL.`
          : gt`That isn't a link. On the other computer, open Settings › Sharing & access, make a new link and click Copy link.`;

  const plainAddressError = () =>
    !adding
      ? gt`That address has no code in it. In T3 Code, make a new link and click Copy link.`
      : route === "connect"
        ? gt`That MCP URL only works on its own computer, because T3 Connect is off there. Turn on T3 Connect on the other computer, then copy its MCP URL again.`
        : gt`That address has no code in it. On the other computer, make a new link and click Copy link.`;

  const bareCodeError = (thisComputerAdded: boolean) =>
    route === "connect"
      ? thisComputerAdded
        ? gt`A code on its own reaches only this computer, which is already added. Paste the other computer's MCP URL first, then its code.`
        : gt`A code on its own reaches only this computer. Paste the other computer's MCP URL first, then its code.`
      : thisComputerAdded
        ? gt`A code on its own reaches only this computer, which is already added. On the other computer, click Copy link instead and paste that.`
        : gt`A code on its own reaches only this computer. On the other computer, click Copy link instead and paste that.`;

  // Settings makes links and shows the MCP URL for whichever machine it is showing, which may not
  // be the one it runs on.
  const alreadyAddedError = (label: string, via: Via) =>
    via === "mcp"
      ? gt`That MCP URL is for ${{ label }}, which is already added. On the other computer, make sure Sharing & access is showing that computer, not ${{ label }}, then copy its MCP URL.`
      : gt`That link is for ${{ label }}, which is already added. On the other computer, make sure Sharing & access is showing that computer, not ${{ label }}, then make the link.`;

  /** Reads the field and acts on it, returning what to say if that failed. */
  const connect = async (input: Exclude<PairingInput, { readonly plainAddress: string }>) => {
    const via: Via = "address" in input ? "mcp" : input.route;
    const host = "address" in input ? input.address : input.host;
    const bareCode = adding && via === "code";
    const outcome = await pairComputer({
      host,
      pairingCode: "address" in input ? null : input.pairingCode,
    });
    switch (outcome.kind) {
      case "interrupted":
        return null;
      case "already-connected":
        if (adding) return bareCode ? bareCodeError(true) : alreadyAddedError(outcome.label, via);
        onDone();
        return null;
      case "answered":
        setAddress({ origin: host, label: outcome.label });
        setLink("");
        field.current?.focus({ preventScroll: true });
        return null;
      case "paired":
        onPaired();
        onDone();
        return null;
      case "failed": {
        const { problem, label, cause } = outcome;
        if (bareCode && problem !== "update-there" && problem !== "update-page") {
          return bareCodeError(false);
        }
        return problemText(problem, { via, host, label, cause });
      }
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const unwrapped = readAgentPairingUrl(link);
    if (unwrapped.length > 0) {
      setLink("");
      setAddress(null);
      setError(null);
      onAgentLinks(unwrapped);
      return;
    }
    const input = readPairingInput(link, { adding, address: address?.origin ?? null });
    if (input === null || ("plainAddress" in input && address !== null)) {
      setError(unreadableError());
      return;
    }
    if ("plainAddress" in input) {
      setError(plainAddressError());
      return;
    }
    setBusy(true);
    setError(null);
    const failure = await connect(input);
    setBusy(false);
    setError(failure);
  };

  // The clip loads only once someone opens the steps, then stays for the next time.
  const [loaded, setLoaded] = useState(open);
  if (open && !loaded) setLoaded(true);
  const field = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLButtonElement>(null);

  // Focus waits a frame: until the state flips, the side being shown is still inert.
  const openSteps = () => {
    onOpenChange(true);
    const element = video.current;
    if (element && !reduceMotion) {
      element.currentTime = 0;
      lastTime.current = 0;
      setProgress((previous) => ({ step: 0, fill: 0, loop: previous.loop + 1 }));
      void element.play().catch(() => {});
    }
    requestAnimationFrame(() => field.current?.focus({ preventScroll: true }));
  };
  const closeSteps = () => {
    video.current?.pause();
    setAddress(null);
    if (adding) {
      onDone();
      return;
    }
    onOpenChange(false);
    requestAnimationFrame(() => opener.current?.focus({ preventScroll: true }));
  };

  return (
    <div
      data-setup=""
      data-open={open || undefined}
      className="relative isolate w-[34rem] max-w-[calc(100vw-5rem)]"
      onKeyDown={(event) => {
        if (connecting || !(open || adding) || event.key !== "Escape") return;
        event.preventDefault();
        closeSteps();
      }}
    >
      <div aria-hidden="true" data-setup-veil="" style={VEIL} />
      <div className="relative">
        {safari ? <SafariNotice /> : null}
        <div data-setup-state={open ? "hidden" : "shown"} inert={open || undefined}>
          {connecting ? (
            <WrappedAgentProgress links={agentLinks} />
          ) : (
            <>
              {agentTries.failed > 0 ? (
                <WrappedAgentHelp failed={agentTries.failed}>{agentFailures}</WrappedAgentHelp>
              ) : (
                <p
                  data-setup-item=""
                  role={asked ? "status" : undefined}
                  className="max-w-[34ch] text-base leading-snug font-medium text-balance text-(--w-muted) sm:text-lg"
                >
                  {asked ? (
                    <T>
                      Send the message in T3 Code and keep your computers on. Your agent opens
                      Wrapped when it's done.
                    </T>
                  ) : adding ? (
                    <T>
                      Turn on your other computers and open T3 Code. Then your T3 agent can add
                      them.
                    </T>
                  ) : reconnect ? (
                    <T>
                      T3 Code no longer accepts this browser's link. Make a new one to see your
                      year.
                    </T>
                  ) : (
                    <T>
                      Turn on your computers and open T3 Code. Then your T3 agent can connect them.
                    </T>
                  )}
                </p>
              )}
              <div data-setup-item="" className="mt-7 flex flex-wrap items-center gap-3">
                {byHand ? null : (
                  <WrappedAgentSetupLink again={asked || agentTries.failed > 0} onAsk={onAsk} />
                )}
                <WrappedButton
                  ref={opener}
                  look={byHand ? "primary" : "quiet"}
                  autoFocus={adding}
                  onClick={openSteps}
                >
                  {adding ? (
                    <T>Add one yourself</T>
                  ) : reconnect && agentTries.failed === 0 ? (
                    <T>Reconnect</T>
                  ) : (
                    <T>Set it up yourself</T>
                  )}
                  <WrappedNudge>
                    <ArrowRightIcon className="rtl:rotate-180" />
                  </WrappedNudge>
                </WrappedButton>
                {byHand ? <WrappedAgentSetupLink look="quiet" again onAsk={onAsk} /> : null}
                {adding ? (
                  <WrappedButton look="quiet" onClick={onDone}>
                    <T>Cancel</T>
                  </WrappedButton>
                ) : null}
              </div>
            </>
          )}
        </div>

        <div data-setup-state={open ? "shown" : "hidden"} inert={open ? undefined : true}>
          {adding ? (
            <div data-setup-item="" className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
              <fieldset data-setup-routes="">
                <legend className="sr-only">
                  <T>How this browser reaches the other computer</T>
                </legend>
                {routes.map(({ id, label }) => (
                  <label key={id} data-setup-route="" data-checked={route === id || undefined}>
                    <input
                      type="radio"
                      name="setup-route"
                      value={id}
                      checked={route === id}
                      onChange={() => chooseRoute(id)}
                      className="sr-only"
                    />
                    {label}
                  </label>
                ))}
              </fieldset>
              <p className="text-sm font-medium text-(--w-muted) [&_strong]:font-medium [&_strong]:text-(--w-fg)">
                <T>
                  Do these steps <strong>on the computer you're adding</strong>.
                </T>
              </p>
            </div>
          ) : null}
          <div
            data-setup-item="lead"
            data-wrapped-setup-hull=""
            className="relative rounded-3xl p-1.5"
            style={HULL}
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-3xl"
              style={RIM}
            />
            <div
              className="relative overflow-hidden rounded-2xl bg-black"
              style={{ boxShadow: "inset 0 0 0 1px rgb(255 255 255 / 0.05)" }}
            >
              {loaded ? (
                <video
                  key={adding ? route : "this-computer"}
                  ref={video}
                  aria-label={
                    !adding
                      ? gt`Screen recording: creating a pairing link in T3 Code`
                      : route === "connect"
                        ? gt`Screen recording: copying the MCP URL and a code in T3 Code`
                        : route === "tailscale"
                          ? gt`Screen recording: sharing T3 Code over Tailscale HTTPS`
                          : gt`Screen recording: sharing T3 Code on the local network`
                  }
                  data-setup-clip=""
                  data-gear={
                    progress.step === 0 && progress.fill * (clip.starts[1] ?? 0) < clip.gearUntil
                      ? ""
                      : undefined
                  }
                  data-floor={clip.floor.includes(progress.step) ? "" : undefined}
                  data-wide={clip.wide.includes(progress.step) ? "" : undefined}
                  className="block aspect-[1040/442] w-full"
                  poster={clip.poster}
                  autoPlay={!reduceMotion}
                  muted
                  loop
                  playsInline
                  preload="auto"
                  onTimeUpdate={(event) => track(event.currentTarget)}
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                >
                  <source src={clip.webm} type="video/webm" />
                  <source src={clip.mp4} type="video/mp4" />
                </video>
              ) : (
                <span className="block aspect-[1040/442] w-full" />
              )}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-2xl"
                style={{ boxShadow: "inset 0 10px 30px -10px rgb(0 0 0 / 0.9)" }}
              />
            </div>
            {/* Narrow screens give the caption its own line. The counter sits on the caption's baseline. */}
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-3 pt-2.5 pb-1.5">
              {/* Every step's number and caption stay mounted in one cell and swap by transition,
                  so a change of step glides and the row keeps the tallest caption's height. */}
              <span
                aria-hidden="true"
                className="shrink-0 font-mono text-xs font-medium tracking-widest text-(--w-muted) tabular-nums"
              >
                <span data-setup-swap="" className="inline-grid text-(--w-accent)">
                  {chapters.map(({ label }, index) => (
                    <span key={label} data-swap={swapState(index, progress.step)}>
                      {String(index + 1).padStart(2, "0")}
                    </span>
                  ))}
                </span>
                {" / "}
                {String(chapters.length).padStart(2, "0")}
              </span>
              <span aria-live="polite" className="sr-only">
                {chapters[progress.step]?.hint}
              </span>
              <span
                aria-hidden="true"
                data-setup-swap=""
                className="grid min-w-0 flex-1 text-sm font-medium whitespace-nowrap text-(--w-muted) max-sm:order-last max-sm:basis-full [&_[data-then]]:px-1.5 [&_[data-then]]:text-(--w-faint) [&_strong]:font-medium [&_strong]:text-(--w-fg) [&>span]:truncate"
              >
                {chapters.map(({ label, caption }, index) => (
                  <span key={label} data-swap={swapState(index, progress.step)}>
                    {caption}
                  </span>
                ))}
              </span>
              <ol className="flex items-center self-center max-sm:ms-auto">
                {chapters.map(({ label, hint }, index) => {
                  const state =
                    index < progress.step
                      ? "done"
                      : index === progress.step
                        ? "current"
                        : "upcoming";
                  return (
                    // oxlint-disable-next-line react/no-array-index-key -- the steps are a fixed, ordered list
                    <li key={index}>
                      <Hint
                        trigger={
                          <button
                            type="button"
                            aria-label={hint}
                            aria-current={state === "current" ? "step" : undefined}
                            onClick={() => jumpTo(index)}
                            className="group flex h-6 items-center px-0.5"
                          />
                        }
                        text={label}
                      >
                        <span
                          className={cn(
                            "relative block h-1 overflow-hidden rounded-full transition-[width,background-color] duration-300",
                            state === "current"
                              ? "w-5 bg-white/20"
                              : state === "done"
                                ? "w-1.5 bg-white/55"
                                : "w-1.5 bg-white/20 group-hover:bg-white/40",
                          )}
                        >
                          {state === "current" ? (
                            <span
                              key={progress.loop}
                              className="absolute inset-0 origin-left rounded-full bg-(--w-accent) transition-transform duration-300 ease-linear"
                              style={{ transform: `scaleX(${progress.fill})` }}
                            />
                          ) : null}
                        </span>
                      </Hint>
                    </li>
                  );
                })}
              </ol>
              <button
                type="button"
                aria-label={playing ? gt`Pause the walkthrough` : gt`Play the walkthrough`}
                onClick={togglePlayback}
                className="-me-1 flex size-6 shrink-0 items-center justify-center self-center rounded-full text-(--w-faint) transition-colors hover:bg-white/10 hover:text-(--w-fg)"
              >
                {playing ? (
                  <PauseIcon aria-hidden="true" className="size-3" />
                ) : (
                  <PlayIcon aria-hidden="true" className="size-3 translate-x-px" />
                )}
              </button>
            </div>
          </div>

          <form data-setup-item="support" className="mt-6 flex gap-2" onSubmit={submit}>
            <WrappedField
              ref={field}
              className="min-w-0 flex-1"
              aria-label={gt`Pairing code or link`}
              placeholder={
                address !== null
                  ? gt`Now paste its code`
                  : !adding
                    ? gt`Paste the code or link`
                    : route === "connect"
                      ? gt`Paste its MCP URL`
                      : gt`Paste its link`
              }
              value={link}
              onChange={(event) => {
                setLink(event.target.value);
                setError(null);
              }}
              autoComplete="off"
              spellCheck={false}
            />
            <WrappedButton look="quiet" onClick={closeSteps}>
              <T>Cancel</T>
            </WrappedButton>
            <WrappedButton type="submit" disabled={busy || link.trim() === ""}>
              <T>Connect</T>
              {busy ? (
                <LoaderCircleIcon className="animate-spin" />
              ) : (
                <WrappedNudge>
                  <ArrowRightIcon className="rtl:rotate-180" />
                </WrappedNudge>
              )}
            </WrappedButton>
          </form>
        </div>
      </div>

      {/* Like helper text under a field, an error takes the note's place until the field changes.
          The sky is dark whatever the system theme, so the error keeps the dark theme's red. */}
      {open && error ? (
        <p
          role="alert"
          data-wrapped-glide="fade"
          className="mt-3 px-0.5 text-xs leading-relaxed text-red-400"
        >
          {error}
        </p>
      ) : !open && agentFailures !== null ? null : (
        <p data-wrapped-glide="fade" className={cn("px-0.5", open ? "mt-3" : "mt-5")}>
          {address !== null ? (
            <span className="block font-mono text-2xs leading-relaxed text-pretty text-(--w-muted) [&_strong]:font-medium [&_strong]:text-(--w-fg)">
              <T>
                Connecting to{" "}
                <strong>
                  <Var>{address.label}</Var>
                </strong>
                . Now paste a code made there: Create link › Read only › Copy code.
              </T>{" "}
              <button
                type="button"
                className="text-(--w-fg) underline decoration-(--w-faint) underline-offset-2 hover:decoration-(--w-fg)"
                onClick={() => {
                  setAddress(null);
                  field.current?.focus({ preventScroll: true });
                }}
              >
                <T>Change</T>
              </button>
            </span>
          ) : adding && open ? (
            <span className="block font-mono text-2xs leading-relaxed text-pretty text-(--w-muted) [&_strong]:font-medium [&_strong]:text-(--w-fg)">
              {route === "connect" ? (
                <T>
                  Turn on <strong>T3 Connect</strong> there. In T3 Code here too? Copy its MCP URL
                  in <strong>Settings › Connections</strong>, then a Read only code in{" "}
                  <strong>Sharing & access</strong>, <strong>Showing access for</strong> it.
                </T>
              ) : route === "tailscale" ? (
                <T>
                  Both need <strong>Tailscale</strong> running on the same tailnet, with HTTPS
                  certificates on.
                </T>
              ) : (
                <T>
                  Both need to be on the same network, with this page open in{" "}
                  <strong>Chrome</strong>. Allow access to your local network when Chrome asks.
                </T>
              )}
            </span>
          ) : (
            <WrappedSiteNote computers={adding || agentLinks.length > 1 ? 2 : 1} />
          )}
        </p>
      )}
    </div>
  );
}
