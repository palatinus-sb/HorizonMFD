import { useState } from "react";
import type { SectionState } from "../types";
import { formatAge } from "../useTelemetry";
import { Card } from "./Card";
import { JsonBlock, Muted } from "./JsonBlock";
import { JsonView } from "./JsonView";

const STALE_AFTER_MS = 2_000;
/** Sections read from the game's log (game_log.proto) are only sent when something in them changes: never stale. */
const FROM_LOG = /^log_/;

interface Props {
  name: string;
  section: SectionState;
  now: number;
  fullscreen: boolean;
  onToggleFullscreen: (name: string) => void;
  onHide: (name: string) => void;
}

export function SectionCard({ name, section, now, fullscreen, onToggleFullscreen, onHide }: Props) {
  const stale = !FROM_LOG.test(name) && section.updatedAt !== null && now - Date.parse(section.updatedAt) > STALE_AFTER_MS;
  const toggleFullscreen = () => onToggleFullscreen(name);

  // Kept here, not in JsonView: the Card unmounts its body while collapsed.
  const [collapsed, setCollapsedIds] = useState<ReadonlySet<string>>(() => new Set());
  const setCollapsed = (ids: string[], collapse: boolean) =>
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (collapse) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  return (
    <Card
      title={name}
      meta={section.updatedAt ? `${stale ? "stale · " : ""}${formatAge(section.updatedAt, now)}` : "no data yet"}
      metaWarn={stale}
      fullscreen={fullscreen}
      onToggleFullscreen={toggleFullscreen}
      onHide={() => onHide(name)}
    >
      {section.data == null ? (
        <Muted>No data received yet.</Muted>
      ) : (
        <JsonBlock fullscreen={fullscreen}>
          <JsonView value={section.data} collapse={{ collapsed, setCollapsed }} />
        </JsonBlock>
      )}
    </Card>
  );
}
