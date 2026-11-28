import { describe, expect, it } from "vitest";
import type { Status } from "../types";
import type { Layout, Widget } from "../layout/types";
import { hasActions, inputProblem } from "./inputStatus";

const status = (input: Partial<NonNullable<Status["input"]>>, running = true): Status => ({
  connected: true,
  grpcAddress: "127.0.0.1:2942",
  lastFrameAt: null,
  framesReceived: 0,
  connectedSince: null,
  lastError: null,
  game: { running },
  input: { supported: true, gameFocused: true, gameElevated: false, ...input },
});

describe("inputProblem", () => {
  it("is quiet when presses can be sent", () => {
    expect(inputProblem(status({}), true)).toBeNull();
  });

  it("is quiet for layouts without actions, and when the game isn't running", () => {
    expect(inputProblem(status({ gameFocused: false }), false)).toBeNull();
    expect(inputProblem(status({ gameFocused: false }, false), true)).toBeNull();
    expect(inputProblem(null, true)).toBeNull();
  });

  it("names the focus problem", () => {
    expect(inputProblem(status({ gameFocused: false }), true)).toMatch(/isn't the focused window/);
  });

  it("says nothing about focus when the focus check is off", () => {
    expect(inputProblem(status({ gameFocused: false, focusCheck: false }), true)).toBeNull();
    expect(inputProblem(status({ gameFocused: false, focusCheck: true }), true)).toMatch(/isn't the focused window/);
    expect(inputProblem(status({ gameFocused: false, gameElevated: true, focusCheck: false }), true)).toMatch(/administrator/);
  });

  it("puts elevation before focus, since focusing the game won't help", () => {
    expect(inputProblem(status({ gameFocused: false, gameElevated: true }), true)).toMatch(/administrator/);
  });

  it("says when the PC can't send input at all", () => {
    expect(inputProblem(status({ supported: false }), true)).toMatch(/can't send key presses/);
  });
});

describe("hasActions", () => {
  const layout = (widgets: Widget[]): Layout => ({ id: "l", version: 2, name: "L", grid: { columns: 2, rows: 1, gap: 8 }, pages: [{ id: "p", name: "P", groups: [], widgets }] });
  const position = { x: 0, y: 0, w: 1, h: 1 };
  const tap = { kind: "tap" as const, keys: { modifiers: [], key: "e" } };

  it("counts a button's action and a rocker switch's", () => {
    expect(hasActions(layout([{ id: "a", kind: "touch-button", label: "A", position }]))).toBe(false);
    expect(hasActions(layout([{ id: "a", kind: "touch-button", label: "A", position, action: tap }]))).toBe(true);
    expect(hasActions(layout([{ id: "r", kind: "rocker", position, switches: [{ label: "ENG" }, { label: "SENS", action: tap }] }]))).toBe(true);
  });
});
