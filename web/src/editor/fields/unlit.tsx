import type { ValueContext } from "../../layout/values";
import { CheckField, Hint, PanelButton, PanelSection, SectionHead } from "../controls";
import { ColorRow } from "./basic";
import { TemplateRow } from "./template";

/** One text of a lamp's unlit look: its label in the editor and the text it shares while lit. */
export interface UnlitText {
  label: string;
  /** The lit (shared) text, to start from when the unlit text is first made different. */
  shared: string | undefined;
  value: string | undefined;
  onChange: (value: string | undefined) => void;
  maxLength?: number;
}

interface UnlitLookProps {
  title?: string;
  hint?: string;
  texts: UnlitText[];
  color: string | undefined;
  onColor: (color: string | undefined) => void;
  colorLabel?: string;
  defaultLabel: string;
  defaultColor: string;
  /** Clears the whole unlit look. */
  onReset: () => void;
  /** Sets every unlit text at once (the shared text, or none). */
  onTexts: (texts: (string | undefined)[]) => void;
  ctx: ValueContext;
  theme?: Record<string, string>;
}

/**
 * How a lamp looks while unlit (Look tab). The text is shared with the lit state unless "Different
 * text when unlit" is checked; unchecking it shares it again.
 */
export function UnlitLookSection({ title = "Unlit look", hint = "Shown while the Lit when condition (Data tab) doesn't match.", texts, color, onColor, colorLabel = "Color", defaultLabel, defaultColor, onReset, onTexts, ctx, theme }: UnlitLookProps) {
  const ownText = texts.some((t) => t.value !== undefined);
  const hasLook = ownText || color !== undefined;
  // Start from the shared text, so it's edited rather than typed again ("" while it's empty).
  const onOwnText = (on: boolean) => onTexts(texts.map((t) => (on ? (t.shared ?? "") : undefined)));
  return (
    <PanelSection>
      <SectionHead>
        <h3>{title}</h3>
        {hasLook && (
          <PanelButton type="button" onClick={onReset} title="The default unlit look">
            Reset
          </PanelButton>
        )}
      </SectionHead>
      <Hint>{hint}</Hint>
      {texts.length > 0 && <CheckField checked={ownText} onChange={onOwnText} label="Different text when unlit" />}
      {ownText &&
        texts.map((t) => (
          // An emptied field stays different (shows nothing) until the box is unchecked.
          <TemplateRow key={t.label} label={t.label} value={t.value} onChange={(v) => t.onChange(v ?? "")} placeholder="empty" ctx={ctx} maxLength={t.maxLength} />
        ))}
      <ColorRow label={colorLabel} value={color} onChange={onColor} theme={theme} defaultLabel={defaultLabel} defaultColor={defaultColor} />
    </PanelSection>
  );
}
