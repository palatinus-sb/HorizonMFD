import styled from "@emotion/styled";
import { useState, type SyntheticEvent } from "react";
import { iconImage, imageUrl } from "../../layout/icons";
import type { BarOptions, GaugeOptions, IconRef, ReadoutOptions, TextAlign } from "../../layout/types";
import type { WidgetRendererProps } from "./registry";
import { useThrottled } from "./useThrottled";

// The placeholder look for every widget type: what a widget shows, without any styling of its own.
// The designed looks (docs/button-concepts/) replace these through the registry.

/** Bars and needles glide between values (telemetry arrives ~10 times a second). */
const GLIDE_MS = 150;
/** Numbers on display widgets change at most ~5 times a second, so the digits stay readable. */
const NUMBER_INTERVAL_MS = 200;

const FLEX_ALIGN: Record<TextAlign, string> = { left: "flex-start", center: "center", right: "flex-end" };

const Body = styled.div<{ alignTo: TextAlign }>`
  display: flex;
  flex-direction: column;
  align-items: ${(p) => FLEX_ALIGN[p.alignTo]};
  justify-content: center;
  gap: 2px;
  width: 100%;
  height: 100%;
  padding: 4px 6px;
  overflow: hidden;
  text-align: ${(p) => p.alignTo};
  line-height: 1.2;
`;

const Main = styled.span`
  font-size: 15px;
  font-weight: 600;
  overflow-wrap: anywhere;
`;

const Sub = styled.span`
  font-size: 12px;
  color: var(--theme-muted);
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
  background: ${(p) => (p.on ? (p.color ?? "var(--theme-active)") : "transparent")};
`;

const IconImage = styled.img`
  display: block;
  max-width: 100%;
  max-height: 45%;
  min-height: 0;
  object-fit: contain;
  pointer-events: none;
`;

const Track = styled.div<{ vertical: boolean }>`
  position: relative;
  flex: none;
  width: ${(p) => (p.vertical ? "8px" : "100%")};
  height: ${(p) => (p.vertical ? "60%" : "6px")};
  border-radius: 3px;
  background: var(--theme-border);
  overflow: hidden;
`;

const Fill = styled.div<{ smooth: boolean }>`
  position: absolute;
  inset: 0;
  background: currentColor;
  transition: ${(p) => (p.smooth ? `transform ${GLIDE_MS}ms linear` : "none")};
`;

const Dial = styled.div`
  position: relative;
  flex: none;
  width: 48px;
  height: 24px;
  border: 1px solid var(--theme-frame);
  border-bottom: none;
  border-radius: 24px 24px 0 0;
  overflow: hidden;
`;

const Needle = styled.div<{ smooth: boolean }>`
  position: absolute;
  left: calc(50% - 1px);
  bottom: 0;
  width: 2px;
  height: 22px;
  background: currentColor;
  transform-origin: 50% 100%;
  transition: ${(p) => (p.smooth ? `transform ${GLIDE_MS}ms linear` : "none")};
`;

function percent(fraction: number | undefined): string | undefined {
  return fraction === undefined ? undefined : `${Math.round(fraction * 100)}%`;
}

/** The icon: an uploaded image (hidden when it can't be loaded, e.g. deleted). */
function Icon({ icon }: { icon: IconRef | undefined }) {
  const image = iconImage(icon);
  const [failed, setFailed] = useState<string | null>(null);
  const onError = (e: SyntheticEvent<HTMLImageElement>) => setFailed(e.currentTarget.dataset.image ?? null);
  if (!image || failed === image) return null;
  return <IconImage src={imageUrl(image)} data-image={image} alt="" draggable={false} onError={onError} />;
}

function BarFill({ fraction, options }: { fraction: number; options: Partial<BarOptions> }) {
  const vertical = options.orientation === "vertical";
  const reverse = options.reverse ?? false;
  const origin = vertical ? (reverse ? "top" : "bottom") : reverse ? "right" : "left";
  return (
    <Track vertical={vertical} aria-hidden>
      <Fill
        smooth={options.smooth !== false}
        style={{ transformOrigin: origin, transform: vertical ? `scaleY(${fraction})` : `scaleX(${fraction})` }}
      />
    </Track>
  );
}

function GaugeNeedle({ fraction, options }: { fraction: number; options: Partial<GaugeOptions> }) {
  return (
    <Dial aria-hidden>
      <Needle smooth={options.smooth !== false} style={{ transform: `rotate(${-90 + fraction * 180}deg)` }} />
    </Dial>
  );
}

export function PlainWidget({ widget, resolved }: WidgetRendererProps) {
  const badge = widget.type === "label" ? null : <Badge>{resolved.state}</Badge>;
  const text = resolved.text;
  const align = widget.align ?? "center";
  const display = widget.display as { look?: string; smooth?: boolean } | undefined;
  const isDisplay = widget.type === "readout" || widget.type === "bar" || widget.type === "gauge";
  // Hooks run for every type; only display widgets calm their numbers.
  const value = useThrottled(resolved.value, isDisplay && display?.smooth !== false ? NUMBER_INTERVAL_MS : 0);
  const icon = <Icon icon={resolved.icon} />;
  const subtitle = resolved.subtitle ? <Sub>{resolved.subtitle}</Sub> : null;

  switch (widget.type) {
    case "label":
      return (
        <Body alignTo={align}>
          {icon}
          <Main>{text}</Main>
          {subtitle}
        </Body>
      );
    case "readout":
      return (
        <Body alignTo={align}>
          {badge}
          {icon}
          <Sub>{(display as Partial<ReadoutOptions> | undefined)?.label ?? text}</Sub>
          <Value>{value}</Value>
          {subtitle}
        </Body>
      );
    case "bar":
    case "gauge": {
      const fraction = resolved.fraction;
      return (
        <Body alignTo={align}>
          {badge}
          {icon}
          <Sub>
            {text ?? widget.type} · {display?.look ?? ""}
          </Sub>
          {fraction !== undefined &&
            (widget.type === "bar" ? (
              <BarFill fraction={fraction} options={(widget.display ?? {}) as Partial<BarOptions>} />
            ) : (
              <GaugeNeedle fraction={fraction} options={(widget.display ?? {}) as Partial<GaugeOptions>} />
            ))}
          <Value>{value}</Value>
          <Sub>{percent(fraction) ?? (widget.binding?.range ? "—" : "no range")}</Sub>
          {subtitle}
        </Body>
      );
    }
    case "indicator":
      return (
        <Body alignTo={align}>
          {badge}
          <Lamp on={resolved.state === "active" || resolved.state === "processing"} color={resolved.style.foreground} />
          {icon}
          <Main>{text}</Main>
          {subtitle}
          {resolved.value !== undefined && <Sub>{resolved.value}</Sub>}
        </Body>
      );
    default:
      return (
        <Body alignTo={align}>
          {badge}
          {icon}
          <Main>{text ?? (resolved.icon ? undefined : widget.id)}</Main>
          {subtitle}
          {resolved.value !== undefined && <Sub>{resolved.value}</Sub>}
          {!widget.action && <Sub>no action</Sub>}
        </Body>
      );
  }
}
