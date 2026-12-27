import type { ActionConfirm, InputAction } from "./types";

// Star Citizen actions a button can trigger by name (server/src/HorizonMFD.Core/Input/GameActionService.cs):
// their names in words, and how a button asks to be confirmed.

export type GameAction = Extract<InputAction, { kind: "scAction" }>;

/** The game actions pressing a button can trigger: its own (and the one for when it's on), or a sequence's steps. */
export function gameActionsOf(action: InputAction | undefined): string[] {
  if (action?.kind === "scAction") return action.offAction === undefined ? [action.action] : [action.action, action.offAction];
  return action?.kind === "sequence" && Array.isArray(action.steps) ? action.steps.flatMap((s) => ("action" in s ? [s.action] : [])) : [];
}

/** Whether it presses a key, for which the game has to be in front. */
export function pressesKeys(action: InputAction): boolean {
  return action.kind === "sequence" ? action.steps.some((s) => "keys" in s) : action.kind !== "scAction";
}

/** ms, when `confirm.ms` isn't set: as on the PC (InputActions.cs, InputLimits). */
export const CONFIRM_DEFAULT_MS: Record<ActionConfirm["mode"], number> = { hold: 1000, tap: 3000 };

export function confirmMs(confirm: ActionConfirm): number {
  return confirm.ms ?? CONFIRM_DEFAULT_MS[confirm.mode];
}

/** Actions that can cost a ship, a life or a cargo: a new button for one asks to be confirmed. */
const RISKY: ReadonlySet<string> = new Set(["v_self_destruct", "v_eject", "v_jettison_volatile_cargo"]);

export function isRiskyAction(name: string): boolean {
  return RISKY.has(name);
}

/** How an action's button asks to be confirmed unless the user chooses otherwise. */
export function defaultConfirm(name: string): ActionConfirm | undefined {
  return isRiskyAction(name) ? { mode: "hold" } : undefined;
}

/** The game's action maps, in words and in the order the picker lists them. */
const CATEGORIES: Record<string, string> = {
  spaceship_movement: "Flight",
  spaceship_general: "Ship",
  spaceship_power: "Power",
  spaceship_weapons: "Weapons",
  seat_general: "Seat, doors and modes",
  lights_controller: "Lights",
  spaceship_quantum: "Quantum",
  spaceship_docking: "Docking",
  spaceship_radar: "Radar",
  spaceship_scanning: "Scanning",
  spaceship_target_hailing: "Hailing",
  spaceship_mining: "Mining",
  spaceship_salvage: "Salvage",
  player: "Player",
  player_choice: "Inventory",
  player_input_optical_tracking: "Head tracking and VR",
  player_emotes: "Emotes",
};

/** A category's place in the list; ones a later build adds come last. */
export function categoryOrder(category: string): number {
  const index = Object.keys(CATEGORIES).indexOf(category);
  return index < 0 ? Number.MAX_SAFE_INTEGER : index;
}

export function categoryLabel(category: string): string {
  return CATEGORIES[category] ?? words(category);
}

/** Parts of action names that aren't words. */
const ABBREVIATIONS: Record<string, string> = { ifcs: "IFCS", esp: "ESP", vtol: "VTOL", atc: "ATC", hud: "HUD", hmd: "HMD", foip: "FOIP", pip: "PIP", ui: "UI", scm: "SCM", nav: "NAV", gsafe: "G-safe", gforce: "G-force", gmeter: "G-meter", qdrive: "quantum drive", prec: "precision", inc: "increase", dec: "decrease" };

function words(name: string): string {
  const text = name
    .replace(/([a-z])([A-Z])/g, "$1_$2")
    .split("_")
    .filter(Boolean)
    .map((w) => ABBREVIATIONS[w.toLowerCase()] ?? w.toLowerCase())
    .join(" ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** An action's name in words: "v_ifcs_gsafe_on" → "IFCS G-safe on". */
export function actionLabel(name: string): string {
  return words(name.replace(/^(v|pc)_/, ""));
}
