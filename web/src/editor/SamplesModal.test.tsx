// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadSamples } from "./samples";
import { SamplesModal } from "./SamplesModal";

beforeEach(() => {
  // antd asks for the screen width, which jsdom doesn't have.
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined }));
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("lists the bundled samples and adds the chosen one", async () => {
  const samples = await loadSamples();
  expect(samples).not.toHaveLength(0);
  const onAdd = vi.fn();
  render(<SamplesModal open busy={false} onAdd={onAdd} onCancel={() => undefined} />);
  for (const sample of samples) {
    await userEvent.click(await screen.findByRole("button", { name: `Add ${sample.name}` }));
    expect(onAdd).toHaveBeenLastCalledWith(sample);
  }
  expect(onAdd).toHaveBeenCalledTimes(samples.length);
});

it("adds nothing while one is being saved", async () => {
  const [first] = await loadSamples();
  render(<SamplesModal open busy onAdd={() => undefined} onCancel={() => undefined} />);
  expect((await screen.findByRole<HTMLButtonElement>("button", { name: `Add ${first.name}` })).disabled).toBe(true);
});
