// Edits to a layout, as pure functions: each returns a new layout and never changes its input. An
// edit that isn't possible (a cell taken, outside the grid, the last page) returns the same object,
// so callers can tell with `===`.
export * from "./clipboard";
export * from "./grid";
export * from "./groups";
export * from "./pages";
export * from "./theme";
export * from "./values";
export * from "./widgets";
export { patchState, withPatch } from "./shared";
