import { useState } from "react";
import { fitGrid } from "../layout/fit";
import { FONT_SIZE } from "../layout/fonts";
import { MAX_GRID, type GridSize, type Layout, type TextFont } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { CheckField, Hint, Inline, NumberField, PanelSection, Problems, Row, PanelButton, TextField } from "./controls";
import { FontFields } from "./FontFields";
import { NamedValuesSection } from "./NamedValuesSection";
import { outsideGrid, renameLayoutValue, setFont, setGrid, setLayoutValues, setName, setSquareCells } from "./ops";
import { ThemeSection } from "./ThemeSection";

// The layout's own settings, shown while nothing is selected, in two tabs: General (its name and
// grid) and Style (its text and theme).

interface Props {
  layout: Layout;
  ctx: ValueContext;
  apply: (edit: (layout: Layout) => Layout, coalesce?: string) => void;
}

/** The General tab: the layout's name, grid and named values. */
export function LayoutGeneral({ layout, ctx, apply }: Props) {
  const [blocked, setBlocked] = useState<string[]>([]);
  const onName = (name: string | undefined) => apply((l) => setName(l, name ?? ""), "layout.name");

  const resize = (grid: GridSize, field: string) => {
    const outside = outsideGrid(layout, grid);
    setBlocked(outside);
    if (outside.length === 0) apply((l) => setGrid(l, grid), `layout.grid.${field}`);
  };
  const onColumns = (columns: number | undefined) => columns && resize({ ...layout.grid, columns }, "columns");
  const onRows = (rows: number | undefined) => rows && resize({ ...layout.grid, rows }, "rows");
  const onGap = (gap: number | undefined) => resize({ ...layout.grid, gap: gap ?? 8 }, "gap");
  const onSquare = (on: boolean) => apply((l) => setSquareCells(l, on));
  const target = layout.target;
  const fit = () => target && resize({ ...fitGrid(target), gap: layout.grid.gap }, "fit");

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
        <Row label="Columns">{(id) => <NumberField id={id} value={layout.grid.columns} onChange={onColumns} min={1} max={MAX_GRID} integer />}</Row>
        <Row label="Rows">{(id) => <NumberField id={id} value={layout.grid.rows} onChange={onRows} min={1} max={MAX_GRID} integer />}</Row>
        <Row label="Gap (px)">{(id) => <NumberField id={id} value={layout.grid.gap} onChange={onGap} min={0} max={40} integer />}</Row>
        <CheckField checked={layout.squareCells ?? false} onChange={onSquare} label="Square buttons" />
        <Hint>
          Buttons and lamps keep square cells, centered in their space, instead of stretching to fill the screen. Screens and texts (memo, LCD, gauge, label) still fill theirs. Each widget can choose for itself
          (its Look tab).
        </Hint>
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
              <PanelButton type="button" onClick={fit}>
                Fit the grid to that screen
              </PanelButton>
            </Inline>
          </>
        )}
      </PanelSection>
      <NamedValuesSection
        values={layout.namedValues}
        ctx={ctx}
        hint={
          <>
            For every widget's texts: <code>{"{name}"}</code> (<code>{"{name:1}"}</code> for 1 decimal) shows the value written as set here. A widget's own value (its Data tab) with the same name
            wins there.
          </>
        }
        onChange={(values, field) => apply((l) => setLayoutValues(l, values), `layout.${field}`)}
        onRename={(from, to, values) =>
          apply((l) => {
            const renamed = renameLayoutValue(l, from, to);
            return values ? setLayoutValues(renamed, values) : renamed;
          })
        }
      />
      <PanelSection>
        <Hint>Click a widget to edit it, or add one from the left. Drag widgets to move them, and their edges to resize them.</Hint>
      </PanelSection>
    </>
  );
}

/** The Style tab: the text widgets draw with, and the theme. */
export function LayoutStyle({ layout, ctx, apply }: Props) {
  const onFont = (font: TextFont | undefined, field: string) => apply((l) => setFont(l, font), `layout.${field}`);
  return (
    <>
      <PanelSection>
        <h3>Text</h3>
        <FontFields font={layout.font} onChange={onFont} inheritLabel="System (default)" inheritSize={FONT_SIZE.default} />
        <Hint>The font and size of the widgets' text. Widgets with text can set their own.</Hint>
      </PanelSection>
      <ThemeSection layout={layout} ctx={ctx} apply={apply} />
    </>
  );
}
