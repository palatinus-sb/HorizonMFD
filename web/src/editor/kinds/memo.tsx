import type { Memo } from "../../layout/types";
import { LAMP_COLOR } from "../../widgets/edgeLamp";
import { CheckField, Hint, PanelSection } from "../controls";
import { AlignRow, VAlignRow } from "../fields";
import { MemoConditionsFields, MemoLinesFields } from "../MemoLinesFields";
import type { EditorProps, KindForm } from "./form";

function MemoLook({ widget, ctx, theme, onPatch }: EditorProps<Memo>) {
  return (
    <>
      <PanelSection>
        <h3>Memo lines</h3>
        <Hint>Each line shows while its own condition (Data tab) matches; lines without one always show. Lines that don't show take no space.</Hint>
      </PanelSection>
      <MemoLinesFields lines={widget.lines} defaultColor={LAMP_COLOR} ctx={ctx} theme={theme} onChange={(lines, field) => onPatch({ lines }, `lines.${field}`)} />
      <PanelSection>
        <h3>Text</h3>
        <AlignRow value={widget.align} fallback="left" onChange={(align) => onPatch({ align }, "align")} />
        <VAlignRow value={widget.valign} fallback="middle" onChange={(valign) => onPatch({ valign }, "valign")} />
        <CheckField checked={widget.wrap ?? false} onChange={(on) => onPatch({ wrap: on || undefined }, "wrap")} label="Wrap text (onto more lines)" />
      </PanelSection>
    </>
  );
}

function MemoData({ widget, ctx, theme, onPatch }: EditorProps<Memo>) {
  return <MemoConditionsFields lines={widget.lines} defaultColor={LAMP_COLOR} ctx={ctx} theme={theme} onChange={(lines, field) => onPatch({ lines }, `lines.${field}`)} />;
}

export const memoForm: KindForm<Memo> = { Look: MemoLook, Data: MemoData };
