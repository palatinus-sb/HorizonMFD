// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "./ErrorBoundary";

let broken = true;
function Part() {
  if (broken) throw new Error("no such value");
  return <p>part</p>;
}

beforeEach(() => {
  broken = true;
  vi.useFakeTimers();
  // React logs every error a boundary catches.
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("ErrorBoundary", () => {
  it("shows the fallback, with the error, and leaves what is next to it alone", () => {
    render(
      <>
        <ErrorBoundary fallback={(error) => <p>failed: {(error as Error).message}</p>}>
          <Part />
        </ErrorBoundary>
        <p>neighbour</p>
      </>,
    );
    expect(screen.getByText("failed: no such value")).toBeTruthy();
    expect(screen.getByText("neighbour")).toBeTruthy();
  });

  it("tries again for another resetKey, and not for the same one", () => {
    const view = (key: number) => (
      <ErrorBoundary resetKey={key} fallback="failed">
        <Part />
      </ErrorBoundary>
    );
    const { rerender } = render(view(1));
    broken = false;
    rerender(view(1));
    expect(screen.queryByText("part")).toBeNull();
    rerender(view(2));
    expect(screen.getByText("part")).toBeTruthy();
  });

  it("tries again every retryMs until it works", () => {
    render(
      <ErrorBoundary retryMs={1000} fallback="failed">
        <Part />
      </ErrorBoundary>,
    );
    act(() => void vi.advanceTimersByTime(1000));
    expect(screen.getByText("failed")).toBeTruthy();
    broken = false;
    act(() => void vi.advanceTimersByTime(999));
    expect(screen.queryByText("part")).toBeNull();
    act(() => void vi.advanceTimersByTime(1));
    expect(screen.getByText("part")).toBeTruthy();
  });

  it("stays on the fallback without retryMs", () => {
    render(
      <ErrorBoundary fallback="failed">
        <Part />
      </ErrorBoundary>,
    );
    broken = false;
    act(() => void vi.advanceTimersByTime(60_000));
    expect(screen.getByText("failed")).toBeTruthy();
  });
});
