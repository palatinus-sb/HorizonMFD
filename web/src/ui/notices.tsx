import { notification } from "antd";
import type { NotificationInstance } from "antd/es/notification/interface";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { create } from "zustand";

// Messages never sit in the page, so nothing moves when one comes or goes, and never stay over it, so nothing is
// covered for long. A condition ("can't reach the PC") pops up as a notification for a few seconds, then stays
// listed behind the status icon (NoticeIndicator) in the header or toolbar until it is over. One-off results
// ("Saved") are just notifications (`api.open`), which close by themselves.

export type NoticeTone = "success" | "info" | "warning" | "error";

export interface Notice {
  tone: NoticeTone;
  title: ReactNode;
  description?: ReactNode;
  /** Buttons under the message, in the notification and in the status icon's list. */
  actions?: ReactNode;
  /**
   * Which message this is: it pops up again when this changes. Defaults to the tone and the title (when that is
   * text), so give one when the title changes all the time ("no data for 12 s") or is an element.
   */
  kind?: string;
  /** What it says, to tell when the listed text needs updating. Defaults to `kind`. */
  sig?: string;
  /** Seconds the notification shows (default 5, errors 8). */
  duration?: number;
}

/** The conditions now in force, by key, in the order they started. Read by NoticeIndicator. */
export const useNoticeStore = create<{ notices: Record<string, Notice> }>(() => ({ notices: {} }));

function setListed(key: string, notice: Notice | null) {
  useNoticeStore.setState(({ notices }) => {
    if (!notice) {
      if (!(key in notices)) return {};
      const { [key]: _gone, ...rest } = notices;
      return { notices: rest };
    }
    return { notices: { ...notices, [key]: notice } };
  });
}

/** Notifications that render where `holder` is placed: under that ConfigProvider's theme, and inside `container`. */
export function useNotices(options: { top?: number; container?: () => HTMLElement | null } = {}): readonly [NotificationInstance, ReactNode] {
  // Made once: antd makes a new api whenever the config object changes, and a new api reopens every notice (on a
  // page that renders four times a second, they then never close).
  const [config] = useState(() => {
    const { top = 64, container } = options;
    return {
      placement: "topRight" as const,
      top,
      stack: { threshold: 3 },
      getContainer: container ? () => container() ?? document.body : undefined,
    };
  });
  return notification.useNotification(config);
}

/**
 * The messages that have popped up and are still in force, by kind, for the whole app: another page showing the
 * same one ("can't reach sc-data-tunnel" on setup, then on devices) only lists it. A kind is forgotten when a page
 * sees it end, so it pops up again when it comes back. Leaving a page (unmounting) doesn't forget it.
 */
const popped = new Set<string>();

function kindOf(notice: Notice): string {
  return notice.kind ?? `${notice.tone}|${typeof notice.title === "string" ? notice.title : ""}`;
}

/**
 * A condition, shown while `notice` is non-null: it pops up when it starts (or becomes another message) unless it
 * already popped up on another page (`popped`), and is listed behind the status icon until it goes back to null
 * or the component unmounts.
 */
export function useNotice(api: NotificationInstance, key: string, notice: Notice | null) {
  const latest = useRef(notice);
  // Before the effects below (effects run in order): they read the latest notice without depending on its identity.
  useEffect(() => {
    latest.current = notice;
  });
  const kind = notice ? kindOf(notice) : null;
  const sig = notice ? (notice.sig ?? kind) : null;

  // The list: kept up to date with what it says.
  useEffect(() => {
    setListed(key, latest.current);
  }, [key, sig]);

  // The pop-up: once per message, not on every change of its text, and not again on the next page.
  const shownKind = useRef<string | null>(null);
  useEffect(() => {
    const current = latest.current;
    const previous = shownKind.current;
    shownKind.current = kind;
    // Seen to be over (or to have become another message) here: the next time it comes, it pops up again.
    if (previous !== null && previous !== kind) popped.delete(previous);
    if (!current || kind === null) {
      api.destroy(key);
      return;
    }
    if (popped.has(kind)) return;
    popped.add(kind);
    api.open({
      key,
      type: current.tone,
      title: current.title,
      description: current.description,
      actions: current.actions,
      duration: current.duration ?? (current.tone === "error" ? 8 : 5),
      role: current.tone === "error" ? "alert" : "status",
    });
  }, [api, key, kind]);

  useEffect(
    () => () => {
      api.destroy(key);
      setListed(key, null);
    },
    [api, key],
  );
}

/** A connection problem (viewer/connectionProblem.tsx) as a notice. */
export function problemNotice(problem: { tone: "error" | "warn" | "info"; text: ReactNode } | null): Notice | null {
  if (!problem) return null;
  const tone = problem.tone === "warn" ? "warning" : problem.tone;
  // "No data from the game for 12 s" counts up: the same message, so it pops up once. The unpaired message is the
  // only element (it has a link).
  const text = typeof problem.text === "string" ? problem.text : "element";
  return { tone, title: problem.text, kind: `${tone}|${text.replace(/\d+/g, "#")}`, sig: text };
}
