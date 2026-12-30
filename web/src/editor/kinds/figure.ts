import type { FigureDisplay } from "../../layout/types";
import type { Option } from "../controls";

/** What the widgets with a body figure can show (loadout, injuries). */
export const FIGURE_DISPLAYS: Option<FigureDisplay>[] = [
  { value: "both", label: "Figure and names" },
  { value: "figure", label: "Figure" },
  { value: "names", label: "Names" },
];
