import type { SectionState } from "../types";
import { formatAge } from "../useTelemetry";
import { Card } from "./Card";
import { JsonBlock, Muted } from "./JsonBlock";
import { JsonView } from "./JsonView";

const STALE_AFTER_MS = 2_000;

interface Props {
  name: string;
  section: SectionState;
  now: number;
  fullscreen: boolean;
  onToggleFullscreen: (name: string) => void;
}

export function SectionCard({ name, section, now, fullscreen, onToggleFullscreen }: Props) {
  const stale = section.updatedAt !== null && now - Date.parse(section.updatedAt) > STALE_AFTER_MS;
  const toggleFullscreen = () => onToggleFullscreen(name);

  return (
    <Card
      title={name}
      meta={section.updatedAt ? `${stale ? "stale · " : ""}${formatAge(section.updatedAt, now)}` : "no data yet"}
      metaWarn={stale}
      fullscreen={fullscreen}
      onToggleFullscreen={toggleFullscreen}
    >
      {section.data == null ? (
        <Muted>No data received yet.</Muted>
      ) : (
        <JsonBlock fullscreen={fullscreen}>
          <JsonView value={section.data} />
        </JsonBlock>
      )}
    </Card>
  );
}
