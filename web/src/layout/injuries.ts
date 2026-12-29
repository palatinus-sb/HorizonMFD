import { toNumber } from "./values";

// The player's injuries (log_injuries, LogInjuries in server/src/HorizonMFD.Core/GameLog/game_log.proto),
// read by the app from the game's log.

export type BodyPart = "head" | "torso" | "leftArm" | "rightArm" | "leftLeg" | "rightLeg";

export type Severity = "minor" | "moderate" | "severe";

export interface Injury {
  part: BodyPart;
  severity: Severity;
  /** The treatment it takes, 1 the most; none when the log has no number. */
  tier?: number;
}

export const BODY_PART_LABELS: Record<BodyPart, string> = { head: "Head", torso: "Torso", leftArm: "Left arm", rightArm: "Right arm", leftLeg: "Left leg", rightLeg: "Right leg" };

const PARTS: Record<string, BodyPart> = {
  BODY_PART_HEAD: "head",
  BODY_PART_TORSO: "torso",
  BODY_PART_LEFT_ARM: "leftArm",
  BODY_PART_RIGHT_ARM: "rightArm",
  BODY_PART_LEFT_LEG: "leftLeg",
  BODY_PART_RIGHT_LEG: "rightLeg",
};
const SEVERITIES: Record<string, Severity> = { INJURY_SEVERITY_MINOR: "minor", INJURY_SEVERITY_MODERATE: "moderate", INJURY_SEVERITY_SEVERE: "severe" };

/** The injuries in a log message, in its order (the worst first); none without a list. */
export function injuriesOf(raw: unknown): Injury[] {
  const list = raw && typeof raw === "object" ? (raw as Record<string, unknown>).injuries : undefined;
  if (!Array.isArray(list)) return [];
  return list.flatMap((item: unknown) => {
    if (!item || typeof item !== "object") return [];
    const { body_part, severity, tier } = item as Record<string, unknown>;
    const part = PARTS[String(body_part)];
    const how = SEVERITIES[String(severity)];
    return part && how ? [{ part, severity: how, tier: toNumber(tier) || undefined }] : [];
  });
}

/** Injuries in words, for screen readers. */
export function describeInjuries(injuries: Injury[]): string {
  if (injuries.length === 0) return "No injuries";
  return `Injuries: ${injuries.map(({ part, severity, tier }) => `${BODY_PART_LABELS[part].toLowerCase()} ${severity}${tier ? ` tier ${tier}` : ""}`).join(", ")}`;
}
