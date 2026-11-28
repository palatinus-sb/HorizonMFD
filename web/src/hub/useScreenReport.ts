import { useEffect } from "react";
import { useHub } from "./HubProvider";

/**
 * A device's physical screen in CSS px, as the PC stores it (DeviceScreen in
 * server/src/ScDataTunnel.Core/Pairing/DeviceStore.cs): sent with the pairing claim and to the hub's
 * ReportScreen.
 */
export interface ScreenReport {
  screenWidth: number;
  screenHeight: number;
  pixelRatio: number;
}

/**
 * The short side first. Android swaps screen.width/height when the device rotates and iOS doesn't,
 * so this gives every browser the same numbers whatever the orientation. Browser bars and
 * fullscreen don't change it either: a layout chooses its orientation and fills the whole screen.
 */
export function normalizeScreen(width: number, height: number, pixelRatio: number): ScreenReport {
  return {
    screenWidth: Math.round(Math.min(width, height)),
    screenHeight: Math.round(Math.max(width, height)),
    pixelRatio: Math.round(pixelRatio * 1000) / 1000,
  };
}

export function measureScreen(): ScreenReport {
  return normalizeScreen(window.screen.width, window.screen.height, window.devicePixelRatio);
}

/** This device's whole screen in CSS px, short side first (as measureScreen). */
export function screenSize(): { width: number; height: number } {
  const { screenWidth, screenHeight } = measureScreen();
  return { width: screenWidth, height: screenHeight };
}

/**
 * Tells the PC this device's screen once per connection, for devices that paired before pairing
 * sent it, or whose display changed. The PC ignores its own reports.
 */
export function useScreenReport() {
  const { connection, state } = useHub();

  useEffect(() => {
    if (!connection || state !== "open") return;
    // Out-of-range sizes are refused; nothing to do about it here.
    connection.invoke("ReportScreen", measureScreen()).catch(() => undefined);
  }, [connection, state]);
}
