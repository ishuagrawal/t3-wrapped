import * as Schema from "effect/Schema";
import { useSyncExternalStore } from "react";

import { useLocalStorage } from "../../hooks/useLocalStorage";
import musicM4a from "./wrappedMusic.m4a";
import musicWebm from "./wrappedMusic.webm";

export const useWrappedMusicMuted = () =>
  useLocalStorage("t3-wrapped:music-muted", false, Schema.Boolean);

const subscribeVisibility = (onChange: () => void) => {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
};

export const usePageVisible = () =>
  useSyncExternalStore(subscribeVisibility, () => document.visibilityState === "visible");

/**
 * The story's looping music. The track is only fetched the first time it plays. Browsers allow
 * sound only after a press, so the first `play` must follow one.
 */
export function createWrappedMusic() {
  let audio: HTMLAudioElement | null = null;
  return {
    play() {
      if (!audio) {
        audio = new Audio();
        audio.loop = true;
        audio.src = audio.canPlayType('audio/webm; codecs="opus"') ? musicWebm : musicM4a;
      }
      // A refusal leaves the story silent; it is never worth an error.
      audio.play().catch(() => {});
    },
    pause() {
      audio?.pause();
    },
    /** Back to the quiet opening, for the next start. */
    rewind() {
      if (audio) audio.currentTime = 0;
    },
    dispose() {
      if (!audio) return;
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      audio = null;
    },
  };
}
