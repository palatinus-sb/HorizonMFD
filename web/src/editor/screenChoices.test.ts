import { describe, expect, it } from "vitest";
import type { PairedDevice } from "../devices/types";
import { screenChoices } from "./NewLayoutModal";

const device = (id: string, name: string, screen: PairedDevice["screen"]): PairedDevice => ({ id, name, pairedAt: "", lastSeen: "", screen, anyKey: false });

describe("screenChoices", () => {
  it("offers each paired device's reported screen both ways round, and skips the ones without", () => {
    const choices = screenChoices([device("t", "Tablet", { width: 800, height: 1280, pixelRatio: 2, reportedAt: "" }), device("p", "Phone", null)]);
    expect(choices.map((c) => c.label)).toEqual(["Tablet, landscape (1280×800)", "Tablet, portrait (800×1280)"]);
    expect(choices[0]).toMatchObject({ size: { width: 1280, height: 800 }, device: { deviceId: "t", deviceName: "Tablet" } });
  });
});
