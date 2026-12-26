import styled from "@emotion/styled";
import { useState, type SyntheticEvent } from "react";
import { iconGlyph, iconImage, imageUrl } from "../layout/icons";
import type { Severity } from "../layout/severity";
import { themeRef } from "../layout/theme";
import type { IconRef, Thresholds, WidgetState } from "../layout/types";
import { Hint, NumberField, PanelSection, Row } from "../editor/controls";
import { Glyph, isGlyph } from "./glyphs";

// What the ship & player indicators (shield, quantum, vital) share: their picture, their caution,
// warning and critical colors, and the editor's threshold fields.

export const SEVERITY_DEFAULTS = {
  caution: themeRef("processing"),
  warning: themeRef("rejected"),
} as const;

/**
 * The editor previews a severity as a state: normal is idle, caution processing, warning active and
 * critical pressed (a readout never takes presses, so its cell only looks pressed when told to).
 */
export const SEVERITY_STATE: Record<Severity, WidgetState> = { normal: "idle", caution: "processing", warning: "active", critical: "pressed" };
export const SEVERITY_STATES: readonly WidgetState[] = ["idle", "processing", "active", "pressed"];
export const SEVERITY_STATE_LABELS: Partial<Record<WidgetState, string>> = { idle: "Normal", processing: "Caution", active: "Warning", pressed: "Critical" };

/** The severity the editor's preview forces, if any. */
export function forcedSeverity(forced: WidgetState | undefined): Severity | undefined {
  return forced === undefined ? undefined : (Object.keys(SEVERITY_STATE) as Severity[]).find((s) => SEVERITY_STATE[s] === forced);
}

const Img = styled.img`
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
  pointer-events: none;
`;

/**
 * The indicator's picture, filling its box: the icon's glyph, or its uploaded image (nothing when it can't load).
 * `level` (0–1) fills a glyph that has a gauge in it (glyphs.tsx, hasLevel); others ignore it.
 */
export function Art({ icon, level }: { icon: IconRef | undefined; level?: number }) {
  const image = iconImage(icon);
  const glyph = iconGlyph(icon);
  const [failed, setFailed] = useState<string | null>(null);
  const onError = (e: SyntheticEvent<HTMLImageElement>) => setFailed(e.currentTarget.dataset.image ?? null);
  if (isGlyph(glyph)) return <Glyph name={glyph} level={level} />;
  if (image && failed !== image) return <Img src={imageUrl(image)} data-image={image} alt="" draggable={false} onError={onError} />;
  return null;
}

/** Whether the icon draws anything: a glyph or an uploaded image. */
export function hasIcon(icon: IconRef | undefined): boolean {
  return isGlyph(iconGlyph(icon)) || iconImage(icon) !== undefined;
}

/**
 * An indicator saved with the older separate `glyph` field (before IconRef took glyphs): it
 * becomes the icon, unless the widget also had an uploaded image, which won then.
 */
export function upgradeGlyph(raw: Record<string, unknown>): Record<string, unknown> {
  if (!("glyph" in raw)) return raw;
  const { glyph, ...rest } = raw;
  if (rest.icon === undefined && typeof glyph === "string" && glyph !== "") rest.icon = { glyph };
  return rest;
}

type Level = "caution" | "warning" | "critical";

const LEVEL_NAMES: Record<Level, string> = { caution: "Caution", warning: "Warning", critical: "Critical" };

interface ThresholdProps {
  value: Thresholds;
  onPatch: (patch: Thresholds, field: string) => void;
  hint: string;
  /** The levels it offers. Default: all three. */
  levels?: readonly Level[];
  /** Offer only the "below" limits (the shield's faces). */
  belowOnly?: boolean;
}

const ALL_LEVELS: readonly Level[] = ["caution", "warning", "critical"];

/** When a reading is a caution, a warning or critical (Data tab). */
export function ThresholdSection({ value, onPatch, hint, levels = ALL_LEVELS, belowOnly }: ThresholdProps) {
  const row = (level: Level, side: "Below" | "Above") => {
    const key = `${level}${side}` as keyof Thresholds;
    return (
      <Row key={key} label={`${LEVEL_NAMES[level]} ${side.toLowerCase()}`}>
        {(id) => <NumberField id={id} value={value[key]} onChange={(n) => onPatch({ [key]: n }, key)} placeholder="off" />}
      </Row>
    );
  };
  return (
    <PanelSection>
      <h3>{levels.map((l) => LEVEL_NAMES[l]).join(", ").replace(/, (?=[^,]*$)/, " and ")} limits</h3>
      <Hint>{hint}</Hint>
      {levels.map((l) => row(l, "Below"))}
      {!belowOnly && levels.map((l) => row(l, "Above"))}
    </PanelSection>
  );
}
