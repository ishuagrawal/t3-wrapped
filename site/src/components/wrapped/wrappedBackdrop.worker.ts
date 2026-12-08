import { renderBackdropPixels, type StageSize } from "./wrappedScenery";
import type { SceneId } from "./WrappedScenes";
import type { Tone } from "./wrappedTones";

/** Replaces the queue with these skies, in order; a new generation drops the old size's work. */
export interface BackdropWorkerRequest {
  readonly type: "queue";
  readonly generation: number;
  readonly size: StageSize;
  readonly items: readonly BackdropItem[];
}

/** One sky to draw; `walkthrough` draws the cover framing the standalone site's setup clip. */
export interface BackdropItem {
  readonly scene: SceneId;
  readonly tone: Tone;
  readonly walkthrough?: boolean;
}

export interface BackdropWorkerResponse {
  readonly type: "ready";
  readonly generation: number;
  readonly scene: SceneId;
  readonly walkthrough: boolean;
  readonly width: number;
  readonly height: number;
  readonly px: number;
  readonly veil: ImageBitmap;
  readonly bright: ImageBitmap;
  readonly set: ImageBitmap | null;
}

let activeGeneration = 0;
let activeSize: StageSize | null = null;
let queue: BackdropItem[] = [];
let running = false;

async function drain() {
  if (running) return;
  running = true;
  while (queue.length > 0) {
    const generation = activeGeneration;
    const size = activeSize;
    const item = queue.shift();
    if (!item || !size) break;
    const walkthrough = item.walkthrough === true;
    const rendered = renderBackdropPixels(item.scene, item.tone, size, walkthrough);
    if (generation !== activeGeneration) continue;
    const [veil, bright, set] = await Promise.all([
      createImageBitmap(new ImageData(rendered.veil, rendered.width, rendered.height)),
      createImageBitmap(new ImageData(rendered.bright, rendered.width, rendered.height)),
      rendered.set
        ? createImageBitmap(new ImageData(rendered.set, rendered.width, rendered.height))
        : Promise.resolve(null),
    ]);
    if (generation !== activeGeneration) {
      veil.close();
      bright.close();
      set?.close();
      continue;
    }
    const transfer: Transferable[] = set ? [veil, bright, set] : [veil, bright];
    const message: BackdropWorkerResponse = {
      type: "ready",
      generation,
      scene: item.scene,
      walkthrough,
      width: rendered.width,
      height: rendered.height,
      px: rendered.px,
      veil,
      bright,
      set,
    };
    self.postMessage(message, { transfer });
    // Yield once so a new queue from a rapid click can reorder the remaining scenes.
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  running = false;
}

self.addEventListener("message", (event: MessageEvent<BackdropWorkerRequest>) => {
  const message = event.data;
  activeGeneration = message.generation;
  activeSize = message.size;
  queue = [...message.items];
  void drain();
});
