// Set-1 scan codes (as Windows reports them) of the physical keys that have no Star Citizen key name
// in keyCapture.ts. *Record key* stores these as raw keys, `sc_56` or `sc_e05b` for an extended (E0)
// key, which the PC sends as they are (server/src/ScDataTunnel.Core/Input/KeyNames.cs, TryParseRaw).
// Codes are `KeyboardEvent.code` values (W3C UI Events KeyboardEvent code values); the scan codes
// follow Chromium's table for Windows. Extended keys add 0xE000.
//
// Left out on purpose: Pause (an E1 sequence, which SendInput can't send as one scan code), Power,
// Sleep and WakeUp (they would turn the PC off or put it to sleep), and Lang3–5 (no scan code of
// their own on Windows).

import type { KeyCombo } from "../layout/types";

const E0 = 0xe000;

export const RAW_SCAN_CODES: Readonly<Record<string, number>> = {
  // Writing system keys found on some keyboards only.
  IntlRo: 0x73,
  IntlYen: 0x7d,
  // Functional keys.
  MetaLeft: E0 | 0x5b,
  MetaRight: E0 | 0x5c,
  ContextMenu: E0 | 0x5d,
  Convert: 0x79,
  NonConvert: 0x7b,
  KanaMode: 0x70,
  Lang1: 0x72,
  Lang2: 0x71,
  // Numpad keys some keyboards have.
  NumpadEqual: 0x59,
  NumpadComma: 0x7e,
  // Media and browser keys.
  AudioVolumeMute: E0 | 0x20,
  AudioVolumeDown: E0 | 0x2e,
  AudioVolumeUp: E0 | 0x30,
  MediaTrackNext: E0 | 0x19,
  MediaTrackPrevious: E0 | 0x10,
  MediaStop: E0 | 0x24,
  MediaPlayPause: E0 | 0x22,
  MediaSelect: E0 | 0x6d,
  LaunchMail: E0 | 0x6c,
  LaunchApp1: E0 | 0x6b,
  LaunchApp2: E0 | 0x21,
  BrowserSearch: E0 | 0x65,
  BrowserHome: E0 | 0x32,
  BrowserBack: E0 | 0x6a,
  BrowserForward: E0 | 0x69,
  BrowserStop: E0 | 0x68,
  BrowserRefresh: E0 | 0x67,
  BrowserFavorites: E0 | 0x66,
};

const RAW = /^sc_(e0)?([0-9a-f]{2})$/i;

/** The raw key name of a scan code: `sc_56`, `sc_e05b`. */
export function rawKeyName(scan: number): string {
  const extended = (scan & 0xff00) === E0;
  return `sc_${extended ? "e0" : ""}${(scan & 0xff).toString(16).padStart(2, "0")}`;
}

/** Whether `name` is a raw key the PC can send (01–7F, optionally E0): KeyNames.TryParseRaw. */
export function isRawKey(name: string): boolean {
  const m = RAW.exec(name);
  if (!m) return false;
  const code = parseInt(m[2], 16);
  return code > 0 && code <= 0x7f;
}

/** The raw keys that act on Windows whatever they are pressed with: the Windows keys, power, sleep and wake. */
const SYSTEM_KEYS: ReadonlySet<string> = new Set(["sc_e05b", "sc_e05c", "sc_e05e", "sc_e05f", "sc_e063"]);

/**
 * Whether the combo acts on Windows rather than the game, so the PC refuses it unless *Block system
 * keys* is off (server: SystemKeys.cs). Ctrl+Esc opens Start, like the Windows key.
 */
export function sendsSystemKey(combo: KeyCombo): boolean {
  const key = combo.key.toLowerCase();
  return SYSTEM_KEYS.has(key) || ((key === "escape" || key === "sc_01") && combo.modifiers.some((m) => m === "lctrl" || m === "rctrl"));
}

const CODE_OF_RAW: ReadonlyMap<string, string> = new Map(Object.entries(RAW_SCAN_CODES).map(([code, scan]) => [rawKeyName(scan), code]));

/** The physical key a raw key name is, for showing it ("ContextMenu"), or undefined when it isn't one known here. */
export function rawKeyLabel(name: string): string | undefined {
  return CODE_OF_RAW.get(name.toLowerCase());
}
