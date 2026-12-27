// The ship's weapons (weapons › weapons, WeaponState in proto/sc/game/telemetry/v1/types.proto). Each
// gun is sent on its own, by an id such as "KLWE_LaserRepeater_S5_200000020734": the maker's code, the
// type, the size, and a number of that one gun.

/** Ready to fire, not (yet), or without power. */
export type WeaponReadiness = "ready" | "waiting" | "off";

export interface Weapon {
  /** The id without the gun's own number: the same for identical guns. */
  type: string;
  /** The maker's code, e.g. "KLWE". */
  maker?: string;
  /** e.g. "Laser Repeater S5". */
  name: string;
  readiness: WeaponReadiness;
}

export interface WeaponGroup extends Omit<Weapon, "readiness"> {
  guns: WeaponReadiness[];
  ready: number;
}

/** The number of one gun at the end of an id. Long, so a size or a variant's number isn't taken for one. */
const GUN_NUMBER = /_\d{6,}$/;
const MAKER = /^([A-Z][A-Z0-9]{2,4})_(.+)$/;

/** Words out of an id's part: "LaserRepeater_S5" is "Laser Repeater S5". */
function words(part: string): string {
  return part
    .replaceAll("_", " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
    .trim();
}

/** A weapon's type, maker and name from its id. One not made like the others keeps its own spelling. */
export function weaponName(id: string): Omit<Weapon, "readiness"> {
  const type = id.replace(GUN_NUMBER, "");
  const [, maker, rest] = MAKER.exec(type) ?? [];
  return rest === undefined ? { type, name: type.replaceAll("_", " ").trim() } : { type, maker, name: words(rest) };
}

/** The weapons in the game's order; none without a list. */
export function weaponsOf(raw: unknown): Weapon[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item: unknown) => {
    if (!item || typeof item !== "object") return [];
    const { name, is_powered, ready_to_fire } = item as Record<string, unknown>;
    const readiness = is_powered === false ? "off" : ready_to_fire === true ? "ready" : "waiting";
    return [{ ...weaponName(typeof name === "string" ? name : ""), readiness }];
  });
}

/** Identical guns together, in the order their first one comes. */
export function groupWeapons(weapons: Weapon[]): WeaponGroup[] {
  const groups = new Map<string, WeaponGroup>();
  for (const { readiness, ...weapon } of weapons) {
    const group = groups.get(weapon.type) ?? { ...weapon, guns: [], ready: 0 };
    group.guns.push(readiness);
    if (readiness === "ready") group.ready++;
    groups.set(weapon.type, group);
  }
  return [...groups.values()];
}
