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
  readonly veil: CanvasImageSource;
  readonly bright: CanvasImageSource;
  readonly set: CanvasImageSource | null;
}

function closeSource(source: CanvasImageSource | null) {
  if (source && typeof ImageBitmap !== "undefined" && source instanceof ImageBitmap) {
    source.close();
  }
}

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

/** Where a drawn sky is kept: per chapter, per variant and per stage size. */
export const backdropKey = (item: Omit<BackdropItem, "tone">, sizeKey: string) =>
  `${item.scene}${item.walkthrough === true ? "+walkthrough" : ""}:${sizeKey}`;

/**
 * Session-scoped backdrop engine for Wrapped: renders all nebula layers off the main thread in a
 * dedicated Web Worker into hardware-ready ImageBitmaps, and releases every bitmap + terminates
 * the worker on dispose so nothing stays allocated after Wrapped closes.
 */
export class WrappedBackdropSession {
  private worker: Worker | null = null;
  private generation = 0;
  private currentSizeKey = "";
  private readonly ready = new Map<string, BackdropBitmaps>();
  private readonly onReady: (scene: SceneId, sizeKey: string, remainingInBatch: number) => void;
  private remaining = 0;
  private disposed = false;

  constructor(onReady: (scene: SceneId, sizeKey: string, remainingInBatch: number) => void) {
    this.onReady = onReady;
    if (typeof Worker !== "undefined" && typeof createImageBitmap === "function") {
      try {
        const worker = new Worker(new URL("./wrappedBackdrop.worker.ts", import.meta.url), {
          type: "module",
        });
        worker.addEventListener("message", (event: MessageEvent<BackdropWorkerResponse>) => {
          const msg = event.data;
          if (this.disposed || msg.generation !== this.generation) {
            msg.veil.close();
            msg.bright.close();
            msg.set?.close();
            return;
          }
          const key = backdropKey(msg, this.currentSizeKey);
          const prev = this.ready.get(key);
          if (prev) {
            closeSource(prev.veil);
            closeSource(prev.bright);
            closeSource(prev.set);
          }
          this.ready.set(key, {
            width: msg.width,
            height: msg.height,
            px: msg.px,
            veil: msg.veil,
            bright: msg.bright,
            set: msg.set,
          });
          this.remaining = Math.max(0, this.remaining - 1);
          this.onReady(msg.scene, this.currentSizeKey, this.remaining);
        });
        this.worker = worker;
      } catch {
        this.worker = null;
      }
    }
  }

  get(item: Omit<BackdropItem, "tone">, size: StageSize | null): BackdropBitmaps | null {
    if (!size) return null;
    return this.ready.get(backdropKey(item, `${size.width}x${size.height}`)) ?? null;
  }

  snapshot(sizeKey: string): Record<string, BackdropBitmaps> {
    const suffix = `:${sizeKey}`;
    const out: Record<string, BackdropBitmaps> = {};
    for (const [key, value] of this.ready) {
      if (key.endsWith(suffix)) out[key] = value;
    }
    return out;
  }

  schedule(size: StageSize, orderedItems: readonly BackdropItem[]) {
    if (this.disposed) return;
    const sizeKey = `${size.width}x${size.height}`;
    if (sizeKey !== this.currentSizeKey) {
      // Clear bitmaps from an obsolete window size immediately.
      for (const entry of this.ready.values()) {
        closeSource(entry.veil);
        closeSource(entry.bright);
        closeSource(entry.set);
      }
      this.ready.clear();
      this.currentSizeKey = sizeKey;
      this.generation += 1;
      if (this.worker) {
        this.remaining = orderedItems.length;
        const req: BackdropWorkerRequest = {
          type: "queue",
          generation: this.generation,
          size,
          items: orderedItems,
        };
        this.worker.postMessage(req, []);
        return;
      }
    } else if (this.worker) {
      // Chapters can change at one size (the story loads, a setup cover connects), so queue every
      // sky still missing rather than only reordering what was queued before.
      const missing = orderedItems.filter((item) => !this.ready.has(backdropKey(item, sizeKey)));
      if (missing.length === 0) return;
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
    const firstMissing = orderedItems.find((item) => !this.ready.has(backdropKey(item, sizeKey)));
    if (!firstMissing) return;
    const rendered = renderBackdropPixels(
      firstMissing.scene,
      firstMissing.tone,
      size,
      firstMissing.walkthrough === true,
    );
    this.ready.set(backdropKey(firstMissing, sizeKey), {
      width: rendered.width,
      height: rendered.height,
      px: rendered.px,
      veil: canvasFromPixels(rendered.veil, rendered.width, rendered.height),
      bright: canvasFromPixels(rendered.bright, rendered.width, rendered.height),
      set: rendered.set ? canvasFromPixels(rendered.set, rendered.width, rendered.height) : null,
    });
    this.onReady(firstMissing.scene, sizeKey, 0);
  }

  dispose() {
    this.disposed = true;
    this.worker?.terminate();
    this.worker = null;
    for (const entry of this.ready.values()) {
      closeSource(entry.veil);
      closeSource(entry.bright);
      closeSource(entry.set);
    }
    this.ready.clear();
  }
}
