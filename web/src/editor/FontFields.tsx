import styled from "@emotion/styled";
import { Slider } from "antd";
import { useState } from "react";
import { cleanFont, FONT_PRESETS, FONT_SIZE, isFamily, presetOf } from "../layout/fonts";
import type { TextFont } from "../layout/types";
import { Hint, Input, PanelButton, Row, SelectField, type Option } from "./controls";

const INHERIT = "inherit";
const CUSTOM = "custom";

const SIZE_MARKS = { 50: "50", 100: "100", 150: "150", 200: "200" };

/** The size slider, its value and a reset; dimmed while the size is inherited (unset). */
const SizeLine = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;

  & > .ant-slider {
    flex: 1;
    min-width: 0;
    margin-block: 6px 18px;
  }
  & > output {
    flex: none;
    min-width: 4ch;
    font-variant-numeric: tabular-nums;
    text-align: right;
  }
  &[data-inherited="true"] > .ant-slider,
  &[data-inherited="true"] > output {
    opacity: 0.55;
  }
  &[data-inherited="true"] > output::after {
    content: " (inherited)";
    font-size: 12px;
  }
`;

interface Props {
  font: TextFont | undefined;
  onChange: (font: TextFont | undefined, field: string) => void;
  /** What an unset family and size fall back to, e.g. "Layout's" for a widget, "System" for the layout. */
  inheritLabel: string;
  /** The size an unset field means, as its placeholder. */
  inheritSize: number;
}

/**
 * A font's family (a preset, or any CSS font-family list) and its size in % of the widgets' own
 * sizes. Empty fields fall back (a widget's to the layout's, the layout's to the defaults).
 */
export function FontFields({ font, onChange, inheritLabel, inheritSize }: Props) {
  const family = font?.family;
  const preset = presetOf(family);
  const [custom, setCustom] = useState(family !== undefined && !preset);
  const [text, setText] = useState(family !== undefined && !preset ? family : "");
  const choice = custom ? CUSTOM : (preset?.id ?? INHERIT);

  const set = (patch: Partial<TextFont>, field: string) => onChange(cleanFont({ ...font, ...patch }), `font.${field}`);
  const options: Option<string>[] = [
    { value: INHERIT, label: inheritLabel },
    ...FONT_PRESETS.map((p) => ({ value: p.id, label: p.label })),
    { value: CUSTOM, label: "Custom…" },
  ];
  const onChoice = (value: string) => {
    if (value === CUSTOM) {
      setCustom(true);
      setText(family ?? "");
      return;
    }
    setCustom(false);
    set({ family: value === INHERIT ? undefined : FONT_PRESETS.find((p) => p.id === value)?.family }, "family");
  };
  const onText = (value: string) => {
    setText(value);
    if (value.trim() === "") set({ family: undefined }, "family");
    else if (isFamily(value)) set({ family: value }, "family");
  };
  const invalid = text.trim() !== "" && !isFamily(text);

  return (
    <>
      <Row label="Font">{(id) => <SelectField id={id} value={choice} options={options} onChange={onChoice} />}</Row>
      {custom && (
        <Row label="Font family">
          {(id) => (
            <Input
              id={id}
              value={text}
              onChange={(e) => onText(e.target.value)}
              placeholder={'e.g. "Eurostile", sans-serif'}
              maxLength={200}
              status={invalid ? "error" : undefined}
              aria-invalid={invalid || undefined}
            />
          )}
        </Row>
      )}
      {custom && <Hint>A CSS font-family list. The font must be installed on the device that shows the layout; the next one in the list is used otherwise.</Hint>}
      <Row label="Text size">
        {() => (
          <SizeLine data-inherited={font?.size === undefined || undefined}>
            <Slider
              min={FONT_SIZE.min}
              max={FONT_SIZE.max}
              step={5}
              marks={SIZE_MARKS}
              value={font?.size ?? inheritSize}
              onChange={(size) => set({ size }, "size")}
              tooltip={{ formatter: (size) => `${size}%` }}
              ariaLabelForHandle="Text size (%)"
            />
            <output>{font?.size ?? inheritSize}%</output>
            {font?.size !== undefined && (
              <PanelButton type="button" onClick={() => set({ size: undefined }, "size")} title={`Back to ${inheritSize}% (${inheritLabel.toLowerCase()})`}>
                Reset
              </PanelButton>
            )}
          </SizeLine>
        )}
      </Row>
    </>
  );
}
