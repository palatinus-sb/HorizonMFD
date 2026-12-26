// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NumberField } from "./controls";

afterEach(cleanup);

const input = () => screen.getByRole<HTMLInputElement>("spinbutton");

/** A field whose owner puts a default in place of an empty value, as the panels do. */
function WithDefault({ onValue }: { onValue?: (value: number | undefined) => void }) {
  // Not the default: only then does clearing the field change the value.
  const [value, setValue] = useState(300);
  const change = (next: number | undefined) => {
    onValue?.(next);
    setValue(next ?? 500);
  };
  return <NumberField value={value} onChange={change} min={10} max={1000} integer />;
}

describe("NumberField", () => {
  it("stays empty while retyping, so the default doesn't get in front of the new number", async () => {
    render(<WithDefault />);
    await userEvent.clear(input());
    expect(input().value).toBe("");
    await userEvent.type(input(), "20");
    expect(input().value).toBe("20");
  });

  it("shows the default when left empty", async () => {
    render(<WithDefault />);
    await userEvent.clear(input());
    await userEvent.tab();
    expect(input().value).toBe("500");
  });

  it("only passes on numbers in range, and marks the others", async () => {
    const onValue = vi.fn();
    render(<WithDefault onValue={onValue} />);
    await userEvent.clear(input());
    onValue.mockClear();
    await userEvent.type(input(), "2000");
    expect(onValue.mock.calls).toEqual([[20], [200]]);
    expect(input().getAttribute("aria-invalid")).toBe("true");
  });

  it("follows a value changed elsewhere, e.g. by undo", () => {
    const { rerender } = render(<NumberField value={5} onChange={() => undefined} />);
    rerender(<NumberField value={7} onChange={() => undefined} />);
    expect(input().value).toBe("7");
    rerender(<NumberField value={undefined} onChange={() => undefined} />);
    expect(input().value).toBe("");
  });
});
