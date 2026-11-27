import styled from "@emotion/styled";
import { App } from "antd";
import { useState, type ChangeEvent, type KeyboardEvent } from "react";
import { customColors, DEFAULT_THEME, ROLE_LABELS, THEME_KEY, THEME_PRESETS, THEME_ROLES, type ThemePreset, type ThemeRole } from "../layout/theme";
import type { Layout } from "../layout/types";
import { ColorField } from "./ColorField";
import { Hint, Inline, Input, PanelSection, Row, PanelButton } from "./controls";
import { applyPreset, newThemeColorName, removeThemeColor, renameThemeColor, setThemeColor, themeColorUses } from "./ops";

const Named = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.2fr) auto;
  gap: 6px;
  align-items: start;
  margin-bottom: 6px;
`;

interface Props {
  layout: Layout;
  apply: (edit: (layout: Layout) => Layout, coalesce?: string) => void;
}

/** The layout's theme: a preset, the role colors and the layout's own named colors (layout/theme.ts). */
export function ThemeSection({ layout, apply }: Props) {
  const onPreset = (preset: ThemePreset) => apply((l) => applyPreset(l, preset), "theme.preset");
  const add = () => apply((l) => setThemeColor(l, newThemeColorName(l), "#58a6ff"), "theme.add");
  const named = customColors(layout.theme);

  return (
    <PanelSection>
      <h3>Theme</h3>
      <Inline>
        {THEME_PRESETS.map((preset) => (
          <PresetButton key={preset.id} preset={preset} onPick={onPreset} />
        ))}
      </Inline>
      <Hint>A preset sets the colors below; the named colors stay.</Hint>
      {THEME_ROLES.map((role) => (
        <RoleRow key={role} role={role} layout={layout} apply={apply} />
      ))}

      <h3>Named colors</h3>
      {named.map(([key, color]) => (
        <NamedColor key={key} name={key} color={color} layout={layout} apply={apply} />
      ))}
      <Inline>
        <PanelButton type="button" onClick={add}>
          Add color
        </PanelButton>
      </Inline>
      <Hint>Pick a theme color in any color field (the first swatches) and the widget follows the theme when the color changes.</Hint>
    </PanelSection>
  );
}

function PresetButton({ preset, onPick }: { preset: ThemePreset; onPick: (preset: ThemePreset) => void }) {
  const pick = () => onPick(preset);
  return (
    <PanelButton type="button" onClick={pick} title={`Use the ${preset.name} colors`}>
      {preset.name}
    </PanelButton>
  );
}

function RoleRow({ role, layout, apply }: { role: ThemeRole } & Props) {
  const onChange = (color: string | undefined) => apply((l) => setThemeColor(l, role, color), `theme.${role}`);
  return (
    <Row label={ROLE_LABELS[role]}>
      {(id) => <ColorField id={id} value={layout.theme?.[role]} onChange={onChange} theme={layout.theme} themeSwatches={false} placeholder={DEFAULT_THEME[role]} />}
    </Row>
  );
}

function NamedColor({ name, color, layout, apply }: { name: string; color: string } & Props) {
  // The name is committed on Enter or leaving the box, so the references aren't renamed per keystroke.
  // A rename changes the key, so the box starts over with the new name.
  const { modal } = App.useApp();
  const [text, setText] = useState(name);
  const taken = text !== name && (layout.theme?.[text] !== undefined || (THEME_ROLES as readonly string[]).includes(text));
  const invalid = !THEME_KEY.test(text) || taken;

  const onText = (e: ChangeEvent<HTMLInputElement>) => setText(e.target.value.toLowerCase());
  const commit = () => {
    if (invalid) setText(name);
    else if (text !== name) apply((l) => renameThemeColor(l, name, text), `theme.rename.${name}`);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") commit();
    if (e.key === "Escape") setText(name);
  };
  const onColor = (next: string | undefined) => next !== undefined && apply((l) => setThemeColor(l, name, next), `theme.${name}`);
  const remove = () => {
    const uses = themeColorUses(layout, name);
    const removeIt = () => apply((l) => removeThemeColor(l, name));
    if (uses === 0) {
      removeIt();
      return;
    }
    modal.confirm({
      title: `Remove "${name}"?`,
      content: `${uses} color${uses === 1 ? "" : "s"} in this layout use it; they keep ${color} as a fixed color.`,
      okText: "Remove",
      okButtonProps: { danger: true },
      onOk: removeIt,
    });
  };

  return (
    <Named>
      <Input type="text" value={text} onChange={onText} onBlur={commit} onKeyDown={onKey} aria-label="Color name" aria-invalid={invalid || undefined} maxLength={32} spellCheck={false} />
      <ColorField value={color} onChange={onColor} theme={layout.theme} themeSwatches={false} clearable={false} />
      <PanelButton type="button" onClick={remove} aria-label={`Remove ${name}`}>
        ×
      </PanelButton>
    </Named>
  );
}
