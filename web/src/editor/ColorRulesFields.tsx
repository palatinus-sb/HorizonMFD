import styled from "@emotion/styled";
import type { CSSProperties } from "react";
import { resolveColor } from "../layout/theme";
import type { ColorRule, Condition } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { ConditionEditor } from "./ConditionEditor";
import { Hint, Inline, PanelButton, PanelSection } from "./controls";
import { ColorRow } from "./fields";
import { moveBy, removeAt, replaceAt } from "./listOps";
import { withPatch } from "./ops";

// A list of "this color while that matches" rules (e.g. a gauge's body), checked in order: the first
// that matches wins (layout/conditions.ts, ruleColor).

const List = styled.ol`
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
`;

const Item = styled.li`
  padding: 4px 8px 8px;
  border: 1px solid var(--ant-color-border);
  border-radius: var(--ant-border-radius);
  background: var(--ant-color-bg-container);
`;

const Head = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  min-height: 32px;

  & > h4 {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    color: var(--ant-color-text);
    font-size: 13px;
    font-weight: 600;
  }
`;

const Dot = styled.span`
  flex: none;
  width: 10px;
  height: 10px;
  border: 1px solid var(--ant-color-border);
  border-radius: 50%;
  background: var(--dot);
`;

const Small = styled(PanelButton)`
  padding-inline: 6px;
`;

interface Props {
  title: string;
  hint: string;
  rules: ColorRule[] | undefined;
  /** The color a new rule starts with. */
  newColor: string;
  ctx: ValueContext;
  theme?: Record<string, string>;
  /** Undefined when the last rule is removed. */
  onChange: (rules: ColorRule[] | undefined, field: string) => void;
}

export function ColorRulesFields({ title, hint, rules = [], newColor, ctx, theme, onChange }: Props) {
  const set = (next: ColorRule[], field: string) => onChange(next.length > 0 ? next : undefined, field);
  const add = () => set([...rules, { color: newColor }], "add");

  return (
    <PanelSection>
      <h3>{title}</h3>
      <Hint>{hint}</Hint>
      {rules.length > 0 && (
        <List aria-label={title}>
          {rules.map((rule, i) => {
            const n = i + 1;
            const onColor = (color: string | undefined) => set(replaceAt(rules, i, { ...rule, color: color ?? newColor }), `${i}.color`);
            const onWhen = (when: Condition | undefined) => set(replaceAt(rules, i, withPatch(rule, { when })), `${i}.when`);
            return (
              <Item key={i}>
                <Head>
                  <h4>
                    <Dot aria-hidden style={{ "--dot": resolveColor(rule.color, theme) ?? "transparent" } as CSSProperties} />
                    {i === 0 ? `Rule ${n}` : `Rule ${n} (else)`}
                  </h4>
                  <Small type="button" onClick={() => set(moveBy(rules, i, -1), "move")} disabled={i === 0} aria-label={`Move rule ${n} up`}>
                    ↑
                  </Small>
                  <Small type="button" onClick={() => set(moveBy(rules, i, 1), "move")} disabled={i === rules.length - 1} aria-label={`Move rule ${n} down`}>
                    ↓
                  </Small>
                  <Small type="button" onClick={() => set(removeAt(rules, i), "remove")} aria-label={`Remove rule ${n}`} title="Remove">
                    ×
                  </Small>
                </Head>
                <ColorRow label="Color" value={rule.color} onChange={onColor} theme={theme} defaultLabel="New rule's" defaultColor={newColor} />
                <ConditionEditor value={rule.when} onChange={onWhen} ctx={ctx} emptyText="Never applies yet. Choose a field to use this color when…" />
              </Item>
            );
          })}
        </List>
      )}
      <Inline>
        <PanelButton type="button" onClick={add}>
          Add a color rule
        </PanelButton>
      </Inline>
    </PanelSection>
  );
}
