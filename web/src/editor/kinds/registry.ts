import type { Widget, WidgetKind } from "../../layout/types";
import { activityForm } from "./activity";
import { annunciatorForm } from "./annunciator";
import { contractForm } from "./contract";
import { edgeLampForm } from "./edgeLamp";
import { gaugeForm } from "./gauge";
import { headingForm } from "./heading";
import { hudTagForm } from "./hudTag";
import { iconLampForm } from "./iconLamp";
import { injuriesForm } from "./injuries";
import { labelForm } from "./label";
import { lcdForm } from "./lcd";
import { loadoutForm } from "./loadout";
import { locationForm } from "./location";
import { memoForm } from "./memo";
import { apKeyForm, litKeyForm } from "./physical";
import { quantumForm } from "./quantum";
import { rockerForm } from "./rocker";
import { shieldForm } from "./shield";
import { splitButtonForm } from "./split";
import { toggleForm } from "./toggle";
import { touchButtonForm } from "./touch";
import { vitalForm } from "./vital";
import { weaponsForm } from "./weapons";
import type { KindForm } from "./form";

/** Every widget kind's settings form. A kind without one doesn't compile. */
export const KIND_FORMS: { [K in WidgetKind]: KindForm<Extract<Widget, { kind: K }>> } = {
  "touch-button": touchButtonForm,
  toggle: toggleForm,
  "split-button": splitButtonForm,
  "lit-key": litKeyForm,
  "ap-key": apKeyForm,
  rocker: rockerForm,
  "edge-lamp": edgeLampForm,
  "hud-tag": hudTagForm,
  "icon-lamp": iconLampForm,
  annunciator: annunciatorForm,
  memo: memoForm,
  lcd: lcdForm,
  gauge: gaugeForm,
  label: labelForm,
  shield: shieldForm,
  quantum: quantumForm,
  weapons: weaponsForm,
  loadout: loadoutForm,
  heading: headingForm,
  location: locationForm,
  contract: contractForm,
  vital: vitalForm,
  injuries: injuriesForm,
  activity: activityForm,
};

/** A widget's settings form. */
// The forms take their own widget type; this hands them any widget of their kind.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function formOf(widget: Pick<Widget, "kind">): KindForm<any> {
  return KIND_FORMS[widget.kind];
}
