// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "antd";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PairPage } from "./PairPage";

let claims: Array<{ code: string }>;

beforeEach(() => {
  // antd asks for the screen width and watches sizes, which jsdom doesn't have.
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined }));
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  claims = [];
  vi.stubGlobal("fetch", (path: string, init?: RequestInit) => {
    if (path === "/pair/status") return Promise.resolve(Response.json({ client: "anonymous", suggestedName: "Tablet" }));
    if (path !== "/pair/claim") return Promise.resolve(Response.json({}, { status: 404 }));
    claims.push(JSON.parse(init?.body as string) as { code: string });
    return Promise.resolve(Response.json({}));
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const show = () => {
  render(
    <MemoryRouter>
      <App>
        <PairPage />
      </App>
    </MemoryRouter>,
  );
  return within(screen.getByRole("group")).getAllByRole("textbox");
};

it("asks phones for the number keyboard in every box of the code", () => {
  // Typing moves on to the next box: one without the hint would bring the letters back.
  expect(show().map((box) => box.getAttribute("inputmode"))).toEqual(Array(6).fill("numeric"));
});

it("sends the code typed box by box", async () => {
  const [first] = show();
  await userEvent.click(first);
  await userEvent.keyboard("123456");
  await userEvent.click(screen.getByRole("button", { name: "Pair" }));
  expect(claims).toMatchObject([{ code: "123456" }]);
});
