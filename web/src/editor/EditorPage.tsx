import styled from "@emotion/styled";
import { useCallback, useEffect, useMemo, type MouseEvent } from "react";
import { Link, useParams } from "react-router";
import { useHubTelemetry } from "../hub/useHubTelemetry";
import type { Cell, WidgetType } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { useDocumentTitle } from "../useDocumentTitle";
import { useNow } from "../useTelemetry";
import { connectionProblem } from "../viewer/connectionProblem";
import { SmallButton } from "./controls";
import { EditorCanvas } from "./EditorCanvas";
import { nudgeCell } from "./geometry";
import { Inspector } from "./Inspector";
import { addGroup, addWidget, deleteGroup, deleteWidgets, duplicateWidget, placeGroup, placeWidget } from "./ops";
import { PageTabs } from "./PageTabs";
import { Palette } from "./Palette";
import { currentPage, isDirty, redo, selectedGroup, selectedIds, selectedWidget, undo, useEditor, useHistory } from "./store";
import { useLayoutSync } from "./useLayoutSync";

const Screen = styled.div`
  display: flex;
  flex-direction: column;
  height: 100dvh;
  background: #0b0e12;
  color: #e6edf3;
  font-size: 14px;
  overflow: hidden;
`;

const Toolbar = styled.header`
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 10px;
  border-bottom: 1px solid #1c2128;
  background: #161b22;

  & a {
    color: #58a6ff;
    text-decoration: none;
  }
  & > strong {
    max-width: 220px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  & > .grow {
    flex: 1;
  }
`;

const Unsaved = styled.span`
  color: #e3b341;
  font-size: 12px;
  white-space: nowrap;
`;

const SaveButton = styled.button`
  padding: 4px 14px;
  border: 1px solid #2f6f3e;
  border-radius: 6px;
  background: #1d3a26;
  color: #e6edf3;
  font: inherit;
  cursor: pointer;

  &:hover:not(:disabled) {
    border-color: #3fb950;
  }
  &:disabled {
    opacity: 0.5;
    cursor: default;
  }
`;

const Columns = styled.div`
  display: grid;
  grid-template-columns: 170px minmax(0, 1fr) 340px;
  flex: 1;
  min-height: 0;
`;

const Strip = styled.div<{ tone: "error" | "warn" | "info" }>`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  font-size: 13px;
  background: ${(p) => (p.tone === "error" ? "#2a1515" : p.tone === "warn" ? "#2b2310" : "#11202f")};
  color: ${(p) => (p.tone === "error" ? "#ff9492" : p.tone === "warn" ? "#e3b341" : "#9ecbff")};

  & > span {
    flex: 1;
  }
  & summary {
    cursor: pointer;
  }
`;

const Centered = styled.p`
  margin: auto;
  padding: 24px;
  color: #9aa5b1;
  text-align: center;

  & a {
    color: #58a6ff;
  }
`;

/** Whether a key press is meant for a text box, select or button rather than the canvas. */
function inField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** The layout editor (docs/PLAN.md 2.5): palette, canvas with live values, and the settings of what is selected. */
export function EditorPage() {
  const { id = "" } = useParams();
  const sync = useLayoutSync(id);
  const layout = useEditor((s) => (s.layout?.id === id ? s.layout : null));
  const pageId = useEditor((s) => currentPage(s)?.id ?? "");
  const page = useEditor(currentPage);
  const selection = useEditor((s) => s.selection);
  const preview = useEditor((s) => s.preview);
  const dirty = useEditor(isDirty);
  const { canUndo, canRedo } = useHistory();
  const apply = useEditor((s) => s.apply);
  const select = useEditor((s) => s.select);
  const toggleSelect = useEditor((s) => s.toggleSelect);
  const selectGroup = useEditor((s) => s.selectGroup);
  useDocumentTitle(layout ? `${dirty ? "• " : ""}Edit ${layout.name} – SC Data Tunnel` : "SC Data Tunnel – Editor");

  const telemetry = useHubTelemetry();
  const now = useNow(1000);
  const ctx = useMemo<ValueContext>(() => ({ sections: telemetry.sections, now }), [telemetry.sections, now]);

  // Live values in the canvas and field picker: say when they aren't coming.
  const liveProblem = connectionProblem(telemetry.hubState, telemetry.status, telemetry.frames, now);

  const { save, remote, load } = sync;
  const saveNow = useCallback(() => void save(), [save]);
  const overwrite = useCallback(() => void save(true), [save]);
  const reload = useCallback(() => void load(), [load]);

  const onAdd = useCallback(
    (type: WidgetType, at?: { x: number; y: number }) => {
      const state = useEditor.getState();
      const target = currentPage(state);
      if (!state.layout || !target) return;
      const result = addWidget(state.layout, target.id, type, at);
      if (!result) return;
      apply(() => result.layout);
      select(result.id);
    },
    [apply, select],
  );
  const onPaletteAdd = useCallback((type: WidgetType) => onAdd(type), [onAdd]);
  const onPlace = useCallback((widgetId: string, cell: Cell) => apply((l) => placeWidget(l, widgetId, cell)), [apply]);
  const onPlaceGroup = useCallback((groupId: string, cell: Cell) => apply((l) => placeGroup(l, groupId, cell)), [apply]);
  const onAddGroup = useCallback(
    (cell: Cell) => {
      const state = useEditor.getState();
      const target = currentPage(state);
      const result = state.layout && target ? addGroup(state.layout, target.id, cell) : null;
      if (!result) return;
      apply(() => result.layout);
      selectGroup(result.id);
    },
    [apply, selectGroup],
  );

  // Keyboard shortcuts. Ctrl+S works everywhere; the others not while typing in a field.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === "s") {
        e.preventDefault();
        void save();
        return;
      }
      if (inField(e.target) || e.altKey) return;
      const state = useEditor.getState();
      const widget = selectedWidget(state);
      const ids = selectedIds(state);
      const group = selectedGroup(state);
      if (mod && (key === "y" || (key === "z" && e.shiftKey))) {
        e.preventDefault();
        redo();
      } else if (mod && key === "z") {
        e.preventDefault();
        undo();
      } else if (mod && key === "d" && widget) {
        e.preventDefault();
        const result = duplicateWidget(state.layout!, widget.id);
        if (result) {
          state.apply(() => result.layout);
          state.select(result.id);
        }
      } else if ((e.key === "Delete" || e.key === "Backspace") && (ids.length > 0 || group)) {
        // A group's Delete is Ungroup: its widgets stay.
        e.preventDefault();
        state.apply((l) => (group ? deleteGroup(l, group.id) : deleteWidgets(l, ids)));
        state.select(null);
      } else if (e.key === "Escape") {
        state.select(null);
      } else if (e.key in ARROWS && (widget || group) && !mod) {
        e.preventDefault();
        const [dx, dy] = ARROWS[e.key];
        const grid = state.layout!.grid;
        if (widget) {
          const cell = nudgeCell(widget.position, dx, dy, e.shiftKey, grid);
          state.apply((l) => placeWidget(l, widget.id, cell), `${widget.id}:position`);
        } else if (group) {
          const cell = nudgeCell(group.position, dx, dy, e.shiftKey, grid);
          state.apply((l) => placeGroup(l, group.id, cell), `${group.id}:position`);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [save]);

  // Leaving with unsaved changes: the browser asks (reload, closing the tab, typing another address).
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);
  // The app's own links don't unload the page, so they ask here.
  const confirmLeave = useCallback(
    (e: MouseEvent) => {
      if (dirty && !window.confirm("Leave without saving? Your changes to this layout will be lost.")) e.preventDefault();
    },
    [dirty],
  );

  return (
    <Screen>
      <Toolbar>
        <Link to="/edit" onClick={confirmLeave} aria-label="All layouts">
          ←
        </Link>
        <strong title={layout?.name}>{layout?.name ?? id}</strong>
        {layout && <PageTabs layout={layout} pageId={pageId} />}
        <span className="grow" />
        <SmallButton type="button" onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)">
          Undo
        </SmallButton>
        <SmallButton type="button" onClick={redo} disabled={!canRedo} title="Redo (Ctrl+Y)">
          Redo
        </SmallButton>
        <a href={`/view/${encodeURIComponent(id)}`} target="_blank" rel="noreferrer" title="Opens the saved version in a new tab">
          Open in viewer
        </a>
        {dirty && <Unsaved>Unsaved changes</Unsaved>}
        <SaveButton type="button" onClick={saveNow} disabled={!layout || !dirty || sync.saving || !layout.name.trim()} title="Save (Ctrl+S)">
          {sync.saving ? "Saving…" : "Save"}
        </SaveButton>
      </Toolbar>

      {liveProblem && <Strip tone={liveProblem.tone}>{liveProblem.text}</Strip>}
      {sync.saveError && (
        <Strip tone="error" role="alert">
          <span>{sync.saveError}</span>
        </Strip>
      )}
      {remote?.kind === "changed" && (
        <Strip tone="warn" role="alert">
          <span>This layout was changed elsewhere (another editor, or its file) while you have unsaved changes.</span>
          <SmallButton type="button" onClick={reload}>
            Load theirs (discard mine)
          </SmallButton>
          <SmallButton type="button" onClick={sync.dismissRemote}>
            Keep mine
          </SmallButton>
        </Strip>
      )}
      {remote?.kind === "conflict" && (
        <Strip tone="error" role="alert">
          <span>Not saved: the layout was changed elsewhere since you opened it. Saving now would replace those changes.</span>
          <SmallButton type="button" onClick={reload}>
            Load theirs (discard mine)
          </SmallButton>
          <SmallButton type="button" onClick={overwrite}>
            Overwrite with mine
          </SmallButton>
        </Strip>
      )}
      {remote?.kind === "deleted" && (
        <Strip tone="error" role="alert">
          <span>This layout was deleted on the PC.</span>
          <SmallButton type="button" onClick={overwrite}>
            Save it again
          </SmallButton>
        </Strip>
      )}
      {sync.warnings.length > 0 && (
        <Strip tone="warn">
          <details>
            <summary>
              {sync.warnings.length} problem{sync.warnings.length === 1 ? "" : "s"} in this layout's file; saving leaves out what was skipped
            </summary>
            <ul>
              {sync.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </details>
        </Strip>
      )}

      {sync.status === "loading" && <Centered>Loading…</Centered>}
      {sync.status === "missing" && (
        <Centered>
          There is no layout “{id}”. <Link to="/edit">All layouts</Link>
        </Centered>
      )}
      {sync.status === "error" && !layout && <Centered>Could not load the layout ({sync.error}).</Centered>}
      {layout && page && sync.status === "ready" && (
        <Columns>
          <Palette onAdd={onPaletteAdd} />
          <EditorCanvas
            layout={layout}
            page={page}
            ctx={ctx}
            selection={selection}
            preview={preview}
            onSelect={select}
            onToggle={toggleSelect}
            onSelectGroup={selectGroup}
            onPlace={onPlace}
            onPlaceGroup={onPlaceGroup}
            onAddGroup={onAddGroup}
            onAdd={onAdd}
          />
          <Inspector layout={layout} page={page} ctx={ctx} />
        </Columns>
      )}
    </Screen>
  );
}
