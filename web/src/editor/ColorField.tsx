import styled from "@emotion/styled";
import { useEffect, useRef, useState, type ChangeEvent, type CSSProperties, type MouseEvent } from "react";
import { HexAlphaColorPicker } from "react-colorful";
import { colorInputText, fullTheme, isRole, parseColorInput, resolveColor, ROLE_LABELS, themeKeyOf, themeRef } from "../layout/theme";
import { Inline, Input, PanelButton } from "./controls";

// A color: any CSS color typed in, or picked (hex with alpha), with swatches from the layout's theme
// and the colors used recently (kept in this browser), so a layout stays consistent. A theme swatch
// stores a reference (`var(--theme-standby)`, shown as "theme: standby"), so the widget follows the
// theme when it changes (layout/theme.ts).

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
  width: 28px;
  height: 28px;
  padding: 0;
  border: 1px solid var(--ant-color-border);
  border-radius: 4px;
  /* A checkerboard under the color shows its transparency. */
  background:
    linear-gradient(var(--color), var(--color)),
    repeating-conic-gradient(var(--ant-color-border) 0 25%, var(--ant-color-bg-elevated) 0 50%) 0 0 / 8px 8px;
  cursor: pointer;

  &[aria-pressed="true"] {
    outline: 2px solid var(--ant-color-primary);
    outline-offset: 1px;
  }
`;

const Popover = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  border: 1px solid var(--ant-color-border);
  border-radius: var(--ant-border-radius);
  background: var(--ant-color-bg-elevated);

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
  /** The layout's theme, for resolving references and (with `themeSwatches`) offered first. */
  theme?: Record<string, string>;
  /** Offer the theme's colors as references. Off for the theme's own colors. */
  themeSwatches?: boolean;
  placeholder?: string;
  /** Offer clearing it (back to the default). Off where a color is required. */
  clearable?: boolean;
}

const HexInput = styled(Input)`
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
`;

/**
 * The picked color as a hex code to read or type: #rgb, #rrggbb or with alpha, the # optional. What is
 * typed is kept while it isn't a whole code yet; leaving the field shows the color again.
 */
function HexField({ color, onChange }: { color: string; onChange: (color: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const type = (e: ChangeEvent<HTMLInputElement>) => {
    const text = e.target.value.trim();
    setDraft(text);
    const hex = text.startsWith("#") ? text : `#${text}`;
    if (HEX.test(hex)) onChange(hex.toLowerCase());
  };
  const reset = () => setDraft(null);
  return <HexInput aria-label="Hex code" value={draft ?? color} onChange={type} onBlur={reset} spellCheck={false} maxLength={9} />;
}

/** The "Custom" swatch's face when no specific color is chosen: a color wheel. */
const WHEEL = "conic-gradient(#f44, #fd4, #4f6, #4df, #46f, #f4f, #f44)";

interface ThemeColorPickerProps {
  value: string | undefined;
  /** Undefined: back to the default. */
  onChange: (value: string | undefined) => void;
  /** The layout's theme: its colors are offered as references. */
  theme?: Record<string, string>;
  /** What the default is, for the Default swatch's title, e.g. "Accent". */
  defaultLabel: string;
  /** The default's color, shown on the Default swatch, e.g. `var(--theme-standby)`. */
  defaultColor: string;
}

/**
 * One color from a row of swatches: Default, each of the theme's colors (stored as references, so
 * they follow the theme), and Custom (a picker for a specific color, with its hex code).
 */
export function ThemeColorPicker({ value, onChange, theme, defaultLabel, defaultColor }: ThemeColorPickerProps) {
  const [open, setOpen] = useState(false);
  const full = fullTheme(theme);
  const custom = value !== undefined && themeKeyOf(value) === undefined ? value : undefined;

  const onSwatch = (e: MouseEvent<HTMLButtonElement>) => {
    const ref = e.currentTarget.dataset.ref;
    setOpen(false);
    onChange(ref || undefined);
  };
  const toggleCustom = () => setOpen((o) => !o);

  const shownCustom = custom ? resolveColor(custom, theme) : undefined;
  // The picker starts from the color the widget shows now, so a custom color is a tweak of it.
  const current = resolveColor(value ?? defaultColor, theme);
  const pickerColor = shownCustom && HEX.test(shownCustom) ? shownCustom : current && HEX.test(current) ? current : "#58a6ff";
  return (
    <div>
      <Swatches role="group" aria-label="Color">
        <Swatch
          type="button"
          data-ref=""
          title={`Default (${defaultLabel.toLowerCase()})`}
          aria-label="Default"
          aria-pressed={value === undefined}
          style={{ "--color": resolveColor(defaultColor, theme) ?? "transparent" } as CSSProperties}
          onClick={onSwatch}
        />
        {Object.keys(full).map((key) => {
          const ref = themeRef(key);
          const label = isRole(key) ? ROLE_LABELS[key] : key;
          return (
            <Swatch
              key={key}
              type="button"
              data-ref={ref}
              title={`Theme: ${label}`}
              aria-label={`Theme: ${label}`}
              aria-pressed={value === ref}
              style={{ "--color": resolveColor(ref, theme) ?? "transparent" } as CSSProperties}
              onClick={onSwatch}
            />
          );
        })}
        <Swatch
          type="button"
          title={custom ? `Custom (${custom})` : "Custom color"}
          aria-label="Custom color"
          aria-pressed={custom !== undefined}
          aria-expanded={open}
          style={shownCustom ? ({ "--color": shownCustom } as CSSProperties) : { background: WHEEL }}
          onClick={toggleCustom}
        />
      </Swatches>
      {open && (
        <Popover>
          <HexAlphaColorPicker color={pickerColor} onChange={onChange} />
          <Inline>
            <HexField color={pickerColor} onChange={onChange} />
            <PanelButton type="button" onClick={toggleCustom}>
              Done
            </PanelButton>
          </Inline>
        </Popover>
      )}
    </div>
  );
}

export function ColorField({ id, value, onChange, theme, themeSwatches = true, placeholder = "default", clearable = true }: Props) {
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

  const toggle = () => setOpen((o) => !o);
  const type = (e: ChangeEvent<HTMLInputElement>) => onChange(parseColorInput(e.target.value));
  const pick = (color: string) => {
    lastPicked.current = color;
    onChange(color);
  };
  const pickRef = (color: string) => {
    lastPicked.current = undefined;
    onChange(color);
  };
  const clear = () => onChange(undefined);
  const onSwatch = (e: MouseEvent<HTMLButtonElement>) => {
    const { color, ref } = e.currentTarget.dataset;
    if (ref) pickRef(ref);
    else if (color) pick(color);
  };

  const shown = resolveColor(value, theme);
  const offered = [
    ...(themeSwatches ? Object.entries(fullTheme(theme)).map(([name, color]) => ({ name, color: resolveColor(color, theme) ?? "transparent", ref: themeRef(name) })) : []),
    ...recent.map((color) => ({ name: color, color, ref: undefined })),
  ];

  return (
    <div>
      <Inline>
        <Swatch type="button" style={{ "--color": shown ?? "transparent" } as CSSProperties} onClick={toggle} aria-label="Pick a color" aria-expanded={open} />
        <Input id={id} type="text" value={colorInputText(value)} onChange={type} placeholder={placeholder} spellCheck={false} />
        {clearable && value !== undefined && (
          <PanelButton type="button" onClick={clear} aria-label="Clear the color">
            ×
          </PanelButton>
        )}
      </Inline>
      {open && (
        <Popover>
          <HexAlphaColorPicker color={shown && HEX.test(shown) ? shown : "#58a6ff"} onChange={pick} />
          <HexField color={shown && HEX.test(shown) ? shown : ""} onChange={pick} />
          {offered.length > 0 && (
            <Swatches>
              {offered.map(({ name, color, ref }) => (
                <Swatch
                  key={`${ref ?? ""}-${name}-${color}`}
                  type="button"
                  title={ref ? `theme: ${name} (${color})` : color}
                  data-color={color}
                  data-ref={ref}
                  aria-pressed={ref ? value === ref : value?.toLowerCase() === color.toLowerCase()}
                  style={{ "--color": color } as CSSProperties}
                  onClick={onSwatch}
                />
              ))}
            </Swatches>
          )}
          <PanelButton type="button" onClick={toggle}>
            Done
          </PanelButton>
        </Popover>
      )}
    </div>
  );
}
