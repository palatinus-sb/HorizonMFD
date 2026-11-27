import { describe, expect, it } from "vitest";
import { cellStyle } from "../viewer/gridParts";
import { PlainWidget } from "../viewer/widgets/PlainWidget";
import { rendererFor } from "../viewer/widgets/registry";
import { TouchButton } from "../viewer/widgets/TouchButton";
import { buttonLook } from "./looks";
import type { ResolvedWidget } from "./states";
import type { Widget } from "./types";

describe("buttonLook", () => {
  it("is touch for buttons and toggles that don't say", () => {
    expect(buttonLook({ type: "button" })).toBe("touch");
    expect(buttonLook({ type: "toggle", display: {} as never })).toBe("touch");
  });

  it("is plain when the layout asks for it", () => {
    expect(buttonLook({ type: "button", display: { look: "plain" } })).toBe("plain");
  });

  it("is touch for unknown looks", () => {
    expect(buttonLook({ type: "toggle", display: { look: "shiny" } as never })).toBe("touch");
  });

  it("is missing for other widget types", () => {
    expect(buttonLook({ type: "gauge", display: { look: "arc" } })).toBeUndefined();
    expect(buttonLook({ type: "label" })).toBeUndefined();
  });
});

describe("cellStyle", () => {
  const position = { x: 0, y: 0, w: 1, h: 1 };

  it("gives buttons and toggles only their state's frame color", () => {
    const toggle: Widget = { id: "t", type: "toggle", position };
    const resolved: ResolvedWidget = { state: "active", style: {}, animation: "none", inert: false, color: "#0f0" };
    const style = cellStyle(toggle, resolved) as Record<string, unknown>;
    expect(style["--button-color"]).toBe("#0f0");
    expect(style.borderColor).toBeUndefined();
    expect(style.background).toBeUndefined();
  });

  it("gives display widgets their own colors, or the zone color", () => {
    const bar: Widget = { id: "b", type: "bar", position };
    const own: ResolvedWidget = { state: "idle", style: { border: "#f00", background: "#111" }, animation: "none", inert: false };
    expect(cellStyle(bar, own)).toMatchObject({ borderColor: "#f00", background: "#111" });
    const zoned: ResolvedWidget = { state: "idle", style: {}, animation: "none", inert: false, zoneColor: "red" };
    expect(cellStyle(bar, zoned)).toMatchObject({ borderColor: "red", color: "red" });
  });
});

describe("rendererFor", () => {
  it("draws touch buttons and toggles with TouchButton", () => {
    expect(rendererFor({ type: "button" })).toBe(TouchButton);
    expect(rendererFor({ type: "toggle" })).toBe(TouchButton);
  });

  it("draws plain buttons and other types with the placeholder", () => {
    expect(rendererFor({ type: "button", display: { look: "plain" } })).toBe(PlainWidget);
    expect(rendererFor({ type: "readout" })).toBe(PlainWidget);
  });
});
