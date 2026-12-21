import styled from "@emotion/styled";
import { App } from "antd";
import { useState, type ChangeEvent, type KeyboardEvent } from "react";
import { THEME_PRESETS, vehicleMatch } from "../layout/presets";
import { customColors, DEFAULT_THEME, ROLE_LABELS, THEME_KEY, THEME_ROLES, type ThemeRole } from "../layout/theme";
import type { Layout } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { ColorField } from "./ColorField";
import { CheckField, Hint, Inline, Input, PanelSection, Row, PanelButton, SelectField, type Option } from "./controls";
import { applyPreset, newThemeColorName, setThemeFromVehicle, removeThemeColor, renameThemeColor, setThemeColor, themeColorUses } from "./ops";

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

const CUSTOM = "custom";

/** The layout's theme: a manufacturer preset, the role colors and the layout's own named colors (layout/theme.ts). */
export function ThemeSection({ layout, apply, ctx }: Props & { ctx: ValueContext }) {
  // The preset the colors are now, if they are one (applying it again changes nothing).
  const current = THEME_PRESETS.find((p) => applyPreset(layout, p) === layout)?.id ?? CUSTOM;
  // Default first, then the manufacturers by name (THEME_PRESETS keeps its order: it is matched in it).
  const [first, ...rest] = THEME_PRESETS;
  const byName = [...rest].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  const options: Option<string>[] = [
    ...[first, ...byName].map((p) => ({ value: p.id, label: p.name })),
    ...(current === CUSTOM ? [{ value: CUSTOM, label: "Custom", disabled: true }] : []),
  ];
  const onPreset = (id: string) => {
    const preset = THEME_PRESETS.find((p) => p.id === id);
    if (preset) apply((l) => applyPreset(l, preset), "theme.preset");
  };
  const onFollow = (on: boolean) => apply((l) => setThemeFromVehicle(l, on));
  const ship = vehicleMatch(ctx);
  const now = ship.source === undefined ? "no ship" : `${ship.source} → ${ship.preset?.name ?? "no theme, the colors below"}`;
  const add = () => apply((l) => setThemeColor(l, newThemeColorName(l), "#58a6ff"), "theme.add");
  const named = customColors(layout.theme);

  return (
    <>
      <PanelSection>
        <h3>Theme</h3>
        <Row label="Preset">{(id) => <SelectField id={id} value={current} options={options} onChange={onPreset} />}</Row>
        <Hint>Ship manufacturer looks, after their in-game screens. A preset fills the colors below; the named colors stay.</Hint>
        <CheckField checked={layout.themeFromVehicle ?? false} onChange={onFollow} label="Match the ship you're in" />
        <Hint>
          Draws with the preset of the ship's manufacturer, and with the colors below outside a ship. Now: {now}.
        </Hint>
        <Hint>Clear a color to go back to its default.</Hint>
        {THEME_ROLES.map((role) => (
          <RoleRow key={role} role={role} layout={layout} apply={apply} />
        ))}
      </PanelSection>
      <PanelSection>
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
    </>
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
