// Shapes of the pairing API (server/src/HorizonMFD.Core/Http/PairingEndpoints.cs).

/**
 * A device's physical screen in CSS px, short side first (DeviceStore.cs, DeviceScreen). The same
 * whatever the orientation: a layout made for it picks portrait or landscape.
 */
export interface DeviceScreen {
  width: number;
  height: number;
  pixelRatio: number;
  reportedAt: string;
}

export interface PairedDevice {
  id: string;
  name: string;
  pairedAt: string;
  lastSeen: string;
  /** Sent when the device pairs, or when it opens the viewer; null until then. */
  screen: DeviceScreen | null;
  /** May send any key, for scripts using its token; otherwise only what the buttons of saved layouts do. */
  anyKey: boolean;
}

export interface PairingCode {
  code: string;
  expiresAt: string;
}

/** GET /devices/list (this PC only). */
export interface DevicesInfo {
  /** False when the server only listens on this PC. */
  lan: boolean;
  /** Addresses other devices can open, best first. */
  urls: string[];
  /** The code being shown, if any. */
  pairing: PairingCode | null;
  devices: PairedDevice[];
}

/** GET /pair/status. */
export interface PairStatus {
  client: "local" | "paired" | "anonymous";
  /** This device's name, when paired. */
  name: string | null;
  /** This device's id, when paired: layouts made for it carry it (LayoutTarget.deviceId). */
  deviceId: string | null;
  /** A default name from the browser's User-Agent. */
  suggestedName: string;
}
