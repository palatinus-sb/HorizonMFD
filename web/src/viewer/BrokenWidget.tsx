import styled from "@emotion/styled";
import type { ReactNode } from "react";
import { ErrorBoundary } from "../components/ErrorBoundary";
import type { Widget } from "../layout/types";
import { area } from "./gridParts";

/** Often enough to come back by itself when the data that broke it has passed, without filling the console. */
const RETRY_MS = 10_000;

const Cell = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  min-width: 0;
  overflow: hidden;
  padding: 2px 4px;
  border: 1px dashed var(--theme-processing);
  border-radius: 6px;
  color: var(--theme-processing);
  font-size: 11px;
  text-align: center;
`;

/**
 * Around one widget on the grid (viewer and editor): when it can't be drawn, its cells say so and
 * the others go on. It keeps `data-widget-id`, so the editor can still select, change or delete it.
 */
export function WidgetBoundary({ widget, children }: { widget: Widget; children: ReactNode }) {
  return (
    <ErrorBoundary
      resetKey={widget}
      retryMs={RETRY_MS}
      fallback={
        <Cell data-widget-id={widget.id} data-broken style={area(widget.position)} role="img" aria-label={`Widget ${widget.id} can't be shown`}>
          Can't be shown
        </Cell>
      }
    >
      {children}
    </ErrorBoundary>
  );
}
