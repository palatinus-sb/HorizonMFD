import type { Thresholds } from "../../layout/types";
import { Hint, NumberField, PanelSection, Row } from "../controls";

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
