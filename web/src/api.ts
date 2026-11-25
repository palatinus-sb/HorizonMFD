/** Required on every request that changes the PC (the server rejects them without it, see LocalWriteGuard.cs). */
export const GUARD_HEADER = { "X-Sc-Data-Tunnel": "1" } as const;

/** The message of an error thrown by fetch or JSON parsing. */
export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
