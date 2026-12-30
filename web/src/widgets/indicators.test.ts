import { describe, expect, it } from "vitest";
import { messageOf } from "../layout/quantum";
import { ctxWith } from "../layout/testing";
import { themeRef } from "../layout/theme";
import type { QuantumTravel, Shield, Vital, VitalPreset, Widget } from "../layout/types";
import { iconGlyph } from "../layout/icons";
import { GLYPH_NAMES, hasLevel, isGlyph } from "./glyphs";
import { hasVariants, KINDS, resolveWidget, upgradeWidget } from "./registry";
import { arcDash, arcPath, splitRing } from "./ring";
import { faceArcs } from "./shield";
import { presetPatch, VITAL_PRESET_NAMES, VITAL_PRESETS } from "./vitalPresets";

const position = { x: 0, y: 0, w: 2, h: 2 };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const resolve = (w: Widget, sections: Record<string, unknown>, o = {}) => resolveWidget(w, ctxWith(sections), o) as any;

const shield = (extra: Partial<Shield> = {}): Shield => ({ id: "s", kind: "shield", position, ...KINDS.shield.create(), ...extra });
const quantum = (extra: Partial<QuantumTravel> = {}): QuantumTravel => ({ id: "q", kind: "quantum", position, ...KINDS.quantum.create(), ...extra });
const vital = (extra: Partial<Vital> = {}): Vital => ({ id: "v", kind: "vital", position, ...KINDS.vital.create(), ...extra });
/** A tile as the variant picker makes it: the preset alone, nothing of the default tile under it. */
const fromPreset = (preset: VitalPreset, extra: Partial<Vital> = {}): Vital => ({ id: "v", kind: "vital", position, ...presetPatch(preset), ...extra });

describe("the ring", () => {
  it("splits into facings, the first centered at the top, with gaps between", () => {
    expect(splitRing(1, 8)).toEqual([{ from: -180, to: 180 }]);
    expect(splitRing(2, 8)).toEqual([
      { from: -86, to: 86 },
      { from: 94, to: 266 },
    ]);
    expect(splitRing(4, 0).map((a) => (a.from + a.to) / 2)).toEqual([0, 90, 180, 270]);
  });

  it("closes a whole turn: its ends pass each other", () => {
    for (const from of [0, -180]) {
      const [startX, , endX] = [/^M (\S+) (\S+)/, /(\S+) (\S+)$/].flatMap((end) => end.exec(arcPath(45, from, from + 360))!.slice(1).map(Number));
      // Clockwise: to the right at the top, to the left at the bottom.
      expect(Math.sign(endX - startX), String(from)).toBe(from === 0 ? 1 : -1);
    }
  });

  it("fills an arc from its start, from its middle out, or from its end", () => {
    expect(arcDash(0.25)).toEqual({ strokeDasharray: "0.25 2", strokeDashoffset: 0 });
    expect(arcDash(0.5, "middle")).toEqual({ strokeDasharray: "0.5 2", strokeDashoffset: -0.25 });
    expect(arcDash(0.25, "end")).toEqual({ strokeDasharray: "0.25 2", strokeDashoffset: -0.75 });
    expect(arcDash(2).strokeDasharray).toBe("1 2");
  });
});

describe("the shield", () => {
  const faces = (list: number[]) => ({ vehicle: { state: { shields: { level: 0.5, faces: list } } } });

  it("reads every face, with how bad each is", () => {
    const r = resolve(shield(), faces([1, 0.6, 0.4, 0.1]));
    expect(r.faces.map((f: { fraction: number }) => f.fraction)).toEqual([1, 0.6, 0.4, 0.1]);
    expect(r.faces.map((f: { severity: string }) => f.severity)).toEqual(["normal", "normal", "caution", "warning"]);
    expect(r.faces.map((f: { color: string }) => f.color)).toEqual([themeRef("info"), themeRef("info"), themeRef("processing"), themeRef("rejected")]);
    expect(r.level).toBe("50%");
    expect(r.missing).toBe(false);
  });

  it("puts the faces in the game's order: front, back, left, right", () => {
    const middles = (n: number) => faceArcs(n).map((a) => (a.from + a.to) / 2);
    // Degrees clockwise from the top.
    expect(middles(4)).toEqual([0, 180, 270, 90]);
    expect(middles(2)).toEqual([0, 180]);
    expect(middles(1)).toEqual([0]);
    // The game sends no other number now; they'd go clockwise.
    expect(middles(3)).toEqual([0, 120, 240]);
  });

  it("takes its own warning color", () => {
    expect(resolve(shield({ warningColor: "#f0f" }), faces([0.1, 1, 1, 1])).faces[0]).toMatchObject({ severity: "warning", color: "#f0f" });
  });

  it("has as many arcs as the ship has faces, four empty ones without any", () => {
    for (const n of [1, 2, 3, 4]) expect(resolve(shield(), faces(new Array(n).fill(0.3))).faces, String(n)).toHaveLength(n);
    for (const none of [{}, faces([])]) {
      const r = resolve(shield(), none);
      expect(r.faces.map((f: { fraction?: number }) => f.fraction)).toEqual([undefined, undefined, undefined, undefined]);
      expect(r.missing).toBe(true);
    }
  });

  it("scales faces by its range and dims without any", () => {
    expect(resolve(shield({ faceRange: { min: 0, max: 200 } }), faces([50])).faces[0].fraction).toBe(0.25);
    expect(resolve(shield(), {}).missing).toBe(true);
  });

  it("gives each face its number", () => {
    const texts = (list: number[]) => resolve(shield(), faces(list)).faces.map((f: { text?: string }) => f.text);
    expect(texts([1, 0.644, 0.4, 0])).toEqual(["100", "64", "40", "0"]);
    expect(resolve(shield(), {}).faces[0].text).toBeUndefined();
  });

  it("colors the hull by the same limits", () => {
    const hull = (health: number | undefined, extra: Partial<Shield> = {}) => resolve(shield(extra), { vehicle: { state: { health } } }).hull;
    expect(hull(1)).toEqual({ text: "100%", color: themeRef("success") });
    expect(hull(0.49)).toEqual({ text: "49%", color: themeRef("processing") });
    expect(hull(0.1)).toEqual({ text: "10%", color: themeRef("rejected") });
    expect(hull(1, { hullColor: "#0ff" }).color).toBe("#0ff");
    expect(hull(undefined)).toBeUndefined();
    expect(hull(1, { showHull: false })).toBeUndefined();
  });

  it("tells hits by its values, unless turned off or previewed", () => {
    const sections = { vehicle: { state: { health: 0.5, shields: { faces: [1, 0.2] } } } };
    expect(resolve(shield(), sections).reading).toMatchObject({ hull: 0.5, faces: [1, 0.2] });
    expect(resolve(shield({ showHull: false }), sections).reading.hull).toBeUndefined();
    expect(resolve(shield({ flashHits: false }), sections).reading).toBeUndefined();
    expect(resolve(shield(), sections, { forced: "idle" }).reading).toBeUndefined();
  });

  it("loads one saved with its facings and their fields set by hand", () => {
    const saved = { ...shield(), facings: 2, faces: [null, { section: "vehicle", path: "state.shields.level" }] };
    expect(upgradeWidget(saved)).toEqual(shield());
  });
});

describe("the quantum drive", () => {
  const qt = (q: Record<string, unknown>) => ({ vehicle: { state: { quantum_travel: q } } });

  it("is off without a quantum travel message", () => {
    expect(resolve(quantum(), {})).toMatchObject({ phase: "off", state: "idle", phaseText: "OFFLINE", title: "QT", color: themeRef("muted") });
  });

  it("is offline in SCM or stealth mode, read next to the quantum message", () => {
    const at = (mode: string) => ({ vehicle: { state: { quantum_travel: { state: "QUANTUM_TRAVEL_STATE_IDLE", spool_ratio: 0.5 }, master_mode: { mode } } } });
    expect(resolve(quantum(), at("VEHICLE_MASTER_MODE_SCM"))).toMatchObject({ phase: "off", phaseText: "OFFLINE" });
    expect(resolve(quantum(), at("VEHICLE_MASTER_MODE_NAVIGATION")).phase).toBe("spooling");
  });

  it("shows what the drive is doing: spooling, online, calibrating, ready", () => {
    const spooling = resolve(quantum(), qt({ state: "QUANTUM_TRAVEL_STATE_IDLE", spool_ratio: 0.3 }));
    expect(spooling).toMatchObject({ phase: "spooling", state: "processing", phaseText: "SPOOLING", value: "30%", color: themeRef("info") });
    const online = resolve(quantum(), qt({ state: "QUANTUM_TRAVEL_STATE_IDLE", spool_ratio: 1 }));
    expect(online).toMatchObject({ phase: "online", phaseText: "ONLINE", value: undefined });
    const calibrating = resolve(quantum(), qt({ state: "QUANTUM_TRAVEL_STATE_ALIGNING", spool_ratio: 1, calibration_ratio: 0.42 }));
    expect(calibrating).toMatchObject({ phase: "calibrating", phaseText: "CALIBRATING", value: "42%", spool: 1, calibration: 0.42 });
    const ready = resolve(quantum(), qt({ state: "QUANTUM_TRAVEL_STATE_ALIGNING", spool_ratio: 1, calibration_ratio: 1 }));
    expect(ready).toMatchObject({ phase: "ready", phaseText: "READY", animation: "none", color: themeRef("success") });
  });

  it("shows the ETA, distance and destination while traveling", () => {
    const r = resolve(quantum({ phaseLabels: { traveling: "QT ETA" } }), qt({ state: "QUANTUM_TRAVEL_STATE_TRAVELING", eta_seconds: 125, remaining_distance_m: 5e8, destination: { display_name: "Hurston" } }));
    expect(r).toMatchObject({ phase: "traveling", state: "active", phaseText: "QT ETA", value: "2:05", distance: 5e8, destination: "Hurston", color: themeRef("active") });
  });

  it("previews its phases in the editor", () => {
    expect(resolve(quantum(), {}, { forced: "processing" }).phase).toBe("calibrating");
    expect(resolve(quantum(), {}, { forced: "active" })).toMatchObject({ phase: "traveling", travelFraction: 0.4 });
  });

  it("reads the message around the state field picked in the editor", () => {
    expect(messageOf({ section: "vehicle", path: "state.quantum_travel.state" })).toEqual({ section: "vehicle", path: "state.quantum_travel" });
    expect(messageOf({ section: "x", path: "state" })).toEqual({ section: "x", path: "" });
  });
});

describe("the vital tile", () => {
  const vitals = (health: number) => ({ actor: { vitals: { health: { current: health, max: 100 } } } });

  it("starts as health: a ring around a heart, filled by its range", () => {
    const r = resolve(vital(), vitals(80));
    expect(vital().indicator).toBe("circle");
    expect(r).toMatchObject({ severity: "normal", state: "idle", label: "80", sublabel: "HEALTH", fraction: 0.8, missing: false, color: themeRef("text") });
  });

  it("turns caution, then warning, then critical, by its limits", () => {
    expect(resolve(vital(), vitals(40))).toMatchObject({ severity: "caution", state: "processing", color: themeRef("processing") });
    expect(resolve(vital(), vitals(20))).toMatchObject({ severity: "warning", state: "active", color: themeRef("rejected") });
    expect(resolve(vital(), vitals(5))).toMatchObject({ severity: "critical", state: "pressed", color: themeRef("rejected") });
  });

  it("fills the critical plate in the warning color unless it has its own", () => {
    expect(resolve(vital({ warningColor: "#f00" }), vitals(5)).color).toBe("#f00");
    expect(resolve(vital({ warningColor: "#f00", criticalColor: "#900" }), vitals(5)).color).toBe("#900");
    expect(resolve(vital({ warningColor: "#f00", criticalColor: "#900" }), vitals(20)).color).toBe("#f00");
  });

  it("previews each level in the editor", () => {
    const previews = (["idle", "processing", "active", "pressed"] as const).map((forced) => resolve(vital(), vitals(80), { forced }).severity);
    expect(previews).toEqual(["normal", "caution", "warning", "critical"]);
  });

  it("is dim without a value, except in the editor's preview", () => {
    expect(resolve(vital(), {})).toMatchObject({ missing: true, label: "—", severity: "normal" });
    expect(resolve(vital(), {}, { forced: "active" })).toMatchObject({ missing: false, severity: "warning" });
  });

  it("makes a tile from a preset", () => {
    const patch = presetPatch("radiation");
    expect(patch).toMatchObject({ preset: "radiation", icon: { glyph: "radiation" }, cautionAbove: 0, warningAbove: 125, criticalAbove: 175 });
    expect(patch.indicator).toBeUndefined();
    // A copy: changing the widget never changes the preset.
    expect(patch.value).not.toBe(VITAL_PRESETS.radiation.fields.value);
    const r = resolve(fromPreset("radiation"), { actor: { environment: { ambient_radiation_rate: 372 } } });
    expect(r).toMatchObject({ label: "372R/s", severity: "critical" });
  });

  it("shows oxygen, sent as 0–1, as a percentage with its limits", () => {
    const at = (current: number) => resolve(fromPreset("oxygen"), { actor: { vitals: { oxygen: { current, max: 1 } } } });
    expect(at(1)).toMatchObject({ label: "100%", severity: "normal", fraction: 1 });
    expect([0.25, 0.1, 0.04].map((o2) => at(o2).severity)).toEqual(["caution", "warning", "critical"]);
  });

  it("shows the crime stat in a badge: clean, then a caution, then a warning, never critical", () => {
    const crime = fromPreset("crime-stat");
    const at = (cs: number) => resolve(crime, { actor: { state: { crime_stat: cs } } });
    expect(at(0)).toMatchObject({ severity: "normal", color: themeRef("info"), label: "0", sublabel: "CRIME" });
    expect([1, 2, 3, 5].map((cs) => at(cs).severity)).toEqual(["caution", "caution", "warning", "warning"]);
    expect(crime).toMatchObject({ icon: { glyph: "badge" }, valueInside: true });
  });

  it("says whether the air is breathable: a warning when it isn't", () => {
    const air = fromPreset("breathable-air");
    const at = (breathable_atmosphere?: boolean) => resolve(air, { actor: { environment: { breathable_atmosphere } } });
    expect(at(true)).toMatchObject({ severity: "normal", color: themeRef("text"), label: "SAFE", sublabel: "AIR", missing: false });
    expect(at(false)).toMatchObject({ severity: "warning", color: themeRef("rejected"), label: "UNSAFE", missing: false });
    expect(at()).toMatchObject({ severity: "normal", label: "—", missing: true });
  });

  it("hides the second line when asked, keeping its text", () => {
    const crime = fromPreset("crime-stat", { showSublabel: false });
    expect(resolve(crime, { actor: { state: { crime_stat: 0 } } })).toMatchObject({ label: "0", sublabel: undefined });
    expect(crime.sublabel).toBe("CRIME");
  });

  it("is added from a variant per preset, each making its preset", () => {
    const variants = KINDS.vital.variants ?? [];
    expect(variants.map((v) => v.id)).toEqual(VITAL_PRESET_NAMES);
    for (const v of variants) expect(v.create()).toEqual(presetPatch(v.id as VitalPreset));
    expect(variants.find((v) => v.id === "health")?.hint).toBe("actor › vitals.health");
    expect(hasVariants("vital")).toBe(true);
    expect(hasVariants("shield")).toBe(false);
  });

  it("fills its range on an arc, a circle, a bar or the icon's thermometer", () => {
    for (const indicator of ["arc", "circle", "bar"] as const) expect(resolve(vital({ indicator }), vitals(30)).fraction, indicator).toBe(0.3);
    expect(resolve(vital({ indicator: undefined }), vitals(30)).fraction).toBeUndefined();
    const body = fromPreset("body-temperature");
    expect(body.indicator).toBe("glyph");
    expect(resolve(body, { actor: { vitals: { body_temperature: { current: 36 } } } }).fraction).toBe(0.5);
    // Only icons with a gauge draw it: a heart has none.
    expect(resolve(vital({ indicator: "glyph" }), vitals(30)).fraction).toBeUndefined();
  });

  it("draws no indicator for a value without a range, such as yes or no", () => {
    const air = fromPreset("breathable-air", { indicator: "arc" });
    expect(resolve(air, { actor: { environment: { breathable_atmosphere: true } } }).fraction).toBeUndefined();
    expect(resolve(air, {}, { forced: "idle" }).fraction).toBeUndefined();
  });

  it("has a gauge only in the thermometer icons", () => {
    expect(GLYPH_NAMES.filter(hasLevel)).toEqual(["body-temp", "thermometer"]);
  });

  it("loads an older ringed tile with the arc", () => {
    const old = { ...vital({ indicator: undefined }), ring: true } as unknown as Vital;
    const loaded = upgradeWidget(old);
    expect(loaded.indicator).toBe("arc");
    expect("ring" in loaded).toBe(false);
  });

  it("has a built-in icon and a field for every preset", () => {
    for (const name of VITAL_PRESET_NAMES) {
      const { fields } = VITAL_PRESETS[name];
      expect(isGlyph(iconGlyph(fields.icon)), name).toBe(true);
      expect(fields.value?.path, name).toBeTruthy();
      // An indicator needs a range to fill.
      if (fields.indicator) expect(fields.value?.range, name).toBeDefined();
    }
  });
});

describe("indicator icons", () => {
  it("start with a built-in glyph", () => {
    expect(shield().icon).toEqual({ glyph: "ship" });
    expect(vital().icon).toEqual({ glyph: "heart" });
  });

  it("load the older separate glyph field as the icon, an uploaded image winning", () => {
    const old = { id: "v", kind: "vital", position, glyph: "oxygen" } as unknown as Vital;
    expect(upgradeWidget(old)).toEqual({ id: "v", kind: "vital", position, icon: { glyph: "oxygen" } });
    const withImage = { ...old, icon: { image: "me.png" } };
    expect(upgradeWidget(withImage)).toEqual({ id: "v", kind: "vital", position, icon: { image: "me.png" } });
    const oldShield = { id: "s", kind: "shield", position, facings: 4, glyph: "ship" } as unknown as Shield;
    expect(upgradeWidget(oldShield)).toEqual({ id: "s", kind: "shield", position, icon: { glyph: "ship" } });
  });
});
