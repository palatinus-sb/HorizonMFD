// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { SectionCard } from "./SectionCard";

afterEach(cleanup);

it("marks a telemetry section that stopped coming as stale, but not one from the game's log", () => {
  const now = Date.parse("2026-12-29T12:00:10Z");
  const text = (name: string) => render(<SectionCard name={name} section={{ data: {}, updatedAt: "2026-12-29T12:00:00Z" }} now={now} fullscreen={false} onToggleFullscreen={() => {}} onHide={() => {}} />).container.textContent;
  expect(text("vehicle")).toContain("stale");
  cleanup();
  expect(text("log_loadout")).not.toContain("stale");
});
