// Shapes of the pairing API (server/src/ScDataTunnel.Core/Http/PairingEndpoints.cs).

export interface PairedDevice {
  id: string;
  name: string;
  pairedAt: string;
  lastSeen: string;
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
  /** A default name from the browser's User-Agent. */
  suggestedName: string;
}
