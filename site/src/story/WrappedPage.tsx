import { T, useGT, Var } from "@t3-wrapped/text";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ChevronDownIcon,
  DownloadIcon,
  PauseIcon,
  PlayIcon,
  RotateCcwIcon,
  LoaderCircleIcon,
  TriangleAlertIcon,
  LaptopIcon,
  MonitorIcon,
  UnplugIcon,
  CircleArrowUpIcon,
  KeyRoundIcon,
  FileWarningIcon,
  HistoryIcon,
  RefreshCwIcon,
  MessagesSquareIcon,
  Volume2Icon,
  VolumeXIcon,
  type LucideIcon,
} from "lucide-react";
import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId } from "@t3tools/contracts";
import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";

import { observeResize } from "../t3code/lib/observeResize";
import { cn } from "../t3code/lib/utils";
import { useProjects } from "../t3code/state/projects";
import { useLinkedMachines } from "./stats/linkedMachines";
import { environmentPresentations } from "../t3code/state/presentation";
import { mergeAnsweredUsage, useUsage, type UsageView } from "../t3code/state/usage";
import { useWrappedHistory, type EnvironmentWrappedHistory } from "./stats/history";
import { T3Wordmark } from "../t3code/components/T3Wordmark";
import { selectTriggerVariants } from "../t3code/components/ui/select-styles";
import { PROVIDER_PRESENTATION } from "../t3code/components/usage/usageProviders";
import type { BackdropItem } from "./art/backdrop.worker";
import { backdropKey, WrappedBackdropSession, type BackdropBitmaps } from "./art/backdropClient";
import { clearDitherCache } from "./art/dither";
import { useMomentLabel, useWrappedLabels } from "./labels";
import {
  ALL_SCENE_IDS,
  SCENE_TONE,
  WrappedScene,
  wrappedSceneIds,
  type SceneId,
} from "./chapters/scenes";
import { ModelMark, vars, watchScrollEdges } from "./parts";
import { sceneLayout, sceneScrim, stageSize, type StageSize } from "./art/scenery";
import { toneStyle, type Tone } from "./tones";
import { WrappedButton, WrappedNudge } from "./controls";
import { createWrappedMusic, usePageVisible, useWrappedMusicMuted } from "./audio/music";
import { saveWrappedCard } from "./art/shareCard";
import {
  emptyYear,
  finishedMachines,
  latestSnapshots,
  missingMachines,
  snapshotsToSave,
  withSnapshots,
  type MissingMachines,
  type WrappedSnapshot,
} from "./stats/snapshots";
import {
  EMPTY_WRAPPED_STATS,
  activityGaps,
  wrappedStats,
  wrappedWindow,
  type WrappedGap,
  type WrappedStats,
} from "./stats/stats";
import { modelLists, modelNamer } from "./stats/modelNames";
import { wrappedThreadInputs } from "./stats/threads";
import "./wrapped.css";

const YearSelect = lazy(() => import("./YearSelect"));

function BackdropLayerCanvas({
  depth,
  width,
  height,
  source,
}: {
  depth: "veil" | "bright" | "set";
  width: number;
  height: number;
  source: CanvasImageSource;
}) {
  const draw = (canvas: HTMLCanvasElement | null) => {
    // A closed ImageBitmap reads as 0×0; the canvas keeps what it last drew until its redraw.
    if (!canvas || drawnSkies.get(canvas) === source || bitmapClosed(source)) return;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, width, height);
    context.drawImage(source, 0, 0);
    drawnSkies.set(canvas, source);
  };
  return <canvas ref={draw} width={width} height={height} data-wrapped-layer={depth} />;
}

const drawnSkies = new WeakMap<HTMLCanvasElement, CanvasImageSource>();

const bitmapClosed = (source: CanvasImageSource) =>
  typeof ImageBitmap !== "undefined" && source instanceof ImageBitmap && source.width === 0;

/** How far a chapter had glided in when it was asked to leave, so it leaves from there. */
interface Arrival {
  /** The way it came in; its leftover offset lies on this side. */
  readonly came: 1 | -1;
  /** Eased progress of its entrance, read from its opacity: 1 once it has fully arrived. */
  readonly stage: number;
  readonly sky: number;
}

const ARRIVED: Arrival = { came: 1, stage: 1, sky: 1 };

/**
 * The nebula behind a chapter; it drifts in as the chapter arrives and on past as it leaves.
 * Backdrops are generated off the main thread into ImageBitmaps and painted straight to canvases.
 * Each dot spans a whole number of screen pixels: the canvas shows at its drawn size, not stretched
 * to the stage. A sky still drawn for an older stage size is scaled up only as far as covering needs.
 */
function Backdrop({
  bitmaps,
  stage,
  motion,
  direction,
  arrival = ARRIVED,
}: {
  bitmaps: BackdropBitmaps | null;
  stage: StageSize | null;
  motion: "enter" | "leave" | "static";
  direction: 1 | -1;
  arrival?: Arrival;
}) {
  if (!bitmaps) return null;
  const grow = stage
    ? Math.max(1, stage.width / bitmaps.size.width, stage.height / bitmaps.size.height)
    : 1;
  return (
    <span
      aria-hidden="true"
      data-wrapped-backdrop={motion}
      style={vars({
        "--travel": direction,
        "--came": arrival.came,
        "--arrived": arrival.sky,
        "--bw": `${bitmaps.width * bitmaps.px * grow}px`,
        "--bh": `${bitmaps.height * bitmaps.px * grow}px`,
      })}
    >
      <BackdropLayerCanvas
        depth="veil"
        width={bitmaps.width}
        height={bitmaps.height}
        source={bitmaps.veil}
      />
      <BackdropLayerCanvas
        depth="bright"
        width={bitmaps.width}
        height={bitmaps.height}
        source={bitmaps.bright}
      />
      {bitmaps.set ? (
        <BackdropLayerCanvas
          depth="set"
          width={bitmaps.width}
          height={bitmaps.height}
          source={bitmaps.set}
        />
      ) : null}
    </span>
  );
}

export interface Story {
  readonly year: number;
  readonly stats: WrappedStats;
  readonly untilDay: string;
  readonly projects: readonly EnvironmentProject[];
  /** Why some activity may be left out; empty when every read came back whole. */
  readonly gaps: readonly WrappedGap[];
}

const GAP_ICON = {
  unreported: UnplugIcon,
  snapshot: HistoryIcon,
  outdated: CircleArrowUpIcon,
  access: KeyRoundIcon,
  unread: FileWarningIcon,
  refreshing: RefreshCwIcon,
  threads: MessagesSquareIcon,
} satisfies Record<WrappedGap["kind"], LucideIcon>;

/**
 * A gap's subject in a tinted tile: the provider's own logo in its brand color, or a machine in the
 * chapter's accent. A badge in the corner names the kind of problem.
 */
function GapMark({ gap }: { readonly gap: WrappedGap }) {
  const Badge = GAP_ICON[gap.kind];
  const tint = "provider" in gap ? PROVIDER_PRESENTATION[gap.provider].color : "var(--w-accent)";
  const Machine = "machine" in gap && /book|laptop/i.test(gap.machine) ? LaptopIcon : MonitorIcon;
  return (
    <span aria-hidden data-wrapped-gap-mark="" style={vars({ "--gap-tint": tint })}>
      {"provider" in gap ? (
        <ModelMark model="" provider={gap.provider} className="size-4.5" />
      ) : (
        <Machine className="size-4.5" />
      )}
      <span data-wrapped-gap-badge="">
        <Badge />
      </span>
    </span>
  );
}

/** Nothing is missing: every gap is a machine read from what it last reported. */
const onlySnapshots = (gaps: readonly WrappedGap[]) =>
  gaps.every(({ kind }) => kind === "snapshot");

function WrappedGapNote({ gaps }: { readonly gaps: readonly WrappedGap[] }) {
  const gt = useGT();
  const momentLabel = useMomentLabel();
  const name = (gap: WrappedGap) =>
    "machine" in gap ? gap.machine : PROVIDER_PRESENTATION[gap.provider].label;
  const status = (gap: WrappedGap) =>
    gap.kind === "snapshot"
      ? gt`Using snapshot from ${{ date: momentLabel(gap.savedAt) }}`
      : {
          unreported: gt`Didn't report`,
          outdated: gt`Needs an update`,
          access: gt`Needs access`,
          unread: gt`Some logs unreadable`,
          refreshing: gt`Still reading`,
          threads: gt`Some threads missing`,
        }[gap.kind];
  const fix = (gap: WrappedGap) =>
    ({
      unreported: gt`Open T3 Code on it, or connect it again.`,
      snapshot: gt`It can't be reached right now. Open T3 Code on it, or refresh it with your T3 agent.`,
      outdated: gt`Update T3 Code on it, then connect it again.`,
      access: gt`Allow access when T3 Code asks.`,
      unread: gt`Check that T3 Code can read its log folder.`,
      refreshing: gt`Connect again in a moment.`,
      threads: gt`Connect it again to try again.`,
    })[gap.kind];
  return (
    <section role="note" aria-labelledby="wrapped-gaps" data-wrapped-gaps="">
      <header className="flex items-start gap-3 px-4 pt-3.5 pb-3">
        <TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-(--w-accent)" />
        <div className="min-w-0">
          <h2 id="wrapped-gaps" className="text-sm font-semibold text-(--w-fg)">
            {onlySnapshots(gaps) ? (
              <T>Some activity is from earlier</T>
            ) : (
              <T>Some activity is missing</T>
            )}
          </h2>
          <p className="mt-0.5 text-xs text-pretty text-(--w-fg)/60">
            {onlySnapshots(gaps) ? (
              <T>Your story uses what these computers last reported.</T>
            ) : (
              <T>Your story may undercount the year until these are fixed.</T>
            )}
          </p>
        </div>
      </header>
      <ul data-wrapped-gaps-list="">
        {gaps.map((gap) => {
          return (
            <li key={`${gap.kind}:${name(gap)}`} className="flex items-center gap-3 px-4 py-3">
              <GapMark gap={gap} />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
                  <span className="font-semibold text-(--w-fg)">{name(gap)}</span>
                  <span className="font-mono text-2xs text-(--w-fg)/70">{status(gap)}</span>
                </p>
                <p className="mt-0.5 text-xs text-pretty text-(--w-fg)/55">{fix(gap)}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

interface LeavingTurn {
  readonly id: number;
  readonly scene: SceneId;
  readonly chapter: number;
  readonly direction: 1 | -1;
  readonly tone: Tone;
  readonly story: Story;
  readonly arrival: Arrival;
}

export function WrappedStory({
  live,
  pending,
  empty,
  coverage,
  years,
  year,
  onYearChange,
  doneMachines,
  standalone,
}: {
  live: Story | null;
  pending: boolean;
  /** What it means when there is nothing to show. */
  empty: ReturnType<typeof emptyYear>;
  coverage: WrappedCoverage;
  years: readonly number[];
  year: number;
  onYearChange: (year: number) => void;
  /** The connected machines it is done with, as sorted JSON so the same ones compare equal. */
  doneMachines: string;
  standalone?: WrappedStandalone | undefined;
}) {
  const gt = useGT();
  const [story, setStory] = useState<Story | null>(null);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [held, setHeld] = useState(false);
  const [leaving, setLeaving] = useState<LeavingTurn | null>(null);
  const [enterDirection, setEnterDirection] = useState<1 | -1>(1);
  const [hasNavigated, setHasNavigated] = useState(false);
  /** Moving on was asked for before the reader's activity loaded; start once it has. */
  const [queued, setQueued] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the story's keys work before anything is clicked
  useEffect(() => frame.current?.focus(), []);
  const surface = useRef<HTMLDivElement>(null);
  const pressedAt = useRef(0);
  const turnCounter = useRef(0);
  const [size, setSize] = useState<StageSize | null>(null);
  const [backdrops, setBackdrops] = useState<Readonly<Record<string, BackdropBitmaps>>>({});
  const backdropSession = useRef<WrappedBackdropSession | null>(null);
  const activeSceneRef = useRef<SceneId>("intro");
  const waiting = standalone?.waiting === true;
  // While the site is setting up, its cover has a second sky that frames the walkthrough clip. Both
  // are drawn ahead, so opening the steps crossfades between them.
  const setupCover = standalone?.coverAction != null;
  const walkthroughOpen = setupCover && standalone?.walkthrough === true;
  const coverLayout = setupCover ? (walkthroughOpen ? "steps" : "start") : "ready";
  const activeStage = useRef<HTMLDivElement>(null);
  const coverRects = useRef<Map<Element, number> | null>(null);
  // The Start button rises in when it replaces the setup, not on a plain page load.
  const [setupAtLoad, setSetupAtLoad] = useState(waiting ? null : setupCover);
  if (setupAtLoad === null && !waiting) setSetupAtLoad(setupCover);
  const coverGlide = useRef<{ layout: string; size: string } | null>(null);
  // The site's cover reads as one page: no chapter bar or counter until the story starts. Hidden,
  // not removed, so the stage keeps its size when it does.
  const bareCover = standalone !== undefined && story === null;

  const current: Story = story ??
    live ?? {
      year,
      stats: EMPTY_WRAPPED_STATS,
      untilDay: `${year}-12-31`,
      projects: [],
      gaps: [],
    };

  const labels = useWrappedLabels(current.stats, current.year);
  // Until the reader's activity loads, every chapter is a placeholder and the real count is unknown.
  const loading = !story && !live && pending;
  const scenes = loading ? ALL_SCENE_IDS : wrappedSceneIds(current.stats);
  const LAST = scenes.length - 1;
  const sceneId = scenes[index] ?? "intro";
  const tone = SCENE_TONE[sceneId];
  const sizeKey = size ? `${size.width}x${size.height}` : "";

  // Spawn one Wrapped-only Web Worker on mount; terminate it and close every bitmap on unmount.
  // Flush immediately for the visible chapter or when the whole batch finishes (avoids 15 extra renders).
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- manages dedicated Web Worker lifecycle and GPU bitmap cleanup for Wrapped
  useEffect(() => {
    const session = new WrappedBackdropSession((readyScene, remainingInBatch) => {
      if (readyScene === activeSceneRef.current || remainingInBatch === 0) {
        setBackdrops(session.snapshot());
        session.release();
      }
    });
    backdropSession.current = session;
    return () => {
      backdropSession.current = null;
      session.dispose();
      clearDitherCache();
    };
  }, []);

  // Music runs from the press that starts the story (even while it loads), then on through every
  // chapter and back on the cover.
  const [music] = useState(createWrappedMusic);
  const [musicMuted, setMusicMuted] = useWrappedMusicMuted();
  const pageVisible = usePageVisible();
  const [begun, setBegun] = useState(false);
  if (index > 0 && !begun) setBegun(true);
  const hasMusic = begun || queued;
  const musicOn = hasMusic && !musicMuted && pageVisible;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drives the story's audio element; a click's effects run inside that click, so browsers allow the sound
  useEffect(() => {
    if (musicOn) music.play();
    else music.pause();
    if (!hasMusic) music.rewind();
  }, [music, musicOn, hasMusic]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- releases the audio element when Wrapped closes
  useEffect(() => () => music.dispose(), [music]);

  const finished = story !== null && index === LAST;
  const onFinished = standalone?.onFinished;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- ends live connections once the story has been read to its end, however it got there
  useEffect(() => {
    if (!finished) return;
    const machines = JSON.parse(doneMachines) as readonly EnvironmentId[];
    if (machines.length > 0) onFinished?.(machines);
  }, [finished, doneMachines, onFinished]);

  // Schedule all chapter backdrops off the main thread in priority order: current, next, rest.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- pushes prioritized scene list to the off-thread backdrop worker
  useEffect(() => {
    activeSceneRef.current = sceneId;
    if (!size) return;
    const session = backdropSession.current;
    if (!session) return;
    const orderedScenes = [sceneId, ...scenes.slice(index + 1), ...scenes.slice(0, index)];
    const items: BackdropItem[] = orderedScenes.map((scene) => ({
      scene,
      tone: SCENE_TONE[scene],
    }));
    if (setupCover) {
      items.splice(sceneId === "intro" ? 1 : items.length, 0, {
        scene: "intro",
        tone: SCENE_TONE.intro,
        walkthrough: true,
      });
    }
    session.schedule(size, items);
    if (session.get({ scene: sceneId })) {
      setBackdrops(session.snapshot());
      session.release();
    }
  }, [size, scenes, index, sceneId, setupCover]);

  // The cover's column is centred, so a taller or shorter action would make it jump. Each part
  // glides from where it was instead: the column and the art, and inside them anything marked
  // `data-wrapped-glide` (or `="fade"`, to fade across rather than pass through), measured against
  // the part that holds it. An interrupted glide turns back from wherever it had reached.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the cover's laid-out DOM to animate between layouts
  useLayoutEffect(() => {
    const stage = activeStage.current;
    if (!stage || sceneId !== "intro" || waiting) {
      coverRects.current = null;
      coverGlide.current = null;
      return;
    }
    const parts = Array.from(
      stage.querySelectorAll<HTMLElement>(":scope article > *, :scope [data-wrapped-glide]"),
    );
    const holder = (part: HTMLElement) =>
      parts.find((other) => other !== part && other.contains(part));
    const previous = coverRects.current;
    const from = new Map<Element, number>();
    for (const part of parts) {
      const glide = part
        .getAnimations()
        .find((animation) => animation.id === "wrapped-cover-glide");
      const offset = glide ? new DOMMatrix(getComputedStyle(part).transform).m42 : 0;
      glide?.cancel();
      const before = previous?.get(part);
      if (before !== undefined) from.set(part, before + offset);
    }
    const next = new Map<Element, number>();
    for (const part of parts) {
      const outer = holder(part);
      const top = part.getBoundingClientRect().top;
      next.set(part, outer ? top - outer.getBoundingClientRect().top : top);
    }
    coverRects.current = next;
    // A resize only re-measures; the layout gliding is the cover's contents changing.
    const last = coverGlide.current;
    coverGlide.current = { layout: coverLayout, size: sizeKey };
    if (last === null || last.layout === coverLayout || last.size !== sizeKey) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const [part, top] of next) {
      const before = from.get(part);
      if (before === undefined || Math.abs(before - top) < 1) continue;
      const shift = `translateY(${before - top}px)`;
      // A part that would cross what is arriving fades out where it was and back in where it lands.
      const fades = part instanceof HTMLElement && part.dataset.wrappedGlide === "fade";
      const keyframes = fades
        ? [
            { opacity: 1, transform: shift },
            { opacity: 0, transform: shift, offset: 0.1 },
            { opacity: 0, transform: "translateY(0)", offset: 0.55 },
            { opacity: 1, transform: "translateY(0)" },
          ]
        : [{ transform: shift }, { transform: "translateY(0)" }];
      part.animate(keyframes, {
        id: "wrapped-cover-glide",
        duration: 440,
        // The fade's offsets are moments in time, so its steps run unstretched.
        easing: fades ? "linear" : "cubic-bezier(0.77, 0, 0.175, 1)",
      });
    }
  }, [coverLayout, sizeKey, sceneId, waiting]);

  const scroller = (element: HTMLDivElement | null) => {
    surface.current = element;
    const unwatch = watchScrollEdges(element);
    return () => {
      surface.current = null;
      unwatch?.();
    };
  };

  // The modal mounts the stage after this component, so measure it once it exists.
  const measure = (element: HTMLElement) =>
    observeResize(element, () => {
      const next = stageSize(element.clientWidth, element.clientHeight);
      setSize((currentSize) =>
        currentSize?.width === next.width && currentSize.height === next.height
          ? currentSize
          : next,
      );
    });

  const { badge, summary } = labels;
  // A complete read needs no note; a gap stays up for the whole story.
  const source =
    current.gaps.length === 0
      ? null
      : onlySnapshots(current.gaps)
        ? gt`Some activity is from earlier`
        : gt`Some activity missing`;
  const visibleSource =
    story || live
      ? source
      : pending
        ? gt`Checking your activity`
        : empty === "disconnected"
          ? gt`Not connected`
          : gt`No recorded activity yet`;

  const transitionTo = (
    nextIndex: number,
    fromScene: SceneId,
    fromChapter: number,
    direction: 1 | -1,
  ) => {
    // A chapter turned away while still gliding in leaves from where it got to, not from rest.
    const stage = activeStage.current;
    const sky = stage?.parentElement?.querySelector('[data-wrapped-backdrop="enter"] > canvas');
    const opacity = (element: Element | null | undefined) =>
      element ? Number(getComputedStyle(element).opacity) : 1;
    turnCounter.current += 1;
    setLeaving({
      id: turnCounter.current,
      scene: fromScene,
      chapter: fromChapter,
      direction,
      tone: SCENE_TONE[fromScene],
      story: current,
      arrival: { came: enterDirection, stage: opacity(stage), sky: opacity(sky) },
    });
    setEnterDirection(direction);
    setHasNavigated(true);
    setIndex(nextIndex);
    surface.current?.scrollTo({ top: 0 });
  };

  const goTo = (next: number, moveFocus = true) => {
    if (next < 0 || next > LAST || next === index) return;
    if (next > 0 && !story) {
      if (!live) return;
      setStory(live);
    }
    if (moveFocus) surface.current?.focus();
    transitionTo(next, sceneId, index + 1, next > index ? 1 : -1);
    if (next === 0 || next === LAST) setPlaying(false);
  };

  const start = (next: Story) => {
    surface.current?.focus();
    setStory(next);
    transitionTo(1, "intro", 1, 1);
  };

  const reset = () => {
    surface.current?.focus();
    setStory(null);
    transitionTo(0, sceneId, index + 1, -1);
    setPlaying(false);
  };

  // A press made while activity was still loading starts the story once it arrives.
  if (queued && !story && live) {
    setQueued(false);
    setStory(live);
    setLeaving({
      id: 1,
      scene: "intro",
      chapter: 1,
      direction: 1,
      tone: SCENE_TONE.intro,
      story: live,
      arrival: ARRIVED,
    });
    setEnterDirection(1);
    setHasNavigated(true);
    setIndex(1);
  } else if (queued && !story && !live && !pending) {
    setQueued(false);
  }

  const handleKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey)
      return;
    if (
      event.key === " " &&
      index > 0 &&
      index < LAST &&
      !(
        event.target instanceof Element &&
        event.target.closest("button, a, input, [aria-haspopup], [role='listbox']")
      )
    ) {
      event.preventDefault();
      setPlaying(!playing);
      return;
    }
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    if (event.repeat) return;
    if (
      event.target instanceof Element &&
      event.target.closest("input, textarea, [aria-haspopup], [role='listbox']")
    )
      return;
    event.preventDefault();
    const next = event.key === "ArrowRight" ? 1 : -1;
    goTo(index + (getComputedStyle(event.currentTarget).direction === "rtl" ? -next : next));
  };

  const handleStageClick = (event: MouseEvent<HTMLElement>) => {
    if (index === 0 || !(event.target instanceof Element)) return;
    if (event.timeStamp - pressedAt.current > 350) return;
    if (event.target.closest("button, a, [role='img']")) return;
    const { left, width } = event.currentTarget.getBoundingClientRect();
    const back = (event.clientX - left) / width < 0.25;
    goTo(index + (back !== (getComputedStyle(event.currentTarget).direction === "rtl") ? -1 : 1));
  };

  const download = () => {
    saveWrappedCard({
      year: current.year,
      badge: current.stats.badge,
      title: badge?.title ?? gt`My year in T3 Code`,
      stats: summary,
    });
  };

  const startable = story ?? live;
  const introAction = standalone?.coverAction ?? (
    <div
      data-wrapped-in={setupAtLoad ? "" : undefined}
      className="flex flex-wrap items-center gap-2.5"
    >
      {startable ? (
        <WrappedButton onClick={() => start(startable)}>
          <T>Start Wrapped</T>
          <WrappedNudge>
            <ArrowRightIcon className="rtl:rotate-180" />
          </WrappedNudge>
        </WrappedButton>
      ) : pending ? (
        // Pressed while loading, it starts the story as soon as the activity is in.
        <WrappedButton
          aria-busy={queued || undefined}
          onClick={() => {
            // This button goes away when the story starts, so keys must already land on the story.
            surface.current?.focus();
            setQueued(true);
          }}
        >
          <T>Start Wrapped</T>
          <LoaderCircleIcon className="animate-spin" />
        </WrappedButton>
      ) : null}
      {startable && startable.gaps.length > 0 ? <WrappedGapNote gaps={startable.gaps} /> : null}
      {!story && !live ? (
        <div className="basis-full">
          <p className="max-w-[39ch] text-xs leading-relaxed text-(--w-muted)">
            {pending ? (
              <T>Looking for activity from your connected providers.</T>
            ) : empty === "disconnected" ? (
              <T>
                Connect to T3 Code to read <Var>{year}</Var>.
              </T>
            ) : empty === "unreachable" ? (
              <T>
                T3 Code didn't answer, so your activity couldn't be read. Open it, then connect
                again.
              </T>
            ) : (
              <T>No usage was reported for this year.</T>
            )}
          </p>
        </div>
      ) : null}
    </div>
  );

  const introFootnote = standalone ? (
    standalone.coverNote(coverage)
  ) : (
    <T>
      Made from your own threads and usage, right here. Nothing is uploaded, and no one sees it
      unless you share it.
    </T>
  );

  const musicToggle = hasMusic ? (
    <WrappedButton
      look="round"
      aria-label={musicMuted ? gt`Turn music on` : gt`Turn music off`}
      onClick={() => setMusicMuted(!musicMuted)}
    >
      {musicMuted ? <VolumeXIcon /> : <Volume2Icon />}
    </WrappedButton>
  ) : null;

  const activeBackdrop = backdrops[backdropKey({ scene: sceneId })] ?? null;
  const walkthroughBackdrop =
    sceneId === "intro"
      ? (backdrops[backdropKey({ scene: "intro", walkthrough: true })] ?? null)
      : null;
  const leavingBackdrop = leaving
    ? (backdrops[backdropKey({ scene: leaving.scene })] ?? null)
    : null;
  const activeStageStyle: CSSProperties = {
    ...toneStyle(tone),
    ...vars({ "--travel": enterDirection }),
  };

  return (
    <div
      ref={frame}
      role="region"
      aria-label={gt`T3 Code Wrapped`}
      tabIndex={-1}
      onKeyDown={handleKey}
      className="fixed inset-0 flex flex-col overflow-hidden bg-background pt-[env(safe-area-inset-top)] pb-safe text-foreground outline-none"
    >
      <div
        // The chapter's palette reaches the header and footer too, so their controls match the stage.
        style={toneStyle(tone)}
        className={cn(
          "mx-auto flex h-full min-h-0 w-full max-w-[100rem] flex-col gap-2.5 px-4 pb-3 font-sans sm:gap-4 sm:px-8 sm:pb-5 lg:px-12",
        )}
      >
        <header className="flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-2 py-2 sm:min-h-17">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <T3Wordmark className="h-4.5 w-7 shrink-0" aria-label="T3 Code" role="img" />
            <span aria-hidden="true" className="h-4 w-px bg-border" />
            <span className="font-mono text-2xs font-semibold tracking-widest uppercase sm:text-xs">
              <T>Wrapped</T>
            </span>
            {story ? (
              <span className="font-mono text-xs text-muted-foreground">{story.year}</span>
            ) : waiting || setupCover ? null : (
              <Suspense
                fallback={
                  <span className={selectTriggerVariants({ variant: "ghost", size: "compact" })}>
                    <span className="font-mono text-xs tabular-nums">{year}</span>
                    <ChevronDownIcon className="-me-1 size-3.5 opacity-70" />
                  </span>
                }
              >
                <YearSelect
                  year={year}
                  years={years}
                  onYearChange={onYearChange}
                  rises={setupAtLoad === true}
                />
              </Suspense>
            )}
          </div>
          <div className="flex items-center gap-1.5 sm:gap-3">
            <span
              role="status"
              data-wrapped-in={setupAtLoad && !setupCover ? "" : undefined}
              className="max-w-[14ch] text-end font-mono text-3xs leading-tight text-muted-foreground uppercase sm:max-w-[19ch] sm:text-2xs"
            >
              {waiting || setupCover ? null : visibleSource}
            </span>
          </div>
        </header>

        <nav
          aria-label={gt`Story chapters`}
          inert={bareCover || undefined}
          className={cn(
            "-my-2 flex shrink-0 items-center gap-1.5 sm:gap-2.5",
            bareCover && "invisible",
          )}
        >
          {loading ? (
            <span className="flex h-6 flex-1 items-center">
              <span className="block h-1 w-full rounded-full bg-border/90" />
            </span>
          ) : null}
          {(loading ? [] : scenes).map((id, chapter) => (
            <button
              key={id}
              type="button"
              aria-current={chapter === index ? "step" : undefined}
              aria-label={gt`Go to chapter ${{ chapter: chapter + 1 }}`}
              disabled={!story && !live && chapter > 0}
              onClick={() => goTo(chapter)}
              className="group flex h-6 min-w-0 flex-1 cursor-pointer items-center rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-default"
            >
              <span
                className={cn(
                  "relative block h-1 w-full overflow-hidden rounded-full bg-border/90 group-hover:bg-muted-foreground/40",
                  chapter < index && "bg-foreground/70",
                )}
              >
                {chapter === index ? (
                  <span
                    key={index}
                    className="absolute inset-0 origin-left rounded-full bg-foreground rtl:origin-right"
                    data-wrapped-progress={(index > 0 && index < LAST) || undefined}
                    data-paused={!playing || held || undefined}
                    onAnimationEnd={() => {
                      if (playing) goTo(index + 1, index + 1 === LAST);
                    }}
                  />
                ) : null}
                {chapter === index && !playing ? (
                  <span className="absolute inset-0 rounded-full bg-foreground" />
                ) : null}
              </span>
            </button>
          ))}
        </nav>

        <main
          ref={measure}
          data-wrapped-shell=""
          onClick={handleStageClick}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            pressedAt.current = event.timeStamp;
            if (playing) setHeld(true);
          }}
          onPointerUp={() => {
            if (held) setHeld(false);
          }}
          onPointerCancel={() => {
            if (held) setHeld(false);
          }}
          onPointerLeave={() => {
            if (held) setHeld(false);
          }}
          className="relative isolate min-h-0 flex-1 overflow-hidden rounded-2xl border border-border/60 shadow-sm sm:rounded-3xl"
        >
          <div
            ref={scroller}
            tabIndex={-1}
            className="relative h-full overflow-x-hidden overflow-y-auto overscroll-contain outline-none"
          >
            <div
              data-wrapped-sky=""
              data-wrapped-tone={tone}
              style={toneStyle(tone)}
              className="relative flex min-h-full flex-col"
            >
              {leaving && leaving.tone !== tone ? (
                <span
                  key={`sky-leave:${leaving.id}`}
                  aria-hidden="true"
                  data-wrapped-sky-layer="leave"
                  style={toneStyle(leaving.tone)}
                />
              ) : null}
              <span
                key={`sky:${sceneId}`}
                aria-hidden="true"
                data-wrapped-sky-layer={leaving && leaving.tone !== tone ? "enter" : "static"}
                style={toneStyle(tone)}
              />
              {leaving && leaving.scene !== sceneId ? (
                <Backdrop
                  key={`backdrop-leave:${leaving.id}`}
                  bitmaps={leavingBackdrop}
                  stage={size}
                  motion="leave"
                  direction={leaving.direction}
                  arrival={leaving.arrival}
                />
              ) : null}
              <Backdrop
                key={`backdrop:${sceneId}`}
                bitmaps={activeBackdrop}
                stage={size}
                motion={hasNavigated ? "enter" : "static"}
                direction={enterDirection}
              />
              {walkthroughBackdrop ? (
                <span
                  aria-hidden="true"
                  data-wrapped-walkthrough-sky={walkthroughOpen ? "shown" : "hidden"}
                >
                  <Backdrop
                    bitmaps={walkthroughBackdrop}
                    stage={size}
                    motion="static"
                    direction={1}
                  />
                </span>
              ) : null}
              <span
                aria-hidden="true"
                data-wrapped-scrim={sceneLayout(sceneId)}
                data-eases={standalone ? "" : undefined}
                style={vars({ "--scrim": `${sceneScrim(sceneId, walkthroughOpen)}%` })}
              />
              {leaving && leaving.scene !== sceneId ? (
                <div
                  key={`leave:${leaving.id}`}
                  aria-hidden="true"
                  inert
                  data-wrapped-stage="leave"
                  data-wrapped-tone={leaving.tone}
                  style={{
                    ...toneStyle(leaving.tone),
                    ...vars({
                      "--travel": leaving.direction,
                      "--came": leaving.arrival.came,
                      "--arrived": leaving.arrival.stage,
                    }),
                  }}
                  onAnimationEnd={(event) => {
                    if (event.target === event.currentTarget) {
                      setLeaving((active) => (active?.id === leaving.id ? null : active));
                    }
                  }}
                  className="flex min-h-full flex-1 flex-col"
                >
                  <WrappedScene
                    id={leaving.scene}
                    chapter={leaving.chapter}
                    stats={leaving.story.stats}
                    year={leaving.story.year}
                    labels={labels}
                    untilDay={leaving.story.untilDay}
                    projects={leaving.story.projects}
                    introAction={introAction}
                    introFootnote={introFootnote}
                  />
                </div>
              ) : null}
              <div
                key={sceneId}
                ref={activeStage}
                data-wrapped-stage={hasNavigated ? "enter" : "initial"}
                data-wrapped-tone={tone}
                style={activeStageStyle}
                className="flex min-h-full flex-1 flex-col"
              >
                <WrappedScene
                  id={sceneId}
                  chapter={index + 1}
                  stats={current.stats}
                  year={current.year}
                  labels={labels}
                  untilDay={current.untilDay}
                  projects={current.projects}
                  introAction={waiting ? null : introAction}
                  introFootnote={introFootnote}
                />
              </div>
            </div>
          </div>
          <span aria-hidden="true" data-wrapped-foot="" />
        </main>

        <footer className="relative flex min-h-11 shrink-0 items-center sm:min-h-12">
          {bareCover && standalone ? (
            <div
              data-wrapped-in=""
              className="absolute inset-0 flex items-center justify-between gap-2 font-mono text-2xs text-muted-foreground"
            >
              <span>{standalone.coverFooter}</span>
              {musicToggle}
            </div>
          ) : null}
          <div
            inert={bareCover || undefined}
            className={cn(
              "flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2",
              bareCover && "invisible",
            )}
          >
            <div className="flex min-w-0 items-center gap-3">
              <span
                aria-live="polite"
                className="shrink-0 font-mono text-xs font-medium tracking-widest text-muted-foreground tabular-nums"
              >
                {String(index + 1).padStart(2, "0")} /{" "}
                {loading ? "--" : String(scenes.length).padStart(2, "0")}
              </span>
              <span className="hidden border-s border-border ps-3 font-mono text-2xs text-muted-foreground sm:inline">
                <T>Use ← → to navigate, space to autoplay, hold to pause</T>
              </span>
            </div>
            <div className="flex items-center gap-1.5 sm:gap-2">
              {musicToggle}
              {index === LAST ? (
                <WrappedButton look="round" aria-label={gt`Start over`} onClick={reset}>
                  <RotateCcwIcon />
                </WrappedButton>
              ) : null}
              {index > 0 && index < LAST ? (
                <div className="motion-reduce:hidden">
                  <WrappedButton
                    look="round"
                    aria-label={playing ? gt`Pause autoplay` : gt`Start autoplay`}
                    onClick={() => setPlaying(!playing)}
                  >
                    {playing ? <PauseIcon /> : <PlayIcon />}
                  </WrappedButton>
                </div>
              ) : null}
              <WrappedButton
                look="round"
                aria-label={gt`Previous chapter`}
                disabled={index === 0}
                onClick={() => goTo(index - 1)}
              >
                <ArrowLeftIcon className="rtl:rotate-180" />
              </WrappedButton>
              {index < LAST ? (
                <WrappedButton
                  look="round"
                  aria-label={gt`Next chapter`}
                  disabled={!story && !live}
                  onClick={() => goTo(index + 1)}
                >
                  <ArrowRightIcon className="rtl:rotate-180" />
                </WrappedButton>
              ) : (
                <WrappedButton onClick={download}>
                  <DownloadIcon />
                  <T>Save card</T>
                </WrappedButton>
              )}
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}

function WrappedPageContent({
  year,
  years,
  untilDay,
  usage,
  history,
  onYearChange,
  standalone,
}: {
  year: number;
  years: readonly number[];
  untilDay: string;
  usage: UsageView;
  history: readonly EnvironmentWrappedHistory[];
  onYearChange: (year: number) => void;
  standalone?: WrappedStandalone | undefined;
}) {
  const projects = useProjects();
  const presentations = useAtomValue(environmentPresentations.presentationsAtom);
  const providers = useAtomValue(environmentPresentations.providersByEnvironmentAtom);
  const models = new Map(
    [...providers].map(([environmentId, list]) => [environmentId, modelLists(list)] as const),
  );
  // Waits for every machine that may still answer; one that is off or refused shows as a gap.
  const waitsOn = (environmentId: EnvironmentId) => {
    const phase = presentations.get(environmentId)?.connection.phase;
    return phase === "available" || phase === "connecting" || phase === "connected";
  };
  const waiting = new Set(
    [
      ...history.filter(({ isPending }) => isPending),
      ...usage.environments.filter(
        ({ isPending, summary, error }) => isPending || (summary === null && error === null),
      ),
    ]
      .map(({ environmentId }) => environmentId)
      .filter(waitsOn),
  );

  const cache = standalone?.snapshots;
  const saved = cache?.saved?.get(year) ?? NO_SNAPSHOTS;
  const reads = withSnapshots(
    { usage: usage.environments, history, projects, models },
    saved,
    (environmentId) => waiting.has(environmentId),
  );
  // Until this browser's copies are read, a machine that can't answer isn't known to be missing.
  const ready = waiting.size === 0 && (cache === undefined || cache.saved !== null);

  const saveSnapshot = cache?.save;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps each live read in this browser's database
  useEffect(() => {
    if (saveSnapshot === undefined) return;
    const current = { usage: usage.environments, history, projects, models };
    for (const snapshot of snapshotsToSave(year, current, saved, new Date())) {
      saveSnapshot(snapshot);
    }
  }, [saveSnapshot, year, usage.environments, history, projects, models, saved]);

  let live: Story | null = null;
  if (ready) {
    const merged = reads.cachedAt.size === 0 ? usage.merged : mergeAnsweredUsage(reads.usage);
    const threads = wrappedThreadInputs(reads.history, reads.projects);
    const stats = wrappedStats(
      { ...merged, cacheSavingsUsd: merged.costQuality.cacheSavingsUsd },
      threads,
      year,
      modelNamer(reads.models),
    );
    const gaps = activityGaps({
      environments: reads.usage,
      contractMismatches: merged.contractMismatches,
      history: reads.history,
      unreachable: reads.unreachable,
    });
    if (stats.totalTokens > 0 || stats.threads > 0) {
      live = {
        year,
        stats,
        untilDay,
        projects: reads.projects,
        gaps,
      };
    }
  }

  const linked = useLinkedMachines();
  const coverage: WrappedCoverage = {
    cachedAt: reads.cachedAt,
    missing: missingMachines(
      new Set([...presentations.keys(), ...latestSnapshots(cache?.saved ?? null).keys()]),
      linked,
      reads.history,
    ),
  };

  const done = finishedMachines({ usage: usage.environments, history }, saved, (environmentId) =>
    waiting.has(environmentId),
  );

  return (
    <>
      <WrappedStory
        live={live}
        pending={!ready}
        empty={emptyYear(reads.usage)}
        coverage={coverage}
        years={years}
        year={year}
        onYearChange={onYearChange}
        doneMachines={JSON.stringify(done.toSorted())}
        standalone={standalone}
      />
    </>
  );
}

const NO_SNAPSHOTS: ReadonlyMap<EnvironmentId, WrappedSnapshot> = new Map();

/** Which computers the story is read from, beyond the ones answering now. */
export interface WrappedCoverage {
  /** When each computer read from a snapshot last reported, as ISO text. */
  readonly cachedAt: ReadonlyMap<EnvironmentId, string>;
  readonly missing: MissingMachines;
}

/** For a build hosted outside the app: the cover gets its own action and small print, and no close. */
export interface WrappedStandalone {
  /** It isn't known yet what the cover offers, so it shows only its sky and the year. */
  readonly waiting?: boolean;
  /** Replaces the cover's small print; null leaves none. */
  readonly coverNote: (coverage: WrappedCoverage) => ReactNode;
  /** Replaces the Start button while set. */
  readonly coverAction: ReactNode | null;
  /** The setup steps are open, so the cover's sky frames the walkthrough clip. */
  readonly walkthrough?: boolean;
  /** The page's small print, in the bottom bar while the cover shows; chapter controls take over after. */
  readonly coverFooter?: ReactNode;
  /** What computers last reported, for when one can't be reached. */
  readonly snapshots?: {
    /** By year, then computer; null until read. */
    readonly saved: ReadonlyMap<number, ReadonlyMap<EnvironmentId, WrappedSnapshot>> | null;
    readonly save: (snapshot: WrappedSnapshot) => void;
  };
  /** Given the machines that have nothing more to add, once the story reaches its end. */
  readonly onFinished?: ((machines: readonly EnvironmentId[]) => void) | undefined;
}

export function WrappedPage({ standalone }: { readonly standalone?: WrappedStandalone } = {}) {
  const [now] = useState(() => new Date());
  const [{ year, input }, setWindow] = useState(() => ({
    year: now.getFullYear(),
    input: wrappedWindow(now.getFullYear(), now),
  }));
  const years = Array.from({ length: 3 }, (_, index) => now.getFullYear() - index);
  const usage = useUsage(input);
  const history = useWrappedHistory(
    new Date(year, 0, 1).toISOString(),
    new Date(year + 1, 0, 1).toISOString(),
  );
  return (
    <WrappedPageContent
      year={year}
      years={years}
      untilDay={input.untilDay}
      usage={usage}
      history={history}
      standalone={standalone}
      onYearChange={(nextYear) =>
        setWindow({ year: nextYear, input: wrappedWindow(nextYear, now) })
      }
    />
  );
}
