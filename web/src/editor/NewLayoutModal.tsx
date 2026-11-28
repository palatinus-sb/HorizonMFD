import styled from "@emotion/styled";
import { Button, Flex, Form, Input, InputNumber, Modal, Select, Typography } from "antd";
import { useState, type ChangeEvent } from "react";
import { fitGrid, GRID_PADDING, VIEWER_TOOLBAR_HEIGHT, type Size } from "../layout/fit";
import type { GridSize } from "../layout/types";

/** Screens to make a blank layout for (CSS px). A paired device's own screen is on /devices. */
export const SCREEN_PRESETS: Record<string, { label: string; size: Size }> = {
  "phone-portrait": { label: "Phone, portrait (390×844)", size: { width: 390, height: 844 } },
  "phone-landscape": { label: "Phone, landscape (844×390)", size: { width: 844, height: 390 } },
  "tablet-landscape": { label: "Tablet, landscape (1180×820)", size: { width: 1180, height: 820 } },
  "tablet-portrait": { label: "Tablet, portrait (820×1180)", size: { width: 820, height: 1180 } },
  "pc-1080p": { label: "PC screen, 1080p (1920×1080)", size: { width: 1920, height: 1080 } },
};
type Preset = keyof typeof SCREEN_PRESETS;
const PRESET_OPTIONS = Object.entries(SCREEN_PRESETS).map(([value, p]) => ({ value, label: p.label }));

/** The editor's limits for a grid (LayoutPanel.tsx). */
const MAX_CELLS = 48;

/** The preview's largest size, px; it keeps the screen's aspect ratio inside this. */
const PREVIEW = { width: 472, height: 260 };

const PreviewFrame = styled.div`
  display: flex;
  justify-content: center;
  padding: 12px;
  border: 1px solid var(--ant-color-border);
  border-radius: var(--ant-border-radius);
  background: var(--ant-color-bg-layout);
`;

const SCREEN_BORDER = 2;

/** The preview screen. Its size is the whole box, border included, and it never shrinks to fit. */
const Screen = styled.div`
  flex: none;
  display: grid;
  box-sizing: border-box;
  border: ${SCREEN_BORDER}px solid var(--ant-color-border);
  border-radius: var(--ant-border-radius);
  background: var(--ant-color-bg-container);
`;

const Cell = styled.div`
  min-width: 0;
  min-height: 0;
  border-radius: 2px;
  background: var(--ant-color-primary-border);
`;

/** The screen at preview size, with a solid block in each cell, spaced like the viewer spaces widgets. */
function GridPreview({ screen, grid }: { screen: Size; grid: GridSize }) {
  const scale = Math.min(PREVIEW.width / screen.width, PREVIEW.height / screen.height);
  // The box is the screen scaled down, so its size depends on the screen only, never on the grid.
  const width = Math.round(screen.width * scale);
  const height = Math.round(screen.height * scale);
  // Inside, whole pixels only: scaled down, the gap and the cells would be fractions, which the browser rounds one
  // way here and the other way there (uneven gaps). What whole cells leave over goes to the padding, split evenly.
  const gap = Math.max(1, Math.round(grid.gap * scale));
  const pad = Math.max(2, Math.round(GRID_PADDING * scale));
  const fit = (length: number, count: number) => {
    const inner = length - 2 * SCREEN_BORDER - 2 * pad;
    const cell = Math.max(1, Math.floor((inner - (count - 1) * gap) / count));
    const left = Math.max(0, inner - count * cell - (count - 1) * gap);
    return { cell, before: pad + Math.floor(left / 2), after: pad + Math.ceil(left / 2) };
  };
  // The viewer's toolbar across the top; the grid gets the rest (layout/fit.ts, gridSpace).
  const bar = Math.max(2, Math.round(VIEWER_TOOLBAR_HEIGHT * scale));
  const x = fit(width, grid.columns);
  const y = fit(height - bar, grid.rows);
  const cells = Array.from({ length: grid.columns * grid.rows }, (_, i) => i);
  return (
    <PreviewFrame>
      <Screen
        role="img"
        aria-label={`${grid.columns} by ${grid.rows} cells on a ${screen.width}×${screen.height} screen`}
        style={{
          width,
          height,
          padding: `${bar + y.before}px ${x.after}px ${y.after}px ${x.before}px`,
          background: `linear-gradient(var(--ant-color-fill-secondary) ${bar}px, transparent ${bar}px), var(--ant-color-bg-container)`,
          gap,
          gridTemplateColumns: `repeat(${grid.columns}, ${x.cell}px)`,
          gridTemplateRows: `repeat(${grid.rows}, ${y.cell}px)`,
          // Many cells on a small preview can need more than the box: they then overflow its clip rather than resize it.
          overflow: "hidden",
        }}
      >
        {cells.map((i) => (
          <Cell key={i} />
        ))}
      </Screen>
    </PreviewFrame>
  );
}

export interface NewLayoutRequest {
  name: string;
  screen: Size;
  grid: GridSize;
}

interface Props {
  open: boolean;
  busy: boolean;
  onCreate: (request: NewLayoutRequest) => void;
  onCancel: () => void;
}

/** "Create": the new layout's name, screen and grid, with a preview of the grid on that screen. */
export function NewLayoutModal({ open, busy, onCreate, onCancel }: Props) {
  const [name, setName] = useState("");
  const [preset, setPreset] = useState<Preset>("tablet-landscape");
  const screen = SCREEN_PRESETS[preset].size;
  const [grid, setGrid] = useState<GridSize>(() => fitGrid(screen));
  const fitted = fitGrid(screen);
  const isFitted = grid.columns === fitted.columns && grid.rows === fitted.rows;

  const onName = (e: ChangeEvent<HTMLInputElement>) => setName(e.target.value);
  // Another screen: the grid that fits it (a count picked for the old one rarely suits the new one).
  const onPreset = (next: Preset) => {
    setPreset(next);
    setGrid(fitGrid(SCREEN_PRESETS[next].size));
  };
  const onColumns = (v: number | null) => v !== null && setGrid((g) => ({ ...g, columns: v }));
  const onRows = (v: number | null) => v !== null && setGrid((g) => ({ ...g, rows: v }));
  const refit = () => setGrid(fitted);

  const trimmed = name.trim();
  const create = () => {
    if (trimmed) onCreate({ name: trimmed, screen, grid });
  };

  return (
    <Modal
      open={open}
      title="New layout"
      okText="Create"
      onOk={create}
      onCancel={onCancel}
      okButtonProps={{ loading: busy, disabled: !trimmed }}
      width={560}
      destroyOnHidden
    >
      <Form layout="vertical" onFinish={create}>
        <Form.Item label="Name">
          <Input value={name} onChange={onName} maxLength={80} placeholder="e.g. Cockpit tablet" autoFocus />
        </Form.Item>
        <Form.Item
          label="Screen"
          extra="For a paired phone or tablet's exact screen, use New layout… on the devices page."
        >
          <Select value={preset} options={PRESET_OPTIONS} onChange={onPreset} />
        </Form.Item>
        <Form.Item
          label="Grid"
          extra={`Sized for this screen: ${fitted.columns} × ${fitted.rows} cells of about 88 px, big enough to touch.`}
        >
          <Flex gap={8} align="center" wrap>
            <InputNumber
              aria-label="Columns"
              suffix="columns"
              value={grid.columns}
              onChange={onColumns}
              min={1}
              max={MAX_CELLS}
              precision={0}
              style={{ width: 150 }}
            />
            <Typography.Text type="secondary">×</Typography.Text>
            <InputNumber aria-label="Rows" suffix="rows" value={grid.rows} onChange={onRows} min={1} max={MAX_CELLS} precision={0} style={{ width: 130 }} />
            <Button onClick={refit} disabled={isFitted}>
              Fit to screen
            </Button>
          </Flex>
        </Form.Item>
        <GridPreview screen={screen} grid={grid} />
        {/* Enter in a field creates it, like the OK button. */}
        <button type="submit" hidden />
      </Form>
    </Modal>
  );
}
