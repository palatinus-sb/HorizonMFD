import styled from "@emotion/styled";
import { ExportOutlined, RedoOutlined, UndoOutlined } from "@ant-design/icons";
import { App, Breadcrumb, Button, Divider, Flex, Result, Spin, Tag, Tooltip } from "antd";
import { useEffect, useEffectEvent, useState, type CSSProperties, type MouseEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useHubTelemetry } from "../hub/useHubTelemetry";
import type { KindVariant } from "../widgets/kind";
import { hasVariants } from "../widgets/registry";
import type { Cell, Widget, WidgetKind } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { LinkButton } from "../ui/LinkButton";
import { problemNotice, useNotice } from "../ui/notices";
import { NoticeIndicator } from "../ui/NoticeIndicator";
import { useDocumentTitle } from "../useDocumentTitle";
import { useNow } from "../useTelemetry";
import { connectionProblem } from "../viewer/connectionProblem";
import { EditorCanvas } from "./EditorCanvas";
import { nudgeCell } from "./geometry";
import { Inspector } from "./Inspector";
import { MODE_COLORS, panelMode } from "./modes";
import { clipFromText, copySelection, cutSelection, deleteSelection, duplicateSelected, hasSelection, pasteClipHere, serializeClip } from "./commands";
import { addGroup, addWidget, firstGroupSpot, moveSelection, placeGroup, placeWidget, type Clip } from "./ops";
import { PageTabs } from "./PageTabs";
import { VariantModal } from "./VariantModal";
import { Palette } from "./Palette";
import { INSPECTOR_WIDTH, usePanelWidth } from "./panelWidth";
import { ResizeHandle } from "./ResizeHandle";
import { currentPage, isDirty, redo, selectedGroup, selectedGroupIds, selectedIds, selectedWidget, undo, useEditor, useHistory } from "./store";
import { useLayoutSync } from "./useLayoutSync";

const Screen = styled.div`
  display: flex;
  flex-direction: column;
  height: 100dvh;
  background: var(--ant-color-bg-layout);
  color: var(--ant-color-text);
  font-size: 14px;
  overflow: hidden;

  /* Resizing the side panel: no text selection, and the resize cursor wherever the pointer goes. */
  &[data-resizing="true"] {
    cursor: col-resize;
    user-select: none;
  }
`;

const Toolbar = styled.header`
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 10px;
  border-bottom: 1px solid var(--ant-color-border);
  background: var(--ant-color-bg-container);

  & > .crumbs {
    flex: none;
    max-width: 320px;
    overflow: hidden;
    white-space: nowrap;
  }
  & > .grow {
    flex: 1;
  }
`;

const LayoutName = styled.strong`
  display: inline-block;
  max-width: 200px;
  overflow: hidden;
  text-overflow: ellipsis;
  vertical-align: bottom;
  white-space: nowrap;
`;

/** "Editing layout", while nothing is selected: the side panel edits the layout (modes.ts). */
const ModePill = styled.span`
  flex: none;
  padding: 1px 8px;
  border: 1px solid color-mix(in srgb, var(--mode-color) 60%, transparent);
  border-radius: 999px;
  background: color-mix(in srgb, var(--mode-color) 14%, var(--ant-color-bg-container));
  color: var(--mode-color);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.06em;
  white-space: nowrap;
  text-transform: uppercase;
`;

const Columns = styled.div`
  display: grid;
  grid-template-columns: 170px minmax(0, 1fr) var(--inspector-width, ${INSPECTOR_WIDTH.default}px);
  flex: 1;
  min-height: 0;
`;

/** The side panel's column: the panel, and the handle on its left edge. */
const PanelSlot = styled.div`
  position: relative;
  display: flex;
  min-width: 0;
  min-height: 0;

  & > aside {
    flex: 1;
    min-width: 0;
  }
`;

const Centered = styled.div`
  margin: auto;
  padding: 24px;
`;

/** Whether a key press is meant for a text box, select or button, or an open dialog (the variant picker), rather than the canvas. */
function inField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.closest('[role="dialog"]') !== null;
}

/** Whether what has the focus uses the arrow keys itself: a slider's handle (font size, colors), tabs, a menu. */
function usesArrows(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[role="slider"], [role="tablist"], [role="menu"]') !== null;
}

const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** The layout editor: palette, canvas with live values, and the settings of what is selected. */
export function EditorPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { modal, notification, message } = App.useApp();
  /** Says why a command did nothing (commands.ts returns it). */
  const warn = (problem: string | null) => {
    if (problem) void message.warning(problem);
  };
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
  const toggleGroup = useEditor((s) => s.toggleGroup);
  const panel = usePanelWidth();
  const [resizing, setResizing] = useState(false);
  useDocumentTitle(layout ? `${dirty ? "• " : ""}Edit ${layout.name} – HorizonMFD` : "HorizonMFD – Editor");

  const telemetry = useHubTelemetry();
  const now = useNow(1000);
  const ctx: ValueContext = { sections: telemetry.sections, now, values: layout?.namedValues };

  // Live values in the canvas and field picker: say when they aren't coming.
  const liveProblem = connectionProblem(telemetry.hubState, telemetry.status, telemetry.frames, now);

  const { save, remote, load } = sync;
  const saveNow = () => void save();
  const overwrite = () => void save(true);
  const reload = () => void load();

  const addAt = (kind: WidgetKind, at: { x: number; y: number } | undefined, variant?: KindVariant<Widget>) => {
    const state = useEditor.getState();
    const target = currentPage(state);
    if (!state.layout || !target) return;
    const result = addWidget(state.layout, target.id, kind, at, variant);
    if (!result) return;
    apply(() => result.layout);
    select(result.id);
  };
  // A kind with variants asks which one first (VariantModal), then goes where it was dropped.
  const [choosing, setChoosing] = useState<{ kind: WidgetKind; at?: { x: number; y: number } } | null>(null);
  const onAdd = (kind: WidgetKind, at?: { x: number; y: number }) => {
    if (hasVariants(kind)) setChoosing({ kind, at });
    else addAt(kind, at);
  };
  const onPickVariant = (variant: KindVariant<Widget>) => {
    if (choosing) addAt(choosing.kind, choosing.at, variant);
    setChoosing(null);
  };
  const cancelVariant = () => setChoosing(null);
  const onPaletteAdd = (kind: WidgetKind) => onAdd(kind);
  const onPlace = (widgetId: string, cell: Cell) => apply((l) => placeWidget(l, widgetId, cell));
  const onPlaceGroup = (groupId: string, cell: Cell) => apply((l) => placeGroup(l, groupId, cell));
  const onAddGroup = (cell: Cell) => {
    const state = useEditor.getState();
    const target = currentPage(state);
    const result = state.layout && target ? addGroup(state.layout, target.id, cell) : null;
    if (!result) return;
    apply(() => result.layout);
    selectGroup(result.id);
  };
  const onPaletteGroup = () => {
    const state = useEditor.getState();
    const target = currentPage(state);
    const cell = state.layout && target ? firstGroupSpot(target, state.layout.grid) : null;
    if (cell) onAddGroup(cell);
  };
  const onMoveSelection = (dx: number, dy: number) => {
    const state = useEditor.getState();
    const target = currentPage(state);
    if (target) apply((l) => moveSelection(l, target.id, selectedIds(state), selectedGroupIds(state), dx, dy));
  };

  // Keyboard shortcuts. Ctrl+S works everywhere; the others not while typing in a field.
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (mod && key === "s") {
      e.preventDefault();
      void save();
      return;
    }
    if (e.defaultPrevented || inField(e.target) || e.altKey) return;
    const state = useEditor.getState();
    const widget = selectedWidget(state);
    const ids = selectedIds(state);
    const group = selectedGroup(state);
    const groupIds = selectedGroupIds(state);
    const multi = ids.length + groupIds.length > 1;
    if (mod && (key === "y" || (key === "z" && e.shiftKey))) {
      e.preventDefault();
      redo();
    } else if (mod && key === "z") {
      e.preventDefault();
      undo();
    } else if (mod && key === "d" && widget) {
      e.preventDefault();
      warn(duplicateSelected());
    } else if ((e.key === "Delete" || e.key === "Backspace") && (ids.length > 0 || groupIds.length > 0 || group)) {
      // A group's Delete is Ungroup: its widgets stay.
      e.preventDefault();
      deleteSelection();
    } else if (e.key === "Escape") {
      state.select(null);
    } else if (e.key in ARROWS && (widget || group || multi) && !mod && !usesArrows(e.target)) {
      e.preventDefault();
      const [dx, dy] = ARROWS[e.key];
      const grid = state.layout!.grid;
      const page = currentPage(state);
      if (multi) {
        // Several at once only move: Shift (resize) means nothing for a selection.
        if (page && !e.shiftKey) state.apply((l) => moveSelection(l, page.id, ids, groupIds, dx, dy), "selection:position");
      } else if (widget) {
        const cell = nudgeCell(widget.position, dx, dy, e.shiftKey, grid);
        state.apply((l) => placeWidget(l, widget.id, cell), `${widget.id}:position`);
      } else if (group) {
        const cell = nudgeCell(group.position, dx, dy, e.shiftKey, grid);
        state.apply((l) => placeGroup(l, group.id, cell), `${group.id}:position`);
      }
    }
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey(e);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  // Ctrl+C, Ctrl+X and Ctrl+V on the canvas: the selection goes to the clipboard as JSON (so another
  // tab or layout can paste it). Not while a field or some text has the focus or selection.
  const paste = useEffectEvent((clip: Clip) => warn(pasteClipHere(clip)));
  useEffect(() => {
    const busy = (e: ClipboardEvent) => inField(e.target) || (window.getSelection()?.toString() ?? "") !== "";
    const onCopy = (e: ClipboardEvent) => {
      if (busy(e) || !hasSelection()) return;
      const clip = e.type === "cut" ? cutSelection() : copySelection();
      if (!clip || !e.clipboardData) return;
      e.preventDefault();
      e.clipboardData.setData("text/plain", serializeClip(clip));
    };
    const onPaste = (e: ClipboardEvent) => {
      if (inField(e.target)) return;
      const clip = clipFromText(e.clipboardData?.getData("text/plain") ?? "");
      if (!clip) return;
      e.preventDefault();
      paste(clip);
    };
    document.addEventListener("copy", onCopy);
    document.addEventListener("cut", onCopy);
    document.addEventListener("paste", onPaste);
    return () => {
      document.removeEventListener("copy", onCopy);
      document.removeEventListener("cut", onCopy);
      document.removeEventListener("paste", onPaste);
    };
  }, []);

  // Leaving with unsaved changes: the browser asks (reload, closing the tab, typing another address).
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);
  // The app's own links don't unload the page, so they ask here (a modifier click opens a new tab: nothing is lost).
  const confirmLeave = (e: MouseEvent<HTMLAnchorElement>) => {
    if (!dirty || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    const to = e.currentTarget.getAttribute("href") ?? "/edit";
    modal.confirm({
      title: "Leave without saving?",
      content: "Your changes to this layout will be lost.",
      okText: "Leave",
      okButtonProps: { danger: true },
      onOk: () => void navigate(to),
    });
  };

  const viewerLink = `/view/${encodeURIComponent(id)}`;

  // Messages float over the editor, so the canvas never moves when one comes or goes.
  useNotice(notification, "editor-live", problemNotice(liveProblem));
  useNotice(notification, "editor-save", sync.saveError ? { tone: "error", title: "Not saved", description: sync.saveError } : null);
  useNotice(
    notification,
    "editor-remote",
    remote?.kind === "changed"
      ? {
          tone: "warning",
          title: "Changed elsewhere",
          description: "This layout was changed elsewhere (another editor, or its file) while you have unsaved changes.",
          actions: (
            <Flex gap={6}>
              <Button onClick={reload}>
                Load theirs (discard mine)
              </Button>
              <Button type="primary" onClick={sync.dismissRemote}>
                Keep mine
              </Button>
            </Flex>
          ),
        }
      : remote?.kind === "conflict"
        ? {
            tone: "error",
            title: "Not saved",
            description: "The layout was changed elsewhere since you opened it. Saving now would replace those changes.",
            actions: (
              <Flex gap={6}>
                <Button onClick={reload}>
                  Load theirs (discard mine)
                </Button>
                <Button danger onClick={overwrite}>
                  Overwrite with mine
                </Button>
              </Flex>
            ),
          }
        : remote?.kind === "deleted"
          ? {
              tone: "error",
              title: "This layout was deleted on the PC.",
              actions: (
                <Button type="primary" onClick={overwrite}>
                  Save it again
                </Button>
              ),
            }
          : null,
  );
  useNotice(
    notification,
    "editor-warnings",
    sync.warnings.length > 0
      ? {
          tone: "warning",
          title: `${sync.warnings.length} problem${sync.warnings.length === 1 ? "" : "s"} in this layout's file`,
          description: (
            <>
              Saving leaves out what was skipped.
              <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                {sync.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </>
          ),
          sig: sync.warnings.join("\n"),
        }
      : null,
  );

  return (
    <Screen data-resizing={resizing || undefined}>
      <Toolbar>
        <Breadcrumb
          className="crumbs"
          items={[
            { title: <Link to="/" onClick={confirmLeave}>Home</Link> },
            { title: <Link to="/edit" onClick={confirmLeave}>Layouts</Link> },
            { title: <LayoutName title={layout?.name}>{layout?.name ?? id}</LayoutName> },
          ]}
        />
        {layout && <PageTabs layout={layout} pageId={pageId} />}
        {layout && panelMode(selection) === "layout" && <ModePill style={{ "--mode-color": MODE_COLORS.layout } as CSSProperties}>Editing layout</ModePill>}
        <span className="grow" />
        {dirty && <Tag color="warning">Unsaved changes</Tag>}
        <Tooltip title="Save (Ctrl+S)">
          <Button type="primary" onClick={saveNow} loading={sync.saving} disabled={!layout || !dirty || !layout.name.trim()}>
            {sync.saving ? "Saving…" : "Save"}
          </Button>
        </Tooltip>
        <Divider orientation="vertical" />
        <Tooltip title="Undo (Ctrl+Z)">
          <Button icon={<UndoOutlined />} onClick={undo} disabled={!canUndo} aria-label="Undo" />
        </Tooltip>
        <Tooltip title="Redo (Ctrl+Y)">
          <Button icon={<RedoOutlined />} onClick={redo} disabled={!canRedo} aria-label="Redo" />
        </Tooltip>
        <Tooltip title="Opens the saved version in a new tab">
          <LinkButton type="text" icon={<ExportOutlined />} to={viewerLink} target="_blank" rel="noreferrer">
            Open in viewer
          </LinkButton>
        </Tooltip>
        <NoticeIndicator />
      </Toolbar>

      {sync.status === "loading" && (
        <Centered>
          <Spin />
        </Centered>
      )}
      {sync.status === "missing" && (
        <Centered>
          <Result status="404" title={`There is no layout “${id}”.`} extra={<LinkButton to="/edit">All layouts</LinkButton>} />
        </Centered>
      )}
      {sync.status === "error" && !layout && (
        <Centered>
          <Result status="error" title="Could not load the layout" subTitle={sync.error} />
        </Centered>
      )}
      {layout && page && sync.status === "ready" && (
        <Columns style={{ "--inspector-width": `${panel.width}px` } as CSSProperties}>
          <Palette onAdd={onPaletteAdd} onAddGroup={onPaletteGroup} />
          <EditorCanvas
            layout={layout}
            page={page}
            ctx={ctx}
            selection={selection}
            preview={preview}
            onSelect={select}
            onToggle={toggleSelect}
            onSelectGroup={selectGroup}
            onToggleGroup={toggleGroup}
            onMoveSelection={onMoveSelection}
            onPlace={onPlace}
            onPlaceGroup={onPlaceGroup}
            onAddGroup={onAddGroup}
            onAdd={onAdd}
          />
          <PanelSlot>
            <ResizeHandle width={panel.width} onResize={panel.setWidth} onCommit={panel.commit} onReset={panel.reset} onDragging={setResizing} />
            <Inspector layout={layout} page={page} ctx={ctx} />
          </PanelSlot>
        </Columns>
      )}
      {layout && <VariantModal kind={choosing?.kind ?? null} layout={layout} ctx={ctx} onPick={onPickVariant} onCancel={cancelVariant} />}
    </Screen>
  );
}
