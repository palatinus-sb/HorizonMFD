import type { ButtonLook, ButtonOptions, Widget } from "./types";

/** A button's or toggle's look (`touch` when the layout doesn't say); other widget types have none. */
export function buttonLook(widget: Pick<Widget, "type" | "display">): ButtonLook | undefined {
  if (widget.type !== "button" && widget.type !== "toggle") return undefined;
  return (widget.display as Partial<ButtonOptions> | undefined)?.look === "plain" ? "plain" : "touch";
}
