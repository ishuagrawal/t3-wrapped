import type {
  BackdropItem,
  BackdropWorkerRequest,
  BackdropWorkerResponse,
} from "./wrappedBackdrop.worker";
import { renderBackdropPixels, type StageSize } from "./wrappedScenery";
import type { SceneId } from "./WrappedScenes";

export interface BackdropBitmaps {
  readonly width: number;
  readonly height: number;
  readonly px: number;
  /** The stage size it was drawn for; after a resize it stays up until its redraw arrives. */
  readonly size: StageSize;
  readonly veil: CanvasImageSource;
  readonly bright: CanvasImageSource;
  readonly set: CanvasImageSource | null;
}

function closeSource(source: CanvasImageSource | null) {
  if (source && typeof ImageBitmap !== "undefined" && source instanceof ImageBitmap) {
    source.close();
  }
}

function closeBitmaps(entry: BackdropBitmaps) {
  closeSource(entry.veil);
  closeSource(entry.bright);
  closeSource(entry.set);
}

const sizeKeyOf = (size: StageSize) => `${size.width}x${size.height}`;

function canvasFromPixels(
  bytes: Uint8ClampedArray<ArrayBuffer>,
  width: number,
  height: number,
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (ctx) ctx.putImageData(new ImageData(bytes, width, height), 0, 0);
  return canvas;
}

/** Where a drawn sky is kept: per chapter and variant, at the latest stage size drawn. */
export const backdropKey = (item: Omit<BackdropItem, "tone">) =>
  `${item.scene}${item.walkthrough === true ? "+walkthrough" : ""}`;

/**
 * Session-scoped backdrop engine for Wrapped: renders all nebula layers off the main thread in a
 * dedicated Web Worker into hardware-ready ImageBitmaps, and releases every bitmap + terminates
 * the worker on dispose so nothing stays allocated after Wrapped closes.
 *
 * A sky drawn for an older stage size keeps showing until its redraw arrives, so a resize never
 * blanks the nebula. A replaced bitmap is closed only by `release`, once the page has moved to a
 * snapshot that no longer holds it.
 */
export class WrappedBackdropSession {
  private worker: Worker | null = null;
  private generation = 0;
  private currentSize: StageSize | null = null;
  private readonly ready = new Map<string, BackdropBitmaps>();
  private view: Readonly<Record<string, BackdropBitmaps>> | null = null;
  private retired: BackdropBitmaps[] = [];
  private readonly onReady: (scene: SceneId, remainingInBatch: number) => void;
  private remaining = 0;
  private disposed = false;

  constructor(onReady: (scene: SceneId, remainingInBatch: number) => void) {
    this.onReady = onReady;
    if (typeof Worker !== "undefined" && typeof createImageBitmap === "function") {
      try {
        const worker = new Worker(new URL("./wrappedBackdrop.worker.ts", import.meta.url), {
          type: "module",
        });
        worker.addEventListener("message", (event: MessageEvent<BackdropWorkerResponse>) => {
          const msg = event.data;
          const size = this.currentSize;
          if (this.disposed || msg.generation !== this.generation || !size) {
            msg.veil.close();
            msg.bright.close();
            msg.set?.close();
            return;
          }
          this.keep(backdropKey(msg), {
            width: msg.width,
            height: msg.height,
            px: msg.px,
            size,
            veil: msg.veil,
            bright: msg.bright,
            set: msg.set,
          });
          this.remaining = Math.max(0, this.remaining - 1);
          this.onReady(msg.scene, this.remaining);
        });
        this.worker = worker;
      } catch {
        this.worker = null;
      }
    }
  }

  private keep(key: string, entry: BackdropBitmaps) {
    const prev = this.ready.get(key);
    if (prev) this.retired.push(prev);
    this.ready.set(key, entry);
    this.view = null;
  }

  get(item: Omit<BackdropItem, "tone">): BackdropBitmaps | null {
    return this.ready.get(backdropKey(item)) ?? null;
  }

  /** Every sky drawn so far, keyed by `backdropKey`; the same object until another one arrives. */
  snapshot(): Readonly<Record<string, BackdropBitmaps>> {
    this.view ??= Object.fromEntries(this.ready);
    return this.view;
  }

  /** Closes the bitmaps replaced since the last snapshot; call once the page holds that snapshot. */
  release() {
    for (const entry of this.retired.splice(0)) closeBitmaps(entry);
  }

  schedule(size: StageSize, orderedItems: readonly BackdropItem[]) {
    if (this.disposed) return;
    const sizeKey = sizeKeyOf(size);
    if (this.currentSize === null || sizeKeyOf(this.currentSize) !== sizeKey) {
      this.currentSize = size;
      this.generation += 1;
    }
    // Chapters can change at one size (the story loads, a setup cover connects), so queue every
    // sky not yet drawn at this size rather than only reordering what was queued before.
    const missing = orderedItems.filter((item) => {
      const drawn = this.ready.get(backdropKey(item));
      return !drawn || sizeKeyOf(drawn.size) !== sizeKey;
    });
    if (missing.length === 0) return;
    if (this.worker) {
      this.remaining = missing.length;
      const req: BackdropWorkerRequest = {
        type: "queue",
        generation: this.generation,
        size,
        items: missing,
      };
      this.worker.postMessage(req, []);
      return;
    }

    // Fallback when Workers are unavailable (SSR / jsdom): render synchronously on demand.
    if (typeof document === "undefined") return;
    const [first] = missing;
    if (!first) return;
    const rendered = renderBackdropPixels(
      first.scene,
      first.tone,
      size,
      first.walkthrough === true,
    );
    this.keep(backdropKey(first), {
      width: rendered.width,
      height: rendered.height,
      px: rendered.px,
      size,
      veil: canvasFromPixels(rendered.veil, rendered.width, rendered.height),
      bright: canvasFromPixels(rendered.bright, rendered.width, rendered.height),
      set: rendered.set ? canvasFromPixels(rendered.set, rendered.width, rendered.height) : null,
    });
    this.onReady(first.scene, 0);
  }

  dispose() {
    this.disposed = true;
    this.worker?.terminate();
    this.worker = null;
    this.release();
    for (const entry of this.ready.values()) closeBitmaps(entry);
    this.ready.clear();
    this.view = null;
  }
}
