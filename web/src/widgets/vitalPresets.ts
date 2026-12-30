import { themeRef } from "../layout/theme";
import type { DataBinding, ValueRef, Vital, VitalPreset, WidgetOwn } from "../layout/types";
import type { KindVariant } from "./kind";

// The vital tile's variants: one per stat the game sends (actor › vitals, environment and state).
// Each sets the icon, the field, how it's written, its range, its indicator and its limits; a new
// tile is made from one (the editor's variant picker) and is its own from then on. The limits
// (caution, warning, critical) are a starting point, in the game's units.

type PresetFields = Partial<WidgetOwn<Vital>>;

const actor = (path: string): ValueRef => ({ section: "actor", path });

/** A gauge of actor › vitals (current and max) as a value with its range. */
const vitalGauge = (name: string, extra: Partial<DataBinding> = {}): DataBinding => ({
  ...actor(`vitals.${name}.current`),
  format: { decimals: 0 },
  range: { min: 0, max: actor(`vitals.${name}.max`) },
  ...extra,
});

export const VITAL_PRESETS: Record<VitalPreset, { label: string; fields: PresetFields }> = {
  health: { label: "Health", fields: { icon: { glyph: "heart" }, value: vitalGauge("health"), indicator: "circle", sublabel: "HEALTH", cautionBelow: 50, warningBelow: 25, criticalBelow: 10 } },
  oxygen: {
    label: "Oxygen",
    // Unlike the others, the game sends it as 0–1.
    fields: { icon: { glyph: "oxygen" }, value: vitalGauge("oxygen", { format: { scale: 100, decimals: 0, unit: "%" } }), indicator: "arc", sublabel: "O₂", cautionBelow: 0.3, warningBelow: 0.15, criticalBelow: 0.05 },
  },
  "breathable-air": {
    label: "Breathable air",
    // A yes/no field: no counts as 0, a warning (not critical: it's normal in space, with a helmet on).
    fields: { icon: { glyph: "lungs" }, value: { ...actor("environment.breathable_atmosphere"), format: { enumLabels: { true: "SAFE", false: "UNSAFE" } } }, sublabel: "AIR", warningBelow: 1 },
  },
  hunger: { label: "Hunger", fields: { icon: { glyph: "hunger" }, value: vitalGauge("hunger"), indicator: "arc", sublabel: "FOOD", cautionBelow: 30, warningBelow: 10, criticalBelow: 3 } },
  thirst: { label: "Thirst", fields: { icon: { glyph: "thirst" }, value: vitalGauge("thirst"), indicator: "arc", sublabel: "WATER", cautionBelow: 30, warningBelow: 10, criticalBelow: 3 } },
  "body-temperature": {
    label: "Body temperature",
    fields: {
      icon: { glyph: "body-temp" },
      value: { ...actor("vitals.body_temperature.current"), format: { decimals: 1, unit: "°C" }, range: { min: 30, max: 42 } },
      // The figure's thermometer fills over the 30–42 °C range.
      indicator: "glyph",
      sublabel: "BODY TEMP",
      cautionBelow: 35,
      cautionAbove: 38.5,
      warningBelow: 34,
      warningAbove: 40,
      criticalBelow: 32,
      criticalAbove: 41,
    },
  },
  "external-temperature": {
    label: "Outside temperature",
    fields: { icon: { glyph: "thermometer" }, value: { ...actor("environment.external_temperature"), format: { decimals: 0, unit: "°C" }, range: { min: -100, max: 150 } }, sublabel: "OUTSIDE", cautionBelow: -20, cautionAbove: 50, warningBelow: -60, warningAbove: 100, criticalBelow: -120, criticalAbove: 200 },
  },
  radiation: {
    label: "Radiation",
    fields: { icon: { glyph: "radiation" }, value: { ...actor("environment.ambient_radiation_rate"), format: { decimals: 0, unit: "R/s" } }, sublabel: "RADIATION", cautionAbove: 0, warningAbove: 125, criticalAbove: 175 },
  },
  "heart-rate": {
    label: "Heart rate",
    fields: { icon: { glyph: "pulse" }, value: { ...actor("vitals.heart_rate"), format: { decimals: 0, unit: "bpm" } }, cautionAbove: 150, warningAbove: 180, criticalAbove: 200 },
  },
  intoxication: {
    label: "Intoxication",
    fields: { icon: { glyph: "pill" }, value: { ...actor("vitals.intoxication_level"), format: { decimals: 0 } }, sublabel: "INTOX", cautionAbove: 0, warningAbove: 2, criticalAbove: 4 },
  },
  "crime-stat": {
    label: "Crime stat",
    // 0 is clean (the info color); 1–2 a caution, 3–5 a warning.
    fields: { icon: { glyph: "badge" }, value: { ...actor("state.crime_stat"), format: { decimals: 0 } }, valueInside: true, sublabel: "CRIME", color: themeRef("info"), cautionAbove: 0, warningAbove: 2 },
  },
  pressure: { label: "Pressure", fields: { icon: { glyph: "pressure" }, value: { ...actor("vitals.pressure"), format: { decimals: 1 } }, sublabel: "PRESSURE" } },
  gravity: { label: "Gravity", fields: { icon: { glyph: "gravity" }, value: { ...actor("vitals.gravity"), format: { decimals: 2 } }, sublabel: "GRAVITY" } },
};

export const VITAL_PRESET_NAMES = Object.keys(VITAL_PRESETS) as VitalPreset[];

/** A new tile's fields from a preset: a copy, so changing the tile never changes the preset. */
export function presetPatch(preset: VitalPreset): WidgetOwn<Vital> {
  return { preset, ...structuredClone(VITAL_PRESETS[preset].fields) };
}

/** Where a preset reads from, for the variant picker: e.g. "actor › vitals.health". */
function readsFrom(preset: VitalPreset): string | undefined {
  const value = VITAL_PRESETS[preset].fields.value;
  return value ? `${value.section} › ${value.path.replace(/\.current$/, "")}` : undefined;
}

/** The vital tile's variants, in the picker's order. */
export const VITAL_VARIANTS: readonly KindVariant<Vital>[] = VITAL_PRESET_NAMES.map((preset) => ({
  id: preset,
  label: VITAL_PRESETS[preset].label,
  hint: readsFrom(preset),
  create: () => presetPatch(preset),
}));
