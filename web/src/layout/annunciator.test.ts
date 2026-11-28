import { describe, expect, it } from "vitest";
import { annunciatorFor } from "./annunciator";

describe("annunciatorFor", () => {
  it.each([
    ["ANNUNCIATOR_STATE_NOMINAL", "nominal", false],
    ["ANNUNCIATOR_STATE_OFF", "off", false],
    ["ANNUNCIATOR_STATE_MINOR_ON", "caution", false],
    ["ANNUNCIATOR_STATE_MINOR_FLASHING", "caution", true],
    ["ANNUNCIATOR_STATE_MAJOR_ON", "warning", false],
    ["ANNUNCIATOR_STATE_MAJOR_FLASHING", "warning", true],
  ])("shows %s as %s", (value, level, flashing) => {
    expect(annunciatorFor(value)).toEqual({ level, flashing });
  });

  it("is off for unspecified, unknown and missing values", () => {
    const off = { level: "off", flashing: false };
    expect(annunciatorFor("ANNUNCIATOR_STATE_UNSPECIFIED")).toEqual(off);
    expect(annunciatorFor("ANNUNCIATOR_STATE_SOMETHING_NEW")).toEqual(off);
    expect(annunciatorFor(undefined)).toEqual(off);
    expect(annunciatorFor(null)).toEqual(off);
  });

  it("lights a yes/no field as a steady warning", () => {
    expect(annunciatorFor(true)).toEqual({ level: "warning", flashing: false });
    expect(annunciatorFor(false)).toEqual({ level: "off", flashing: false });
    expect(annunciatorFor(0)).toEqual({ level: "off", flashing: false });
  });
});
