import { evaluate } from "../layout/conditions";
import type { Condition, Layout, Page } from "../layout/types";
import type { ValueContext } from "../layout/values";
import { ConditionEditor } from "./ConditionEditor";
import { Hint, PanelSection } from "./controls";
import { setPageShowWhen } from "./ops";

// The Page tab of the layout's settings: what the page being edited does on its own.

interface Props {
  layout: Layout;
  page: Page;
  ctx: ValueContext;
  apply: (edit: (layout: Layout) => Layout, coalesce?: string) => void;
}

/** The page's settings: when the viewer switches to it. */
export function PagePanel({ layout, page, ctx, apply }: Props) {
  const pageId = page.id;
  const onShowWhen = (showWhen: Condition | undefined) => apply((l) => setPageShowWhen(l, pageId, showWhen), `${pageId}:showWhen`);
  const matches = page.showWhen !== undefined && evaluate(page.showWhen, ctx);

  return (
    <PanelSection>
      <h3>Switch to “{page.name}” when</h3>
      <Hint>
        When this turns true, the viewer switches to this page. It can still be left by hand while it stays true; it switches again once it has been
        false. When several pages' conditions turn true together, the first page wins. The editor doesn't switch pages.
        {matches ? " It matches now." : ""}
        {layout.pages.length === 1 ? " This layout has only one page." : ""}
      </Hint>
      <ConditionEditor value={page.showWhen} onChange={onShowWhen} ctx={ctx} emptyText="Never. Choose a field to switch here when…" />
    </PanelSection>
  );
}
