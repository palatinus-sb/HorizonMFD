import NoSleep from "nosleep.js";
import { useEffect, useState } from "react";

/** The Fullscreen API, where the browser has it (not on iPhone Safari). */
export function useFullscreen() {
  const supported = typeof document !== "undefined" && document.fullscreenEnabled === true;
  const [active, setActive] = useState(() => typeof document !== "undefined" && document.fullscreenElement != null);

  useEffect(() => {
    const onChange = () => setActive(document.fullscreenElement != null);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const toggle = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void document.documentElement.requestFullscreen({ navigationUI: "hide" }).catch(() => undefined);
  };

  return { supported, active, toggle };
}

export type WakeLockMode = "api" | "video";

/**
 * Keeps the screen on while the viewer is visible. The Wake Lock API needs a secure context, so on
 * plain http:// LAN addresses (docs/PLAN.md, Decisions) a tiny silent video plays on a loop instead
 * (NoSleep.js), which phones treat as watching a video and don't dim for. Playing it may need a tap
 * first, so every tap starts it again until it runs.
 */
export function useWakeLock(enabled = true) {
  const mode: WakeLockMode = typeof navigator !== "undefined" && "wakeLock" in navigator && window.isSecureContext ? "api" : "video";
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (!enabled || mode !== "api") return;
    let sentinel: WakeLockSentinel | null = null;
    let cancelled = false;
    const acquire = async () => {
      if (document.visibilityState !== "visible" || sentinel) return;
      try {
        const lock = await navigator.wakeLock.request("screen");
        if (cancelled) {
          void lock.release();
          return;
        }
        sentinel = lock;
        setHeld(true);
        lock.addEventListener("release", () => {
          sentinel = null;
          setHeld(false);
        });
      } catch {
        setHeld(false);
      }
    };
    // The browser drops the lock when the page is hidden; take it again when it comes back.
    const onVisibility = () => void acquire();
    document.addEventListener("visibilitychange", onVisibility);
    void acquire();
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibility);
      void sentinel?.release();
    };
  }, [enabled, mode]);

  useEffect(() => {
    if (!enabled || mode !== "video") return;
    const noSleep = new NoSleep();
    let playing = false;
    let cancelled = false;
    const start = () => {
      if (playing || document.visibilityState !== "visible") return;
      noSleep.enable().then(
        () => {
          if (cancelled) return;
          playing = true;
          setHeld(true);
        },
        // Not allowed without a tap yet: the next tap tries again.
        () => undefined,
      );
    };
    // A hidden page pauses the video: start it again when the page comes back.
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        start();
      } else {
        playing = false;
        setHeld(false);
      }
    };
    document.addEventListener("pointerdown", start, true);
    document.addEventListener("visibilitychange", onVisibility);
    start();
    return () => {
      cancelled = true;
      document.removeEventListener("pointerdown", start, true);
      document.removeEventListener("visibilitychange", onVisibility);
      noSleep.disable();
      setHeld(false);
    };
  }, [enabled, mode]);

  return { mode, held };
}

/** The window's usable size, in CSS px. */
export function useViewportSize() {
  const read = () => ({
    width: Math.round(window.visualViewport?.width ?? window.innerWidth),
    height: Math.round(window.visualViewport?.height ?? window.innerHeight),
  });
  const [size, setSize] = useState(read);
  useEffect(() => {
    const onResize = () => setSize(read());
    window.addEventListener("resize", onResize);
    window.visualViewport?.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.visualViewport?.removeEventListener("resize", onResize);
    };
  }, []);
  return size;
}

/** Whether the main pointer is a finger: a phone or tablet, which the user can turn. */
export function useCoarsePointer() {
  const query = "(pointer: coarse)";
  const [coarse, setCoarse] = useState(() => typeof window !== "undefined" && window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const onChange = () => setCoarse(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);
  return coarse;
}

/** `screen.orientation.lock` is in browsers (fullscreen only, mostly Android) but not in lib.dom. */
interface LockableOrientation {
  lock?: (orientation: "portrait" | "landscape") => Promise<void>;
  unlock?: () => void;
}

/**
 * Locks the screen to a layout's orientation while in full screen, where the browser allows it
 * (Chrome on Android). Elsewhere it does nothing, and the viewer turns the page instead.
 */
export function useOrientationLock(orientation: "portrait" | "landscape" | undefined, fullscreen: boolean) {
  useEffect(() => {
    if (!orientation || !fullscreen) return;
    const screenOrientation = window.screen.orientation as (ScreenOrientation & LockableOrientation) | undefined;
    if (!screenOrientation?.lock) return;
    let locked = false;
    screenOrientation
      .lock(orientation)
      .then(() => {
        locked = true;
      })
      .catch(() => undefined);
    return () => {
      if (locked) screenOrientation.unlock?.();
    };
  }, [orientation, fullscreen]);
}
