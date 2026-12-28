import { defaultConfirm } from "../layout/gameAction";
import type { ApKey, Condition, GlyphName, InputAction, LitKey, Rocker, Toggle, TouchButton, ValueRef, WidgetOwn } from "../layout/types";
import type { KindVariant } from "./kind";

// Ready-made buttons for the game's functions: each triggers a Star Citizen action and, where the
// telemetry has it, shows the function's state. One catalogue for every kind of button; a new button
// is made from an entry (the editor's variant picker) and is its own from then on.
// The game has an action to switch most functions on, one for off and one that toggles: a button
// takes the toggle, which also works when the state the game reports is wrong. Sending on or off by
// the state (`offAction`) would then keep sending the same one; the user can set that up in the editor.

export interface GameActionPreset {
  id: string;
  /** In the picker. */
  label: string;
  group: string;
  /** On the button. */
  text: string;
  action: string;
  icon?: GlyphName;
  /** The function is on. */
  on?: Condition;
  /** It is changing: the gear is moving, the drive aligns. */
  processing?: Condition;
}

/** ms a button waits for the game to show the new state after a press. */
const PENDING_MS = 3000;

const vehicle = (path: string): ValueRef => ({ section: "vehicle", path: `state.${path}` });
const isTrue = (ref: ValueRef): Condition => ({ ref, op: "truthy" });
const isFalse = (ref: ValueRef): Condition => ({ ref, op: "falsy" });
const is = (ref: ValueRef, value: string): Condition => ({ ref, op: "==", value });

/** A part that moves (gear, VTOL, wings): on once deployed. */
function moving(part: string): Pick<GameActionPreset, "on" | "processing"> {
  const ref = vehicle(`flight.state.${part}`);
  const state = (name: string) => is(ref, `VEHICLE_COMPONENT_DEPLOYMENT_STATE_${name}`);
  return { on: state("DEPLOYED"), processing: { any: [state("DEPLOYING"), state("RETRACTING")] } };
}

/** A flight assist: `enabled` is the setting, `active` whether it's acting right now. */
const assist = (name: string): ValueRef => vehicle(`flight.settings.${name}.enabled`);
const powered = (part: string) => isTrue(vehicle(`power.${part}`));
const masterMode = (mode: string) => is(vehicle("master_mode.mode"), `VEHICLE_MASTER_MODE_${mode}`);
const operatorMode = (mode: string) => is({ section: "actor", path: "state.operator_mode" }, `ACTOR_OPERATOR_MODE_${mode}`);
const weapons = (setting: string) => isTrue({ section: "weapons", path: `settings.${setting}` });
const quantum = (state: string) => is(vehicle("quantum_travel.state"), `QUANTUM_TRAVEL_STATE_${state}`);

type Entry = Omit<GameActionPreset, "group">;

const CATALOGUE: Record<string, Entry[]> = {
  Flight: [
    { id: "gear", label: "Landing gear", text: "GEAR", action: "v_toggle_landing_system", ...moving("gear") },
    { id: "vtol", label: "VTOL", text: "VTOL", action: "v_vtol_toggle", ...moving("vtol") },
    { id: "transform", label: "Transform the ship", text: "XFORM", action: "v_transform_cycle", ...moving("transformation") },
    { id: "flight-ready", label: "Flight ready", text: "READY", action: "v_flightready", icon: "ship" },
    { id: "atc", label: "Call ATC", text: "ATC", action: "v_atc_request" },
    { id: "loading-area", label: "Request a loading area", text: "LOAD", action: "v_atc_loading_area_request" },
    { id: "docking", label: "Request docking", text: "DOCK", action: "v_toggle_docking_request" },
  ],
  "Master mode and quantum": [
    { id: "nav", label: "NAV mode", text: "NAV", action: "v_master_mode_set_nav", on: masterMode("NAVIGATION") },
    { id: "scm", label: "SCM mode", text: "SCM", action: "v_master_mode_set_scm", on: masterMode("SCM") },
    { id: "master-mode", label: "Switch the master mode", text: "MODE", action: "v_master_mode_cycle" },
    { id: "quantum-engage", label: "Quantum drive: engage", text: "QT", action: "v_toggle_qdrive_engagement", icon: "quantum", on: quantum("TRAVELING"), processing: quantum("ALIGNING") },
  ],
  "Flight assists": [
    // The telemetry has it the other way round, as coupled.
    { id: "decoupled", label: "Decoupled mode", text: "DCPL", action: "v_ifcs_vector_decoupling_toggle", on: isFalse(assist("ifcs_coupled")) },
    { id: "g-safe", label: "G-force safety", text: "G-SAFE", action: "v_ifcs_toggle_gforce_safety", on: isTrue(assist("ifcs_g_safe")) },
    { id: "gravity-compensation", label: "Gravity compensation", text: "GRAV", action: "v_ifcs_gravity_compensation_toggle", on: isTrue(assist("ifcs_gravity_compensation")) },
    { id: "wind-compensation", label: "Wind compensation", text: "WIND", action: "v_ifcs_wind_compensation_toggle", on: isTrue(assist("ifcs_wind_compensation")) },
    { id: "proximity-assist", label: "Proximity assist", text: "PROX", action: "v_ifcs_proximity_assist_toggle", on: isTrue(assist("ifcs_proximity_assist")) },
    { id: "stability", label: "Stability", text: "STAB", action: "v_ifcs_stability_toggle", on: isTrue(assist("ifcs_stability")) },
    { id: "ifcs-core", label: "IFCS core", text: "IFCS", action: "v_ifcs_core_toggle", on: isTrue(assist("ifcs_core")) },
    { id: "ifcs-command", label: "IFCS command behaviour", text: "CMD", action: "v_ifcs_command_toggle", on: isTrue(assist("ifcs_command_behaviour")) },
    { id: "speed-limiter", label: "Speed limiter", text: "LIMIT", action: "v_ifcs_speed_limiter_toggle", on: isTrue(assist("ifcs_speed_limiter")) },
    { id: "speed-limiter-up", label: "Speed limiter: raise", text: "LIM +", action: "v_ifcs_speed_limiter_up" },
    { id: "speed-limiter-down", label: "Speed limiter: lower", text: "LIM −", action: "v_ifcs_speed_limiter_down" },
    {
      id: "advanced-hud",
      label: "Advanced flight HUD",
      text: "HUD",
      action: "v_flight_advanced_hud_toggle",
      // SCM and NAV each have their own.
      on: { any: [{ all: [masterMode("NAVIGATION"), isTrue(vehicle("flight.settings.advanced_hud_enabled_nav"))] }, { all: [masterMode("SCM"), isTrue(vehicle("flight.settings.advanced_hud_enabled_scm"))] }] },
    },
  ],
  Power: [
    { id: "power", label: "Ship power", text: "POWER", action: "v_power_toggle", on: powered("powerplants") },
    { id: "power-shields", label: "Shield power", text: "SHIELD", action: "v_power_toggle_shields", icon: "power-shields", on: powered("shield_generators") },
    { id: "power-thrusters", label: "Thruster power", text: "THRUST", action: "v_power_toggle_thrusters", icon: "power-thrusters", on: powered("engines") },
    { id: "power-weapons", label: "Weapon power", text: "WEAPON", action: "v_power_toggle_weapons", icon: "power-weapons", on: powered("weapons") },
  ],
  "Ship and seat": [
    { id: "lights", label: "Ship lights", text: "LIGHTS", action: "v_lights", on: isTrue(vehicle("lights_enabled")) },
    { id: "doors", label: "Doors", text: "DOORS", action: "v_toggle_all_doors", on: is(vehicle("doors.open_state"), "DOOR_OPEN_STATE_OPENED") },
    { id: "door-locks", label: "Door locks", text: "LOCKS", action: "v_toggle_all_doorlocks", on: is(vehicle("doors.lock_state"), "DOOR_LOCK_STATE_LOCKED") },
    { id: "light-amplification", label: "Light amplification", text: "NVG", action: "v_light_amplification_toggle", on: isTrue(vehicle("flight.settings.flight_light_amplification")) },
    { id: "turret-1", label: "Remote turret 1", text: "TUR 1", action: "v_enter_remote_turret_1" },
    { id: "turret-2", label: "Remote turret 2", text: "TUR 2", action: "v_enter_remote_turret_2" },
    { id: "turret-3", label: "Remote turret 3", text: "TUR 3", action: "v_enter_remote_turret_3" },
    { id: "emergency-exit", label: "Emergency exit", text: "EXIT", action: "v_emergency_exit" },
    { id: "eject", label: "Eject", text: "EJECT", action: "v_eject" },
    { id: "self-destruct", label: "Self-destruct", text: "DESTR", action: "v_self_destruct" },
  ],
  "Operator mode": [
    { id: "mode-flight", label: "Flight mode", text: "FLIGHT", action: "v_set_flight_mode", icon: "mode-flight", on: operatorMode("FLIGHT") },
    { id: "mode-guns", label: "Gun mode", text: "GUNS", action: "v_set_guns_mode", icon: "mode-gun", on: operatorMode("COMBAT") },
    { id: "mode-scan", label: "Scanning mode", text: "SCAN", action: "v_set_scan_mode", icon: "mode-scan", on: operatorMode("SCANNING") },
    { id: "mode-quantum", label: "Quantum mode", text: "QNTM", action: "v_set_quantum_mode", icon: "mode-quantum", on: operatorMode("QUANTUM_NAVIGATION") },
    { id: "mode-mining", label: "Mining mode", text: "MINING", action: "v_set_mining_mode", icon: "power-mining", on: operatorMode("MINING") },
    { id: "mode-salvage", label: "Salvage mode", text: "SALV", action: "v_set_salvage_mode", icon: "power-salvage", on: operatorMode("SALVAGE") },
    { id: "mode-refuel", label: "Refuel mode", text: "REFUEL", action: "v_set_refuel_mode", on: operatorMode("REFUEL") },
    { id: "mode-next", label: "Next operator mode", text: "MODE ▶", action: "v_operator_mode_cycle_forward" },
    { id: "mode-previous", label: "Previous operator mode", text: "◀ MODE", action: "v_operator_mode_cycle_back" },
  ],
  Weapons: [
    { id: "gimbal-lock", label: "Gimbals locked", text: "GIMBAL", action: "v_weapon_gimbals_state_toggle", on: weapons("gimbals_locked") },
    { id: "staggered-fire", label: "Staggered fire", text: "STAGR", action: "v_weapon_staggered_fire_toggle", on: weapons("staggered_fire") },
    { id: "precision-lines", label: "PIP precision lines", text: "LINES", action: "v_weapon_pip_prec_line_toggle", on: weapons("precision_lines") },
    { id: "lag-pip", label: "Lag PIP (off: lead)", text: "LAG", action: "v_weapon_pip_toggle_lead_lag", on: weapons("use_lag_pips") },
    { id: "single-pip", label: "Single PIPs (off: combined)", text: "1 PIP", action: "v_weapon_pip_combination_type_toggle", on: weapons("use_single_pips") },
    { id: "fading-pip", label: "Fading PIPs", text: "FADE", action: "v_weapon_pip_fade_toggle", on: weapons("use_fading_pips") },
    { id: "gunnery-magnified", label: "Magnified gunnery UI", text: "MAG UI", action: "v_weapon_ui_scale_toggle", on: weapons("magnified_ui") },
  ],
  Scanning: [
    { id: "ping", label: "Radar ping", text: "PING", action: "v_invoke_ping", icon: "power-radar" },
    { id: "scan", label: "Scan the target", text: "SCAN", action: "v_scanning_trigger_scan" },
    { id: "scan-focus-up", label: "Scan focus: up", text: "FOC +", action: "v_inc_scan_focus_level" },
    { id: "scan-focus-down", label: "Scan focus: down", text: "FOC −", action: "v_dec_scan_focus_level" },
  ],
  Mining: [
    { id: "mining-laser", label: "Mining laser type", text: "LASER", action: "v_toggle_mining_laser_type", icon: "power-mining" },
    { id: "consumable-1", label: "Mining consumable 1", text: "MOD 1", action: "v_mining_use_consumable1" },
    { id: "consumable-2", label: "Mining consumable 2", text: "MOD 2", action: "v_mining_use_consumable2" },
    { id: "consumable-3", label: "Mining consumable 3", text: "MOD 3", action: "v_mining_use_consumable3" },
    { id: "jettison-cargo", label: "Jettison volatile cargo", text: "JETT", action: "v_jettison_volatile_cargo" },
  ],
  Salvage: [
    { id: "salvage-gimbal", label: "Salvage gimbal", text: "GIMBAL", action: "v_salvage_toggle_gimbal_mode" },
    { id: "salvage-fracture", label: "Fracture", text: "FRACT", action: "v_salvage_focus_fracture" },
    { id: "salvage-disintegrate", label: "Disintegrate", text: "DISINT", action: "v_salvage_focus_disintegrate" },
  ],
  Player: [
    { id: "mobiglas", label: "mobiGlas", text: "MOBI", action: "mobiglas" },
    { id: "starmap", label: "Starmap", text: "MAP", action: "v_starmap" },
    { id: "inventory", label: "Inventory", text: "INV", action: "pc_pit_inventory" },
    { id: "helmet", label: "Helmet on or off", text: "HELMET", action: "toggleEquipHelmet" },
    { id: "flashlight", label: "Flashlight", text: "TORCH", action: "toggle_flashlight" },
    { id: "visor-wipe", label: "Wipe the visor", text: "WIPE", action: "visor_wipe" },
    { id: "hail", label: "Hail the target", text: "HAIL", action: "v_target_hail" },
  ],
};

export const GAME_ACTION_PRESETS: readonly GameActionPreset[] = Object.entries(CATALOGUE).flatMap(([group, entries]) => entries.map((entry) => ({ ...entry, group })));

const actionFor = (preset: GameActionPreset): InputAction => {
  const confirm = defaultConfirm(preset.action);
  return { kind: "scAction", action: preset.action, ...(confirm && { confirm }) };
};

/** The parts of a button with an in-game state (all but the toggle, which has its own names for them). */
function button({ text, on, processing, ...preset }: GameActionPreset) {
  return {
    label: text,
    action: actionFor({ text, ...preset }),
    ...(on && { active: { when: on }, pendingTimeoutMs: PENDING_MS }),
    ...(processing && { processing: { when: processing, animation: "blink" as const } }),
  };
}

const touch = (preset: GameActionPreset): WidgetOwn<TouchButton> => ({ ...button(preset), ...(preset.icon && { icon: { glyph: preset.icon } }) });
const toggle = ({ on, processing, ...preset }: GameActionPreset): WidgetOwn<Toggle> => ({
  label: preset.text,
  // Beside the switch, a single cell has no room for it.
  labelSide: "below",
  on,
  ...(processing && { processing }),
  action: actionFor(preset),
  pendingTimeoutMs: PENDING_MS,
});

/** A kind's own plain widget first, then one per preset: copies, so changing a widget never changes the preset. */
function variants<W extends TouchButton | Toggle | LitKey | ApKey | Rocker>(blank: () => WidgetOwn<W>, make: (preset: GameActionPreset) => WidgetOwn<W>, presets = GAME_ACTION_PRESETS): readonly KindVariant<W>[] {
  return [
    { id: "blank", label: "Blank", hint: "Set what it does yourself", create: blank },
    ...presets.map((preset) => ({
      id: preset.id,
      label: preset.label,
      hint: preset.on ? "Shows its state" : undefined,
      group: preset.group,
      keywords: `${preset.text} ${preset.action}`,
      create: () => structuredClone(make(preset)),
    })),
  ];
}

export const touchVariants = (blank: () => WidgetOwn<TouchButton>) => variants<TouchButton>(blank, touch);
export const litKeyVariants = (blank: () => WidgetOwn<LitKey>) => variants<LitKey>(blank, button);
export const apKeyVariants = (blank: () => WidgetOwn<ApKey>) => variants<ApKey>(blank, button);
export const rockerVariants = (blank: () => WidgetOwn<Rocker>) => variants<Rocker>(blank, (preset) => ({ switches: [button(preset)] }));
/** A toggle always shows on or off, so only functions whose state is known. */
export const toggleVariants = (blank: () => WidgetOwn<Toggle>) => variants<Toggle>(blank, toggle, GAME_ACTION_PRESETS.filter((p) => p.on));
