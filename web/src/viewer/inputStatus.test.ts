import { describe, expect, it } from "vitest";
import type { Status } from "../types";
import { inputProblem } from "./inputStatus";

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
