// Where the player is (actor › state.location, ActorLocation in
// proto/sc/game/telemetry/v1/types.proto).

export interface LocationReading {
  /** From the star system in to the place itself. */
  places: string[];
  jurisdiction?: string;
  armistice: boolean;
}

/** Which places to show. The game says nothing of what each one is, only their order. */
export interface PlaceLines {
  /** The first: the star system. */
  system: boolean;
  /** All between the first and the last. */
  between: boolean;
  /** The last: where the player is. */
  place: boolean;
}

/** The places to show, in their order. A single one is both the system and where the player is, so either shows it. */
export function shownPlaces(places: string[], { system, between, place }: PlaceLines): string[] {
  const last = places.length - 1;
  return places.filter((_, i) => (i === 0 && system) || (i === last && place) || (i > 0 && i < last && between));
}

/** A LocationName's text: its display name, else its id. */
function nameOf(raw: unknown): string | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const { display_name, id } = raw as Record<string, unknown>;
  return [display_name, id].find((text): text is string => typeof text === "string" && text.trim() !== "")?.trim();
}

/** The location message as places and zone, or undefined when it says nothing about where. */
export function locationOf(raw: unknown): LocationReading | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const { hierarchy, jurisdiction, armistice_zone } = raw as Record<string, unknown>;
  const places = (Array.isArray(hierarchy) ? hierarchy : []).map(nameOf).filter((name) => name !== undefined);
  const reading = { places, jurisdiction: nameOf(jurisdiction), armistice: armistice_zone === true };
  return places.length > 0 || reading.jurisdiction || reading.armistice ? reading : undefined;
}
