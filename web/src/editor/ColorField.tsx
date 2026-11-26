import styled from "@emotion/styled";
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type CSSProperties, type MouseEvent } from "react";
import { HexAlphaColorPicker } from "react-colorful";
import { Inline, Input, SmallButton } from "./controls";

// A color: any CSS color typed in, or picked (hex with alpha), with swatches from the layout's theme
// and the colors used recently (kept in this browser), so a layout stays consistent.

const RECENT_KEY = "sc-data-tunnel.recentColors";
const RECENT_MAX = 10;

const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

function readRecent(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((c): c is string => typeof c === "string").slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

function rememberColor(color: string) {
  try {
    const next = [color, ...readRecent().filter((c) => c.toLowerCase() !== color.toLowerCase())].slice(0, RECENT_MAX);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Private mode or storage full: no recent colors, nothing else breaks.
  }
}

const Swatch = styled.button`
  flex: none;
  width: 22px;
  height: 22px;
  padding: 0;
  border: 1px solid #3a434f;
  border-radius: 4px;
  /* A checkerboard under the color shows its transparency. */
  background:
    linear-gradient(var(--color), var(--color)),
    repeating-conic-gradient(#3a434f 0 25%, #161b22 0 50%) 0 0 / 8px 8px;
  cursor: pointer;

  &[aria-pressed="true"] {
    outline: 2px solid #58a6ff;
    outline-offset: 1px;
  }
`;

const Popover = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  border: 1px solid #3a434f;
  border-radius: 8px;
  background: #161b22;

  & .react-colorful {
    width: 100%;
    height: 150px;
  }
`;

const Swatches = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
`;

interface Props {
  id?: string;
  value: string | undefined;
  onChange: (value: string | undefined) => void;
  /** The layout's theme colors, offered first. */
  theme?: Record<string, string>;
  placeholder?: string;
  /** Offer clearing it (back to the default). Off where a color is required. */
  clearable?: boolean;
}

export function ColorField({ id, value, onChange, theme, placeholder = "default", clearable = true }: Props) {
  const [open, setOpen] = useState(false);
  const [recent, setRecent] = useState<string[]>(readRecent);
  const lastPicked = useRef<string | undefined>(undefined);

  // Remember the color once picking is done, not on every drag step.
  useEffect(() => {
    if (open || !lastPicked.current) return;
    rememberColor(lastPicked.current);
    lastPicked.current = undefined;
    setRecent(readRecent());
  }, [open]);

  const toggle = useCallback(() => setOpen((o) => !o), []);
  const type = useCallback((e: ChangeEvent<HTMLInputElement>) => onChange(e.target.value.trim() === "" ? undefined : e.target.value), [onChange]);
  const pick = useCallback(
    (color: string) => {
      lastPicked.current = color;
      onChange(color);
    },
    [onChange],
  );
  const clear = useCallback(() => onChange(undefined), [onChange]);
  const onSwatch = useCallback(
    (e: MouseEvent<HTMLButtonElement>) => {
      const color = e.currentTarget.dataset.color;
      if (color) pick(color);
    },
    [pick],
  );

  const offered = useMemo(
    () => [
      ...Object.entries(theme ?? {})
        .filter(([, color]) => typeof color === "string")
        .map(([name, color]) => ({ name, color })),
      ...recent.map((color) => ({ name: color, color })),
    ],
    [theme, recent],
  );

  return (
    <div>
      <Inline>
        <Swatch type="button" style={{ "--color": value ?? "transparent" } as CSSProperties} onClick={toggle} aria-label="Pick a color" aria-expanded={open} />
        <Input id={id} type="text" value={value ?? ""} onChange={type} placeholder={placeholder} spellCheck={false} />
        {clearable && value !== undefined && (
          <SmallButton type="button" onClick={clear} aria-label="Clear the color">
            ×
          </SmallButton>
        )}
      </Inline>
      {open && (
        <Popover>
          <HexAlphaColorPicker color={value && HEX.test(value) ? value : "#58a6ff"} onChange={pick} />
          {offered.length > 0 && (
            <Swatches>
              {offered.map(({ name, color }) => (
                <Swatch
                  key={`${name}-${color}`}
                  type="button"
                  title={name === color ? color : `${name}: ${color}`}
                  data-color={color}
                  aria-pressed={value?.toLowerCase() === color.toLowerCase()}
                  style={{ "--color": color } as CSSProperties}
                  onClick={onSwatch}
                />
              ))}
            </Swatches>
          )}
          <SmallButton type="button" onClick={toggle}>
            Done
          </SmallButton>
        </Popover>
      )}
    </div>
  );
}
