import styled from "@emotion/styled";
import type { BarOptions, GaugeOptions, ReadoutOptions } from "../../layout/types";
import type { WidgetRendererProps } from "./registry";

// The placeholder look for every widget type: what a widget shows, without any styling of its own.
// The designed looks (docs/button-concepts/) replace these through the registry.

const Body = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  width: 100%;
  height: 100%;
  padding: 4px 6px;
  overflow: hidden;
  text-align: center;
  line-height: 1.2;
`;

const Main = styled.span`
  font-size: 15px;
  font-weight: 600;
  overflow-wrap: anywhere;
`;

const Sub = styled.span`
  font-size: 12px;
  color: #9aa5b1;
`;

const Value = styled.span`
  font-size: 20px;
  font-variant-numeric: tabular-nums;
  font-family: ui-monospace, "Cascadia Mono", Consolas, monospace;
`;

const Badge = styled.span`
  position: absolute;
  top: 3px;
  right: 5px;
  font-size: 9px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: #6e7781;
`;

const Lamp = styled.span<{ on: boolean; color?: string }>`
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  border: 1px solid #6e7781;
  background: ${(p) => (p.on ? (p.color ?? "#3dd68c") : "transparent")};
`;

function percent(fraction: number | undefined): string | undefined {
  return fraction === undefined ? undefined : `${Math.round(fraction * 100)}%`;
}

export function PlainWidget({ widget, resolved }: WidgetRendererProps) {
  const badge = widget.type === "label" ? null : <Badge>{resolved.stale ? "stale" : resolved.state}</Badge>;
  const text = resolved.text;

  switch (widget.type) {
    case "label":
      return (
        <Body>
          <Main>{text}</Main>
        </Body>
      );
    case "readout": {
      const display = widget.display as ReadoutOptions | undefined;
      return (
        <Body>
          {badge}
          <Sub>{display?.label ?? text}</Sub>
          <Value>{resolved.value}</Value>
        </Body>
      );
    }
    case "bar":
    case "gauge": {
      const display = widget.display as BarOptions | GaugeOptions | undefined;
      return (
        <Body>
          {badge}
          <Sub>
            {text ?? widget.type} · {display?.look ?? ""}
          </Sub>
          <Value>{resolved.value}</Value>
          <Sub>{percent(resolved.fraction) ?? (widget.binding?.range ? "—" : "no range")}</Sub>
        </Body>
      );
    }
    case "indicator":
      return (
        <Body>
          {badge}
          <Lamp on={resolved.state === "active" || resolved.state === "processing"} color={resolved.style.foreground} />
          <Main>{text}</Main>
          {resolved.value !== undefined && <Sub>{resolved.value}</Sub>}
        </Body>
      );
    default:
      return (
        <Body>
          {badge}
          <Main>{text ?? widget.id}</Main>
          {resolved.value !== undefined && <Sub>{resolved.value}</Sub>}
          {!widget.action && <Sub>no action</Sub>}
        </Body>
      );
  }
}
