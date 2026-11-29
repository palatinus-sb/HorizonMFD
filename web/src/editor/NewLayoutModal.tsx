import styled from "@emotion/styled";
import { Button, Flex, Form, Input, InputNumber, Modal, Select, Typography } from "antd";
import { useEffect, useState, type ChangeEvent } from "react";
import { Link } from "react-router";
import { settle } from "../api";
import type { DevicesInfo, PairedDevice } from "../devices/types";
import { fitGrid, GRID_PADDING, VIEWER_TOOLBAR_HEIGHT, type Size } from "../layout/fit";
import type { GridSize, Orientation } from "../layout/types";

// The screens a new layout can be made for: each paired device's, as it reported it, either way
// round, or a size typed in. No built-in device sizes: real devices rarely match them.

const CUSTOM = "custom";
/** The custom size to start from. */
const CUSTOM_START: Size = { width: 1280, height: 800 };
/** The smallest and largest screen side, CSS px (as the server takes screen reports). */
const SIDE = { min: 100, max: 10000 };

interface ScreenChoice {
  value: string;
  label: string;
  size: Size;
  device: { deviceId: string; deviceName: string };
}

/** The screen turned to an orientation. */
function oriented(screen: Size, orientation: Orientation): Size {
  const short = Math.min(screen.width, screen.height);
  const long = Math.max(screen.width, screen.height);
  return orientation === "portrait" ? { width: short, height: long } : { width: long, height: short };
}

/** Each paired device that reported its screen, landscape first, then portrait. */
export function screenChoices(devices: readonly PairedDevice[]): ScreenChoice[] {
  return devices.flatMap((d) => {
    if (!d.screen) return [];
    return (["landscape", "portrait"] as const).map((orientation) => {
      const size = oriented(d.screen!, orientation);
      return {
        value: `${d.id}:${orientation}`,
        label: `${d.name}, ${orientation} (${size.width}×${size.height})`,
        size,
        device: { deviceId: d.id, deviceName: d.name },
      };
    });
  });
}

/** The paired devices, read once each time the modal opens; null until read. */
function usePairedDevices(open: boolean): PairedDevice[] | null {
  const [devices, setDevices] = useState<PairedDevice[] | null>(null);
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void settle(async () => {
      const res = await fetch("/devices/list", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return ((await res.json()) as DevicesInfo).devices;
    }).then((result) => {
      if (!cancelled) setDevices(result.ok ? result.value : []);
    });
    return () => {
      cancelled = true;
    };
  }, [open]);
  return devices;
}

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
  /** The paired device it's made for, if one was chosen. */
  device?: { deviceId: string; deviceName: string };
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
  const devices = usePairedDevices(open);
  const choices = screenChoices(devices ?? []);
  // Until one is picked: the first paired device's screen, else a size of one's own.
  const [picked, setPicked] = useState<string | null>(null);
  const choiceValue = picked !== null && (picked === CUSTOM || choices.some((c) => c.value === picked)) ? picked : (choices[0]?.value ?? CUSTOM);
  const choice = choices.find((c) => c.value === choiceValue);
  const [custom, setCustom] = useState<Size>(CUSTOM_START);
  const screen = choice?.size ?? custom;
  // Null: the grid that fits the screen, until columns or rows are changed.
  const [ownGrid, setOwnGrid] = useState<GridSize | null>(null);
  const fitted = fitGrid(screen);
  const grid = ownGrid ?? fitted;
  const isFitted = grid.columns === fitted.columns && grid.rows === fitted.rows;

  const onName = (e: ChangeEvent<HTMLInputElement>) => setName(e.target.value);
  // Another screen: the grid that fits it (a count picked for the old one rarely suits the new one).
  const onChoice = (next: string) => {
    setPicked(next);
    setOwnGrid(null);
  };
  const onWidth = (v: number | null) => {
    if (v === null) return;
    setCustom((s) => ({ ...s, width: v }));
    setOwnGrid(null);
  };
  const onHeight = (v: number | null) => {
    if (v === null) return;
    setCustom((s) => ({ ...s, height: v }));
    setOwnGrid(null);
  };
  const onColumns = (v: number | null) => v !== null && setOwnGrid({ ...grid, columns: v });
  const onRows = (v: number | null) => v !== null && setOwnGrid({ ...grid, rows: v });
  const refit = () => setOwnGrid(null);

  const trimmed = name.trim();
  const create = () => {
    if (trimmed) onCreate({ name: trimmed, screen, grid, ...(choice ? { device: choice.device } : {}) });
  };
  const options = [...choices.map(({ value, label }) => ({ value, label })), { value: CUSTOM, label: "Custom size…" }];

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
          extra={
            devices !== null && choices.length === 0 ? (
              <>
                No paired device has reported its screen yet. <Link to="/devices">Pair a phone or tablet</Link> and open the viewer on it, or type a size.
              </>
            ) : (
              "Paired devices' screens, as they reported them. Open the viewer on a device to report it again."
            )
          }
        >
          <Select value={choiceValue} options={options} onChange={onChoice} loading={devices === null} />
        </Form.Item>
        {choiceValue === CUSTOM && (
          <Form.Item label="Size (CSS px)">
            <Flex gap={8} align="center" wrap>
              <InputNumber aria-label="Width" suffix="wide" value={custom.width} onChange={onWidth} min={SIDE.min} max={SIDE.max} precision={0} style={{ width: 140 }} />
              <Typography.Text type="secondary">×</Typography.Text>
              <InputNumber aria-label="Height" suffix="high" value={custom.height} onChange={onHeight} min={SIDE.min} max={SIDE.max} precision={0} style={{ width: 140 }} />
            </Flex>
          </Form.Item>
        )}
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
