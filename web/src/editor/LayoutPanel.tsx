import { useCallback, useState } from "react";
import { fitGrid } from "../layout/fit";
import type { GridSize, Layout } from "../layout/types";
import { Hint, Inline, NumberField, PanelSection, Problems, Row, SmallButton, TextField } from "./controls";
import { outsideGrid, setGrid, setName } from "./ops";

interface Props {
  layout: Layout;
  apply: (edit: (layout: Layout) => Layout, coalesce?: string) => void;
}

/** The layout's own settings, shown while no widget is selected. */
export function LayoutPanel({ layout, apply }: Props) {
  const [blocked, setBlocked] = useState<string[]>([]);
  const onName = useCallback((name: string | undefined) => apply((l) => setName(l, name ?? ""), "layout.name"), [apply]);

  const resize = useCallback(
    (grid: GridSize, field: string) => {
      const outside = outsideGrid(layout, grid);
      setBlocked(outside);
      if (outside.length === 0) apply((l) => setGrid(l, grid), `layout.grid.${field}`);
    },
    [layout, apply],
  );
  const onColumns = useCallback((columns: number | undefined) => columns && resize({ ...layout.grid, columns }, "columns"), [layout.grid, resize]);
  const onRows = useCallback((rows: number | undefined) => rows && resize({ ...layout.grid, rows }, "rows"), [layout.grid, resize]);
  const onGap = useCallback((gap: number | undefined) => resize({ ...layout.grid, gap: gap ?? 8 }, "gap"), [layout.grid, resize]);
  const target = layout.target;
  const fit = useCallback(() => target && resize({ ...fitGrid(target), gap: layout.grid.gap }, "fit"), [target, layout.grid.gap, resize]);

  return (
    <>
      <PanelSection>
        <h3>Layout</h3>
        <Row label="Name">{(id) => <TextField id={id} value={layout.name} onChange={onName} maxLength={80} invalid={!layout.name.trim()} />}</Row>
        {!layout.name.trim() && <Hint>A layout needs a name to be saved.</Hint>}
        <Hint>
          Id <code>{layout.id}</code> (its address: <code>/view/{layout.id}</code>)
        </Hint>
      </PanelSection>
      <PanelSection>
        <h3>Grid</h3>
        <Row label="Columns">{(id) => <NumberField id={id} value={layout.grid.columns} onChange={onColumns} min={1} max={48} integer />}</Row>
        <Row label="Rows">{(id) => <NumberField id={id} value={layout.grid.rows} onChange={onRows} min={1} max={48} integer />}</Row>
        <Row label="Gap (px)">{(id) => <NumberField id={id} value={layout.grid.gap} onChange={onGap} min={0} max={40} integer />}</Row>
        {blocked.length > 0 && (
          <Problems aria-label="In the way">
            <li>Move or shrink these first, they wouldn't fit:</li>
            {blocked.slice(0, 8).map((b) => (
              <li key={b}>{b}</li>
            ))}
            {blocked.length > 8 && <li>… and {blocked.length - 8} more</li>}
          </Problems>
        )}
        {target && (
          <>
            <Hint>
              Made for {target.deviceName ?? "a screen"} in {target.orientation}, {target.width}×{target.height} px.
            </Hint>
            <Inline>
              <SmallButton type="button" onClick={fit}>
                Fit the grid to that screen
              </SmallButton>
            </Inline>
          </>
        )}
      </PanelSection>
      <PanelSection>
        <Hint>Click a widget to edit it, or add one from the left. Drag widgets to move them, and their edges to resize them.</Hint>
      </PanelSection>
    </>
  );
}
