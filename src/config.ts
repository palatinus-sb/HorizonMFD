import path from "node:path";

// Load optional .env from the working directory (Node >= 20.12).
try {
  process.loadEnvFile();
} catch {
  // No .env file — rely on real environment variables / defaults.
}

function intFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`Invalid value for ${name}: "${raw}" (expected a non-negative integer)`);
  }
  return value;
}

export const config = {
  /** Star Citizen LIVE listens on 2942; PTU commonly uses 50051. */
  grpcAddress: process.env.GRPC_ADDRESS || "127.0.0.1:2942",
  httpHost: process.env.HTTP_HOST || "127.0.0.1",
  httpPort: intFromEnv("HTTP_PORT", 29100),
  protoDir: path.resolve(process.env.PROTO_DIR || "proto"),
  /** Entry proto file, relative to protoDir. */
  protoFile: process.env.PROTO_FILE || "sc/game/telemetry/v1/api.proto",
  eventsBuffer: intFromEnv("EVENTS_BUFFER", 100),
  /** Built debug page (output of `vite build`). */
  webDir: path.resolve(process.env.WEB_DIR || "dist/web"),
} as const;

export type Config = typeof config;
